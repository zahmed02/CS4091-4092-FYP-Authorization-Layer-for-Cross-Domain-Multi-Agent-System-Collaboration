"""
Pushes every audit row to the live hub once its transaction commits.

`record_event` only stages a row; the caller decides when to commit. Hooking
the session (rather than record_event) means the dashboard never sees an
event that was rolled back, and no call site has to remember to publish.

The rows are serialised in after_flush, while their attributes are still
loaded, because touching an expired attribute in after_commit would trigger
lazy IO, which the async session forbids.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from sqlalchemy import event
from sqlalchemy.orm import Session

from app.core.events import hub
from app.models import AuditLogEvent

_KEY = "live_audit_rows"


def serialise(row: AuditLogEvent) -> dict[str, Any]:
    """Same shape as AuditEventOut, read without triggering lazy loads."""
    d = row.__dict__
    ts = d.get("timestamp") or datetime.now(UTC)
    et = d.get("event_type")
    return {
        "event_id": str(d.get("event_id")),
        "event_type": getattr(et, "value", et),
        "team_id": str(d["team_id"]) if d.get("team_id") else None,
        "token_id": str(d["token_id"]) if d.get("token_id") else None,
        "timestamp": ts.isoformat(),
        "detail": d.get("detail"),
    }


@event.listens_for(Session, "after_flush")
def _collect(session: Session, _ctx: Any) -> None:
    rows = [serialise(o) for o in session.new if isinstance(o, AuditLogEvent)]
    if rows:
        session.info.setdefault(_KEY, []).extend(rows)


@event.listens_for(Session, "after_commit")
def _publish(session: Session) -> None:
    for row in session.info.pop(_KEY, ()):
        hub.publish("audit", row)


@event.listens_for(Session, "after_rollback")
def _discard(session: Session) -> None:
    session.info.pop(_KEY, None)
