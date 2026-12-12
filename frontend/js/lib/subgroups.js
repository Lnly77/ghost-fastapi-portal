// subgroups (Cw1S, Cw2S, Lab1AS ...) are picked per subject; port of the android SubgroupFilter
import { categoryOf, groupTokens, lastToken } from "./types.js";

const isCommon = (token) => token.toLowerCase() === "wyks";   // lectures for the whole stream
const FAMILY_RE = /^kompetencj\p{L}*\s+przysz\p{L}*/iu;
const FAMILY_TITLE = "Kompetencji przyszłości";

// several rows of one "family" subject are one subject for the user
export const subjectKey = (subject) => (FAMILY_RE.test(subject.trim()) ? FAMILY_TITLE : subject);

export function extractSubgroups(lessons) {
  const found = new Set();
  for (const lesson of lessons) {
    for (const raw of groupTokens(lesson)) {
      const token = lastToken(raw);
      if (!isCommon(token)) found.add(token);
    }
  }
  return [...found].sort();
}

// subgroup examples include "Cw1S" and "Cw2S" for "Cw", and "Lab1AS" and "Lab2BS" for "Lab"
export function groupByCategory(subgroups) {
  const categories = new Map();
  for (const sg of subgroups) {
    const key = categoryOf(sg);
    if (!categories.has(key)) categories.set(key, []);
    categories.get(key).push(sg);
  }
  return new Map([...categories.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => [k, v.sort()]));
}

export function subjectsWithSubgroups(lessons) {
  const subjects = new Set();
  for (const lesson of lessons) {
    if (groupTokens(lesson).some((raw) => !isCommon(lastToken(raw)))) subjects.add(subjectKey(lesson.subject));
  }
  return [...subjects].sort((a, b) => a.localeCompare(b));
}

export function categoriesForSubject(lessons, subject) {
  return groupByCategory(extractSubgroups(lessons.filter((l) => subjectKey(l.subject) === subject)));
}

// selection: { subjectKey: [chosen suffixes] }; subjects without a choice are shown in full
export function filterBySubgroups(lessons, selection) {
  if (!selection || !Object.keys(selection).length) return lessons;
  return lessons.filter((lesson) => {
    const tokens = groupTokens(lesson).map(lastToken);
    if (!tokens.length || tokens.every(isCommon)) return true;
    const wanted = selection[subjectKey(lesson.subject)] || selection[lesson.subject];
    if (!wanted || !wanted.length) return true;
    const set = new Set(wanted.map((w) => w.toLowerCase()));
    return tokens.some((t) => set.has(t.toLowerCase()));
  });
}
