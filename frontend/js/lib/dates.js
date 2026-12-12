// date helpers; all dates are local iso strings (yyyy-mm-dd), times are "hh:mm"
const pad = (n) => String(n).padStart(2, "0");

export function iso(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function parseIso(text) {
  const [y, m, d] = text.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(text, n) {
  const d = parseIso(text);
  d.setDate(d.getDate() + n);
  return iso(d);
}

// monday of the week that contains the date
export function weekStart(text) {
  const d = parseIso(text);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return iso(d);
}

export const monthStart = (text) => text.slice(0, 8) + "01";

export function monthEnd(text) {
  const [y, m] = text.split("-").map(Number);
  return iso(new Date(y, m, 0));
}

export function toMin(time) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export const fromMin = (n) => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;

// real minutes (not academic hours)
export const lessonMinutes = (lesson) => Math.max(0, toMin(lesson.time_to) - toMin(lesson.time_from));

export function startOf(lesson) {
  const d = parseIso(lesson.date);
  d.setMinutes(toMin(lesson.time_from));
  return d;
}

export function endOf(lesson) {
  const d = parseIso(lesson.date);
  d.setMinutes(toMin(lesson.time_to));
  return d;
}

const MONTHS = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"];
const MONTHS_SHORT = ["sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"];
const MONTH_NAMES = ["styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień"];
const WEEKDAYS = ["niedziela", "poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota"];
const WEEKDAYS_SHORT = ["ndz", "pon", "wt", "śr", "czw", "pt", "sob"];

export const weekdayName = (text) => WEEKDAYS[parseIso(text).getDay()];
export const weekdayShort = (text) => WEEKDAYS_SHORT[parseIso(text).getDay()];
export const monthName = (text) => MONTH_NAMES[parseIso(text).getMonth()];

export function dayMonth(text) {
  const d = parseIso(text);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function shortDate(text) {
  const d = parseIso(text);
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}

export function fullDate(text) {
  const d = parseIso(text);
  const name = WEEKDAYS[d.getDay()];
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatDuration(minutes) {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return `${rest} min`;
  return rest === 0 ? `${h} h` : `${h} h ${rest} min`;
}

export function formatHoursShort(minutes) {
  const m = Math.max(0, minutes);
  return m % 60 === 0 ? String(m / 60) : (m / 60).toFixed(1).replace(".", ",");
}

// relative age labels are localized in Polish
export function relativeAge(fromMs, nowMs) {
  const minutes = Math.max(0, Math.floor((nowMs - fromMs) / 60000));
  if (minutes < 1) return "przed chwilą";
  if (minutes < 60) return `${minutes} min temu`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)} godz. temu`;
  return `${Math.floor(minutes / 1440)} dn. temu`;
}

// iso week number (the week with the first thursday of the year is week 1)
export function isoWeek(text) {
  const d = parseIso(text);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const firstThursday = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d - firstThursday) / 86400000 - 3 + ((firstThursday.getDay() + 6) % 7)) / 7);
}
