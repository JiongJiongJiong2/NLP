"""Entry point so the app can be started with ``python3 -m lost_and_found``."""

from .cli import main

if __name__ == "__main__":
    raise SystemExit(main())
