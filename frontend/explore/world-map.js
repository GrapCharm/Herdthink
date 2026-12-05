import { regions } from "./world-model.js";

const namespace = "http://www.w3.org/2000/svg";

function shape(tag, attributes) {
  const element = document.createElementNS(namespace, tag);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, value);
  }
  return element;
}

export function createMap(svg, onSelect) {
  let aspect = 2;
  let width = 800;
  let left = 0;
  let top = 0;
  let drag;

  function viewport() {
    svg.setAttribute("viewBox", [left, top, width, width / aspect].join(" "));
  }

  function zoom(factor) {
    const next = Math.max(300, Math.min(1000, width * factor));
    left += (width - next) / 2;
    top += (width - next) / (2 * aspect);
    width = next;
    viewport();
  }

  document.getElementById("zoom-in").onclick = () => zoom(.8);
  document.getElementById("zoom-out").onclick = () => zoom(1.25);
  svg.onpointerdown = event => {
    if (event.target.closest("[role=button]")) return;
    drag = { x: event.clientX, y: event.clientY, left, top };
    svg.setPointerCapture(event.pointerId);
  };
  svg.onpointermove = event => {
    if (!drag) return;
    const scale = width / svg.clientWidth;
    left = drag.left - (event.clientX - drag.x) * scale;
    top = drag.top - (event.clientY - drag.y) * scale;
    viewport();
  };
  svg.onlostpointercapture = () => { drag = null; };
  viewport();

  return function render({ groups, roads }, current, selected) {
    svg.replaceChildren();
    const positions = [...regions];
    const known = new Set(regions.map(region => region.name));
    const custom = [...new Set([...current.groups.keys(), ...groups.keys()])]
      .filter(name => !known.has(name));
    custom.forEach((name, index) => {
      positions.push({ name, x: 95 + (index % 4) * 190, y: 425 + Math.floor(index / 4) * 115 });
    });
    const height = custom.length ? positions[positions.length - 1].y + 65 : 400;
    aspect = 800 / height;
    svg.style.aspectRatio = String(aspect);
    viewport();
    const positionsByName = new Map(positions.map(region => [region.name, region]));
    for (const road of roads.values()) {
      const from = positionsByName.get(road.from);
      const to = positionsByName.get(road.to);
      if (!from || !to) continue;
      svg.append(shape("line", { x1: from.x, y1: from.y, x2: to.x, y2: to.y, stroke: "#82b5bc" }));
    }
    for (const region of positions.filter(region => groups.has(region.name))) {
      const records = groups.get(region.name);
      const group = shape("g", {
        role: "button",
        tabindex: 0,
        "aria-label": region.name,
        "aria-pressed": String(region.name === selected)
      });
      const size = 36 + Math.min(28, Math.sqrt(records.length) * 4);
      group.append(shape("ellipse", {
        cx: region.x, cy: region.y, rx: size * 1.45, ry: size,
        fill: "#21455a", stroke: "#90cbd6"
      }));
      const name = shape("text", { x: region.x, y: region.y, "text-anchor": "middle" });
      name.textContent = region.name;
      const count = shape("text", { x: region.x, y: region.y + 21, "text-anchor": "middle" });
      count.textContent = records.length + " 条记录";
      group.append(name, count);
      function select() {
        svg.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
        group.setAttribute("aria-pressed", "true");
        onSelect(region.name);
      }
      group.onclick = select;
      group.onkeydown = event => {
        if (["Enter", " "].includes(event.key)) {
          event.preventDefault();
          select();
        }
      };
      svg.append(group);
    }
  };
}
