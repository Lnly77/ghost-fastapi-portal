// texts for sharing and the list of important dates
import { dayMonth, fullDate, weekdayName } from "./dates.js";
import { EXAM, QUIZ, lessonType } from "./types.js";

export function dayText(date, lessons) {
  const rows = lessons
    .filter((l) => l.date === date)
    .sort((a, b) => a.time_from.localeCompare(b.time_from))
    .map((l) => `${l.time_from}–${l.time_to}  ${l.subject}${l.room ? `, sala ${l.room}` : ""}`);
  return [fullDate(date), ...(rows.length ? rows : ["Brak zajęć"])].join("\n");
}

// exams, quizzes (from the schedule or from marks) and personal notes, from today on
export function importantItems(lessons, marks, today) {
  const items = [];
  const seen = new Set();
  for (const mark of marks) {
    if (mark.date < today) continue;
    const label = mark.kind === "exam" ? EXAM : mark.kind === "quiz" ? QUIZ : "Notatka";
    items.push({ date: mark.date, timeFrom: mark.timeFrom, subject: mark.subject, label, note: mark.note });
    seen.add(`${mark.date}|${mark.subject.toLowerCase()}`);
  }
  for (const lesson of lessons) {
    if (lesson.date < today || seen.has(`${lesson.date}|${lesson.subject.toLowerCase()}`)) continue;
    const type = lessonType({ ...lesson, mark: null });
    if (type !== EXAM && type !== QUIZ) continue;
    seen.add(`${lesson.date}|${lesson.subject.toLowerCase()}`);
    items.push({ date: lesson.date, timeFrom: lesson.time_from, subject: lesson.subject, label: type, note: "" });
  }
  return items.sort((a, b) => a.date.localeCompare(b.date) || (a.timeFrom || "").localeCompare(b.timeFrom || ""));
}

export function importantText(items) {
  if (!items.length) return "Brak ważnych dat";
  return ["Ważne daty", ...items.map((i) =>
    `${weekdayName(i.date).slice(0, 3)}, ${dayMonth(i.date)}${i.timeFrom ? ` ${i.timeFrom}` : ""}  ${i.label}: ${i.subject}${i.note ? ` (${i.note})` : ""}`)].join("\n");
}
