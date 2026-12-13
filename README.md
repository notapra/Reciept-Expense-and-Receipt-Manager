# ReceiptWise

Multi-user business expense and receipt tracker with approval workflow.

**Stack:** Flask + SQLAlchemy + Flask-SocketIO + Flask-Admin + Flask-Login · React (Vite) · SQLite locally / Postgres in production.

> ReceiptWise organizes records and does not provide tax or legal advice.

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

For production Postgres hosts, also install: `pip install psycopg2-binary==2.9.9`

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
| `DEBUG` | `False` in production |
| `DATABASE_URL` | Postgres URL in production; omit for SQLite |
| `FRONTEND_ORIGIN` | Exact frontend origin for CORS (never `*`) |
| `PERMANENT_SESSION_LIFETIME` | Session length in seconds |
| `UPLOAD_FOLDER` | Receipt upload directory |

Frontend optional: `VITE_API_URL` — leave empty when using the Vite proxy; set to the API origin in production.

---

## Deployment (Render or similar)

1. **Backend service**
   - Root: `backend`
   - Build: `pip install -r requirements.txt && pip install psycopg2-binary`
   - Start: `SOCKETIO_ASYNC_MODE=eventlet gunicorn --worker-class eventlet -w 1 --bind 0.0.0.0:$PORT app:app`
   - Add a Postgres database and set `DATABASE_URL`
   - Set `SECRET_KEY`, `DEBUG=False`, `FRONTEND_ORIGIN=https://your-frontend.onrender.com`, `SESSION_COOKIE_SECURE` via `DEBUG=False`

2. **Frontend static site**
   - Root: `frontend`
   - Build: `npm install && npm run build`
   - Publish `dist`
   - Set `VITE_API_URL` to your backend URL at build time

3. **Confirm on the host before relying on them in production**
   - **WebSocket support** — Flask-SocketIO needs a host that supports WebSockets (or long-polling). Confirm your plan allows WS upgrades with eventlet/gunicorn.
   - **Persistent image storage** — local disk (`uploads/`) is ephemeral on many PaaS hosts. For production, mount a persistent disk or move receipts to object storage; otherwise uploaded images are lost on redeploy.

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
