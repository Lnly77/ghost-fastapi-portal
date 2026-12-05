"use strict";

const DAYS_AHEAD = 14;
const RETRY_MS = 5000;
const MAX_RETRIES = 12;
const PLAN_KEY = "schedule.plan";
const GROUP_KEY = "schedule.group";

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

function readStored(key) {
  try { return localStorage.getItem(key) || ""; } catch (e) { return ""; }
}

function store(key, value) {
  try { localStorage.setItem(key, value); } catch (e) { /* storage unavailable */ }
}

// Keep the plan and group in the address so the page can be shared as a link.
function syncAddress(plan, group) {
  try {
    const page = new URL(window.location.href);
    plan ? page.searchParams.set("plan", plan) : page.searchParams.delete("plan");
    group ? page.searchParams.set("group", group) : page.searchParams.delete("group");
    window.history.replaceState(null, "", page);
  } catch (e) { /* address cannot be updated */ }
}

async function requestSchedule(url) {
  const response = await fetch(url);
  if (response.ok) return { data: await response.json() };
  let detail = "";
  try { detail = (await response.json()).detail; } catch (e) { /* no JSON body */ }
  return { status: response.status, detail: typeof detail === "string" ? detail : "" };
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
  if (!ui.plan) {
    ui.days.replaceChildren();
    setMeta(ui, "");
    setStatus(ui, "Wpisz numer lub link swojego planu z harmonogramy.ideis.pl, aby zobaczyć zajęcia.", false);
    return;
  }

  const url = new URL("/api/v1/schedule", (window.APP_CONFIG && window.APP_CONFIG.apiBase) || window.location.origin);
  url.searchParams.set("schedule", ui.plan);
  url.searchParams.set("days", String(DAYS_AHEAD));
  if (ui.group) url.searchParams.set("group", ui.group);

  if (attempt === 0) setStatus(ui, "Ładowanie planu…", false);

  let result;
  try {
    result = await requestSchedule(url);
  } catch (err) {
    result = { status: 0, detail: "" };
  }
  if (seq !== ui.seq) return;   // A newer request replaced this one.

  if (!result.data) {
    ui.days.replaceChildren();
    setMeta(ui, "");
    const fallback = result.status ? "Nie udało się pobrać planu (błąd " + result.status + ")." : "Nie udało się połączyć z serwerem planu zajęć. Spróbuj ponownie za chwilę.";
    setStatus(ui, result.detail || fallback, true);
    return;
  }
  const data = result.data;

  const groupsKey = data.groups.join("|");
  if (groupsKey !== ui.groupsKey) {
    ui.groupsKey = groupsKey;
    fillGroups(ui.select, data.groups, ui.group);
  }
  if (ui.group && data.groups.length && !data.groups.includes(ui.group)) {
    ui.group = "";   // The remembered group does not exist in this plan.
    syncAddress(ui.plan, "");
    loadSchedule(ui, 0);
    return;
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
  const planInput = document.getElementById("plan-id");
  const params = new URLSearchParams(window.location.search);
  const ui = {
    select,
    meta: document.getElementById("plan-meta"),
    status: document.getElementById("plan-status"),
    days: document.getElementById("plan-days"),
    plan: (params.get("plan") || readStored(PLAN_KEY)).trim(),
    group: params.get("group") || readStored(GROUP_KEY),
    groupsKey: null,
    seq: 0,
  };
  planInput.value = ui.plan;

  const reload = () => {
    const plan = planInput.value.trim();
    if (plan !== ui.plan) {      // Another plan has other groups.
      ui.plan = plan;
      ui.group = "";
      ui.groupsKey = null;
      fillGroups(select, [], "");
    } else {
      ui.group = select.value;
    }
    store(PLAN_KEY, ui.plan);
    store(GROUP_KEY, ui.group);
    syncAddress(ui.plan, ui.group);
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
