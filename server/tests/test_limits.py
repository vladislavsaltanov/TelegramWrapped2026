from __future__ import annotations

from app.limits import DeezerRateLimiter, SearchRateLimiter


class FakeClock:
    def __init__(self) -> None:
        self.now = 0.0
        self.sleeps: list[float] = []

    def __call__(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.sleeps.append(seconds)
        self.now += seconds


def test_deezer_limiter_allows_40_per_5s_then_waits():
    clock = FakeClock()
    limiter = DeezerRateLimiter(clock=clock, sleep=clock.sleep)
    for _ in range(40):
        limiter.acquire()
    assert clock.now == 0.0
    assert clock.sleeps == []

    limiter.acquire()
    assert clock.sleeps == [5.0]
    assert clock.now == 5.0

    for _ in range(39):
        limiter.acquire()
    assert clock.sleeps == [5.0]


def test_deezer_limiter_45_requests_wait_once():
    clock = FakeClock()
    limiter = DeezerRateLimiter(clock=clock, sleep=clock.sleep)
    for _ in range(45):
        limiter.acquire()
    assert clock.sleeps == [5.0]
    assert clock.now == 5.0


def test_search_limiter_30_per_minute_and_retry_after():
    clock = FakeClock()
    limiter = SearchRateLimiter(clock=clock)
    for _ in range(30):
        assert limiter.check("1.2.3.4") == (True, 0)

    assert limiter.check("1.2.3.4") == (False, 60)
    clock.now = 30.0
    assert limiter.check("1.2.3.4") == (False, 30)
    clock.now = 59.999
    assert limiter.check("1.2.3.4") == (False, 1)
    clock.now = 60.0
    assert limiter.check("1.2.3.4") == (True, 0)
    assert limiter.check("1.2.3.4") == (True, 0)
    assert limiter.check("5.6.7.8") == (True, 0)


def test_search_limiter_cleans_up_stale_buckets():
    clock = FakeClock()
    limiter = SearchRateLimiter(clock=clock)
    assert limiter.check("old-ip") == (True, 0)
    clock.now = 61.0
    assert limiter.check("new-ip") == (True, 0)
    assert "old-ip" not in limiter._buckets
    assert "new-ip" in limiter._buckets
