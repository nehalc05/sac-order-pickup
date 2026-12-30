# SAC Order & Pickup: API Contract

Status: FINAL v1.0. Decided and approved by Nehal (Developer 2, backend owner). Changes after this point follow the change process in section 5.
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

Stock is checked when an item is added or changed. Stock is not reserved in v0.1. Stock is deducted only when an order is paid, which is specified in a later section. A cart item can therefore become unavailable before checkout, and the checkout step must re-check stock.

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

## 4. Not yet specified

These are placeholders. Each needs its own contract section before work on it starts:

- Printing: PDF upload, print options, and charge calculation.
- Checkout and Razorpay order creation.
- Payment verification and webhooks.
- Student current-order status and pickup information.
- Operator order queue and status transitions.
- Inventory adjustments and counter sales.
- Sales summaries.

## 5. Change process

1. Propose the change in a GitHub Issue or PR that edits this file.
2. The other developer reviews and approves in the PR.
3. Merge to `main`, then both developers pull and merge `main` into their branch.
4. Breaking changes to an existing endpoint need a version note and a heads-up before the other developer starts work on it.
