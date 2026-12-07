/* Hearth: Calendar views (week/day/month/agenda), events, and AI import from flyers. */
"use strict";

/* calendar */
function renderCalendar(m) {
  EV = allEvents();
  if (!API.demo && !CFG.setup_done) m.append(h("div", { class: "empty-card" },
    h("p", {}, "Finish setting up your family calendar: add your family and link your calendars."),
    h("button", { class: "btn primary", onclick: () => { UI.tab = "setup"; render(); } }, "Continue setup")));
  m.append(h("div", { class: "toolbar" },
    h("button", { class: "btn icon", onclick: () => shift(-1), "aria-label": "Previous" }, "‹"),
    h("button", { class: "btn", onclick: () => { UI.anchor = startOfDay(new Date()); refreshCal(); } }, "Today"),
    h("button", { class: "btn icon", onclick: () => shift(1), "aria-label": "Next" }, "›"),
    h("h2", {}, calTitle()),
    h("div", { class: "spacer" }),
    h("div", { class: "chips" }, members().map(mm => h("button", {
      class: "chip" + (UI.hidden.has(mm.name) ? " off" : ""),
      onclick: () => { UI.hidden.has(mm.name) ? UI.hidden.delete(mm.name) : UI.hidden.add(mm.name); render(); }
    }, avatar(mm.name), mm.name))),
    seg([["day", "Day"], ["week", "Week"], ["month", "Month"], ["agenda", "Agenda"]], UI.cal, v => { UI.cal = v; refreshCal(); }),
    CFG.ai_enabled ? h("button", { class: "btn", title: "Add events from a photo, PDF or email", onclick: () => importEvents() }, "\ud83d\udcf7 Import") : null,
    (CFG.calendars || []).length ? h("button", { class: "btn icon", "aria-label": "Check calendars now", title: "Check calendars now", onclick: e => refreshNow(e.currentTarget) }, "\u21bb") : null,
    h("button", { class: "btn primary", onclick: () => editEvent({ date: ymd(UI.anchor) }) }, "+ Event")
  ));
  m.append(UI.cal === "day" ? dayView() : UI.cal === "week" ? weekView() : UI.cal === "month" ? monthView() : agendaView());
}
function shift(n) {
  const a = UI.anchor;
  UI.anchor = UI.cal === "month" ? new Date(a.getFullYear(), a.getMonth() + n, 1) : addDays(a, n * ({ day: 1, week: 7 }[UI.cal] || 14));
  refreshCal();
}
function refreshCal() { render(); loadFeeds(); }
function calTitle() {
  if (UI.cal === "month") return UI.anchor.toLocaleDateString([], { month: "long", year: "numeric" });
  if (UI.cal === "day") return dayLabel(UI.anchor);
  const [s, e] = viewRange(), last = addDays(e, -1), o = { month: "short", day: "numeric" };
  return `${s.toLocaleDateString([], o)} – ${last.toLocaleDateString([], o)}, ${last.getFullYear()}`;
}
function evCard(e) {
  return h("div", { class: "ev" + (e.allDay ? " allday" : ""), style: `--c:${colorOf(e.member)}`, onclick: x => { x.stopPropagation(); showEvent(e); } },
    h("div", { class: "t" }, e.allDay ? "All day" : fmtTime(e._s)),
    h("div", { class: "n" }, e.title));
}
function weekView() {
  const s = startOfWeek(UI.anchor), today = ymd(new Date()), g = h("div", { class: "week" });
  for (let i = 0; i < 7; i++) {
    const d = addDays(s, i), k = ymd(d), dinner = (STATE.meals[k] || {}).dinner;
    g.append(h("div", { class: "day" + (k === today ? " today" : "") },
      h("div", { class: "day-h" }, h("span", { class: "num" }, d.getDate()), h("span", { class: "dn" }, d.toLocaleDateString([], { weekday: "short" }))),
      h("div", { class: "day-body", onclick: ev => { if (ev.target === ev.currentTarget) editEvent({ date: k }); } }, eventsOn(d).map(evCard)),
      dinner ? h("div", { class: "day-meal" }, "🍽 ", dinner) : null));
  }
  return g;
}
function dayView() {
  // One column per person, so everyone can find their own day at a glance.
  const d = startOfDay(UI.anchor), k = ymd(d), evs = eventsOn(d);
  const cols = members().filter(mm => visible(mm.name)).map(mm => mm.name);
  const choresOn = p => STATE.chores.filter(c => c.member === p && (c.days || []).includes(d.getDay()));
  if (evs.some(e => !e.member || e.member === EVERYONE) || choresOn(EVERYONE).length) cols.push(EVERYONE);
  if (!cols.length) cols.push(EVERYONE);
  const dinner = (STATE.meals[k] || {}).dinner;
  const g = h("div", { class: "week dayview", style: `grid-template-columns:repeat(${cols.length},minmax(170px,1fr))` });
  for (const p of cols) {
    const mine = evs.filter(e => (e.member || EVERYONE) === p || (cols.length === 1 && p === EVERYONE));
    g.append(h("div", { class: "day", style: `--c:${colorOf(p)}` },
      h("div", { class: "day-h person" }, avatar(p), h("span", { class: "pn" }, p)),
      h("div", { class: "day-body", onclick: ev => { if (ev.target === ev.currentTarget) editEvent({ date: k, member: p }); } },
        mine.length ? mine.map(evCard) : h("p", { class: "empty" }, "Nothing planned")),
      dayChores(choresOn(p), k)));
  }
  return h("div", { class: "dayview-wrap" }, g, dinner ? h("div", { class: "day-dinner" }, "\ud83c\udf7d Tonight's dinner: ", h("b", {}, dinner)) : null);
}
// Bottom of a person's day column: the chores they still have to do that day. Tap to tick one off.
function dayChores(all, k) {
  if (!all.length) return null;
  const left = all.filter(c => !(c.done && c.done[k])), canTick = k <= ymd(new Date());
  return h("div", { class: "day-chores" },
    h("div", { class: "dc-h" }, left.length ? `Chores left · ${left.length}` : "Chores all done 🎉"),
    left.map(c => h("button", { class: "dc", disabled: !canTick, onclick: () => {
      let gained = 0;
      commit(s => { gained = setChoreDone(s, c.id, k, true); });
      starToast(c, gained, (libOf(c) || c).weekly);
    } }, h("span", { class: "ck" }), (libOf(c) || c).title)));
}
function monthView() {
  const first = new Date(UI.anchor.getFullYear(), UI.anchor.getMonth(), 1), s = startOfWeek(first), today = ymd(new Date());
  const g = h("div", { class: "month" });
  for (let i = 0; i < 7; i++) g.append(h("div", { class: "mh" }, addDays(s, i).toLocaleDateString([], { weekday: "short" })));
  for (let i = 0; i < 42; i++) {
    const d = addDays(s, i), k = ymd(d), evs = eventsOn(d);
    g.append(h("div", { class: "mc" + (d.getMonth() !== first.getMonth() ? " other" : "") + (k === today ? " today" : ""), onclick: () => showDay(d) },
      h("div", { class: "num" }, d.getDate()),
      evs.slice(0, 3).map(e => h("div", { class: "mchip", style: `--c:${colorOf(e.member)}` }, h("i"), e.title)),
      evs.length > 3 ? h("div", { class: "more" }, `+${evs.length - 3} more`) : null));
  }
  return g;
}
function dayLabel(d) {
  const diff = Math.round((startOfDay(d) - startOfDay(new Date())) / 864e5);
  const base = d.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
  return diff === 0 ? `Today · ${base}` : diff === 1 ? `Tomorrow · ${base}` : base;
}
function agendaView() {
  const s = startOfDay(UI.anchor), wrap = h("div", { class: "agenda" });
  for (let i = 0; i < 14; i++) {
    const d = addDays(s, i), evs = eventsOn(d);
    if (evs.length) wrap.append(h("div", { class: "ag-day" }, h("h3", {}, dayLabel(d)), h("div", { class: "evs" }, evs.map(evCard))));
  }
  if (!wrap.children.length) wrap.append(h("p", { class: "empty" }, "Nothing scheduled in the next two weeks."));
  return wrap;
}
function showDay(d) {
  const evs = eventsOn(d);
  openModal(dayLabel(d), h("div", { class: "evs" }, evs.length ? evs.map(evCard) : h("p", { class: "empty" }, "Nothing scheduled.")),
    [["Close", "", () => {}], ["+ Event", "primary", () => { setTimeout(() => editEvent({ date: ymd(d) }), 0); }]]);
}
/* snap a flyer: photo / PDF / email text -> events, reviewed before adding */
function fileToPayload(file) {
  return new Promise((resolve, reject) => {
    if (file.type === "application/pdf") {
      if (file.size > 10e6) return reject(new Error("That PDF is too big. Try one under 10 MB."));
      const fr = new FileReader();
      fr.onload = () => resolve({ pdf: String(fr.result).split(",")[1] });
      fr.onerror = () => reject(new Error("Couldn't read that file."));
      return fr.readAsDataURL(file);
    }
    if (!file.type.startsWith("image/")) return reject(new Error("Choose a photo or a PDF."));
    // Shrink big phone photos before sending: faster, cheaper, and Claude reads them just as well.
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve({ image: { media_type: "image/jpeg", data: c.toDataURL("image/jpeg", 0.85).split(",")[1] } });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Couldn't open that image. Try a JPEG or PNG.")); };
    img.src = url;
  });
}
function importEvents() {
  let file = null, busy = false;
  const input = h("input", { type: "file", accept: "image/*,application/pdf", class: "hidden-file" });
  const pickLabel = h("span", {}, "📷 Take a photo or choose a file");
  const preview = h("div", { class: "import-preview" });
  input.addEventListener("change", () => {
    file = input.files[0] || null;
    preview.replaceChildren();
    if (!file) { pickLabel.textContent = "📷 Take a photo or choose a file"; return; }
    pickLabel.textContent = "✓ " + file.name;
    if (file.type.startsWith("image/")) preview.append(h("img", { src: URL.createObjectURL(file), alt: "" }));
  });
  const text = h("textarea", { rows: 4, placeholder: "…or paste the text of an email or website here" });
  const status = h("div", { class: "status" });
  openModal("Add events from a flyer", h("div", {},
    h("p", { class: "muted" }, "Snap a school flyer, a sports schedule or a PDF, or paste an email. Claude finds the dates and you check them before anything is added."),
    h("label", { class: "btn file-btn" }, input, pickLabel), preview, text, status),
    [["Cancel", "", () => {}], ["Find events", "primary", () => {
      if (busy) return false;
      if (!file && !text.value.trim()) { status.className = "status err"; status.textContent = "Choose a photo or paste some text first."; return false; }
      busy = true; status.className = "status"; status.textContent = "Reading it… this can take up to a minute.";
      (async () => {
        try {
          const payload = file ? await fileToPayload(file) : {};
          if (text.value.trim()) payload.text = text.value.trim();
          let res;
          if (API.demo) { await new Promise(r => setTimeout(r, 900)); res = demoImport(); }
          else {
            const r = await fetch("api/import-events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
            res = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(res.error || "Something went wrong. Try again.");
          }
          if (!res.events.length) { busy = false; status.className = "status err"; status.textContent = "Claude didn't find any dates in that. Try a clearer photo."; return; }
          closeModal(); reviewImported(res.events);
        } catch (e) { busy = false; status.className = "status err"; status.textContent = e.message === "Failed to fetch" ? "Can't reach the Hearth server right now." : e.message; }
      })();
      return false;
    }]]);
}
function reviewImported(found) {
  const rows = found.map(ev => {
    const r = {
      on: h("input", { type: "checkbox", checked: true }),
      title: h("input", { value: ev.title }),
      date: h("input", { type: "date", value: ev.date }),
      start: h("input", { type: "time", value: ev.start || "" }),
      end: h("input", { type: "time", value: ev.end || "" }),
      who: memberSelect(ev.who || EVERYONE),
      location: ev.location || ""
    };
    r.el = h("div", { class: "imp-row" }, r.on, h("div", { class: "imp-fields" }, r.title,
      h("div", { class: "imp-line" }, r.date, r.start, h("span", { class: "muted" }, "to"), r.end, r.who),
      r.location ? h("div", { class: "muted small" }, "📍 " + r.location) : null));
    return r;
  });
  openModal(`Found ${found.length} event${found.length === 1 ? "" : "s"}`, h("div", {},
    h("p", { class: "muted small" }, "Check the details, untick anything you don't want, then add them. Leave the times empty for all-day events."),
    h("div", { class: "imp-list" }, rows.map(r => r.el))),
    [["Cancel", "", () => {}], ["Add to calendar", "primary", () => {
      const picked = rows.filter(r => r.on.checked && r.title.value.trim() && r.date.value);
      if (!picked.length) return false;
      const recs = picked.map(r => {
        const d = r.date.value, base = { id: uid(), title: r.title.value.trim(), member: r.who.value, location: r.location };
        if (!r.start.value) return { ...base, start: d, end: ymd(addDays(parseYmd(d), 1)), allDay: true };
        const s = new Date(`${d}T${r.start.value}`);
        let e = r.end.value ? new Date(`${d}T${r.end.value}`) : null;
        if (!e || isNaN(e) || e <= s) e = new Date(s.getTime() + 3600000);
        return { ...base, start: isoLocal(s), end: isoLocal(e), allDay: false };
      });
      commit(st => { for (const rec of recs) if (!st.events.some(x => x.id === rec.id)) st.events.push(rec); });
      toast(`Added ${recs.length} event${recs.length === 1 ? "" : "s"}`);
      UI.anchor = parseYmd(recs.map(r => r.start.slice(0, 10)).sort()[0]); refreshCal();
    }]]);
}
function demoImport() {
  const w = startOfWeek(new Date()), d = n => ymd(addDays(w, n));
  return { events: [
    { title: "Picture day", date: d(9), start: "", end: "", location: "Lincoln Elementary", who: "Maya" },
    { title: "Soccer game vs. Eagles", date: d(13), start: "09:00", end: "10:30", location: "Riverside Park field 2", who: "Maya" },
    { title: "Due: field trip permission slip", date: d(10), start: "", end: "", location: "", who: "Leo" }
  ] };
}
function showEvent(e) {
  let when;
  if (e.allDay) {
    const last = addDays(e._e, -1);
    when = ymd(last) === ymd(e._s) ? fmtLong(e._s) : `${fmtLong(e._s)} – ${fmtLong(last)}`;
  } else when = `${fmtLong(e._s)}, ${fmtTime(e._s)} – ${fmtTime(e._e)}`;
  const who = e.member || EVERYONE;
  const body = h("div", {},
    h("p", { class: "meta" }, "🕒 ", when),
    e.location ? h("p", { class: "meta" }, "📍 ", e.location) : null,
    h("p", { class: "meta" }, avatar(who), who, h("span", { class: "muted small" }, e.source === "local" ? "· added on this calendar" : "· from a synced calendar")));
  const actions = [];
  if (e.source === "local") {
    actions.push(["Delete", "danger", () => commit(s => { s.events = s.events.filter(x => x.id !== e.id); })]);
    actions.push(["Edit", "", () => { setTimeout(() => editEvent({ event: e }), 0); }]);
  }
  actions.push(["Close", "primary", () => {}]);
  openModal(e.title, body, actions);
}
function editEvent({ date, event: ev, member }) {
  const f = {
    title: h("input", { value: ev ? ev.title : "", placeholder: "What's happening?" }),
    member: memberSelect(ev ? ev.member || EVERYONE : member || EVERYONE),
    date: h("input", { type: "date", value: ev ? ev.start.slice(0, 10) : date }),
    allDay: h("input", { type: "checkbox" }),
    start: h("input", { type: "time", value: ev && !ev.allDay ? ev.start.slice(11, 16) : "09:00" }),
    end: h("input", { type: "time", value: ev && !ev.allDay && ev.end ? ev.end.slice(11, 16) : "10:00" }),
    location: h("input", { value: ev ? ev.location || "" : "", placeholder: "Optional" })
  };
  f.allDay.checked = !!(ev && ev.allDay);
  const times = h("div", { class: "row" }, field("Starts", f.start), field("Ends", f.end));
  const sync = () => { times.style.display = f.allDay.checked ? "none" : "flex"; };
  f.allDay.addEventListener("change", sync); sync();
  const id = ev ? ev.id : uid();
  openModal(ev ? "Edit event" : "New event",
    h("div", {}, field("Title", f.title), h("div", { class: "row" }, field("Who", f.member), field("Date", f.date)),
      h("label", { class: "check" }, f.allDay, "All day"), times, field("Location", f.location)),
    [["Cancel", "", () => {}], ["Save", "primary", () => {
      const title = f.title.value.trim(), d = f.date.value;
      if (!title || !d) { (title ? f.date : f.title).focus(); return false; }
      let rec;
      if (f.allDay.checked) rec = { start: d, end: ymd(addDays(parseYmd(d), 1)), allDay: true };
      else {
        const s = new Date(`${d}T${f.start.value || "09:00"}`);
        let e = new Date(`${d}T${f.end.value || "00:00"}`);
        if (isNaN(e) || e <= s) e = new Date(s.getTime() + 3600000);
        rec = { start: isoLocal(s), end: isoLocal(e), allDay: false };
      }
      Object.assign(rec, { title, member: f.member.value, location: f.location.value.trim() });
      commit(st => {
        const x = st.events.find(x => x.id === id);
        if (x) Object.assign(x, rec); else st.events.push({ id, ...rec });
      });
    }]]);
  if (!ev) setTimeout(() => f.title.focus(), 50);
}
