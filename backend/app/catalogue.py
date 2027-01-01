from decimal import Decimal, InvalidOperation

from sqlalchemy.orm import Session

from app.models import Category, Product, ProductChange

CENT = Decimal("0.01")
PRICE_MIN = Decimal("0.01")
PRICE_MAX = Decimal("99999.99")
LOW_STOCK_THRESHOLD = 5
EDITABLE_TEXT_FIELDS = ("name", "description")


class CatalogueError(Exception):
    def __init__(self, message: str, field: str | None = None):
        super().__init__(message)
        self.message = message
        self.field = field


def parse_price(raw: str) -> Decimal:
    try:
        value = Decimal(raw).quantize(CENT)
    except (InvalidOperation, ValueError):
        raise CatalogueError("Enter a valid price.", "price")
    if value < PRICE_MIN or value > PRICE_MAX:
        raise CatalogueError("Price must be between 0.01 and 99999.99.", "price")
    return value


def money(value: Decimal) -> str:
    return f"{Decimal(value).quantize(CENT):.2f}"


def is_low_stock(stock_quantity: int) -> bool:
    return stock_quantity <= LOW_STOCK_THRESHOLD


def category_exists(db: Session, category_id: int) -> bool:
    return db.get(Category, category_id) is not None


def record_change(db: Session, product_id: int, kind: str, old: str, new: str, operator_id: int, now) -> None:
    db.add(ProductChange(
        product_id=product_id,
        kind=kind,
        old_value=old,
        new_value=new,
        operator_id=operator_id,
        created_at=now,
    ))


def apply_update(db: Session, product: Product, fields: dict, operator_id: int, now) -> Product:
    if "price" in fields and fields["price"] is not None:
        new_price = parse_price(fields["price"])
        if new_price != product.price:
            record_change(db, product.id, "price", money(product.price), money(new_price), operator_id, now)
            product.price = new_price

    if "is_active" in fields and fields["is_active"] is not None:
        new_active = bool(fields["is_active"])
        if new_active != product.is_active:
            record_change(db, product.id, "visibility",
                          "active" if product.is_active else "inactive",
                          "active" if new_active else "inactive", operator_id, now)
            product.is_active = new_active

    edit_fields = {}
    for name in EDITABLE_TEXT_FIELDS:
        if name in fields and fields[name] is not None:
            edit_fields[name] = fields[name]
    if "category_id" in fields and fields["category_id"] is not None:
        edit_fields["category_id"] = fields["category_id"]

    for name, new in edit_fields.items():
        old = getattr(product, name)
        if str(new) != str(old if old is not None else ""):
            record_change(db, product.id, "edit", str(old or ""), str(new), operator_id, now)
            setattr(product, name, new)

    db.commit()
    return product
