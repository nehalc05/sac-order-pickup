from decimal import Decimal

from app.db import SessionLocal
from app.models import Category, Product

CATEGORIES = ["Notebooks", "Pens and Writing", "Paper and Printing"]

PRODUCTS = [
    ("A4 Notebook", "Notebooks", "200-page ruled notebook.", "55.00", 24),
    ("Gel Pen (Blue)", "Pens and Writing", "Smooth-flow gel pen.", "15.00", 50),
    ("A4 Paper Ream", "Paper and Printing", "500 sheets, 75 GSM.", "320.00", 10),
]


def run() -> None:
    db = SessionLocal()
    try:
        names = {}
        for name in CATEGORIES:
            cat = db.query(Category).filter(Category.name == name).one_or_none()
            if cat is None:
                cat = Category(name=name)
                db.add(cat)
                db.flush()
            names[name] = cat.id

        for name, cat_name, desc, price, stock in PRODUCTS:
            exists = db.query(Product).filter(Product.name == name).one_or_none()
            if exists is None:
                db.add(Product(
                    name=name,
                    description=desc,
                    category_id=names[cat_name],
                    price=Decimal(price),
                    stock_quantity=stock,
                    is_active=True,
                ))
        db.commit()
    finally:
        db.close()


if __name__ == "__main__":
    run()
