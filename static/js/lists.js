/* Hearth: Shared lists. */
"use strict";

/* lists */
function renderLists(m) {
  const lists = STATE.lists;
  if (!lists.find(l => l.id === UI.listId)) UI.listId = lists[0] && lists[0].id;
  const cur = lists.find(l => l.id === UI.listId);
  m.append(h("div", { class: "toolbar" }, h("h2", {}, "Lists"), h("div", { class: "spacer" }), h("button", { class: "btn", onclick: newList }, "+ New list")));
  const nav = h("div", { class: "list-nav" }, lists.map(l => h("button", { class: "btn" + (l.id === UI.listId ? " on" : ""), onclick: () => { UI.listId = l.id; render(); } },
    h("span", {}, l.name), h("span", { class: "count" }, l.items.filter(i => !i.done).length))));
  const main = h("div", { class: "list-main" });
  if (cur) {
    const inp = h("input", { placeholder: `Add to ${cur.name}…`, enterkeyhint: "done" });
    const add = () => {
      const text = inp.value.trim(); if (!text) return;
      const id = uid();
      commit(s => { const l = s.lists.find(l => l.id === cur.id); if (l) l.items.unshift({ id, text, done: false }); });
      setTimeout(() => { const i = $(".add-row input"); if (i) i.focus(); }, 0);
    };
    inp.addEventListener("keydown", e => { if (e.key === "Enter") add(); });
    const items = [...cur.items.filter(i => !i.done), ...cur.items.filter(i => i.done)];
    main.append(
      h("div", { class: "add-row" }, inp, h("button", { class: "btn primary", onclick: add }, "Add")),
      h("div", { class: "items" }, items.length ? items.map(it => h("div", { class: "item" + (it.done ? " done" : ""), onclick: () => {
          const target = !it.done;
          commit(s => { const l = s.lists.find(l => l.id === cur.id); const x = l && l.items.find(i => i.id === it.id); if (x) x.done = target; });
        } }, h("span", { class: "box" }, it.done ? "✓" : ""), h("span", { class: "txt" }, it.text))) : h("p", { class: "empty" }, "This list is empty.")),
      h("div", { class: "list-foot" },
        h("button", { class: "btn", onclick: () => commit(s => { const l = s.lists.find(l => l.id === cur.id); if (l) l.items = l.items.filter(i => !i.done); }) }, "Clear checked"),
        h("div", { class: "spacer" }),
        h("button", { class: "btn danger", onclick: () => openModal(`Delete "${cur.name}"?`, h("p", { class: "muted" }, "This removes the list and everything on it."),
          [["Cancel", "", () => {}], ["Delete", "primary", () => commit(s => { s.lists = s.lists.filter(l => l.id !== cur.id); })]]) }, "Delete list")));
  } else main.append(h("p", { class: "empty" }, "No lists yet."));
  m.append(h("div", { class: "lists" }, nav, main));
}
function newList() {
  const name = h("input", { placeholder: "e.g. Costco run" });
  const id = uid();
  openModal("New list", field("Name", name), [["Cancel", "", () => {}], ["Create", "primary", () => {
    const n = name.value.trim(); if (!n) { name.focus(); return false; }
    UI.listId = id; commit(s => { s.lists.push({ id, name: n, items: [] }); });
  }]]);
  setTimeout(() => name.focus(), 50);
}
