# SAC Order & Pickup: API Contract

Status: FINAL v1.1. Decided and approved by Nehal (Developer 2, backend owner). Changes after this point follow the change process in section 5.
Scope: foundation, authentication, and product catalogue endpoints only.

Changes to this file must be agreed by both developers before the frontend or backend depends on them.

## 1. Conventions

- Base path: `/api`. Example: `GET /api/products`.
- Format: JSON request and response bodies, `Content-Type: application/json`, UTF-8.
- Money: always a string with two decimals in rupees, for example `"55.00"`. Never a float. Amounts are in INR.
- Timestamps: ISO 8601 in UTC, for example `"2026-12-29T10:15:00Z"`.
- IDs: integers.
- Field names: `snake_case` everywhere.
- Authentication: server-side session stored in an HttpOnly cookie named `sac_session`. The frontend never reads or stores the session token.
- Credentials: requests from the frontend must include cookies (`withCredentials: true` in Axios). The frontend uses the same origin in development through the Vite proxy.

### Error format

All error responses (4xx and 5xx) use this shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable summary.",
    "details": [
      { "field": "email", "message": "Enter a valid email address." }
    ]
  }
}
```

- `code`: stable machine-readable string. The frontend branches on this, not on `message`.
- `message`: safe for display to users. Never include stack traces, SQL, or secrets.
- `details`: present for `VALIDATION_ERROR`, otherwise an empty list.

### Standard error codes

| HTTP status | `code` | Meaning |
|---|---|---|
| 400 | `BAD_REQUEST` | Malformed request. |
| 401 | `NOT_AUTHENTICATED` | No valid session. |
| 403 | `FORBIDDEN` | Logged in, but the role is not allowed. |
| 404 | `NOT_FOUND` | Resource does not exist or is not visible to this user. |
| 409 | `CONFLICT` | Duplicate, such as an email that is already registered. |
| 422 | `VALIDATION_ERROR` | Input fails validation. Uses the `details` list. |
| 500 | `INTERNAL_ERROR` | Unexpected server error. Generic message only. |

### Roles

- `student`: default role on registration.
- `operator`: the shop operator (Bhaiya). Created by the backend, never through public registration.

## 2. Authentication

### POST /api/auth/register

Creates a student account and logs the user in. This endpoint is exempt from the CSRF header because no session exists yet.

Request:

```json
{
  "full_name": "Asha Verma",
  "email": "asha@example.com",
  "password": "at-least-8-chars"
}
```

Validation:
- `full_name`: 2 to 100 characters.
- `email`: valid email, stored lowercase.
- `password`: 8 to 128 characters. Hashed with Argon2 on the backend. Never returned.

Success: `201 Created`. Sets the `sac_session` cookie.

```json
{
  "user": {
    "id": 1,
    "full_name": "Asha Verma",
    "email": "asha@example.com",
    "role": "student"
  },
  "csrf_token": "opaque-token-string"
}
```

Errors: `409 CONFLICT` if the email is already registered. `422 VALIDATION_ERROR` for invalid fields.

### POST /api/auth/login

Exempt from the CSRF header because no session exists yet.

Request:

```json
{
  "email": "asha@example.com",
  "password": "at-least-8-chars"
}
```

Success: `200 OK`. Sets the `sac_session` cookie. Response body is the same as register, including `csrf_token`.

Errors: `401 NOT_AUTHENTICATED` for wrong email or password. Use the same message for both cases so the response does not reveal which emails are registered.

### POST /api/auth/logout

Requires the `X-CSRF-Token` header when a session exists. If the session has already expired, the request still succeeds without the header.

Success: `204 No Content`. Invalidates the server session and clears the cookie.

### GET /api/auth/me

Returns the logged-in user and the CSRF token for the current session.

Success: `200 OK`

```json
{
  "user": {
    "id": 1,
    "full_name": "Asha Verma",
    "email": "asha@example.com",
    "role": "student"
  },
  "csrf_token": "opaque-token-string"
}
```

Errors: `401 NOT_AUTHENTICATED` when there is no valid session. The frontend uses this to decide whether to show login or the app.

### Permissions

- Operator-only endpoints return `403 FORBIDDEN` for a logged-in student, and `401 NOT_AUTHENTICATED` when not logged in.
- Students cannot access operator endpoints, and cannot read other students' data.

### Cookie settings

- `HttpOnly`, `SameSite=Lax`, `Path=/`.
- `Secure` in production. Development may use HTTP on localhost.
- CSRF protection: state-changing requests (POST, PUT, PATCH, DELETE) to authenticated endpoints require the header `X-CSRF-Token`. The value comes from `csrf_token` in the login, register, or `GET /api/auth/me` response. The backend validates it against the session. Register and login are exempt, as described above.

## 3. Products

### GET /api/products

Public for logged-in and logged-out users. Returns active products only.

Query parameters (all optional):

| Name | Type | Notes |
|---|---|---|
| `category_id` | integer | Filter by category. |
| `search` | string | Case-insensitive match on product name. Max 100 characters. |
| `in_stock` | boolean | `true` returns only products with stock above 0. |
| `page` | integer | Default 1. Minimum 1. |
| `page_size` | integer | Default 20. Maximum 100. |

Success: `200 OK`

```json
{
  "items": [
    {
      "id": 12,
      "name": "A4 Notebook",
      "category": { "id": 3, "name": "Notebooks" },
      "price": "55.00",
      "stock_quantity": 24,
      "is_available": true
    }
  ],
  "page": 1,
  "page_size": 20,
  "total": 1
}
```

Notes:
- `is_available` is `true` when the product is active and `stock_quantity > 0`. The frontend shows it but never uses it to calculate totals.
- Deactivated products are not returned to students.

### GET /api/products/{id}

Success: `200 OK`

```json
{
  "id": 12,
  "name": "A4 Notebook",
  "description": "200-page ruled notebook.",
  "category": { "id": 3, "name": "Notebooks" },
  "price": "55.00",
  "stock_quantity": 24,
  "is_available": true
}
```

Errors: `404 NOT_FOUND` if the product does not exist or is deactivated.

### Operator product endpoints (not in v0.1 scope)

Create, update, price change, and deactivate endpoints will be specified in v0.2, after the student catalogue works end to end.

## 3a. Cart

The cart belongs to the logged-in student. Each student has one cart. The backend calculates every total. The frontend's totals are a preview only.

All cart endpoints require a valid session cookie. Cart endpoints that change data (POST, PATCH, DELETE) also require the `X-CSRF-Token` header. Unauthenticated requests return `401 NOT_AUTHENTICATED`. A missing or wrong CSRF header returns `403 FORBIDDEN`.

### GET /api/cart

Success: `200 OK`

```json
{
  "items": [
    {
      "product_id": 12,
      "name": "A4 Notebook",
      "unit_price": "55.00",
      "quantity": 2,
      "line_total": "110.00",
      "stock_quantity": 24,
      "is_available": true
    }
  ],
  "item_count": 2,
  "total": "110.00"
}
```

- `item_count` is the sum of quantities.
- `total` is the sum of `line_total` values. There is no tax or delivery charge in v0.1.
- An empty cart returns `"items": []`, `"item_count": 0`, and `"total": "0.00"`.

### POST /api/cart/items

Adds a product, or increases the quantity if the product is already in the cart.

Request:

```json
{ "product_id": 12, "quantity": 1 }
```

- `product_id`: integer, required.
- `quantity`: integer, 1 to 99, required.

Success: `200 OK`, with the full cart in the same shape as `GET /api/cart`.

Errors:
- `404 NOT_FOUND` if the product does not exist or is inactive.
- `409 CONFLICT` if the resulting quantity would be more than `stock_quantity`. Message: `Only N in stock.`
- `422 VALIDATION_ERROR` for invalid fields.

### PATCH /api/cart/items/{product_id}

Sets the quantity of a product already in the cart.

Request:

```json
{ "quantity": 3 }
```

- `quantity`: integer, 0 to 99. A value of 0 removes the item.

Success: `200 OK`, with the full cart.

Errors:
- `404 NOT_FOUND` if the product is not in this student's cart.
- `409 CONFLICT` if the quantity is more than `stock_quantity`.
- `422 VALIDATION_ERROR` for invalid fields.

### DELETE /api/cart/items/{product_id}

Success: `200 OK`, with the full cart. If the product is not in the cart, return `404 NOT_FOUND`.

### Stock rule

Adding or changing a cart item checks current stock for information only. It does not reserve stock, so two students can both hold the last unit in their carts.

Stock is reserved when the student starts checkout (`POST /api/checkout`, section 3c). A reservation holds units for 5 minutes. A cart item that is unavailable at checkout blocks checkout until the student fixes the cart.

## 3b. Print jobs

A print job is one uploaded PDF belonging to one student, with print options and a calculated charge. Print jobs are not in the cart total in v0.1. Checkout (a later section) includes them.

Rates in v0.1: black and white 2.00 per page per copy; colour 5.00 per page per copy. Copies 1 to 50. Maximum file size 20 MB. Maximum 100 pages. Encrypted PDFs are rejected.

Uploaded files are stored on the server under random names. They are never served as public static files.

### POST /api/print-jobs

Requires a valid session and the `X-CSRF-Token` header. Content type `multipart/form-data`.

Fields:
- `file`: the PDF, required.
- `copies`: integer, 1 to 50, default 1.
- `colour`: boolean, default false.

Success: `201 Created`

```json
{
  "id": 5,
  "original_filename": "notes.pdf",
  "page_count": 3,
  "copies": 2,
  "colour": false,
  "unit_rate": "2.00",
  "charge": "12.00",
  "created_at": "2026-12-30T10:00:00+00:00"
}
```

Errors:
- `422 VALIDATION_ERROR` for a non-PDF, an encrypted or unreadable PDF, more than 100 pages, a file over 20 MB, or invalid `copies` or `colour`. `details` names the field, `file` for file problems.
- `403 FORBIDDEN` for a missing or wrong CSRF header.

### GET /api/print-jobs

Returns the logged-in student's print jobs only.

Success: `200 OK`

```json
{
  "items": [ { "id": 5, "original_filename": "notes.pdf", "page_count": 3, "copies": 2, "colour": false, "unit_rate": "2.00", "charge": "12.00", "created_at": "..." } ],
  "total": "12.00"
}
```

`total` is the sum of `charge` values.

### DELETE /api/print-jobs/{id}

Requires the CSRF header. Deletes the student's own job and its stored file. Returns `200 OK` with the updated list in the same shape as `GET`. Returns `404 NOT_FOUND` if the job does not exist or belongs to another student.

### GET /api/print-jobs/{id}/file

Operator only. Returns the PDF bytes with `application/pdf`. A student receives `403 FORBIDDEN`. Not logged in receives `401 NOT_AUTHENTICATED`. Returns `404 NOT_FOUND` if the job or its file does not exist.

## 3c. Checkout, payments, and orders

Checkout combines the student's cart and print jobs into one order. The backend calculates every amount, reserves stock, creates the Razorpay order, and verifies payment. The frontend's totals are a preview only.

All amounts in this API are rupees as two-decimal strings, such as `"126.00"`. The backend converts to paise only when it creates the Razorpay order, and paise never appear in any response. Razorpay Checkout receives the `order_id` and reads the amount from the order the backend created, so the browser never sends or chooses an amount.

### Stock reservation

A reservation holds a quantity of one product for one order for 5 minutes.

- Available stock for a product is `stock_quantity` minus the quantities held by reservations that are not expired and not released.
- Checkout reserves all items in one database transaction, after locking the product rows. If any item has less available stock than requested, nothing is reserved and checkout is refused.
- A reservation is released when its order becomes `payment_failed` or `cancelled`, or when it expires. Expired reservations are ignored when stock is calculated, and a cleanup removes them.
- A reservation becomes a real deduction when its order becomes `paid`.
- A new checkout by the same student cancels the previous `pending_payment` order and releases its reservations.

### Rules

- Checkout needs at least one cart item or one print job. Otherwise it returns `409 CONFLICT`.
- A print job linked to an order in state `pending_payment` or `paid` cannot be deleted. Deleting it returns `409 CONFLICT`.
- The cart is emptied only when the order becomes `paid`. A failed, cancelled, or expired order leaves the cart unchanged.
- Payment is confirmed only by a valid Razorpay signature, checked on the backend. A success callback in the browser is never proof of payment.

### Order states

`pending_payment`, `payment_failed`, `cancelled`, `paid`, `refund_required`, `preparing`, `ready`, `collected`.

Allowed transitions:
- `pending_payment` to `paid`: a valid verification request, or a `payment.captured` webhook with a matching amount.
- `pending_payment` to `payment_failed`: a `payment.failed` webhook for this order.
- `pending_payment` to `cancelled`: a newer checkout by the same student.
- `pending_payment` to `refund_required`: a `payment.captured` webhook arrives after the hold expired and at least one product no longer has enough stock. Nothing is deducted. An operator resolves it.
- `paid` to `preparing` to `ready` to `collected`: operator transitions, specified in section 6 when it is written.

Any other transition is rejected with `409 CONFLICT`.

### POST /api/checkout

Requires a valid session and the `X-CSRF-Token` header.

Request body: `{}`. The backend reads the cart and print jobs itself. The client never sends prices, totals, or quantities.

Success: `201 Created`

```json
{
  "order": {
    "id": 9,
    "status": "pending_payment",
    "total": "126.00",
    "reserved_until": "2026-12-30T10:05:00+00:00"
  },
  "payment": {
    "razorpay_order_id": "order_NXXXXXXXXXXXX",
    "currency": "INR",
    "key_id": "rzp_test_XXXXXXXXXXXX"
  }
}
```

- `total` is the sum of the cart line totals and the `charge` of every print job linked to the order.
- `reserved_until` is when the stock hold ends. The frontend shows a countdown and tells the student to pay before it ends.
- `key_id` is the public Razorpay key ID. The key secret is never returned.
- The order, its item snapshot, its print-job links, its reservations, and the Razorpay order are saved together. If the Razorpay call fails, nothing is saved and no stock is reserved.

Errors:
- `409 CONFLICT` with `"Your cart is empty."` when there is nothing to pay for.
- `409 CONFLICT` with `"Your cart has changed. Please review it."` when one or more items cannot be reserved. The response includes a `details` list with one entry per item: `product_id`, `name`, `requested`, `available`. An unavailable product is listed with `available: 0`. Nothing is reserved. The student must fix the cart before checking out again.
- `500 INTERNAL_ERROR` with a generic message when Razorpay cannot be reached. No details are exposed.

Example `details` for the conflict case:

```json
"details": [
  { "product_id": 12, "name": "A4 Notebook", "requested": 2, "available": 1 }
]
```

### POST /api/payments/verify

Called by the frontend after the Razorpay Checkout success callback. Requires a valid session and the `X-CSRF-Token` header.

Request:

```json
{
  "razorpay_order_id": "order_NXXXXXXXXXXXX",
  "razorpay_payment_id": "pay_XXXXXXXXXXXX",
  "razorpay_signature": "hex-string"
}
```

The backend computes HMAC-SHA256 of `razorpay_order_id|razorpay_payment_id` using the key secret, and compares it with `razorpay_signature` in constant time.

Success: `200 OK`

```json
{
  "order": { "id": 9, "status": "paid", "total": "126.00" }
}
```

- If the order is already `paid`, return `200 OK` with the same body. Nothing changes a second time.
- A valid signature moves the order to `paid` through the same path as the webhook, so whichever arrives first wins and the other changes nothing.
- If the hold has expired, the verification may still succeed, but the order moves to `paid` only if the stock is still available. Otherwise it moves to `refund_required`, and the response reports that status.

Errors:
- `400 BAD_REQUEST` with `"Payment could not be verified."` for a wrong signature. The order is not changed.
- `404 NOT_FOUND` when the `razorpay_order_id` does not belong to this student.
- `422 VALIDATION_ERROR` for missing fields.

### POST /api/payments/webhook

Called by Razorpay's servers. It has no session cookie and no CSRF header. It is a public URL.

The header `X-Razorpay-Signature` must equal the HMAC-SHA256 of the raw request body, computed with the webhook secret. The check must use the raw body bytes, before any JSON parsing.

- Missing or wrong signature: `400 BAD_REQUEST`. No data changes.
- Valid signature: always return `200 OK`, including for events that are ignored, so Razorpay does not retry endlessly.

Handled events:
- `payment.captured`: find the order by `razorpay_order_id`. If the captured amount does not equal the order's total, do not mark the order paid. Record the event for the operator to review. Otherwise, apply the same rules as verification, including the expired-hold rule.
- `payment.failed`: if the order is `pending_payment`, move it to `payment_failed` and release its reservations.
- Any other event: acknowledge with `200 OK` and do nothing.

Idempotency: each Razorpay payment ID is stored once. A repeated event for a payment that is already recorded changes nothing.

### Stock deduction on payment

When an order becomes `paid`, inside one database transaction:
1. Lock the affected product rows.
2. If the reservation is still active, deduct the reserved quantity from `stock_quantity` and release the reservation.
3. If the reservation has expired, check that enough stock is available. If yes, deduct it. If no, deduct nothing, release the reservation, and set the status to `refund_required`.
4. Record an inventory transaction for each product with the order ID, empty the student's cart, and set the status to `paid`.

### GET /api/orders/current

Requires a valid session. Returns the student's most recent order that is not `collected` or `cancelled`.

Success: `200 OK`, in the same shape as `GET /api/orders/{id}` below.

Returns `404 NOT_FOUND` when there is no such order.

There is no order history list in the MVP.

### GET /api/orders/{id}

Requires a valid session. A student can read only their own orders.

Success: `200 OK`

```json
{
  "id": 9,
  "status": "paid",
  "items": [
    {
      "product_id": 12,
      "name": "A4 Notebook",
      "unit_price": "55.00",
      "quantity": 2,
      "line_total": "110.00"
    }
  ],
  "print_jobs": [
    {
      "id": 5,
      "original_filename": "notes.pdf",
      "copies": 2,
      "colour": false,
      "charge": "16.00"
    }
  ],
  "total": "126.00",
  "reserved_until": null,
  "pickup_estimate": null,
  "created_at": "2026-12-30T10:00:00+00:00"
}
```

- `reserved_until` is set only while the order is `pending_payment`, and `null` otherwise.
- `pickup_estimate` is `null` until the operator sets it, which is specified in section 6.
- Returns `404 NOT_FOUND` if the order does not exist or belongs to another student.

### Frontend behaviour

- Before opening Razorpay Checkout, show the countdown from `reserved_until`.
- If checkout returns `409` with "Your cart has changed", show the `details` list and send the student back to the cart. Do not open Razorpay.
- After the Razorpay success callback, show "Processing payment", call `POST /api/payments/verify`, then read `GET /api/orders/{id}`. Show "Paid" only when the backend reports `paid`.
- If the backend still reports `pending_payment`, wait briefly and read the order again. Do not retry verification with the same payment ID.
- On `payment_failed` or an expired hold, show a clear message and let the student start checkout again.
- On `refund_required`, tell the student the shop will contact them. Do not show a generic error.

## 4. Not yet specified

These are placeholders. Each needs its own contract section before work on it starts:

- Operator order queue and status transitions.
- Inventory adjustments and counter sales.
- Sales summaries.

## 5. Change process

1. Propose the change in a GitHub Issue or PR that edits this file.
2. The other developer reviews and approves in the PR.
3. Merge to `main`, then both developers pull and merge `main` into their branch.
4. Breaking changes to an existing endpoint need a version note and a heads-up before the other developer starts work on it.
