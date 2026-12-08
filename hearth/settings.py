"""The family's settings: loading, what the app is allowed to see, the parent PIN, and changes from the Settings screen."""

import hashlib
import re
import secrets
from urllib.parse import urlparse

from . import __version__
from .common import AI_MODELS, DEFAULT_SETTINGS, EVERYONE, GENERAL_KEYS, LEGACY_CONFIG, PROJECT_URL, deep, new_id, read_json, with_defaults
from .storage import load_settings_doc, save_settings_doc
from .ai import ask_claude, recipe_cache, spoon_get
from .calendars import normalize_url
from .photos import list_photos


SETTINGS = None


def settings_from_legacy_config(cfg):
    """Older versions used a config.json; bring it over once."""
    s = deep(DEFAULT_SETTINGS)
    for key in GENERAL_KEYS:
        if key in cfg:
            s[key] = cfg[key]
    for m in cfg.get("members", []):
        s["members"].append({"name": m["name"], "color": m.get("color", "#9b8f84")})
        for url in m.get("calendars", []):
            if "PASTE" not in url:
                s["calendars"].append({"id": new_id(), "member": m["name"], "url": url, "label": ""})
    for url in cfg.get("shared_calendars", []):
        s["calendars"].append({"id": new_id(), "member": EVERYONE, "url": url, "label": ""})
    s["setup_done"] = bool(s["members"])
    return s


def init_settings():
    global SETTINGS
    s = load_settings_doc()
    if s is None:
        legacy = read_json(LEGACY_CONFIG)
        if isinstance(legacy, dict):
            s = settings_from_legacy_config(legacy)
            print(f"[hearth] imported {LEGACY_CONFIG}; from now on, change settings in the app")
        else:
            s = deep(DEFAULT_SETTINGS)
        save_settings_doc(s)
    SETTINGS = with_defaults(s, DEFAULT_SETTINGS)


def mask_url(url):
    p = urlparse(normalize_url(url))
    tail = re.sub(r"[^A-Za-z0-9]", "", p.path + p.query)[-4:]
    return f"{p.netloc} · …{tail}" if tail else p.netloc


def public_config():
    """What browsers see. Calendar links are secrets, so only a hint is sent."""
    s = SETTINGS
    cfg = {k: s[k] for k in GENERAL_KEYS}
    cfg["members"] = s["members"]
    cfg["photos"] = [f"photos/{name}" for name in list_photos()]
    cfg["calendars"] = [{"id": c["id"], "member": c["member"],
                         "label": c.get("label") or urlparse(normalize_url(c["url"])).netloc,
                         "hint": mask_url(c["url"])} for c in s["calendars"]]
    cfg["pin"] = bool(s.get("pin_hash"))
    cfg["version"] = __version__
    cfg["project_url"] = PROJECT_URL
    key = s.get("anthropic_api_key") or ""
    cfg["ai_enabled"] = bool(key)
    cfg["ai_key_hint"] = f"…{key[-4:]}" if key else ""
    cfg["ai_model"] = s.get("ai_model") or "claude-haiku-5-5"
    cfg["auth_mode"] = s.get("auth_mode") or "off"
    cfg["auth_set"] = bool(s.get("auth_hash"))
    cfg["sessions"] = [{"id": x["id"], "label": x.get("label", ""), "created": x.get("created", "")}
                       for x in s.get("sessions", [])]
    skey = s.get("spoonacular_api_key") or ""
    cfg["recipes_enabled"] = bool(skey)
    cfg["recipes_key_hint"] = f"…{skey[-4:]}" if skey else ""
    return cfg


def hash_pin(pin, salt):
    return hashlib.pbkdf2_hmac("sha256", pin.encode(), salt.encode(), 100_000).hex()


def pin_ok(handler):
    stored = SETTINGS.get("pin_hash")
    if not stored:
        return True
    salt, digest = stored.split("$", 1)
    return secrets.compare_digest(hash_pin(handler.headers.get("X-Hearth-Pin", ""), salt), digest)


HEX = re.compile(r"#[0-9a-fA-F]{6}")


def apply_settings_changes(s, ch):
    """Validate and apply a settings change from the app. Raises ValueError
    with a message the app can show."""
    def num(key, lo, hi, cast=int):
        try:
            v = cast(ch[key])
        except (TypeError, ValueError):
            raise ValueError(f"{key} must be a number")
        if not lo <= v <= hi:
            raise ValueError(f"{key} must be between {lo} and {hi}")
        return v

    if "setup_done" in ch:
        s["setup_done"] = bool(ch["setup_done"])
    if "title" in ch:
        s["title"] = str(ch["title"]).strip()[:60] or "Our Family"
    if "week_start" in ch:
        s["week_start"] = 1 if ch["week_start"] == 1 else 0
    if "default_view" in ch:
        if ch["default_view"] not in ("day", "week", "month", "agenda"):
            raise ValueError("Unknown view")
        s["default_view"] = ch["default_view"]
    if "ui_scale" in ch:
        s["ui_scale"] = num("ui_scale", 0.75, 2.0, float)
    if "idle_reset_minutes" in ch:
        s["idle_reset_minutes"] = num("idle_reset_minutes", 1, 120)
    if "refresh_minutes" in ch:
        s["refresh_minutes"] = num("refresh_minutes", 1, 240)
    if "temperature_unit" in ch:
        s["temperature_unit"] = "celsius" if ch["temperature_unit"] == "celsius" else "fahrenheit"
    if "latitude" in ch or "longitude" in ch:
        if ch.get("latitude") is None or ch.get("longitude") is None:
            s["latitude"] = s["longitude"] = None
            s["place"] = ""
        else:
            s["latitude"] = num("latitude", -90, 90, float)
            s["longitude"] = num("longitude", -180, 180, float)
    if "place" in ch:
        s["place"] = str(ch["place"] or "")[:80]
    if "night_mode" in ch:
        nm = ch["night_mode"]
        if nm is None:
            s["night_mode"] = None
        else:
            s["night_mode"] = {"start": int(nm["start"]) % 24, "end": int(nm["end"]) % 24}
    if "screensaver" in ch:
        ss = ch["screensaver"]
        if ss is None:
            s["screensaver"] = None
        else:
            try:
                after, every = int(ss["after"]), int(ss["every"])
            except (TypeError, ValueError, KeyError):
                raise ValueError("Pick when the photos start and how long each one shows")
            if not (1 <= after <= 240 and 5 <= every <= 600):
                raise ValueError("Pick when the photos start and how long each one shows")
            s["screensaver"] = {"after": after, "every": every}
    if "members" in ch:
        members, seen = [], set()
        for m in ch["members"]:
            name = str(m.get("name", "")).strip()[:24]
            if not name:
                raise ValueError("Every person needs a name")
            if name.lower() == EVERYONE.lower():
                raise ValueError(f'"{EVERYONE}" is reserved; pick another name')
            if name.lower() in seen:
                raise ValueError(f'There are two people called "{name}"')
            seen.add(name.lower())
            color = m.get("color") if HEX.fullmatch(str(m.get("color", ""))) else "#9b8f84"
            members.append({"name": name, "color": color})
        renames = ch.get("renames") or {}
        for cal in s["calendars"]:
            cal["member"] = renames.get(cal["member"], cal["member"])
        names = {m["name"] for m in members}
        # Calendars of people who were removed go to Everyone rather than vanishing.
        for cal in s["calendars"]:
            if cal["member"] != EVERYONE and cal["member"] not in names:
                cal["member"] = EVERYONE
        s["members"] = members
    if "ai_model" in ch:
        if ch["ai_model"] not in AI_MODELS:
            raise ValueError("Unknown model")
        s["ai_model"] = ch["ai_model"]
    if "anthropic_api_key" in ch:
        key = str(ch["anthropic_api_key"] or "").strip()
        if key:
            ask_claude(key, s.get("ai_model") or "claude-haiku-5-5", "Reply with OK.", "Say OK.", 5)  # raises if the key doesn't work
        s["anthropic_api_key"] = key
    if "spoonacular_api_key" in ch:
        key = str(ch["spoonacular_api_key"] or "").strip()
        if key:
            spoon_get(key, "/recipes/findByIngredients", {"ingredients": "egg", "number": 1})  # raises if the key doesn't work
        s["spoonacular_api_key"] = key
        recipe_cache.clear()
    if "auth_password" in ch:
        pw = str(ch["auth_password"] or "")
        if len(pw) < 6:
            raise ValueError("Use at least 6 characters for the family password")
        salt = secrets.token_hex(8)
        s["auth_hash"] = f"{salt}${hash_pin(pw, salt)}"
        s["sessions"] = []  # a new password signs out every other device
    if "auth_mode" in ch:
        if ch["auth_mode"] not in ("off", "away", "always"):
            raise ValueError("Unknown sign-in setting")
        if ch["auth_mode"] != "off" and not s.get("auth_hash"):
            raise ValueError("Set a family password first")
        s["auth_mode"] = ch["auth_mode"]
    if ch.get("sign_out_all"):
        s["sessions"] = []
    if "pin" in ch:
        pin = str(ch["pin"] or "")
        if pin and not re.fullmatch(r"\d{4,8}", pin):
            raise ValueError("The PIN must be 4 to 8 digits")
        if pin:
            salt = secrets.token_hex(8)
            s["pin_hash"] = f"{salt}${hash_pin(pin, salt)}"
        else:
            s["pin_hash"] = ""
