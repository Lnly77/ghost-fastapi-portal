// backend access: the schedule endpoint and its error answers
export async function fetchSchedule(plan, { force = false } = {}, fetchImpl = globalThis.fetch) {
  const base = (globalThis.APP_CONFIG && globalThis.APP_CONFIG.apiBase) || globalThis.location.origin;
  const url = new URL("/api/v1/schedule", base);
  url.searchParams.set("schedule", String(plan));
  url.searchParams.set("days", "400");
  url.searchParams.set("past_days", "400");
  if (force) url.searchParams.set("refresh", "true");
  const response = await fetchImpl(url);
  if (response.ok) return { ok: true, data: await response.json() };
  let detail = "";
  try { detail = (await response.json()).detail; } catch (e) { /* no json body */ }
  return { ok: false, status: response.status, detail: typeof detail === "string" ? detail : "" };
}
