from fastapi import APIRouter, Depends

from app.api.deps import RedisClient, require_admin
from app.api.v1.routers.live import collect_metrics

router = APIRouter(
    prefix="/metrics",
    tags=["metrics"],
    dependencies=[Depends(require_admin)],
)


@router.get("/process")
async def process_metrics(redis: RedisClient) -> dict:
    """Server-side memory figures used by the benchmark harness.

    rss_bytes is the resident memory of the process answering this request.
    The Redis figures separate stored data (dataset, keys) from connection
    buffers, so state growth can be told apart from traffic growth.
    """
    return await collect_metrics(redis)
