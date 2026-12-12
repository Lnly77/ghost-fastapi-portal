// small json wrapper around localStorage; every call is safe when storage is blocked
const PREFIX = "sp.";

export function load(key, fallback) {
  try {
    const raw = globalThis.localStorage.getItem(PREFIX + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

export function save(key, value) {
  try {
    globalThis.localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch (e) {
    return false;
  }
}

export function remove(key) {
  try { globalThis.localStorage.removeItem(PREFIX + key); } catch (e) { /* storage unavailable */ }
}
