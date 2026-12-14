# ReceiptWise

Multi-user business expense and receipt tracker with approval workflow.

**Stack:** Flask + SQLAlchemy + Flask-SocketIO + Flask-Admin + Flask-Login · React (Vite) · SQLite locally / Postgres in production.

---

## Local setup

### 1. Backend

```bash
cd backend
python -m venv venv

# Windows
venv\Scripts\activate
# macOS/Linux
source venv/bin/activate

pip install -r requirements.txt
copy .env.example .env   # or: cp .env.example .env
python seed.py           # demo org + users
python app.py            # http://localhost:5000
```

### 2. Frontend

```bash
cd frontend
npm install
npm run dev              # http://localhost:5173
```

The Vite dev server proxies `/api` and `/socket.io` to the Flask backend.

### Receipt autofill (Gemini Vision)

1. Set `GEMINI_API_KEY` in `backend/.env` (see `.env.example`).
2. Restart the Flask backend.
3. In **Add Expense**, upload a receipt image/PDF — fields autofill for review before submit.

The key stays server-side only; the browser never sees it.

### Demo credentials (after `seed.py`)

| Email | Role |
|-------|------|
| `platform@receiptwise.demo` | Platform admin (`/admin`) |
| `owner@demo.com` | Owner |
| `admin@demo.com` | Admin |
| `employee1@demo.com` | Employee |
| `employee2@demo.com` | Employee |
| `accountant@demo.com` | Accountant |

Password for all: **`DemoPass123!`**

### Tests

```bash
cd backend
pytest tests/test_security.py -v
```

---

## Environment variables

See `backend/.env.example`:

| Variable | Purpose |
|----------|---------|
| `SECRET_KEY` | Flask session signing |
| `DEBUG` | `False` in production (`SESSION_COOKIE_SAMESITE=None` when false) |
| `DATABASE_URL` | Postgres URL in production; omit for SQLite |
| `FRONTEND_ORIGIN` | Exact frontend origin for CORS (never `*`) |
| `GEMINI_API_KEY` | Google AI Studio key for live receipt scanning |
| `GEMINI_MODEL` | Optional; default `gemini-3.5-flash-lite` |
| `PERMANENT_SESSION_LIFETIME` | Session length in seconds |
| `UPLOAD_FOLDER` | Receipt upload directory |

Frontend: `VITE_API_URL` — leave empty locally (Vite proxy); set to the API origin at **build time** in production.

---

## Deploy to Render (live + Gemini)

Repo includes [`render.yaml`](render.yaml): API web service, static frontend, and free Postgres.

1. Push this repo to GitHub (do **not** commit `backend/.env`).
2. In [Render](https://render.com): **New → Blueprint** → select the repo → apply the blueprint.
3. When prompted for sync:false secrets, set **`GEMINI_API_KEY`** to your Google AI Studio key (API service only).
4. Wait for both `receiptwise-api` and `receiptwise-web` to deploy.
5. Open the **static site URL** (`receiptwise-web`). Register or seed demo users.
6. Test **Add Expense → upload receipt** — Gemini runs on the API using the host env key.

**Seed demo users (optional)** — Render Dashboard → `receiptwise-api` → Shell:

```bash
python seed.py
```

Demo password: `DemoPass123!` (see table above).

**Notes for a class demo**
- Never put `GEMINI_API_KEY` in git; only in Render env.
- Free-tier disk is ephemeral — uploaded receipt images can disappear on redeploy (scan/autofill still works).
- API runs gunicorn `gthread` (not eventlet) so SQLAlchemy login queries stay stable; Socket.IO uses threading/long-polling. Free Render instances may sleep when idle (first request can be slow).

---

## Roles (quick reference)

| Role | Capabilities |
|------|----------------|
| owner | Everything, including members & settings |
| admin | Approve/reject, categories, audit log |
| employee | Own expenses only; edit/delete own *pending* |
| accountant | Read-all + CSV export; no writes |

---

## Project layout

```
backend/          Flask API, Socket.IO, Admin, seed, tests
frontend/         Vite React app (plain CSS, fetch, socket.io-client)
```
