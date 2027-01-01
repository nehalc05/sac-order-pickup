# SAC Order & Pickup

A campus stationery ordering, PDF printing, and pickup platform for the SAC stationery shop.

## Status
Pre-development. Initial project structure only.

## Stack
- Frontend: React, TypeScript, Vite, Tailwind CSS
- Backend: Python 3.12, FastAPI, SQLAlchemy, Alembic
- Database: PostgreSQL 16 (Docker Compose)
- Payments: Razorpay (Test Mode for demo)

## Team
- Priyanka: Frontend (`frontend-dev`)
- Nehal: Backend and database (`backend-dev`)

## Branch workflow
- `main`: stable, reviewed code only.
- Feature work happens on `frontend-dev` and `backend-dev`, merged into `main` through pull requests.

## Setup (development)

### Database
```powershell
docker compose up -d db
```
PostgreSQL listens on `localhost:5432`. The compose file only runs the database; the backend and frontend run locally below.

### Backend
Run from `backend/`:
```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
# Edit .env with local database, session, Razorpay test keys, and OTP mail settings. Never commit .env.
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m app.admin create-operator operator@example.com "Counter Operator"
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```
- The first operator login forces a password change.
- Student accounts are created automatically on the first successful OTP verify for an allowed college email domain.
- For local payment testing use Razorpay test keys. The browser loads Razorpay Checkout from `checkout.razorpay.com`; the payment is only confirmed by the backend `POST /api/payments/verify` (or the signed webhook). To receive real webhook callbacks locally, expose `POST /api/payments/webhook` through a tunnel configured in the Razorpay dashboard.

### Frontend
Run from `frontend/`:
```powershell
npm install
Copy-Item .env.example .env
# VITE_API_BASE_URL defaults to /api; Vite proxies /api to http://localhost:8000.
npm run dev
```
Open the Vite URL (default `http://localhost:5173`) while the local FastAPI backend is running on port 8000.

Backend and frontend must be same-origin (or behind a reverse proxy that serves `/api` and the frontend together), because authentication uses an HttpOnly session cookie and CSRF header and the backend has no CORS middleware.

### Tests
```powershell
# backend/ (requires local PostgreSQL test database)
.\.venv\Scripts\python.exe -m pytest -q

# frontend/
npm test
npm run lint
npm run build
```
Backend tests mock Razorpay and mail delivery; frontend tests mock HTTP modules and never call Razorpay or mail servers.
