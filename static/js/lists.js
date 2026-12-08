/* Hearth: Shared lists. */
"use strict";

/* lists */
function renderLists(m) {
  const lists = STATE.lists;
  if (!lists.find(l => l.id === UI.listId)) UI.listId = lists[0] && lists[0].id;
  const cur = lists.find(l => l.id === UI.listId);
  m.append(h("div", { class: "toolbar" }, h("h2", {}, "Lists"), h("div", { class: "spacer" }), h("button", { class: "btn", onclick: newList }, "+ New list")));
  const nav = h("div", { class: "list-nav" }, lists.map(l => h("button", { class: "btn" + (l.id === UI.listId ? " on" : ""), onclick: () => { UI.listId = l.id; render(); } },
    h("span", {}, l.name, l.temp ? h("span", { class: "temp-tag" }, "temp") : null), h("span", { class: "count" }, l.items.filter(i => !i.done).length))));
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
        } }, h("span", { class: "box" }, it.done ? "✓" : ""), h("span", { class: "txt" }, it.text),
          h("button", { class: "move", title: "Move to another list", "aria-label": `Move ${it.text} to another list`,
            onclick: e => { e.stopPropagation(); moveItemPicker(cur, it); } }, "⇄"))) : h("p", { class: "empty" }, "This list is empty.")),
      h("div", { class: "list-foot" },
        h("button", { class: "btn", onclick: () => commit(s => { const l = s.lists.find(l => l.id === cur.id); if (l) l.items = l.items.filter(i => !i.done); dropEmptyTemp(s); }) }, "Clear checked"),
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

/* Moving an item to another list. A list made from here is temporary
   (temp: true): it is removed by itself once it has nothing left on it. */
function moveItem(s, fromId, itemId, toId) {
  const from = s.lists.find(l => l.id === fromId), to = s.lists.find(l => l.id === toId);
  const i = from ? from.items.findIndex(x => x.id === itemId) : -1;
  if (i < 0 || !to || from === to) return;
  const [it] = from.items.splice(i, 1);
  it.done = false;
  to.items.unshift(it);
  dropEmptyTemp(s);
}
function dropEmptyTemp(s) { s.lists = s.lists.filter(l => !l.temp || l.items.length); }
function moveItemPicker(cur, it) {
  const others = STATE.lists.filter(l => l.id !== cur.id);
  const name = h("input", { placeholder: "Temporary" });
  const go = toId => { commit(s => moveItem(s, cur.id, it.id, toId)); closeModal(); };
  const makeNew = () => {
    const id = uid(), n = name.value.trim() || "Temporary";
    commit(s => { s.lists.push({ id, name: n, temp: true, items: [] }); moveItem(s, cur.id, it.id, id); });
    closeModal();
  };
  name.addEventListener("keydown", e => { if (e.key === "Enter") makeNew(); });
  openModal(`Move "${it.text}" to…`, h("div", { class: "move-pick" },
    others.map(l => h("button", { class: "btn", onclick: () => go(l.id) },
      h("span", {}, l.name, l.temp ? h("span", { class: "temp-tag" }, "temp") : null), h("span", { class: "count" }, l.items.filter(i => !i.done).length))),
    h("div", { class: "move-new" }, field("New temporary list", name), h("button", { class: "btn primary", onclick: makeNew }, "Create & move")),
    h("p", { class: "muted" }, "A temporary list goes away by itself once it's empty.")),
    [["Cancel", "", () => {}]]);
}
