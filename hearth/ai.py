"""Optional extras: Claude for meal ideas and importing events from flyers, Spoonacular for recipes."""

import datetime as dt
import json
import os
import re
import sys
import time
import urllib.request
from urllib.parse import urlencode

from . import settings as conf
from .common import EVERYONE
from .storage import get_state


SPOON_URL = os.environ.get("HEARTH_SPOON_URL", "https://api.spoonacular.com")  # override only for testing


recipe_cache = {}  # (meal, pantry) -> (fetched_at, result); saves the daily quota


ANTHROPIC_URL = os.environ.get("HEARTH_ANTHROPIC_URL", "https://api.anthropic.com/v1/messages")  # override only for testing


ANTHROPIC_VERSION = "2026-10-21"


# ---------- meal ideas (optional, uses the Claude API) ----------

def ask_claude(key, model, system, prompt, max_tokens=2000):
    """Call the Claude Messages API. `prompt` is a string or a list of content
    blocks (text, image, document). Returns the reply text, or raises
    ValueError with a message the app can show."""
    body = json.dumps({
        "model": model,
        "max_tokens": max_tokens,
        "system": system,
        "messages": [{"role": "user", "content": prompt}],
    }).encode("utf-8")
    req = urllib.request.Request(ANTHROPIC_URL, data=body, method="POST", headers={
        "Authorization": f"Bearer {key}",
        "anthropic-version": ANTHROPIC_VERSION,
        "content-type": "application/json",
    })
    try:
        with urllib.request.urlopen(req, timeout=90) as resp:
            data = json.loads(resp.read())
    except urllib.error.HTTPError as exc:
        detail = ""
        try:
            detail = json.loads(exc.read()).get("error", {}).get("message", "")
        except Exception:
            pass
        print(f"[hearth] Claude API error {exc.code}: {detail}", file=sys.stderr)
        if exc.code in (401, 403):
            raise ValueError("Claude didn't accept that API key. Check it was copied completely.")
        if exc.code == 429:
            raise ValueError("Claude is busy or the account is out of credit. Try again in a minute, "
                             "or check billing in the Claude Console.")
        if exc.code == 400 and "credit" in detail.lower():
            raise ValueError("The Claude account is out of credit. Add credit in the Claude Console.")
        if exc.code in (400, 413) and any(w in detail.lower() for w in ("image", "pdf", "document", "too large", "size")):
            raise ValueError("Claude couldn't read that file. Try a clearer photo, or a smaller PDF.")
        raise ValueError(f"Claude returned an error ({exc.code}). Try again in a minute.")
    except (urllib.error.URLError, TimeoutError, OSError):
        raise ValueError("Couldn't reach Claude. Check the server's internet connection.")
    return "".join(b.get("text", "") for b in data.get("content", []) if b.get("type") == "text")


MEAL_SYSTEM = """You help a family decide what to cook using food they already have.
Reply with JSON only (no markdown, no commentary) in exactly this shape:
{"ideas": [{"name": "short dish name", "description": "one appetising sentence",
  "time_minutes": 30, "servings": 4, "uses": ["items from their list that this uses"],
  "missing": ["ingredients they would need to buy"], "steps": ["3 to 6 short steps"]}]}
Rules: build each idea mostly from their list; keep "missing" to at most 3 everyday items, and use []
when nothing is needed; assume salt, pepper, cooking oil and water are always available and never list
them as missing; write "uses" with the same wording as their list; keep steps short and practical."""


def meal_ideas(body):
    key = conf.SETTINGS.get("anthropic_api_key")
    if not key:
        raise ValueError("Meal ideas are turned off. Add a Claude API key in Settings.")
    pantry = [str(i.get("text", "")).strip() for i in get_state().get("pantry", [])]
    pantry = [p for p in pantry if p][:150]
    if not pantry:
        raise ValueError("Add some food to the pantry list first.")
    meal = body.get("meal") if body.get("meal") in ("breakfast", "lunch", "dinner") else "dinner"
    count = max(1, min(int(body.get("count") or 3), 5))
    people = max(1, len(conf.SETTINGS["members"]))
    notes = str(body.get("notes") or "").strip()[:300]
    prompt = ("Food we have at home:\n" + "\n".join(f"- {p}" for p in pantry) +
              f"\n\nSuggest {count} different {meal} ideas for {people} "
              f"{'person' if people == 1 else 'people'}." + (f"\nAlso: {notes}" if notes else ""))
    text = ask_claude(key, conf.SETTINGS.get("ai_model") or "claude-haiku-5-5", MEAL_SYSTEM, prompt)
    try:
        data = json.loads(text[text.index("{"): text.rindex("}") + 1])
        raw = data["ideas"]
    except (ValueError, KeyError, TypeError):
        print(f"[hearth] couldn't read meal ideas reply: {text[:300]!r}", file=sys.stderr)
        raise ValueError("Claude's answer came back garbled. Try again.")

    def strs(v, n):
        return [str(x).strip()[:80] for x in (v if isinstance(v, list) else []) if str(x).strip()][:n]
    ideas = []
    for it in raw[:count]:
        if not isinstance(it, dict) or not it.get("name"):
            continue
        try:
            minutes = int(it.get("time_minutes") or 0)
        except (TypeError, ValueError):
            minutes = 0
        ideas.append({"name": str(it["name"]).strip()[:80], "description": str(it.get("description", "")).strip()[:240],
                      "time_minutes": minutes, "uses": strs(it.get("uses"), 15),
                      "missing": strs(it.get("missing"), 5), "steps": strs(it.get("steps"), 8)})
    if not ideas:
        raise ValueError("Claude didn't come up with anything. Try again or add more food.")
    return {"ideas": ideas, "meal": meal}


# ---------- snap a flyer: photos, PDFs and emails -> events (uses Claude) ----------

IMPORT_SYSTEM = """You read flyers, school notices, sports schedules, emails and screenshots and pull out calendar events.
Reply with JSON only (no markdown, no commentary) in exactly this shape:
{"events": [{"title": "short title", "date": "YYYY-MM-DD", "start": "HH:MM" or null, "end": "HH:MM" or null,
  "location": "place or empty string", "who": "one of the family names, or Everyone"}]}
Rules:
- One entry per occurrence: a practice listed on four dates is four entries. At most 40 entries.
- Use 24-hour times. Use null for start and end when there is no time (an all-day event).
- Work out relative or partial dates from today's date; when the year is missing, pick the next upcoming date.
- Include deadlines as all-day events whose title starts with "Due: ".
- Keep titles short and specific, e.g. "Soccer game vs. Eagles" or "Picture day".
- Set "who" to a family member only when the text clearly refers to that person; otherwise use "Everyone".
- If there are no events, reply {"events": []}."""


IMAGE_TYPES = ("image/jpeg", "image/png", "image/webp", "image/gif")


TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


def import_events(body):
    key = conf.SETTINGS.get("anthropic_api_key")
    if not key:
        raise ValueError("Importing needs Claude. Add a Claude API key in Settings.")
    content = []
    image = body.get("image")
    if image:
        if image.get("media_type") not in IMAGE_TYPES or not image.get("data"):
            raise ValueError("That kind of image isn't supported. Try a JPEG or PNG photo.")
        content.append({"type": "image", "source": {"type": "base64", "media_type": image["media_type"], "data": image["data"]}})
    if body.get("pdf"):
        content.append({"type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": body["pdf"]}})
    text = str(body.get("text") or "").strip()[:30000]
    if text:
        content.append({"type": "text", "text": "Text to read:\n" + text})
    if not content:
        raise ValueError("Add a photo, a PDF or some text first.")
    names = [m["name"] for m in conf.SETTINGS["members"]]
    today = dt.date.today()
    content.append({"type": "text", "text": f"Today is {today:%A, %B %d, %Y}. Family members: "
                    f"{', '.join(names) if names else 'none listed'}. List the events."})
    reply = ask_claude(key, conf.SETTINGS.get("ai_model") or "claude-haiku-5-5", IMPORT_SYSTEM, content, 4000)
    try:
        raw = json.loads(reply[reply.index("{"): reply.rindex("}") + 1])["events"]
    except (ValueError, KeyError, TypeError):
        print(f"[hearth] couldn't read import reply: {reply[:300]!r}", file=sys.stderr)
        raise ValueError("Claude's answer came back garbled. Try again.")
    events = []
    for ev in raw if isinstance(raw, list) else []:
        if not isinstance(ev, dict):
            continue
        title = str(ev.get("title") or "").strip()[:100]
        try:
            date = dt.date.fromisoformat(str(ev.get("date")))
        except ValueError:
            continue
        if not title:
            continue
        start = str(ev.get("start") or "")
        end = str(ev.get("end") or "")
        start = start if TIME_RE.match(start) else ""
        end = end if start and TIME_RE.match(end) else ""
        who = ev.get("who") if ev.get("who") in names else EVERYONE
        events.append({"title": title, "date": date.isoformat(), "start": start, "end": end,
                       "location": str(ev.get("location") or "").strip()[:100], "who": who})
    return {"events": events[:40]}


# ---------- recipe database (optional, uses Spoonacular) ----------

def spoon_get(key, path, params):
    req = urllib.request.Request(f"{SPOON_URL}{path}?{urlencode(params)}",
                                 headers={"x-api-key": key, "User-Agent": "Hearth/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read())
    except urllib.error.HTTPError as exc:
        print(f"[hearth] Spoonacular error {exc.code} on {path}", file=sys.stderr)
        if exc.code == 401:
            raise ValueError("Spoonacular didn't accept that API key. Check it was copied completely.")
        if exc.code == 402:
            raise ValueError("Today's free recipe searches are used up. They reset every day, "
                             "and recipes you've already found still show.")
        if exc.code == 429:
            raise ValueError("Too many searches at once. Wait a few seconds and try again.")
        raise ValueError(f"The recipe service returned an error ({exc.code}). Try again in a minute.")
    except (urllib.error.URLError, TimeoutError, OSError):
        raise ValueError("Couldn't reach the recipe service. Check the server's internet connection.")
    except ValueError:
        raise ValueError("The recipe service sent back something unreadable. Try again.")


MEAL_DISH_TYPES = {
    "breakfast": {"breakfast", "brunch", "morning meal"},
    "lunch": {"lunch", "main course", "main dish", "salad", "soup", "sandwich"},
    "dinner": {"dinner", "main course", "main dish", "soup"},
}


def find_recipes(body):
    key = conf.SETTINGS.get("spoonacular_api_key")
    if not key:
        raise ValueError("The recipe database is turned off. Add a Spoonacular API key in Settings.")
    pantry = [str(i.get("text", "")).strip() for i in get_state().get("pantry", [])]
    pantry = [p for p in pantry if p][:40]
    if not pantry:
        raise ValueError("Add some food to the pantry list first.")
    meal = body.get("meal") if body.get("meal") in MEAL_DISH_TYPES else "dinner"
    cache_key = tuple(sorted(p.lower() for p in pantry))
    hit = recipe_cache.get(cache_key)
    if hit and time.time() - hit[0] < 6 * 3600:
        found, details = hit[1]
    else:
        found, details = search_spoonacular(key, pantry)
        recipe_cache[cache_key] = (time.time(), (found, details))
    want = MEAL_DISH_TYPES[meal]
    ideas = []
    for r in found:
        info = details.get(r["id"], {})
        steps = [st.get("step", "").strip() for block in (info.get("analyzedInstructions") or [])[:1]
                 for st in block.get("steps", [])]
        if not steps and info.get("instructions"):
            plain = re.sub(r"<[^>]+>", " ", info["instructions"])
            steps = [t.strip() for t in re.split(r"(?<=[.!?])\s+", plain) if t.strip()]
        dish_types = {d.lower() for d in info.get("dishTypes") or []}
        ideas.append({
            "name": str(r.get("title", "Recipe"))[:100],
            "image": r.get("image") or info.get("image") or "",
            "time_minutes": int(info.get("readyInMinutes") or 0),
            "servings": int(info.get("servings") or 0),
            "uses": [u.get("name", "") for u in r.get("usedIngredients", [])][:15],
            "missing": [m.get("name", "") for m in r.get("missedIngredients", [])][:10],
            "ingredients": [x.get("original", "") for x in info.get("extendedIngredients", [])][:40],
            "steps": [st[:500] for st in steps if st][:25],
            "source_name": info.get("sourceName") or "Spoonacular",
            "source_url": info.get("sourceUrl") or info.get("spoonacularSourceUrl") or "",
            "_fits": bool(dish_types & want),
        })
    ideas.sort(key=lambda x: (not x["_fits"], len(x["missing"])))
    for idea in ideas:
        idea.pop("_fits")
    return {"ideas": ideas[:6], "meal": meal, "source": "spoonacular"}


def search_spoonacular(key, pantry):
    """One search (about 5 quota points) serves breakfast, lunch and dinner."""
    found = spoon_get(key, "/recipes/findByIngredients", {
        "ingredients": ",".join(pantry), "number": 10, "ranking": 2, "ignorePantry": "true"})
    if not found:
        raise ValueError("No recipes matched. Try adding a few more ingredients.")
    ids = ",".join(str(r["id"]) for r in found)
    details = {i["id"]: i for i in spoon_get(key, "/recipes/informationBulk", {"ids": ids, "includeNutrition": "false"})}
    return found, details
