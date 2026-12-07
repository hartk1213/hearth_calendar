/* Hearth: Shared helpers, app state, demo data, API/storage, people, events, toast and modal. */
"use strict";

/* ---------- tiny helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v;
    else if (k === "value") el.value = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k.nodeType ? k : document.createTextNode(String(k)));
  }
  return el;
}
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const isoLocal = d => `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const parseYmd = s => { const [y, m, d] = s.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const startOfWeek = d => { const x = startOfDay(d); return addDays(x, -((x.getDay() - (CFG.week_start || 0) + 7) % 7)); };
const fmtTime = d => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const fmtLong = d => d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const EVERYONE = "Everyone";

/* ---------- app state ---------- */
let CFG = null, STATE = null, FEED = [], EV = [], WX = null;
const UI = { tab: "calendar", cal: "week", anchor: startOfDay(new Date()), hidden: new Set(), listId: null, mealsAnchor: null };
let lastTouch = Date.now(), wakeUntil = 0, saveQ = Promise.resolve(), saving = 0, renderedDay = ymd(new Date()), feedToken = 0;

/* ---------- demo data (used when there's no server, e.g. the preview) ---------- */
const DEMO_CFG = {
  title: "The Parkers", setup_done: true, pin: false, recipes_enabled: true, recipes_key_hint: "…demo", ai_enabled: true, ai_key_hint: "…demo", ai_model: "claude-haiku-5-5", ui_scale: 1, temperature_unit: "fahrenheit", place: "", latitude: null, longitude: null,
  week_start: 0, default_view: "week", idle_reset_minutes: 3, night_mode: null,
  calendars: [
    { id: "d1", member: "Mom", label: "Work", hint: "calendar.google.com · …x7Qa" },
    { id: "d2", member: "Dad", label: "Family", hint: "p34-caldav.icloud.com · …9Lm2" },
    { id: "d3", member: "Maya", label: "Soccer team", hint: "calendar.google.com · …Tk3e" }
  ],
  members: [
    { name: "Mom", color: "#e07a5f" }, { name: "Dad", color: "#3d85c6" },
    { name: "Maya", color: "#81b29a" }, { name: "Leo", color: "#f2a541" }
  ]
};
let DEMO_EVENTS = null;
function demoEvents() {
  if (DEMO_EVENTS) return DEMO_EVENTS;
  const w = startOfWeek(new Date()), out = [];
  const at = (off, hh, mm, mins, title, member, location = "") => {
    const s = addDays(w, off); s.setHours(hh, mm, 0, 0);
    out.push({ id: uid(), title, member, location, start: isoLocal(s), end: isoLocal(new Date(s.getTime() + mins * 60000)), allDay: false, source: "feed" });
  };
  const allDay = (off, len, title, member) => {
    const s = addDays(w, off);
    out.push({ id: uid(), title, member, start: ymd(s), end: ymd(addDays(s, len)), allDay: true, source: "feed" });
  };
  for (const wk of [0, 7, -7]) {
    at(wk + 2, 16, 0, 90, "Soccer practice", "Maya", "Riverside Park");
    at(wk + 4, 16, 0, 90, "Soccer practice", "Maya", "Riverside Park");
    at(wk + 3, 15, 30, 45, "Piano lesson", "Leo");
    for (const d of [1, 2, 3, 4, 5]) at(wk + d, 8, 30, 30, "Team standup", "Dad");
    allDay(wk + 3, 1, "Trash & recycling", EVERYONE);
    at(wk + 0, 10, 0, 75, "Family brunch", EVERYONE, "Home");
  }
  at(1, 10, 0, 60, "Dentist", "Mom", "Smile Dental");
  at(5, 19, 0, 120, "Book club", "Mom");
  at(6, 9, 30, 120, "Swim meet", "Leo", "Aquatic Center");
  at(6, 19, 0, 150, "Date night", "Dad");
  at(8, 12, 30, 60, "Lunch with Priya", "Mom");
  at(4, 18, 30, 60, "Parent–teacher night", "Mom", "Lincoln Elementary");
  allDay(9, 1, "Grandma's birthday 🎂", EVERYONE);
  allDay(11, 3, "Scout camping trip", "Dad");
  return (DEMO_EVENTS = out);
}
function demoState() {
  const w = startOfWeek(new Date()), meals = {};
  const dinners = ["Roast chicken", "Tacos", "Pasta night", "Stir-fry", "Leftovers", "Pizza Friday", "Grill out"];
  for (let i = 0; i < 7; i++) meals[ymd(addDays(w, i))] = { breakfast: i % 2 ? "Oatmeal" : "Eggs & toast", dinner: dinners[i] };
  const all = [0, 1, 2, 3, 4, 5, 6], wkd = [1, 2, 3, 4, 5];
  const L = (title, days, stars = 1) => ({ id: choreKey(title), title, days, stars });
  const library = [L("Pack lunches", wkd), L("Water plants", [0, 3]), L("Walk the dog", all), L("Take out trash", [3]),
    L("Make bed", all), L("Homework", wkd), L("Empty dishwasher", [1, 3, 5, 6]), L("Feed the dog", all),
    L("Practice piano 20 min", wkd), L("Tidy room", [0, 6], 2)];
  const c = (title, member) => { const l = library.find(x => x.title === title); return { id: uid(), libId: l.id, title, member, days: [...l.days], stars: l.stars, done: {} }; };
  return {
    rev: 1, events: [], meals, chore_library: library,
    rewards: [
      { id: uid(), emoji: "\ud83d\udcf1", title: "30 min screen time", cost: 5 },
      { id: uid(), emoji: "\ud83c\udf66", title: "Ice cream", cost: 10 },
      { id: uid(), emoji: "\ud83c\udfac", title: "Pick movie night", cost: 15 }
    ],
    star_log: [
      { id: uid(), member: "Maya", delta: 7, reason: "Earlier stars", date: ymd(addDays(new Date(), -3)) },
      { id: uid(), member: "Leo", delta: 4, reason: "Earlier stars", date: ymd(addDays(new Date(), -3)) },
      { id: uid(), member: "Leo", delta: 1, reason: "Bonus star", date: ymd(addDays(new Date(), -1)) }
    ],
    pantry: ["chicken", "rice", "eggs", "frozen peas", "soy sauce", "tortillas", "cheddar", "black beans", "canned tomatoes", "chicken broth"].map(text => ({ id: uid(), text })),
    chores: [
      c("Pack lunches", "Mom"), c("Water plants", "Mom"),
      c("Walk the dog", "Dad"), c("Take out trash", "Dad"),
      c("Make bed", "Maya"), c("Homework", "Maya"), c("Empty dishwasher", "Maya"), c("Tidy room", "Maya"),
      c("Make bed", "Leo"), c("Homework", "Leo"), c("Feed the dog", "Leo"), c("Practice piano 20 min", "Leo"), c("Tidy room", "Leo")
    ],
    lists: [
      { id: "grocery", name: "Groceries", items: ["Milk", "Bananas", "Tortillas", "Shredded cheese", "Coffee", "Dog food"].map(t => ({ id: uid(), text: t, done: false })) },
      { id: "todo", name: "To-do", items: [{ id: uid(), text: "Sign field trip form", done: false }, { id: uid(), text: "Book plumber", done: true }, { id: uid(), text: "Return library books", done: false }] }
    ]
  };
}

/* ---------- API (falls back to demo mode) ---------- */
/* If sign-in is turned on and this device isn't signed in (or was signed
   out), the server answers 401: forget the local copy and show the sign-in page. */
{
  const realFetch = window.fetch.bind(window);
  window.fetch = async (...args) => {
    const r = await realFetch(...args);
    if (r.status === 401 && typeof args[0] === "string" && args[0].startsWith("api/") && args[0] !== "api/login") {
      try { for (const k of Object.keys(localStorage)) if (k.startsWith("hearth-")) localStorage.removeItem(k); } catch {}
      location.reload();
      return new Promise(() => {});
    }
    return r;
  };
}
/* The screen keeps a copy of the last good config, state and events so it
   keeps showing something useful if the server or database is down. */
const cache = {
  get(k) { try { return JSON.parse(localStorage.getItem("hearth-" + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem("hearth-" + k, JSON.stringify(v)); } catch {} }
};
const API = {
  demo: false, offline: false,
  async init() {
    try {
      const r = await fetch("api/config", { cache: "no-store" });
      if (!r.ok) throw new Error();
      CFG = await r.json();
      cache.set("cfg", CFG);
    } catch {
      const saved = cache.get("cfg");
      if (saved) { this.offline = true; CFG = saved; }
      else { this.demo = true; CFG = DEMO_CFG; }
    }
  },
  async events(start, end) {
    if (this.demo) return demoEvents();
    if (this.offline) return cache.get("feed");
    const r = await fetch(`api/events?start=${ymd(start)}&end=${ymd(end)}`, { cache: "no-store" });
    if (!r.ok) return null;
    const evs = await r.json(); cache.set("feed", evs); return evs;
  },
  async state() {
    if (this.demo) return cache.get("demo") || demoState();
    if (this.offline) return cache.get("state") || { rev: -1 };
    const r = await fetch("api/state", { cache: "no-store" });
    if (!r.ok) throw new Error("state unavailable");
    const s = await r.json(); cache.set("state", s); return s;
  },
  async save(s) {
    if (this.demo) {
      s.rev = (s.rev || 0) + 1;
      cache.set("demo", s);
      return { ok: true, state: s };
    }
    if (this.offline) return { ok: false, state: null };
    const r = await fetch("api/state", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(s) });
    const j = await r.json();
    if (r.ok) cache.set("state", s);
    return { ok: r.ok, state: r.status === 409 ? j : (r.ok ? j : null) };
  }
};

/* Apply a change locally, then save. If another screen saved first, take
   theirs and re-apply this change on top. */
function commit(mut, { silent = false } = {}) {
  mut(STATE);
  if (!silent) render();
  saving++;
  saveQ = saveQ.then(async () => {
    try {
      let res = await API.save(STATE);
      if (!res.ok && res.state && res.state.rev != null) {
        STATE = res.state; normalizeState(); mut(STATE);
        res = await API.save(STATE);
        if (!silent) render();
      }
      if (res.ok) STATE.rev = res.state.rev;
      else toast(API.offline ? "Server unreachable: change not saved" : "Couldn't save that change");
    } catch { toast("Offline: change not saved"); }
    finally { saving--; }
  });
}
function normalizeState() {
  STATE.events ||= []; STATE.chores ||= []; STATE.lists ||= []; STATE.meals ||= {}; STATE.pantry ||= []; STATE.rewards ||= []; STATE.star_log ||= [];
  STATE.chore_library ||= [];
  migrateChores(STATE);
}
const choreKey = t => "lib-" + String(t || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
function migrateChores(s) {
  // Older saves kept a separate chore for each person. Put each chore name into the
  // shared chore list once, and link every person's copy to it. Safe to run again.
  for (const c of s.chores) {
    let lib = c.libId && s.chore_library.find(x => x.id === c.libId);
    const t = String(c.title || "").trim();
    if (!lib) lib = s.chore_library.find(x => x.title.trim().toLowerCase() === t.toLowerCase());
    if (!lib) {
      let id = choreKey(t);
      if (id === "lib-" || s.chore_library.some(x => x.id === id)) id = uid();
      lib = { id, title: t || "Chore", stars: c.stars == null ? 1 : c.stars, days: [...(c.days || [0, 1, 2, 3, 4, 5, 6])] };
      s.chore_library.push(lib);
    }
    c.libId = lib.id; c.title = lib.title;
    c.days ||= [...lib.days]; c.done ||= {};
  }
}
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 2500);
}

/* ---------- people ---------- */
const members = () => CFG.members || [];
const colorOf = name => (members().find(m => m.name === name) || {}).color || "#9b8f84";
const visible = name => !name || name === EVERYONE || !UI.hidden.has(name);
const avatar = (name, big) => h("span", { class: "av" + (big ? " big" : ""), style: `background:${colorOf(name)}` }, name === EVERYONE ? "★" : (name || "?")[0].toUpperCase());
function memberSelect(value) {
  const s = h("select", {}, h("option", { value: EVERYONE }, EVERYONE), members().map(m => h("option", { value: m.name }, m.name)));
  s.value = value; return s;
}
const field = (label, el) => h("div", { class: "field" }, h("label", {}, label), el);
function seg(opts, cur, on) {
  return h("div", { class: "seg" }, opts.map(([v, l]) => h("button", { class: v === cur ? "on" : "", onclick: () => on(v) }, l)));
}

/* ---------- events ---------- */
function norm(e) {
  const s = e.allDay ? parseYmd(e.start) : new Date(e.start);
  let en = e.end ? (e.allDay ? parseYmd(e.end) : new Date(e.end)) : s;
  if (e.allDay && en <= s) en = addDays(s, 1);
  return { ...e, _s: s, _e: en };
}
const allEvents = () => [...FEED, ...STATE.events.map(e => ({ ...e, source: "local" }))].map(norm);
function eventsOn(day) {
  const ds = startOfDay(day), de = addDays(ds, 1);
  return EV.filter(e => visible(e.member) && e._s < de && (e._e > ds || e._s >= ds))
    .sort((a, b) => (b.allDay - a.allDay) || (a._s - b._s));
}
function viewRange() {
  if (UI.cal === "month") { const s = startOfWeek(new Date(UI.anchor.getFullYear(), UI.anchor.getMonth(), 1)); return [s, addDays(s, 42)]; }
  if (UI.cal === "week") { const s = startOfWeek(UI.anchor); return [s, addDays(s, 7)]; }
  if (UI.cal === "day") { const s = startOfDay(UI.anchor); return [s, addDays(s, 1)]; }
  const s = startOfDay(UI.anchor); return [s, addDays(s, 14)];
}
async function refreshNow(btn) {
  if (btn) btn.classList.add("spin");
  try {
    if (!API.demo) {
      const r = await fetch("api/events/refresh", { method: "POST" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Couldn't check the calendars.");
      if (j.failed && j.failed.length) { await loadFeeds(); toast(`Couldn't reach: ${j.failed.join(", ")}. Showing the last copy.`); return; }
    }
    await loadFeeds();
    toast("Calendars are up to date");
  } catch (e) { toast(e.message === "Failed to fetch" ? "Can't reach the Hearth server right now." : e.message); }
  if (btn) btn.classList.remove("spin");
}
async function loadFeeds() {
  // Ask only for the dates on screen (plus a day either side for time zones).
  const [from, to] = viewRange();
  const token = ++feedToken;
  try {
    const evs = await API.events(addDays(from, -1), addDays(to, 1));
    if (evs && token === feedToken) { FEED = evs; if (UI.tab === "calendar") render(); }
  } catch {}
}

const KIOSK = new URLSearchParams(location.search).has("kiosk");
/* modal */
function openModal(title, body, actions, id = "modal", onDismiss) {
  closeModal(id);
  const ov = h("div", { id, class: "overlay", onclick: x => { if (x.target === ov) { closeModal(id); if (onDismiss) onDismiss(); } } },
    h("div", { class: "modal" }, h("h3", {}, title), body,
      h("div", { class: "actions" }, actions.map(([label, cls, fn]) => h("button", { class: "btn " + cls, onclick: () => { if (fn() !== false) closeModal(id); } }, label)))));
  document.body.append(ov);
}
function closeModal(id = "modal") { const m = document.getElementById(id); if (m) m.remove(); }
