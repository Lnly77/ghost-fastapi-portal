// tiny element builder; text is always inserted as text, never as html
export function h(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "style") for (const [name, v] of Object.entries(value)) node.style.setProperty(name, v);
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "dataset") Object.assign(node.dataset, value);
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  append(node, children);
  return node;
}

export function append(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child === undefined || child === null || child === false) continue;
    node.append(typeof child === "object" ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function mount(node, ...children) {
  node.replaceChildren();
  append(node, children);
  return node;
}

// icons come from the svg sprite in index.html; names are static strings
export function icon(name, cls = "") {
  const span = document.createElement("span");
  span.className = `icon ${cls}`.trim();
  span.setAttribute("aria-hidden", "true");
  span.innerHTML = `<svg viewBox="0 0 24 24" focusable="false"><use href="#i-${name}"/></svg>`;
  return span;
}

// next animation frame, with a timer fallback for environments without one
export function nextFrame(fn) {
  if (globalThis.requestAnimationFrame) globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(fn));
  else setTimeout(fn, 16);
}

export const cx = (...names) => names.filter(Boolean).join(" ");
