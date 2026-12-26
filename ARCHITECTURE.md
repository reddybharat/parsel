## Architecture Overview

Parsel is a local app: a FastAPI backend and a React frontend running on the user's own machine, with all data in one SQLite file. There are no outbound calls: Ask Parsel, off by default and set per account, uses a model in Ollama on the same machine.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagrams/architecture-dark.svg">
  <img src="docs/diagrams/architecture.svg" alt="Parsel architecture: the browser loads the React app, which calls the FastAPI tracker and the Ask Parsel agent; both use one local SQLite file, and Ask Parsel calls a local Ollama model only when it is on.">
</picture>

<sub>Source: [docs/diagrams/architecture.html](docs/diagrams/architecture.html) (open it in a browser) shows the light and dark versions. After editing, make the same change in both `<svg>` blocks and copy each into `architecture.svg` and `architecture-dark.svg`.</sub>

- `backend/` for FastAPI APIs, domain logic, and database access.
- `frontend/` for the React UI.

The API is stateless and directly calls feature services.

Scripts for non-developers live in `run-parsel/<os>/` (`windows`, `macos`, `linux`; see [Get started](README.md#get-started) and [docs/development.md](docs/development.md#what-the-scripts-do)):

- `setup`: install and update in one. Pulls the `release` branch (`git pull --ff-only`, then restarts itself so the shell never runs a half-replaced file), installs missing Python 3.11+ and Node.js 18+ (winget / Homebrew / apt), installs packages, then runs `run-parsel/configure.py`: writes `backend/.env` only if missing, and calls `init_database()`. Last, an optional `[y/N]` step installs Ollama (winget / Homebrew / ollama.com script) and pulls `qwen3.5:4b`; a failure there never fails setup.
- `start`: Ollama (port 11434, if installed and not already running) and the backend (uvicorn, port 8000) in the background, waiting until each answers (`open_browser.py --wait`), then the frontend (Vite, port 5173, `--strictPort`) in the foreground, and `run-parsel/open_browser.py` opens the browser once port 5173 answers. Closing the window stops both.
- `reset-password`: sets a new password for an account (`backend/auth/reset_password.py`). Local only; no HTTP endpoint resets a password.

## Backend structure

- `backend/main.py`: FastAPI app setup, CORS, router registration, JWT auth wiring.
- `backend/common/`: shared database, declarative base, and logging utilities.
- `backend/auth/`: user model, register/login, JWT helpers, `get_current_user` dependency.
- `backend/tracker/`: transactions, dashboard services, constants, schemas, routers (scoped by `user_id`).
- `backend/tracker/bank_service.py`: profile banks (`user_banks`: name, opening balance, opening month, active flag). One name check: catalog names match case-insensitively, custom names up to 40 chars without `/` or `\`; stored spelling is the profile's.
- `backend/tracker/insight_service.py`: dashboard insights from fixed rules over SQL (category change, budget over, against the 3-month average, top merchant, rising trend, data incomplete). No AI, nothing saved. The `monthly_insights` table is no longer used.
- `backend/tracker/bank_import/`: one statement reader for every bank, used by the import preview. `columns.py` holds the header synonyms (fuzzy-matched), opening-balance labels, end-of-table markers and default categories; `sbi.py` (despite its name, generic) decrypts password-protected `.xlsx`, reads Excel cells and CSV rows and maps them through the header row; `statement.py` reads PDFs from pypdf layout text and reconciles every format's rows, oldest- or newest-first, against the running balance (`reconciled_row_count` of `checkable_row_count`); `pdf_common.py` has PDF text extraction, dates and money parsing.
- `backend/tracker/category_service.py`: system + custom categories, monthly budgets and dashboard picks (all in `users.preferences`); also owns statement category suggestions (`suggest_categories`): exact merchant-key match against the user's own ledger; no match or a failed lookup leaves the category blank.
- `backend/chat/`: chat agent graph and chat API routes (thread + SQL scoped to user); schema/prompt include `bank`. `chat/ai_settings.py` owns the per-account Ask Parsel setting and the Ollama model list; `chat/agent/llm.py` builds the account's `ChatOllama` (`get_user_llm`).
- `backend/tests/`: backend tests.

## Database access

Data lives in one SQLite file: `DATABASE_PATH`, default `<repo>/data/parsel.db` (WAL mode, `foreign_keys=ON`, 5s `busy_timeout`). `backend/common/database.py` exposes:

- `get_connection()` — read/write (transactional commit). Transactions start with `BEGIN IMMEDIATE`, which serializes writers; SQLite has no row locks, so the `with_for_update()` calls in services are no-ops kept for readability.
- `get_readonly_connection()` — `AUTOCOMMIT` for pure SELECTs. Prefer it for auth lookups and other hot read paths.
- `init_database()` — runs at API startup (FastAPI lifespan) and from setup. Applies each pending `migrations/NNN_*.sql` in its own transaction, tracking progress in `PRAGMA user_version`, and backs up the file to `parsel.db.bak-v<old>` first (newest 3 kept). Refuses to start if `.env` still has a PostgreSQL `DATABASE_URL`.
- `run_agent_query(sql, user_id=...)` — the chat agent's only DB access: a separate read-only (`mode=ro`) connection, one statement, 10s limit, at most `AGENT_MAX_ROWS` (200) rows with a `truncated` flag. Temp views make `transactions` mean only that user's rows: a randomly named view filters on `user_id`, and `transactions` aliases it. An authorizer allows `SELECT` and lets reads of `main.transactions` through only via that view, so `users`, `PRAGMA`, `ATTACH`, writes, `main.transactions` and look-alike CTEs are refused. `agent_node` sets the user id in the `AGENT_USER_ID` context variable (never a tool argument, so the model can't pick it); `execute_query` refuses without it and passes SQLite's error text back so the model can fix its query.

Engines use `NullPool` (opening a SQLite connection is cheap). Column types in `backend/common/base.py`: `UUIDText` stores UUIDs as dashed text; `UTCDateTime` stores naive UTC and returns tz-aware UTC. Money is `REAL`, read back as a 2-dp `Decimal`.

## Frontend structure

- `frontend/src/App.tsx`: routes. `RequireAuth` guards everything past login; `RequireProfileBanks` sends a user with no banks to `/setup/banks`; `AuthenticatedShell` wraps pages in `components/layout/AppShell.tsx`: a top bar with the logo, underline tabs (Home, Ledger, Import, Ask Parsel, Settings), theme toggle and account menu; below 768px the tabs move into a ☰ drawer.
- `frontend/src/lib/auth.tsx`: AuthProvider and token session helpers.
- `frontend/src/pages/LandingPage.tsx`: public landing page.
- `frontend/src/pages/AuthPage.tsx`: login and register (live password checklist from `lib/password.ts`).
- `frontend/src/pages/BankSetupPage.tsx`, `SetupImportPage.tsx`, `SetupCategoriesPage.tsx`, `SetupBudgetsPage.tsx`, `SetupAiPage.tsx`: guided setup inside `components/setup/SetupLayout.tsx`. Budget suggestions from take-home income are computed in the browser and never sent. Finishing lands on `/overview?welcome=1`.
- `frontend/src/pages/SettingsPage.tsx`: profile, appearance, password, Ask Parsel (`components/settings/AiSettings.tsx`, shared with onboarding), banks (`components/settings/BanksManager.tsx`), categories and budgets (`components/settings/CategoryLimits.tsx`).
- `frontend/src/pages/OverviewPage.tsx`: dashboard: greeting with the month and multi-bank filters as a sentence and the data status, then a left column (Net balance chart, Recent Activity, budget cards) and a right column (This month with Biggest spends, Insights carousel, Investments) in one fixed screen (stacked below 1024×560).
- `frontend/src/pages/SearchPage.tsx`: searchable transaction ledger with bank column/filter, edit/delete/export.
- `frontend/src/components/data-table/`: reusable TanStack Table pieces (shell, sortable header, pagination, column visibility, filter select) driven in manual mode against server-side paging.
- `frontend/src/pages/AddPage.tsx`: Import page: transaction create/import (CSV or bank statement) with review table; banks are the user's active profile banks from `/config/tracker`; `?bank=` preselects one (ignored unless it is one of them).
- `frontend/src/pages/ChatPage.tsx`: Ask Parsel chat UI with invoke/resume/exit flow, the header model picker (installed Ollama models) and the AI-off notice.
- `frontend/src/api/`: fetch wrappers for API calls (Bearer token attached in `client.ts`).

### UI routes

| Path | Page |
|---|---|
| `/` | Landing page |
| `/login`, `/register` | Sign in, create account |
| `/setup/banks` → `/setup/import` → `/setup/categories` → `/setup/budgets` → `/setup/ai` | Guided setup; a user with no banks is sent to `/setup/banks` |
| `/overview` | Dashboard |
| `/ledger/search` | Ledger: search and manage transactions |
| `/ledger/add` | Import: add a transaction or import a statement |
| `/chat` | Ask Parsel |
| `/settings` | Profile, appearance, password, Ask Parsel, banks, categories and budgets |

## API boundaries

- Auth
  - `/auth/register` (public) — `{ username, email, password }`; username 3–32 letters, numbers or `_`, password at least 8 characters; returns a JWT
  - `/auth/login` (public) — `{ login, password }`, where `login` is the username or email; returns a JWT
  - `/auth/refresh`, `/auth/me` (GET/PATCH: profile, preferences such as theme), `/auth/change-password` (Bearer JWT)
- Tracker (Bearer JWT required; data scoped to current user)
  - `/config/tracker` — categories, payment methods, the user's active banks, bank catalog
  - `/banks` — list (active + inactive), add, `PATCH /banks/{bank}` (balance, opening month, active); `/banks/setup` returns the catalog, profile banks and banks found on existing transactions but not yet added
  - `/categories` — list, add, rename (`PATCH`), delete; `PUT /categories/limits` saves many budgets and the dashboard picks (max 8) in one all-or-nothing write
  - `/transactions` — create, `PATCH`/`DELETE /transactions/{id}`, `GET /transactions/search`, `GET /transactions/export` (CSV)
  - `POST /transactions/import/preview` — reads an Excel, CSV or PDF statement (optional file password) into rows for review, with suggested categories and the balance match counts; saves nothing. `POST /transactions/import/reviewed` saves the rows the user kept
  - `/dashboard/overview` — optional `banks=` filter; returns `active_banks`, per-category `prev_spend`/`txn_count`, per-bank `freshness`, the month's 5 `biggest` spends (non-spend categories left out) and `investments` (Investments debits grouped by merchant, last month's total, and for the current month the regular ones not seen yet)
  - `/dashboard/insight?month=YYYY-MM&banks=…` — up to 5 rule-based insight cards for the month and bank filter, or null when the month has no transactions. Each card has a kind, a sentence, a basis line and the ledger filters that bring back the rows it counted. Comparisons use the same days of the previous month and stop at the earliest date every active bank has data for. With Ask Parsel on, each card also carries one suggested Chat question. Worked out on every request; separate from the overview
  - `PUT /categories/{name}/limit` — one monthly category limit, stored in `users.preferences.category_limits` (no table)
- Every route except register and login needs `Authorization: Bearer <token>`, and each user only sees and changes their own data.
- Chat (Bearer JWT required; threads and SQL scoped to current user)
  - `/chat/invoke`, `/chat/resume` — 403 while the account has Ask Parsel off
  - `/chat/exit`
  - `GET`/`PUT /chat/settings` — `{enabled, model}` in `users.preferences.ai`, off by default. Turning on picks `qwen3.5:4b` if installed, else the first installed model; a model must be installed in Ollama
  - `GET /chat/models` — `{ollama: {running, models: [{name, size}]}}`, chat models only
  - If the LLM or a tool fails partway through a turn (e.g. Ollama not running, or a model without tool support), the call returns 200 with a reply that says what went wrong as the assistant message, and the thread can still be resumed
