"""Per-client rate limiting (spec §13 Phase 7): a token bucket per (route, client) in memory.

O(1) per request. Buckets refill continuously; idle buckets are dropped lazily so memory
stays bounded by active clients. One API process per deploy, so in-memory is enough;
a multi-instance deploy would move this to Redis.
"""

import time
from collections import OrderedDict
from dataclasses import dataclass

from fastapi import HTTPException, Request


@dataclass
class _Bucket:
    tokens: float
    updated: float


class RateLimiter:
    def __init__(self, capacity: int, per_seconds: float, max_clients: int = 10_000) -> None:
        self.capacity = capacity
        self.rate = capacity / per_seconds  # tokens per second
        self.max_clients = max_clients
        self._buckets: OrderedDict[str, _Bucket] = OrderedDict()

    def take(self, key: str, now: float | None = None) -> float:
        """Spend one token. Returns 0 if allowed, else seconds until the next token."""
        t = time.monotonic() if now is None else now
        b = self._buckets.get(key)
        if b is None:
            b = _Bucket(float(self.capacity), t)
            self._buckets[key] = b
            if len(self._buckets) > self.max_clients:
                self._buckets.popitem(last=False)  # forget the least recently seen client
        else:
            b.tokens = min(self.capacity, b.tokens + (t - b.updated) * self.rate)
            b.updated = t
            self._buckets.move_to_end(key)
        if b.tokens >= 1:
            b.tokens -= 1
            return 0.0
        return (1 - b.tokens) / self.rate


def client_key(request: Request, trust_proxy: bool = False) -> str:
    """The caller's IP. X-Forwarded-For is only trusted behind a known proxy (TRUST_PROXY=1);
    otherwise any client could dodge the limit by sending a fake header."""
    fwd = request.headers.get("x-forwarded-for", "") if trust_proxy else ""
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "?"


def enforce(limiter: RateLimiter, key: str) -> None:
    wait = limiter.take(key)
    if wait > 0:
        raise HTTPException(
            status_code=429,
            detail="Too many requests. Try again in a few seconds.",
            headers={"Retry-After": str(max(1, round(wait)))},
        )
