"""
Live event bus behind the dashboard WebSocket (/api/v1/live).

Producers call `hub.publish(type, data)` from anywhere (sync or async code).
The message goes out on this domain's Redis pub/sub channel, and a listener
task fans every message on that channel out to the sockets connected to this
process. Routing through Redis means every uvicorn worker sees every event,
not only the one that produced it.

If Redis is unreachable the hub falls back to delivering locally, so a live
demo keeps working; it switches back once the listener reconnects. A
subscription that connects but silently never delivers (a proxy without
pub/sub, a misbehaving server) is caught too: the hub sends itself a probe
every PROBE_EVERY_S and only routes through Redis while probes come back.

Per-process figures (memory, health) are not published through Redis: each
socket wants the numbers of the process it is talking to, so the ticker
delivers them locally.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import time
from typing import Any

from redis.asyncio import Redis
from redis.exceptions import RedisError

log = logging.getLogger(__name__)

QUEUE_SIZE = 512
PROBE_EVERY_S = 15.0
PROBE_DEADLINE_S = 3.0
_PROBE = "__live_probe__:"


class Subscriber:
    """One connected socket's mailbox. A slow client never blocks producers:
    when the mailbox overflows it is emptied and flagged, and the socket tells
    the browser to refetch everything instead of replaying a partial stream."""

    __slots__ = ("lagged", "queue")

    def __init__(self) -> None:
        self.queue: asyncio.Queue[str] = asyncio.Queue(maxsize=QUEUE_SIZE)
        self.lagged = False

    def offer(self, raw: str) -> None:
        try:
            self.queue.put_nowait(raw)
        except asyncio.QueueFull:
            while not self.queue.empty():
                self.queue.get_nowait()
            self.lagged = True


class EventHub:
    def __init__(self) -> None:
        self.domain = ""
        self.channel = ""
        self._redis: Redis | None = None
        self._subs: set[Subscriber] = set()
        self._listener: asyncio.Task[None] | None = None
        self._listening = False
        self._outbox: asyncio.Queue[str] = asyncio.Queue(maxsize=10_000)
        self._sender: asyncio.Task[None] | None = None
        self._probe: str | None = None
        self.published = 0

    # ---- lifecycle -------------------------------------------------------

    def start(self, redis: Redis, domain: str) -> None:
        self._redis = redis
        self.domain = domain
        self.channel = f"authlayer:{domain}:live"
        self._listener = asyncio.create_task(self._listen(), name="live-listener")
        self._sender = asyncio.create_task(self._send_loop(), name="live-sender")

    async def stop(self) -> None:
        for task in (self._listener, self._sender):
            if task:
                task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await task

    # ---- subscribers -----------------------------------------------------

    def subscribe(self) -> Subscriber:
        sub = Subscriber()
        self._subs.add(sub)
        return sub

    def unsubscribe(self, sub: Subscriber) -> None:
        self._subs.discard(sub)

    @property
    def subscriber_count(self) -> int:
        return len(self._subs)

    @property
    def via_redis(self) -> bool:
        return self._listening

    # ---- publishing ------------------------------------------------------

    def envelope(self, type_: str, data: Any) -> str:
        return json.dumps(
            {"type": type_, "domain": self.domain, "ts": time.time(), "data": data},
            default=str,
        )

    def publish(self, type_: str, data: Any) -> None:
        """Fire and forget. Safe to call from sync code inside the event loop
        (SQLAlchemy session hooks, scenario sinks)."""
        if not self.channel:
            return  # hub not started (CLI scripts, unit tests)
        raw = self.envelope(type_, data)
        self.published += 1
        if not self._listening:
            self.deliver_local(raw)
            return
        try:
            # One sender task drains this queue, so events keep their order.
            self._outbox.put_nowait(raw)
        except asyncio.QueueFull:
            self.deliver_local(raw)

    def publish_local(self, type_: str, data: Any) -> None:
        """Deliver to this process's sockets only (per-process figures)."""
        if self._subs:
            self.deliver_local(self.envelope(type_, data))

    def deliver_local(self, raw: str) -> None:
        for sub in tuple(self._subs):
            sub.offer(raw)

    async def _send_loop(self) -> None:
        assert self._redis is not None
        while True:
            raw = await self._outbox.get()
            try:
                await self._redis.publish(self.channel, raw)
            except (RedisError, OSError):
                self.deliver_local(raw)

    async def _listen(self) -> None:
        backoff = 0.5
        while True:
            assert self._redis is not None
            pubsub = self._redis.pubsub(ignore_subscribe_messages=True)
            prober: asyncio.Task[None] | None = None
            try:
                await pubsub.subscribe(self.channel)
                backoff = 0.5
                prober = asyncio.create_task(self._probe_loop(), name="live-probe")
                async for msg in pubsub.listen():
                    if msg.get("type") != "message":
                        continue
                    data = msg["data"]
                    if data.startswith(_PROBE):
                        if data == self._probe:
                            self._probe = None
                            if not self._listening:
                                log.info(
                                    "live hub routing through Redis on %s", self.channel
                                )
                            self._listening = True
                        continue
                    self.deliver_local(data)
            except asyncio.CancelledError:
                raise
            except (RedisError, OSError) as exc:
                log.warning(
                    "live hub lost Redis (%s); local fan-out until it returns", exc
                )
            finally:
                self._listening = False
                if prober:
                    prober.cancel()
                with contextlib.suppress(Exception):
                    await pubsub.aclose()
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, 10.0)

    async def _probe_loop(self) -> None:
        """Proves the subscription delivers; falls back to local fan-out if not."""
        assert self._redis is not None
        while True:
            nonce = f"{_PROBE}{time.monotonic_ns()}"
            self._probe = nonce
            with contextlib.suppress(RedisError, OSError):
                await self._redis.publish(self.channel, nonce)
            await asyncio.sleep(PROBE_DEADLINE_S)
            if self._probe == nonce and self._listening:
                log.warning("live hub probe lost on %s; local fan-out", self.channel)
                self._listening = False
            await asyncio.sleep(PROBE_EVERY_S - PROBE_DEADLINE_S)


hub = EventHub()
