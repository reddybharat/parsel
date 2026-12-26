#!/usr/bin/env bash
# Forgot your Parsel password? Sets a new one for an account on this computer.

cd "$(dirname "$0")/../.." || exit 1

if [ ! -x venv/bin/python ] || [ ! -f backend/.env ]; then
  echo "Parsel is not set up yet. Run setup first (run-parsel/<your OS>/setup)."
  exit 1
fi

echo "============================================"
echo "  Reset your Parsel password"
echo "  Your transactions and settings are kept."
echo "============================================"
echo
cd backend && exec ../venv/bin/python -m auth.reset_password
