// personal marks: exam, quiz or a short note. A mark belongs to date + subject (+ start time),
// not to a lesson object, so it can be created before the lesson exists
export const NOTE_MAX = 40;
export const KINDS = ["exam", "quiz"];

export const normalize = (subject) => subject.trim().toLowerCase().replace(/\s+/g, " ");

export function newId() {
  if (globalThis.crypto && globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
  return `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function makeMark({ id, date, subject, timeFrom = null, kind = null, note = "" }) {
  const text = (note || "").trim().slice(0, NOTE_MAX);
  if (!date || !subject || !subject.trim()) throw new Error("mark needs a date and a subject");
  if (kind !== null && !KINDS.includes(kind)) throw new Error("unknown mark kind");
  if (kind === null && !text) throw new Error("a mark needs a kind or a note");
  return { id: id || newId(), date, subject: subject.trim(), timeFrom: timeFrom || null, kind, note: text };
}

export const matches = (mark, lesson) =>
  lesson.date === mark.date &&
  normalize(lesson.subject) === normalize(mark.subject) &&
  (!mark.timeFrom || lesson.time_from === mark.timeFrom);

// attaches the best matching mark (one with a time wins over "any time") to each lesson
export function applyMarks(lessons, marks) {
  if (!marks.length) return lessons.map((l) => (l.mark ? { ...l, mark: null } : l));
  return lessons.map((lesson) => {
    const hits = marks.filter((m) => matches(m, lesson));
    const best = hits.find((m) => m.timeFrom) || hits[0] || null;
    return lesson.mark === best ? lesson : { ...lesson, mark: best };
  });
}

export const isApplied = (mark, lessons) => lessons.some((l) => matches(mark, l));

// one mark per lesson: the same date + subject + time replaces the old mark
export function upsertMark(marks, mark) {
  const same = (m) => m.id === mark.id || (m.date === mark.date && normalize(m.subject) === normalize(mark.subject) && m.timeFrom === mark.timeFrom);
  const index = marks.findIndex(same);
  if (index < 0) return [...marks, mark];
  const next = marks.slice();
  next[index] = { ...mark, id: marks[index].id };
  return next;
}

export const removeMark = (marks, id) => marks.filter((m) => m.id !== id);

// marks of past days are deleted automatically
export const dropPastMarks = (marks, today) => marks.filter((m) => m.date >= today);

export const sortMarks = (marks) =>
  marks.slice().sort((a, b) => a.date.localeCompare(b.date) || (a.timeFrom || "").localeCompare(b.timeFrom || ""));

// future dates that have a lesson of the same subject, to move a mark to
export function moveTargets(mark, lessons, today) {
  const wanted = normalize(mark.subject);
  const seen = new Set();
  const targets = [];
  for (const lesson of lessons) {
    if (lesson.date < today || lesson.date === mark.date || normalize(lesson.subject) !== wanted) continue;
    const key = `${lesson.date}|${lesson.time_from}`;
    if (seen.has(key)) continue;
    seen.add(key);
    targets.push({ date: lesson.date, timeFrom: lesson.time_from });
  }
  return targets.sort((a, b) => a.date.localeCompare(b.date) || a.timeFrom.localeCompare(b.timeFrom));
}

export const moveMark = (marks, id, date, timeFrom = null) =>
  marks.map((m) => (m.id === id ? { ...m, date, timeFrom } : m));
