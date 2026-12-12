// a very small DOM, enough to run the ui code in node
class FakeNode {
  constructor(type, tag = "") { this.nodeType = type; this.tagName = tag.toUpperCase(); this.parentNode = null; this._children = []; this._attrs = {}; this._classes = new Set(); this._listeners = {}; this._text = ""; this.dataset = {}; this._style = {}; this.innerHTML = ""; this._value = undefined; }
  get children() { return this._children.filter((c) => c.nodeType === 1); }
  get childNodes() { return this._children; }
  get firstChild() { return this._children[0] || null; }
  get className() { return [...this._classes].join(" "); }
  set className(v) { this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get classList() {
    const set = this._classes;
    return { add: (...n) => n.forEach((x) => set.add(x)), remove: (...n) => n.forEach((x) => set.delete(x)), contains: (n) => set.has(n),
      toggle: (n, force) => { const on = force === undefined ? !set.has(n) : force; if (on) set.add(n); else set.delete(n); return on; } };
  }
  get style() { const s = this._style; return { setProperty: (k, v) => { s[k] = v; }, getPropertyValue: (k) => s[k] || "", removeProperty: (k) => delete s[k] }; }
  get disabled() { return this._attrs.disabled !== undefined; }
  set disabled(v) { if (v) this._attrs.disabled = ""; else delete this._attrs.disabled; }
  get value() { return this._value !== undefined ? this._value : this._attrs.value || ""; }
  set value(v) { this._value = String(v); }
  get textContent() { return this.nodeType === 3 ? this._text : this._children.map((c) => c.textContent).join(""); }
  set textContent(v) { if (this.nodeType === 3) this._text = String(v); else { this._children.forEach((c) => (c.parentNode = null)); this._children = String(v) === "" ? [] : [Object.assign(new FakeNode(3), { _text: String(v), parentNode: this })]; } }
  append(...nodes) { for (const n of nodes) { const node = typeof n === "string" ? Object.assign(new FakeNode(3), { _text: n }) : n; if (node.parentNode) node.parentNode._children = node.parentNode._children.filter((c) => c !== node); node.parentNode = this; this._children.push(node); } }
  replaceChildren(...nodes) { this._children.forEach((c) => (c.parentNode = null)); this._children = []; this.append(...nodes); }
  remove() { if (this.parentNode) { this.parentNode._children = this.parentNode._children.filter((c) => c !== this); this.parentNode = null; } }
  setAttribute(k, v) { this._attrs[k] = String(v); if (k === "class") this.className = v; }
  getAttribute(k) { return k in this._attrs ? this._attrs[k] : null; }
  removeAttribute(k) { delete this._attrs[k]; }
  hasAttribute(k) { return k in this._attrs; }
  addEventListener(type, fn, opts) { (this._listeners[type] ||= []).push({ fn, once: Boolean(opts && opts.once) }); }
  removeEventListener(type, fn) { this._listeners[type] = (this._listeners[type] || []).filter((l) => l.fn !== fn); }
  dispatch(type, extra = {}) {
    const event = { type, target: this, key: "", preventDefault() {}, ...extra };
    for (const l of (this._listeners[type] || []).slice()) { l.fn(event); if (l.once) this.removeEventListener(type, l.fn); }
    return event;
  }
  click() { if (!this.disabled) this.dispatch("click"); }
  focus() { FakeNode.active = this; }
  matches(sel) {
    // compound selector: tag, #id, .class (several) and [attr] / [attr="value"] parts
    const text = sel.trim();
    const tag = /^[a-z][a-z0-9]*/i.exec(text);
    if (tag && this.tagName !== tag[0].toUpperCase()) return false;
    const rest = tag ? text.slice(tag[0].length) : text;
    const parts = rest.match(/#[\w-]+|\.[\w-]+|\[[^\]]+\]/g) || [];
    if (!tag && !parts.length) return false;
    if (parts.join("") !== rest) return false;
    return parts.every((part) => {
      if (part[0] === "#") return this._attrs.id === part.slice(1);
      if (part[0] === ".") return this._classes.has(part.slice(1));
      const m = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(part);
      return m[2] === undefined ? this.hasAttribute(m[1]) : this._attrs[m[1]] === m[2];
    });
  }
  querySelectorAll(selector) {
    const out = [];
    const sels = selector.split(",");
    const walk = (n) => { for (const c of n.children) { if (sels.some((s) => c.matches(s))) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  // test helpers
  find(sel) { return this.querySelectorAll(sel); }
  text() { return this.textContent.replace(/\s+/g, " ").trim(); }
}

export function createDocument() {
  const doc = new FakeNode(1, "#document");
  const body = new FakeNode(1, "body");
  doc.body = body;
  doc.createElement = (tag) => new FakeNode(1, tag);
  doc.createTextNode = (t) => Object.assign(new FakeNode(3), { _text: String(t) });
  doc.getElementById = (id) => { const walk = (n) => { for (const c of n.children) { if (c._attrs.id === id) return c; const f = walk(c); if (f) return f; } return null; }; return walk(body); };
  Object.defineProperty(doc, "activeElement", { get: () => FakeNode.active || body });
  doc.defaultView = { location: { hash: "" } };
  for (const id of ["topbar", "view", "bottomnav", "sheets", "toasts"]) { const n = new FakeNode(1, "div"); n.setAttribute("id", id); body.append(n); }
  return doc;
}
