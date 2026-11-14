import asyncio
import time

import pytest

from app.math.pool import StepChecker, WorkerPool


@pytest.fixture(scope="module")
def checker() -> StepChecker:
    return StepChecker(size=1, timeout=10.0)  # generous: first spawn imports SymPy


async def test_checks_run_in_a_worker(checker: StepChecker) -> None:
    res = await checker.check("2x + 3 = 7", "2x = 10")
    assert res.verdict == "mistake"
    assert (await checker.check("2x + 3 = 7", "2x = 4")).verdict == "ok"


async def test_timeout_kills_and_replaces_the_worker() -> None:
    pool = WorkerPool("tests.slow:nap", size=1, timeout=0.5)
    try:
        start = time.perf_counter()
        assert await pool.run(30.0) == ("timeout", None)
        assert time.perf_counter() - start < 5
        # The replacement worker serves the next call.
        assert await pool.run(0.0) == ("ok", "done")
    finally:
        pool.close()


async def test_errors_are_reported_not_raised() -> None:
    pool = WorkerPool("tests.slow:boom", size=1, timeout=5)
    try:
        status, detail = await pool.run()
        assert status == "error" and "boom" in detail
    finally:
        pool.close()


async def test_parallel_calls_share_the_pool() -> None:
    pool = WorkerPool("tests.slow:nap", size=2, timeout=5)
    try:
        results = await asyncio.gather(*(pool.run(0.05) for _ in range(5)))
        assert results == [("ok", "done")] * 5
    finally:
        pool.close()


async def test_step_checker_timeout_is_unknown() -> None:
    sc = StepChecker(size=1, timeout=0.001)
    try:
        res = await sc.check("2x + 3 = 7", "2x = 10")
        assert res.verdict == "unknown" and "timeout" in res.reason
    finally:
        sc.close()
