import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createDocument } from "./fake-dom.js";

const NOW = new Date(2026, 11, 7, 9, 35);   // monday 7 december 2026, 09:35
const later = (fn, ms) => { if (!ms || ms < 1000) fn(); };   // short delays run at once, toasts and flashes stay
const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

const L = (date, from, to, subject, group, room = "", extra = {}) => ({ date, time_from: from, time_to: to, duration: "", group, subject, room, credit: "", notes: "", ...extra });
const G = (suffix) => `Infor. 1st 3sem ${suffix}`;
const LESSONS = [
  L("2026-12-07", "08:00", "09:30", "Tworzenie stron WWW", G("Cw1S"), "B-101"),
  L("2026-12-07", "09:45", "11:15", "Programowanie obiektowe", G("Lab1AS"), "A-12"),
  L("2026-12-07", "09:45", "11:15", "Programowanie obiektowe", G("Lab1BS"), "A-13"),
  L("2026-12-07", "12:00", "13:30", "Angielski", G("Lekt/ANG1S"), "D-1"),
  L("2026-12-08", "12:00", "13:30", "Bazy danych", G("WykS"), "C-3"),
  L("2026-12-09", "10:00", "11:30", "Systemy operacyjne", G("Cw2S"), "B-204"),
  L("2026-12-14", "08:00", "09:30", "Tworzenie stron WWW", G("Cw1S"), "B-101"),
  L("2026-12-21", "08:00", "09:30", "Bazy danych", G("Cw1S"), "C-3"),
];

function mockApi(items = LESSONS, extra = {}) {
  const calls = [];
  const fn = async (url) => {
    calls.push(String(url));
    if (fn.fail) throw new TypeError("offline");
    return { ok: true, status: 200, json: async () => ({ schedule_id: 1196, status: "ready", refreshing: false, items: fn.items || items, groups: [], updated_at: "2026-12-07T08:00:00+00:00", error: null, ...extra }) };
  };
  fn.calls = calls;
  return fn;
}

function boot({ search = "", store = {}, fetch = mockApi(), hash = "", pickFile, config = {} } = {}) {
  const document = createDocument();
  const storage = new Map(Object.entries(store).map(([k, v]) => [`sp.${k}`, JSON.stringify(v)]));
  globalThis.document = document;
  globalThis.localStorage = { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) };
  globalThis.location = { search, hash, href: `http://x/${search}`, origin: "http://x" };
  globalThis.history = { replaceState() {} };
  globalThis.APP_CONFIG = { apiBase: "http://api.test", ghostUrl: "http://ghost.test", ghostContentApiKey: "", ...config };
  globalThis.requestAnimationFrame = (fn) => setTimeout(() => fn(Date.now()), 0);
  return import("../js/ui/app.js").then(({ createApp }) => {
    const app = createApp({ document, now: () => NOW, later, sleep: () => Promise.resolve(), fetch, noTimer: true, pickFile });
    return { app, document, storage, fetch, view: document.getElementById("view"), stored: (k) => JSON.parse(storage.get(`sp.${k}`) || "null"), click: (node) => node.click() };
  });
}

const buttonWith = (root, text) => root.find("button").find((b) => b.text().includes(text));

test("no plan: onboarding is shown and nothing is fetched", async () => {
  const t = await boot();
  t.app.init();
  await tick();
  assert.match(t.view.text(), /Wybierz swój plan/);
  assert.equal(t.fetch.calls.length, 0);
});

test("plan from the address: week grid, today highlight, next lesson and cache", async () => {
  const t = await boot({ search: "?plan=1196" });
  t.app.init();
  await tick();
  assert.match(t.fetch.calls[0], /schedule=1196.*days=400.*past_days=400/);
  assert.equal(t.view.find(".wk-grid").length, 1);
  assert.equal(t.view.find(".wk-day.is-today").length, 1);
  assert.ok(t.view.find(".wk-block").length >= 5);                                 // blocks of the week
  assert.equal(t.view.find(".wk-now").length, 1);                                  // now line is inside 8-18
  assert.match(t.view.find(".next")[0].text(), /Następne zajęcia/);
  assert.match(t.view.find(".roller")[0].getAttribute("aria-label"), /^za 10 min$/);  // 09:35 -> 09:45
  assert.match(t.view.find(".subline")[0].text(), /tydzień 50/);
  assert.equal(t.stored("cache.1196").lessons.length, LESSONS.length);
  assert.equal(t.stored("seen.1196").length, LESSONS.length);                        // first load: nothing to compare yet
  assert.equal(t.view.find(".changes-banner").length, 0);
});

test("manual refresh requests the same full schedule from day and week views", async () => {
  const fetch = mockApi();
  const t = await boot({ search: "?plan=1196", fetch });
  t.app.init();
  await tick();

  for (const period of ["today", "week"]) {
    t.app.setPeriod(period);
    await t.app.sync({ force: true });
    const url = new URL(fetch.calls[fetch.calls.length - 1]);
    assert.equal(url.searchParams.get("days"), "400");
    assert.equal(url.searchParams.get("past_days"), "400");
    assert.equal(url.searchParams.get("refresh"), "true");
    assert.equal(url.searchParams.has("period"), false);
  }
});

test("periods: today list, upcoming day and the semester accordion", async () => {
  const t = await boot({ search: "?plan=1196" });
  t.app.init();
  await tick();
  const seg = t.view.find(".seg-btn");
  t.click(seg.find((b) => b.text() === "Dzisiaj"));
  assert.equal(t.view.find(".wk-grid").length, 0);
  assert.equal(t.view.find(".lesson").length, 4);                                  // 4 lessons today (both Lab groups, nothing filtered)
  t.click(t.view.find(".seg-btn").find((b) => b.text() === "Najbliższe"));
  assert.match(t.view.find(".day-title")[0].text(), /Poniedziałek|Wtorek/);
  t.click(t.view.find(".seg-btn").find((b) => b.text() === "Semestr"));
  assert.equal(t.view.find(".acc").length, 3);                                     // three weeks with lessons
  assert.equal(t.view.find(".acc.open").length, 1);
  const closed = t.view.find(".acc").find((a) => !a.classList.contains("open"));
  t.click(closed.find(".acc-head")[0]);
  assert.ok(closed.classList.contains("open") && closed.find(".lesson").length > 0);   // built lazily on open
});

test("lesson card expands and the details are shown", async () => {
  const t = await boot({ search: "?plan=1196" });
  t.app.init();
  await tick();
  t.click(t.view.find(".seg-btn").find((b) => b.text() === "Dzisiaj"));
  const card = t.view.find(".lesson")[0];
  t.click(card.find(".lesson-head")[0]);
  assert.ok(card.classList.contains("open"));
  assert.equal(card.find(".lesson-head")[0].getAttribute("aria-expanded"), "true");
  assert.match(card.find(".details")[0].text(), /Sala\s*B-101/);
  assert.match(card.find(".details")[0].text(), /Ćwiczenia \(Cw\)/);
});

test("offline: cached plan stays visible with a message; refresh button state", async () => {
  const fetch = mockApi();
  fetch.fail = true;
  const cache = { savedAt: NOW.getTime() - 3600000, serverUpdated: null, lessons: LESSONS };
  const t = await boot({ search: "?plan=1196", store: { "cache.1196": cache, "seen.1196": LESSONS }, fetch });
  t.app.init();
  await tick();
  assert.match(t.view.find(".banner")[0].text(), /Brak połączenia/);
  assert.ok(t.view.find(".wk-block").length >= 5);
  assert.match(t.view.find(".subline")[0].text(), /Zaktualizowano 1 godz\. temu/);

  const empty = await boot({ search: "?plan=1196", fetch });
  empty.app.init();
  await tick();
  assert.match(empty.view.text(), /Brak połączenia i brak zapisanego planu/);
});

test("changes: banner, sheet and 'mark as seen'", async () => {
  const seen = LESSONS.map((l) => ({ ...l }));
  const fresh = LESSONS.filter((l) => l.subject !== "Angielski").map((l) => (l.subject === "Systemy operacyjne" ? { ...l, room: "B-999" } : l));
  fresh.push(L("2026-12-10", "10:00", "11:00", "Nowy projekt", G("Cw1S"), "E-1"));
  const t = await boot({ search: "?plan=1196", store: { "cache.1196": { savedAt: 1, lessons: seen }, "seen.1196": seen }, fetch: mockApi(fresh) });
  t.app.init();
  await tick();
  assert.equal(t.view.find(".changes-banner").length, 1);
  assert.match(t.view.find(".changes-banner")[0].text(), /Zmiany w planie · 3/);        // cancelled + new + room
  assert.ok(t.view.find(".wk-block.ghost").length >= 1);                                // cancelled lesson as a ghost
  assert.ok(t.view.find(".wk-block.changed").length >= 1);
  const topPill = t.document.getElementById("topbar").find(".changes-pill")[0];
  assert.equal(topPill.hidden, false);
  assert.match(topPill.text(), /Zmiany · 3/);

  t.click(buttonWith(t.view, "Pokaż"));
  const sheet = t.document.getElementById("sheets");
  assert.match(sheet.text(), /Odwołane/);
  assert.match(sheet.text(), /Sala: B-204 → B-999/);
  t.click(buttonWith(sheet, "Oznacz jako widziane"));
  assert.equal(t.view.find(".changes-banner").length, 0);
  assert.equal(t.stored("seen.1196").length, fresh.length);
  assert.equal(t.document.getElementById("topbar").find(".changes-pill")[0].hidden, true);
});

test("marks: create from a lesson, type changes, flash, edit, delete and past cleanup", async () => {
  const old = { id: "old", date: "2026-12-01", subject: "Stare", timeFrom: null, kind: "exam", note: "" };
  const t = await boot({ search: "?plan=1196", store: { marks: [old] } });
  t.app.init();
  await tick();
  assert.deepEqual(t.stored("marks"), []);                                              // the past mark is gone

  t.click(t.view.find(".seg-btn").find((b) => b.text() === "Dzisiaj"));
  const card = t.view.find(".lesson").find((c) => c.text().includes("Angielski"));
  t.click(card.find(".lesson-head")[0]);
  t.click(buttonWith(card, "Dodaj znacznik"));
  const sheet = t.document.getElementById("sheets");
  const save = buttonWith(sheet, "Zapisz");
  assert.equal(save.disabled, true);                                                    // needs a kind or a note
  t.click(buttonWith(sheet, "Kolokwium"));
  assert.equal(save.disabled, false);
  const note = sheet.find("#mark-note")[0] || sheet.find("input").find((i) => i.getAttribute("id") === "mark-note");
  note.value = "zabrać laptop";
  note.dispatch("input");
  assert.match(sheet.text(), /13\/40/);
  t.click(save);

  const marks = t.stored("marks");
  assert.equal(marks.length, 1);
  assert.deepEqual([marks[0].kind, marks[0].note, marks[0].subject, marks[0].date], ["quiz", "zabrać laptop", "Angielski", "2026-12-07"]);
  const after = t.view.find(".lesson").find((c) => c.text().includes("Angielski"));
  assert.match(after.text(), /Kolokwium/);                                              // the type chip
  assert.match(after.text(), /zabrać laptop/);                                          // the turquoise pill
  assert.match(t.document.getElementById("toasts").text(), /Znacznik zapisany/);

  t.app.go("marks");
  assert.match(t.view.text(), /Angielski/);
  assert.match(t.view.text(), /Zastosowano w planie/);
  t.click(t.view.find("button").find((b) => (b.getAttribute("aria-label") || "").startsWith("Usuń znacznik")));
  assert.deepEqual(t.stored("marks"), []);
});

test("marks: a mark created in advance for a date without lessons", async () => {
  const t = await boot({ search: "?plan=1196" });
  t.app.init();
  await tick();
  t.app.go("marks");
  t.click(buttonWith(t.view, "Dodaj znacznik"));
  const sheet = t.document.getElementById("sheets");
  const input = (id) => sheet.find("input").find((i) => i.getAttribute("id") === id);
  input("mark-subject").value = "Matematyka";
  input("mark-subject").dispatch("input");
  input("mark-date").value = "2027-01-15";
  input("mark-date").dispatch("change");
  t.click(buttonWith(sheet, "Egzamin"));
  t.click(buttonWith(sheet, "Zapisz"));
  assert.equal(t.stored("marks")[0].date, "2027-01-15");
  assert.match(t.view.text(), /Czeka na pojawienie się zajęć/);
});

test("subgroups: choosing one lab group hides the other", async () => {
  const t = await boot({ search: "?plan=1196" });
  t.app.init();
  await tick();
  t.click(t.view.find(".seg-btn").find((b) => b.text() === "Dzisiaj"));
  assert.equal(t.view.find(".lesson").filter((c) => c.text().includes("Programowanie")).length, 2);
  t.click(t.document.getElementById("topbar").find(".settings-btn")[0]);
  const sheet = t.document.getElementById("sheets");
  const head = sheet.find(".acc-head").find((b) => b.text().includes("Podgrupy"));
  t.click(head);
  t.click(sheet.find(".chip-btn").find((b) => b.text() === "Lab1BS"));
  assert.deepEqual(t.stored("subgroups.1196"), { "Programowanie obiektowe": ["Lab1BS"] });
  assert.equal(t.view.find(".lesson").filter((c) => c.text().includes("Programowanie")).length, 1);
  assert.match(t.view.text(), /A-13/);
  t.click(buttonWith(sheet, "Wyczyść wszystko"));
  assert.equal(t.view.find(".lesson").filter((c) => c.text().includes("Programowanie")).length, 2);
});

test("colors: a changed color is stored and used", async () => {
  const t = await boot({ search: "?plan=1196" });
  t.app.init();
  await tick();
  t.click(t.document.getElementById("topbar").find(".settings-btn")[0]);
  const sheet = t.document.getElementById("sheets");
  t.click(sheet.find(".acc-head").find((b) => b.text().includes("Kolory")));
  const input = sheet.find("input").find((i) => i.getAttribute("aria-label") === "Kolor: Ćwiczenia (Cw)");
  input.value = "#112233";
  input.dispatch("change");
  assert.deepEqual(t.stored("colors"), { Cw: "#112233" });
  assert.ok(t.view.find(".wk-block").some((b) => b._style["--c"] === "#112233"));
});

test("stats: stacked bars, lectures switch, selection and period navigation", async () => {
  const t = await boot({ search: "?plan=1196" });
  t.app.init();
  await tick();
  t.app.go("stats");
  await tick(450);
  assert.equal(t.view.find(".bar-col").length, 7);
  assert.match(t.view.find(".stats-total")[0].text(), /Razem: 9 h$/);       // 5 x 1.5 h, both lab groups counted
  const mondayBar = t.view.find(".bar-col")[0];
  assert.ok(mondayBar.find(".layer").length >= 2);
  assert.equal(mondayBar.find(".layer.bar-cap").length, 1);
  assert.notEqual(mondayBar.find(".layer.bar-cap")[0].style.getPropertyValue("height"), "0%");
  const withLectures = t.view.find(".stats-total")[0].text();

  t.click(t.view.find(".switch")[0]);                                                  // lectures off
  await tick(450);
  assert.equal(t.stored("lectures"), false);
  assert.match(t.view.find(".stats-total")[0].text(), /Razem: 7 h 30 min$/);        // the 1.5 h lecture dropped out
  assert.notEqual(t.view.find(".stats-total")[0].text(), withLectures);

  t.click(mondayBar);
  assert.ok(mondayBar.classList.contains("selected"));
  assert.match(t.view.find(".bar-detail")[0].text(), /Tworzenie stron WWW/);
  t.click(t.view.find("button").find((b) => b.getAttribute("aria-label") === "Następny okres"));
  await tick(30);
  assert.match(t.view.find(".week-label")[0].text(), /14 gru – 20 gru/);
  t.click(t.view.find(".seg-btn").find((b) => b.text() === "Miesiąc"));
  await tick(30);
  assert.match(t.view.find(".week-label")[0].text(), /Grudzień 2026|Styczeń 2027/);
});

test("csv import replaces the source and keeps the plan offline", async () => {
  const bytes = readFileSync(new URL("./data/sample_schedule.csv", import.meta.url));
  const file = { name: "plan.csv", arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
  const t = await boot({ pickFile: async () => file });
  t.app.init();
  await tick();
  t.click(buttonWith(t.view, "Importuj CSV"));
  await tick(30);
  assert.equal(t.app.state.sourceType, "csv");
  assert.equal(t.app.state.raw.length, 3);
  assert.equal(t.stored("cache.csv").lessons.length, 3);
  assert.match(t.view.find(".subline")[0].text(), /Zaimportowano z pliku/);
  assert.equal(t.fetch.calls.length, 0);
  assert.equal(t.stored("source").type, "csv");
});

test("source can be changed in settings, bad input is rejected", async () => {
  const fetch = mockApi();
  const t = await boot({ fetch });
  t.app.init();
  await tick();
  t.click(buttonWith(t.view, "Podaj numer planu"));
  const sheet = t.document.getElementById("sheets");
  const input = sheet.find("input").find((i) => i.getAttribute("id") === "plan-input");
  input.value = "abc";
  t.click(buttonWith(sheet, "Zastosuj"));
  assert.match(sheet.text(), /Wpisz poprawny numer planu/);
  input.value = "https://harmonogramy.ideis.pl/Plany/PlanyTokow/1196";
  t.click(buttonWith(sheet, "Zastosuj"));
  await tick(30);
  assert.equal(t.app.state.planKey, "1196");
  assert.equal(t.stored("source").plan, "1196");
  assert.match(fetch.calls[0], /schedule=1196/);
  assert.ok(t.view.find(".wk-block").length >= 5);
});

test("news screen loads and safely renders posts from Ghost", async () => {
  const calls = [];
  const fetch = async (url) => {
    calls.push(String(url));
    return {
      ok: true,
      json: async () => ({
        posts: [
          { title: "Zmiana planu", excerpt: "Aktualizacja zajęć.", url: "https://ghost.test/zmiana/", published_at: "2026-12-07T10:00:00Z" },
          { title: "<img src=x onerror=alert(1)>", excerpt: "Tekst", url: "javascript:alert(1)", published_at: "not-a-date" },
        ],
      }),
    };
  };
  const t = await boot({ fetch, config: { ghostContentApiKey: "content-key" } });
  t.app.init();
  t.app.go("news");
  await tick();
  assert.match(calls[0], /^http:\/\/ghost\.test\/ghost\/api\/content\/posts\/\?key=content-key/);
  assert.equal(t.view.find(".news-card").length, 2);
  assert.equal(t.view.find(".news-card")[0].find("a")[0].getAttribute("href"), "https://ghost.test/zmiana/");
  assert.equal(t.view.find(".news-card")[1].find("a").length, 0);
  assert.match(t.view.text(), /<img src=x onerror=alert\(1\)>/);
  assert.doesNotMatch(t.view.text(), /Pobieram aktualności/);
});

test("report form posts JSON and reports success or failure", async () => {
  const requests = [];
  let fail = false;
  const fetch = async (url, options) => {
    requests.push({ url: String(url), options });
    return { ok: !fail, status: fail ? 422 : 201, json: async () => ({ id: 8, status: "received" }) };
  };
  const t = await boot({ fetch });
  t.app.init();
  t.app.go("report");
  await tick(30);
  const form = t.view.find(".report-form")[0];
  const values = {
    group: "Infor. 1st 3sem Cw1S",
    lesson_date: "2026-12-07",
    subject: "Tworzenie stron WWW",
    email: "",
    message: "Nieprawidłowa sala zajęć.",
  };
  for (const [name, value] of Object.entries(values)) form.querySelector(`[name="${name}"]`).value = value;
  form.dispatch("submit");
  await tick();
  assert.equal(requests[0].url, "http://api.test/api/v1/reports");
  assert.equal(requests[0].options.method, "POST");
  assert.deepEqual(JSON.parse(requests[0].options.body), values);
  assert.match(form.find(".report-status")[0].text(), /Zgłoszenie zostało wysłane/);
  assert.equal(form.querySelector('[name="message"]').value, "");

  fail = true;
  for (const [name, value] of Object.entries(values)) form.querySelector(`[name="${name}"]`).value = value;
  form.dispatch("submit");
  await tick();
  assert.match(form.find(".report-status")[0].text(), /HTTP 422/);
  assert.equal(form.find("button")[0].disabled, false);
});

test("every screen builds and the navigation follows the route", async () => {
  const t = await boot({ search: "?plan=1196" });
  t.app.init();
  await tick();
  for (const route of ["stats", "marks", "news", "report", "plan"]) {
    t.app.go(route);
    await tick(30);
    assert.equal(t.app.state.route, route);
    assert.ok(t.view.text().length > 10, route);
    const active = t.document.getElementById("topbar").find(".nav-pill.active")[0];
    assert.ok(active.dataset.route === route, route);
  }
  assert.equal(t.document.getElementById("bottomnav").firstChild.style.getPropertyValue("--i"), "0");
});

test("phone day strip: selecting a day moves the glider and swaps the list", async () => {
  const t = await boot({ search: "?plan=1196" });
  t.app.init();
  await tick();
  const strip = t.view.find(".strip")[0];
  assert.equal(strip.style.getPropertyValue("--sel"), "0");                              // monday is today
  const wednesday = strip.find(".strip-day")[2];
  t.click(wednesday);
  assert.equal(strip.style.getPropertyValue("--sel"), "2");
  assert.equal(wednesday.getAttribute("aria-selected"), "true");
  assert.equal(strip.find(".strip-day")[0].getAttribute("aria-selected"), "false");
  const pane = t.view.find(".day-holder")[0];
  assert.match(pane.text(), /Systemy operacyjne/);
  assert.equal(pane.find(".day-pane")[0].classList.contains("slide-left"), true);
  assert.equal(wednesday.find(".strip-dot").length, 1);                                  // one lesson that day
});
