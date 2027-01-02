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

export async function fetchNews(fetchImpl = globalThis.fetch) {
  const config = globalThis.APP_CONFIG || {};
  if (!config.ghostUrl || !config.ghostContentApiKey) {
    throw new Error("Skonfiguruj adres Ghost i klucz Content API w frontend/js/config.js.");
  }
  const url = new URL("/ghost/api/content/posts/", config.ghostUrl);
  url.searchParams.set("key", config.ghostContentApiKey);
  url.searchParams.set("limit", "12");
  url.searchParams.set("fields", "title,excerpt,url,published_at");

  const response = await fetchImpl(url);
  if (!response.ok) throw new Error(`Ghost zwrócił błąd (HTTP ${response.status}).`);
  const data = await response.json();
  if (!data || !Array.isArray(data.posts) || data.posts.some((post) => !post || typeof post !== "object")) {
    throw new Error("Ghost zwrócił nieprawidłową odpowiedź.");
  }
  return data.posts;
}

export async function sendReport(payload, fetchImpl = globalThis.fetch) {
  const base = (globalThis.APP_CONFIG && globalThis.APP_CONFIG.apiBase) || globalThis.location.origin;
  const url = new URL("/api/v1/reports", base);
  const response = await fetchImpl(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(`Serwer zwrócił błąd (HTTP ${response.status}).`);
  return response.json();
}
