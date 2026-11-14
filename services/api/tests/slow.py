"""Worker targets used by the pool tests."""

import time


def nap(seconds: float) -> str:
    time.sleep(seconds)
    return "done"


def boom() -> None:
    raise ValueError("boom")
