"""Run step checks in worker processes with a hard per-check timeout (spec §8.4).

SymPy can loop for a long time on some inputs and threads can't be killed, so each
check runs in a persistent worker process. A worker that overruns is terminated and
replaced; the check counts as `unknown` (never flagged).
"""

import asyncio
import contextlib
import importlib
import multiprocessing as mp
from collections.abc import Callable
from multiprocessing.connection import Connection
from multiprocessing.process import BaseProcess
from typing import Any

from app.logs import log_event
from app.math.verify import StepResult

_CTX = mp.get_context("spawn")  # fork is unsafe with threads (uvicorn, httpx) on macOS
STARTUP_TIMEOUT = 60.0  # spawning + importing SymPy; not counted against the check timeout


def _resolve(target: str) -> Callable[..., Any]:
    module, _, name = target.partition(":")
    fn: Callable[..., Any] = getattr(importlib.import_module(module), name)
    return fn


def _worker_main(conn: Connection, target: str, warmup: tuple[Any, ...] | None) -> None:
    fn = _resolve(target)
    if warmup is not None:
        # Pay the SymPy/latex2sympy import cost before the first real check.
        with contextlib.suppress(Exception):
            fn(*warmup)
    conn.send(("ready", None))
    while True:
        try:
            args = conn.recv()
        except EOFError:
            return
        try:
            conn.send(("ok", fn(*args)))
        except Exception as e:
            conn.send(("error", repr(e)))


class _Worker:
    def __init__(self, target: str, warmup: tuple[Any, ...] | None) -> None:
        self.target = target
        self.warmup = warmup
        self.conn: Connection
        self.proc: BaseProcess
        self.ready = False
        self._start()

    def _start(self) -> None:
        parent, child = _CTX.Pipe()
        self.conn = parent
        self.proc = _CTX.Process(
            target=_worker_main, args=(child, self.target, self.warmup), daemon=True
        )
        self.proc.start()
        child.close()
        self.ready = False

    def call(self, args: tuple[Any, ...], timeout: float) -> tuple[str, Any]:
        """Blocking call (run via a thread). Returns ("timeout", None) and restarts on overrun."""
        if not self.ready:
            if not self.conn.poll(STARTUP_TIMEOUT):
                self.restart()
                return ("error", "worker did not start")
            self.conn.recv()  # the "ready" message
            self.ready = True
        self.conn.send(args)
        if not self.conn.poll(timeout):
            self.restart()
            return ("timeout", None)
        try:
            result: tuple[str, Any] = self.conn.recv()
            return result
        except EOFError:
            self.restart()
            return ("error", "worker died")

    def restart(self) -> None:
        self.proc.terminate()
        self.proc.join(1)
        if self.proc.is_alive():
            self.proc.kill()
        self.conn.close()
        self._start()

    def close(self) -> None:
        self.conn.close()
        self.proc.terminate()
        self.proc.join(1)


class WorkerPool:
    """A fixed set of worker processes; each `run` borrows one. O(1) dispatch."""

    def __init__(
        self,
        target: str,
        size: int = 2,
        timeout: float = 2.0,
        warmup: tuple[Any, ...] | None = None,
    ) -> None:
        self.target = target
        self.timeout = timeout
        self._workers = [_Worker(target, warmup) for _ in range(size)]
        self._free: asyncio.Queue[_Worker] | None = None

    def _queue(self) -> asyncio.Queue[_Worker]:
        if self._free is None:
            self._free = asyncio.Queue()
            for w in self._workers:
                self._free.put_nowait(w)
        return self._free

    async def run(self, *args: Any) -> tuple[str, Any]:
        q = self._queue()
        worker = await q.get()
        try:
            status, value = await asyncio.to_thread(worker.call, args, self.timeout)
            if status != "ok":
                log_event("worker_" + status, target=self.target, detail=value)
            return status, value
        finally:
            q.put_nowait(worker)

    def close(self) -> None:
        for w in self._workers:
            w.close()


class StepChecker:
    """Async step verification backed by a worker pool."""

    def __init__(self, size: int = 2, timeout: float = 2.0) -> None:
        self.pool = WorkerPool(
            "app.math.verify:check_step", size=size, timeout=timeout, warmup=("x+1", "1+x")
        )

    async def check(self, prev_latex: str, curr_latex: str) -> StepResult:
        status, value = await self.pool.run(prev_latex, curr_latex)
        if status == "ok" and isinstance(value, StepResult):
            return value
        return StepResult("unknown", False, f"worker {status}")

    def close(self) -> None:
        self.pool.close()
