"""Tiny in-memory rate limiter (sliding window per key)."""
import threading
import time


class RateLimiter:
    def __init__(self, window_seconds: int = 3600) -> None:
        self.window = window_seconds
        self._hits: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str, limit: int, now: float | None = None) -> bool:
        now = time.monotonic() if now is None else now
        with self._lock:
            hits = [t for t in self._hits.get(key, []) if now - t < self.window]
            if len(hits) >= limit:
                self._hits[key] = hits
                return False
            hits.append(now)
            self._hits[key] = hits
            if len(self._hits) > 10_000:   # Drop keys that have gone quiet.
                self._hits = {k: v for k, v in self._hits.items() if v and now - v[-1] < self.window}
            return True

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()
