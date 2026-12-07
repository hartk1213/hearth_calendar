"""Optional sign-in: home-network detection, device sessions, and slowing down password guessing."""

import hashlib
import http.cookies
import ipaddress
import secrets
import time

from . import settings as conf


# ---------- sign-in (optional; for using Hearth away from home) ----------

SESSION_COOKIE = "hearth_session"


SESSION_DAYS = 180


TAILSCALE_NET = ipaddress.ip_network("100.64.0.0/10")


login_failures = {}  # ip -> [timestamps]


all_failures = []    # timestamps, to slow down guessing spread over many addresses


def is_home_ip(ip):
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        return False
    if getattr(addr, "ipv4_mapped", None):
        addr = addr.ipv4_mapped
    return addr.is_private or addr.is_loopback or addr.is_link_local or (addr.version == 4 and addr in TAILSCALE_NET)


def client_ip(handler):
    """The visitor's real address. Forwarding headers are believed only when
    they come from a proxy on the home network (e.g. Nginx Proxy Manager);
    if a proxy forwards without saying who the visitor is, return None so the
    visitor is treated as away from home."""
    peer = handler.client_address[0]
    if not is_home_ip(peer):
        return peer
    h = handler.headers
    for name in ("CF-Connecting-IP", "X-Real-IP"):
        if h.get(name):
            return h[name].strip()
    if h.get("X-Forwarded-For"):
        return h["X-Forwarded-For"].split(",")[-1].strip()  # the entry added by our own proxy
    if any(h.get(n) for n in ("X-Forwarded-Proto", "X-Forwarded-Host", "Forwarded")):
        return None
    return peer


def is_home(handler):
    ip = client_ip(handler)
    return ip is not None and is_home_ip(ip)


def session_token(handler):
    raw = handler.headers.get("Cookie")
    if not raw:
        return ""
    try:
        jar = http.cookies.SimpleCookie(raw)
    except http.cookies.CookieError:
        return ""
    return jar[SESSION_COOKIE].value if SESSION_COOKIE in jar else ""


def current_session(handler):
    token = session_token(handler)
    if not token:
        return None
    digest = hashlib.sha256(token.encode()).hexdigest()
    for sess in conf.SETTINGS.get("sessions", []):
        if secrets.compare_digest(sess["hash"], digest):
            return sess
    return None


def sign_in_required(handler):
    mode = conf.SETTINGS.get("auth_mode") or "off"
    if mode == "off" or not conf.SETTINGS.get("auth_hash"):
        return False
    if mode == "away" and is_home(handler):
        return False
    return current_session(handler) is None


def device_label(user_agent):
    ua = user_agent or ""
    for key, label in (("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "Android"), ("Windows", "Windows PC"),
                       ("Macintosh", "Mac"), ("CrOS", "Chromebook"), ("Linux", "Linux")):
        if key in ua:
            return label
    return "Browser"


def too_many_failures(ip):
    now = time.time()
    window = 15 * 60
    login_failures[ip] = [t for t in login_failures.get(ip, []) if now - t < window]
    all_failures[:] = [t for t in all_failures if now - t < window]
    return len(login_failures[ip]) >= 8 or len(all_failures) >= 50


def note_failure(ip):
    login_failures.setdefault(ip, []).append(time.time())
    all_failures.append(time.time())
