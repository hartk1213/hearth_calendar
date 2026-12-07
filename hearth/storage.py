"""Where state and settings live: MariaDB/MySQL when DB_HOST is set, otherwise JSON files."""

import json
import os
import re
import sys
import threading
import time

from .common import DATA_PATH, DB_HOST, DEFAULT_STATE, DOC_SETTINGS, DOC_STATE, SETTINGS_PATH, read_json, with_defaults, write_json


if DB_HOST:
    try:
        import pymysql
    except ImportError:
        sys.exit("DB_HOST is set but PyMySQL isn't installed. Run: pip install -r requirements.txt")


state_lock = threading.Lock()


settings_lock = threading.Lock()


# ---------- database ----------

def db_connect():
    return pymysql.connect(
        host=DB_HOST,
        port=int(os.environ.get("DB_PORT", "3306")),
        user=os.environ.get("DB_USER", "hearth"),
        password=os.environ.get("DB_PASSWORD", ""),
        database=os.environ.get("DB_NAME", "hearth"),
        charset="utf8mb4",
        autocommit=False,
        connect_timeout=5,
    )


def db_bootstrap():
    """Create the database and app user using admin credentials
    (DB_ROOT_PASSWORD). Only runs when the app user can't log in yet."""
    name = os.environ.get("DB_NAME", "hearth")
    user = os.environ.get("DB_USER", "hearth")
    password = os.environ.get("DB_PASSWORD", "")
    for label, value in (("DB_NAME", name), ("DB_USER", user)):
        if not re.fullmatch(r"[A-Za-z0-9_]{1,32}", value):
            sys.exit(f"{label} may only contain letters, numbers and underscores.")
    if not password:
        sys.exit("Set DB_PASSWORD: it becomes the password of the new database user.")
    admin = pymysql.connect(
        host=DB_HOST, port=int(os.environ.get("DB_PORT", "3306")),
        user=os.environ.get("DB_ROOT_USER", "root"),
        password=os.environ["DB_ROOT_PASSWORD"],
        charset="utf8mb4", autocommit=True, connect_timeout=5)
    with admin, admin.cursor() as cur:
        cur.execute(f"CREATE DATABASE IF NOT EXISTS `{name}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci")
        cur.execute(f"CREATE USER IF NOT EXISTS '{user}'@'%%' IDENTIFIED BY %s", (password,))
        cur.execute(f"ALTER USER '{user}'@'%%' IDENTIFIED BY %s", (password,))
        cur.execute(f"GRANT ALL PRIVILEGES ON `{name}`.* TO '{user}'@'%'")  # no args, so a single %
        cur.execute("FLUSH PRIVILEGES")
    print(f"[hearth] created database '{name}' and user '{user}'. "
          "You can now remove DB_ROOT_PASSWORD from the container settings.")


def db_init():
    """Wait for the database (it may boot after us), create the database and
    user if admin credentials were given, then create the table."""
    bootstrapped = False
    for _ in range(60):
        try:
            conn = db_connect()
            break
        except pymysql.err.OperationalError as exc:
            code = exc.args[0] if exc.args else None
            # 1044/1045: user can't log in, 1049: database doesn't exist
            if code in (1044, 1045, 1049) and os.environ.get("DB_ROOT_PASSWORD") and not bootstrapped:
                try:
                    db_bootstrap()
                    bootstrapped = True
                    continue
                except pymysql.err.OperationalError as admin_exc:
                    sys.exit(f"Couldn't create the database with the admin login: {admin_exc.args[-1]}. "
                             "Check DB_ROOT_USER / DB_ROOT_PASSWORD, or create it by hand (see UNRAID.md).")
            if code in (1044, 1045, 1049):
                sys.exit(f"Database login failed: {exc.args[-1]}. Check DB_USER / DB_PASSWORD / DB_NAME, "
                         "or set DB_ROOT_PASSWORD once so Hearth can create them.")
            print(f"[hearth] waiting for database at {DB_HOST} ({exc.args[-1]})", file=sys.stderr)
            time.sleep(5)
    else:
        sys.exit("Couldn't connect to the database. Check DB_HOST and DB_PORT.")
    with conn:
        with conn.cursor() as cur:
            cur.execute(
                "CREATE TABLE IF NOT EXISTS hearth_state ("
                " id TINYINT PRIMARY KEY,"
                " rev INT NOT NULL,"
                " data LONGTEXT NOT NULL,"
                " updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP"
                ") CHARACTER SET utf8mb4")
            cur.execute("SELECT COUNT(*) FROM hearth_state WHERE id = %s", (DOC_STATE,))
            if cur.fetchone()[0] == 0:
                seed = with_defaults(read_json(DATA_PATH), DEFAULT_STATE)
                if os.path.exists(DATA_PATH):
                    print(f"[hearth] importing {DATA_PATH} into the database")
                cur.execute("INSERT INTO hearth_state (id, rev, data) VALUES (%s, %s, %s)",
                            (DOC_STATE, seed.get("rev", 0), json.dumps(seed, ensure_ascii=False)))
        conn.commit()
    print(f"[hearth] using database {os.environ.get('DB_NAME', 'hearth')} on {DB_HOST}")


# ---------- shared state (chores, lists, meals, events added in the app) ----------
# A save is accepted only if it was made from the latest revision; otherwise
# the caller gets the current state back (HTTP 409) and re-applies its change.

def get_state():
    if DB_HOST:
        with db_connect() as conn, conn.cursor() as cur:
            cur.execute("SELECT rev, data FROM hearth_state WHERE id = %s", (DOC_STATE,))
            rev, data = cur.fetchone()
        state = with_defaults(json.loads(data), DEFAULT_STATE)
        state["rev"] = rev
        return state
    with state_lock:
        return with_defaults(read_json(DATA_PATH), DEFAULT_STATE)


def put_state(incoming):
    """Returns (saved, state)."""
    if DB_HOST:
        with db_connect() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT rev, data FROM hearth_state WHERE id = %s FOR UPDATE", (DOC_STATE,))
                rev, data = cur.fetchone()
                if incoming.get("rev") != rev:
                    conn.rollback()
                    current = with_defaults(json.loads(data), DEFAULT_STATE)
                    current["rev"] = rev
                    return False, current
                incoming["rev"] = rev + 1
                cur.execute("UPDATE hearth_state SET rev = %s, data = %s WHERE id = %s",
                            (rev + 1, json.dumps(incoming, ensure_ascii=False), DOC_STATE))
            conn.commit()
        return True, incoming
    with state_lock:
        current = with_defaults(read_json(DATA_PATH), DEFAULT_STATE)
        if incoming.get("rev") != current.get("rev"):
            return False, current
        incoming["rev"] = current.get("rev", 0) + 1
        write_json(DATA_PATH, incoming)
        return True, incoming


# ---------- settings (family, calendars, display) ----------

def load_settings_doc():
    if DB_HOST:
        with db_connect() as conn, conn.cursor() as cur:
            cur.execute("SELECT data FROM hearth_state WHERE id = %s", (DOC_SETTINGS,))
            row = cur.fetchone()
        return json.loads(row[0]) if row else None
    return read_json(SETTINGS_PATH)


def save_settings_doc(settings):
    if DB_HOST:
        with db_connect() as conn:
            with conn.cursor() as cur:
                cur.execute("INSERT INTO hearth_state (id, rev, data) VALUES (%s, 0, %s) "
                            "ON DUPLICATE KEY UPDATE data = VALUES(data)",
                            (DOC_SETTINGS, json.dumps(settings, ensure_ascii=False)))
            conn.commit()
    else:
        write_json(SETTINGS_PATH, settings)
