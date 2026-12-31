from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, EmailStr, Field, field_serializer


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=100)
    email: EmailStr = Field(max_length=254)
    password: str = Field(min_length=8, max_length=128)


class LoginRequest(BaseModel):
    email: EmailStr = Field(max_length=254)
    password: str = Field(min_length=1, max_length=128)


class UserOut(BaseModel):
    id: int
    full_name: str
    email: str
    role: str


class AuthResponse(BaseModel):
    user: UserOut
    csrf_token: str


class CategoryRef(BaseModel):
    id: int
    name: str


class ProductItem(BaseModel):
    id: int
    name: str
    category: CategoryRef
    price: str
    stock_quantity: int
    is_available: bool


class ProductDetail(ProductItem):
    description: str | None


class ProductList(BaseModel):
    items: list[ProductItem]
    page: int
    page_size: int
    total: int


class CartAddRequest(BaseModel):
    product_id: int
    quantity: int = Field(ge=1, le=99)


class CartQuantityRequest(BaseModel):
    quantity: int = Field(ge=0, le=99)


class CartLine(BaseModel):
    product_id: int
    name: str
    unit_price: str
    quantity: int
    line_total: str
    stock_quantity: int
    is_available: bool


class CartResponse(BaseModel):
    items: list[CartLine]
    item_count: int
    total: str


class VerifyRequest(BaseModel):
    razorpay_order_id: str = Field(min_length=3, max_length=64)
    razorpay_payment_id: str = Field(min_length=3, max_length=64)
    razorpay_signature: str = Field(min_length=10, max_length=256)


class OtpRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)


class OtpVerifyRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class OrderStatusRequest(BaseModel):
    status: str = Field(min_length=1, max_length=30)


class CounterSaleLine(BaseModel):
    product_id: int
    quantity: int = Field(ge=1, le=99)


class CounterSaleRequest(BaseModel):
    payment_method: str = Field(min_length=1, max_length=10)
    items: list[CounterSaleLine] = Field(min_length=1)


class AdjustmentRequest(BaseModel):
    product_id: int
    change: int
    reason: str = Field(min_length=1, max_length=30)
    note: str | None = Field(default=None, max_length=200)


class ProductCreate(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    category_id: int
    price: str = Field(min_length=1, max_length=12)
    is_active: bool = True


class ProductUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    category_id: int | None = None
    price: str | None = Field(default=None, min_length=1, max_length=12)
    is_active: bool | None = None
    stock_quantity: int | None = None
