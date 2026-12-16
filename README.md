# Parsel

**A personal finance tracker for India that runs on your own computer.**

Drop in the statement your bank already emails you, check every row before it's saved, and see where the month went. Set budgets, search years of transactions, and ask questions in plain English. There's no bank login, no cloud account and no database server. Everything lives in one SQLite file on your disk.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-dark.png">
  <img src="docs/screenshots/overview-light.png" alt="Parsel dashboard: inflow, spending, investments, left over and projected spend for November; a monthly spend chart; per-bank balances; budget cards for eight categories; the insight of the month; and recent activity.">
</picture>

<sub>All screenshots use made-up demo data.</sub>

**[Get started](#get-started)** · [Importing statements](#importing-statements) · [Privacy](#privacy) · [How it's built](#how-its-built) · [Development](#development)

## Why Parsel

- **Works with any bank.** Excel, CSV and PDF statements are read from their column headers and layout, not from a per-bank template. Every row is checked against the statement's running balance, so you know the import is right before you save it.
- **Your data stays home.** One file, `data/parsel.db`, on your machine. Parsel AI is optional, off until you turn it on, and runs on your computer with Ollama, so nothing leaves it.
- **Answers from your own ledger.** Ask "how much did I spend on dining in Kotak last month?" and Parsel AI writes a query against your transactions, in a read-only sandbox that can only see your rows.

## What it does

| | |
|---|---|
| **Guided setup** | Four steps for a new account: add your banks and opening balances, import a first statement, pick categories, set budgets. Budgets can be suggested from your take-home income, which is worked out in the browser and never saved. |
| **Dashboard** | Total bank balance, inflow, spending, investments, money left over and projected spend for the month. Daily or monthly spend charts with a category filter, budget cards for up to 8 categories, how fresh each bank's data is, and a one-line insight of the month. |
| **Statement import** | Excel (`.xlsx`, password-protected too), CSV and PDF from any bank. Rows land in a review table with categories pre-filled from your own history, and nothing is saved until you import. |
| **Ledger** | Search, filter, sort, add, edit and delete transactions. Export what you filtered to CSV. |
| **Banks and categories** | The built-in banks (SBI, Kotak, HDFC, Slice, ICICI, Axis, IDFC FIRST) or any bank name you type. System categories plus up to 10 of your own, each with an optional monthly budget. |
| **Parsel AI** | Plain-English questions about your spending, answered with tables from your own data. |
| **Everywhere else** | Light and dark theme saved to your account, and layouts that work on a phone. |

Amounts are Indian Rupees (₹) throughout. A bank is a label on each transaction, not a linked account: Parsel never connects to your bank.

| | |
|---|---|
| ![Parsel AI answering "How much did I spend on dining and groceries each month since August?" with a month-by-month table](docs/screenshots/chat.png) | ![Import review table: seven rows from an HDFC CSV with editable date, type, category, amount and method, all selected for import](docs/screenshots/import-review.png) |
| **Parsel AI** answers from your own ledger | **Import review**: nothing is saved until you import |
| ![Ledger with search, date, category, method, bank and type filters, export, and a paginated transaction table](docs/screenshots/ledger.png) | ![Setup step 4 of 4: budgets suggested from a ₹95,000 take-home income, with dashboard checkboxes for each category](docs/screenshots/setup-budgets.png) |
| **Ledger**: search, filter, edit, export | **Guided setup**: budgets suggested from your income |

## Get started

No coding needed. You need an internet connection and about 10 minutes.

### 1. Download Parsel

**With Git** (recommended, because updating is then a single step). Install Git from [git-scm.com](https://git-scm.com/downloads); on a Mac it's offered the first time you type `git`. Then in a terminal:

```cmd
git clone -b release https://github.com/reddybharat/parsel.git
```

**Or as a zip:** on GitHub, switch to the `release` branch, download the zip, and unzip it somewhere easy to find, like Documents.

### 2. Run setup once

| Your computer | Do this |
|---|---|
| Windows | Double-click `run-parsel\windows\setup.bat` |
| Mac | Double-click `run-parsel/macos/setup.command`. If macOS says it can't be opened, right-click it, choose **Open**, then **Open** again |
| Linux (Ubuntu 24.04+, Debian 12+) | In a terminal in the Parsel folder: `bash run-parsel/linux/setup.sh` |

Setup prints each step (`[1/6] Python 3.11+ ... found 3.12.4`), and if a step fails it tells you what to do.

- **Python or Node.js missing?** Setup installs them: winget on Windows, Homebrew on a Mac (it tells you how to get Homebrew if you don't have it), apt on Linux (it asks for your password). On other Linux systems, or releases too old for Python 3.11 and Node.js 18, it points you to python.org and nodejs.org.
- **Local AI (optional).** The last step asks whether to set up Parsel AI. Answer `y` and setup installs [Ollama](https://ollama.com) and downloads the `qwen3.5:4b` model (about 4 GB); anything else skips it, and everything else in Parsel works without it. Run setup again to add it later. Each account then turns Parsel AI on in onboarding or in Settings, and picks the model in the Chat header.

### 3. Start Parsel

| Your computer | Do this |
|---|---|
| Windows | Double-click `run-parsel\windows\start.bat` |
| Mac | Double-click `run-parsel/macos/start.command` |
| Linux | `bash run-parsel/linux/start.sh` |

Start launches Ollama first if it's installed, then the backend, and your browser opens [http://localhost:5173](http://localhost:5173) once Parsel is ready. The first time, create an account (it exists only on your computer) and the guided setup takes over. Keep the window open while you use Parsel; close it, or press Ctrl+C, to stop.

### Updating

Run setup again. It downloads the latest `release` code, restarts itself, updates packages, and backs up your database before upgrading it. Steps that are already done get skipped, and your settings and data are kept.

**Upgrading from a version that used Groq:** run setup again, because Parsel AI now needs the `langchain-ollama` package. Parsel AI runs on Ollama now and starts off for every account; a `GROQ_API_KEY` left in `backend/.env` is ignored. Cloud providers come back in a later release.

**If you used the zip:** download and unzip the new zip, copy the `data` folder and `backend/.env` from your old Parsel folder into the new one, run setup in the new folder, and only then delete the old folder.

> [!WARNING]
> Your transactions live in the `data/` folder. Deleting it without copying it first deletes your data.

For backups and restores, see [migrations/README.md](migrations/README.md#backups). Coming from the old PostgreSQL version? See [Moving from Postgres](migrations/README.md#moving-from-postgres).

<details>
<summary><strong>What the setup and start scripts do</strong></summary>

Everything is in [`run-parsel/`](run-parsel/): one folder per OS with a `setup` and a `start` script, plus two Python helpers they share.

| Script | What it does |
|---|---|
| `windows/setup.bat`, `macos/setup.command`, `linux/setup.sh` | Install and update in one, safe to re-run. `[0/6]` pulls the latest `release` code if this is a Git copy, then restarts itself; `[1/6]`–`[2/6]` find or install Python 3.11+ and Node.js 18+; `[3/6]` creates `venv` and installs backend packages; `[4/6]` runs `npm install`; `[5/6]` runs `configure.py`; `[6/6]` offers to install Ollama and download `qwen3.5:4b` (a failure here never fails setup) |
| `windows/start.bat`, `macos/start.command`, `linux/start.sh` | Starts the backend (port 8000) in the background and the frontend (port 5173) in the window, then opens your browser. Closing the window stops both. Tells you to run setup first if it hasn't been run |
| `configure.py` | Writes `backend/.env` with a random `JWT_SECRET`, only if the file doesn't exist yet, then creates or upgrades the database (backing it up first) |
| `open_browser.py` | Waits until port 5173 answers, then opens [http://localhost:5173](http://localhost:5173) |

</details>

## Importing statements

Go to **Import Data**, pick the bank, and choose the file your bank gave you.

| Format | Notes |
|---|---|
| Excel (`.xlsx`) | Password-protected files work: Parsel asks for the password. Older `.xls` files aren't supported; open them in Excel and save as `.xlsx`. |
| CSV | The bank's own export, with its usual headers. |
| PDF | Password-protected files work. The PDF must contain text: a scanned image of a statement can't be read. |

**How a statement is read.** Parsel finds the header row by its column names (Date, Narration, Withdrawal, Deposit, Balance and their many spellings), or for a PDF by the layout of each line. It then walks the rows against the statement's running balance. A row whose amount explains the change in balance is marked as a match. If some rows don't match, the review screen says so ("12 of 14 rows match the statement balance") so you can check those rows before saving.

**Categories fill themselves in from your history, without AI.** The bank's narration (`UPI/DR/4123/SWIGGY/YESB/swiggy@ybl`) is reduced to a merchant key (`SWIGGY`). If at least 60% of your past transactions with that merchant share one category, that category is pre-filled. New merchants, or ones you've split across categories, stay blank for you to pick. Interest credits come in as Other Income. Every import and every category fix in the ledger makes the next import better, with nothing to train or schedule.

You still review and edit every row before anything is saved.

## Privacy

Your data stays in `data/parsel.db` on your machine, and nothing is sent out. Parsel AI is off by default and set per account. When an account turns it on, Chat and the dashboard insight run on a model in Ollama on this computer. With it off, the insight is a template sentence.

The database file is not encrypted, so treat it like any other private document.

## How it's built

![Parsel architecture: the browser loads the React app, which calls the FastAPI tracker and the Parsel AI agent; both use one local SQLite file, and Parsel AI calls a local Ollama model.](docs/diagrams/architecture.svg)

| Layer | Tech |
|---|---|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, shadcn/ui (Radix), TanStack Query and Table, Recharts |
| Backend | Python, FastAPI, SQLAlchemy (async), Pydantic, JWT auth with bcrypt |
| Storage | SQLite (WAL mode), plain-SQL migrations applied on startup |
| AI | LangGraph agent on a local Ollama model (`qwen3.5:4b` by default), off until each account turns it on |
| Parsing | pypdf, openpyxl, msoffcrypto-tool |

Parts worth a look:

- **Sandboxed text-to-SQL.** The chat agent's only database access is a separate read-only connection. A randomly named temp view filters `transactions` to the signed-in user, and a SQLite authorizer refuses everything else: other tables, writes, `PRAGMA`, `ATTACH` and look-alike CTEs. The user id comes from a context variable, never a tool argument, so the model can't choose whose data it reads. Results are capped at 200 rows. [`test_chat_agent_role.py`](backend/tests/test_chat_agent_role.py) tries to break out.
- **One statement engine for every bank.** No per-bank parsers: header synonyms with fuzzy matching for Excel and CSV, line layout for PDF, and the running balance as the check for all three ([`backend/tracker/bank_import/`](backend/tracker/bank_import/)).
- **Grounded insight.** The insight of the month is computed in SQL and the LLM only phrases it. If the sentence contains a number that isn't in the facts, it's thrown away and a template sentence is used.
- **Self-upgrading database.** Pending migrations run in order on startup, each in its own transaction, after the file is backed up.
- **Double-click setup** for Windows, macOS and Linux that installs Python and Node.js if they're missing, pulls updates and upgrades the database.

More detail: [ARCHITECTURE.md](ARCHITECTURE.md) (code layout, routes, database access), [DESIGN.md](DESIGN.md) (design system), [PRODUCT.md](PRODUCT.md) (who it's for), [migrations/README.md](migrations/README.md) (schema, backups, restores).

## Development

The rest of this README is the manual setup, for working on Parsel itself. Commands are for Windows `cmd`, run from the repo root unless noted.

### Prerequisites

- **Python** 3.11+ (3.12 recommended), whose built-in SQLite is 3.35+ (every python.org build is)
- **Node.js** 18+ and npm
- **[Ollama](https://ollama.com)** with a chat model that supports tools (`ollama pull qwen3.5:4b`), only for Parsel AI and the dashboard insight

### Install

```cmd
python -m venv venv
venv\Scripts\activate.bat
pip install -r backend\requirements.txt
copy backend\.env.example backend\.env
notepad backend\.env

cd frontend
npm install
```

Generate a `JWT_SECRET` for `backend\.env` with:

```cmd
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

[`frontend/.npmrc`](frontend/.npmrc) sets `legacy-peer-deps=true`, because `@shadcn/react` declares React 19 peers while the app is on React 18.

There is no database step: the API creates `data\parsel.db` and applies [`migrations/`](migrations/) on startup.

### Run

In two terminals:

```cmd
venv\Scripts\activate.bat
cd backend
uvicorn main:app --reload
```

```cmd
cd frontend
npm run dev
```

| | |
|---|---|
| App | [http://127.0.0.1:5173](http://127.0.0.1:5173) (Vite proxies `/api` to the backend) |
| API | [http://127.0.0.1:8000](http://127.0.0.1:8000) |
| Interactive API docs | [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs) |

### Configuration

`backend/.env` is loaded when the API starts. [`backend/.env.example`](backend/.env.example) lists every variable.

| Variable | Required | Purpose |
|---|---|---|
| `JWT_SECRET` | Yes | Signs access tokens. Use a long random string |
| `OLLAMA_HOST` | No | Ollama server for Parsel AI (default `http://localhost:11434`) |
| `DATABASE_PATH` | No | Absolute path of the SQLite file (default `<repo>/data/parsel.db`) |
| `JWT_EXPIRE_MINUTES` | No | Access token lifetime (default `10`; active sessions refresh themselves) |
| `ENV` | No | `production` turns off `/docs`, `/redoc` and `/openapi.json` |
| `CORS_ORIGINS` | No | Comma-separated frontend origins (default `http://localhost:5173` and `http://127.0.0.1:5173`) |
| `LOG_LEVEL` | No | Python log level (default `INFO`) |

If `DATABASE_URL` still points at PostgreSQL from an old install, the API refuses to start and says how to [move your data](migrations/README.md#moving-from-postgres).

### Tests

```cmd
venv\Scripts\activate.bat
cd backend
python -m pytest -q
```

Use `python -m pytest`, not bare `pytest`: it puts `backend` on the import path. Tests run against a throwaway SQLite file created for each run, with every migration applied from scratch, and never touch `data/parsel.db`. Some route tests mock the services and the LLM; the database, import, category, dashboard and chat-sandbox tests use the real test database.

Real bank statements hold personal data, so `.gitignore` keeps `backend/tests/fixtures/statements/` and `backend/tests/test_statement_fixtures.py` out of git. Put local tests against your own statements there.

### Build

Parsel is meant to run with the start scripts. To check the frontend compiles (`tsc -b` plus a Vite build into `frontend/dist`):

```cmd
cd frontend
npm run build
```

If you serve `frontend/dist` yourself, proxy `/api` to the backend the way Vite does in development, or set `VITE_API_BASE_URL` at build time.
