#!/usr/bin/env python3
"""Standalone entrypoint for the DailyNotes Electron desktop backend.

Initializes the local data directory, runs pending Alembic database migrations,
and launches the Quart ASGI app via Uvicorn on localhost.
"""

import argparse
import logging
import os
import sys

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("desktop_server")


def _resource_root() -> str:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return sys._MEIPASS
    return os.path.abspath(os.path.dirname(__file__))


def _ensure_data_dirs() -> None:
    data_dir = os.environ.get("DATA_DIR")
    if data_dir:
        os.makedirs(data_dir, exist_ok=True)
        os.makedirs(os.path.join(data_dir, "uploads"), exist_ok=True)


def _run_migrations() -> None:
    from alembic import command
    from alembic.config import Config as AlembicConfig

    root = _resource_root()
    migrations_dir = os.path.join(root, "migrations")
    alembic_ini = os.path.join(migrations_dir, "alembic.ini")

    if not os.path.isfile(alembic_ini):
        logger.warning(
            "Alembic config not found at %s; skipping migrations", alembic_ini
        )
        return

    logger.info("Running database migrations from %s", migrations_dir)
    alembic_cfg = AlembicConfig(alembic_ini)
    alembic_cfg.set_main_option("script_location", migrations_dir)
    command.upgrade(alembic_cfg, "head")
    logger.info("Database migrations complete")


def main() -> None:
    parser = argparse.ArgumentParser(description="DailyNotes Desktop Backend")
    parser.add_argument("--host", default="127.0.0.1", help="Bind host")
    parser.add_argument("--port", type=int, default=8000, help="Bind port")
    args = parser.parse_args()

    _ensure_data_dirs()

    # Import app after environment variables and data directories are prepared
    from app import app
    import uvicorn

    _run_migrations()

    logger.info(
        "Starting DailyNotes desktop backend on http://%s:%d", args.host, args.port
    )
    uvicorn.run(
        app,
        host=args.host,
        port=args.port,
        log_level="info",
        access_log=False,
    )


if __name__ == "__main__":
    main()
