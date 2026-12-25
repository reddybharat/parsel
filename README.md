<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.png">
  <img src="docs/assets/banner-light.png" width="100%" alt="Parsel: personal finance for India, on your own computer. Any bank statement, checked row by row, with local AI.">
</picture>

<p align="center">
  <a href="#get-started"><strong>Get started</strong></a> ·
  <a href="#features">Features</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#faq">FAQ</a> ·
  <a href="#documentation">Docs</a>
</p>

<p align="center">
  <img alt="Runs on Windows, macOS and Linux" src="https://img.shields.io/badge/runs_on-Windows_%7C_macOS_%7C_Linux-0a0a0a?style=flat-square">
  <img alt="Python 3.11+" src="https://img.shields.io/badge/python-3.11+-00728a?style=flat-square&logo=python&logoColor=white">
  <img alt="React 18" src="https://img.shields.io/badge/react-18-00728a?style=flat-square&logo=react&logoColor=white">
  <img alt="Storage: SQLite" src="https://img.shields.io/badge/storage-SQLite-00728a?style=flat-square&logo=sqlite&logoColor=white">
  <img alt="AI: local Ollama, optional" src="https://img.shields.io/badge/AI-Ollama%2C_local%2C_optional-00728a?style=flat-square&logo=ollama&logoColor=white">
</p>

Import the statement your bank already emails you, check every row before it's saved, and see where the month went. Set budgets, search years of transactions, and ask questions in plain English. There's no bank login, no cloud account and no database server. Everything lives in one SQLite file on your disk.

## Why Parsel

| Works with any bank | Your data stays home | Answers from your own ledger |
|---|---|---|
| Excel, CSV and PDF statements are read from their column headers and layout, not from a per-bank template. Every row is checked against the statement's running balance before you save. | One file, `data/parsel.db`, on your machine. Ask Parsel is optional, off until you turn it on, and runs on your computer with Ollama. | Ask "how much did I spend on dining in Kotak last month?" and Ask Parsel queries your transactions in a read-only sandbox that can only see your rows. |

## Features

| | |
|---|---|
| **Guided setup** | Five short steps for a new account: banks and opening balances, a first statement, categories, budgets, and Ask Parsel if you want it. Budgets can be suggested from your take-home income, worked out in the browser and never saved. |
| **Dashboard** | Bank balance, inflow, spending, investments, money left over and projected spend for the month. Daily or monthly spend charts, budget cards for up to 4 categories, how fresh each bank's data is, and a carousel of insights for the month. |
| **Statement import** | Excel (`.xlsx`, password-protected too), CSV and PDF from any bank. Rows land in a review table with categories pre-filled from your own history. Nothing is saved until you import. |
| **Ledger** | Search, filter, sort, add, edit and delete transactions. Export what you filtered to CSV. |
| **Banks and categories** | SBI, Kotak, HDFC, Slice, ICICI, Axis, IDFC FIRST, or any bank name you type. System categories plus up to 10 of your own, each with an optional monthly budget. |
| **Ask Parsel** | Plain-English questions about your spending, answered with tables from your own data. Pick any chat model you've installed in Ollama from the Chat header. |
| **Everywhere else** | Light and dark theme saved to your account, and layouts that work on a phone. |

Amounts are Indian Rupees (₹) throughout. A bank is a label on each transaction, not a linked account: Parsel never connects to your bank.

## Screenshots

<table>
  <tr>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/chat-dark.png"><img src="docs/screenshots/chat.png" alt="Ask Parsel on the local qwen3.5:4b model answering “How much did I spend on Dining and Grocery each month from August to November 2026?” with a month-by-month table"></picture></td>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/import-review-dark.png"><img src="docs/screenshots/import-review.png" alt="Import review table: seven rows from an HDFC CSV with editable date, category, description, debit, credit and method, all ready to import"></picture></td>
  </tr>
  <tr>
    <td><strong>Ask Parsel</strong> answers from your own ledger</td>
    <td><strong>Import review</strong>: nothing is saved until you import</td>
  </tr>
  <tr>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ledger-dark.png"><img src="docs/screenshots/ledger.png" alt="Ledger for November with search, date, category, method, bank and type filters, export, and a paginated transaction table"></picture></td>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/setup-budgets-dark.png"><img src="docs/screenshots/setup-budgets.png" alt="Setup step 4 of 5: budgets suggested from a ₹95,000 take-home income, with dashboard checkboxes for each category"></picture></td>
  </tr>
  <tr>
    <td><strong>Ledger</strong>: search, filter, edit, export</td>
    <td><strong>Guided setup</strong>: budgets suggested from your income</td>
  </tr>
</table>

<sub>All screenshots use demo data.</sub>

## Get started

No coding needed. You need an internet connection and about 10 minutes.

**1. Download Parsel.** With [Git](https://git-scm.com/downloads) (updating is then one step; on a Mac it's offered the first time you type `git`):

```cmd
git clone -b release https://github.com/reddybharat/parsel.git
```

Or on GitHub, switch to the `release` branch, download the zip, and unzip it somewhere easy to find, like Documents.

**2. Run setup once, then start Parsel.**

| | Setup (once, and to update) | Start |
|---|---|---|
| **Windows** | Double-click `run-parsel\windows\setup.bat` | Double-click `run-parsel\windows\start.bat` |
| **Mac** | Double-click `run-parsel/macos/setup.command`. If macOS says it can't be opened, right-click it, choose **Open**, then **Open** again | Double-click `run-parsel/macos/start.command` |
| **Linux** (Ubuntu 24.04+, Debian 12+) | `bash run-parsel/linux/setup.sh` | `bash run-parsel/linux/start.sh` |

Setup prints each step (`[1/6] Python 3.11+ ... found 3.12.4`) and, if one fails, tells you what to do. It installs Python and Node.js if they're missing: winget on Windows, Homebrew on a Mac, apt on Linux. Its last step asks whether to set up Ask Parsel: answer `y` to install [Ollama](https://ollama.com) and download the `qwen3.5:4b` model (about 4 GB). Everything else works without it, and you can run setup again to add it later.

**3. Open [http://localhost:5173](http://localhost:5173).** Start opens it for you once Parsel is ready. Create an account (it exists only on your computer) and the guided setup takes over. Keep the window open while you use Parsel; close it, or press Ctrl+C, to stop.

### Updating

Run setup again. It downloads the latest `release` code, updates packages, and backs up your database before upgrading it. Your settings and data are kept.

**If you used the zip:** download and unzip the new zip, copy the `data` folder and `backend/.env` from your old Parsel folder into the new one, run setup in the new folder, and only then delete the old folder.

**Coming from a version that used Groq?** Run setup again: Ask Parsel now runs on Ollama, starts off for every account, and ignores a `GROQ_API_KEY` left in `backend/.env`.

> [!WARNING]
> Your transactions live in the `data/` folder. Deleting it without copying it first deletes your data.

## Privacy

Your data stays in `data/parsel.db` on your machine, and nothing is sent out. Ask Parsel is off by default and set per account. When an account turns it on, Chat runs on a model in Ollama on this computer. Dashboard insights never use AI.

The database file is not encrypted, so treat it like any other private document.

## FAQ

<details>
<summary><strong>Does Parsel connect to my bank?</strong></summary>

No. You import the statement files your bank already gives you. A bank in Parsel is a label on each transaction.
</details>

<details>
<summary><strong>Do I need Ask Parsel?</strong></summary>

No. Everything except Chat works without it, including the dashboard insights. Each account turns it on in Settings.
</details>

<details>
<summary><strong>Which model should I use?</strong></summary>

Setup offers `qwen3.5:4b` (about 4 GB). Any Ollama chat model that supports tool calling works: install it with `ollama pull <model>` and pick it in the Chat header. Very small models often can't write the queries Ask Parsel needs.
</details>

<details>
<summary><strong>My PDF or Excel statement won't import.</strong></summary>

A PDF must contain text; a scanned image of a statement can't be read. Old `.xls` files aren't supported: open them in Excel and save as `.xlsx`. See [Importing statements](docs/importing-statements.md).
</details>

<details>
<summary><strong>Can more than one person use the same install?</strong></summary>

Yes. Each account sees only its own transactions, budgets and chats.
</details>

<details>
<summary><strong>I forgot my password.</strong></summary>

Run the reset script on the computer Parsel is on: double-click `run-parsel\windows\reset-password.bat` (Windows) or `run-parsel/macos/reset-password.command` (Mac), or run `bash run-parsel/linux/reset-password.sh`. It asks for your username or email and a new password. Your data is kept, and every open session is signed out.
</details>

<details>
<summary><strong>How do I back up my data?</strong></summary>

Copy `data/parsel.db`. Setup also keeps a backup before every database upgrade. See [Backups](migrations/README.md#backups); coming from the old PostgreSQL version, see [Moving from Postgres](migrations/README.md#moving-from-postgres).
</details>

## Documentation

| Guide | What's in it |
|---|---|
| [Importing statements](docs/importing-statements.md) | Formats, how a statement is read and checked, how categories fill themselves in |
| [Development](docs/development.md) | Manual setup, configuration, tests, build, and what the setup and start scripts do |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Code layout, routes, API, database access, the chat sandbox |
| [DESIGN.md](DESIGN.md) | Design system |
| [migrations/README.md](migrations/README.md) | Schema, backups, restores, moving from Postgres |

**Under the hood:** React 18 and Vite, FastAPI, one SQLite file, and a LangGraph agent on a local Ollama model.

- **Sandboxed text-to-SQL.** The chat agent reads through a separate read-only connection that can only see the signed-in user's transactions; [`test_chat_agent_role.py`](backend/tests/test_chat_agent_role.py) tries to break out.
- **One statement engine for every bank.** No per-bank parsers: header synonyms for Excel and CSV, line layout for PDF, and the running balance as the check for all three.
- **Insights from fixed rules.** Each dashboard insight is a fixed rule over SQL facts, and shows only when it clears a minimum. A month still in progress is compared with the same days of the previous month, a bank with missing statements holds comparisons back, and every card links to exactly the ledger rows it counted.
- **Self-upgrading database.** Pending migrations run in order on startup, after the file is backed up.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagrams/architecture-dark.svg">
  <img src="docs/diagrams/architecture.svg" alt="Parsel architecture: the browser loads the React app, which calls the FastAPI tracker and the Ask Parsel agent; both use one local SQLite file, and Ask Parsel calls a local Ollama model only when it is on.">
</picture>
