"""Operator telemetry for deliberate Mini App navigation clicks."""

from datetime import datetime
from uuid import UUID, uuid5

from sqlalchemy.dialects.postgresql import insert

from goaletto.infrastructure.database import Database
from goaletto.infrastructure.models import MiniAppNavigationReceipt

NAMESPACE = UUID("453e8ec8-eb1f-47c5-91a1-10259e6c84ad")


async def record_navigation(
    database: Database, telegram_id: int, operation: UUID, screen: str, now: datetime
) -> None:
    async with database.transaction() as session:
        await session.execute(
            insert(MiniAppNavigationReceipt)
            .values(
                operation_id=uuid5(NAMESPACE, f"{telegram_id}:{operation}"),
                screen=screen,
                accepted_at=now,
            )
            .on_conflict_do_nothing(index_elements=[MiniAppNavigationReceipt.operation_id])
        )
