// study hours: minutes per lesson type, per day (week view) or per calendar week (month view)
import { addDays, dayMonth, lessonMinutes, monthEnd, monthName, monthStart, parseIso, shortDate, weekStart, weekdayName, weekdayShort } from "./dates.js";
import { LECTURE, lessonType } from "./types.js";

export function bucketMinutes(bucket, type, includeLectures) {
  if (type === LECTURE && !includeLectures) return 0;
  return bucket.minutesByType[type] || 0;
}

export function bucketTotal(bucket, includeLectures) {
  return Object.keys(bucket.minutesByType).reduce((sum, type) => sum + bucketMinutes(bucket, type, includeLectures), 0);
}

export function chartTotals(chart, includeLectures) {
  const totals = {};
  for (const bucket of chart.buckets) {
    for (const type of Object.keys(bucket.minutesByType)) {
      const minutes = bucketMinutes(bucket, type, includeLectures);
      if (minutes) totals[type] = (totals[type] || 0) + minutes;
    }
  }
  return totals;
}

function title(range, start, end, today) {
  if (range === "month") {
    const name = monthName(start);
    return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${start.slice(0, 4)}`;
  }
  const year = start.slice(0, 4) !== today.slice(0, 4) || end.slice(0, 4) !== today.slice(0, 4) ? ` ${end.slice(0, 4)}` : "";
  return `${shortDate(start)} – ${shortDate(end)}${year}`;
}

export function buildChart(lessons, range, anchor, today) {
  let start;
  let end;
  if (range === "week") {
    start = weekStart(anchor);
    end = addDays(start, 6);
  } else {
    start = monthStart(anchor);
    end = monthEnd(anchor);
  }

  const perDay = new Map();
  for (const lesson of lessons) {
    if (lesson.date < start || lesson.date > end) continue;
    const minutes = lessonMinutes(lesson);
    if (!minutes) continue;
    const byType = perDay.get(lesson.date) || {};
    const type = lessonType(lesson);
    byType[type] = (byType[type] || 0) + minutes;
    perDay.set(lesson.date, byType);
  }

  const spans = [];
  if (range === "week") {
    for (let i = 0; i < 7; i++) spans.push([addDays(start, i), addDays(start, i)]);
  } else {
    let cursor = start;
    while (cursor <= end) {
      const weekEnd = addDays(weekStart(cursor), 6);
      const spanEnd = weekEnd > end ? end : weekEnd;
      spans.push([cursor, spanEnd]);
      cursor = addDays(spanEnd, 1);
    }
  }

  const buckets = spans.map(([from, to]) => {
    const minutesByType = {};
    for (let day = from; day <= to; day = addDays(day, 1)) {
      for (const [type, minutes] of Object.entries(perDay.get(day) || {})) minutesByType[type] = (minutesByType[type] || 0) + minutes;
    }
    const day = (s) => parseIso(s).getDate();
    return {
      label: range === "week" ? weekdayShort(from) : from === to ? String(day(from)) : `${day(from)}–${day(to)}`,
      caption: range === "week" ? `${weekdayName(from)}, ${dayMonth(from)}` : from === to ? shortDate(from) : `${shortDate(from)} – ${shortDate(to)}`,
      from,
      to,
      minutesByType,
      isCurrent: today >= from && today <= to,
    };
  });
  return { range, start, end, title: title(range, start, end, today), buckets, containsToday: today >= start && today <= end };
}

// lessons of a bucket, for the mini preview opened from a bar
export function lessonsIn(lessons, from, to, includeLectures) {
  return lessons
    .filter((l) => l.date >= from && l.date <= to && lessonMinutes(l) > 0 && (includeLectures || lessonType(l) !== LECTURE))
    .sort((a, b) => a.date.localeCompare(b.date) || a.time_from.localeCompare(b.time_from));
}
