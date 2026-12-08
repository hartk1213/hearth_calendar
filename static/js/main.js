/* Hearth: Header (clock, weather, night mode), screen rendering, background loops and startup. Loaded last. */
"use strict";

/* ---------- header, weather, night ---------- */
function renderClock() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" }).formatToParts(now);
  $("#clock").textContent = parts.filter(p => p.type !== "dayPeriod").map(p => p.value).join("").trim();
  $("#ampm").textContent = (parts.find(p => p.type === "dayPeriod") || {}).value || "";
  $("#date").textContent = fmtLong(now) + (CFG.title ? ` · ${CFG.title}` : "");
  $("#night").textContent = $("#clock").textContent;
  checkNight();
  slideClock();
}
function wxIcon(c) {
  if (c === 0) return "☀️"; if (c <= 2) return "🌤️"; if (c === 3) return "☁️"; if (c <= 48) return "🌫️";
  if (c <= 67 || (c >= 80 && c <= 82)) return "🌧️"; if (c <= 77 || c === 85 || c === 86) return "❄️"; return "⛈️";
}
function renderWeather() {
  if (!WX) return;
  $("#weather").replaceChildren(h("span", { class: "icon" }, wxIcon(WX.code)),
    h("div", {}, h("div", { class: "wt" }, `${WX.t}°`), h("div", { class: "wl" }, `H ${WX.hi}°  L ${WX.lo}°`)));
}
async function loadWeather() {
  if (CFG.latitude == null || CFG.longitude == null) return;
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${CFG.latitude}&longitude=${CFG.longitude}` +
      `&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto` +
      `&temperature_unit=${CFG.temperature_unit || "fahrenheit"}`;
    const j = await (await fetch(u)).json();
    WX = { t: Math.round(j.current.temperature_2m), code: j.current.weather_code, hi: Math.round(j.daily.temperature_2m_max[0]), lo: Math.round(j.daily.temperature_2m_min[0]) };
    renderWeather();
  } catch {}
}
function checkNight() {
  const n = CFG.night_mode; if (!n) return;
  const hr = new Date().getHours();
  const inNight = n.start > n.end ? (hr >= n.start || hr < n.end) : (hr >= n.start && hr < n.end);
  document.body.classList.toggle("night", inNight && Date.now() > wakeUntil);
}

/* ---------- render ---------- */
/* Redrawing replaces the screen's contents, which would jump every scrolled
   area back to the top. Remember where each one was and put it back, as long
   as we're redrawing the same screen (switching tabs still starts at the top). */
let lastScreen = "";
function saveScroll(root) {
  const areas = [];
  for (const el of root.querySelectorAll("*")) {
    if (el.scrollTop > 0 || el.scrollLeft > 0) {
      const sel = el.classList.length ? "." + CSS.escape(el.classList[0]) : el.tagName.toLowerCase();
      areas.push([sel, [...root.querySelectorAll(sel)].indexOf(el), el.scrollTop, el.scrollLeft]);
    }
  }
  return { areas, page: [window.scrollX, window.scrollY] };
}
function restoreScroll(root, saved) {
  for (const [sel, idx, top, left] of saved.areas) {
    const el = root.querySelectorAll(sel)[idx];
    if (el) { el.scrollTop = top; el.scrollLeft = left; }
  }
  window.scrollTo(saved.page[0], saved.page[1]);
}
function render() {
  renderedDay = ymd(new Date());
  document.querySelectorAll("nav.tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === UI.tab));
  const m = $("main");
  const screen = [UI.tab, UI.cal, UI.choresView, UI.listId, UI.setupStep].join("|");
  const saved = screen === lastScreen ? saveScroll(m) : null;
  lastScreen = screen;
  m.replaceChildren();
  ({ calendar: renderCalendar, chores: renderChores, lists: renderLists, meals: renderMeals, settings: renderSettings, setup: renderSetup })[UI.tab](m);
  if (saved) restoreScroll(m, saved);
}

/* ---------- background loops ---------- */
const homeView = () => innerWidth < 760 ? "agenda" : (CFG.default_view || "week");
const isTyping = () => { const a = document.activeElement; return !!a && (a.tagName === "INPUT" || a.tagName === "SELECT"); };
async function poll() {
  if (API.offline) {  // reload as soon as the server is back
    try { if ((await fetch("api/health", { cache: "no-store" })).ok) location.reload(); } catch {}
    return;
  }
  if (API.demo || saving || $("#modal") || $("#pinmodal")) return;
  try {  // pick up settings changed from another screen or phone
    const r = await fetch("api/config", { cache: "no-store" });
    if (r.ok) {
      const c = await r.json();
      if (JSON.stringify(c) !== JSON.stringify(CFG) && !isTyping()) { applyConfig(c); render(); loadFeeds(); }
    }
  } catch {}
  try {
    const s = await API.state();
    if (s.rev !== STATE.rev && !isTyping()) { STATE = s; normalizeState(); render(); }
  } catch {}
}
function housekeeping() {
  if (ymd(new Date()) !== renderedDay && !isTyping()) { UI.mealsAnchor = null; render(); loadFeeds(); }
  const idleMs = (CFG.idle_reset_minutes || 3) * 60000, home = homeView();
  const atHome = UI.tab === "calendar" && UI.cal === home && ymd(UI.anchor) === ymd(new Date());
  if (Date.now() - lastTouch > idleMs) {
    PIN = "";  // re-lock settings when nobody is using the screen
    if (!atHome && UI.tab !== "setup") {
      closeModal(); closeModal("pinmodal"); if (document.activeElement) document.activeElement.blur();
      UI.tab = "calendar"; UI.cal = home; UI.anchor = startOfDay(new Date()); UI.mealsAnchor = null;
      refreshCal();
    }
  }
  checkSlideshow();
}

(async function init() {
  await API.init();
  document.title = CFG.title || "Hearth";
  applyScale();
  if (API.demo) { $("#banner").hidden = false; WX = { t: 64, code: 1, hi: 68, lo: 52 }; renderWeather(); }
  try { STATE = await API.state(); }
  catch { API.offline = true; STATE = cache.get("state") || { rev: -1 }; }
  if (API.offline) {
    const b = $("#banner"); b.hidden = false;
    b.textContent = "Can't reach the Hearth server. Showing the last saved copy; it will reconnect automatically.";
  }
  normalizeState();
  UI.cal = homeView();
  if (!API.demo && !API.offline && !CFG.setup_done) UI.tab = "setup";
  document.querySelectorAll("nav.tabs button").forEach(b => b.addEventListener("click", () => { UI.tab = b.dataset.tab; render(); if (UI.tab === "calendar") loadFeeds(); }));
  document.addEventListener("pointerdown", () => { lastTouch = Date.now(); }, true);
  $("#night").addEventListener("click", () => { wakeUntil = Date.now() + 2 * 60000; checkNight(); });
  $("#slides").addEventListener("click", stopSlideshow);
  render(); renderClock(); loadFeeds(); loadWeather();
  setInterval(renderClock, 1000);
  setInterval(poll, 20000);
  setInterval(loadFeeds, 60000);  // cheap: the server only re-downloads calendars as often as the setting allows
  setInterval(loadWeather, 30 * 60000);
  setInterval(housekeeping, 30000);
})();
