"""Wait until the frontend answers on its port, then open it in the default browser.

`open_browser.py --wait backend|ollama [seconds]` only waits for that port, exiting 0 when it
answers and 1 when it doesn't; the start and setup scripts use it to order startup.
"""

import socket
import sys
import time
import webbrowser

HOST = "localhost"
PORTS = {"frontend": 5173, "backend": 8000, "ollama": 11434}
URL = f"http://{HOST}:{PORTS['frontend']}"
_WAIT_SECONDS = 120
_RETRY_SECONDS = 1


def wait_for_port(host: str, port: int, seconds: float) -> bool:
    deadline = time.monotonic() + seconds
    while True:
        try:
            socket.create_connection((host, port), timeout=_RETRY_SECONDS).close()
            return True
        except OSError:
            if time.monotonic() >= deadline:
                return False
            time.sleep(_RETRY_SECONDS)


def main() -> int:
    if len(sys.argv) >= 3 and sys.argv[1] == "--wait" and sys.argv[2] in PORTS:
        seconds = float(sys.argv[3]) if len(sys.argv) > 3 else _WAIT_SECONDS
        return 0 if wait_for_port(HOST, PORTS[sys.argv[2]], seconds) else 1
    if wait_for_port(HOST, PORTS["frontend"], _WAIT_SECONDS):
        webbrowser.open(URL)
    else:
        print(f"Parsel did not come up within {_WAIT_SECONDS}s; open {URL} yourself once it is ready.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
