import { cx, h, icon, nextFrame } from "./dom.js";

// segmented control with a glider that slides to the selected option
export function segmented({ options, value, label, onChange }) {
  let current = value;
  const glider = h("span", { class: "seg-glider", "aria-hidden": "true" });
  const buttons = options.map(([id, text]) =>
    h("button", { type: "button", class: "seg-btn", role: "radio", "aria-checked": String(id === current), onclick: () => select(id) }, text));
  const root = h("div", { class: "seg", role: "radiogroup", "aria-label": label, style: { "--n": String(options.length), "--i": String(Math.max(0, options.findIndex(([id]) => id === current))) } }, glider, buttons);

  function select(id) {
    if (id === current) return;
    current = id;
    sync();
    onChange(id);
  }
  function sync() {
    root.style.setProperty("--i", String(Math.max(0, options.findIndex(([id]) => id === current))));
    buttons.forEach((b, i) => b.setAttribute("aria-checked", String(options[i][0] === current)));
  }
  root.setValue = (id) => { current = id; sync(); };
  return root;
}

// switch: the thumb stretches while pressed, then moves with a bounce; the fill grows from the thumb
export function toggle({ checked, label, onChange }) {
  let on = checked;
  const button = h("button", { type: "button", class: "switch", role: "switch", "aria-checked": String(on), "aria-label": label,
    onclick: () => { on = !on; button.setAttribute("aria-checked", String(on)); onChange(on); } },
    h("span", { class: "switch-fill" }), h("span", { class: "switch-thumb" }));
  return button;
}

// big countdown text where every changed character rolls: the old one leaves upwards, the new one comes from below
export function roller(initial = "") {
  const root = h("div", { class: "roller", role: "img" });
  let text = "";
  function set(next) {
    root.setAttribute("aria-label", next);
    const chars = [...next];
    const old = [...text];
    const slots = chars.map((ch, i) => {
      const slot = root.children[i];
      if (slot && old[i] === ch) return slot;
      const fresh = h("span", { class: "roll-slot", "aria-hidden": "true" });
      if (slot && old[i] !== undefined) {
        fresh.append(h("span", { class: "roll-out" }, old[i] === " " ? "\u00a0" : old[i]), h("span", { class: "roll-in" }, ch === " " ? "\u00a0" : ch));
        setTimeout(() => { fresh.replaceChildren(h("span", { class: "roll-static" }, ch === " " ? "\u00a0" : ch)); }, 420);
      } else fresh.append(h("span", { class: "roll-static" }, ch === " " ? "\u00a0" : ch));
      return fresh;
    });
    root.replaceChildren(...slots);
    text = next;
  }
  root.set = set;
  set(initial);
  return root;
}

// number that counts from one value to another (used for the study-hours total)
export function countTo(node, from, to, format, ms = 400) {
  const start = globalThis.performance ? globalThis.performance.now() : Date.now();
  if (!globalThis.requestAnimationFrame || from === to) { node.textContent = format(to); return; }
  const step = (t) => {
    const k = Math.min(1, (t - start) / ms);
    node.textContent = format(Math.round(from + (to - from) * (1 - (1 - k) ** 3)));
    if (k < 1) globalThis.requestAnimationFrame(step);
  };
  globalThis.requestAnimationFrame(step);
}

// refresh button: icon spins while loading and finishes the turn, then shows "synchronized" for 1.5 s
export function syncButton({ onClick }) {
  const spin = icon("refresh", "spin");
  const label = h("span", { class: "sync-label" }, "Odśwież i synchronizuj");
  const done = icon("check", "sync-check");
  const button = h("button", { type: "button", class: "pill sync", onclick: () => { if (!button.disabled) onClick(); } }, spin, done, label);
  let busy = false;
  button.setBusy = (value) => {
    if (value === busy) return;
    busy = value;
    if (busy) {
      button.classList.remove("done");
      button.classList.add("loading");
      button.setAttribute("aria-busy", "true");
    } else {
      button.removeAttribute("aria-busy");
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        button.classList.remove("loading");
        button.classList.add("done");
        label.textContent = "Zsynchronizowano";
        setTimeout(() => { button.classList.remove("done"); label.textContent = "Odśwież i synchronizuj"; }, 1500);
      };
      spin.addEventListener("animationiteration", finish, { once: true });   // let the turn end
      setTimeout(finish, 1100);
    }
  };
  button.setEnabled = (value) => { button.disabled = !value; };
  return button;
}

export function chip(text, kind = "", extra = {}) {
  return h("span", { class: cx("chip", kind && `chip-${kind}`), ...extra }, text);
}

// a button that squishes while pressed (css handles the shape change)
export function button(text, { kind = "", onClick, iconName, type = "button", disabled = false, label } = {}) {
  return h("button", { type, class: cx("btn", kind && `btn-${kind}`), onclick: onClick, disabled, "aria-label": label },
    iconName ? icon(iconName) : null, text);
}

export { nextFrame };
