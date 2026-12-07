/* Hearth: Chores board, chore list (library) and rewards. */
"use strict";

/* chores */
function renderChores(m) {
  const now = new Date(), k = ymd(now), dow = now.getDay();
  UI.choresView ||= "today";
  const view = UI.choresView;
  m.append(h("div", { class: "toolbar" },
    seg([["today", "Today's chores"], ["library", "📋 Chore list"], ["rewards", "⭐ Rewards"]], view, v => { UI.choresView = v; render(); }),
    view === "today" ? h("span", { class: "muted" }, now.toLocaleDateString([], { weekday: "long" })) : null,
    h("div", { class: "spacer" }),
    h("button", { class: "btn", onclick: () => { UI.tab = "settings"; render(); } }, "People"),
    view === "today" ? h("button", { class: "btn primary", onclick: () => assignChore() }, "+ Assign chore")
      : view === "library" ? h("button", { class: "btn primary", onclick: () => editLibChore() }, "+ New chore")
      : h("button", { class: "btn primary", onclick: () => editReward() }, "+ Reward")));
  if (view === "library") return renderChoreLibrary(m);
  const people = members().map(x => x.name);
  if (UI.choresView === "today" && STATE.chores.some(c => c.member === EVERYONE)) people.push(EVERYONE);
  if (!people.length) {
    m.append(h("div", { class: "empty-card" }, h("p", {}, "Add the people in your family first, then give each of them chores."),
      h("button", { class: "btn primary", onclick: () => { UI.tab = "settings"; render(); } }, "Add people")));
    return;
  }
  if (UI.choresView === "rewards") return renderRewards(m);
  const board = h("div", { class: "board" });
  for (const p of people) {
    const list = STATE.chores.filter(c => c.member === p && c.days.includes(dow));
    const later = STATE.chores.filter(c => c.member === p && !c.days.includes(dow));
    const done = list.filter(c => c.done && c.done[k]).length;
    board.append(h("div", { class: "col", style: `--c:${colorOf(p)}` },
      h("div", { class: "col-h" }, avatar(p, true), h("div", { style: "flex:1" },
        h("div", { class: "pname" }, p, list.length && done === list.length ? " 🎉" : ""),
        h("div", { class: "muted small" }, `${done} of ${list.length} done`),
        h("div", { class: "progress" }, h("i", { style: `width:${list.length ? done / list.length * 100 : 0}%` }))),
        p !== EVERYONE ? h("div", { class: "star-total", title: "Stars" }, "⭐ ", starBalance(p)) : null),
      h("div", { class: "col-b" }, list.length ? list.map(c => choreRow(c, k)) : h("p", { class: "empty" }, "Nothing today ✨"),
        later.length ? h("details", { class: "later" }, h("summary", {}, `Other days (${later.length})`),
          later.map(c => h("div", { class: "chore", onclick: () => editChore(c) }, h("span", { class: "ct" }, (libOf(c) || c).title), h("span", { class: "muted small" }, daysText(c.days))))) : null,
        h("button", { class: "btn add-chore", onclick: () => assignChore({ member: p }) }, "+ Add a chore"))));
  }
  m.append(board);
}
const choreStars = ch => (ch.stars == null ? 1 : ch.stars);
// The days in k's week that this chore is assigned on, as yyyy-mm-dd keys.
function weekDaysOf(ch, k) {
  const ws = startOfWeek(parseYmd(k));
  return { start: ymd(ws), days: [...Array(7)].map((_, i) => addDays(ws, i)).filter(d => (ch.days || []).includes(d.getDay())).map(ymd) };
}
// Mark one day of a chore done or not, and keep its stars right.
// Daily chores earn stars each day; weekly chores earn them once, when every assigned day that week is done.
function setChoreDone(s, chId, k, val) {
  const x = s.chores.find(x => x.id === chId); if (!x) return 0;
  x.done ||= {};
  if (val) x.done[k] = true; else delete x.done[k];
  const cutoff = ymd(addDays(new Date(), -30));
  for (const d of Object.keys(x.done)) if (d < cutoff) delete x.done[d];
  const lib = s.chore_library.find(l => l.id === x.libId) || x;
  const stars = x.member === EVERYONE ? 0 : choreStars(x);
  let logId, earned;
  if (lib.weekly) {
    const wk = weekDaysOf(x, k);
    logId = `w:${x.id}:${wk.start}`; earned = wk.days.length > 0 && wk.days.every(d => x.done[d]);
  } else { logId = `c:${x.id}:${k}`; earned = val; }
  const had = s.star_log.some(e => e.id === logId);
  s.star_log = s.star_log.filter(e => e.id !== logId);
  if (earned && stars) s.star_log.push({ id: logId, member: x.member, delta: stars, reason: lib.weekly ? `${lib.title} · full week` : lib.title, date: k });
  compactStars(s);
  return earned && stars && !had ? stars : 0;
}
const starToast = (ch, gained, weekly) => { if (gained) toast(weekly ? `🎉 Full week! +${gained} ⭐ for ${ch.member}` : `+${gained} ⭐ for ${ch.member}!`); };
function choreRow(ch, k) {
  const isDone = !!(ch.done && ch.done[k]), stars = ch.member === EVERYONE ? 0 : choreStars(ch), lib = libOf(ch) || ch, title = lib.title;
  let tag = null;
  if (lib.weekly) {
    const wk = weekDaysOf(ch, k), n = wk.days.filter(d => ch.done && ch.done[d]).length;
    const missed = wk.days.some(d => d < k && !(ch.done && ch.done[d]));
    tag = h("span", { class: "stars" + (missed ? " missed" : "") }, missed ? "Missed a day this week" : `${n}/${wk.days.length} this week` + (stars ? ` · ⭐ ${stars}` : ""));
  } else if (stars) tag = h("span", { class: "stars" }, "⭐".repeat(Math.min(stars, 3)) + (stars > 3 ? ` ${stars}` : ""));
  return h("div", { class: "chore" + (isDone ? " done" : ""), onclick: () => {
      let gained = 0;
      commit(s => { gained = setChoreDone(s, ch.id, k, !isDone); });
      starToast(ch, gained, lib.weekly);
    } },
    h("span", { class: "ck" }, isDone ? "✓" : ""), h("span", { class: "ct" }, title),
    tag,
    h("button", { class: "kebab", "aria-label": "Edit chore", onclick: e => { e.stopPropagation(); editChore(ch); } }, "⋯"));
}
/* chore list (library): add a chore once, assign it to many people */
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const STAR_OPTS = [[0, "None"], [1, "⭐ 1"], [2, "2"], [3, "3"], [5, "5"]];
const WEEKLY_OPTS = [[false, "Each day it's done"], [true, "Only for a full week"]];
const libOf = ch => STATE.chore_library.find(x => x.id === ch.libId);
const libById = id => STATE.chore_library.find(x => x.id === id);
const findLib = t => STATE.chore_library.find(x => x.title.trim().toLowerCase() === t.trim().toLowerCase());
const assigneesOf = id => STATE.chores.filter(c => c.libId === id);
const sortedLib = () => [...STATE.chore_library].sort((a, b) => a.title.localeCompare(b.title));
const dayOrder = () => [...Array(7)].map((_, i) => (i + (CFG.week_start || 0)) % 7);
function daysText(days) {
  const s = [...days].sort().join("");
  if (!s) return "No days picked";
  if (s === "0123456") return "Every day";
  if (s === "12345") return "Weekdays";
  if (s === "06") return "Weekends";
  const n = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return dayOrder().filter(i => days.includes(i)).map(i => n[i]).join(", ");
}
function daysPicker(days) {
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const cap = h("div", { class: "days-cap" });
  const sayDays = () => cap.replaceChildren("Repeats: ", h("b", {}, daysText([...days])), days.size ? " · tap a day to turn it on or off" : "");
  sayDays();
  return h("div", {}, h("div", { class: "days-pick" }, dayOrder().map(i => {
    const b = h("button", { type: "button", class: days.has(i) ? "on" : "", "aria-pressed": days.has(i) ? "true" : "false",
      onclick: () => { days.has(i) ? days.delete(i) : days.add(i); b.classList.toggle("on", days.has(i)); b.setAttribute("aria-pressed", days.has(i)); sayDays(); } }, names[i]);
    return b;
  })), cap);
}
const fail = (el, msg) => { el.className = "status err"; el.textContent = msg; return false; };
function renderChoreLibrary(m) {
  const inp = h("input", { placeholder: "Add a chore to the list, e.g. Feed the cat", enterkeyhint: "done", maxlength: 60 });
  const add = () => {
    const t = inp.value.trim(); if (!t) return;
    if (findLib(t)) { toast(`“${t}” is already on the list`); return; }
    const id = uid();
    commit(s => { if (!s.chore_library.some(x => x.title.trim().toLowerCase() === t.toLowerCase())) s.chore_library.push({ id, title: t, stars: 1, days: [...ALL_DAYS] }); });
    toast(`Added “${t}”. Tap Assign to give it to someone.`);
    setTimeout(() => { const i = $(".lib-add input"); if (i) i.focus(); }, 0);
  };
  inp.addEventListener("keydown", e => { if (e.key === "Enter") add(); });
  const lib = sortedLib();
  m.append(h("div", { class: "rewards" },
    h("p", { class: "muted", style: "margin:0" }, "Add each chore once, then assign it to as many people as you like. Everyone ticks off their own."),
    h("div", { class: "add-row lib-add" }, inp, h("button", { class: "btn primary", onclick: add }, "Add")),
    lib.length ? h("div", { class: "lib-list" }, lib.map(l => {
      const who = [...new Set(assigneesOf(l.id).map(c => c.member))];
      return h("div", { class: "lib-row" },
        h("div", { class: "grow" }, h("div", { class: "lib-title" }, l.title),
          h("div", { class: "muted small" }, `${daysText(l.days)} · ${l.stars ? "⭐ " + l.stars + (l.weekly ? " for a full week" : "") : "No stars"}`)),
        h("div", { class: "who-avs" }, who.length ? who.map(p => avatar(p)) : h("span", { class: "muted small" }, "Not assigned yet")),
        h("button", { class: "btn", onclick: () => assignChore({ libId: l.id }) }, "Assign"),
        h("button", { class: "kebab", "aria-label": "Edit " + l.title, onclick: () => editLibChore(l) }, "⋯"));
    })) : h("div", { class: "empty-card" }, h("p", {}, "Your chore list is empty. Add chores above, like “Make bed” or “Feed the dog”, then assign them to people."))));
}
function assignChore({ member, libId } = {}) {
  let pick = libId && libById(libId) ? libId : null, newMode = !STATE.chore_library.length, stars = 1, weekly = false;
  let days = new Set(pick ? libById(pick).days : ALL_DAYS);
  const who = new Set(member ? [member] : []);
  const newTitle = h("input", { placeholder: "e.g. Feed the dog", maxlength: 60 });
  const status = h("div", { class: "status" }), body = h("div", {});
  const draw = () => {
    const people = [...members().map(x => x.name), EVERYONE];
    // People who already have this chore. Tapping them opens their copy so its days can be changed or it can be removed.
    const has = new Map(pick && !newMode ? assigneesOf(pick).filter(c => people.includes(c.member)).map(c => [c.member, c]) : []);
    for (const p of has.keys()) who.delete(p);
    body.replaceChildren(
      field("Which chore?", h("div", { class: "lib-pick" },
        sortedLib().map(l => h("button", { type: "button", class: !newMode && pick === l.id ? "on" : "",
          onclick: () => { pick = l.id; newMode = false; days = new Set(l.days); draw(); } }, l.title)),
        h("button", { type: "button", class: "new" + (newMode ? " on" : ""),
          onclick: () => { newMode = true; pick = null; draw(); setTimeout(() => newTitle.focus(), 0); } }, "+ New chore"))),
      newMode ? field("New chore name (it's saved to your chore list)", newTitle) : null,
      newMode ? field("Stars for doing it", seg(STAR_OPTS, stars, v => { stars = v; draw(); })) : null,
      newMode ? field("When are stars given?", seg(WEEKLY_OPTS, weekly, v => { weekly = v; draw(); })) : null,
      field("Who? Pick one or more", h("div", { class: "pick-people" }, people.map(p => h("button", {
        type: "button", class: "chip" + (who.has(p) ? " sel" : "") + (has.has(p) ? " has" : ""),
        onclick: () => { if (has.has(p)) return editChore(has.get(p)); who.has(p) ? who.delete(p) : who.add(p); draw(); } },
        avatar(p), p, has.has(p) ? h("span", { class: "muted small" }, " ✓ " + daysText(has.get(p).days)) : "")))),
      has.size ? h("p", { class: "muted small", style: "margin:-6px 0 12px" }, "✓ already has this chore on those days. Tap them to change the days or take it off.") : null,
      field("Repeats on", daysPicker(days)), status);
  };
  draw();
  openModal("Assign a chore", body, [["Cancel", "", () => {}], ["Assign", "primary", () => {
    const t = newTitle.value.trim();
    let lid = pick;
    if (newMode) { if (!t) { newTitle.focus(); return fail(status, "Type a name for the new chore."); } const ex = findLib(t); lid = ex ? ex.id : uid(); }
    if (!lid) return fail(status, "Pick a chore first.");
    if (!who.size) return fail(status, "Pick at least one person.");
    if (!days.size) return fail(status, "Pick at least one day.");
    const ds = [...days].sort(), ppl = [...who], ids = ppl.map(() => uid());
    commit(s => {
      let l = s.chore_library.find(x => x.id === lid);
      if (!l) { l = { id: lid, title: t, stars, weekly, days: ds }; s.chore_library.push(l); }
      ppl.forEach((p, i) => {
        if (s.chores.some(c => c.id === ids[i] || (c.libId === l.id && c.member === p))) return;
        s.chores.push({ id: ids[i], libId: l.id, title: l.title, member: p, days: ds, stars: l.stars == null ? 1 : l.stars, done: {} });
      });
    });
    toast(`Assigned to ${ppl.join(", ")}`);
  }]]);
}
function editChore(ch) {
  // One person's copy of a chore: who has it and which days.
  const l = libOf(ch), title = (l || ch).title;
  const who = memberSelect(ch.member), days = new Set(ch.days), status = h("div", { class: "status" });
  // Fix a missed tick earlier this week (matters most for full-week chores).
  const today = ymd(new Date()), past = weekDaysOf(ch, today).days.filter(d => d <= today);
  const doneRow = past.length ? h("div", { class: "days-pick wide" }, past.map(d => {
    const cur = STATE.chores.find(x => x.id === ch.id);
    const b = h("button", { type: "button", class: cur && cur.done && cur.done[d] ? "on" : "", onclick: () => {
      const val = !b.classList.contains("on"); b.classList.toggle("on", val);
      let gained = 0;
      commit(s => { gained = setChoreDone(s, ch.id, d, val); });
      starToast(ch, gained, l && l.weekly);
    } }, d === today ? "Today" : parseYmd(d).toLocaleDateString([], { weekday: "short" }));
    return b;
  })) : null;
  openModal(title, h("div", {},
    h("p", { class: "muted small", style: "margin-top:-6px" }, "Changes here are just for this person. To rename the chore or change its stars for everyone, edit it in the chore list."),
    doneRow ? field("Done this week (tap a day to fix it)", doneRow) : null,
    field("Who", who), field("Repeats on", daysPicker(days)), status,
    l ? h("button", { class: "linkish left", onclick: () => editLibChore(l) }, "Edit in chore list") : null),
    [[`Remove from ${ch.member}`, "danger", () => commit(s => { s.chores = s.chores.filter(x => x.id !== ch.id); })],
     ["Cancel", "", () => {}],
     ["Save", "primary", () => {
       if (!days.size) return fail(status, "Pick at least one day.");
       const p = who.value;
       if (p !== ch.member && STATE.chores.some(x => x.id !== ch.id && x.libId === ch.libId && x.member === p)) return fail(status, `${p} already has this chore.`);
       commit(s => { const x = s.chores.find(x => x.id === ch.id); if (x) { x.member = p; x.days = [...days].sort(); } });
     }]]);
}
function editLibChore(l) {
  const title = h("input", { value: l ? l.title : "", placeholder: "e.g. Feed the dog", maxlength: 60 });
  const days = new Set(l ? l.days : ALL_DAYS), status = h("div", { class: "status" });
  let stars = l ? (l.stars == null ? 1 : l.stars) : 1, armed = false, weekly = !!(l && l.weekly);
  const starWrap = h("div", {}), weekWrap = h("div", {});
  const drawStars = () => starWrap.replaceChildren(seg(STAR_OPTS, stars, v => { stars = v; drawStars(); }));
  const drawWeek = () => weekWrap.replaceChildren(seg(WEEKLY_OPTS, weekly, v => { weekly = v; drawWeek(); }),
    h("p", { class: "muted small", style: "margin:6px 0 0" }, weekly
      ? "Stars are given once a week, only if it's done on every day it's assigned that week."
      : "Stars are given every time it's ticked off."));
  drawStars(); drawWeek();
  const n = l ? assigneesOf(l.id).length : 0, id = l ? l.id : uid();
  const actions = [];
  if (l) actions.push(["Delete", "danger", () => {
    if (n && !armed) { armed = true; return fail(status, `Tap Delete again. This also takes it off ${n === 1 ? "1 person's" : n + " people's"} chart.`); }
    commit(s => { s.chore_library = s.chore_library.filter(x => x.id !== id); s.chores = s.chores.filter(c => c.libId !== id); });
  }]);
  actions.push(["Cancel", "", () => {}], ["Save", "primary", () => {
    const t = title.value.trim();
    if (!t) { title.focus(); return fail(status, "Type a name for the chore."); }
    const dup = findLib(t); if (dup && dup.id !== id) return fail(status, "That chore is already on the list.");
    if (!days.size) return fail(status, "Pick at least one day.");
    const rec = { title: t, stars, weekly, days: [...days].sort() };
    commit(s => {
      const x = s.chore_library.find(x => x.id === id);
      if (x) Object.assign(x, rec); else s.chore_library.push({ id, ...rec });
      for (const c of s.chores) if (c.libId === id) { c.title = t; c.stars = stars; }
    });
  }]);
  openModal(l ? "Edit chore" : "New chore", h("div", {}, field("Chore", title), field("Stars for doing it", starWrap), field("When are stars given?", weekWrap), field("Usual days", daysPicker(days)),
    h("p", { class: "muted small" }, l ? "The name and stars change for everyone who has this chore. Usual days are filled in when you assign it." : "Stars only count for a person, not for “Everyone” chores."), status), actions);
  if (!l) setTimeout(() => title.focus(), 50);
}

/* star rewards */
const starBalance = name => STATE.star_log.reduce((n, e) => e.member === name ? n + e.delta : n, 0);
function compactStars(s) {
  // Keep the log small: fold entries older than 90 days into one "carried over" entry per person.
  if (s.star_log.length < 600) return;
  const cutoff = ymd(addDays(new Date(), -90)), carry = {};
  s.star_log = s.star_log.filter(e => { if (e.date >= cutoff) return true; carry[e.member] = (carry[e.member] || 0) + e.delta; return false; });
  for (const [member, delta] of Object.entries(carry))
    s.star_log.unshift({ id: `carry:${member}:${cutoff}`, member, delta, reason: "Earlier stars", date: cutoff });
}
async function requireParent() {
  // Spending stars and changing rewards needs the Settings PIN, if one is set.
  if (API.demo || !CFG.pin) return true;
  for (let tries = 0; ; tries++) {
    if (PIN) {
      try {
        const r = await fetch("api/pin-check", { method: "POST", headers: { "X-Hearth-Pin": PIN } });
        if (r.ok) return true;
      } catch { toast("Can't reach the Hearth server right now."); return false; }
      PIN = "";
    }
    if (!(await askPin(tries > 0))) return false;
  }
}
function renderRewards(m) {
  const kids = members().map(x => x.name);
  const wrap = h("div", { class: "rewards" });
  wrap.append(h("div", { class: "star-row" }, kids.map(p => h("div", { class: "star-card", style: `--c:${colorOf(p)}` },
    avatar(p, true), h("div", { class: "grow" }, h("b", {}, p), h("div", { class: "star-big" }, "⭐ ", starBalance(p))),
    h("div", { class: "adj" },
      h("button", { class: "btn icon", "aria-label": `Give ${p} a star`, onclick: () => adjustStars(p, 1) }, "+"),
      h("button", { class: "btn icon", "aria-label": `Take a star from ${p}`, onclick: () => adjustStars(p, -1) }, "−"))))));
  const rewards = STATE.rewards;
  wrap.append(h("h3", {}, "Rewards to earn"));
  if (!rewards.length) wrap.append(h("div", { class: "empty-card" },
    h("p", {}, "Add rewards the kids can spend their stars on, like 30 minutes of screen time or picking dinner."),
    h("button", { class: "btn primary", onclick: () => editReward() }, "+ Add a reward")));
  else wrap.append(h("div", { class: "reward-grid" }, rewards.map(rw => {
    const can = kids.filter(p => starBalance(p) >= rw.cost);
    const closest = kids.map(p => [p, rw.cost - starBalance(p)]).sort((a, b) => a[1] - b[1])[0];
    return h("div", { class: "reward" },
      h("button", { class: "kebab corner", "aria-label": "Edit reward", onclick: () => editReward(rw) }, "⋯"),
      h("div", { class: "reward-emoji" }, rw.emoji || "🎁"),
      h("div", { class: "reward-title" }, rw.title),
      h("div", { class: "reward-cost" }, `⭐ ${rw.cost}`),
      can.length
        ? h("div", { class: "redeem" }, can.map(p => h("button", { class: "btn", style: `--c:${colorOf(p)}`, onclick: () => redeem(p, rw) }, avatar(p), `${p} gets it`)))
        : h("div", { class: "muted small" }, closest ? `${closest[0]} needs ${closest[1]} more` : ""));
  })));
  const recent = [...STATE.star_log].reverse().slice(0, 12);
  if (recent.length) wrap.append(h("h3", {}, "Recent stars"), h("div", { class: "star-log" }, recent.map(e => h("div", { class: "srow" },
    avatar(e.member), h("div", { class: "grow" }, e.reason, h("span", { class: "muted small" }, " · " + parseYmd(e.date).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }))),
    h("b", { class: e.delta < 0 ? "neg" : "pos" }, (e.delta > 0 ? "+" : "") + e.delta)))));
  m.append(wrap);
}
async function adjustStars(p, delta) {
  if (!(await requireParent())) return;
  const id = uid(), today = ymd(new Date());
  commit(s => { s.star_log.push({ id, member: p, delta, reason: delta > 0 ? "Bonus star" : "Star taken away", date: today }); compactStars(s); });
}
async function redeem(p, rw) {
  if (!(await requireParent())) return;
  openModal(`${rw.emoji || "🎁"} ${rw.title} for ${p}?`, h("p", {}, `This spends ${rw.cost} of ${p}'s ${starBalance(p)} stars.`),
    [["Cancel", "", () => {}], ["Yes, enjoy!", "primary", () => {
      const id = uid(), today = ymd(new Date());
      commit(s => { s.star_log.push({ id, member: p, delta: -rw.cost, reason: `${rw.emoji || "🎁"} ${rw.title}`, date: today }); compactStars(s); });
      toast(`🎉 ${p} got ${rw.title}!`);
    }]]);
}
const REWARD_IDEAS = [["📱", "30 min screen time", 5], ["🍦", "Ice cream", 10], ["🍕", "Pick dinner", 8],
  ["🎬", "Pick movie night", 15], ["🌙", "Stay up 30 min late", 10], ["💵", "$5", 25]];
async function editReward(rw) {
  if (!(await requireParent())) return;
  const emoji = h("input", { value: rw ? rw.emoji || "" : "🎁", maxlength: 4, class: "emoji-in" });
  const title = h("input", { value: rw ? rw.title : "", placeholder: "e.g. Ice cream", maxlength: 40 });
  const cost = h("input", { type: "number", min: 1, max: 999, value: rw ? rw.cost : 10, inputmode: "numeric" });
  const ideas = rw ? null : h("div", { class: "chips-wrap" }, REWARD_IDEAS.map(([e, t, c]) => h("button", { type: "button", class: "pchip idea-chip",
    onclick: () => { emoji.value = e; title.value = t; cost.value = c; } }, `${e} ${t}`)));
  const id = rw ? rw.id : uid();
  const actions = [];
  if (rw) actions.push(["Delete", "danger", () => commit(s => { s.rewards = s.rewards.filter(x => x.id !== id); })]);
  actions.push(["Cancel", "", () => {}], ["Save", "primary", () => {
    const t = title.value.trim(), c = Math.round(+cost.value);
    if (!t) { title.focus(); return false; }
    if (!(c >= 1 && c <= 999)) { cost.focus(); return false; }
    const rec = { emoji: emoji.value.trim(), title: t, cost: c };
    commit(s => { const x = s.rewards.find(x => x.id === id); if (x) Object.assign(x, rec); else s.rewards.push({ id, ...rec }); });
  }]);
  openModal(rw ? "Edit reward" : "New reward", h("div", {}, ideas ? field("Ideas", ideas) : null,
    h("div", { class: "row" }, h("div", { class: "field", style: "flex:0 0 90px" }, h("label", {}, "Emoji"), emoji), field("Reward", title)),
    field("Stars it costs", cost)), actions);
}
