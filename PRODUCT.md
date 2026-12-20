# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Individuals in India tracking their own personal spending and cash flow in INR — often reviewing what they spent, finding past transactions, and asking questions about their history without leaving the app.

## Product Purpose

Parsel is a local-first, INR-focused personal finance tracker that runs on the user's own computer, with all data in one SQLite file. Users set up their banks, import bank statements (Excel, CSV or PDF, from any bank), log and search transactions, set monthly category budgets, watch a spending dashboard, export CSV, and ask natural-language questions over their own transaction data through Ask Parsel. Success means a trustworthy personal ledger they can operate quickly and query in plain language.

## Positioning

INR-first personal ledger that stays on the user's machine, with conversational Q&A over the user’s own transactions (read-only SQL via the chat assistant) — not a cloud service, a multi-currency wealth platform or a bank aggregator. Banks are labels on transactions (statement file import), not linked accounts or live balances.

## Operating Context

- Guided five-step setup for new accounts: banks and opening balances, first import, categories, budgets, Ask Parsel (optional)
- Overview dashboard: bank balance, inflow, spending, left over, projected spend, spend charts, budget cards, biggest spends, investments by where they went, data freshness with per-bank import links, rule-based insights carousel; month and bank filters
- Searchable ledger to filter, sort, create, edit, delete, and export transactions (including by bank)
- Bulk import of bank statements (Excel, CSV and PDF from any bank, checked against the running balance), with review before save
- Ask Parsel chat for read-only questions over transaction data (including bank-scoped totals)
- Settings for profile, theme, password, Ask Parsel, banks, categories and budgets
- Local accounts (register/login) with JWT-scoped per-user data

## Capabilities and Constraints

- All amounts are stored and displayed in Indian Rupees (₹)
- Each transaction carries a `bank` label from the user's profile banks (catalog SBI, Kotak, Slice, HDFC, ICICI, Axis, IDFC FIRST, or a custom name); new creates/imports require an active one. Statement import works for any bank, catalog or custom
- Up to 10 custom categories; monthly budgets on spending categories; up to 4 dashboard budget picks
- Multi-user: transactions and chat threads are scoped to the authenticated user
- Chat assistant is read-only over transaction data (no write tools for money movement)
- Stack: React (Vite) frontend, FastAPI backend, SQLite (one local file); started with per-OS setup/start scripts
- No outbound calls: Ask Parsel (chat) runs on a local Ollama model, off by default and turned on per account. Dashboard insights are fixed rules, not AI
- Dev UI typically at `http://127.0.0.1:5173`; API at `http://127.0.0.1:8000`

## Brand Commitments

- Product name: **Parsel**
- Currency presentation: Indian Rupee (₹)

## Evidence on Hand

- Product and setup docs: `README.md`, `ARCHITECTURE.md`
- UI sources under `frontend/src/` (Landing, Auth, Setup, Overview, Search/ledger, Add/import, Chat, Settings)
- No customer testimonials, press, or third-party case studies in-repo — do not fabricate them

## Product Principles

1. Trust the ledger — numbers and history must feel accurate and inspectable.
2. Operate in INR without friction — currency is a given, not a setting.
3. Make finding and logging transactions fast — search and entry are core jobs.
4. Answer questions from the user’s own data — chat is grounded, not speculative advice.
5. Keep personal data scoped — every view and query belongs to the signed-in user.
