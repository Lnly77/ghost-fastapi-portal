// screen with exam and test marks, personal notes and exams found in the schedule
import { dayMonth, shortDate, weekdayName } from "../lib/dates.js";
import { isApplied, sortMarks } from "../lib/marks.js";
import { importantItems } from "../lib/share.js";
import { h, icon } from "./dom.js";
import { button } from "./widgets.js";

const KIND_LABEL = { exam: "Egzamin", quiz: "Kolokwium" };

export function buildMarks(app) {
  const { state, d } = app;
  const marks = sortMarks(state.marks);
  const fromPlan = importantItems(d.lessons, [], d.today);   // exams and quizzes named in the schedule itself

  const dateBox = (date) => h("div", { class: "mark-date" }, h("b", {}, String(Number(date.slice(8)))), h("span", {}, shortDate(date).split(" ")[1]));

  const markCard = (mark) => {
    const applied = isApplied(mark, d.lessons);
    const pill = mark.kind ? h("span", { class: `chip chip-type kind-${mark.kind}` }, KIND_LABEL[mark.kind]) : null;
    return h("article", { class: "mark-card" },
      dateBox(mark.date),
      h("div", { class: "mark-main" },
        h("p", { class: "mark-subject" }, mark.subject),
        h("p", { class: "muted" }, `${weekdayName(mark.date)}, ${dayMonth(mark.date)}${mark.timeFrom ? `, ${mark.timeFrom}` : ""}`),
        h("p", { class: "mark-tags" }, pill, mark.note ? h("span", { class: "mark-pill" }, icon("flag"), mark.note) : null,
          h("span", { class: "muted" }, applied ? "Zastosowano w planie" : "Czeka na pojawienie się zajęć"))),
      h("div", { class: "mark-actions" },
        h("button", { type: "button", class: "icon-btn", "aria-label": `Edytuj znacznik: ${mark.subject}`, onclick: () => app.editMark(mark) }, icon("edit")),
        h("button", { type: "button", class: "icon-btn", "aria-label": `Usuń znacznik: ${mark.subject}`, onclick: () => app.deleteMark(mark) }, icon("trash"))));
  };

  const planCard = (item) => h("article", { class: "mark-card plain" },
    dateBox(item.date),
    h("div", { class: "mark-main" }, h("p", { class: "mark-subject" }, item.subject),
      h("p", { class: "muted" }, `${weekdayName(item.date)}, ${dayMonth(item.date)}${item.timeFrom ? `, ${item.timeFrom}` : ""}`),
      h("p", { class: "mark-tags" }, h("span", { class: `chip chip-type kind-${item.label === "Egzamin" ? "exam" : "quiz"}` }, item.label))));

  return {
    node: h("section", { class: "view marks", "aria-labelledby": "marks-title" },
      h("div", { class: "titlebar" },
        h("div", { class: "title-text" }, h("h1", { id: "marks-title" }, "Egzaminy i kolokwia"), h("p", { class: "subline" }, "Twoje znaczniki i ważne daty z planu")),
        h("div", { class: "filters" },
          button("Dodaj znacznik", { kind: "primary", iconName: "flag", onClick: () => app.newMark() }),
          button("Udostępnij ważne daty", { kind: "soft", iconName: "share", onClick: () => app.openShare("important") }))),
      h("h2", { class: "block-title" }, "Moje znaczniki"),
      marks.length ? h("div", { class: "mark-list" }, marks.map(markCard)) : h("p", { class: "empty-day" }, "Nie masz jeszcze znaczników. Dodaj je z karty zajęć albo tutaj, także z wyprzedzeniem."),
      fromPlan.length ? [h("h2", { class: "block-title" }, "Z planu uczelni"), h("div", { class: "mark-list" }, fromPlan.map(planCard))] : null),
    tick: () => {},
  };
}
