#!/usr/bin/env python3
"""Hearth: a DIY family wall calendar.

Serves the touchscreen app from ./static and stores everything (family,
linked calendars, settings, chores, lists, meals, events) in MariaDB/MySQL
when DB_HOST is set, otherwise in JSON files. All setup happens in the app;
there is no config file to edit.

The code lives in the hearth/ package (see hearth/__init__.py for a map);
this file just starts the server. The version number is in hearth/__init__.py.
"""
import os
from http.server import ThreadingHTTPServer

from hearth import __version__
from hearth.common import DB_HOST
from hearth.handler import Handler
from hearth.settings import init_settings
from hearth.storage import db_init


def main():
    if DB_HOST:
        db_init()
    init_settings()
    port = int(os.environ.get("HEARTH_PORT", 8080))
    server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print(f"Hearth {__version__} is running at http://localhost:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
