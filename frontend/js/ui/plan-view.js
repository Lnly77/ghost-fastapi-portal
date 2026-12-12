import { addDays, dayMonth, formatDuration, fullDate, isoWeek, relativeAge, shortDate, startOf, endOf, weekStart, weekdayName, weekdayShort, parseIso, toMin, fromMin } from "../lib/dates.js";
import { hourRange, layoutDay } from "../lib/layout.js";
import { countdownText, isImminent, nextLesson, progressOf } from "../lib/next.js";
import { groupByDate, selectPeriod } from "../lib/periods.js";
import { cx, h, icon, mount, nextFrame } from "./dom.js";
import { ghostCard, lessonCard, markPill, typeStyle } from "./lesson.js";
import { lessonMinutes } from "../lib/dates.js";
import { button, roller, segmented, syncButton } from "./widgets.js";

const PERIOD_OPTIONS = [["today", "Dzisiaj"], ["week", "Tydzień"], ["upcoming", "Najbliższe"], ["semester", "Semestr"]];

export function buildPlan(app) {
  const { state, d } = app;
  const live = [];
  const lctx = app.lessonCtx();
  const anim = app.takeAnimation();

  const lessonsOn = (date) => d.lessons.filter((l) => l.date === date);
  const ghostsOn = (date) => d.diff.ghosts.filter((g) => g.lesson.date === date);

  // ---- one day: header + cards
  function daySection(date, { compact = false } = {}) {
    const items = [
      ...lessonsOn(date).map((l) => ({ at: l.time_from, node: lessonCard(l, lctx) })),
      ...ghostsOn(date).map((g) => ({ at: g.lesson.time_from, node: ghostCard(g, lctx) })),
    ].sort((a, b) => a.at.localeCompare(b.at));
    const isToday = date === d.today;
    return h("section", { class: cx("day", isToday && "is-today") },
      h("h3", { class: "day-title" },
        h("time", { datetime: date }, `${cap(weekdayName(date))}, ${dayMonth(date)}`),
        isToday ? h("span", { class: "pulse-dot", "aria-hidden": "true" }) : null,
        isToday ? h("span", { class: "today-tag" }, "Dziś") : null),
      items.length ? h("div", { class: "day-items" }, items.map((i) => i.node)) : h("p", { class: "empty-day" }, compact ? "Brak zajęć" : "Brak zajęć w tym dniu"));
  }

  // ---- countdown card
  function nextCard() {
    const found = nextLesson(d.lessons, d.now);
    if (!found) {
      return h("article", { class: "next next-empty" }, h("p", { class: "next-label" }, "Następne zajęcia"), h("p", { class: "next-none" }, d.lessons.length ? "Brak nadchodzących zajęć" : "Brak danych planu"));
    }
    const { lesson } = found;
    const count = roller(countdownText(found, d.now));
    const fill = h("span", { class: "progress-fill", style: { width: "0%" } });
    const where = h("p", { class: "next-where" }, [lesson.time_from + "–" + lesson.time_to, lesson.room ? `sala ${lesson.room}` : null, lesson.date !== d.today ? shortDate(lesson.date) : null].filter(Boolean).join("  ·  "));
    const caption = h("span", { class: "progress-caption" }, found.running ? `koniec o ${lesson.time_to}` : `start o ${lesson.time_from}`);
    const card = h("article", { class: cx("next", found.running && "is-running", isImminent(found, d.now) && "breathe"), style: typeStyle(lesson, state.colors) },
      h("p", { class: "next-label" }, found.running ? "Trwa teraz" : "Następne zajęcia"),
      count,
      h("p", { class: "next-subject" }, lesson.subject),
      where,
      lesson.group ? h("p", { class: "next-group" }, lesson.group.split(",")[0]) : null,
      h("div", { class: "progress" }, h("span", { class: "progress-track" }, fill), caption));
    const setProgress = (now) => { fill.style.setProperty("width", `${Math.round(progressOf(found, now) * 100)}%`); };
    nextFrame(() => setProgress(d.now));
    live.push((now) => {
      const fresh = nextLesson(d.lessons, now);
      if (!fresh || fresh.lesson.key !== lesson.key || fresh.running !== found.running) { app.requestRender(); return; }
      count.set(countdownText(found, now));
      card.classList.toggle("breathe", isImminent(found, now));
      setProgress(now);
    });
    return card;
  }

  // ---- today card on the left
  function todayCard() {
    const rows = lessonsOn(d.today).map((l) => {
      const past = endOf(l) <= d.now;
      const running = !past && startOf(l) <= d.now;
      const isNext = !past && !running && nextLesson(d.lessons, d.now)?.lesson.key === l.key;
      return h("li", { class: cx("today-row", past && "past", (running || isNext) && "current"), style: typeStyle(l, state.colors) },
        h("button", { type: "button", class: "today-btn", onclick: () => app.openLesson(l) },
          h("span", { class: "time-pill" }, `${l.time_from}–${l.time_to}`),
          h("span", { class: "today-title" }, l.subject),
          h("span", { class: "today-room" }, l.room ? `sala ${l.room}` : ""),
          past ? icon("check", "done-icon") : running || isNext ? h("span", { class: "now-tag" }, running ? "teraz" : "następne") : null));
    });
    const week = selectPeriod(d.lessons, "week", d.today);
    const minutes = week.reduce((sum, l) => sum + lessonMinutes(l), 0);
    return h("article", { class: "card today-card" },
      h("div", { class: "card-head" }, h("h2", {}, "Dzisiaj"), h("span", { class: "muted" }, `${weekdayName(d.today)}, ${dayMonth(d.today)}`)),
      rows.length ? h("ul", { class: "today-list" }, rows) : h("p", { class: "empty-day" }, "Dziś nie masz zajęć"),
      h("div", { class: "week-sum" }, h("p", {}, h("b", {}, String(week.length)), " zajęć w tygodniu"), h("p", {}, h("b", {}, formatDuration(minutes)))));
  }

  // ---- week grid (desktop) and day strip (phone)
  function weekGrid(start) {
    const end = addDays(start, 6);
    const lessons = d.lessons.filter((l) => l.date >= start && l.date <= end);
    const ghosts = d.diff.ghosts.filter((g) => g.lesson.date >= start && g.lesson.date <= end);
    const all = [...lessons, ...ghosts.map((g) => g.lesson)];
    const weekend = all.some((l) => parseIso(l.date).getDay() === 0 || parseIso(l.date).getDay() === 6);
    const days = Array.from({ length: weekend ? 7 : 5 }, (_, i) => addDays(start, i));
    const { first, last } = hourRange(all);
    const total = (last - first) * 60;
    const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i);

    const heads = days.map((date) => h("div", { class: cx("wk-day", date === d.today && "is-today") }, `${weekdayShort(date)} ${parseIso(date).getDate()}`));
    let order = 0;
    const columns = days.map((date) => {
      const entries = [
        ...lessons.filter((l) => l.date === date).map((l) => ({ ...l, ghost: null })),
        ...ghosts.filter((g) => g.lesson.date === date).map((g) => ({ ...g.lesson, ghost: g })),
      ];
      const blocks = layoutDay(entries).map(({ lesson, lane, lanes }) => {
        const top = ((toMin(lesson.time_from) - first * 60) / total) * 100;
        const height = ((toMin(lesson.time_to) - toMin(lesson.time_from)) / total) * 100;
        const entry = d.diff.byKey.get(lesson.key);
        const body = [h("span", { class: "wk-title" }, lesson.subject), h("span", { class: "wk-meta" }, `${lesson.room ? lesson.room + " · " : ""}${lesson.time_from}`)];
        const style = { ...typeStyle(lesson, state.colors), top: `${top}%`, height: `${height}%`, left: `${(lane / lanes) * 100}%`, width: `${100 / lanes}%`, "--d": `${Math.min(order++ * 35, 420)}ms` };
        if (lesson.ghost) {
          return h("div", { class: "wk-block ghost", style, title: `${lesson.ghost.entry.kind === "cancelled" ? "Odwołane" : "Dawny termin"}: ${lesson.subject}` }, body);
        }
        return h("button", { type: "button", class: cx("wk-block", entry && "changed", lesson.mark && "marked", endOf(lesson) <= d.now && "past"), style,
          "aria-label": `${lesson.subject}, ${lesson.time_from}–${lesson.time_to}`, "data-key": lesson.key, onclick: () => app.openLesson(lesson) },
          body, lesson.mark ? icon("flag", "wk-flag") : null);
      });
      return h("div", { class: cx("wk-col", date === d.today && "is-today") }, blocks);
    });

    const inWeek = d.today >= start && d.today <= end;
    const nowMinutes = d.now.getHours() * 60 + d.now.getMinutes();
    const showNow = inWeek && nowMinutes >= first * 60 && nowMinutes <= last * 60;
    const nowLabel = h("span", { class: "wk-now-label" }, fromMin(nowMinutes));
    const nowLine = showNow ? h("div", { class: "wk-now", style: { "--now": String((nowMinutes - first * 60) / total) } }, nowLabel, h("span", { class: "wk-now-dot" })) : null;
    if (nowLine) {
      live.push((now) => {
        const minutes = now.getHours() * 60 + now.getMinutes();
        nowLabel.textContent = fromMin(minutes);
        nowLine.style.setProperty("--now", String(Math.min(1, Math.max(0, (minutes - first * 60) / total))));
      });
    }

    return h("div", { class: cx("wk-grid", anim.grid), style: { "--cols": String(days.length), "--hours": String(last - first), "--hour-h": "3.6rem" } },
      h("div", { class: "wk-head" }, h("span", {}), heads),
      h("div", { class: "wk-body" },
        h("div", { class: "wk-axis" }, hours.map((hr, i) => h("span", { class: "wk-hour", style: { top: `${(i / (last - first)) * 100}%` } }, `${String(hr).padStart(2, "0")}:00`))),
        h("div", { class: "wk-cols" }, columns, hours.map((hr, i) => h("i", { class: "wk-line", style: { top: `${(i / (last - first)) * 100}%` } }))),
        nowLine));
  }

  function dayStrip(start) {
    const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    let selected = days.includes(state.dayAnchor) ? state.dayAnchor : days.includes(d.today) ? d.today : days[0];
    const holder = h("div", { class: "day-holder" });
    const show = (date, dir) => mount(holder, h("div", { class: cx("day-pane", dir && `slide-${dir}`) }, daySection(date)));
    const makeDots = (count) => Array.from({ length: Math.min(count, 4) }, (_, k) => h("i", { class: "strip-dot", style: { "--k": String(k) } }));
    const dotBoxes = [];
    const buttons = days.map((date) => {
      const count = lessonsOn(date).length;
      const dots = h("span", { class: "strip-dots", "aria-hidden": "true" }, makeDots(count));
      dotBoxes.push({ dots, count });
      return h("button", { type: "button", role: "tab", "aria-selected": String(date === selected), class: cx("strip-day", date === d.today && "is-today"),
        onclick: () => {
          const dir = date > selected ? "left" : "right";
          selected = date;
          app.selectDay(date);
          strip.style.setProperty("--sel", String(days.indexOf(date)));
          buttons.forEach((b, i) => b.setAttribute("aria-selected", String(days[i] === selected)));
          const box = dotBoxes[days.indexOf(date)];
          mount(box.dots, makeDots(box.count));   // new elements, so the dots bounce again
          show(date, dir);
        } },
        h("span", { class: "strip-name" }, weekdayShort(date)),
        h("span", { class: "strip-num" }, String(parseIso(date).getDate())),
        dots);
    });
    const strip = h("div", { class: "strip", role: "tablist", "aria-label": "Dni tygodnia", style: { "--sel": String(days.indexOf(selected)) } },
      h("span", { class: "strip-glider", "aria-hidden": "true" }), buttons);
    mount(holder, h("div", { class: cx("day-pane", anim.day) }, daySection(selected)));
    return h("div", { class: "phone-week" }, strip, holder);
  }

  function weekNav(start) {
    const end = addDays(start, 6);
    return h("div", { class: "week-nav" },
      h("button", { type: "button", class: "icon-btn", "aria-label": "Poprzedni tydzień", onclick: () => app.shiftWeek(-1) }, icon("chevL")),
      h("p", { class: "week-label" }, `${shortDate(start)} – ${shortDate(end)} ${end.slice(0, 4)}`, h("span", { class: "muted" }, ` · tydzień ${isoWeek(start)}`)),
      h("button", { type: "button", class: "icon-btn", "aria-label": "Następny tydzień", onclick: () => app.shiftWeek(1) }, icon("chevR")),
      start !== weekStart(d.today) ? button("Dziś", { kind: "soft", onClick: () => app.goToday() }) : null);
  }

  // ---- semester: weeks as an accordion, content built when opened
  function semesterPanel() {
    const byDate = groupByDate(d.lessons);
    const weeks = new Map();
    for (const date of byDate.keys()) {
      const key = weekStart(date);
      weeks.set(key, [...(weeks.get(key) || []), date]);
    }
    const current = weekStart(d.today);
    const nextWeek = [...weeks.keys()].sort().find((k) => k >= current);
    return h("div", { class: "semester" }, [...weeks.keys()].sort().map((key) => {
      const dates = weeks.get(key).sort();
      const count = dates.reduce((n, date) => n + byDate.get(date).length, 0);
      const body = h("div", { class: "acc-body" });
      const open = key === nextWeek;
      let built = false;
      const build = () => { if (!built) { built = true; mount(body, dates.map((date) => daySection(date))); } };
      if (open) build();
      const head = h("button", { type: "button", class: "acc-head", "aria-expanded": String(open),
        onclick: () => {
          const next = !section.classList.contains("open");
          if (next) build();
          section.classList.toggle("open", next);
          head.setAttribute("aria-expanded", String(next));
        } },
        h("span", {}, `${shortDate(key)} – ${shortDate(addDays(key, 6))}`, key === current ? h("span", { class: "today-tag" }, "ten tydzień") : null),
        h("span", { class: "muted" }, `${count} zajęć`), icon("chevD", "chev"));
      const section = h("section", { class: cx("acc", open && "open") }, head, h("div", { class: "acc-wrap" }, body));
      return section;
    }));
  }

  function mainPanel() {
    if (!d.lessons.length) return h("div", { class: "card empty-card" }, h("p", {}, state.status === "loading" ? "Pobieram plan..." : "Brak zajęć do pokazania. Zmień źródło planu albo wybór podgrup w ustawieniach."), button("Ustawienia", { kind: "soft", iconName: "sliders", onClick: () => app.openSettings() }));
    if (state.period === "week") {
      const start = weekStart(state.weekAnchor);
      return h("div", { class: "week-panel" }, weekNav(start), h("div", { class: "only-wide" }, weekGrid(start)), h("div", { class: "only-narrow" }, dayStrip(start)));
    }
    if (state.period === "today") return h("div", { class: "list-panel" }, daySection(d.today));
    if (state.period === "upcoming") {
      const next = selectPeriod(d.lessons, "upcoming", d.today)[0];
      const date = next ? next.date : null;
      return h("div", { class: "list-panel" }, date ? daySection(date) : h("p", { class: "empty-day" }, "Brak nadchodzących zajęć"));
    }
    return semesterPanel();
  }

  // ---- header block of the view
  function titleBlock() {
    const subtitle = [];
    if (state.period === "week") subtitle.push(`${shortDate(weekStart(state.weekAnchor))} – ${shortDate(addDays(weekStart(state.weekAnchor), 6))} ${weekStart(state.weekAnchor).slice(0, 4)}`, `tydzień ${isoWeek(weekStart(state.weekAnchor))}`);
    else subtitle.push(fullDate(d.today));
    const updatedMs = state.serverUpdated ? Date.parse(state.serverUpdated) : state.savedAt;
    const label = state.sourceType === "csv" ? "Zaimportowano z pliku" : updatedMs ? `Zaktualizowano ${relativeAge(updatedMs, d.now.getTime())}` : "";
    const sync = syncButton({ onClick: () => app.sync({ force: true }) });
    sync.setEnabled(state.sourceType === "api" && Boolean(state.planKey));
    if (state.refreshing) { sync.classList.add("loading"); }
    app.registerSync(sync);
    let updatedEl = null;
    if (label) {
      updatedEl = h("span", { class: "updated" }, `  ·  ${label}`);
      if (state.sourceType === "api" && updatedMs) live.push((now) => { updatedEl.textContent = `  ·  Zaktualizowano ${relativeAge(updatedMs, now.getTime())}`; });
    }
    const seg = segmented({ options: PERIOD_OPTIONS, value: state.period, label: "Okres", onChange: (p) => app.setPeriod(p) });
    return h("div", { class: "titlebar" },
      h("div", { class: "title-text" },
        h("h1", { id: "plan-title" }, "Plan zajęć"),
        h("p", { class: "subline" }, subtitle.join("  ·  "), updatedEl)),
      h("div", { class: "filters" },
        h("button", { type: "button", class: "pill", onclick: () => app.openSettings("source") }, icon("list"), h("span", { class: "pill-label" }, "Plan:"), h("b", {}, state.sourceType === "csv" ? "plik CSV" : state.planKey || "nie wybrano")),
        sync),
      h("div", { class: "seg-row" }, seg));
  }

  function statusBanner() {
    const m = state.message;
    if (!m) return null;
    return h("div", { class: cx("banner", `banner-${m.kind}`), role: "status" }, icon(m.kind === "offline" ? "offline" : m.kind === "loading" ? "refresh" : "alert", m.kind === "loading" ? "spin" : ""), h("p", {}, m.text));
  }

  function changesBanner() {
    if (!d.diff.count) return null;
    const enter = app.takeBannerAnimation();
    return h("div", { class: cx("changes-banner", enter && "enter"), id: "changes-banner" },
      h("div", { class: "changes-inner" },
        h("div", { class: "changes-box" },
          h("span", { class: "changes-text" }, icon("bell"), h("b", {}, "Zmiany w planie"), ` · ${d.diff.count}`),
          h("span", { class: "changes-actions" },
            button("Pokaż", { kind: "soft", onClick: () => app.openChanges() }),
            button("Oznacz jako widziane", { kind: "primary", onClick: () => app.markSeen() })))));
  }

  function onboarding() {
    return h("article", { class: "card onboarding" },
      h("h2", {}, "Wybierz swój plan"),
      h("p", {}, "Wpisz numer planu z harmonogramy.ideis.pl (na przykład 1196) albo zaimportuj plik CSV."),
      h("div", { class: "onboard-actions" },
        button("Podaj numer planu", { kind: "primary", iconName: "list", onClick: () => app.openSettings("source") }),
        button("Importuj CSV", { kind: "soft", iconName: "upload", onClick: () => app.pickCsv() })));
  }

  const root = h("section", { class: "view plan", "aria-labelledby": "plan-title" });
  const empty = !state.planKey && !d.lessons.length;
  root.append(titleBlock());
  const banner = statusBanner();
  if (banner) root.append(banner);
  const changes = changesBanner();
  if (changes) root.append(changes);
  if (empty) root.append(onboarding());
  else {
    const main = h("div", { class: cx("main-panel", anim.panel) }, mainPanel());
    root.append(h("div", { class: "plan-grid" }, h("aside", { class: "side" }, nextCard(), todayCard()), main));
  }
  return { node: root, tick: (now) => live.forEach((fn) => fn(now)) };
}

const cap = (text) => text.charAt(0).toUpperCase() + text.slice(1);
