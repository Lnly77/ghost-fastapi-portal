// lesson types: the type comes from the group suffix (Cw1S -> Cw, Lab1AS -> LAB, WykS, ...)
// or from the subject text (egzamin, kolokwium) or from a user mark
export const EXAM = "Egzamin";
export const QUIZ = "Kolokwium";
export const LECTURE = "WykS";
export const OTHER = "Inne";

export const DEFAULT_COLORS = {
  Cw: "#2f9e5b",
  ANG: "#2f6fdb",
  LAB: "#7c4fd6",
  WykS: "#8a8f98",
  Warszt: "#6e747d",
  Egzamin: "#d63b3b",
  Kolokwium: "#ee7d0f",
  Inne: "#9a8f7a",
};

const FALLBACK_PALETTE = ["#b0488f", "#a8861c", "#c2572b", "#3f8296", "#7a8f2a", "#a04a5c"];

// order used when a lesson has several group tokens: most specific first, lectures last
const PRIORITY = [EXAM, QUIZ, "LAB", "Cw", "ANG", "Warszt"];

export const lastToken = (raw) => raw.trim().split(/\s+/).filter(Boolean).pop() || raw.trim();

// examples: "Cw1S" maps to "Cw", "Lekt/ANG2S" to "Lekt/ANG", and "WykS" to "WykS"
export function categoryOf(token) {
  const match = /^(.*?)\d+[A-Za-z]?S?$/.exec(token);
  return match && match[1] ? match[1] : token;
}

export function canonicalType(category) {
  const c = category.toLowerCase();
  if (c.startsWith("cw")) return "Cw";
  if (c.includes("ang")) return "ANG";
  if (c.startsWith("lab")) return "LAB";
  if (c.startsWith("wyk")) return LECTURE;
  if (c.startsWith("warszt")) return "Warszt";
  return category;
}

export const groupTokens = (lesson) => lesson.group.split(",").map((g) => g.trim()).filter(Boolean);

export function lessonType(lesson) {
  if (lesson.mark && lesson.mark.kind === "exam") return EXAM;
  if (lesson.mark && lesson.mark.kind === "quiz") return QUIZ;
  const text = `${lesson.subject} ${lesson.notes}`.toLowerCase();
  if (text.includes("egzamin")) return EXAM;
  if (text.includes("kolokw")) return QUIZ;

  const found = groupTokens(lesson).map((raw) => canonicalType(categoryOf(lastToken(raw))));
  if (!found.length) return OTHER;
  const rank = (type) => {
    const i = PRIORITY.indexOf(type);
    if (i >= 0) return i;
    return type === LECTURE ? 1000 : PRIORITY.length;   // unknown types sit between the known ones and lectures
  };
  return found.slice().sort((a, b) => rank(a) - rank(b))[0];
}

function hashOf(text) {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h;
}

export function typeColor(type, overrides = {}) {
  return overrides[type] || DEFAULT_COLORS[type] || FALLBACK_PALETTE[hashOf(type) % FALLBACK_PALETTE.length];
}

// soft background tint for a hex color
export function tint(hex, alpha = 0.16) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

// stacking order in the stats chart, bottom to top (lectures on top so they can be cut off)
export function stackOrder(types) {
  const base = ["Cw", "LAB", QUIZ, EXAM, "ANG", "Warszt"];
  const known = base.filter((t) => types.includes(t));
  const others = types.filter((t) => !base.includes(t) && t !== LECTURE && t !== OTHER).sort();
  return [...known, ...others, ...types.filter((t) => t === OTHER), ...types.filter((t) => t === LECTURE)];
}

export function typesIn(lessons) {
  return [...new Set(lessons.map(lessonType))];
}
