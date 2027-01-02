// application state, storage, data loading and screen switching
import { fetchNews, fetchSchedule, sendReport } from "../api.js";
import { EMPTY_DIFF, diffSchedules, lessonKey } from "../lib/changes.js";
import { decodeBytes, parseCsv } from "../lib/csv.js";
import { addDays, endOf, iso, monthStart, startOf, weekStart } from "../lib/dates.js";
import { applyMarks, dropPastMarks, matches, moveMark, removeMark, upsertMark } from "../lib/marks.js";
import { sortLessons } from "../lib/periods.js";
import { parsePlanId } from "../lib/plan.js";
import { filterBySubgroups } from "../lib/subgroups.js";
import { lessonType } from "../lib/types.js";
import { load, remove, save } from "../lib/store.js";
import { cx, h, icon, mount, nextFrame } from "./dom.js";
import { buildNews, buildReport } from "./info-views.js";
import { typeStyle } from "./lesson.js";
import { buildMarks } from "./marks-view.js";
import { buildPlan } from "./plan-view.js";
import { createSheetHost, openChangesSheet, openLessonSheet, openMarkSheet, openSettingsSheet, openShareSheet } from "./sheets.js";
import { buildStats } from "./stats-view.js";

const ROUTES = [["plan", "Plan", "calendar"], ["stats", "Statystyki", "chart"], ["marks", "Znaczniki", "flag"], ["news", "Aktualności", "news"], ["report", "Zgłoś błąd", "alert"]];
const BUILDERS = { plan: buildPlan, stats: buildStats, marks: buildMarks, news: buildNews, report: buildReport };
const POLL_MS = 3000;
const MAX_POLLS = 20;

export function createApp(deps = {}) {
  const now = deps.now || (() => new Date());
  const later = deps.later || ((fn, ms) => setTimeout(fn, ms));
  const sleep = deps.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const doc = deps.document || document;
  const el = (id) => doc.getElementById(id);

  const withKeys = (items) => items.map((l) => ({ ...l, key: lessonKey(l) }));
  const todayIso = () => iso(now());

  const state = {
    route: "plan", period: load("period", "week"), sourceType: "api", planKey: "",
    raw: [], savedAt: 0, serverUpdated: null, seen: null,
    marks: load("marks", []), subgroups: {}, colors: load("colors", {}), includeLectures: load("lectures", true),
    weekAnchor: todayIso(), dayAnchor: todayIso(), statsRange: "week", statsAnchor: todayIso(), statsSelected: null,
    message: null, refreshing: false, news: { status: "idle", posts: [], error: "" },
  };
  const app = { state, d: null, sheets: null, expanded: new Set() };
  app.news = state.news;
  let current = null;
  let chrome = null;
  let pending = { grid: "cascade" };
  let bannerAnimate = false;
  let syncButtons = [];
  let syncing = false;

  // ---------- derived data
  function derive() {
    const today = todayIso();
    const filtered = filterBySubgroups(state.raw, state.subgroups);
    const lessons = sortLessons(applyMarks(filtered, state.marks));
    const seen = state.seen ? filterBySubgroups(state.seen, state.subgroups) : null;
    app.d = { today, now: now(), lessons, diff: seen ? diffSchedules(seen, filtered, today) : EMPTY_DIFF };
  }
  app.lessonCtx = () => ({ diff: app.d.diff, colors: state.colors, now: app.d.now, expanded: app.expanded, openMark: (l) => app.openMark(l), startOf, endOf });
  app.typeOf = (lesson) => lessonType(lesson);
  app.typeStyle = (lesson) => typeStyle(lesson, state.colors);
  app.takeAnimation = () => { const a = pending; pending = {}; return a; };
  app.takeBannerAnimation = () => { const v = bannerAnimate; bannerAnimate = false; return v; };
  app.registerSync = (button) => { syncButtons.push(button); if (state.refreshing) button.classList.add("loading"); };
  app.requestRender = () => renderView();
  app.knownSubjects = () => [...new Set([...state.raw.map((l) => l.subject), ...state.marks.map((m) => m.subject)])].sort((a, b) => a.localeCompare(b));

  // ---------- storage
  const keyOf = (name) => `${name}.${state.planKey || "none"}`;
  function loadSource() {
    state.raw = []; state.seen = null; state.subgroups = {}; state.savedAt = 0; state.serverUpdated = null;
    if (!state.planKey) return;
    const cache = load(keyOf("cache"), null);
    if (cache && Array.isArray(cache.lessons)) { state.raw = withKeys(cache.lessons); state.savedAt = cache.savedAt || 0; state.serverUpdated = cache.serverUpdated || null; }
    const seen = load(keyOf("seen"), null);
    state.seen = Array.isArray(seen) ? withKeys(seen) : null;
    state.subgroups = load(keyOf("subgroups"), {});
  }
  const stripKeys = (items) => items.map(({ key, mark, ...rest }) => rest);
  function saveCache() { save(keyOf("cache"), { savedAt: state.savedAt, serverUpdated: state.serverUpdated, lessons: stripKeys(state.raw) }); }
  function saveSeen() { save(keyOf("seen"), state.seen ? stripKeys(state.seen) : null); }
  function saveSource() { save("source", { type: state.sourceType, plan: state.planKey }); }
  function syncAddress() {
    try {
      const url = new URL(globalThis.location.href);
      if (state.sourceType === "api" && state.planKey) url.searchParams.set("plan", state.planKey); else url.searchParams.delete("plan");
      url.searchParams.delete("group");
      globalThis.history.replaceState(null, "", url);
    } catch (e) { /* address cannot be changed */ }
  }

  // ---------- toasts
  app.toast = (text) => {
    const box = el("toasts");
    if (!box) return;
    const node = h("div", { class: "toast" }, text);
    box.append(node);
    later(() => node.classList.add("out"), 2300);
    later(() => node.remove(), 2700);
  };

  // ---------- fresh data
  function applyFresh(data) {
    const before = app.d ? app.d.diff.count : 0;
    state.raw = withKeys(data.items);
    state.savedAt = now().getTime();
    state.serverUpdated = data.updated_at || null;
    saveCache();
    if (!state.seen) { state.seen = state.raw.slice(); saveSeen(); }
    derive();
    if (before === 0 && app.d.diff.count > 0) bannerAnimate = true;
  }

  async function sync({ force = false } = {}) {
    if (state.sourceType !== "api" || !state.planKey || syncing) return;
    syncing = true;
    const hadData = state.raw.length > 0;
    state.refreshing = true;
    syncButtons.forEach((b) => b.setBusy && b.setBusy(true));
    if (!state.raw.length) { state.message = { kind: "loading", text: "Pobieram plan z harmonogramu. To może potrwać kilkanaście sekund." }; renderView(); }
    let message = null;
    try {
      let result = await fetchSchedule(state.planKey, { force }, deps.fetch);
      for (let tries = 0; result.ok && (result.data.status === "loading" || result.data.refreshing) && tries < MAX_POLLS; tries++) {
        await sleep(POLL_MS);
        result = await fetchSchedule(state.planKey, {}, deps.fetch);
      }
      if (!result.ok) {
        message = { kind: "error", text: result.detail || `Serwer zwrócił błąd (HTTP ${result.status}).` };
      } else if (result.data.status === "ready") {
        applyFresh(result.data);
        if (!hadData) pending = { grid: "cascade" };   // first data on screen: play the cascade now
        if (result.data.error) message = { kind: "warn", text: "Ostatnie odświeżenie planu nie powiodło się. Pokazuję zapisane dane." };
      } else if (result.data.status === "error") {
        message = { kind: "error", text: `Plan jest chwilowo niedostępny${result.data.error ? `: ${result.data.error}` : "."}${state.raw.length ? " Pokazuję zapisaną wersję." : ""}` };
      } else {
        message = { kind: "error", text: "Pobieranie planu trwa zbyt długo. Spróbuj ponownie za chwilę." };
      }
    } catch (error) {
      message = { kind: "offline", text: state.raw.length ? "Brak połączenia. Pokazuję zapisany plan." : "Brak połączenia i brak zapisanego planu." };
    }
    syncing = false;
    state.refreshing = false;
    state.message = message;
    renderView();
    chrome.update();
    syncButtons.forEach((b) => b.setBusy && b.setBusy(false));
  }
  app.sync = sync;
  app.submitReport = (payload) => sendReport(payload, deps.fetch);
  app.loadNews = async () => {
    if (state.news.status === "loading" || state.news.status === "ready") return;
    state.news.status = "loading";
    state.news.error = "";
    if (state.route === "news") renderView();
    try {
      state.news.posts = await fetchNews(deps.fetch);
      state.news.status = "ready";
    } catch (error) {
      state.news.status = "error";
      state.news.error = error instanceof Error ? error.message : "Nie udało się pobrać aktualności.";
    }
    if (state.route === "news") renderView();
  };

  // ---------- chrome: top bar and bottom navigation are built once
  function buildChrome() {
    const navItems = ROUTES.map(([id, label, iconName]) =>
      h("button", { type: "button", class: "pill nav-pill", dataset: { route: id }, onclick: () => app.go(id) }, icon(iconName), label));
    const changesLabel = h("span", {}, "");
    const dot = h("span", { class: "alert-dot", "aria-hidden": "true" });
    const changes = h("button", { type: "button", class: "pill changes-pill", hidden: true, onclick: () => app.openChanges() }, icon("bell"), changesLabel, dot);
    const settings = h("button", { type: "button", class: "icon-btn settings-btn", "aria-label": "Ustawienia", onclick: () => app.openSettings() }, icon("sliders"));
    mount(el("topbar"),
      h("div", { class: "topbar-inner" },
        h("a", { class: "brand", href: "#plan", "aria-label": "Plan zajęć — Uniwersytet DSW" },
          h("img", { class: "brand-logo", src: "assets/ideis-logo.png", alt: "ideis Uniwersytet DSW" })),
        h("nav", { class: "nav", "aria-label": "Główna nawigacja" }, navItems),
        h("div", { class: "top-actions" }, changes, settings)));
    const tabs = ROUTES.map(([id, label, iconName]) =>
      h("button", { type: "button", class: "tab-btn", dataset: { route: id }, onclick: () => app.go(id) }, icon(iconName), h("span", {}, label)));
    mount(el("bottomnav"), h("div", { class: "bottom-inner", style: { "--n": String(ROUTES.length), "--i": "0" } }, h("span", { class: "tab-glider", "aria-hidden": "true" }), tabs));
    return {
      dim() { dot.classList.add("off"); },
      update() {
        navItems.forEach((n, i) => { const on = ROUTES[i][0] === state.route; n.classList.toggle("active", on); if (on) n.setAttribute("aria-current", "page"); else n.removeAttribute("aria-current"); });
        tabs.forEach((n, i) => { const on = ROUTES[i][0] === state.route; n.classList.toggle("active", on); if (on) n.setAttribute("aria-current", "page"); else n.removeAttribute("aria-current"); });
        el("bottomnav").firstChild.style.setProperty("--i", String(ROUTES.findIndex(([id]) => id === state.route)));
        const count = app.d ? app.d.diff.count : 0;
        changes.hidden = count === 0;
        if (count > 0) dot.classList.remove("off");
        changesLabel.textContent = `Zmiany · ${count}`;
      },
    };
  }

  // ---------- rendering
  function renderView() {
    derive();
    const view = BUILDERS[state.route](app);
    current = view;
    mount(el("view"), view.node);
    if (chrome) chrome.update();
  }

  app.go = (route) => {
    if (!BUILDERS[route] || route === state.route) return;
    state.route = route;
    pending = route === "plan" ? { grid: "cascade" } : {};
    if (doc.defaultView && doc.defaultView.location && doc.defaultView.location.hash !== `#${route}`) { try { doc.defaultView.location.hash = route; } catch (e) { /* no location */ } }
    chrome.update();
    later(() => { renderView(); if (route === "news") app.loadNews(); }, 120);   // lets the nav glider finish first
  };

  // ---------- plan view actions
  app.setPeriod = (period) => { state.period = period; save("period", period); pending = { panel: "fade" }; later(() => renderView(), 200); };
  app.shiftWeek = (n) => { state.weekAnchor = addDays(weekStart(state.weekAnchor), 7 * n); state.dayAnchor = state.weekAnchor; pending = { grid: n > 0 ? "slide-left" : "slide-right" }; renderView(); };
  app.goToday = () => { const forward = weekStart(todayIso()) > weekStart(state.weekAnchor); state.weekAnchor = todayIso(); state.dayAnchor = todayIso(); pending = { grid: forward ? "slide-left" : "slide-right" }; renderView(); };
  app.selectDay = (date) => { state.dayAnchor = date; };

  // ---------- stats actions
  app.setStatsRange = (range) => { state.statsRange = range; state.statsSelected = null; later(() => renderView(), 200); };
  app.shiftStats = (n) => {
    state.statsAnchor = state.statsRange === "week" ? addDays(weekStart(state.statsAnchor), 7 * n) : monthStart(addDays(monthStart(state.statsAnchor), n > 0 ? 32 : -1));
    state.statsSelected = null;
    renderView();
  };
  app.setIncludeLectures = (on) => { state.includeLectures = on; save("lectures", on); };

  // ---------- sheets
  app.openLesson = (lesson) => openLessonSheet(app, lesson);
  app.openMark = (lesson) => openMarkSheet(app, { lesson });
  app.editMark = (mark) => openMarkSheet(app, { mark });
  app.newMark = () => openMarkSheet(app, {});
  app.openChanges = () => openChangesSheet(app);
  app.openSettings = (section) => openSettingsSheet(app, section);
  app.openShare = (tab) => openShareSheet(app, tab);

  // ---------- marks
  function flash(mark) {
    const keys = app.d.lessons.filter((l) => matches(mark, l)).map((l) => l.key);
    const view = el("view");
    if (!view.querySelectorAll) return;
    for (const node of view.querySelectorAll("[data-key]")) {
      if (keys.includes(node.getAttribute("data-key"))) { node.classList.add("flash"); later(() => node.classList.remove("flash"), 1000); }
    }
  }
  app.saveMark = (mark) => {
    state.marks = upsertMark(state.marks, mark);
    save("marks", state.marks);
    renderView();
    flash(mark);
    app.toast("Znacznik zapisany.");
  };
  app.deleteMark = (mark) => { state.marks = removeMark(state.marks, mark.id); save("marks", state.marks); renderView(); app.toast("Znacznik usunięty."); };
  app.moveMark = (mark, date, time) => { state.marks = moveMark(state.marks, mark.id, date, time); save("marks", state.marks); renderView(); app.toast("Znacznik przeniesiony."); };

  // ---------- changes
  app.markSeen = () => {
    const banner = el("changes-banner");
    const commit = () => { state.seen = state.raw.slice(); saveSeen(); renderView(); app.toast("Zmiany oznaczone jako widziane."); };
    chrome.dim();
    if (banner) { banner.classList.add("closing"); later(commit, 320); } else commit();
  };

  // ---------- settings actions
  app.setSubgroups = (selection) => { state.subgroups = selection; save(keyOf("subgroups"), selection); renderView(); };
  app.setColor = (type, hex) => { state.colors = { ...state.colors, [type]: hex }; save("colors", state.colors); renderView(); };
  app.resetColors = () => { state.colors = {}; save("colors", {}); renderView(); };
  app.clearPlan = () => { remove(keyOf("cache")); remove(keyOf("seen")); remove(keyOf("subgroups")); loadSource(); state.raw = []; state.message = null; renderView(); app.toast("Zapisany plan usunięty."); };
  app.applySource = (text) => {
    const id = parsePlanId(text);
    if (id === null) return;
    state.sourceType = "api"; state.planKey = String(id); state.message = null;
    saveSource(); loadSource(); syncAddress();
    pending = { grid: "cascade" };
    renderView();
    sync();
  };

  function importLessons(lessons, name) {
    state.sourceType = "csv"; state.planKey = "csv"; state.message = null;
    saveSource(); loadSource();
    state.raw = withKeys(lessons); state.savedAt = now().getTime(); state.serverUpdated = null;
    saveCache();
    if (!state.seen) { state.seen = state.raw.slice(); saveSeen(); }
    syncAddress();
    pending = { grid: "cascade" };
    renderView();
    app.toast(`Zaimportowano ${lessons.length} zajęć z pliku ${name}.`);
  }
  app.importLessons = importLessons;
  app.pickCsv = () => {
    const pick = deps.pickFile || (() => new Promise((resolve) => {
      const input = h("input", { type: "file", accept: ".csv,text/csv,text/plain", hidden: true });
      input.addEventListener("change", () => resolve(input.files && input.files[0]));
      doc.body.append(input);
      input.click();
      later(() => input.remove(), 60000);
    }));
    pick().then(async (file) => {
      if (!file) return;
      const lessons = parseCsv(decodeBytes(new Uint8Array(await file.arrayBuffer())));
      if (!lessons.length) { app.toast("Nie znaleziono zajęć w tym pliku."); return; }
      app.sheets.close();
      importLessons(lessons, file.name);
    }).catch(() => app.toast("Nie udało się odczytać pliku."));
  };

  // ---------- clock
  let renderedDay = todayIso();
  app.tick = () => {
    if (todayIso() !== renderedDay) { renderedDay = todayIso(); state.weekAnchor = todayIso(); state.dayAnchor = todayIso(); renderView(); return; }
    if (current && current.tick) current.tick(now());
  };

  // ---------- start
  app.init = () => {
    app.sheets = createSheetHost(el("sheets"));
    state.marks = dropPastMarks(Array.isArray(state.marks) ? state.marks : [], todayIso());
    save("marks", state.marks);

    const saved = load("source", null);
    const params = new URLSearchParams((globalThis.location && globalThis.location.search) || "");
    const fromUrl = parsePlanId(params.get("plan") || "");
    if (fromUrl !== null) { state.sourceType = "api"; state.planKey = String(fromUrl); }
    else if (saved && saved.type === "csv") { state.sourceType = "csv"; state.planKey = "csv"; }
    else if (saved && saved.plan) { state.sourceType = "api"; state.planKey = String(saved.plan); }
    saveSource();
    loadSource();

    const hash = ((globalThis.location && globalThis.location.hash) || "").replace("#", "");
    if (BUILDERS[hash]) state.route = hash;
    if (globalThis.addEventListener) globalThis.addEventListener("hashchange", () => { const r = globalThis.location.hash.replace("#", ""); if (BUILDERS[r] && r !== state.route) app.go(r); });

    chrome = buildChrome();
    renderView();
    if (state.route === "news") app.loadNews();
    nextFrame(() => doc.body && doc.body.classList.add("ready"));
    sync();
    if (!deps.noTimer) setInterval(app.tick, 30000);
    return app;
  };
  return app;
}
