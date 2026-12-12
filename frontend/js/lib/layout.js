// places overlapping lessons of one day side by side
import { toMin } from "./dates.js";

export function layoutDay(lessons) {
  const sorted = lessons.slice().sort((a, b) => toMin(a.time_from) - toMin(b.time_from) || toMin(a.time_to) - toMin(b.time_to));
  const placed = [];
  let cluster = [];
  let clusterEnd = -1;
  const flush = () => {
    const lanes = cluster.reduce((max, item) => Math.max(max, item.lane + 1), 1);
    for (const item of cluster) item.lanes = lanes;
    cluster = [];
  };
  for (const lesson of sorted) {
    const start = toMin(lesson.time_from);
    if (start >= clusterEnd) { flush(); clusterEnd = -1; }
    const used = new Set(cluster.filter((c) => toMin(c.lesson.time_to) > start).map((c) => c.lane));
    let lane = 0;
    while (used.has(lane)) lane++;
    const item = { lesson, lane, lanes: 1 };
    cluster.push(item);
    placed.push(item);
    clusterEnd = Math.max(clusterEnd, toMin(lesson.time_to));
  }
  flush();
  return placed;
}

// visible hours of a week grid: at least 8:00-18:00, wider when lessons need it
export function hourRange(lessons) {
  let first = 8;
  let last = 18;
  for (const l of lessons) {
    first = Math.min(first, Math.floor(toMin(l.time_from) / 60));
    last = Math.max(last, Math.ceil(toMin(l.time_to) / 60));
  }
  return { first, last };
}
