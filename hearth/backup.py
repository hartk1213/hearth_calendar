"""Backup and restore of everything (settings and state) as one JSON file."""

import datetime as dt
import os
import sys

from . import __version__
from . import settings as conf
from .common import DATA_PATH, DEFAULT_SETTINGS, DEFAULT_STATE, deep, with_defaults, write_json
from .storage import get_state, put_state, save_settings_doc
from .ai import recipe_cache
from .calendars import feed_cache, feed_lock


# ---------- backup and restore ----------

def make_backup():
    settings = deep(conf.SETTINGS)
    settings.pop("sessions", None)  # signed-in devices aren't part of a backup
    return {"hearth_backup": 1, "version": __version__,
            "created": dt.datetime.now().isoformat(timespec="seconds"),
            "state": get_state(), "settings": settings}


def restore_backup(backup):
    """Replace everything with a backup. Returns the new settings. Raises
    ValueError with a message the app can show."""
    if not isinstance(backup, dict) or backup.get("hearth_backup") != 1:
        raise ValueError("That file isn't a Hearth backup.")
    state, settings = backup.get("state"), backup.get("settings")
    if not isinstance(state, dict) or not isinstance(settings, dict):
        raise ValueError("That backup file is incomplete.")
    if not isinstance(settings.get("members", []), list) or not isinstance(state.get("chores", []), list):
        raise ValueError("That backup file looks damaged.")
    # Safety copy of what's here now, in the data folder, just in case.
    try:
        stamp = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
        folder = os.path.dirname(DATA_PATH) or "."
        current = make_backup()
        current["settings"]["sessions"] = []
        write_json(os.path.join(folder, f"before-restore-{stamp}.json"), current)
    except Exception as exc:
        print(f"[hearth] couldn't write the pre-restore safety copy: {exc}", file=sys.stderr)
    new_settings = with_defaults(deep(settings), DEFAULT_SETTINGS)
    new_settings["sessions"] = deep(conf.SETTINGS.get("sessions", []))  # keep everyone signed in
    new_state = with_defaults(deep(state), DEFAULT_STATE)
    # Save the state as a newer revision so every open screen picks it up.
    for _ in range(3):
        current_state = get_state()
        new_state["rev"] = current_state.get("rev", 0)
        saved, _ = put_state(new_state)
        if saved:
            break
    else:
        raise ValueError("Couldn't save. Try again.")
    save_settings_doc(new_settings)
    with feed_lock:
        feed_cache.clear()
    recipe_cache.clear()
    return new_settings
