"""Paths, defaults and small helpers shared by the rest of the server."""

import copy
import json
import os
import secrets
import tempfile


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # the repo folder, one up from hearth/


STATIC = os.path.join(ROOT, "static")


DATA_PATH = os.environ.get("HEARTH_DATA", os.path.join(ROOT, "data.json"))


SETTINGS_PATH = os.environ.get("HEARTH_SETTINGS", os.path.join(os.path.dirname(DATA_PATH) or ".", "settings.json"))


LEGACY_CONFIG = os.environ.get("HEARTH_CONFIG", os.path.join(ROOT, "config.json"))  # imported once if present


DB_HOST = os.environ.get("DB_HOST", "").strip()


EVERYONE = "Everyone"


DOC_STATE, DOC_SETTINGS = 1, 2  # row ids in the hearth_state table


DEFAULT_STATE = {
    "rev": 0,
    "events": [],
    "chores": [],
    "lists": [
        {"id": "grocery", "name": "Groceries", "items": []},
        {"id": "todo", "name": "To-do", "items": []},
    ],
    "meals": {},
    "pantry": [],
    "rewards": [],
    "star_log": [],
}


DEFAULT_SETTINGS = {
    "setup_done": False,
    "title": "Our Family",
    "week_start": 0,
    "default_view": "week",
    "refresh_minutes": 10,
    "idle_reset_minutes": 3,
    "ui_scale": 1.0,
    "latitude": None,
    "longitude": None,
    "place": "",
    "temperature_unit": "fahrenheit",
    "night_mode": {"start": 22, "end": 6},
    "screensaver": {"after": 5, "every": 20},  # photo slideshow: minutes without a touch, seconds per photo
    "members": [],
    "calendars": [],
    "pin_hash": "",
    "anthropic_api_key": "",
    "ai_model": "claude-haiku-5-5",
    "spoonacular_api_key": "",
    "auth_mode": "off",      # off | away (only when not on the home network) | always
    "auth_hash": "",
    "sessions": [],          # signed-in devices: {id, hash, created, label}
}


PROJECT_URL = "https://github.com/hartk1213/hearth_calendar"


AI_MODELS = {"claude-haiku-5-5": "Fast", "claude-sonnet-5-5": "Smarter"}


GENERAL_KEYS = ["setup_done", "title", "week_start", "default_view", "refresh_minutes", "idle_reset_minutes",
                "ui_scale", "latitude", "longitude", "place", "temperature_unit", "night_mode", "screensaver"]


def read_json(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return default


def write_json(path, obj):
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path) or ".", prefix=".hearth-", suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)  # atomic, so a power cut can't corrupt the file


def deep(obj):
    return copy.deepcopy(obj)


def with_defaults(doc, defaults):
    if not isinstance(doc, dict):
        doc = {}
    for key, value in defaults.items():
        doc.setdefault(key, deep(value))
    return doc


def new_id():
    return secrets.token_hex(5)
