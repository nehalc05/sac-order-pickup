from datetime import datetime, timedelta, timezone
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models import CounterSale, CounterSaleItem, InventoryTransaction, Product, Reservation

CENT = Decimal("0.01")
LOW_STOCK_THRESHOLD = 5
SHOP_TZ = ZoneInfo("Asia/Kolkata")
PAYMENT_METHODS = ("cash", "upi")
ADJUSTMENT_REASONS = ("manual_adjustment", "restock")


class StockError(Exception):
    def __init__(self, message: str, details: list | None = None):
        super().__init__(message)
        self.message = message
        self.details = details or []


def lock_products(db: Session, product_ids: list[int]) -> dict[int, Product]:
    if not product_ids:
        return {}
    rows = (
        db.query(Product)
        .filter(Product.id.in_(product_ids))
        .order_by(Product.id)
        .with_for_update()
        .all()
    )
    return {p.id: p for p in rows}


def active_reserved_qty(db: Session, product_id: int, now: datetime) -> int:
    value = (
        db.query(func.coalesce(func.sum(Reservation.quantity), 0))
        .filter(
            Reservation.product_id == product_id,
            Reservation.released_at.is_(None),
            Reservation.expires_at > now,
        )
        .scalar()
    )
    return int(value)


def free_units(db: Session, product: Product, now: datetime) -> int:
    return max(0, product.stock_quantity - active_reserved_qty(db, product.id, now))


def record_counter_sale(
    db: Session, operator_id: int, payment_method: str, lines: list[tuple[int, int]], now: datetime
) -> CounterSale:
    if payment_method not in PAYMENT_METHODS:
        raise StockError("Unknown payment method.")
    if not lines:
        raise StockError("Add at least one item.")

    product_ids = [pid for pid, _ in lines]
    products = lock_products(db, product_ids)

    conflicts = []
    for pid, qty in lines:
        p = products.get(pid)
        if p is None or not p.is_active:
            conflicts.append({"product_id": pid, "name": p.name if p else "Unknown product",
                              "requested": qty, "available": 0})
            continue
        available = free_units(db, p, now)
        if available < qty:
            conflicts.append({"product_id": p.id, "name": p.name,
                              "requested": qty, "available": available})
    if conflicts:
        raise StockError("Not enough stock.", conflicts)

    total = Decimal("0.00")
    sale = CounterSale(operator_id=operator_id, payment_method=payment_method, total=Decimal("0.00"), created_at=now)
    db.add(sale)
    db.flush()

    for pid, qty in lines:
        p = products[pid]
        line_total = (p.price * qty).quantize(CENT)
        total += line_total
        db.add(CounterSaleItem(counter_sale_id=sale.id, product_id=p.id, name=p.name,
                               unit_price=p.price, quantity=qty, line_total=line_total))
        p.stock_quantity -= qty
        db.add(InventoryTransaction(product_id=p.id, change=-qty, reason="counter_sale",
                                    operator_id=operator_id, counter_sale_id=sale.id,
                                    created_at=now))

    sale.total = total.quantize(CENT)
    db.commit()
    return sale


def record_adjustment(
    db: Session, operator_id: int, product_id: int, change: int, reason: str, note: str | None, now: datetime
) -> tuple[Product, InventoryTransaction]:
    if reason not in ADJUSTMENT_REASONS:
        raise StockError("Unknown reason.")
    if change == 0:
        raise StockError("Change must not be zero.")
    products = lock_products(db, [product_id])
    p = products.get(product_id)
    if p is None:
        raise LookupError("product not found")
    if p.stock_quantity + change < 0:
        raise StockError("Stock cannot go below zero.")
    p.stock_quantity += change
    tx = InventoryTransaction(product_id=p.id, change=change, reason=reason,
                              operator_id=operator_id, note=note, created_at=now)
    db.add(tx)
    db.commit()
    return p, tx


def is_low_stock(stock_quantity: int) -> bool:
    return stock_quantity <= LOW_STOCK_THRESHOLD


def shop_day_bounds(day: datetime) -> tuple[datetime, datetime]:
    start_local = datetime(day.year, day.month, day.day, tzinfo=SHOP_TZ)
    end_local = start_local + timedelta(days=1)
    return start_local.astimezone(timezone.utc), end_local.astimezone(timezone.utc)


def today_in_shop_tz(now: datetime) -> datetime:
    local = now.astimezone(SHOP_TZ)
    return datetime(local.year, local.month, local.day)
