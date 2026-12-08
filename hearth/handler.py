"""The HTTP handler: serves the app from ./static and answers /api/* requests."""

import datetime as dt
import hashlib
import json
import os
import re
import secrets
import sys
import time
from http.server import SimpleHTTPRequestHandler
from urllib.parse import parse_qs, urlparse

from . import __version__
from . import settings as conf
from .common import EVERYONE, STATIC, deep, new_id
from .storage import get_state, put_state, save_settings_doc, settings_lock
from .settings import apply_settings_changes, hash_pin, pin_ok, public_config
from .auth import SESSION_COOKIE, SESSION_DAYS, client_ip, current_session, device_label, is_home, note_failure, sign_in_required, too_many_failures
from .backup import make_backup, restore_backup
from .ai import find_recipes, import_events, meal_ideas
from .calendars import check_calendar_link, events_between, normalize_url, refresh_calendars
from .photos import MAX_BYTES as MAX_PHOTO_BYTES, TYPES as PHOTO_TYPES, add_photo, photo_path, remove_photo


# ---------- HTTP ----------

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=STATIC, **kwargs)

    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        # Make browsers check for a new version of the app on every load, so
        # updates show up without anyone having to clear the cache.
        if not self.path.startswith(("/api/", "/photos/")):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def send_json(self, obj, status=200, headers=None):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_body(self, max_bytes=5_000_000):
        length = int(self.headers.get("Content-Length", 0) or 0)
        if length > max_bytes:
            raise ValueError("too large")
        data = json.loads(self.rfile.read(length) or b"{}")
        if not isinstance(data, dict):
            raise ValueError("expected a JSON object")
        return data

    # Reachable without signing in: the sign-in page itself, and what a phone
    # needs to install Hearth as an app from that page.
    OPEN_PATHS = {"/api/health", "/api/login", "/icon.png", "/login.html", "/manifest.webmanifest",
                  "/icon-192.png", "/icon-512.png", "/icon-maskable-512.png", "/apple-touch-icon.png"}
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".webmanifest": "application/manifest+json"}

    def gate(self):
        """True if this request was answered with "please sign in"."""
        path = urlparse(self.path).path
        if path in self.OPEN_PATHS or not sign_in_required(self):
            return False
        if path.startswith("/api/"):
            self.send_json({"error": "signin"}, 401)
        else:
            body = open(os.path.join(STATIC, "login.html"), "rb").read()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)
        return True

    def cookie_header(self, value, max_age):
        secure = "; Secure" if self.headers.get("X-Forwarded-Proto", "").lower() == "https" else ""
        return f"{SESSION_COOKIE}={value}; Path=/; Max-Age={max_age}; HttpOnly; SameSite=Lax{secure}"

    def login(self):
        ip = client_ip(self) or self.client_address[0]
        if too_many_failures(ip):
            return self.send_json({"error": "Too many tries. Wait 15 minutes and try again."}, 429)
        try:
            body = self.read_body(max_bytes=10_000)
        except ValueError:
            return self.send_json({"error": "Bad request"}, 400)
        stored = conf.SETTINGS.get("auth_hash") or ""
        if not stored:
            return self.send_json({"error": "Sign-in isn't set up."}, 400)
        salt, digest = stored.split("$", 1)
        if not secrets.compare_digest(hash_pin(str(body.get("password", "")), salt), digest):
            note_failure(ip)
            time.sleep(0.5)
            return self.send_json({"error": "That password didn't work."}, 401)
        token = secrets.token_urlsafe(32)
        sess = {"id": secrets.token_hex(4), "hash": hashlib.sha256(token.encode()).hexdigest(),
                "created": dt.date.today().isoformat(), "label": device_label(self.headers.get("User-Agent"))}
        with settings_lock:
            updated = deep(conf.SETTINGS)
            updated["sessions"] = (updated.get("sessions", []) + [sess])[-30:]
            save_settings_doc(updated)
            conf.SETTINGS = updated
        return self.send_json({"ok": True}, headers={"Set-Cookie": self.cookie_header(token, SESSION_DAYS * 86400)})

    def logout(self):
        sess = current_session(self)
        if sess:
            with settings_lock:
                updated = deep(conf.SETTINGS)
                updated["sessions"] = [x for x in updated.get("sessions", []) if x["id"] != sess["id"]]
                save_settings_doc(updated)
                conf.SETTINGS = updated
        return self.send_json({"ok": True}, headers={"Set-Cookie": self.cookie_header("", 0)})

    def do_HEAD(self):
        if self.gate():
            return
        super().do_HEAD()

    def change_settings(self, mutate):
        """Run a settings change: PIN check, validation, save, reply."""
        if not pin_ok(self):
            return self.send_json({"error": "pin"}, 403)
        try:
            body = self.read_body()
        except ValueError as exc:
            return self.send_json({"error": str(exc)}, 400)
        with settings_lock:
            updated = deep(conf.SETTINGS)
            current = current_session(self)
            try:
                extra = mutate(updated, body) or {}
            except ValueError as exc:
                return self.send_json({"error": str(exc)}, 400)
            except KeyError as exc:
                return self.send_json({"error": f"missing {exc}"}, 400)
            if current and (body.get("sign_out_all") or "auth_password" in body):
                updated["sessions"] = [current]  # signing out "other devices" keeps this one
            try:
                save_settings_doc(updated)
            except Exception as exc:
                print(f"[hearth] couldn't save settings: {exc}", file=sys.stderr)
                return self.send_json({"error": "Couldn't save. Is the database running?"}, 503)
            conf.SETTINGS = updated
        return self.send_json({"config": self.config_for_me(), **extra})

    def send_photo(self, name):
        path = photo_path(name)
        if not path:
            return self.send_json({"error": "not found"}, 404)
        with open(path, "rb") as f:
            body = f.read()
        self.send_response(200)
        self.send_header("Content-Type", PHOTO_TYPES[name.rsplit(".", 1)[1]])
        # A photo's name never gets reused, so the screen can keep it for good.
        self.send_header("Cache-Control", "private, max-age=31536000, immutable")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def upload_photo(self):
        length = int(self.headers.get("Content-Length", 0) or 0)
        if length > MAX_PHOTO_BYTES:
            self.close_connection = True  # don't read the rest of a huge upload
            return self.send_json({"error": "That photo is too big."}, 413)
        data = self.rfile.read(length)
        if not pin_ok(self):
            return self.send_json({"error": "pin"}, 403)
        try:
            add_photo(data)
        except ValueError as exc:
            return self.send_json({"error": str(exc)}, 400)
        except OSError as exc:
            print(f"[hearth] couldn't save a photo: {exc}", file=sys.stderr)
            return self.send_json({"error": "Couldn't save the photo on the server."}, 500)
        return self.send_json({"config": self.config_for_me()})

    def config_for_me(self):
        cfg = public_config()
        cfg["at_home"] = is_home(self)
        cfg["signed_in"] = current_session(self) is not None
        return cfg

    def do_GET(self):
        if self.gate():
            return
        url = urlparse(self.path)
        if url.path == "/api/health":
            return self.send_json({"ok": True, "version": __version__})
        if url.path == "/api/config":
            return self.send_json(self.config_for_me())
        if url.path == "/api/state":
            try:
                return self.send_json(get_state())
            except Exception as exc:
                print(f"[hearth] couldn't read state: {exc}", file=sys.stderr)
                return self.send_json({"error": "storage unavailable"}, 503)
        if url.path == "/api/events":
            q = parse_qs(url.query)
            try:
                start = dt.date.fromisoformat(q["start"][0])
                end = dt.date.fromisoformat(q["end"][0])
            except (KeyError, ValueError):
                return self.send_json({"error": "start and end (YYYY-MM-DD) are required"}, 400)
            if not 0 < (end - start).days <= 400:
                return self.send_json({"error": "range must be 1-400 days"}, 400)
            return self.send_json(events_between(start, end))
        if url.path.startswith("/photos/"):
            return self.send_photo(url.path[len("/photos/"):])
        return super().do_GET()

    def do_POST(self):
        if urlparse(self.path).path == "/api/login":
            return self.login()
        if self.gate():
            return
        if urlparse(self.path).path == "/api/logout":
            return self.logout()
        if urlparse(self.path).path == "/api/backup":
            if not pin_ok(self):
                return self.send_json({"error": "pin"}, 403)
            name = f"hearth-backup-{dt.date.today().isoformat()}.json"
            return self.send_json(make_backup(), headers={"Content-Disposition": f'attachment; filename="{name}"'})
        if urlparse(self.path).path == "/api/restore":
            if not pin_ok(self):
                return self.send_json({"error": "pin"}, 403)
            try:
                backup = self.read_body(max_bytes=30_000_000)
            except ValueError:
                return self.send_json({"error": "That file is too big or isn't a Hearth backup."}, 400)
            try:
                with settings_lock:
                    conf.SETTINGS = restore_backup(backup)
            except ValueError as exc:
                return self.send_json({"error": str(exc)}, 400)
            except Exception as exc:
                print(f"[hearth] restore failed: {exc}", file=sys.stderr)
                return self.send_json({"error": "Restoring failed. Nothing was changed."}, 500)
            print("[hearth] restored from a backup")
            return self.send_json({"ok": True, "config": self.config_for_me()})
        if urlparse(self.path).path == "/api/pin-check":
            return self.send_json({"ok": True}) if pin_ok(self) else self.send_json({"error": "pin"}, 403)
        if urlparse(self.path).path == "/api/import-events":
            try:
                return self.send_json(import_events(self.read_body(max_bytes=15_000_000)))
            except ValueError as exc:
                msg = "That file is too big. Try a smaller photo or PDF." if str(exc) == "too large" else str(exc)
                return self.send_json({"error": msg}, 400)
            except Exception as exc:
                print(f"[hearth] import failed: {exc}", file=sys.stderr)
                return self.send_json({"error": "Something went wrong. Try again."}, 500)
        if urlparse(self.path).path == "/api/photos":
            return self.upload_photo()
        if urlparse(self.path).path == "/api/events/refresh":
            return self.send_json(refresh_calendars())
        if urlparse(self.path).path in ("/api/meal-ideas", "/api/recipes"):
            handler = meal_ideas if self.path.startswith("/api/meal-ideas") else find_recipes
            try:
                return self.send_json(handler(self.read_body()))
            except ValueError as exc:
                return self.send_json({"error": str(exc)}, 400)
            except Exception as exc:
                print(f"[hearth] meal ideas failed: {exc}", file=sys.stderr)
                return self.send_json({"error": "Something went wrong. Try again."}, 500)
        if urlparse(self.path).path != "/api/calendars":
            return self.send_json({"error": "not found"}, 404)

        def add(s, body):
            member = body.get("member") or EVERYONE
            if member != EVERYONE and member not in {m["name"] for m in s["members"]}:
                raise ValueError("Pick who this calendar belongs to")
            url = str(body.get("url", "")).strip()
            if any(c["url"] == url for c in s["calendars"]):
                raise ValueError("That calendar is already linked")
            name, count = check_calendar_link(url)
            label = str(body.get("label") or "").strip()[:40] or name[:40]
            s["calendars"].append({"id": new_id(), "member": member, "url": url, "label": label})
            return {"calendar": {"label": label or urlparse(normalize_url(url)).netloc, "events": count}}
        return self.change_settings(add)

    def do_PUT(self):
        if self.gate():
            return
        path = urlparse(self.path).path
        if path == "/api/state":
            try:
                incoming = self.read_body()
            except ValueError as exc:
                return self.send_json({"error": str(exc)}, 400)
            try:
                saved, state = put_state(incoming)
            except Exception as exc:
                print(f"[hearth] couldn't save state: {exc}", file=sys.stderr)
                return self.send_json({"error": "storage unavailable"}, 503)
            # Not saved = another screen or phone saved first; they get the
            # latest version back and re-apply their change on top.
            return self.send_json(state, 200 if saved else 409)
        if path == "/api/settings":
            return self.change_settings(apply_settings_changes)
        m = re.fullmatch(r"/api/calendars/([0-9a-f]+)", path)
        if m:
            def edit(s, body):
                cal = next((c for c in s["calendars"] if c["id"] == m.group(1)), None)
                if not cal:
                    raise ValueError("That calendar no longer exists")
                if "member" in body:
                    if body["member"] != EVERYONE and body["member"] not in {p["name"] for p in s["members"]}:
                        raise ValueError("Unknown person")
                    cal["member"] = body["member"]
                if "label" in body:
                    cal["label"] = str(body["label"] or "").strip()[:40]
            return self.change_settings(edit)
        return self.send_json({"error": "not found"}, 404)

    def do_DELETE(self):
        if self.gate():
            return
        photo = re.fullmatch(r"/api/photos/([0-9a-f]{16}\.[a-z]+)", urlparse(self.path).path)
        if photo:
            if not pin_ok(self):
                return self.send_json({"error": "pin"}, 403)
            try:
                remove_photo(photo.group(1))
            except ValueError as exc:
                return self.send_json({"error": str(exc)}, 404)
            return self.send_json({"config": self.config_for_me()})
        m = re.fullmatch(r"/api/calendars/([0-9a-f]+)", urlparse(self.path).path)
        if not m:
            return self.send_json({"error": "not found"}, 404)

        def remove(s, body):
            s["calendars"] = [c for c in s["calendars"] if c["id"] != m.group(1)]
        return self.change_settings(remove)
