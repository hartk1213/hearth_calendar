/* Hearth: Meal planner, pantry and recipe ideas. */
"use strict";

/* meals */
function renderMeals(m) {
  if (!UI.mealsAnchor) UI.mealsAnchor = startOfWeek(new Date());
  const s = UI.mealsAnchor, last = addDays(s, 6), o = { month: "short", day: "numeric" }, today = ymd(new Date());
  m.append(h("div", { class: "toolbar" },
    h("button", { class: "btn icon", onclick: () => { UI.mealsAnchor = addDays(s, -7); render(); } }, "‹"),
    h("button", { class: "btn", onclick: () => { UI.mealsAnchor = startOfWeek(new Date()); render(); } }, "This week"),
    h("button", { class: "btn icon", onclick: () => { UI.mealsAnchor = addDays(s, 7); render(); } }, "›"),
    h("h2", {}, `Meals · ${s.toLocaleDateString([], o)} – ${last.toLocaleDateString([], o)}`)));
  const slots = [["breakfast", "Breakfast"], ["lunch", "Lunch"], ["dinner", "Dinner"]];
  const tbl = h("div", { class: "meals" }, h("div", { class: "meal-row head" }, h("div", {}), slots.map(([, l]) => h("div", {}, l))));
  for (let i = 0; i < 7; i++) {
    const d = addDays(s, i), k = ymd(d), row = STATE.meals[k] || {};
    tbl.append(h("div", { class: "meal-row" + (k === today ? " today" : "") },
      h("div", { class: "d" }, d.toLocaleDateString([], { weekday: "short" }), h("b", {}, d.getDate())),
      slots.map(([slot]) => {
        const inp = h("input", { value: row[slot] || "", placeholder: "—" });
        inp.addEventListener("change", () => {
          const v = inp.value.trim();
          commit(st => {
            const r = st.meals[k] ||= {};
            if (v) r[slot] = v; else delete r[slot];
            if (!Object.keys(r).length) delete st.meals[k];
          }, { silent: true });
        });
        inp.addEventListener("keydown", e => { if (e.key === "Enter") inp.blur(); });
        return inp;
      })));
  }
  m.append(h("div", { class: "meals-layout" }, tbl, pantryPanel(s)));
}

/* pantry + meal ideas */
UI.ideas = { list: [], meal: "dinner", notes: "", busy: false, error: "" };
function pantryPanel(weekStart) {
  const panel = h("div", { class: "pantry" });
  const inp = h("input", { placeholder: "Add food, e.g. chicken, rice, eggs", enterkeyhint: "done" });
  const add = () => {
    const items = inp.value.split(/[,\n]/).map(t => t.trim()).filter(Boolean);
    if (!items.length) return;
    const have = new Set(STATE.pantry.map(p => p.text.toLowerCase()));
    const fresh = items.filter(t => { const k = t.toLowerCase(); if (have.has(k)) return false; have.add(k); return true; }).map(text => ({ id: uid(), text }));
    commit(st => { st.pantry.push(...fresh.filter(f => !st.pantry.some(p => p.text.toLowerCase() === f.text.toLowerCase()))); });
    setTimeout(() => { const i = $(".pantry .add-row input"); if (i) i.focus(); }, 0);
  };
  inp.addEventListener("keydown", e => { if (e.key === "Enter") add(); });
  panel.append(
    h("div", { class: "pantry-h" }, h("h3", {}, "In the house"),
      STATE.pantry.length ? h("button", { class: "linkish", onclick: () => openModal("Clear the pantry list?", h("p", {}, "This removes everything from the list."),
        [["Cancel", "", () => {}], ["Clear", "primary", () => commit(st => { st.pantry = []; })]]) }, "Clear all") : null),
    h("p", { class: "muted small" }, "What food do you have? Add a few things at a time, separated by commas."),
    h("div", { class: "add-row" }, inp, h("button", { class: "btn primary", onclick: add }, "Add")),
    h("div", { class: "chips-wrap" }, STATE.pantry.length
      ? STATE.pantry.map(it => h("span", { class: "pchip" }, it.text,
          h("button", { "aria-label": "Remove " + it.text, onclick: () => commit(st => { st.pantry = st.pantry.filter(x => x.id !== it.id); }) }, "×")))
      : h("p", { class: "muted small" }, "Nothing added yet.")));
  if (!CFG.ai_enabled && !CFG.recipes_enabled) {
    panel.append(h("div", { class: "ideas-off" },
      h("p", {}, "Want recipes you can make with what's in the house? Turn on the recipe database or Claude meal ideas in Settings."),
      h("button", { class: "btn", onclick: () => { UI.tab = "settings"; render(); } }, "Open Settings")));
    return panel;
  }
  const I = UI.ideas, empty = !STATE.pantry.length;
  const notes = CFG.ai_enabled ? h("input", { value: I.notes, placeholder: "Notes for Claude, e.g. quick, kid-friendly, no pork" }) : null;
  if (notes) notes.addEventListener("input", () => { I.notes = notes.value; });
  const label = (kind, text) => I.busy === kind ? "Searching…" : text;
  panel.append(h("div", { class: "ideas" },
    h("h3", {}, "What can we make?"),
    seg([["breakfast", "Breakfast"], ["lunch", "Lunch"], ["dinner", "Dinner"]], I.meal, v => { I.meal = v; render(); }),
    notes,
    empty ? h("p", { class: "muted small" }, "Add some food above first.") : null,
    h("div", { class: "idea-btns" },
      CFG.recipes_enabled ? h("button", { class: "btn primary", disabled: !!I.busy || empty, onclick: () => suggestMeals("recipes") }, label("recipes", "🔎 Find recipes")) : null,
      CFG.ai_enabled ? h("button", { class: "btn" + (CFG.recipes_enabled ? "" : " primary"), disabled: !!I.busy || empty, onclick: () => suggestMeals("ai") }, label("ai", "✨ Ask Claude")) : null),
    I.error ? h("p", { class: "status err" }, I.error) : null,
    I.list.length ? h("p", { class: "muted small" }, I.source === "spoonacular" ? "Recipes from the Spoonacular database" : "Ideas written by Claude") : null,
    I.list.map(idea => ideaCard(idea, weekStart))));
  return panel;
}
async function suggestMeals(kind) {
  const I = UI.ideas;
  I.busy = kind; I.error = ""; render();
  try {
    let res;
    if (API.demo) { await new Promise(r => setTimeout(r, 700)); res = kind === "recipes" ? demoRecipes() : demoIdeas(); }
    else {
      const r = await fetch(kind === "recipes" ? "api/recipes" : "api/meal-ideas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ meal: I.meal, notes: I.notes, count: 3 }) });
      res = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(res.error || "Something went wrong. Try again.");
    }
    I.list = res.ideas; I.source = res.source || "claude";
  } catch (e) { I.error = e.message === "Failed to fetch" ? "Can't reach the Hearth server right now." : e.message; }
  I.busy = false;
  if (UI.tab === "meals") render();
}
function ideaCard(idea, weekStart) {
  const I = UI.ideas;
  const days = [...Array(7)].map((_, i) => addDays(weekStart, i));
  const daySel = h("select", {}, days.map(d => h("option", { value: ymd(d) }, d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }))));
  const todayKey = ymd(new Date());
  if (days.some(d => ymd(d) === todayKey)) daySel.value = todayKey;
  const meta = [idea.time_minutes ? `⏱ ${idea.time_minutes} min` : null, idea.uses.length ? `Uses: ${idea.uses.join(", ")}` : null].filter(Boolean).join(" · ");
  const full = idea.ingredients && idea.ingredients.length;
  return h("div", { class: "idea" },
    idea.image ? h("img", { class: "idea-img", src: idea.image, alt: "", loading: "lazy", onerror: e => e.target.remove() }) : null,
    h("div", { class: "idea-name" }, idea.name),
    idea.description ? h("div", { class: "idea-desc" }, idea.description) : null,
    meta ? h("div", { class: "muted small" }, meta) : null,
    idea.missing.length
      ? h("div", { class: "need" }, h("span", {}, "Need: " + idea.missing.join(", ")),
          h("button", { class: "linkish", onclick: () => addToGroceries(idea.missing) }, "+ Groceries"))
      : h("div", { class: "need ok" }, "✓ You have everything"),
    full ? h("button", { class: "linkish left", onclick: () => showRecipe(idea) }, "See the full recipe")
         : idea.steps.length ? h("details", { class: "steps" }, h("summary", {}, "How to make it"), h("ol", {}, idea.steps.map(st => h("li", {}, st)))) : null,
    h("div", { class: "plan-row" }, daySel, h("button", { class: "btn", onclick: () => {
      const k = daySel.value, slot = I.meal;
      commit(st => { (st.meals[k] ||= {})[slot] = idea.name; });
      toast(`Added to ${parseYmd(k).toLocaleDateString([], { weekday: "long" })} ${slot}`);
    } }, `Plan for ${I.meal}`)));
}
function showRecipe(idea) {
  const missing = new Set(idea.missing.map(m => m.toLowerCase()));
  const isMissing = line => [...missing].some(m => line.toLowerCase().includes(m));
  const facts = [idea.time_minutes ? `${idea.time_minutes} minutes` : null, idea.servings ? `serves ${idea.servings}` : null].filter(Boolean).join(" · ");
  const source = idea.source_url && !KIOSK
    ? h("a", { href: idea.source_url, target: "_blank", rel: "noopener" }, idea.source_name || "the original recipe")
    : h("b", {}, idea.source_name || "Spoonacular");
  openModal(idea.name, h("div", { class: "recipe" },
    idea.image ? h("img", { class: "recipe-img", src: idea.image, alt: "", onerror: e => e.target.remove() }) : null,
    facts ? h("p", { class: "muted" }, facts) : null,
    h("h4", {}, "Ingredients"),
    h("ul", { class: "ingr" }, idea.ingredients.map(line => h("li", { class: isMissing(line) ? "miss" : "" }, line, isMissing(line) ? h("span", { class: "tag" }, "need") : null))),
    h("h4", {}, "Steps"),
    idea.steps.length ? h("ol", { class: "rsteps" }, idea.steps.map(st => h("li", {}, st))) : h("p", { class: "muted" }, "This recipe's steps are on the original site."),
    h("p", { class: "muted small" }, "Recipe from ", source, KIOSK && idea.source_url ? " (open Hearth on your phone to visit the site)" : "")),
    [idea.missing.length ? ["+ Missing to groceries", "", () => { addToGroceries(idea.missing); return false; }] : null, ["Close", "primary", () => {}]].filter(Boolean));
}
function addToGroceries(items) {
  const list = STATE.lists.find(l => l.id === "grocery") || STATE.lists[0];
  if (!list) { toast("Make a list in the Lists tab first"); return; }
  const adds = items.map(text => ({ id: uid(), text, done: false }));
  commit(st => {
    const l = st.lists.find(x => x.id === list.id); if (!l) return;
    for (const a of adds) if (!l.items.some(i => !i.done && i.text.toLowerCase() === a.text.toLowerCase())) l.items.unshift(a);
  });
  toast(`Added to ${list.name}`);
}
function demoRecipes() {
  return { source: "spoonacular", meal: UI.ideas.meal, ideas: [
    { name: "Easy Chicken Fried Rice", image: "", time_minutes: 30, servings: 4, uses: ["chicken", "rice", "eggs", "frozen peas", "soy sauce"], missing: ["green onions"],
      ingredients: ["3 cups cooked rice, cold", "2 chicken breasts, diced", "2 eggs, beaten", "1 cup frozen peas", "3 tbsp soy sauce", "2 green onions, sliced", "1 tbsp oil"],
      steps: ["Heat oil in a large skillet and cook the chicken until golden, about 6 minutes. Set aside.", "Scramble the eggs in the same pan and break them into pieces.", "Add the rice and peas and stir-fry for 4 minutes.", "Return the chicken, add soy sauce and toss. Top with green onions."],
      source_name: "Example Kitchen (demo)", source_url: "" },
    { name: "Black Bean & Cheese Quesadillas", image: "", time_minutes: 15, servings: 4, uses: ["tortillas", "cheddar", "black beans"], missing: [],
      ingredients: ["8 flour tortillas", "1 can black beans, drained", "2 cups shredded cheddar", "salsa, to serve"],
      steps: ["Mash the beans lightly.", "Spread beans and cheese over half the tortillas and top with the rest.", "Cook in a dry pan 2 to 3 minutes per side until golden.", "Cut into wedges and serve with salsa."],
      source_name: "Example Kitchen (demo)", source_url: "" }
  ] };
}
function demoIdeas() {
  return { ideas: [
    { name: "Chicken fried rice", description: "Crispy rice tossed with chicken, eggs and frozen peas in a quick soy glaze.", time_minutes: 25,
      uses: ["chicken", "rice", "eggs", "frozen peas", "soy sauce"], missing: ["green onions"],
      steps: ["Cook the rice (day-old is best).", "Brown diced chicken in oil, then set aside.", "Scramble the eggs in the same pan.", "Add rice, peas and chicken; stir-fry 5 minutes.", "Season with soy sauce and top with green onions."] },
    { name: "Cheesy chicken quesadillas", description: "Golden tortillas stuffed with chicken, cheese and black beans.", time_minutes: 20,
      uses: ["chicken", "tortillas", "cheddar", "black beans"], missing: [],
      steps: ["Shred or dice cooked chicken.", "Fill tortillas with chicken, beans and cheese.", "Toast in a pan 2-3 minutes per side.", "Cut into wedges and serve with salsa."] },
    { name: "Tomato egg drop soup", description: "A cozy, ten-minute soup with silky eggs and tomatoes.", time_minutes: 15,
      uses: ["eggs", "canned tomatoes", "chicken broth"], missing: ["cornstarch"],
      steps: ["Simmer broth and tomatoes 5 minutes.", "Thicken with a little cornstarch slurry.", "Slowly pour in beaten eggs while stirring.", "Season and serve."] }
  ], meal: UI.ideas.meal };
}
