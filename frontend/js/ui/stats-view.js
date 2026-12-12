// stacked study-hour bars by type, week or month, with a lecture toggle
import { formatDuration, formatHoursShort } from "../lib/dates.js";
import { bucketMinutes, bucketTotal, buildChart, chartTotals, lessonsIn } from "../lib/stats.js";
import { stackOrder, typeColor } from "../lib/types.js";
import { cx, h, icon, nextFrame } from "./dom.js";
import { typeName } from "./lesson.js";
import { countTo, segmented, toggle } from "./widgets.js";

export function buildStats(app) {
  const { state, d } = app;
  const chart = buildChart(d.lessons, state.statsRange, state.statsAnchor, d.today);
  const types = stackOrder([...new Set(chart.buckets.flatMap((b) => Object.keys(b.minutesByType)))]);
  let include = state.includeLectures;
  let selected = state.statsSelected && chart.buckets.some((b) => b.from === state.statsSelected) ? state.statsSelected : null;
  let shownTotal = 0;

  const totalEl = h("b", { class: "stats-total-value" }, formatDuration(0));
  const legend = h("ul", { class: "legend" });
  const detail = h("div", { class: "bar-detail", "aria-live": "polite" });
  const segs = new Map();   // bucket.from -> {type: element}
  const labels = new Map();
  const cols = [];

  const maxOf = () => Math.max(60, ...chart.buckets.map((b) => bucketTotal(b, include)));

  const bars = chart.buckets.map((bucket, index) => {
    const stack = h("span", { class: "bar-stack" });
    const perType = {};
    for (const type of types) {
      const seg = h("span", { class: "layer", style: { "--c": typeColor(type, state.colors), height: "0%" } });
      perType[type] = seg;
      stack.append(seg);
    }
    segs.set(bucket.from, perType);
    const value = h("span", { class: "bar-value" }, "");
    labels.set(bucket.from, value);
    const col = h("button", { type: "button", class: cx("bar-col", bucket.isCurrent && "is-current"), "aria-pressed": "false",
      "aria-label": `${bucket.caption}: ${formatDuration(bucketTotal(bucket, include))}`, onclick: () => choose(bucket.from === selected ? null : bucket.from) },
      value, h("span", { class: "bar-track" }, stack), h("span", { class: "bar-label" }, bucket.label));
    cols.push(col);
    return col;
  });

  function apply(first) {
    const max = maxOf();
    chart.buckets.forEach((bucket, i) => {
      const topType = [...types].reverse().find((type) => bucketMinutes(bucket, type, include) > 0);
      types.forEach((type, layer) => {
        const seg = segs.get(bucket.from)[type];
        const minutes = bucketMinutes(bucket, type, include);
        seg.classList.toggle("bar-cap", minutes > 0 && type === topType);
        seg.style.setProperty("transition-delay", first ? `${i * 45 + layer * 90}ms` : "0ms");
        seg.style.setProperty("height", `${(minutes / max) * 100}%`);
      });
      const total = bucketTotal(bucket, include);
      labels.get(bucket.from).textContent = total ? formatHoursShort(total) : "";
      cols[i].setAttribute("aria-label", `${bucket.caption}: ${formatDuration(total)}`);
    });
    const totals = chartTotals(chart, include);
    const sum = Object.values(totals).reduce((a, b) => a + b, 0);
    countTo(totalEl, shownTotal, sum, formatDuration);
    shownTotal = sum;
    legend.replaceChildren(...types.filter((t) => totals[t]).map((type) =>
      h("li", { class: "legend-item" }, h("span", { class: "dot", style: { "--c": typeColor(type, state.colors) } }), h("span", {}, typeName(type)), h("b", {}, formatDuration(totals[type])))));
    renderDetail();
  }

  function renderDetail() {
    cols.forEach((col, i) => {
      const on = chart.buckets[i].from === selected;
      col.classList.toggle("selected", on);
      col.setAttribute("aria-pressed", String(on));
    });
    bars[0] && bars[0].parentNode && bars[0].parentNode.classList.toggle("has-selection", selected !== null);
    if (!selected) { detail.replaceChildren(); return; }
    const bucket = chart.buckets.find((b) => b.from === selected);
    const lessons = lessonsIn(d.lessons, bucket.from, bucket.to, include);
    detail.replaceChildren(
      h("h3", {}, bucket.caption, h("span", { class: "muted" }, `  ·  ${formatDuration(bucketTotal(bucket, include))}`)),
      lessons.length
        ? h("ul", { class: "mini-list" }, lessons.map((l) => h("li", {}, h("span", { class: "time-pill", style: { "--c": typeColor(app.typeOf(l), state.colors), "--c-soft": "transparent" } }, `${l.time_from}–${l.time_to}`), h("span", {}, l.subject), state.statsRange === "month" ? h("span", { class: "muted" }, l.date.slice(5).split("-").reverse().join(".")) : null)))
        : h("p", { class: "empty-day" }, "Brak zajęć"));
  }

  function choose(from) {
    selected = from;
    app.state.statsSelected = from;
    renderDetail();
  }

  const lectureSwitch = toggle({ checked: include, label: "Wliczaj wykłady", onChange: (on) => { include = on; app.setIncludeLectures(on); apply(false); } });
  const hasData = chart.buckets.some((b) => bucketTotal(b, true) > 0);

  const root = h("section", { class: "view stats", "aria-labelledby": "stats-title" },
    h("div", { class: "titlebar" },
      h("div", { class: "title-text" }, h("h1", { id: "stats-title" }, "Godziny nauki"), h("p", { class: "subline" }, "Rzeczywiste minuty zajęć, nie godziny akademickie")),
      h("div", { class: "seg-row" }, segmented({ options: [["week", "Tydzień"], ["month", "Miesiąc"]], value: state.statsRange, label: "Zakres", onChange: (r) => app.setStatsRange(r) }))),
    h("article", { class: "card stats-card" },
      h("div", { class: "stats-controls" },
        h("div", { class: "week-nav" },
          h("button", { type: "button", class: "icon-btn", "aria-label": "Poprzedni okres", onclick: () => app.shiftStats(-1) }, icon("chevL")),
          h("p", { class: "week-label" }, chart.title),
          h("button", { type: "button", class: "icon-btn", "aria-label": "Następny okres", onclick: () => app.shiftStats(1) }, icon("chevR"))),
        h("label", { class: "switch-row" }, h("span", {}, "Wliczaj wykłady"), lectureSwitch)),
      h("p", { class: "stats-total" }, "Razem: ", totalEl),
      hasData
        ? h("div", { class: "bars", style: { "--n": String(chart.buckets.length) } }, bars)
        : h("p", { class: "empty-day" }, "Brak zajęć w tym okresie"),
      legend, detail));
  nextFrame(() => apply(true));
  if (!hasData) apply(true);
  return { node: root, tick: () => {} };
}
