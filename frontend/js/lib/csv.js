// port of the python csv parser: windows-1250 or utf-8, ';' delimiter,
// a "Data Zajec: yyyy.mm.dd" line per day and lesson rows with times in columns 1-2
const TIME_RE = /^\d{1,2}:\d{2}$/;
const DATE_LINE_RE = /Data\s+Zaj[eę][ćc]:\s*(\d{4})\.(\d{2})\.(\d{2})/i;

export function decodeBytes(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) return new TextDecoder("utf-8").decode(data.subarray(3));
  for (const [label, fatal] of [["utf-8", true], ["windows-1250", false], ["iso-8859-2", false]]) {
    try {
      return new TextDecoder(label, { fatal }).decode(data);
    } catch (e) { /* try the next encoding */ }
  }
  return new TextDecoder("latin1").decode(data);
}

function detectDelimiter(text) {
  const sample = text.slice(0, 1000);
  const count = (ch) => sample.split(ch).length - 1;
  const counts = [[";", count(";")], [",", count(",")], ["\t", count("\t")]];
  return counts.reduce((best, cur) => (cur[1] > best[1] ? cur : best))[0];
}

function splitLine(line, delimiter) {
  const cells = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { cells.push(cell); cell = ""; }
    else cell += ch;
  }
  cells.push(cell);
  return cells;
}

const clean = (value) => value.trim().replace(/\u00a0/g, "").replace(/&nbsp;/g, "").trim();

function normalizeTime(value) {
  const [h, m] = value.split(":");
  return `${h.padStart(2, "0")}:${m}`;
}

export function parseCsv(text) {
  const lessons = [];
  let currentDate = null;
  const delimiter = detectDelimiter(text);
  for (const raw of text.split(/\r\n|\r|\n/)) {
    if (!raw) continue;
    const row = splitLine(raw, delimiter);
    if (row.every((cell) => !clean(cell))) continue;

    const dateMatch = DATE_LINE_RE.exec(row.join(" "));
    if (dateMatch) {
      currentDate = `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`;
      continue;
    }

    let start = -1;
    if (row.length >= 3 && TIME_RE.test(clean(row[1])) && TIME_RE.test(clean(row[2]))) start = 1;
    else if (row.length >= 2 && TIME_RE.test(clean(row[0])) && TIME_RE.test(clean(row[1]))) start = 0;
    if (start < 0 || !currentDate) continue;

    const col = (offset) => (start + offset < row.length ? clean(row[start + offset]) : "");
    const subject = col(4);
    if (!subject) continue;
    lessons.push({
      date: currentDate,
      time_from: normalizeTime(col(0)),
      time_to: normalizeTime(col(1)),
      duration: col(2),
      group: col(3),
      subject,
      room: col(5),
      credit: col(6),
      notes: col(7),
    });
  }
  return lessons;
}
