#!/usr/bin/env bash
# Starts Parsel (double-click opens Terminal): Ollama (if installed) and the backend in
# the background, frontend in this window, then opens the browser. Press Ctrl+C (or
# close the window) to stop them all.

cd "$(dirname "$0")/../.." || exit 1

if [ ! -x venv/bin/python ] || [ ! -d frontend/node_modules ] || [ ! -f backend/.env ]; then
  echo "Parsel is not set up yet. Run setup first (run-parsel/<your OS>/setup)."
  exit 1
fi

echo "============================================"
echo "  Parsel is starting. Your browser opens at"
echo "  http://localhost:5173 once it is ready."
echo
echo "  Keep this window open while you use Parsel."
echo "  Press Ctrl+C or close it to stop Parsel."
echo "============================================"
echo

# Background jobs ignore Ctrl+C in scripts, so stop them on the way out.
OLLAMA_PID=""
BACKEND_PID=""
BROWSER_PID=""
trap 'kill $OLLAMA_PID $BACKEND_PID $BROWSER_PID 2>/dev/null' EXIT
trap 'exit 130' INT TERM HUP

if ! command -v ollama >/dev/null 2>&1; then
  echo "Ollama ... not installed. Ask Parsel stays off until you run setup and answer Y."
elif venv/bin/python run-parsel/open_browser.py --wait ollama 1; then
  echo "Ollama ... already running"
else
  ollama serve >/dev/null 2>&1 &
  OLLAMA_PID=$!
  if venv/bin/python run-parsel/open_browser.py --wait ollama 15; then
    echo "Ollama ... started"
  else
    echo "Ollama ... didn't start; Ask Parsel won't work this time"
  fi
fi

(cd backend && exec ../venv/bin/python -m uvicorn main:app) &
BACKEND_PID=$!
if ! venv/bin/python run-parsel/open_browser.py --wait backend 60; then
  echo "Backend didn't start; see the messages above."
  read -r -p "Press Enter to close. "
  exit 1
fi
venv/bin/python run-parsel/open_browser.py &
BROWSER_PID=$!

# --strictPort: fail instead of silently moving to another port, so the link above stays right.
(cd frontend && npm run dev -- --strictPort)
