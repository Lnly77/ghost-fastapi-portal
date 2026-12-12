// bottom sheets / dialogs: lesson, mark, changes, settings and sharing
import { CHANGE_LABELS, chipsOf, describeEntry } from "../lib/changes.js";
import { addDays, dayMonth, fullDate, parseIso, weekdayName } from "../lib/dates.js";
import { NOTE_MAX, makeMark, moveTargets, normalize } from "../lib/marks.js";
import { parsePlanId } from "../lib/plan.js";
import { dayText, importantItems, importantText } from "../lib/share.js";
import { categoriesForSubject, subjectsWithSubgroups } from "../lib/subgroups.js";
import { DEFAULT_COLORS, EXAM, QUIZ, lessonType, typeColor, typesIn } from "../lib/types.js";
import { cx, h, icon, mount, nextFrame } from "./dom.js";
import { lessonDetails, markPill, typeName } from "./lesson.js";
import { renderDayImage, renderImportantImage, shareImage, shareText } from "./share-image.js";
import { button, chip } from "./widgets.js";

let counter = 0;

export function createSheetHost(layer) {
  let current = null;

  function close() {
    if (!current) return;
    const { el, previous, onClose } = current;
    current = null;
    document.removeEventListener("keydown", onKey);
    el.classList.remove("open");
    el.classList.add("closing");
    setTimeout(() => el.remove(), 240);
    if (previous && previous.focus) previous.focus();
    if (onClose) onClose();
  }

  function onKey(event) {
    if (event.key === "Escape") { close(); return; }
    if (event.key !== "Tab" || !current || !current.el.querySelectorAll) return;
    const items = [...current.el.querySelectorAll("button, input, select, textarea, a[href]")].filter((n) => !n.disabled);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  function open({ title, body, wide = false, onClose }) {
    const previous = current ? current.previous : document.activeElement;
    if (current) { const old = current.el; current = null; document.removeEventListener("keydown", onKey); old.remove(); }
    const id = `sheet-title-${++counter}`;
    const dialog = h("section", { class: cx("sheet", wide && "wide"), role: "dialog", "aria-modal": "true", "aria-labelledby": id, tabindex: "-1" },
      h("header", { class: "sheet-head" }, h("h2", { id }, title), h("button", { type: "button", class: "icon-btn", "aria-label": "Zamknij", onclick: close }, icon("close"))),
      h("div", { class: "sheet-body" }, body));
    const el = h("div", { class: "sheet-layer" }, h("div", { class: "backdrop", onclick: close }), dialog);
    layer.append(el);
    current = { el, previous, onClose };
    document.addEventListener("keydown", onKey);
    nextFrame(() => { el.classList.add("open"); if (dialog.focus) dialog.focus(); });
    return { close };
  }
  return { open, close, isOpen: () => current !== null };
}

// ---------- lesson
export function openLessonSheet(app, lesson) {
  const body = h("div", { class: "lesson-sheet", style: app.typeStyle(lesson) },
    h("p", { class: "sheet-time" }, h("span", { class: "time-pill" }, `${lesson.time_from}–${lesson.time_to}`), h("span", { class: "muted" }, fullDate(lesson.date))),
    h("div", { class: "chips" }, markPill(lesson)),
    lessonDetails(lesson, { openMark: (l) => app.openMark(l) }));
  app.sheets.open({ title: lesson.subject, body });
}

// ---------- mark (create or edit)
export function openMarkSheet(app, { lesson = null, mark = null } = {}) {
  const today = app.d.today;
  const fresh = !lesson && !mark;
  let kind = mark ? mark.kind : lesson && lesson.mark ? lesson.mark.kind : null;
  let note = mark ? mark.note : lesson && lesson.mark ? lesson.mark.note : "";
  let date = mark ? mark.date : lesson ? lesson.date : today;
  let subject = mark ? mark.subject : lesson ? lesson.subject : "";
  let timeFrom = mark ? mark.timeFrom : lesson ? lesson.time_from : null;
  const existing = mark || (lesson && lesson.mark) || null;

  const error = h("p", { class: "form-error", role: "alert" });
  const counter = h("span", { class: "counter" }, `${note.length}/${NOTE_MAX}`);
  const save = button("Zapisz", { kind: "primary", onClick: () => commit() });
  const kinds = [["exam", "Egzamin"], ["quiz", "Kolokwium"]].map(([id, text]) => {
    const b = h("button", { type: "button", class: "kind-btn", "aria-pressed": String(kind === id), onclick: () => {
      kind = kind === id ? null : id;
      kinds.forEach((other, i) => other.setAttribute("aria-pressed", String(kind === ["exam", "quiz"][i])));
      refresh();
    } }, text);
    return b;
  });
  const noteInput = h("input", { type: "text", class: "text-input", maxlength: String(NOTE_MAX), value: note, placeholder: "np. zabrać laptop", id: "mark-note",
    oninput: (e) => { note = e.target.value.slice(0, NOTE_MAX); counter.textContent = `${note.length}/${NOTE_MAX}`; refresh(); } });

  const valid = () => Boolean(subject.trim() && date && (kind || note.trim()));
  function refresh() { save.disabled = !valid(); error.textContent = ""; }

  function commit() {
    try {
      const next = makeMark({ id: existing ? existing.id : undefined, date, subject, timeFrom, kind, note });
      app.saveMark(next, existing);
      app.sheets.close();
    } catch (e) {
      error.textContent = "Wybierz rodzaj znacznika albo wpisz notatkę.";
    }
  }

  const fields = [];
  if (fresh) {
    const list = h("datalist", { id: "known-subjects" }, app.knownSubjects().map((s) => h("option", { value: s })));
    fields.push(
      h("div", { class: "field" }, h("label", { for: "mark-subject" }, "Przedmiot"), h("input", { id: "mark-subject", class: "text-input", list: "known-subjects", value: subject, oninput: (e) => { subject = e.target.value; refresh(); } }), list),
      h("div", { class: "field" }, h("label", { for: "mark-date" }, "Data"), h("input", { id: "mark-date", class: "text-input", type: "date", min: today, value: date, onchange: (e) => { date = e.target.value; refresh(); } })),
      h("div", { class: "field" }, h("label", { for: "mark-time" }, "Godzina (opcjonalnie)"), h("input", { id: "mark-time", class: "text-input", type: "time", value: timeFrom || "", onchange: (e) => { timeFrom = e.target.value || null; } })));
  } else {
    fields.push(h("p", { class: "mark-context" }, h("b", {}, subject), h("span", { class: "muted" }, `${weekdayName(date)}, ${dayMonth(date)}${timeFrom ? `, ${timeFrom}` : ""}`)));
  }

  const body = h("div", { class: "mark-sheet" },
    fields,
    h("div", { class: "field" }, h("span", { class: "field-label" }, "Rodzaj"), h("div", { class: "kind-row" }, kinds), h("p", { class: "muted small" }, "Egzamin i kolokwium zmieniają kolor zajęć. Sama notatka dodaje tylko plakietkę.")),
    h("div", { class: "field" }, h("label", { for: "mark-note" }, "Notatka"), noteInput, counter),
    error);

  // moving an existing mark to another future date of the same subject
  if (existing) {
    const targets = moveTargets(existing, app.state.raw, today);
    if (targets.length) {
      const select = h("select", { class: "text-input", id: "mark-move", "aria-label": "Nowy termin" }, targets.map((t) => h("option", { value: `${t.date}|${t.timeFrom}` }, `${weekdayName(t.date)}, ${dayMonth(t.date)}, ${t.timeFrom}`)));
      body.append(h("div", { class: "field move" }, h("label", { for: "mark-move" }, "Przenieś na inną datę"),
        h("div", { class: "move-row" }, select, button("Przenieś", { kind: "soft", onClick: () => { const [d, t] = select.value.split("|"); app.moveMark(existing, d, t); app.sheets.close(); } }))));
    }
  }
  body.append(h("div", { class: "sheet-actions" },
    existing ? button("Usuń", { kind: "danger", iconName: "trash", onClick: () => { app.deleteMark(existing); app.sheets.close(); } }) : null,
    button("Anuluj", { kind: "soft", onClick: () => app.sheets.close() }), save));
  refresh();
  app.sheets.open({ title: existing ? "Edytuj znacznik" : "Dodaj znacznik", body });
}

// ---------- changes
export function openChangesSheet(app) {
  const entries = app.d.diff.entries;
  const list = entries.map((entry) => {
    const lesson = entry.lesson || entry.old;
    return h("article", { class: `change-item kind-${entry.kind}` },
      h("div", { class: "chips" }, chipsOf(entry).map((k) => chip(CHANGE_LABELS[k], `change-${k}`))),
      h("p", { class: "change-title" }, lesson.subject),
      describeEntry(entry).map((line) => h("p", { class: "muted" }, line)));
  });
  const body = h("div", { class: "changes-sheet" },
    entries.length ? h("div", { class: "changes-list" }, list) : h("p", { class: "empty-day" }, "Brak zmian do zatwierdzenia."),
    h("div", { class: "sheet-actions" }, button("Zamknij", { kind: "soft", onClick: () => app.sheets.close() }),
      entries.length ? button("Oznacz jako widziane", { kind: "primary", iconName: "check", onClick: () => { app.sheets.close(); app.markSeen(); } }) : null));
  app.sheets.open({ title: `Zmiany w planie · ${entries.length}`, body });
}

// ---------- settings
function accordion(title, summary, body, open) {
  const head = h("button", { type: "button", class: "acc-head", "aria-expanded": String(open), onclick: () => {
    const on = !section.classList.contains("open");
    section.classList.toggle("open", on);
    head.setAttribute("aria-expanded", String(on));
  } }, h("span", {}, title), h("span", { class: "muted" }, summary || ""), icon("chevD", "chev"));
  const section = h("section", { class: cx("acc", open && "open") }, head, h("div", { class: "acc-wrap" }, h("div", { class: "acc-body" }, body)));
  return section;
}

export function openSettingsSheet(app, openSection = "source") {
  const { state } = app;
  const sourceError = h("p", { class: "form-error", role: "alert" });
  const input = h("input", { class: "text-input", id: "plan-input", type: "text", maxlength: "200", autocomplete: "off", placeholder: "np. 1196 lub link z harmonogramy.ideis.pl", value: state.sourceType === "api" ? state.planKey || "" : "" });
  const apply = () => {
    if (parsePlanId(input.value) === null) { sourceError.textContent = "Wpisz poprawny numer planu albo link z harmonogramy.ideis.pl."; return; }
    sourceError.textContent = "";
    app.sheets.close();
    app.applySource(input.value);
  };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); apply(); } });
  const source = h("div", { class: "settings-block" },
    h("label", { for: "plan-input" }, "Numer lub link planu"), input, sourceError,
    h("div", { class: "sheet-actions left" }, button("Zastosuj", { kind: "primary", onClick: apply }), button("Importuj plik CSV", { kind: "soft", iconName: "upload", onClick: () => app.pickCsv() })),
    h("p", { class: "muted small" }, "Plan jest pobierany z harmonogramy.ideis.pl i zapisywany na tym urządzeniu, więc działa też bez internetu."));

  // subgroups, one accordion per subject
  const subjects = subjectsWithSubgroups(state.raw);
  const selection = () => state.subgroups;
  const subgroupBody = h("div", { class: "settings-block" });
  function drawSubgroups() {
    mount(subgroupBody,
      h("div", { class: "sheet-actions left" }, button("Wyczyść wszystko", { kind: "soft", onClick: () => { app.setSubgroups({}); drawSubgroups(); } })),
      subjects.length ? h("div", { class: "subject-accordions" }, subjects.map((subject) => {
        const cats = categoriesForSubject(state.raw, subject);
        const chosen = selection()[subject] || [];
        const rows = [...cats.entries()].map(([category, options]) =>
          h("div", { class: "sub-row" }, h("span", { class: "sub-cat" }, category), h("div", { class: "sub-options" }, options.map((opt) =>
            h("button", { type: "button", class: "chip-btn", "aria-pressed": String(chosen.includes(opt)), onclick: () => {
              const rest = chosen.filter((c) => !options.includes(c));
              const next = chosen.includes(opt) ? rest : [...rest, opt];
              const all = { ...selection() };
              if (next.length) all[subject] = next; else delete all[subject];
              app.setSubgroups(all);
              drawSubgroups();
            } }, opt)))));
        return accordion(subject, chosen.length ? chosen.join(", ") : "wszystkie", rows, chosen.length > 0);
      })) : h("p", { class: "muted" }, "Ten plan nie ma podziału na podgrupy."));
  }
  drawSubgroups();

  // type colors
  const known = [...new Set([...typesIn(app.d.lessons), EXAM, QUIZ])];
  const colors = h("div", { class: "settings-block" },
    known.map((type) => h("label", { class: "color-row" },
      h("span", { class: "dot", style: { "--c": typeColor(type, state.colors) } }), h("span", {}, typeName(type)),
      h("input", { type: "color", class: "color-input", value: typeColor(type, state.colors), "aria-label": `Kolor: ${typeName(type)}`, onchange: (e) => app.setColor(type, e.target.value) }))),
    h("div", { class: "sheet-actions left" }, button("Przywróć domyślne", { kind: "soft", onClick: () => { app.resetColors(); app.sheets.close(); } })));

  const clearPlan = button("Wyczyść zapisany plan", { kind: "danger", iconName: "trash", onClick: () => { app.clearPlan(); app.sheets.close(); } });

  const body = h("div", { class: "settings" },
    accordion("Źródło planu", state.sourceType === "csv" ? "plik CSV" : state.planKey || "", source, openSection === "source"),
    accordion("Podgrupy", Object.keys(state.subgroups).length ? `${Object.keys(state.subgroups).length} przedm.` : "", subgroupBody, openSection === "subgroups"),
    accordion("Kolory typów zajęć", "", colors, openSection === "colors"),
    h("div", { class: "settings-clear" }, clearPlan));
  app.sheets.open({ title: "Ustawienia", body, wide: true });
}

// ---------- sharing
export function openShareSheet(app, tab = "day") {
  const { d } = app;
  let current = tab;
  let day = d.today;
  const dates = [...new Set([d.today, ...Array.from({ length: 30 }, (_, i) => addDays(d.today, i)).filter((x) => d.lessons.some((l) => l.date === x))])];
  const preview = h("pre", { class: "share-preview" });
  const tabs = h("div", { class: "tabs", role: "tablist" });
  const select = h("select", { class: "text-input", "aria-label": "Dzień" }, dates.map((x) => h("option", { value: x }, `${weekdayName(x)}, ${dayMonth(x)}`)));
  select.addEventListener("change", () => { day = select.value; draw(); });
  const items = () => importantItems(d.lessons, app.state.marks, d.today);

  function draw() {
    tabs.replaceChildren(...[["day", "Dzień"], ["important", "Ważne daty"]].map(([id, text]) =>
      h("button", { type: "button", role: "tab", class: "tab", "aria-selected": String(id === current), onclick: () => { current = id; draw(); } }, text)));
    select.hidden = current !== "day";
    preview.textContent = current === "day" ? dayText(day, d.lessons) : importantText(items());
  }
  const finish = (result) => {
    if (result === "downloaded") app.toast("Obraz zapisany na urządzeniu.");
    else if (result === "copied") app.toast("Tekst skopiowany do schowka.");
    else if (result === "unsupported") app.toast("Ta przeglądarka nie obsługuje udostępniania.");
  };
  const shareImg = async () => {
    try {
      const blob = current === "day" ? await renderDayImage({ date: day, lessons: d.lessons, colors: app.state.colors }) : await renderImportantImage(items());
      finish(await shareImage(blob, current === "day" ? `plan-${day}.png` : "wazne-daty.png", current === "day" ? "Plan dnia" : "Ważne daty"));
    } catch (e) { app.toast("Nie udało się utworzyć obrazu."); }
  };
  const shareTxt = async () => finish(await shareText(preview.textContent, current === "day" ? "Plan dnia" : "Ważne daty"));

  draw();
  app.sheets.open({ title: "Udostępnij", body: h("div", { class: "share-sheet" }, tabs, select, preview,
    h("div", { class: "sheet-actions" }, button("Tekst", { kind: "soft", iconName: "note", onClick: shareTxt }), button("Obraz PNG", { kind: "primary", iconName: "share", onClick: shareImg }))) });
}
