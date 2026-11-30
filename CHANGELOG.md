# Changelog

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
