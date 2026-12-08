# Changelog

## Unreleased

- **Photo screensaver:** add a few of your own photos (straight from your phone) in Settings → Photo screensaver. When nobody has touched the wall screen for a while (5 minutes to start with), it shows them one by one with the time in the corner; a tap goes back. Photos are shrunk on the phone before uploading and kept in the data folder on the server (`photos/` next to `data.json`, so `/config/photos` in Docker). Adding or removing photos needs the Settings PIN, if one is set. Photos aren't part of the backup file.
- **Move list items:** the ⇄ button on any list item moves it to another list, or to a new temporary list (for example, things to pick up at a different store). A temporary list is marked *temp* and goes away by itself once it's empty, so moving its last item back to Groceries or clearing it tidies up.
- **Chore list:** add each chore once on the new 📋 Chore list tab, then assign it to one or more people. Each person ticks off their own copy and can have their own days. Existing chores are moved into the list automatically.
- **Full-week chores:** a chore can give its stars only once a week, when it's done on every day it's assigned. Missed ticks can be fixed from the chore's ⋯ menu.
- **Chores on the calendar:** the Day view shows each person's chores still left that day, and they can be ticked off there.
- Clearer day picker: picked days are orange with a ✓, with a line saying which days are picked.
- **For developers:** the code is split into smaller files. The page's styles and scripts moved from `static/index.html` into `static/css/` and `static/js/` (one file per screen), and the server moved from `server.py` into the `hearth/` package. `python server.py` still starts it, and the Docker image now copies `hearth/` too. Nothing changes for families.

## 1.3.1 (2026-11-30)

- Fixed: events from linked (Google, iCloud, Outlook) calendars didn't show in months more than about 4 months away from today. Hearth now asks only for the dates on screen.

## 1.3.0 (2026-11-30)

- **Install as an app:** Hearth can be installed on phones, tablets and computers, and opens full-screen with its own icon. Settings has an Install button (Android/Chrome/Edge) and Add to Home Screen steps for iPhone and iPad. Includes the manifest and app icons, plus support for notched screens.
- **Backup and restore:** Settings → Backup downloads everything to one file and can restore it. Both need the Settings PIN, if one is set. Restoring keeps a safety copy of the previous data and keeps everyone signed in.

## 1.2.3 (2026-11-22)

- "Report a problem" and "Suggest an idea" links at the bottom of Settings open a GitHub issue with your version filled in. The wall screen shows the address instead, since it can't open other sites.
- GitHub issue forms for bug reports and ideas.

## 1.2.2 (2026-11-22)

- The bottom of Settings shows which version of Hearth is running.

## 1.2.1 (2026-11-22)

- Screens keep their scroll position when something changes (adding stars, changing a setting, ticking a chore, or an update from another device) instead of jumping back to the top.

## 1.2.0 (2026-11-22)

- **Sign-in for away from home:** an optional family password, set in Settings. Choose "Away from home" (the default), "Every device" or "Off". Devices stay signed in for 6 months. Settings shows the signed-in devices and can sign out the others.
- Works behind Nginx Proxy Manager, Cloudflare and similar proxies. Forwarded addresses are trusted only from a proxy on your own network, and an unknown forwarded visitor counts as away.
- Wrong passwords are limited (8 per address and 50 overall per 15 minutes). Session cookies are HttpOnly, and Secure over HTTPS.
- Signing out also clears the copy of the calendar kept in that browser.

## 1.1.0 (2026-11-22)

- **Star rewards:** chores earn stars (none, 1, 2, 3 or 5). Kids spend them on rewards you set up, with ideas to start from. Parents can give or take bonus stars. Spending and editing rewards need the Settings PIN, if one is set.
- **Snap a flyer:** turn a photo, PDF or pasted email into events with Claude, review and edit them, then add them in one tap.
- **Day view:** one column per person for a single day, plus tonight's dinner. It can also be chosen as the start screen.
- Settings: the Claude section now covers both meal ideas and importing.

## 1.0.0 (2026-11-22)

First public release.

- Week, month and agenda calendar views with a color for each person
- Linked Google, iCloud and Outlook calendars (read-only ICS links), with a refresh button and an adjustable check interval
- Events added on the screen or from any phone on the home Wi-Fi
- Chore chart with repeating chores and daily check-offs
- Shared lists (groceries, to-dos, anything else)
- Weekly meal planner; tonight's dinner shows on the calendar
- Pantry list with optional recipe search (Spoonacular) and optional Claude meal ideas
- First-run setup screens and an in-app Settings page; no config files
- Optional settings PIN
- MariaDB/MySQL storage (creates its own database), or plain JSON files
- Keeps working from its last copy if the server or database goes down
- Weather, night mode, text size, auto-return to today
- Multi-arch Docker image (amd64 + arm64) and an Unraid template
