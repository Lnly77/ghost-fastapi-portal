// the lesson that is running now or starts next, and the texts for the countdown card
import { endOf, startOf } from "./dates.js";

export function nextLesson(lessons, now) {
  const sorted = lessons.slice().sort((a, b) => startOf(a) - startOf(b));
  for (const lesson of sorted) {
    if (endOf(lesson) > now) return { lesson, running: startOf(lesson) <= now };
  }
  return null;
}

export const minutesUntil = (lesson, now) => Math.max(0, Math.ceil((startOf(lesson) - now) / 60000));
export const minutesLeft = (lesson, now) => Math.max(0, Math.ceil((endOf(lesson) - now) / 60000));

function span(minutes) {
  if (minutes < 100) return `${minutes} min`;
  if (minutes < 24 * 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m ? `${h} h ${m} min` : `${h} h`;
  }
  return `${Math.floor(minutes / 1440)} dn.`;
}

export function countdownText(found, now) {
  return found.running ? `jeszcze ${span(minutesLeft(found.lesson, now))}` : `za ${span(minutesUntil(found.lesson, now))}`;
}

// 0..1: share of the lesson that has passed; before the start it fills over the last hour
export function progressOf(found, now) {
  const start = startOf(found.lesson);
  const end = endOf(found.lesson);
  if (found.running) return Math.min(1, Math.max(0, (now - start) / (end - start)));
  const until = Math.max(0, (start - now) / 60000);
  return 1 - Math.min(until, 60) / 60;
}

export const isImminent = (found, now) => !found.running && minutesUntil(found.lesson, now) < 5;
