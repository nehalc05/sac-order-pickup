from decimal import Decimal

from sqlalchemy.orm import Session

from app.models import CartItem, Product


def _money(value: Decimal) -> str:
    return f"{Decimal(value):.2f}"


def build_cart(db: Session, user_id: int) -> dict:
    rows = (
        db.query(CartItem)
        .filter(CartItem.user_id == user_id)
        .join(Product, Product.id == CartItem.product_id)
        .order_by(Product.name)
        .all()
    )
    lines = []
    total = Decimal("0.00")
    item_count = 0
    for row in rows:
        p = row.product
        line_total = p.price * row.quantity
        total += line_total
        item_count += row.quantity
        lines.append({
            "product_id": p.id,
            "name": p.name,
            "unit_price": _money(p.price),
            "quantity": row.quantity,
            "line_total": _money(line_total),
            "stock_quantity": p.stock_quantity,
            "is_available": bool(p.is_active and p.stock_quantity >= row.quantity),
        })
    return {"items": lines, "item_count": item_count, "total": _money(total)}


def check_stock(product: Product, quantity: int) -> None:
    if not product.is_active:
        raise LookupError("product inactive")
    if quantity > product.stock_quantity:
        raise ValueError(f"Only {product.stock_quantity} in stock.")
