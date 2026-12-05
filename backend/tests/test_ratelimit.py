from app.ratelimit import RateLimiter


def test_limit_is_per_key_and_expires():
    limiter = RateLimiter(window_seconds=100)
    assert limiter.allow("a", 2, now=0) and limiter.allow("a", 2, now=1)
    assert not limiter.allow("a", 2, now=2)          # Third hit inside the window.
    assert limiter.allow("b", 2, now=2)              # Other clients are independent.
    assert limiter.allow("a", 2, now=101)            # The first hit has expired.
