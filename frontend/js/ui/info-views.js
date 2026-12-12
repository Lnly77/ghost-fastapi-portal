// news and report-form screens (content comes from Ghost and the reports API later)
import { h } from "./dom.js";

export function buildNews() {
  const card = (title, text) => h("article", { class: "card" }, h("h3", {}, title), h("p", {}, text));
  return {
    node: h("section", { class: "view news", "aria-labelledby": "news-title" },
      h("div", { class: "titlebar" }, h("div", { class: "title-text" }, h("h1", { id: "news-title" }, "Aktualności"), h("p", { class: "subline" }, "Miejsce na wpisy z Ghost Content API."))),
      h("div", { class: "news-grid" },
        card("Tytuł wpisu z Ghosta", "Krótki opis wpisu pobrany z CMS."),
        card("Jak korzystać z portalu", "Instrukcja dla studentów, redagowana w Ghost."),
        card("Zmiany w planie", "Informacje o odwołanych i przeniesionych zajęciach."))),
    tick: () => {},
  };
}

export function buildReport() {
  const field = (id, label, attrs = {}, tag = "input", wide = false) =>
    h("div", { class: wide ? "field wide" : "field" }, h("label", { for: id }, label), h(tag, { id, name: attrs.name, ...attrs }));
  return {
    node: h("section", { class: "view report", "aria-labelledby": "report-title" },
      h("div", { class: "titlebar" }, h("div", { class: "title-text" }, h("h1", { id: "report-title" }, "Zgłoś błąd w planie"), h("p", { class: "subline" }, "Formularz zostanie połączony z API (FastAPI)."))),
      h("form", { class: "report-form card", action: "#report", method: "post" },
        field("r-group", "Grupa", { name: "group", type: "text", required: true, minlength: "2", maxlength: "60" }),
        field("r-date", "Data zajęć", { name: "lesson_date", type: "date", required: true }),
        field("r-subject", "Przedmiot", { name: "subject", type: "text", required: true, minlength: "2", maxlength: "200" }),
        field("r-email", "E-mail (opcjonalnie)", { name: "email", type: "email", maxlength: "120" }),
        field("r-message", "Opis błędu", { name: "message", rows: "4", required: true, minlength: "10", maxlength: "1000" }, "textarea", true),
        h("div", { class: "field actions" }, h("button", { type: "submit", class: "btn btn-primary", disabled: true }, "Wyślij zgłoszenie")))),
    tick: () => {},
  };
}
