import assert from "node:assert/strict";
import test from "node:test";

import { describeEntry, diffSchedules } from "../js/lib/changes.js";
import { isoWeek } from "../js/lib/dates.js";
import { hourRange, layoutDay } from "../js/lib/layout.js";
import { countdownText, isImminent, minutesUntil, nextLesson, progressOf } from "../js/lib/next.js";

const L = (date, from, to, subject, extra = {}) => ({ date, time_from: from, time_to: to, group: "Cw1S", subject, room: "", credit: "", notes: "", ...extra });

test("layout: overlapping lessons share the width, others stay full", () => {
  const placed = layoutDay([L("d", "08:00", "09:30", "A"), L("d", "09:00", "10:00", "B"), L("d", "09:15", "10:30", "C"), L("d", "12:00", "13:00", "D")]);
  const by = Object.fromEntries(placed.map((p) => [p.lesson.subject, p]));
  assert.equal(by.A.lanes, 3);
  assert.deepEqual([by.A.lane, by.B.lane, by.C.lane], [0, 1, 2]);
  assert.deepEqual([by.D.lane, by.D.lanes], [0, 1]);
});

test("layout: visible hours widen for early and late lessons", () => {
  assert.deepEqual(hourRange([L("d", "09:00", "10:00", "A")]), { first: 8, last: 18 });
  assert.deepEqual(hourRange([L("d", "07:15", "08:00", "A"), L("d", "18:30", "20:10", "B")]), { first: 7, last: 21 });
});

test("next lesson: running, upcoming, none; countdown and progress", () => {
  const at = (h, m) => new Date(2026, 11, 7, h, m);
  const lessons = [L("2026-12-07", "08:00", "09:30", "A"), L("2026-12-07", "09:45", "11:15", "B"), L("2026-12-08", "08:00", "09:00", "C")];

  let found = nextLesson(lessons, at(9, 35));
  assert.equal(found.lesson.subject, "B");
  assert.equal(found.running, false);
  assert.equal(minutesUntil(found.lesson, at(9, 35)), 10);
  assert.equal(countdownText(found, at(9, 35)), "za 10 min");
  assert.equal(isImminent(found, at(9, 35)), false);
  assert.equal(isImminent(found, at(9, 41)), true);                 // under 5 minutes
  assert.ok(progressOf(found, at(9, 35)) > 0.8 && progressOf(found, at(9, 35)) < 0.9);

  found = nextLesson(lessons, at(10, 0));
  assert.equal(found.running, true);
  assert.equal(countdownText(found, at(10, 0)), "jeszcze 75 min");
  assert.equal(progressOf(found, at(10, 30)), 0.5);

  assert.equal(countdownText(nextLesson(lessons, at(11, 30)), at(11, 30)), "za 20 h 30 min");
  assert.equal(nextLesson(lessons, new Date(2026, 11, 9, 0, 0)), null);
});

test("iso week numbers", () => {
  assert.equal(isoWeek("2026-12-07"), 50);
  assert.equal(isoWeek("2027-01-01"), 53);
  assert.equal(isoWeek("2026-01-01"), 1);
});

test("describe changes in plain language", () => {
  const before = [L("2026-12-08", "10:00", "11:30", "WWW", { room: "A-1" }), L("2026-12-09", "10:00", "11:00", "Bazy")];
  const after = [L("2026-12-08", "10:00", "11:30", "WWW", { room: "A-3", notes: "zdalnie" }), L("2026-12-10", "10:00", "11:00", "Bazy")];
  const { entries } = diffSchedules(before, after, "2026-12-07");
  const text = entries.map((e) => describeEntry(e).join(" | ")).join("\n");
  assert.match(text, /Sala: A-1 → A-3/);
  assert.match(text, /Uwagi: brak → zdalnie/);
  assert.match(text, /Termin: 9 gru, 10:00–11:00 → 10 gru, 10:00–11:00/);
});
