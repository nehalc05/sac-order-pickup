# Frontend guide

React, TypeScript, Vite and Tailwind CSS. Code is in `frontend/`. The API it follows is `docs/API_CONTRACT.md`.

## Run it

Start the backend first (port 8000), then:

```
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. Vite sends `/api` requests to `http://localhost:8000`.

## Check it

```
npm test
npm run build
npm run lint
```

The tests use fake API responses, so they don't show that frontend and backend agree. Test that by hand.

## Pages

| Address | Who | What |
|---|---|---|
| `/`, `/welcome` | Anyone | Choose student or operator login |
| `/shop`, `/products/:id` | Anyone | Shop and product details |
| `/login`, `/register` | Student | Email code login or account creation |
| `/cart` | Student | Cart |
| `/upload` | Student | PDF upload and print options |
| `/checkout` | Student | Bill and Razorpay payment |
| `/orders/current`, `/orders/:id` | Student | Order status |
| `/operator/login` | Operator | Password login |
| `/operator`, `/operator/orders/:id` | Operator | Order queue and details |
| `/operator/counter-sale` | Operator | Cash or UPI sale |
| `/operator/products` | Operator | Add, edit, activate, history |
| `/operator/inventory` | Operator | Stock and adjustments |
| `/operator/sales` | Operator | Counter sales for a day. Online orders not included yet |

## Folders in `frontend/src`

- `api/` shared request setup (cookies, CSRF token, errors)
- `auth/`, `cart/`, `checkout/`, `print/`, `products/`, `operator/` one folder per feature
- `pages/`, `layouts/`, `components/` screens and shared parts

## Rules

- The backend decides every final total.
- A Razorpay success message is not proof of payment. The order status from the backend is.
- No secret keys in frontend code.

## Waiting on the backend

- Sales summaries, needed to add online orders to the Sales page.
- A categories endpoint. Categories are currently read from up to 100 products.
