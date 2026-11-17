"""Live WebSocket stream: hub fan-out, back-pressure, auth and the wire protocol.

Runs without Postgres or a real Redis: fakeredis stands in for Redis, and the
database URL only has to parse (the health message reports it as down).
"""

from __future__ import annotations

import asyncio
import json
import os

# Settings are read at import time; give them something valid first.
os.environ.setdefault("TRUST_DOMAIN_ID", "domain-test")
os.environ.setdefault("DATABASE_URL", "sqlite+aiosqlite:///:memory:")
os.environ.setdefault("REDIS_URL", "redis://localhost:6399/0")
os.environ.setdefault("JWT_PRIVATE_KEY_PATH", "./keys/none-private.pem")
os.environ.setdefault("JWT_PUBLIC_KEY_PATH", "./keys/none-public.pem")
os.environ.setdefault("ADMIN_API_KEY", "test-admin-key")

import pytest

fakeredis = pytest.importorskip("fakeredis")

from fastapi import FastAPI
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.api.v1.routers import live
from app.core.config import get_settings
from app.core.events import QUEUE_SIZE, EventHub, Subscriber, hub

KEY = get_settings().admin_api_key


# ---- hub ---------------------------------------------------------------------


def test_unstarted_hub_is_a_no_op() -> None:
    h = EventHub()
    sub = h.subscribe()
    h.publish("audit", {"x": 1})  # CLI scripts and tests never start the hub
    assert sub.queue.empty()


def test_publish_falls_back_to_local_fan_out_without_redis() -> None:
    h = EventHub()
    h.channel, h.domain = "authlayer:d:live", "d"  # started, listener not up
    a, b = h.subscribe(), h.subscribe()
    h.publish("audit", {"event_type": "token_issued"})
    for sub in (a, b):
        msg = json.loads(sub.queue.get_nowait())
        assert msg["type"] == "audit"
        assert msg["domain"] == "d"
        assert msg["data"] == {"event_type": "token_issued"}


def test_slow_subscriber_is_flagged_not_blocking() -> None:
    sub = Subscriber()
    for i in range(QUEUE_SIZE + 5):
        sub.offer(str(i))
    assert sub.lagged
    assert sub.queue.qsize() < QUEUE_SIZE


def test_messages_round_trip_through_redis_in_order() -> None:
    async def scenario() -> list[int]:
        h = EventHub()
        h.start(fakeredis.FakeAsyncRedis(decode_responses=True), "d")
        sub = h.subscribe()
        for _ in range(50):
            if h.via_redis:
                break
            await asyncio.sleep(0.02)
        assert h.via_redis
        for i in range(20):
            h.publish("scenario.event", {"seq": i})
        got = [
            json.loads(await asyncio.wait_for(sub.queue.get(), 2))["data"]["seq"]
            for _ in range(20)
        ]
        await h.stop()
        return got

    assert asyncio.run(scenario()) == list(range(20))


# ---- websocket endpoint ------------------------------------------------------


@pytest.fixture
def client() -> TestClient:
    app = FastAPI()
    app.include_router(live.router, prefix="/api/v1")
    app.state.redis = fakeredis.FakeAsyncRedis(decode_responses=True)
    hub.channel, hub.domain = "authlayer:domain-test:live", "domain-test"
    return TestClient(app)


def _until(ws, type_: str, limit: int = 10) -> dict:
    for _ in range(limit):
        msg = ws.receive_json()
        if msg["type"] == type_:
            return msg
    raise AssertionError(f"no {type_} message")


def test_socket_rejects_missing_admin_key(client: TestClient) -> None:
    with (
        client.websocket_connect("/api/v1/live") as ws,
        pytest.raises(WebSocketDisconnect) as exc,
    ):
        ws.receive_json()
    assert exc.value.code == 4401


def test_socket_greets_then_streams_published_events(client: TestClient) -> None:
    with client.websocket_connect("/api/v1/live", headers={"X-Admin-Key": KEY}) as ws:
        hello = ws.receive_json()
        assert hello["type"] == "hello"
        assert hello["data"]["protocol"] == live.PROTOCOL

        health = _until(ws, "health")
        assert health["data"]["reachable"] is True
        assert set(health["data"]) == {"reachable", "db", "redis", "keys"}

        hub.publish("audit", {"event_id": "e1", "event_type": "token_revoked"})
        audit = _until(ws, "audit")
        assert audit["data"]["event_id"] == "e1"

        ws.send_json({"type": "ping", "t": 123.5})
        pong = _until(ws, "pong")
        assert pong["data"]["t"] == 123.5
    assert hub.subscriber_count == 0  # the mailbox is released on disconnect
