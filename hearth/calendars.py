"""Linked calendars (ICS feeds): downloading, caching and expanding events for a date range."""

import datetime as dt
import re
import sys
import threading
import time
import urllib.request
from urllib.parse import urlparse

from . import settings as conf


try:
    import icalendar
    import recurring_ical_events
except ImportError:
    sys.exit("Missing packages. Run: pip install -r requirements.txt")


feed_lock = threading.Lock()


feed_cache = {}  # url -> (fetched_at, icalendar.Calendar)


# ---------- calendar feeds ----------

def normalize_url(url):
    url = url.strip()
    return "https://" + url[len("webcal://"):] if url.lower().startswith("webcal://") else url


def download_calendar(url):
    req = urllib.request.Request(normalize_url(url), headers={"User-Agent": "Hearth/1.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return icalendar.Calendar.from_ical(resp.read())


def fetch_calendar(url):
    ttl = conf.SETTINGS.get("refresh_minutes", 10) * 60
    with feed_lock:
        hit = feed_cache.get(url)
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    try:
        cal = download_calendar(url)
    except Exception as exc:  # keep showing the last good copy if a fetch fails
        print(f"[hearth] couldn't fetch calendar from {urlparse(normalize_url(url)).netloc}: {exc}", file=sys.stderr)
        return hit[1] if hit else None
    with feed_lock:
        feed_cache[url] = (time.time(), cal)
    return cal


last_manual_refresh = 0.0


def refresh_calendars():
    """The refresh button: re-download every linked calendar now. Limited to
    once every 30 seconds so repeated taps don't hammer Google."""
    global last_manual_refresh
    if time.time() - last_manual_refresh < 30:
        return {"ok": True, "skipped": True}
    last_manual_refresh = time.time()
    failed = []
    for cal in list(conf.SETTINGS["calendars"]):
        try:
            fresh = download_calendar(cal["url"])
            with feed_lock:
                feed_cache[cal["url"]] = (time.time(), fresh)
        except Exception as exc:
            print(f"[hearth] refresh: couldn't fetch {urlparse(normalize_url(cal['url'])).netloc}: {exc}", file=sys.stderr)
            failed.append(cal.get("label") or "a calendar")
    return {"ok": True, "failed": failed}


def check_calendar_link(url):
    """Try a link the user pasted. Returns (name, event_count) or raises
    ValueError with a plain-English explanation."""
    url = url.strip()
    if not re.match(r"(?i)^(https?|webcal)://", url):
        raise ValueError("That doesn't look like a calendar link. It should start with https:// or webcal://")
    try:
        cal = download_calendar(url)
    except urllib.error.HTTPError as exc:
        if exc.code in (401, 403, 404):
            raise ValueError("The calendar service refused that link. For Google, make sure you copied the "
                             "\"Secret address in iCal format\" (not the public address).")
        raise ValueError(f"The calendar service answered with an error ({exc.code}). Try again in a minute.")
    except (urllib.error.URLError, TimeoutError, OSError):
        raise ValueError("Couldn't reach that address. Check the link was copied completely.")
    except ValueError:
        raise ValueError("That link opened, but it isn't a calendar file. Look for a link labelled iCal or ICS.")
    with feed_lock:
        feed_cache[url] = (time.time(), cal)
    name = str(cal.get("X-WR-CALNAME", "")).strip()
    count = sum(1 for _ in cal.walk("VEVENT"))
    return name, count


def local_naive(value):
    """Convert timezone-aware datetimes to local time (TZ); leave dates alone."""
    if isinstance(value, dt.datetime) and value.tzinfo is not None:
        return value.astimezone().replace(tzinfo=None)
    return value


def iso(value):
    if isinstance(value, dt.datetime):
        return value.strftime("%Y-%m-%dT%H:%M")
    return value.isoformat()


def events_between(start, end):
    out = []
    for cal_cfg in list(conf.SETTINGS["calendars"]):
        member, url = cal_cfg["member"], cal_cfg["url"]
        cal = fetch_calendar(url)
        if cal is None:
            continue
        try:
            occurrences = recurring_ical_events.of(cal).between(start, end)
        except Exception as exc:
            print(f"[hearth] couldn't expand calendar from {urlparse(normalize_url(url)).netloc}: {exc}", file=sys.stderr)
            continue
        for ev in occurrences:
            s = local_naive(ev["DTSTART"].dt)
            all_day = not isinstance(s, dt.datetime)
            if "DTEND" in ev:
                e = local_naive(ev["DTEND"].dt)
            elif "DURATION" in ev:
                e = s + ev["DURATION"].dt
            else:
                e = s + dt.timedelta(days=1) if all_day else s
            if all_day and isinstance(e, dt.datetime):
                e = e.date()
            out.append({
                "id": f"{ev.get('UID', '')}|{iso(s)}",
                "title": str(ev.get("SUMMARY", "Busy")),
                "location": str(ev.get("LOCATION", "")),
                "start": iso(s),
                "end": iso(e),
                "allDay": all_day,
                "member": member,
                "source": "feed",
            })
    return out
