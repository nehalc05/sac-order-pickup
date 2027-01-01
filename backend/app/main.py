from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.routes import cart_router, checkout_router, operator_inventory_router, operator_orders_router, operator_products_router, orders_router, payments_router, products_router
from app.routes import printing_router
from app.routes import router as auth_router

app = FastAPI(title="SAC Order & Pickup API")

app.include_router(auth_router)
app.include_router(products_router)
app.include_router(cart_router)
app.include_router(printing_router)
app.include_router(checkout_router)
app.include_router(payments_router)
app.include_router(orders_router)
app.include_router(operator_orders_router)
app.include_router(operator_inventory_router)
app.include_router(operator_products_router)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError):
    details = [
        {
            "field": ".".join(str(part) for part in err["loc"][1:]) or "body",
            "message": err["msg"],
        }
        for err in exc.errors()
    ]
    return JSONResponse(
        status_code=422,
        content={
            "error": {
                "code": "VALIDATION_ERROR",
                "message": "Some fields are invalid.",
                "details": details,
            }
        },
    )


@app.exception_handler(StarletteHTTPException)
async def http_error_handler(request: Request, exc: StarletteHTTPException):
    code_map = {
        400: "BAD_REQUEST",
        401: "NOT_AUTHENTICATED",
        403: "FORBIDDEN",
        404: "NOT_FOUND",
        409: "CONFLICT",
        500: "INTERNAL_ERROR",
    }
    code = code_map.get(exc.status_code, "BAD_REQUEST")
    message = "Not logged in." if exc.status_code == 401 else str(exc.detail)
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": {"code": code, "message": message, "details": []}},
    )


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
