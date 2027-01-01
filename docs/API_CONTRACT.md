# SAC Order & Pickup: API Contract

Status: FINAL v2.4. Decided and approved by Nehal (Developer 2, backend owner). Changes after this point follow the change process in section 5.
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

## 2. Authentication

Students log in with a one-time code (OTP) sent to their college email. Operators log in with a password. Operator accounts are created only by an admin command on the server, never through the web.

### Roles

- `student`: logs in with OTP. Created automatically on first successful OTP login. The display name is the part of the email before the `@`, for example `2021ucs1234`.
- `operator`: logs in with email and password. Created only by the admin command.
- `admin`: not a web role. Admin actions run only from the server's terminal.

Public registration does not exist. No endpoint can create an operator or change a role.

### Cookies and sessions

- Session token in an HttpOnly cookie named `sac_session`. The frontend never reads or stores it.
- Sessions expire after 7 days of inactivity and at most 20 days after login.
- Cookie settings: `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` when not in development.
- Every state-changing request to an authenticated endpoint requires the header `X-CSRF-Token`. The value comes from `csrf_token` in the login, OTP verify, or `GET /api/auth/me` response.
- OTP request, OTP verify, and operator login are exempt from the CSRF header because no session exists yet.

### Student login with OTP

Allowed domain: `mail.jiit.ac.in`. Other domains are refused with `422 VALIDATION_ERROR`.

#### POST /api/auth/otp/request

Request:

```json
{ "email": "2021ucs1234@mail.jiit.ac.in" }
```

Behaviour:
- Lowercases the email and checks the domain.
- Generates a 6-digit code and stores only its hash, with an expiry of 10 minutes.
- Sends the code by email through the configured sender.
- Limits requests: at most 3 codes per email per 15 minutes. Further requests return the same success response, so the endpoint does not reveal activity.

Success: `202 Accepted`

```json
{ "status": "sent" }
```

The response is the same whether or not the email has an account, so the endpoint does not reveal which emails are registered.

Errors:
- `422 VALIDATION_ERROR` if the email is malformed or not on the allowed domain.

#### POST /api/auth/otp/verify

Request:

```json
{ "email": "2021ucs1234@mail.jiit.ac.in", "code": "482915" }
```

Behaviour:
- Looks up the newest unused code for this email that has not expired.
- Compares the code with the stored hash, in constant time.
- Allows at most 5 wrong attempts per code. After that the code is invalid, and a new one must be requested.
- On success, marks the code used, creates the student account if it is new, and starts a session.

Success: `200 OK`, with `user` and `csrf_token`, and sets the `sac_session` cookie.

```json
{
  "user": {
    "id": 3,
    "full_name": "2021ucs1234",
    "email": "2021ucs1234@mail.jiit.ac.in",
    "role": "student"
  },
  "csrf_token": "opaque-token-string"
}
```

Errors:
- `401 NOT_AUTHENTICATED` with the message `Invalid or expired code.` for a wrong, expired, used, or unknown code. The same message in every case.

A code can be used only once. A used code is never accepted again, even if it is still within its 10 minutes.

### Operator login with password

#### POST /api/auth/login

Used by operators only. Request:

```json
{ "email": "bhaiya@example.com", "password": "at-least-8-chars" }
```

Success: `200 OK`, with `user` and `csrf_token`, and sets the `sac_session` cookie.

Errors:
- `401 NOT_AUTHENTICATED` with the message `Incorrect email or password.` for a wrong password, an unknown email, a disabled account, or a student account. The same message in every case.

#### POST /api/auth/change-password

Requires a valid session and the `X-CSRF-Token` header. Operators only.

Request:

```json
{ "current_password": "old-password", "new_password": "new-password-here" }
```

Rules:
- `new_password` must be 8 to 128 characters.
- It must not be on a short blocklist of common passwords, such as `password` or `12345678`.
- It must differ from the current password.

Success: `204 No Content`. Clears `must_change_password`.

Errors:
- `401 NOT_AUTHENTICATED` if `current_password` is wrong.
- `422 VALIDATION_ERROR` if the new password breaks a rule. `details` names the field.

#### Forced change on first login

A new operator, or one whose password was reset, has `must_change_password` set. While it is set, every operator endpoint returns `403 FORBIDDEN` with the message `Password change required.`. The only endpoints allowed are `POST /api/auth/change-password`, `POST /api/auth/logout`, and `GET /api/auth/me`.

### Current user

#### GET /api/auth/me

Requires a valid session. Returns `200 OK` with `user`, `csrf_token`, and `must_change_password`.

```json
{
  "user": {
    "id": 3,
    "full_name": "2021ucs1234",
    "email": "2021ucs1234@mail.jiit.ac.in",
    "role": "student"
  },
  "csrf_token": "opaque-token-string",
  "must_change_password": false
}
```

Errors: `401 NOT_AUTHENTICATED` when there is no valid session.

#### POST /api/auth/logout

Requires the `X-CSRF-Token` header when a valid session exists. If the session has already expired, the request succeeds without the header.

Success: `204 No Content`. Ends the session and clears the cookie.

### Admin commands

Run from the backend folder on the server, never through the web.

```
python -m app.admin create-operator <email> <name>
python -m app.admin disable-operator <email>
python -m app.admin enable-operator <email>
python -m app.admin reset-password <email>
python -m app.admin list-operators
```

- `create-operator` asks for a temporary password, typed without echo. It sets `must_change_password`.
- `reset-password` asks for a new temporary password, typed without echo. It sets `must_change_password` and ends the operator's existing sessions.
- `disable-operator` blocks login and ends existing sessions. The account is kept, so past records still point to it.
- `enable-operator` restores login for a disabled account.
- `list-operators` shows email, name, enabled state, and whether a password change is pending. It never shows passwords or hashes.

### Operator accountability

Every operator action that changes data records the operator's user ID, for example a status change or a counter sale.

### Email delivery

The code is sent through a transactional email service. The API key is stored only in `backend/.env` as `BREVO_API_KEY`, and is never committed or logged.

In development, the sender can be set to print the code to the server terminal instead of emailing it. This is controlled by a setting, and is off in production.

### Removed

- `POST /api/auth/register` is removed.
- Password login is no longer available to students.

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

Stock is reserved when the student starts checkout (`POST /api/checkout`, section 3c). A reservation holds units for 10 minutes. A cart item that is unavailable at checkout blocks checkout until the student fixes the cart.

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

A reservation holds a quantity of one product for one order for 10 minutes.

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
- A `payment.captured` event for an order that is not `pending_payment` is never used to change the order. The backend refunds it in full through Razorpay's refund API, and records the refund. This applies to `payment_failed`, `cancelled`, `paid`, `preparing`, `ready`, and `collected`. A capture for an order in `refund_required` is not refunded automatically; it is recorded for the operator.

### Order states

`pending_payment`, `payment_failed`, `cancelled`, `paid`, `refund_required`, `preparing`, `ready`, `collected`.

Allowed transitions:
- `pending_payment` to `paid`: a valid verification request, or a `payment.captured` webhook with a matching amount.
- `pending_payment` to `payment_failed`: a `payment.failed` webhook for this order.
- `pending_payment` to `cancelled`: a newer checkout by the same student.
- `pending_payment` to `refund_required`: a payment confirmation arrives when at least one product no longer has enough available stock, including after the hold expired. Nothing is deducted. An operator resolves it.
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
    "reserved_until": "2026-12-30T10:10:00+00:00"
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
- A valid signature confirms payment through the same path as the webhook, including the expired-hold and late-capture rules, so whichever arrives first wins and the other changes nothing.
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
- `payment.captured`: find the order by `razorpay_order_id`. Apply these rules in order:
  1. If the captured amount does not equal the order's total, do not change the order. Record the event with note `amount_mismatch`, and refund the payment in full.
  2. If the order is `pending_payment` and its hold has not expired, mark it `paid` as in verification.
  3. If the order is `pending_payment` and its hold has expired, mark it `paid` only if stock is still free for every item. Otherwise set it to `refund_required`, release its reservations, and do not refund.
  4. If the order is `refund_required`, record the event and do not refund. The operator resolves it.
  5. In every other state (`payment_failed`, `cancelled`, `paid`, `preparing`, `ready`, `collected`), do not change the order. Refund the payment in full.
- `payment.failed`: if the order is `pending_payment`, move it to `payment_failed` and release its reservations.
- Any other event: acknowledge with `200 OK` and do nothing.

Idempotency: each Razorpay payment ID is stored once. A repeated event for a payment that is already recorded changes nothing.

### Automatic refunds

A refund is a call to Razorpay's refund API for the full captured amount of one payment. Each automatic refund writes a payment record with:
- `razorpay_payment_id` of the captured payment.
- `note`: `auto_refunded`, or `auto_refund_failed` if Razorpay rejects the refund.
- `amount_paise`: the captured amount.

A refund that fails does not change the order. It is retried by the next webhook for the same payment, or by the operator from the payments list. Each payment is refunded at most once: a repeated webhook for a payment already marked `auto_refunded` does nothing.

Refunds are created without the instant option, so the standard settlement timing applies.

### Stock deduction on payment

When an order becomes `paid`, inside one database transaction:
1. Lock the affected product rows.
2. Check that enough stock is available for every item, excluding this order's own reservation and counting other unexpired reservations, even if this order's hold is still active. If any item does not have enough, deduct nothing, release this order's reservations, and set the status to `refund_required`.
3. If stock is available, deduct each item's quantity from `stock_quantity` and release this order's reservations.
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

## 6. Orders (operator and student)

Orders move through fixed states. Only the operator changes states, and every change records the operator's user ID.

### States and transitions

- `paid` to `preparing`: operator starts preparing.
- `preparing` to `ready`: operator marks ready for pickup. The student is notified.
- `ready` to `collected`: operator marks collected at the counter.

Any other transition returns `409 CONFLICT`. `refund_required` is resolved by the operator outside this flow, and is shown in the queue with a flag.

### Pickup estimate

When an order becomes `paid`, `pickup_estimate` is set to 15 minutes after `paid_at`. The backend calculates it and shows it to the student. The operator does not set it.

### Operator endpoints

These require an operator session. Operators with `must_change_password` set are refused, as in section 2.

#### GET /api/operator/orders

Returns the queue: orders in `paid`, `preparing`, `ready`, and `refund_required`, oldest first.

Query parameter `status` (optional): one of `paid`, `preparing`, `ready`, `refund_required`, to filter.

Success: `200 OK`

```json
{
  "items": [
    {
      "id": 9,
      "status": "paid",
      "student": "2021ucs1234",
      "total": "126.00",
      "item_count": 3,
      "has_print_jobs": true,
      "paid_at": "2026-12-31T10:00:00+00:00",
      "pickup_estimate": "2026-12-31T10:15:00+00:00"
    }
  ]
}
```

- `student` is the student's display name, never their full profile.
- `item_count` is the sum of order item quantities.
- `refund_required` orders appear with `status: "refund_required"`, so the operator can see them.

#### GET /api/operator/orders/{id}

Returns the full order: status, items, print jobs, total, timestamps, and `pickup_estimate`. Same shape as `GET /api/orders/{id}` in section 3c, plus `student`. Each print job includes a `file_url` that points to `GET /api/print-jobs/{id}/file`.

Errors: `404 NOT_FOUND` if the order does not exist.

#### POST /api/operator/orders/{id}/status

Requires the `X-CSRF-Token` header.

Request:

```json
{ "status": "preparing" }
```

Allowed values for `status`: `preparing`, `ready`, `collected`.

Success: `200 OK`, with the updated order in the same shape as `GET /api/operator/orders/{id}`.

Errors:
- `409 CONFLICT` for a transition that is not allowed. Message: `Cannot move from <current> to <requested>.`
- `404 NOT_FOUND` if the order does not exist.
- `422 VALIDATION_ERROR` for a status outside the allowed values.

Each change is recorded with the operator's user ID and the time.

### Student status

#### GET /api/orders/current

Unchanged from section 3c. Includes `status` and `pickup_estimate`.

Students see the status and the pickup estimate. They do not see the operator's name or any operator action.

### Notifications

When an order becomes `ready`, the student is notified. In this version, the app shows the status `ready` and the pickup estimate. Push and SMS notifications are not in this version.

## 7. Inventory and counter sales

Inventory tracks stock changes as records, not just a final number. Online orders deduct stock when paid (section 3c). Counter sales, made in person at the shop, deduct stock when recorded. Both are visible in one place.

### Stock changes

Every change to stock creates an inventory transaction with a reason, the product, the change amount, and who made it. Stock is never edited without a record.

Reasons:
- `order_paid`: an online order was paid (recorded by checkout, not by the operator).
- `counter_sale`: items sold at the counter.
- `manual_adjustment`: the operator corrects stock, for example after a stock count or damage.
- `restock`: new stock received.

### Counter sales

A counter sale records items sold in person, with the payment method.

Payment method: `cash` or `upi`. A UPI counter sale is recorded as the method used, not as verified payment. It is not confirmed against Razorpay, so the operator is responsible for the amount actually received.

#### POST /api/operator/counter-sales

Operator only. Requires `X-CSRF-Token`. Operators with `must_change_password` are refused, as in section 2.

Request:

```json
{
  "payment_method": "cash",
  "items": [
    { "product_id": 12, "quantity": 2 }
  ]
}
```

- `payment_method`: `cash` or `upi`.
- `items`: at least one entry. `quantity` is 1 to 99.
- The backend calculates the total from current prices. The operator never sends a price.

Success: `201 Created`

```json
{
  "id": 4,
  "payment_method": "cash",
  "total": "110.00",
  "items": [
    { "product_id": 12, "name": "A4 Notebook", "unit_price": "55.00", "quantity": 2, "line_total": "110.00" }
  ],
  "created_at": "2026-12-31T10:30:00+00:00",
  "operator": "bhaiya@example.com"
}
```

Rules:
- Stock is checked and deducted in one transaction with row locks, as for checkout. If any item has less stock than requested, nothing is recorded and the request returns `409 CONFLICT`, with `details` listing each item and its available quantity.
- Inactive products return `409 CONFLICT`.
- A counter sale cannot be edited or deleted. A mistake is corrected by a manual adjustment, so the history stays complete.

Errors:
- `422 VALIDATION_ERROR` for an empty items list, an unknown payment method, or quantities outside 1 to 99.
- `409 CONFLICT` for insufficient stock, with details.
- `404 NOT_FOUND` for an unknown product id.

#### GET /api/operator/counter-sales

Operator only. Returns counter sales and paid online orders for today, newest first within each list. Optional query `date` in `YYYY-MM-DD` format, in the shop's time zone, Asia/Kolkata. Online orders are filtered by their payment time; their item list includes product lines and print jobs.

Success: `200 OK`:

```json
{
  "items": [{ "id": 1, "payment_method": "cash", "total": "15.00", "items": [], "created_at": "..." }],
  "online_orders": [{ "id": 2, "source": "online", "payment_method": "razorpay", "total": "59.00", "items": [], "created_at": "..." }]
}
```

### Manual stock adjustment

#### POST /api/operator/inventory/adjustments

Operator only. Requires `X-CSRF-Token`.

Request:

```json
{ "product_id": 12, "change": -2, "reason": "manual_adjustment", "note": "damaged in storage" }
```

- `change`: a non-zero integer. Positive adds stock, negative removes it.
- `reason`: `manual_adjustment` or `restock`.
- `note`: optional text, up to 200 characters.

Success: `201 Created`, with the new transaction and the product's new `stock_quantity`.

Errors:
- `409 CONFLICT` if the change would make stock negative.
- `422 VALIDATION_ERROR` for zero change or an unknown reason.
- `404 NOT_FOUND` for an unknown product.

### Stock list and low-stock alerts

#### GET /api/operator/inventory

Operator only. Returns every active product with its stock, and a `low_stock` flag.

Each product has `low_stock: true` when `stock_quantity` is at or below its threshold. The threshold is 5 units for every product in this version.

Success: `200 OK`

```json
{
  "items": [
    {
      "product_id": 12,
      "name": "A4 Notebook",
      "stock_quantity": 3,
      "low_stock": true
    }
  ],
  "low_stock_count": 1
}
```

`low_stock_count` is the number of products flagged, so the dashboard can show a badge.

#### GET /api/operator/inventory/transactions

Operator only. Returns the stock history for one product, newest first. Requires `product_id` as a query parameter. Each entry shows the change, the reason, the order or sale it relates to (if any), the operator, and the time.

### Accountability

Every counter sale and every adjustment records the operator's user ID, as required in section 2.

## 8. Operator product management

Operators manage the catalogue. Students see only active products, as in section 3. Stock is never set here. It changes only through inventory records (section 7), so every stock change keeps its history.

### Rules

- Every change records the operator's user ID and time in a product change record.
- Prices are changed by creating a new price, not by rewriting history. Past orders, counter sales, and print jobs keep the price they were charged at.
- A price change applies to new carts, checkouts, and counter sales. Items already in a pending order keep the price shown at checkout.
- Products are never deleted, because orders and sales point to them. A product is removed from sale by deactivating it.
- A new product starts with zero stock. Stock is added with a `restock` adjustment (section 7).

### Product fields

- `name`: 2 to 200 characters.
- `description`: optional, up to 2000 characters.
- `category_id`: must be an existing category.
- `price`: a two-decimal string from `"0.01"` to `"99999.99"`.
- `is_active`: boolean.

### GET /api/operator/products

Operator only. Returns all products, including inactive ones, with their stock.

Query parameters (optional): `category_id`, `active` (`true` or `false`), `search` (case-insensitive name match, up to 100 characters), `page` (default 1), `page_size` (default 20, maximum 100).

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
      "is_active": true,
      "low_stock": false
    }
  ],
  "page": 1,
  "page_size": 20,
  "total": 1
}
```

### POST /api/operator/products

Operator only. Requires `X-CSRF-Token`.

Request:

```json
{
  "name": "A4 Notebook",
  "description": "200-page ruled notebook.",
  "category_id": 3,
  "price": "55.00",
  "is_active": true
}
```

Success: `201 Created`, with the product in the same shape as the list.

Errors:
- `422 VALIDATION_ERROR` for invalid fields. `details` names each field.
- `404 NOT_FOUND` if `category_id` does not exist.

### PATCH /api/operator/products/{id}

Operator only. Requires `X-CSRF-Token`. Sends only the fields that change. Changing `price` records a price change, and changing `is_active` records a visibility change. Changing `name`, `description`, or `category_id` records an edit.

Request example:

```json
{ "price": "60.00" }
```

Success: `200 OK`, with the updated product.

Errors:
- `422 VALIDATION_ERROR` for invalid fields.
- `404 NOT_FOUND` if the product does not exist.

Rules:
- An unchanged value is accepted and records nothing.
- `stock_quantity` cannot be sent. A request that includes it returns `422 VALIDATION_ERROR` with a detail naming `stock_quantity`.

### GET /api/operator/products/{id}/history

Operator only. Returns the product's change records, newest first: the kind of change (`price`, `visibility`, or `edit`), the old and new values, the operator's email, and the time.

Success: `200 OK`

```json
{
  "items": [
    {
      "kind": "price",
      "old_value": "55.00",
      "new_value": "60.00",
      "operator": "bhaiya@example.com",
      "created_at": "2026-12-31T11:00:00+00:00"
    }
  ]
}
```

Errors: `404 NOT_FOUND` if the product does not exist.

### Student view

Students see active products only, through section 3, and the price they see is the current price. Students never see the change history or the operator's identity.
