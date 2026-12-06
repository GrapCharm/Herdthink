# Herdthink 平行视角｜技术设计与官方技术选型

交付版使用 DeepSeek 生成，未配置或调用失败时不向其他模型转发。Starlette 将检索摘要先通过 SSE 发给浏览器，再按同一来源 ID 更新解读。条件核查由服务端控制：读取会话内证据 → DeepSeek 生成命中与查询 → 核对来源和逐字引文 → 证据不足则检索一次 → 排除原有 URL、复核新材料 → 提交新证据。模型无权自行发起循环搜索。阅览、推演和比较复用同一套来源；收藏只在浏览器保存，比较时才发送所选摘录。见[部署及验收](Herdthink-交付说明.md)。

同一端点的 `action=suggest` 只读当前会话的材料，返回至多三条有来源原句的候选条件；`action=investigate` 才核查和补搜。二者先后可分离，用户也可跳过推荐。逐字匹配是确定性检查，语义复核是模型判断，不能混称为事实验证。实时公开网页模式用同一 DeepSeek 凭据调用 Search，只采纳结果中的正文；快照、知乎开放检索与公开网页三种来源不会在一次会话内混用。

以下各节为 2026-12-03 基于 `6aef1f5` 的历史设计与选型调研，非当前部署说明。当时基线为知乎直答；Claude/OpenAI 未在生产启用。

## 当前数据流

浏览器向 `POST /explore/api/perspectives` 提交问题 → Starlette 调知乎搜索（Count=18，每条最多保留 1800 字符）→ `zhida-fast-1p5` 从摘要归纳观点 → 服务端解析 JSON、核对来源序号和引文子串 → 前端将有效结果投影到卡片球。请求声明 `Accept: text/event-stream` 时收到 status、view、notice、done 或 error 事件，也支持普通 JSON。当前归纳调用使用 `stream=False`，首张生成卡要等整批归纳完成才发出。[检索与生成实现](../explore_api.py)

同一端点收到 condition 时执行推演，前端传入所选卡片的来源文本，收到完整结果后用打字机效果呈现。浏览器通过 Canvas 绘制星核、轨道和粒子，通过 DOM 卡片的投影与层级表达纵深；本地收藏键为 `herdthink.saved.v1`。[页面交互](../frontend/explore/app.js) · [卡片球](../frontend/explore/atlas.js)

## 官方近期更新如何用于现有功能

| 发布日期与官方更新 | 对应现有功能 | 接入判断 |
|---|---|---|
| 2026-11-30，Anthropic 退役 Claude API 上的 Sonnet 4.5，官方迁移目标为 Sonnet 5.5。[Claude 平台发布记录](https://platform.claude.com/docs/en/release-notes/overview) | 观点抽取与条件推演 | 在可用账号上以 Sonnet 5.5 为 Claude 候选；模型名称配置化。用同一批中文证据比较引文保真和输出延迟 |
| 2026-11-17，OpenAI 发布 GPT-6.2 Sol / Astra，工具调用使用 Responses API。[OpenAI API 更新](https://developers.openai.com/api/docs/changelog) | 卡片抽取、多查询检索、条件推演 | 用 Sol 做第一轮对照，Astra 只用于难例抽测。若引入检索工具，服务端执行知乎请求，按来源 URL 合并 |
| 2026-10-06，OpenAI 发布 Decisions API 公测，以类型化回答处理分类决策。[OpenAI API 更新](https://developers.openai.com/api/docs/changelog) | 立场滑块 | 可做离线四分类对照：支持、权衡、反对、材料不足。记录与人工标注的一致率；该结果无法直接转换成精确支持度 |
| 2026-12-01，Claude Managed Agents 在 Amazon Bedrock 上进入 beta，访问由 AWS IAM 管理。[Claude 平台发布记录](https://platform.claude.com/docs/en/release-notes/overview) | 将来并发检索、去重、复核 | 当项目部署到 AWS 且需要托管长任务时再评估。当前单次搜索和一次生成在现有 Starlette 服务内即可完成 |

## P0 接口改造

在 [explore_api.py](../explore_api.py) 的搜索结果与视图组装之间引入服务端生成器选择。保留当前知乎实现作为默认配置。候选生成器仅接收问题、编号和必要的摘要。作者、赞同数和原文 URL 始终取自检索记录；浏览器只消费同一套 view 事件。两个外部平台都需要独立的 API 凭据、可用额度和模型访问权限。部署配置应明确允许发送给哪一平台，日志按调用记录模型、耗时、用量、降级原因。

| 已有功能 | Claude 接法 | OpenAI 接法 | 服务端责任 |
|---|---|---|---|
| 观点提取 | Messages 使用 `output_config.format` 定义 JSON Schema。[结构化输出](https://platform.claude.com/docs/en/build-with-claude/structured-outputs) | Responses 使用 `text.format` 的严格 JSON Schema，约束对象字段。[结构化输出](https://developers.openai.com/api/docs/guides/structured-outputs) | 输出由 views 数组承载，每条需有 source、label、preview、story、quote、stanceScore；验证来源下标、逐字引文和分数范围 |
| 段落溯源 | 可选独立解读请求，把摘要作为可引用文档，消费返回的 citation 块。启用 citations 与 JSON 输出格式同请求会冲突。[Citations](https://platform.claude.com/docs/en/build-with-claude/citations) | 结构化结果返回来源序号与引文，后端按输入材料定位。[Responses 迁移指南](https://developers.openai.com/api/docs/guides/migrate-to-responses) | 拒绝跨来源拼接；服务端保存命中的范围，生成可点击引用；核对观点是否受引文支持仍需语义评测 |
| 条件推演 | Messages 返回 simulation 和可空的 newStanceScore，延用相同 Schema 机制 | Responses 返回同构字段。需渐进呈现时可消费 `response.output_text.delta`。[OpenAI 流事件说明](https://developers.openai.com/api/docs/guides/migrate-to-responses) | 建议以服务端签发的证据标识回取原始材料，逐段文本展示与最终落点分开；完整结果校验通过后再移动滑块 |

**分数约定。** 仅接收有限数值且位于 [-1,1]，null 表示证据不足。它描述观点对问题的支持程度，不能解释为统计置信概率。拒答、截断、越界序号、引文失配均进入可识别的错误分支。严格 Schema 能减少解析错误，引文校验和人工语义评估仍然需要。

**等待和失败。** 优先在搜索结束时发送可阅读的来源摘要，再用稳定的 sourceId 更新为观点卡，避免重复插卡。来源卡的立场保持空值。暂时限流可限次退避，`insufficient_quota` 直接结束该生成步骤并给出 notice。知乎搜索自身失败时没有本题证据，切换生成模型也无法补齐；前端应提供重试。推演失败时保留原卡和原立场。以上是拟议改造，目前已复现的是搜索成功、直答额度不足后回退到来源卡。

## 评测、成本与接入顺序

1. 固定问题、检索快照、提示词和 Schema 版本。按相同材料分别运行知乎基线、Claude 和 OpenAI 候选；至少覆盖支持、反对、权衡、无法判断、来源重复及额度耗尽。原始收藏保留在浏览器。
2. 统计有效卡率（通过字段和证据校验的卡片／生成卡片）、逐字引文命中率、立场人工一致率、首张可读卡 P50/P95，以及每道成功问题的总费用。失败或拒答单列，避免靠减少卡片抬高命中率。
3. 在测试环境先启用一种生成器，保留配置开关回退知乎基线。比较用户是否能完成“提问→核实原文→改变条件→收藏”。接入多查询或托管 Agent 前，再测新增独立来源数、重复率与额外调用费用。

上述模型是按官方资料选择的评测候选。本次交付为文档调研，尚无本项目的 Claude/OpenAI 实测成本、时延或质量排名。
