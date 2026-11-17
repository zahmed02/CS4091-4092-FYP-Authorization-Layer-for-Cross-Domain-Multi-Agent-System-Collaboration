"""
WebSocket stream for the live dashboard: GET /api/v1/live (upgrade).

Server -> browser messages are JSON envelopes {type, domain, ts, data}:
  hello            once, on connect (domain, protocol version, server time)
  audit            an audit row, same shape as GET /audit-events items
  scenario.started a scenario run began
  scenario.event   one scenario event, plus the run's current state
  scenario.state   the run's state changed (pace, waiting, finished)
  metrics          process memory figures, every METRICS_EVERY_S
  health           database / Redis / key checks, every HEALTH_EVERY_S
  pong             reply to a browser ping, for round-trip time
  resync           the browser fell behind; it should refetch everything

Browser -> server: {"type": "ping", "t": <client clock ms>}.

The endpoint is admin only, like the audit API. Browsers cannot set headers
on a WebSocket, so the dashboard's dev proxy adds X-Admin-Key on the upgrade
request, exactly as it does for plain HTTP.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import os
import secrets
import time

import psutil
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from redis.exceptions import RedisError, ResponseError
from sqlalchemy import text

from app.core.config import get_settings
from app.core.events import hub
from app.db.session import engine

router = APIRouter(tags=["live"])
log = logging.getLogger(__name__)

PROTOCOL = 1
METRICS_EVERY_S = 2.0
HEALTH_EVERY_S = 5.0
_proc = psutil.Process(os.getpid())


def _authorised(ws: WebSocket) -> bool:
    expected = get_settings().admin_api_key.encode("utf-8")
    given = ws.headers.get("x-admin-key", "").encode("utf-8")
    return bool(given) and secrets.compare_digest(given, expected)


async def collect_metrics(redis) -> dict:
    try:
        mem = await redis.info("memory")
    except ResponseError:
        mem = {}  # some managed Redis services disable INFO; report zeros
    return {
        "pid": _proc.pid,
        "rss_bytes": _proc.memory_info().rss,
        "threads": _proc.num_threads(),
        "redis_used_memory_bytes": int(mem.get("used_memory", 0)),
        "redis_dataset_bytes": int(mem.get("used_memory_dataset", 0)),
        "redis_keys": int(await redis.dbsize()),
        "audit_verifications": get_settings().audit_verifications,
    }


async def collect_health(redis) -> dict:
    s = get_settings()
    db_ok = redis_ok = False
    with contextlib.suppress(Exception):
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        db_ok = True
    with contextlib.suppress(Exception):
        redis_ok = bool(await redis.ping())
    keys_ok = (
        s.jwt_private_key_full_path.is_file() and s.jwt_public_key_full_path.is_file()
    )
    return {"reachable": True, "db": db_ok, "redis": redis_ok, "keys": keys_ok}


async def ticker(redis) -> None:
    """Pushes per-process figures while at least one socket is connected."""
    last_health = 0.0
    while True:
        await asyncio.sleep(METRICS_EVERY_S)
        if hub.subscriber_count == 0:
            continue
        try:
            hub.publish_local("metrics", await collect_metrics(redis))
        except (RedisError, OSError):
            pass  # the health message below reports Redis as down
        now = time.monotonic()
        if now - last_health >= HEALTH_EVERY_S:
            last_health = now
            hub.publish_local("health", await collect_health(redis))


@router.websocket("/live")
async def live(ws: WebSocket) -> None:
    if not _authorised(ws):
        # 4401: application close code, mirrors HTTP 401. The browser stops
        # retrying on this code instead of hammering the server.
        await ws.accept()
        await ws.close(code=4401, reason="Missing or invalid X-Admin-Key")
        return

    await ws.accept()
    sub = hub.subscribe()
    redis = ws.app.state.redis
    try:
        await ws.send_text(
            hub.envelope(
                "hello",
                {
                    "protocol": PROTOCOL,
                    "server_time": time.time(),
                    "via_redis": hub.via_redis,
                    "subscribers": hub.subscriber_count,
                    "metrics_every_s": METRICS_EVERY_S,
                },
            )
        )
        # First figures immediately, so the page does not wait a full tick.
        with contextlib.suppress(Exception):
            await ws.send_text(hub.envelope("health", await collect_health(redis)))
            await ws.send_text(hub.envelope("metrics", await collect_metrics(redis)))

        async def pump() -> None:
            while True:
                raw = await sub.queue.get()
                if sub.lagged:
                    sub.lagged = False
                    await ws.send_text(hub.envelope("resync", {"reason": "lagged"}))
                    continue
                await ws.send_text(raw)

        async def receive() -> None:
            while True:
                msg = await ws.receive_text()
                try:
                    body = json.loads(msg)
                except ValueError:
                    continue
                if isinstance(body, dict) and body.get("type") == "ping":
                    await ws.send_text(
                        hub.envelope(
                            "pong", {"t": body.get("t"), "server_time": time.time()}
                        )
                    )

        tasks = [asyncio.create_task(pump()), asyncio.create_task(receive())]
        done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for task in pending:
            task.cancel()
        for task in done:
            exc = task.exception()
            if exc and not isinstance(exc, WebSocketDisconnect):
                log.debug("live socket ended: %r", exc)
    except WebSocketDisconnect:
        pass
    finally:
        hub.unsubscribe(sub)
