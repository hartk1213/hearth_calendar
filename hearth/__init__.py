"""Hearth: a DIY family wall calendar. The server code lives in this package;
server.py at the top of the repo starts it.

    common.py     paths, defaults and small helpers
    storage.py    MariaDB/MySQL or JSON files
    settings.py   settings, the parent PIN, changes from the Settings screen
    auth.py       optional sign-in and device sessions
    backup.py     backup and restore
    ai.py         Claude meal ideas and flyer import, Spoonacular recipes
    calendars.py  linked calendars (ICS feeds)
    photos.py     photos for the screensaver
    handler.py    the HTTP handler for the app and /api/*
"""
__version__ = "1.3.1"
