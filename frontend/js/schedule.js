"use strict";

const DAYS_AHEAD = 14;
const RETRY_MS = 5000;
const MAX_RETRIES = 12;
const STORAGE_KEY = "schedule.group";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function groupByDay(items) {
  const days = new Map();
  for (const item of items) {
    if (!days.has(item.date)) days.set(item.date, []);
    days.get(item.date).push(item);
  }
  return days;
}

function formatDay(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const text = new Intl.DateTimeFormat("pl-PL", { weekday: "long", day: "numeric", month: "long" })
    .format(new Date(y, m - 1, d));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function formatUpdated(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("pl-PL", { dateStyle: "short", timeStyle: "short" }).format(date);
}

function readStoredGroup() {
  try { return localStorage.getItem(STORAGE_KEY) || ""; } catch (e) { return ""; }
}

function storeGroup(value) {
  try { localStorage.setItem(STORAGE_KEY, value); } catch (e) { /* storage unavailable */ }
}

function renderDays(container, items) {
  const cards = [];
  for (const [date, lessons] of groupByDay(items)) {
    const card = el("article", "day");
    const title = el("h3");
    const time = el("time", "", formatDay(date));
    time.dateTime = date;
    title.append(time);

    const list = el("ul", "lessons");
    for (const lesson of lessons) {
      const row = el("li");
      row.append(el("span", "hours", `${lesson.time_from}–${lesson.time_to}`), el("span", "what", lesson.subject));
      const details = [lesson.room, lesson.group, lesson.notes].filter(Boolean).join(" · ");
      if (details) row.append(el("span", "room", details));
      list.append(row);
    }
    card.append(title, list);
    cards.push(card);
  }
  container.replaceChildren(...cards);
}

function fillGroups(select, groups, selected) {
  const options = [el("option", "", "Wszystkie grupy")];
  options[0].value = "";
  for (const name of groups) {
    const option = el("option", "", name);
    option.value = name;
    options.push(option);
  }
  select.replaceChildren(...options);
  select.value = groups.includes(selected) ? selected : "";
}

function setStatus(ui, text, isError) {
  ui.status.hidden = !text;
  ui.status.textContent = text || "";
  ui.status.className = isError ? "status error" : "status";
}

function setMeta(ui, text) {
  ui.meta.textContent = text;
}

async function loadSchedule(ui, attempt) {
  const seq = ++ui.seq;
  const url = new URL("/api/v1/schedule", (window.APP_CONFIG && window.APP_CONFIG.apiBase) || window.location.origin);
  url.searchParams.set("days", String(DAYS_AHEAD));
  if (ui.group) url.searchParams.set("group", ui.group);

  if (attempt === 0) setStatus(ui, "Ładowanie planu…", false);

  let data;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error("HTTP " + response.status);
    data = await response.json();
  } catch (err) {
    if (seq !== ui.seq) return;
    ui.days.replaceChildren();
    setMeta(ui, "");
    setStatus(ui, "Nie udało się połączyć z serwerem planu zajęć. Spróbuj ponownie za chwilę.", true);
    return;
  }
  if (seq !== ui.seq) return;   // A newer request replaced this one.

  const groupsKey = data.groups.join("|");
  if (groupsKey !== ui.groupsKey) {
    ui.groupsKey = groupsKey;
    fillGroups(ui.select, data.groups, ui.group);
  }

  if (data.status === "loading") {
    ui.days.replaceChildren();
    if (attempt >= MAX_RETRIES) {
      setStatus(ui, "Pobieranie planu trwa zbyt długo. Odśwież stronę za chwilę.", true);
      return;
    }
    setMeta(ui, "");
    setStatus(ui, "Pobieranie planu z serwisu uczelni, to może potrwać chwilę…", false);
    setTimeout(() => { if (seq === ui.seq) loadSchedule(ui, attempt + 1); }, RETRY_MS);
    return;
  }

  if (data.status === "error") {
    ui.days.replaceChildren();
    setMeta(ui, "");
    setStatus(ui, "Plan jest chwilowo niedostępny" + (data.error ? ": " + data.error : "."), true);
    return;
  }

  renderDays(ui.days, data.items);
  setStatus(ui, data.items.length ? "" : "Brak zajęć w najbliższych dwóch tygodniach dla wybranej grupy.", false);
  let meta = data.updated_at ? "Zaktualizowano: " + formatUpdated(data.updated_at) : "";
  if (data.error) meta += " (ostatnie odświeżenie nie powiodło się, dane mogą być nieaktualne)";
  setMeta(ui, meta);
}

function init() {
  const select = document.getElementById("group");
  const ui = {
    select,
    meta: document.getElementById("plan-meta"),
    status: document.getElementById("plan-status"),
    days: document.getElementById("plan-days"),
    group: readStoredGroup(),
    groupsKey: null,
    seq: 0,
  };
  const reload = () => {
    ui.group = select.value;
    storeGroup(ui.group);
    loadSchedule(ui, 0);
  };
  select.addEventListener("change", reload);
  select.closest("form").addEventListener("submit", (event) => {
    event.preventDefault();
    reload();
  });
  loadSchedule(ui, 0);
}

if (typeof document !== "undefined" && document.getElementById("plan-days")) init();
