# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller spec for bundling the DailyNotes Quart backend + Vue frontend."""

import os
from PyInstaller.utils.hooks import collect_submodules, collect_data_files

project_root = os.path.abspath(SPECPATH)

datas = [
    (os.path.join(project_root, "migrations"), "migrations"),
    (os.path.join(project_root, "dist"), "dist"),
]

# Include package metadata/data needed at runtime (e.g. argon2, certifi)
datas += collect_data_files("certifi")

hiddenimports = [
    "app",
    "app.models",
    "app.model_types",
    "app.routes",
    "app.auth_tokens",
    "app.email_service",
    "config",
    "aiosqlite",
    "sqlite3",
    "sqlalchemy.dialects.sqlite",
    "sqlalchemy.dialects.sqlite.pysqlite",
    "sqlalchemy.dialects.sqlite.aiosqlite",
    "sqlalchemy.sql.default_comparator",
    "alembic",
    "alembic.config",
    "alembic.command",
    "alembic.runtime.migration",
    "alembic.script",
    "uvicorn.logging",
    "uvicorn.loops",
    "uvicorn.loops.auto",
    "uvicorn.loops.asyncio",
    "uvicorn.protocols",
    "uvicorn.protocols.http",
    "uvicorn.protocols.http.auto",
    "uvicorn.protocols.http.h11_impl",
    "uvicorn.protocols.http.httptools_impl",
    "uvicorn.protocols.websockets",
    "uvicorn.protocols.websockets.auto",
    "uvicorn.lifespan",
    "uvicorn.lifespan.on",
    "uvicorn.lifespan.off",
    "quart",
    "quart_cors",
    "hypercorn",
    "argon2",
    "argon2._ffi",
    "_cffi_backend",
    "Crypto.Cipher.AES",
    "Crypto.Random",
    "frontmatter",
    "yaml",
    "dateutil.rrule",
    "dateutil.tz",
    "aiosmtplib",
    "httpx",
    "httpcore",
    "h11",
    "anyio._backends._asyncio",
]
hiddenimports += collect_submodules("app")
hiddenimports += collect_submodules("uvicorn")
hiddenimports += collect_submodules("quart")

a = Analysis(
    [os.path.join(project_root, "desktop_server.py")],
    pathex=[project_root],
    binaries=[],
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[
        "psycopg2",
        "asyncpg",
        "pymysql",
        "aiomysql",
        "tkinter",
        "matplotlib",
        "pytest",
        "black",
    ],
    noarchive=False,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="dailynotes-server",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name="dailynotes-server",
)
