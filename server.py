"""Mana Ledger's optional Flask and SQLite backend."""

from contextlib import closing

import hmac
import json
import os
import re
import secrets
import sqlite3
import time
from pathlib import Path

from flask import Flask, abort, g, jsonify, redirect, render_template, request, send_from_directory, session, url_for
from werkzeug.security import check_password_hash, generate_password_hash

ROOT = Path(__file__).resolve().parent
EMAIL = re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]+", re.ASCII)
USERNAME = re.compile(r"[a-z0-9][a-z0-9_.-]{2,31}")
RARITIES = ("common", "uncommon", "rare", "mythic")
ASSETS = {"app.js", "account-sync.js", "account-config.js", "supabase-account.js", "account-auth.js", "arena-sources.js", "card-types.js", "decks.js", "hero.webp", "model.js", "style.css"}
SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    email TEXT
);
CREATE TABLE IF NOT EXISTS progress (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL,
    snapshot TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS server_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS auth_attempts (
    address TEXT NOT NULL,
    bucket INTEGER NOT NULL,
    attempts INTEGER NOT NULL,
    PRIMARY KEY (address, bucket)
);
"""


def valid_int(value, maximum):
    return type(value) is int and 0 <= value <= maximum


def valid_email(value):
    return len(value) <= 254 and value.isascii() and EMAIL.fullmatch(value) is not None


def valid_progress(data):
    if not isinstance(data, dict) or not valid_int(data.get("phase"), 4):
        return False
    decks = data.get("decks")
    if not isinstance(decks, list):
        return False
    history = data.get("walletHistory", [])
    if not isinstance(history, list) or len(history) > 1000 or any(
        not isinstance(entry, dict) or entry.get("rarity") not in RARITIES
        or not valid_int(entry.get("before"), 9999) or not valid_int(entry.get("after"), 9999)
        or not isinstance(entry.get("at"), str) or len(entry["at"]) > 40
        for entry in history
    ):
        return False
    # A deck exported by the app has exactly one list, plus a unique ID and title.
    ids = {"avengers"}
    for deck in decks:
        if not isinstance(deck, dict):
            return False
        key, name, lists = (deck.get(field) for field in ("id", "name", "lists"))
        if (not isinstance(key, str) or not 1 <= len(key) <= 90 or key in ids
                or not isinstance(name, str) or not 1 <= len(name) <= 90
                or not isinstance(lists, list) or len(lists) != 1
                or not isinstance(lists[0], str) or not 1 <= len(lists[0]) <= 40000):
            return False
        ids.add(key)

    collection, rarities, wallet, settings, panels = (
        data.get(field) for field in ("collection", "rarities", "wallet", "settings", "panels")
    )
    numeric = ("goalCount", "gold", "daily", "free", "cost", "uncommonTrack", "rareTrack", "rareCycle", "goldenTrack")
    return (
        isinstance(data.get("deck"), str) and data["deck"] in ids
        and isinstance(collection, dict) and all(
            value is None or valid_int(value, 1_000_000) for value in collection.values()
        )
        and isinstance(rarities, dict) and all(value in (*RARITIES, "unknown") for value in rarities.values())
        and isinstance(wallet, dict) and all(valid_int(wallet.get(key), 9999) for key in RARITIES)
        and isinstance(settings, dict) and all(valid_int(settings.get(key), 99_999_999) for key in numeric)
        and settings.get("mode") in ("deck", "goal") and settings.get("goalRarity") in RARITIES
        and type(settings.get("eligible")) is bool
        and isinstance(panels, dict) and all(type(value) is bool for value in panels.values())
    )


def create_app(database=None, secure_cookie=True):
    app = Flask(__name__, static_folder=None)
    db_path = Path(database or os.environ.get("MANA_LEDGER_DB", ROOT / "instance" / "mana-ledger.sqlite3"))
    db_path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    db_path.touch(mode=0o600, exist_ok=True)
    # Keep the signing key stable across restarts and processes using this database.
    with closing(sqlite3.connect(db_path)) as connection, connection:
        connection.executescript(SCHEMA)
        # Upgrade existing username accounts without changing IDs or saved progress.
        if "email" not in {row[1] for row in connection.execute("PRAGMA table_info(users)")}:
            connection.execute("ALTER TABLE users ADD COLUMN email TEXT")
        connection.execute("CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(email COLLATE NOCASE)")
        connection.execute(
            "INSERT OR IGNORE INTO server_settings VALUES ('session_secret', ?)", (secrets.token_hex(32),)
        )
        key = connection.execute("SELECT value FROM server_settings WHERE key = 'session_secret'").fetchone()[0]
    app.config.update(
        SECRET_KEY=key, MAX_CONTENT_LENGTH=2 * 1024 * 1024,
        SESSION_COOKIE_SECURE=secure_cookie, SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax", PERMANENT_SESSION_LIFETIME=60 * 60 * 24 * 14,
    )
    dummy_hash = generate_password_hash(secrets.token_urlsafe(32))

    def database_connection():
        if "db" not in g:
            g.db = sqlite3.connect(db_path, timeout=10)
            g.db.row_factory = sqlite3.Row
            g.db.execute("PRAGMA foreign_keys = ON")
        return g.db

    @app.teardown_appcontext
    def close_connection(_error):
        connection = g.pop("db", None)
        if connection is not None:
            connection.close()

    def current_user():
        return database_connection().execute(
            "SELECT id, username, email FROM users WHERE id = ?", (session.get("user_id"),)
        ).fetchone()

    def csrf_token():
        if "csrf" not in session:
            session["csrf"] = secrets.token_urlsafe(32)
        return session["csrf"]

    def protect_form():
        expected = session.get("csrf")
        supplied = request.form.get("csrf", "")
        if not expected or not supplied.isascii() or not hmac.compare_digest(expected, supplied):
            abort(403)

    def allowed_attempt():
        bucket = int(time.time()) // 900
        address = request.remote_addr or "unknown"
        db = database_connection()
        with db:
            db.execute("DELETE FROM auth_attempts WHERE bucket < ?", (bucket - 1,))
            row = db.execute(
                """INSERT INTO auth_attempts VALUES (?, ?, 1)
                   ON CONFLICT(address, bucket) DO UPDATE SET attempts = attempts + 1
                   RETURNING attempts""", (address, bucket)
            ).fetchone()
        return row["attempts"] <= 15

    @app.after_request
    def cache_and_type(response):
        response.headers["X-Content-Type-Options"] = "nosniff"
        if request.path.startswith(("/account", "/api/")):
            response.headers["Cache-Control"] = "private, no-store"
        return response

    @app.get("/")
    def index():
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        return html.replace("<head>", '<head><meta name="mana-ledger-backend" content="python">', 1)

    @app.get("/<asset>")
    def assets(asset):
        if asset not in ASSETS:
            abort(404)
        return send_from_directory(ROOT, asset)

    @app.route("/account", methods=["GET", "POST"])
    def account():
        user = current_user()
        mode = "register" if request.args.get("mode") == "register" else "login"
        error = None
        if request.method == "POST":
            protect_form()
            if not allowed_attempt():
                return render_template("account.html", user=user, mode=mode, csrf=csrf_token(),
                                       error="Too many attempts. Try again in a few minutes."), 429
            email = request.form.get("email", "").strip().lower()
            username = email or request.form.get("username", "").strip().lower()
            password = request.form.get("password", "")
            if user:
                row = database_connection().execute("SELECT password_hash FROM users WHERE id = ?", (user["id"],)).fetchone()
                if not valid_email(email) or not 1 <= len(password) <= 256 or not check_password_hash(row["password_hash"], password):
                    error = "Enter a valid email and your current password."
                else:
                    db = database_connection()
                    try:
                        with db:
                            db.execute("UPDATE users SET email = ? WHERE id = ?", (email, user["id"]))
                        return redirect(url_for("account"))
                    except sqlite3.IntegrityError:
                        error = "That email is already in use."
                return render_template("account.html", user=user, mode=mode, csrf=csrf_token(), error=error)
            if len(password) > 256 or not password or not (valid_email(username) or USERNAME.fullmatch(username)):
                error = "Use a valid email and password."
            elif mode == "register" and not valid_email(email):
                error = "Enter a valid email address."
            elif mode == "register":
                if len(password) < 12:
                    error = "Use a password with at least 12 characters."
                else:
                    db = database_connection()
                    password_hash = generate_password_hash(password)
                    try:
                        with db:
                            user_id = db.execute("INSERT INTO users (username, password_hash, email) VALUES (?, ?, ?)",
                                                 (email, password_hash, email)).lastrowid
                    except sqlite3.IntegrityError:
                        error = "That email is already in use. Sign in instead."
            else:
                row = database_connection().execute("SELECT id, password_hash FROM users WHERE email = ? COLLATE NOCASE OR username = ?",
                                                     (username, username)).fetchone()
                if not check_password_hash(row["password_hash"] if row else dummy_hash, password) or not row:
                    error = "Email or password is incorrect."
                else:
                    user_id = row["id"]
            if not error:
                session.clear()
                session["user_id"] = user_id
                session.permanent = True
                return redirect(url_for("index"))
        return render_template("account.html", user=user, mode=mode, csrf=csrf_token(), error=error)

    @app.post("/account/sign-out")
    def sign_out():
        protect_form()
        session.clear()
        return redirect(url_for("index"))

    def saved_progress(user_id):
        row = database_connection().execute(
            "SELECT revision, snapshot FROM progress WHERE user_id = ?", (user_id,)
        ).fetchone()
        return {"revision": row["revision"], "progress": json.loads(row["snapshot"])} if row else {
            "revision": 0, "progress": None
        }

    @app.route("/api/account", methods=["GET", "PUT"])
    def sync():
        user = current_user()
        if user is None:
            return jsonify(error="Sign in to sync your cards."), 401
        user_id = user["id"]
        # Use an origin-local account ID and the signed server session for authorization.
        account_id = str(user_id)
        if request.method == "GET":
            return jsonify(account={"id": account_id, "name": user["email"] or user["username"], "email": user["email"]}, **saved_progress(user_id))
        if (request.headers.get("X-Mana-Ledger-Sync") != "1" or not request.is_json
                or request.headers.get("Sec-Fetch-Site") == "cross-site"):
            return jsonify(error="Invalid save request."), 403
        body = request.get_json(silent=True)
        if not isinstance(body, dict) or not valid_int(body.get("revision"), 2**53 - 2):
            return jsonify(error="Invalid save request."), 400
        if not valid_progress(body.get("progress")):
            return jsonify(error="Invalid progress data."), 400
        if body.get("accountId") != account_id:
            return jsonify(error="The signed-in account changed."), 403
        db = database_connection()
        revision = body["revision"]
        data = body["progress"]
        fields = ("deck", "phase", "decks", "collection", "rarities", "wallet", "settings", "panels",
                  "phaseOneSnapshotApplied", "phaseTwoSnapshotApplied", "walletHistory")
        try:
            snapshot = json.dumps({key: data[key] for key in fields if key in data},
                                  ensure_ascii=True, allow_nan=False, separators=(",", ":"))
        except (ValueError, RecursionError):
            return jsonify(error="Invalid progress data."), 400
        with db:
            if revision == 0:
                row = db.execute(
                    "INSERT INTO progress VALUES (?, 1, ?) ON CONFLICT(user_id) DO NOTHING RETURNING revision",
                    (user_id, snapshot)
                ).fetchone()
            else:
                row = db.execute(
                    """UPDATE progress SET revision = revision + 1, snapshot = ?
                       WHERE user_id = ? AND revision = ? RETURNING revision""", (snapshot, user_id, revision)
                ).fetchone()
        if row is None:
            return jsonify(**saved_progress(user_id)), 409
        return jsonify(revision=row["revision"])

    return app


if __name__ == "__main__":
    create_app(secure_cookie=False).run(host="127.0.0.1", port=8000)
