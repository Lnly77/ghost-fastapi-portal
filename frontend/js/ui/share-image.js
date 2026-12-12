// png images for sharing, drawn on a canvas (no external libraries)
import { fullDate, shortDate, weekdayName } from "../lib/dates.js";
import { lessonType, tint, typeColor } from "../lib/types.js";

const FONT = "Inter, 'Segoe UI', system-ui, sans-serif";
const ACCENT = "#f2a400";

function wrap(ctx, text, maxWidth) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) { lines.push(line); line = word; } else line = trial;
  }
  if (line) lines.push(line);
  return lines;
}

function toBlob(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no image"))), "image/png"));
}

function makeCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// rows: [{title, meta, color, badge}]
async function renderRows({ heading, subheading, rows, emptyText }) {
  const width = 1080;
  const pad = 56;
  const probe = makeCanvas(width, 10).getContext("2d");
  probe.font = `600 34px ${FONT}`;
  const metaProbe = makeCanvas(width, 10).getContext("2d");
  metaProbe.font = `500 26px ${FONT}`;
  const laid = rows.map((row) => ({
    ...row,
    lines: wrap(probe, row.title, width - pad * 2 - 300),
    metaLines: row.meta ? wrap(metaProbe, row.meta, width - pad * 2 - 300) : [],
  }));
  const rowHeight = (row) => Math.max(128, 62 + row.lines.length * 42 + row.metaLines.length * 32 + (row.badge ? 44 : 0));
  const height = 330 + (laid.length ? laid.reduce((sum, row) => sum + rowHeight(row) + 18, 0) : 120) + 50;
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#f5efe2";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#ffffff";
  roundRect(ctx, 24, 24, width - 48, height - 48, 36);
  ctx.fill();
  ctx.fillStyle = ACCENT;
  roundRect(ctx, 56, 54, width - 112, 12, 6);
  ctx.fill();
  ctx.fillStyle = ACCENT;
  roundRect(ctx, pad, 88, 188, 42, 21);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 20px ${FONT}`;
  ctx.fillText("PLAN DNIA", pad + 24, 116);
  ctx.fillStyle = "#111";
  ctx.font = `800 58px ${FONT}`;
  ctx.fillText(heading, pad, 188);
  ctx.fillStyle = "#6b6f76";
  ctx.font = `500 30px ${FONT}`;
  ctx.fillText(subheading, pad, 232);

  let y = 268;
  if (!laid.length) {
    ctx.fillStyle = "#6b6f76";
    ctx.font = `500 34px ${FONT}`;
    ctx.fillText(emptyText, pad, y + 60);
  }
  for (const row of laid) {
    const h = rowHeight(row);
    ctx.fillStyle = tint(row.color, 0.1);
    roundRect(ctx, pad, y, width - pad * 2, h, 28);
    ctx.fill();
    ctx.fillStyle = row.color;
    roundRect(ctx, pad, y, 14, h, 7);
    ctx.fill();
    roundRect(ctx, pad + 36, y + 28, 210, 48, 20);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 24px ${FONT}`;
    ctx.textAlign = "center";
    ctx.fillText(row.time, pad + 141, y + 60);
    ctx.textAlign = "left";
    ctx.fillStyle = "#111";
    ctx.font = `600 34px ${FONT}`;
    row.lines.forEach((line, i) => ctx.fillText(line, pad + 290, y + 58 + i * 42));
    ctx.fillStyle = "#6b6f76";
    ctx.font = `500 26px ${FONT}`;
    const metaY = y + 58 + row.lines.length * 42 - 6 + 20;
    row.metaLines.forEach((line, i) => ctx.fillText(line, pad + 290, metaY + i * 32));
    if (row.badge) {
      ctx.fillStyle = row.color;
      ctx.font = `700 20px ${FONT}`;
      ctx.fillText(row.badge, pad + 290, metaY + row.metaLines.length * 32 + 22);
    }
    y += h + 18;
  }
  ctx.fillStyle = "#6b6f76";
  ctx.font = `600 22px ${FONT}`;
  ctx.fillText("ideis · Uniwersytet DSW", pad, height - 48);
  return toBlob(canvas);
}

export function renderDayImage({ date, lessons, colors }) {
  const rows = lessons
    .filter((l) => l.date === date)
    .sort((a, b) => a.time_from.localeCompare(b.time_from))
    .map((l) => ({
      time: `${l.time_from}–${l.time_to}`,
      title: l.subject,
      meta: [l.room && `sala ${l.room}`, l.group.split(",")[0]].filter(Boolean).join("  ·  "),
      color: typeColor(lessonType(l), colors),
      badge: l.mark && l.mark.kind ? (l.mark.kind === "exam" ? "Egzamin" : "Kolokwium") : "",
    }));
  const dateLabel = fullDate(date);
  const countLabel = rows.length === 1 ? "zajęcie" : rows.length >= 2 && rows.length <= 4 ? "zajęcia" : "zajęć";
  return renderRows({
    heading: "Plan dnia",
    subheading: `${dateLabel} · ${rows.length} ${countLabel}`,
    rows,
    emptyText: "Brak zajęć w tym dniu",
  });
}

export function renderImportantImage(items) {
  const colorOf = (label) => (label === "Egzamin" ? "#d63b3b" : label === "Kolokwium" ? "#ee7d0f" : "#1aa6a6");
  const rows = items.map((i) => ({
    time: `${shortDate(i.date)}${i.timeFrom ? ` ${i.timeFrom}` : ""}`,
    title: `${i.label}: ${i.subject}`,
    meta: [weekdayName(i.date), i.note].filter(Boolean).join("  ·  "),
    color: colorOf(i.label),
  }));
  return renderRows({ heading: "Ważne daty", subheading: "Egzaminy, kolokwia i moje notatki", rows, emptyText: "Brak ważnych dat" });
}

export async function shareImage(blob, filename, title) {
  const file = typeof File === "function" ? new File([blob], filename, { type: "image/png" }) : null;
  const nav = globalThis.navigator;
  try {
    if (file && nav && nav.canShare && nav.canShare({ files: [file] })) {
      await nav.share({ files: [file], title });
      return "shared";
    }
  } catch (error) {
    if (error && error.name === "AbortError") return "cancelled";
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return "downloaded";
}

export async function shareText(text, title) {
  const nav = globalThis.navigator;
  try {
    if (nav && nav.share) { await nav.share({ title, text }); return "shared"; }
    if (nav && nav.clipboard) { await nav.clipboard.writeText(text); return "copied"; }
  } catch (error) {
    if (error && error.name === "AbortError") return "cancelled";
  }
  return "unsupported";
}

export { tint };
