// lesson card (expandable), struck-through ghost cards and the details block
import { CHANGE_LABELS, chipsOf } from "../lib/changes.js";
import { fullDate, formatDuration, lessonMinutes, shortDate } from "../lib/dates.js";
import { lessonType, tint, typeColor } from "../lib/types.js";
import { cx, h, icon } from "./dom.js";
import { button, chip } from "./widgets.js";

const TYPE_NAMES = { Cw: "Ćwiczenia (Cw)", ANG: "Język (ANG)", LAB: "Laboratorium (LAB)", WykS: "Wykład (WykS)", Warszt: "Warsztaty (Warszt)", Egzamin: "Egzamin", Kolokwium: "Kolokwium", Inne: "Zajęcia" };
export const typeName = (type) => TYPE_NAMES[type] || type;

export function typeStyle(lesson, colors) {
  const color = typeColor(lessonType(lesson), colors);
  return { "--c": color, "--c-soft": tint(color, 0.14) };
}

export function markPill(lesson) {
  const mark = lesson.mark;
  return mark && mark.note ? h("span", { class: "mark-pill", title: "Moja notatka" }, icon("flag"), mark.note) : null;
}

function roomNode(lesson, entry) {
  const changed = entry && entry.old && entry.fields && entry.fields.includes("room");
  if (!changed) return lesson.room ? h("span", { class: "room" }, lesson.room) : null;
  return h("span", { class: "room room-changed" }, h("s", { class: "room-old" }, entry.old.room || "brak"), h("span", { class: "room-new" }, ` → ${lesson.room || "brak"}`));
}

function chipsFor(lesson, entry) {
  const list = [];
  if (entry) for (const kind of chipsOf(entry)) list.push(chip(CHANGE_LABELS[kind], `change-${kind}`));
  if (lesson.mark && lesson.mark.kind) list.push(chip(lesson.mark.kind === "exam" ? "Egzamin" : "Kolokwium", "type"));
  const pill = markPill(lesson);
  if (pill) list.push(pill);
  return list;
}

// full details: shown inside an opened card and in the lesson sheet
export function lessonDetails(lesson, ctx) {
  const type = lessonType(lesson);
  const rows = [
    ["pin", "Sala", lesson.room || "brak danych"],
    ["tag", "Typ", h("span", { class: "type-label" }, h("span", { class: "dot" }), typeName(type))],
    ["users", "Grupy", lesson.group || "brak danych"],
    ["check", "Forma zaliczenia", lesson.credit || "brak danych"],
    ["note", "Uwagi", lesson.notes || "brak"],
    ["calendar", "Data", `${fullDate(lesson.date)}, ${formatDuration(lessonMinutes(lesson))}`],
  ];
  return h("div", { class: "details" },
    h("dl", { class: "detail-list" }, rows.map(([name, label, value]) =>
      h("div", { class: "detail" }, h("dt", {}, icon(name), label), h("dd", {}, value)))),
    h("div", { class: "detail-actions" },
      button(lesson.mark ? "Edytuj znacznik" : "Dodaj znacznik", { kind: "soft", iconName: "flag", onClick: () => ctx.openMark(lesson) })));
}

export function lessonCard(lesson, ctx) {
  const entry = ctx.diff.byKey.get(lesson.key);
  const now = ctx.now;
  const status = ctx.endOf(lesson) <= now ? "past" : ctx.startOf(lesson) <= now ? "running" : "";
  const open = ctx.expanded.has(lesson.key);
  const type = lessonType(lesson);

  const head = h("button", { type: "button", class: "lesson-head", "aria-expanded": String(open),
    onclick: () => {
      const next = !card.classList.contains("open");
      card.classList.toggle("open", next);
      head.setAttribute("aria-expanded", String(next));
      if (next) ctx.expanded.add(lesson.key); else ctx.expanded.delete(lesson.key);
    } },
    h("span", { class: "time-pill" }, `${lesson.time_from}–${lesson.time_to}`),
    h("span", { class: "lesson-main" },
      h("span", { class: "lesson-title" }, lesson.subject),
      h("span", { class: "lesson-sub" }, roomNode(lesson, entry), type !== "Inne" ? h("span", { class: "type-tag" }, type) : null)),
    h("span", { class: "chips" }, chipsFor(lesson, entry)),
    icon("chevD", "chev"));

  const card = h("article", { class: cx("lesson", status, open && "open", entry && entry.kind === "new" && "is-new"), style: typeStyle(lesson, ctx.colors), "data-key": lesson.key },
    head, h("div", { class: "lesson-more" }, h("div", { class: "lesson-more-inner" }, lessonDetails(lesson, ctx))));
  return card;
}

// a cancelled, moved or re-timed lesson at its old place
export function ghostCard(item, ctx) {
  const { entry, lesson } = item;
  let note = "Odwołane";
  if (entry.kind === "moved") note = `Przeniesione na ${shortDate(entry.lesson.date)}, ${entry.lesson.time_from}`;
  else if (entry.kind === "modified") note = `Nowa godzina: ${entry.lesson.time_from}–${entry.lesson.time_to}`;
  return h("article", { class: "lesson ghost", style: typeStyle(lesson, ctx.colors), "aria-label": `${note}: ${lesson.subject}` },
    h("div", { class: "lesson-head ghost-head" },
      h("span", { class: "time-pill" }, `${lesson.time_from}–${lesson.time_to}`),
      h("span", { class: "lesson-main" }, h("span", { class: "lesson-title strike" }, lesson.subject), h("span", { class: "lesson-sub" }, note))));
}
