# SAC Order & Pickup

A local-first ordering and pickup platform for the SAC campus stationery shop. Students can browse products, build a cart, upload PDFs for printing, and pay online. Operators can manage orders, products, inventory, and in-person sales.

## Features

### Students

- Choose student or operator access from the welcome page.
- Sign in with a one-time code sent to an allowed `@mail.jiit.ac.in` address. Student accounts are created on their first successful sign-in.
- Browse, search, filter, and view active products and current stock.
- Add products to a server-backed cart and change quantities.
- Upload PDF print jobs; pricing is ₹2 per page for black and white or ₹5 per page for colour, per copy.
- Check out cart items and print jobs together. The backend reserves stock for 10 minutes and creates a Razorpay order.
- View the current order status and pickup estimate.

### Operators

- Sign in with an operator account provisioned from the backend command line.
- Work the order queue and move orders through paid, preparing, ready, and collected.
- Manage product details and prices, with product change history.
- View inventory, low-stock alerts, and record stock adjustments.
- Record cash or UPI counter sales. A recorded UPI method is not independently verified by the app.
- View daily counter-sales totals, payment-method totals, product totals, and transactions. Online orders are not included in this sales page yet.

## Technology

- **Frontend:** React, TypeScript, Vite, React Router, Tailwind CSS, Axios, React Hook Form, and Zod.
- **Backend:** Python, FastAPI, SQLAlchemy, and Alembic.
- **Database:** PostgreSQL 16, run with Docker Compose.
- **Payments:** Razorpay Checkout; payment confirmation and signature validation happen on the backend.
- **Tests:** pytest for the backend; Vitest and React Testing Library for the frontend.

## Project layout

```text
backend/
  app/                 FastAPI routes, auth, orders, payments, inventory, printing
  alembic/             Database migrations
  tests/               Backend tests
frontend/
  src/
    auth/              Login, session state, and route protection
    cart/              Cart state and API calls
    checkout/          Checkout and Razorpay integration
    operator/          Operator API helpers and shared logic
    pages/             Student and operator pages
    products/          Product API and price helpers
    print/             PDF print-job API
    layouts/           Student and operator shared layouts
docs/
  API_CONTRACT.md      Backend/API behavior and request/response contract
  FRONTEND.md          Frontend routes and architecture
  FRONTEND_GUIDE.md    Frontend user/developer guide
```

## Requirements

- Git
- Docker Desktop (or Docker Engine with Compose)
- Python 3.12 recommended
- Node.js compatible with Vite 8 (Node 20.19+ or 22.12+)
- Local configuration for the database, session signing, SMTP/OTP delivery, and Razorpay test credentials

## Run locally

The compose file starts PostgreSQL only. Run the API and Vite development server in separate terminals. The frontend uses `/api`, and Vite proxies that path to `http://localhost:8000`.

### 1. Start PostgreSQL

From the repository root:

```powershell
docker compose up -d db
docker compose ps
```

The database data is stored in the `sac_pgdata` named volume. Avoid `docker compose down -v` unless you intentionally want to delete the local database.

### 2. Configure and start the backend

From the repository root, create the virtual environment and install dependencies:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Create a local `.env` from the example only if one does not already exist:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Configure the local database connection, session settings, SMTP/OTP mail sender, and Razorpay **test** credentials in `backend/.env`. Keep `.env` private and do not commit it. Then run migrations and start the API:

```powershell
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

The API health endpoint is `http://localhost:8000/api/health`.

Optional: seed the demo categories and products (the seed command only adds records that are missing):

```powershell
.\.venv\Scripts\python.exe -m app.seed
```

### 3. Configure and start the frontend

In a second terminal, from the repository root:

```powershell
cd frontend
npm ci
```

Create the local frontend `.env` from its example only if needed:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

`VITE_API_BASE_URL` defaults to `/api`. Start Vite:

```powershell
npm run dev
```

Open the address Vite prints (normally `http://localhost:5173`). The website opens on the Welcome page; the shop is at `/shop`.

The frontend and API are expected to be served same-origin during development (Vite's `/api` proxy provides this). Authentication uses an HttpOnly session cookie and CSRF header; the backend does not enable CORS for a separate frontend origin.

## Operator account administration

Operator accounts cannot be registered through the website. Run these commands from `backend/` with the backend virtual environment:

```powershell
.\.venv\Scripts\python.exe -m app.admin create-operator operator@example.com "Counter Operator"
.\.venv\Scripts\python.exe -m app.admin list-operators
```

The create command prompts for a temporary password without echoing it. The operator must change that password at first login. Other commands are:

```powershell
.\.venv\Scripts\python.exe -m app.admin reset-password operator@example.com
.\.venv\Scripts\python.exe -m app.admin disable-operator operator@example.com
.\.venv\Scripts\python.exe -m app.admin enable-operator operator@example.com
```

Do not put passwords in shell history, source files, or version control.

## Routes

| Route | Purpose |
|---|---|
| `/` or `/welcome` | Select student or operator access |
| `/shop` | Product catalogue, search, and filters |
| `/products/:id` | Product details |
| `/login` or `/register` | Student OTP sign-in |
| `/cart` | Student cart |
| `/upload` | PDF print jobs |
| `/checkout` | Combined cart/print checkout and payment |
| `/orders/current`, `/orders/:id` | Student order status |
| `/operator/login` | Operator sign-in |
| `/operator` | Operator order queue |
| `/operator/orders/:id` | Operator order details and status |
| `/operator/counter-sale` | Record a counter sale |
| `/operator/products` | Product management and history |
| `/operator/inventory` | Stock and adjustments |
| `/operator/sales` | Daily counter-sales summary |

## Tests and checks

Run the backend checks from `backend/`:

```powershell
.\.venv\Scripts\python.exe -m alembic current
.\.venv\Scripts\python.exe -m pytest -q
```

Run the frontend checks from `frontend/`:

```powershell
npm test
npm run lint
npm run build
```

Backend tests require PostgreSQL and mock external payment/mail delivery. Frontend tests run in jsdom and mock API modules; they do not send email or make real payments.

## Security and data notes

- Never commit `.env` files, database dumps, passwords, OTPs, session cookies, CSRF tokens, or payment secrets.
- The browser receives only the public Razorpay Key ID. The backend owns payment amounts and verifies payment signatures.
- The session cookie is HttpOnly. State-changing authenticated requests use `X-CSRF-Token`.
- Migrations are applied with Alembic. Do not delete the PostgreSQL volume to reset data unless that data loss is intentional.
- Counter sales and stock adjustments change inventory; the sales summary itself is read-only.

## Documentation

- [API contract](docs/API_CONTRACT.md) — endpoints, auth, validation, payment and inventory behavior.
- [Frontend overview](docs/FRONTEND.md) — routes and frontend architecture.
- [Frontend guide](docs/FRONTEND_GUIDE.md) — frontend usage and local setup.

## Limitations

- **Payments:** Razorpay test mode only. Refunds for late payments are tested with mocks, not a real test-mode refund.
- **Email:** OTP codes are sent by Gmail SMTP on a laptop. Hosted backends like Render block SMTP, so they need an HTTPS email provider.
- **Orders:** The pickup time is a fixed 15 minutes after payment. Students see only their current order.
- **Operators:** Created from the command line only. No admin screen.
- **Storage:** Uploaded PDFs are kept on the local disk, so hosted storage may be temporary.
- **Deployment:** Runs on a laptop for the demo. Not deployed publicly yet.
