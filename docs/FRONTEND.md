# SAC Order & Pickup: Frontend

## Stack

React, TypeScript, Vite, Tailwind CSS, React Router, Axios, React Hook Form with Zod, Vitest and React Testing Library.

## Run it

From `frontend/`:

```
npm install
npm run dev     # development server
npm test        # tests
npm run lint
npm run build
```

API requests go to `/api`. In development, Vite proxies them to the backend (see `vite.config.ts`). `.env.example` lists `VITE_API_BASE_URL`. Never put secrets in frontend code.

## Pages

| Path | Who | Purpose |
|---|---|---|
| `/`, `/welcome` | Everyone | Role selection: student or operator login |
| `/shop` | Everyone | Product list, search, filters, pages |
| `/products/:id` | Everyone | Product details |
| `/cart` | Student (others see a message) | Cart |
| `/login`, `/register` | Students | Email code (OTP) login or account creation, `@mail.jiit.ac.in` only |
| `/upload` | Student | PDF upload and print options |
| `/checkout` | Student | Final bill and Razorpay payment |
| `/orders/current`, `/orders/:id` | Student | Order status and pickup estimate |
| `/operator/login` | Operators | Password login |
| `/operator/change-password` | Operator | Required on first login |
| `/operator` | Operator | Order queue |
| `/operator/orders/:id` | Operator | Order details and status |
| `/operator/counter-sale` | Operator | Cash or UPI counter sale |
| `/operator/products` | Operator | Manage products |
| `/operator/inventory` | Operator | Stock, adjustments, low-stock alerts |
| `/operator/sales` | Operator | Counter sales summary |

## Folders (`src/`)

- `api/`: Axios client, CSRF header, error reading
- `auth/`: session, login calls, route protection
- `cart/`, `checkout/`, `print/`, `products/`, `operator/`: API calls and logic for each area
- `components/`, `layouts/`, `pages/`: screens and shared UI
- `theme/`: light and dark switching

## How it works

- The session is an HttpOnly cookie. The frontend never reads it.
- POST, PUT, PATCH and DELETE requests send `X-CSRF-Token` once logged in.
- The backend calculates all cart, bill and order amounts. The sales page adds up counter sales in the browser for display.
- A Razorpay success callback is not treated as proof of payment. The order status is read from the backend.
- The Razorpay key secret is never used in the frontend.

## Theme

Peach blossom: pink-to-peach gradient, Outfit headings, Manrope text, light and dark. Colours are in `src/index.css`.

## Known limits

- The sales page covers counter sales only. The API contract has no sales summary endpoint yet.
- There is no categories endpoint, so categories are read from up to 100 products. A category with no products does not appear.
- Tests use mocked API responses.
