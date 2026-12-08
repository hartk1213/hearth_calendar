"""Photos for the screensaver: uploaded from a phone, kept as files in the data folder."""

import os
import re
import secrets
import tempfile
import threading

from .common import DATA_PATH


PHOTOS_DIR = os.environ.get("HEARTH_PHOTOS", os.path.join(os.path.dirname(DATA_PATH) or ".", "photos"))


MAX_PHOTOS = 300


MAX_BYTES = 20_000_000


NAME = re.compile(r"[0-9a-f]{16}\.(jpg|png|webp)")


TYPES = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp"}


photos_lock = threading.Lock()


def sniff(data):
    """The file extension for a picture we accept, judged by its first bytes, or None."""
    if data[:3] == b"\xff\xd8\xff":
        return "jpg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def list_photos():
    """File names of the photos, oldest first."""
    try:
        names = [n for n in os.listdir(PHOTOS_DIR) if NAME.fullmatch(n)]
    except FileNotFoundError:
        return []
    return sorted(names, key=lambda n: (os.path.getmtime(os.path.join(PHOTOS_DIR, n)), n))


def add_photo(data):
    """Save one uploaded picture. Returns its file name. Raises ValueError
    with a message the app can show."""
    ext = sniff(data)
    if not ext:
        raise ValueError("That isn't a photo Hearth can show. Use a JPEG, PNG or WebP picture.")
    with photos_lock:
        if len(list_photos()) >= MAX_PHOTOS:
            raise ValueError(f"There are already {MAX_PHOTOS} photos. Remove some first.")
        os.makedirs(PHOTOS_DIR, exist_ok=True)
        name = f"{secrets.token_hex(8)}.{ext}"
        fd, tmp = tempfile.mkstemp(dir=PHOTOS_DIR, prefix=".upload-")
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        os.replace(tmp, os.path.join(PHOTOS_DIR, name))
    return name


def photo_path(name):
    """The file on disk for a photo name from a URL, or None if there's no such photo."""
    if not NAME.fullmatch(name or ""):
        return None
    path = os.path.join(PHOTOS_DIR, name)
    return path if os.path.isfile(path) else None


def remove_photo(name):
    path = photo_path(name)
    if not path:
        raise ValueError("That photo is already gone")
    with photos_lock:
        os.remove(path)
