import json
import uuid
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models import AuditEventType, AuditLogEvent


def _jsonable(detail: dict[str, Any] | None) -> dict[str, Any] | None:
    if detail is None:
        return None
    return json.loads(json.dumps(detail, default=str))


def record_event(
    db: AsyncSession,
    event_type: AuditEventType,
    *,
    team_id: uuid.UUID | None = None,
    token_id: uuid.UUID | None = None,
    detail: dict[str, Any] | None = None,
) -> AuditLogEvent:
    """Stage an audit row on the session. The caller commits."""
    event = AuditLogEvent(
        event_type=event_type,
        team_id=team_id,
        token_id=token_id,
        detail=_jsonable(detail),
    )
    db.add(event)
    return event


async def list_events(
    db: AsyncSession, limit: int = 50, event_type: AuditEventType | None = None
) -> list[AuditLogEvent]:
    stmt = select(AuditLogEvent).order_by(AuditLogEvent.timestamp.desc()).limit(limit)
    if event_type is not None:
        stmt = stmt.where(AuditLogEvent.event_type == event_type)
    return list((await db.execute(stmt)).scalars().all())


async def event_stats(db: AsyncSession) -> dict[str, Any]:
    """Totals over the whole audit log, not a recent page of it.

    The dashboard's counters must stay right however many agents take part,
    so they come from here (and are then advanced live), never from counting
    the rows of a limited list.
    """
    by_type = {
        (et.value if hasattr(et, "value") else str(et)): n
        for et, n in (
            await db.execute(
                select(AuditLogEvent.event_type, func.count()).group_by(
                    AuditLogEvent.event_type
                )
            )
        ).all()
    }
    own = get_settings().trust_domain_id
    issuer = AuditLogEvent.detail["issuer"].astext

    async def count(*where: Any) -> int:
        stmt = select(func.count()).select_from(AuditLogEvent).where(*where)
        return int((await db.execute(stmt)).scalar_one())

    # Cross-domain: tokens issued elsewhere and checked here, and revocation
    # notices that arrived from a peer.
    cross = {
        "accepted": await count(
            AuditLogEvent.event_type == AuditEventType.TOKEN_VERIFIED, issuer != own
        ),
        "refused": await count(
            AuditLogEvent.event_type == AuditEventType.TOKEN_REJECTED, issuer != own
        ),
        "synced": await count(
            AuditLogEvent.event_type == AuditEventType.TOKEN_REVOKED,
            AuditLogEvent.detail["source"].astext == "peer_sync",
        ),
    }
    return {"total": sum(by_type.values()), "by_type": by_type, "cross": cross}
