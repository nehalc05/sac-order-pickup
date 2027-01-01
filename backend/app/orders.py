from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from app.models import Order, OrderStatusEvent

PICKUP_WAIT = timedelta(minutes=15)

ALLOWED_TRANSITIONS = {
    "paid": "preparing",
    "preparing": "ready",
    "ready": "collected",
}

QUEUE_STATES = ("paid", "preparing", "ready", "refund_required")
SETTABLE_STATES = ("preparing", "ready", "collected")


class TransitionError(Exception):
    def __init__(self, current: str, requested: str):
        super().__init__(f"Cannot move from {current} to {requested}.")
        self.current = current
        self.requested = requested


def pickup_estimate_for(paid_at: datetime | None) -> datetime | None:
    return paid_at + PICKUP_WAIT if paid_at is not None else None


def can_transition(current: str, requested: str) -> bool:
    return ALLOWED_TRANSITIONS.get(current) == requested


def change_status(db: Session, order: Order, requested: str, operator_id: int, now: datetime) -> None:
    if not can_transition(order.status, requested):
        raise TransitionError(order.status, requested)
    db.add(OrderStatusEvent(
        order_id=order.id,
        from_status=order.status,
        to_status=requested,
        operator_id=operator_id,
        created_at=now,
    ))
    order.status = requested
    db.commit()
