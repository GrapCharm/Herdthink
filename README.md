# Herdthink（人云亦云）· 平行信息世界与个人认知图谱

> **同一个问题，在不同人的信息茧房里，看到的世界完全不同。**

**Herdthink（人云亦云）** 是一款基于 **Multi-Agent 协作**、**知乎开放平台检索与 OAuth 2.0 授权** 以及 **SQLite 个人认知知识图谱** 构建的「平行信息世界」探索系统。

传统推荐算法会把用户悄悄锁进单一的信息茧房：只推送顺眼的正向案例或焦虑的负面切片，却从不告诉你另一群人正在看到什么。Herdthink 通过多智能体实时构建 **立场高度极化、彼此截然不同的平行信息茧房**，让你在 3D 宇宙星球视图中直观感受单边信息流的冲击，一键切换到截然相反的平行世界查看被屏蔽的反例，并用自然语言实时重塑属于自己的「我的信息世界」天文知识图谱。

---

## 在线体验

- **平行视角探索首页**：`/explore/`（演示站：`https://attic-treading-snout.ngrok-free.dev/explore/`）
- **我的信息世界（交互式天文知识图谱）**：`/explore/world.html`
- **产品演示视频与图文导览**：`/demo`

---

## 核心功能

### 1. 平行视角信息茧房探索（`/explore/`）
- **个性化 + 强对比平行世界规划（`PersonaPlannerAgent`）**：读取你当前的个人知识图谱，围绕任意问题自动规划 4 个立场与现实处境截然不同的平行信息世界（包含 1 个深度贴合你个人画像的「我的视角」与 3 个外部对立/现实群体视角）。
- **单边同温层模拟与跨世界去重（`CocoonRetrieverAgent`）**：为每个世界执行差异化多路并发检索，并结合极性纯度过滤与跨世界来源去重——在正向世界集中呈现正面收益与成功案例，切到反方世界瞬间翻转呈现被屏蔽的踩坑、后悔与现实制约反例。
- **100% 逐字引文溯源与防幻觉核验**：每张观点卡片的引文均经过原文连续子串精确匹配核验，点击即可展开高亮定位原文并直达知乎原链接（支持知乎开放搜索与限额时的透明公开原文降级）。
- **3D 宇宙星球视图 & 立场置信度滑块**：在 3D 球面空间中直观看到当前世界所有观点的立场分布与均值，支持拖动置信度滑块聚焦特定立场区间、查看 Multi-Agent 实时协作轨迹。
- **反事实条件推演 & 一键认同沉淀**：针对任意观点输入「如果换一个现实前提……」，在原文约束下推演结论变化；点击「认同」即可交由 `GraphMemoryAgent` 将观点或视角写入你的个人知识图谱并刷新首页推荐。

### 2. 我的信息世界 · 天文观象台知识图谱（`/explore/world.html`）
- **多访客隔离的 SQLite 知识图谱**：每位浏览器访客自动分配独立的 `HttpOnly` 会话标识（`herdthink_profile`），图谱节点、关系边、变更记录与个性化推荐完全隔离存储于本地 SQLite（WAL 模式）。
- **天文隐喻力导向可视化**：采用观象台深空视觉与对数尺度天体隐喻——**恒星**代表核心价值观（`value`）、**带环行星**代表认同观点（`belief`）、**超大质量黑洞**代表关注议题（`topic`），支持拖拽节点、缩放平移、点击检视溯源引文、动态调节认知权重（权重低于 0 自动标记为 `✕ 已推翻`）及删除节点。
- **自然语言指令舱实时重塑（`GraphMemoryAgent` + `RecommendAgent`）**：直接用自然语言表达观念变化（例如：“我认为天赋和环境才最重要，认为努力重要的人都是优绩主义”），智能体自动识别冲突旧节点、标记为「已推翻」并绘制红色虚线推翻边，同时实时刷新首页 4 个个性化推荐议题。

### 3. 知乎 OAuth 2.0 公开数据导入
- 支持通过标准知乎 OAuth 2.0 授权流程，在用户明确勾选的前提下导入近期公开收藏、公开收藏夹、关注创作者或公开创作，交由 `GraphMemoryAgent` 提炼为可溯源知识图谱节点。
- **多用户会话隔离**：服务端不硬编码任何个人知乎账号；每位访客通过独立浏览器 Cookie（`world_zhihu_session`）保存各自临时的 `X-OAuth-Token`（内存会话，最长 1 小时，支持一键断开清除）。若需在同一浏览器切换知乎账号，请先在 `zhihu.com` 退出当前账号或使用无痕窗口重新授权。

---

## 系统架构

```text
Browser (index.html / world.html)
  │
  ├── SSE / REST (/explore/api/cocoon/*, /explore/api/world/*)
  │     └── Starlette + Uvicorn (public_site.py / run_zhihu.py)
  │           ├── PersonaPlannerAgent      (agents/persona_planner.py)  -> 读取图谱规划 4 个强对比平行世界
  │           ├── CocoonRetrieverAgent     (agents/cocoon_retriever.py) -> 并发检索 + 跨世界去重 + 极性纯度过滤 + 逐字引文核验
  │           ├── GraphMemoryAgent         (agents/graph_memory.py)     -> 自然语言/认同/知乎导入 -> 原子 Graph Patch
  │           ├── RecommendAgent           (agents/recommender.py)      -> 图谱变更后实时刷新主页个性化推荐
  │           └── SQLite Knowledge Graph   (agents/store.py)            -> data/herdthink_worlds.db (per-visitor isolation)
  │
  ├── Zhihu OAuth 2.0 (/explore/api/zhihu/*)
  │     └── world_zhihu.py + zhihu_client.py -> openapi.zhihu.com & developer.zhihu.com
  │
  └── Static Assets
        ├── /explore -> frontend/explore/  (3D 星球与天文观象台图谱前端)
        └── /demo    -> frontend/demo/     (产品演示页与 1080p 视频)
```

### 目录结构

```text
herdthink/
├── public_site.py               # Starlette ASGI 应用入口（路由挂载与限流）
├── run_zhihu.py                 # 本地/服务端启动脚本（默认 127.0.0.1:7860）
├── explore_api.py               # 证据检索、引文精确匹配、条件推演核心逻辑
├── world_zhihu.py               # 知乎 OAuth 2.0 授权会话、公开数据分页与热榜代理
├── zhihu_client.py              # 知乎开放平台 HTTP 客户端封装
├── agents/
│   ├── llm.py                   # DeepSeek JSON Mode 客户端与 Agent Trace 记录器
│   ├── store.py                 # SQLite 个人知识图谱存储与事务更新
│   ├── persona_planner.py       # 平行世界规划 Agent
│   ├── cocoon_retriever.py      # 信息茧房检索与极性过滤 Agent
│   ├── graph_memory.py          # 知识图谱记忆演化 Agent
│   ├── recommender.py           # 个性化推荐刷新 Agent
│   └── routes.py                # V2 多智能体 SSE/REST 路由与后台预热
├── frontend/
│   ├── explore/                 # 探索首页与「我的信息世界」天文观象台前端
│   │   ├── index.html           # 平行视角首页
│   │   ├── app.js / atlas.js    # 交互控制与 3D 星球渲染引擎
│   │   ├── cocoon.css           # 探索页样式
│   │   ├── world.html           # 我的信息世界页面
│   │   ├── world.js             # 力导向图谱引擎与指令舱交互
│   │   ├── world-astronomy.js   # 天体隐喻与对数尺度渲染
│   │   ├── world.css / world-observatory.css
│   │   ├── observatory/*.webp   # 恒星/行星/黑洞/深空视觉素材
│   │   ├── sources.json         # 首页预览球体示例卡片
│   │   └── evidence-snapshot.json
│   └── demo/                    # 静态产品演示页与演示视频（挂载于 /demo）
├── scripts/
│   └── test_evidence.py         # 证据溯源与引文核验离线回归测试
├── test_v2_agents.py            # Multi-Agent、SQLite 图谱与 OAuth 隔离单元测试
├── requirements-public.txt      # 极简 Python 运行依赖
├── render.yaml                  # Render 等 PaaS 平台一键部署配置
└── .zhihu.env.example           # 环境变量模板
```

---

## 环境配置

复制 `.zhihu.env.example` 为 `.zhihu.env`（或通过环境变量 `ZHIHU_ENV_FILE` 指定路径），按需填入配置：

| 变量名 | 必填 | 用途说明 |
| :--- | :---: | :--- |
| `DEEPSEEK_API_KEY` | 是 | DeepSeek 模型密钥，用于 Multi-Agent 规划/图谱演化/观点提炼，以及知乎搜索限额时的公开原文检索降级 |
| `DEEPSEEK_MODEL` | 否 | 模型名称，默认 `deepseek-flash` |
| `ZHIHU_ACCESS_SECRET` | 推荐 | 知乎开放平台应用级 `Access Secret`，用于调用知乎搜索与热榜 API（限额 `30001/30002` 时自动降级） |
| `HERDTHINK_SEARCH` | 否 | 强制检索路由（默认留空优先知乎检索；可设为 `deepseek` 或 `web`） |
| `ZHIHU_APP_ID` | 可选 | 知乎 OAuth 2.0 应用 ID（启用「知乎收藏导入」时必填） |
| `ZHIHU_APP_KEY` | 可选 | 知乎 OAuth 2.0 应用密钥 |
| `ZHIHU_REDIRECT_URI` | 可选 | 与访问域名严格一致的回调地址，例如 `https://your-domain.example/explore/api/zhihu/callback` |
| `HERDTHINK_HOST` / `HERDTHINK_PORT` | 否 | `run_zhihu.py` 监听地址与端口，默认 `127.0.0.1` / `7860` |
| `HERDTHINK_DB_PATH` | 否 | 自定义 SQLite 数据库路径，默认 `data/herdthink_worlds.db` |
| `HERDTHINK_HOURLY_REQUESTS` | 否 | 公开站 `/explore/api/perspectives` 每小时限流阈值，默认 `180` |

> **知乎 OAuth 回调域名提示**：浏览器发起授权的域名必须与 `ZHIHU_REDIRECT_URI` 的域名一致，否则回调阶段会因跨域缺失会话 Cookie 被拒绝（前端弹窗会自动检测域名不一致并提供跳转提示）。

---

## 本地与服务端部署

### 本地快速启动

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-public.txt

cp .zhihu.env.example .zhihu.env
# 编辑 .zhihu.env 填入 DEEPSEEK_API_KEY（及可选的知乎开放平台凭据）

python run_zhihu.py
```

启动后访问：`http://127.0.0.1:7860/explore/`（探索首页）与 `http://127.0.0.1:7860/explore/world.html`（我的信息世界）。

### 生产 / 公网部署（Uvicorn + 反向代理或隧道）

```bash
export ZHIHU_ENV_FILE=/path/to/.zhihu.env
uvicorn public_site:app --host 127.0.0.1 --port 17866 --no-access-log
```

配合 Nginx / Caddy / ngrok 或 Render（见 `render.yaml`）暴露 HTTPS 公网域名即可；启用 HTTPS 后，将 `ZHIHU_REDIRECT_URI` 设为 `https://<你的域名>/explore/api/zhihu/callback` 并在知乎开放平台后台登记一致的回调地址。

---

## 测试与验证

项目包含完整的离线单元测试（无需外部 API 密钥即可运行）：

```bash
# 运行 V2 Multi-Agent、SQLite 图谱、茧房极性纯度过滤与知乎 OAuth 隔离测试
python -m unittest test_v2_agents.py -v

# 运行证据溯源、逐字引文核验与降级回归测试
python -m unittest scripts/test_evidence.py -v
```

---

## 开源协议

本项目基于 [Apache License 2.0](./LICENSE.txt) 开源。
