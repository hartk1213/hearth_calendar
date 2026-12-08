/* Hearth: Settings screens, first-run setup, backup, sign-in and PIN. */
"use strict";

/* ---------- settings (everything is set up in the app) ---------- */
const PALETTE = ["#e07a5f", "#3d85c6", "#81b29a", "#f2a541", "#9b5de5", "#e85d9e", "#2a9d8f", "#6c757d", "#d62828", "#4361ee"];
let PIN = "";
function applyScale() { document.documentElement.style.zoom = CFG.ui_scale && CFG.ui_scale !== 1 ? CFG.ui_scale : ""; }
function applyConfig(cfg) {
  const old = CFG; CFG = cfg;
  if (!API.demo) cache.set("cfg", cfg);
  applyScale(); document.title = CFG.title || "Hearth";
  if (old && (old.latitude !== cfg.latitude || old.longitude !== cfg.longitude || old.temperature_unit !== cfg.temperature_unit)) {
    WX = null; $("#weather").replaceChildren(); loadWeather();
  }
}
async function settingsCall(method, path, body) {
  if (API.demo) return demoSettingsCall(method, path, body);
  if (API.offline) throw new Error("Can't reach the Hearth server right now.");
  for (let tries = 0; ; tries++) {
    let r;
    try {
      const raw = body instanceof Blob;  // a photo is sent as it is
      r = await fetch(path, { method, headers: { "Content-Type": raw ? (body.type || "application/octet-stream") : "application/json", "X-Hearth-Pin": PIN },
        body: raw ? body : (body ? JSON.stringify(body) : undefined) });
    } catch { throw new Error("Can't reach the Hearth server right now."); }
    const j = await r.json().catch(() => ({}));
    if (r.status === 403 && j.error === "pin") {
      if (!(await askPin(tries > 0))) throw new Error("cancelled");
      continue;
    }
    if (!r.ok) throw new Error(j.error || "Something went wrong. Try again.");
    applyConfig(j.config);
    return j;
  }
}
async function saveSettings(changes) {
  try { await settingsCall("PUT", "api/settings", changes); render(); return true; }
  catch (e) { if (e.message !== "cancelled") toast(e.message); return false; }
}
function askPin(wrong) {
  return new Promise(resolve => {
    const inp = h("input", { type: "password", inputmode: "numeric", autocomplete: "off", placeholder: "PIN" });
    let done = false;
    const finish = ok => { if (done) return; done = true; if (ok) PIN = inp.value; closeModal("pinmodal"); resolve(ok); };
    openModal(wrong ? "That PIN didn't work" : "Enter the PIN", h("div", {},
      h("p", { class: "muted" }, "Settings are locked. Enter the PIN to make changes."), inp),
      [["Cancel", "", () => finish(false)], ["Unlock", "primary", () => { if (!inp.value) return false; finish(true); }]],
      "pinmodal", () => finish(false));
    inp.addEventListener("keydown", e => { if (e.key === "Enter" && inp.value) finish(true); });
    setTimeout(() => inp.focus(), 50);
  });
}
function demoSettingsCall(method, path, body) {
  return new Promise((resolve, reject) => {
    if (path.includes("photos")) return reject(new Error("The demo can't keep photos. On your own Hearth server, they're saved there."));
    if (method === "POST") return reject(new Error("The demo can't link real calendars. On your own Hearth server, this checks the link and adds it."));
    const c = JSON.parse(JSON.stringify(CFG));
    const m = path.match(/calendars\/(.+)$/);
    if (m) {
      if (method === "DELETE") c.calendars = c.calendars.filter(x => x.id !== m[1]);
      else { const x = c.calendars.find(x => x.id === m[1]); if (x) { x.member = body.member; x.label = body.label || x.label; } }
    } else {
      if ("members" in body) {
        const r = body.renames || {};
        c.calendars.forEach(x => { x.member = r[x.member] || x.member; if (x.member !== EVERYONE && !body.members.some(p => p.name === x.member)) x.member = EVERYONE; });
        c.members = body.members;
      }
      if ("pin" in body) c.pin = !!body.pin;
      for (const k of ["setup_done", "title", "week_start", "default_view", "ui_scale", "idle_reset_minutes", "temperature_unit", "night_mode", "screensaver", "latitude", "longitude", "place"])
        if (k in body) c[k] = body[k];
      if ("latitude" in body && body.latitude == null) { c.latitude = c.longitude = null; c.place = ""; }
    }
    applyConfig(c); resolve({ config: c });
  });
}
const sect = (title, sub, ...body) => h("section", { class: "sect" }, h("h3", {}, title), sub ? h("p", { class: "sub" }, sub) : null, body);
const errMsg = (el, e) => { if (e.message !== "cancelled") { el.className = "status err"; el.textContent = e.message; } };

function renderSettings(m) {
  m.append(h("div", { class: "toolbar" }, h("h2", {}, "Settings"), h("div", { class: "spacer" }),
    CFG.pin ? h("span", { class: "muted small" }, "🔒 Locked with a PIN") : null));
  const wrap = h("div", { class: "settings" },
    sect("Family", "Everyone who gets a color on the calendar and a column on the chore chart.", familyEditor()),
    sect("Linked calendars", "Show events from Google, iPhone or Outlook calendars. They update by themselves every few minutes.", calendarEditor()),
    sect("Weather", "Shown next to the clock.", weatherEditor()),
    sect("Display", null, displayEditor()),
    sect("Photo screensaver", "When nobody has touched the wall screen for a while, it shows your photos one by one. Tap anywhere to go back.", photosEditor()),
    sect("Recipe database (optional)", "Finds real recipes, with photos and full steps, that use the food in your pantry list. Uses Spoonacular; their free plan covers a handful of searches a day, and Hearth remembers results for a few hours so repeat searches are free.", recipesEditor()),
    sect("Claude AI (optional)", "Adds \ud83d\udcf7 Import on the calendar (turn photos of flyers, PDFs and emails into events) and meal ideas from your pantry. It needs a Claude API key; Anthropic bills the account each time you use it.", aiEditor()),
    sect("Lock settings", "Set a PIN so nobody changes these settings by accident from the wall screen. Chores, lists and events still work without it.", pinEditor()),
    sect("Install as an app", "Put Hearth on your phone or tablet's home screen. It opens full-screen, without the browser's address bar.", installEditor()),
    API.demo ? null : sect("Backup", "Save everything (family, calendars, chores, stars, lists, meals and settings) to a file, or bring it back from one.", backupEditor()),
    API.demo ? null : sect("Sign-in for away from home", "Ask for a family password when Hearth is opened from outside your home Wi-Fi, for example through your own web address. The wall screen and devices at home don't need it.", authEditor()));
  if (!API.demo && location.host) wrap.append(sect("Use it from your phone", null,
    h("p", {}, "On any phone or computer on your home Wi-Fi, open ", h("b", {}, `http://${location.host}`), " to add groceries, tick off chores or link calendars.")));
  if (CFG.version) wrap.append(aboutFooter());
  m.append(wrap);
}
function aboutFooter() {
  // Links to report problems or suggest ideas on GitHub. The wall screen can't
  // leave the app (no back button), so it shows the address instead.
  const base = CFG.project_url || "https://github.com/hartk1213/hearth_calendar";
  const v = encodeURIComponent(CFG.version || "");
  const bug = `${base}/issues/new?template=bug_report.yml&version=${v}`;
  const idea = `${base}/issues/new?template=feature_request.yml&version=${v}`;
  const links = KIOSK
    ? h("p", { class: "muted small" }, "Found a problem or have an idea? Open ", h("b", {}, base.replace("https://", "") + "/issues"), " on your phone.")
    : h("p", { class: "about-links" },
        h("a", { href: bug, target: "_blank", rel: "noopener" }, "\ud83d\udc1e Report a problem"),
        h("a", { href: idea, target: "_blank", rel: "noopener" }, "\ud83d\udca1 Suggest an idea"),
        h("a", { href: base, target: "_blank", rel: "noopener" }, "Hearth on GitHub"));
  return h("div", { class: "about" }, links, h("p", { class: "muted small version" }, `Hearth version ${CFG.version}`));
}
function summaryFor(name) {
  const c = (CFG.calendars || []).filter(x => x.member === name).length;
  const ch = STATE.chores.filter(x => x.member === name).length;
  return `${c} linked calendar${c === 1 ? "" : "s"} · ${ch} chore${ch === 1 ? "" : "s"}`;
}
function familyEditor() {
  const box = h("div", {});
  if (!members().length) box.append(h("p", { class: "muted" }, "No one added yet."));
  for (const mm of members()) box.append(h("div", { class: "srow" }, avatar(mm.name, true),
    h("div", { class: "grow" }, h("b", {}, mm.name), h("div", { class: "muted small" }, summaryFor(mm.name))),
    h("button", { class: "btn", onclick: () => editMember(mm) }, "Edit")));
  box.append(h("div", { class: "srow-actions" }, h("button", { class: "btn primary", onclick: () => editMember() }, "+ Add a person")));
  return box;
}
function editMember(mm) {
  const name = h("input", { value: mm ? mm.name : "", placeholder: "Name", maxlength: 24 });
  let color = mm ? mm.color : PALETTE.find(c => !members().some(x => x.color === c)) || PALETTE[0];
  const sw = h("div", { class: "swatches" }, PALETTE.map(c => {
    const b = h("button", { type: "button", class: "swatch" + (c === color ? " on" : ""), style: `background:${c}`, "aria-label": "Color " + c,
      onclick: () => { color = c; sw.querySelectorAll(".swatch").forEach(x => x.classList.toggle("on", x === b)); } });
    return b;
  }));
  const status = h("div", { class: "status" });
  const save = () => {
    const n = name.value.trim();
    if (!n) { status.className = "status err"; status.textContent = "Type a name."; return false; }
    const list = members().map(x => ({ ...x })), renames = {};
    if (mm) { const x = list.find(x => x.name === mm.name); x.name = n; x.color = color; if (n !== mm.name) renames[mm.name] = n; }
    else list.push({ name: n, color });
    settingsCall("PUT", "api/settings", { members: list, renames })
      .then(() => { closeModal(); if (Object.keys(renames).length) renameInState(renames); else render(); })
      .catch(e => errMsg(status, e));
    return false;
  };
  name.addEventListener("keydown", e => { if (e.key === "Enter") save(); });
  const actions = [];
  if (mm) actions.push(["Remove", "danger", () => { setTimeout(() => confirmRemoveMember(mm), 0); }]);
  actions.push(["Cancel", "", () => {}], ["Save", "primary", save]);
  openModal(mm ? `Edit ${mm.name}` : "Add a person", h("div", {}, field("Name", name), field("Color", sw), status), actions);
  if (!mm) setTimeout(() => name.focus(), 50);
}
function renameInState(map) {
  commit(s => {
    for (const c of s.chores) if (map[c.member]) c.member = map[c.member];
    for (const e of s.events) if (map[e.member]) e.member = map[e.member];
  });
}
function confirmRemoveMember(mm) {
  openModal(`Remove ${mm.name}?`, h("p", {}, "Their chores and events will be moved to “Everyone”, and so will any calendars linked to them."),
    [["Cancel", "", () => {}], ["Remove", "primary", () => {
      settingsCall("PUT", "api/settings", { members: members().filter(x => x.name !== mm.name) })
        .then(() => renameInState({ [mm.name]: EVERYONE }))
        .catch(e => { if (e.message !== "cancelled") toast(e.message); });
    }]]);
}
function calendarEditor() {
  const box = h("div", {}), cals = CFG.calendars || [];
  if (!cals.length) box.append(h("p", { class: "muted" }, "No calendars linked yet."));
  for (const c of cals) box.append(h("div", { class: "srow" }, avatar(c.member),
    h("div", { class: "grow" }, h("b", {}, c.label), h("div", { class: "muted small" }, `${c.member} · ${c.hint}`)),
    h("button", { class: "btn", onclick: () => editCalendar(c) }, "Edit")));
  box.append(h("div", { class: "srow-actions" }, h("button", { class: "btn primary", onclick: () => addCalendar() }, "+ Link a calendar")));
  return box;
}
function addCalendar() {
  const who = memberSelect((members()[0] || {}).name || EVERYONE);
  const url = h("input", { type: "url", placeholder: "Paste the calendar link here", autocomplete: "off", autocapitalize: "off", spellcheck: "false" });
  const label = h("input", { placeholder: "e.g. Work, School, Soccer (optional)", maxlength: 40 });
  const status = h("div", { class: "status" });
  const help = h("details", { class: "help" }, h("summary", {}, "Where do I find the link?"), h("ul", {},
    h("li", {}, h("b", {}, "Google Calendar: "), "on a computer, go to calendar.google.com, open ⚙ Settings, click the calendar's name on the left, scroll to “Integrate calendar” and copy the “Secret address in iCal format”."),
    h("li", {}, h("b", {}, "iPhone / iCloud: "), "in the Calendar app, tap Calendars, tap ⓘ next to the calendar, turn on “Public Calendar”, then tap Share Link and Copy."),
    h("li", {}, h("b", {}, "Outlook: "), "on outlook.com, open ⚙ Settings → Calendar → Shared calendars → Publish a calendar, choose the calendar and “Can view all details”, click Publish and copy the ICS link.")));
  const tip = !API.demo && location.host ? h("p", { class: "muted small" }, `Tip: links are easiest to paste from your phone or computer. Open http://${location.host} there.`) : null;
  let busy = false;
  openModal("Link a calendar", h("div", {}, field("Whose calendar is it?", who), field("Calendar link", url), help, field("Name", label), tip, status),
    [["Cancel", "", () => {}], ["Link calendar", "primary", () => {
      if (busy) return false;
      if (!url.value.trim()) { status.className = "status err"; status.textContent = "Paste the calendar link first."; return false; }
      busy = true; status.className = "status"; status.textContent = "Checking the link…";
      settingsCall("POST", "api/calendars", { member: who.value, url: url.value.trim(), label: label.value })
        .then(j => { closeModal(); toast(`Linked “${j.calendar.label}” (${j.calendar.events} events)`); render(); loadFeeds(); })
        .catch(e => { busy = false; if (e.message === "cancelled") status.textContent = ""; else errMsg(status, e); });
      return false;
    }]]);
  setTimeout(() => url.focus(), 50);
}
function editCalendar(c) {
  const who = memberSelect(c.member), label = h("input", { value: c.label, maxlength: 40 }), status = h("div", { class: "status" });
  let armed = false;
  const done = () => { closeModal(); render(); loadFeeds(); };
  openModal("Edit calendar", h("div", {}, h("p", { class: "muted small" }, c.hint), field("Whose calendar", who), field("Name", label), status), [
    ["Unlink", "danger", () => {
      if (!armed) { armed = true; status.className = "status err"; status.textContent = "Tap Unlink again to remove it from Hearth. Nothing is deleted from Google, iCloud or Outlook."; return false; }
      settingsCall("DELETE", `api/calendars/${c.id}`).then(done).catch(e => errMsg(status, e));
      return false;
    }],
    ["Cancel", "", () => {}],
    ["Save", "primary", () => { settingsCall("PUT", `api/calendars/${c.id}`, { member: who.value, label: label.value }).then(done).catch(e => errMsg(status, e)); return false; }]]);
}
function weatherEditor() {
  const box = h("div", {});
  box.append(CFG.latitude != null
    ? h("div", { class: "srow" }, h("div", { class: "grow" }, h("b", {}, CFG.place || `${(+CFG.latitude).toFixed(2)}, ${(+CFG.longitude).toFixed(2)}`), h("div", { class: "muted small" }, "Weather location")),
        h("button", { class: "btn", onclick: () => saveSettings({ latitude: null, longitude: null }) }, "Turn off"))
    : h("p", { class: "muted" }, "No location set, so the weather is hidden."));
  const q = h("input", { placeholder: "Search for your town or city" }), results = h("div", { class: "results" });
  const go = async () => {
    const t = q.value.trim(); if (!t) return;
    results.replaceChildren(h("p", { class: "muted small" }, "Searching…"));
    try {
      const j = await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(t)}&count=5&language=en&format=json`)).json();
      const list = j.results || [];
      results.replaceChildren(...(list.length ? list.map(r => {
        const place = [r.name, r.admin1, r.country_code].filter(Boolean).join(", ");
        return h("button", { class: "btn result", onclick: () => saveSettings({ latitude: r.latitude, longitude: r.longitude, place }) }, place);
      }) : [h("p", { class: "muted small" }, "No places found. Try just the city name.")]));
    } catch { results.replaceChildren(h("p", { class: "status err" }, "Couldn't search right now. Check the internet connection.")); }
  };
  q.addEventListener("keydown", e => { if (e.key === "Enter") go(); });
  box.append(h("div", { class: "add-row" }, q, h("button", { class: "btn", onclick: go }, "Search")), results,
    h("div", { class: "srow" }, h("div", { class: "grow" }, "Temperature"),
      seg([["fahrenheit", "°F"], ["celsius", "°C"]], CFG.temperature_unit || "fahrenheit", v => saveSettings({ temperature_unit: v }))));
  return box;
}
function displayEditor() {
  const title = h("input", { value: CFG.title || "", maxlength: 60 });
  title.addEventListener("change", () => saveSettings({ title: title.value }));
  const nm = CFG.night_mode;
  const hourSel = (v, on) => {
    const s = h("select", {}, [...Array(24)].map((_, i) => h("option", { value: i }, new Date(2000, 0, 1, i).toLocaleTimeString([], { hour: "numeric" }))));
    s.value = v; s.addEventListener("change", () => on(+s.value)); return s;
  };
  return h("div", { class: "sgrid" },
    h("label", {}, "Calendar name"), title,
    h("label", {}, "Text size"), seg([[0.9, "Small"], [1, "Normal"], [1.25, "Large"], [1.5, "Huge"]], CFG.ui_scale || 1, v => saveSettings({ ui_scale: v })),
    h("label", {}, "Week starts on"), seg([[0, "Sunday"], [1, "Monday"]], CFG.week_start || 0, v => saveSettings({ week_start: v })),
    h("label", {}, "Start screen"), seg([["day", "Day"], ["week", "Week"], ["month", "Month"], ["agenda", "Agenda"]], CFG.default_view || "week", v => saveSettings({ default_view: v })),
    h("label", {}, "Check calendars every"), seg([[2, "2 min"], [5, "5 min"], [10, "10 min"], [30, "30 min"]], CFG.refresh_minutes || 10, v => saveSettings({ refresh_minutes: v })),
    h("label", {}, "Go back to today after"), seg([[1, "1 min"], [3, "3 min"], [10, "10 min"]], CFG.idle_reset_minutes || 3, v => saveSettings({ idle_reset_minutes: v })),
    h("label", {}, "Dark screen at night"), h("div", {},
      seg([["on", "On"], ["off", "Off"]], nm ? "on" : "off", v => saveSettings({ night_mode: v === "on" ? { start: 22, end: 6 } : null })),
      nm ? h("div", { class: "row", style: "margin-top:10px" },
        field("From", hourSel(nm.start, v => saveSettings({ night_mode: { start: v, end: nm.end } }))),
        field("Until", hourSel(nm.end, v => saveSettings({ night_mode: { start: nm.start, end: v } })))) : null));
}
function recipesEditor() {
  if (CFG.recipes_enabled) return h("div", { class: "srow" },
    h("div", { class: "grow" }, h("b", {}, "Turned on"), h("div", { class: "muted small" }, `Spoonacular key ${CFG.recipes_key_hint}`)),
    h("button", { class: "btn danger", onclick: () => saveSettings({ spoonacular_api_key: "" }).then(ok => { if (ok) toast("Recipe database turned off"); }) }, "Turn off"));
  const key = h("input", { type: "password", placeholder: "Paste your Spoonacular API key", autocomplete: "off" });
  const status = h("div", { class: "status" });
  let busy = false;
  const go = () => {
    if (busy || !key.value.trim()) return;
    busy = true; status.className = "status"; status.textContent = "Checking the key\u2026";
    settingsCall("PUT", "api/settings", { spoonacular_api_key: key.value.trim() })
      .then(() => { toast("Recipe database turned on"); render(); })
      .catch(e => { busy = false; errMsg(status, e); });
  };
  key.addEventListener("keydown", e => { if (e.key === "Enter") go(); });
  return h("div", {},
    h("div", { class: "add-row" }, key, h("button", { class: "btn primary", onclick: go }, "Turn on")), status,
    h("details", { class: "help" }, h("summary", {}, "How do I get a key?"), h("ol", {},
      h("li", {}, "On a computer, go to spoonacular.com/food-api and sign up for the free plan (no credit card)."),
      h("li", {}, "Open the Console, then Profile, where your API key is shown."),
      h("li", {}, "Copy it and paste it here."))));
}
function aiEditor() {
  if (CFG.ai_enabled) return h("div", {},
    h("div", { class: "srow" }, h("div", { class: "grow" }, h("b", {}, "Turned on"), h("div", { class: "muted small" }, `API key ${CFG.ai_key_hint}`)),
      h("button", { class: "btn danger", onclick: () => saveSettings({ anthropic_api_key: "" }).then(ok => { if (ok) toast("Claude features turned off"); }) }, "Turn off")),
    h("div", { class: "srow" }, h("div", { class: "grow" }, "Model"),
      seg([["claude-haiku-5-5", "Fast & cheap"], ["claude-sonnet-5-5", "Smarter"]], CFG.ai_model, v => saveSettings({ ai_model: v }))));
  const key = h("input", { type: "password", placeholder: "Paste your Claude API key (starts with sk-ant-)", autocomplete: "off" });
  const status = h("div", { class: "status" });
  let busy = false;
  const go = () => {
    if (busy || !key.value.trim()) return;
    busy = true; status.className = "status"; status.textContent = "Checking the key\u2026";
    settingsCall("PUT", "api/settings", { anthropic_api_key: key.value.trim() })
      .then(() => { toast("Claude features turned on"); render(); })
      .catch(e => { busy = false; errMsg(status, e); });
  };
  key.addEventListener("keydown", e => { if (e.key === "Enter") go(); });
  return h("div", {},
    h("div", { class: "add-row" }, key, h("button", { class: "btn primary", onclick: go }, "Turn on")), status,
    h("details", { class: "help" }, h("summary", {}, "How do I get a key?"), h("ol", {},
      h("li", {}, "On a computer, sign in to the Claude Console at platform.claude.com (this is separate from a Claude.ai subscription)."),
      h("li", {}, "Add a little prepaid credit under Billing."),
      h("li", {}, "Open API Keys, create a key named \u201cHearth\u201d, copy it and paste it here."))));
}
/* install as an app */
let installPrompt = null;
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installPrompt = e; if (UI.tab === "settings") render(); });
window.addEventListener("appinstalled", () => { installPrompt = null; toast("Hearth is installed"); if (UI.tab === "settings") render(); });
const isInstalled = () => matchMedia("(display-mode: standalone)").matches || matchMedia("(display-mode: fullscreen)").matches || navigator.standalone === true;
function installEditor() {
  if (isInstalled()) return h("p", {}, "✅ You're using Hearth as an installed app on this device.");
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const secure = window.isSecureContext;
  if (installPrompt) return h("button", { class: "btn primary", onclick: async () => {
    installPrompt.prompt();
    try { await installPrompt.userChoice; } catch {}
    installPrompt = null; render();
  } }, "📲 Install Hearth");
  if (ios) return h("ol", { class: "steps-list" },
    h("li", {}, "Open Hearth in ", h("b", {}, "Safari"), "."),
    h("li", {}, "Tap the ", h("b", {}, "Share"), " button (the square with an arrow)."),
    h("li", {}, "Choose ", h("b", {}, "Add to Home Screen"), ", then ", h("b", {}, "Add"), "."));
  return h("div", {},
    h("ol", { class: "steps-list" },
      h("li", {}, "Open Hearth in ", h("b", {}, "Chrome"), " (or Edge or Samsung Internet)."),
      h("li", {}, "Open the browser menu (", h("b", {}, "⋮"), ")."),
      h("li", {}, "Choose ", h("b", {}, "Install app"), " or ", h("b", {}, "Add to Home screen"), ".")),
    secure ? null : h("p", { class: "muted small" }, "Tip: for a true full-screen app, open Hearth through your https:// web address. Phones only install apps from secure addresses, so from a plain http:// address you'll get a home-screen shortcut that still shows the address bar."));
}

/* backup and restore */
async function downloadBackup(btn) {
  if (!(await requireParent())) return;
  btn.disabled = true;
  try {
    const r = await fetch("api/backup", { method: "POST", headers: { "X-Hearth-Pin": PIN } });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Couldn't make the backup.");
    const blob = await r.blob();
    const a = h("a", { href: URL.createObjectURL(blob), download: `hearth-backup-${ymd(new Date())}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast("Backup downloaded");
  } catch (e) { toast(e.message === "Failed to fetch" ? "Can't reach the Hearth server right now." : e.message); }
  btn.disabled = false;
}
function restoreBackup() {
  const input = h("input", { type: "file", accept: ".json,application/json", class: "hidden-file" });
  input.addEventListener("change", async () => {
    const file = input.files[0]; if (!file) return;
    let backup;
    try { backup = JSON.parse(await file.text()); } catch { toast("That file isn't a Hearth backup."); return; }
    if (!backup || backup.hearth_backup !== 1) { toast("That file isn't a Hearth backup."); return; }
    const when = backup.created ? new Date(backup.created).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "an unknown date";
    const who = ((backup.settings || {}).members || []).map(m => m.name).join(", ") || "no family members";
    const status = h("div", { class: "status" });
    openModal("Restore this backup?", h("div", {},
      h("p", {}, "From ", h("b", {}, when), ", with ", h("b", {}, who), "."),
      h("p", {}, "This ", h("b", {}, "replaces everything"), " in Hearth now: family, calendars, chores, stars, lists, meals and settings. A safety copy of what's here now is kept on the server."),
      h("p", { class: "muted small" }, "If the backup has a Settings PIN or family password, those come back too."), status),
      [["Cancel", "", () => {}], ["Restore", "primary", () => {
        (async () => {
          if (!(await requireParent())) return;
          status.className = "status"; status.textContent = "Restoring…";
          try {
            const r = await fetch("api/restore", { method: "POST", headers: { "Content-Type": "application/json", "X-Hearth-Pin": PIN }, body: JSON.stringify(backup) });
            const j = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(j.error || "Restoring failed. Nothing was changed.");
            try { for (const k of Object.keys(localStorage)) if (k.startsWith("hearth-")) localStorage.removeItem(k); } catch {}
            closeModal(); toast("Backup restored");
            setTimeout(() => location.reload(), 600);
          } catch (e) { status.className = "status err"; status.textContent = e.message; }
        })();
        return false;
      }]]);
  });
  document.body.append(input); input.click(); setTimeout(() => input.remove(), 60000);
}
function backupEditor() {
  return h("div", {},
    h("div", { class: "row-btns" },
      h("button", { class: "btn primary", onclick: e => downloadBackup(e.currentTarget) }, "⬇ Download backup"),
      h("button", { class: "btn", onclick: restoreBackup }, "Restore from a backup…")),
    h("p", { class: "muted small" }, "The backup file includes your linked calendar addresses and API keys, so keep it somewhere private. Signed-in devices aren't included, so nobody gets signed out."));
}
function authEditor() {
  const where = h("p", { class: "muted small" }, CFG.at_home
    ? "\ud83c\udfe0 This device is on your home network."
    : "\ud83c\udf0d This device is connecting from outside your home network.");
  const signOutHere = CFG.signed_in ? h("button", { class: "btn", onclick: async () => {
      try { await fetch("api/logout", { method: "POST" }); } catch {}
      try { for (const k of Object.keys(localStorage)) if (k.startsWith("hearth-")) localStorage.removeItem(k); } catch {}
      location.reload();
    } }, "Sign out of this device") : null;
  if (!CFG.auth_set) return h("div", {}, where,
    h("button", { class: "btn primary", onclick: () => setFamilyPassword(true) }, "Set a family password"));
  const sessions = CFG.sessions || [];
  return h("div", {}, where,
    h("div", { class: "srow" }, h("div", { class: "grow" }, "Ask for the password on"),
      seg([["away", "Away from home"], ["always", "Every device"], ["off", "Off"]], CFG.auth_mode, v => {
        if (v === "always") openModal("Ask on every device?", h("p", {}, "The wall screen and phones at home will also need the password, once each. Phones and screens stay signed in."),
          [["Cancel", "", () => {}], ["Yes", "primary", () => { saveSettings({ auth_mode: v }); }]]);
        else saveSettings({ auth_mode: v });
      })),
    h("div", { class: "srow" }, h("div", { class: "grow" }, h("b", {}, `${sessions.length} signed-in device${sessions.length === 1 ? "" : "s"}`),
      h("div", { class: "muted small" }, sessions.slice(-4).map(x => `${x.label} (since ${parseYmd(x.created).toLocaleDateString([], { month: "short", day: "numeric" })})`).join(", ") || "None yet")),
      sessions.length ? h("button", { class: "btn", onclick: () => saveSettings({ sign_out_all: true }).then(ok => { if (ok) toast("Other devices signed out"); }) }, "Sign out others") : null),
    h("div", { class: "row-btns", style: "margin-top:12px" },
      h("button", { class: "btn", onclick: () => setFamilyPassword(false) }, "Change password"), signOutHere));
}
function setFamilyPassword(first) {
  const a = h("input", { type: "password", autocomplete: "new-password", placeholder: "At least 6 characters" });
  const b = h("input", { type: "password", autocomplete: "new-password", placeholder: "Type it again" });
  const status = h("div", { class: "status" });
  openModal(first ? "Set a family password" : "Change the family password", h("div", {},
    h("p", { class: "muted" }, first
      ? "Anyone opening Hearth from outside your home Wi-Fi will need this password. Pick something the family can remember but strangers can't guess."
      : "Every other signed-in device will need the new password."),
    field("Password", a), field("Again", b), status),
    [["Cancel", "", () => {}], ["Save", "primary", () => {
      status.className = "status err";
      if (a.value.length < 6) { status.textContent = "Use at least 6 characters."; return false; }
      if (a.value !== b.value) { status.textContent = "The two passwords don't match."; return false; }
      const changes = { auth_password: a.value };
      if (first) changes.auth_mode = "away";
      settingsCall("PUT", "api/settings", changes)
        .then(() => { closeModal(); toast(first ? "Sign-in is on for devices away from home" : "Password changed"); render(); })
        .catch(e => errMsg(status, e));
      return false;
    }]]);
  setTimeout(() => a.focus(), 50);
}
function pinEditor() {
  if (CFG.pin) return h("div", { class: "row-btns" },
    h("button", { class: "btn", onclick: setPin }, "Change PIN"),
    h("button", { class: "btn danger", onclick: () => saveSettings({ pin: "" }).then(ok => { if (ok) toast("PIN removed"); }) }, "Remove PIN"));
  return h("button", { class: "btn", onclick: setPin }, "Set a PIN");
}
function setPin() {
  const a = h("input", { type: "password", inputmode: "numeric", placeholder: "4 to 8 digits" });
  const b = h("input", { type: "password", inputmode: "numeric", placeholder: "Type it again" });
  const status = h("div", { class: "status" });
  openModal("Set a PIN", h("div", {}, field("New PIN", a), field("Confirm PIN", b), status), [["Cancel", "", () => {}], ["Save", "primary", () => {
    status.className = "status err";
    if (!/^\d{4,8}$/.test(a.value)) { status.textContent = "Use 4 to 8 digits."; return false; }
    if (a.value !== b.value) { status.textContent = "The two PINs don't match."; return false; }
    const p = a.value;
    settingsCall("PUT", "api/settings", { pin: p }).then(() => { PIN = p; closeModal(); toast("Settings are now locked"); render(); }).catch(e => errMsg(status, e));
    return false;
  }]]);
}

/* first-time setup */
function renderSetup(m) {
  const step = UI.setupStep || 0, go = n => { UI.setupStep = n; render(); };
  const dots = h("div", { class: "dots" }, [0, 1, 2, 3].map(i => h("i", { class: i === step ? "on" : "" })));
  const nav = (back, next, label, ok = true) => h("div", { class: "actions" },
    back ? h("button", { class: "btn", onclick: back }, "Back") : null, h("div", { class: "spacer" }),
    h("button", { class: "btn primary", disabled: !ok, onclick: next }, label));
  const card = h("div", { class: "setup" }, dots);
  if (step === 0) {
    const t = h("input", { value: CFG.title && CFG.title !== "Our Family" ? CFG.title : "", placeholder: "e.g. The Parkers" });
    card.append(h("h2", {}, "Welcome to Hearth"),
      h("p", { class: "lead" }, "Let's set up your family calendar. It takes about two minutes, and you can change anything later in Settings."),
      field("What should we call your calendar?", t),
      nav(null, async () => { if (await saveSettings({ title: t.value.trim() || "Our Family" })) go(1); }, "Let's go"));
  } else if (step === 1) {
    card.append(h("h2", {}, "Who lives here?"),
      h("p", { class: "lead" }, "Add each person who should have their own color on the calendar and their own chore list."),
      familyEditor(), nav(() => go(0), () => go(2), "Next", members().length > 0));
  } else if (step === 2) {
    card.append(h("h2", {}, "Link your calendars"),
      h("p", { class: "lead" }, "Optional. Bring in events from Google, iPhone or Outlook calendars, or skip this and just add events on the screen."),
      calendarEditor(), nav(() => go(1), () => go(3), (CFG.calendars || []).length ? "Next" : "Skip for now"));
  } else {
    card.append(h("h2", {}, "Where do you live?"),
      h("p", { class: "lead" }, "Optional. This is only used to show the weather."),
      weatherEditor(), nav(() => go(2), async () => {
        if (await saveSettings({ setup_done: true })) { UI.tab = "calendar"; UI.setupStep = 0; render(); loadFeeds(); toast("All set!"); }
      }, "Finish"));
  }
  m.append(h("div", { class: "setup-wrap" }, card));
}
