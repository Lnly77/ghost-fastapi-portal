import { addDays, weekStart } from "./dates.js";

export const PERIODS = ["today", "week", "upcoming", "semester"];

// views over one list of lessons, so every screen sees the same data
export function selectPeriod(lessons, period, today) {
  if (period === "today") return lessons.filter((l) => l.date === today);
  if (period === "week") {
    const start = weekStart(today);
    const end = addDays(start, 6);
    return lessons.filter((l) => l.date >= start && l.date <= end);
  }
  if (period === "upcoming") {
    const next = lessons.map((l) => l.date).filter((d) => d >= today).sort()[0];
    return next ? lessons.filter((l) => l.date === next) : [];
  }
  return lessons;
}

export const sortLessons = (lessons) =>
  lessons.slice().sort((a, b) => a.date.localeCompare(b.date) || a.time_from.localeCompare(b.time_from) || a.subject.localeCompare(b.subject));

export function groupByDate(lessons) {
  const days = new Map();
  for (const lesson of lessons) {
    if (!days.has(lesson.date)) days.set(lesson.date, []);
    days.get(lesson.date).push(lesson);
  }
  return days;
}
