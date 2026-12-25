"""Forgot-password reset, run on this computer: python -m auth.reset_password (from backend/)."""

from __future__ import annotations

import asyncio
import sys
from getpass import getpass

from dotenv import load_dotenv

from auth.schemas import validate_password_strength
from auth.service import AccountInactiveError, AccountNotFoundError, reset_password
from common.database import get_database_path


def _ask_new_password() -> str:
    while True:
        password = getpass("New password (hidden as you type): ")
        try:
            validate_password_strength(password)
        except ValueError as exc:
            print(exc)
            continue
        if getpass("Type it again: ") == password:
            return password
        print("Passwords do not match.")


def main() -> int:
    load_dotenv()
    db_path = get_database_path()
    if not db_path.is_file():
        print(f"No Parsel database at {db_path}. Start Parsel and create an account first.")
        return 1
    try:
        login = input("Username or email: ")
        user = asyncio.run(reset_password(login, _ask_new_password()))
    except (KeyboardInterrupt, EOFError):
        print("\nCancelled. Nothing changed.")
        return 1
    except (AccountNotFoundError, AccountInactiveError) as exc:
        print(f"{exc} Nothing changed.")
        return 1
    print(f"Password updated for {user.username}. Sign in with the new one; your data is unchanged.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
