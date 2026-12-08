/* Hearth: Photo screensaver: the slideshow, and adding or removing photos in Settings. */
"use strict";

/* ---------- slideshow ---------- */
/* After a while without a touch, the wall screen shows the family's photos
   one by one, in a shuffled order, with the time in the corner. A tap ends it. */
const SHOW = { on: false, order: [], last: "", layer: 0, timer: 0 };
const photoList = () => CFG.photos || [];
function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function startSlideshow() {
  if (SHOW.on || !photoList().length) return;
  SHOW.on = true; SHOW.order = [];
  const box = $("#slides");
  box.replaceChildren(h("div", { class: "slide" }), h("div", { class: "slide" }), h("div", { class: "slide-clock" }));
  box.classList.add("on");
  slideClock();
  nextSlide();
}
function stopSlideshow() {
  if (!SHOW.on) return;
  SHOW.on = false; clearTimeout(SHOW.timer);
  const box = $("#slides");
  box.classList.remove("on"); box.replaceChildren();
}
function nextSlide() {
  clearTimeout(SHOW.timer);
  if (!SHOW.on) return;
  const list = photoList();
  if (!list.length) return stopSlideshow();
  if (!SHOW.order.length) {
    SHOW.order = shuffled(list);
    if (SHOW.order.length > 1 && SHOW.order[0] === SHOW.last) SHOW.order.push(SHOW.order.shift());
  }
  const src = SHOW.order.shift();
  if (!list.includes(src)) return nextSlide();  // removed since the order was picked
  const img = new Image();
  img.onload = () => {
    if (!SHOW.on) return;
    SHOW.last = src;
    const layers = $("#slides").querySelectorAll(".slide");
    SHOW.layer = 1 - SHOW.layer;
    layers[SHOW.layer].replaceChildren(h("div", { class: "slide-bg", style: `background-image:url("${src}")` }), img);
    layers[SHOW.layer].classList.add("show");
    layers[1 - SHOW.layer].classList.remove("show");
    SHOW.timer = setTimeout(nextSlide, ((CFG.screensaver || {}).every || 20) * 1000);
  };
  img.onerror = () => { if (SHOW.on) SHOW.timer = setTimeout(nextSlide, 2000); };
  img.alt = ""; img.src = src;
}
function slideClock() {
  const c = SHOW.on && $("#slides .slide-clock");
  if (c) c.replaceChildren($("#clock").textContent + " " + $("#ampm").textContent, h("small", {}, fmtLong(new Date())));
}
/* Called every 30 seconds from housekeeping(). */
function checkSlideshow() {
  const ss = CFG.screensaver, night = document.body.classList.contains("night");
  if (SHOW.on) {
    if (!ss || !photoList().length || night) stopSlideshow();
    return;
  }
  // Only on a wall screen or tablet that's being looked at: not on phones.
  if (!ss || night || document.hidden || innerWidth < 760 || UI.tab === "setup") return;
  if ($("#modal") || $("#pinmodal") || isTyping()) return;
  if (Date.now() - lastTouch > ss.after * 60000) startSlideshow();
}

/* ---------- Settings: add and remove photos ---------- */
/* Phones take big photos (and iPhones save HEIC). Shrink each one in the
   browser to a JPEG that's plenty for a wall screen before sending it. */
function shrinkPhoto(file, max = 2560) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext("2d");
      g.fillStyle = "#000"; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => b ? resolve(b) : reject(new Error("unreadable")), "image/jpeg", 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("unreadable")); };
    img.src = url;
  });
}
async function uploadPhotos(files) {
  if (!files.length) return;
  if (API.demo) { toast("The demo can't keep photos. On your own Hearth server, they're saved there."); return; }
  let added = 0, unreadable = 0;
  for (const [i, file] of files.entries()) {
    toast(files.length > 1 ? `Adding photo ${i + 1} of ${files.length}…` : "Adding the photo…");
    let blob;
    try { blob = await shrinkPhoto(file); } catch { unreadable++; continue; }
    try { await settingsCall("POST", "api/photos", blob); added++; }
    catch (e) { if (e.message !== "cancelled") toast(e.message); render(); return; }
  }
  render();
  if (unreadable) toast(`Added ${added} photo${added === 1 ? "" : "s"}. ${unreadable} couldn't be read; try JPEG or PNG.`);
  else toast(added === 1 ? "Photo added" : `${added} photos added`);
}
function removePhoto(src) {
  const status = h("div", { class: "status" });
  openModal("Remove this photo?", h("div", {}, h("img", { src, alt: "", class: "photo-preview" }),
    h("p", { class: "muted small" }, "It's removed from Hearth only. The copy on your phone stays."), status),
    [["Cancel", "", () => {}], ["Remove", "danger", () => {
      settingsCall("DELETE", `api/${src}`)
        .then(() => { closeModal(); render(); toast("Photo removed"); })
        .catch(e => errMsg(status, e));
      return false;
    }]]);
}
function photosEditor() {
  const list = photoList(), ss = CFG.screensaver;
  const input = h("input", { type: "file", accept: "image/*", multiple: true, style: "display:none" });
  input.addEventListener("change", () => uploadPhotos([...input.files]));
  const tip = !API.demo && location.host && innerWidth >= 760
    ? h("p", { class: "muted small" }, "Tip: add photos straight from your phone. Open ", h("b", {}, `http://${location.host}`), " there, then ⚙ Settings → Photo screensaver.")
    : null;
  return h("div", {},
    list.length
      ? h("div", { class: "photo-grid" }, list.map(src => h("div", { class: "photo-tile" },
          h("img", { src, alt: "", loading: "lazy" }),
          h("button", { class: "photo-del", "aria-label": "Remove photo", onclick: () => removePhoto(src) }, "×"))))
      : h("p", { class: "muted" }, "No photos yet."),
    h("div", { class: "row-btns" },
      h("button", { class: "btn primary", onclick: () => input.click() }, "+ Add photos"),
      list.length ? h("button", { class: "btn", onclick: startSlideshow }, "▶ Show now") : null),
    input, tip,
    h("div", { class: "sgrid", style: "margin-top:16px" },
      h("label", {}, "Show photos when idle"),
      seg([["on", "On"], ["off", "Off"]], ss ? "on" : "off", v => saveSettings({ screensaver: v === "on" ? { after: 5, every: 20 } : null })),
      ss ? [
        h("label", {}, "Start after"),
        seg([[2, "2 min"], [5, "5 min"], [10, "10 min"], [30, "30 min"]], ss.after, v => saveSettings({ screensaver: { ...ss, after: v } })),
        h("label", {}, "Each photo for"),
        seg([[10, "10 sec"], [20, "20 sec"], [60, "1 min"], [300, "5 min"]], ss.every, v => saveSettings({ screensaver: { ...ss, every: v } }))
      ] : null),
    h("p", { class: "muted small", style: "margin-top:12px" }, "Photos are kept on your Hearth server, not in the backup file, so keep your own copies."));
}
