// news and report-form screens
import { h } from "./dom.js";

export function buildNews(app) {
  const content = app.news.status === "loading"
    ? h("p", { class: "card", role: "status", "aria-busy": "true" }, "Pobieram aktualności…")
    : app.news.status === "error"
      ? h("div", { class: "card news-error", role: "alert" },
        h("p", {}, app.news.error),
        h("button", { type: "button", class: "btn", onclick: () => app.loadNews() }, "Spróbuj ponownie"))
      : app.news.posts.length
        ? h("div", { class: "news-grid" }, app.news.posts.map((post) => {
          const title = typeof post.title === "string" && post.title ? post.title : "Bez tytułu";
          const excerpt = typeof post.excerpt === "string" ? post.excerpt : "";
          const url = safePostUrl(post.url);
          const published = formatPublished(post.published_at);
          return h("article", { class: "card news-card" },
            h("h3", {}, url ? h("a", { href: url }, title) : title),
            published ? h("time", { class: "news-date", datetime: post.published_at }, published) : null,
            excerpt ? h("p", {}, excerpt) : null);
        }))
        : h("p", { class: "card" }, "Brak opublikowanych aktualności.");
  return {
    node: h("section", { class: "view news", "aria-labelledby": "news-title" },
      h("div", { class: "titlebar" }, h("div", { class: "title-text" }, h("h1", { id: "news-title" }, "Aktualności"), h("p", { class: "subline" }, "Najnowsze wpisy z Ghost CMS."))),
      content),
    tick: () => {},
  };
}

function safePostUrl(value) {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch (error) {
    return null;
  }
}

function formatPublished(value) {
  if (typeof value !== "string") return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("pl-PL", { dateStyle: "long" }).format(date);
}

export function buildReport(app) {
  const field = (id, label, attrs = {}, tag = "input", wide = false) =>
    h("div", { class: wide ? "field wide" : "field" }, h("label", { for: id }, label), h(tag, { id, name: attrs.name, ...attrs }));
  const submit = h("button", { type: "submit", class: "btn btn-primary" }, "Wyślij zgłoszenie");
  const status = h("p", { class: "report-status", role: "status", "aria-live": "polite", hidden: true });
  const form = h("form", { class: "report-form card", action: "#report", method: "post" },
    field("r-group", "Grupa", { name: "group", type: "text", required: true, minlength: "2", maxlength: "60" }),
    field("r-date", "Data zajęć", { name: "lesson_date", type: "date", required: true }),
    field("r-subject", "Przedmiot", { name: "subject", type: "text", required: true, minlength: "2", maxlength: "200" }),
    field("r-email", "E-mail (opcjonalnie)", { name: "email", type: "email", maxlength: "120" }),
    field("r-message", "Opis błędu", { name: "message", rows: "4", required: true, minlength: "10", maxlength: "1000" }, "textarea", true),
    h("div", { class: "field actions" }, submit),
    status);
  let busy = false;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    submit.disabled = true;
    submit.textContent = "Wysyłanie…";
    status.hidden = true;
    status.textContent = "";
    try {
      const value = (name) => form.querySelector(`[name="${name}"]`).value.trim();
      await app.submitReport({
        group: value("group"),
        lesson_date: value("lesson_date"),
        subject: value("subject"),
        email: value("email"),
        message: value("message"),
      });
      form.querySelectorAll("input, textarea").forEach((input) => { input.value = ""; });
      status.className = "report-status success";
      status.textContent = "Zgłoszenie zostało wysłane. Dziękujemy.";
    } catch (error) {
      status.className = "report-status error";
      status.textContent = `Nie udało się wysłać zgłoszenia. ${error.message}`;
    } finally {
      status.hidden = false;
      busy = false;
      submit.disabled = false;
      submit.textContent = "Wyślij zgłoszenie";
    }
  });
  return {
    node: h("section", { class: "view report", "aria-labelledby": "report-title" },
      h("div", { class: "titlebar" }, h("div", { class: "title-text" }, h("h1", { id: "report-title" }, "Zgłoś błąd w planie"), h("p", { class: "subline" }, "Opisz problem z zajęciami; zgłoszenie trafi do zespołu portalu."))),
      form),
    tick: () => {},
  };
}
