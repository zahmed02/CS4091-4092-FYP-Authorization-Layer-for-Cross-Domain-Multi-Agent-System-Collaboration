from fastapi import APIRouter

from app.api.v1.routers import (
    audit,
    collab,
    demo,
    live,
    metrics,
    revocations,
    scenarios,
    teams,
    tokens,
    trust,
    verify,
)

api_router = APIRouter(prefix="/api/v1")

for _router in (
    trust.router,
    teams.router,
    tokens.router,
    verify.router,
    revocations.router,
    demo.router,
    collab.router,
    metrics.router,
    audit.router,
    scenarios.router,
    live.router,
):
    api_router.include_router(_router)
