const saturnDiameterKm = 120_500;
const astronomy = {
  value: body(1_400_000, {
    type: "恒星",
    widthFactor: 1.07, heightFactor: 1.06, color: "#f8dda7", tint: "#dc8d46",
    names: {
      "star-amber": "大角星",
      "star-pearl": "南河三",
      "star-blue-white": "天狼星 A",
      "star-gold": "南门二 A",
      "star-copper": "参宿四",
    },
  }),
  belief: body(saturnDiameterKm, {
    type: "带环行星",
    widthFactor: 1.57, heightFactor: 1.15, color: "#cfe5fd", tint: "#6689be",
    names: {
      "planet-rings": "海王星",
      "planet-bands": "木星",
      "planet-lilac": "J1407b",
      "planet-jade": "天王星",
      "planet-ochre": "土星",
    },
  }),
  topic: body(24_000_000, {
    type: "超大质量黑洞",
    widthFactor: 1.38, heightFactor: 0.56, color: "#fbc9b9", tint: "#be6652",
    names: {
      "black-hole": "人马座 A*",
      "black-hole-violet": "M87*",
      "black-hole-ivory": "半人马座 A 中心黑洞",
      "black-hole-cyan": "TON 618 中心黑洞",
      "black-hole-ruby": "NGC 1600 中心黑洞",
    },
  }),
};

function body(diameterKm, options) {
  // A linear scale would reduce a Saturn-like planet to less than one pixel.
  const size = 46 + 45 * Math.log10(diameterKm / saturnDiameterKm);
  const width = size * options.widthFactor;
  const height = size * options.heightFactor;
  return {
    ...options,
    images: Object.keys(options.names),
    width,
    height,
    radius: Math.max(width, height) / 2,
    labelBelow: height / 2 + 4,
  };
}

const images = new Map();
const styleStorageKey = "herdthink.world.astronomyStyles";
let assignedStyles = new Map();

export function astronomyBody(kind) {
  return Object.hasOwn(astronomy, kind) ? astronomy[kind] : astronomy.topic;
}

function storedStyles() {
  try {
    const entries = JSON.parse(localStorage.getItem(styleStorageKey));
    return Array.isArray(entries) ? new Map(entries) : assignedStyles;
  } catch {
    return assignedStyles;
  }
}

export function assignAstronomyStyles(nodes) {
  const previous = storedStyles();
  const next = new Map();
  const used = new Map(Object.values(astronomy).map(body => [body, new Set()]));

  // Reserve every surviving node's style before allocating to new nodes.
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  for (const [id, style] of previous) {
    const node = nodeById.get(id);
    if (!node) continue;
    const body = astronomyBody(node.kind);
    if (!body.images.includes(style)) continue;
    next.set(id, style);
    used.get(body).add(style);
  }

  for (const node of nodes) {
    if (next.has(node.id)) continue;
    const body = astronomyBody(node.kind);
    const usedStyles = used.get(body);
    const unused = body.images.find(style => !usedStyles.has(style));
    const style = unused ?? body.images[Math.floor(Math.random() * body.images.length)];
    next.set(node.id, style);
    usedStyles.add(style);
  }

  assignedStyles = next;
  const unchanged = previous.size === next.size &&
    [...next].every(([id, style]) => previous.get(id) === style);
  if (unchanged) return;
  try {
    localStorage.setItem(styleStorageKey, JSON.stringify([...next]));
  } catch {
    // Keep the current styles in memory when browser storage is unavailable.
  }
}

function astronomyStyle(node) {
  return assignedStyles.get(node.id) ?? astronomyBody(node.kind).images[0];
}

export function astronomyImage(node) {
  return `./observatory/${astronomyStyle(node)}.webp`;
}

export function astronomyReference(node) {
  const body = astronomyBody(node.kind);
  const style = astronomyStyle(node);
  let number = 1;
  for (const [id, otherStyle] of assignedStyles) {
    if (id === node.id) break;
    if (otherStyle === style) number++;
  }
  const name = body.names[style];
  const instance = number > 1 ? ` · ${String(number).padStart(2, "0")}` : "";
  const description = style === "planet-lilac" ? "候选环系示意" : `${body.type}外观参考`;
  return `${name}${instance} · ${description}`;
}

export function drawAstronomyNode(ctx, node, rotationTime, focused = false) {
  const body = astronomyBody(node.kind);
  const url = astronomyImage(node);
  if (!images.has(url)) {
    const image = new Image();
    image.decoding = "async";
    image.src = url;
    images.set(url, image);
  }
  const image = images.get(url);
  const { x, y } = node;
  const r = body.radius;
  const refuted = node.status === "refuted";
  ctx.save();
  if (focused) {
    const halo = ctx.createRadialGradient(x, y, r * .4, x, y, r * 1.55);
    halo.addColorStop(0, body.tint + "82");
    halo.addColorStop(1, body.tint + "00");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.55, 0, Math.PI * 2);
    ctx.fill();
  }
  if (refuted) ctx.globalAlpha *= .55;
  if (image.naturalWidth && image.naturalHeight) {
    const scale = Math.min(body.width / image.naturalWidth, body.height / image.naturalHeight);
    const w = image.naturalWidth * scale;
    const h = image.naturalHeight * scale;
    ctx.save();
    ctx.translate(x, y);
    if (node.kind === "value") {
      ctx.rotate(rotationTime * 2 * Math.PI / 36_000);
    }
    ctx.drawImage(image, -w / 2, -h / 2, w, h);
    if (node.kind === "belief") drawClouds(ctx, w, h, rotationTime);
    if (node.kind === "topic") drawAccretion(ctx, w, h, rotationTime);
    ctx.restore();
  } else if (node.kind !== "topic") {
    const surface = ctx.createRadialGradient(x - r * .27, y - r * .29, 1, x, y, r * .87);
    surface.addColorStop(0, body.color);
    surface.addColorStop(.5, body.tint);
    surface.addColorStop(1, "#111423");
    ctx.fillStyle = surface;
    ctx.beginPath();
    ctx.arc(x, y, r * .87, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = "#030409";
    ctx.strokeStyle = body.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(x, y, body.height * .26, body.height * .26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(x, y, body.width * .40, body.height * .12, -.13, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
  if (refuted) {
    ctx.save();
    ctx.font = '600 13px "Microsoft YaHei", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ff9ba4";
    ctx.fillText("×", x + r * .85, y - r * .63);
    ctx.restore();
  }
}

function drawClouds(ctx, width, height, time) {
  ctx.rotate(-.36);
  for (let i = 0; i < 12; i++) {
    const latitude = ((i * 7) % 11 - 5) * .073;
    const longitude = time * .00028 + i * 2.4;
    const facing = Math.cos(longitude);
    if (facing <= 0) continue;
    const x = Math.sin(longitude) * width * .34 * Math.sqrt(1 - latitude * latitude * 4);
    const y = height * latitude;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, width * .08);
    gradient.addColorStop(0, `rgba(228, 234, 255, ${(facing * .28).toFixed(3)})`);
    gradient.addColorStop(1, "#e4eaff00");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.ellipse(x, y, width * .080 * facing, height * .026, -.08, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawAccretion(ctx, width, height, time) {
  ctx.fillStyle = "#ffd996";
  for (let i = 0; i < 10; i++) {
    const angle = time * .00040 + i * 2.4;
    // The front half sits over the disc. The shadow blocks the back half.
    const facing = Math.sin(angle);
    if (facing <= 0) continue;
    const x = Math.cos(angle) * width * (.21 + (i % 4) * .052);
    const y = height * (.145 + .085 * facing) + x * .015;
    ctx.beginPath();
    ctx.ellipse(x, y, width * .006, height * .006, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}
