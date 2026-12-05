"""Background loop that keeps the cached schedule fresh."""
import asyncio

from . import config, schedule_service

RETRY_MINUTES = 5


async def run_forever() -> None:
    while True:
        ok = await asyncio.to_thread(schedule_service.refresh_once)
        await asyncio.sleep((config.refresh_minutes() if ok else RETRY_MINUTES) * 60)
