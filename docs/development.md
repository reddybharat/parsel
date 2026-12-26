# Development

The manual setup, for working on Parsel itself. To just use Parsel, follow [Get started](../README.md#get-started) instead. Commands are for Windows `cmd`, run from the repo root unless noted.

## Prerequisites

- **Python** 3.11+ (3.12 recommended), whose built-in SQLite is 3.35+ (every python.org build is)
- **Node.js** 18+ and npm
- **[Ollama](https://ollama.com)** with a chat model that supports tools (`ollama pull qwen3.5:4b`), only for Ask Parsel (Chat)

## Install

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

[`frontend/.npmrc`](../frontend/.npmrc) sets `legacy-peer-deps=true`, because `@shadcn/react` declares React 19 peers while the app is on React 18.

There is no database step: the API creates `data\parsel.db` and applies [`migrations/`](../migrations/) on startup.

## Run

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

## Configuration

`backend/.env` is loaded when the API starts. [`backend/.env.example`](../backend/.env.example) lists every variable.

| Variable | Required | Purpose |
|---|---|---|
| `JWT_SECRET` | Yes | Signs access tokens. Use a long random string |
| `OLLAMA_HOST` | No | Ollama server for Ask Parsel (default `http://localhost:11434`) |
| `DATABASE_PATH` | No | Absolute path of the SQLite file (default `<repo>/data/parsel.db`) |
| `JWT_EXPIRE_MINUTES` | No | Access token lifetime (default `10`; active sessions refresh themselves) |
| `ENV` | No | `production` turns off `/docs`, `/redoc` and `/openapi.json` |
| `CORS_ORIGINS` | No | Comma-separated frontend origins (default `http://localhost:5173` and `http://127.0.0.1:5173`) |
| `LOG_LEVEL` | No | Python log level (default `INFO`) |

If `DATABASE_URL` still points at PostgreSQL from an old install, the API refuses to start and says how to [move your data](../migrations/README.md#moving-from-postgres).

## Tests

```cmd
venv\Scripts\activate.bat
cd backend
python -m pytest -q
```

Use `python -m pytest`, not bare `pytest`: it puts `backend` on the import path. Tests run against a throwaway SQLite file created for each run, with every migration applied from scratch, and never touch `data/parsel.db`. Some route tests mock the services and the LLM; the database, import, category, dashboard and chat-sandbox tests use the real test database.

Real bank statements hold personal data, so `.gitignore` keeps `backend/tests/fixtures/statements/` and `backend/tests/test_statement_fixtures.py` out of git. Put local tests against your own statements there.

## Build

Parsel is meant to run with the start scripts. To check the frontend compiles (`tsc -b` plus a Vite build into `frontend/dist`):

```cmd
cd frontend
npm run build
```

If you serve `frontend/dist` yourself, proxy `/api` to the backend the way Vite does in development, or set `VITE_API_BASE_URL` at build time.

## What the scripts do

Everything is in [`run-parsel/`](../run-parsel/): one folder per OS with a `setup`, a `start` and a `reset-password` script, plus two Python helpers they share.

| Script | What it does |
|---|---|
| `windows/setup.bat`, `macos/setup.command`, `linux/setup.sh` | Install and update in one, safe to re-run. `[0/6]` pulls the latest `release` code if this is a Git copy, then restarts itself; `[1/6]`–`[2/6]` find or install Python 3.11+ and Node.js 18+; `[3/6]` creates `venv` and installs backend packages; `[4/6]` runs `npm install`; `[5/6]` runs `configure.py`; `[6/6]` offers to install Ollama and download `qwen3.5:4b` (a failure here never fails setup) |
| `windows/start.bat`, `macos/start.command`, `linux/start.sh` | Starts Ollama (if installed) and the backend (port 8000) in the background and the frontend (port 5173) in the window, then opens your browser. Closing the window stops both. Tells you to run setup first if it hasn't been run |
| `windows/reset-password.bat`, `macos/reset-password.command`, `linux/reset-password.sh` | Forgot-password reset: runs `python -m auth.reset_password` from `backend/`, which asks for a username or email and a new password, then signs out every existing session. There is no HTTP endpoint for it |
| `configure.py` | Writes `backend/.env` with a random `JWT_SECRET`, only if the file doesn't exist yet, then creates or upgrades the database (backing it up first) |
| `open_browser.py` | Waits until port 5173 answers, then opens [http://localhost:5173](http://localhost:5173) |
