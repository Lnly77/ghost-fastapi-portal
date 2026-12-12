// compares the last schedule the user has seen with the fresh one
import { normalize } from "./marks.js";
import { shortDate, toMin } from "./dates.js";

export const lessonKey = (l) => `${l.date}|${l.time_from}|${normalize(l.subject)}|${normalize(l.group)}`;

export const CHANGE_LABELS = {
  new: "Nowe zajęcia",
  cancelled: "Odwołane",
  moved: "Przeniesione",
  time: "Zmiana godziny",
  room: "Zmiana sali",
  group: "Zmiana grupy",
  notes: "Zmiana uwag",
  credit: "Zmiana formy zaliczenia",
};

function diffFields(a, b) {
  const fields = [];
  if (a.time_from !== b.time_from || a.time_to !== b.time_to) fields.push("time");
  if (normalize(a.room) !== normalize(b.room)) fields.push("room");
  if (normalize(a.group) !== normalize(b.group)) fields.push("group");
  if (normalize(a.notes) !== normalize(b.notes)) fields.push("notes");
  if (normalize(a.credit) !== normalize(b.credit)) fields.push("credit");
  return fields;
}

function takeFirst(list, test, score = () => 0) {
  let bestIndex = -1;
  let bestScore = Infinity;
  list.forEach((item, i) => {
    if (!test(item)) return;
    const s = score(item);
    if (s < bestScore) { bestScore = s; bestIndex = i; }
  });
  return bestIndex < 0 ? null : list.splice(bestIndex, 1)[0];
}

const dayNumber = (date) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86400000);

// only lessons from `today` on are compared, so old days dropping out of the file are not "changes"
export function diffSchedules(before, after, today) {
  const entries = [];
  const buckets = (list) => {
    const map = new Map();
    for (const l of list.filter((x) => x.date >= today)) {
      const key = lessonKey(l);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(l);
    }
    return map;
  };
  const oldMap = buckets(before);
  const newMap = buckets(after);

  // 1. same date, time, subject and group: only the details may differ
  const leftOld = [];
  const leftNew = [];
  for (const key of new Set([...oldMap.keys(), ...newMap.keys()])) {
    const olds = (oldMap.get(key) || []).slice();
    const news = (newMap.get(key) || []).slice();
    while (olds.length && news.length) {
      const o = olds.shift();
      const n = news.shift();
      const fields = diffFields(o, n);
      if (fields.length) entries.push({ kind: "modified", old: o, lesson: n, fields });
    }
    leftOld.push(...olds);
    leftNew.push(...news);
  }

  // 2. same day, subject and group but another time
  for (const o of leftOld.slice()) {
    const n = takeFirst(leftNew, (x) => x.date === o.date && normalize(x.subject) === normalize(o.subject) && normalize(x.group) === normalize(o.group),
      (x) => Math.abs(toMin(x.time_from) - toMin(o.time_from)));
    if (!n) continue;
    leftOld.splice(leftOld.indexOf(o), 1);
    entries.push({ kind: "modified", old: o, lesson: n, fields: diffFields(o, n) });
  }

  // 3. same subject and group on another date: moved (same start time first, then any)
  for (const sameTime of [true, false]) {
    for (const o of leftOld.slice()) {
      const n = takeFirst(leftNew, (x) => normalize(x.subject) === normalize(o.subject) && normalize(x.group) === normalize(o.group) &&
        (!sameTime || x.time_from === o.time_from), (x) => Math.abs(dayNumber(x.date) - dayNumber(o.date)));
      if (!n) continue;
      leftOld.splice(leftOld.indexOf(o), 1);
      entries.push({ kind: "moved", old: o, lesson: n, fields: diffFields(o, n).filter((f) => f !== "time" || !sameTime) });
    }
  }

  // 4. same date, time and subject for another group
  for (const o of leftOld.slice()) {
    const n = takeFirst(leftNew, (x) => x.date === o.date && x.time_from === o.time_from && normalize(x.subject) === normalize(o.subject));
    if (!n) continue;
    leftOld.splice(leftOld.indexOf(o), 1);
    entries.push({ kind: "modified", old: o, lesson: n, fields: diffFields(o, n) });
  }

  for (const o of leftOld) entries.push({ kind: "cancelled", old: o });
  for (const n of leftNew) entries.push({ kind: "new", lesson: n });

  for (const e of entries) e.id = `${e.kind}|${lessonKey(e.lesson || e.old)}`;
  entries.sort((a, b) => {
    const la = a.lesson || a.old;
    const lb = b.lesson || b.old;
    return la.date.localeCompare(lb.date) || la.time_from.localeCompare(lb.time_from);
  });

  const byKey = new Map();
  for (const e of entries) if (e.lesson) byKey.set(lessonKey(e.lesson), e);
  const ghosts = entries.filter(hasGhost).map((e) => ({ entry: e, lesson: e.old }));
  return { entries, count: entries.length, byKey, ghosts };
}

// cancelled, moved and re-timed lessons leave a struck-through card at the old place
export function hasGhost(entry) {
  return entry.kind === "cancelled" || entry.kind === "moved" || (entry.kind === "modified" && entry.fields.includes("time"));
}

// chips shown on the card of the new lesson
export function chipsOf(entry) {
  if (entry.kind === "new") return ["new"];
  if (entry.kind === "cancelled") return ["cancelled"];
  const chips = entry.kind === "moved" ? ["moved"] : [];
  return chips.concat(entry.fields);
}

export const EMPTY_DIFF = { entries: [], count: 0, byKey: new Map(), ghosts: [] };

const when = (l) => `${shortDate(l.date)}, ${l.time_from}–${l.time_to}`;
const orDash = (v) => (v && v.trim() ? v : "brak");

// readable lines for the changes sheet
export function describeEntry(entry) {
  if (entry.kind === "new") return [`${when(entry.lesson)}${entry.lesson.room ? `, sala ${entry.lesson.room}` : ""}`];
  if (entry.kind === "cancelled") return [`Było: ${when(entry.old)}${entry.old.room ? `, sala ${entry.old.room}` : ""}`];
  const lines = [];
  const { old, lesson } = entry;
  if (entry.kind === "moved") lines.push(`Termin: ${when(old)} → ${when(lesson)}`);
  for (const field of entry.fields) {
    if (field === "time" && entry.kind === "modified") lines.push(`Godzina: ${old.time_from}–${old.time_to} → ${lesson.time_from}–${lesson.time_to}`);
    else if (field === "room") lines.push(`Sala: ${orDash(old.room)} → ${orDash(lesson.room)}`);
    else if (field === "group") lines.push(`Grupa: ${orDash(old.group)} → ${orDash(lesson.group)}`);
    else if (field === "notes") lines.push(`Uwagi: ${orDash(old.notes)} → ${orDash(lesson.notes)}`);
    else if (field === "credit") lines.push(`Forma zaliczenia: ${orDash(old.credit)} → ${orDash(lesson.credit)}`);
  }
  return lines;
}
