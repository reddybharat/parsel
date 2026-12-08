# Parsel

A local-first personal finance tracker for India. Import the statements your bank already gives you, see where the money went, set monthly budgets, and ask questions about your spending in plain English. Everything lives in one SQLite file on your own computer: no bank login, no cloud account, no database server.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-dark.png">
  <img src="docs/screenshots/overview-light.png" alt="Parsel dashboard: inflow, spending, investments, left over and projected spend for November; a monthly spend chart; per-bank balances; budget cards for eight categories; the insight of the month; and recent activity.">
</picture>

<sub>All screenshots use made-up demo data.</sub>

## Features

- **Guided setup**: four steps for a new account. Add your banks and opening balances, import a first statement, choose categories, then set budgets (suggested from your take-home income, worked out in the browser and never saved).
- **Dashboard**: total bank balance, inflow, spending, investments, money left over and projected spend for the month; daily or monthly spend charts you can filter by category; budget cards for up to 8 categories you pick; how fresh each bank's data is; and a one-line insight of the month.
- **Statement import**: Excel (`.xlsx`, password-protected too), CSV and PDF statements from any bank, read by their column headers or layout and checked against the running balance. Every row is shown in a review table before anything is saved, with blank categories pre-filled from your own history (see [Category suggestions](#category-suggestions)).
- **Ledger**: search, filter, sort, add, edit and delete transactions; export what you filtered to CSV.
- **Banks and categories**: the built-in banks or any custom bank name; system categories plus up to 10 of your own, each with an optional monthly budget.
- **Parsel AI**: ask "how much did I spend on dining in Kotak last month?" and get an answer from your own ledger. The model writes SQL that runs in a read-only sandbox scoped to your rows (see [How it's built](#how-its-built)).
- **Light and dark theme**, saved to your account; layouts that work on a phone.

Amounts are Indian Rupees (₹) throughout. A bank is a label on each transaction, not a linked account: Parsel never connects to your bank.

| | |
|---|---|
| ![Parsel AI answering "How much did I spend on dining and groceries each month since August?" with a month-by-month table](docs/screenshots/chat.png) | ![Import review table: seven rows from an HDFC CSV with editable date, type, category, amount and method, all selected for import](docs/screenshots/import-review.png) |
| **Parsel AI** answers from your own ledger | **Import review**: nothing is saved until you import |
| ![Ledger with search, date, category, method, bank and type filters, export, and a paginated transaction table](docs/screenshots/ledger.png) | ![Setup step 4 of 4: budgets suggested from a ₹95,000 take-home income, with dashboard checkboxes for each category](docs/screenshots/setup-budgets.png) |
| **Ledger**: search, filter, edit, export | **Guided setup**: budgets suggested from your income |

## Privacy

Your data stays in `data/parsel.db` on your machine. The one exception is optional: if you add a Groq API key, Parsel AI sends your question and the rows its queries return to Groq, and the dashboard insight sends that month's summary figures. Without a key, nothing leaves your computer (the insight falls back to a template sentence). The database file is not encrypted, so treat it like any other private document.

## How it's built

| Layer | Tech |
|---|---|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, shadcn/ui (Radix), TanStack Query and Table, Recharts |
| Backend | Python, FastAPI, SQLAlchemy (async), Pydantic, JWT auth with bcrypt |
| Storage | SQLite (WAL mode), plain-SQL migrations applied on startup |
| AI | LangGraph agent on Groq (`openai/gpt-oss-120b` by default) |
| Parsing | pypdf, openpyxl, msoffcrypto-tool |

A few parts worth a look:

- **Sandboxed text-to-SQL.** The chat agent's only database access is a separate read-only connection. A randomly named temp view filters `transactions` to the signed-in user, and a SQLite authorizer refuses anything else: other tables, writes, `PRAGMA`, `ATTACH`, and look-alike CTEs. The user id comes from a context variable, never a tool argument, so the model can't choose whose data it reads. Results are capped at 200 rows. [`test_chat_agent_role.py`](backend/tests/test_chat_agent_role.py) tries to break out.
- **Grounded insight.** The insight of the month is computed in SQL; the LLM only phrases it. If the sentence contains a number that isn't in the facts, it's thrown away and a template sentence is used instead.
- **Statement import from any bank** (PDF, Excel or CSV, password-protected files included): columns are found from their headers or the layout, and every row is checked against the statement's running balance.
- **Category suggestions without AI.** Bank narrations are reduced to a merchant key and matched against your own past categories.
- **Self-upgrading database.** Pending migrations run in order on startup, each in its own transaction, after backing up the file.
- **Double-click setup** for Windows, macOS and Linux that installs Python and Node.js if they're missing, pulls updates, and upgrades the database.

Docs: [ARCHITECTURE.md](ARCHITECTURE.md) (code layout, API boundaries), [DESIGN.md](DESIGN.md) (design system), [migrations/README.md](migrations/README.md) (schema, backups).

## Quick setup

No coding needed. You need an internet connection and about 10 minutes. Everything Parsel stores stays in one file on your computer (`data/parsel.db`); there is no database server to install.

### 1. Get Parsel

**Recommended, with Git** (makes updating one step). Install Git ([git-scm.com](https://git-scm.com/downloads); on a Mac it is offered automatically the first time you type `git`), then in a terminal:

```cmd
git clone -b release https://github.com/reddybharat/parsel.git
```

**Or download the zip** from GitHub (pick the `release` branch first) and unzip it somewhere easy to find, like Documents.

### 2. Run setup once

| Your computer | Do this |
|---|---|
| Windows | Double-click `run-parsel\windows\setup.bat` |
| Mac | Double-click `run-parsel/macos/setup.command`. If macOS says it can't be opened, right-click it, choose **Open**, then **Open** again |
| Linux (Ubuntu 24.04+, Debian 12+) | In a terminal in the Parsel folder: `bash run-parsel/linux/setup.sh` |

Setup prints each step (`[1/5] Python 3.11+ ... found 3.12.4`) and, if one fails, what to do about it.

- Missing Python or Node.js is installed for you: winget on Windows, Homebrew on a Mac (setup tells you how to get Homebrew if you don't have it), apt on Linux (asks for your password). Other Linux systems, or releases too old to have Python 3.11 and Node.js 18, get a message pointing to python.org and nodejs.org.
- It asks for a Groq API key, free at [console.groq.com/keys](https://console.groq.com/keys). Only the chat assistant and the Overview insight sentence use it; press Enter to skip. Add one later by pasting it after `GROQ_API_KEY=` in `backend/.env`, then restarting Parsel.

### 3. Every time you use Parsel

Start it with `run-parsel\windows\start.bat` (Windows), `run-parsel/macos/start.command` (Mac) or `bash run-parsel/linux/start.sh` (Linux). Your browser opens at [http://localhost:5173](http://localhost:5173) once it's ready; the first time, create an account (it exists only on your computer) and the guided setup takes it from there. Keep the window open while you use Parsel, and close it (or press Ctrl+C) to stop.

### Updating

Run setup again. It downloads the latest `release` code, restarts itself, updates packages, and upgrades your database (after backing it up). It skips anything already done and keeps your settings and data.

If you downloaded the zip instead of using Git: download the new zip, unzip it, copy the `data` folder (and `backend/.env`) from your old Parsel folder into the new one, run setup in the new folder, and only then delete the old folder. **Your data lives in `data/`; deleting it without copying deletes your transactions.**

Backups and restores are in [`migrations/README.md`](migrations/README.md#backups). Coming from the old PostgreSQL version: see [Moving from Postgres](migrations/README.md#moving-from-postgres).

### What the scripts do

Everything is in [`run-parsel/`](run-parsel/): one folder per OS with a `setup` and a `start` script, plus two Python helpers they share.

| Script | What it does |
|---|---|
| `windows/setup.bat`, `macos/setup.command`, `linux/setup.sh` | Install and update in one, safe to re-run. `[0/5]` pulls the latest `release` code if this is a Git copy, then restarts itself; `[1/5]`–`[2/5]` find or install Python 3.11+ and Node.js 18+; `[3/5]` creates `venv` and installs backend packages; `[4/5]` runs `npm install`; `[5/5]` runs `configure.py` |
| `windows/start.bat`, `macos/start.command`, `linux/start.sh` | Starts the backend (port 8000) in the background and the frontend (port 5173) in the window, then opens your browser. Closing the window stops both. Tells you to run setup first if it hasn't been run |
| `configure.py` | Writes `backend/.env` with a random `JWT_SECRET` and your Groq key, only if the file doesn't exist yet, then creates or upgrades the database (backing it up first) |
| `open_browser.py` | Waits until port 5173 answers, then opens [http://localhost:5173](http://localhost:5173) |

The rest of this README is the manual setup, for developers.

## Prerequisites

- **Python** 3.11+ (3.12 recommended), whose built-in SQLite is 3.35+ (every python.org build is)
- **Node.js** 18+ and npm
- **Groq API key**: only for the chat assistant and the Overview insight (`GROQ_API_KEY`)

Commands below are for Windows `cmd`, run from the repo root unless noted.

## First-time setup

### 1) Database

Nothing to do: the API creates `data\parsel.db` and applies [`migrations/`](migrations/) on startup.

### 2) Backend

```cmd
python -m venv venv
venv\Scripts\activate.bat
pip install -r backend\requirements.txt
copy backend\.env.example backend\.env
notepad backend\.env
```

Fill in `backend\.env` (see [Configuration](#configuration)). To generate a `JWT_SECRET`:

```cmd
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

### 3) Frontend

```cmd
cd frontend
npm install
```

[`frontend/.npmrc`](frontend/.npmrc) sets `legacy-peer-deps=true`: `@shadcn/react` declares React 19 peers while the app is on React 18.

## Run

Use two terminals.

**Backend:**

```cmd
venv\Scripts\activate.bat
cd backend
uvicorn main:app --reload
```

- API: [http://127.0.0.1:8000](http://127.0.0.1:8000)
- Interactive API docs: [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)

**Frontend:**

```cmd
cd frontend
npm run dev
```

- UI: [http://127.0.0.1:5173](http://127.0.0.1:5173). Vite proxies `/api` to the backend on port 8000.

## Configuration

Environment variables are loaded from `backend/.env` when the API starts (`python-dotenv` in `main.py`).

| Variable | Required | Purpose |
|---|---|---|
| `JWT_SECRET` | Yes | Secret key used to sign access tokens (use a long random string) |
| `DATABASE_PATH` | No | Absolute path of the SQLite file (default: `<repo>/data/parsel.db`) |
| `JWT_EXPIRE_MINUTES` | No | Access token lifetime in minutes (default: `10`) |
| `ENV` | No | Set to `production` to disable `/docs`, `/redoc`, and `/openapi.json` |
| `GROQ_API_KEY` | For chat | Groq API key for the chat assistant and Overview insight |
| `GROQ_MODEL` | No | Groq model id (default: `openai/gpt-oss-120b`) |
| `CORS_ORIGINS` | No | Comma-separated allowed frontend origins (default includes `http://localhost:5173` and `http://127.0.0.1:5173`) |

Copy [`backend/.env.example`](backend/.env.example) to `backend/.env` and fill it in. Minimal example:

```env
JWT_SECRET=replace-with-a-long-random-string
GROQ_API_KEY=your_groq_key_here
```

`DATABASE_URL` and `CHAT_DATABASE_URL` are gone. If `DATABASE_URL` still points at PostgreSQL, the API refuses to start and says how to [move your data](migrations/README.md#moving-from-postgres).

## Category suggestions

Statement imports (Excel, CSV or PDF, from any bank) arrive with a blank category, except interest credits, which come in as Other Income. The preview pre-fills the rest from what you have already saved, and you still review and edit every row before saving. Nothing is stored until you commit.

1. **Merchant name:** the bank text (`UPI/DR/4123/SWIGGY/YESB/swiggy@ybl`) is reduced to its merchant words (`SWIGGY`).
2. **History:** your saved transactions are read live. If one category covers at least 60% of past transactions for that merchant, it is filled in. Merchants with no history, or a split history, stay blank.

The review table shows a single note under the row counts when any category was filled this way; editing a category removes it from that count. Committing an import or fixing a category in the ledger improves the next import automatically; there is nothing to run or schedule, and no AI service is involved.

## Database

SQLite, one file: `data/parsel.db` (gitignored). Schema SQL lives in [`migrations/`](migrations/) and is applied automatically at startup: pending `NNN_*.sql` files run in order, each in its own transaction, with a backup of the file taken first. The chat assistant queries through a separate read-only connection that may only `SELECT` from `transactions`.

See [`migrations/README.md`](migrations/README.md) for adding a migration, [backups](migrations/README.md#backups), restores, and [moving from PostgreSQL](migrations/README.md#moving-from-postgres).

Allowed `payment_method` values are enforced by the API and match `backend/tracker/constants.py`. Banks come from each user's profile (`user_banks`): the catalog names (SBI, Kotak, Slice, HDFC) match case-insensitively, and custom names may be up to 40 characters without `/` or `\`. Excel, CSV and PDF statement import works for any bank. New transactions and imports must use one of the user's active profile banks.

Categories are system defaults from `constants.py` plus up to 10 custom labels, with monthly budgets and up to 8 dashboard picks, all stored in each user's preferences (no categories table). Income, transfers, investments, refunds and Money Lent can't hold a budget. CSV export/import columns include `bank`; a per-row CSV `bank` overrides the form-selected bank when present.

## Auth

- `POST /auth/register` — `{ username, email, password }` (username 3–32: letters/numbers/`_`; password min 8); returns a JWT.
- `POST /auth/login` — `{ login, password }` where `login` is username or email; returns a JWT.
- `POST /auth/refresh` — requires a still-valid Bearer token; returns a fresh JWT (extends the session).
- `GET` / `PATCH /auth/me` — profile and preferences (name, theme); `POST /auth/change-password`.
- All other routes (banks, categories, transactions, dashboard, config, chat) require `Authorization: Bearer <token>`.
- Each user only sees and mutates their own transactions.

## UI routes

| Path | Page |
|---|---|
| `/` | Landing page |
| `/login` | Sign in |
| `/register` | Create account |
| `/setup/banks` → `/setup/import` → `/setup/categories` → `/setup/budgets` | Guided setup; a user with no banks is sent to `/setup/banks` |
| `/overview` | Dashboard |
| `/ledger/search` | Transaction search and management |
| `/ledger/add` | Import Data: add or import transactions (CSV or bank statement) |
| `/chat` | Parsel AI |
| `/settings` | Profile, appearance, password, banks, categories and budgets |

## API documentation

- **Interactive docs** — [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs) (OpenAPI / Swagger UI)
- **Architecture and route boundaries** — [ARCHITECTURE.md](ARCHITECTURE.md)

## Production build

Parsel is meant to run on your own machine with the start scripts above. To check the frontend compiles (`tsc -b` plus a Vite build into `frontend/dist`):

```cmd
cd frontend
npm run build
```

If you ever serve `frontend/dist` yourself, proxy `/api` to the backend the way Vite does in development, or set `VITE_API_BASE_URL` at build time.

## Testing

With the virtual environment activated:

```cmd
cd backend
python -m pytest -q
```

Use `python -m pytest`, not bare `pytest`: it puts `backend` on the import path.

Tests run against a throwaway SQLite file created per test run (it never touches `data/parsel.db`). Most tests mock the database and the LLM; the real-DB tests ([`test_database.py`](backend/tests/test_database.py), [`test_dashboard_overview.py`](backend/tests/test_dashboard_overview.py), [`test_category_suggest.py`](backend/tests/test_category_suggest.py), [`test_chat_agent_role.py`](backend/tests/test_chat_agent_role.py)) always run. `test_chat_agent_role.py` checks that the chat agent can read `transactions` but cannot write, read `users`, or use `PRAGMA` / `ATTACH`.

## Further reading

- [ARCHITECTURE.md](ARCHITECTURE.md) — backend/frontend layout, runtime flow, and API boundaries