import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { decodeBytes, parseCsv } from "../js/lib/csv.js";
import { addDays, formatDuration, formatHoursShort, lessonMinutes, monthEnd, relativeAge, weekStart } from "../js/lib/dates.js";
import { EXAM, LECTURE, QUIZ, categoryOf, lessonType, stackOrder, tint, typeColor } from "../js/lib/types.js";
import { categoriesForSubject, extractSubgroups, filterBySubgroups, subjectKey, subjectsWithSubgroups } from "../js/lib/subgroups.js";
import { groupByDate, selectPeriod } from "../js/lib/periods.js";
import { applyMarks, dropPastMarks, isApplied, makeMark, moveMark, moveTargets, upsertMark } from "../js/lib/marks.js";
import { diffSchedules, chipsOf, hasGhost } from "../js/lib/changes.js";
import { buildChart, bucketTotal, chartTotals, lessonsIn } from "../js/lib/stats.js";
import { parsePlanId } from "../js/lib/plan.js";
import { importantItems, importantText, dayText } from "../js/lib/share.js";

const L = (date, from, to, subject, group, extra = {}) => ({ date, time_from: from, time_to: to, duration: "", group, subject, room: "", credit: "", notes: "", ...extra });

test("csv: windows-1250 sample is decoded and parsed", () => {
  const lessons = parseCsv(decodeBytes(readFileSync(new URL("./data/sample_schedule.csv", import.meta.url))));
  assert.equal(lessons.length, 3);
  assert.deepEqual([lessons[0].date, lessons[0].time_from, lessons[0].time_to, lessons[0].room], ["2026-11-09", "08:00", "09:30", "B-101"]);
  assert.equal(lessons[1].time_from, "09:45");   // padded from "9:45"
  assert.ok(lessons[1].subject.includes("wykład") && lessons[1].notes === "Zajęcia zdalne");
  assert.equal(lessons[2].date, "2026-11-10");
});

test("csv: utf-8 and quoted cells", () => {
  const text = 'x;Czas od;Czas do;h;Grupy;Zajecia;Sala;Forma;Uwagi\nData Zajec: 2026.12.01 wtorek;;;;;;;;\n;10:00;11:30;1h30m;"A; B";"Temat ""X""";C-1;;\n';
  const [lesson] = parseCsv(text);
  assert.equal(lesson.group, "A; B");
  assert.equal(lesson.subject, 'Temat "X"');
});

test("dates: week start, month end, durations, age", () => {
  assert.equal(weekStart("2026-12-06"), "2026-11-30");   // sunday belongs to the previous monday
  assert.equal(weekStart("2026-12-07"), "2026-12-07");
  assert.equal(monthEnd("2026-02-10"), "2026-02-28");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(lessonMinutes(L("d", "09:45", "11:15", "s", "g")), 90);
  assert.equal(formatDuration(150), "2 h 30 min");
  assert.equal(formatHoursShort(90), "1,5");
  assert.equal(relativeAge(0, 5 * 60000), "5 min temu");
  assert.equal(relativeAge(0, 30000), "przed chwilą");
});

test("types: from group suffix, text and marks", () => {
  assert.equal(categoryOf("Cw1S"), "Cw");
  assert.equal(categoryOf("Lekt/ANG2S"), "Lekt/ANG");
  assert.equal(categoryOf("WykS"), "WykS");
  const t = (group, extra) => lessonType(L("2026-12-07", "08:00", "09:00", "Przedmiot", group, extra));
  assert.equal(t("Infor. 1st 3sem Cw1S"), "Cw");
  assert.equal(t("Infor. 1st 3sem Lab1AS"), "LAB");
  assert.equal(t("Infor. 1st 3sem Lekt/ANG1S"), "ANG");
  assert.equal(t("Infor. 1st 3sem WykS"), LECTURE);
  assert.equal(t("Infor. 1st 3sem Warszt1S"), "Warszt");
  assert.equal(t("Infor. 1st 3sem WykS, Infor. 1st 3sem Cw1S"), "Cw");   // lectures lose against exercises
  assert.equal(t("Infor. 1st 3sem Cw1S", { notes: "Kolokwium" }), QUIZ);
  assert.equal(t("Infor. 1st 3sem Cw1S", { subject: "Egzamin z baz" }), EXAM);
  assert.equal(t("Infor. 1st 3sem Cw1S", { mark: { kind: "exam" } }), EXAM);
  assert.equal(t("Infor. 1st 3sem Cw1S", { mark: { kind: null, note: "x" } }), "Cw");  // a note never changes the type
  assert.equal(t(""), "Inne");
});

test("types: colors, overrides, tint and stack order", () => {
  assert.equal(typeColor("Cw"), "#2f9e5b");
  assert.equal(typeColor("Cw", { Cw: "#111111" }), "#111111");
  assert.match(typeColor("Konw"), /^#[0-9a-f]{6}$/);
  assert.equal(typeColor("Konw"), typeColor("Konw"));   // stable
  assert.equal(tint("#ff0000", 0.5), "rgba(255, 0, 0, 0.5)");
  assert.deepEqual(stackOrder([LECTURE, "Cw", EXAM, "Konw", "LAB"]), ["Cw", "LAB", EXAM, "Konw", LECTURE]);
});

const SUBJ = [
  L("2026-12-07", "08:00", "09:30", "WWW", "Infor 3sem Cw1S"),
  L("2026-12-07", "10:00", "11:30", "WWW", "Infor 3sem Cw2S"),
  L("2026-12-08", "08:00", "09:30", "WWW", "Infor 3sem WykS"),
  L("2026-12-08", "10:00", "11:30", "Bazy", "Infor 3sem Lab1AS"),
  L("2026-12-08", "12:00", "13:30", "Bazy", "Infor 3sem Lab1BS"),
  L("2026-12-09", "08:00", "09:30", "Angielski", ""),
  L("2026-12-09", "10:00", "11:30", "Kompetencji przyszłości - Zarządzanie", "Infor 3sem Cw1S"),
  L("2026-12-09", "12:00", "13:30", "Kompetencje przyszłości - IT", "Infor 3sem Cw2S"),
];

test("subgroups: lists, categories and per-subject filter", () => {
  assert.deepEqual(extractSubgroups(SUBJ), ["Cw1S", "Cw2S", "Lab1AS", "Lab1BS"]);   // the WykS token is common
  assert.deepEqual(subjectsWithSubgroups(SUBJ), ["Bazy", "Kompetencji przyszłości", "WWW"]);
  assert.equal(subjectKey("Kompetencje przyszłości - IT"), "Kompetencji przyszłości");
  assert.deepEqual([...categoriesForSubject(SUBJ, "Bazy")], [["Lab", ["Lab1AS", "Lab1BS"]]]);

  const only = filterBySubgroups(SUBJ, { WWW: ["Cw2S"], Bazy: ["Lab1BS"] });
  const subjects = only.map((l) => `${l.subject}|${l.group.split(" ").pop()}`);
  assert.ok(subjects.includes("WWW|Cw2S") && !subjects.includes("WWW|Cw1S"));
  assert.ok(subjects.includes("WWW|WykS"));            // the common lecture remains
  assert.ok(subjects.includes("Bazy|Lab1BS") && !subjects.includes("Bazy|Lab1AS"));
  assert.ok(subjects.includes("Angielski|"));           // no group data: always shown
  assert.equal(filterBySubgroups(SUBJ, {}).length, SUBJ.length);
  assert.equal(filterBySubgroups(SUBJ, { "Kompetencji przyszłości": ["Cw1S"] }).filter((l) => l.subject.startsWith("Kompet")).length, 1);
});

test("periods: today, week (monday first), upcoming, semester", () => {
  const lessons = [L("2026-11-30", "08:00", "09:00", "a", "g"), L("2026-12-06", "08:00", "09:00", "b", "g"), L("2026-12-07", "08:00", "09:00", "c", "g"), L("2026-12-10", "08:00", "09:00", "d", "g"), L("2026-12-10", "10:00", "11:00", "e", "g")];
  assert.deepEqual(selectPeriod(lessons, "today", "2026-12-07").map((l) => l.subject), ["c"]);
  assert.deepEqual(selectPeriod(lessons, "week", "2026-12-06").map((l) => l.subject), ["a", "b"]);   // sunday: week of 30.11
  assert.deepEqual(selectPeriod(lessons, "upcoming", "2026-12-08").map((l) => l.subject), ["d", "e"]);
  assert.deepEqual(selectPeriod(lessons, "upcoming", "2026-12-11"), []);
  assert.equal(selectPeriod(lessons, "semester", "2026-12-07").length, 5);
  assert.equal(groupByDate(lessons).size, 4);
});

test("marks: create, apply, upsert, past cleanup, move", () => {
  assert.throws(() => makeMark({ date: "2026-12-10", subject: "WWW" }));            // needs a kind or a note
  assert.throws(() => makeMark({ date: "2026-12-10", subject: "WWW", kind: "x" }));
  assert.equal(makeMark({ date: "2026-12-10", subject: "WWW", note: "a".repeat(60) }).note.length, 40);

  const exam = makeMark({ date: "2026-12-07", subject: "  www ", kind: "exam" });
  const note = makeMark({ date: "2026-12-07", subject: "WWW", timeFrom: "10:00", note: "przynieść laptop" });
  const applied = applyMarks(SUBJ, [exam, note]);
  assert.equal(applied[0].mark.kind, "exam");                 // any time
  assert.equal(applied[1].mark.note, "przynieść laptop");     // exact time wins
  assert.equal(applied[2].mark, null);
  assert.equal(lessonType({ ...applied[0] }), EXAM);
  assert.ok(isApplied(exam, SUBJ));
  assert.ok(!isApplied(makeMark({ date: "2027-01-01", subject: "WWW", kind: "quiz" }), SUBJ));   // created in advance

  const again = makeMark({ date: "2026-12-07", subject: "www", kind: "quiz" });
  const list = upsertMark([exam], again);
  assert.equal(list.length, 1);
  assert.equal(list[0].kind, "quiz");
  assert.equal(list[0].id, exam.id);

  assert.deepEqual(dropPastMarks([exam, makeMark({ date: "2026-12-01", subject: "x", kind: "exam" })], "2026-12-07").map((m) => m.id), [exam.id]);

  const targets = moveTargets(exam, [L("2026-12-07", "08:00", "09:00", "WWW", "g"), L("2026-12-14", "08:00", "09:00", "WWW", "g"), L("2026-12-14", "08:00", "09:00", "WWW", "h"), L("2026-12-15", "08:00", "09:00", "Inne", "g"), L("2026-11-01", "08:00", "09:00", "WWW", "g")], "2026-12-07");
  assert.deepEqual(targets, [{ date: "2026-12-14", timeFrom: "08:00" }]);
  assert.equal(moveMark([exam], exam.id, "2026-12-14", "08:00")[0].date, "2026-12-14");
});

const T = "2026-12-07";
const base = () => [
  L("2026-12-07", "08:00", "09:30", "WWW", "Cw1S", { room: "A-1" }),
  L("2026-12-08", "10:00", "11:30", "Bazy", "Cw1S", { room: "B-2" }),
  L("2026-12-09", "12:00", "13:30", "SO", "Cw1S", { room: "C-3" }),
  L("2026-12-10", "08:00", "09:30", "Ang", "Cw1S", { room: "D-4" }),
  L("2026-12-11", "08:00", "09:30", "Mat", "Cw1S", { room: "E-5" }),
  L("2026-11-01", "08:00", "09:30", "Stare", "Cw1S"),
];

test("changes: nothing changed, and the past is ignored", () => {
  assert.equal(diffSchedules(base(), base(), T).count, 0);
  assert.equal(diffSchedules(base(), base().slice(0, 5), T).count, 0);   // the old day only dropped out of the file
});

test("changes: room, notes, credit and group edits", () => {
  const next = base();
  next[0] = { ...next[0], room: "A-3", notes: "zdalnie", credit: "zaliczenie" };
  const { entries, byKey } = diffSchedules(base(), next, T);
  assert.equal(entries.length, 1);
  assert.deepEqual(entries[0].fields, ["room", "notes", "credit"]);
  assert.deepEqual(chipsOf(entries[0]), ["room", "notes", "credit"]);
  assert.equal(entries[0].old.room, "A-1");
  assert.ok(!hasGhost(entries[0]));
  assert.ok(byKey.size === 1);

  const grp = base();
  grp[1] = { ...grp[1], group: "Cw2S" };
  const d = diffSchedules(base(), grp, T);
  assert.equal(d.count, 1);
  assert.deepEqual(d.entries[0].fields, ["group"]);
});

test("changes: new, cancelled, time change, move", () => {
  const next = base();
  next.splice(1, 1);                                                  // the Bazy lesson was canceled
  next.push(L("2026-12-12", "09:00", "10:00", "Nowy", "Cw1S"));        // new lesson
  next[1] = { ...next[1], time_from: "13:00", time_to: "14:30" };      // the SO lesson moved in time on the same day
  const moved = next.findIndex((l) => l.subject === "Ang");
  next[moved] = { ...next[moved], date: "2026-12-14" };                // the Ang lesson moved to another date

  const { entries, ghosts } = diffSchedules(base(), next, T);
  const kinds = Object.fromEntries(entries.map((e) => [(e.lesson || e.old).subject, e.kind]));
  assert.deepEqual(kinds, { Bazy: "cancelled", SO: "modified", Ang: "moved", Nowy: "new" });
  assert.deepEqual(entries.find((e) => e.old && e.old.subject === "SO").fields, ["time"]);
  assert.deepEqual(chipsOf(entries.find((e) => e.kind === "moved")), ["moved"]);
  assert.equal(ghosts.length, 3);                                      // cancelled, re-timed, moved
  assert.ok(ghosts.every((g) => g.lesson && g.entry));
  assert.ok(entries.every((e) => typeof e.id === "string"));
  assert.deepEqual(entries.map((e) => (e.lesson || e.old).date), [...entries.map((e) => (e.lesson || e.old).date)].sort());
});

test("stats: week buckets per type, lectures toggle, month weeks", () => {
  const lessons = [
    L("2026-12-07", "08:00", "09:30", "A", "Cw1S"),
    L("2026-12-07", "10:00", "11:00", "B", "WykS"),
    L("2026-12-09", "08:00", "10:00", "C", "Lab1S"),
    L("2026-12-14", "08:00", "09:00", "D", "Cw1S"),
  ];
  const week = buildChart(lessons, "week", "2026-12-09", "2026-12-09");
  assert.equal(week.buckets.length, 7);
  assert.equal(week.start, "2026-12-07");
  assert.deepEqual(week.buckets[0].minutesByType, { Cw: 90, [LECTURE]: 60 });
  assert.equal(bucketTotal(week.buckets[0], true), 150);
  assert.equal(bucketTotal(week.buckets[0], false), 90);
  assert.equal(week.buckets[2].isCurrent, true);
  assert.deepEqual(chartTotals(week, false), { Cw: 90, LAB: 120 });
  assert.equal(week.containsToday, true);
  assert.equal(lessonsIn(lessons, "2026-12-07", "2026-12-07", false).length, 1);

  const month = buildChart(lessons, "month", "2026-12-20", "2026-12-09");
  assert.equal(month.start, "2026-12-01");
  assert.equal(month.title, "Grudzień 2026");
  assert.equal(month.buckets[0].label, "1–6");                       // first partial week
  assert.equal(month.buckets.at(-1).to, "2026-12-31");
  assert.equal(month.buckets.reduce((s, b) => s + bucketTotal(b, true), 0), 90 + 60 + 120 + 60);
});

test("plan id: numbers and links only", () => {
  assert.equal(parsePlanId("1196"), 1196);
  assert.equal(parsePlanId(" https://harmonogramy.ideis.pl/Plany/PlanyTokow/1196 "), 1196);
  assert.equal(parsePlanId("harmonogramy.ideis.pl/Plany/PlanyTokow/7?x=1"), 7);
  for (const bad of ["", "abc", "12 34", "0", "-5", "https://evil.example/Plany/PlanyTokow/1196", "99999999999"]) assert.equal(parsePlanId(bad), null, bad);
});

test("share: day text and important dates", () => {
  const lessons = [L("2026-12-08", "10:00", "11:30", "Egzamin z baz", "Cw1S", { room: "C-3" }), L("2026-12-09", "08:00", "09:00", "WWW", "Cw1S")];
  assert.match(dayText("2026-12-08", lessons), /10:00–11:30 {2}Egzamin z baz, sala C-3/);
  assert.match(dayText("2026-12-20", lessons), /Brak zajęć/);
  const marks = [makeMark({ date: "2026-12-09", subject: "WWW", kind: "quiz" }), makeMark({ date: "2026-12-01", subject: "stare", note: "x" }), makeMark({ date: "2026-12-12", subject: "Projekt", note: "oddać" })];
  const items = importantItems(lessons, marks, "2026-12-07");
  assert.deepEqual(items.map((i) => [i.date, i.label]), [["2026-12-08", "Egzamin"], ["2026-12-09", "Kolokwium"], ["2026-12-12", "Notatka"]]);
  assert.match(importantText(items), /Ważne daty\n.*Egzamin: Egzamin z baz/);
  assert.equal(importantText([]), "Brak ważnych dat");
});
