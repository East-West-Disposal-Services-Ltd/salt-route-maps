
window.__appMain = (function(){
"use strict";
// Snapshot of this page's own source, taken before anything changes the DOM,
// so "Download map file" can write a copy with the data baked in.
let SOURCE = "<!DOCTYPE html>\n" + document.documentElement.outerHTML;
// The website is split into files (app.css, i18n.js, app.js, boot.js) so phones load and cache it faster.
// "Download map file" still needs one self-contained page, so those files are put back inline here.
(async () => { try {
  const re = /<script src="((?:i18n|app|boot)\.js\?v=[^"]*)"><\/script>|<link rel="stylesheet" href="(app\.css\?v=[^"]*)">/g;
  const parts = [...SOURCE.matchAll(re)]; if (!parts.length) return;
  let out = SOURCE;
  for (const m of parts){
    const f = m[1] || m[2], t = await (await fetch(f)).text();
    out = out.replace(m[0], () => m[2] ? "<style>" + t + "</style>" : "<script>" + t + "</scr" + "ipt>");
  }
  SOURCE = out;
} catch(e){} })();

const HOSTED = "https://east-west-disposal-services-ltd.github.io/salt-route-maps/";
const COLORS = ["#1a73e8","#d93025","#188038","#f29900","#9334e6","#e8710a","#12a4af","#c5221f","#5f6368","#b80672"];
const uid = () => Math.random().toString(36).slice(2,10) + Date.now().toString(36).slice(-4);
const $ = (s, el=document) => el.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
// "22 Calls": a run counts its calls (stop numbers), not its pins (a call can have more than one pin)
const callCount = l => new Set((l.places || []).map((p, i) => stopNum(p, i))).size;
const callsTxt = l => { const n = callCount(l); return n + (n === 1 ? " Call" : " Calls"); };
const stopNum = (p, i) => { const m = /^#\s*(\d+)/.exec(p.note || ""); return m ? m[1] : (p.stopNo || String(i + 1)); };
const SM = window.EMBEDDED_SITEMAPS || {};
window.__smRefresh = () => { try { render(); } catch(e){} };
// 🔄 The routes changed since this phone opened them: load them by themselves, but only when the person isn't in the middle of
// something (logging a property, typing, driving, taking a photo, or touched the screen in the last few seconds).
window.__routesUpdated = () => {
  try { runsBar("🔄 Your routes were updated", true); } catch(e){}
  if (window.__rtPending) return; window.__rtPending = true;
  const busy = () => document.hidden || (document.getElementById("dlg") || {}).open || document.body.classList.contains("navmode")
    || (document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) || Date.now() - (window.__lastTouch || 0) < 5000;
  const go = () => { if (busy()) return setTimeout(go, 3000); try { localStorage.setItem("routemaps:rtUpd", String(Date.now())); } catch(e){} location.reload(); };
  setTimeout(go, 1500);
};
document.addEventListener("pointerdown", () => { window.__lastTouch = Date.now(); }, true);
if (window.__routesPending){ window.__routesPending = false; window.__routesUpdated(); }   // they came in while the section picker was showing
document.addEventListener("keydown", () => { window.__lastTouch = Date.now(); }, true);
try { if (Date.now() - (+localStorage.getItem("routemaps:rtUpd") || 0) < 60000){ localStorage.removeItem("routemaps:rtUpd"); setTimeout(() => { try { toast("🔄 Routes updated", 3000); } catch(e){} }, 1800); } } catch(e){}
const hasSM = p => !!(p.smimg && SM[p.smimg]) || !!p.sitemap;
const smChip = (p, extra="") => hasSM(p) ? `<a class="smchip" href="${esc(p.smimg && SM[p.smimg] ? "#" : p.sitemap)}" ${p.smimg && SM[p.smimg] ? `data-sm="${p.id}"` : `target="_blank" rel="noopener"`} ${extra}>📄 Site map</a>` : "";
const hasLoc = p => typeof p.lat === "number" && typeof p.lng === "number" && !isNaN(p.lat) && !isNaN(p.lng);

// ---------- state ----------
function blankMap(){
  return {id: uid(), title: "Route Maps", savedAt: 0, showLines: true, layout: "mobile",
    view: {lat: 43.7, lng: -79.39, z: 11},
    lists: [{id: uid(), name: "My first list", color: COLORS[0], visible: true, places: []}]};
}
function normalize(m){
  if (!m || !Array.isArray(m.lists)) return blankMap();
  m.id = m.id || uid(); m.title = m.title || "Route Maps";
  if (typeof m.showLines !== "boolean") m.showLines = true;
  if (!["desktop","mobile","auto"].includes(m.layout)) m.layout = "mobile";
  m.lists.forEach((l,i) => { l.id = l.id || uid(); l.name = l.name || ("List " + (i+1));
    l.color = l.color || COLORS[i % COLORS.length]; l.visible = l.visible !== false;
    l.places = (l.places || []).map(p => ({id: p.id || uid(), name: p.name || "", address: p.address || "",
      note: p.note || "", sitemap: p.sitemap || "", smimg: p.smimg || "", lat: p.lat == null ? null : +p.lat, lng: p.lng == null ? null : +p.lng, ...(p.stopNo ? {stopNo: String(p.stopNo)} : {}), ...(p.sb != null && p.sb !== "" ? {sb: +p.sb} : {}), ...(p.tags ? {tags: String(p.tags)} : {})})); });
  m.lists.forEach(l => { l.places = mergeMulti(l.places); });
  return m;
}
// One property per call: "70-88 Coleman Ave" used to come in as two pins (Start 70 / End 88), and "431+433 Queen St E" was named
// after the first address only. Keep ONE pin named as written (pin + navigation stay on the first address), one scope of work.
function mergeMulti(places){
  const ends = new Set();
  places.forEach(p => { const e = /^#\s*(\d+)\s*End\s*\(([^)]*)\)/i.exec(p.note || ""); if (e) ends.add(e[1] + "|" + e[2].trim().toLowerCase()); });
  const out = [];
  places.forEach(p => {
    const note = p.note || "";
    if (/^#\s*\d+\s*End\s*\(/i.test(note)){
      const e = /^#\s*(\d+)\s*End\s*\(([^)]*)\)/i.exec(note);
      if (places.some(q => q !== p && new RegExp("^#\\s*" + e[1] + "\\s*Start\\s*\\(", "i").test(q.note || ""))) return;   // its Start pin carries the property
      out.push(p); return; }
    const st = /^#\s*(\d+)\s*Start\s*\(([^)]*)\)\s*(?:\(incl\.\s*([^)]*)\))?\s*-?\s*([\s\S]*)$/i.exec(note);
    if (st){ const [, n, range, incl, rest] = st;
      out.push({...p, name: range.trim() + (incl ? " + " + incl.trim() : ""), note: `#${n} -${incl ? ` (incl. ${incl.trim()})` : ""} ${rest}`.replace(/\s+$/, "")}); return; }
    const pl = /^#\s*\d+\s*-\s*\(incl\.\s*([^)]*)\)/i.exec(note);
    if (pl && !/\+/.test(p.name || "")){
      const parts = [p.name, ...pl[1].split(/\s*\+\s*/)].map(x => /^(\d+[A-Za-z]?(?:[-\/]\d+[A-Za-z]?)*)\s+(.+)$/.exec(String(x).trim()));
      const same = parts.every(x => x && x[2].toLowerCase() === parts[0][2].toLowerCase());
      out.push({...p, name: same ? parts.map(x => x[1]).join("+") + " " + parts[0][2] : [p.name, ...pl[1].split(/\s*\+\s*/)].join(" + ")}); return; }
    out.push(p);
  });
  return out;
}
function lsGet(k){ try { return JSON.parse(localStorage.getItem(k)); } catch(e){ return null; } }
function lsSet(k,v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} }

// ---------- Admin / view-only ----------
// Everyone can view, drive and share. Only an admin (signed in on this device) can change routes, pins or info.
const ADMIN_SALT = "e415437f50c41d15", ADMIN_HASH = "fd2533b5c7753ef77d87e2cc6147a555fcae73ac07f460ec2c18d77497c3af3f";
let ADMIN = window.__ACCESS ? window.__ACCESS.role === "admin" : lsGet("routemaps:admin") === ADMIN_HASH;
async function sha256hex(t){ const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join(""); }
function applyRole(){ document.body.classList.toggle("viewonly", !ADMIN); document.body.classList.toggle("site", !!window.__FROM_SITE); const t = $("#mapTitle"); if (t) t.readOnly = !ADMIN; try { applyPins(); } catch(e){} }

// salt-box counts come only from the sync, so the admin's own copy always takes them from the published routes
function withSb(m, emb){
  const sb = {}; emb.lists.forEach(l => l.places.forEach(p => { if (p.sb != null) sb[p.id] = p.sb; }));
  m.lists.forEach(l => l.places.forEach(p => { if (sb[p.id] != null) p.sb = sb[p.id]; }));
  return m;
}
{ document.body.classList.remove("sec-snow", "sec-disposal", "sec-commercial"); document.body.classList.add("sec-" + (window.__SECTION || "snow")); }
function isDispLike(){ return window.__SECTION === "disposal" || window.__SECTION === "commercial"; }
let S = (function load(){
  const fromHash = window.__HASH_MAP;
  if (fromHash) return normalize(fromHash);
  const emb = window.EMBEDDED_MAP ? normalize(window.EMBEDDED_MAP) : null;
  if (emb) return emb;   // runs always come from the snow database (no edits in the app, so no saved copy may replace them)
  const lastId = lsGet("routemaps:last");
  const key = "routemaps:" + (emb ? emb.id : lastId);
  const local = lsGet(key);
  // only the admin's own unpublished edits may replace the published routes (never a copy saved while signed in as a driver)
  if (emb && local && local.savedBy === "admin" && (local.savedAt||0) > (emb.savedAt||0)){
    // a newer publish (e.g. from the snow-database sync) wins, unless the admin has real edits that were never published
    const newerPub = (emb.publishedAt || 0) > (local.publishedAt || 0), edited = (local.editedAt || 0) > (local.publishedAt || 0);
    if (!newerPub) return withSb(normalize(local), emb);
    if (!edited) return emb;
    window.__NEWER_PUBLISH = true; return withSb(normalize(local), emb);
  }
  if (emb) return emb;
  if (local) return normalize(local);
  return blankMap();
})();

let ui = {openList: null, selPlace: null, editPlace: null, results: null, pick: null};
let undoStack = [];

function save(){
  if (isDispLike() || window.__SECTION === "services") return;   // disposal orders and commercial routes come from the office sheet; nothing to store
  if (!ADMIN && window.EMBEDDED_MAP) return;   // drivers and viewers never store their own copy of the routes
  S.savedAt = Date.now(); S.savedBy = ADMIN ? "admin" : "";
  lsSet("routemaps:" + S.id, S); lsSet("routemaps:last", S.id);
  if (ADMIN) scheduleRunsSync();
}
// ---------- Runs tab keeps itself up to date: a couple of minutes after the admin stops editing runs, it is re-measured and sent ----------
let runsSyncT = null;
function runsSig(){   // changes whenever a run is added, renamed, recoloured, or its stops change or move
  let h = 0; const str = JSON.stringify((S.lists || []).map(l => [l.id, l.name, l.color, (l.places || []).map(p => [p.id, p.stopNo, p.lat && +(+p.lat).toFixed(5), p.lng && +(+p.lng).toFixed(5)])]));
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return String(h);
}
function scheduleRunsSync(delay){
  if (isDispLike() || !ADMIN) return;
  clearTimeout(runsSyncT);
  runsSyncT = setTimeout(async () => {
    if (!ADMIN || !ADMIN_KEYS || !logUrl() || !navigator.onLine) return;   // only when already signed in as admin: never asks for the passcode
    if (typeof NAV !== "undefined" && NAV.on){ scheduleRunsSync(); return; }   // not while driving
    if (runsSig() === lsGet("routemaps:runsSig")) return;                    // nothing changed since the last update
    await updateRunsSheet(true);
  }, delay || 120000);
}
window.__runsSync = scheduleRunsSync;
// the published routes are newer than this admin's copy, which has unpublished edits: offer to switch
if (window.__NEWER_PUBLISH) setTimeout(() => {
  const b = document.createElement("button"); b.type = "button"; b.id = "newerPubBar";
  b.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:calc(70px + env(safe-area-inset-bottom));z-index:100000;background:#e8710a;color:#fff;border:0;border-radius:14px;padding:12px 16px;font:600 14px system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.3);max-width:92vw;text-align:left";
  b.innerHTML = "🔄 Newer routes were published (e.g. by the sync). Tap to load them.<br><small style='font-weight:400'>Your unpublished edits on this device will be replaced. To keep them instead, use Menu → ⬆ Publish to site.</small>";
  b.onclick = () => { try { localStorage.removeItem("routemaps:" + S.id); } catch(e){} location.reload(); };
  document.body.appendChild(b);
}, 1500);
setTimeout(() => scheduleRunsSync(20000), 0);   // also catch up shortly after the admin opens the app
function commit(fn, opts={}){
  if (!ADMIN && !opts.view){ toast("View only. Only the admin can change routes."); render({noFit: true}); return; }
  undoStack.push(JSON.stringify(S)); if (undoStack.length > 60) undoStack.shift();
  fn(); if (!opts.view) S.editedAt = Date.now(); save(); render(opts);
}
function undo(){
  if (!undoStack.length) return toast("Nothing to undo");
  S = JSON.parse(undoStack.pop()); save();
  if (ui.openList && !getList(ui.openList)) ui.openList = null;
  render(); toast("Undone");
}
const snowLists = () => (window.__SECTION || "snow") === "snow" ? S.lists : (window.__SNOWL || (window.__SNOWL = window.__SNOW_MAP ? normalize(window.__SNOW_MAP).lists : []));
const getList = id => S.lists.find(l => l.id === id) || ((window.__SECTION || "snow") !== "snow" ? snowLists().find(l => l.id === id) : undefined);
function findPlace(pid){ for (const l of S.lists){ const i = l.places.findIndex(p => p.id === pid); if (i > -1) return {list: l, place: l.places[i], index: i}; } return null; }

// ---------- map ----------
const map = L.map("map", {zoomControl: true, rotate: true, touchRotate: false, zoomSnap: 0, zoomDelta: 1, wheelPxPerZoomLevel: 90, bearing: 0, shiftKeyRotate: true, rotateControl: {closeOnZeroBearing: true, position: "topleft"}}).setView([S.view.lat, S.view.lng], S.view.z);
const street = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
  {crossOrigin: true, maxZoom: 20, maxNativeZoom: 19, attribution: "Tiles &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors"});
const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  {maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'});
const esriAttr = "Imagery &copy; Esri, Maxar, Earthstar Geographics";
const sat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {maxZoom: 20, maxNativeZoom: 19, attribution: esriAttr});
const satLabels = L.layerGroup([
  L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {maxZoom: 20, maxNativeZoom: 19, attribution: esriAttr}),
  L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}", {maxZoom: 20, maxNativeZoom: 19}),
  L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", {maxZoom: 20, maxNativeZoom: 19})
]);
// Mapbox public token, locked in Mapbox to this site's address (it only works from east-west-disposal-services-ltd.github.io/salt-route-maps)
const MAPBOX_TOKEN = "pk.eyJ1IjoiZWFzdC13ZXN0LXNlcnZpY2UiLCJhIjoiY214ZHFiY2E1MDJhaTJ4b250azYwcWhhNyJ9.Kwkj45hngQLLJG9-mAi20A";
let MB_OFF = false;   // set if Mapbox refuses the token (wrong site, bad token): the free servers carry on alone
// ---------- Mapbox maps (the default): a Mapbox map is drawn under the regular map, which stays on top for pins, route lines
// and the crew dots and still handles every touch; the Mapbox map follows it. One Mapbox "map load" per app opening.
// Drive mode switches it to Mapbox's navigation style (day / night, live traffic on the roads). The Esri maps stay as options.
const GL = {map: null, div: null, loading: null, layer: null, style: "", ok: false};
const GLBase = L.Layer.extend({
  initialize(style){ this.mbStyle = style; },
  onAdd(){ GL.layer = this; glShow(); },
  onRemove(){ if (GL.layer === this){ GL.layer = null; glHide(); } }
});
const mbStreets = new GLBase("mapbox://styles/mapbox/streets-v12"), mbSat = new GLBase("mapbox://styles/mapbox/satellite-streets-v12");
const baseKey = "routemaps:base3";   // new key: everyone starts on the Mapbox map once
const bases = {"Mapbox": mbStreets, "Mapbox satellite": mbSat, "Map (Esri)": street, "Satellite (Esri)": sat, "Satellite + labels (Esri)": satLabels, "OpenStreetMap": osm};
(bases[lsGet(baseKey)] || (MAPBOX_TOKEN ? mbStreets : street)).addTo(map);
L.control.layers(bases, null, {position: "topright"}).addTo(map);
map.on("baselayerchange", e => { if (!GL.falling) lsSet(baseKey, e.name); });
const glNight = () => { const h = new Date().getHours(); return h >= 17 || h < 7; };
const glWantStyle = () => !GL.layer ? "" : (document.body.classList.contains("navmode") && lsGet("routemaps:navgl") === true)
  ? "mapbox://styles/mapbox/" + (glNight() ? "navigation-night-v1" : "navigation-day-v1") : GL.layer.mbStyle;
function glLoad(){
  if (window.mapboxgl) return Promise.resolve();
  if (GL.loading) return GL.loading;
  GL.loading = new Promise((res, rej) => {
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "https://api.mapbox.com/mapbox-gl-js/v3.9.4/mapbox-gl.css"; document.head.appendChild(css);
    const js = document.createElement("script"); js.src = "https://api.mapbox.com/mapbox-gl-js/v3.9.4/mapbox-gl-csp.js"; js.onload = res; js.onerror = () => { GL.loading = null; rej(new Error("load")); };
    document.head.appendChild(js); });
  return GL.loading;
}
// Mapbox can't be used (offline, old phone, token refused): fall back to the Esri map
function glFallback(){ const l = GL.layer; if (!l) return; GL.falling = true; map.removeLayer(l); if (!map.hasLayer(street)) street.addTo(map); GL.falling = false;
  toast("Showing the regular map (Mapbox map unavailable" + (GL.lastErr ? ": " + GL.lastErr : "") + ")", 6000); }
async function glShow(){
  if (!MAPBOX_TOKEN || GL.off) return setTimeout(glFallback, 0);
  try { await glLoad(); } catch(e){ return glFallback(); }
  if (!GL.layer) return;
  if (mapboxgl.supported && !mapboxgl.supported()) return glFallback();
  mapboxgl.accessToken = MAPBOX_TOKEN;
  // the map's background worker is loaded from this site, so its tile requests carry the site's address and the locked token is accepted
  if (!GL.worker){ GL.worker = true; mapboxgl.workerUrl = new URL("mapbox-gl-csp-worker.js?v=3.9.4", location.href).href; }
  const st = glWantStyle(), c = map.getCenter();
  if (!GL.map){
    const d = document.createElement("div"); d.id = "glMap";
    d.style.cssText = "position:absolute;inset:0;z-index:1;pointer-events:none";
    map.getContainer().prepend(d); GL.div = d; GL.style = st;
    try { GL.map = new mapboxgl.Map({container: d, style: st, interactive: false, center: [c.lng, c.lat], zoom: map.getZoom() - 1,
      bearing: map.getBearing ? -map.getBearing() : 0, fadeDuration: 0, attributionControl: true, performanceMetricsCollection: false}); }
    catch(e){ d.remove(); GL.map = null; return glFallback(); }
    // "Working" = the style arrived and at least one map tile was drawn. (Mapbox's "load" waits for every tile on screen,
    // which never happens while Drive mode keeps the map moving, so it isn't used.)
    GL.map.on("style.load", () => { GL.styled = true; });
    GL.map.on("data", e => { if (e.dataType === "source" && e.tile) GL.ok = true; });
    GL.map.on("error", e => { const er = e && e.error, code = er && (er.status || 0), url = String(er && er.url || "");
      GL.lastErr = (code || "") + " " + (url.split("?")[0].replace(/^https:\/\/[^/]+/, "") || String(er && er.message || "").slice(0, 60));
      // only give up if the map itself is refused (its style) or nothing has drawn yet; one bad tile or a refused
      // traffic / usage-report request leaves the rest of the map working
      if ((code === 401 || code === 403) && (!GL.ok || /\/styles\/v1\/[^/]+\/[^/]+$/.test(url.split("?")[0]))){ GL.off = true; glFallback(); } });
    // nothing drawn after 15 s (no signal, blocked): use the regular map
    setTimeout(() => { if (!GL.ok && GL.layer){ GL.lastErr = GL.lastErr || (GL.styled ? "no tiles in 15 s" : "style not loaded in 15 s"); glFallback(); } }, 15000);
  } else { GL.div.style.display = ""; glRestyle(); GL.map.resize(); }
  document.body.classList.add("glbase"); glSync();
}
function glHide(){ if (GL.div) GL.div.style.display = "none"; document.body.classList.remove("glbase"); }
function glRestyle(){ const st = glWantStyle(); if (GL.map && st && GL.style !== st){ GL.style = st; GL.map.setStyle(st); } glToggleBtn(); }
// Draw the Mapbox map in the same frame as the regular map moves (otherwise it trails one frame behind and looks shaky)
// A pinch can move the map several times between two screen frames: draw at most once per frame (the first time, so it
// matches what's on screen), and once more at the end of the frame for the last position.
function glRedraw(){
  const m = GL.map; if (GL.noSync || !m || !m.style || typeof m._render !== "function") return;
  const now = performance.now();
  if (now - (GL.lastDraw || 0) < 12){ if (!GL.trail){ GL.trail = requestAnimationFrame(() => { GL.trail = 0; glRedraw(); }); } return; }
  GL.lastDraw = now;
  try { if (m._frame){ m._frame.cancel(); m._frame = null; } m._render(); } catch(e){ GL.noSync = true; }
}
function glSync(){
  if (!GL.layer || !GL.map || GL.anim) return;
  const c = map.getCenter();
  GL.map.jumpTo({center: [c.lng, c.lat], zoom: map.getZoom() - 1, bearing: map.getBearing ? -map.getBearing() : 0});
  glRedraw();
}
map.on("move zoom rotate viewreset", glSync);
// Two-finger rotate (Menu switch, off unless turned on on this phone; pinch zoom is smoother without it)
function applyRotate(){
  try { if (uiPref("rot")) map.touchRotate.enable(); else { map.touchRotate.disable(); if (map.getBearing && map.getBearing()) map.setBearing(0); } } catch(e){}
}
applyRotate();
// Zoom animations (+/−, double-tap, mouse wheel, end of a pinch): the regular map scales around one fixed point over 0.25 s
// with its own easing curve. The Mapbox map does exactly the same, around the same point, so the two stay glued together.
const zEase = (() => { const x1 = 0, y1 = 0, x2 = .25, y2 = 1;        // CSS cubic-bezier(0,0,.25,1), Leaflet's zoom curve
  const B = (t, a, b) => 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t;
  return x => { let lo = 0, hi = 1, t = x; for (let i = 0; i < 18; i++){ t = (lo + hi) / 2; if (B(t, x1, x2) < x) lo = t; else hi = t; } return B(t, y1, y2); }; })();
map.on("zoomanim", e => {
  if (!GL.layer || !GL.map) return;
  const z0 = map.getZoom(), k = Math.pow(2, e.zoom - z0), c0 = map.project(map.getCenter(), z0), c1 = map.project(e.center, z0);
  const opts = {zoom: e.zoom - 1, duration: 250, easing: zEase};
  if (Math.abs(k - 1) > 1e-6){ const fp = map.unproject(c1.multiplyBy(k).subtract(c0).divideBy(k - 1), z0); opts.around = [fp.lng, fp.lat]; }
  else opts.center = [e.center.lng, e.center.lat];
  GL.anim = true; clearTimeout(GL.animT);
  GL.map.easeTo(opts);
  GL.animT = setTimeout(() => { GL.anim = false; glSync(); }, 270);
});
map.on("resize", () => { if (GL.layer && GL.map){ GL.map.resize(); glSync(); } });
// Drive mode: a button to switch between Mapbox's driving map and the normal map
function glToggleBtn(){
  let b = document.getElementById("glToggle");
  if (!b){ b = document.createElement("button"); b.id = "glToggle"; b.type = "button"; document.body.appendChild(b);
    b.onclick = () => { lsSet("routemaps:navgl", lsGet("routemaps:navgl") !== true); glRestyle(); }; }
  const drv = lsGet("routemaps:navgl") === true;
  b.textContent = drv ? "🗺 Normal map" : "🧭 Driving map";
  b.style.display = GL.layer ? "" : "none";
}
// keep the Mapbox logo / credit above Drive mode's bottom card, and the switch under the top banner
setInterval(() => { if (!document.body.classList.contains("navmode")) return;
  const nb = $("#navBot"), nt = $("#navTop");
  if (nb) document.body.style.setProperty("--nbh", (nb.offsetHeight + 14) + "px");
  if (nt) document.body.style.setProperty("--nth", nt.offsetHeight + "px"); }, 1000);
L.control.scale({imperial: false}).addTo(map);
const layer = L.layerGroup().addTo(map);
const markers = {};
map.on("moveend", () => { const c = map.getCenter(); S.view = {lat: +c.lat.toFixed(5), lng: +c.lng.toFixed(5), z: map.getZoom()}; if (!isDispLike()) lsSet("routemaps:" + S.id, S); });

function pinIcon(color, label, dim){
  return L.divIcon({className: "", iconSize: [28,28], iconAnchor: [14,28], popupAnchor: [0,-26],
    html: `<div class="pin${dim?" dim":""}" style="background:${color}"><span>${label}</span></div>`});
}
function aerialUrl(p, w=600, h=340, halfWidthM=90){
  const halfH = halfWidthM * h / w;
  const dLat = halfH / 111320, dLng = halfWidthM / (111320 * Math.cos(p.lat * Math.PI / 180));
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export?bbox=${(p.lng-dLng).toFixed(6)},${(p.lat-dLat).toFixed(6)},${(p.lng+dLng).toFixed(6)},${(p.lat+dLat).toFixed(6)}&bboxSR=4326&imageSR=3857&size=${w},${h}&format=jpg&f=image`;
}
const streetEmbed = p => `https://maps.google.com/maps?layer=c&cbll=${p.lat},${p.lng}&cbp=12,0,0,0,0&output=svembed`;
const streetLink = p => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${p.lat},${p.lng}`;
function popupHtml(l, p, i){
  const dir = hasLoc(p) ? `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}` : "";
  const photo = hasLoc(p) ? `<div class="photo" data-photo="${p.id}">
      <div class="photo-tabs"><button class="on" data-ptab="street">Street View</button><button data-ptab="aerial">Aerial</button></div>
      <div class="photo-body"><div class="msg">Loading Street View…</div></div>
    </div>` : "";
  const isD = getDone(l).has(stopNum(p, i));
  const acts = `<div class="pop-acts">${driveBtn(p, "🚗 Drive here")}${timerBtnHtml(l, stopNum(p, i), `type="button" class="pa-timer" data-ptimer="${p.id}"`)}${isD && isDispLike() ? `<button type="button" class="pa-done on" data-pdone="${p.id}">✓ Recorded · undo</button>` : ""}${logUrl() ? `<button type="button" class="pa-photo" data-pphoto="${p.id}">📷 Photo</button>` : ""}</div>`;
  return `<div class="pop">${acts}${photo}<b>${stopNum(p, i)}. ${esc(p.name || "Untitled")}</b>${p.address ? `<small>${esc(p.address)}</small>` : ""}
    <small>${esc(l.name)}</small>${isDispLike() ? scopeHtml(p) : ""}${sbHtml(p)}${wdHtml(l, stopNum(p, i), p)}${smChip(p)}
    <div class="links">${dir ? `<a href="${dir}" target="_blank" rel="noopener">Directions</a><a href="${streetLink(p)}" target="_blank" rel="noopener">Street View ↗</a>` : ""}</div></div>`;
}
// Done / Photo buttons in map popups and the list (one handler, works after any re-render)
document.addEventListener("click", ev => {
  const pd = ev.target.closest && ev.target.closest("[data-pdone]");
  if (pd){ ev.preventDefault(); ev.stopPropagation(); const f = findPlace(pd.dataset.pdone); if (!f) return;
    if (!getDone(f.list).has(stopNum(f.place, f.index))) return;   // only "undo" lives here; recording starts with ▶ Start service
    completeStop(f.list, f.place, f.index, on => {
      if (!on) pd.remove();
      renderSide(); toast(on ? "Stop " + stopNum(f.place, f.index) + " done ✓" : "Marked not done"); }); return; }
  const pt = ev.target.closest && ev.target.closest("[data-ptimer]");
  if (pt){ ev.preventDefault(); ev.stopPropagation(); const f = findPlace(pt.dataset.ptimer); if (!f) return;
    const num = stopNum(f.place, f.index);
    if (!noSvcTimer() && !timerGet(f.list, num)){ timerStart(f.list, num); pt.outerHTML = timerBtnHtml(f.list, num, `type="button" class="pa-timer" data-ptimer="${f.place.id}"`); toast("⏱ Service started at stop " + num); return; }
    const places = f.list.places.filter((q, k) => stopNum(q, k) === num);
    doneForm(f.list, places.length ? places : [f.place], num, det => { markDone(f.list, f.place, f.index, true, det); renderSide();
      document.querySelectorAll(`[data-ptimer="${f.place.id}"]`).forEach(b => b.outerHTML = timerBtnHtml(f.list, num, `type="button" class="pa-timer" data-ptimer="${f.place.id}"`));
      const pt2 = document.querySelector(`[data-ptimer="${f.place.id}"]`);
      if (pt2 && isDispLike() && !document.querySelector(`[data-pdone="${f.place.id}"]`)) pt2.insertAdjacentHTML("afterend", `<button type="button" class="pa-done on" data-pdone="${f.place.id}">✓ Recorded · undo</button>`); });
    return; }
  const pp = ev.target.closest && ev.target.closest("[data-pphoto]");
  if (pp){ ev.preventDefault(); ev.stopPropagation(); const f = findPlace(pp.dataset.pphoto); if (f) takePhoto(f.list, f.place, stopNum(f.place, f.index)); }
}, true);
function bindPhoto(el){
  const box = el.querySelector("[data-photo]"); if (!box) return;
  const f = findPlace(box.dataset.photo); if (!f) return; const p = f.place;
  const body = box.querySelector(".photo-body");
  const show = tab => {
    box.querySelectorAll("[data-ptab]").forEach(b => b.classList.toggle("on", b.dataset.ptab === tab));
    if (tab === "aerial"){
      body.innerHTML = `<div class="msg">Loading photo…</div><img alt="Aerial photo" src="${aerialUrl(p)}"><span class="dot"></span>`;
      const img = body.querySelector("img");
      img.onload = () => body.querySelector(".msg").style.display = "none";
      img.onerror = () => { img.style.display = "none"; body.querySelector(".msg").textContent = "No aerial photo available here"; };
      img.onclick = () => bigPhoto(p);
    } else {
      body.innerHTML = `<div class="msg">Loading Street View…<br><a href="${streetLink(p)}" target="_blank" rel="noopener">Open in Google Maps ↗</a></div><iframe src="${streetEmbed(p)}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" allowfullscreen title="Street View"></iframe>`;
    }
  };
  box.querySelectorAll("[data-ptab]").forEach(b => b.onclick = ev => { ev.stopPropagation(); show(b.dataset.ptab); });
  show("street");
}
function showSiteMap(p){
  const src = SM[p.smimg]; if (!src) return;
  const d = $("#dlg");
  $("#dlgBody").innerHTML = `<h3 style="margin-bottom:6px;position:sticky;top:0;z-index:3;display:flex;align-items:center;gap:10px;padding-right:12px!important"><span style="flex:1;min-width:0">📄 Site map · ${esc(p.name)}</span></h3>
    <div class="row" style="flex-wrap:wrap;gap:8px;margin-bottom:8px">
      <button class="btn" id="smSave">⬇ Save image</button><button class="btn" id="smClose" aria-label="Close" title="Close" style="min-width:52px;justify-content:center;font-size:20px;font-weight:700">✕</button>
    </div>
    <div id="smBox" style="position:relative;height:min(76vh,76dvh);overflow:hidden;border:1px solid var(--line);border-radius:10px;background:#fafafa;touch-action:none;user-select:none;-webkit-user-select:none;cursor:grab">
      <img id="smImg" src="${src}" alt="Site map for ${esc(p.name)}" draggable="false" style="position:absolute;left:0;top:0;width:100%;height:auto;transform-origin:0 0;will-change:transform;pointer-events:none"></div>
    <p style="margin:6px 0 0;font-size:13px;color:#6b7385">Drag with one finger to move around. Spread two fingers to zoom in, pinch to zoom out. Double-tap to zoom in or back out.</p>`;
  d.style.maxWidth = "min(980px,96vw)"; d.showModal();
  // 🔍 pinch / spread to zoom, drag to move, double-tap, mouse wheel, and the ＋ / － / Fit buttons
  const box = $("#smBox"), img = $("#smImg"), MAXZ = 8;
  let z = 1, tx = 0, ty = 0;
  const W = () => box.clientWidth, H = () => box.clientHeight, ih = () => img.offsetHeight || W();   // picture height at zoom 1
  const zMin = () => Math.min(1, H() / ih()), zFill = () => Math.max(1, H() / ih());   // whole picture / picture fills the box
  const clamp = () => {
    const w = W() * z, h = ih() * z;
    tx = w <= W() ? (W() - w) / 2 : Math.min(0, Math.max(W() - w, tx));
    ty = h <= H() ? (H() - h) / 2 : Math.min(0, Math.max(H() - h, ty));
  };
  const paint = () => { clamp(); img.style.transform = `translate(${tx}px,${ty}px) scale(${z})`; box.style.cursor = z > 1.01 || ih() > H() ? "grab" : "default"; };
  const zoomAt = (nz, cx, cy) => { nz = Math.max(zMin(), Math.min(MAXZ, nz)); tx = cx - (cx - tx) * nz / z; ty = cy - (cy - ty) * nz / z; z = nz; paint(); };
  const fit = () => { z = 1; tx = 0; ty = 0; zoomAt(zMin(), W() / 2, H() / 2); };   // opens all the way out: the whole site map shows
  img.onload = fit; if (img.complete) setTimeout(fit, 0);
  const rel = e => { const r = box.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const pts = new Map(); let last = null, lastC = null, pinch = null, lastTap = 0, moved = false;
  const scroller = () => { for (let n = box.parentElement; n; n = n.parentElement){ const cs = getComputedStyle(n);
    if (/(auto|scroll)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight + 1) return n; } return document.scrollingElement; };
  box.addEventListener("pointerdown", e => { box.setPointerCapture(e.pointerId); pts.set(e.pointerId, rel(e)); moved = false; lastC = [e.clientX, e.clientY];
    if (pts.size === 2){ const [a, b] = [...pts.values()]; pinch = {dist: Math.hypot(a[0] - b[0], a[1] - b[1]), z, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]}; }
    last = rel(e); });
  box.addEventListener("pointermove", e => { if (!pts.has(e.pointerId)) return; const pt = rel(e); pts.set(e.pointerId, pt);
    if (pts.size >= 2 && pinch){
      const [a, b] = [...pts.values()], dist = Math.hypot(a[0] - b[0], a[1] - b[1]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      tx += mid[0] - pinch.mid[0]; ty += mid[1] - pinch.mid[1]; pinch.mid = mid;   // two fingers also move the picture
      zoomAt(pinch.z * dist / Math.max(1, pinch.dist), mid[0], mid[1]); moved = true;
    } else if (pts.size === 1 && last){
      // one finger: move the picture; once it can't go any further up or down, the rest of the drag scrolls the window,
      // so dragging the site map itself gets you to the top or bottom (uses screen positions: the box moves while scrolling)
      const c = [e.clientX, e.clientY], lc = lastC || c, dx = c[0] - lc[0], dy = c[1] - lc[1]; lastC = c;
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      const ty0 = ty; tx += dx; ty += dy; const want = ty; last = pt; paint(); box.style.cursor = "grabbing";
      const left = want - ty;   // the part of the drag the picture couldn't use
      if (Math.abs(left) > 0.5){ const sc = scroller(); if (sc) sc.scrollTop -= left; }
    } });
  const up = e => { pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (pts.size === 1){ last = [...pts.values()][0]; lastC = null; }
    if (!pts.size){ last = null; paint();
      if (!moved && e.type === "pointerup"){ const now = Date.now(), [cx, cy] = rel(e);
        if (now - lastTap < 320){ lastTap = 0; z > zMin() * 1.2 ? fit() : zoomAt(Math.max(z * 2.5, zFill()), cx, cy); } else lastTap = now; } } };
  box.addEventListener("pointerup", up); box.addEventListener("pointercancel", up);
  box.addEventListener("wheel", e => { e.preventDefault(); const [cx, cy] = rel(e); zoomAt(z * Math.exp(-e.deltaY * 0.0022), cx, cy); }, {passive: false});
  const onResize = () => paint(); window.addEventListener("resize", onResize);
  $("#smSave").onclick = () => { const a = document.createElement("a"); a.href = src; a.download = "Site map - " + slug(p.name) + ".jpg"; document.body.appendChild(a); a.click(); a.remove(); };
  $("#smClose").onclick = () => d.close();
  d.addEventListener("close", () => { d.style.maxWidth = ""; window.removeEventListener("resize", onResize); }, {once: true});
}
document.addEventListener("click", e => { const a = e.target.closest && e.target.closest("[data-sm]"); if (!a) return;
  e.preventDefault(); e.stopPropagation(); const f = findPlace(a.dataset.sm); if (f) showSiteMap(f.place); }, true);
function bigPhoto(p){
  $("#dlgBody").innerHTML = `<div class="photo-big" style="position:relative"><img alt="Aerial photo" src="${aerialUrl(p, 1200, 700, 140)}"><span style="position:absolute;left:50%;top:50%;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;background:#ea4335;border:2px solid #fff;box-shadow:0 0 0 1px #0006"></span></div>
    <p style="margin:8px 0 0"><b>${esc(p.name)}</b>${p.address ? " · " + esc(p.address) : ""}</p>
    <footer><a class="btn" href="${streetLink(p)}" target="_blank" rel="noopener">Street View ↗</a><button class="btn" id="bpClose">Close</button></footer>`;
  $("#dlg").showModal(); $("#bpClose").onclick = () => $("#dlg").close();
}
// 🙈 Hide: each phone/computer picks which runs it shows (map + list). Everything shows until unticked. Kept on this device only.
const hideKey = () => "routemaps:hideRuns:" + (window.__SECTION || "snow");
const hiddenRuns = () => new Set(lsGet(hideKey()) || []);
const isHid = l => hiddenRuns().has(l.name);
function hideBadge(){ const n = S.lists.filter(isHid).length, b = $("#hideN"), btn = $("#hideBtn"); if (!b) return;
  b.textContent = n ? n : ""; b.style.display = n ? "" : "none"; btn.classList.toggle("primary", !!n); btn.title = n ? n + " run" + (n === 1 ? "" : "s") + " hidden: tap to choose" : "Choose which runs to show"; }
function openHide(){
  const d = $("#dlg"), hid = hiddenRuns();
  $("#dlgBody").innerHTML = `<h3>Show / hide runs</h3>
    <p style="color:#6b7385;margin:0 0 6px">Ticked runs show on the map and list. This only changes this device.</p>
    <div style="display:flex;justify-content:space-between;margin:4px 0"><a href="#" id="hdAll">Show all</a><a href="#" id="hdNone">Hide all</a></div>
    <div style="max-height:55vh;overflow:auto">${S.lists.map((l, i) => `<label style="display:flex;gap:10px;align-items:center;padding:9px 2px;border-bottom:1px solid var(--line)">
      <input type="checkbox" data-hr="${i}" ${hid.has(l.name) ? "" : "checked"} style="width:22px;height:22px;flex:none">
      <span style="width:12px;height:12px;border-radius:50%;background:${esc(l.color || "#1a73e8")};flex:none"></span><span>${esc(l.name)} <small style="color:#6b7385">· ${callsTxt(l)}</small></span></label>`).join("") || "<p>No runs yet.</p>"}</div>
    <footer><button class="btn primary" id="hdDone">Done</button></footer>`;
  if (!d.open) d.showModal();
  const save = () => { const h = []; $("#dlgBody").querySelectorAll("[data-hr]").forEach(b => { if (!b.checked) h.push(S.lists[+b.dataset.hr].name); }); lsSet(hideKey(), h);
    if (ui.openList && isHid(getList(ui.openList) || {})) ui.openList = null; hideBadge(); renderSide(); renderMap(); };
  $("#dlgBody").querySelectorAll("[data-hr]").forEach(b => b.onchange = save);
  $("#hdAll").onclick = e => { e.preventDefault(); $("#dlgBody").querySelectorAll("[data-hr]").forEach(b => b.checked = true); save(); };
  $("#hdNone").onclick = e => { e.preventDefault(); $("#dlgBody").querySelectorAll("[data-hr]").forEach(b => b.checked = false); save(); };
  $("#hdDone").onclick = () => d.close();
}
function renderMap(){
  layer.clearLayers(); for (const k in markers) delete markers[k];
  hideBadge();
  S.lists.forEach(l => {
    if (isHid(l) && ui.openList !== l.id) return;
    if (ui.openList ? ui.openList !== l.id : !l.visible) return;
    const dim = ui.openList && ui.openList !== l.id;
    const iso = ui.isoPlace && ui.isoPlace === ui.focusPlace && ui.openList === l.id ? ui.isoPlace : null;   // 🔍 Find a property: just that one
    const pts = [];
    l.places.forEach((p, i) => {
      if (!hasLoc(p) || (iso && p.id !== iso)) return;
      pts.push([p.lat, p.lng]);
      const editable = ui.openList === l.id;
      const m = L.marker([p.lat, p.lng], {icon: pinIcon(l.color, stopNum(p, i), dim), draggable: false, zIndexOffset: dim ? 0 : 1000})
        .bindPopup(() => popupHtml(l, p, i), {minWidth: 260, maxWidth: 320, autoPan: false, className: "placepop"});
      m.on("click", () => { ui.selPlace = p.id; if (ui.openList !== l.id){ ui.openList = l.id; render({keepMap:false, noFit:true}); setTimeout(() => markers[p.id] && markers[p.id].openPopup(), 50);} else renderSide(); scrollToPlace(p.id); });
      m.on("dragend", e => { const ll = e.target.getLatLng(); commit(() => { p.lat = +ll.lat.toFixed(6); p.lng = +ll.lng.toFixed(6); }, {noFit: true}); notePinFix(p); toast(isDispLike() ? "Pin moved. Tap ⬆ Publish to site so drivers get it." : "Pin moved"); });
      m.addTo(layer); markers[p.id] = m;
    });
    if (S.showLines && pts.length > 1 && !iso) L.polyline(pts, {color: l.color, weight: 3, opacity: dim ? .35 : .8, dashArray: "6 6"}).addTo(layer);
  });
}
// A property pop-up opens in the middle of the map and always fits: it gets the map's height minus a margin (scrolling
// inside if it's longer), the map buttons hide while it's open, and the map moves so the whole pop-up is in view.
function fitPopup(pp){
  const el = pp.getElement(), ll = pp.getLatLng(); if (!el || !ll || !map.hasLayer(pp)) return;
  const sz = map.getSize(), tip = 20, room = Math.max(160, sz.y - 24 - tip);   // tip = the little pointer under the pop-up
  const body = el.querySelector(".leaflet-popup-content");
  if (body){ body.style.maxHeight = (room - 16) + "px"; body.style.overflowY = "auto";
    const over = el.offsetHeight - (sz.y - 16 - tip); if (over > 0) body.style.maxHeight = Math.max(120, room - 16 - over) + "px"; }   // allow for the pop-up's own frame
  // measure where the pop-up really is on screen and move the map so its middle is the map's middle
  const r = el.getBoundingClientRect(), m = map.getContainer().getBoundingClientRect();
  const dx = (r.left + r.right) / 2 - (m.left + m.right) / 2, dy = (r.top + r.bottom) / 2 - (m.top + m.bottom) / 2;
  if (Math.abs(dx) > 2 || Math.abs(dy) > 2) map.panBy([dx, dy], {animate: true, duration: .3});
}
map.on("popupopen", e => {
  if (e.popup.options.className === "placepop"){ document.body.classList.add("popopen");
    fitPopup(e.popup); setTimeout(() => fitPopup(e.popup), 350);   // again once photos / Street View have taken their space
    const imgs = e.popup.getElement().querySelectorAll("img"); imgs.forEach(im => im.addEventListener("load", () => fitPopup(e.popup), {once: true})); }
  bindPhoto(e.popup.getElement());
  L.DomEvent.disableClickPropagation(e.popup.getElement());
  const a = e.popup.getElement().querySelector("[data-edit]");
  if (a) a.addEventListener("click", ev => { ev.preventDefault(); const f = findPlace(a.dataset.edit); if (!f) return;
    ui.openList = f.list.id; ui.selPlace = ui.editPlace = f.place.id; map.closePopup(); render({noFit: true}); scrollToPlace(f.place.id); });
});
map.on("popupclose", () => document.body.classList.remove("popopen"));
function fitList(l){
  const pts = l.places.filter(hasLoc).map(p => [p.lat, p.lng]);
  if (pts.length === 1) map.setView(pts[0], Math.max(map.getZoom(), 16));
  else if (pts.length) map.fitBounds(pts, {padding: [40,40], maxZoom: 17});
}
function fitAll(){
  const pts = []; S.lists.forEach(l => l.visible && !isHid(l) && l.places.forEach(p => hasLoc(p) && pts.push([p.lat,p.lng])));
  if (pts.length) map.fitBounds(pts, {padding: [40,40], maxZoom: 16});
}

// ---------- pick-on-map mode ----------
function startPick(text, cb){ ui.pick = cb; $("#bannerText").textContent = text; document.body.classList.add("pickmode"); }
function endPick(){ ui.pick = null; document.body.classList.remove("pickmode"); }
$("#bannerCancel").onclick = endPick;
map.on("click", e => { if (!ui.pick) return; const cb = ui.pick; endPick(); cb(e.latlng); });

// ---------- geocoding (OpenStreetMap Nominatim, Photon fallback) ----------
function shortAddr(a, fallback){
  if (!a) return fallback || "";
  const line1 = [a.house_number, a.road || a.pedestrian || a.footway].filter(Boolean).join(" ");
  const city = a.city || a.town || a.village || a.suburb || a.municipality || "";
  return [line1, city].filter(Boolean).join(", ") || fallback || "";
}
async function geocode(q, limit=6){
  const b = map.getBounds();
  const vb = [b.getWest(), b.getNorth(), b.getEast(), b.getSouth()].map(n => n.toFixed(4)).join(",");
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=${limit}&viewbox=${vb}&q=${encodeURIComponent(q)}`, {headers: {"Accept-Language": "en"}});
    if (!r.ok) throw 0;
    const j = await r.json();
    return j.map(x => ({name: x.name || (x.display_name||"").split(",")[0], address: shortAddr(x.address, x.display_name), full: x.display_name, lat: +x.lat, lng: +x.lon}));
  } catch(e){
    const c = map.getCenter();
    const r = await fetch(`https://photon.komoot.io/api/?limit=${limit}&lat=${c.lat}&lon=${c.lng}&q=${encodeURIComponent(q)}`);
    const j = await r.json();
    return (j.features||[]).map(f => { const p = f.properties; const line1 = [p.housenumber, p.street].filter(Boolean).join(" ");
      return {name: p.name || line1, address: [line1, p.city].filter(Boolean).join(", "), full: [p.name, line1, p.city, p.state].filter(Boolean).join(", "), lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0]}; });
  }
}
async function reverse(ll){
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&lat=${ll.lat}&lon=${ll.lng}`, {headers: {"Accept-Language": "en"}});
    const j = await r.json(); return shortAddr(j.address, j.display_name);
  } catch(e){ return ""; }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- sidebar ----------
let sortables = [];
// Layout follows the device: phones/tablets open in Mobile, computers in Desktop. A pick from the menu is kept on this device only.
function deviceLayout(){
  const small = Math.min(screen.width, screen.height) < 768;
  const touchOnly = matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches;
  const mobUA = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);   // iPadOS says "Mac"
  return small || touchOnly || mobUA ? "mobile" : "desktop";
}
function applyLayout(){
  const pick = lsGet("routemaps:layout"), mode = ["desktop", "mobile", "auto"].includes(pick) ? pick : deviceLayout();
  document.body.classList.toggle("lay-desktop", mode === "desktop");
  document.body.classList.toggle("lay-mobile", mode === "mobile");
  // On a phone, "Desktop" shows the full desktop page (like the browser's "Desktop site" option)
  const small = Math.min(screen.width, screen.height) < 900;
  $("#vp").setAttribute("content", mode === "desktop" && small ? "width=1280" : "width=device-width, initial-scale=1");
  document.querySelectorAll("[data-chk]").forEach(c => c.textContent = c.dataset.chk === mode ? "✓" : "");
  setTimeout(() => map.invalidateSize(), 50);
}
// Bigger buttons / high contrast: easier with gloves on and in the dark (saved on this phone)
// both are on unless someone turns them off on this phone
function uiPref(k){ const v = lsGet("routemaps:ui-" + k); return v === null || v === undefined ? k !== "ptr" : !!v; }   // the direction arrow starts off; two-finger rotate starts on
function applyUiPrefs(){
  const big = uiPref("big"), hc = uiPref("hc");
  document.body.classList.toggle("bigui", big); document.body.classList.toggle("hicon", hc);
  document.querySelectorAll("[data-uichk]").forEach(c => c.textContent = uiPref(c.dataset.uichk) ? "✓" : "");
  setTimeout(() => { try { map.invalidateSize(); } catch(e){} }, 50);
}
function render(opts={}){ renderSide(); renderMap(); $("#mapTitle").value = S.title; document.title = "East-West Services"; $("#lineToggle").checked = !!S.showLines; $("#undoBtn").disabled = !undoStack.length; }
function renderSide(){
  sortables.forEach(s => s.destroy()); sortables = [];
  const side = $("#side");
  const l = ui.openList && getList(ui.openList);
  if (!l){ ui.openList = null; side.innerHTML = listsView(); bindListsView(); }
  else { if (ui.focusPlace && !l.places.some(p => p.id === ui.focusPlace)) ui.focusPlace = null;
    side.innerHTML = detailView(l); bindDetailView(l); }
  side.classList.toggle("focusing", !!(l && ui.focusPlace));
  if (!l) ui.focusPlace = null;
  $("#undoBtn").disabled = !undoStack.length;
}
function listsView(){
  const total = S.lists.reduce((n,l) => n + callCount(l), 0);
  return `<div class="toolbar"><button class="btn" id="fitAll">Show all</button></div>
  <div class="section-title">Lists · ${S.lists.length} · ${total} calls</div>
  ${S.publishedAt ? `<div class="updated">🕒 Routes last updated ${fmtStamp(S.publishedAt)}</div>` : ""}
  ${ACCESS && ACCESS.role === "crew" ? `<div class="updated">👤 Signed in as <b>${esc(ACCESS.name)}</b>${ACCESS.offline ? " · offline, showing your saved runs" : ""}</div>` : ""}
  ${S.lists.some(isHid) ? `<div class="updated">${S.lists.filter(isHid).length} hidden · <a href="#" onclick="openHide();return false">change</a></div>` : ""}
  <div id="lists">${S.lists.filter(l => !isHid(l)).map(l => `
    <div class="list-item" data-id="${l.id}">
      <span class="handle" title="Drag to reorder">⋮⋮</span>
      <input type="color" class="swatch" value="${l.color}" data-color="${l.id}" title="List colour">
      <div class="name" data-open="${l.id}"><b>${esc(l.name)}</b><small>${callsTxt(l)}${l.visible?"":" · hidden"}</small></div>
      <button class="icon" data-vis="${l.id}" title="${l.visible?"Hide":"Show"} on map">${l.visible?"👁":"🚫"}</button>
      <button class="icon" data-open="${l.id}" title="Open">›</button>
    </div>`).join("")}</div>
  ${S.lists.length ? "" : `<div class="hint">${ACCESS && ACCESS.role === "crew" ? "No runs are assigned to you yet. The office will add them, and they'll appear here automatically." : "No routes here yet. Open a 📱 route link that was sent to you, or use File → Import."}</div>`}
  <div class="hint edit-hint" style="margin-top:12px">Drag ⋮⋮ to reorder. Editing a place never changes its position.</div><div class="hint view-only" style="margin-top:12px">👀 View only. Tap a route to see its stops, drive it or share it.</div>`;
}
function bindListsView(){
  if (window.__SECTION === "commercial"){ let g = null;
    $("#lists").querySelectorAll(".list-item").forEach(el => { const l = getList(el.dataset.id); if (!l) return;
      if (ADMIN){ const sm = el.querySelector(".name small"); if (sm) sm.insertAdjacentText("beforeend", " · 👤 " + (l.driver || "No driver yet")); } }); }
  if ($("#newList")) $("#newList").onclick = () => { const id = uid(); commit(() => S.lists.push({id, name: "New list", color: COLORS[S.lists.length % COLORS.length], visible: true, places: []})); ui.openList = id; render(); const t = $(".detail-head input.title"); t && (t.focus(), t.select()); };
  $("#fitAll").onclick = fitAll;
  $("#side").querySelectorAll("[data-open]").forEach(el => el.onclick = () => { ui.openList = el.dataset.open; ui.selPlace = ui.editPlace = null; ui.results = null; render(); fitList(getList(ui.openList)); });
  $("#side").querySelectorAll("[data-vis]").forEach(el => el.onclick = () => commit(() => { const l = getList(el.dataset.vis); l.visible = !l.visible; }, {view: true}));
  if (false) $("#side").querySelectorAll("[data-color]").forEach(el => el.onchange = () => commit(() => { getList(el.dataset.color).color = el.value; }));
  sortables.push(Sortable.create($("#lists"), {disabled: true, handle: ".handle", animation: 150, onEnd: e => { if (e.oldIndex === e.newIndex) return; commit(() => { const [x] = S.lists.splice(e.oldIndex, 1); S.lists.splice(e.newIndex, 0, x); }); }}));
}
function detailView(l){
  const others = S.lists.filter(x => x.id !== l.id);
  return `<div class="detail-head">
      <button class="icon" id="back" title="All lists">‹</button>
      <span class="swatch swatch-dot" style="background:${l.color}" aria-hidden="true"></span>
      <input class="title" id="lName" value="${esc(l.name)}" aria-label="List name" readonly>
    </div>
    <div class="toolbar">
      <div class="tb-col"><button class="btn primary" id="drive">🚗 Drive</button>${ADMIN ? `<button class="btn primary clearbtn" id="clearDoneBtn">✓ Clear Done</button>` : ""}</div>
      <div class="pfind"><input id="pFind" type="search" placeholder="🔍 Find a property" autocomplete="off" enterkeyhint="search" aria-label="Find a property in this run"><div class="results" id="pFindRes" hidden></div></div>
    </div>
    <div class="section-title">${callsTxt(l)} · in your order</div>
    <div id="runTime"></div>
    <div class="focusbar"><button type="button" id="focusBack">‹ Back to list</button></div>
    <div id="places">${(() => { const fi = ui.focusPlace ? l.places.findIndex(p => p.id === ui.focusPlace) : -1;
      return fi >= 0 ? placeCard(l, l.places[fi], fi, others) : l.places.map((p,i) => placeCard(l,p,i,others)).join(""); })()}</div>
    ${l.places.length ? "" : `<div class="hint">No properties in this run yet. Add them in the snow database, then sync.</div>`}`;
}
// 🚗 starts the app's own Drive (turn-by-turn) from where the phone is now to this property
const driveBtn = (p, label) => hasLoc(p) ? `<button type="button" class="drivebtn" data-drive="${p.id}" title="Drive here from where you are">${label || "<i>🚗</i>Drive"}</button>` : "";
// Tapping a property's 🚗 Drive opens the app's Drive mode heading to that property, and presses ▶ Start service for it
document.addEventListener("click", e => {
  const a = e.target.closest && e.target.closest(".drivebtn[data-drive]"); if (!a) return;
  e.preventDefault(); e.stopPropagation(); unlockSpeech();
  const f = findPlace(a.dataset.drive); if (!f) return;
  const num = stopNum(f.place, f.index);
  if (logUrl() && !VIEW_ONLY && !noSvcTimer() && !getDone(f.list).has(num) && !timerGet(f.list, num)){ timerStart(f.list, num); toast("⏱ Service started at stop " + num); }
  try { map.closePopup(); } catch(err){}
  if (NAV.on && NAV.list && NAV.list.id === f.list.id){                       // already driving this run: head to this stop instead
    const i = navStops(f.list).findIndex(st => st.target && st.places.some(p => p.id === f.place.id));
    if (i >= 0){ NAV.idx = i; NAV.arrivedAt = null; NAV.route = null; drawNav(); navUI("Getting directions…"); fetchRoute(); }
    return;
  }
  if (NAV.on) stopNav();
  ui.selPlace = f.place.id; driveRun(f.list);
}, true);
// Scope of work as a bullet list: the database writes tasks as one line split by ";" "," or "+", with "Notes:" at the end
function scopeHtml(p, cls){
  const t = String(noteOf(p) || "").trim(); if (!t) return "";
  let head = "", body = t;
  const m = /^#\s*\d+\s*(.*?)\s*-\s+([\s\S]*)$/.exec(t);
  if (m){ head = (m[1] || "").trim(); body = (m[2] || "").trim(); }
  else body = t.replace(/^#\s*\d+\s*-?\s*/, "");
  let notes = ""; const ni = body.search(/\bNotes?:/i);
  if (ni >= 0){ notes = body.slice(ni).replace(/^Notes?:\s*/i, "").trim(); body = body.slice(0, ni).trim(); }
  const items = body.split(/\s*(?:;|\+|,(?![^()]*\)))\s*/).map(x => x.replace(/^[-•.\s]+|[.\s]+$/g, "")).filter(Boolean);
  return `<div class="${cls || "note"} scope">${head ? `<div class="scope-head">${esc(head)}</div>` : ""}${items.length ? `<ul>${items.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}</div>`;
}
// Salt boxes on the property (from the snow database, read-only)
const sbLine = p => p.sb == null || p.sb === "" ? "" : `<div class="sbline"><span class="saltico"></span>Salt Box Count: <b>${+p.sb || 0}</b></div>`;
// The "Notes:" part of the snow database's Tasks/Notes, kept behind a 📝 Notes button under the salt box count
function notesOf(p){
  const t = String(noteOf(p) || ""), i = t.search(/\bNotes?:/i);
  return i < 0 ? "" : t.slice(i).replace(/^Notes?:\s*/i, "").trim();
}
// keep every drop-down menu fully on screen (phones): slide it sideways and let it scroll above the bottom tabs
function fitMenus(){
  const vw = document.documentElement.clientWidth, vh = window.innerHeight;
  const nav = document.getElementById("botNav"), navH = nav && getComputedStyle(nav).display !== "none" ? nav.getBoundingClientRect().height : 0;
  document.querySelectorAll(".menu.open > .menu-pop").forEach(pop => {
    if (pop.closest("#hdrTools")) return;   // the ☰ panel lays itself out
    pop.style.left = pop.style.right = pop.style.maxHeight = pop.style.maxWidth = pop.style.overflowY = "";
    pop.style.maxWidth = (vw - 16) + "px";
    const r = pop.getBoundingClientRect(), pr = pop.offsetParent ? pop.offsetParent.getBoundingClientRect() : {left: 0};
    if (r.left < 8 || r.right > vw - 8){
      const mid = pop.parentElement.getBoundingClientRect(), want = mid.left + mid.width / 2 - r.width / 2;
      const L = Math.max(8, Math.min(want, vw - 8 - r.width));
      pop.style.left = (L - pr.left) + "px"; pop.style.right = "auto";
    }
    let room = vh - navH - 8 - r.top;
    if (pop.scrollHeight > room){   // first try scrolling the page up so the whole menu fits
      let sc = pop.parentElement;
      while (sc && sc !== document.body && !(sc.scrollHeight > sc.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
      sc = sc && sc !== document.body ? sc : document.scrollingElement;
      const room0 = room; sc.scrollTop += Math.min(pop.scrollHeight - room, Math.max(0, r.top - 70));
      room = vh - navH - 8 - pop.getBoundingClientRect().top; if (room < room0) room = room0;
    }
    if (pop.scrollHeight > room){ pop.style.maxHeight = Math.max(180, room) + "px"; pop.style.overflowY = "auto"; }
  });
}
document.addEventListener("click", () => setTimeout(fitMenus, 0), true);
new MutationObserver(ms => { if (ms.some(m => m.target.classList && m.target.classList.contains("menu") && m.target.classList.contains("open"))) fitMenus(); })
  .observe(document.documentElement, {subtree: true, attributes: true, attributeFilter: ["class"]});
window.addEventListener("resize", () => setTimeout(fitMenus, 50));
const OPEN_NOTES = new Set();
const notesBtn = p => { const n = notesOf(p); if (!n) return "";
  return `<div class="notesw${OPEN_NOTES.has(p.id) ? " open" : ""}" data-nw="${esc(p.id)}"><button type="button" class="notesbtn" data-nbtn="${esc(p.id)}">📝 Notes <span class="ncaret">▾</span></button><div class="notes-txt">${esc(n)}</div></div>`; };
// 🏷 Location tags from the snow database (Jeep Call, Key/FOB, No Salt, …), always shown under Notes
const tagLine = p => p.tags ? `<div class="tagline">🏷 Tag: <b>${esc(p.tags)}</b></div>` : "";
const sbHtml = p => tagLine(p) + sbLine(p) + notesBtn(p);   // top to bottom: Tag, Salt Box Count, Notes (then Site map)
document.addEventListener("click", e => {
  const b = e.target.closest && e.target.closest("[data-nbtn]"); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const id = b.dataset.nbtn, on = !OPEN_NOTES.has(id); on ? OPEN_NOTES.add(id) : OPEN_NOTES.delete(id);
  document.querySelectorAll(`[data-nw="${CSS.escape(id)}"]`).forEach(w => w.classList.toggle("open", on));
}, true);
// any scope item at this stop logged by anyone (this phone or another driver)
function stopWorked(l, num){
  if (!l || !l.places || isDispLike()) return false;
  return l.places.filter((q, k) => String(stopNum(q, k)) === String(num)).some(q => { const st = wdState(l, num, q.name); return Object.keys(st).some(k => st[k]); });
}
function placeCard(l,p,i,others){
  const editing = ui.editPlace === p.id, isDone = getDone(l).has(stopNum(p, i)) || stopWorked(l, stopNum(p, i));   // grey once anyone has done work here
  return `<div class="place${ui.selPlace===p.id?" sel":""}${isDone?" done":""}" data-id="${p.id}" id="pl-${p.id}">
    <div class="place-head">
      <span class="handle" title="Drag to reorder">⋮⋮</span>
      <span class="num" style="background:${l.color}">${stopNum(p, i)}</span>
      <div class="place-body" data-go="${p.id}"><b>${esc(p.name || "Untitled")}</b>${p.address && editing ? `<small>${esc(p.address)}</small>` : ""}
        ${noteOf(p) && !editing && isDispLike() ? scopeHtml(p) : ""}${!editing ? sbHtml(p) + wdHtml(l, stopNum(p, i), p) : ""}${hasLoc(p) ? "" : `<div class="warn">⚠ No location yet: Edit → Set on map</div>`}${!editing ? smChip(p, `onclick="event.stopPropagation()"`) : ""}${isDone ? `<span class="donechip">✓ Done</span>` : ""}</div>
      <div class="place-actions">
        <div class="actcol">${driveBtn(p)}${(() => { const t0 = timerGet(l, stopNum(p, i));
          const num0 = stopNum(p, i);
          if (!isDispLike() && !t0 && stopAnyDone(l, num0)) return `<button class="donebtn playsub resv" data-resv="${esc(l.name)}" data-resvnum="${esc(num0)}" title="Reservice this property"><i>↻</i>Re-<br>Service</button>`;
          return isDone && !t0 && isDispLike() ? `<button class="donebtn on" data-done="${p.id}" title="Mark not done">✓ Done</button>`
            : t0 ? `<button class="donebtn run" data-done="${p.id}" title="Stop and record progress">■ <span data-tclock="${t0}">${fmtClock(Date.now() - t0)}</span></button>`
            : `<button class="donebtn playsub" data-done="${p.id}" title="Start service"><i>▶</i>${isDispLike() ? "Submit<br>Work" : "See<br>Scope"}</button>`; })()}${!isDispLike() ? svcBtnHtml(l, stopNum(p, i), p.id) : ""}${VIEW_ONLY ? `<button class="donebtn playsub vscopebtn" data-vscope="${p.id}" title="See what needs to be done"><i>👀</i>See<br>Scope</button>` : ""}${logUrl() ? `<button class="photobtn" data-pphoto="${p.id}" title="Take or upload photos">📷</button>` : ""}${logUrl() && window.__SECTION === "disposal" ? wlBtnHtml(l, stopNum(p, i), `type="button" class="wlbtn" data-wl="${p.id}"`) : ""}</div>
      </div>
    </div>
    ${editing ? `<form class="edit" data-form="${p.id}">
      <label>Name<input name="name" value="${esc(p.name)}"></label>
      <label>Address<input name="address" value="${esc(p.address)}"></label>
      <label>Site map link<input name="sitemap" value="${esc(p.sitemap||"")}" placeholder="Paste a link to the site map (PDF or image)"></label>
      <label>Notes<textarea name="note" placeholder="e.g. Salt walkway + entrance, gate code…">${esc(noteOf(p))}</textarea></label>
      <label>Position in list<input name="pos" type="number" min="1" max="${l.places.length}" value="${i+1}"></label>
      ${others.length ? `<label>Move to list<select name="moveTo"><option value="">— keep in ${esc(l.name)} —</option>${others.map(o => `<option value="${o.id}">${esc(o.name)}</option>`).join("")}</select></label>` : ""}
      <div class="row" style="flex-wrap:wrap">
        <button class="btn primary" type="submit">Save</button>
        <button class="btn" type="button" data-cancel>Cancel</button>
        <button class="btn" type="button" data-setloc="${p.id}">📍 Set on map</button>
        <div class="spacer"></div>
        <button class="btn danger" type="button" data-del="${p.id}">Delete</button>
      </div></form>` : ""}
  </div>`;
}
function scrollToPlace(id){ const el = document.getElementById("pl-" + id); el && el.scrollIntoView({block: "nearest", behavior: "smooth"}); }
function addPlace(l, data){
  const p = {id: uid(), name: data.name || "", address: data.address || "", note: data.note || "", lat: data.lat ?? null, lng: data.lng ?? null};
  commit(() => l.places.push(p)); ui.selPlace = p.id; renderSide(); scrollToPlace(p.id);
  if (hasLoc(p)) map.panTo([p.lat, p.lng]);
  return p;
}
function bindDetailView(l){
  const side = $("#side");
  $("#back").onclick = () => { ui.openList = null; ui.focusPlace = ui.isoPlace = null; ui.selPlace = ui.editPlace = null; ui.results = null; ui.q = ""; render(); };
  showRunTime(l);
  $("#drive").onclick = () => { unlockSpeech(); driveRun(l); };
  // 🔍 Find a property (everyone): type part of a name, address, stop #, tag or note, pick it, and only that property shows (list and map)
  { const pf = $("#pFind"), pr = $("#pFindRes");
    const hay = (p, i) => [stopNum(p, i), p.name, p.address, p.note, p.tags].filter(Boolean).join(" ").toLowerCase();
    const pick = id => { const p = l.places.find(x => x.id === id); if (!p) return;
      ui.selPlace = ui.focusPlace = ui.isoPlace = id; ui.editPlace = null; render(); $("#side").scrollTop = 0;
      if (hasLoc(p)){ map.setView([p.lat, p.lng], Math.max(map.getZoom(), 17)); setTimeout(() => markers[id] && markers[id].openPopup(), 80); } };
    const draw = () => { const q = pf.value.trim().toLowerCase(); if (!q){ pr.hidden = true; pr.innerHTML = ""; return; }
      const words = q.split(/\s+/);
      const hits = l.places.map((p, i) => ({p, i})).filter(x => { const h = hay(x.p, x.i); return words.every(w => h.includes(w)); }).slice(0, 15);
      pr.innerHTML = hits.length ? hits.map(x => `<div data-pf="${x.p.id}"><b>${esc(stopNum(x.p, x.i))}. ${esc(x.p.name || x.p.address || "Stop")}</b>${x.p.address && x.p.address !== x.p.name ? `<small>${esc(x.p.address)}</small>` : ""}</div>`).join("")
        : `<div style="cursor:default"><small>No property in this run matches.</small></div>`;
      pr.hidden = false;
      pr.querySelectorAll("[data-pf]").forEach(el => el.onmousedown = el.onclick = ev => { ev.preventDefault(); pick(el.dataset.pf); }); };
    pf.oninput = draw; pf.onfocus = draw;
    pf.onkeydown = e => { if (e.key === "Enter"){ e.preventDefault(); const f = pr.querySelector("[data-pf]"); if (f) pick(f.dataset.pf); }
      if (e.key === "Escape"){ pf.value = ""; draw(); } };
    pf.onblur = () => setTimeout(() => { pr.hidden = true; }, 200); }
  if ($("#searchForm")) $("#searchForm").onsubmit = async e => {
    e.preventDefault(); const q = $("#q").value.trim(); ui.q = q; if (!q){ ui.results = null; renderSide(); return; }
    toast("Searching…");
    try { ui.results = await geocode(q); } catch(err){ ui.results = []; toast("Search failed. Check your connection."); }
    renderSide(); const qi = $("#q"); qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length);
  };
  side.querySelectorAll("[data-res]").forEach(el => el.onclick = () => {
    const r = ui.results[+el.dataset.res]; ui.results = null; ui.q = "";
    addPlace(l, {name: r.name, address: r.address, lat: +r.lat.toFixed(6), lng: +r.lng.toFixed(6)});
    map.setView([r.lat, r.lng], Math.max(map.getZoom(), 16)); toast("Added to the bottom of " + l.name);
  });
  // list menu
  { const cb = $("#clearDoneBtn"); if (cb) cb.onclick = () => clearDonePicker(l); }
  const lm = $("#listMenu"); if (lm) $("#listMenuBtn").onclick = ev => { ev.stopPropagation(); lm.classList.toggle("open"); };
  if (lm) lm.querySelectorAll("[data-lact]").forEach(b => b.onclick = () => { lm.classList.remove("open"); const a = b.dataset.lact;
    if (a === "resetdone") clearDonePicker(l);
  });
  // places
  const fb = $("#focusBack"); if (fb) fb.onclick = () => { const id = ui.focusPlace, iso = ui.isoPlace; ui.focusPlace = ui.isoPlace = null; renderSide(); if (iso) renderMap(); $("#side").scrollTop = 0; if (id) setTimeout(() => scrollToPlace(id), 30); };
  side.querySelectorAll("[data-go]").forEach(el => el.onclick = () => { const f = findPlace(el.dataset.go); ui.selPlace = f.place.id; ui.focusPlace = f.place.id; if (ui.isoPlace && ui.isoPlace !== f.place.id){ ui.isoPlace = null; renderMap(); } renderSide(); $("#side").scrollTop = 0;
    if (hasLoc(f.place)){ map.setView([f.place.lat, f.place.lng], Math.max(map.getZoom(), 17)); markers[f.place.id] && markers[f.place.id].openPopup(); } });
  side.querySelectorAll("[data-edit]").forEach(el => el.onclick = () => { return; ui.editPlace = ui.editPlace === el.dataset.edit ? null : el.dataset.edit; ui.selPlace = el.dataset.edit; renderSide(); scrollToPlace(el.dataset.edit); });
  const move = (id, d) => { const i = l.places.findIndex(p => p.id === id), j = i + d; if (j < 0 || j >= l.places.length) return; commit(() => { const [x] = l.places.splice(i,1); l.places.splice(j,0,x); }, {noFit: true}); };
  side.querySelectorAll("[data-done]").forEach(el => el.onclick = ev => { ev.stopPropagation(); const f = findPlace(el.dataset.done); if (!f) return;
    const num = stopNum(f.place, f.index);
    if (!noSvcTimer() && !getDone(f.list).has(num) && !timerGet(f.list, num)){ timerStart(f.list, num); renderSide(); toast("⏱ Service started at stop " + num); return; }
    completeStop(f.list, f.place, f.index, on => { renderSide(); toast(on ? "Stop " + num + " done ✓" : "Marked not done"); }); });
  side.querySelectorAll("[data-vscope]").forEach(el => el.onclick = ev => { ev.stopPropagation(); const f = findPlace(el.dataset.vscope); if (f) viewScope(f.list, f.place, f.index); });
  side.querySelectorAll("[data-svc]").forEach(el => el.onclick = ev => { ev.stopPropagation(); const f = findPlace(el.dataset.svc); if (f) svcTap(f.list, stopNum(f.place, f.index), f.place, renderSide); });
  side.querySelectorAll("[data-up]").forEach(el => el.onclick = () => move(el.dataset.up, -1));
  side.querySelectorAll("[data-down]").forEach(el => el.onclick = () => move(el.dataset.down, 1));
  side.querySelectorAll("[data-form]").forEach(f => {
    const pid = f.dataset.form;
    f.onsubmit = e => { e.preventDefault(); const fd = new FormData(f);
      commit(() => { const i = l.places.findIndex(p => p.id === pid); const p = l.places[i];
        p.name = fd.get("name").trim(); p.address = fd.get("address").trim(); p.note = fd.get("note"); delete PRIV[p.id]; p.sitemap = (fd.get("sitemap") || "").trim();
        const to = fd.get("moveTo");
        if (to){ l.places.splice(i,1); getList(to).places.push(p); }
        else { const pos = Math.min(Math.max(parseInt(fd.get("pos"),10) || i+1, 1), l.places.length) - 1;
          if (pos !== i){ l.places.splice(i,1); l.places.splice(pos,0,p); } }
      }, {noFit: true});
      ui.editPlace = null; renderSide(); toast("Saved. Order unchanged unless you moved it."); };
    f.querySelector("[data-cancel]").onclick = () => { ui.editPlace = null; renderSide(); };
    f.querySelector("[data-del]").onclick = () => { commit(() => { const i = l.places.findIndex(p => p.id === pid); l.places.splice(i,1); }, {noFit: true}); ui.editPlace = null; renderSide(); toast("Place deleted. Undo to restore."); };
    f.querySelector("[data-setloc]").onclick = () => startPick("Click the map to set this place's location", ll => {
      commit(() => { const p = l.places.find(p => p.id === pid); p.lat = +ll.lat.toFixed(6); p.lng = +ll.lng.toFixed(6); }, {noFit: true}); notePinFix(l.places.find(p => p.id === pid)); });
  });
  sortables.push(Sortable.create($("#places"), {disabled: true, handle: ".handle", animation: 150, onEnd: e => { if (e.oldIndex === e.newIndex) return;
    commit(() => { const [x] = l.places.splice(e.oldIndex,1); l.places.splice(e.newIndex,0,x); }, {noFit: true}); }}));
}

// ---------- Access codes: crew only ----------
// Public notes have lockbox/gate/alarm codes and phone numbers replaced with 🔒.
// The full notes live in routes-private.enc, encrypted with the crew password.
const SENS_RE = /\b(code|combo|lock ?box|key ?box|intercom|gate|passcode|password|pin|alarm)\b(\s*(?:for\s+gate\s*)?[:#-]?\s*)([A-Z]?\d[\d#]*(?:[\s,\/]+[A-Z]?\d[\d#]*)*)/gi;
const PHONE_RE = /\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/g;
const CODEWORD_RE = /\b(code)(:?\s+)(?!for\b|left\b|in\b|to\b|on\b|is\b|at\b|the\b|box\b)([a-z]{3,})\b/gi;
function redact(t){ return String(t || "").replace(SENS_RE, (m, k, sep) => k + sep + "🔒").replace(PHONE_RE, "🔒 phone").replace(CODEWORD_RE, (m, k, sep) => k + sep + "🔒"); }
const CREW_SALT = "addcc14353cb7639", CREW_HASH = "b6be9e1ff0fa14a32173b79e33f19e1e2b9be1b679dde4df81f258445e551cd0";
let PRIV = {}, PRIV_LOADED = false;
let CREW_PW = "";
const noteOf = p => (p && PRIV[p.id]) || (p && p.note) || "";
async function pbkdf(pw, salt, use){
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({name: "PBKDF2", salt, iterations: 200000, hash: "SHA-256"}, base, {name: "AES-GCM", length: 256}, false, [use]);
}
async function encPack(obj, pw){
  const gz = new Uint8Array(await new Response(new Blob([JSON.stringify(obj)]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({name: "AES-GCM", iv}, await pbkdf(pw, salt, "encrypt"), gz));
  const out = new Uint8Array(34 + ct.length); out.set(new TextEncoder().encode("RMENC1")); out.set(salt, 6); out.set(iv, 22); out.set(ct, 34); return out;
}
async function decPack(buf, pw){
  try {
    if (new TextDecoder().decode(buf.slice(0, 6)) !== "RMENC1") return null;
    const plain = await crypto.subtle.decrypt({name: "AES-GCM", iv: buf.slice(22, 34)}, await pbkdf(pw, buf.slice(6, 22), "decrypt"), buf.slice(34));
    return JSON.parse(await new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
  } catch(e){ return null; }
}
async function crewOk(pw){ try { return (await sha256hex(CREW_SALT + pw)) === CREW_HASH; } catch(e){ return false; } }
async function loadPriv(pw){
  if (!window.__FROM_SITE) { PRIV_LOADED = true; return true; }
  try {
    const r = await fetch("routes-private.enc", {cache: "no-cache"});
    if (r.status === 404){ PRIV_LOADED = true; return true; }
    if (!r.ok) return false;
    const o = await decPack(new Uint8Array(await r.arrayBuffer()), pw); if (!o) return false;
    PRIV = o; PRIV_LOADED = true; return true;
  } catch(e){ return false; }
}
function applyCrew(){ document.body.classList.toggle("crew", !!CREW_PW); }
function crewSignIn(then){
  $("#dlgBody").innerHTML = `<h3>🔓 Crew Sign-In</h3>
    <p>Shows lockbox, gate and alarm codes and contact numbers, and lets you log completed stops. Use the crew password from the office.</p>
    <form id="crForm"><input id="crPw" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Crew password" style="width:100%;box-sizing:border-box;font-size:17px;padding:11px 13px;border:1px solid var(--line);border-radius:10px">
    <p id="crErr" style="color:var(--danger);min-height:20px;margin:8px 0 0"></p>
    <footer><button class="btn" type="button" id="crCancel">Cancel</button><button class="btn primary" type="submit">Crew Sign-In</button></footer></form>`;
  const d = $("#dlg"); if (!d.open) d.showModal(); $("#crPw").focus();
  $("#crCancel").onclick = () => d.close();
  $("#crForm").onsubmit = async e => {
    e.preventDefault(); const pw = $("#crPw").value;
    if (!(await crewOk(pw))){ $("#crErr").textContent = "Wrong password."; $("#crPw").select(); return; }
    if (!(await loadPriv(pw))){ $("#crErr").textContent = "Couldn't load the codes. Check your connection and try again."; return; }
    CREW_PW = pw; lsSet("routemaps:crew", pw); d.close(); applyCrew(); render({noFit: true}); flushLog();
    toast("Crew mode: codes are showing on this device.", 3000); then && then();
  };
}
function crewSignOut(){ CREW_PW = ""; PRIV = {}; PRIV_LOADED = false; try { localStorage.removeItem("routemaps:crew"); } catch(e){} applyCrew(); render({noFit: true}); toast("Signed out of crew mode."); }
async function initCrew(){
  if (ACCESS){ CREW_PW = ACCESS.logKey || ""; PRIV_LOADED = true; applyCrew(); flushLog(); startSession(); return; }
  const pw = lsGet("routemaps:crew"); if (!pw) return;
  if (!(await crewOk(pw))){ try { localStorage.removeItem("routemaps:crew"); } catch(e){} return; }
  CREW_PW = pw; applyCrew();
  if (await loadPriv(pw)) render({noFit: true});
}
// ---------- Crew session: truck & helpers at sign-in, GPS at sign-in/out, helper sign-out, a driver's helpers ----------
function startSession(){
  if (!ACCESS || ACCESS.role !== "crew") return;
  if (IS_HELPER){
    if (VIEW_ONLY) document.body.classList.add("helperlook");   // first, so the recording buttons are hidden even if anything below fails
    const dv = lsGet("routemaps:driver") || {}; lsSet("routemaps:driver", {...dv, name: ACCESS.name, truck: ACCESS.truck || dv.truck || "", helpers: []});
    const hb = document.createElement("button"); hb.className = "btn"; hb.id = "helperOut";
    hb.style.cssText = "background:#d93025;border-color:#d93025;color:#fff;font-weight:700";
    hb.textContent = "Sign out (helper)"; hb.title = "Signs this helper out";
    const hc = $("#hdrCrew"), hdr = $("header"); if (hc) hc.prepend(hb); else if (hdr) hdr.insertBefore(hb, hdr.querySelector(".spacer") || null);
    hb.onclick = () => { $("#dlgBody").innerHTML = `<h3>Sign out?</h3><p>${esc(ACCESS.name)} will be signed out on this phone. Your location is recorded in the log.</p>
      <footer><button class="btn" id="hoNo">Cancel</button><button class="btn danger" id="hoYes">Sign out</button></footer>`;
      const d = $("#dlg"); if (!d.open) d.showModal(); $("#hoNo").onclick = () => d.close(); $("#hoYes").onclick = () => { d.close(); signOutSite(false); }; };
    const banner = document.createElement("div");
    banner.style.cssText = "background:#e6f4ea;color:#137333;font-size:14px;text-align:center;padding:4px 8px;flex:1 1 100%";
    banner.textContent = (VIEW_ONLY ? "👀 View only · " : "") + "👷 Helper with " + ACCESS.driverName + (ACCESS.truck ? " · Truck " + ACCESS.truck : ""); banner.id = "helperBanner";
    { const sd = $("#side"); if (sd && sd.parentElement) sd.parentElement.insertBefore(banner, sd); else if (hdr) hdr.appendChild(banner); }   // above the list, in the page flow (the top bar floats)
    if (VIEW_ONLY) document.body.classList.add("helperlook");   // view-only helper: no recording buttons
  }
  if (!ACCESS.fresh) return;
  try { const a = JSON.parse(localStorage.getItem("routemaps:access")); delete a.fresh; localStorage.setItem("routemaps:access", JSON.stringify(a)); } catch(e){}
  ACCESS.fresh = false;
  // where they signed in: shown as "Sign in: map" in the Map cell of each row they record
  // and a "Signed in" row on today's log, so the office sees them even before a shift or any work
  // 📍 no location at sign-in: GPS is only recorded from Start shift until End shift
  const signedIn = async () => { localStorage.removeItem("routemaps:signinPos"); logEvent("signin", null, null, "", "", {noGps: true}); };
  if (IS_HELPER) return signedIn();
  signedIn.skippable = true;
  if (window.__SECTION === "services") return signedIn();   // East-West Services has no trucks / runs
  askDriver(signedIn);                 // every sign-in: truck # and helpers (can skip), and where they signed in
}
// A driver's helpers: they sign in on their own phone with their own PIN and see the same runs.
// "Can record work" decides whether they may start/stop service and submit, or only look.
const permPill = on => on ? `<span style="color:#137333;font-weight:700">✍️ Can record work</span>` : `<span style="color:#5f6368;font-weight:700">👀 View only</span>`;
const permChoice = (name, on) => `<div style="display:grid;gap:6px;margin:4px 0 12px">
  <label style="display:flex;gap:10px;align-items:flex-start;border:1px solid var(--line);border-radius:10px;padding:8px 10px;cursor:pointer"><input type="radio" name="${name}" value="no" ${on ? "" : "checked"} style="width:20px;height:20px;margin-top:2px"><span><b>👀 View only</b><small style="display:block;color:#6b7385">Sees the runs and what needs to be done. Can't record work.</small></span></label>
  <label style="display:flex;gap:10px;align-items:flex-start;border:1px solid var(--line);border-radius:10px;padding:8px 10px;cursor:pointer"><input type="radio" name="${name}" value="yes" ${on ? "checked" : ""} style="width:20px;height:20px;margin-top:2px"><span><b>✍️ View &amp; record work</b><small style="display:block;color:#6b7385">Can start / stop service, take photos and submit progress.</small></span></label></div>`;
// One helper account inside 🚚 Truck & helpers: riding today?, PIN, permission, send sign-in
const helperCard = (h, i, today) => `<div style="border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin:8px 0">
  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
    <label style="display:flex;gap:10px;align-items:center;cursor:pointer;margin:0"><input type="checkbox" class="drToday" data-name="${esc(h.name)}" ${today ? "checked" : ""} style="width:22px;height:22px"><b>👷 ${esc(h.name)}</b></label>
    <span style="font:700 15px ui-monospace,Consolas,monospace;color:#174ea6;white-space:nowrap">PIN ${esc(h.pin)}</span></div>
  ${h.phone ? `<small style="color:#6b7385;display:block;margin:2px 0 0 32px">📱 ${esc(h.phone)}</small>` : ""}
  <label style="display:flex;gap:10px;align-items:center;margin:8px 0 8px 32px;cursor:pointer"><input type="checkbox" data-mhperm="${i}" ${h.canSubmit ? "checked" : ""} style="width:20px;height:20px"><span>Can record work <small style="color:#6b7385">(off = view only)</small></span></label>
  <button type="button" class="btn" data-mhsend="${i}" style="min-height:36px;margin-left:32px">📤 Send sign-in</button></div>`;
// Helpers must already be on the office's Others list (matched by phone number)
const helperErr = j => !j ? "Couldn't add the helper. Check your signal and try again." : j.error === "not in others" ? "Number not available. Try again."
  : j.error === "phone" ? "Type the helper's 10-digit phone number." : j.error === "already helper" ? "That person is already one of your helpers." : j.error === "helper elsewhere" ? "That person is already helping " + (j.driver || "another driver") + "." : "Couldn't add the helper. Check your signal and try again.";
function addMyHelper(back, onAdded){
  const fld = "width:100%;box-sizing:border-box;font-size:17px;padding:11px 13px;border:1px solid var(--line);border-radius:10px;margin:4px 0 12px";
  $("#dlgBody").innerHTML = `<h3>＋ Add helper</h3>
    <label style="font-weight:600">Helper's phone number</label><input id="mhPhone" type="tel" inputmode="tel" placeholder="e.g. 416 555 0123" style="${fld}">
    <label style="font-weight:600">Name <small style="font-weight:400;color:#6b7385">(optional)</small></label><input id="mhName" autocapitalize="words" style="${fld}">
    <label style="font-weight:600">What can they do?</label>${permChoice("mhPerm", false)}
    <p id="mhErr" style="color:var(--danger);min-height:20px;margin:0"></p>
    <footer><button class="btn" id="mhBack">Back</button><button class="btn primary" id="mhSave">Add &amp; get PIN</button></footer>`;
  $("#mhPhone").focus(); $("#mhBack").onclick = () => back();
  $("#mhSave").onclick = async () => {
    const name = $("#mhName").value.trim().replace(/\s+/g, " "), phone = $("#mhPhone").value.trim(), canSubmit = (document.querySelector('[name="mhPerm"]:checked') || {}).value === "yes";
    if (phone.replace(/\D/g, "").length < 10){ $("#mhPhone").focus(); return ($("#mhErr").textContent = "Type the helper's 10-digit phone number."); }
    $("#mhSave").disabled = true; $("#mhSave").textContent = "Adding…";
    let j; try { j = await window.__rmApi({action: "crew.addHelper", pin: ACCESS.pin, helper: {name, phone, canSubmit}}); } catch(e){}
    if (!j || !j.ok){ $("#mhSave").disabled = false; $("#mhSave").textContent = "Add & get PIN"; return ($("#mhErr").textContent = helperErr(j)); }
    onAdded && onAdded(j.helper);
    sendHelperPin(j.helper, ACCESS.name, back);
  };
}
// The message a helper gets: their PIN, in English or Spanish, by SMS / WhatsApp to their phone
// SMS goes out through the office's SMSText.php: Snow line for East-West Snow, Dispatch line for Disposal / Commercial
const smsLine = () => isDispLike() ? "Dispatch" : "Snow";
// 💬 SMS buttons: send from the office number through Plivo; if that can't happen, open the phone's messages app instead
async function officeSms(btn, phone, text, opts){
  opts = opts || {};
  const digits = String(phone || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  const fallback = why => { if (why) toast(why + " Opening your messages app instead.", 4500);
    setTimeout(() => { location.href = "sms:" + (digits.length === 10 ? "+1" + digits : "") + "?&body=" + encodeURIComponent(text); }, why ? 900 : 0); };
  if (!ADMIN && !opts.helperId) return fallback("");
  if (digits.length !== 10) return toast("Add a 10-digit phone number first.", 3500);
  if (text.length > 1000) return fallback("That message is too long to send from the office number.");
  const label = btn && btn.textContent; if (btn){ btn.disabled = true; btn.textContent = "Sending…"; }
  let r = null; try { r = ADMIN ? await adminApi("sms.send", {to: [digits], text, app: smsLine()})
                            : await apiCall({action: "sms.helper", pin: ACCESS && ACCESS.pin, helperId: opts.helperId, text}, 30000); } catch(e){}
  if (btn){ btn.disabled = false; btn.textContent = label; }
  if (r && r.ok) return toast("💬 Text sent from the office number to " + (opts.name || phone), 3500);
  const err = r && (r.error || (r.results && r.results[0] && r.results[0].error));
  fallback("Couldn't send from the office number" + (err ? " (" + err + ")." : "."));
}
// 💬 Crew (admins): the same phone list the drivers see (name, driver / helper / other, truck, number, 📞 and 💬), for everyone.
// Texting several people at once from the office number is one tap away at the top.
async function openCrewAdmin(){
  if (!ADMIN) return;
  screenIs(null, []);
  const d = $("#dlg");
  $("#dlgBody").innerHTML = `<h3>📞 Crew</h3><p>Loading…</p><footer><button class="btn" id="ccClose">Close</button></footer>`;
  if (!d.open) d.showModal(); $("#ccClose").onclick = () => d.close();
  const [dj, gj] = await Promise.all([adminApi("drivers.list"), adminApi("guests.list")]); if (!d.open) return;
  if (!dj || !dj.ok){ $("#dlgBody").querySelector("p").textContent = "Couldn't load the crew: " + apiErr(dj); return; }
  const norm = x => String(x || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  const ppl = [];
  (dj.drivers || []).forEach(x => { ppl.push({kind: "Driver", name: x.name, truck: x.truck || "", phone: norm(x.phone)});
    (x.helpers || []).forEach(h => ppl.push({kind: "Helper", name: h.name || "Helper", with: x.name, phone: norm(h.phone)})); });
  ((gj && gj.guests) || []).forEach(g => ppl.push({kind: "Other", name: g.name, phone: norm(g.phone)}));
  const list = ppl.filter(p => p.phone.length === 10).sort((a, b) => a.name.localeCompare(b.name));
  const fld = "width:100%;box-sizing:border-box;font-size:16px;padding:9px 11px;border:1px solid var(--line);border-radius:10px";
  const fmt = n => `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}`;
  const kindTxt = p => p.kind === "Helper" ? "👷 Helper" + (p.with ? " · rides with " + esc(p.with) : "") : p.kind === "Other" ? "🎫 Other" : "🚚 Driver" + (p.truck ? " · truck " + esc(p.truck) : "");
  $("#dlgBody").innerHTML = `<h3>📞 Crew</h3>
    <div style="display:flex;gap:8px;margin-bottom:8px"><input id="ccQ" type="search" placeholder="🔍 Search name or truck" style="${fld};flex:1"><button type="button" class="btn" id="ccMany" style="white-space:nowrap">💬 Text several</button></div>
    <div id="ccList" style="max-height:62vh;overflow:auto">${list.map(p => `<div data-q="${esc((p.name + " " + p.kind + " " + (p.with || "") + " " + (p.truck || "") + " " + p.phone).toLowerCase())}" style="border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin:6px 0;display:flex;gap:8px;align-items:center">
      <div style="flex:1;min-width:0"><b>${esc(p.name)}</b><small style="display:block;color:#6b7385">${kindTxt(p)} · ${esc(fmt(p.phone))}</small></div>
      <a class="btn" href="tel:+1${esc(p.phone)}" data-cctel="1" style="min-height:40px;text-decoration:none">📞</a><a class="btn" href="sms:+1${esc(p.phone)}" data-ccsms="${esc(p.phone)}" style="min-height:40px;text-decoration:none">💬</a></div>`).join("") || `<p style="color:#6b7385">No phone numbers saved yet.</p>`}</div>
    <footer><button class="btn" id="ccClose">Close</button></footer>`;
  $("#ccClose").onclick = () => d.close();
  $("#ccMany").onclick = () => openSms();
  // on a computer: 💬 goes to the office SMS page with that person ticked; 📞 can't place a call
  const desk = !NATIVE && !(window.matchMedia && matchMedia("(pointer: coarse)").matches);
  if (desk){
    $("#ccList").querySelectorAll("[data-cctel]").forEach(a => a.onclick = e => { e.preventDefault(); toast("📞 Calling Unavailable On Desktop", 3000); });
    $("#ccList").querySelectorAll("[data-ccsms]").forEach(a => a.onclick = e => { e.preventDefault(); openSms(a.dataset.ccsms); });
  }
  $("#ccQ").oninput = () => { const q = $("#ccQ").value.trim().toLowerCase(); $("#ccList").querySelectorAll("[data-q]").forEach(x => x.style.display = !q || x.dataset.q.includes(q) ? "" : "none"); };
}
async function openSms(pre){
  if (!ADMIN) return;
  screenIs(null, []);
  $("#dlgBody").innerHTML = `<h3>💬 Text crew</h3><p>Loading phone numbers…</p><footer><button class="btn" id="smClose">Close</button></footer>`;
  const d = $("#dlg"); if (!d.open) d.showModal(); $("#smClose").onclick = () => d.close();
  const [dj, gj] = await Promise.all([adminApi("drivers.list"), adminApi("guests.list")]); if (!d.open) return;
  if (!dj || !dj.ok){ $("#dlgBody").querySelector("p").textContent = "Couldn't load the crew: " + apiErr(dj); return; }
  const people = [];
  (dj.drivers || []).forEach(x => { people.push({kind: "Driver", name: x.name, phone: x.phone}); (x.helpers || []).forEach(h => people.push({kind: "Helper of " + x.name, name: h.name || "Helper", phone: h.phone})); });
  ((gj && gj.guests) || []).forEach(g => people.push({kind: "Other", name: g.name, phone: g.phone}));
  const ok = people.filter(p => String(p.phone || "").replace(/\D/g, "").length >= 10).sort((a, b) => a.name.localeCompare(b.name));
  const fld = "width:100%;box-sizing:border-box;font-size:16px;padding:9px 11px;border:1px solid var(--line);border-radius:10px";
  $("#dlgBody").innerHTML = `<h3>💬 Text crew</h3>
    <label style="font-weight:600">Send from</label>
    <select id="smFrom" style="${fld};margin:4px 0 10px"><option value="Snow">East-West Snow line</option><option value="Dispatch">East-West Dispatch line</option></select>
    <div class="row" style="justify-content:space-between;align-items:center"><b>To</b><span style="font-size:14px"><a href="#" id="smAllD">All drivers</a> · <a href="#" id="smAll">Everyone</a> · <a href="#" id="smNone">None</a></span></div>
    <input id="smQ" type="search" placeholder="🔍 Search" style="${fld};margin:6px 0">
    <div id="smList" style="max-height:34vh;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:4px 8px">${ok.map((p, i) => `<label data-q="${esc((p.name + " " + p.kind + " " + p.phone).toLowerCase())}" style="display:flex;gap:8px;align-items:center;padding:6px 0;border-bottom:1px solid #f1f3f4">
      <input type="checkbox" data-smx="${i}"><span style="min-width:0"><b>${esc(p.name)}</b> <small style="color:#6b7385">${esc(p.kind)} · ${esc(p.phone)}</small></span></label>`).join("") || `<p style="color:#6b7385">No one has a phone number saved yet.</p>`}</div>
    <input id="smExtra" type="text" inputmode="tel" placeholder="Other numbers (optional, separate with commas)" style="${fld};margin:8px 0">
    <textarea id="smText" placeholder="Message" style="${fld};min-height:110px;font:15px/1.4 system-ui"></textarea>
    <label style="display:flex;gap:8px;align-items:center;margin:6px 0 2px;font-size:14px"><input type="checkbox" id="smHi" checked> Start each text with their first name ("Hi Jesse, …"), which helps texts get past spam filters</label>
    <small id="smCount" style="color:#6b7385"></small>
    <footer><button class="btn" id="smClose">Close</button><button class="btn primary" id="smGo" disabled>📲 Send</button></footer>`;
  $("#smFrom").value = smsLine();
  if (pre){ const n = String(pre).replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""); [...$("#smList").querySelectorAll("[data-smx]")].forEach(b => { if (String(ok[+b.dataset.smx].phone || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "") === n) b.checked = true; });
    setTimeout(() => { try { $("#smText").focus(); } catch(e){} }, 50); }
  const boxes = () => [...$("#smList").querySelectorAll("[data-smx]")];
  const norm = x => String(x || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  const people2 = () => { const t = boxes().filter(b => b.checked).map(b => ({phone: norm(ok[+b.dataset.smx].phone), name: ok[+b.dataset.smx].name}));
    String($("#smExtra").value || "").split(/[,;\n]+/).forEach(x => t.push({phone: norm(x), name: ""}));
    const seen = new Set(); return t.filter(x => x.phone.length === 10 && !seen.has(x.phone) && seen.add(x.phone)); };
  const targets = () => people2().map(x => x.phone);
  const first = n => String(n || "").trim().split(/\s+/)[0].replace(/[.,]+$/, "");
  const upd = () => { const n = targets().length, len = $("#smText").value.length;
    $("#smCount").textContent = `${n} recipient${n === 1 ? "" : "s"} · ${len} character${len === 1 ? "" : "s"}${len > 160 ? " (sent as " + Math.ceil(len / 153) + " texts)" : ""}`;
    if (!n || !$("#smText").value.trim()) $("#smCount").textContent += !n ? " · tick at least one person" : " · type a message to send";
    $("#smGo").disabled = !n || !$("#smText").value.trim(); };
  $("#dlgBody").addEventListener("input", upd); $("#dlgBody").addEventListener("change", upd); upd();
  $("#smQ").oninput = () => { const q = $("#smQ").value.trim().toLowerCase(); $("#smList").querySelectorAll("[data-q]").forEach(l => l.style.display = !q || l.dataset.q.includes(q) ? "" : "none"); };
  const setAll = f => e => { e.preventDefault(); boxes().forEach(b => b.checked = f(ok[+b.dataset.smx])); upd(); };
  $("#smAllD").onclick = setAll(p => p.kind === "Driver"); $("#smAll").onclick = setAll(() => true); $("#smNone").onclick = setAll(() => false);
  $("#smClose").onclick = () => d.close();
  $("#smGo").onclick = async () => {
    const list = people2(), text = $("#smText").value.trim(), hi = $("#smHi").checked, from = $("#smFrom").value; if (!list.length || !text) return;
    if (list.length > 1 && !confirm(`Send this text to ${list.length} people from the ${from} line?\n\nThey go out one at a time, a couple of seconds apart, so carriers don't block them as spam.`)) return;
    const go = $("#smGo"), bad = []; let sent = 0; go.disabled = true;
    for (let i = 0; i < list.length; i++){
      const p = list[i], f = hi && first(p.name), body = f ? `Hi ${f}, ${text}` : text;
      go.textContent = `Sending ${i + 1} of ${list.length}…`;
      let r = null; try { r = await adminApi("sms.send", {to: [p.phone], text: body, app: from}); } catch(e){}
      const res = r && r.results && r.results[0];
      if (r && r.ok) sent++; else bad.push((p.name || p.phone) + ((res && res.error) || (r && r.error) ? " (" + ((res && res.error) || r.error) + ")" : ""));
      if (i < list.length - 1) await new Promise(ok2 => setTimeout(ok2, 2500));
    }
    go.textContent = "📲 Send"; upd();
    toast(`📲 Sent ${sent} of ${list.length}${bad.length ? " · failed: " + bad.join(", ") : ""}`, bad.length ? 8000 : 3500);
    if (!bad.length){ $("#smText").value = ""; upd(); }
  };
}
// 🔔 Send notification (admin): pick drivers / helpers and write the message; it shows on phones that turned notifications on
async function openPushSend(board){
  if (!ADMIN) return;
  board = board || "";
  screenIs(null, []);
  $("#dlgBody").innerHTML = `<h3>🔔 Send notification</h3><p>Loading the crew…</p><footer><button class="btn" id="pnClose">Close</button></footer>`;
  const d = $("#dlg"); if (!d.open) d.showModal(); $("#pnClose").onclick = () => d.close();
  const dj = await adminApi("drivers.list"); if (!d.open) return;
  if (!dj || !dj.ok){ $("#dlgBody").querySelector("p").textContent = "Couldn't load the crew: " + apiErr(dj); return; }
  const SECN = {snow: "Snow", disposal: "Disposal", commercial: "Commercial", services: "Services"}, people = [];
  (dj.drivers || []).forEach(x => { const secs = (x.sections || []).map(s => SECN[s] || s);
    people.push({tag: "p_d" + x.id, kind: "Driver", name: x.name, secs: x.sections || [], info: secs.join(", ")});
    (x.helpers || []).forEach(h => people.push({tag: "p_h" + h.id, kind: "Helper", name: h.name || "Helper", secs: x.sections || [], info: "helps " + x.name})); });
  people.sort((a, b) => a.name.localeCompare(b.name));
  const fld = "width:100%;box-sizing:border-box;font-size:16px;padding:9px 11px;border:1px solid var(--line);border-radius:10px";
  $("#dlgBody").innerHTML = `<h3>📣 New bulletin message</h3>
    <label style="display:block;font-weight:700;margin:0 0 4px">Board</label>
    <select id="pnBoard" style="${fld};margin:0 0 10px">${BUL_SECS.map(([k, l]) => `<option value="${k}" ${k === board ? "selected" : ""}>${l}${k ? " (only people in " + SECN[k] + ")" : " (everyone)"}</option>`).join("")}</select>
    <div class="row" style="justify-content:space-between;align-items:center"><b>To</b><span style="font-size:14px"><a href="#" id="pnAllD">All drivers</a> · <a href="#" id="pnAll">Everyone</a> · <a href="#" id="pnNone">None</a></span></div>
    <div style="font-size:14px;margin:4px 0">Section: <a href="#" data-pnsec="snow">❄ Snow</a> · <a href="#" data-pnsec="disposal">🚛 Disposal</a> · <a href="#" data-pnsec="commercial">🏢 Commercial</a></div>
    <input id="pnQ" type="search" placeholder="🔍 Search" style="${fld};margin:6px 0">
    <div id="pnList" style="max-height:32vh;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:4px 8px">${people.map((p, i) => `<label data-q="${esc((p.name + " " + p.kind + " " + p.info).toLowerCase())}" style="display:flex;gap:8px;align-items:center;padding:6px 0;border-bottom:1px solid #f1f3f4">
      <input type="checkbox" data-pnx="${i}"><span style="min-width:0"><b>${esc(p.name)}</b> <small style="color:#6b7385">${p.kind === "Helper" ? "👷 Helper" : "🚚 Driver"}${p.info ? " · " + esc(p.info) : ""}</small></span></label>`).join("") || `<p style="color:#6b7385">No drivers yet.</p>`}</div>
    <input id="pnTitle" type="text" maxlength="80" placeholder="Title (optional, e.g. Office update)" style="${fld};margin:8px 0">
    <textarea id="pnText" maxlength="500" placeholder="Message" style="${fld};min-height:100px;font:15px/1.4 system-ui"></textarea>
    <small id="pnCount" style="color:#6b7385;display:block"></small>
    <small style="color:#6b7385;display:block;margin-top:4px">It's posted on the 📣 Bulletin for the people you pick. Phones that turned on 🔔 Notifications also get an alert. Sent to a driver, it doesn't go to their helpers unless you tick them too.</small>
    <footer><button class="btn" id="pnClose">${BUL.back ? "← Bulletin" : "Close"}</button><button class="btn primary" id="pnGo" disabled>📣 Send</button></footer>`;
  const boxes = () => [...$("#pnList").querySelectorAll("[data-pnx]")];
  const picked = () => boxes().filter(b => b.checked).map(b => people[+b.dataset.pnx]);
  const upd = () => { const n = picked().length, t = $("#pnText").value.trim();
    $("#pnCount").textContent = `${n} ${n === 1 ? "person" : "people"}` + (!n ? " · tick at least one person" : !t ? " · type a message to send" : "");
    $("#pnGo").disabled = !n || !t; };
  $("#dlgBody").addEventListener("input", upd); $("#dlgBody").addEventListener("change", upd); upd();
  $("#pnQ").oninput = () => { const q = $("#pnQ").value.trim().toLowerCase(); $("#pnList").querySelectorAll("[data-q]").forEach(l => l.style.display = !q || l.dataset.q.includes(q) ? "" : "none"); };
  const setAll = f => e => { e.preventDefault(); boxes().forEach(b => b.checked = f(people[+b.dataset.pnx])); upd(); };
  $("#pnAllD").onclick = setAll(p => p.kind === "Driver"); $("#pnAll").onclick = setAll(() => true); $("#pnNone").onclick = setAll(() => false);
  $("#dlgBody").querySelectorAll("[data-pnsec]").forEach(a => a.onclick = setAll(p => !p.secs.length || p.secs.indexOf(a.dataset.pnsec) > -1));
  // a section board only lists (and ticks) the people in that section; General lists everyone
  const inBoard = p => { const b = $("#pnBoard").value; return !b || !p.secs.length || p.secs.indexOf(b) > -1; };
  const boardChanged = () => { boxes().forEach(x => { const pp = people[+x.dataset.pnx], ok = inBoard(pp); x.closest("label").style.display = ok ? "" : "none"; x.checked = ok && !!$("#pnBoard").value; }); upd(); };
  $("#pnBoard").onchange = boardChanged; if (board) boardChanged();
  $("#pnClose").onclick = () => { if (BUL.back){ BUL.back = false; openBulletin(); } else d.close(); };
  $("#pnGo").onclick = async () => {
    const sec = $("#pnBoard").value, list = picked().filter(inBoard), body = $("#pnText").value.trim(), title = $("#pnTitle").value.trim(); if (!list.length || !body) return;
    if (list.length > 1 && !confirm(`Send this notification to ${list.length} people?`)) return;
    const go = $("#pnGo"); go.disabled = true; go.textContent = "Sending…";
    const all = list.length === people.filter(inBoard).length, posted = await bulPost({k: "a", to: all ? ["all"] : [...new Set(list.map(p => pfKey(p.name)))].slice(0, 200),
      tn: all ? (sec ? "Everyone in " + SECN[sec] : "Everyone") : list.map(p => p.name).join(", ").slice(0, 380), title: title.slice(0, 80), msg: body.slice(0, 1000), sec});
    let r = null; try { r = await adminApi("push.send", {to: list.map(p => p.tag), title: ("From " + String(pfMyName() || "the office") + (title ? " · " + title : "")).slice(0, 80), body}); } catch(e){}
    go.textContent = "📣 Send"; upd();
    if (posted && !(r && r.ok)){ toast("📣 Posted to the bulletin." + (r && r.error === "nobody subscribed" ? " Nobody you picked has phone notifications on, so no alert went out." : " The phone alert didn't go out (" + apiErr(r) + ")."), 6000); }
    if (posted || (r && r.ok)){ if (r && r.ok) toast(posted ? "📣 Posted and sent" : "🔔 Notification sent (couldn't post it to the bulletin)", 3500); $("#pnText").value = ""; $("#pnTitle").value = ""; upd();
      if (BUL.back){ BUL.back = false; openBulletin(sec); } }
    else toast(r && r.error === "nobody subscribed" ? "Nobody you picked has notifications turned on yet." : r && r.error === "no key" ? "Notifications aren't set up yet: add ONESIGNAL_KEY to the Google script's Script properties." : r && r.error === "Unknown action" ? "This needs the updated Google script." : "Couldn't send: " + apiErr(r), 6000);
  };
}
// 👤 Which admin is this? Asked once after an admin signs in (kept on this device), so work an admin submits
// shows on the dashboard as "Wayne (Admin)" instead of just "Admin".
const ADMIN_NAMES = ["Wayne", "Larry", "Jesse", "Jay", "Kathy"];
const adminWho = () => { const v = String(lsGet("routemaps:adminWho") || "").trim(); return v === "Jessie" ? "Jesse" : v; };   // old spelling → Jesse
const isAdminNow = () => !!((typeof ADMIN !== "undefined" && ADMIN) || (ACCESS && ACCESS.role === "admin"));
// 👥 Other admins: a name typed under "Other" is saved (on this phone and for every admin phone) so it's a choice next time.
// Only the first admins (ADMIN_NAMES) can remove one; a removed admin's phone is signed out of admin and can't use that name again.
const ADM = window.__ADM = {extra: [], gone: [], unsub: null, off: 0};
const admKey = n => String(n || "").trim().toLowerCase();
const isHeadAdmin = () => ADMIN_NAMES.includes(adminWho());
function admExtras(){
  const seen = new Set(ADMIN_NAMES.map(admKey)), gone = new Set(ADM.gone), out = [];
  [...ADM.extra, ...(lsGet("routemaps:admExtra") || [])].forEach(n => { const k = admKey(n); if (n && !seen.has(k) && !gone.has(k)){ seen.add(k); out.push(String(n).trim()); } });
  return out.sort((x, y) => x.localeCompare(y));
}
function admCheckGone(){
  const me = adminWho(); if (!me || ADMIN_NAMES.includes(me) || !ADM.gone.includes(admKey(me)) || ADM.kicked) return;
  ADM.kicked = true; toast("Your admin access was removed. Signing out…", 4000); setTimeout(() => signOutSite(false), 2500);
}
function admListen(){ if (ADM.unsub || !FB.db || !isAdminNow()) return;
  ADM.unsub = FB.db.collection("cfg").doc("admins").onSnapshot(dc => { const x = dc.data() || {};
      ADM.extra = (x.extra || []).filter(n => typeof n === "string"); ADM.gone = (x.gone || []).map(admKey);
      lsSet("routemaps:admExtra", (lsGet("routemaps:admExtra") || []).filter(n => !ADM.gone.includes(admKey(n))));
      admCheckGone(); if ($("#awForm") && ADM.redraw) ADM.redraw(); },
    e => { console.warn("[firebase cfg]", e && e.code); ADM.unsub = null; if (e && e.code === "permission-denied") ADM.off = Date.now(); });
}
setInterval(() => { if (FB.db && FB.on && isAdminNow() && (!ADM.off || Date.now() - ADM.off > 600e3)) admListen(); }, 3000);
async function admSave(fn){   // fn(extra, gone) changes the lists; saved for every admin phone
  if (!FB.db) throw new Error("offline");
  const ref = FB.db.collection("cfg").doc("admins");
  await FB.db.runTransaction(async tx => { const dc = await tx.get(ref), x = (dc.exists && dc.data()) || {};
    const extra = (x.extra || []).filter(n => typeof n === "string"), gone = (x.gone || []).map(admKey); fn(extra, gone);
    tx.set(ref, {extra: extra.slice(0, 60), gone: gone.slice(-200), t: Date.now()}); });
}
function askAdminWho(force){
  if (!isAdminNow() || (!force && adminWho())) return;
  const d = $("#dlg"); if (d.open && !force && !$("#awForm")) return setTimeout(() => askAdminWho(), 3000);   // after the current window closes
  const extras = admExtras(), names = [...ADMIN_NAMES, ...extras], head = isHeadAdmin();
  const cur = adminWho() || String(lsGet("routemaps:adminLast") || ""), curIn = names.some(n => admKey(n) === admKey(cur));
  const other = cur && !curIn && !ADM.gone.includes(admKey(cur));
  const opt = (v, lab, rm) => `<label style="display:flex;gap:12px;align-items:center;padding:12px 10px;border:1px solid var(--line);border-radius:12px;margin:6px 0;font-size:17px;cursor:pointer">
      <input type="radio" name="aw" value="${esc(v)}" ${((v !== "__other" && admKey(v) === admKey(cur)) || (v === "__other" && other)) ? "checked" : ""} style="width:22px;height:22px;flex:none"> <span style="flex:1">${lab}</span>${rm ? `<button type="button" class="btn aw-rm" data-n="${esc(v)}" style="padding:6px 12px;font-size:14px;color:var(--danger)">Remove</button>` : ""}</label>`;
  $("#dlgBody").innerHTML = `<h3>👤 Who's signing in?</h3>
    <p style="margin:0 0 6px">So any work you submit shows on the dashboard under your name.</p>
    <form id="awForm">${names.map((n, i) => opt(n, `${i + 1}. ${esc(n)}`, head && i >= ADMIN_NAMES.length)).join("")}${opt("__other", (names.length + 1) + ". Other")}
      <input id="awOther" type="text" autocomplete="off" maxlength="40" placeholder="Your name" value="${other ? esc(cur) : ""}" style="display:${other ? "block" : "none"};width:100%;box-sizing:border-box;font-size:17px;padding:11px 13px;border:1.5px solid #c4c9d4;border-radius:12px;margin:4px 0 0">
      ${extras.length && !head ? `<p style="color:#6b7385;font-size:13px;margin:6px 0 0">Only ${ADMIN_NAMES.join(", ")} can remove admins.</p>` : ""}
      <p id="awErr" style="color:var(--danger);min-height:18px;margin:6px 0 0"></p>
      <footer>${force ? `<button class="btn" type="button" id="awCancel">Cancel</button>` : ""}<button class="btn primary" type="submit">Continue</button></footer></form>`;
  if (!d.open) d.showModal();
  ADM.redraw = () => { if (!$("#dlg").open || !$("#awForm") || $("#awOther").value.trim()) return; askAdminWho(force); };
  const f = $("#awForm"), oth = $("#awOther");
  f.querySelectorAll("input[name=aw]").forEach(r => r.onchange = () => { oth.style.display = r.value === "__other" && r.checked ? "block" : "none"; if (r.value === "__other" && r.checked) oth.focus(); $("#awErr").textContent = ""; });
  if ($("#awCancel")) $("#awCancel").onclick = () => d.close();
  f.querySelectorAll(".aw-rm").forEach(bt => bt.onclick = async e => { e.preventDefault(); e.stopPropagation();
    const n = bt.dataset.n; if (!isHeadAdmin()) return;
    if (!confirm(`Remove ${n} as an admin? Their name comes off this list, and their phone is signed out of admin.`)) return;
    bt.disabled = true; bt.textContent = "Removing…";
    try { await admSave((ex, gone) => { for (let i = ex.length - 1; i >= 0; i--) if (admKey(ex[i]) === admKey(n)) ex.splice(i, 1); if (!gone.includes(admKey(n))) gone.push(admKey(n)); });
      if (!ADM.gone.includes(admKey(n))) ADM.gone.push(admKey(n)); ADM.extra = ADM.extra.filter(x => admKey(x) !== admKey(n));
      lsSet("routemaps:admExtra", (lsGet("routemaps:admExtra") || []).filter(x => admKey(x) !== admKey(n)));
      toast("Removed " + n, 3000); askAdminWho(force); }
    catch(_){ bt.disabled = false; bt.textContent = "Remove"; toast("Couldn't remove right now. Check the connection and try again.", 4000); } });
  f.onsubmit = e => { e.preventDefault();
    const v = (f.querySelector("input[name=aw]:checked") || {}).value;
    if (!v) return ($("#awErr").textContent = "Pick your name.");
    let name = v === "__other" ? oth.value.trim().replace(/\s+/g, " ") : v;
    if (!name) return ($("#awErr").textContent = "Type your name.");
    const same = names.find(n => admKey(n) === admKey(name)); if (same) name = same;   // typed a name that's already on the list
    const k = admKey(name), isNew = !same && !ADMIN_NAMES.includes(name);
    if (ADM.gone.includes(k) && !isHeadAdmin()) return ($("#awErr").textContent = `${name} was removed as an admin. Ask ${ADMIN_NAMES.join(", ")} to add them back.`);
    if (isNew || ADM.gone.includes(k)){
      lsSet("routemaps:admExtra", [...(lsGet("routemaps:admExtra") || []).filter(x => admKey(x) !== k), name]);
      ADM.gone = ADM.gone.filter(x => x !== k); if (!ADM.extra.some(x => admKey(x) === k)) ADM.extra.push(name);
      admSave((ex, gone) => { if (!ex.some(x => admKey(x) === k)) ex.push(name); const gi = gone.indexOf(k); if (gi >= 0) gone.splice(gi, 1); }).catch(e => console.warn("[firebase cfg]", e && e.code));
    }
    lsSet("routemaps:adminWho", name); lsSet("routemaps:adminLast", name); ADM.redraw = null; d.close(); toast("👤 Signed in as " + name + " (Admin)", 3000); };
}
setTimeout(() => askAdminWho(), 2500);
// ⚡ Force update (admin): every phone with the app open reloads the newest version within about a minute (a phone mid-form or in Drive waits until it's free)
function openForceUpdate(){
  if (!ADMIN) return;
  const fld = "width:100%;box-sizing:border-box;font-size:16px;padding:9px 11px;border:1px solid var(--line);border-radius:10px";
  $("#dlgBody").innerHTML = `<h3>⚡ Force update</h3>
    <p style="margin:0 0 8px">Every phone with the app open reloads the newest app and routes within about a minute. A driver in the middle of a form or in Drive mode gets it as soon as they finish. Phones with the app closed get it next time they open it.</p>
    <label style="display:flex;gap:10px;align-items:center;margin:8px 0"><input type="checkbox" id="fuPush" checked style="width:22px;height:22px"> <b>Also send a notification to everyone</b></label>
    <div id="fuPushBox">
      <input id="fuTitle" type="text" maxlength="80" value="App updated" style="${fld};margin:4px 0">
      <textarea id="fuText" maxlength="500" style="${fld};min-height:80px;font:15px/1.4 system-ui">The route app has been updated. Open it to get the newest version.</textarea>
      <small style="color:#6b7385;display:block">Only phones that turned on 🔔 Notifications get it.</small></div>
    <footer><button class="btn" id="fuClose">Cancel</button><button class="btn primary" id="fuGo">⚡ Force update</button></footer>`;
  const d = $("#dlg"); if (!d.open) d.showModal(); $("#fuClose").onclick = () => d.close();
  $("#fuPush").onchange = () => { $("#fuPushBox").style.display = $("#fuPush").checked ? "" : "none"; };
  $("#fuGo").onclick = async () => {
    const push = $("#fuPush").checked, title = $("#fuTitle").value.trim(), body = $("#fuText").value.trim();
    if (push && !body) return toast("Type a message, or untick the notification");
    if (!confirm("Update every phone now?" + (push ? " A notification goes to everyone too." : ""))) return;
    const go = $("#fuGo"); go.disabled = true; go.textContent = "Updating…";
    let r = null; try { r = await adminApi("app.force"); } catch(e){}
    if (!r || !r.ok){ go.disabled = false; go.textContent = "⚡ Force update"; return toast("Couldn't reach the office script: " + apiErr(r), 4000); }
    lsSet(FORCE_SEEN, r.force);   // this computer doesn't need to reload itself
    let pushed = "";
    if (push){ let dj = null; try { dj = await adminApi("drivers.list"); } catch(e){}
      const tags = []; ((dj && dj.drivers) || []).forEach(x => { tags.push("p_d" + x.id); (x.helpers || []).forEach(h => tags.push("p_h" + h.id)); });
      let pr = null; if (tags.length) try { pr = await adminApi("push.send", {to: tags, title, body}); } catch(e){}
      pushed = pr && pr.ok ? " · notification sent" : " · notification not sent" + (pr && pr.error ? " (" + pr.error + ")" : ""); }
    d.close(); toast("⚡ Update sent to every phone" + pushed, 4500);
  };
}
function sendHelperPin(h, driverName, back){
  const msgs = {
    en: () => `👷 ${h.name}, you're helping ${driverName} on the salt runs.\n\nOpen this link: ${HOSTED}\nYour PIN: ${h.pin}\n\n${h.canSubmit ? "You can see the runs and record work." : "You can see the runs and what needs to be done (view only)."}\nTap "Sign out (helper)" at the top when you're done.`,
    es: () => `👷 ${h.name}, vas a ayudar a ${driverName} en las rutas de sal.\n\nAbre este enlace: ${HOSTED}?lang=es\nTu PIN: ${h.pin}\n\n${h.canSubmit ? "Puedes ver las rutas y registrar el trabajo." : "Puedes ver las rutas y lo que hay que hacer (solo lectura)."}\nToca "Cerrar sesión (ayudante)" arriba cuando termines.`
  };
  let lang = window.__LANG === "es" ? "es" : "en";
  let n = String(h.phone || "").replace(/\D/g, ""); if (n.length === 10) n = "1" + n;
  $("#dlgBody").innerHTML = `<h3>📤 Send ${esc(h.name)} their PIN</h3>
    <div class="pinbox"><small>PIN</small><div class="pincode">${esc(h.pin)}</div><small>${permPill(h.canSubmit)}</small></div>
    <div class="row" style="gap:8px;margin-top:10px"><button class="btn" data-ml="en" style="flex:1;justify-content:center">English</button><button class="btn" data-ml="es" style="flex:1;justify-content:center">Español ${window.__flagMX}</button></div>
    <textarea id="mhMsg" style="width:100%;box-sizing:border-box;min-height:150px;font:15px/1.4 system-ui;padding:10px;border:1px solid var(--line);border-radius:10px;margin-top:10px"></textarea>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn" id="mhWa" style="background:#25d366;border-color:#25d366;color:#fff">WhatsApp</button>
      <button class="btn primary" id="mhSms">💬 SMS</button><button class="btn" id="mhCopy">Copy text</button></div>
    ${n.length >= 11 ? `<small style="color:#6b7385;display:block;margin-top:6px">💬 SMS texts 📱 ${esc(h.phone)} straight from the office number.</small>` : ""}
    <footer><button class="btn" id="mhDone">Done</button></footer>`;
  const d = $("#dlg"); if (!d.open) d.showModal();
  const setLang = l => { lang = l; $("#mhMsg").value = msgs[l](); $("#dlgBody").querySelectorAll("[data-ml]").forEach(b => b.classList.toggle("primary", b.dataset.ml === l)); };
  $("#dlgBody").querySelectorAll("[data-ml]").forEach(b => b.onclick = () => setLang(b.dataset.ml)); setLang(lang);
  const txt = () => encodeURIComponent($("#mhMsg").value);
  $("#mhWa").onclick = () => window.open("https://wa.me/" + (n.length >= 11 ? n : "") + "?text=" + txt(), "_blank", "noopener");
  $("#mhSms").onclick = () => officeSms($("#mhSms"), h.phone, $("#mhMsg").value, {helperId: h.id, name: h.name});
  $("#mhCopy").onclick = async () => { try { await navigator.clipboard.writeText($("#mhMsg").value); toast("Copied"); } catch(e){ $("#mhMsg").select(); } };
  $("#mhDone").onclick = () => back ? back() : d.close();
}
// ---------- Shift: Start shift / End shift (drivers & helpers); where each happened goes in the Map cell ----------
const SHIFT = "routemaps:shift";
// While a shift is on, keep the screen awake so the app stays open and keeps sending its location.
// Phones drop this lock whenever the app is hidden, so it's taken again when the app comes back.
const AWAKE = {lock: null, busy: false};
async function shiftAwake(){
  const on = !!lsGet(SHIFT) && !document.hidden && "wakeLock" in navigator;
  if (on && !AWAKE.lock && !AWAKE.busy){
    AWAKE.busy = true;
    try { AWAKE.lock = await navigator.wakeLock.request("screen"); AWAKE.lock.addEventListener("release", () => { AWAKE.lock = null; }); } catch(e){ AWAKE.lock = null; }
    AWAKE.busy = false;
  } else if (!lsGet(SHIFT) && AWAKE.lock){ try { await AWAKE.lock.release(); } catch(e){} AWAKE.lock = null; }
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) shiftAwake(); });
setInterval(shiftAwake, 30000);
setTimeout(shiftAwake, 1500);
const shiftNow = () => lsGet(SHIFT);
function shiftBtnHtml(){
  if (!ACCESS || ACCESS.role !== "crew") return "";
  const sh = shiftNow();
  return sh ? `<button class="btn" id="shiftBtn" style="background:#d93025;border-color:#d93025;color:#fff;font-weight:700;font-variant-numeric:tabular-nums">■ End shift · <span data-tclock="${sh.t}">${fmtClock(Date.now() - sh.t)}</span></button>`
            : `<button class="btn" id="shiftBtn" style="background:#188038;border-color:#188038;color:#fff;font-weight:700">▶ Start shift</button>`;
}
function wireShift(){
  const b = $("#shiftBtn"); if (!b) return;
  const redraw = () => { const w = $("#shiftWrap"); if (w){ w.innerHTML = shiftBtnHtml(); wireShift(); } };
  b.onclick = async () => {
    const sh = shiftNow();
    if (!sh){
      b.disabled = true; b.textContent = "Starting…";
      const g = await gpsNow();
      const ns = {t: Date.now(), lat: g ? +g.lat.toFixed(6) : "", lng: g ? +g.lng.toFixed(6) : "", sec: window.__SECTION || "snow"};
      lsSet(SHIFT, ns); shiftAwake(); try { tmPush(); } catch(e){} setTimeout(() => { try { livePing(); } catch(e){} }, 300);   // live location starts with the shift
      logEvent("shiftstart", null, null, "", "", {shift: ns, t: ns.t, pos: g || undefined, noGps: !g});
      toast("▶ Shift started" + (g ? "" : " (no GPS fix, location not recorded)"), 3000); return redraw();
    }
    $("#dlgBody").innerHTML = `<h3>■ End your shift?</h3>
      <p>Started at <b>${fmtClockT(sh.t)}</b>, <b>${svcDur(Date.now() - sh.t).replace(/ \d+ sec$/, "")}</b> ago.</p>
      <p style="font-size:14px;color:#6b7385">Where you start and end your shift is saved to the office log.</p>
      <footer><button class="btn" id="seNo">Keep working</button><button class="btn danger" id="seYes">End shift</button></footer>`;
    const d = $("#dlg"); if (!d.open) d.showModal();
    const back = () => { if (window.__fromClock){ window.__fromClock = false; openClock(); } else d.close(); };   // from the Clock page: back to it
    $("#seNo").onclick = back;
    $("#seYes").onclick = () => {
      // ⏱️ The shift ends the moment End shift is tapped: the time card, the office's live Crew Time and the phone's background GPS
      // update at once. The office log entry goes out straight away with the last known location (it never holds up the screen).
      const tEnd = Date.now(), pos0 = LIVEME.last && tEnd - (LIVEME.lastT || 0) < 120e3 ? LIVEME.last : null;
      try { const br = brkGet(sh); timecardAdd(sh.t, tEnd, brkMs(sh), sh.sec); if (br.cur || br.tot) localStorage.removeItem(BRK); } catch(e){}
      localStorage.removeItem(SHIFT);
      try { tmPush(); } catch(e){}
      try { if (window.__bgSync) window.__bgSync(); } catch(e){}
      setTimeout(() => { try { livePing(); } catch(e){} }, 300);   // live location stops with the shift
      shiftAwake(); back(); toast("■ Shift ended", 3000); redraw();
      (async () => { const pos = pos0 || await Promise.race([gpsNow().catch(() => null), new Promise(r => setTimeout(() => r(null), 4000))]);
        await logEvent("shiftend", null, null, "", "", {shift: sh, t: tEnd, ...(pos ? {pos} : {noGps: true})}); })();
    };
  };
}
// ---------- Salt refill counter (per shift; each refill goes to the log with GPS) ----------
const REFILLS = "routemaps:refills";
const refillCount = () => { const r = lsGet(REFILLS) || {}; return r.day === new Date().toDateString() && r.since === ((ACCESS && ACCESS.signedAt) || 0) ? r.n || 0 : 0; };
function setRefills(n){ lsSet(REFILLS, {n, day: new Date().toDateString(), since: (ACCESS && ACCESS.signedAt) || 0}); const e = $("#refillN"); if (e) e.textContent = n; }
function openRefills(){
  const n = refillCount();
  $("#dlgBody").innerHTML = `<h3><span class="saltico" style="width:1.3em;height:1.3em"></span>Salt refill</h3>
    <div style="text-align:center;margin:6px 0 14px"><div style="font-size:48px;font-weight:800;line-height:1" id="rfBig">${n}</div><small style="color:#6b7385">refills this shift</small></div>
    <button class="btn primary" id="rfAdd" style="width:100%;justify-content:center;min-height:52px;font-size:18px">＋ Record a refill</button>
    <p style="font-size:13.5px;color:#6b7385;margin:8px 0 0">Each refill is saved to the office log with the time and your location.</p>
    <footer><button class="btn" id="rfUndo" ${n ? "" : "disabled"}>− Undo last</button><button class="btn" id="rfClose">Close</button></footer>`;
  const d = $("#dlg"); if (!d.open) d.showModal();
  $("#rfClose").onclick = () => d.close();
  $("#rfAdd").onclick = () => { const k = refillCount() + 1; setRefills(k); logEvent("refill", null, null, "", "", {comment: "Refill #" + k}); toast("Salt refill #" + k + " recorded"); d.close(); };
  $("#rfUndo").onclick = () => { const k = refillCount(); if (!k) return; setRefills(k - 1); logEvent("refillundo", null, null, "", "", {comment: "Refill #" + k + " removed"}); toast("Refill #" + k + " removed"); d.close(); };
}
// A copy of some lists that is safe to send outside the app (codes hidden).
const pubLists = lists => lists.map(l => ({...l, places: l.places.map(p => ({...p, note: redact(noteOf(p))}))}));

// ---------- Access: personal links + PINs ----------
const ACCESS = window.__ACCESS || null;
const PIN_ABC = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const b64e = u8 => { let s = ""; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return btoa(s); };
const b64url = u8 => b64e(u8).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function newPin(){ const r = crypto.getRandomValues(new Uint8Array(8)); let p = ""; r.forEach(x => p += PIN_ABC[x % PIN_ABC.length]); return p; }
const fmtPin = p => p.slice(0, 4) + "-" + p.slice(4);
const newKey = () => b64e(crypto.getRandomValues(new Uint8Array(32)));
async function encRaw(obj, keyB64){
  const gz = new Uint8Array(await new Response(new Blob([JSON.stringify(obj)]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  const key = await crypto.subtle.importKey("raw", Uint8Array.from(atob(keyB64), c => c.charCodeAt(0)), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({name: "AES-GCM", iv}, key, gz));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return b64e(out);
}
// Key for one piece of a run (its header or one stop), made from the run's key. Same in the loader.
async function subKey(keyB64, label){
  const k = await crypto.subtle.importKey("raw", Uint8Array.from(atob(keyB64), c => c.charCodeAt(0)), {name: "HMAC", hash: "SHA-256"}, false, ["sign"]);
  return b64e(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(label))));
}
// Keys a driver gets: the whole run key, or (some properties only) the header key + one key per chosen stop.
async function accessKeys(ak, runs, stops){
  const keys = {};
  for (const id of runs){
    if (!ak.keys[id]) continue;
    const pick = stops && stops[id];
    if (!pick) keys[id] = ak.keys[id];
    else if ((window.__RUNS_V || 1) < 2) keys[id] = {k: ak.keys[id], only: pick};   // site not re-published yet: the phone hides the other stops
    else { const s = {}; for (const n of pick) s[n] = await subKey(ak.keys[id], "stop:" + n); keys[id] = {h: await subKey(ak.keys[id], "head"), s}; }
  }
  return keys;
}
let ADMIN_KEYS = ACCESS && ACCESS.role === "admin" ? {keys: {...ACCESS.keys}, logKey: ACCESS.logKey, pw: window.__ADMIN_PW} : null;
let KEYS_DIRTY = false, RESAVE_DRIVERS = false;
function askAdminPw(why){
  return new Promise(resolve => {
    $("#dlgBody").innerHTML = `<h3>🔑 Admin password</h3><p>${esc(why)}</p>
      <form id="apForm"><input id="apPw" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Admin password" style="width:100%;box-sizing:border-box;font-size:17px;padding:11px 13px;border:1px solid var(--line);border-radius:10px">
      <p id="apErr" style="color:var(--danger);min-height:20px;margin:8px 0 0"></p>
      <footer><button class="btn" type="button" id="apCancel">Cancel</button><button class="btn primary" type="submit">OK</button></footer></form>`;
    const d = $("#dlg"); if (!d.open) d.showModal(); $("#apPw").focus();
    $("#apCancel").onclick = () => { d.close(); resolve(null); };
    $("#apForm").onsubmit = e => { e.preventDefault(); resolve({pw: $("#apPw").value, err: m => { $("#apErr").textContent = m; $("#apPw").select(); }, close: () => d.close()}); };
  });
}
async function getAdminKeys(){
  if (ADMIN_KEYS && ADMIN_KEYS.pw) return ADMIN_KEYS;
  let buf;
  try { const r = await fetch((window.__FROM_SITE ? "" : HOSTED) + "keys.enc", {cache: "no-cache"}); if (!r.ok) throw 0; buf = new Uint8Array(await r.arrayBuffer()); }
  catch(e){ toast("Couldn't reach the site's key file. Check your connection.", 4000); return null; }
  for (;;){
    const a = await askAdminPw("Needed to make personal links and to publish."); if (!a) return null;
    const o = await decPack(buf, a.pw);
    if (o){ a.close(); ADMIN_KEYS = {keys: {...o.keys}, logKey: o.logKey, pw: a.pw}; return ADMIN_KEYS; }
    a.err("Wrong password.");
  }
}
async function signOutSite(toAdmin){
  // ⚡ Quick sign-out: the office gets the sign-out (and shift end) with "keepalive" requests that finish even after the page
  // reloads, so nobody waits for the Google Sheet. Anything not confirmed stays queued on the phone and is sent again
  // next time (the office script ignores repeats).
  const keep = body => { try { if (logUrl()) fetch(logUrl(), {method: "POST", headers: {"Content-Type": "text/plain;charset=utf-8"}, body: JSON.stringify(body), keepalive: true}).catch(() => {}); } catch(e){} };
  if (NATIVE && NPUSH && NPUSH.token){ keep({action: "fcm.unreg", token: NPUSH.token}); localStorage.removeItem("routemaps:pushOn"); }
  else try { await Promise.race([pushUntag(), new Promise(r => setTimeout(r, 800))]); } catch(e){}   // a shared phone stops getting this driver's notifications
  if (ACCESS && ACCESS.role === "crew" && logUrl()){
    toast("Signing out…", 2500);
    const pos = !lsGet(SHIFT) ? null : LIVEME.last && Date.now() - (LIVEME.lastT || 0) < 120e3 ? LIVEME.last
      : await Promise.race([gpsNow().catch(() => null), new Promise(r => setTimeout(() => r(null), 1500))]);
    const ex = pos ? {pos} : {noGps: true};   // only used for the shift end
    const open = lsGet(SHIFT); if (open){ await logEvent("shiftend", null, null, "", "", {...ex, shift: open}); localStorage.removeItem(SHIFT); }
    try { await Promise.race([clkPush(), new Promise(r => setTimeout(r, 1500))]); } catch(e){}   // other devices see the shift ended
    await logEvent("signout", null, null, "", "", {noGps: true});
    (lsGet(LOGQ) || []).slice(-25).forEach(e => keep({...e, key: CREW_PW}));
    if (ACCESS.pin && (ACCESS.kind || "driver") !== "guest") keep({action: "crew.ping", pin: ACCESS.pin, off: true, lat: "", lng: "", acc: "", shift: false, truck: "", nav: ""});
    try { localStorage.removeItem("routemaps:signinPos"); localStorage.removeItem("routemaps:timerPos"); } catch(e){}
  }
  try { localStorage.removeItem("routemaps:access"); localStorage.removeItem("routemaps:admin"); localStorage.removeItem("routemaps:crew"); localStorage.removeItem("routemaps:adminWho"); localStorage.removeItem("routemaps:bgOn"); } catch(e){}
  if (typeof bgStop === "function") try { await Promise.race([bgStop(), new Promise(r => setTimeout(r, 1500))]); } catch(e){}   // Android app: signing out is what turns background GPS off
  location.hash = toAdmin ? "admin" : ""; location.reload();
}

// Time-priority stops: only notes that say a real deadline ("by 7am", "before 6:30 AM", "no later than 8:00") count. A time on its own doesn't.
function deadlineOf(text){
  const m = /\b(?:by|before|no later than|not later than|prior to|deadline:?|(?:must be |to be )?(?:done|completed?|cleared|finished|plowed|salted|open(?:ed)?) by)\s*:?\s*(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?\s?m\b\.?|p\.?\s?m\b\.?)?/i.exec(String(text || ""));
  if (!m || (!m[2] && !m[3])) return "";                   // "by 7" with no am/pm or minutes is too vague
  let h = +m[1]; const mi = m[2] ? +m[2] : 0, ap = m[3] ? m[3][0].toLowerCase() : "";
  if (h > 23 || mi > 59 || (ap && (h < 1 || h > 12))) return "";
  if (ap === "p" && h < 12) h += 12; if (ap === "a" && h === 12) h = 0;
  return String(h).padStart(2, "0") + ":" + String(mi).padStart(2, "0");
}
function runDeadlines(l){
  const out = [], seen = new Set();
  l.places.forEach((p, i) => { const num = stopNum(p, i); if (seen.has(num)) return;
    const t = deadlineOf(noteOf(p)); if (!t) return; seen.add(num);
    out.push({run: l.name, stop: String(num), name: p.name || p.address || "", time: t}); });
  return out;
}
// A short fingerprint of a run's stops (order, address, notes): the script compares it to tell drivers when their run changed
function listSig(l){
  const t = l.places.map(p => [p.name, p.address, noteOf(p), p.lat, p.lng].join("|")).join("~");
  let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + "." + l.places.length;
}
// ---------- Publish (admin) ----------
// Runs tab in the Google Sheet: every run with stops, distance (first to last stop) and driving time
async function updateRunsSheet(quiet, published){
  if (isDispLike()) return;
  if (!ADMIN || !logUrl()) return quiet ? null : toast("Set up the completion log first (File → ⚙ Settings).", 4000);
  if (!quiet) toast("Measuring every run… (about a minute)", 4000);
  const sig = runsSig(), runs = [];
  for (const l of S.lists){
    const st = navStops(l).filter(x => x.target);
    let r = null; try { r = await runTime(l); } catch(e){}
    runs.push({name: l.name, color: l.color, stops: navStops(l).length, dist: r ? Math.round(r.dist) : 0, dur: r ? Math.round(r.dur) : 0, sig: listSig(l)});
    if (st.length > 1) await new Promise(res => setTimeout(res, 350));
  }
  const j = await adminApi("runs.save", {runs, published: published || 0, deadlines: published ? S.lists.flatMap(runDeadlines) : undefined});
  if (j && j.ok){ lsSet("routemaps:runsSheetAt", Date.now()); lsSet("routemaps:runsSig", sig); if (!quiet) toast("✓ Runs tab updated in the spreadsheet", 3500); }
  else if (!quiet) toast(j && j.error === "Unknown action" ? "The Runs tab needs the updated Google Sheet script (Code.gs)." : "Couldn't update the Runs tab: " + apiErr(j), 5000);
}
// Disposal / Commercial: a pin the admin moves is kept on this device until ⬆ Publish to site sends it to the script for every driver
function notePinFix(p){
  if (!isDispLike() || !ADMIN || !p || !p.pinKey || !hasLoc(p)) return;
  const pend = lsGet("routemaps:pinfixPending") || {}; pend[p.pinKey] = [p.lat, p.lng]; lsSet("routemaps:pinfixPending", pend);
}
async function publishPins(){
  const pend = lsGet("routemaps:pinfixPending") || {}, n = Object.keys(pend).length;
  if (!n) return toast("No moved pins to publish. Disposal and Commercial stops come from the office databases automatically; drag a pin first to fix its spot.", 5000);
  toast("Publishing " + n + " pin" + (n === 1 ? "" : "s") + "…", 2500);
  const j = await adminApi("pins.save", {fix: pend});
  if (j && j.ok){ localStorage.removeItem("routemaps:pinfixPending"); toast("✓ " + n + " pin" + (n === 1 ? "" : "s") + " published. Employees get the new spot within a minute.", 4500); }
  else toast(j && j.error === "Unknown action" ? "This needs the updated Google script." : "Couldn't publish the pins: " + apiErr(j), 5000);
}
async function publishSite(){
  if (isDispLike()) return publishPins();
  if (!window.__FROM_SITE && !confirmLocalPublish()) return;
  const ak = await getAdminKeys(); if (!ak) return;
  if (window.__smReady){ toast("Loading the site maps first…", 3000); try { await window.__smReady; } catch(e){} }
  toast("Locking the runs…", 2000);
  // site-map pictures go in sitemaps.bin; each picture's key is its own SHA-256, and travels inside the locked stop that uses it
  const smSeal = {}, b64e = u8 => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const seal = async id => { if (smSeal[id]) return smSeal[id]; const v = SM[id]; if (!v) return null;
    const m = /^data:([^;,]+);base64,(.*)$/s.exec(v); let mime, body;
    if (m){ mime = m[1]; body = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0)); } else { mime = "text/x-raw"; body = new TextEncoder().encode(v); }
    const head = new TextEncoder().encode(mime + "\n"), pt = new Uint8Array(head.length + body.length); pt.set(head); pt.set(body, head.length);
    const kRaw = new Uint8Array(await crypto.subtle.digest("SHA-256", pt));
    const key = await crypto.subtle.importKey("raw", kRaw, "AES-GCM", false, ["encrypt"]);
    const ct = new Uint8Array(await crypto.subtle.encrypt({name: "AES-GCM", iv: new Uint8Array(12)}, key, pt));
    return (smSeal[id] = {k: b64e(kRaw), ct}); };
  // Each run: a header plus one locked piece per stop, so single properties can be shared with a driver.
  const runs = {v: 2, order: [], runs: {}};
  for (const l of S.lists){
    if (!ak.keys[l.id]){ ak.keys[l.id] = newKey(); KEYS_DIRTY = true; }
    const head = JSON.parse(JSON.stringify(l)); delete head.places; head.visible = true;
    const groups = new Map();
    l.places.forEach((p, i) => { const num = stopNum(p, i), q = {...p, note: noteOf(p), stopNo: num}; if (!groups.has(num)) groups.set(num, []); groups.get(num).push(q); });
    const pieces = [];
    for (const [num, places] of groups){
      const smk = {}; for (const p of places) if (p.smimg && SM[p.smimg]){ const sl = await seal(p.smimg); if (sl) smk[p.smimg] = sl.k; }
      pieces.push([num, await encRaw(Object.keys(smk).length ? {places, smk} : {places}, await subKey(ak.keys[l.id], "stop:" + num))]);
    }
    runs.order.push(l.id); runs.runs[l.id] = {h: await encRaw({list: head}, await subKey(ak.keys[l.id], "head")), s: pieces};
  }
  const now = Date.now(); S.publishedAt = now; save();
  const meta = {id: S.id, title: S.title, publishedAt: now, savedAt: now, layout: S.layout, view: S.view, showLines: S.showLines, config: S.config || {}};
  const files = [["runs.enc", JSON.stringify(runs), "application/json"], ["meta.json", JSON.stringify(meta), "application/json"]];
  if (KEYS_DIRTY) files.push(["keys.enc", await encPack({keys: ak.keys, logKey: ak.logKey}, ak.pw), "application/octet-stream"]);
  { const ids = Object.keys(smSeal).sort(), idx = {}; let off = 0; ids.forEach(id => { idx[id] = [off, smSeal[id].ct.length]; off += smSeal[id].ct.length; });
    const hj = new TextEncoder().encode(JSON.stringify(idx)), bin = new Uint8Array(9 + hj.length + off);
    bin.set(new TextEncoder().encode("RMSM1")); new DataView(bin.buffer).setUint32(5, hj.length, true); bin.set(hj, 9);
    let o = 9 + hj.length; ids.forEach(id => { bin.set(smSeal[id].ct, o); o += smSeal[id].ct.length; });
    // only hand it over when the pictures changed (the file is the same every time otherwise)
    let live = null; try { const r = await fetch("sitemaps.bin", {cache: "no-cache"}); if (r.ok) live = new Uint8Array(await r.arrayBuffer()); } catch(e){}
    const same = live && live.length === bin.length && live.every((v, i) => v === bin[i]);
    if (ids.length && !same) files.push(["sitemaps.bin", bin, "application/octet-stream"]); }
  setTimeout(() => updateRunsSheet(true, now), 4000);   // also tells drivers whose run changed, once the new files are live
  files.forEach(([n, data, type], i) => setTimeout(() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([data], {type})); a.download = n; document.body.appendChild(a); a.click(); setTimeout(() => a.remove(), 1000); }, i * 700));
  const names = files.map(f => f[0]);
  if (KEYS_DIRTY && logUrl()) RESAVE_DRIVERS = true;
  KEYS_DIRTY = false;
  $("#dlgBody").innerHTML = `<h3>⬆ Publish to the site</h3>
    <p>${names.length} files were downloaded: ${names.map(n => `<b>${n}</b>`).join(", ")}.</p>
    ${RESAVE_DRIVERS ? `<p style="background:#fef7e0;border:1px solid #f9e29c;border-radius:8px;padding:8px 10px"><b>After uploading</b>, tap <b>Update drivers</b> so every driver gets the new locks.</p>` : ""}
    <ol style="padding-left:20px;line-height:1.6"><li>Open the GitHub upload page.</li><li>Drag in the downloaded files.</li><li>Click <b>Commit changes</b>. Crews see the update within a few minutes.</li></ol>
    <p style="font-size:14px;color:#6b7385">If Chrome asks to allow multiple downloads, choose Allow.</p>
    <footer><button class="btn" id="pbClose">Close</button>${RESAVE_DRIVERS ? `<button class="btn" id="pbDrivers">Update drivers</button>` : ""}<a class="btn primary" href="https://github.com/East-West-Disposal-Services-Ltd/salt-route-maps/upload/main" target="_blank" rel="noopener">Open GitHub upload ↗</a></footer>`;
  const d = $("#dlg"); if (!d.open) d.showModal(); $("#pbClose").onclick = () => d.close();
  const pd = $("#pbDrivers"); if (pd) pd.onclick = async () => { pd.disabled = true; await resaveDrivers(); RESAVE_DRIVERS = false; d.close(); };
}
function confirmLocalPublish(){ return true; }

// Reset everyone's access: new keys for every run (old personal links stop working after you publish)
function resetAccess(){
  $("#dlgBody").innerHTML = `<h3>🔄 Reset everyone's access?</h3>
    <p>Every run gets a new lock. After you publish, <b>all personal links and PINs stop working</b>, and you'll need to send new ones to each driver.</p>
    <p>Use this if a phone is lost or someone leaves the company.</p>
    <footer><button class="btn" id="raNo">Cancel</button><button class="btn danger" id="raYes">Reset and publish</button></footer>`;
  const d = $("#dlg"); if (!d.open) d.showModal();
  $("#raNo").onclick = () => d.close();
  $("#raYes").onclick = async () => { const ak = await getAdminKeys(); if (!ak) return; S.lists.forEach(l => ak.keys[l.id] = newKey()); KEYS_DIRTY = true; RESAVE_DRIVERS = true; publishSite(); };
}

let SHARE_CTX = null;
function startShare(){ openDrivers(); }
// ---------- Drivers (admin): each driver signs in with their own PIN and sees only the runs you assign ----------
// ---------- East-West Android app (Capacitor shell around this site) ----------
const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
// In the background, Android slows down the web view's own requests after ~5 min, so the app sends through native HTTP instead
async function postText(url, text){
  const H = NATIVE && document.hidden && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp;
  if (H){ const r = await H.post({url, headers: {"Content-Type": "text/plain;charset=utf-8"}, data: text}); return typeof r.data === "string" ? JSON.parse(r.data) : r.data; }
  const r = await fetch(url, {method: "POST", headers: {"Content-Type": "text/plain;charset=utf-8"}, body: text}); return r.json();
}
// ⚡ The Google Sheet script can be slow to wake up or drop a request now and then. So:
// · lookups (lists) are retried automatically, with a longer wait each time, and never sent twice at once;
// · admins get the last answer instantly from a saved copy while a fresh one loads, and the open screen updates itself;
// · the lists are fetched in the background every few minutes, which also keeps the script awake.
// Anything that changes data (save, send, delete) is sent once and never retried, so nothing happens twice.
const API_READ = /^(drivers\.list|guests\.list|commercial\.list|disposal\.list|live\.list|push\.ids|dash\.link|login|commercial\.mine|disposal\.mine)$/;
const API_INFLIGHT = {};
async function apiOnce(body, ms){
  if (window.__rmApi) return window.__rmApi(body, ms);
  const url = logUrl(); if (!url) throw new Error("no server");
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, {method: "POST", headers: {"Content-Type": "text/plain;charset=utf-8"}, body: JSON.stringify(body), signal: c.signal}); return await r.json(); }
  finally { clearTimeout(t); }
}
async function apiCall(body, ms = 20000){
  if (NATIVE && document.hidden && logUrl()) return postText(logUrl(), JSON.stringify(body));
  if (!API_READ.test(body && body.action || "")) return apiOnce(body, Math.max(ms, 30000));
  const key = JSON.stringify(body); if (API_INFLIGHT[key]) return API_INFLIGHT[key];
  const run = (async () => { let err; const end = Date.now() + 30000;   // retries, but never more than ~30 s in all
    for (let i = 0; i < 3; i++){
      const left = end - Date.now(); if (left < 3000) break;
      try { const j = await apiOnce(body, Math.min(left, i ? 15000 : 18000));
        if (j && j.ok === false && /too many|timed? ?out|service|busy|exceeded|lock/i.test(j.error || "") && i < 2){ err = new Error(j.error); }
        else return j; }
      catch(e){ err = e; }
      if (!navigator.onLine) break;
      await new Promise(r => setTimeout(r, 700 + i * 800));
    }
    throw err || new Error("offline"); })();
  API_INFLIGHT[key] = run; try { return await run; } finally { delete API_INFLIGHT[key]; }
}
const API_CACHE_K = "routemaps:apiCache", SCREEN = {fn: null, args: [], tok: 0};
const apiCacheAll = () => { try { return JSON.parse(localStorage.getItem(API_CACHE_K)) || {}; } catch(e){ return {}; } };
const apiCacheSet = (k, v) => { try { const m = apiCacheAll(); m[k] = {t: Date.now(), v}; localStorage.setItem(API_CACHE_K, JSON.stringify(m)); } catch(e){} };
// remember which screen is showing, so it can redraw itself when fresher data comes in
function screenIs(fn, args, sel){ SCREEN.fn = fn; SCREEN.args = [...(args || [])]; SCREEN.sel = sel || ""; SCREEN.tok++; }
async function adminApi(action, extra = {}){
  const ak = await getAdminKeys(); if (!ak) return null;
  const body = {action, admin: ak.pw, ...extra};
  if (!API_READ.test(action)){
    let j; try { j = await apiCall(body); } catch(e){ return {ok: false, error: "offline"}; }
    if (j && j.ok) try { localStorage.removeItem(API_CACHE_K); } catch(e){}   // something changed: lists load fresh next time
    return j;
  }
  const key = action + "|" + JSON.stringify(extra), hit = apiCacheAll()[key];
  const fresh = (async () => { let j; try { j = await apiCall(body); } catch(e){ return {ok: false, error: "offline"}; } if (j && j.ok) apiCacheSet(key, j); return j; })();
  if (hit && hit.v && hit.v.ok && Date.now() - hit.t < 7 * 864e5){
    const tok = SCREEN.tok, fn = SCREEN.fn, args = SCREEN.args, sel = SCREEN.sel;
    fresh.then(j => { if (!j || !j.ok || JSON.stringify(j) === JSON.stringify(hit.v)) return;
      if (fn && tok === SCREEN.tok && $("#dlg").open && sel && $(sel) && !$("#dlg").querySelector("textarea:focus,input:focus")) try { fn(...args); } catch(e){} });
    return hit.v;   // instant: the saved copy; the screen redraws if the fresh answer differs
  }
  return fresh;
}
// keep the admin lists (and the full dashboard) fresh in the background: opening them is instant
async function apiWarm(){
  if (!ADMIN || document.hidden || !logUrl() || !navigator.onLine) return;
  const go = async (a, x) => { try { await adminApiQuiet(a, x); } catch(e){} };
  await go("drivers.list", {section: "snow"}); await go("guests.list", {}); await go("drivers.list", {});
  try { if (DASH_URL) await dashFetch(dashToday()); } catch(e){}
}
async function adminApiQuiet(action, extra){ const ak = await getAdminKeys(); if (!ak) return;
  const j = await apiCall({action, admin: ak.pw, ...extra}); if (j && j.ok) apiCacheSet(action + "|" + JSON.stringify(extra), j); }
setTimeout(apiWarm, 4000); setInterval(apiWarm, 4 * 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - (SCREEN.warmT || 0) > 60000){ SCREEN.warmT = Date.now(); apiWarm(); } });
const runName = id => (getList(id) || {}).name || "(run not on the site)";
const apiErr = j => !j ? "" : j.error === "offline" ? "Couldn't reach your Google Sheet. Check your connection." :
  j.error === "not admin" ? "The Google Sheet script doesn't have the new admin password yet. Update Code.gs (see instructions)." :
  j.error === "pin taken" ? "Another employee already uses that PIN." : j.error === "bad pin format" ? "PINs need at least 6 letters or numbers." :
  /Unknown action|undefined/.test(j.error || "") ? "Your Google Sheet script is out of date. Paste in the new Code.gs and deploy a new version." : (j.error || "Something went wrong.");
let DRIVERS = [], GUESTS = [], GUEST_FREE = 0, DV_TAB = "drivers", SHEET_V = 0;   // SHEET_V 2 = Google Sheet script with guest passes + single properties
// Stops of a run in order: [{num, name}]
const runStops = l => { const seen = new Map(); l.places.forEach((p, i) => { const n = stopNum(p, i); if (!seen.has(n)) seen.set(n, p.name || p.address || "Stop " + n); }); return [...seen].map(([num, name]) => ({num, name})); };
// What someone can see, as text: "Run A · Run B (3 of 21 stops)"
const accessText = (runs, stops) => runs.map(id => { const l = getList(id), pick = stops && stops[id];
  return esc(runName(id)) + (pick && l ? ` <b style="color:#b06000">(${pick.length} of ${stopCount(l)} stops)</b>` : ""); }).join(" · ");
const accessPlain = (runs, stops) => runs.map(id => { const l = getList(id), pick = stops && stops[id];
  return runName(id) + (pick && l ? ` (${pick.length} of ${stopCount(l)} stops: #${pick.join(", #")})` : ""); });
// Only the properties someone was given (used for the message you send them)
const sharedLists = (runs, stops) => runs.map(getList).filter(Boolean).map(l => { const pick = stops && stops[l.id]; if (!pick) return l;
  const set = new Set(pick); return {...l, places: l.places.filter((p, i) => set.has(stopNum(p, i)))}; });
const fmtWhen = t => new Date(t).toLocaleString([], {month: "short", day: "numeric", hour: "numeric", minute: "2-digit"});
let DV_Q = "", DV_SORT = "az";
// 👥 Employees (admins): one place for every section, whichever section is open: ❄️ Snow · 🚛 Disposal · 🗑️ Commercial · 🎫 Others,
// each with its drivers and, under it, assigning that section's work (Disposal orders, Commercial routes, Commercial helpers).
let DV_SEC = null;
function dvTabs(sec, sub){
  const t = (k, l) => `<button type="button" class="dv-tab${sec === k ? " on" : ""}" data-dvsec="${k}">${l}</button>`;
  const s = (k, l) => `<button type="button" class="dv-sub${sub === k ? " on" : ""}" data-dvsub="${k}">${l}</button>`;
  const subs = sec === "disposal" ? s("drivers", "👥 Employees") + s("assign", "🚛 Assign today's orders")
    : sec === "commercial" ? s("drivers", "👥 Employees") + s("assign", "🚚 Assign routes") + s("helpers", "👷 Helpers") : "";
  return `<div class="dv-tabs">${t("snow", "❄️ Snow")}${t("disposal", "🚛 Disposal")}${t("commercial", "🗑️ Commercial")}${t("services", "🧰 Services")}${t("guests", "🎫 Others")}</div>${subs ? `<div class="dv-subs">${subs}</div>` : ""}`;
}
function dvWire(){
  $("#dlgBody").querySelectorAll("[data-dvsec]").forEach(b => b.onclick = () => openDrivers(b.dataset.dvsec));
  $("#dlgBody").querySelectorAll("[data-dvsub]").forEach(b => b.onclick = () => { const sec = DV_SEC, k = b.dataset.dvsub;
    if (k === "drivers") return openSecDrivers(sec);
    if (k === "helpers") return openHelpers(undefined, sec);
    return sec === "disposal" ? openAssign(true) : openCommAssign(); });
}
async function openDrivers(tab){
  if (!ADMIN) return;
  screenIs(openDrivers, arguments, "#dvBody");
  if (tab === "drivers") tab = "snow";
  if (!tab) tab = DV_SEC || (["disposal", "commercial", "services"].includes(window.__SECTION) ? window.__SECTION : (DV_TAB === "guests" ? "guests" : "snow"));
  DV_SEC = tab;
  if (tab === "disposal" || tab === "commercial" || tab === "services") return openSecDrivers(tab);
  tab = tab === "guests" ? "guests" : "drivers";
  if (!logUrl()) return toast("Set up the completion log first (File → ⚙ Settings). Employees are kept in that Google Sheet.", 5000);
  if (tab && tab !== DV_TAB){ DV_TAB = tab; DV_Q = ""; }
  const G = DV_TAB === "guests";
  const tabBtn = (k, label) => `<button class="btn ${DV_TAB === k ? "primary" : ""}" data-dvtab="${k}" style="flex:1;justify-content:center">${label}</button>`;
  const fld = "box-sizing:border-box;font-size:16px;padding:9px 11px;border:1px solid var(--line);border-radius:10px;min-height:42px";
  $("#dlgBody").innerHTML = `<h3>👥 Employees</h3>${dvTabs(G ? "guests" : "snow")}
    <button class="btn primary" id="dvManage" style="width:100%;justify-content:center;min-height:44px;margin-bottom:8px">📋 Manage</button>
    <div class="row" style="gap:8px;margin-bottom:4px;flex-wrap:nowrap">
      <input id="dvQ" type="search" value="${esc(DV_Q)}" placeholder="🔍 Search employees" style="${fld};flex:1;min-width:0">
      <select id="dvSort" title="Sort" style="${fld};flex:none;max-width:42%">
        <option value="az">A → Z</option><option value="za">Z → A</option><option value="new">Newest</option><option value="old">Oldest</option>
      </select></div>
    <div id="dvBody"><p>Loading…</p></div>
    <footer><button class="btn" id="dvClose">Close</button><button class="btn primary" id="dvAdd">${G ? "＋ Add other" : "＋ Add employee"}</button></footer>`;
  const d = $("#dlg"); if (!d.open) d.showModal();
  $("#dvSort").value = DV_SORT;
  dvWire();
  $("#dvClose").onclick = () => d.close();
  $("#dvManage").onclick = () => openManage(G ? "guests" : "snow");
  $("#dvAdd").onclick = () => G ? (GUEST_FREE > 0 ? editAccess("guest", null) : toast("All 100 PINs for others are in use. End one first.", 4000)) : editAccess("driver", null);
  const card = inner => `<div style="border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin:8px 0">${inner}</div>`;
  // search + sort; items keep their position in the original list (i) for the buttons
  const shown = (arr, pinOf, whenOf) => {
    const q = DV_Q.trim().toLowerCase();
    let v = arr.map((x, i) => ({x, i})).filter(({x}) => !q || [x.name, pinOf(x), x.phone || "", ...(x.helpers || []).map(h => h.name), ...accessPlain(x.runs, x.stops)].join(" ").toLowerCase().includes(q));
    const byName = (a, b) => String(a.x.name).localeCompare(String(b.x.name), undefined, {sensitivity: "base"});
    if (DV_SORT === "az") v.sort(byName); else if (DV_SORT === "za") v.sort((a, b) => byName(b, a));
    else v.sort((a, b) => (whenOf(a) - whenOf(b)) * (DV_SORT === "new" ? -1 : 1));
    return v;
  };
  let draw = () => {};
  $("#dvQ").oninput = () => { DV_Q = $("#dvQ").value; draw(); };
  $("#dvSort").onchange = () => { DV_SORT = $("#dvSort").value; draw(); };
  const none = n => `<p style="color:#6b7385">No ${n} match “${esc(DV_Q)}”.</p>`;
  if (G){
    const j = await adminApi("guests.list"); if (!$("#dvBody") || DV_TAB !== "guests") return;
    if (j && j.error === "Unknown action"){ GUEST_FREE = 0; $("#dvBody").innerHTML = `<p>Others need the updated Google Sheet script. When you can, paste the new <b>Code.gs</b> into the sheet's Apps Script and deploy a new version. Everything else works without it.</p>`; return; }
    if (!j || !j.ok){ $("#dvBody").innerHTML = `<p style="color:var(--danger)">${esc(apiErr(j) || "Cancelled.")}</p>`; return; }
    GUESTS = j.guests || []; GUEST_FREE = j.free || 0; SHEET_V = Math.max(SHEET_V, 2);   // guests only exist in the updated sheet script
    draw = () => {
      const now = Date.now(), v = shown(GUESTS, x => x.code, o => o.x.updated || 0);
      $("#dvBody").innerHTML = `<p style="font-size:14px;color:#3c4352;margin:4px 0">For people helping out who aren't on the regular team. There are 100 ready-made PINs: tap <b>＋ Add other</b>, type their name and pick what they can see. <b>${GUEST_FREE}</b> of 100 free.</p>
        ${!GUESTS.length ? `<p>Nobody here right now.</p>` : !v.length ? none("people") : `<div style="max-height:46vh;overflow:auto">${v.map(({x, i}) => { const over = x.expires && x.expires < now;
          return card(`<div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline"><b style="font-size:16px">🎫 ${esc(x.name)}</b>
            <span style="font:700 15px ui-monospace,Consolas,monospace;color:#174ea6">PIN ${esc(x.code)}</span></div>
            <small style="display:block;margin:2px 0;color:${over ? "var(--danger)" : "#6b7385"}">${over ? "Ended " + fmtWhen(x.expires) + " (PIN no longer works)" : x.expires ? "Works until " + fmtWhen(x.expires) : "Works until you end it"}</small>
            <small style="color:#3c4352;display:block;margin:4px 0 8px">${x.runs.length ? accessText(x.runs, x.stops) : "<i>Nothing assigned</i>"}</small>
            <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn" data-gedit="${i}" style="min-height:36px">✏️ Edit</button>
            <button class="btn" data-gsend="${i}" style="min-height:36px">📤 Send sign-in</button>
            <button class="btn danger" data-gend="${i}" style="min-height:36px">⏹ End access</button></div>`); }).join("")}</div>`}`;
      $("#dvBody").querySelectorAll("[data-gedit]").forEach(b => b.onclick = () => editAccess("guest", GUESTS[+b.dataset.gedit]));
      $("#dvBody").querySelectorAll("[data-gend]").forEach(b => b.onclick = () => endGuest(GUESTS[+b.dataset.gend]));
      $("#dvBody").querySelectorAll("[data-gsend]").forEach(b => b.onclick = () => { const x = GUESTS[+b.dataset.gsend];
        SHARE_CTX = {lists: sharedLists(x.runs, x.stops), link: HOSTED, pin: x.code, name: x.name, phone: x.phone}; openShareDialog(); });
    };
    return draw();
  }
  const j = await adminApi("drivers.list", {section: "snow"}); if (!$("#dvBody") || DV_TAB !== "drivers") return;
  if (!j || !j.ok){ $("#dvBody").innerHTML = `<p style="color:var(--danger)">${esc(apiErr(j) || "Cancelled.")}</p>`; return; }
  DRIVERS = j.drivers || []; SHEET_V = j.v || 1;
  draw = () => {
    const v = shown(DRIVERS, x => x.pin, o => o.i);   // sheet order = order they were added
    $("#dvBody").innerHTML = !DRIVERS.length ? `<p>No employees yet. Tap <b>＋ Add employee</b> to create one with their own PIN.</p>` : !v.length ? none("employees")
      : `<div style="max-height:48vh;overflow:auto">${v.map(({x, i}) => card(`
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline"><b style="font-size:16px">${esc(x.name)}</b>
          <span style="font:700 15px ui-monospace,Consolas,monospace;color:#174ea6">PIN ${esc(x.pin)}</span></div>
        ${x.phone ? `<small style="color:#6b7385;display:block">📱 ${esc(x.phone)}</small>` : ""}
        ${(x.helpers || []).length ? `<small style="color:#137333;display:block">👷 ${x.helpers.map(h => esc(h.name) + (h.canSubmit ? "" : " (view only)")).join(", ")}</small>` : ""}
        <small style="color:#3c4352;display:block;margin:4px 0 8px">${x.runs.length ? accessText(x.runs, x.stops) : "<i>No runs assigned</i>"}</small>
        <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn" data-dvedit="${i}" style="min-height:36px">✏️ Edit</button>
          <button class="btn" data-dvsend="${i}" style="min-height:36px">📤 Send sign-in</button>
          <button class="btn danger" data-dvdel="${i}" style="min-height:36px">🗑 Delete</button></div>`)).join("")}</div>
      <p style="font-size:13.5px;color:#6b7385">${v.length < DRIVERS.length ? `Showing ${v.length} of ${DRIVERS.length}. ` : ""}Changes apply right away. An employee's phone picks them up the next time the app opens, or within 2 minutes.</p>`;
    $("#dvBody").querySelectorAll("[data-dvedit]").forEach(b => b.onclick = () => editAccess("driver", DRIVERS[+b.dataset.dvedit]));
    $("#dvBody").querySelectorAll("[data-dvdel]").forEach(b => b.onclick = () => deleteDriver(DRIVERS[+b.dataset.dvdel]));
    $("#dvBody").querySelectorAll("[data-dvsend]").forEach(b => b.onclick = () => { const x = DRIVERS[+b.dataset.dvsend];
      SHARE_CTX = {lists: sharedLists(x.runs, x.stops), link: HOSTED, pin: x.pin, name: x.name, phone: x.phone}; openShareDialog(); });
  };
  draw();
}
// ---------- Drivers for Disposal / Commercial: each section has its own list (removing someone here keeps them in Snow) ----------
async function openSecDrivers(sec){
  screenIs(openSecDrivers, arguments, "#sdAdd,#sdLoad");
  sec = sec || DV_SEC || window.__SECTION; DV_SEC = sec; const SN = SEC_NAME[sec], d = $("#dlg");
  $("#dlgBody").innerHTML = `<h3>👥 Employees</h3>${dvTabs(sec, "drivers")}<p id="sdLoad">Loading…</p><footer><button class="btn" id="sdClose">Close</button></footer>`;
  if (!d.open) d.showModal(); $("#sdClose").onclick = () => d.close(); dvWire();
  const j = await adminApi("drivers.list", {section: sec}); if (!d.open || DV_SEC !== sec || !$("#sdLoad")) return;
  if (!j || !j.ok){ $("#sdLoad").textContent = "Couldn't load the drivers: " + apiErr(j); return; }
  if (sec === "services" && j.section !== "services"){ $("#sdLoad").innerHTML = "East-West Services employees need the updated office script (one small change to Code.gs). Everything else works now."; return; }
  if (j.v < 4){ $("#sdLoad").innerHTML = "Separate driver lists for Snow, Disposal and Commercial need the updated Google Sheet script. Paste the new <b>Code.gs</b> and deploy a new version, then try again."; return; }
  const drs = (j.drivers || []).slice().sort((a, b) => a.name.localeCompare(b.name)), others = (j.others || []).slice().sort((a, b) => a.name.localeCompare(b.name));
  const card = inner => `<div style="border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin:8px 0">${inner}</div>`;
  $("#dlgBody").innerHTML = `<h3>👥 Employees</h3>${dvTabs(sec, "drivers")}
    <p style="margin-top:0;color:#6b7385;font-size:14px">Only ${SN} uses this list. Removing someone here doesn't remove them from the other sections. Name, PIN and phone are the person's own, so editing them changes them everywhere they drive.</p>
    <div style="max-height:52vh;overflow:auto">${drs.length ? drs.map((x, i) => card(`
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline"><b style="font-size:16px">${esc(x.name)}</b>
        <span style="font:700 15px ui-monospace,Consolas,monospace;color:#174ea6">PIN ${esc(x.pin)}</span></div>
      ${x.phone ? `<small style="color:#6b7385;display:block">📱 ${esc(x.phone)}</small>` : ""}
      <small style="color:#6b7385;display:block;margin-bottom:8px">Also in: ${(x.sections || []).filter(k => k !== sec).map(k => SEC_NAME[k]).join(", ") || "—"}</small>
      <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn" data-sdedit="${i}" style="min-height:36px">✏️ Edit</button>
        <button class="btn" data-sdsms="${i}" style="min-height:36px">📤 Text sign-in</button>
        <button class="btn danger" data-sddel="${i}" style="min-height:36px">Remove from ${SN}</button></div>`)).join("") : `<p>No ${SN} employees yet. Tap <b>＋ Add employee</b>.</p>`}</div>
    <footer><button class="btn" id="sdClose">Close</button><button class="btn primary" id="sdAdd">＋ Add employee</button></footer>`;
  $("#sdClose").onclick = () => d.close(); dvWire();
  $("#sdAdd").onclick = () => editSecDriver(null, others, sec);
  $("#dlgBody").querySelectorAll("[data-sdedit]").forEach(b => b.onclick = () => editSecDriver(drs[+b.dataset.sdedit], others, sec));
  $("#dlgBody").querySelectorAll("[data-sdsms]").forEach(b => b.onclick = () => { const x = drs[+b.dataset.sdsms];
    officeSms(b, x.phone, `Hi ${String(x.name).split(" ")[0]}, here's your East-West ${SN} sign-in.\n\nOpen: ${HOSTED}\nYour PIN: ${x.pin}`, {name: x.name}); });
  $("#dlgBody").querySelectorAll("[data-sddel]").forEach(b => b.onclick = () => { const x = drs[+b.dataset.sddel], rest = (x.sections || []).filter(k => k !== sec);
    askYes("Remove " + x.name + " from " + SN + "?", rest.length ? `They stay an employee in ${rest.map(k => SEC_NAME[k]).join(" and ")} with the same PIN.` : `${SN} is the only section they're in, so their PIN (${x.pin}) stops working.`, "Remove", async () => {
      const r = await adminApi("drivers.delete", {id: x.id, section: sec});
      if (!r || !r.ok) toast("Couldn't remove: " + apiErr(r), 4000); else toast(x.name + " removed from " + SN);
      openSecDrivers(sec); }); });
}
function editSecDriver(x, others, sec){
  sec = sec || DV_SEC || window.__SECTION; const SN = SEC_NAME[sec];
  const fld = "width:100%;box-sizing:border-box;font-size:16px;padding:10px 12px;border:1px solid var(--line);border-radius:10px";
  const suggest = () => { const r = crypto.getRandomValues(new Uint8Array(4)); let p = ""; r.forEach(v => p += "0123456789"[v % 10]); return p; };
  $("#dlgBody").innerHTML = `<h3>${x ? "Edit " + esc(x.name) : "＋ Add " + SN + " employee"}</h3>
    ${!x && others.length ? `<label style="display:block;font-weight:600">Already an employee in another section?</label>
      <div class="row" style="gap:8px;margin:4px 0 6px"><select id="sdPick" style="${fld};flex:1"><option value="">— Pick someone —</option>${others.map((o, i) => `<option value="${i}">${esc(o.name)} (${o.sections.map(k => SEC_NAME[k]).join(", ")})</option>`).join("")}</select>
      <button class="btn primary" id="sdJoin" type="button">Add</button></div>
      <p style="text-align:center;color:#6b7385;margin:8px 0">— or a new employee —</p>` : ""}
    <label style="display:block;font-weight:600">Name</label>
    <input id="sdName" value="${esc(x ? x.name : "")}" placeholder="First & last name" autocapitalize="words" style="${fld};margin:4px 0 12px">
    <label style="display:block;font-weight:600">PIN <small style="font-weight:400;color:#6b7385">(4 numbers, their own)</small></label>
    <div class="row" style="gap:8px;margin:4px 0 12px"><input id="sdPin" value="${esc(x ? x.pin : suggest())}" inputmode="numeric" maxlength="4" style="${fld};flex:1;font:700 20px ui-monospace,Consolas,monospace;letter-spacing:.3em">
      <button class="btn" id="sdGen" type="button">🎲 New</button></div>
    <label style="display:block;font-weight:600">📱 Phone</label>
    <input id="sdPhone" type="tel" inputmode="tel" value="${esc(x && x.phone || "")}" placeholder="e.g. 416 555 0123" style="${fld};margin:4px 0 12px">
    <p id="sdErr" style="color:var(--danger);margin:0;font-size:14px"></p>
    <footer><button class="btn" id="sdBack">Back</button><button class="btn primary" id="sdSave">Save</button></footer>`;
  $("#sdBack").onclick = () => openSecDrivers(sec);
  $("#sdGen").onclick = () => { $("#sdPin").value = suggest(); };
  const jb = $("#sdJoin"); if (jb) jb.onclick = async () => { const o = others[+$("#sdPick").value]; if (!o) return toast("Pick someone first.");
    jb.disabled = true; const r = await adminApi("drivers.join", {id: o.id, section: sec});
    if (!r || !r.ok){ jb.disabled = false; return toast("Couldn't add: " + apiErr(r), 4000); }
    toast(o.name + " added to " + SN); openSecDrivers(sec); };
  $("#sdSave").onclick = async () => {
    const name = $("#sdName").value.trim().replace(/\s+/g, " "), pin = $("#sdPin").value.replace(/\D/g, ""), phone = $("#sdPhone").value.trim();
    if (!name) return ($("#sdErr").textContent = "Type the employee's name.");
    if (!/^\d{4}$/.test(pin) && !(x && pin === x.pin)) return ($("#sdErr").textContent = "PINs are 4 numbers, e.g. 4821.");
    $("#sdSave").disabled = true; $("#sdSave").textContent = "Saving…";
    const r = await adminApi("drivers.saveBasic", {section: sec, driver: {id: x ? x.id : "", name, pin, phone}});
    if (!r || !r.ok){ $("#sdSave").disabled = false; $("#sdSave").textContent = "Save";
      $("#sdErr").textContent = r && r.error === "pin taken" ? "Someone else already has that PIN. Tap 🎲 New (if they're already an employee in Snow, add them from the list above instead)." : r && r.error === "bad pin format" ? "PINs are 4 numbers, e.g. 4821." : apiErr(r); return; }
    toast(name + " saved", 3000); openSecDrivers(sec);
  };
}
// Add / edit a driver or a guest: name, PIN (drivers) or end time (guests), and which runs or single properties they see.
function editAccess(kind, x){
  const guest = kind === "guest";
  const sel = new Map();   // run id -> Set of stop numbers
  snowLists().forEach(l => { if (x && x.runs.includes(l.id)) sel.set(l.id, new Set(x.stops && x.stops[l.id] ? x.stops[l.id] : runStops(l).map(s => s.num))); });
  const suggest = () => { const r = crypto.getRandomValues(new Uint8Array(4)); let p = ""; r.forEach(v => p += "0123456789"[v % 10]); return p; };
  const fld = "width:100%;box-sizing:border-box;font-size:16px;padding:10px 12px;border:1px solid var(--line);border-radius:10px";
  const endOpts = [["", "Until I end it"], ["today", "End of today"], ["24h", "24 hours from now"], ["3d", "3 days from now"], ["7d", "7 days from now"]];
  $("#dlgBody").innerHTML = `<h3>${x ? "Edit " + esc(x.name) : guest ? "＋ Add other" : "＋ Add employee"}</h3>
    <label style="display:block;font-weight:600">${guest ? "Their name" : "Name"}</label>
    <input id="dvName" value="${esc(x ? x.name : "")}" placeholder="${guest ? "First & last name" : "e.g. Caleb"}" style="${fld};margin:4px 0 12px">
    ${guest ? `<label style="display:block;font-weight:600">PIN <small style="font-weight:400;color:#6b7385">(4 numbers, their own)</small></label>
      <div class="row" style="gap:8px;margin:4px 0 4px"><input id="dvPin" value="${esc(x ? x.code : suggest())}" inputmode="numeric" maxlength="4" spellcheck="false" style="${fld};flex:1;font:700 20px ui-monospace,Consolas,monospace;letter-spacing:.3em">
      <button class="btn" id="dvGen" type="button">🎲 New</button></div>
      ${x && !/^\d{4}$/.test(x.code) ? `<small style="color:#b06000;display:block">Old-style PIN. Tap 🎲 New (or type 4 numbers) to switch them to a 4-number PIN.</small>` : ""}
      <div style="margin-bottom:12px"></div>
      <label style="display:block;font-weight:600">Access ends</label>
      <select id="gEnd" style="${fld};margin:4px 0 12px">${x && x.expires ? `<option value="keep" selected>Until ${esc(fmtWhen(x.expires))} (no change)</option>` : ""}${endOpts.map(([v, t]) => `<option value="${v}" ${x && !x.expires && v === "" ? "selected" : ""}>${t}</option>`).join("")}</select>`
    : `<label style="display:block;font-weight:600">PIN <small style="font-weight:400;color:#6b7385">(4 numbers, their own)</small></label>
      <div class="row" style="gap:8px;margin:4px 0 4px"><input id="dvPin" value="${esc(x ? x.pin : suggest())}" inputmode="numeric" maxlength="4" spellcheck="false" style="${fld};flex:1;font:700 20px ui-monospace,Consolas,monospace;letter-spacing:.3em">
      <button class="btn" id="dvGen" type="button">🎲 New</button></div>
      ${x && !/^\d{4}$/.test(x.pin) ? `<small style="color:#b06000;display:block">Old-style PIN. Tap 🎲 New (or type 4 numbers) to switch them to a 4-number PIN.</small>` : ""}
      <div style="margin-bottom:12px"></div>`}
    <label style="display:block;font-weight:600">📱 Phone <small style="font-weight:400;color:#6b7385">(for sending their sign-in by SMS / WhatsApp)</small></label>
    <input id="dvPhone" type="tel" inputmode="tel" value="${esc(x && x.phone || "")}" placeholder="e.g. 416 555 0123" style="${fld};margin:4px 0 12px">
    ${guest ? `<label style="display:block;font-weight:600">🚚 Helper for <small style="font-weight:400;color:#6b7385">(rides with this driver and sees their runs)</small></label>
      <select id="gDrv" style="${fld};margin:4px 0 12px" disabled><option value="">Loading drivers…</option></select>` : ""}
    ${!guest && x ? `<div style="display:flex;justify-content:space-between;align-items:center"><b>👷 Helpers</b><a href="#" id="dvAddH">＋ Add helper</a></div>
      <div id="dvHelpers" style="margin:4px 0 12px">${(x.helpers || []).length ? x.helpers.map(h => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;border:1px solid var(--line);border-radius:10px;padding:6px 10px;margin:4px 0">
        <span style="flex:1;min-width:0">👷 ${esc(h.name)} <small style="color:#6b7385">PIN ${esc(h.pin)}${h.phone ? " · 📱 " + esc(h.phone) : ""}</small>
          <label style="display:flex;gap:8px;align-items:center;font-size:14px;margin-top:4px;cursor:pointer"><input type="checkbox" data-hperm="${esc(h.id)}" ${h.canSubmit ? "checked" : ""} style="width:20px;height:20px">Can record work</label></span>
        <span style="display:flex;flex-direction:column;gap:4px"><button class="btn" data-hsend="${esc(h.id)}" style="min-height:32px;padding:0 10px">📤 Send</button>
        <button class="btn danger" data-hdel="${esc(h.id)}" style="min-height:32px;padding:0 10px">Remove</button></span></div>`).join("") : `<small style="color:#6b7385">None. Helpers sign in on their own phone and see the same runs as ${esc(x.name)}.</small>`}</div>` : ""}
    <div style="display:flex;justify-content:space-between;align-items:center"><b>What they can see</b><span><a href="#" id="dvAll">Select all</a> · <a href="#" id="dvNone">None</a></span></div>
    <small style="color:#6b7385">Tick a whole run, or tap <b>Pick properties</b> to give only some stops.</small>
    <div id="dvRuns" style="border:1px solid var(--line);border-radius:10px;padding:2px 10px;margin-top:6px"></div>
    <footer style="position:sticky;bottom:0;background:#fff;padding:8px 0 4px;margin-top:6px;box-shadow:0 -8px 10px -6px #0002;flex-wrap:wrap">
      <p id="dvErr" style="color:var(--danger);margin:0 0 4px;flex:1 1 100%;font-size:14px"></p>
      <button class="btn" id="dvBack">Back</button><button class="btn primary" id="dvSave">Save</button></footer>`;
  const open = new Set();
  const draw = () => {
    const dlgEl = $("#dlg"), keepTop = dlgEl.scrollTop;
    $("#dvRuns").innerHTML = snowLists().map(l => { const st = runStops(l), cur = sel.get(l.id) || new Set(), n = st.filter(s => cur.has(s.num)).length;
      return `<div style="border-bottom:1px solid #f0f2f5;padding:6px 0">
        <div style="display:flex;gap:10px;align-items:flex-start"><input type="checkbox" data-run="${l.id}" ${n && n === st.length ? "checked" : ""} style="width:22px;height:22px;flex:none;margin:2px 0 0">
          <span style="width:12px;height:12px;border-radius:50%;background:${l.color};flex:none;margin-top:7px"></span>
          <span style="flex:1;min-width:0;line-height:1.35"><span style="font-weight:600">${esc(l.name)}</span>
            <span style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin-top:2px">
              <small style="color:${n && n < st.length ? "#b06000;font-weight:700" : "#6b7385"}">${n && n < st.length ? n + " of " : ""}${st.length} stops</small>
              <a href="#" data-popen="${l.id}" style="white-space:nowrap;font-size:14px;padding:4px 0">${open.has(l.id) ? "Hide ▴" : "Pick properties ▾"}</a></span></span></div>
        ${open.has(l.id) ? `<div style="margin:6px 0 4px 30px;border-left:3px solid #e8f0fe;padding-left:10px">
          <div style="font-size:13.5px;margin-bottom:2px"><a href="#" data-sall="${l.id}">Select all</a> · <a href="#" data-snone="${l.id}">None</a></div>
          ${st.map(s => `<label style="display:flex;gap:10px;align-items:center;padding:6px 0;cursor:pointer"><input type="checkbox" data-stop="${l.id}|${esc(s.num)}" ${cur.has(s.num) ? "checked" : ""} style="width:20px;height:20px;flex:none"><span><b>#${esc(s.num)}</b> ${esc(s.name)}</span></label>`).join("")}</div>` : ""}</div>`; }).join("");
    $("#dvRuns").querySelectorAll("[data-run]").forEach(b => { const l = getList(b.dataset.run), st = runStops(l), cur = sel.get(l.id);
      b.indeterminate = !!cur && cur.size > 0 && cur.size < st.length;
      b.onchange = () => { if (b.checked) sel.set(l.id, new Set(st.map(s => s.num))); else sel.delete(l.id); draw(); }; });
    $("#dvRuns").querySelectorAll("[data-popen]").forEach(a => a.onclick = e => { e.preventDefault(); const id = a.dataset.popen; open.has(id) ? open.delete(id) : open.add(id); draw(); });
    $("#dvRuns").querySelectorAll("[data-sall]").forEach(a => a.onclick = e => { e.preventDefault(); const l = getList(a.dataset.sall); sel.set(l.id, new Set(runStops(l).map(s => s.num))); draw(); });
    $("#dvRuns").querySelectorAll("[data-snone]").forEach(a => a.onclick = e => { e.preventDefault(); sel.delete(a.dataset.snone); draw(); });
    $("#dvRuns").querySelectorAll("[data-stop]").forEach(b => b.onchange = () => { const [id, num] = b.dataset.stop.split("|"); const cur = sel.get(id) || new Set();
      b.checked ? cur.add(num) : cur.delete(num); cur.size ? sel.set(id, cur) : sel.delete(id); draw(); });
    dlgEl.scrollTop = keepTop;
  };
  draw();
  $("#dvAll").onclick = e => { e.preventDefault(); snowLists().forEach(l => sel.set(l.id, new Set(runStops(l).map(s => s.num)))); draw(); };
  $("#dvNone").onclick = e => { e.preventDefault(); sel.clear(); draw(); };
  const gen = $("#dvGen"); if (gen) gen.onclick = () => { $("#dvPin").value = suggest(); };
  const ah = $("#dvAddH"); if (ah) ah.onclick = async e => { e.preventDefault(); if ($("#dvHNew")) return;
    const f8 = "width:100%;box-sizing:border-box;font-size:16px;padding:9px 11px;border:1px solid var(--line);border-radius:8px";
    $("#dvHelpers").insertAdjacentHTML("beforeend", `<div id="dvHNew" class="hpick">
      <b>Add a helper for ${esc(x.name)}</b>
      <div class="hpick-tabs"><button type="button" class="on" data-hmode="old">From Others</button><button type="button" data-hmode="new">＋ New other</button></div>
      <div id="dvHOld"><input id="dvHQ" type="search" placeholder="🔍 Search Others by name or phone" style="${f8};margin:0 0 6px"><div id="dvHList" class="hpick-list"><small style="color:#6b7385">Loading Others…</small></div></div>
      <div id="dvHNewBox" hidden>
        <input id="dvHName" placeholder="First & last name" autocapitalize="words" style="${f8};margin-bottom:6px">
        <input id="dvHPhone" type="tel" inputmode="tel" placeholder="Phone number (10 digits)" style="${f8};margin-bottom:4px">
        <small style="color:#6b7385;display:block;margin-bottom:6px">They're added to Others with their own 4-number PIN, and ride with ${esc(x.name)}.</small></div>
      ${permChoice("dvHPerm", false)}
      <div class="row" style="gap:8px;margin-top:6px"><button class="btn" id="dvHCancel" type="button">Cancel</button><button class="btn primary" id="dvHGo" type="button" style="flex:1">Add &amp; get PIN</button></div></div>`);
    let mode = "old", pickCode = "", others = [];
    const ph10 = v => String(v || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
    $("#dvHNew").querySelectorAll("[data-hmode]").forEach(b => b.onclick = () => { mode = b.dataset.hmode;
      $("#dvHNew").querySelectorAll("[data-hmode]").forEach(q => q.classList.toggle("on", q === b));
      $("#dvHOld").hidden = mode !== "old"; $("#dvHNewBox").hidden = mode !== "new"; if (mode === "new") $("#dvHName").focus(); });
    $("#dvHCancel").onclick = () => $("#dvHNew").remove();
    const drawList = () => { const box = $("#dvHList"); if (!box) return; const q = ($("#dvHQ").value || "").trim().toLowerCase(), qd = q.replace(/\D/g, "");
      const rows = others.filter(o => !q || o.name.toLowerCase().includes(q) || (qd && ph10(o.phone).includes(qd)));
      box.innerHTML = rows.length ? rows.map(o => { const off = o.mine || o.with || !ph10(o.phone);
        const why = o.mine ? "Already helping " + esc(x.name) : o.with ? "Helping " + esc(o.with) : !ph10(o.phone) ? "No phone yet: add one in their Others page" : "📱 " + esc(o.phone);
        return `<label class="hpick-row${off ? " off" : ""}"><input type="radio" name="dvHPick" value="${esc(o.code)}" ${off ? "disabled" : ""} ${pickCode === o.code ? "checked" : ""}><span><b>${esc(o.name)}</b><small>${why}</small></span></label>`; }).join("")
        : `<small style="color:#6b7385">${others.length ? "No Others match." : "No Others yet. Use ＋ New other."}</small>`;
      box.querySelectorAll('input[name="dvHPick"]').forEach(r => r.onchange = () => { pickCode = r.value; }); };
    $("#dvHQ").oninput = drawList;
    const [gj, dj] = await Promise.all([adminApi("guests.list"), adminApi("drivers.list")]);
    if (!$("#dvHList")) return;
    if (!gj || !gj.ok){ $("#dvHList").innerHTML = `<small style="color:var(--danger)">Couldn't load Others: ${esc(apiErr(gj))}</small>`; return; }
    const helping = {}; ((dj && dj.drivers) || []).forEach(d => (d.helpers || []).forEach(h => { const k = ph10(h.phone); if (k) helping[k] = d; if (h.pin) helping["pin:" + h.pin] = d; }));
    others = (gj.guests || []).map(g => { const d = helping[ph10(g.phone)] || helping["pin:" + g.code]; return {code: g.code, name: g.name, phone: g.phone || "", mine: !!d && d.id === x.id, with: d && d.id !== x.id ? d.name : ""}; })
      .sort((a, b) => (a.mine || a.with ? 1 : 0) - (b.mine || b.with ? 1 : 0) || a.name.localeCompare(b.name));
    drawList();
    $("#dvHGo").onclick = async () => {
      const canSubmit = (document.querySelector('[name="dvHPerm"]:checked') || {}).value === "yes", go = $("#dvHGo");
      let name = "", phone = "";
      if (mode === "old"){ const o = others.find(q => q.code === pickCode); if (!o) return toast("Pick someone from Others, or tap ＋ New other.", 3500); name = o.name; phone = o.phone; }
      else { name = $("#dvHName").value.trim().replace(/\s+/g, " "); phone = $("#dvHPhone").value.trim();
        if (!name){ toast("Type their name.", 3000); return $("#dvHName").focus(); }
        if (ph10(phone).length !== 10){ toast("Type their 10-digit phone number.", 3500); return $("#dvHPhone").focus(); }
        const same = others.find(o => ph10(o.phone) === ph10(phone));
        if (same && (same.mine || same.with)) return toast(`That number is ${same.name}, already ${same.mine ? "helping " + x.name : "helping " + same.with}.`, 4500); }
      go.disabled = true; go.textContent = "Adding…";
      if (mode === "new" && !others.some(o => ph10(o.phone) === ph10(phone))){   // make them an Other first (their own PIN, no runs of their own)
        let g = null;
        for (let t = 0; t < 4 && !(g && g.ok); t++){ g = await adminApi("guests.save", {guest: {code: "", pin: suggest(), name, runs: [], stops: {}, runNames: [], keys: {}, expires: 0, phone}}); if (g && !g.ok && g.error !== "pin taken") break; }
        if (!g || !g.ok){ go.disabled = false; go.textContent = "Add & get PIN"; return toast(g && g.error === "no free guest" ? "All 100 PINs for others are in use. End one first." : "Couldn't add them to Others: " + apiErr(g), 4500); }
      }
      const r = await adminApi("helpers.save", {helper: {driverId: x.id, name, phone, canSubmit}});
      if (!r || !r.ok){ go.disabled = false; go.textContent = "Add & get PIN"; return toast(r && /^(not in others|phone|already helper|helper elsewhere)$/.test(r.error) ? helperErr(r) : "Couldn't add: " + apiErr(r), 4500); }
      x.helpers = (x.helpers || []).concat(r.helper); sendHelperPin(r.helper, x.name, () => editAccess(kind, x)); };
  };
  document.querySelectorAll("[data-hsend]").forEach(b => b.onclick = () => { const h = (x.helpers || []).find(q => q.id === b.dataset.hsend); if (h) sendHelperPin(h, x.name, () => editAccess(kind, x)); });
  document.querySelectorAll("[data-hperm]").forEach(c => c.onchange = async () => { const h = (x.helpers || []).find(q => q.id === c.dataset.hperm); if (!h) return; c.disabled = true;
    const r = await adminApi("helpers.permission", {id: h.id, canSubmit: c.checked}); c.disabled = false;
    if (!r || !r.ok){ c.checked = !c.checked; return toast("Couldn't change: " + apiErr(r), 4000); }
    h.canSubmit = c.checked; toast(`${h.name}: ${c.checked ? "can record work" : "view only"}`, 3000); });
  document.querySelectorAll("[data-hdel]").forEach(b => b.onclick = async () => { const h = (x.helpers || []).find(q => q.id === b.dataset.hdel); if (!h) return;
    b.disabled = true; const r = await adminApi("helpers.delete", {id: h.id}); if (!r || !r.ok){ b.disabled = false; return toast("Couldn't remove: " + apiErr(r), 4000); }
    x.helpers = x.helpers.filter(q => q.id !== h.id); toast(h.name + " removed. Their PIN stops working within 2 minutes."); editAccess(kind, x); });
  $("#dvBack").onclick = () => openDrivers();
  $("#dvName").focus();
  let gHelp = null;   // this Other's current helper row + driver (Others screen)
  if (guest) (async () => { const sel0 = $("#gDrv"), dj = await adminApi("drivers.list"); if (!sel0 || !document.body.contains(sel0)) return;
    if (!dj || !dj.ok){ sel0.innerHTML = `<option value="">Couldn't load drivers</option>`; return; }
    const p10 = v => String(v || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""), drv = (dj.drivers || []).slice().sort((a, b) => a.name.localeCompare(b.name));
    if (x) drv.forEach(d => (d.helpers || []).forEach(h => { if ((h.pin && h.pin === x.code) || (p10(x.phone) && p10(h.phone) === p10(x.phone))) gHelp = {id: h.id, driverId: d.id, canSubmit: !!h.canSubmit}; }));
    sel0.innerHTML = `<option value="">Nobody (not a helper)</option>` + drv.map(d => `<option value="${esc(d.id)}" ${gHelp && gHelp.driverId === d.id ? "selected" : ""}>${esc(d.name)}</option>`).join("");
    sel0.disabled = false; })();
  $("#dvSave").onclick = async () => {
    const name = $("#dvName").value.trim().replace(/\s+/g, " ");
    const runs = snowLists().filter(l => sel.has(l.id)).map(l => l.id), stops = {};
    runs.forEach(id => { const st = runStops(getList(id)), cur = sel.get(id); if (cur.size < st.length) stops[id] = st.map(s => s.num).filter(n => cur.has(n)); });
    if (!name) return ($("#dvErr").textContent = guest ? "Type their name." : "Type the employee's name.");
    let pin = "";
    pin = $("#dvPin").value.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!/^\d{4}$/.test(pin) && !(x && pin === (guest ? x.code : x.pin))) return ($("#dvErr").textContent = "PINs are 4 numbers, e.g. 4821.");
    const phone = $("#dvPhone").value.trim();
    const wantDrv = guest && $("#gDrv") && !$("#gDrv").disabled ? $("#gDrv").value : (gHelp ? gHelp.driverId : "");
    if (guest && wantDrv && String(phone).replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "").length !== 10) return ($("#dvErr").textContent = "Add their 10-digit phone number to make them a helper.");
    if (Object.keys(stops).length && SHEET_V < 2){ const chk = await adminApi("drivers.list"); if (chk && chk.ok) SHEET_V = chk.v || 1; }
    if (Object.keys(stops).length && SHEET_V < 2)
      return ($("#dvErr").innerHTML = "Giving single properties needs the updated Google Sheet script (<b>Code.gs</b>). Until then, tick whole runs.");
    const ak = await getAdminKeys(); if (!ak) return;
    const missing = runs.filter(id => !ak.keys[id]);
    if (missing.length) return ($("#dvErr").textContent = `Publish first: ${missing.map(runName).join(", ")} isn't on the site yet.`);
    $("#dvSave").disabled = true; $("#dvSave").textContent = "Saving…";
    const keys = await accessKeys(ak, runs, stops), runNames = accessPlain(runs, stops);
    let j;
    if (guest){
      const v = $("#gEnd").value, now = new Date();
      const expires = v === "keep" ? x.expires : v === "today" ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59).getTime()
        : v === "24h" ? now.getTime() + 864e5 : v === "3d" ? now.getTime() + 3 * 864e5 : v === "7d" ? now.getTime() + 7 * 864e5 : 0;
      j = await adminApi("guests.save", {guest: {code: x ? x.code : "", pin, name, runs, stops, runNames, keys, expires, phone}});
    } else j = await adminApi("drivers.save", {section: "snow", driver: {id: x ? x.id : "", name, pin, runs, stops, runNames, keys, phone}});
    if (!j || !j.ok){ $("#dvSave").disabled = false; $("#dvSave").textContent = "Save"; $("#dvErr").textContent = j && j.error === "no free guest" ? "All 100 PINs for others are in use. End one first." : j && j.error === "pin taken" ? "Someone else already has that PIN. Tap 🎲 New." : j && j.error === "bad pin format" ? "PINs are 4 numbers, e.g. 4821." : apiErr(j); return; }
    if (guest && wantDrv !== (gHelp ? gHelp.driverId : "")){   // moved to another driver, made a helper, or no longer a helper
      if (gHelp){ const rd = await adminApi("helpers.delete", {id: gHelp.id}); if (!rd || !rd.ok) toast("Saved, but couldn't change who they help: " + apiErr(rd), 5000); }
      if (wantDrv){ const rh = await adminApi("helpers.save", {helper: {driverId: wantDrv, name, phone, canSubmit: gHelp ? gHelp.canSubmit : false}});
        if (!rh || !rh.ok) toast("Saved, but couldn't make them a helper: " + (rh && /^(not in others|phone|already helper|helper elsewhere)$/.test(rh.error) ? helperErr(rh) : apiErr(rh)), 5500); }
    }
    if (guest && !x){ toast(`${name} is set up: PIN ${j.code}`, 5000);
      SHARE_CTX = {lists: sharedLists(runs, stops), link: HOSTED, pin: j.code, name, phone}; DV_TAB = "guests"; return openShareDialog(); }
    if (guest && x && j.code && j.code !== x.code) toast(`${name}'s PIN is now ${j.code}. Send it to them; the old one stopped working.`, 6000);
    else toast(`${name} saved. Their phone updates automatically.`, 3000);
    openDrivers();
  };
}
function endGuest(x){
  $("#dlgBody").innerHTML = `<h3>⏹ End ${esc(x.name)}'s access?</h3>
    <p>PIN <b>${esc(x.code)}</b> stops working right away, and that slot gets a brand-new PIN for the next person. Their phone loses access within 2 minutes.</p>
    <p style="font-size:14px;color:#6b7385">Their recorded stops stay in the spreadsheet.</p>
    <footer><button class="btn" id="geNo">Cancel</button><button class="btn danger" id="geYes">End access</button></footer>`;
  $("#geNo").onclick = () => openDrivers("guests");
  $("#geYes").onclick = async () => { $("#geYes").disabled = true; const j = await adminApi("guests.end", {code: x.code});
    if (!j || !j.ok) toast(apiErr(j) || "Couldn't end their access", 4000); else toast(x.name + "'s access ended"); openDrivers("guests"); };
}
const SEC_NAME = {snow: "Snow", disposal: "Disposal", commercial: "Commercial", services: "East-West Services"};
function deleteDriver(x){
  const elsewhere = (x.sections || []).filter(k => k !== "snow");
  if (elsewhere.length){
    $("#dlgBody").innerHTML = `<h3>Remove ${esc(x.name)} from Snow?</h3>
      <p>${esc(x.name)} loses their Snow runs. They stay a driver in <b>${elsewhere.map(k => SEC_NAME[k]).join(" and ")}</b> with the same PIN (<b>${esc(x.pin)}</b>).</p>
      <p style="font-size:14px;color:#6b7385">Their completed stops stay in the spreadsheet.</p>
      <footer><button class="btn" id="ddNo">Cancel</button><button class="btn danger" id="ddYes">Remove from Snow</button></footer>`;
    $("#ddNo").onclick = () => openDrivers();
    $("#ddYes").onclick = async () => { $("#ddYes").disabled = true; const j = await adminApi("drivers.delete", {id: x.id, section: "snow"});
      if (!j || !j.ok){ toast(apiErr(j) || "Couldn't remove", 4000); return openDrivers(); }
      toast(x.name + " removed from Snow"); openDrivers(); };
    return;
  }
  $("#dlgBody").innerHTML = `<h3>🗑 Delete ${esc(x.name)}?</h3>
    <p>${esc(x.name)}'s PIN (<b>${esc(x.pin)}</b>) stops working right away. Their phone loses access the next time the app opens or within 2 minutes.</p>
    <p style="font-size:14px;color:#6b7385">Their completed stops stay in the spreadsheet.</p>
    <footer><button class="btn" id="ddNo">Cancel</button><button class="btn danger" id="ddYes">Yes, delete</button></footer>`;
  $("#ddNo").onclick = () => openDrivers();
  $("#ddYes").onclick = async () => { $("#ddYes").disabled = true; const j = await adminApi("drivers.delete", {id: x.id, section: "snow"});
    if (!j || !j.ok){ toast(apiErr(j) || "Couldn't delete", 4000); return openDrivers(); }
    toast(x.name + " deleted"); openDrivers(); };
}
// After new keys are published, every driver and guest needs their keys refreshed.
async function resaveDrivers(){
  const ak = await getAdminKeys(); if (!ak) return;
  const j = await adminApi("drivers.list"); if (!j || !j.ok) return toast("Couldn't update drivers: " + apiErr(j), 5000);
  for (const x of j.drivers || []) await adminApi("drivers.save", {driver: {...x, runNames: accessPlain(x.runs, x.stops), keys: await accessKeys(ak, x.runs, x.stops)}});
  const g = await adminApi("guests.list");
  if (g && g.ok) for (const x of g.guests || []) await adminApi("guests.save", {guest: {...x, runNames: accessPlain(x.runs, x.stops), keys: await accessKeys(ak, x.runs, x.stops)}});
  toast("Employees updated with the new locks", 3000);
}
// Drivers: pick up changes the office makes (runs added/removed, PIN changed, driver deleted)
let RELOAD_AFTER_NAV = false;
async function refreshAccess(){
  if (!ACCESS || ACCESS.role !== "crew" || !window.__rmApi || ACCESS.offlineCheck) return;
  let j; try { j = await window.__rmApi({action: "login", pin: ACCESS.pin}, 10000); } catch(e){ return; }
  const save = v => { try { v ? localStorage.setItem("routemaps:access", JSON.stringify(v)) : localStorage.removeItem("routemaps:access"); } catch(e){} };
  if (j && !j.ok && (j.error === "bad pin" || j.error === "expired")){ save(null); toast("Your access was changed by the office", 3000); setTimeout(() => location.reload(), 1500); return; }
  if (!j || !j.ok) return;
  const nk = j.keys || {}, ok = ACCESS.keys || {};
  const same = Object.keys(nk).length === Object.keys(ok).length && Object.keys(nk).every(k => JSON.stringify(nk[k]) === JSON.stringify(ok[k]));
  save({role: "crew", name: j.name, keys: nk, logKey: j.logKey || "", pin: ACCESS.pin, runs: j.runs || [], kind: j.kind || "driver", driverName: j.driverName || "", truck: j.truck || "", canSubmit: j.canSubmit !== false, sections: Array.isArray(j.sections) ? j.sections : null, signedAt: ACCESS.signedAt});
  if (IS_HELPER && (j.canSubmit !== false) !== (ACCESS.canSubmit !== false)){ toast(j.canSubmit === false ? "Your driver set you to view only" : "You can now record work", 3000); setTimeout(() => location.reload(), 1500); return; }
  if (!same){ if (NAV.on) RELOAD_AFTER_NAV = true; else runsBar("🔄 The office updated your runs"); }
}
// 🔄 A bar at the bottom when the office changes someone's runs or orders: one tap loads the new ones (no need to close the app)
function runsBar(msg, noAuto){
  if (document.body.classList.contains("navmode")){ RELOAD_AFTER_NAV = true; return; }   // in Drive mode: update when they finish driving
  // automatic too: it updates by itself as soon as they aren't in the middle of something (same rule as new stops)
  if (!noAuto && !window.__rbAuto){ window.__rbAuto = true;
    const busy = () => document.hidden || (document.getElementById("dlg") || {}).open || document.body.classList.contains("navmode")
      || (document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) || Date.now() - (window.__lastTouch || 0) < 5000;
    const go = async () => { if (busy()) return setTimeout(go, 3000);
      try { await Promise.race([refreshAccessSave(), new Promise(r => setTimeout(r, 6000))]); } catch(e){}
      try { localStorage.setItem("routemaps:rtUpd", String(Date.now())); } catch(e){} location.reload(); };
    setTimeout(go, 4000); }
  let b = document.getElementById("runsBar");
  if (!b){ b = document.createElement("div"); b.id = "runsBar"; document.body.appendChild(b); }
  b.innerHTML = `<span>${esc(window.__tr ? window.__tr(msg) : msg)}</span><button type="button" id="runsBarGo">${esc(window.__tr ? window.__tr("Update now") : "Update now")}</button>`;
  b.style.display = "flex";
  $("#runsBarGo").onclick = async () => { const g = $("#runsBarGo"); g.disabled = true; g.textContent = window.__tr ? window.__tr("Updating…") : "Updating…";
    try { await Promise.race([refreshAccessSave(), new Promise(r => setTimeout(r, 6000))]); } catch(e){}
    location.reload(); };
}
// fetch the latest runs for this PIN and keep them on the phone (no reload, no bar): used right before "Update now" reloads
async function refreshAccessSave(){
  if (!ACCESS || ACCESS.role !== "crew" || !window.__rmApi) return;
  const j = await window.__rmApi({action: "login", pin: ACCESS.pin}, 8000); if (!j || !j.ok) return;
  try { const a = JSON.parse(localStorage.getItem("routemaps:access") || "{}");
    localStorage.setItem("routemaps:access", JSON.stringify({...a, name: j.name, keys: j.keys || {}, runs: j.runs || [], truck: j.truck || a.truck || "", sections: Array.isArray(j.sections) ? j.sections : (a.sections || null)})); } catch(e){}
}
setInterval(refreshAccess, 120000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshAccess(); });

// ---------- Settings (admin) ----------
const DSYNC_BOOKMARKLET = `javascript:(()=>{const s=document.createElement('script');s.charset='utf-8';s.src='${HOSTED}dsync.js?'+Date.now();document.body.appendChild(s)})()`;
const CSYNC_BOOKMARKLET = `javascript:(()=>{const s=document.createElement('script');s.charset='utf-8';s.src='${HOSTED}csync.js?'+Date.now();document.body.appendChild(s)})()`;
const SYNC_BOOKMARKLET = `javascript:(()=>{const s=document.createElement('script');s.charset='utf-8';s.src='${HOSTED}sync.js?'+Date.now();document.body.appendChild(s)})()`;
function openSettings(){
  const c = S.config || {};
  $("#dlgBody").innerHTML = `<h3>🔖 Sync Bookmarks</h3>
    <label style="display:block;font-weight:600;margin-top:6px">Completion log link (Google Apps Script)</label>
    <input id="stLog" value="${esc(c.logUrl || "")}" placeholder="https://script.google.com/macros/s/…/exec" style="width:100%;box-sizing:border-box;font-size:15px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;margin-top:4px">
    <p style="font-size:13.5px;color:#6b7385;margin:6px 0 14px">When set, crews signed in on their phones log each ✓ Done stop and photo to your Google Sheet. Publish after changing it.</p>
    <label style="display:block;font-weight:600">Sync from the snow database</label>
    <p style="font-size:14px;margin:4px 0 8px">Drag this button to your bookmarks bar once. Then open the snow database, log in, and click it.</p>
    <a href="${esc(SYNC_BOOKMARKLET)}" class="btn" style="display:inline-flex;cursor:grab" data-bm="1">⟳ Sync salt routes</a>
    <label style="display:block;font-weight:600;margin-top:14px">Sync from dispatch (East-West Disposal)</label>
    <p style="font-size:14px;margin:4px 0 8px">Drag this button to the bookmarks bar on an office computer. Open the dispatch page, log in, click it, and leave that tab open. It sends today's orders every minute.</p>
    <a href="${esc(DSYNC_BOOKMARKLET)}" class="btn" style="display:inline-flex;cursor:grab" data-bm="1">⟳ Sync dispatch</a>
    <label style="display:block;font-weight:600;margin-top:14px">Sync commercial routes (East-West Commercial)</label>
    <p style="font-size:14px;margin:4px 0 8px">Drag this button to the bookmarks bar. Open the commercial database (east-westservices.com/dba/commercial), log in, click it and press Sync now. It sends the M-F and MP M-S routes; tick "Keep checking" to re-send every 30 minutes while that tab is open.</p>
    <a href="${esc(CSYNC_BOOKMARKLET)}" class="btn" style="display:inline-flex;cursor:grab" data-bm="1">⟳ Sync commercial</a>
    <div class="row" style="gap:8px;margin-top:16px;flex-wrap:wrap"><button class="btn" id="stDrivers">👥 Manage drivers</button>
    <button class="btn danger" id="stReset">🔄 Reset everyone's access</button></div>
    <footer><button class="btn" id="stCancel">Cancel</button><button class="btn primary" id="stSave">Save</button></footer>`;
  const d = $("#dlg"); if (!d.open) d.showModal();
  $("#stCancel").onclick = () => d.close();
  $("#dlgBody").querySelectorAll("[data-bm]").forEach(a => a.onclick = ev => { ev.preventDefault(); toast("Drag this button up to your bookmarks bar.", 3000); });
  $("#stReset").onclick = () => resetAccess();
  $("#stDrivers").onclick = () => openDrivers();
  $("#stSave").onclick = () => { const v = $("#stLog").value.trim(); commit(() => { S.config = {...(S.config || {}), logUrl: v}; }, {noFit: true}); d.close(); toast(v ? "Saved. Publish so crews get it." : "Saved."); };
}

// ---------- Completion log ----------
const LOGQ = "routemaps:logq"; let FLUSHING = false, warnedCrew = false;
const logUrl = () => (S.config && S.config.logUrl) || "";
// Drivers are already known by their PIN, so only the truck number is asked (once per phone).
const knownDriver = () => (ACCESS && ACCESS.role === "crew" && ACCESS.name) || "";
const IS_HELPER = !!(ACCESS && ACCESS.role === "crew" && ACCESS.kind === "helper");
const VIEW_ONLY = IS_HELPER && ACCESS.canSubmit === false;   // a helper who can look but not record work
const IS_DRIVER = !!(ACCESS && ACCESS.role === "crew" && (ACCESS.kind || "driver") === "driver");
// 👀 View-only helpers: can see runs, scope and notes, but can't record or send anything (clocking their own shift still works)
function viewOnlyStop(){ if (typeof VIEW_ONLY === "undefined" || !VIEW_ONLY) return false; toast("👀 You're view only. Ask your driver or the office to let you record work.", 3500); return true; }
if (ACCESS && ACCESS.role === "crew" && ACCESS.kind === "guest"){   // "Others" don't bring helpers: menu says just "Truck"
  const relabel = () => document.querySelectorAll('[data-act="truck"], #pxTruck').forEach(b => { if (/helpers/i.test(b.textContent)) b.textContent = "🚚 Truck"; });
  relabel(); setTimeout(relabel, 0); setTimeout(relabel, 1500);
}
let DR_DRAFT = null;   // what was typed/ticked in Truck & helpers while adding or messaging a helper
function askDriver(then){
  const d0 = lsGet("routemaps:driver") || {}, known = knownDriver();
  if (window.__SECTION === "disposal") return askTruckOnly(then, d0, known);   // disposal has no helpers
  if (IS_DRIVER && known && window.__rmApi) return askDriverCrew(then, d0, known);
  const field = "width:100%;box-sizing:border-box;font-size:17px;padding:11px 13px;border:1px solid var(--line);border-radius:10px";
  const noHelpers = !!(ACCESS && ACCESS.role === "crew" && ACCESS.kind === "guest");   // "Others" sign-ins don't bring helpers
  const helpers0 = Array.isArray(d0.helpers) && d0.helpers.length ? d0.helpers : [""];
  const hRow = (v, i) => `<div class="row hrow" style="gap:6px;margin-bottom:8px"><input class="drHelper" value="${esc(v)}" placeholder="Helper's First & Last Name" autocapitalize="words" style="${field};flex:1">${i ? `<button type="button" class="btn drHdel" title="Remove this helper" style="min-width:44px">✕</button>` : ""}</div>`;
  $("#dlgBody").innerHTML = `<h3>🚚 ${known ? (noHelpers ? "Truck" : "Truck & helpers") : "Who's driving?"}</h3>
    <p>${known ? `Hi ${esc(known)}, which truck are you in? It's saved on this phone and added to each completed stop.` : "Saved on this phone and added to each completed stop."}</p>
    <form id="drForm">${known ? "" : `<input id="drName" value="${esc(d0.name || "")}" placeholder="Your name" style="${field};margin-bottom:8px">`}
    <label style="display:block;font-weight:600;margin-bottom:4px">Truck #</label>
    <input id="drTruck" value="${esc(d0.truck || "")}" placeholder="Truck # (e.g. 208)" inputmode="text" style="${field};margin-bottom:12px">
    ${noHelpers ? "" : `<label style="display:block;font-weight:600;margin-bottom:4px">Helper's First &amp; Last Name: <small style="font-weight:400;color:#6b7385">(leave blank if none)</small></label>
    <div id="drHelpers">${helpers0.map(hRow).join("")}</div>
    <button type="button" class="btn" id="drAddH">＋ Add another Helper</button>`}
    <p id="drErr" style="color:var(--danger);min-height:20px;margin:6px 0 0"></p>
    <footer>${then && then.skippable ? `<button class="btn" type="button" id="drSkip">Skip</button>` : ""}<button class="btn primary" type="submit">Save</button></footer></form>`;
  const d = $("#dlg"); if (!d.open) d.showModal(); setTimeout(() => { const a = document.activeElement; if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) a.blur(); }, 0);   // no keyboard until they tap a box
  const sk = $("#drSkip"); if (sk) sk.onclick = () => { d.close(); then(); };
  const wire = () => { const hb = $("#drHelpers"); if (hb) hb.querySelectorAll(".drHdel").forEach(b => b.onclick = () => b.closest(".hrow").remove()); };
  wire();
  if ($("#drAddH")) $("#drAddH").onclick = () => { $("#drHelpers").insertAdjacentHTML("beforeend", hRow("", 1)); wire(); };
  $("#drForm").onsubmit = e => { e.preventDefault();
    const name = known || ($("#drName") ? $("#drName").value.trim() : ""), truck = $("#drTruck").value.trim();
    const helpers = noHelpers ? [] : [...$("#drHelpers").querySelectorAll(".drHelper")].map(x => x.value.trim().replace(/\s+/g, " ")).filter(Boolean);
    if (!name){ $("#drErr").textContent = "Type your name."; return $("#drName").focus(); }
    if (!truck){ $("#drErr").textContent = "Type your truck number."; return $("#drTruck").focus(); }
    lsSet("routemaps:driver", {name, truck, helpers}); d.close();
    if (IS_DRIVER && window.__rmApi) window.__rmApi({action: "crew.truck", pin: ACCESS.pin, truck, helpers}).catch(() => {});
    then && then(); };
}
// East-West Disposal: just the truck # (no helpers in disposal)
function askTruckOnly(then, d0, known){
  const field = "width:100%;box-sizing:border-box;font-size:17px;padding:11px 13px;border:1px solid var(--line);border-radius:10px";
  $("#dlgBody").innerHTML = `<h3>🚚 ${known ? "Truck" : "Who's driving?"}</h3>
    <p>${known ? `Hi ${esc(known)}, which truck are you in? It's saved on this phone and added to each completed stop.` : "Saved on this phone and added to each completed stop."}</p>
    <form id="drForm">${known ? "" : `<input id="drName" value="${esc(d0.name || "")}" placeholder="Your name" style="${field};margin-bottom:8px">`}
    <label style="display:block;font-weight:600;margin-bottom:4px">Truck #</label>
    <input id="drTruck" value="${esc(d0.truck || (ACCESS && ACCESS.truck) || "")}" placeholder="Truck # (e.g. 208)" inputmode="text" style="${field};margin-bottom:6px">
    <p id="drErr" style="color:var(--danger);min-height:20px;margin:6px 0 0"></p>
    <footer>${then && then.skippable ? `<button class="btn" type="button" id="drSkip">Skip</button>` : `<button class="btn" type="button" id="drCancel">Cancel</button>`}<button class="btn primary" type="submit">Save</button></footer></form>`;
  const d = $("#dlg"); if (!d.open) d.showModal(); setTimeout(() => { const a = document.activeElement; if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) a.blur(); }, 0);   // no keyboard until they tap a box
  const sk = $("#drSkip"); if (sk) sk.onclick = () => { d.close(); then(); };
  const cc = $("#drCancel"); if (cc) cc.onclick = () => d.close();
  $("#drForm").onsubmit = e => { e.preventDefault();
    const name = known || ($("#drName") ? $("#drName").value.trim() : ""), truck = $("#drTruck").value.trim();
    if (!name){ $("#drErr").textContent = "Type your name."; return $("#drName").focus(); }
    if (!truck){ $("#drErr").textContent = "Type your truck number."; return $("#drTruck").focus(); }
    lsSet("routemaps:driver", {name, truck, helpers: []}); d.close();
    if (IS_DRIVER && window.__rmApi) window.__rmApi({action: "crew.truck", pin: ACCESS.pin, truck, helpers: []}).catch(() => {});
    then && then(); };
}
// Drivers: truck # plus their helpers in one place. Each helper has their own PIN; tick who's riding today.
async function askDriverCrew(then, d0, known){
  const field = "width:100%;box-sizing:border-box;font-size:17px;padding:11px 13px;border:1px solid var(--line);border-radius:10px";
  const dr = DR_DRAFT || {truck: d0.truck || ACCESS.truck || "", today: Array.isArray(d0.helpers) ? d0.helpers.slice() : []}; DR_DRAFT = null;
  $("#dlgBody").innerHTML = `<h3>🚚 Truck &amp; helpers</h3>
    <p>Hi ${esc(known)}, which truck are you in, and who's riding with you today?</p>
    <form id="drForm"><label style="display:block;font-weight:600;margin-bottom:4px">Truck #</label>
    <input id="drTruck" value="${esc(dr.truck)}" placeholder="Truck # (e.g. 208)" inputmode="text" style="${field};margin-bottom:14px">
    <label style="display:block;font-weight:600">👷 Helpers <small style="font-weight:400;color:#6b7385">(tick who's with you today)</small></label>
    <small style="display:block;color:#6b7385;margin:2px 0 4px">Each helper signs in on their own phone with their own PIN and sees your runs.</small>
    <div id="drAcc"><p>Loading helpers…</p></div>
    <button type="button" class="btn" id="drAddH">＋ Add helper</button>
    <p id="drErr" style="color:var(--danger);min-height:20px;margin:6px 0 0"></p>
    <footer>${then && then.skippable ? `<button class="btn" type="button" id="drSkip">Skip</button>` : `<button class="btn" type="button" id="drCancel">Cancel</button>`}<button class="btn primary" type="submit">Save</button></footer></form>`;
  const d = $("#dlg"); if (!d.open) d.showModal(); setTimeout(() => { const a = document.activeElement; if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) a.blur(); }, 0);   // no keyboard until they tap a box
  const sk = $("#drSkip"); if (sk) sk.onclick = () => { d.close(); then(); };
  const cc = $("#drCancel"); if (cc) cc.onclick = () => d.close();
  const ticked = () => [...$("#dlgBody").querySelectorAll(".drToday:checked")].map(x => x.dataset.name);
  const keep = () => { DR_DRAFT = {truck: $("#drTruck").value.trim(), today: ticked()}; };
  const again = () => askDriver(then);
  $("#drAddH").onclick = () => { keep(); addMyHelper(again, h => DR_DRAFT.today.push(h.name)); };
  $("#drForm").onsubmit = e => { e.preventDefault();
    const truck = $("#drTruck").value.trim(), helpers = ticked();
    if (!truck){ $("#drErr").textContent = "Type your truck number."; return $("#drTruck").focus(); }
    lsSet("routemaps:driver", {name: known, truck, helpers}); d.close();
    window.__rmApi({action: "crew.truck", pin: ACCESS.pin, truck, helpers}).catch(() => {});
    then && then(); };
  let j; try { j = await window.__rmApi({action: "crew.helpers", pin: ACCESS.pin}); } catch(e){}
  const box = $("#drAcc"); if (!box) return;
  const hs = (j && j.ok && j.helpers) || [], names = hs.map(h => h.name);
  const extra = dr.today.filter(n => names.indexOf(n) < 0);   // typed earlier, no PIN of their own
  box.innerHTML = (j && j.ok ? "" : `<p style="color:var(--danger);font-size:14px">Couldn't load your helpers. Check your signal.</p>`)
    + hs.map((h, i) => helperCard(h, i, dr.today.indexOf(h.name) > -1)).join("")
    + extra.map(n => `<label style="display:flex;gap:10px;align-items:center;border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin:8px 0;cursor:pointer"><input type="checkbox" class="drToday" data-name="${esc(n)}" checked style="width:22px;height:22px"><b>👷 ${esc(n)}</b> <small style="color:#6b7385">(no PIN)</small></label>`).join("")
    + (!hs.length && !extra.length && j && j.ok ? `<p style="color:#6b7385">No helpers yet.</p>` : "");
  box.querySelectorAll("[data-mhsend]").forEach(b => b.onclick = () => { keep(); sendHelperPin(hs[+b.dataset.mhsend], known, again); });
  box.querySelectorAll("[data-mhperm]").forEach(c => c.onchange = async () => { const h = hs[+c.dataset.mhperm]; c.disabled = true;
    let r; try { r = await window.__rmApi({action: "crew.setHelper", pin: ACCESS.pin, id: h.id, canSubmit: c.checked}); } catch(e){}
    c.disabled = false; if (!r || !r.ok){ c.checked = !c.checked; return toast("Couldn't change that. Check your signal.", 3500); }
    h.canSubmit = c.checked; toast(`${h.name}: ${c.checked ? "can record work" : "view only"}. Their phone updates within 2 minutes.`, 4000); });
}
// Phone's real GPS position for the log (never the property's own pin).
function gpsNow(){
  if (NAV.pos && Date.now() - (NAV.posT || 0) < 30000) return Promise.resolve(NAV.pos);
  try { const p = LIVEME.pos; if (p && Date.now() - p.t < 30000 && p.acc <= 100) return Promise.resolve(p); } catch(e){}
  return new Promise(res => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(q => res({lat: q.coords.latitude, lng: q.coords.longitude, acc: q.coords.accuracy}), () => res(null), {enableHighAccuracy: true, timeout: 10000, maximumAge: 20000});
  });
}
async function logEvent(event, l, p, num, photo, extra = {}){
  if (event === "done" && !extra.start && l){ const mv = svcGet(l, num);   // the driver's own Start / End Service comes first
    if (mv){ const t1 = mv.e || extra.t || Date.now(); extra = {...extra, start: mv.s, stop: t1, service: svcDur(t1 - mv.s), startPos: mv.pos || null}; svcClear(l, num); arrivalClear(l, num); } }
  if (event === "done" && !extra.start && l){ const ar = arrivalFor(l, num);
    if (ar){ const t1 = extra.t || Date.now(); extra = {...extra, start: ar.t, stop: t1, service: svcDur(t1 - ar.t), startPos: {lat: ar.lat, lng: ar.lng}}; arrivalClear(l, num); } }
  if (!logUrl()) return;
  if (VIEW_ONLY && event !== "signout" && event !== "shiftend" && event !== "shiftstart" && event !== "signin") return;
  if (!CREW_PW){ if (!warnedCrew){ warnedCrew = true; toast("Saved on this phone. Sign in as crew to send it to the office log.", 3500); } return; }
  const dv = lsGet("routemaps:driver") || {};
  if (knownDriver()) dv.name = knownDriver();
  if (isAdminNow() && adminWho()) dv.name = adminWho() + " (Admin)";   // an admin submitting work shows up by name on the dashboard
  if (!dv.name && ACCESS && ACCESS.name) dv.name = ACCESS.name;   // never log a blank driver
  if (IS_HELPER){ dv.name = ACCESS.name + " · with " + ACCESS.driverName; dv.truck = dv.truck || ACCESS.truck || ""; }
  l = l || {name: ""}; p = p || {name: ""};
  const t = extra.t || Date.now(), eid = uid() + uid();
  try { fbEv(eid, event, l, p, num, dv, t, extra); } catch(err){}   // dashboards see it now; the Sheet row follows in a few seconds
  const offShift = ACCESS && ACCESS.role === "crew" && !lsGet(SHIFT) && event !== "shiftstart" && event !== "shiftend";
  const g = extra.noGps || offShift ? null : (extra.pos || await gpsNow());
  const dist = g && hasLoc(p) ? Math.round(hav([g.lat, g.lng], [p.lat, p.lng])) : "";
  const e = {id: eid, t, event, run: l.name, stop: num, name: p.name, address: p.address || "", driver: dv.name, truck: dv.truck || "", helpers: (dv.helpers || []).join(", "),
    lat: g ? +g.lat.toFixed(6) : "", lng: g ? +g.lng.toFixed(6) : "", acc: g && g.acc ? Math.round(g.acc) : "", dist: extra.dist ?? dist,
    onsite: extra.onsite || "", signedIn: (window.__ACCESS && window.__ACCESS.signedAt) || "", photo: photo || "", work: extra.work || "", missed: extra.missed || "", materials: extra.materials || "", comment: extra.comment || "",
    startT: extra.start || "", stopT: extra.stop || "", service: extra.service || ""};
  const si = lsGet("routemaps:signinPos"); if (si){ e.siLat = si.lat; e.siLng = si.lng; e.siT = si.t; }
  if (ACCESS && ACCESS.role === "crew" && ACCESS.pin) e.pin = ACCESS.pin;
  if (isDispLike()) e.section = window.__SECTION;   // goes on the "Disposal <date>" / "Commercial <date>" tab
  if (extra.disp) Object.assign(e, extra.disp);
  if (extra.draft){ e.draft = extra.draft; e.draftT = extra.draftT || ""; }   // Disposal "Save for later": one "In progress" row, replaced on submit
  if (extra.comm) Object.assign(e, extra.comm);                  // commercial: lifts, bags                  // bin size, service, bin #, material, COD
  { const sh = extra.shift || lsGet(SHIFT); if (sh){ e.shT = sh.t; e.shLat = sh.lat; e.shLng = sh.lng; } }   // "Shift start: map"
  if (extra.startPos){ e.stLat = extra.startPos.lat; e.stLng = extra.startPos.lng; }
  if (extra.wparts && extra.wparts.length){ e.wparts = JSON.stringify(extra.wparts); e.wid = extra.wid || ""; }   // work per property, for shared progress
  const q = lsGet(LOGQ) || []; q.push(e);
  try { localStorage.setItem(LOGQ, JSON.stringify(q)); } catch(err){ sendLog(e); return; }
  flushLog();
}
// Instant copy for the office dashboards (Firebase "ev"); the script writes the full row over it moments later
const EV_STATUS = {arrived: "Arrived", departed: "Left site", photo: "Photo", reset: "Progress cleared", signin: "Signed in", signout: "Signed out", start: "Service started", refill: "Salt refill", refillundo: "Refill undone", shiftstart: "Shift started", shiftend: "Shift ended", progress: "In progress"};
function fbEv(id, event, l, p, num, dv, t, x){
  if (!FB.db) return;
  const st = event === "done" ? (!x.missed ? "Completed" : (x.work ? "Partially Done" : "Not Attempted")) : (EV_STATUS[event] || event || "");
  const d = new Date(t), z = n => String(n).padStart(2, "0"), date = d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate());
  const S = v => String(v == null ? "" : v).slice(0, 900);
  FB.db.collection("ev").doc(id).set({src: "phone", entryid: id, at: t, row: 0, date, day: date + " (" + d.toLocaleDateString("en-US", {weekday: "short"}) + ")",
    sec: isDispLike() ? S(window.__SECTION) : "", driver: S(dv.name), status: S(st), run: S(l.name), stop: S(num), property: S(p.name), address: S(p.address),
    helpers: S((dv.helpers || []).join(", ")), truck: S(dv.truck), workdone: S(x.work), notdone: S(x.missed), materials: S(x.materials), comments: S(x.comment),
    donetime: z(d.getMonth() + 1) + "/" + z(d.getDate()) + "/" + d.getFullYear() + " " + z(d.getHours()) + ":" + z(d.getMinutes()) + ":" + z(d.getSeconds())})
    .catch(e => console.warn("[firebase ev]", e && e.code));
}
// Each entry stays queued on the phone until the script answers that it's saved (busy or no signal: try again shortly)
async function sendLog(e){
  let j = null; try { j = await postText(logUrl(), JSON.stringify({...e, key: CREW_PW})); } catch(err){ throw new Error("no reply"); }
  if (j && j.ok) return;
  if (!j || j.error === "busy" || j.error === "bad request") throw new Error((j && j.error) || "no reply");
  // anything else (e.g. view-only helper) can never be saved: drop it instead of blocking the queue
}
async function flushLog(){
  if (FLUSHING || !logUrl() || !CREW_PW || navigator.onLine === false) return;
  let q = lsGet(LOGQ) || []; if (!q.length) return;
  FLUSHING = true;
  let failed = false;
  for (const e of q){ try { await sendLog(e); const rest = (lsGet(LOGQ) || []).filter(x => x.id !== e.id); lsSet(LOGQ, rest); } catch(err){ failed = true; break; } }
  FLUSHING = false;
  if (failed) setTimeout(flushLog, 8000);
  else if ((lsGet(LOGQ) || []).length) setTimeout(flushLog, 200);   // more came in while sending: send those now too   // the office script was busy: try again in a few seconds, not a minute
  const left = (lsGet(LOGQ) || []).length; if (!left && q.length) toast(`Sent ${q.length} update${q.length === 1 ? "" : "s"} to the office log`);
}
window.addEventListener("online", flushLog); setInterval(flushLog, 60000);
function markDone(l, p, i, on, det){
  const num = stopNum(p, i), d = getDone(l);
  if (on === undefined) on = !d.has(num);
  on ? d.add(num) : d.delete(num); setDone(l, d); if (on) stampDone(l, num);
  if (on) logEvent("done", l, p, num, "", det || {});
  return on;
}
// ---------- Work already done on a property this storm (every driver on the run, kept in step every 15 s) ----------
// Each scope item someone recorded as done shows as done for everyone; the rest is the checklist still to do.
// Phones only ask about their own runs, the script only answers for runs that changed, and nothing refreshes in Drive mode.
const WD = {map: {}, raw: {}, srv: {}, have: {}, busy: false, onChange: null};
const wdNorm = t => String(t || "").toLowerCase().replace(/\s+/g, " ").trim();
const wdCut = () => Math.max(Date.now() - stormHours() * 3600e3, lsGet("routemaps:stormReset") || 0);
// Kept per property (run + stop # + property name): two addresses that share a stop number stay separate
const wdK = (run, stop, name) => run + "|" + stop + "|" + wdNorm(name);
// Every "done" and every "reservice" (reset) in time order: a reset puts items back on the list until someone does them again
function wdBuild(){
  const m = {}, cut = wdCut(), ev = [];
  Object.keys(WD.raw).forEach(run => (WD.raw[run] || []).forEach(x => ev.push({run, s: x.s, n: x.n || "", w: x.w, r: x.r, t: x.t})));
  const me = wdMe();
  (lsGet("routemaps:wdLocal") || []).forEach(x => ev.push({run: x.run, s: x.stop, n: x.name || "", w: x.work, r: x.reset, t: x.t, mine: x.by === undefined || x.by === me}));   // this phone's own, straight away
  const mine = {};   // items the signed-in driver did themselves (still counted, i.e. not reserviced since)
  ev.filter(x => x.t >= cut).sort((a, b) => a.t - b.t).forEach(x => {
    const k = wdK(x.run, x.s, x.n), e = m[k] = m[k] || {}, o = mine[k] = mine[k] || {};
    if (x.r){ const del = i => { delete e[i]; delete o[i]; }; if (x.r === "*") Object.keys(e).forEach(del); else String(x.r).split(";").map(wdNorm).filter(Boolean).forEach(del); }
    else String(x.w || "").split(";").map(y => y.trim()).filter(Boolean).forEach(it => { const i = wdNorm(it); e[i] = 1; if (x.mine) o[i] = 1; });
  });
  Object.keys(m).forEach(k => { if (!Object.keys(m[k]).length) delete m[k]; });
  Object.keys(mine).forEach(k => { if (!Object.keys(mine[k]).length) delete mine[k]; });
  WD.mineNext = mine;
  return m;
}
function wdApply(){
  const m = wdBuild(); if (JSON.stringify(m) === JSON.stringify(WD.map) && JSON.stringify(WD.mineNext) === JSON.stringify(WD.mine)) return;
  WD.map = m; WD.mine = WD.mineNext || {}; renderSide();
  if (WD.onChange) try { WD.onChange(); } catch(e){}
}
async function wdPoll(){
  if (isDispLike() || WD.busy || document.hidden || (typeof NAV !== "undefined" && NAV.on)) return;
  if (FB.on && Date.now() - (WD.lastPoll || 0) < 60000) return;   // Firebase is live: the script is only a once-a-minute backup
  WD.lastPoll = Date.now();
  if (!S.lists.length || !logUrl() || !(CREW_PW || (ACCESS && ACCESS.pin))) return;   // no runs on this phone: nothing to check
  WD.busy = true;
  try {
    let j = null; try { j = await apiCall({action: "work.get", key: CREW_PW || undefined, pin: ACCESS && ACCESS.pin || undefined, runs: S.lists.map(l => l.name), have: WD.have}, 10000); } catch(e){}
    if (!j || !j.ok) return;
    Object.keys(j.runs || {}).forEach(r => { WD.srv[r] = j.runs[r]; WD.have[r] = (j.t || {})[r] || Date.now(); });
    wdMerge();
  } finally { WD.busy = false; }
}
// Quick share of finished items (no photo, no log row): retried a few times so it reaches the office even on weak signal
async function wdSend(l, num, parts, wid, tries = 0, t0 = Date.now()){
  if (viewOnlyStop()) return;
  if (!parts.length || !logUrl()) return;
  if (!tries) fbWork(l.name, num, parts, wid, t0);
  let j = null; try { j = await apiCall({action: "work.add", key: CREW_PW || undefined, pin: ACCESS && ACCESS.pin || undefined, run: l.name, stop: String(num), parts, wid, t: t0}, 12000); } catch(e){}
  if ((!j || !j.ok) && tries < 4) setTimeout(() => wdSend(l, num, parts, wid, tries + 1, t0), 4000 * (tries + 1));
}
// Reservice: put done items back on the list (for this phone now, for everyone through the office)
function wdReset(l, num, parts){
  if (!parts.length) return; const wid = uid() + uid(), t = Date.now();
  const a = (lsGet("routemaps:wdLocal") || []).filter(r => Date.now() - r.t < 48 * 3600e3);
  parts.forEach(x => a.push({run: l.name, stop: String(num), name: x.n, reset: x.r, t})); lsSet("routemaps:wdLocal", a);
  wdSend(l, num, parts, wid, 0, t); wdApply();
  if (!l.places.filter((q, k) => String(stopNum(q, k)) === String(num)).some(q => Object.keys(wdState(l, num, q.name)).length)){   // nothing left done: not done any more
    const d = getDone(l); if (d.has(String(num)) || d.has(num)){ d.delete(String(num)); d.delete(num); setDone(l, d); renderSide(); } }
}
// "Would you like to reservice this property?": pick what needs doing again (the tapped item, or everything done)
function reservicePrompt(l, num, places, pre, after, finish, left, reopen){
  const rows = []; places.forEach(q => { const st = wdState(l, num, q.name); scopeItems([q]).forEach(t => { if (st[wdNorm(t)]) rows.push({q, t}); }); });
  if (!rows.length){ if (finish) return finish(); return toast("Nothing has been done here yet"); }
  const host = $("#dlg").open ? $("#dlg") : document.body;
  const old = document.getElementById("resAsk"); if (old) old.remove();
  const ov = mkOverlay("resAsk");
  ov.style.cssText = OV_BASE + "display:flex;align-items:center;justify-content:center;padding:16px";
  const multi = places.length > 1;
  ov.innerHTML = `<form class="resbox" style="background:#fff;color:#1f2430;border-radius:18px;padding:16px;width:min(440px,100%);box-shadow:0 8px 30px rgba(0,0,0,.3)">
      <b style="font-size:18px">↻ Would you like to reservice this property?</b>
      <div style="color:#6b7385;margin:4px 0 10px">Tick what you're servicing again. You can submit it again; nothing is reset and the work already done stays done.</div>
      <div style="display:flex;justify-content:flex-end"><a href="#" id="resAll">Select all</a></div>
      <div style="max-height:40vh;overflow:auto">${rows.map((r, i) => `<label style="display:flex;gap:10px;align-items:center;padding:8px 2px;border-bottom:1px solid #f0f2f5">
        <input type="checkbox" value="${i}" style="width:22px;height:22px;flex:none"><span>${esc(r.t)}${multi ? ` <small style="color:#6b7385">· ${esc(r.q.name)}</small>` : ""}</span></label>`).join("")}</div>
      ${finish ? `<button type="button" class="btn" id="resFinish" style="width:100%;margin-top:12px;justify-content:center;border-color:#188038;color:#188038">▶ Submit the rest (${left} not done yet)</button>` : ""}
      <div style="display:flex;gap:10px;margin-top:12px"><button type="button" class="btn" style="flex:1">Cancel</button><button type="submit" class="btn primary" style="flex:1">↻ Reservice</button></div></form>`;
  showOv(ov);
  const bs = () => [...ov.querySelectorAll("input[type=checkbox]")];
  ov.querySelector("#resAll").onclick = e => { e.preventDefault(); const on = bs().some(b => !b.checked); bs().forEach(b => b.checked = on); };
  ov.querySelector("button[type=button]:not(#resFinish)").onclick = () => ov.remove();
  { const fb = ov.querySelector("#resFinish"); if (fb) fb.onclick = () => { ov.remove(); finish(); }; }
  ov.onclick = e => { if (e.target === ov) ov.remove(); };
  ov.querySelector("form").onsubmit = e => { e.preventDefault();
    const picked = bs().filter(b => b.checked).map(b => rows[+b.value]); if (!picked.length) return ov.remove();
    ov.remove(); if (reopen) reopen(picked.map(r => r.t)); if (after) after();   // no reset: the picked items open up for one more submit
  };
}
// Snow: every scope item at the stop is done (a stop with no listed items: marked done on this phone)
// Snow: the signed-in driver has personally done at least one scope item here (still counted) → their yellow "↻ Re-Service" button.
// Work by other drivers alone leaves it green "▶ See Scope".
function stopAnyDone(l, num){
  if (!l || !l.places) return false;
  const places = l.places.filter((q, k) => String(stopNum(q, k)) === String(num)); let items = 0;
  for (const q of places){ const it = scopeItems([q]); items += it.length; const o = (WD.mine || {})[wdK(l.name, num, q.name)] || {}; if (it.some(t => o[wdNorm(t)])) return true; }
  return !items && (getDone(l).has(num) || getDone(l).has(String(num)));
}
function stopAllDone(l, num){
  if (!l || !l.places) return false;
  const places = l.places.filter((q, k) => String(stopNum(q, k)) === String(num)); let any = false;
  for (const q of places){ const items = scopeItems([q]); if (!items.length) continue; any = true;
    const st = wdState(l, num, q.name); if (items.some(t => !st[wdNorm(t)])) return false; }
  return any ? true : getDone(l).has(num) || getDone(l).has(String(num));
}
// "↻ Re-Service" button (yellow): the only way to reopen finished snow work
document.addEventListener("click", ev => {
  const a = ev.target.closest && ev.target.closest("[data-resv]"); if (!a) return;
  ev.preventDefault(); ev.stopPropagation();
  const l = S.lists.find(x => x.name === a.dataset.resv); if (!l) return;
  const num = a.dataset.resvnum, places = l.places.filter((q, k) => String(stopNum(q, k)) === String(num));
  const i = l.places.findIndex((q, k) => String(stopNum(q, k)) === String(num)), p = l.places[i];
  const save = det => { markDone(l, p, i, true, det); renderSide(); };
  if (!places.some(q => scopeItems([q]).length)) return doneForm(l, places, num, save, {resv: true});   // nothing listed to pick: just submit again
  const left = places.reduce((n, q) => { const st = wdState(l, num, q.name); return n + scopeItems([q]).filter(t => !st[wdNorm(t)]).length; }, 0);
  const finish = left ? () => doneForm(l, places, num, save) : null;
  reservicePrompt(l, num, places, null, null, finish, left, items => doneForm(l, places, num, save, {allow: items}));
}, true);
document.addEventListener("click", ev => {
  const a = ev.target.closest && ev.target.closest("[data-wdres]"); if (!a) return;
  ev.preventDefault(); ev.stopPropagation();
  const l = S.lists.find(x => x.name === a.dataset.wdrun) || (findPlace(a.dataset.wdres) || {}).list; if (!l) return;
  const num = a.dataset.wdnum, places = l.places.filter((q, k) => String(stopNum(q, k)) === String(num));
  const one = places.filter(q => q.id === a.dataset.wdres);
  reservicePrompt(l, num, one.length ? one : places, null);
}, true);
// Who's signed in on this phone (PIN, else driver name), so "my work" stays personal if phones are shared
function wdMe(){ if (isAdminNow()) return "admin:" + (adminWho() || "Admin"); return String((ACCESS && ACCESS.pin) || (typeof knownDriver === "function" && knownDriver()) || (lsGet("routemaps:driver") || {}).name || ""); }
function wdLocalAdd(l, num, parts){
  if (!parts || !parts.length) return; const a = (lsGet("routemaps:wdLocal") || []).filter(r => Date.now() - r.t < 48 * 3600e3);
  parts.forEach(x => a.push({run: l.name, stop: String(num), name: x.n, work: x.w, t: Date.now(), by: wdMe()})); lsSet("routemaps:wdLocal", a); wdApply();
}
const wdState = (l, num, name) => WD.map[wdK(l.name, num, name)] || {};
// Under the salt box count: the scope as a checklist (done items ticked, the rest still to do)
function wdHtml(l, num, p){
  if (isDispLike() || !p) return "";
  const items = scopeItems([p]); if (!items.length) return "";
  const st = wdState(l, num, p.name), left = items.filter(t => !st[wdNorm(t)]).length;
  if (left === items.length) return "";   // nothing done yet: no checklist
  // only what's still left, to keep the card short
  return `<div class="wchk"><div class="wchk-h">${left ? `⏳ Not done yet (${left} of ${items.length})` : "✓ All work done"}</div>`
    + items.filter(t => !st[wdNorm(t)]).map(t => `<div class="wci">☐ ${esc(t)}</div>`).join("") + `</div>`;
}
setTimeout(wdPoll, 1500);
setInterval(wdPoll, 5000);   // light check (only runs that changed come back), so it can run often
// ---------- Firebase: shared work progress live (about 1 s instead of 5–10 s) ----------
// The phone signs in to Firebase anonymously; the Apps Script lets that sign-in in after checking the PIN / crew key.
// Each finished or reserviced item is one document in "wk" (the script writes a copy of everything too, so phones on older
// versions still show up). If Firebase can't be reached, the app keeps using the Apps Script check as before.
const FB_CFG = {apiKey: "AIzaSyDzJHbiQyvahzYu2fEeD0HgSV6iq_C5OJ0", authDomain: "east-west-app.firebaseapp.com", projectId: "east-west-app",
  storageBucket: "east-west-app.firebasestorage.app", messagingSenderId: "478488124473", appId: "1:478488124473:web:1e656b6c90515b5e6141e8"};
const FB = {on: false, busy: false, tried: 0, db: null, unsub: null, ev: {}, cut: 0, pending: false};
// Same document id as the Apps Script copy (wkId_), so both writes of one item land together
function wkId(wid, name){
  const s = wdNorm(name); let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return (String(wid || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) || uid() + uid()) + "_" + h.toString(36);
}
function fbLoad(){
  if (window.firebase && window.firebase.firestore) return Promise.resolve();
  if (FB.loading) return FB.loading;
  return FB.loading = new Promise((ok, no) => { const sc = document.createElement("script"); sc.src = "firebase.js?v=13.5.1"; sc.onload = ok; sc.onerror = () => { FB.loading = null; no(new Error("load")); }; document.head.appendChild(sc); });
}
async function fbStart(){
  if (FB.on || FB.lite || FB.busy || (isDispLike() && !FB.want) || !logUrl() || !(CREW_PW || (ACCESS && ACCESS.pin) || isAdminNow())) return;
  if (Date.now() - FB.tried < 60000) return;
  FB.tried = Date.now(); FB.busy = true;
  try {
    await fbLoad();
    const fb = window.firebase; if (!fb.apps.length) fb.initializeApp(FB_CFG);
    const auth = fb.auth();
    await new Promise(r => { const off = auth.onAuthStateChanged(() => { off(); r(); }); });   // wait for a saved sign-in
    const u = auth.currentUser || (await auth.signInAnonymously()).user;
    const jk = "routemaps:fbJoin", j0 = lsGet(jk) || {}, role = isAdminNow() ? "a" : "c", vo = typeof VIEW_ONLY !== "undefined" && !!VIEW_ONLY;
    // a new pass when it's running out, or when this phone switched between admin / crew or between view-only / record work
    if (j0.uid !== u.uid || !(j0.exp > Date.now() + 6 * 3600e3) || j0.r !== role || !!j0.vo !== vo){
      const r = await apiCall({action: "fb.join", uid: u.uid, key: CREW_PW || undefined, pin: ACCESS && ACCESS.pin || undefined,
        admin: isAdminNow() ? window.__ADMIN_PW || undefined : undefined, name: wdMe()}, 15000);
      if (!r || !r.ok) throw new Error((r && r.error) || "join");
      lsSet(jk, {uid: u.uid, exp: r.exp, r: role, vo});
    }
    FB.db = fb.firestore(); if (isDispLike()) FB.lite = true; else fbListen();   // disposal / commercial: Firebase only for 🔧 Equipment
  } catch(e){ console.warn("[firebase]", e && (e.code || e.message || e)); }
  finally { FB.busy = false; }
}
function fbListen(){
  if (FB.unsub) try { FB.unsub(); } catch(e){}
  FB.cut = wdCut(); FB.ev = {};
  FB.unsub = FB.db.collection("wk").where("t", ">=", FB.cut).onSnapshot(snap => {
    snap.docChanges().forEach(c => { if (c.type === "removed") delete FB.ev[c.doc.id]; else FB.ev[c.doc.id] = c.doc.data(); });
    FB.on = true; wdMerge(); if (!TM.beat) tmPush();
  }, err => {
    console.warn("[firebase]", err && err.code);
    FB.on = false; FB.unsub = null;
    if (err && err.code === "permission-denied") lsSet("routemaps:fbJoin", null);   // pass ran out: get a new one on the next try
  });
}
// Server copy + Firebase copy → WD.raw (one entry per item, whichever arrived first)
function wdMerge(){
  if (typeof NAV !== "undefined" && NAV.on){ FB.pending = true; return; }   // nothing redraws while driving
  FB.pending = false;
  const raw = {}, seen = new Set(), key = (run, x) => run + "|" + (x.id || "") + "|" + x.s + "|" + wdNorm(x.n) + "|" + (x.r ? "r" : "w") + (x.id ? "" : "|" + x.t);
  Object.keys(WD.srv).forEach(run => (WD.srv[run] || []).forEach(x => { const k = key(run, x); if (seen.has(k)) return; seen.add(k); (raw[run] = raw[run] || []).push(x); }));
  Object.values(FB.ev).forEach(x => { if (!x || !x.run) return; const k = key(x.run, x); if (seen.has(k)) return; seen.add(k);
    (raw[x.run] = raw[x.run] || []).push({s: x.s, n: x.n || "", w: x.w, r: x.r, t: +x.t || 0, id: x.id || ""}); });
  WD.raw = raw; wdApply();
}
// Write finished / reserviced items straight to Firebase (everyone sees them in about a second)
function fbWork(run, num, parts, wid, t){
  if (!FB.on || !FB.db) return;
  parts.forEach(x => { if (!x || !(x.w || x.r)) return;
    const d = {run, s: String(num), n: String(x.n || "").slice(0, 120), t, id: String(wid || "")};
    if (x.r) d.r = String(x.r).slice(0, 500); else d.w = String(x.w).slice(0, 500);
    FB.db.collection("wk").doc(wkId(wid, x.n)).set(d).catch(e => console.warn("[firebase]", e && e.code)); });
}
setTimeout(fbStart, 2500);
addEventListener("hashchange", () => { if (/^#live/.test(location.hash) && typeof isAdminNow === "function" && isAdminNow()){ const p = document.getElementById("dashPane"); if (p) p.style.display = "none"; PG.armed = Date.now(); openLiveDash(0); } });
if (/^#live/.test(location.hash)) { const tryLive = (n) => { if (typeof isAdminNow === "function" && isAdminNow() && typeof openLiveDash === "function"){ fbStart();
    const d = document.getElementById("dlg"), wasOpen = d && d.open; if (wasOpen) d.close(); const p = document.getElementById("dashPane"); if (p) p.style.display = "none";
    setTimeout(() => { PG.armed = Date.now(); openLiveDash(0); }, wasOpen ? 60 : 0); } else if (n < 40) setTimeout(() => tryLive(n + 1), 500); }; setTimeout(() => tryLive(0), 800); }
setInterval(() => { fbStart(); if (FB.pending) wdMerge(); if (FB.on && FB.db && wdCut() > FB.cut + 1800e3) fbListen(); }, 5000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) wdPoll(); });
// ---------- Completion form: scope of work, materials, comments ----------
const SALT_UNITS = ["LBS", "Buckets", "Buckets (Kubota)"];   // Bulk Salt Used asks which unit
const MATERIALS = ["Bulk Salt Used", "Salt Bags Used", "Ice Melt Bags Used", "Salt Box Empty/Needs Re-fill", "Re-filled Salt Box"];
// "#4 - Driveway; Parking; Walkways Notes: Salt Required" -> ["Driveway", "Parking", "Walkways"]
function scopeItems(places){
  for (const p of places){
    let t = noteOf(p); if (!t) continue;
    const named = /^#\s*\d+\s+(?!Start\b|End\b)[A-Za-z].*?\s+-\s+.*?\.\s+(.*)$/i.exec(t);   // "#1 Exhibition - OTG, Go Station. Plow; Salt"
    if (named) t = named[1];
    t = t.replace(/^#\s*\d+\s*(Start|End)?\s*(\([^)]*\))?\s*(\(incl\.[^)]*\))?\s*/i, "");
    t = t.replace(/^-\s*/, "").replace(/^\(incl\.[^)]*\)\s*/i, "");
    t = t.split(/\s+Notes?:/i)[0];
    // Experimental (2026-12-07 b): every part is its own line — split on ";" "," and "+" (not inside brackets). Old version split on ";" only.
    const items = t.split(/\s*(?:;|\+|,(?![^()]*\)))\s*/).map(x => x.trim().replace(/^[-•.\s]+|[.\s]+$/g, "")).filter(x => x && x.length > 1 && !/^empty$/i.test(x));
    if (items.length) return items;
  }
  return [];
}
// ---------- Service timer: Start / Stop per property (each Start→Stop is one service run in the log) ----------
const TIMERS = "routemaps:timers", tKey = (l, num) => l.id + "|" + num;
// Disposal has no per-stop service timer: ▶ Submit Work opens the checklist straight away (the shift timer stays)
const noSvcTimer = () => true;   // no on-screen service timer: time on site comes from the phone's GPS (see arrivals below)
// ---------- Arrivals: when the phone first comes within 60 m of a stop, remember the time; Submit Work uses it as "Service start" ----------
const ARR_KEY = "routemaps:arrive", ARR_IN = 60, ARR_OUT = 150;
function noteNear(pos){
  if (!pos || !(pos.acc < 100) || !S || !S.lists) return;
  const here = [pos.lat, pos.lng], now = Date.now(), A = lsGet(ARR_KEY) || {};
  let changed = false;
  S.lists.forEach(l => (l.places || []).forEach((p, i) => { if (!hasLoc(p)) return;
    const k = tKey(l, stopNum(p, i)), d = hav(here, [p.lat, p.lng]), a = A[k];
    if (d <= ARR_IN){ if (!a || now - a.last > 30 * 60000){ A[k] = {t: now, last: now, lat: +pos.lat.toFixed(6), lng: +pos.lng.toFixed(6)}; changed = true; } else if (now - a.last > 60000){ a.last = now; changed = true; } }
    else if (a && d > ARR_OUT && now - a.last > 3 * 60000){ delete A[k]; changed = true; } }));
  Object.keys(A).forEach(k => { if (now - A[k].last > 6 * 3600000){ delete A[k]; changed = true; } });
  if (changed) lsSet(ARR_KEY, A);
}
// ---------- Start / End Service (orange button under See Scope): both ask first; the times go with the submitted work ----------
const SVC_KEY = "routemaps:svcman";
const svcGet = (l, num) => { const v = (lsGet(SVC_KEY) || {})[tKey(l, num)]; return v && Date.now() - v.s < 12 * 3600000 ? v : null; };
function svcSet(l, num, v){ const A = lsGet(SVC_KEY) || {}; if (v) A[tKey(l, num)] = v; else delete A[tKey(l, num)]; lsSet(SVC_KEY, A); }
const svcClear = (l, num) => svcSet(l, num, null);
function svcBtnHtml(l, num, pid){
  const v = svcGet(l, num);
  if (!v) return `<button class="svcbtn" data-svc="${pid}" title="Start service"><i>⏱️</i>Start<br>Service</button>`;
  if (!v.e) return `<button class="svcbtn on" data-svc="${pid}" title="End service"><i>■</i>End<br>Service<small>from ${fmtClockT(v.s)}</small></button>`;
  return `<button class="svcbtn" data-svc="${pid}" title="Service ended"><i>✓</i>Service<br>ended<small>${fmtClockT(v.s)}–${fmtClockT(v.e)}</small></button>`;
}
function svcTap(l, num, p, after){
  if (viewOnlyStop()) return;
  const v = svcGet(l, num), name = (p && p.name) || "this property";
  if (!v || v.e){
    askYes(v ? "Start service again?" : "Start service?", (v ? "This replaces the earlier start and end times at " : "Start the service time at ") + name + "?", "⏱️ Start Service", () => {
      const nv = {s: Date.now()}; svcSet(l, num, nv); after && after(); toast("Service started at " + fmtClockT(nv.s));
      gpsNow().then(g => { if (!g) return; const cur = svcGet(l, num); if (cur && cur.s === nv.s){ cur.pos = {lat: +g.lat.toFixed(6), lng: +g.lng.toFixed(6)}; svcSet(l, num, cur); } });
    });
  } else {
    askYes("End service?", "End the service at " + name + "? Started " + fmtClockT(v.s) + ".", "■ End Service", () => {
      v.e = Date.now(); svcSet(l, num, v); after && after(); toast("Service ended · " + svcDur(v.e - v.s));
    });
  }
}
// Big yes / no box (easier to hit with gloves than the phone's own confirm)
// More → Clear ✓ Done marks…: pick which properties, then confirm
function clearDonePicker(l){
  const done = getDone(l), rows = l.places.map((p, i) => ({p, num: String(stopNum(p, i))})).filter(r => done.has(r.num));
  if (!rows.length){ toast("No ✓ Done marks to clear in this run."); return; }
  const old = document.getElementById("cdPick"); if (old) old.remove();
  const ov = mkOverlay("cdPick");
  ov.style.cssText = OV_BASE + "display:flex;align-items:center;justify-content:center;padding:16px";
  ov.innerHTML = `<div class="cd-box"><b class="cd-t">Clear ✓ Done marks</b><p class="cd-s">Choose the properties to clear in ${esc(l.name)}.</p>
      <label class="cd-all"><input type="checkbox" id="cdAll"> Select all (${rows.length})</label>
      <div class="cd-list">${rows.map(r => `<label class="cd-row"><input type="checkbox" value="${esc(r.num)}"><span><b>${esc(r.num)}.</b> ${esc(r.p.name || r.p.address || "Stop")}</span></label>`).join("")}</div>
      <div class="cd-btns"><button type="button" class="btn" data-n>Cancel</button><button type="button" class="btn cd-go" data-y disabled>Clear</button></div></div>`;
  showOv(ov);
  const boxes = [...ov.querySelectorAll(".cd-list input")], all = ov.querySelector("#cdAll"), go = ov.querySelector("[data-y]");
  const upd = () => { const n = boxes.filter(b => b.checked).length; go.disabled = !n; go.textContent = n ? `Clear (${n})` : "Clear"; all.checked = n === boxes.length; all.indeterminate = n > 0 && n < boxes.length; };
  boxes.forEach(b => b.onchange = upd); all.onchange = () => { boxes.forEach(b => b.checked = all.checked); upd(); };
  ov.querySelector("[data-n]").onclick = () => ov.remove();
  ov.onclick = e => { if (e.target === ov) ov.remove(); };
  go.onclick = () => { const pick = boxes.filter(b => b.checked).map(b => b.value); if (!pick.length) return; ov.remove();
    askYes("Clear ✓ Done?", `Remove the ✓ Done mark from ${pick.length} ${pick.length === 1 ? "property" : "properties"} in ${l.name}? This can't be undone.`, "Yes, clear", () => {
      const keep = getDone(l); pick.forEach(k => keep.delete(k)); setDone(l, keep); renderSide(); renderMap();
      toast(`✓ Done cleared on ${pick.length} ${pick.length === 1 ? "property" : "properties"}`); }); };
}
function askYes(title, msg, yes, onYes){
  const host = $("#dlg").open ? $("#dlg") : document.body;
  const old = document.getElementById("yesAsk"); if (old) old.remove();
  const ov = mkOverlay("yesAsk");
  ov.style.cssText = OV_BASE + "display:flex;align-items:center;justify-content:center;padding:16px";
  ov.innerHTML = `<div style="background:#fff;border-radius:18px;padding:18px;width:min(420px,100%);box-shadow:0 8px 30px rgba(0,0,0,.3)">
      <b style="font-size:20px">${esc(title)}</b><p style="margin:8px 0 14px;font-size:16px;color:#3c4352">${esc(msg)}</p>
      <div style="display:flex;gap:10px"><button type="button" class="btn" data-n style="flex:1;min-height:52px;font-size:17px">Cancel</button>
      <button type="button" class="btn" data-y style="flex:1;min-height:52px;font-size:17px;background:#e8710a;border-color:#e8710a;color:#fff;font-weight:700">${esc(yes)}</button></div></div>`;
  showOv(ov);
  ov.querySelector("[data-n]").onclick = () => ov.remove();
  ov.querySelector("[data-y]").onclick = () => { ov.remove(); onYes(); };
  ov.onclick = e => { if (e.target === ov) ov.remove(); };
}
function arrivalFor(l, num){ const a = (lsGet(ARR_KEY) || {})[tKey(l, num)]; return a && Date.now() - a.t < 4 * 3600000 ? a : null; }
function arrivalClear(l, num){ const A = lsGet(ARR_KEY) || {}; delete A[tKey(l, num)]; lsSet(ARR_KEY, A); }
const timerGet = (l, num) => noSvcTimer() ? 0 : ((lsGet(TIMERS) || {})[tKey(l, num)] || 0);
function timerStart(l, num){ if (noSvcTimer()) return; const t = lsGet(TIMERS) || {}, k = tKey(l, num); t[k] = Date.now(); lsSet(TIMERS, t);
  gpsNow().then(g => { if (!g) return; const tp = lsGet("routemaps:timerPos") || {}; tp[k] = {lat: +g.lat.toFixed(6), lng: +g.lng.toFixed(6)}; lsSet("routemaps:timerPos", tp); });   // "Service start: map"
}
function timerClear(l, num){ const t = lsGet(TIMERS) || {}; delete t[tKey(l, num)]; lsSet(TIMERS, t); }
const svcDur = ms => { const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + " h " : "") + (h || m ? m + " min " : "") + x + " sec"; };
const fmtClock = ms => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); };
function timerBtnHtml(l, num, attrs){
  const t0 = timerGet(l, num);
  if (!t0 && !isDispLike() && stopAnyDone(l, num)) return `<button ${attrs.replace(/class="([^"]*)"/, 'class="$1 resv"').replace(/data-ptimer="[^"]*"/, "")} data-resv="${esc(l.name)}" data-resvnum="${esc(num)}">↻ Re-Service</button>`;
  return t0 ? `<button ${attrs.replace(/class="([^"]*)"/, 'class="$1 run"')}>■ Stop &amp; record · <span data-tclock="${t0}">${fmtClock(Date.now() - t0)}</span></button>`
            : `<button ${attrs}>${isDispLike() ? "▶ Submit Work" : "▶ See Scope"}</button>`;
}
setInterval(() => document.querySelectorAll("[data-tclock]").forEach(e => e.textContent = fmtClock(Date.now() - +e.dataset.tclock)), 1000);
const fmtClockT = t => new Date(t).toLocaleTimeString([], {hour: "numeric", minute: "2-digit"});
// ---------- East-West Disposal: Submit Work checklist (bin size, service, material, COD, bin #, photos/comments) ----------
const D_SIZES = ["4", "6", "8", "10", "14", "20", "25", "40", "50"];
const D_SERVICES = ["Placement", "Pick-Up", "Exchange", "Dump & Return", "Weight & Load"];
const D_MATERIALS = ["Dirt", "Brick", "Concrete", "Bulk", "Mixed", "Metal/Scrap"];
const D_COMPANIES = ["East-West", "Black River"];
const D_MIXED = ["Waste", "Inert"];   // Mixed asks which one
// ---------- W&L (Weight & Load) timer: a button under 📷 on each disposal stop; tap to start, tap to pause, time adds up ----------
const WLK = "routemaps:wl";
const wlGet = (l, num) => (lsGet(WLK) || {})[tKey(l, num)] || null;
const wlMs = w => !w ? 0 : (w.acc || 0) + (w.run ? Date.now() - w.run : 0);
function wlToggle(l, num){ const all = lsGet(WLK) || {}, k = tKey(l, num), w = all[k] || {acc: 0, run: 0};
  if (w.run){ w.acc = (w.acc || 0) + Date.now() - w.run; w.run = 0; } else w.run = Date.now();
  all[k] = w; lsSet(WLK, all); return w; }
function wlTake(l, num){ const all = lsGet(WLK) || {}, k = tKey(l, num), ms = wlMs(all[k]); delete all[k]; lsSet(WLK, all); return ms; }
function wlBtnHtml(l, num, attrs){ const w = wlGet(l, num), ms = wlMs(w);
  return w && w.run ? `<button ${attrs} data-wlrun="1" title="Pause the W&L timer">■ W&amp;L <span data-tclock="${Date.now() - ms}">${fmtClock(ms)}</span></button>`
    : `<button ${attrs} title="${ms ? "Resume" : "Start"} the Weight &amp; Load timer">⏱ W&amp;L${ms ? " " + fmtClock(ms) : ""}</button>`; }
document.addEventListener("click", ev => {
  const b = ev.target.closest && ev.target.closest("[data-wl]"); if (!b) return;
  ev.preventDefault(); ev.stopPropagation(); const f = findPlace(b.dataset.wl); if (!f) return;
  const num = stopNum(f.place, f.index), w = wlToggle(f.list, num);
  document.querySelectorAll(`[data-wl="${f.place.id}"]`).forEach(x => { const a = x.id === "nvWL" ? `type="button" class="btn wlbtn" id="nvWL" data-wl="${f.place.id}"` : `type="button" class="wlbtn" data-wl="${f.place.id}"`; x.outerHTML = wlBtnHtml(f.list, num, a); });
  toast(w.run ? "⏱ W&L timer started" : "⏸ W&L timer paused at " + fmtClock(w.acc));
}, true);
// East-West Commercial Submit Work: 1. number of lifts, 2. number of bags (both required), then photos and comments
function commForm(l, places, num, onSave){
  const p0 = places[0], fld = "width:100%;box-sizing:border-box;font-size:20px;padding:12px;border:1px solid var(--line);border-radius:10px";
  let photos = 0;
  $("#dlgBody").innerHTML = `<style>.dreq{color:var(--danger)}</style>
    <h3>✓ Submit Work · #${esc(num)}</h3><p style="margin-top:0"><b>${esc(p0.name)}</b><br><small style="color:#6b7385">${esc(p0.address || "")}</small></p>
    <form id="cfForm">
      <b>1. Number of lifts <span class="dreq">*</span></b>
      <input id="cfLifts" type="number" inputmode="numeric" min="0" step="1" placeholder="How many lifts?" style="${fld};margin:6px 0 12px">
      <b>2. Number of bags <span class="dreq">*</span></b>
      <input id="cfBags" type="number" inputmode="numeric" min="0" step="1" placeholder="How many bags?" style="${fld};margin:6px 0 12px">
      <b>3. Photos and comments</b> <small style="color:#6b7385">optional</small>
      <div style="display:flex;gap:8px;align-items:center;margin:6px 0"><button type="button" class="btn" id="cfPhoto">📷 Add photos</button><span id="cfPhotoN" style="color:#6b7385;font-size:14px"></span></div>
      <textarea id="cfCom" placeholder="Comments for the office (optional)" style="width:100%;box-sizing:border-box;min-height:70px;margin-top:4px;border:1px solid var(--line);border-radius:10px;padding:10px;font-size:15px"></textarea>
      <p id="cfMiss" style="color:var(--danger);min-height:20px;margin:8px 0 0;font-size:14px"></p>
      <footer><button class="btn" type="button" id="cfCancel">Cancel</button><button class="btn primary" type="submit" id="cfGo" disabled>✓ Submit Work</button></footer></form>`;
  const d = $("#dlg"); if (!d.open) d.showModal();
  const f = $("#cfForm"), num0 = el => /^\d+$/.test(el.value.trim());
  const missing = () => [num0($("#cfLifts")) ? "" : "number of lifts", num0($("#cfBags")) ? "" : "number of bags"].filter(Boolean);
  const check = () => { const m = missing(); $("#cfGo").disabled = !!m.length; $("#cfMiss").textContent = m.length ? "Still needed: " + m.join(", ") + "." : ""; };
  f.addEventListener("input", check); check();
  $("#cfPhoto").onclick = () => takePhoto(l, p0, num, n => { photos += n; $("#cfPhotoN").textContent = photos + " photo" + (photos === 1 ? "" : "s") + " added"; });
  $("#cfCancel").onclick = () => d.close();
  f.onsubmit = e => {
    e.preventDefault(); if (missing().length){ check(); return; }
    const lifts = String(+$("#cfLifts").value.trim()), bags = String(+$("#cfBags").value.trim());
    d.close();
    onSave({work: "Lifts " + lifts + " · Bags " + bags, missed: "", materials: "", comment: $("#cfCom").value.trim(), comm: {cLifts: lifts, cBags: bags}});
  };
}
function dispForm(l, places, num, onSave){
  const t0 = timerGet(l, num), p0 = places[0];
  const chips = (name, list, suffix) => `<div style="display:flex;flex-wrap:wrap;gap:8px;margin:6px 0 12px">${list.map(v => `<label class="dchip"><input type="radio" name="${name}" value="${esc(v)}"><span>${esc(v)}${suffix || ""}</span></label>`).join("")}</div>`;
  const fld = "width:100%;box-sizing:border-box;font-size:17px;padding:11px 12px;border:1px solid var(--line);border-radius:10px";
  const phKey = tKey(l, num); let photos = (lsGet("routemaps:dphotos") || {})[phKey] || 0;   // photos already taken for this stop count too
  $("#dlgBody").innerHTML = `<style>.dchip{position:relative;cursor:pointer}.dchip input{position:absolute;opacity:0;pointer-events:none}
      .dchip span{display:inline-block;min-width:44px;text-align:center;padding:10px 14px;border:1.5px solid var(--line);border-radius:12px;font-weight:600;font-size:15px;background:#fff}
      .dchip input:checked+span{background:#1F4FB4;border-color:#1F4FB4;color:#fff}.dreq{color:var(--danger)}</style>
    <h3>✓ Submit Work · #${esc(num)}</h3><p style="margin-top:0"><b>${esc(p0.name)}</b><br><small style="color:#6b7385">${esc(p0.address || "")}</small></p>
    ${t0 ? `<p style="background:#e6f4ea;border:1px solid #b7e1c1;border-radius:10px;padding:8px 10px;margin:0 0 8px">⏱ Service run: <b><span data-tclock="${t0}">${fmtClock(Date.now() - t0)}</span></b> (started ${fmtClockT(t0)}). Submitting stops the timer.</p>` : ""}
    <form id="dfForm">
      <b>1. Bin size <span class="dreq">*</span></b>${chips("size", D_SIZES, " yd").replace(/<\/div>$/, `<label class="dchip"><input type="radio" name="size" value="Custom"><span>Custom bin size</span></label></div>`)}
      <input id="dfCustom" type="text" inputmode="text" autocomplete="off" placeholder="Custom bin size (e.g. 30 yd)" style="${fld};display:none;margin:-4px 0 12px">
      <b>2. Service <span class="dreq">*</span></b>${chips("svc", D_SERVICES)}
      <b>Company <span class="dreq">*</span></b>${chips("co", D_COMPANIES)}
      ${wlMs(wlGet(l, num)) ? `<p style="background:#fff4e5;border:1px solid #f5c98b;border-radius:10px;padding:8px 10px;margin:-4px 0 12px">⏱ W&amp;L timer: <b>${fmtClock(wlMs(wlGet(l, num)))}</b>. Submitting stops it and saves the time.</p>` : ""}
      <b>3. Material <span class="dreq">*</span></b>${chips("mat", D_MATERIALS)}
      <div id="dfMixed" style="display:none;margin:-6px 0 0"><small style="color:#6b7385">Mixed: is it Waste or Inert? <span class="dreq">*</span></small>${chips("mix", D_MIXED)}</div>
      <b>4. Payment (COD)</b> <small style="color:#6b7385">optional</small>
      <div style="position:relative;margin:6px 0 12px"><span style="position:absolute;left:12px;top:50%;transform:translateY(-50%);font-size:17px;color:#6b7385">$</span>
        <input id="dfCod" type="text" inputmode="decimal" placeholder="Amount collected" style="${fld};padding-left:26px"></div>
      <b id="dfBinL">5. Bin number <span class="dreq">*</span></b>
      <input id="dfBin" type="text" inputmode="text" autocapitalize="characters" autocomplete="off" placeholder="Required before you can submit" style="${fld};margin:6px 0 12px">
      <div id="dfBinOutW" style="display:none"><b>Bin Out # <span class="dreq">*</span></b>
      <input id="dfBinOut" type="text" inputmode="text" autocapitalize="characters" autocomplete="off" placeholder="Bin you left on site" style="${fld};margin:6px 0 12px"></div>
      <b>6. Dump Site</b> <small style="color:#6b7385">optional</small>
      <input id="dfDump" type="text" list="dfDumpL" autocomplete="off" placeholder="Where the load went (pick or type)" style="${fld};margin:6px 0 12px">
      <datalist id="dfDumpL">${DUMPS.map(x => `<option value="${esc(x.n)}">`).join("")}</datalist>
      <div style="display:flex;align-items:center;gap:10px;margin:-4px 0 12px"><button type="button" class="btn" id="dfWtEdit">⚖️ Dump Weight</button><span id="dfWtV" style="color:#6b7385;font-size:14.5px">optional</span></div>
      <b>7. Photos <span class="dreq">*</span> and comments</b>
      <div style="display:flex;gap:8px;align-items:center;margin:6px 0"><button type="button" class="btn" id="dfPhoto">📷 Add photos</button><button type="button" class="btn" id="dfTicket">🧾 Take Photo of Dump Ticket</button></div>
      <div style="margin:0 0 6px"><span id="dfTicketN" style="color:#6b7385;font-size:14px"></span> <span id="dfPhotoN" style="color:#6b7385;font-size:14px">${photos ? photos + " photo" + (photos === 1 ? "" : "s") + " added" : "At least 1 photo required"}</span></div>
      <textarea id="dfCom" placeholder="Comments for the office (optional)" style="width:100%;box-sizing:border-box;min-height:70px;margin-top:4px;border:1px solid var(--line);border-radius:10px;padding:10px;font-size:15px"></textarea>
      <p id="dfMiss" style="color:var(--danger);min-height:20px;margin:8px 0 0;font-size:14px"></p>
      <footer style="flex-wrap:wrap"><button class="btn" type="button" id="dfCancel">Cancel</button><button class="btn" type="button" id="dfSave">💾 Save for later</button><button class="btn primary" type="submit" id="dfGo" disabled>✓ Submit Work</button></footer></form>`;
  const d = $("#dlg"); if (!d.open) d.showModal();
  const f = $("#dfForm"), val = n => (f.querySelector(`input[name=${n}]:checked`) || {}).value || "";
  // Saved progress: drivers rarely have everything at once, so whatever's filled in is kept on the phone until they submit
  const DRK = "routemaps:dispDraft", drAll = () => lsGet(DRK) || {}, TXT = ["dfCustom", "dfCod", "dfBin", "dfBinOut", "dfDump", "dfCom"];
  const drSave = () => { const a = drAll(), o = a[phKey] || {}, x = {t: Date.now(), weight, did: o.did || "", dt: o.dt || 0}; ["size", "svc", "co", "mat", "mix"].forEach(n => x[n] = val(n)); TXT.forEach(id => x[id] = $("#" + id).value);
    a[phKey] = x; lsSet(DRK, a); return x; };
  // What's filled in so far, as a one-line summary for the office's "In progress" row
  const partial = () => { const cs = $("#dfCustom").value.trim(), sz = val("size") === "Custom" ? (cs ? cs + " (custom)" : "") : val("size") ? val("size") + " yd" : "";
    const b1 = $("#dfBin").value.trim(), b2 = exch() ? $("#dfBinOut").value.trim() : "", dump = $("#dfDump").value.trim(), cod = $("#dfCod").value.trim().replace(/[^0-9.]/g, "");
    const mat = val("mat") === "Mixed" ? "Mixed" + (val("mix") ? " – " + val("mix") : "") : val("mat");
    const bits = [val("svc"), sz, exch() ? (b1 || b2 ? "Bin In " + (b1 || "?") + " / Out " + (b2 || "?") : "") : b1 ? "Bin " + b1 : "", weight ? "Dump weight " + weight : "", dump ? "Dump: " + dump : "", val("co")].filter(Boolean);
    return {work: "📝 Saved for later: " + (bits.join(" · ") || "nothing filled in yet"), missed: missing().join(", "), materials: mat + (cod ? (mat ? " · " : "") + "COD $" + cod : ""), comment: $("#dfCom").value.trim(),
      disp: {dService: val("svc"), dSize: sz, dBin: b1, dBinOut: b2, dDump: dump, dWeight: weight, dCompany: val("co"), dMaterial: mat, dCod: cod}}; };
  const drClear = () => { const a = drAll(); delete a[phKey]; lsSet(DRK, a); };
  let weight = "";
  const missing = () => { const m = [];
    if (!val("size")) m.push("bin size"); if (val("size") === "Custom" && !$("#dfCustom").value.trim()) m.push("the custom bin size");
    if (!val("svc")) m.push("service"); if (!val("mat")) m.push("material");
    if (val("mat") === "Mixed" && !val("mix")) m.push("Waste or Inert");
    if (!val("co")) m.push("company");
    if (!$("#dfBin").value.trim()) m.push(exch() ? "Bin In #" : "bin number"); if (exch() && !$("#dfBinOut").value.trim()) m.push("Bin Out #");
    if (!photos) m.push("a photo"); return m; };
  const exch = () => val("svc") === "Exchange";
  // Exchange: two bin numbers (Bin In # first: the bin picked up; Bin Out #: the bin left on site). Dump Weight: optional, only when the button is pressed
  const wtShow = () => { $("#dfWtV").innerHTML = weight ? `<b style="color:#1f2430">${esc(weight)}</b> · tap to change` : "optional"; };
  const askWt = () => askQty("⚖️ Dump Weight", weight, q => { if (q !== null) weight = q; wtShow(); drSave(); check(); }, "Optional: leave blank if you don't have it");
  const svcUi = () => { const x = exch(); $("#dfBinL").innerHTML = (x ? "5. Bin In #" : "5. Bin number") + ' <span class="dreq">*</span>'; $("#dfBinOutW").style.display = x ? "" : "none";
    $("#dfBin").placeholder = x ? "Bin you picked up" : "Required before you can submit"; wtShow(); };
  const check = () => { const m = missing(); $("#dfGo").disabled = !!m.length; $("#dfMiss").textContent = m.length ? "Still needed: " + m.join(", ") + "." : ""; };
  f.querySelectorAll("input[name=size]").forEach(r => r.onchange = () => { const o = $("#dfCustom"), on = val("size") === "Custom"; o.style.display = on ? "" : "none"; if (on) o.focus(); check(); });
  f.querySelectorAll("input[name=mat]").forEach(r => r.onchange = () => { $("#dfMixed").style.display = val("mat") === "Mixed" ? "" : "none"; check(); });
  f.querySelectorAll("input[name=svc]").forEach(r => r.addEventListener("change", svcUi));
  $("#dfWtEdit").onclick = e => { e.preventDefault(); askWt(); };
  // bring back saved progress for this stop
  { const x = drAll()[phKey]; if (x){
      ["size", "svc", "co", "mat", "mix"].forEach(n => { const r = x[n] && [...f.querySelectorAll(`input[name=${n}]`)].find(b => b.value === x[n]); if (r) r.checked = true; });
      TXT.forEach(id => { if (x[id]) $("#" + id).value = x[id]; }); weight = x.weight || "";
      $("#dfCustom").style.display = val("size") === "Custom" ? "" : "none"; $("#dfMixed").style.display = val("mat") === "Mixed" ? "" : "none";
      $("#dfMiss").insertAdjacentHTML("beforebegin", `<p style="background:#e8f0fe;border:1px solid #c6dafc;border-radius:10px;padding:8px 10px;margin:8px 0 0;font-size:14px">📝 Your saved progress from ${fmtClockT(x.t)} is filled in.</p>`); } }
  f.addEventListener("input", drSave); f.addEventListener("change", drSave);
  $("#dfSave").onclick = () => {
    const x = drSave(); if (!x.did){ x.did = uid() + uid(); x.dt = Date.now(); const a = drAll(); a[phKey] = x; lsSet(DRK, a); }
    logEvent("progress", l, p0, num, "", {...partial(), draft: x.did, draftT: x.dt, noGps: false});   // the office sees it as "In progress"
    d.close(); toast("💾 Saved and sent to the office. Open Submit Work again to finish it."); renderSide(); };
  let tickets = (lsGet("routemaps:dtickets") || {})[phKey] || 0;
  const tkTxt = () => { $("#dfTicketN").textContent = tickets ? "🧾 " + tickets + " dump ticket photo" + (tickets === 1 ? "" : "s") + " ·" : ""; }; tkTxt();
  $("#dfTicket").onclick = () => takePhoto(l, p0, num, n => { tickets += n; tkTxt(); }, "ticket");
  // W&L timer was used on this stop → Weight & Load is picked for Service (the driver can still change it)
  if (wlMs(wlGet(l, num))){ const r = f.querySelector('input[name=svc][value="Weight &amp; Load"], input[name=svc][value="Weight & Load"]'); if (r) r.checked = true; }
  f.addEventListener("input", check); f.addEventListener("change", check); svcUi(); check();
  $("#dfPhoto").onclick = () => takePhoto(l, p0, num, n => { photos += n; $("#dfPhotoN").textContent = photos + " photo" + (photos === 1 ? "" : "s") + " added"; check(); });
  $("#dfCancel").onclick = () => d.close();
  f.onsubmit = e => {
    e.preventDefault(); const m = missing(); if (m.length){ check(); return; }
    const cs = $("#dfCustom").value.trim(), size = val("size") === "Custom" ? cs + (/^\d+(\.\d+)?$/.test(cs) ? " yd" : "") + " (custom)" : val("size") + " yd";
    const svc = val("svc"), mat = val("mat") === "Mixed" ? "Mixed – " + val("mix") : val("mat");
    const dr0 = drAll()[phKey] || {};
    { const c = lsGet("routemaps:dphotos") || {}; delete c[phKey]; lsSet("routemaps:dphotos", c); const c2 = lsGet("routemaps:dtickets") || {}; delete c2[phKey]; lsSet("routemaps:dtickets", c2); }   // next submit for this stop needs its own photo
    drClear();
    const wl = wlTake(l, num), wlTxt = wl ? svcDur(wl) : "";
    document.querySelectorAll(".wlbtn").forEach(x => { const f2 = findPlace(x.dataset.wl); if (f2 && f2.list.id === l.id && stopNum(f2.place, f2.index) === num) x.outerHTML = wlBtnHtml(l, num, x.id === "nvWL" ? `type="button" class="btn wlbtn" id="nvWL" data-wl="${x.dataset.wl}"` : `type="button" class="wlbtn" data-wl="${x.dataset.wl}"`); });
    const cod = $("#dfCod").value.trim().replace(/[^0-9.]/g, ""), bin = $("#dfBin").value.trim(), binOut = svc === "Exchange" ? $("#dfBinOut").value.trim() : "";
    const dump = $("#dfDump").value.trim(), co = val("co"), wt = weight;
    d.close();
    const det = {work: svc + " · " + size + (binOut ? " · Bin In " + bin + " / Out " + binOut : " · Bin " + bin) + (wt ? " · Dump weight " + wt : "") + (tickets ? " · 🧾 ticket" : "") + (dump ? " · Dump: " + dump : "") + " · " + co + (wlTxt ? " · W&L " + wlTxt : ""),
      missed: "", materials: mat + (cod ? " · COD $" + cod : ""), comment: $("#dfCom").value.trim(),
      disp: {dService: svc, dSize: size, dBin: bin, dBinOut: binOut, dDump: dump, dWeight: wt, dCompany: co, dMaterial: mat, dCod: cod, dWL: wlTxt}};
    if (dr0.did){ det.draft = dr0.did; det.draftT = dr0.dt; }   // replaces the "In progress" row
    if (t0){ const t1 = Date.now(), tp = lsGet("routemaps:timerPos") || {}, k = tKey(l, num);
      Object.assign(det, {start: t0, stop: t1, service: svcDur(t1 - t0), startPos: tp[k] || null}); delete tp[k]; lsSet("routemaps:timerPos", tp); timerClear(l, num); }
    onSave(det);
  };
}
function doneForm(l, places, num, onSave, opts = {}){
  if (window.__SECTION === "disposal") return dispForm(l, places, num, onSave);
  if (window.__SECTION === "commercial") return commForm(l, places, num, onSave);
  const t0 = timerGet(l, num);
  const items = scopeItems(places), p0 = places[0];
  const notes = (noteOf(places.find(p => /Notes?:/i.test(noteOf(p))) || p0).split(/Notes?:/i)[1] || "").trim();
  const cb = (name, label, i) => `<label style="display:flex;gap:10px;align-items:flex-start;padding:8px 2px;border-bottom:1px solid #f0f2f5;cursor:pointer">
      <input type="checkbox" name="${name}" value="${i}" style="width:22px;height:22px;flex:none;margin-top:1px"><span>${esc(label)}</span></label>`;
  // which property each scope item belongs to (a stop can hold two addresses), and whether it's already done there
  const owner = items.map(t => places.find(q => scopeItems([q]).some(x => wdNorm(x) === wdNorm(t))) || p0);
  const doneBy = () => items.map((t, i) => wdState(l, num, owner[i].name)[wdNorm(t)] || null);
  $("#dlgBody").innerHTML = `<h3>✓ Record Progress · Stop ${esc(num)}</h3><p style="margin-top:0"><b>${esc(p0.name)}</b></p>
    ${t0 ? `<p style="background:#e6f4ea;border:1px solid #b7e1c1;border-radius:10px;padding:8px 10px;margin:0 0 8px">⏱ Service run: <b><span data-tclock="${t0}">${fmtClock(Date.now() - t0)}</span></b> (started ${fmtClockT(t0)}). Saving stops the timer.</p>` : ""}
    <form id="dfForm">
    ${items.length ? `<div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px"><b>Work completed</b><a href="#" id="dfAll">Select all</a></div>
      <div style="border:1px solid var(--line);border-radius:10px;padding:0 10px;margin:6px 0 10px;max-height:32vh;overflow:auto">${items.map((t, i) => cb("work", t, i)).join("")}</div>` : ""}
    <b>Materials</b>
    <div style="border:1px solid var(--line);border-radius:10px;padding:0 10px;margin:6px 0 10px">${MATERIALS.map((t, i) => cb("mat", t, i)).join("")}</div>
    <b>Comments</b>
    <textarea id="dfCom" placeholder="Anything the office should know (blocked lot, cars in the way, damage…)" style="width:100%;box-sizing:border-box;min-height:80px;margin-top:6px;border:1px solid var(--line);border-radius:10px;padding:10px;font-size:15px"></textarea>
    <div class="dfgrid" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:10px"><button class="btn" type="button" id="dfPhoto">📷 Add photo</button><button class="btn" type="button" id="dfNotes" ${notes ? "" : "disabled"}>${notes ? "📝 Notes" : "📝 No notes"}</button></div>
    <small id="dfPhotoN" style="color:#6b7385;display:block;margin-top:4px"></small>
    <p id="dfNeed" style="color:var(--danger);font-weight:600;min-height:0;margin:6px 0 0"></p>
    <footer class="dfgrid" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px"><button class="btn" type="button" id="dfCancel">Cancel</button><button class="btn primary" type="submit">✓ Submit</button></footer></form>`;
  const d = $("#dlg"); if (!d.open) d.showModal();
  // Bulk salt / salt bags / ice melt: ticking one asks how much (full keyboard); OK keeps it ticked even if blank, Cancel un-ticks it
  const QTY = {};
  $("#dfForm").querySelectorAll("input[name=mat]").forEach(b => { const i = +b.value; if (/Empty|Re-filled/i.test(MATERIALS[i])) return;   // salt box items are just ticks, no quantity
    const lab = b.nextElementSibling;
    b.onchange = () => { if (!b.checked){ delete QTY[i]; lab.textContent = MATERIALS[i]; return; }
      askQty(MATERIALS[i], QTY[i] || "", q => {
        if (q === null){ b.checked = false; delete QTY[i]; lab.textContent = MATERIALS[i]; return; }   // Cancel: not used
        if (q){ QTY[i] = q; lab.innerHTML = esc(MATERIALS[i]) + ` <b style="color:#1F4FB4">· ${esc(q)}</b>`; }   // OK with an amount
        else { delete QTY[i]; lab.textContent = MATERIALS[i]; } }, /Bulk Salt/i.test(MATERIALS[i]) ? "Quantity, then pick the unit" : "", /Bulk Salt/i.test(MATERIALS[i]) ? SALT_UNITS : null); };   // OK, left blank: still used
  });
  // Work already done this storm: ticked, greyed out and locked so nobody records it twice
  // Tapping a greyed item asks "Would you like to reservice this property?" (it snowed again, sidewalk needs a second pass…)
  const allow = new Set((opts.allow || []).map(wdNorm));   // done items picked for reservice: open for one more submit (nothing is reset)
  const lockDone = () => { const db = doneBy(); $("#dfForm").querySelectorAll("input[name=work]").forEach(b => { const v = db[+b.value], lab = b.closest("label"), sp = b.nextElementSibling;
      if (v && allow.has(wdNorm(items[+b.value]))){ if (!lab.classList.contains("dfres")){ b.disabled = false; b.checked = true; lab.classList.remove("dfdone"); lab.classList.add("dfres"); lab.onclick = null; lab.style.cursor = "pointer";
          const sm = sp.querySelector("small"); if (sm) sm.remove(); sp.insertAdjacentHTML("beforeend", ` <small style="color:#b06000;font-weight:700">· ↻ reservice</small>`); } return; }
      if (!v){ if (lab.classList.contains("dfdone")){ b.checked = false; b.disabled = false; lab.classList.remove("dfdone"); lab.style.cursor = "pointer"; lab.onclick = null;
          const sm = sp.querySelector("small"); if (sm) sm.remove(); } return; }
      b.checked = true; b.disabled = true; lab.classList.add("dfdone"); lab.style.cursor = "pointer";
      if (!sp.querySelector("small")) sp.insertAdjacentHTML("beforeend", ` <small>· already done · tap to reservice</small>`);
      lab.onclick = e => { e.preventDefault(); reservicePrompt(l, num, places, items[+b.value], null, null, 0, picked => { picked.forEach(t => allow.add(wdNorm(t))); lockDone(); }); }; }); };
  lockDone(); WD.onChange = () => { if ($("#dfForm")) lockDone(); else WD.onChange = null; }; wdPoll();
  const all = $("#dfAll"); if (all) all.onclick = e => { e.preventDefault(); const bs = [...$("#dfForm").querySelectorAll("input[name=work]:not(:disabled)")]; const on = bs.some(b => !b.checked); bs.forEach(b => b.checked = on); all.textContent = on ? "Clear all" : "Select all"; };
  $("#dfCancel").onclick = () => d.close();
  { const nb = $("#dfNotes"); if (nb && notes) nb.onclick = () => {   // the property's notes, big and easy to read
      const ov = mkOverlay("notesAsk");
      ov.style.cssText = OV_BASE + "display:flex;align-items:center;justify-content:center;padding:16px";
      ov.innerHTML = `<div style="background:#fff;color:#1f2430;border-radius:18px;padding:16px;width:min(440px,100%);box-shadow:0 8px 30px rgba(0,0,0,.3)"><b style="font-size:18px">📝 Notes · ${esc(p0.name)}</b>
        <div style="font-size:17px;line-height:1.45;margin:10px 0 14px;white-space:pre-wrap;max-height:55vh;overflow:auto">${esc(notes)}</div><button type="button" class="btn primary" style="width:100%">OK</button></div>`;
      ov.onclick = e => { if (e.target === ov || e.target.closest("button")) ov.remove(); }; showOv(ov); }; }
  // A photo is required for every submit (photos taken from the 📷 button count too)
  const phKey = tKey(l, num); let photos = (lsGet("routemaps:dphotos") || {})[phKey] || 0;
  const phTxt = () => { $("#dfPhotoN").textContent = photos ? photos + " photo" + (photos === 1 ? "" : "s") + " added" : ""; }; phTxt();
  $("#dfPhoto").onclick = () => takePhoto(l, p0, num, n => { photos = (lsGet("routemaps:dphotos") || {})[phKey] || (photos + n); phTxt(); $("#dfNeed").textContent = ""; });
  $("#dfForm").onsubmit = e => {
    e.preventDefault(); const f = $("#dfForm");
    const work = [...f.querySelectorAll("input[name=work]:checked:not(:disabled)")].map(b => items[+b.value]);   // only what THIS driver did
    const missed = items.filter((t, i) => !f.querySelector(`input[name=work][value="${i}"]`).checked);            // still not done by anyone
    const mats = [...f.querySelectorAll("input[name=mat]:checked")].map(b => MATERIALS[+b.value] + (QTY[+b.value] ? ": " + QTY[+b.value] : ""));
    if (!photos && logUrl()){ $("#dfNeed").textContent = "📷 Add a photo before submitting."; $("#dfPhoto").focus(); return; }   // every submit needs a photo
    { const c = lsGet("routemaps:dphotos") || {}; delete c[phKey]; lsSet("routemaps:dphotos", c); }   // the next visit needs its own photo
    d.close();
    const det = {work: work.join("; "), missed: missed.join("; "), materials: mats.join("; "), comment: $("#dfCom").value.trim()};
    if (opts.resv || work.some(t => allow.has(wdNorm(t)))) det.work = (det.work ? det.work + "; " : "") + "↻ Re-Service";   // the dashboard shows "(Re-Service)" by the property
    const parts = places.map(q => ({n: q.name || "", w: work.filter(t => owner[items.indexOf(t)] === q).join("; ")})).filter(x => x.w);
    det.wparts = parts; det.wid = uid() + uid(); wdLocalAdd(l, num, parts);
    wdSend(l, num, parts, det.wid);   // tell the other phones right away, before the photo uploads
    if (t0){ const t1 = Date.now(), tp = lsGet("routemaps:timerPos") || {}, k = tKey(l, num);
      Object.assign(det, {start: t0, stop: t1, service: svcDur(t1 - t0), startPos: tp[k] || null}); delete tp[k]; lsSet("routemaps:timerPos", tp); timerClear(l, num); }
    onSave(det);
  };
}
// Small "How much?" box over the open form; the text field brings up the full keyboard
// Pop-up prompts (quantity, reservice, photo, notes…) are their own modal <dialog>: they sit above an open form
// without being squeezed or cut off by it, and nothing is focused, so the keyboard only opens when a box is tapped.
const OV_BASE = "position:fixed;inset:0;width:100vw;height:100vh;height:100dvh;max-width:none;max-height:none;margin:0;border:0;border-radius:0;box-shadow:none;box-sizing:border-box;overflow:auto;background:transparent;color:inherit;";
function mkOverlay(id){
  const old = document.getElementById(id); if (old) old.remove();
  const ov = document.createElement("dialog"); ov.id = id; ov.tabIndex = -1;
  const rm = ov.remove.bind(ov); ov.remove = () => { try { if (ov.open) ov.close(); } catch(e){} rm(); };
  ov.addEventListener("cancel", e => { e.preventDefault(); const c = ov.querySelector("button[type=button]"); if (c) c.click(); else ov.remove(); });
  return ov;
}
function showOv(ov){
  document.body.appendChild(ov);
  try { ov.showModal(); } catch(e){ ov.setAttribute("open", ""); }
  ov.focus({preventScroll: true});
  const ae = document.activeElement; if (ae && ae !== ov && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) ae.blur();
}
// units (optional): e.g. ["LBS","Buckets","Buckets (Kubota)"]: the driver picks one, and the answer comes back as "3 Buckets"
function askQty(label, val, done, sub, units){
  const host = $("#dlg").open ? $("#dlg") : document.body;
  const old = document.getElementById("qtyAsk"); if (old) old.remove();
  const ov = mkOverlay("qtyAsk");
  ov.style.cssText = OV_BASE + "display:flex;align-items:center;justify-content:center;padding:16px";
  ov.innerHTML = `<form style="background:#fff;border-radius:18px;padding:16px;width:min(420px,100%);box-shadow:0 8px 30px rgba(0,0,0,.3)">
      <b style="font-size:18px">${esc(label)}</b><div style="color:#6b7385;margin:4px 0 10px">${esc(sub || "Quantity")}</div>
      <input type="text" inputmode="${units ? "decimal" : "text"}" autocomplete="off" enterkeyhint="done" style="display:block;width:100%;height:auto;min-height:48px;box-sizing:border-box;margin:0;font:20px system-ui,sans-serif;color:#1f2430;background:#fff;padding:10px 12px;border:1.5px solid #c4c9d4;border-radius:12px;outline:none;-webkit-appearance:none;appearance:none">
      ${units ? `<div class="qunits" style="display:grid;gap:8px;margin-top:10px">${units.map((u, k) => `<button type="button" class="btn" data-unit="${k}" style="min-height:46px;font-size:17px;justify-content:center">${k + 1}. ${esc(u)}</button>`).join("")}</div>
        <p class="qneed" style="color:#d93025;font-weight:600;margin:6px 0 0;min-height:0"></p>` : ""}
      <div style="display:flex;gap:10px;margin-top:12px"><button type="button" class="btn" data-cancel style="flex:1">Cancel</button><button type="submit" class="btn primary" style="flex:1">OK</button></div></form>`;
  showOv(ov);
  const inp = ov.querySelector("input");   // no auto-focus: the keyboard opens only when the driver taps the box
  let unit = -1;
  const pickUnit = k => { unit = k; ov.querySelectorAll("[data-unit]").forEach(b => { const on = +b.dataset.unit === k; b.classList.toggle("primary", on); b.setAttribute("aria-pressed", on); });
    const nd = ov.querySelector(".qneed"); if (nd) nd.textContent = ""; };
  if (units){ const v = String(val || ""), k = units.map((u, k) => [u, k]).sort((a, b) => b[0].length - a[0].length).find(([u]) => v.endsWith(" " + u));   // reopening: split "3 Buckets (Kubota)"
    inp.value = k ? v.slice(0, -k[0].length - 1) : v; if (k) pickUnit(k[1]);
    ov.querySelectorAll("[data-unit]").forEach(b => b.onclick = () => pickUnit(+b.dataset.unit)); }
  else inp.value = val;
  const end = q => { ov.remove(); done(q); };
  ov.querySelector("form").onsubmit = e => { e.preventDefault(); const q = inp.value.trim();
    if (units && q && unit < 0){ ov.querySelector(".qneed").textContent = "Pick LBS, Buckets or Buckets (Kubota)."; return; }   // an amount needs a unit
    end(units && q ? q + " " + units[unit] : q); };
  ov.querySelector("button[data-cancel]").onclick = () => end(null);
}
// Marks a stop done (with the form) or undoes it; cb(on) after.
// 👀 View-only helpers: the scope, what's already done (by anyone) and the notes; nothing to tick or send
function viewScope(l, p, i){
  const num = stopNum(p, i), places = l.places.filter((q, k) => stopNum(q, k) === num), pl = places.length ? places : [p];
  const items = scopeItems(pl), p0 = pl[0];
  const owner = items.map(t => pl.find(q => scopeItems([q]).some(x => wdNorm(x) === wdNorm(t))) || p0);
  const notes = (noteOf(pl.find(q => /Notes?:/i.test(noteOf(q))) || p0).split(/Notes?:/i)[1] || "").trim();
  $("#dlgBody").innerHTML = `<h3>👀 Scope · Stop ${esc(num)}</h3><p style="margin-top:0"><b>${esc(p0.name)}</b></p>
    <p class="vo-note">👀 You're view only: you can see the work, but your driver records it.</p>
    ${items.length ? `<b>Work to do</b><div class="vo-list">${items.map((t, k) => { const st = wdState(l, num, owner[k].name)[wdNorm(t)];
      return `<div class="vo-row${st ? " done" : ""}"><span class="vo-ck">${st ? "✓" : "○"}</span><span>${esc(t)}${st ? `<small>Done${st.by ? " by " + esc(st.by) : ""}</small>` : ""}</span></div>`; }).join("")}</div>` : `<p>No scope listed for this stop.</p>`}
    ${notes ? `<b>📝 Notes</b><div class="vo-notes">${esc(notes)}</div>` : ""}
    <footer><button class="btn primary" id="voClose">Close</button></footer>`;
  const d = $("#dlg"); if (!d.open) d.showModal(); $("#voClose").onclick = () => d.close();
}
function completeStop(l, p, i, cb){
  if (viewOnlyStop()) return;
  const num = stopNum(p, i);
  if (getDone(l).has(num) && !timerGet(l, num)){ markDone(l, p, i, false); return cb(false); }
  const places = l.places.filter((q, k) => stopNum(q, k) === num);
  doneForm(l, places.length ? places : [p], num, det => { markDone(l, p, i, true, det); cb(true); });
}
// 📷 first asks: take a picture now, or upload from the gallery
function takePhoto(l, p, num, onAdded, kind){
  if (viewOnlyStop()) return;
  const host = $("#dlg").open ? $("#dlg") : document.body;   // inside an open form, or the form would block it
  const old = document.getElementById("photoAsk"); if (old) old.remove();
  const ov = mkOverlay("photoAsk");
  ov.style.cssText = OV_BASE + "display:flex;align-items:flex-end;justify-content:center;padding:16px;padding-bottom:calc(16px + env(safe-area-inset-bottom))";
  const B = "display:block;width:100%;font:600 18px system-ui,sans-serif;padding:16px;border-radius:14px;border:0;margin-top:10px;cursor:pointer";
  ov.innerHTML = `<div style="background:#fff;border-radius:18px;padding:14px;width:min(420px,100%);box-shadow:0 8px 30px rgba(0,0,0,.3)">
    <div style="font:600 15px system-ui,sans-serif;color:#5f6368;text-align:center;padding:4px 0 2px">${kind === "ticket" ? "🧾 Dump ticket" : "Photo"} for stop ${esc(String(num))}</div>
    <button type="button" data-pa="cam" style="${B};background:#1F4FB4;color:#fff">📷 Take a Picture</button>
    <button type="button" data-pa="gal" style="${B};background:#e8f0fe;color:#174ea6">🖼️ Upload From Gallery</button>
    <button type="button" data-pa="x" style="${B};background:#f1f3f4;color:#3c4043">Cancel</button></div>`;
  ov.onclick = e => { const b = e.target.closest("[data-pa]"); if (!b && e.target !== ov) return; ov.remove();
    if (b && b.dataset.pa !== "x") pickPhotos(l, p, num, onAdded, b.dataset.pa === "cam", kind); };
  showOv(ov);
}
function pickPhotos(l, p, num, onAdded, camera, kind){
  const inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*";
  if (camera) inp.setAttribute("capture", "environment"); else inp.multiple = true;   // camera: one shot at a time; gallery: pick several
  inp.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0"; ($("#dlg").open ? $("#dlg") : document.body).appendChild(inp);   // inside an open form, or the page would block it
  setTimeout(() => inp.remove(), 10 * 60000);
  inp.onchange = async () => {
    const files = [...(inp.files || [])]; inp.remove(); if (!files.length) return;
    let ok = 0, bad = 0;
    for (const f of files){
      try {
        const img = await createImageBitmap(f, {imageOrientation: "from-image"}); const k = Math.min(1, 1280 / Math.max(img.width, img.height));
        const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        const b64 = c.toDataURL("image/jpeg", .7).split(",")[1];
        logEvent("photo", l, p, num, b64, kind === "ticket" ? {work: "🧾 Dump ticket", comment: "Dump ticket"} : {}); ok++;
      } catch(e){ bad++; }
    }
    if (ok) toast(kind === "ticket" ? "🧾 Dump ticket saved for stop " + num : ok === 1 ? "📷 Photo saved for stop " + num : "📷 " + ok + " photos saved for stop " + num);
    if (bad) toast(bad === 1 ? "Couldn't read that photo" : "Couldn't read " + bad + " photos");
    if (ok){ const ck = kind === "ticket" ? "routemaps:dtickets" : "routemaps:dphotos", c = lsGet(ck) || {}, k = tKey(l, num); c[k] = (c[k] || 0) + ok; lsSet(ck, c); }   // a ticket isn't the site photo
    if (ok && onAdded) onAdded(ok);
  };
  inp.click();
}

// ---------- Storm progress ----------
let progTimer = null;
async function showProgress(){
  const hrs = lsGet("routemaps:proghrs") || 12;
  $("#dlgBody").innerHTML = `<h3>📊 Storm progress</h3>
    <div class="row" style="gap:8px;align-items:center;margin-bottom:8px"><span>Show the last</span>
      <select id="pgH" style="font-size:15px;padding:6px 8px;border:1px solid var(--line);border-radius:8px">${[6,12,24,48].map(h => `<option value="${h}" ${h == hrs ? "selected" : ""}>${h} hours</option>`).join("")}</select>
      <button class="btn" id="pgRefresh">↻</button></div>
    <div id="pgBody" style="max-height:60vh;overflow:auto"><p>Loading…</p></div>
    <footer><button class="btn danger" id="pgClear">🧹 Clear</button><button class="btn primary" id="pgClose">Close</button></footer>`;
  const d = $("#dlg"); if (!d.open) d.showModal();
  const stop = () => { clearInterval(progTimer); progTimer = null; };
  $("#pgClear").onclick = () => { stop(); clearProgress(); };
  $("#pgClose").onclick = () => { stop(); d.close(); }; d.addEventListener("close", stop, {once: true});
  $("#pgH").onchange = () => { lsSet("routemaps:proghrs", +$("#pgH").value); loadProgress(); };
  $("#pgRefresh").onclick = loadProgress;
  loadProgress(); stop(); progTimer = setInterval(loadProgress, 60000);
}
const fmtT = t => new Date(t).toLocaleTimeString([], {hour: "numeric", minute: "2-digit"});
const stormHours = () => lsGet("routemaps:proghrs") || 12;
// Progress counts from the later of: the time window, or the last "Clear" (this phone or shared by the admin).
function cutoff(since, rows){
  let c = Math.max(since, lsGet("routemaps:stormReset") || 0);
  (rows || []).forEach(r => { if (r.event === "reset" && r.t > c) c = r.t; });
  return c;
}
async function fetchLog(since){
  if (!logUrl() || !CREW_PW) return null;
  try { const r = await fetch(logUrl() + "?key=" + encodeURIComponent(CREW_PW) + "&since=" + since); const j = await r.json(); return j.ok ? j.rows : null; } catch(e){ return null; }
}
// Stops already serviced on THIS run (this phone + every truck in the log), within the storm window.
async function serviced(l){
  const out = new Map(), t = getDoneT(l), d = getDone(l);
  d.forEach(n => out.set(n, {t: (t[n] && t[n].t) || null, by: (t[n] && t[n].by) || "this phone"}));
  const rows = await fetchLog(Date.now() - stormHours() * 3600e3), cut = cutoff(Date.now() - stormHours() * 3600e3, rows);
  (rows || []).filter(r => r.event === "done" && r.run === l.name && r.t >= cut).forEach(r => {
    const n = String(r.stop), cur = out.get(n), by = r.driver ? r.driver + (r.truck ? " (" + r.truck + ")" : "") : "another truck";
    if (!cur || !cur.t || r.t > cur.t) out.set(n, {t: r.t, by});
  });
  return out;
}
function servicedPrompt(l, sv){
  return new Promise(resolve => {
    const st = navStops(l), list = st.filter(s => sv.has(s.num));
    const left = st.filter(s => !sv.has(s.num) && s.target).length;
    $("#dlgBody").innerHTML = `<h3>⚠ Already serviced on this run</h3>
      <p><b>${list.length}</b> of ${st.length} stops on <b>${esc(l.name)}</b> are already done:</p>
      <div style="max-height:40vh;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:4px 10px;margin-bottom:8px">${list.map(s => { const v = sv.get(s.num);
        return `<div style="padding:7px 0;border-bottom:1px solid var(--line)"><b>#${esc(s.num)} ${esc(s.places[0].name)}</b><br><small style="color:#6b7385">✓ ${v.t ? fmtT(v.t) + " · " : ""}${esc(v.by)}</small></div>`; }).join("")}</div>
      <p style="font-size:14px;color:#6b7385">Only this run counts. The same property on another run isn't affected.</p>
      <footer style="flex-wrap:wrap"><button class="btn" id="svCancel">Cancel</button><button class="btn" id="svAll">Service all again</button>
        <button class="btn primary" id="svSkip" ${left ? "" : "disabled"}>${left ? `Skip them · drive ${left} left` : "Nothing left to drive"}</button></footer>`;
    const dl = $("#dlg"); if (!dl.open) dl.showModal();
    const done = v => { dl.close(); resolve(v); };
    $("#svCancel").onclick = () => done("cancel"); $("#svAll").onclick = () => done("all"); $("#svSkip").onclick = () => done("skip");
  });
}
async function driveRun(l){
  if (uiPref("ptr")) compassStart();   // first thing in the Drive tap: iPhone only lets a page ask for the compass straight from a tap
  if (!(await askLocation(true))) return;
  NAV.sv = null;   // Drive starts straight away (no "already serviced" check)
  startNav(l);
}

function clearProgress(){
  const shared = ADMIN && logUrl() && CREW_PW;
  $("#dlgBody").innerHTML = `<h3>🧹 Clear storm progress?</h3>
    <p>This starts a fresh count for a new storm:</p>
    <ul style="padding-left:20px;line-height:1.6;margin:6px 0 10px">
      <li>Removes every ✓ Done mark on <b>this phone</b>, on all runs.</li>
      ${shared ? "<li>Resets Storm progress <b>for every truck</b>, counting from now.</li>" : "<li>Storm progress on this phone counts from now. <span style='color:#6b7385'>(Only an admin can reset it for every truck.)</span></li>"}
      <li><b>Nothing is deleted from the spreadsheet.</b> Every arrival and completion stays on record.</li></ul>
    <p style="font-weight:600">This can't be undone.</p>
    <footer><button class="btn" id="cpNo">Cancel</button><button class="btn danger" id="cpYes">Yes, clear progress</button></footer>`;
  const d = $("#dlg"); if (!d.open) d.showModal();
  $("#cpNo").onclick = () => showProgress();
  $("#cpYes").onclick = () => {
    const now = Date.now();
    S.lists.forEach(l => setDone(l, new Set()));
    lsSet("routemaps:stormReset", now);
    if (shared) logEvent("reset", {name: "Storm resets"}, {name: "Storm progress cleared", address: ""}, "", "", {t: now, noGps: true});
    renderSide(); toast(shared ? "Storm progress cleared for everyone" : "Progress cleared on this phone", 3000);
    showProgress();
  };
}

// Work split between people: an item someone else finished at the same property no longer counts as "Not done"
function missLeft(e, all){
  if (!e.missed) return "";
  const did = new Set(all.filter(x => String(x.stop) === String(e.stop) && wdNorm(x.name) === wdNorm(e.name)).flatMap(x => String(x.work || "").split(";").map(wdNorm)).filter(Boolean));
  return String(e.missed).split(";").map(t => t.trim()).filter(t => t && !did.has(wdNorm(t))).join("; ");
}
async function loadProgress(){
  const box = $("#pgBody"); if (!box) return;
  const since = Date.now() - (+$("#pgH").value) * 3600e3;
  let rows = null, note = "";
  if (logUrl() && CREW_PW){ rows = await fetchLog(since); if (!rows) note = "Couldn't reach the log. Showing this phone only."; }
  else note = logUrl() ? "Sign in as crew to see every truck." : "The completion log isn't set up yet, so this shows this phone only.";
  const byRun = {}, cut = cutoff(since, rows);
  if (rows) rows.filter(r => r.t >= cut).forEach(r => { const b = byRun[r.run] = byRun[r.run] || {entries: [], photos: 0};
    if (r.event === "done") b.entries.push(r); if (r.event === "photo") b.photos++; });
  const items = S.lists.map(l => {
    const st = navStops(l); if (!st.length) return "";
    let entries, photos = 0;
    if (rows){ const b = byRun[l.name] || {entries: [], photos: 0}; entries = b.entries; photos = b.photos; }
    else { const t = getDoneT(l); entries = [...getDone(l)].map(n => { const s = st.find(x => x.num === n); return {stop: n, name: s ? s.places[0].name : "", t: t[n] && t[n].t, driver: (t[n] && t[n].by) || ""}; }); }
    const doneSet = new Set(entries.map(e => String(e.stop)));
    const n = st.filter(s => doneSet.has(s.num)).length, pct = Math.round(100 * n / st.length);
    entries = entries.slice().sort((a, b) => (+a.stop || 0) - (+b.stop || 0) || (a.t || 0) - (b.t || 0));
    const rowsHtml = entries.map(e => `<div style="display:flex;gap:10px;padding:6px 0;border-top:1px solid #f0f2f5;font-size:14px">
        <span style="font-weight:700;min-width:34px">#${esc(e.stop)}</span><span style="flex:1;min-width:0">${esc(e.name || "")}<br>
        <small style="color:#6b7385">${e.t ? fmtT(e.t) : ""}${e.driver ? " · " + esc(e.driver) + (e.truck ? " (" + esc(e.truck) + ")" : "") : ""}</small>
        ${missLeft(e, entries) ? `<small style="color:#c5221f;display:block">Not done: ${esc(missLeft(e, entries))}</small>` : `<small style="color:#137333;display:block">✓ All work done</small>`}${e.materials ? `<small style="display:block"><span class="saltico"></span>${esc(e.materials)}</small>` : ""}${e.comment ? `<small style="display:block">💬 ${esc(e.comment)}</small>` : ""}</span></div>`).join("");
    return `<details style="padding:8px 4px;border-bottom:1px solid var(--line)" ${entries.length ? "open" : ""}>
      <summary style="cursor:pointer;list-style:none">
        <div style="display:flex;justify-content:space-between;gap:8px"><b style="font-size:15px">${esc(l.name)}</b><span style="white-space:nowrap;font-weight:700">${n}/${st.length}</span></div>
        <div style="height:8px;background:#eef1f5;border-radius:6px;margin:6px 0;overflow:hidden"><div style="height:100%;width:${pct}%;background:${pct === 100 ? "#188038" : l.color}"></div></div>
        <small style="color:#6b7385">${entries.length ? entries.length + " done" : "Not started"}${photos ? ` · 📷 ${photos}` : ""}</small></summary>
      ${rowsHtml}${entries.length ? "" : ""}<div style="margin-top:6px"><button class="btn" data-pgopen="${l.id}" style="min-height:34px;padding:4px 10px;font-size:13px">Open run ›</button></div></details>`;
  }).join("");
  const openState = new Set([...box.querySelectorAll("details")].filter(d => d.open).map(d => d.querySelector("[data-pgopen]").dataset.pgopen));
  const first = !box.querySelector("details");
  const cutNote = cut > since ? `<p style="font-size:14px;color:#6b7385;margin-top:0">Counting from ${fmtT(cut)}, when progress was last cleared.</p>` : "";
  box.innerHTML = (note ? `<p style="font-size:14px;color:#6b7385;margin-top:0">${esc(note)}</p>` : "") + cutNote + items +
    `<p style="font-size:13px;color:#6b7385">Updated ${fmtT(Date.now())}. Refreshes every minute. Photos are in the Google Sheet.</p>`;
  if (!first) box.querySelectorAll("details").forEach(d => { d.open = openState.has(d.querySelector("[data-pgopen]").dataset.pgopen); });
  box.querySelectorAll("[data-pgopen]").forEach(el => el.onclick = () => { $("#dlg").close(); ui.openList = el.dataset.pgopen; render(); fitList(getList(ui.openList)); });
}

// ---------- Routing: Mapbox (live traffic) first, then the two free servers, then Google Maps ----------
const ROUTERS = ["https://router.project-osrm.org", "https://routing.openstreetmap.de/routed-car"];
// Toll roads: avoided unless the driver turns on "Tolls" in Drive mode (kept on this phone)
const tollsOk = () => lsGet("routemaps:tolls") === true;
const noToll = path => tollsOk() ? path : path + (path.includes("?") ? "&" : "?") + "exclude=toll";
// Mapbox answers in the same shape as the free servers. Its live-traffic profile takes A→B routes (2 points), which is what Drive mode asks for.
const mbUrl = path => { const m = /^\/route\/v1\/driving\/([^?]+)\?(.*)$/.exec(path); if (!m || m[1].split(";").length !== 2) return "";
  const extra = /steps=true/.test(m[2]) ? "&voice_instructions=true&banner_instructions=true&voice_units=metric&annotations=congestion" : "";
  return "https://api.mapbox.com/directions/v5/mapbox/driving-traffic/" + m[1] + "?" + m[2] + extra + (tollsOk() ? "" : "&exclude=toll") + (window.__LANG === "es" ? "&language=es" : "") + "&access_token=" + MAPBOX_TOKEN; };
// Ask Mapbox first; the main free server joins after 1.5 s and the backup after 3 s (or straight away if Mapbox can't be used).
// First good answer wins and the rest are cancelled.
async function osrm(path, ms = 7000){
  const ctrls = [];
  const one = (url, delay, isMB) => new Promise((res, rej) => setTimeout(async () => {
    if (ctrls.done) return rej(new Error("done"));
    const c = new AbortController(); ctrls.push(c); const t = setTimeout(() => c.abort(), ms);
    try { const r = await fetch(url, isMB ? {signal: c.signal, referrerPolicy: "no-referrer-when-downgrade", credentials: "omit"} : {signal: c.signal});
      if (isMB && (r.status === 401 || r.status === 403)) MB_OFF = true;
      const j = await r.json(); clearTimeout(t);
      if (j.code === "Ok" && j.routes && j.routes.length){ if (isMB) j.src = "mapbox"; res(j); } else rej(new Error(j.code || "No route")); }
    catch(e){ clearTimeout(t); rej(e); }
  }, delay));
  const mb = !MB_OFF && MAPBOX_TOKEN ? mbUrl(path) : "", gap = mb ? 1500 : 0;
  const tries = (mb ? [one(mb, 0, true)] : []).concat(ROUTERS.map((b, i) => one(b + noToll(path), gap + i * 1500)));
  if (!tollsOk()) tries.push(one(ROUTERS[0] + path, gap + 4500));   // last resort if no toll-free route comes back
  try { const j = await Promise.any(tries); return j; }
  catch(e){ throw new Error("No route"); }
  finally { ctrls.done = true; ctrls.forEach(c => { try { c.abort(); } catch(e){} }); }
}
// Whole-run drive time, stops in order (cached per route shape)
const RUNT = lsGet("routemaps:runt") || {};
async function runTime(l){
  const st = navStops(l).filter(s => s.target); if (st.length < 2) return null;
  const key = st.map(s => s.target.lat.toFixed(4) + "," + s.target.lng.toFixed(4)).join(";");
  const old = RUNT[l.id] && RUNT[l.id].key === key ? RUNT[l.id] : null;
  if (old && (old.src !== "mapbox" ? MB_OFF : Date.now() - (old.t || 0) < 120 * 60000)) return old;   // traffic run time: refreshed at most every 2 hours
  let r = null;
  if (!MB_OFF) try { r = await runTimeMB(st); r.key = key; } catch(e){ r = null; }
  if (!r){ if (old) return old;
    const j = await osrm(`/route/v1/driving/${st.map(s => s.target.lng + "," + s.target.lat).join(";")}?overview=false`, 15000);
    r = {key, dur: j.routes[0].duration, dist: j.routes[0].distance, legs: j.routes[0].legs.map(x => x.duration), nums: st.map(s => s.num), t: Date.now()}; }
  RUNT[l.id] = r; lsSet("routemaps:runt", RUNT); return r;
}
// Mapbox live traffic takes 3 points per request, so the run goes in overlapping pieces (A-B-C, C-D-E, …), 4 at a time
async function runTimeMB(st){
  const pts = st.map(s => s.target.lng.toFixed(6) + "," + s.target.lat.toFixed(6)), parts = [];
  for (let i = 0; i < pts.length - 1; i += 2) parts.push(pts.slice(i, i + 3));
  const out = new Array(parts.length);
  for (let i = 0; i < parts.length; i += 4) await Promise.all(parts.slice(i, i + 4).map(async (pp, k) => {
    const r = await fetch("https://api.mapbox.com/directions/v5/mapbox/driving-traffic/" + pp.join(";") + "?overview=false&access_token=" + MAPBOX_TOKEN,
      {referrerPolicy: "no-referrer-when-downgrade", credentials: "omit"});
    if (r.status === 401 || r.status === 403) MB_OFF = true;
    const j = await r.json(); if (j.code !== "Ok" || !j.routes || !j.routes.length) throw new Error("no route");
    out[i + k] = j.routes[0]; }));
  const legs = out.flatMap(x => x.legs.map(g => g.duration));
  return {dur: out.reduce((a, x) => a + x.duration, 0), dist: out.reduce((a, x) => a + x.distance, 0), legs, nums: st.map(s => s.num), t: Date.now(), src: "mapbox"};
}
function showRunTime(l){
  runTime(l).then(r => { const el = $("#runTime"); if (!r || !el || ui.openList !== l.id) return;
    el.innerHTML = `⏱ About <b>${fmtTime(r.dur)}</b> of driving · ${fmtDist(r.dist)} for ${r.nums.length} stops in order <span style="color:#6b7385">(time on site not included)</span>`; el.style.display = "block"; }).catch(() => {});
}
function runLeft(etaToStop){
  const r = NAV.runt, s = curStop(); if (!r || !s) return null;
  const k = r.nums.indexOf(s.num); if (k < 0) return null;
  return etaToStop + r.legs.slice(k).reduce((a, b) => a + b, 0);
}

// ---------- "New version available": check the website every few minutes, offer a one-tap reload ----------
const APP_VER = "2026-12-31 zza";   // keep in step with the version shown in ☰ (the check reads that line from the website)
let verBusy = false, verShown = false;
async function checkUpdate(){
  if (verBusy || verShown || !/^https?:$/.test(location.protocol) || !navigator.onLine) return; verBusy = true;
  try {
    const r = await fetch(location.pathname + "?v=" + Date.now(), {cache: "no-store"}); if (!r.ok) return;
    const m = /App version (\d{4}-\d{2}-\d{2} [a-z0-9]+)/.exec(await r.text());
    if (m && m[1] !== APP_VER){
      // update by itself when nothing is in progress (no Drive mode, no open form, nothing being typed); otherwise offer the button
      let tried = ""; try { tried = sessionStorage.getItem("routemaps:updTo") || ""; } catch(e){}
      const ae = document.activeElement, typing = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName);
      const busy = (typeof NAV !== "undefined" && NAV.on) || ($("#dlg") && $("#dlg").open) || typing || document.visibilityState !== "visible";
      if (!busy && tried !== m[1]){ try { sessionStorage.setItem("routemaps:updTo", m[1]); } catch(e){} toast("Updating the app…", 2000);
        try { await fetch(location.pathname, {cache: "reload"}); } catch(e){}   // refresh the saved copy first, so the reload opens the new version
        setTimeout(() => location.reload(), 300); return; }
      showUpdate(m[1]);
    }
  } catch(e){} finally { verBusy = false; }
}
function showUpdate(v){
  if (verShown || document.getElementById("updBar")) return; verShown = true;
  const b = document.createElement("button"); b.id = "updBar"; b.type = "button";
  b.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:calc(14px + env(safe-area-inset-bottom));z-index:100000;background:#1D3F8C;color:#fff;border:0;border-radius:999px;padding:12px 18px;font:600 15px system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.3);max-width:92vw";
  b.textContent = "🔄 New version of the app — tap to update";
  b.onclick = () => { b.textContent = "Updating…"; try { sessionStorage.setItem("routemaps:updTo", v); } catch(e){} location.reload(); };
  document.body.appendChild(b);
}
window.__checkUpdate = checkUpdate;
// ⚡ Force update from the office: ask the script about once a minute; a newer stamp reloads the app (fresh app files + routes)
const FORCE_SEEN = "routemaps:forceSeen";
let forceWait = 0;
async function checkForce(){
  if (!logUrl() || !navigator.onLine || document.visibilityState !== "visible") return;
  let j = null; try { j = await apiCall({action: "app.ver"}, 10000); } catch(e){}
  if (!j || !j.ok) return;
  const f = +j.force || 0, seen = lsGet(FORCE_SEEN);
  if (seen == null){ lsSet(FORCE_SEEN, f); return; }   // first time on this phone: just remember it
  if (f > +seen) forceNow(f);
}
function forceNow(f){
  const ae = document.activeElement, typing = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName);
  const busy = (typeof NAV !== "undefined" && NAV.on) || ($("#dlg") && $("#dlg").open) || typing;
  if (busy){ if (!forceWait){ toast("⚡ The office sent an app update: it installs when you finish this", 4000); }
    clearTimeout(forceWait); forceWait = setTimeout(() => forceNow(f), 15000); return; }
  lsSet(FORCE_SEEN, f); toast("⚡ Updating the app…", 2000);
  (async () => { try { await fetch(location.pathname, {cache: "reload"}); } catch(e){}
    try { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map(r => r.update().catch(() => {}))); } catch(e){}
    setTimeout(() => location.reload(), 300); })();
}
setTimeout(checkForce, 6000); setInterval(checkForce, 60000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") setTimeout(checkForce, 1500); });
setTimeout(checkUpdate, 2500); setInterval(checkUpdate, 5 * 60 * 1000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkUpdate(); });

// ---------- Offline ----------
function registerSW(){
  if (!("serviceWorker" in navigator) || !(location.protocol === "https:" || location.hostname === "localhost") || !window.__FROM_SITE) return;
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
async function saveOffline(l){
  if (!window.__FROM_SITE || !navigator.serviceWorker || !navigator.serviceWorker.controller) return toast("Offline maps work on the website (east-west-disposal-services-ltd.github.io). Open it there and try again.", 4500);
  const pts = l.places.filter(hasLoc); if (!pts.length) return toast("This list has no pins");
  let s = Math.min(...pts.map(p => p.lat)), n = Math.max(...pts.map(p => p.lat)), w = Math.min(...pts.map(p => p.lng)), e = Math.max(...pts.map(p => p.lng));
  const pad = .01; s -= pad; n += pad; w -= pad; e += pad;
  const tx = (lng, z) => Math.floor((lng + 180) / 360 * 2 ** z);
  const ty = (lat, z) => Math.floor((1 - Math.log(Math.tan(toRad(lat)) + 1 / Math.cos(toRad(lat))) / Math.PI) / 2 * 2 ** z);
  const tiles = [];
  for (let z = 10; z <= 16; z++){
    const x0 = tx(w, z), x1 = tx(e, z), y0 = ty(n, z), y1 = ty(s, z), cnt = (x1 - x0 + 1) * (y1 - y0 + 1);
    if (tiles.length + cnt > 1500) break;
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`);
  }
  let done = 0; toast(`Saving ${tiles.length} map tiles for offline…`, 3000);
  const work = async () => { while (tiles.length){ const u = tiles.pop(); try { await fetch(u, {mode: "cors"}); } catch(e){} done++; if (done % 100 === 0) toast(`Saving map for offline… ${done}`, 1500); } };
  await Promise.all([work(), work(), work(), work()]);
  toast(`✓ ${l.name} saved for offline use (${done} map tiles).`, 4000);
}

// ---------- Last updated ----------
const fmtStamp = t => new Date(t).toLocaleString([], {month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit"});

function adminSignIn(){
  $("#dlgBody").innerHTML = `<h3>🔑 Admin Sign-In</h3>
    <p>Admins can change routes, pins and info on this device. Everyone else can view, drive and share only.</p>
    <form id="adForm"><input id="adPw" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Admin password" style="width:100%;box-sizing:border-box;font-size:17px;padding:11px 13px;border:1px solid var(--line);border-radius:10px">
    <p id="adErr" style="color:var(--danger);min-height:20px;margin:8px 0 0"></p>
    <footer><button class="btn" type="button" id="adCancel">Cancel</button><button class="btn primary" type="submit">Admin Sign-In</button></footer></form>`;
  const d = $("#dlg"); if (!d.open) d.showModal(); $("#adPw").focus();
  $("#adCancel").onclick = () => d.close();
  $("#adForm").onsubmit = async e => {
    e.preventDefault();
    let h = ""; try { h = await sha256hex(ADMIN_SALT + $("#adPw").value); } catch(err){}
    if (h !== ADMIN_HASH){ $("#adErr").textContent = "Wrong password."; $("#adPw").select(); return; }
    ADMIN = true; lsSet("routemaps:admin", ADMIN_HASH); d.close(); applyRole(); render({noFit: true});
    toast("Admin mode: you can edit. Use Menu → Publish to update the site.", 4000);
    askAdminWho();
  };
}

// ---------- header ----------
$("#mapTitle").onchange = e => commit(() => { S.title = e.target.value.trim() || "Route Maps"; });
$("#undoBtn").onclick = undo;
// Map or List: only one shows at a time (Drive mode always shows the map)
function setView(v){
  v = v === "map" ? "map" : "list";
  document.body.classList.toggle("mapcollapsed", v === "list"); document.body.classList.toggle("listcollapsed", v === "map");
  lsSet("routemaps:viewMode", v);
  document.querySelectorAll("#viewSeg [data-vm]").forEach(b => b.classList.toggle("on", b.dataset.vm === v));
  if (v === "map") setTimeout(() => map.invalidateSize(), 60);
}
function setMapHidden(h){ setView(h ? "list" : "map"); }
try { new ResizeObserver(() => { const c = map.getContainer(); if (c.offsetWidth && c.offsetHeight) map.invalidateSize({pan: false}); }).observe(map.getContainer()); } catch(e){}
document.querySelectorAll("#viewSeg [data-vm]").forEach(b => b.onclick = () => setView(b.dataset.vm));
setView(lsGet("routemaps:viewMode") || "list");
(function(){ // drag the bar under the map to make it taller or shorter (phone layout)
  // the list under the map always keeps at least ~230px, so a tall map can never squeeze it to one row
  const g = $("#mapGrip"), maxH = () => { const hd = ($("header") || {}).offsetHeight || 0; return Math.max(140, Math.min(innerHeight * 0.6, innerHeight - hd - 230)); };
  const setH = px => { const h = Math.max(120, Math.min(maxH(), px)); document.body.style.setProperty("--maph", Math.round(h) + "px"); return h; };
  const saved = +lsGet("routemaps:mapH"); if (saved) setH(saved);
  addEventListener("resize", () => { const cur = +lsGet("routemaps:mapH"); if (cur){ setH(cur); map.invalidateSize(); } });
  let y0 = 0, h0 = 0, dragging = false;
  g.addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); dragging = true; y0 = e.clientY; h0 = $(".mapwrap").getBoundingClientRect().height; g.setPointerCapture(e.pointerId); });
  g.addEventListener("pointermove", e => { if (!dragging) return; setH(h0 + e.clientY - y0); map.invalidateSize(); });
  const end = () => { if (!dragging) return; dragging = false; lsSet("routemaps:mapH", Math.round($(".mapwrap").getBoundingClientRect().height)); map.invalidateSize(); };
  g.addEventListener("pointerup", end); g.addEventListener("pointercancel", end);
  ["mousedown","touchstart","click","dblclick"].forEach(t => g.addEventListener(t, e => e.stopPropagation()));
})();
$("#lineToggle").onchange = e => commit(() => { S.showLines = e.target.checked; }, {view: true});
// Map pins (admin, this device only): off hides every stop pin and the route lines; crew locations and Drive mode stay
function applyPins(){
  const on = !ADMIN || lsGet("routemaps:pins") !== false;
  $("#pinToggle").checked = on; document.body.classList.toggle("nopins", !on);
  if (on){ if (!map.hasLayer(layer)) layer.addTo(map); } else if (map.hasLayer(layer)) map.removeLayer(layer);
}
$("#pinToggle").onchange = e => { lsSet("routemaps:pins", e.target.checked); applyPins(); };
applyPins(); applyUiPrefs();
document.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)){ e.preventDefault(); undo(); }
  if (e.key === "Escape" && ui.pick) endPick();
});
{ const tb = document.querySelector('[data-act="truck"]'); if (tb && IS_HELPER) tb.style.display = "none"; if (tb && window.__SECTION === "disposal") tb.textContent = "🚚 Truck"; const da = $("#dumpsAct"); if (da && window.__SECTION === "disposal") da.style.display = "";
  const ss = $("#saltSitesAct"); if (ss && (window.__SECTION || "snow") === "snow") ss.style.display = ""; }
{ const ca = $("#contactsAct"); if (ca && IS_DRIVER) ca.style.display = ""; }
// 🔔 Notifications (OneSignal): a phone follows its driver (a helper: the drivers they ride with) and gets a notification when the
// office changes their runs or orders, even with the app closed. iPhone: only once the app is on the home screen.
const PUSH = {app: "d4b0fe3d-48c1-47c8-8c92-11ee4db5593b", os: null, loading: null};
const pushOk = () => NATIVE ? !!((ACCESS && ACCESS.role === "crew" && (IS_DRIVER || IS_HELPER)) || ADMIN)
  : !!(window.__FROM_SITE && ((ACCESS && ACCESS.role === "crew" && (IS_DRIVER || IS_HELPER)) || ADMIN) && "serviceWorker" in navigator && "Notification" in window);
// ---------- Android app: notifications through Firebase Cloud Messaging (the website keeps using OneSignal) ----------
// The phone gets a token from Firebase, the Apps Script files it with the same people tags as the website, and sends to it.
// The app opens the live website, so @capacitor/core (which normally gives Capacitor.registerPlugin) isn't loaded:
// talk to the app's built-in plugins straight through the native bridge instead.
function capPlugin(name){
  const C = window.Capacitor; if (!C) return null;
  if (typeof C.registerPlugin === "function") try { return C.registerPlugin(name); } catch(e){}
  if (C.Plugins && C.Plugins[name] && typeof C.Plugins[name].addListener === "function") return C.Plugins[name];
  if (typeof C.nativePromise !== "function") return null;
  return new Proxy({}, {get: (_, m) => {
    if (m === "then") return undefined;
    if (m === "addListener") return (ev, cb) => { const id = C.nativeCallback(name, "addListener", {eventName: ev}, cb);
      const h = {remove: () => C.nativePromise(name, "removeListener", {callbackId: id, eventName: ev})}; const pr = Promise.resolve(h); pr.remove = h.remove; return pr; };
    return (opts, cb) => typeof cb === "function" ? Promise.resolve(C.nativeCallback(name, String(m), opts || {}, cb)) : C.nativePromise(name, String(m), opts || {});
  }});
}
const NPUSH = {p: null, perm: "default", token: null, ready: false};
const npPlugin = () => NPUSH.p || (NATIVE ? (NPUSH.p = capPlugin("PushNotifications")) : null);
const npMsg = n => ({title: (n && (n.title || (n.data || {}).title)) || "East-West", body: (n && (n.body || (n.data || {}).body)) || ""});
async function npInit(){
  const P = npPlugin(); if (!P) return null;
  if (!NPUSH.ready){ NPUSH.ready = true;
    try { await P.createChannel({id: "alerts", name: "Office alerts", description: "Run and order changes from the office", importance: 5, visibility: 1, vibration: true}); } catch(e){}
    try {
      P.addListener("registration", t => { NPUSH.token = t && t.value; npSend(false); });
      P.addListener("registrationError", e => { console.warn("[push]", e && e.error); NPUSH.err = "Firebase: " + String((e && e.error) || "registration failed").slice(0, 120); });
      P.addListener("pushNotificationReceived", n => pushBig(npMsg(n)));                     // app open: full-screen message
      P.addListener("pushNotificationActionPerformed", a => pushBig(npMsg(a && a.notification)));   // tapped from the phone's notifications
    } catch(e){}
  }
  try { const st = await P.checkPermissions(); NPUSH.perm = st.receive === "granted" ? "granted" : st.receive === "denied" ? "denied" : "default"; } catch(e){}
  return P;
}
async function npSend(test){
  if (!NPUSH.token) return null;
  let j = null; try { j = await apiCall({action: "fcm.reg", token: NPUSH.token, pin: ACCESS && ACCESS.pin || undefined, key: CREW_PW || undefined,
    admin: isAdminNow() && !(ACCESS && ACCESS.role === "crew") ? window.__ADMIN_PW || undefined : undefined, lang: lsGet("routemaps:lang") === "es" ? "es" : "en", test: test ? 1 : 0}, 20000); } catch(e){}
  if (j && j.ok){ lsSet("routemaps:pushOn", Date.now()); NPUSH.err = ""; } else NPUSH.err = "server: " + ((j && j.error) || "no answer");
  return j;
}
async function npTurnOn(){
  NPUSH.err = "";
  const P = await npInit(); if (!P){ NPUSH.err = "app: notifications part missing"; return false; }
  const st = await P.requestPermissions().catch(e => { NPUSH.err = "permission: " + String((e && e.message) || e).slice(0, 100); return {receive: "denied"}; });
  NPUSH.perm = st.receive === "granted" ? "granted" : "denied";
  if (NPUSH.perm !== "granted") return false;
  try { await P.register(); } catch(e){ NPUSH.err = "register: " + String((e && e.message) || e).slice(0, 120); return false; }
  for (let i = 0; i < 80 && !NPUSH.token && !NPUSH.err; i++) await new Promise(r => setTimeout(r, 250));   // first sign-up with Google can take a while
  if (!NPUSH.token){ if (!NPUSH.err) NPUSH.err = "no reply from Google (20 s)"; return false; }
  const j = await npSend(false); return !!(j && j.ok);
}
const pushPerm = () => NATIVE ? NPUSH.perm : (window.Notification ? Notification.permission : "denied");
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isHomeApp = () => (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
function pushSdk(){
  if (PUSH.loading) return PUSH.loading;
  PUSH.loading = new Promise((res, rej) => {
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async OS => {
      try { await OS.init({appId: PUSH.app, safari_web_id: "web.onesignal.auto.45da02f8-0e2a-491b-9d85-c6fbaf55a283",
          serviceWorkerPath: "salt-route-maps/sw.js", serviceWorkerParam: {scope: "/salt-route-maps/"}, autoResubscribe: true});
        PUSH.os = OS; res(OS);
        // with the app open: the message takes over the screen instead of a small banner
        try { OS.Notifications.addEventListener("foregroundWillDisplay", ev => { try { ev.preventDefault(); } catch(e){} pushBig(ev.notification); }); } catch(e){}
        // tapped from the phone's notifications: open the app straight onto the full message
        try { OS.Notifications.addEventListener("click", ev => pushBig(ev.notification)); } catch(e){}
      } catch(e){ rej(e); } });
    const sc = document.createElement("script"); sc.src = "https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js"; sc.defer = true;
    sc.onerror = () => rej(new Error("sdk")); document.head.appendChild(sc);
    setTimeout(() => rej(new Error("timeout")), 20000);
  });
  PUSH.loading.catch(() => { PUSH.loading = null; });
  return PUSH.loading;
}
// Full-screen message (big text, vibrates) for a notification that arrives while the app is open or was tapped
function pushBig(n){
  if (!n) return;
  try { if (/runs? updated|orders updated|route updated|rutas? de sal actualizadas|órdenes .* actualizadas|ruta comercial actualizada/i.test(String(n.title || "")))
    setTimeout(() => { if (isDispLike()) runsBar("🔄 Your orders were updated"); else { refreshAccess(); runsBar("🔄 The office updated your runs"); } }, 300); } catch(e){}
  let title = n.title || "", body = n.body || "", from = "";
  // who it's from: "From Wayne · title" (office messages), else the matching bulletin post, else the office
  const m = /^From (.+?)(?: · (.*))?$/.exec(title); if (m){ from = m[1]; title = m[2] || ""; }
  if (!from) try { const hit = Object.values(BUL.docs || {}).filter(x => x && x.msg && x.msg.trim() === body.trim() && Date.now() - (x.t || 0) < 3600e3).sort((a, b) => b.t - a.t)[0];
    if (hit) from = hit.from || (hit.k === "a" ? "the office" : "Crew"); } catch(e){}
  if (!from) from = "the office";
  if (!title) title = "New message";
  let ov = $("#pushBig"); if (ov) ov.remove();
  ov = document.createElement("dialog"); ov.id = "pushBig";   // a modal dialog sits above everything, even other open dialogs
  ov.style.cssText = "position:fixed;inset:0;width:100vw;height:100dvh;max-width:none;max-height:none;margin:0;border:0;box-sizing:border-box;z-index:5000;background:#14306E;color:#fff;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;padding:calc(24px + env(safe-area-inset-top)) 22px calc(24px + env(safe-area-inset-bottom));gap:18px";
  ov.innerHTML = `<div style="font-size:64px;line-height:1">🔔</div>
    <div style="font:700 20px/1.3 system-ui,sans-serif;max-width:640px;background:#ffffff22;border-radius:999px;padding:8px 18px">From: ${esc(from)}</div>
    <div style="font:800 30px/1.2 system-ui,sans-serif;max-width:640px">${esc(title)}</div>
    <div style="font:500 22px/1.45 system-ui,sans-serif;max-width:640px;white-space:pre-wrap;overflow:auto;max-height:50vh">${esc(body)}</div>
    <button type="button" id="pushBigOk" style="margin-top:10px;min-width:220px;min-height:60px;border:0;border-radius:16px;background:#fff;color:#14306E;font:800 22px system-ui,sans-serif">OK</button>`;
  document.body.appendChild(ov); try { ov.showModal(); } catch(e){ ov.setAttribute("open", ""); }
  ov.addEventListener("cancel", e => { e.preventDefault(); ov.remove(); });
  try { navigator.vibrate && navigator.vibrate([400, 150, 400, 150, 400]); } catch(e){}
  $("#pushBigOk").onclick = () => { try { ov.close(); } catch(e){} ov.remove(); };
}
window.__pushBig = pushBig;
// Tag this phone with the driver ids it should hear about (and drop old ones)
async function pushTag(test){
  if (NATIVE){ if (!NPUSH.token){ await npInit(); try { await npPlugin().register(); } catch(e){} for (let i = 0; i < 20 && !NPUSH.token; i++) await new Promise(r => setTimeout(r, 300)); } return npSend(test); }
  const OS = await pushSdk();
  if (ADMIN && !(ACCESS && ACCESS.role === "crew")){   // office phones: missed time-priority stop alerts
    try { await OS.User.addTags({office: "1"}); } catch(e){}
    lsSet("routemaps:pushOn", Date.now()); return {ok: true, ids: [], test: test ? "admin" : undefined};
  }
  let j = null; try { j = await apiCall({action: "push.ids", pin: ACCESS.pin, test: test ? 1 : 0}, 20000); } catch(e){}
  if (!j || !j.ids) return j;
  const want = {}; j.ids.forEach(id => want["d_" + id] = "1"); (j.me || []).forEach(t => want[t] = "1");   // d_: their driver's run changes · p_: messages to this person
  let have = {}; try { have = (await OS.User.getTags()) || {}; } catch(e){}
  const drop = Object.keys(have).filter(k => /^(d_|p_)/.test(k) && !(k in want));
  try { if (drop.length) await OS.User.removeTags(drop); await OS.User.addTags(want); } catch(e){}
  lsSet("routemaps:pushOn", Date.now());
  return j;
}
async function pushTurnOn(){
  if (NATIVE) return npTurnOn();
  const OS = await pushSdk();
  const ok = await OS.Notifications.requestPermission().then(() => OS.Notifications.permission).catch(() => false);
  if (!ok) return false;
  await pushTag(false);
  return true;
}
async function pushUntag(){
  if (NATIVE){ if (NPUSH.token) try { await apiCall({action: "fcm.unreg", token: NPUSH.token}, 8000); } catch(e){} localStorage.removeItem("routemaps:pushOn"); return; }
  if (!PUSH.os) return;
  try { const have = (await PUSH.os.User.getTags()) || {}, d = Object.keys(have).filter(k => /^(d_|p_|office$)/.test(k)); if (d.length) await PUSH.os.User.removeTags(d); } catch(e){}
  localStorage.removeItem("routemaps:pushOn");
}
function openNotify(auto){
  if (!pushOk()) return toast("Notifications work on the website, for drivers and helpers.", 4000);
  const d = $("#dlg"), perm = pushPerm();
  const done = () => { lsSet("routemaps:pushAsked", Date.now()); d.close(); };
  if (isIOS() && !isHomeApp()){
    $("#dlgBody").innerHTML = `<h3>🔔 Notifications</h3><p>On iPhone, notifications only work from the app on your home screen.</p>
      <p>Tap <b>Share</b> <span style="font-size:18px">⎋</span> at the bottom of Safari, then <b>Add to Home Screen</b>. Open the app from the new icon and turn notifications on there.</p>
      <footer><button class="btn primary" id="nfOk">OK</button></footer>`;
    if (!d.open) d.showModal(); $("#nfOk").onclick = done; return;
  }
  if (perm === "denied"){
    $("#dlgBody").innerHTML = `<h3>🔔 Notifications are blocked</h3><p>This phone blocked notifications for the app. Turn them on in the phone's settings (${NATIVE ? "Settings → Apps → East-West → Notifications" : "Settings → Notifications, or the site settings in Chrome"}), then come back here.</p>
      <footer><button class="btn primary" id="nfOk">OK</button></footer>`;
    if (!d.open) d.showModal(); $("#nfOk").onclick = done; return;
  }
  const on = perm === "granted" && lsGet("routemaps:pushOn"), office = ADMIN && !(ACCESS && ACCESS.role === "crew");
  $("#dlgBody").innerHTML = `<h3>🔔 Notifications</h3>
    <p>${office ? (on ? "✅ Office alerts are on for this phone. You'll be told when a stop with a deadline in its notes (\"by 7am\") isn't done in time."
                      : "Get an alert on this phone when a stop with a deadline in its notes (\"by 7am\") isn't done in time.")
       : on ? "✅ Notifications are on. You'll get one when the office changes your runs or orders, even with the app closed."
             : "Get a notification when the office changes your runs or orders, even with the app closed."}</p>
    <p id="nfMsg" style="min-height:20px;color:#6b7385;font-size:14px"></p>
    <footer>${on ? `${office ? "" : `<button class="btn" id="nfTest">Send me a test</button>`}<button class="btn primary" id="nfOk">Close</button>`
                 : `<button class="btn" id="nfNo">${auto ? "Not now" : "Cancel"}</button><button class="btn primary" id="nfOn">🔔 Turn on</button>`}</footer>`;
  if (!d.open) d.showModal();
  const msg = t => { const m = $("#nfMsg"); if (m) m.textContent = t; };
  if ($("#nfNo")) $("#nfNo").onclick = done;
  if ($("#nfOk")) $("#nfOk").onclick = done;
  if ($("#nfOn")) $("#nfOn").onclick = async () => {
    $("#nfOn").disabled = true; msg("Turning on…");
    let ok = false; try { ok = await pushTurnOn(); } catch(e){}
    if (!d.open) return;
    if (ok){ lsSet("routemaps:pushAsked", Date.now()); toast("🔔 Notifications are on", 3000); openNotify(); }
    else { $("#nfOn").disabled = false; msg(pushPerm() === "denied" ? "Notifications were blocked. Turn them on in the phone's settings." : "Couldn't turn them on. Check your signal and try again." + (NATIVE && NPUSH.err ? " (" + NPUSH.err + ")" : "")); }
  };
  if ($("#nfTest")) $("#nfTest").onclick = async () => {
    $("#nfTest").disabled = true; msg("Sending…");
    let j = null; try { j = await pushTag(true); } catch(e){}
    msg(j && j.test === "sent" ? "Sent. It should show up in a few seconds." : j && j.error === "wait" ? "Wait a minute before sending another test." : "Couldn't send the test (" + ((j && (j.test || j.error)) || "no signal") + ").");
    setTimeout(() => { const b = $("#nfTest"); if (b) b.disabled = false; }, 4000);
  };
}
// On start: keep the tags fresh where notifications are on; otherwise offer them once (after sign-in has settled)
async function initPush(){
  if (!pushOk()) return;
  const na = $("#notifyAct"); if (na) na.style.display = "";
  if (NATIVE) await npInit();
  if (pushPerm() === "granted" && (lsGet("routemaps:pushOn") || NATIVE)){ setTimeout(() => pushTag(false).catch(() => {}), 8000); return; }
  if (pushPerm() === "default" && !ADMIN && !lsGet("routemaps:pushAsked") && (!isIOS() || isHomeApp()))
    setTimeout(() => { if (!$("#dlg").open && !(typeof NAV !== "undefined" && NAV.on)) openNotify(true); }, 15000);
}
// ---------- 🏭 Dump Locations (Disposal): from the dispatch Dump Sites list; hours looked up online Dec 11, 2026 (not the dispatch notes) ----------
const NOHRS = "Hours not published online. Call before going.";
const DUMPS = [
  {n: "Bermondsey T.S.", a: "188 Bermondsey Rd, North York", p: "416-392-3133", lat: 43.720688, lng: -79.320152, h: ["Mon 6 AM – Fri 9 PM: open 24 hrs (pause 11:30 PM–12 AM)", "Sat 7 AM – 12:30 PM", "Sun closed"], w: "City notice: closed to the public from Dec 9 until further notice (scale replacement).", s: "toronto.ca"},
  {n: "Bowes/Draglam", a: "401 Bowes Rd, Concord", p: "416-840-4646", lat: 43.81295, lng: -79.494278, h: [NOHRS]},
  {n: "Cascades Etob", a: "66 Shorncliffe Rd, Etobicoke", p: "416-231-2525", lat: 43.627563, lng: -79.542831, h: [NOHRS]},
  {n: "Cascades Scar", a: "30 Thornmount Dr, Toronto", p: "416-281-6548 x62102", lat: 43.808094, lng: -79.197563, h: [NOHRS]},
  {n: "CMI Scrap Metal", a: "129 Fenmar Dr, North York", p: "416-642-7262", lat: 43.759544, lng: -79.550117, h: ["Public yard open Mon – Sat (times not published). Call before going."], s: "scrapmonster.com"},
  {n: "Commissioners T.S.", a: "400 Commissioners St, Toronto", p: "416-392-2292", lat: 43.651611, lng: -79.338982, h: ["Mon – Fri 6 AM – 6 PM", "Sat & Sun closed"], s: "toronto.ca"},
  {n: "Dirt Boyz", a: "14547 ON-48, Whitchurch-Stouffville", p: "905-642-1441", lat: 44.019753, lng: -79.293449, h: [NOHRS]},
  {n: "Disco Transfer Station", a: "120 Disco Rd, Etobicoke", p: "416-392-2292", lat: 43.701832, lng: -79.602852, h: ["Mon – Fri 6 AM – 6 PM", "Sat & Sun closed"], s: "toronto.ca"},
  {n: "GFL Mavis", a: "3575 Mavis Rd, Mississauga", p: "905-279-5122", lat: 43.57774, lng: -79.648727, h: ["Mon – Fri open 24 hrs", "Sat 7 AM – 2 PM", "Sun closed"], w: "From the site's provincial approval; call to confirm.", s: "ero.ontario.ca"},
  {n: "GFL Unwin", a: "400 Unwin Ave, Toronto", p: "416-469-5191", lat: 43.644924, lng: -79.336731, h: ["Listed 4 AM – 8 PM (directory listing)"], w: "Weekend hours not published; call to confirm.", s: "localmint.com"},
  {n: "Hymus Yard", a: "201 Hymus Rd, Toronto", p: "416-691-2626", lat: 43.720345, lng: -79.280907, h: [], bare: true},
  {n: "Ingram T.S.", a: "50 Ingram Dr, North York", p: "416-392-2489", lat: 43.701591, lng: -79.471443, h: ["Mon 6 AM – Sat 12:30 PM: open 24 hrs (pause 11:30 PM–12 AM)", "Sun closed"], s: "toronto.ca"},
  {n: "Leferink Transfer", a: "57 Armstrong Ave, Georgetown", p: "905-877-1420", lat: 43.656429, lng: -79.903648, h: ["Mon – Fri 8 AM – 4:30 PM", "Sat 9 AM – 3 PM", "Sun closed"], s: "hipinfo.ca"},
  {n: "Maple Transfer", a: "10525 Keele St, Vaughan", p: "905-832-9334", lat: 43.868111, lng: -79.513756, h: [NOHRS]},
  {n: "McPherson/UPAK", a: "1740 McPherson Ct, Pickering", p: "416-675-3700 x259", lat: 43.823254, lng: -79.059135, h: [NOHRS]},
  {n: "Mini Millennium", a: "2440 Beryl Rd, Oakville", p: "800-908-2720", lat: 43.491673, lng: -79.645325, h: [NOHRS]},
  {n: "Newmarket/Miller", a: "112 Bales Dr E, East Gwillimbury", p: "905-830-5623", lat: 44.0756, lng: -79.396049, h: ["Mon – Fri 6 AM – 5 PM", "Sat, Sun & holidays closed"], w: "Miller says this site isn't open to the public; third parties call 905-475-6356.", s: "millerwaste.ca"},
  {n: "Scarborough T.S.", a: "1 Transfer Pl, Scarborough", p: "416-392-3019", lat: 43.796207, lng: -79.242645, h: ["Mon – Fri 6 AM – 6 PM", "Sat 7 AM – 12:30 PM", "Sun closed"], s: "toronto.ca"},
  {n: "Sejj Environmental", a: "117 Toryork Dr, North York", p: "416-748-3606 x129", lat: 43.756451, lng: -79.551872, h: ["Mon – Fri 6 AM – 12 AM", "Sat 6 AM – 3 PM", "Sun closed"], s: "scrapmonster.com"},
  {n: "Strada Aggregates - Ajax", a: "81 Notion Rd, Ajax", p: "905-686-4539", lat: 43.84494, lng: -79.062111, h: ["Mon – Fri 6:30 AM – 5 PM", "Sat 7 AM – 12 PM"], w: "Company-wide hours; call to confirm this yard.", s: "scrapmonster.com"},
  {n: "Strada Aggregates - Brampton", a: "120 Wentworth Ct, Brampton", p: "905-793-3275", lat: 43.744999, lng: -79.663254, h: ["Mon – Fri 6:30 AM – 5 PM", "Sat 7 AM – 12 PM"], w: "Company-wide hours; call to confirm this yard.", s: "scrapmonster.com"},
  {n: "Strada Aggregates - Vaughan", a: "1667 Creditstone Rd, Concord", p: "905-303-8669", lat: 43.82962, lng: -79.518211, h: ["Mon – Fri 6:30 AM – 5 PM", "Sat 7 AM – 12 PM"], w: "Company-wide hours; call to confirm this yard.", s: "scrapmonster.com"},
  {n: "Tidemore/UPAK", a: "34 Tidemore Ave, Etobicoke", p: "416-675-3700 x281", lat: 43.712654, lng: -79.58461, h: [NOHRS]},
  {n: "Turcott/Miller", a: "300 Rodick Rd, Markham", p: "905-475-6356", lat: 43.834393, lng: -79.348137, h: ["Mon – Fri 7 AM – 7 PM", "Sat 8 AM – 5 PM", "Sun 10 AM – 3 PM", "Holidays 7 AM – 2 PM"], s: "millerwaste.ca"},
  {n: "Victoria Park", a: "3350 Victoria Park Ave, Toronto", p: "416-392-3025", lat: 43.803066, lng: -79.337151, h: ["Mon – Fri 6 AM – 6 PM", "Sat & Sun closed"], s: "toronto.ca"},
  {n: "Waste Connection", a: "650 Creditstone Rd, Vaughan", p: "905-669-1900", lat: 43.805614, lng: -79.520828, h: [NOHRS]},
  {n: "Wentworth/Draglam", a: "98 Wentworth Ct, Brampton", p: "416-840-4646", lat: 43.745464, lng: -79.665138, h: [NOHRS]},
  {n: "York1 Medulla", a: "63a Medulla Ave, Etobicoke", p: "416-239-9300", lat: 43.625259, lng: -79.546402, h: ["Mon – Fri 1 AM – 6 PM", "Sat 7 AM – 1 PM", "Sun closed"], s: "york1.com"},
  {n: "York1 Millwick", a: "48 Millwick Dr, Toronto", p: "416-688-4747", lat: 43.758991, lng: -79.560349, h: ["Mon – Fri 5 AM – 6 PM", "Sat 6 AM – 1 PM", "Sun closed"], s: "york1.com"},
  {n: "York1 Nugget", a: "300 Nugget Ave, Scarborough", p: "416-297-8697", lat: 43.79641, lng: -79.250923, h: ["Mon – Fri 6 AM – 6 PM", "Sat 6 AM – 1 PM", "After hours: Sun 9 PM – 12 AM, Mon – Fri 12 AM – 6 AM"], s: "york1.com"},
  {n: "York1 Warren (Whitby)", a: "113 Warren Rd, Whitby", p: "416-688-4747", lat: 43.878216, lng: -78.917786, h: ["Mon – Fri 5 AM – 6 PM", "Sat 7 AM – 12 PM", "Sun closed"], s: "york1.com"}
];
const dumpPhoto = d => `https://api.mapbox.com/styles/v1/mapbox/satellite-streets-v12/static/pin-l+e8710a(${d.lng},${d.lat})/${d.lng},${d.lat},16.3,0/600x260@2x?access_token=${MAPBOX_TOKEN}`;
const dumpDrive = d => `https://www.google.com/maps/dir/?api=1&destination=${d.lat},${d.lng}&travelmode=driving`;
// 🧂 Salt Depot (Snow → Menu): The Salt Depot's yards, from saltdepot.ca/locations (checked Dec 14, 2026).
// The site lists no hours per yard: winter switchboard is 24/7 and they ask you to call for each yard's operating hours.
const SD_MAIN = "905-479-1177";
const SALT_SITES = [
  {n: "Markham (Head Office)", a: "2745 14th Ave, Markham, ON L3R 0H9", p: SD_MAIN, p2: "416-399-2006"},
  {n: "Woodbridge", a: "8001B Jane St, Woodbridge, ON", p: SD_MAIN},
  {n: "Toronto · Scarborough", a: "477 Brimley Rd, Scarborough, ON", p: SD_MAIN},
  {n: "Toronto · Ingram Dr", a: "47 Ingram Dr, Toronto, ON", note: "Operated by Toronto Stone Supply", p: SD_MAIN},
  {n: "Mississauga", a: "1250 Shawson Dr, Mississauga, ON", p: SD_MAIN},
  {n: "Newmarket", a: "71 Forhan Ave, Newmarket, ON", p: SD_MAIN},
  {n: "Kettleby", a: "17525 Jane St, Kettleby, ON", note: "Entrance on Davis Drive", p: SD_MAIN},
  {n: "Ajax", a: "57 Notion Rd, Ajax, ON", p: SD_MAIN},
  {n: "Burlington", a: "1150 Heritage Rd, Burlington, ON L7L 4X9", note: "Operated by Legends Landscape Supply", p: "905-336-3369", pn: "Legends", p2: SD_MAIN},
];
async function openSaltSites(){
  const d = $("#dlg"), tel = x => "tel:" + x.replace(/[^\d+]/g, ""), call = (num, lab) => `<a class="btn" href="${tel(num)}" style="flex:1 1 130px;min-height:46px;text-decoration:none;justify-content:center;color:inherit;font-weight:700">📞 ${lab ? esc(lab) + " " : ""}${esc(num)}</a>`;
  const card = (x, i) => `<div style="border:1px solid var(--line);border-radius:14px;padding:10px 12px;margin:10px 0;background:var(--card,#fff)">
      <b style="font-size:17px">${i + 1}. ${esc(x.n)}</b>
      <div style="color:#3c4043;margin:4px 0 0">${esc(x.a)}</div>
      ${x.note ? `<div style="font-size:14px;color:#7a4f01;margin-top:4px">ℹ️ ${esc(x.note)}</div>` : ""}
      <div style="font-size:14px;line-height:1.45;margin-top:4px">🕒 Winter: 24/7 switchboard · call for this yard's hours</div>
      <a class="btn" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(x.a)}" target="_blank" rel="noopener" style="margin-top:10px;width:100%;box-sizing:border-box;justify-content:center;min-height:46px;background:#1F4FB4;border-color:#1F4FB4;color:#fff;font-weight:700;text-decoration:none">🚗 Drive</a>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">${call(x.p, x.pn)}${x.p2 ? call(x.p2, x.pn ? "Salt Depot" : "") : ""}</div>
    </div>`;
  $("#dlgBody").innerHTML = `<h3><span class="saltico" style="vertical-align:-3px"></span>Salt Depot</h3>
    <div tabindex="-1" style="max-height:66vh;overflow:auto;outline:none;border:0">${SALT_SITES.map(card).join("")}
      <small style="display:block;color:#9aa0a6;margin:4px 0 8px">From saltdepot.ca/locations, checked Dec 14, 2026. Yard hours vary: call the switchboard.</small></div>
    <footer><button class="btn" id="ssClose">Close</button></footer>`;
  if (!d.open) d.showModal(); $("#ssClose").onclick = () => d.close();
}
async function openDumps(){
  const d = $("#dlg"), fld = "width:100%;box-sizing:border-box;font-size:16px;padding:9px 11px;border:1px solid var(--line);border-radius:10px";
  let here = null;
  const card = (x) => { const km = here ? hav(here, [x.lat, x.lng]) / 1000 : null;
    return `<div data-q="${esc((x.n + " " + x.a).toLowerCase())}" style="border:1px solid var(--line);border-radius:14px;overflow:hidden;margin:10px 0;background:var(--card,#fff)">
      ${x.bare ? "" : `<img src="${esc(dumpPhoto(x))}" alt="Aerial photo of ${esc(x.n)}" loading="lazy" style="display:block;width:100%;height:130px;object-fit:cover;background:#dfe5ee" onerror="this.style.display='none'">`}
      <div style="padding:10px 12px">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start"><b style="font-size:17px">${esc(x.n)}</b>${km != null ? `<small style="white-space:nowrap;color:#6b7385">${km < 10 ? km.toFixed(1) : Math.round(km)} km</small>` : ""}</div>
        <div style="color:#3c4043;margin:2px 0 6px">${esc(x.a)}</div>
        ${x.h.length ? `<div style="font-size:14px;line-height:1.45">${x.h.map(t => `🕒 ${esc(t)}`).join("<br>")}</div>` : ""}
        ${x.w ? `<div style="font-size:13px;color:#b06000;margin-top:4px">⚠️ ${esc(x.w)}</div>` : ""}
        <div style="display:flex;gap:8px;margin-top:10px">
          <a class="btn" href="${esc(dumpDrive(x))}" target="_blank" rel="noopener" style="flex:1;justify-content:center;min-height:46px;background:#1F4FB4;border-color:#1F4FB4;color:#fff;font-weight:700;text-decoration:none">🚗 Drive</a>
          <a class="btn" href="tel:${esc(x.p.replace(/\s*x.*$/i, "").replace(/[^\d+]/g, ""))}" style="min-height:46px;text-decoration:none">📞 ${esc(x.p)}</a></div>
        ${x.s ? `<small style="display:block;color:#9aa0a6;margin-top:6px">Hours from ${esc(x.s)}, checked Dec 11, 2026</small>` : ""}
      </div></div>`; };
  const draw = () => {
    const list = here ? DUMPS.slice().sort((a, b) => hav(here, [a.lat, a.lng]) - hav(here, [b.lat, b.lng])) : DUMPS;
    $("#dmList").innerHTML = list.map(card).join("");
    const q = $("#dmQ").value.trim().toLowerCase(); if (q) $("#dmQ").oninput();
  };
  $("#dlgBody").innerHTML = `<h3>🏭 Dump Locations</h3>
    <input id="dmQ" type="search" placeholder="🔍 Search name or address" style="${fld};margin-bottom:4px">
    <small id="dmSort" style="color:#6b7385">A–Z · finding your location to sort by distance…</small>
    <div id="dmList" style="max-height:62vh;overflow:auto;margin-top:4px"></div>
    <footer><button class="btn" id="dmClose">Close</button></footer>`;
  if (!d.open) d.showModal(); $("#dmClose").onclick = () => d.close();
  $("#dmQ").oninput = () => { const q = $("#dmQ").value.trim().toLowerCase(); $("#dmList").querySelectorAll("[data-q]").forEach(x => x.style.display = !q || x.dataset.q.includes(q) ? "" : "none"); };
  draw();
  try {
    const pos = await new Promise((res, rej) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(res, rej, {maximumAge: 600000, timeout: 6000}) : rej());
    if (!d.open || !$("#dmList")) return;
    here = [pos.coords.latitude, pos.coords.longitude]; draw(); $("#dmSort").textContent = "Nearest first";
  } catch(e){ const s = $("#dmSort"); if (s) s.textContent = "A–Z"; }
}
// 📇 Crew contacts: drivers with routes assigned can reach the other drivers and helpers
async function openContacts(){
  if (!IS_DRIVER || !ACCESS || !ACCESS.pin) return;
  $("#dlgBody").innerHTML = `<h3>📞 Crew</h3><p>Loading…</p><footer><button class="btn" id="ccClose">Close</button></footer>`;
  const d = $("#dlg"); if (!d.open) d.showModal(); $("#ccClose").onclick = () => d.close();
  let j = null; try { j = await apiCall({action: "crew.directory", pin: ACCESS.pin, section: window.__SECTION || "snow"}); } catch(e){}
  if (!d.open) return;
  const body = $("#dlgBody").querySelector("p");
  if (!j || !j.ok){ body.textContent = j && j.error === "Unknown action" ? "Crew contacts need the updated Google script. Ask the office to publish the new version." : "Couldn't load the contacts. Check your signal and try again."; return; }
  if (!j.assigned){ body.textContent = "Crew contacts show up once the office assigns you routes."; return; }
  const ppl = j.people || [], fld = "width:100%;box-sizing:border-box;font-size:16px;padding:9px 11px;border:1px solid var(--line);border-radius:10px";
  const fmt = n => n.length === 10 ? `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}` : n;
  $("#dlgBody").innerHTML = `<h3>📞 Crew</h3>
    <input id="ccQ" type="search" placeholder="🔍 Search name or truck" style="${fld};margin-bottom:8px">
    <div id="ccList" style="max-height:55vh;overflow:auto">${ppl.map(p => `<div data-q="${esc((p.name + " " + p.kind + " " + (p.with || "") + " " + (p.truck || "") + " " + p.phone).toLowerCase())}" style="border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin:6px 0;display:flex;gap:10px;align-items:center">
      <div style="flex:1;min-width:0"><b>${esc(p.name)}</b><small style="display:block;color:#6b7385">${p.kind === "Helper" ? "👷 Helper" + (p.with ? " · rides with " + esc(p.with) : "") : "🚚 Driver" + (p.truck ? " · truck " + esc(p.truck) : "")} · ${esc(fmt(p.phone))}</small></div>
      <a class="btn" href="tel:+1${esc(p.phone)}" style="min-height:40px;text-decoration:none">📞</a><a class="btn" href="sms:+1${esc(p.phone)}" style="min-height:40px;text-decoration:none">💬</a></div>`).join("") || `<p style="color:#6b7385">No phone numbers saved yet.</p>`}</div>
    <footer><button class="btn" id="ccClose">Close</button></footer>`;
  $("#ccClose").onclick = () => d.close();
  $("#ccQ").oninput = () => { const q = $("#ccQ").value.trim().toLowerCase(); $("#ccList").querySelectorAll("[data-q]").forEach(x => x.style.display = !q || x.dataset.q.includes(q) ? "" : "none"); };
}
// 📊 Dashboard inside the app (admins): the dashboard page opens in a full-screen panel, no Google sign-in needed
let DASH_URL = ADMIN ? (lsGet("routemaps:dashurl") || null) : null;   // remembered on admin phones, so the passcode isn't needed again
// the dashboard's private link, always straight from the office script (never a saved answer: its key can be replaced)
async function dashLink(){
  const ak = await getAdminKeys(); if (!ak) return null;
  try { return await apiCall({action: "dash.link", admin: ak.pw}); } catch(e){ return {ok: false, error: "offline"}; }
}
async function openDash(){
  if (!ADMIN) return;
  { const dd = $("#dlg"); if (dd.open) dd.close(); }
  let pane = $("#dashPane");
  if (!pane){
    pane = document.createElement("div"); pane.id = "dashPane";
    pane.style.cssText = "position:fixed;inset:0;z-index:3000;background:#fff;display:flex;flex-direction:column";
    pane.style.paddingTop = "env(safe-area-inset-top)"; pane.style.background = "#14306E";
    pane.innerHTML = `<div id="dashTop"><button class="btn" id="dashLive">⚡ Live Dashboard</button><button class="btn" id="dashClose">✕ Close</button></div>
      <div id="dashMsg"><span class="dash-spin" aria-hidden="true"></span><span id="dashMsgT">Opening the dashboard…</span></div>
      <iframe id="dashFrame" title="Dashboard" style="flex:1;border:0;width:100%;display:none" allow="clipboard-write"></iframe>`;
    document.body.appendChild(pane);
    $("#dashClose").onclick = () => { pane.style.display = "none"; };
    $("#dashLive").onclick = () => { pane.style.display = "none"; PG.armed = Date.now(); openLiveDash(0); };
    // put a Close button right next to the dashboard's own Refresh button (the floating one is only a fallback)
    $("#dashFrame").addEventListener("load", () => {
      try { const d = $("#dashFrame").contentDocument; ["click", "keydown", "input", "change"].forEach(ev => d.addEventListener(ev, () => { DASH_TOUCHED = true; }, true)); } catch(e){}
      let ok = false;
      // more room between the dashboard's buttons (section toggles, page tabs, and the Night mode / GPS / Refresh row)
      try { const doc = $("#dashFrame").contentDocument; if (doc && doc.head && !doc.getElementById("ewSpace")){ const st = doc.createElement("style"); st.id = "ewSpace";
        st.textContent = "header.top{row-gap:16px!important;column-gap:22px!important;padding-bottom:16px!important}"
          + "header.top nav.views,header.top div.controls{display:flex!important;flex-wrap:wrap!important;align-items:center!important;gap:12px!important}"
          + "header.top nav.views>*,header.top div.controls>*{margin:0!important}"
          + "header.top .brand div:has(>button),header.top .brand nav{gap:10px!important;flex-wrap:wrap}"
          + "header.top{position:relative!important;padding-right:130px!important}"
          + "#ewClose{position:absolute!important;top:10px!important;right:12px!important;margin:0!important;z-index:5;white-space:nowrap;"
          + "background:#d93025!important;color:#fff!important;border:2.5px solid #fff!important;border-radius:12px!important;padding:8px 16px!important;"
          + "font:900 16px/1.1 system-ui,sans-serif!important;letter-spacing:.3px;box-shadow:0 2px 8px rgba(0,0,0,.35)!important;cursor:pointer}"
          + "#ewClose:hover{background:#b3261e!important}";
      // the dashboard's "❄️ SALT" section switch reads "❄️ Snow" (kept relabelled when the dashboard redraws)
      try { const doc = $("#dashFrame").contentDocument, rel = () => doc.querySelectorAll("a, button").forEach(b => { if (b.children.length) return; const t = b.textContent.replace(/\s+/g, " ").trim();
          if (/^(❄️\s*)?SALT$/i.test(t)) b.textContent = b.textContent.replace(/SALT/i, "Snow"); });
        rel(); if (doc && doc.body && !doc.__ewSnow){ doc.__ewSnow = new MutationObserver(rel); doc.__ewSnow.observe(doc.body, {childList: true, subtree: true}); } } catch(e){}
        doc.head.appendChild(st); } } catch(e){}
      try { const doc = $("#dashFrame").contentDocument, rb = doc && [...doc.querySelectorAll("button")].find(b => b.textContent.trim() === "Refresh");
        if (rb && !doc.getElementById("ewClose")){ const c = rb.cloneNode(false); c.id = "ewClose"; c.type = "button"; c.textContent = "✕ Close"; c.title = "Close the dashboard";
          c.onclick = () => { pane.style.display = "none"; }; rb.after(c);
          // ⚡ Live Dashboard sits in the dashboard's own header (scrolls away with it), next to Close
          const lv = rb.cloneNode(false); lv.id = "ewLive"; lv.type = "button"; lv.textContent = "⚡ Live Dashboard"; lv.title = "Today, updating the moment work comes in";
          lv.style.marginLeft = "6px"; lv.onclick = () => { pane.style.display = "none"; PG.armed = Date.now(); openLiveDash(0); }; rb.after(lv); }
        ok = !!(doc && doc.getElementById("ewClose")); } catch(e){}
      $("#dashTop").style.display = ok ? "none" : "";
      try { dashEqPaint(); } catch(e){}
    });
  }
  pane.style.display = "flex";
  if (!DASH_URL){
    const j = await dashLink();
    if (!j || !j.ok){ dashMsg(j && j.error === "Unknown action" ? "The dashboard needs the updated Google Sheet script. Publish the new version, then try again." : "Couldn't open the dashboard: " + apiErr(j)); return; }
    DASH_URL = j.url; lsSet("routemaps:dashurl", DASH_URL);
  }
  loadDash(dashToday());   // every tap on Dashboard opens on today's date
}
// The dashboard's own date picker uses ?from=YYYY-MM-DD&to=YYYY-MM-DD (phone's local date)
function dashToday(){
  const d = new Date(), t = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  return DASH_URL + (DASH_URL.includes("?") ? "&" : "?") + "from=" + t + "&to=" + t;
}
// The page is fetched as text (no Google cookies, so no "unable to open the file" from being signed into several Google accounts).
// The last few pages are kept on this phone: opening shows the saved copy at once, then swaps in fresh numbers a few seconds later.
let DASH_CUR = null, DASH_SEQ = 0, DASH_TOUCHED = false;
const DASH_KEEP = "routemaps:dashpages";
function dashSaved(url){ const m = lsGet(DASH_KEEP) || {}; return m[url] || null; }
function dashSave(url, html){
  try { const m = lsGet(DASH_KEEP) || {}; m[url] = {html, t: Date.now()};
    const keep = Object.keys(m).sort((a, b) => m[b].t - m[a].t).slice(0, 4), out = {}; keep.forEach(k => out[k] = m[k]);
    localStorage.setItem(DASH_KEEP, JSON.stringify(out)); } catch(e){ try { localStorage.removeItem(DASH_KEEP); } catch(_){} }
}
async function dashFetch(url){
  let err; const end = Date.now() + 30000; for (let i = 0; i < 3; i++){
    const left = end - Date.now(); if (left < 3000) break;
    try { const c = new AbortController(), t = setTimeout(() => c.abort(), Math.min(left, 18000));
      const r = await fetch(url + (url.includes("?") ? "&" : "?") + "raw=1", {credentials: "omit", signal: c.signal}); const j = await r.json(); clearTimeout(t);
      if (!j || !j.ok || !j.html) throw new Error("no page"); dashSave(url, j.html); return j.html; }
    catch(e){ err = e; if (!navigator.onLine) break; await new Promise(r => setTimeout(r, 800 + i * 1500)); }
  }
  throw err;
}
function dashBadge(text, onTap){
  let b = $("#dashBadge");
  if (!b){ b = document.createElement("button"); b.id = "dashBadge"; b.type = "button";
    b.style.cssText = "position:absolute;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom));z-index:3;border:0;border-radius:999px;padding:9px 16px;font:600 14px system-ui,sans-serif;background:#14306E;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.3)";
    $("#dashPane").appendChild(b); }
  if (!text){ b.style.display = "none"; return; }
  b.textContent = text; b.style.display = ""; b.onclick = onTap || null; b.style.cursor = onTap ? "pointer" : "default";
}
function dashShow(url, html){
  const f = $("#dashFrame"); DASH_CUR = url; DASH_TOUCHED = false;
  f.srcdoc = html; f.style.display = ""; $("#dashMsg").style.display = "none";
}
// the message under the Live Dashboard / Close row (spinner while it's still working)
function dashMsg(text, busy){
  const m = $("#dashMsg"); if (!m) return; $("#dashTop").style.display = "";
  if (!text){ m.style.display = "none"; return; }
  $("#dashMsgT").textContent = text; m.classList.toggle("busy", !!busy); m.style.display = "";
  const f = $("#dashFrame"); if (f && !busy) f.style.display = "none";
}
async function loadDash(url){
  if (!url) return; const seq = ++DASH_SEQ;
  const saved = dashSaved(url);
  if (saved){ dashShow(url, saved.html); dashBadge("⟳ Updating…"); }
  else { const f = $("#dashFrame"); if (f) f.style.display = "none"; dashMsg("Loading the dashboard…", true); dashBadge(""); }
  try {
    const html = await dashFetch(url); if (seq !== DASH_SEQ) return;
    if (!saved || DASH_CUR !== url){ dashShow(url, html); dashBadge(""); return; }
    if (saved.html === html){ dashBadge(""); return; }
    // someone is already clicking around the saved copy: don't yank the page away, offer the new numbers instead
    if (DASH_TOUCHED) dashBadge("New numbers ready · tap to show", () => { dashShow(url, html); dashBadge(""); });
    else { dashShow(url, html); dashBadge(""); }
  } catch(e){
    if (seq !== DASH_SEQ) return;
    // refused: the dashboard's key may have been replaced since this device saved its link, so get the current one and try once more
    if (navigator.onLine !== false && DASH_URL && url.startsWith(DASH_URL)){
      const j = await dashLink(); if (seq !== DASH_SEQ) return;
      if (j && j.ok && j.url && j.url !== DASH_URL){ const rest = url.slice(DASH_URL.length); DASH_URL = j.url; lsSet("routemaps:dashurl", DASH_URL);
        try { localStorage.removeItem(DASH_KEEP); } catch(_){} return loadDash(DASH_URL + rest); }
    }
    if (saved) dashBadge("Showing the last saved copy (no connection)"); else dashMsg("Couldn't load the dashboard. Check the connection, then close and open it again.");
  }
}
// get the dashboard ready in the background after an admin opens the app, so the first tap is instant
if (ADMIN && DASH_URL) setTimeout(() => { if (!navigator.onLine) return; dashFetch(dashToday()).catch(() => {}); }, 6000);
$("#dashBtn").onclick = openDash; $("#hideBtn").onclick = openHide;
// the dashboard asks the app to load another of its pages (dates, SALT / Disposal) inside the panel
window.addEventListener("message", e => {
  const u = e.data && e.data.ewDashNav; if (!u || typeof u !== "string" || !/^https:\/\/script\.google\.com\//.test(u)) return;
  if ($("#dashPane") && $("#dashPane").style.display !== "none") loadDash(u);
});
{ const sw = $("#shiftWrap"); if (sw){ sw.innerHTML = shiftBtnHtml(); wireShift(); } }
// ☰ (top left) opens / closes the header buttons; they tuck away again after one of them opens something
// ---------- Profile pictures: tap your picture in ☰ to set it; it shows next to your name for everyone ----------
// Stored in Firebase pf/{this phone's id}~{person} {n: name, img: small JPEG, t}; matched to people by name, so a picture
// belongs to the person (admin / driver / helper), not the phone: it follows them to any phone or computer they sign in on.
const PF = window.__PF = {map: {}, unsub: null};
const pfKey = n => String(n || "").split(" · ")[0].replace(/\s*\(admin\)\s*$/i, "").replace(/^admin:/i, "").trim().toLowerCase();
const pfImg = n => { const r = PF.map[pfKey(n)]; return r ? r.img : ""; };
const pfLsK = n => "routemaps:myPhoto:" + pfKey(n);
const pfMine = () => { try { const k = pfKey(pfMyName()); return k ? localStorage.getItem(pfLsK(k)) || "" : ""; } catch(e){ return ""; } };
const pfDocId = uid => uid + "~" + (pfKey(pfMyName()).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "me");
try { localStorage.removeItem("routemaps:myPhoto"); } catch(e){}   // the old one-picture-per-phone copy (it wasn't tied to a person)
function pfMyName(){ try { return isAdminNow() ? (adminWho() || "Admin") : (knownDriver() || (ACCESS && ACCESS.name) || ""); } catch(e){ return ""; } }
function pfListen(){ if (PF.unsub || !FB.db) return;
  PF.unsub = FB.db.collection("pf").onSnapshot(sn => { const m = {}; sn.forEach(dc => { const x = dc.data() || {}, k = pfKey(x.n);
      if (k && x.img && (!m[k] || (x.t || 0) > m[k].t)) m[k] = {img: x.img, t: x.t || 0}; }); PF.map = m; pfPaintAll(); },
    e => { console.warn("[firebase pf]", e && e.code); PF.unsub = null; if (e && e.code === "permission-denied") PF.off = Date.now(); }); }
// (until Firebase allows profile pictures, try again only every 10 minutes)
setInterval(() => { if (FB.db && FB.on && (!PF.off || Date.now() - PF.off > 600e3)) pfListen(); }, 3000);
function pfPaint(root){
  if (!root || !Object.keys(PF.map).length) return;
  root.querySelectorAll("b, strong").forEach(b => { if (b.dataset.pf || b.closest(".pf-skip")) return; const img = pfImg(b.textContent.trim()); if (!img) return;
    b.dataset.pf = "1"; const prev = b.previousElementSibling; if (prev && prev.tagName === "I" && /background/.test(prev.getAttribute("style") || "")) prev.style.display = "none";
    const im = (root.ownerDocument || document).createElement("img"); im.className = "pf-av"; im.src = img; im.alt = "";
    im.style.cssText = "width:28px;height:28px;border-radius:50%;object-fit:cover;vertical-align:middle;margin-right:8px;border:2px solid #fff;box-shadow:0 0 0 1px #0002;flex:none"; b.before(im); });
}
function pfPaintAll(){ try { const av = $("#dhAv"), nm = $("#dhName") && $("#dhName").textContent, im = nm && pfImg(nm); if (im && av){ const cur = av.querySelector("img"); if (!cur || cur.src !== im) av.innerHTML = `<img src="${im}" alt="">`; } } catch(e){}
  pfPaint($("#dlgBody")); try { const f = $("#dashFrame"); if (f && f.contentDocument) pfPaint(f.contentDocument.body); } catch(e){} }
{ let q = 0; const kick = () => { if (q) return; q = requestAnimationFrame(() => { q = 0; pfPaint($("#dlgBody")); }); };
  new MutationObserver(kick).observe($("#dlgBody"), {childList: true, subtree: true}); }
// the full dashboard inside the app: paint its names too
document.addEventListener("load", e => { if (e.target && e.target.id === "dashFrame") try { const doc = e.target.contentDocument; if (!doc) return; pfPaint(doc.body);
  let q = 0; new MutationObserver(() => { if (q) return; q = setTimeout(() => { q = 0; pfPaint(doc.body); }, 300); }).observe(doc.body, {childList: true, subtree: true}); } catch(_){} }, true);
async function pfSet(file){
  try {
    const url = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); });
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const S2 = 160, c = document.createElement("canvas"); c.width = c.height = S2; const g = c.getContext("2d"), m = Math.min(img.width, img.height);
    g.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, S2, S2);
    let out = c.toDataURL("image/jpeg", .82); if (out.length > 55000) out = c.toDataURL("image/jpeg", .6);
    if (!pfKey(pfMyName())){ toast("Sign in first, then set your picture.", 3500); return; }
    localStorage.setItem(pfLsK(pfMyName()), out);
    const u = window.firebase && window.firebase.auth && window.firebase.auth().currentUser;
    let shared = false;
    if (FB.db && u) try { await FB.db.collection("pf").doc(pfDocId(u.uid)).set({n: String(pfMyName()).slice(0, 80), img: out, t: Date.now()}); shared = true;
      PF.map[pfKey(pfMyName())] = {img: out, t: Date.now()}; pfPaintAll(); } catch(_){}
    toast(shared ? "📷 Profile picture saved for " + pfMyName() : "📷 Saved. It will show on other phones and computers once it's connected.", 3500);
    const av = $("#dhAv"); if (av) av.innerHTML = `<img src="${out}" alt="">`;
  } catch(e){ toast("Couldn't use that picture. Try another one.", 3500); }
}
{ const f = $("#pfFile"); f.onchange = () => { const x = f.files && f.files[0]; f.value = ""; if (x) pfSet(x); };
  $("#dhAv").onclick = e => { e.stopPropagation(); f.click(); }; }
// a picture picked while offline goes up once Firebase is connected
setInterval(() => { const mine = pfMine(); if (!mine || !FB.db) return; const u = window.firebase && window.firebase.auth && window.firebase.auth().currentUser; if (!u) return;
  const k = pfKey(pfMyName()); if (k && (!PF.map[k] || PF.map[k].img !== mine) && !PF.pushed){ PF.pushed = true;
    FB.db.collection("pf").doc(pfDocId(u.uid)).set({n: String(pfMyName()).slice(0, 80), img: mine, t: Date.now()}).catch(() => { setTimeout(() => { PF.pushed = false; }, 600e3); }); } }, 15000);
let syncPx = () => {};
// 📣 Bulletin board (Firestore "bul"): the office posts to the crew (and also sends a phone alert); drivers / helpers read
// what's for them and write back to the office. Newest first, grouped by day, with time, who wrote it and the message.
const BUL = window.__BUL = {docs: {}, un: [], off: 0, onChange: null, back: false};
const bulSeenK = "routemaps:bulSeen";
function bulStop(){ BUL.un.forEach(f => { try { f(); } catch(e){} }); BUL.un = []; }
function bulListen(){ if (BUL.un.length || !FB.db) return;
  const col = FB.db.collection("bul"), since = Date.now() - 90 * 864e5, adm = isAdminNow(), u = window.firebase.auth().currentUser;
  const take = sn => { sn.docChanges().forEach(c => { if (c.type === "removed") delete BUL.docs[c.doc.id]; else BUL.docs[c.doc.id] = Object.assign({id: c.doc.id}, c.doc.data()); });
    try { BUL.onChange && BUL.onChange(); } catch(e){} try { syncPx(); } catch(e){} };
  const err = e => { console.warn("[firebase bul]", e && e.code); bulStop(); if (e && e.code === "permission-denied"){ BUL.off = Date.now(); try { BUL.onChange && BUL.onChange(); } catch(_){} } };
  if (adm) BUL.un.push(col.where("t", ">=", since).onSnapshot(take, err));
  else { BUL.un.push(col.where("k", "==", "a").onSnapshot(take, err)); if (u) BUL.un.push(col.where("u", "==", u.uid).onSnapshot(take, err)); }
  BUL.adm = adm;
}
setInterval(() => { if (BUL.un.length && BUL.adm !== isAdminNow()){ bulStop(); BUL.docs = {}; }
  if (FB.db && FB.on && (isAdminNow() || (ACCESS && ACCESS.role === "crew")) && (!BUL.off || Date.now() - BUL.off > 600e3)) bulListen(); }, 3000);
// Sub-boards: General (everyone) plus one per section. Crew see a section's board if they belong to that section,
// whichever section they have open right now. (Phones that signed in before sections were sent see every board.)
const BUL_SECS = [["", "📋 General"], ["snow", "❄️ Snow"], ["disposal", "🚛 Disposal"], ["commercial", "🗑️ Commercial"], ["services", "🧰 Services"]];
const bulMySecs = () => ACCESS && Array.isArray(ACCESS.sections) && ACCESS.sections.length ? ACCESS.sections : null;
const bulCanSee = sec => !sec || isAdminNow() || !bulMySecs() || bulMySecs().includes(sec);
const bulForMe = x => { if (!bulCanSee(x.sec || "")) return false; if (isAdminNow()) return true; const u = window.firebase && window.firebase.auth && window.firebase.auth().currentUser;
  if (x.k === "c") return !!u && x.u === u.uid; const to = x.to || []; return to.includes("all") || to.includes(pfKey(pfMyName())); };
const bulList = () => Object.values(BUL.docs).filter(x => x && x.msg && bulForMe(x) && x.t > Date.now() - 90 * 864e5).sort((a, b) => b.t - a.t);
function bulUnread(){ const me = (window.firebase && window.firebase.auth && window.firebase.auth().currentUser || {}).uid, seen = +lsGet(bulSeenK) || 0;
  return bulList().filter(x => x.t > seen && x.u !== me && (isAdminNow() ? x.k === "c" : x.k === "a")).length; }
async function bulPost(x){
  const u = window.firebase && window.firebase.auth && window.firebase.auth().currentUser; if (!FB.db || !u) return false;
  const doc = Object.assign({u: u.uid, from: String(pfMyName() || (isAdminNow() ? "Office" : "Crew")).slice(0, 80), t: Date.now()}, x);
  Object.keys(doc).forEach(k => { if (doc[k] === "" || doc[k] == null) delete doc[k]; });
  try { const ref = await FB.db.collection("bul").add(doc); BUL.docs[ref.id] = Object.assign({id: ref.id}, doc); try { BUL.onChange && BUL.onChange(); } catch(e){} return true; }
  catch(e){ console.warn("[firebase bul]", e && e.code); return false; }
}
function openBulletin(board){
  const d = $("#dlg"), adm = isAdminNow();
  if (board !== undefined) BUL.board = board;
  if (BUL.board === undefined || (adm && BUL.board === "")) BUL.board = adm ? "*" : "";
  if (BUL.board !== "*" && !bulCanSee(BUL.board)) BUL.board = "";
  const fmtD = t => { const x = new Date(t), td = new Date(); const y = new Date(); y.setDate(y.getDate() - 1);
    return x.toDateString() === td.toDateString() ? "Today" : x.toDateString() === y.toDateString() ? "Yesterday" : x.toLocaleDateString("en-US", {weekday: "long", month: "short", day: "numeric", year: x.getFullYear() === td.getFullYear() ? undefined : "numeric"}); };
  const fmtT = t => new Date(t).toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit"});
  const draw = () => {
    if (!$("#bulMark")) { BUL.onChange = null; return; }
    const all = bulList(), L = BUL.board === "*" ? all : all.filter(x => (x.sec || "") === BUL.board); let day = "", h = "";
    const tabs = $("#bulTabs"); if (tabs){
      tabs.innerHTML = (adm ? [["*", "📋 General"], ...BUL_SECS.slice(1)] : BUL_SECS.filter(([k]) => bulCanSee(k))).map(([k, l]) => {
        const n = all.filter(x => (k === "*" || (x.sec || "") === k) && x.t > BUL.seenAt && (adm ? x.k === "c" : x.k === "a")).length;
        return `<button type="button" class="dv-sub${BUL.board === k ? " on" : ""}" data-bulb="${k}">${l}${n ? ` <b class="bul-n">${n}</b>` : ""}</button>`; }).join("");
      tabs.querySelectorAll("[data-bulb]").forEach(b => b.onclick = () => { BUL.board = b.dataset.bulb; draw(); }); }
    const secName = k => (BUL_SECS.find(([v]) => v === (k || "")) || ["", ""])[1];
    L.forEach(x => { const dd = fmtD(x.t); if (dd !== day){ day = dd; h += `<div class="bul-day">${esc(dd)}</div>`; }
      const office = x.k === "a";
      h += `<div class="bul-card${office ? " office" : ""}">
        <div class="bul-top"><b>${esc(x.from || (office ? "Office" : "Crew"))}</b><span class="bul-tag">${office ? "Office" : "Crew"}</span>${BUL.board === "*" && x.sec ? `<span class="bul-tag" style="background:#f1f3f7;color:#3c4352">${esc(secName(x.sec))}</span>` : ""}<span class="bul-time">${esc(fmtT(x.t))}</span>${adm ? `<button type="button" class="bul-del" data-buldel="${esc(x.id)}" title="Delete this message" aria-label="Delete this message">🗑</button>` : ""}</div>
        ${adm && office && x.tn ? `<div class="bul-to">To: ${esc(x.tn)}</div>` : !office && !adm ? `<div class="bul-to">To: the office</div>` : ""}
        ${x.title ? `<div class="bul-title">${esc(x.title)}</div>` : ""}<div class="bul-msg">${esc(x.msg)}</div></div>`; });
    const box = $("#bulList"); if (!box) return;
    box.innerHTML = h || `<p style="color:#6b7385;text-align:center;margin:28px 0">${BUL.off ? "The bulletin isn't switched on yet. Ask the office." : !FB.on ? "Connecting…" : "No messages yet."}</p>`;
    box.querySelectorAll("[data-buldel]").forEach(b => b.onclick = async () => { if (!confirm("Delete this message for everyone? This can't be undone.")) return;
      try { await FB.db.collection("bul").doc(b.dataset.buldel).delete(); delete BUL.docs[b.dataset.buldel]; draw(); toast("🗑 Message deleted", 2500); }
      catch(e){ toast("Couldn't delete it. Check your signal and try again.", 3500); } });
    lsSet(bulSeenK, Date.now()); try { syncPx(); } catch(e){}
  };
  BUL.seenAt = +lsGet(bulSeenK) || 0;   // unread counts per board stay until the board is closed
  $("#dlgBody").innerHTML = `<h3 id="bulMark">📣 Bulletin board</h3><div class="dv-subs" id="bulTabs"></div>
    ${adm ? `<button type="button" class="btn primary" id="bulNew" style="width:100%;min-height:48px;font-size:16px;margin:4px 0 10px">✏️ New message to the crew</button>`
          : `<div class="bul-write"><textarea id="bulText" maxlength="1000" placeholder="Write a message to the office…"></textarea>
             <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:6px"><small id="bulMsg" style="color:#6b7385"></small><button type="button" class="btn primary" id="bulSend" disabled>📣 Send to office</button></div></div>`}
    <div id="bulList"></div>`;
  PG.armed = Date.now(); if (!d.open) d.showModal();
  BUL.onChange = draw; draw();
  if (adm) $("#bulNew").onclick = () => { BUL.back = true; openPushSend(BUL.board === "*" ? "" : BUL.board); };
  else { const ta = $("#bulText"), sb = $("#bulSend");
    ta.oninput = () => { sb.disabled = !ta.value.trim(); };
    sb.onclick = async () => { const m = ta.value.trim(); if (!m) return; sb.disabled = true; $("#bulMsg").textContent = "Sending…";
      const ok = await bulPost({k: "c", msg: m.slice(0, 1000), sec: BUL.board === "*" ? "" : BUL.board});
      $("#bulMsg").textContent = ok ? "" : "Couldn't send. Check your signal and try again.";
      if (ok){ ta.value = ""; toast("📣 Sent to the office", 3000); } else sb.disabled = false; }; }
}

{ const bar = document.createElement("div"); bar.id = "mapBar"; document.body.appendChild(bar);
  ["#hdrBurger", "#viewSeg", "#hideBtn", "#refillBtn"].forEach(q => { const e = $(q); if (e) bar.appendChild(e); });
  const hbB = bar, mw = document.querySelector(".mapwrap");
  const place = () => { if (hbB.parentNode !== document.body) document.body.appendChild(hbB); };   // one bar across the top, map or list
  place(); setInterval(place, 700); addEventListener("resize", place);
}
// ---------- Time card: this phone's own shifts (start/end), kept for 60 days ----------
const TIMECARD = "routemaps:timecard";
// Admins clock themselves here (no route GPS log); crew use their Start/End shift
const ASHIFT = "routemaps:adminshift";
function clkShift(){ try { return isAdminNow() ? (lsGet(ASHIFT) || null) : shiftNow(); } catch(e){ return null; } }
const canClock = () => isAdminNow() || !!$("#shiftBtn");
function adminClockToggle(){
  const sh = lsGet(ASHIFT), d = $("#dlg");
  if (!sh){ lsSet(ASHIFT, {t: Date.now(), sec: window.__SECTION || "snow"}); toast("▶ Clocked in", 2500); tmPush(); return openClock(); }
  $("#dlgBody").innerHTML = `<h3>■ Clock out?</h3><p>Clocked in at <b>${fmtClockT(sh.t)}</b>, worked <b>${hm(workedMs(sh))}</b>.</p>
    <footer><button class="btn" id="acNo">Keep working</button><button class="btn danger" id="acYes">Clock out</button></footer>`;
  if (!d.open) d.showModal();
  $("#acNo").onclick = () => openClock();
  $("#acYes").onclick = () => { try { timecardAdd(sh.t, Date.now(), brkMs(sh), sh.sec); } catch(e){} localStorage.removeItem(ASHIFT); localStorage.removeItem(BRK);
    toast("■ Clocked out", 2500); setTimeout(tmPush, 50); openClock(); };
}
function timecardList(){ const a = lsGet(TIMECARD) || []; return Array.isArray(a) ? a.filter(x => x && x.s > Date.now() - 60 * 864e5) : []; }
function timecardAdd(s, e, b, sec){ const a = timecardList(); a.push(sec ? {s: s, e: e, b: b || 0, sec: sec} : {s: s, e: e, b: b || 0}); lsSet(TIMECARD, a.slice(-200)); }
const payWeekStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() - 4 + 7) % 7)); return +d; };   // pay week runs Thursday → Wednesday
const hm = ms => { const m = Math.max(0, Math.round(ms / 60000)); return Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0"); };
let tcWeek = 0;
let tcWho = null;   // null = this phone; otherwise a crew member's live time doc (admins)
function openTimecard(off, who){
  if (off === undefined){ tcWeek = 0; tcWho = who || null; } else tcWeek = off;
  const now = Date.now(), ws = payWeekStart(now) + tcWeek * 7 * 864e5, we = ws + 7 * 864e5;
  let list;
  if (tcWho){ const w = TM.docs[tcWho] || {}; list = (w.tc || []).map(x => ({s: x.s, e: x.e, b: x.b || 0})); if (w.s) list.push({s: w.s, e: null, b: (w.bt || 0) + (w.bc ? now - w.bc : 0)}); }
  else { const sh = clkShift(); list = timecardList().map(x => ({s: x.s, e: x.e, b: x.b || 0})); if (sh) list.push({s: sh.t, e: null, b: brkMs(sh, now)}); }
  const inWk = list.filter(x => x.s >= ws && x.s < we).sort((a, b) => b.s - a.s);
  const len = x => Math.max(0, (x.e || now) - x.s - (x.b || 0)), total = inWk.reduce((t, x) => t + len(x), 0);
  const fd = t => new Date(t).toLocaleDateString([], {weekday: "short", month: "short", day: "numeric"});
  let rows = "", day = "";
  const byDay = {}; inWk.forEach(x => { const k = new Date(x.s).toDateString(); byDay[k] = (byDay[k] || 0) + len(x); });
  inWk.forEach(x => { const k = new Date(x.s).toDateString();
    if (k !== day){ day = k; rows += `<div class="tc-day"><span>${esc(fd(x.s))}</span><span>${hm(byDay[k])}</span></div>`; }
    rows += `<div class="tc-row"><span>${fmtClockT(x.s)} – ${x.e ? fmtClockT(x.e) : "?"}</span><b>${x.e ? hm(len(x)) : "In progress"}</b></div>${x.b >= 60000 ? `<div style="font-size:12.5px;color:#6b7385;text-align:right;margin-top:-4px">☕ break ${hm(x.b)} (not counted)</div>` : ""}`; });
  const whoName = tcWho ? (TM.docs[tcWho] || {}).n || "Crew" : "";
  $("#dlgBody").innerHTML = `<h3>🗂 ${tcWho ? "Time Card" : isAdminNow() ? "Admin Time Card" : "Time Card"}${tcWho ? " · " + esc(whoName) : ""}</h3>
    <div class="tc-nav"><button id="tcPrev" aria-label="Previous week">‹</button><div style="text-align:center"><div style="font-size:12.5px;color:#6b7385">Pay week</div><b>${esc(fd(ws))} – ${esc(fd(we - 864e5))}</b></div><button id="tcNext" aria-label="Next week" ${tcWeek >= 0 ? "disabled style=opacity:.35" : ""}>›</button></div>
    <div class="tc-tot"><div>Today<b>${hm(list.filter(x => x.s >= new Date().setHours(0,0,0,0)).reduce((t, x) => t + len(x), 0))}</b></div><div>This week<b>${hm(total)}</b></div></div>
    ${rows || `<p style="color:#6b7385">No shifts this week.</p>`}
    <p style="font-size:12.5px;color:#6b7385;margin-top:10px">${tcWho ? "From their phone, live. The office log stays the official record." : "Shifts started and ended on this phone. The office keeps the official log."}</p>
    <footer>${tcWho ? `<button class="btn" id="tcBack">‹ ${tcBackTo.person ? esc(tcBackTo.person) : tcBackTo === "cards" ? "Crew Time Cards" : "Employee Hours"}</button>` : `<button class="btn" id="tcClock">⏱️ Clock</button>`}<button class="btn primary" id="tcOk">Close</button></footer>`;
  const d = $("#dlg"); if (!d.open) d.showModal(); $("#tcOk").onclick = () => d.close();
  $("#tcPrev").onclick = () => openTimecard(tcWeek - 1); $("#tcNext").onclick = () => { if (tcWeek < 0) openTimecard(tcWeek + 1); };
  if ($("#tcClock")) $("#tcClock").onclick = () => openClock();
  if ($("#tcBack")) $("#tcBack").onclick = () => tcBackTo.person ? openPerson(tcBackTo.person, tcBackTo.back) : tcBackTo === "cards" ? openTimeCards() : openEmployees();
}
// ---------- Live crew time: each phone keeps tm/{its uid} current; admins watch them all ----------
const TM = window.__TM = {docs: {}, unsub: null, beat: 0};
function tmPush(){
  try {
    const adm = isAdminNow(); if (!FB.db || !(adm || (ACCESS && ACCESS.role === "crew"))) return;
    const u = window.firebase && window.firebase.auth().currentUser; if (!u) return;
    const sh = clkShift(), b = brkGet(sh), cut = Date.now() - 35 * 864e5;
    const d = {n: String(adm ? (adminWho() || "Admin") + " (Admin)" : (knownDriver() || ACCESS.name || "Crew")).slice(0, 80), s: sh ? sh.t : 0, bt: Math.round(b.tot || 0), bc: b.cur || 0,
      tc: timecardList().filter(x => x.s > cut).slice(-60).map(x => x.sec ? {s: x.s, e: x.e, b: Math.round(x.b || 0), sec: x.sec} : {s: x.s, e: x.e, b: Math.round(x.b || 0)}), t: Date.now(), v: APP_VER,
      sc: sh ? String(sh.sec || "") : "", g: adm ? "admin" : String((ACCESS && ACCESS.kind) || (typeof IS_HELPER !== "undefined" && IS_HELPER ? "helper" : "driver"))};
    FB.db.collection("tm").doc(u.uid).set(d).catch(e => console.warn("[firebase tm]", e && e.code));
    TM.beat = Date.now();
  } catch(e){}
  try { clkPush(); } catch(e){}
}
// ⏱️ Clock synced across devices: the running shift / admin clock, the break and the time card live in Firestore clk/{person},
// so signing in as the same person on another phone or computer picks up the same running clock. The person is their PIN
// (drivers and helpers) or their admin name; the document id is a one-way hash of it, so nobody can look anyone else up.
// Whichever device changed last wins; time card entries from both are kept.
const CLK = {key: "", id: "", un: null, ready: false, busy: false, skew: +(lsGet("routemaps:skew") || 0) || 0, skewT: 0};
// Phones' own clocks can be a few seconds apart. Everything shared is stored in the server's time (Firestore's clock), and
// each device converts it to its own clock with a measured offset, so the same running clock reads the same on every device.
async function clkMeasure(){
  const u = window.firebase && window.firebase.auth && window.firebase.auth().currentUser; if (!FB.db || !u) return;
  CLK.skewT = Date.now(); let best = null;
  const ref = FB.db.collection("tsync").doc(u.uid);
  for (let i = 0; i < 3; i++){
    try { const t0 = Date.now(); await ref.set({srv: window.firebase.firestore.FieldValue.serverTimestamp()}); const t1 = Date.now();
      const sn = await ref.get({source: "server"}); const v = sn.get("srv"); if (!v || !v.toMillis) continue;
      const rtt = t1 - t0, sk = v.toMillis() - (t0 + t1) / 2;   // the server stamped it somewhere between t0 and t1
      if (!best || rtt < best.rtt) best = {rtt, sk}; } catch(e){ console.warn("[clk skew]", e && e.code); break; }
  }
  if (best){ CLK.skew = Math.round(best.sk); lsSet("routemaps:skew", CLK.skew); }
}
const toS = t => t ? Math.round(t + CLK.skew) : t;      // this device's time → server time
const fromS = (t, v) => t ? (v === 2 ? Math.round(t - CLK.skew) : t) : t;   // server time → this device's time
const near = (a, b) => a && b && Math.abs(a - b) < 5000;
const clkWhoKey = () => isAdminNow() ? (adminWho() ? "adm:" + String(adminWho()).trim().toLowerCase() : "") : (ACCESS && ACCESS.role === "crew" && ACCESS.pin ? "pin:" + String(ACCESS.pin).trim() : "");
async function clkDocId(k){ const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ew-clock:" + k))); return "p_" + [...h].slice(0, 20).map(x => x.toString(16).padStart(2, "0")).join(""); }
const clkShiftKey = () => isAdminNow() ? ASHIFT : SHIFT;
function clkLocal(){ const sh = lsGet(clkShiftKey()) || null, b = sh ? brkGet(sh) : null, cut = Date.now() - 35 * 864e5;
  return {s: sh ? {t: sh.t, sec: String(sh.sec || "")} : null, b: b && (b.tot || b.cur) ? {s: b.s, tot: Math.round(b.tot || 0), cur: b.cur || null, n: b.n || 0} : null,
    tc: timecardList().filter(x => x.s > cut).slice(-60).map(x => ({s: x.s, e: x.e, b: Math.round(x.b || 0), sec: x.sec || ""}))}; }
const clkSig = o => JSON.stringify([o.s ? [o.s.t, o.s.sec] : 0, o.b ? [o.b.s, o.b.tot, o.b.cur] : 0, (o.tc || []).map(x => x.s + ":" + x.e).sort()]);
const clkMetaK = () => "routemaps:clkMeta:" + CLK.key;
function clkPush(force){
  if (!CLK.ready || !CLK.id || !FB.db) return;
  const u = window.firebase && window.firebase.auth && window.firebase.auth().currentUser; if (!u) return;
  const loc = clkLocal(), sig = clkSig(loc), meta = lsGet(clkMetaK()) || {};
  if (!force && meta.sig === sig) return;
  const t = toS(Date.now()); lsSet(clkMetaK(), {sig, t});
  const doc = {v: 2, t, by: u.uid,
    s: loc.s ? {t: toS(loc.s.t), sec: loc.s.sec} : null,
    b: loc.b ? {s: toS(loc.b.s), tot: loc.b.tot, cur: loc.b.cur ? toS(loc.b.cur) : null, n: loc.b.n} : null,
    tc: loc.tc.map(x => ({s: toS(x.s), e: toS(x.e), b: x.b, sec: x.sec}))};
  return FB.db.collection("clk").doc(CLK.id).set(doc).catch(e => console.warn("[firebase clk]", e && e.code));
}
function clkApply(r){
  const isAdm = isAdminNow(), k = clkShiftKey(), had = lsGet(k), v = r.v;
  let st = null;
  if (r.s && r.s.t){ const t = fromS(r.s.t, v); st = had && near(had.t, t) ? had.t : t;   // same shift: keep this device's own start exactly
    lsSet(k, had && had.t === st ? had : {t: st, sec: r.s.sec || window.__SECTION || "snow"}); }
  else localStorage.removeItem(k);
  if (r.b && st && near(fromS(r.b.s, v), st)) lsSet(BRK, {s: st, tot: r.b.tot || 0, cur: r.b.cur ? fromS(r.b.cur, v) : null, n: r.b.n || 0}); else localStorage.removeItem(BRK);
  // time card: every finished shift from both devices, once (the same shift seen by two clocks is a few ms apart)
  const all = timecardList().concat((r.tc || []).map(x => ({s: fromS(x.s, v), e: fromS(x.e, v), b: x.b || 0, ...(x.sec ? {sec: x.sec} : {})}))).filter(x => x && x.s).sort((a, b) => a.s - b.s);
  const out = []; all.forEach(x => { const p = out[out.length - 1]; if (p && near(p.s, x.s)){ if ((x.e || 0) > (p.e || 0)) p.e = x.e; } else out.push({...x}); });
  lsSet(TIMECARD, out.slice(-200));
  lsSet(clkMetaK(), {sig: clkSig(clkLocal()), t: r.t || 0});
  // bring the screen, background GPS and live location in line with the shared clock
  try { const w = $("#shiftWrap"); if (w){ w.innerHTML = shiftBtnHtml(); wireShift(); } } catch(e){}
  try { if (!isAdm) shiftAwake(); } catch(e){}
  try { if (window.__bgSync) window.__bgSync(); } catch(e){}
  try { livePing(); } catch(e){}
  try { if ($("#dlgBody .clk")) openClock(); } catch(e){}
  try { if (typeof syncPx === "function") syncPx(); } catch(e){}
  if (!!lsGet(k) !== !!had) toast(lsGet(k) ? "⏱️ Clock picked up from your other device" : "■ Clocked out on your other device", 3500);
  setTimeout(() => { try { tmPush(); } catch(e){} }, 200);
}
async function clkSync(){
  const k = clkWhoKey(); if (!k){ if (CLK.un){ try { CLK.un(); } catch(e){} CLK.un = null; } CLK.key = ""; CLK.ready = false; return; }
  FB.want = true; if (!FB.db){ try { fbStart(); } catch(e){} return; }
  if (Date.now() - CLK.skewT > 30 * 60e3 && !CLK.measuring){ CLK.measuring = true; try { await clkMeasure(); } catch(e){} CLK.measuring = false; }
  if (CLK.key === k && CLK.un) return; if (CLK.busy) return;
  CLK.busy = true;
  try {
    if (CLK.un){ try { CLK.un(); } catch(e){} CLK.un = null; }
    CLK.key = k; CLK.id = await clkDocId(k); CLK.ready = false;
    const me = () => (window.firebase.auth().currentUser || {}).uid;
    CLK.un = FB.db.collection("clk").doc(CLK.id).onSnapshot(snap => {
      if (snap.metadata && snap.metadata.hasPendingWrites) return;
      const r = snap.exists ? snap.data() : null, meta = lsGet(clkMetaK()) || {}, first = !CLK.ready; CLK.ready = true;
      const owner = lsGet("routemaps:clkWho"), other = first && owner && owner !== k;
      if (other){ localStorage.removeItem(clkShiftKey()); localStorage.removeItem(BRK); }   // last used by someone else: not this person's clock
      lsSet("routemaps:clkWho", k);
      if (!r){ clkPush(true); return; }
      if (r.by === me() && !first) return;                  // our own write coming back
      const localChanged = clkSig(clkLocal()) !== meta.sig;
      if ((r.t || 0) > (meta.t || 0) || other || (first && !meta.sig)) clkApply(r);
      else if (localChanged) clkPush(true);                  // this device's change is the newer one
    }, e => { console.warn("[firebase clk]", e && e.code); try { CLK.un && CLK.un(); } catch(_){} CLK.un = null; CLK.ready = false; CLK.off = Date.now(); });
  } catch(e){ console.warn("[clk]", e); }
  finally { CLK.busy = false; }
}
setInterval(() => { if (!CLK.off || Date.now() - CLK.off > 60e3) clkSync(); }, 3000);
setInterval(() => { if (FB.on && FB.db && (!TM.beat || Date.now() - TM.beat > (clkShift() ? 300e3 : 3600e3))) tmPush(); }, 15000);
function tmListen(){ if (TM.unsub || !FB.db) return;
  TM.unsub = FB.db.collection("tm").onSnapshot(sn => { sn.docChanges().forEach(c => { if (c.type === "removed") delete TM.docs[c.doc.id]; else TM.docs[c.doc.id] = c.doc.data(); }); try { TM.onChange && TM.onChange(); } catch(e){} },
    e => { console.warn("[firebase tm]", e && e.code); TM.unsub = null; }); }
// one line per person (newest phone wins when someone has used two)
function tmPeople(){ const by = {}; Object.entries(TM.docs).forEach(([id, x]) => { const k = String(x.n || "").trim().toLowerCase(); if (!by[k] || (x.t || 0) > (by[k].x.t || 0)) by[k] = {id, x}; }); return Object.values(by); }
// every shift (finished + running) of one person, with worked time (breaks taken off)
function tmShifts(x, now){ const out = (x.tc || []).map(e => ({s: e.s, e: e.e, b: e.b || 0, sec: e.sec || "snow"})); if (x.s) out.push({s: x.s, e: null, b: (x.bt || 0) + (x.bc ? now - x.bc : 0), brk: !!x.bc, sec: x.sc || "snow"});
  out.forEach(e => e.w = Math.max(0, (e.e || now) - e.s - e.b)); return out; }
// ---------- Admin Time Cards: Summary (everyone, per pay week) + Entries ----------
let TCA = {tab: "sum", wk: 0, timer: 0, f: {emp: "", grp: "", pos: "", act: "active", sec: "", type: ""}, panel: false, pt: "week", c1: "", c2: "", ppl: {}, pplUn: null};
const TC_GRPS = ["Employees", "Labour", "Office", "Other", "Shop", "Snow"], TC_POSS = ["Admin", "Employee", "Manager", "Supervisor"];
const tcKey = x => String((x && x.n) || x || "").trim().toLowerCase();
const tcIso = t => { const x = new Date(t); return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); };
const tcDay0 = t => { const x = new Date(t); x.setHours(0, 0, 0, 0); return +x; };
// the period on screen: [start, end, label] for Monthly / Weekly (Thu–Wed pay week) / Daily / Custom
function tcRange(now){
  const o = TCA.wk, fd = t => new Date(t).toLocaleDateString([], {weekday: "short", month: "short", day: "numeric"});
  if (TCA.pt === "month"){ const a = new Date(now); a.setHours(0, 0, 0, 0); a.setDate(1); a.setMonth(a.getMonth() + o); const b = new Date(a); b.setMonth(b.getMonth() + 1);
    return [+a, +b, a.toLocaleDateString([], {month: "long", year: "numeric"})]; }
  if (TCA.pt === "day"){ const a = new Date(tcDay0(now)); a.setDate(a.getDate() + o); const b = new Date(a); b.setDate(b.getDate() + 1); return [+a, +b, fd(+a)]; }
  if (TCA.pt === "custom"){ const p = v => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(v || ""); return m ? +new Date(+m[1], +m[2] - 1, +m[3]) : 0; };
    let a = p(TCA.c1) || payWeekStart(now), b = p(TCA.c2) || a; if (b < a){ const t = a; a = b; b = t; } const e = new Date(b); e.setDate(e.getDate() + 1);
    return [a, +e, fd(a) + " – " + fd(b)]; }
  const a = payWeekStart(now) + o * 7 * 864e5; return [a, a + 7 * 864e5, fd(a) + " – " + fd(a + 6 * 864e5)];
}
// groups / positions the office sets for each person (Firestore cfg/people); until then a best guess from how they sign in
function tcPplListen(){ if (TCA.pplUn || !FB.db) return;
  TCA.pplUn = FB.db.collection("cfg").doc("people").onSnapshot(dc => { TCA.ppl = ((dc.exists && dc.data()) || {}).m || {}; TCA.pplOk = true; try { TM.onChange && TM.onChange(); } catch(e){} },
    e => { console.warn("[firebase cfg people]", e && e.code); TCA.pplUn = null; }); }
const TC_SEC = {snow: "❄️ Snow", disposal: "🚛 Disposal", commercial: "🗑️ Commercial", services: "🧰 Services", "": "❄️ Snow"};
const tcIsAdm = x => (x.g || "") === "admin" || /\(admin\)\s*$/i.test(x.n || "");
const tcPos = x => ((TCA.ppl[tcKey(x)] || {}).p) || (tcIsAdm(x) ? "Admin" : "Employee");
const tcGrp = x => (g => g === "Drivers" ? "Employees" : g)(((TCA.ppl[tcKey(x)] || {}).g)) || (tcIsAdm(x) ? "Office" : x.g === "helper" ? "Labour" : x.g === "guest" ? "Other" : x.g === "driver" ? "Employees" : "Other");
function openTimeCards(tab, wk){
  if (tab) TCA.tab = tab; if (wk !== undefined) TCA.wk = wk;
  const d = $("#dlg"); d.classList.add("wide");
  if (!d.dataset.wideHook){ d.dataset.wideHook = "1"; d.addEventListener("close", () => { d.classList.remove("wide"); clearInterval(TCA.timer); }); }
  const draw = () => {
    const now = Date.now(), [ws, we, plabel] = tcRange(now), ND = Math.max(1, Math.round((we - ws) / 864e5));
    const fd = t => new Date(t).toLocaleDateString([], {weekday: "short", month: "short", day: "numeric"});
    const F = TCA.f; tcPplListen();
    const people = tmPeople().filter(({x}) => (!F.emp || String(x.n) === F.emp) && (!F.grp || tcGrp(x) === F.grp) && (!F.pos || tcPos(x) === F.pos)
        && (F.act === "all" || ((x.s || (x.t || 0) > now - 30 * 864e5) ? F.act !== "inactive" : F.act === "inactive")))
      .map(({id, x}) => { const sh = tmShifts(x, now).filter(e => e.s >= ws && e.s < we && (!F.sec || e.sec === F.sec)
          && (TCA.tab !== "ent" || !F.type || (F.type === "open" ? !e.e : F.type === "done" ? !!e.e : F.type === "brk" ? e.b >= 60000 || e.brk : true)));
      const bySec = {}; sh.forEach(e => { bySec[e.sec || ""] = (bySec[e.sec || ""] || 0) + e.w; });
      const days = new Array(ND).fill(0); sh.forEach(e => { days[Math.max(0, Math.min(ND - 1, Math.round((tcDay0(e.s) - ws) / 864e5)))] += e.w; });
      const pw = {}; sh.forEach(e => { const k = payWeekStart(e.s); pw[k] = (pw[k] || 0) + e.w; });   // OT: over 44 h in each Thu–Wed pay week
      const tot = sh.reduce((t, e) => t + e.w, 0), brk = sh.reduce((t, e) => t + e.b, 0), ot = Object.values(pw).reduce((t, v) => t + Math.max(0, v - 44 * 3600e3), 0);
      return {id, x, sh, days, tot, brk, ot, reg: tot - ot, bySec, live: !!x.s && x.s < we && x.s >= ws, onBrk: !!x.bc};
    }).filter(p => !F.sec || p.tot > 0 || p.live && (p.x.sc || "snow") === F.sec).sort((a, b) => String(a.x.n).localeCompare(String(b.x.n)));
    const days = new Array(ND).fill(0); people.forEach(p => p.days.forEach((v, i) => days[i] += v));
    const total = days.reduce((a, b) => a + b, 0), showDays = ND <= 7;
    const dn = days.map((_, i) => { const t = new Date(ws); t.setDate(t.getDate() + i); return ND <= 7 ? t.toLocaleDateString("en-US", {weekday: "short"}) : String(t.getDate()); });
    // smooth line of hours per day
    const W = 700, H = 70, mx = Math.max(1, ...days), stepX = (W - 40) / Math.max(1, ND - 1), pts = days.map((v, i) => [ND === 1 ? W / 2 : 20 + i * stepX, 8 + (H - 16) * (1 - v / mx)]);
    let path = ND === 1 ? `M20,${pts[0][1]} L${W - 20},${pts[0][1]}` : `M${pts[0][0]},${pts[0][1]}`; for (let i = 1; i < ND; i++){ const [x0, y0] = pts[i-1], [x1, y1] = pts[i], cx = (x0 + x1) / 2; path += ` C${cx},${y0} ${cx},${y1} ${x1},${y1}`; }
    const chart = `<svg viewBox="0 0 ${W} ${H + 22}" preserveAspectRatio="none" class="tca-chart"><line x1="20" y1="${H - 8}" x2="${W - 20}" y2="${H - 8}" stroke="#ffffff80"/><path d="${path}" fill="none" stroke="#fff" stroke-width="2.5"/>
      ${pts.map((p, i) => ND <= 16 || i % Math.ceil(ND / 10) === 0 ? `<text x="${p[0]}" y="${H + 16}" text-anchor="middle">${dn[i]}</text>` : "").join("")}</svg>`;
    const nF = ["emp", "grp", "pos", "sec", "type"].filter(k => F[k]).length + (F.act !== "active" ? 1 : 0);
    const secTot = {}; people.forEach(p => Object.entries(p.bySec).forEach(([k, v]) => secTot[k] = (secTot[k] || 0) + v));
    const secLine = o => Object.entries(o).filter(([, v]) => v >= 60000).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${TC_SEC[k] || k} ${hm(v)}`).join(" · ");
    const head = `<div class="tca-top"><div class="tca-tr"><button type="button" class="tca-filt${nF ? " on" : ""}" id="tcaFilt">⚙ Filter${nF ? ` <b>${nF}</b>` : ""}</button><button type="button" class="tca-filt" id="tcaBack" title="Back to Employee Hours">← Employee Hours</button></div><button class="tca-nav" id="tcaPrev" aria-label="Previous" ${TCA.pt === "custom" ? "disabled" : ""}>‹</button><button class="tca-nav" id="tcaNext" aria-label="Next" ${TCA.wk >= 0 || TCA.pt === "custom" ? "disabled" : ""}>›</button>
      <b class="tca-wk">${esc(plabel)}</b><span class="tca-tabs"><button data-tab="sum" class="${TCA.tab === "sum" ? "on" : ""}">Summary</button><button data-tab="ent" class="${TCA.tab === "ent" ? "on" : ""}">Entries</button></span>
      <button class="tca-x" id="tcaX" aria-label="Close">✕</button></div>`;
    let body;
    if (TCA.tab === "sum"){
      body = `<div class="tca-band"><div><small>TOTAL HRS</small><div class="tca-big">${hm(total)}</div><small>${people.filter(p => p.tot > 0).length} people · ${({week: "pay week Thu–Wed", month: "month", day: "day", custom: "custom dates"})[TCA.pt]}${F.sec ? " · " + esc(TC_SEC[F.sec]) + " only" : ""}</small>${secLine(secTot) ? `<div class="tca-secs">${esc(secLine(secTot))}</div>` : ""}</div>${chart}</div>
      <div class="tca-tw"><table class="tca-t"><thead><tr><th>Employee</th><th>Status</th><th>Group</th><th>Sections</th>${showDays ? dn.map(x => `<th class="n">${x}</th>`).join("") : ""}<th class="n">Breaks</th><th class="n">Reg</th><th class="n">OT</th><th class="n">Total</th></tr></thead><tbody>
      ${people.map(p => `<tr data-tm="${esc(p.id)}"><td><b>${esc(p.x.n || "Crew")}</b></td>
        <td>${p.live ? (p.onBrk ? `<span class="pill br">☕ Break</span>` : `<span class="pill on">On shift</span>`) : `<span class="pill off">Off</span>`}</td>
        <td class="tca-sec">${esc(tcGrp(p.x))}<br><small style="color:#6b7385">${esc(tcPos(p.x))}</small></td><td class="tca-sec">${esc(secLine(p.bySec)) || "---"}</td>
        ${showDays ? p.days.map(v => `<td class="n">${v ? hm(v) : "---"}</td>`).join("") : ""}<td class="n">${p.brk >= 60000 ? hm(p.brk) : "---"}</td>
        <td class="n">${hm(p.reg)}</td><td class="n">${p.ot >= 60000 ? hm(p.ot) : "---"}</td><td class="n"><b>${hm(p.tot)}</b></td></tr>`).join("") ||
        `<tr><td colspan="${8 + (showDays ? ND : 0)}" style="color:#6b7385;padding:16px">${FB.on ? "No time yet. People show up once they open the updated app." : "Connecting to live data…"}</td></tr>`}</tbody></table></div>
      <p class="tca-note">OT = hours over 44 in each Thu–Wed pay week (Ontario standard). Breaks are not counted. Tap a person for their time card.</p>`;
    } else {
      const all = []; people.forEach(p => p.sh.forEach(e => all.push({p, e}))); all.sort((a, b) => b.e.s - a.e.s);
      let rows = "", day = "";
      const dayTot = {}; all.forEach(({e}) => { const k = new Date(e.s).toDateString(); dayTot[k] = (dayTot[k] || 0) + e.w; });
      all.forEach(({p, e}) => { const k = new Date(e.s).toDateString();
        if (k !== day){ day = k; rows += `<div class="tca-day"><span>${esc(fd(e.s))}</span><span>${hm(dayTot[k])}</span></div>`; }
        rows += `<button type="button" class="tca-ent" data-tm="${esc(p.id)}"><div><b>${esc(p.x.n || "Crew")}</b><small>${fmtClockT(e.s)} – ${e.e ? fmtClockT(e.e) : "?"} · ${esc(TC_SEC[e.sec || ""])}${e.b >= 60000 || e.brk ? " · ☕ " + hm(e.b) + (e.brk ? " (on break now)" : "") : ""}</small></div>
          <span class="${e.e ? "tca-h" : "pill " + (e.brk ? "br" : "on")}">${e.e ? hm(e.w) : fmtHMS(e.w)}</span></button>`; });
      body = `<div class="tca-ents">${rows || `<p style="color:#6b7385">${FB.on ? "No entries this week." : "Connecting to live data…"}</p>`}</div>`;
    }
    // ⚙ Filter panel (top right): Settings (pay period, view) and Filter (employee, group, position, active, section, type)
    const PT = TCA.ptDraft || TCA.pt, weeks = [];
    if (PT === "week") for (let i = 0; i >= -12; i--){ const a = payWeekStart(now) + i * 7 * 864e5; weeks.push(`<option value="${i}" ${PT === TCA.pt && i === TCA.wk ? "selected" : ""}>${i === 0 ? "This week" : i === -1 ? "Last week" : esc(fd(a))} (${esc(fd(a))} – ${esc(fd(a + 6 * 864e5))})</option>`); }
    if (PT === "month") for (let i = 0; i >= -12; i--){ const a = new Date(now); a.setDate(1); a.setMonth(a.getMonth() + i); weeks.push(`<option value="${i}" ${PT === TCA.pt && i === TCA.wk ? "selected" : ""}>${esc(a.toLocaleDateString([], {month: "long", year: "numeric"}))}</option>`); }
    const allP = tmPeople().map(({x}) => x), opt = (v, l, cur) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(l)}</option>`;
    const sel = (id, ph, opts, cur) => `<select id="${id}" class="tcf-sel${cur ? " set" : ""}">${opt("", ph, cur)}${opts}</select>`;
    const panel = !TCA.panel ? "" : `<div class="tcf-scrim" id="tcfScrim"></div><div class="tcf-panel" role="dialog" aria-label="Filter">
      <div class="tcf-h">SETTINGS</div>
      <select id="tcfPt" class="tcf-sel set">${[["month", "Monthly"], ["week", "Weekly"], ["day", "Daily"], ["custom", "Custom"]].map(([v, l]) => opt(v, l, PT)).join("")}</select>
      ${PT === "week" || PT === "month" ? `<select id="tcfWk" class="tcf-sel set">${weeks.join("")}</select>`
        : PT === "day" ? `<input type="date" id="tcfDay" class="tcf-sel set" max="${tcIso(now)}" value="${tcIso(TCA.pt === "day" ? tcRange(now)[0] : now)}">`
        : `<div class="tcf-row"><input type="date" id="tcfC1" class="tcf-sel set" value="${esc(TCA.c1 || tcIso(payWeekStart(now)))}"><span>to</span><input type="date" id="tcfC2" class="tcf-sel set" value="${esc(TCA.c2 || tcIso(now))}"></div>`}
      <select id="tcfTab" class="tcf-sel set">${opt("sum", "Summary", TCA.tab)}${opt("ent", "Entries", TCA.tab)}</select>
      <hr><div class="tcf-h">FILTER</div>
      ${sel("tcfEmp", "Employee", [...new Set(allP.map(x => String(x.n || "")))].filter(Boolean).sort().map(n => opt(n, n, F.emp)).join(""), F.emp)}
      ${sel("tcfGrp", "Employee Group", TC_GRPS.map(g => opt(g, g, F.grp)).join(""), F.grp)}
      ${sel("tcfPos", "Position", TC_POSS.map(g => opt(g, g, F.pos)).join(""), F.pos)}
      <select id="tcfAct" class="tcf-sel set">${opt("active", "Active", F.act)}${opt("inactive", "Inactive", F.act)}${opt("all", "Active & inactive", F.act)}</select>
      ${sel("tcfSec", "Section", ["snow", "disposal", "commercial", "services"].map(k => opt(k, TC_SEC[k], F.sec)).join(""), F.sec)}
      ${TCA.tab === "ent" ? sel("tcfType", "Type", opt("done", "Finished shifts", F.type) + opt("open", "On shift now", F.type) + opt("brk", "With breaks", F.type), F.type) : ""}
      <button type="button" class="btn primary tcf-go" id="tcfGo">Apply</button><button type="button" class="tcf-clear" id="tcfClr">Clear filters</button>
      <button type="button" class="tcf-clear" id="tcfPpl">👥 Set each person's group &amp; position</button>
      <p class="tcf-note">Active = clocked in or opened the app in the last 30 days. Section = the part of the app they had open when they clocked in.</p></div>`;
    $("#dlgBody").innerHTML = head + body + panel;
    $("#tcaFilt").onclick = () => { TCA.panel = !TCA.panel; TCA.ptDraft = null; draw(); };
    if (TCA.panel){
      $("#tcfScrim").onclick = () => { TCA.panel = false; TCA.ptDraft = null; draw(); };
      $("#tcfTab").onchange = () => { TCA.tab = $("#tcfTab").value; draw(); };   // Type only applies to Entries
      $("#tcfPt").onchange = () => { TCA.ptDraft = $("#tcfPt").value; draw(); };
      $("#tcfPpl").onclick = () => { TCA.panel = false; TCA.ptDraft = null; tcPeopleEdit(); };
      $("#tcfGo").onclick = () => { const v = id => ($("#" + id) || {}).value || "";
        const pt = v("tcfPt") || "week"; TCA.pt = pt; TCA.ptDraft = null; TCA.tab = v("tcfTab") || "sum";
        if (pt === "week" || pt === "month") TCA.wk = +v("tcfWk") || 0;
        else if (pt === "day"){ const dd = v("tcfDay"); TCA.wk = dd ? Math.min(0, Math.round((+new Date(dd + "T00:00") - tcDay0(now)) / 864e5)) : 0; }
        else { TCA.c1 = v("tcfC1"); TCA.c2 = v("tcfC2"); TCA.wk = 0; }
        TCA.f = {emp: v("tcfEmp"), grp: v("tcfGrp"), pos: v("tcfPos"), act: v("tcfAct") || "active", sec: v("tcfSec"), type: v("tcfType")}; TCA.panel = false; draw(); };
      $("#tcfClr").onclick = () => { TCA.f = {emp: "", grp: "", pos: "", act: "active", sec: "", type: ""}; TCA.panel = false; draw(); };
      $("#dlgBody").querySelectorAll(".tcf-sel").forEach(x => x.addEventListener("change", () => x.classList.toggle("set", !!x.value)));
    }
    $("#tcaX").onclick = () => d.close();
    $("#tcaBack").onclick = () => { clearInterval(TCA.timer); document.querySelectorAll(".tcf-panel,.tcf-scrim").forEach(x => x.remove()); TCA.panel = false; openEmployees(); };
    $("#tcaPrev").onclick = () => openTimeCards(null, TCA.wk - 1); $("#tcaNext").onclick = () => { if (TCA.wk < 0) openTimeCards(null, TCA.wk + 1); };
    $("#dlgBody").querySelectorAll("[data-tab]").forEach(b => b.onclick = () => openTimeCards(b.dataset.tab));
    $("#dlgBody").querySelectorAll("[data-tm]").forEach(b => b.onclick = () => { clearInterval(TCA.timer); d.classList.remove("wide"); tcBackTo = "cards"; openTimecard(undefined, b.dataset.tm); });
  };
  if (!FB.db) fbStart();
  tmListen(); TM.onChange = () => { if (d.open && $("#tcaX") && !TCA.panel) draw(); };
  clearInterval(TCA.timer); draw(); if (!d.open) d.showModal();
  TCA.timer = setInterval(() => { if (!d.open || !$("#tcaX")){ clearInterval(TCA.timer); return; } tmListen(); if (!TCA.panel) draw(); }, 1000);
}
// 👥 the office sets each person's Employee Group and Position (shared with every admin phone)
function tcPeopleEdit(){
  const d = $("#dlg"), now = Date.now(); tcPplListen();
  const P = tmPeople().map(({x}) => x).filter(x => x.n).sort((a, b) => String(a.n).localeCompare(String(b.n)));
  const o = (list, cur) => list.map(v => `<option ${v === cur ? "selected" : ""}>${esc(v)}</option>`).join("");
  $("#dlgBody").innerHTML = `<h3>👥 Groups &amp; positions</h3><p style="margin:0 0 8px;color:#6b7385;font-size:14px">Used by the Employee Group and Position filters on Crew Time Cards. Everyone who has opened the updated app is listed.</p>
    <div class="tcp-list">${P.map((x, i) => `<div class="tcp-row"><b>${esc(x.n)}</b><select data-pg="${i}">${o(TC_GRPS, tcGrp(x))}</select><select data-pp="${i}">${o(TC_POSS, tcPos(x))}</select></div>`).join("") || `<p style="color:#6b7385">${FB.on ? "Nobody yet." : "Connecting…"}</p>`}</div>
    <p id="tcpMsg" style="min-height:18px;color:#6b7385;font-size:14px"></p>
    <footer><button class="btn" id="tcpBack">← Time cards</button><button class="btn primary" id="tcpSave">Save</button></footer>`;
  if (!d.open) d.showModal();
  $("#tcpBack").onclick = () => openTimeCards();
  $("#tcpSave").onclick = async () => {
    const m = Object.assign({}, TCA.ppl);
    P.forEach((x, i) => { m[tcKey(x)] = {...(m[tcKey(x)] || {}), g: $(`[data-pg="${i}"]`).value, p: $(`[data-pp="${i}"]`).value}; });
    $("#tcpSave").disabled = true; $("#tcpMsg").textContent = "Saving…";
    try { await FB.db.collection("cfg").doc("people").set({m, t: Date.now()}); TCA.ppl = m; toast("👥 Saved", 2500); openTimeCards(); }
    catch(e){ $("#tcpSave").disabled = false; $("#tcpMsg").textContent = "Couldn't save. Check your signal and try again."; }
  };
}
let tcBackTo = "live";
// 👤 One person's page (Manage › tap a name): profile, sign-in, contact, work, hours and phone. Rows with › can be changed.
// Employee ID and Subcontractor sit next to Group / Position in cfg/people. Wages and emails are not kept in the app.
function mngPeople(drs, guests){
  const L = empPeople(), have = new Set(L.map(p => empKey(p.n)));
  guests.forEach(g => { if (!have.has(empKey(g.name))) L.push({n: g.name + " (Other)", ck: "", kind: "guest", secs: [], tm: null, tmId: ""}); });
  return L.map(p => { const who = p.tm || {n: p.n, g: p.kind}, m = /^(.*?)\s*\((helper|other|admin)\)\s*$/i.exec(p.n), base = (m ? m[1] : p.n).trim(), w = base.split(/\s+/); let hp = null;
    if (/\(helper\)\s*$/i.test(p.n)) drs.forEach(d => (d.helpers || []).forEach(h => { if (!hp && empKey(h.name) === empKey(base)) hp = {h, d}; }));
    return {n: p.n, base, first: w[0], last: w.slice(1).join(" "), tag: m ? m[2] : p.kind === "admin" ? "Admin" : "", kind: p.kind, secs: p.secs || [], who, k: tcKey(who), tmId: p.tmId, emp: p, hp,
      dr: p.kind === "driver" ? drs.find(x => empKey(x.name) === empKey(p.n)) : null, gu: guests.find(x => empKey(x.name) === empKey(base)) && p.kind !== "driver" && p.kind !== "admin" ? guests.find(x => empKey(x.name) === empKey(base)) : null}; })
    .sort((a, b) => a.n.localeCompare(b.n, undefined, {sensitivity: "base"}));
}
async function mngLoad(){
  const [, j, g] = await Promise.all([empRoster(), adminApi("drivers.list"), adminApi("guests.list")]);
  if (j && j.ok){ MNG.drs = j.drivers || []; SHEET_V = j.v || SHEET_V; }
  if (g && g.ok){ MNG.guests = g.guests || []; GUEST_FREE = g.free || 0; }
  return j;
}
const pplSave = (k, o) => FB.db.collection("cfg").doc("people").set({m: {[k]: o}, t: Date.now()}, {merge: true}).then(() => { TCA.ppl[k] = {...(TCA.ppl[k] || {}), ...o}; });
// small box over the page to change one thing; save(value) returns an error message, or a function to run once the box has closed
function personAsk(title, note, field, save){
  const ov = mkOverlay("personAsk"); ov.style.cssText = OV_BASE + "display:flex;align-items:center;justify-content:center;padding:16px";
  ov.innerHTML = `<form style="background:#fff;color:#1f2430;border-radius:16px;padding:18px;width:min(400px,100%);box-shadow:0 8px 30px rgba(0,0,0,.3)"><b class="pf-skip" style="font-size:18px">${esc(title)}</b>
    ${note ? `<p style="margin:6px 0 0;font-size:14px;color:#5f6778">${esc(note)}</p>` : ""}<div class="pp-f">${field}</div><p class="pp-err" role="alert"></p>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><button type="button" class="btn" style="justify-content:center">Cancel</button><button type="submit" class="btn primary" style="justify-content:center">Save</button></div></form>`;
  const f = ov.querySelector("form"), inp = f.querySelector("[name=v]"), go = f.querySelector("[type=submit]");
  f.querySelector("button[type=button].btn:not(.pp-gen)").onclick = () => ov.remove();
  const gen = f.querySelector(".pp-gen"); if (gen) gen.onclick = () => { inp.value = [...crypto.getRandomValues(new Uint8Array(4))].map(v => v % 10).join(""); };
  f.onsubmit = async e => { e.preventDefault(); if (go.disabled) return; go.disabled = true; go.textContent = "Saving…"; let er;
    try { er = await save(inp.value.trim().replace(/\s+/g, " ")); } catch(x){ er = "Couldn't save. Check your signal and try again."; }
    if (typeof er === "string"){ go.disabled = false; go.textContent = "Save"; f.querySelector(".pp-err").textContent = er; } else { ov.remove(); if (er) er(); } };
  showOv(ov); inp.focus();
}
// someone's runs as short grouped lists: "SALT KUBOTA BAY ST 2026-27" shows as "Bay St" under Salt · Kubota
function personRuns(ids, stops){
  const nice = t => t.replace(/[A-Z][A-Z']*/g, w => w.length > 2 && !/[AEIOUY]/.test(w) ? w : w[0] + w.slice(1).toLowerCase());
  const G = [["Salt", /^SALT\s+(?!KUBOTA\b)/i], ["Salt · Kubota", /^SALT\s+KUBOTA\s+/i], ["Plow only", /^PLOW\s+ONLY\s+/i], ["Other runs", /^/]].map(([h, re]) => ({h, re, L: []}));
  const yr = [...new Set(ids.map(id => (/\b(20\d\d-\d\d)\s*$/.exec(runName(id)) || [])[1] || ""))], one = yr.length === 1 ? yr[0] : "";
  ids.forEach(id => { const full = one ? runName(id).replace(/\s*20\d\d-\d\d\s*$/, "") : runName(id), g = G.find(x => x.re.test(full)), l = getList(id), pick = stops && stops[id];
    g.L.push({n: g.h === "Other runs" ? full : nice(full.replace(g.re, "")), part: pick && l ? `${pick.length} of ${stopCount(l)} stops` : ""}); });
  return `<span class="pp-sum">${ids.length} run${ids.length === 1 ? "" : "s"}${one ? " · " + one + " season" : ""}</span>` + G.filter(g => g.L.length).map(g => `<span class="pp-rg"><span class="pp-rh">${g.h} <span>${g.L.length}</span></span><span class="pp-rl">${
    g.L.sort((a, b) => a.n.localeCompare(b.n, undefined, {numeric: true, sensitivity: "base"})).map(r => `<span>${esc(r.n)}${r.part ? `<em>${r.part}</em>` : ""}</span>`).join("")}</span></span>`).join("");
}
async function openPerson(name, back){
  if (!ADMIN) return;
  screenIs(openPerson, arguments, "#ppBody");
  const d = $("#dlg"); d.classList.add("wide"); MNG.drs = MNG.drs || []; MNG.guests = MNG.guests || [];
  if (!d.dataset.wideHook){ d.dataset.wideHook = "1"; d.addEventListener("close", () => { d.classList.remove("wide"); clearInterval(TCA.timer); }); }
  if (!FB.db) fbStart(); tmListen(); tcPplListen();
  $("#dlgBody").innerHTML = `<h3>👤 Employee</h3><div id="ppBody"><p>Loading…</p></div><footer><button class="btn" id="ppBack">‹ Manage employees</button></footer>`;
  if (!d.open) d.showModal(); d.scrollTop = 0;
  const leave = () => { TM.onChange = null; d.classList.remove("wide"); };
  $("#ppBack").onclick = () => { TM.onChange = null; openManage(back); };
  const find = () => mngPeople(MNG.drs, MNG.guests).find(p => empKey(p.n) === empKey(name));
  const draw = () => {
    const box = $("#ppBody"); if (!box || $("#personAsk")) return;
    const p = find(); if (!p){ box.innerHTML = `<p>${esc(name)} isn't on the list any more.</p>`; return; }
    if (p.emp.ck && FB.db) empClkListen(p.emp);
    const now = Date.now(), st = empState(p.emp, now), x = TCA.ppl[p.k] || {}, tm = p.emp.tm, img = pfImg(p.base), lv = EMP.live[empKey(p.n)], src = p.dr || p.gu, pin = p.dr ? p.dr.pin : p.gu ? p.gu.code : p.hp ? p.hp.h.pin : "", phone = src ? src.phone : p.hp ? p.hp.h.phone : "";
    const row = (l, v, act, html) => { const t = act ? "button" : "div"; return `<${t} ${act ? `type="button" data-pp="${act}"` : ""} class="pp-row"><span><small>${l}</small><span class="pp-v">${html || esc(v || "---")}</span></span>${act ? `<i aria-hidden="true">›</i>` : ""}</${t}>`; };
    const card = (h, rows) => `<section><h4>${h}</h4><div class="pp-card">${rows}</div></section>`, ed = a => p.dr ? a : p.gu ? "guest" : "";
    const runs = src && (src.runs || []).length ? personRuns(src.runs, src.stops) : "";
    box.innerHTML = `<div class="pp-top">${img ? `<img src="${img}" alt="">` : `<span class="pp-av" aria-hidden="true">${esc((p.first[0] || "") + (p.last[0] || ""))}</span>`}<div><div class="pp-name">${esc(p.base)}</div><small>${esc(tcPos(p.who))}${p.tag && p.tag !== tcPos(p.who) ? " · " + esc(p.tag) : ""}</small></div></div>
      <div class="pp-cols"><div>
      ${card("Profile", row("Name", p.base, ed("name")) + row("Employee ID", x.id, "id") + row("Position", tcPos(p.who), "pos") + row("Group", tcGrp(p.who), "grp") + row("Subcontractor", x.sub ? "Yes" : "No", "sub"))}
      ${card("Login", (pin ? row("PIN", pin, ed("pin")) : row("Sign-in", p.kind === "admin" ? "Admin password" : "")) + (src ? row("Sign-in message", "📤 Send sign-in", "send") : ""))}
      ${card("Contact", row("Phone", phone, ed("phone")))}
      </div><div>
      ${card("Work", row("Sections", p.secs.map(k => TC_SEC[k] || k).join(" · ")) + (p.hp ? row("Helper for", p.hp.d.name) + row("Can record work", p.hp.h.canSubmit ? "Yes" : "No, view only") : "") + (p.dr && (p.dr.helpers || []).length ? row("Helpers", p.dr.helpers.map(h => h.name + (h.canSubmit ? "" : " (view only)")).join(", ")) : "") + (src && (p.gu || p.secs.includes("snow")) ? row("Snow runs", "None assigned", p.dr ? "runs" : "guest", runs) : "") + (p.gu ? row("Access ends", p.gu.expires ? fmtWhen(p.gu.expires) : "When you end it", "guest") : ""))}
      </div></div><div class="pp-cols pp-row2"><div>
      ${card("Mobile", row("Last opened the app", tm && tm.t ? fmtWhen(tm.t) : "Not yet") + row("App version", tm && tm.v) + row("Location", "Only shown while clocked in", "", st.on && lv && lv.lat && !lv.off ? `<a href="https://www.google.com/maps?q=${encodeURIComponent(lv.lat + "," + lv.lng)}" target="_blank" rel="noopener">📍 Seen ${esc(fmtClockT(lv.t))}</a>` : ""))}
      </div><div>
      ${card("Hours", row("Right now", st.brk ? "☕ On break" : st.on ? "Clocked in since " + fmtClockT(st.s) : "Clocked out") + row("Today", hm(st.td)) + row("This pay week (Thu–Wed)", hm(st.wk)) + (p.tmId ? row("Time card", "🗂 Open time card", "tc") : ""))}
      </div></div>`;
    const inp = (v, a) => `<input name="v" value="${esc(v || "")}" ${a || ""}>`, pick = (L, c) => `<select name="v">${L.map(v => `<option ${v === c ? "selected" : ""}>${esc(v)}</option>`).join("")}</select>`;
    const done = t => () => { draw(); toast(t, 3500); };
    // name, PIN and phone live in the office sheet; their runs and sections stay as they are
    const basic = async ch => { const r = await adminApi("drivers.saveBasic", {section: p.secs[0] || "snow", driver: {id: p.dr.id, name: p.dr.name, pin: p.dr.pin, phone: p.dr.phone, ...ch}});
      if (!r || !r.ok) return r && r.error === "pin taken" ? "Someone else already has that PIN." : r && r.error === "bad pin format" ? "PINs are 4 numbers, e.g. 4821." : "Couldn't save: " + apiErr(r);
      Object.assign(p.dr, ch); await mngLoad(); };
    const A = {
      name: () => personAsk("Name", "Changes it everywhere they work.", inp(p.dr.name, 'maxlength="60" autocapitalize="words"'), async v => { if (!v) return "Type their name.";
        const er = await basic({name: v}); if (er) return er;
        if (Object.keys(x).length && tcKey(v) !== p.k) try { await pplSave(tcKey(v), {...x}); } catch(e){ name = v; SCREEN.args = [v, back]; return done("Name saved, but check their group and position."); }
        name = v; SCREEN.args = [v, back]; return done(v + " saved"); }),
      id: () => personAsk("Employee ID", "", inp(x.id, 'maxlength="30"'), async v => { await pplSave(p.k, {id: v}); return done("Employee ID saved"); }),
      pos: () => personAsk("Position", "", pick(TC_POSS, tcPos(p.who)), async v => { await pplSave(p.k, {p: v}); return done("Position saved"); }),
      grp: () => personAsk("Group", "", pick(TC_GRPS, tcGrp(p.who)), async v => { await pplSave(p.k, {g: v}); return done("Group saved"); }),
      sub: () => personAsk("Subcontractor", "", pick(["No", "Yes"], x.sub ? "Yes" : "No"), async v => { await pplSave(p.k, {sub: v === "Yes"}); return done("Saved"); }),
      pin: () => personAsk("PIN", "The old PIN stops working, so send them the new one.", inp(p.dr.pin, 'inputmode="numeric" maxlength="4" autocomplete="off"') + `<button type="button" class="btn pp-gen">🎲 New</button>`, async v => {
        if (!/^\d{4}$/.test(v)) return "PINs are 4 numbers, e.g. 4821."; const er = await basic({pin: v}); if (er) return er; return done("PIN saved. Tap Send sign-in to text it to them."); }),
      phone: () => personAsk("Phone", "Used to text their sign-in.", inp(p.dr.phone, 'type="tel" inputmode="tel" maxlength="20"'), async v => { if (v && String(v).replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "").length !== 10) return "Type a 10-digit phone number."; const er = await basic({phone: v}); if (er) return er; return done("Phone saved"); }),
      send: () => { leave(); SHARE_CTX = {lists: sharedLists(src.runs || [], src.stops || {}), link: HOSTED, pin, name: src.name, phone: src.phone}; openShareDialog(); },
      runs: () => { leave(); DV_SEC = "snow"; DV_TAB = "drivers"; editAccess("driver", p.dr); },
      guest: () => { leave(); DV_SEC = DV_TAB = "guests"; editAccess("guest", p.gu); },
      tc: () => { leave(); tcBackTo = {person: p.n, back}; openTimecard(undefined, p.tmId); }
    };
    box.querySelectorAll("[data-pp]").forEach(b => b.onclick = () => { if (/^(id|pos|grp|sub)$/.test(b.dataset.pp) && !FB.db) return toast("Still connecting… try again in a moment.", 3000); A[b.dataset.pp](); });
  };
  TM.onChange = () => { if (d.open && $("#ppBody")) draw(); };
  if (find() && TCA.pplOk) draw();
  empLive().then(() => { if ($("#ppBody") && find()) draw(); });
  const j = await mngLoad(); if (!$("#ppBody")) return;
  if (!j || !j.ok) toast("Couldn't load the latest details: " + apiErr(j), 4000);
  draw();
}
// 📋 Manage (Employees): everyone in one table with their Position and Employee Group, plus search, filters and
// changing several people at once. Only the changed field of the changed people is written, so two admins don't undo each other.
const MNG = {drs: null, guests: null, q: "", grp: "", pos: "", sec: "", pick: new Set()};
async function openManage(back){
  if (!ADMIN) return;
  screenIs(openManage, arguments, "#mngList");
  const d = $("#dlg"); let loaded = false, all = [];
  d.classList.add("wide");
  if (!d.dataset.wideHook){ d.dataset.wideHook = "1"; d.addEventListener("close", () => { d.classList.remove("wide"); clearInterval(TCA.timer); }); }
  if (!FB.db) fbStart(); tmListen(); tcPplListen();
  const opts = (list, cur) => list.map(v => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(v)}</option>`).join("");
  const SECK = ["snow", "disposal", "commercial", "services"];
  const filt = (k, ph, list) => `<select class="tcf-sel${MNG[k] ? " set" : ""}" data-mflt="${k}" aria-label="Filter by ${ph}"><option value="">${ph}</option>${list}</select>`;
  $("#dlgBody").innerHTML = `<h3>📋 Manage employees</h3>
    <div class="mng">
      <div class="mng-main">
        <div class="mng-bar"><button class="btn" id="mngNew">Create</button><input id="mngQ" type="search" value="${esc(MNG.q)}" placeholder="🔍 Search name" aria-label="Search name"></div>
        <div class="mng-bulk" id="mngBulk" hidden></div>
        <div id="mngList"><p>Loading…</p></div>
      </div>
      <div class="mng-filt"><div class="tcf-h">FILTER</div>${filt("grp", "Group", opts(TC_GRPS, MNG.grp))}${filt("pos", "Position", opts(TC_POSS, MNG.pos))}${filt("sec", "Section", SECK.map(k => `<option value="${k}" ${MNG.sec === k ? "selected" : ""}>${esc(TC_SEC[k])}</option>`).join(""))}<button type="button" class="tcf-clear" id="mngClr">Clear filters</button></div>
    </div>
    <p id="mngMsg" role="status"></p>
    <footer><button class="btn" id="mngBack">Back</button></footer>`;
  if (!d.open) d.showModal();
  const msg = t => { if ($("#mngMsg")) $("#mngMsg").textContent = t; };
  const leave = () => { TM.onChange = null; MNG.pick.clear(); d.classList.remove("wide"); };
  const people = () => mngPeople(MNG.drs || [], MNG.guests || []);
  const save = async (ps, f, v) => {
    msg("Saving…");
    const m = {}; ps.forEach(p => { m[p.k] = {[f]: v}; });
    try { await FB.db.collection("cfg").doc("people").set({m, t: Date.now()}, {merge: true});
      ps.forEach(p => { TCA.ppl[p.k] = {...(TCA.ppl[p.k] || {}), [f]: v}; });
      msg(`✓ Saved: ${ps.length === 1 ? ps[0].n : ps.length + " people"} · ${v}`); }
    catch(e){ msg("Couldn't save. Check your signal and try again."); }
    draw(true);
  };
  const shown = () => { const q = MNG.q.trim().toLowerCase();
    return all.filter(p => (!q || p.n.toLowerCase().includes(q)) && (!MNG.grp || tcGrp(p.who) === MNG.grp) && (!MNG.pos || tcPos(p.who) === MNG.pos) && (!MNG.sec || p.secs.includes(MNG.sec))); };
  const bulk = () => { const b = $("#mngBulk"), ps = all.filter(p => MNG.pick.has(p.k)); b.hidden = !ps.length; if (!ps.length){ b.innerHTML = ""; return; }
    b.innerHTML = `<b>${ps.length} selected</b><select data-mb="p" aria-label="Set position for selected"><option value="">Set position…</option>${opts(TC_POSS)}</select><select data-mb="g" aria-label="Set group for selected"><option value="">Set group…</option>${opts(TC_GRPS)}</select><button type="button" class="tcf-clear" id="mngNone">Clear</button>`;
    b.querySelectorAll("[data-mb]").forEach(s => s.onchange = () => { const v = s.value; if (!v) return;
      if (ps.length > 1 && !confirm(`Set ${s.dataset.mb === "g" ? "group" : "position"} to ${v} for ${ps.length} people?`)){ s.value = ""; return; }
      MNG.pick.clear(); save(ps, s.dataset.mb, v); });
    $("#mngNone").onclick = () => { MNG.pick.clear(); draw(true); }; };
  const menu = (btn, p) => { const old = $("#mngMenu"); if (old) old.remove();
    const m = document.createElement("div"); m.id = "mngMenu"; m.className = "mng-menu";
    m.innerHTML = `${p.dr || p.gu ? `<button type="button" data-a="edit">✏️ Edit name, PIN, phone</button>` : ""}${p.tmId ? `<button type="button" data-a="tc">🗂 Time card</button>` : ""}` || `<span>Nothing else to change here</span>`;
    btn.parentElement.appendChild(m);
    setTimeout(() => document.addEventListener("click", () => m.remove(), {once: true}), 0);
    m.querySelectorAll("button").forEach(b => b.onclick = () => { leave();
      if (b.dataset.a === "tc"){ tcBackTo = "live"; return openTimecard(undefined, p.tmId); }
      if (p.gu){ DV_SEC = DV_TAB = "guests"; return editAccess("guest", p.gu); }
      const sec = p.secs.includes("snow") || !p.secs.length ? "snow" : p.secs[0]; DV_SEC = sec;
      if (sec === "snow"){ DV_TAB = "drivers"; return editAccess("driver", p.dr); }
      editSecDriver(p.dr, [], sec); }); };
  const draw = force => {
    const box = $("#mngList"); if (!box) return;
    if (!force && (box.contains(document.activeElement) || $("#mngMenu") || $("#mngBulk").contains(document.activeElement))) return;   // someone is picking from a list
    if (!loaded || !TCA.pplOk){ box.innerHTML = "<p>Loading…</p>"; return; }
    if (/^Still/.test($("#mngMsg").textContent)) msg("");
    all = people(); const L = shown();
    const top = box.scrollTop, sel = (p, i, f, list, cur) => `<select data-mi="${i}" data-mf="${f}" aria-label="${f === "g" ? "Group" : "Position"} for ${esc(p.n)}">${opts(list, cur)}</select>`;
    box.innerHTML = !L.length ? `<p>No employees match.</p>` : `<table class="mng-t"><thead><tr><th class="c"><input type="checkbox" id="mngAll" aria-label="Select everyone shown" ${L.every(p => MNG.pick.has(p.k)) ? "checked" : ""}></th><th class="m"></th><th>First Name</th><th>Last Name</th><th>Position</th><th>Group</th><th class="s">Section</th></tr></thead><tbody>${L.map((p, i) => `<tr>
      <td class="c"><input type="checkbox" data-mc="${i}" aria-label="Select ${esc(p.n)}" ${MNG.pick.has(p.k) ? "checked" : ""}></td>
      <td class="m"><button type="button" class="mng-more" data-mm="${i}" aria-label="More for ${esc(p.n)}">⋮</button></td>
      <td class="f"><button type="button" class="mng-name" data-mn="${i}" aria-label="Open ${esc(p.n)}">${esc(p.first)}</button>${p.tag ? ` <small>${esc(p.tag)}</small>` : ""}</td><td class="l">${p.last ? `<button type="button" class="mng-name" data-mn="${i}" tabindex="-1" aria-hidden="true">${esc(p.last)}</button>` : ""}</td>
      <td class="p">${sel(p, i, "p", TC_POSS, tcPos(p.who))}</td><td class="g">${sel(p, i, "g", TC_GRPS, tcGrp(p.who))}</td>
      <td class="s">${p.secs.map(k => esc(TC_SEC[k] || k)).join("<br>") || "—"}</td></tr>`).join("")}</tbody></table>`;
    box.scrollTop = top; bulk();
    box.querySelectorAll("[data-mf]").forEach(s => s.onchange = () => save([L[+s.dataset.mi]], s.dataset.mf, s.value));
    box.querySelectorAll("[data-mc]").forEach(c => c.onchange = () => { const k = L[+c.dataset.mc].k; if (c.checked) MNG.pick.add(k); else MNG.pick.delete(k); bulk(); $("#mngAll").checked = L.every(p => MNG.pick.has(p.k)); });
    box.querySelectorAll("[data-mn]").forEach(b => b.onclick = () => { leave(); openPerson(L[+b.dataset.mn].n, back); });
    box.querySelectorAll("[data-mm]").forEach(b => b.onclick = () => menu(b, L[+b.dataset.mm]));
    if ($("#mngAll")) $("#mngAll").onchange = e => { L.forEach(p => e.target.checked ? MNG.pick.add(p.k) : MNG.pick.delete(p.k)); draw(true); };
  };
  // searching or filtering clears the ticks, so nobody hidden from view gets changed
  $("#mngQ").oninput = () => { MNG.q = $("#mngQ").value; MNG.pick.clear(); draw(true); };
  $("#dlgBody").querySelectorAll("[data-mflt]").forEach(s => s.onchange = () => { MNG[s.dataset.mflt] = s.value; s.classList.toggle("set", !!s.value); MNG.pick.clear(); draw(true); });
  $("#mngClr").onclick = () => { MNG.grp = MNG.pos = MNG.sec = ""; $("#dlgBody").querySelectorAll("[data-mflt]").forEach(s => { s.value = ""; s.classList.remove("set"); }); MNG.pick.clear(); draw(true); };
  $("#mngNew").onclick = () => { leave(); DV_SEC = "snow"; DV_TAB = "drivers"; editAccess("driver", null); };
  $("#mngBack").onclick = () => { leave(); openDrivers(back || "snow"); };
  TM.onChange = () => { if (d.open && $("#mngList")) draw(); };
  setTimeout(() => { if ($("#mngList") && !TCA.pplOk) msg("Still connecting to live data. Check your signal if this doesn't load."); }, 12000);
  const j = await mngLoad(); if (!$("#mngList")) return;
  if (!j || !j.ok) msg("Couldn't load the full employee list: " + apiErr(j));
  loaded = true; draw(true);
}
// ---------- ⚡ Live dashboard (admins): today's log straight from Firebase, updates the moment work is sent ----------
const LD = window.__LD = {hideAttn: (() => { try { return !!localStorage.getItem("routemaps:ldHideAttn"); } catch(e){ return false; } })(), unsub: null, date: "", docs: {}, seen: {}, first: true, timer: 0, q: "", flash: {}};
const ldDay = off => { const d = new Date(Date.now() + (off || 0) * 864e5); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const LD_PILL = {"Completed": "on", "Partially Done": "br", "Not Attempted": "bad", "Salt refill": "info", "Photo": "info", "In progress": "info", "Shift started": "off", "Shift ended": "off", "Signed in": "off", "Signed out": "off"};
function ldListen(day){
  if (!FB.db) return false;
  if (LD.unsub && LD.date === day) return true;
  if (LD.unsub) try { LD.unsub(); } catch(e){}
  LD.date = day; LD.docs = {}; LD.first = true;
  LD.unsub = FB.db.collection("ev").where("date", "==", day).onSnapshot(sn => {
    sn.docChanges().forEach(c => { if (c.type === "removed") delete LD.docs[c.doc.id]; else { if (!LD.first && c.type === "added") LD.flash[c.doc.id] = Date.now(); LD.docs[c.doc.id] = c.doc.data(); } });
    LD.first = false; LD.at = Date.now(); if (LD.draw) LD.draw();
  }, e => { console.warn("[live dash]", e && e.code); LD.unsub = null; LD.err = e && e.code; if (LD.draw) LD.draw(); });
  return true;
}
const LD_DOT = ["#c2185b", "#1f4e8c", "#d84315", "#2e5a9c", "#6a1b9a", "#00897b", "#ef6c00", "#5d4037", "#3949ab", "#7cb342"];
const ldDot = n => { let h = 0; String(n).split("").forEach(c => h = (h * 31 + c.charCodeAt(0)) >>> 0); return LD_DOT[h % LD_DOT.length]; };
const LD_ST = {"Completed": "c", "Partially Done": "p", "Not Attempted": "n", "Salt refill": "r", "Arrived": "a", "Photo": "a", "In progress": "a", "Service started": "a"};
const ldStatus = st => ({"Partially Done": "Partially done", "Not Attempted": "Not attempted"}[st] || st || "—");
// crew GPS (same feed as 📍 Crew): phones report about every 30 s while the app is open
const LDG = window.__LDG = {people: [], at: 0, busy: false, map: null, crew: null, work: null, fitted: false};
async function ldGps(){ if (LDG.busy) return; LDG.busy = true;
  try { const j = await adminApi("live.list"); if (j && j.ok){ LDG.people = j.people || []; LDG.at = Date.now(); if (LD.draw) LD.draw(); } } catch(e){} finally { LDG.busy = false; } }
const ldLive = p => p && !p.off && isFinite(p.lat) && isFinite(p.lng) && Date.now() - (p.t || 0) < 150e3;   // signal in the last 2½ min
const ldNorm = n => String(n || "").split(" · ")[0].replace(/ \(Admin\)$/, "").trim().toLowerCase();
function ldNear(lat, lng){
  let best = null; (S.lists || []).forEach(l => (l.places || []).forEach((p, i) => { if (!hasLoc(p)) return; const dm = hav([lat, lng], [p.lat, p.lng]);
    if (!best || dm < best.d) best = {d: dm, p, l, n: stopNum(p, i)}; }));
  return best && best.d < 3000 ? best : null;
}
const ldThumb = u => { const m = /\/d\/([\w-]{20,})/.exec(u || "") || /[?&]id=([\w-]{20,})/.exec(u || ""); return m ? "https://drive.google.com/thumbnail?id=" + m[1] + "&sz=w480" : ""; };
const ldCsv = rows => rows.map(r => r.map(v => { v = String(v == null ? "" : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(",")).join("\n");
function openLiveDash(off, tab){
  const d = $("#dlg"); LD.off = off || 0; LD.tab = tab || LD.tab || "ov"; d.classList.add("wide");
  if (!d.dataset.wideHook){ d.dataset.wideHook = "1"; d.addEventListener("close", () => { d.classList.remove("wide"); clearInterval(TCA.timer); }); }
  d.classList.add("ldpage");
  if (!d.dataset.ldHook){ d.dataset.ldHook = "1"; d.addEventListener("close", () => { d.classList.remove("ldpage"); $("#dlgBody").classList.remove("ldp"); if (LDG.map){ try { LDG.map.remove(); } catch(e){} LDG.map = null; } }); }
  if (LDG.map){ try { LDG.map.remove(); } catch(e){} LDG.map = null; }
  LDG.fitted = false;
  const day = ldDay(-LD.off), dayDate = new Date(Date.now() - LD.off * 864e5);
  const ago = (t, now) => { if (!t) return ""; const sec = Math.floor((now - t) / 1000), m = Math.floor(sec / 60); return sec < 45 ? "just now" : m < 1 ? sec + " s ago" : m < 60 ? m + " min ago" : Math.floor(m / 60) + " h " + (m % 60) + " min ago"; };
  const tm = t => t ? new Date(t).toLocaleTimeString([], {hour: "numeric", minute: "2-digit"}) : "";
  LD.draw = () => {
    if (!d.open || !$("#ldMark")) return;
    const now = Date.now(), raw = ldFold(ldMerge(Object.entries(LD.docs).map(([id, x]) => Object.assign({id}, x)).filter(x => !x.sec)));
    const runs = [...new Set(raw.map(x => x.run).filter(Boolean))].sort(), drivers = [...new Set(raw.map(x => x.driver).filter(Boolean))].sort();
    const rs = $("#ldRun"), ds = $("#ldDrv");
    const fill = (sel, vals, all, cur) => { const h = `<option value="">${all}</option>` + vals.map(v => `<option${v === cur ? " selected" : ""}>${esc(v)}</option>`).join(""); if (sel.dataset.h !== h){ sel.innerHTML = h; sel.dataset.h = h; } };
    fill(rs, runs, "All runs", LD.run || ""); fill(ds, drivers, "Everyone", LD.drv || "");
    const q = LD.q.trim().toLowerCase();
    const all = raw.filter(x => (!LD.run || x.run === LD.run) && (!LD.drv || x.driver === LD.drv));
    const list = all.filter(x => !q || [x.driver, x.property, x.address, x.run, x.status, x.truck, x.comments, x.notdone, x.workdone].join(" ").toLowerCase().includes(q)).sort((a, b) => (b.at || 0) - (a.at || 0));
    LD.list = list;   // (Export CSV takes the tile filter too, below)
    const cnt = st => all.filter(x => x.status === st).length;
    const visited = new Set(all.filter(x => /Completed|Partially Done|Not Attempted/.test(x.status)).map(x => (x.property || x.address || "").toLowerCase())).size;
    const pill = st => `<span class="ldp-pill ${LD_ST[st] || "o"}">${esc(ldStatus(st))}</span>`;
    const short = r => String(r || "").replace(/^SALT /, "").replace(/ 20\d\d-\d\d$/, "");
    const stopTxt = x => `${x.stop ? "#" + esc(x.stop) + " · " : ""}${esc(x.property || x.address || "(no stop)")}${x.run ? ` · <span class="ldp-mut">${esc(short(x.run))}</span>` : ""}`;
    const tile = (dot, lbl, n, sub, k) => `<button type="button" class="ldp-tile${LD.st === k ? " on" : ""}" data-ldst="${k}"><div class="ldp-tl"><i style="background:${dot}"></i>${lbl}</div><b>${n}</b><small>${sub}</small></button>`;
    const stOk = x => !LD.st || (LD.st === "photo" ? x.photos.some(Boolean) : LD.st === "visited" ? /Completed|Partially Done|Not Attempted/.test(x.status) : LD.st === "resv" ? !!x.resv : x.status === LD.st);
    const shown = list.filter(stOk);
    const tmBy = {}; Object.values(TM.docs || {}).forEach(t => { tmBy[ldNorm(t.n)] = t; });
    // who is out right now: GPS on and a fix in the last 2½ minutes
    const live = LDG.people.filter(ldLive).filter(p => !LD.drv || ldNorm(p.name) === ldNorm(LD.drv));
    const byName = {}; raw.forEach(x => { const k = ldNorm(x.driver); (byName[k] = byName[k] || []).push(x); });
    Object.values(byName).forEach(a => a.sort((p, q2) => (q2.at || 0) - (p.at || 0)));
    $("#ldSum").textContent = `${live.length} out now · ${drivers.length} driver${drivers.length === 1 ? "" : "s"} today · ${all.length} entr${all.length === 1 ? "y" : "ies"}`;
    document.querySelectorAll("#ldTabs [data-ldt]").forEach(b => b.classList.toggle("on", b.dataset.ldt === LD.tab));
    const mw = $("#ldMapWrap"); mw.style.display = LD.tab === "ov" || LD.tab === "map" ? "" : "none"; mw.classList.toggle("big", LD.tab === "map");
    let html = "";
    if (LD.tab === "ov"){
      const attn = all.filter(x => /Not Attempted|Partially Done/.test(x.status)).sort((a, b) => (b.at || 0) - (a.at || 0));
      html = `<div class="ldp-sec"><h2>Where is everyone</h2><span class="ldp-note">Only people with GPS on and sending now · updates every 15 s</span></div>
      <div class="ldp-cards">${live.map(p => { const k = ldNorm(p.name), mine = byName[k] || [], x = mine[0], t = tmBy[k], near = ldNear(p.lat, p.lng);
        const clock = t && t.s ? (t.bc ? `☕ On break ${fmtHMS(now - t.bc)}` : `⏱️ On shift ${fmtHMS(Math.max(0, now - t.s - (t.bt || 0)))}`) : (p.shift ? "🟢 On shift" : "");
        return `<div class="ldp-card"><div class="ldp-ch"><span><i style="background:${ldDot(p.name)}"></i><b>${esc(p.name)}</b>${p.kind === "helper" ? ` <span class="ldp-mut">helper</span>` : ""}</span>${x ? pill(x.status) : ""}</div>
          <div class="ldp-l">📍 ${near ? `Near ${near.n ? "#" + esc(near.n) + " " : ""}${esc(near.p.name || near.p.address || "")} <span class="ldp-mut">· ${near.d < 1000 ? Math.round(near.d) + " m" : (near.d / 1000).toFixed(1) + " km"} · ${esc(short(near.l.name))}</span>` : `${(+p.lat).toFixed(4)}, ${(+p.lng).toFixed(4)}`}</div>
          <div class="ldp-l ldp-mut">GPS <b data-ago="${p.t}">${ago(p.t, now)}</b>${p.acc ? ` · ±${Math.round(p.acc)} m` : ""}${p.truck ? " · 🚚 " + esc(p.truck) : ""}${clock ? " · " + clock : ""}${p.nav ? "<br>🧭 " + esc(p.nav) : ""}</div>
          <div class="ldp-recent">${mine.slice(0, 3).map(e => `<div><span class="ldp-rtm">${tm(e.at)}</span>${pill(e.status)} <span>${stopTxt(e)}</span></div>`).join("") || `<div class="ldp-mut">Nothing submitted yet today</div>`}</div>
          <div class="ldp-acts"><button class="ldp-btn" data-ldgo="${esc(p.name)}">🗺️ Show on map</button><a class="ldp-btn" href="https://www.google.com/maps?q=${p.lat},${p.lng}" target="_blank" rel="noopener">Google Maps</a></div></div>`; }).join("")
        || `<p class="ldp-empty">${LDG.at ? "No one is sending GPS right now." : "Checking who is out…"}</p>`}</div>
      <div class="ldp-tiles">
        ${tile("#188038", "Completed", cnt("Completed"), "stops finished", "Completed")}${tile("#f9ab00", "Partially done", cnt("Partially Done"), "follow up", "Partially Done")}
        ${tile("#d93025", "Not attempted", cnt("Not Attempted"), "check the reasons", "Not Attempted")}
        ${tile("#8e44ad", '<span class="saltico" style="margin:0"></span>Salt refills', cnt("Salt refill"), "loads", "Salt refill")}${tile("#1a73e8", "Photos", all.reduce((n, x) => n + x.photos.filter(Boolean).length, 0), "sent in", "photo")}
        ${tile("#1a73e8", "Properties visited", visited, "see each property", "visited")}${tile("#e37400", "↻ Re-Service", all.filter(x => x.resv).length, "done again", "resv")}${tile("#1D3F8C", "Out now", live.length, "GPS on", "out")}</div>
      ${attn.length ? `<div class="ldp-sec"><h2>Needs attention <span class="ldp-n">${attn.length}</span> <button class="ldp-btn ldp-hide" id="ldAttnTog">${LD.hideAttn ? "Show" : "Hide"}</button></h2><span class="ldp-note">Not attempted · partially done</span></div>${LD.hideAttn ? "" : `<div class="ldp-feed">${attn.map(x => ldRow(x, now, ago, pill, stopTxt)).join("")}</div>`}` : ""}
      <div id="ldAct"></div>
      ${(LD.list = shown, "")}<div class="ldp-sec"><h2>Activity <span class="ldp-n">${shown.length}</span>${LD.st && LD.st !== "out" ? ` <button class="ldp-btn ldp-hide" id="ldStClear">Showing: ${esc({photo: "Photos", visited: "Properties visited", resv: "Re-Service"}[LD.st] || ldStatus(LD.st))} ✕</button>` : ""}</h2><span class="ldp-note">Newest first · tap a box above to show only that kind</span></div>
      <div class="ldp-feed">${shown.map(x => ldRow(x, now, ago, pill, stopTxt)).join("") || `<p class="ldp-empty">${LD.err ? "Couldn't reach live data (" + esc(LD.err) + ")." : FB.db ? "Nothing logged yet." : "Connecting…"}</p>`}</div>`;
    } else if (LD.tab === "map"){
      html = `<p class="ldp-note" style="margin-top:8px">● crew (GPS in the last 2½ min) · small dots = work logged today, coloured by result. Tap anything for details.</p>`;
    } else if (LD.tab === "ph"){
      const ph = []; list.forEach(x => x.photos.filter(Boolean).forEach(u => ph.push(Object.assign({}, x, {photo: u}))));
      html = `<div class="ldp-sec"><h2>Photos <span class="ldp-n">${ph.length}</span></h2><span class="ldp-note">Tap a photo to open it full size</span></div>
        <div class="ldp-photos">${ph.map(x => { const th = ldThumb(x.photo); return `<a class="ldp-photo" href="${esc(x.photo)}" target="_blank" rel="noopener">
          ${th ? `<img src="${th}" loading="lazy" alt="" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'ldp-noimg',textContent:'📷'}))">` : `<span class="ldp-noimg">📷</span>`}
          <div><b>${esc(x.driver || "")}</b> · ${tm(x.at)}<br><span class="ldp-mut">${stopTxt(x)}</span></div></a>`; }).join("") || `<p class="ldp-empty">No photos yet. They appear a few seconds after the driver sends them.</p>`}</div>`;
    } else if (LD.tab === "pe"){
      const ppl = {}; all.forEach(x => { const k = x.driver || "?"; const r = ppl[k] || (ppl[k] = {n: k, e: 0, c: 0, p: 0, na: 0, rf: 0, ph: 0, f: Infinity, l: 0});
        r.e++; if (x.status === "Completed") r.c++; if (x.status === "Partially Done") r.p++; if (x.status === "Not Attempted") r.na++; if (x.status === "Salt refill") r.rf++; r.ph += x.photos.filter(Boolean).length;
        r.f = Math.min(r.f, x.at || Infinity); r.l = Math.max(r.l, x.at || 0); });
      html = `<div class="ldp-sec"><h2>People <span class="ldp-n">${Object.keys(ppl).length}</span></h2><span class="ldp-note">Tap a name to see only their work</span></div>
        <div class="tca-tw"><table class="tca-t"><thead><tr><th>Name</th><th>Now</th><th class="n">Entries</th><th class="n">Completed</th><th class="n">Partial</th><th class="n">Not att.</th><th class="n">Refills</th><th class="n">Photos</th><th class="n">First</th><th class="n">Last</th></tr></thead><tbody>
        ${Object.values(ppl).sort((a, b) => b.l - a.l).map(r => { const g = LDG.people.find(p => ldNorm(p.name) === ldNorm(r.n)), t = tmBy[ldNorm(r.n)];
          const now2 = ldLive(g) ? `<span class="pill on">📍 GPS on</span>` : `<span class="pill off">${g ? "No signal" : "—"}</span>`;
          return `<tr data-ldpe="${esc(r.n)}"><td class="ldt-h"><b>${esc(r.n)}</b></td><td data-l="Now">${now2}${t && t.s ? (t.bc ? ` <span class="pill br">☕</span>` : ` <span class="pill on">⏱️</span>`) : ""}</td>
          <td class="n" data-l="Entries">${r.e}</td><td class="n" data-l="Completed">${r.c}</td><td class="n" data-l="Partial">${r.p}</td><td class="n" data-l="Not att.">${r.na}</td><td class="n" data-l="Refills">${r.rf}</td><td class="n" data-l="Photos">${r.ph}</td><td class="n" data-l="First">${tm(r.f)}</td><td class="n" data-l="Last">${tm(r.l)}</td></tr>`; }).join("")}</tbody></table></div>`;
    } else if (LD.tab === "pr"){
      const pr = {}; all.filter(x => /Completed|Partially Done|Not Attempted|Photo/.test(x.status)).forEach(x => { const k = String(x.property || x.address || "").toLowerCase(); if (!k) return;
        const r = pr[k] || (pr[k] = {n: x.property || x.address, run: x.run, stop: x.stop, v: 0, last: null, who: new Set(), ph: 0}); r.v++; r.who.add(x.driver); r.ph += x.photos.filter(Boolean).length;
        if (x.status !== "Photo" && (!r.last || (x.at || 0) > (r.last.at || 0))) r.last = x; });
      html = `<div class="ldp-sec"><h2>Properties <span class="ldp-n">${Object.keys(pr).length}</span></h2><span class="ldp-note">Latest result per property (work finished on a later visit counts as done)</span></div>
        <div class="tca-tw"><table class="tca-t"><thead><tr><th>Property</th><th>Run</th><th>Result</th><th class="n">Entries</th><th class="n">Photos</th><th>Who</th><th class="n">Last</th><th>Still not done</th></tr></thead><tbody>
        ${Object.values(pr).sort((a, b) => ((b.last || {}).at || 0) - ((a.last || {}).at || 0)).map(r => `<tr data-ldpr="${esc(r.n)}"><td class="ldt-h"><b>${r.stop ? "#" + esc(r.stop) + " " : ""}${esc(r.n)}</b></td><td data-l="Run">${esc(short(r.run))}</td>
          <td data-l="Result">${r.last ? pill(r.last.status) : ""}</td><td class="n" data-l="Entries">${r.v}</td><td class="n" data-l="Photos">${r.ph || "---"}</td><td data-l="Who">${esc([...r.who].join(", "))}</td><td class="n" data-l="Last">${r.last ? tm(r.last.at) : ""}</td><td style="white-space:normal" data-l="Still not done">${r.last && r.last.notdone ? "⚠️ " + esc(r.last.notdone) : ""}</td></tr>`).join("")}</tbody></table></div>`;
    }
    $("#ldBody").innerHTML = html;
    $("#ldState").innerHTML = LD.unsub ? `<i class="on"></i>Live${LD.at ? " · updated " + ago(LD.at, now) : ""}` : `<i></i>Connecting…`;
    $("#ldBody").querySelectorAll("[data-ldgo]").forEach(b => b.onclick = () => { const p = LDG.people.find(x => x.name === b.dataset.ldgo); if (p && LDG.map){ $("#ldMapWrap").scrollIntoView({behavior: "smooth"}); LDG.map.setView([p.lat, p.lng], 16); } });
    $("#ldBody").querySelectorAll("[data-ldst]").forEach(b => b.onclick = () => { const k = b.dataset.ldst;
      if (k === "out"){ const w = $("#ldBody .ldp-cards"); if (w) w.scrollIntoView({behavior: "smooth", block: "start"}); return; }
      LD.st = LD.st === k ? "" : k; LD.draw(); const a = $("#ldAct"); if (a && LD.st) a.scrollIntoView({behavior: "smooth", block: "start"}); });
    { const c = $("#ldStClear"); if (c) c.onclick = () => { LD.st = ""; LD.draw(); }; }
    { const tg = $("#ldAttnTog"); if (tg) tg.onclick = () => { LD.hideAttn = !LD.hideAttn; try { localStorage.setItem("routemaps:ldHideAttn", LD.hideAttn ? "1" : ""); } catch(e){}
      LD.draw(); if (LD.hideAttn){ const a = $("#ldAct"); if (a) a.scrollIntoView({behavior: "smooth", block: "start"}); } }; }
    $("#ldBody").querySelectorAll("[data-ldpe]").forEach(r => r.onclick = () => { LD.drv = r.dataset.ldpe; LD.tab = "ov"; LD.draw(); });
    $("#ldBody").querySelectorAll("[data-ldpr]").forEach(r => r.onclick = () => { LD.q = r.dataset.ldpr; $("#ldQ").value = LD.q; LD.tab = "ov"; LD.draw(); });
    ldMapDraw(live, all, pill, stopTxt, tm);
  };
  $("#dlgBody").classList.add("ldp");
  $("#dlgBody").innerHTML = `<div id="ldMark" class="ldp-head"><button type="button" id="ldX" class="ldp-x" title="Close the Live Dashboard">✕ Close</button><img src="ew-logo-192.png" alt=""><h1>Live Dashboard</h1><span class="ldp-state" id="ldState"></span>
      <span class="ldp-tabs" id="ldTabs"><button data-ldt="ov">Overview</button><button data-ldt="map">Map</button><button data-ldt="ph">Photos</button><button data-ldt="pe">People</button><button data-ldt="pr">Properties</button></span>
      <button class="ldp-full" id="ldFull">📊 Full dashboard</button></div>
    <div class="ldp-bar"><span class="ldp-lbl">DATES</span><button data-ldo="0" class="${LD.off === 0 ? "on" : ""}">Today</button><button data-ldo="1" class="${LD.off === 1 ? "on" : ""}">Yesterday</button></div>
    <div class="ldp-main"><div class="ldp-title"><h1>${esc(dayDate.toLocaleDateString([], {weekday: "long", month: "short", day: "numeric"}))}</h1><span id="ldSum"></span></div>
      <div class="ldp-filter"><label>RUN<select id="ldRun"></select></label><label>DRIVER / HELPER<select id="ldDrv"></select></label>
        <label class="grow">SEARCH<input id="ldQ" type="search" placeholder="Stop, address, comment…" value="${esc(LD.q)}"></label>
        <span class="ldp-fbtns"><button class="ldp-btn" id="ldCsv">Export CSV</button><button class="ldp-btn" id="ldPrint">Print / PDF</button><button class="ldp-btn" id="ldClear">Clear filters</button></span></div>
      <div id="ldMapWrap"><div id="ldMap"></div><div class="ldp-maptog"><label><input type="checkbox" id="ldShowCrew" checked> Crew</label><label><input type="checkbox" id="ldShowWork" checked> Work</label></div></div>
      <div id="ldBody"></div></div>`;
  if (!d.open) d.showModal();
  $("#ldQ").oninput = e => { LD.q = e.target.value; LD.draw(); };
  $("#ldRun").onchange = e => { LD.run = e.target.value; LD.draw(); };
  $("#ldDrv").onchange = e => { LD.drv = e.target.value; LD.draw(); };
  $("#ldClear").onclick = () => { LD.q = ""; LD.run = ""; LD.drv = ""; $("#ldQ").value = ""; LD.draw(); };
  $("#ldShowCrew").onchange = $("#ldShowWork").onchange = () => LD.draw();
  $("#ldCsv").onclick = () => { const L2 = LD.list || []; download("live-" + day + ".csv", ldCsv([["Time", "Driver", "Helpers", "Status", "Run", "Stop", "Property", "Address", "Truck", "Work done", "Not done", "Materials", "Comments", "Photo"]]
    .concat(L2.map(x => [x.at ? new Date(x.at).toLocaleString() : "", x.driver, x.helpers, ldStatus(x.status), x.run, x.stop, x.property, x.address, x.truck, x.workdone, x.notdone, x.materials, x.comments, x.photos.filter(Boolean).join(" ")]))), "text/csv"); };
  $("#ldPrint").onclick = () => window.print();
  $("#ldFull").onclick = () => { d.close(); setTimeout(openDash, 0); };
  $("#ldX").onclick = () => { if (/^#live/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search); d.close(); };
  $("#dlgBody").querySelectorAll("[data-ldo]").forEach(b => b.onclick = () => openLiveDash(+b.dataset.ldo));
  $("#dlgBody").querySelectorAll("[data-ldt]").forEach(b => b.onclick = () => { LD.tab = b.dataset.ldt; LD.draw(); if (LDG.map) setTimeout(() => LDG.map.invalidateSize(), 50); });
  if (!FB.db) fbStart();
  ldListen(day); tmListen(); ldGps(); LD.draw();
  clearInterval(LD.timer);
  LD.timer = setInterval(() => { if (!d.open || !$("#ldMark")){ clearInterval(LD.timer); return; }
    if (!LD.unsub && FB.db) ldListen(day); tmListen();
    const n = Date.now(); document.querySelectorAll("#ldBody [data-ago]").forEach(e => { const t = +e.dataset.ago; if (t) e.textContent = ago(t, n); });
    if (n - LDG.at > 15000 && !document.hidden) ldGps();
    if (n % 15000 < 1000) LD.draw();
  }, 1000);
}
const LD_COL = {"Completed": "#188038", "Partially Done": "#f9ab00", "Not Attempted": "#d93025", "Salt refill": "#8e44ad", "Photo": "#1a73e8"};
function ldMapDraw(live, all, pill, stopTxt, tm){
  const wrap = $("#ldMapWrap"); if (!wrap || wrap.style.display === "none") return;
  if (!LDG.map){
    LDG.map = L.map("ldMap", {zoomControl: true, attributionControl: true}).setView([43.7, -79.4], 11);
    (MAPBOX_TOKEN ? L.tileLayer("https://api.mapbox.com/styles/v1/mapbox/streets-v12/tiles/512/{z}/{x}/{y}@2x?access_token=" + MAPBOX_TOKEN,
        {tileSize: 512, zoomOffset: -1, maxZoom: 20, attribution: '© <a href="https://www.mapbox.com/about/maps/" target="_blank">Mapbox</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>'})
      : L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", {maxZoom: 19, attribution: "Tiles © Esri"})).addTo(LDG.map);
    LDG.crew = L.layerGroup().addTo(LDG.map); LDG.work = L.layerGroup().addTo(LDG.map);
    setTimeout(() => LDG.map && LDG.map.invalidateSize(), 60);
  }
  LDG.crew.clearLayers(); LDG.work.clearLayers();
  const pts = [];
  if ($("#ldShowWork") && $("#ldShowWork").checked) all.forEach(x => { const la = parseFloat(x.gpslat), ln = parseFloat(x.gpslng); if (!isFinite(la) || !isFinite(ln) || (!la && !ln)) return;
    const th = ldThumb(x.photo);
    L.circleMarker([la, ln], {radius: 7, color: "#fff", weight: 2, fillColor: LD_COL[x.status] || "#80868b", fillOpacity: .95}).addTo(LDG.work)
      .bindPopup(ldPop(x, pill), {maxWidth: 340, minWidth: 260, maxHeight: Math.max(220, Math.min(460, LDG.map.getSize().y - 70)), autoPanPadding: [16, 16], className: "ldp-popw"});
    pts.push([la, ln]); });
  if ($("#ldShowCrew") && $("#ldShowCrew").checked) live.forEach(p => { const ini = String(p.name || "?").split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
    L.marker([p.lat, p.lng], {zIndexOffset: 1000, icon: L.divIcon({className: "", iconSize: [36, 36], iconAnchor: [18, 18],
      html: `<div style="width:36px;height:36px;border-radius:50%;background:${ldDot(p.name)};color:#fff;font:700 13px system-ui;display:flex;align-items:center;justify-content:center;border:3px solid #fff;box-shadow:0 1px 5px rgba(0,0,0,.45)">${esc(ini)}</div>`})})
      .addTo(LDG.crew).bindTooltip(esc(p.name), {direction: "top", offset: [0, -16]})
      .bindPopup(`<b>${esc(p.name)}</b>${p.truck ? " · 🚚 " + esc(p.truck) : ""}<br>GPS ${agoTxt(p.t)}${p.acc ? " · ±" + Math.round(p.acc) + " m" : ""}${p.nav ? "<br>🧭 " + esc(p.nav) : ""}<br><a href="https://www.google.com/maps?q=${p.lat},${p.lng}" target="_blank" rel="noopener">Open in Google Maps</a>`);
    pts.push([p.lat, p.lng]); });
  if (!LDG.fitted && pts.length){ LDG.fitted = true; LDG.map.fitBounds(pts, {padding: [40, 40], maxZoom: 15}); }
}
// A photo sent on its own goes with that visit's report (same driver, same property, within 90 min), like the full dashboard
// 🗺️ Live Dashboard map: everything about a serviced property in one tidy card
function ldPop(x, pill){
  const short = r => String(r || "").replace(/^SALT /, "").replace(/ 20\d\d-\d\d$/, "");
  const hhmm = t => t ? new Date(t).toLocaleTimeString([], {hour: "numeric", minute: "2-digit"}) : "";
  const row = (ic, lab, v, raw) => v ? `<div class="ldpop-r"><span class="ldpop-i">${ic}</span><div><small>${lab}</small><div>${raw ? v : esc(String(v))}</div></div></div>` : "";
  const nm = x.property || x.address || "(no stop)", addr = x.property && x.address && x.address !== x.property ? x.address : "";
  const phs = (x.photos || []).filter(Boolean), th = u => ldThumb(u);
  return `<div class="ldpop">
    <div class="ldpop-h">${pill(x.status)}<span class="ldpop-t">${esc(hhmm(x.at))}</span></div>
    <div class="ldpop-n">${x.stop ? `<span class="ldpop-stop">#${esc(x.stop)}</span>` : ""}${esc(nm)}</div>
    ${addr ? `<div class="ldpop-a">${esc(addr)}</div>` : ""}
    ${x.run ? `<div class="ldpop-a">${esc(short(x.run))}</div>` : ""}
    <div class="ldpop-b">
      ${row("👷", "Done by", esc(x.driver || "") + (x.helpers ? ` <span style="color:#6b7385">+ ${esc(x.helpers)}</span>` : "") + (x.truck ? ` <span style="color:#6b7385">· 🚚 ${esc(x.truck)}</span>` : ""), true)}
      ${x.teamDone ? row("↻", "Finished later", (x.teamDone === "Not Attempted" ? "Not attempted" : "Partly done") + " at first, finished" + (x.finBy ? " by " + x.finBy + (x.finAt ? " at " + hhmm(x.finAt) : "") : " on a later visit")) : ""}
      ${x.firstBy ? row("👷", "Work first done by", x.firstBy + (x.firstAt ? " at " + hhmm(x.firstAt) : "")) : ""}
      ${row("✅", "Work done", x.workdone)}
      ${row("⚠️", "Not done", x.notdone)}
      ${row('<span class="saltico"></span>', "Materials", x.materials)}
      ${row("💬", "Comments", x.comments)}
      ${x.resv ? row("↻", "Re-service", "Yes") : ""}
    </div>
    ${phs.length ? `<div class="ldpop-ph${phs.length === 1 ? " one" : ""}">${phs.map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener" title="Open photo ${i + 1}">${th(u) ? `<img src="${th(u)}" alt="Photo ${i + 1}" loading="lazy" referrerpolicy="no-referrer">` : `<span>📷 Photo ${i + 1}</span>`}</a>`).join("")}</div>
      <small class="ldpop-tip">Tap a photo to open it full size</small>` : (x.photos || []).length ? `<small class="ldpop-tip">📷 Photo still uploading…</small>` : ""}
  </div>`;
}
function ldFold(list){
  const isRep = x => /^(Completed|Partially Done|Not Attempted|In progress|Service started)$/.test(x.status);
  const pk = x => String(x.property || x.address || "").trim().toLowerCase();
  const out = list.map(x => Object.assign({}, x, {photos: x.photo ? [x.photo] : []}));
  const reps = out.filter(isRep), drop = new Set();
  out.forEach(ph => { if (ph.status !== "Photo") return;
    let best = null, bd = Infinity;
    reps.forEach(r => { if (ldNorm(r.driver) !== ldNorm(ph.driver)) return;
      if (!((pk(r) && pk(r) === pk(ph)) || (ph.stop && String(r.stop) === String(ph.stop) && r.run === ph.run))) return;
      const dt = Math.abs((r.at || 0) - (ph.at || 0)); if (dt <= 5400e3 && dt < bd){ bd = dt; best = r; } });
    if (best){ best.photos = best.photos.concat(ph.photos.length ? ph.photos : [""]); drop.add(ph); }
  });
  return out.filter(x => !drop.has(x)).map(x => { const rs = /↻\s*Re-Service/i.test(x.workdone || "");
    return Object.assign(x, {photo: x.photos.find(Boolean) || x.photo || "", resv: rs, workdone: rs ? String(x.workdone).replace(/(;\s*)?↻\s*Re-Service/ig, "").replace(/^\s*;\s*/, "").trim() : x.workdone}); });
}
function ldMerge(list){
  const key = x => (x.date || "") + "|" + String(x.property || x.address || "").trim().toLowerCase();
  const parts = v => String(v || "").split(/[;\n\u2424]|,(?![^(]*\))/).map(t => t.trim().toLowerCase()).filter(Boolean);
  const work = list.filter(x => /^(Completed|Partially Done)$/.test(x.status));
  const out = list.map(x => Object.assign({}, x)), byId = {}; out.forEach(x => byId[x.id] = x);
  out.forEach(x => { if (!/^(Partially Done|Not Attempted)$/.test(x.status) || !x.notdone) return;
    const left = parts(x.notdone); if (!left.length) return;
    // later entries on the same property that did what this one left (newest last)
    const later = work.filter(w => w.id !== x.id && key(w) === key(x) && (w.at || 0) >= (x.at || 0) && parts(w.workdone).some(t => left.includes(t))).sort((a, b2) => (a.at || 0) - (b2.at || 0));
    const did = new Set(); work.filter(w => key(w) === key(x)).forEach(w => parts(w.workdone).forEach(t => did.add(t)));
    if (!left.every(t => did.has(t))) return;
    const fin = later[later.length - 1];
    Object.assign(x, {status: "Completed", teamDone: x.status, notdone: "", finBy: fin ? fin.driver : "", finAt: fin ? fin.at : 0});
    later.forEach(w => { const o = byId[w.id]; if (o && !o.firstBy) Object.assign(o, {firstBy: x.driver, firstAt: x.at}); });
  });
  return out;
}
function ldRow(x, now, ago, pill, stopTxt){
  const fresh = LD.flash[x.id] && now - LD.flash[x.id] < 8000;
  const hhmm = t => t ? new Date(t).toLocaleTimeString([], {hour: "numeric", minute: "2-digit"}) : "";
  const extra = [x.teamDone && "↻ " + (x.teamDone === "Not Attempted" ? "Not attempted" : "Partly done") + " at first, finished on a later visit" + (x.finBy ? " by " + x.finBy + (x.finAt ? " at " + hhmm(x.finAt) : "") : ""),
    x.firstBy && "👷 Work first done by " + x.firstBy + (x.firstAt ? " at " + hhmm(x.firstAt) : ""), x.workdone && "✅ " + x.workdone, x.notdone && "⚠️ " + x.notdone, x.comments && "💬 " + x.comments]
    .filter(Boolean).map(t => esc(String(t))).concat(x.materials ? [`<span class="saltico"></span>${esc(String(x.materials))}`] : []).join("<br>");
  const t = x.at ? new Date(x.at).toLocaleTimeString([], {hour: "numeric", minute: "2-digit"}) : "";
  const phs = (x.photos || []).map((u, i) => /^https:\/\/drive\.google\.com\//.test(u) ? `<a class="ldp-ph" href="${esc(u)}" target="_blank" rel="noopener" title="Photo ${i + 1}">📷</a>` : `<span class="ldp-ph ldp-mut" title="Photo still uploading">📷…</span>`).join("");
  return `<div class="ldp-row${fresh ? " fresh" : ""}${x.resv ? " ldp-resv" : ""}"><div class="ldp-rt">${t}<small data-ago="${x.at || 0}">${ago(x.at, now)}</small></div>
    <div class="ldp-rm"><div class="ldp-rh"><span><i style="background:${ldDot(x.driver || "")}"></i><b>${esc(x.driver || "")}</b>${x.helpers ? ` <span class="ldp-mut">+ ${esc(x.helpers)}</span>` : ""}</span></div>
      <div class="ldp-l">${stopTxt(x)}</div>${extra ? `<div class="ldp-ex">${extra}</div>` : ""}</div>
    <div class="ldp-rs">${x.resv ? `<span class="ldp-pill rs">↻ Re-Service</span>` : ""}${pill(x.status)}${phs ? `<div class="ldp-phs">${phs}</div>` : ""}</div></div>`;
}
let ctTimer = 0;
// 👷 Employees (admins, ☰ › Dashboard): everyone in one table, live: who's clocked in / out / on break, their timer, today, pay week,
// breaks, section, day start and clock-out time, last GPS spot, with filters. Admins can clock someone in or out from here
// (it goes to that person's synced clock, so their phone picks it up within seconds). 🗂 Time Cards opens the summary / entries.
const EMP = {tab: "all", f: {emp: "", grp: "", pos: "", sec: ""}, panel: false, roster: null, clk: {}, clkUn: {}, live: {}, liveAt: 0, at: 0, timer: 0, busy: {}};
const empKey = n => String(n || "").replace(/\s*\((admin|other)\)\s*$/i, "").trim().toLowerCase();
async function empRoster(){
  try { const j = await adminApi("drivers.list"); if (j && j.ok){ const r = [];
      (j.drivers || []).forEach(x => { r.push({n: x.name, pin: x.pin, kind: "driver", secs: x.sections || []});
        (x.helpers || []).forEach(h => r.push({n: (h.name || "Helper") + " (Helper)", pin: h.pin, kind: "helper", secs: x.sections || []})); });
      EMP.roster = r; } } catch(e){}
}
async function empLive(){ if (Date.now() - EMP.liveAt < 30e3) return; EMP.liveAt = Date.now();
  try { const j = await adminApi("live.list"); if (j && j.ok){ const m = {}; (j.people || []).forEach(p => { const k = empKey(p.name); if (k && (!m[k] || (p.t || 0) > (m[k].t || 0))) m[k] = p; }); EMP.live = m; } } catch(e){} }
async function empClkListen(person){
  if (!FB.db || !person.ck || EMP.clkUn[person.ck]) return;
  const id = await clkDocId(person.ck); person.cid = id;
  EMP.clkUn[person.ck] = FB.db.collection("clk").doc(id).onSnapshot(sn => { EMP.clk[person.ck] = sn.exists ? sn.data() : null; }, () => {});
}
// one person's state from their phone (tm) or their synced clock (clk), whichever changed last
function empState(p, now){
  const x = p.tm, c = p.ck ? EMP.clk[p.ck] : null;
  let s = 0, bt = 0, bc = 0, tc = [], sec = "", t = 0;
  if (x){ s = x.s || 0; bt = x.bt || 0; bc = x.bc || 0; tc = (x.tc || []).slice(); sec = x.sc || ""; t = x.t || 0; }
  if (c && (fromS(c.t, c.v) || 0) > t){ const v = c.v;
    s = c.s && c.s.t ? fromS(c.s.t, v) : 0; bt = c.b ? (c.b.tot || 0) : 0; bc = c.b && c.b.cur ? fromS(c.b.cur, v) : 0; sec = c.s ? (c.s.sec || sec) : sec;
    const all = tc.concat((c.tc || []).map(e => ({s: fromS(e.s, v), e: fromS(e.e, v), b: e.b || 0, sec: e.sec}))).sort((a, b) => a.s - b.s), out = [];
    all.forEach(e => { const q = out[out.length - 1]; if (q && Math.abs(q.s - e.s) < 5000){ if ((e.e || 0) > (q.e || 0)) q.e = e.e; } else out.push({...e}); }); tc = out; }
  const day0 = new Date(now).setHours(0, 0, 0, 0), ws = payWeekStart(now), brk = bt + (bc ? now - bc : 0), worked = s ? Math.max(0, now - s - brk) : 0;
  const sh = tc.map(e => ({s: e.s, e: e.e, b: e.b || 0, l: Math.max(0, (e.e || now) - e.s - (e.b || 0)), sec: e.sec || ""})); if (s) sh.push({s, e: 0, b: brk, l: worked, sec});
  const today = sh.filter(e => e.s >= day0), last = sh.filter(e => e.e).sort((a, b) => b.e - a.e)[0];
  return {on: !!s, brk: !!bc, s, bc, worked, brkTot: brk, sec: sec || (last && last.sec) || "",
    td: today.reduce((a, e) => a + e.l, 0), wk: sh.filter(e => e.s >= ws).reduce((a, e) => a + e.l, 0), tdBrk: today.reduce((a, e) => a + e.b, 0),
    dayStart: today.length ? Math.min(...today.map(e => e.s)) : 0, outT: !s && last && last.e >= day0 ? last.e : 0};
}
function empPeople(){
  const by = {};
  (EMP.roster || []).forEach(r => { const k = empKey(r.n); by[k] = {n: r.n, ck: r.pin ? "pin:" + String(r.pin).trim() : "", kind: r.kind, secs: r.secs, tm: null, tmId: ""}; });
  tmPeople().forEach(({id, x}) => { const k = empKey(x.n); const adm = /\(admin\)\s*$/i.test(x.n || "") || x.g === "admin";
    if (!by[k]) by[k] = {n: String(x.n || "Crew").replace(/\s*\(admin\)\s*$/i, ""), ck: adm ? "adm:" + k : "", kind: adm ? "admin" : (x.g || "driver"), secs: [], tm: null, tmId: ""};
    by[k].tm = x; by[k].tmId = id; if (adm) by[k].kind = "admin"; });
  return Object.values(by);
}
async function empClock(p, on){
  if (!p.ck){ toast("Can't clock " + p.n + " from here: no PIN on file.", 4000); return; }
  if (!FB.db){ fbStart(); toast("Still connecting… try again in a moment.", 3000); return; }
  const u = window.firebase && window.firebase.auth().currentUser; if (!u) return;
  if (!confirm(`${on ? "Clock in" : "Clock out"} ${p.n} now?`)) return;
  EMP.busy[p.ck] = 1;
  try {
    const id = p.cid || await clkDocId(p.ck), ref = FB.db.collection("clk").doc(id), sn = await ref.get(), c = sn.exists ? sn.data() : {}, now = Date.now(), st = empState(p, now);
    let tc = (c.tc || []).slice(); const v = 2, nowS = toS(now);
    if (!on && st.on) tc.push({s: toS(st.s), e: nowS, b: Math.round(st.brkTot || 0), sec: st.sec || ""});
    tc = tc.slice(-60);
    await ref.set({v, t: nowS, by: u.uid, s: on ? {t: nowS, sec: (p.secs && p.secs[0]) || "snow"} : null, b: null, tc});
    toast(`${on ? "▶ Clocked in" : "■ Clocked out"}: ${p.n}. Their phone updates within a few seconds.`, 3500);
  } catch(e){ toast("Couldn't change it: " + ((e && e.code) || "check your connection"), 4000); }
  delete EMP.busy[p.ck];
}
function openEmployees(){
  if (!isAdminNow()) return;
  const d = $("#dlg"); PG.armed = Date.now(); d.classList.add("wide");
  if (!FB.db) fbStart(); tmListen(); tcPplListen();
  if (!EMP.roster) empRoster().then(() => draw());
  empLive().then(() => draw());
  const fmtT = t => t ? fmtClockT(t) : "---", F = EMP.f;
  const draw = () => {
    if (!$("#empMark")) return;
    const now = Date.now(), all = empPeople().map(p => { if (p.ck && FB.db) empClkListen(p); return {p, st: empState(p, now)}; });
    const flt = all.filter(({p, st}) => (!F.emp || p.n === F.emp) && (!F.grp || tcGrp(p.tm || {n: p.n, g: p.kind}) === F.grp) && (!F.pos || tcPos(p.tm || {n: p.n, g: p.kind}) === F.pos)
      && (!F.sec || (st.sec || (p.secs || [])[0] || "snow") === F.sec || (p.secs || []).includes(F.sec)));
    const nIn = flt.filter(r => r.st.on && !r.st.brk).length, nBr = flt.filter(r => r.st.brk).length, nOut = flt.filter(r => !r.st.on).length;
    const L = flt.filter(r => EMP.tab === "all" || (EMP.tab === "in" ? r.st.on && !r.st.brk : EMP.tab === "br" ? r.st.brk : !r.st.on))
      .sort((a, b) => (b.st.on - a.st.on) || a.p.n.localeCompare(b.p.n));
    const nf = Object.values(F).filter(Boolean).length, ago = Math.round((now - (EMP.at || now)) / 60000);
    const tab = (k, n, l) => `<button type="button" class="emp-tab${EMP.tab === k ? " on" : ""}" data-et="${k}"><b>${n}</b><span>${l}</span></button>`;
    const box = $("#empBody");
    box.innerHTML = `<div class="emp-top">${tab("in", nIn, "Clocked In")}${tab("out", nOut, "Clocked Out")}${tab("br", nBr, "On Break")}${tab("all", flt.length, "Show All")}
        <div class="emp-r"><span class="emp-upd">Updated ${ago < 1 ? "just now" : ago + " min ago"}</span><button type="button" class="tca-nav" id="empRef" title="Refresh">⟳</button>
        <button type="button" class="btn" id="empTc">🗂 Time Cards</button><button type="button" class="tca-filt${nf ? " on" : ""}" id="empFilt">Filter${nf ? ` <b>${nf}</b>` : ""}</button></div></div>
      <div class="tca-tw"><table class="tca-t emp-t"><thead><tr><th>Employee</th><th></th><th class="n">GPS</th><th class="n">Timer</th><th class="n">Today</th><th class="n">Week</th><th class="n">Breaks</th><th>Section</th><th class="n">Day Start</th><th class="n">Clocked Out</th></tr></thead><tbody>
      ${L.map(({p, st}) => { const lv = EMP.live[empKey(p.n)], gps = st.on && lv && lv.lat && !lv.off ? `<a href="https://www.google.com/maps?q=${lv.lat},${lv.lng}" target="_blank" rel="noopener" title="Last location ${esc(fmtClockT(lv.t))}" style="text-decoration:none">📍</a>` : "---";
          const dot = st.brk ? "#f29900" : st.on ? "#1a73e8" : "#c4c9d4", busy = p.ck && EMP.busy[p.ck];
          return `<tr><td data-l="Employee" class="ldt-h"><span class="emp-dot" style="background:${dot}"></span><b>${esc(p.n)}</b></td>
            <td><div class="emp-acts"><button type="button" class="btn emp-go" data-eg="${esc(empKey(p.n))}" ${busy || !p.ck ? "disabled" : ""}>${st.on ? "Clock Out" : "Clock In"}</button><button type="button" class="btn emp-more" data-em="${esc(empKey(p.n))}" title="More">⋮</button></div></td>
            <td data-l="GPS" class="n">${gps}</td>
            <td data-l="Timer" class="n">${st.on ? (st.brk ? `<span style="color:#b06000">☕ ${fmtHMS(now - st.bc)}</span>` : fmtHMS(st.worked)) : "---"}</td>
            <td data-l="Today" class="n">${st.td ? hm(st.td) : "---"}</td><td data-l="Week" class="n">${hm(st.wk)}</td><td data-l="Breaks" class="n">${st.tdBrk >= 60000 ? hm(st.tdBrk) : "---"}</td>
            <td data-l="Section">${st.sec || (p.secs || [])[0] ? esc(TC_SEC[st.sec || (p.secs || [])[0]] || st.sec) : "---"}</td>
            <td data-l="Day Start" class="n">${fmtT(st.dayStart)}</td><td data-l="Clocked Out" class="n">${fmtT(st.outT)}</td></tr>`; }).join("")
        || `<tr><td colspan="10" style="text-align:center;color:#6b7385;padding:24px">${EMP.roster || FB.on ? "Nobody here." : "Loading…"}</td></tr>`}</tbody></table></div>
      <p class="tca-note">Pay week Thu–Wed. Clocking someone in or out here changes their own clock: their phone follows within a few seconds.</p>`;
    box.querySelectorAll("[data-et]").forEach(b => b.onclick = () => { EMP.tab = b.dataset.et; draw(); });
    $("#empRef").onclick = () => { EMP.liveAt = 0; EMP.roster = null; empRoster().then(draw); empLive().then(draw); EMP.at = Date.now(); draw(); };
    $("#empTc").onclick = () => { clearInterval(EMP.timer); d.classList.remove("wide"); openTimeCards("sum", 0); };
    $("#empFilt").onclick = () => { EMP.panel = true; panel(); };
    const find = k => all.find(r => empKey(r.p.n) === k);
    box.querySelectorAll("[data-eg]").forEach(b => b.onclick = async () => { const r = find(b.dataset.eg); if (!r) return; b.disabled = true; await empClock(r.p, !r.st.on); draw(); });
    box.querySelectorAll("[data-em]").forEach(b => b.onclick = () => { const r = find(b.dataset.em); if (!r) return;
      if (r.p.tmId){ clearInterval(EMP.timer); tcBackTo = "live"; d.classList.remove("wide"); openTimecard(undefined, r.p.tmId); }
      else toast(r.p.n + " hasn't used the clock yet, so there's no time card.", 3500); });
    if (EMP.panel) panel();
  };
  const panel = () => {
    document.querySelectorAll(".tcf-panel,.tcf-scrim").forEach(x => x.remove());
    const names = [...new Set(empPeople().map(p => p.n))].sort(), opt = (v, l, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(l)}</option>`;
    const sc = document.createElement("div"); sc.className = "tcf-scrim"; const pn = document.createElement("div"); pn.className = "tcf-panel";
    pn.innerHTML = `<div class="tcf-h">FILTER</div>
      <select class="tcf-sel${F.emp ? " set" : ""}" data-ef="emp">${opt("", "Employee", F.emp)}${names.map(n => opt(n, n, F.emp)).join("")}</select>
      <select class="tcf-sel${F.grp ? " set" : ""}" data-ef="grp">${opt("", "Employee Group", F.grp)}${TC_GRPS.map(g => opt(g, g, F.grp)).join("")}</select>
      <select class="tcf-sel${F.pos ? " set" : ""}" data-ef="pos">${opt("", "Position", F.pos)}${TC_POSS.map(g => opt(g, g, F.pos)).join("")}</select>
      <select class="tcf-sel${F.sec ? " set" : ""}" data-ef="sec">${opt("", "Section", F.sec)}${["snow", "disposal", "commercial", "services"].map(k => opt(k, TC_SEC[k], F.sec)).join("")}</select>
      <button type="button" class="btn primary tcf-go" id="efGo">Apply</button><button type="button" class="tcf-clear" id="efClr">Clear filters</button>`;
    const dl = $("#dlg"); dl.appendChild(sc); dl.appendChild(pn);
    const close = () => { EMP.panel = false; sc.remove(); pn.remove(); };
    sc.onclick = close;
    pn.querySelectorAll("[data-ef]").forEach(x => x.onchange = () => x.classList.toggle("set", !!x.value));
    $("#efGo").onclick = () => { pn.querySelectorAll("[data-ef]").forEach(x => F[x.dataset.ef] = x.value); close(); draw(); };
    $("#efClr").onclick = () => { Object.keys(F).forEach(k => F[k] = ""); close(); draw(); };
  };
  $("#dlgBody").innerHTML = `<h3 id="empMark">👷 Employee Hours</h3><div id="empBody"></div>`;
  if (!d.open) d.showModal();
  EMP.at = Date.now(); draw();
  TM.onChange = () => { EMP.at = Date.now(); };
  clearInterval(EMP.timer);
  EMP.timer = setInterval(() => { if (!d.open || !$("#empMark")){ clearInterval(EMP.timer); document.querySelectorAll(".tcf-panel,.tcf-scrim").forEach(x => x.remove()); return; }
    tmListen(); empLive(); if (!document.querySelector(".tcf-panel")) draw(); }, 1000);
}
window.__openEmployees = openEmployees;
function openCrewTime(){
  const d = $("#dlg");
  const draw = () => {
    const now = Date.now(), ws = payWeekStart(now), day0 = new Date().setHours(0, 0, 0, 0);
    const byName = {}; Object.entries(TM.docs).forEach(([id, x]) => { const k = String(x.n || "").toLowerCase(); if (!byName[k] || (x.t || 0) > (byName[k].x.t || 0)) byName[k] = {id, x}; });
    const rows = Object.values(byName).map(({id, x}) => {
      const brk = (x.bt || 0) + (x.bc ? now - x.bc : 0), worked = x.s ? Math.max(0, now - x.s - brk) : 0;
      const all = (x.tc || []).map(e => ({s: e.s, l: Math.max(0, e.e - e.s - (e.b || 0))})); if (x.s) all.push({s: x.s, l: worked});
      const wk = all.filter(e => e.s >= ws).reduce((t, e) => t + e.l, 0), td = all.filter(e => e.s >= day0).reduce((t, e) => t + e.l, 0);
      return {id, x, brk, worked, wk, td, st: x.s ? (x.bc ? 0 : 1) : 2};
    }).sort((a, b) => a.st - b.st || String(a.x.n).localeCompare(String(b.x.n)));
    const nOn = rows.filter(r => r.st === 1).length, nBr = rows.filter(r => r.st === 0).length, nOff = rows.filter(r => r.st === 2).length;
    const ago = t => { const m = Math.round((now - t) / 60000); return m < 1 ? "just now" : m < 60 ? m + " min ago" : Math.round(m / 60) + " h ago"; };
    $("#dlgBody").innerHTML = `<h3>⏱️ Crew Time (Live) <span style="font-size:12px;color:#188038;font-weight:600">● live</span></h3>
      <div class="ct-sum"><span class="ct-on">On shift <b>${nOn}</b></span><span class="ct-br">☕ On break <b>${nBr}</b></span><span class="ct-off">Off <b>${nOff}</b></span></div>
      <div class="ct-list">${rows.map(r => `<button type="button" class="ct-row" data-tm="${esc(r.id)}">
        <div class="ct-l"><b>${esc(r.x.n || "Crew")}</b>
          <small>${r.st === 2 ? "Off · seen " + ago(r.x.t || 0) : "In " + esc(fmtClockT(r.x.s)) + (r.brk >= 60000 || r.x.bc ? " · breaks " + hm(r.brk) : "")}</small></div>
        <div class="ct-r">${r.st === 0 ? `<span class="pill br">☕ ${fmtHMS(now - r.x.bc)}</span>` : r.st === 1 ? `<span class="pill on">${fmtHMS(r.worked)}</span>` : `<span class="pill off">Off</span>`}
          <small>Today ${hm(r.td)} · Week ${hm(r.wk)}</small></div></button>`).join("") ||
        `<p style="color:#6b7385">${FB.on ? "No crew time yet. It shows up once drivers open the updated app." : "Connecting to live data…"}</p>`}</div>
      <p style="font-size:12px;color:#6b7385">Pay week Thu–Wed. Tap someone for their time card.</p>
      <footer><button class="btn primary" id="ctOk">Close</button></footer>`;
    $("#ctOk").onclick = () => d.close();
    $("#dlgBody").querySelectorAll("[data-tm]").forEach(b => b.onclick = () => { clearInterval(ctTimer); tcBackTo = "live"; openTimecard(undefined, b.dataset.tm); });
  };
  const listen = tmListen; TM.onChange = () => { if (d.open && $("#ctOk")) draw(); };
  if (!FB.db) fbStart();
  listen(); clearInterval(ctTimer); draw(); if (!d.open) d.showModal();
  ctTimer = setInterval(() => { if (!d.open || !$("#ctOk")){ clearInterval(ctTimer); return; } listen(); draw(); }, 1000);
}
let clkTimer = 0;
// ---------- Breaks: pause the shift clock while on break (kept per shift on this phone) ----------
const BRK = "routemaps:break";
function brkGet(sh){ const b = lsGet(BRK); return sh && b && b.s === sh.t ? b : {s: sh ? sh.t : 0, tot: 0, cur: null, n: 0}; }
const brkMs = (sh, now) => { const b = brkGet(sh); return (b.tot || 0) + (b.cur ? (now || Date.now()) - b.cur : 0); };
const workedMs = (sh, now) => sh ? Math.max(0, (now || Date.now()) - sh.t - brkMs(sh, now)) : 0;
function brkToggle(){ const sh = clkShift(); if (!sh) return; const b = brkGet(sh), now = Date.now();
  if (b.cur){ b.tot = (b.tot || 0) + (now - b.cur); b.cur = null; toast("▶ Break over: shift clock running again", 2500); }
  else { b.cur = now; b.n = (b.n || 0) + 1; toast("☕ On break: shift clock paused", 2500); }
  lsSet(BRK, b); tmPush();
}
function openClock(){
  const d = $("#dlg"), opened = Date.now(), draw = () => {
    const sh = clkShift(), b = canClock(), br = brkGet(sh), onBrk = !!(sh && br.cur), adm = isAdminNow();
    $("#dlgBody").innerHTML = `<div class="clk"><h3 style="margin:0">⏱️ ${adm ? "Admin Clock" : "Clock"}</h3>
      <div class="big${onBrk ? " paused" : ""}" id="clkBig">${fmtHMS(workedMs(sh))}</div>
      <div class="sub" id="clkSub">${sh ? "Started " + esc(fmtClockT(sh.t)) + (br.tot || br.cur ? " · breaks " + hm(brkMs(sh)) : "") : "Not clocked in"}</div>
      ${b ? `<button class="go ${sh ? "out" : "in"}" id="clkGo">${sh ? "CLOCK OUT" : "CLOCK IN"}</button>` : ""}
      ${sh ? `<button class="go brk${onBrk ? " on" : ""}" id="clkBrk">${onBrk ? "END BREAK" : "GO ON BREAK"}${onBrk ? `<span id="clkBrkT">${fmtHMS(Date.now() - br.cur)}</span>` : ""}</button>` : ""}
      </div>
      <footer><button class="btn" id="clkTc">🗂 ${isAdminNow() ? "Admin Time Card" : "Time Card"}</button><button class="btn primary" id="clkOk">Close</button></footer>`;
    $("#clkOk").onclick = () => d.close(); $("#clkTc").onclick = () => { clearInterval(clkTimer); openTimecard(); };
    const tooSoon = () => Date.now() - opened < 700;   // ignore the tap that opened this screen
    const g = $("#clkGo"); if (g) g.onclick = () => { if (tooSoon()) return; const on = !!clkShift();
      if (adm){ clearInterval(clkTimer); if (on && brkGet(clkShift()).cur) brkToggle(); return adminClockToggle(); }
      if (on && brkGet(clkShift()).cur) brkToggle();   // clocking out ends the break first
      clearInterval(clkTimer); g.disabled = true; g.textContent = on ? "…" : "Starting…";
      window.__fromClock = on; $("#shiftBtn").click(); if (!on) setTimeout(function wait(){ if (clkShift()) { if (d.open) openClock(); } else if (d.open) setTimeout(wait, 400); }, 400); };
    const k = $("#clkBrk"); if (k) k.onclick = () => { if (tooSoon()) return; brkToggle(); draw();
      try { if (window.__bgSync) window.__bgSync(); } catch(e){} try { livePing(); } catch(e){}   // GPS off for the break, back on after
      toast(onBreakNow() ? "☕ On break: location sharing is paused" : "📍 Break over: location sharing is back on", 3000); };
    d.dataset.shiftWas = sh ? "1" : "";
  };
  clearInterval(clkTimer); draw(); if (!d.open) d.showModal();
  clkTimer = setInterval(() => { if (!d.open || !$("#clkBig")){ clearInterval(clkTimer); return; } const sh = clkShift();
    if (!!sh !== !!d.dataset.shiftWas) return draw(); if (!sh) return;
    $("#clkBig").textContent = fmtHMS(workedMs(sh)); const br = brkGet(sh), t = $("#clkBrkT"); if (t && br.cur) t.textContent = fmtHMS(Date.now() - br.cur); }, 1000);
}
const fmtHMS = ms => { const t = Math.max(0, Math.floor(ms / 1000)); return [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map(n => String(n).padStart(2, "0")).join(":"); };
const PG = {armed: 0};
{ const d = $("#dlg");
  // on a page, long lists don't get their own little scroll box: the whole page scrolls under ☰ and the title
  const unbox = () => { if (!d.classList.contains("page")) return;
    $("#dlgBody").querySelectorAll("button").forEach(b => { if (b.id === "tcaX" || /^(✕\s*)?(close|cerrar)$/i.test(b.textContent.trim())) b.style.display = "none"; }); $("#dlgBody").querySelectorAll('[style*="max-height"]').forEach(el => { const m = /max-height:\s*(\d+)vh/.exec(el.getAttribute("style") || ""); if (m && +m[1] >= 40) el.style.maxHeight = "none"; }); };
  new MutationObserver(unbox).observe($("#dlgBody"), {childList: true, subtree: true});
  new MutationObserver(() => { if (d.open){ if (Date.now() - PG.armed < 2500){ d.classList.add("page"); unbox(); } } else d.classList.remove("page"); }).observe(d, {attributes: true, attributeFilter: ["open"]});
  let toMenu = false;
  $("#dlgHomeBtn").onclick = () => { toMenu = false; d.close(); };
  // bottom tabs: Clock · Time card · Map / List (in the app and on every page)
  const IC = {clock: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    tc: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 10h8M8 14h8"/></svg>',
    home: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/></svg>'};
  const bnHtml = `<button type="button" data-bn="home">${IC.home}<span>Service</span></button><button type="button" data-bn="clock">${IC.clock}<span>Clock</span></button><button type="button" data-bn="tc">${IC.tc}<span>Time Card</span></button>`;
  const bar = document.createElement("nav"); bar.id = "botNav"; bar.className = "botNav"; bar.innerHTML = bnHtml; document.body.appendChild(bar);
  const inDlg = document.createElement("nav"); inDlg.className = "botNav in-dlg"; inDlg.innerHTML = bnHtml; $("#dlgHome").appendChild(inDlg);
  const bnGo = k => { if (k === "home"){ toMenu = false; if (d.open) d.close(); setTimeout(() => map.invalidateSize({pan: false}), 80); return; }
    if (!d.open) PG.armed = Date.now();
    if (k === "clock") openClock(); else { tcWho = null; openTimecard(); } bnMark(); };
  document.querySelectorAll(".botNav [data-bn]").forEach(b => b.onclick = () => bnGo(b.dataset.bn));
  const bnMark = () => { const k = !d.open ? "home" : $("#clkBig") ? "clock" : ($("#tcPrev") && !tcWho) ? "tc" : "";
    document.querySelectorAll(".botNav [data-bn]").forEach(b => b.classList.toggle("on", b.dataset.bn === k)); };
  new MutationObserver(bnMark).observe($("#dlgBody"), {childList: true}); d.addEventListener("close", () => setTimeout(bnMark, 0));
  const bnShow = () => { let on = false; try { on = canClock(); } catch(e){} document.body.classList.toggle("has-bn", on);
    let adm = false; try { adm = isAdminNow(); } catch(e){}
    document.querySelectorAll('.botNav [data-bn="tc"] span').forEach(sp => { const t = adm ? "Admin Time Card" : "Time Card"; if (sp.textContent !== t) sp.textContent = t; });
    document.querySelectorAll('.botNav [data-bn="clock"] span').forEach(sp => { const t = adm ? "Admin Clock" : "Clock"; if (sp.textContent !== t) sp.textContent = t; }); };
  bnShow(); setInterval(bnShow, 2000); bnMark();
  $("#dlgBurger").onclick = () => { d.appendChild($("header")); window.__drawer && window.__drawer(true); };
  d.addEventListener("close", () => { const h = $("header"), app = $("#app"); if (h.parentNode !== app) app.insertBefore(h, app.firstChild); });
  // a Close / ✕ / Cancel on a page goes back to the ☰ menu, not all the way home
  d.addEventListener("click", e => { if (!d.classList.contains("page")) return; const b = e.target.closest("button"); if (!b || b.closest("#dlgHome")) return;
    if (b.id === "tcaX" || /^(close|cerrar|✕|×|cancel|cancelar|back|volver)$/i.test(b.textContent.trim())) toMenu = true; }, true);
  d.addEventListener("cancel", () => { if (d.classList.contains("page")) toMenu = true; });   // phone Back / Esc
  d.addEventListener("close", () => { if (toMenu){ toMenu = false; setTimeout(() => window.__drawer && window.__drawer(true), 0); } });
}
// ☰ → Settings: its own page, built from the Menu items (they keep working exactly as before)
const SP_SKIP = /^(truck|dumps|saltsites|contacts|sms|pushsend|sections|lang|admin-out)$/;
// ⏰ Priority Notifications (Settings, admins; off until turned on): reminders for stops with a deadline in their notes. When on, the
// office script sends them only while a driver who has that property on their runs is out working (signed in, doing other stops).
const PRIO_K = "routemaps:prioOn";
function prioPaint(){ const on = lsGet(PRIO_K) === 1;
  document.querySelectorAll("[data-prio]").forEach(c => c.textContent = on ? "✓" : "");
  document.querySelectorAll("[data-prios]").forEach(c => c.textContent = on ? "On" : "Off"); }
async function prioLoad(){ if (!ADMIN) return; try { const j = await adminApi("prio.get", {}); if (j && j.ok){ lsSet(PRIO_K, j.on ? 1 : 0); prioPaint(); } } catch(e){} }
async function prioToggle(){
  const want = lsGet(PRIO_K) !== 1; lsSet(PRIO_K, want ? 1 : 0); prioPaint();
  let j = null; try { j = await adminApi("prio.set", {on: want ? 1 : 0}); } catch(e){}
  if (j && j.ok){ lsSet(PRIO_K, j.on ? 1 : 0); prioPaint();
    toast(j.on ? "⏰ Priority Notifications on: only while a driver with that property is out working" : "⏰ Priority Notifications off", 4000); }
  else { lsSet(PRIO_K, want ? 0 : 1); prioPaint(); toast(j && /unknown action/i.test(j.error || "") ? "The office script needs updating first (Code.gs)." : "Couldn't change it: " + apiErr(j), 4500); }
  if ($("#spMark")) setTimeout(() => { if ($("#spMark")) openSettingsPage(); }, 50);
}
setTimeout(() => { prioPaint(); prioLoad(); }, 4000);
function openSettingsPage(){
  try { prioPaint(); } catch(e){}
  const fmEl = $("#fileMenu .menu-pop"), d = $("#dlg"); let html = "", i = 0; const map = [];
  [...fmEl.children].forEach(el => {
    if (el.tagName === "HR"){ if (html && !html.endsWith('<div class="sp-gap"></div>')) html += `<div class="sp-gap"></div>`; return; }
    if (el.tagName === "DIV"){ if (getComputedStyle(el).display !== "none" && el.textContent.trim()) html += `<div class="sp-h">${esc(el.textContent.trim())}</div>`; return; }
    if (el.tagName !== "BUTTON" || SP_SKIP.test(el.dataset.act || "") || getComputedStyle(el).display === "none") return;
    let inner = el.innerHTML.trim();   // every row gets the same icon column as the ☰ menu
    if (!/^<span class="(chk|saltico)/.test(inner)){ const m = inner.match(/^(\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}]*)\s*/u);
      inner = m ? `<span class="ic">${m[1]}</span>${inner.slice(m[0].length)}` : `<span class="ic"></span>${inner}`; }
    map.push(el); html += `<button type="button" data-sp="${i++}">${inner}</button>`;
  });
  PG.armed = Date.now();
  $("#dlgBody").innerHTML = `<h3 id="spMark">⚙️ Settings</h3><div class="sp-list">${html}</div>`;
  if (!d.open) d.showModal();
  $("#dlgBody").querySelectorAll("[data-sp]").forEach(b => b.onclick = () => { PG.armed = Date.now(); map[+b.dataset.sp].click(); setTimeout(() => { if ($("#spMark") && d.open) openSettingsPage(); }, 80); });
}
{ const hb = $("#hdrBurger"), hdr = $("header"), tools = $("#hdrTools");
  const fill = () => {
    const adm = isAdminNow(), nm = adm ? (adminWho() || "Admin") : (knownDriver() || (lsGet("routemaps:driver") || {}).name || "Crew");
    $("#dhName").textContent = nm; { const av = $("#dhAv"), im = pfImg(nm) || pfMine();
      if (im) av.innerHTML = `<img src="${im}" alt="">`; else av.textContent = String(nm).trim().charAt(0).toUpperCase() || "👤"; }
    $("#dhSub").textContent = (adm ? "Admin · " : "") + "East-West Disposal Services Limited";
    $("#drawerFoot").classList.toggle("off", !navigator.onLine);
  };
  const setOpen = window.__drawer = on => { if (on) try { fill(); syncPx(); } catch(e){} hdr.classList.toggle("tools-open", on); document.body.style.overflow = on ? "hidden" : ""; hb.setAttribute("aria-expanded", on ? "true" : "false"); hb.setAttribute("aria-label", on ? "Hide the menu" : "Show the menu"); if (!on) $("#fileMenu").classList.remove("open"); };
  $("#hdrScrim").onclick = e => { e.stopPropagation(); setOpen(false); };
  // drawer rows that stand in for a button kept elsewhere (Menu items, the shift button): shown only when that button would show
  const shown = t => !!t && getComputedStyle(t).display !== "none";
  syncPx = () => { tools.querySelectorAll(".px").forEach(px => { const t = document.querySelector(px.dataset.px);
      px.classList.toggle("on", shown(t)); if (px.dataset.copy && t) px.innerHTML = t.innerHTML; });
    { const pi = $("#pxInsp"); if (pi) pi.classList.toggle("on", inspCan()); }   // 📋 Inspection: employees only
    const sb = $("#shiftBtn"), sh = typeof shiftNow === "function" ? clkShift() : null, cl = $("#pxClock");
    if (cl){ cl.classList.toggle("live", !!sh); $("#pxClockL").textContent = isAdminNow() ? "⏱️ Admin Clock" : "⏱️ Clock"; $("#pxClockT").textContent = sh ? (brkGet(sh).cur ? "☕ " : "") + fmtClock(workedMs(sh)) : ""; }
    { const pn = $("#pxNotify"), n = bulUnread(), k = "b" + n; if (pn && pn.dataset.k !== k){ pn.dataset.k = k; pn.innerHTML = "📣 Bulletin" + (n ? ` <b class="bul-n">${n > 9 ? "9+" : n}</b>` : ""); } }
    const tc = $("#pxTimecard"); if (tc) tc.classList.toggle("on", !!sb || isAdminNow() || timecardList().length > 0);
    if (isAdminNow()){ ["#pxDash", "#pxClock", "#pxHome"].forEach(q => { const e = $(q); if (e) e.classList.add("on"); }); }
    { const t = $("#pxTimecard"); if (t){ const lbl = isAdminNow() ? "🗂 Admin Time Card" : "🗂 Time Card"; if (t.textContent.replace(/\s+/g, "") !== lbl.replace(/\s+/g, "")) t.textContent = lbl; } }
    // line every row's icon up in one column
    tools.querySelectorAll(":scope > .btn, :scope > .menu > .btn, :scope > .px > span:first-child").forEach(b => {
      const n = b.firstChild; if (!n || n.nodeType !== 3) return;
      const m = n.nodeValue.match(/^\s*(\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}]*)\s*/u); if (!m) return;
      const ic = document.createElement("span"); ic.className = "ic"; ic.textContent = m[1];
      n.nodeValue = n.nodeValue.slice(m[0].length); b.insertBefore(ic, n);
    });
  };
  setInterval(() => { if (hdr.classList.contains("tools-open")) syncPx(); }, 1000);
  tools.querySelectorAll(".px").forEach(px => px.addEventListener("click", e => {
    if (px.dataset.actLocal === "dash"){ tools.classList.toggle("dash-open"); return; }
    if (px.dataset.actLocal === "clock"){ openClock(); return; }
    if (px.dataset.actLocal === "home"){ const dd = $("#dlg"); if (dd.open) dd.close(); setTimeout(() => map.invalidateSize({pan: false}), 80); return; }
    if (px.dataset.actLocal === "crewtime"){ openEmployees(); return; }
    if (px.dataset.actLocal === "livedash"){ openLiveDash(0); return; }
    if (px.dataset.actLocal === "timecards"){ openTimeCards("sum", 0); return; }
    if (px.dataset.actLocal === "timecard"){ openTimecard(); return; }
    if (px.dataset.actLocal === "bulletin"){ openBulletin(); return; }
    if (px.dataset.actLocal === "equipment"){ openEquipment(); return; }
    if (px.dataset.actLocal === "inspection"){ openInspection(); return; }
    if (px.dataset.actLocal === "calls"){ openCalls(); return; }
    const t = document.querySelector(px.dataset.px); if (t) t.click();
  }));
  document.addEventListener("keydown", e => { if (e.key === "Escape" && hdr.classList.contains("tools-open")) setOpen(false); });
  addEventListener("online", () => $("#drawerFoot").classList.remove("off")); addEventListener("offline", () => $("#drawerFoot").classList.add("off"));
  hb.onclick = e => { e.stopPropagation(); setOpen(!hdr.classList.contains("tools-open")); };
  $("#fileBtn").addEventListener("click", e => { e.stopImmediatePropagation(); e.preventDefault(); setOpen(false); openSettingsPage(); }, true);
  let pgBefore = null;
  tools.addEventListener("click", e => { const b = e.target.closest("button"); if (b && b.id !== "pxDash") PG.armed = Date.now(); pgBefore = $("#dlgBody").innerHTML; }, true);   // whatever this opens shows as a page
  tools.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.id === "fileBtn" || b.id === "undoBtn" || b.id === "pxDash" || b.closest("label")) return;   // these keep the buttons open
    if (b.closest(".menu-pop") && /^(lay-|ui-)/.test(b.dataset.act || "")) return;                       // display ticks: stay open to tick more
    setTimeout(() => setOpen(false), 0);
    // menu opened over a page: if this choice didn't put anything new on the page (it acts on the map), close the page so it shows
    const dd = $("#dlg"); if (dd.open && hdr.parentNode === dd){ const before = pgBefore;
      setTimeout(() => { if (dd.open && $("#dlgBody").innerHTML === before && !document.querySelector("#dashPane[style*='flex']")) dd.close(); }, 450); }
  });
  document.addEventListener("click", e => { if (hdr.classList.contains("tools-open") && !hdr.contains(e.target) && !e.target.closest("dialog")) setOpen(false); });
}
{ const rb = $("#refillBtn"); if (rb){ rb.onclick = openRefills; $("#refillN").textContent = refillCount(); } }
{ const lb = $("#langBtn"); if (lb) lb.innerHTML = window.__LANG === "es" ? "English" : "Español " + window.__flagMX; }
const fm = $("#fileMenu");
$("#fileBtn").onclick = e => { e.stopPropagation(); fm.classList.toggle("open"); };
document.addEventListener("click", () => document.querySelectorAll(".menu.open").forEach(m => m.classList.remove("open")));
fm.querySelectorAll("[data-act]").forEach(b => b.onclick = () => { fm.classList.remove("open"); const a = b.dataset.act; const vis = S.lists;
  if (a === "import") $("#fileInput").click();
  if (a === "exp-kml") download(slug(S.title) + ".kml", toKML(vis), "application/vnd.google-earth.kml+xml");
  if (a === "exp-csv") download(slug(S.title) + ".csv", toCSV(vis), "text/csv");
  if (a === "exp-geojson") download(slug(S.title) + ".geojson", JSON.stringify(toGeoJSON(vis), null, 1), "application/geo+json");
  if (a === "exp-json") download(slug(S.title) + "-backup.json", JSON.stringify(S, null, 1), "application/json");
  if (a === "print") window.print();
  if (a === "runs-sheet"){ updateRunsSheet(false); return; }
  if (a === "lang"){ window.__setLang(window.__LANG === "es" ? "en" : "es"); return; }
  if (a === "truck"){ askDriver(() => toast("Saved on this phone")); return; }
  if (a === "sms"){ openCrewAdmin(); return; }
  if (a === "pushsend"){ openPushSend(); return; }
  if (a === "forceupd"){ openForceUpdate(); return; }
  if (a === "adminwho"){ askAdminWho(true); return; }
  if (a === "ui-big" || a === "ui-hc"){ const k = a === "ui-big" ? "big" : "hc"; lsSet("routemaps:ui-" + k, !uiPref(k)); applyUiPrefs(); return; }
  if (a === "ui-rot"){ const on = !uiPref("rot"); lsSet("routemaps:ui-rot", on); applyUiPrefs(); applyRotate();
    toast(on ? "Two-finger rotate on: twist two fingers to turn the map" : "Two-finger rotate off: the map points north again", 3000); return; }
  if (a === "ui-ptr"){ const on = !uiPref("ptr"); lsSet("routemaps:ui-ptr", on); applyUiPrefs(); if (on) compassStart(); pointMe();
    toast(on ? "Direction arrow on: it shows which way your phone is pointing in Drive" : "Direction arrow off", 3000); return; }
  if (a === "contacts"){ openContacts(); return; }
  if (a === "notify"){ openNotify(); return; }
  if (a === "prio"){ prioToggle(); return; }
  if (a === "dumps"){ openDumps(); return; }
  if (a === "saltsites"){ openSaltSites(); return; }
  // on the website / app, signing out (admin or not) always goes back to the passcode screen, which takes PINs and the admin password
  const onSite = !!(window.__FROM_SITE || window.__ACCESS || NATIVE || /github\.io$/.test(location.hostname));
  if (a === "admin-in"){ if (onSite) signOutSite(false); else adminSignIn(); }
  if (a === "signout") signOutSite(false);
  if (a === "sections"){ location.reload(); return; }
  if (a === "admin-out"){ try { localStorage.removeItem("routemaps:dashurl"); localStorage.removeItem(DASH_KEEP); } catch(e){} DASH_URL = null; DASH_CUR = null; }
  if (a === "admin-out" && onSite) return signOutSite(false);
  if (a === "admin-out"){ ADMIN = false; try { localStorage.removeItem("routemaps:admin"); localStorage.removeItem("routemaps:adminWho"); } catch(e){} undoStack = []; applyRole(); render(); toast("Signed out. View only."); }
  if (a === "publish") publishSite();
  if (a === "settings") openSettings();
  if (a === "crew-in") crewSignIn();
  if (a === "crew-out") crewSignOut();
  if (a === "progress" && ADMIN) showProgress();
  if (a.startsWith("lay-")){ const mode = a.slice(4); lsSet("routemaps:layout", mode); applyLayout(); toast(mode === "auto" ? "Layout: fits the screen (this device)" : "Layout: " + mode + " (this device)"); }
});

// ---------- export ----------
const slug = s => (s || "map").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "map";
function download(name, text, type){
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], {type})); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast("Downloaded " + name);
}
const csvCell = v => { v = String(v ?? ""); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
function toCSV(lists){
  const rows = [["List","Order","Name","Address","Notes","Latitude","Longitude","Site map"]];
  lists.forEach(l => l.places.forEach((p,i) => rows.push([l.name, i+1, p.name, p.address, p.note, p.lat ?? "", p.lng ?? "", p.sitemap || ""])));
  return rows.map(r => r.map(csvCell).join(",")).join("\r\n");
}
function toGeoJSON(lists){
  return {type: "FeatureCollection", features: lists.flatMap(l => l.places.filter(hasLoc).map((p,i) => ({type: "Feature",
    geometry: {type: "Point", coordinates: [p.lng, p.lat]},
    properties: {list: l.name, order: l.places.indexOf(p)+1, name: p.name, address: p.address, note: p.note, color: l.color}})))};
}
const xesc = s => String(s ?? "").replace(/[&<>]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));
function toKML(lists){
  const kcol = hex => { const h = hex.replace("#",""); return "ff" + h.slice(4,6) + h.slice(2,4) + h.slice(0,2); };
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xesc(S.title)}</name>\n` +
    lists.map(l => `<Style id="s${l.id}"><IconStyle><color>${kcol(l.color)}</color></IconStyle></Style>\n<Folder><name>${xesc(l.name)}</name>\n` +
      l.places.map((p,i) => hasLoc(p) ? `<Placemark><name>${xesc((i+1) + ". " + (p.name || "Untitled"))}</name><description>${xesc([p.address, p.note].filter(Boolean).join("\n"))}</description><styleUrl>#s${l.id}</styleUrl><Point><coordinates>${p.lng},${p.lat},0</coordinates></Point></Placemark>` : "").join("\n") +
      `\n</Folder>`).join("\n") + `\n</Document></kml>`;
}

// ---------- import ----------
$("#fileInput").onchange = async e => { const files = [...e.target.files]; e.target.value = ""; for (const f of files) await importFile(f); };
document.addEventListener("dragover", e => e.preventDefault());
document.addEventListener("drop", async e => { e.preventDefault(); for (const f of e.dataTransfer.files) await importFile(f); });

function parseCSV(text){
  const rows = []; let row = [], cell = "", q = false;
  text = text.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++){
    const c = text[i];
    if (q){ if (c === '"'){ if (text[i+1] === '"'){ cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ","){ row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r"){ if (c === "\r" && text[i+1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell !== "" || row.length){ row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ""));
}
function coordsFromUrl(u){
  if (!u) return null;
  let m = u.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || u.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || u.match(/[?&](?:q|query|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
  return m ? {lat: +m[1], lng: +m[2]} : null;
}
async function importFile(f){
  const text = await f.text(); const base = f.name.replace(/\.[^.]+$/, "");
  let lists = [];
  try {
    if (/\.kml$/i.test(f.name) || /^\s*<\?xml|<kml/i.test(text)) lists = fromKML(text, base);
    else if (/^\s*[\[{]/.test(text)){
      const j = JSON.parse(text);
      if (j.lists) lists = normalize(j).lists;
      else if (j.type === "FeatureCollection") lists = fromGeoJSON(j, base);
      else throw new Error("Unrecognised JSON");
    } else lists = fromCSV(text, base);
  } catch(err){ toast("Couldn't read " + f.name + ": " + err.message); return; }
  if (!lists.length){ toast("No places found in " + f.name); return; }
  lists.forEach((l,i) => { l.id = uid(); l.color = l.color || COLORS[(S.lists.length + i) % COLORS.length]; l.visible = true; l.places.forEach(p => p.id = uid()); });
  commit(() => S.lists.push(...lists));
  const n = lists.reduce((a,l) => a + l.places.length, 0);
  toast(`Imported ${n} places into ${lists.length} list${lists.length>1?"s":""}`);
  ui.openList = lists.length === 1 ? lists[0].id : null; render(); lists.length === 1 ? fitList(lists[0]) : fitAll();
  await geocodeMissing(lists);
}
function fromCSV(text, base){
  const rows = parseCSV(text); if (rows.length < 2) return [];
  const H = rows[0].map(h => h.trim().toLowerCase());
  const col = (...names) => H.findIndex(h => names.includes(h));
  const ci = {list: col("list","layer","route","folder"), order: col("order","#","stop","seq","sequence"), name: col("name","title","place","location name"),
    addr: col("address","street","full address","location"), note: col("note","notes","comment","comments","description"),
    url: col("url","link","google maps url"), sm: col("site map","sitemap","site map link"), lat: col("lat","latitude","y"), lng: col("lng","lon","long","longitude","x")};
  const byList = new Map();
  rows.slice(1).forEach(r => {
    const g = k => ci[k] > -1 ? (r[ci[k]] || "").trim() : "";
    const ln = g("list") || base;
    if (!byList.has(ln)) byList.set(ln, []);
    let lat = parseFloat(g("lat")), lng = parseFloat(g("lng"));
    if (isNaN(lat) || isNaN(lng)){ const c = coordsFromUrl(g("url")); lat = c ? c.lat : null; lng = c ? c.lng : null; }
    const note = [g("note"), ci.note !== H.indexOf("comment") && H.includes("comment") ? r[H.indexOf("comment")] : ""].filter(Boolean).join("\n");
    byList.get(ln).push({order: parseFloat(g("order")), p: {name: g("name") || g("addr"), address: g("addr"), note, lat, lng, _url: g("url"), sitemap: g("sm")}});
  });
  return [...byList].map(([name, arr]) => { if (arr.every(x => !isNaN(x.order))) arr.sort((a,b) => a.order - b.order); return {name, places: arr.map(x => x.p)}; });
}
function fromGeoJSON(j, base){
  const byList = new Map();
  (j.features || []).forEach(f => { if (!f.geometry || f.geometry.type !== "Point") return; const pr = f.properties || {};
    const ln = pr.list || base; if (!byList.has(ln)) byList.set(ln, {color: pr.color, items: []});
    byList.get(ln).items.push({order: +pr.order, p: {name: pr.name || pr.Name || pr.title || "", address: pr.address || "", note: pr.note || pr.description || "", lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0]}}); });
  return [...byList].map(([name, v]) => { if (v.items.every(x => !isNaN(x.order))) v.items.sort((a,b) => a.order - b.order); return {name, color: v.color, places: v.items.map(x => x.p)}; });
}
function fromKML(text, base){
  const doc = new DOMParser().parseFromString(text, "application/xml");
  const txt = (el, tag) => { const n = el.getElementsByTagName(tag)[0]; return n ? n.textContent.trim() : ""; };
  const lists = [];
  const toPlace = pm => { const c = txt(pm, "coordinates").split(/[\s]+/)[0].split(",");
    const name = txt(pm, "name").replace(/^\d+\.\s+/, "");
    const desc = txt(pm, "description").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "");
    return {name, address: txt(pm, "address"), note: desc, lat: c.length > 1 ? +c[1] : null, lng: c.length > 1 ? +c[0] : null}; };
  const folders = [...doc.getElementsByTagName("Folder")].filter(f => [...f.children].some(ch => ch.tagName === "Placemark"));
  folders.forEach(f => lists.push({name: [...f.children].find(c => c.tagName === "name")?.textContent.trim() || base,
    places: [...f.children].filter(c => c.tagName === "Placemark").map(toPlace)}));
  const loose = [...doc.getElementsByTagName("Placemark")].filter(pm => pm.parentElement.tagName !== "Folder");
  if (loose.length) lists.push({name: base, places: loose.map(toPlace)});
  return lists;
}
async function geocodeMissing(lists){
  const todo = []; lists.forEach(l => l.places.forEach(p => { if (!hasLoc(p) && (p.address || p.name)) todo.push(p); }));
  if (!todo.length) return;
  let ok = 0;
  for (let i = 0; i < todo.length; i++){
    const p = todo[i]; toast(`Finding locations… ${i+1} / ${todo.length}`, 2500);
    try { const r = await geocode(p.address || p.name, 1); if (r[0]){ p.lat = +r[0].lat.toFixed(6); p.lng = +r[0].lng.toFixed(6); if (!p.address) p.address = r[0].address; ok++; } } catch(e){}
    if (i % 5 === 4){ save(); renderMap(); }
    await sleep(1100); // Nominatim allows ~1 request per second
  }
  lists.forEach(l => l.places.forEach(p => delete p._url));
  save(); render();
  toast(`Located ${ok} of ${todo.length}. ${todo.length - ok ? "Use Edit → Set on map for the rest." : ""}`, 5000);
}

// ---------- share ----------
function buildSelfFile(){
  const data = JSON.stringify({...S, lists: pubLists(S.lists)}).replace(/</g, "\\u003c").replace(/[\u2028\u2029]/g, c => "\\u" + c.charCodeAt(0).toString(16));
  return SOURCE.replace(/\/\*DATA_START\*\/[\s\S]*?\/\*DATA_END\*\//, () => "/*DATA_START*/" + data + "/*DATA_END*/");
}
async function linkFor(lists){
  const sub = {id: "link-" + lists.map(l => l.id).join("-").slice(0, 40), title: lists.length === 1 ? lists[0].name : S.title, savedAt: Date.now(),
    showLines: true, layout: S.layout, view: S.view,
    lists: lists.map(l => ({id: l.id, name: l.name, color: l.color, visible: true,
      places: l.places.map(p => ({id: p.id, name: p.name, address: p.address, note: redact(noteOf(p)), lat: p.lat, lng: p.lng}))}))};
  const bytes = new TextEncoder().encode(JSON.stringify(sub));
  const cs = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const buf = new Uint8Array(await new Response(cs).arrayBuffer());
  let bin = ""; buf.forEach(b => bin += String.fromCharCode(b));
  return HOSTED + "#map=" + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function makeLink(){
  const bytes = new TextEncoder().encode(JSON.stringify(S));
  const cs = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const buf = new Uint8Array(await new Response(cs).arrayBuffer());
  let bin = ""; buf.forEach(b => bin += String.fromCharCode(b));
  return location.href.split("#")[0] + "#map=" + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function routeLinks(places){
  // Google Maps directions links, max 10 stops each (origin + 8 waypoints + destination)
  const pts = places.filter(hasLoc), out = [];
  for (let i = 0; i < pts.length; i += 9){
    const seg = pts.slice(i, i + 10); if (seg.length < 2 && i > 0) break;
    const c = p => p.lat + "," + p.lng;
    if (seg.length === 1){ out.push({from: i+1, to: i+1, url: `https://www.google.com/maps/search/?api=1&query=${c(seg[0])}`}); break; }
    let u = `https://www.google.com/maps/dir/?api=1&origin=${c(seg[0])}&destination=${c(seg[seg.length-1])}&travelmode=driving`;
    if (seg.length > 2) u += "&waypoints=" + seg.slice(1, -1).map(c).join("%7C");
    out.push({from: i+1, to: i+seg.length, url: u});
  }
  return out;
}
function stopCount(l){ const n = new Set(l.places.map((p, i) => stopNum(p, i))); return n.size; }
function shareText(lists, perStop, routes){
  const parts = []; lists = pubLists(lists);
  lists.forEach(l => {
    const sc = stopCount(l);
    const lines = [`📍 ${l.name} (${sc} stop${sc===1?"":"s"})`];
    l.places.forEach((p, i) => {
      const hasNum = /^#\s*\d+/.test(p.note || "");
      let s = hasNum ? `${p.name || "Untitled"}` : `${i+1}. ${p.name || "Untitled"}`;
      if (p.address && p.address !== p.name) s += ` | ${p.address}`;
      if (p.note) s = hasNum ? `${p.note.replace(/\n+/g, " / ")}\n   ${s}` : s + `\n   ${p.note.replace(/\n+/g, " / ")}`;
      if (perStop && hasLoc(p)) s += `\n   https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
      if (p.smimg && SM[p.smimg]) s += `\n   Site map: in the map file (tap 📄 Site map)`;
      else if (p.sitemap) s += `\n   Site map: ${p.sitemap}`;
      lines.push(s);
    });
    if (routes){
      const rl = routeLinks(l.places);
      if (rl.length) lines.push("", rl.length === 1 ? "Route in Google Maps:" : "Route in Google Maps (in parts, 10 pins max per link):",
        ...rl.map(r => (rl.length > 1 ? `Pins ${r.from}-${r.to}: ` : "") + r.url));
    }
    parts.push(lines.join("\n"));
  });
  return parts.join("\n\n");
}
function routeFile(lists){
  // A stand-alone copy of the app holding only these routes
  const sub = JSON.parse(JSON.stringify(S));
  sub.lists = JSON.parse(JSON.stringify(pubLists(lists)));
  sub.lists.forEach(l => l.visible = true);
  sub.id = "share-" + lists.map(l => l.id).join("-").slice(0, 40);
  sub.title = lists.length === 1 ? lists[0].name : S.title;
  sub.savedAt = Date.now();
  sub.showLines = true;
  const data = JSON.stringify(sub).replace(/</g, "\\u003c").replace(/[\u2028\u2029]/g, c => "\\u" + c.charCodeAt(0).toString(16));
  const used = {}; sub.lists.forEach(l => l.places.forEach(p => { if (p.smimg && SM[p.smimg]) used[p.smimg] = SM[p.smimg]; }));
  const smData = Object.keys(used).length ? JSON.stringify(used) : "null";
  const html = SOURCE.replace(/\/\*DATA_START\*\/[\s\S]*?\/\*DATA_END\*\//, () => "/*DATA_START*/" + data + "/*DATA_END*/")
                     .replace(/\/\*SM_START\*\/[\s\S]*?\/\*SM_END\*\//, () => "/*SM_START*/" + smData + "/*SM_END*/");
  return {name: slug(sub.title) + ".html", html};
}
function openGoogleRoute(l){
  const rl = routeLinks(l.places);
  if (!rl.length) return toast("This route has no mapped stops");
  if (rl.length === 1){ window.open(rl[0].url, "_blank", "noopener"); return; }
  $("#dlgBody").innerHTML = `<h3>Open “${esc(l.name)}” in Google Maps</h3>
    <p>Google Maps takes up to 10 pins per route, so this route opens in ${rl.length} parts:</p>
    <div class="opts">${rl.map(r => `<a class="opt" href="${r.url}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit"><span style="font-size:20px">🗺️</span><span><b>Pins ${r.from}–${r.to}</b><small>Opens in Google Maps</small></span></a>`).join("")}</div>
    <footer><button class="btn" id="gmClose">Close</button></footer>`;
  $("#dlg").showModal(); $("#gmClose").onclick = () => $("#dlg").close();
}
$("#driversBtn").onclick = () => openDrivers();
// ---------- 📍 Crew: where every signed-in driver and helper is (admin only) ----------
const LIVE = {on: false, layer: null, people: [], timer: null, now: 0};
const agoTxt = t => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? "just now" : s < 3600 ? Math.round(s / 60) + " min ago" : s < 86400 ? Math.round(s / 3600) + " h ago" : new Date(t).toLocaleDateString([], {month: "short", day: "numeric"}); };
const liveColor = p => p.off ? "#80868b" : Date.now() - p.t < 60e3 ? "#188038" : Date.now() - p.t < 5 * 60e3 ? "#e37400" : "#80868b";   // green < 1 min, orange 1-5 min (signal lost), grey older / signed out
const liveWho = p => p.kind === "helper" ? `👷 ${esc(p.name)} <small style="color:#6b7385">(helper with ${esc(p.driver || "?")})</small>` : `🚚 ${esc(p.name)}`;
const liveState = p => p.off ? `Signed out ${p.offT ? new Date(p.offT).toLocaleTimeString([], {hour: "numeric", minute: "2-digit"}) : ""} · last seen ${agoTxt(p.t)}` : `Updated ${agoTxt(p.t)}`;
async function liveFetch(){
  const j = await adminApi("live.list"); if (!j || !j.ok) return false;
  LIVE.people = j.people || []; liveDraw(); const box = $("#lvList"); if (box) liveListHtml(box); return true;
}
function liveDraw(){
  if (!LIVE.layer) LIVE.layer = L.layerGroup();
  LIVE.layer.clearLayers(); if (!LIVE.on) return;
  LIVE.layer.addTo(map);
  LIVE.people.filter(p => isFinite(p.lat) && isFinite(p.lng)).forEach(p => {
    const ini = String(p.name || "?").split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
    const icon = L.divIcon({className: "", iconSize: [34, 34], iconAnchor: [17, 17],
      html: `<div style="width:34px;height:34px;border-radius:50%;background:${liveColor(p)};color:#fff;font:700 13px system-ui;display:flex;align-items:center;justify-content:center;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)">${p.kind === "helper" ? "👷" : esc(ini)}</div>`});
    L.marker([p.lat, p.lng], {icon, zIndexOffset: 2000}).addTo(LIVE.layer)
      .bindTooltip(esc(p.name), {direction: "top", offset: [0, -16]})
      .bindPopup(`<b>${liveWho(p)}</b>${p.truck ? `<br>Truck ${esc(p.truck)}` : ""}<br>${liveState(p)}${p.acc ? ` · ±${p.acc} m` : ""}
        ${p.shift ? "<br>🟢 On shift" : ""}${p.nav ? `<br>🧭 ${esc(p.nav)}` : ""}
        <br><a href="https://www.google.com/maps?q=${p.lat},${p.lng}" target="_blank" rel="noopener">Open in Google Maps</a>`);
  });
}
function liveListHtml(box){
  box.innerHTML = LIVE.people.length ? LIVE.people.map((p, i) => `<div style="display:flex;gap:10px;align-items:center;padding:9px 0;border-top:1px solid var(--line)">
      <span style="width:12px;height:12px;border-radius:50%;background:${liveColor(p)};flex:none"></span>
      <div style="flex:1;min-width:0"><div>${liveWho(p)}${p.truck ? ` <small style="color:#6b7385">· Truck ${esc(p.truck)}</small>` : ""}</div>
        <small style="color:#6b7385">${liveState(p)}${p.shift ? " · 🟢 on shift" : ""}${p.nav ? `<br>🧭 ${esc(p.nav)}` : ""}</small></div>
      ${isFinite(p.lat) ? `<button class="btn" data-lvgo="${i}" style="min-height:34px;padding:4px 10px">Show</button>` : ""}</div>`).join("")
    : `<p style="color:#6b7385">No one has shared a location yet. Crews show up here once they open the app signed in.</p>`;
  box.querySelectorAll("[data-lvgo]").forEach(b => b.onclick = () => { const p = LIVE.people[+b.dataset.lvgo]; $("#dlg").close();
    map.setView([p.lat, p.lng], Math.max(map.getZoom(), 15));
    LIVE.layer.eachLayer(m => { const ll = m.getLatLng(); if (ll.lat === p.lat && ll.lng === p.lng) m.openPopup(); }); });
}
async function openCrewLive(){
  LIVE.on = true; $("#crewLiveBtn").classList.add("primary");
  if (!LIVE.timer) LIVE.timer = setInterval(() => { if (LIVE.on && !document.hidden) liveFetch(); }, 15000);
  $("#dlgBody").innerHTML = `<h3>📍 Crew locations</h3>
    <p style="font-size:14px;color:#6b7385;margin-top:0">Employees signed in to the app. Phones report every 30 seconds while the app is open. Green = within the last minute, orange = no signal for 1–5 min, grey = longer or signed out.</p>
    <div id="lvList"><p>Loading…</p></div>
    <footer><button class="btn" type="button" id="lvHide">Hide from map</button><button class="btn primary" type="button" id="lvClose">Close</button></footer>`;
  const d = $("#dlg"); if (!d.open) d.showModal();
  $("#lvClose").onclick = () => d.close();
  $("#lvHide").onclick = () => { LIVE.on = false; liveDraw(); $("#crewLiveBtn").classList.remove("primary"); d.close(); };
  if (!(await liveFetch())){ const b = $("#lvList"); if (b) b.innerHTML = `<p style="color:var(--danger)">Couldn't load crew locations. Update the spreadsheet code (Code.gs) and check your connection.</p>`; }
}
$("#crewLiveBtn").onclick = () => openCrewLive();
if (ADMIN) $("#crewLiveBtn").style.display = "";
{ const n = $("#liveNoteMenu"); if (n && ACCESS && ACCESS.role === "crew" && (ACCESS.kind || "driver") !== "guest") n.style.display = ""; }
// ---------- Helpers for Disposal / Commercial: the admin adds a helper to a driver (same PIN in every section) ----------
if (window.__SECTION === "commercial" && ADMIN){ $("#helpersBtn").style.display = ""; $("#helpersBtn").onclick = () => openHelpers(); }
async function openHelpers(pick, sec){
  screenIs(openHelpers, arguments, "#hpDrv");
  sec = sec || DV_SEC || window.__SECTION; DV_SEC = sec;
  $("#dlgBody").innerHTML = `<h3>👥 Employees</h3>${dvTabs(sec, "helpers")}<p>Loading drivers…</p><footer><button class="btn" id="hpClose">Close</button></footer>`;
  const d = $("#dlg"); if (!d.open) d.showModal(); $("#hpClose").onclick = () => d.close(); dvWire();
  const j = await adminApi("drivers.list", {section: sec}); if (!d.open) return;
  if (!j || !j.ok){ $("#dlgBody").querySelector("p").textContent = "Couldn't load the drivers: " + apiErr(j); return; }
  const drs = (j.drivers || []).slice().sort((a, b) => a.name.localeCompare(b.name));
  const cur = drs.find(x => x.id === pick) || null;
  const fld = "width:100%;box-sizing:border-box;font-size:16px;padding:9px 11px;border:1px solid var(--line);border-radius:10px;min-height:42px";
  $("#dlgBody").innerHTML = `<h3>👥 Employees</h3>${dvTabs(sec, "helpers")}
    <p style="margin-top:0;color:#6b7385;font-size:14px">A helper rides with one driver and sees that driver's work in every section (Snow, Disposal, Commercial). Their PIN is the same everywhere. The helper's phone number must already be in 👥 Employees › 🎫 Others.</p>
    <label style="font-weight:600">Driver</label>
    <select id="hpDrv" style="${fld};margin:4px 0 10px"><option value="">— Pick a driver —</option>${drs.map(x => `<option value="${esc(x.id)}" ${cur && cur.id === x.id ? "selected" : ""}>${esc(x.name)}${(x.helpers || []).length ? " · " + x.helpers.length + " helper" + (x.helpers.length === 1 ? "" : "s") : ""}</option>`).join("")}</select>
    <div id="hpBody">${cur ? "" : `<p style="color:#6b7385">Pick a driver to see or add their helpers.</p>`}</div>
    <footer><button class="btn" id="hpClose">Close</button></footer>`;
  $("#hpClose").onclick = () => d.close(); dvWire();
  $("#hpDrv").onchange = () => openHelpers($("#hpDrv").value, sec);
  if (!cur) return;
  const hs = cur.helpers || [];
  $("#hpBody").innerHTML = (hs.length ? hs.map(h => `<div style="border:1px solid var(--line);border-radius:10px;padding:8px 10px;margin:6px 0">
      <b>${esc(h.name || "Helper")}</b> <small style="color:#6b7385">${esc(h.phone || "")} · PIN <b>${esc(h.pin)}</b></small>
      <div class="row" style="gap:8px;margin-top:6px;flex-wrap:wrap;align-items:center">
        <label style="display:flex;gap:6px;align-items:center;font-size:14px"><input type="checkbox" data-hperm="${esc(h.id)}" ${h.canSubmit ? "checked" : ""}> Can record work</label>
        <button class="btn" type="button" data-hsend="${esc(h.id)}">📤 Send PIN</button>
        <button class="btn danger" type="button" data-hdel="${esc(h.id)}">Remove</button></div></div>`).join("") : `<p style="color:#6b7385">${esc(cur.name)} has no helpers yet.</p>`) +
    `<div style="border:1px dashed #9aa0a6;border-radius:10px;padding:8px;margin:10px 0 0"><b>＋ Add a helper for ${esc(cur.name)}</b>
      <input id="hpPhone" type="tel" inputmode="tel" placeholder="Helper's phone number (must be in Others)" style="${fld};margin:6px 0">
      <input id="hpName" placeholder="Name (optional)" autocapitalize="words" style="${fld};margin-bottom:6px">
      ${permChoice("hpPerm", true)}
      <button class="btn primary" id="hpGo" type="button">Add &amp; get PIN</button></div>`;
  $("#hpGo").onclick = async () => { const ph = $("#hpPhone").value.trim(), nm = $("#hpName").value.trim().replace(/\s+/g, " ");
    if (ph.replace(/\D/g, "").length < 10){ toast("Type the helper's 10-digit phone number.", 3500); return $("#hpPhone").focus(); }
    const canSubmit = (document.querySelector('[name="hpPerm"]:checked') || {}).value === "yes";
    $("#hpGo").disabled = true;
    const r = await adminApi("helpers.save", {helper: {driverId: cur.id, name: nm, phone: ph, canSubmit}});
    if (!r || !r.ok){ $("#hpGo").disabled = false; return toast(r && /^(not in others|phone|already helper|helper elsewhere)$/.test(r.error) ? helperErr(r) : "Couldn't add: " + apiErr(r), 4000); }
    sendHelperPin(r.helper, cur.name, () => openHelpers(cur.id, sec)); };
  $("#hpBody").querySelectorAll("[data-hsend]").forEach(b => b.onclick = () => { const h = hs.find(q => q.id === b.dataset.hsend); if (h) sendHelperPin(h, cur.name, () => openHelpers(cur.id, sec)); });
  $("#hpBody").querySelectorAll("[data-hperm]").forEach(c => c.onchange = async () => { const h = hs.find(q => q.id === c.dataset.hperm); if (!h) return; c.disabled = true;
    const r = await adminApi("helpers.permission", {id: h.id, canSubmit: c.checked}); c.disabled = false;
    if (!r || !r.ok){ c.checked = !c.checked; return toast("Couldn't change: " + apiErr(r), 4000); }
    toast(`${h.name}: ${c.checked ? "can record work" : "view only"}`, 3000); });
  $("#hpBody").querySelectorAll("[data-hdel]").forEach(b => b.onclick = async () => { const h = hs.find(q => q.id === b.dataset.hdel); if (!h) return;
    b.disabled = true; const r = await adminApi("helpers.delete", {id: h.id}); if (!r || !r.ok){ b.disabled = false; return toast("Couldn't remove: " + apiErr(r), 4000); }
    toast((h.name || "Helper") + " removed. Their PIN stops working within 2 minutes."); openHelpers(cur.id, sec); });
}
// ---------- East-West Commercial: M-F and MP M-S routes from the commercial database; the admin gives each route to a driver ----------
if (window.__SECTION === "commercial"){
  document.body.classList.add("commercial");
  if (ADMIN) $("#commAssignBtn").style.display = "";
  const fetchComm = async () => { try {
      return ADMIN ? await apiCall({action: "commercial.list", admin: (await getAdminKeys()).pw}, 20000)
                   : await apiCall({action: "commercial.mine", pin: ACCESS.pin}, 20000); } catch(e){ return null; } };
  const applyComm = j => { window.__COMM = j; const m = window.__commMap(j, ADMIN);
    const sig = JSON.stringify(m.lists.map(l => [l.id, l.driver, l.places.map(p => [p.id, p.name, p.note, p.lat, p.lng])]));
    if (sig === window.__COMM_SIG) return; window.__COMM_SIG = sig;
    S.lists = m.lists; if (ui.openList && !getList(ui.openList)) ui.openList = null; renderSide(); renderMap(); };
  setInterval(async () => { if (document.hidden || NAV.on || $("#dlg").open) return; const j = await fetchComm(); if (j && j.ok) applyComm(j); }, 5 * 60000);
  if (!ADMIN && !S.lists.length) setTimeout(() => toast("No commercial routes are given to you yet. The office assigns them.", 5000), 800);
  window.__applyComm = applyComm;
}
async function openCommAssign(){
  screenIs(openCommAssign, arguments, "[data-cnum],#caClose");
    DV_SEC = "commercial";
    $("#dlgBody").innerHTML = `<h3>👥 Employees</h3>${dvTabs("commercial", "assign")}<p>Loading…</p>`;
    const d = $("#dlg"); if (!d.open) d.showModal(); dvWire();
    let j = null; try { j = await adminApi("commercial.list"); } catch(e){} if (!d.open || DV_SEC !== "commercial") return;
    if (!j || !j.ok){ $("#dlgBody").innerHTML = `<h3>👥 Employees</h3>${dvTabs("commercial", "assign")}<p>Couldn't load the routes: ${esc(apiErr(j))}</p><footer><button class="btn" id="caClose">Close</button></footer>`; $("#caClose").onclick = () => d.close(); dvWire(); return; }
    const drs = (j.drivers || []).slice().sort((a, b) => a.name.localeCompare(b.name)), sync = j.sync;
    const opts = r => `<option value="">— No driver —</option>` + drs.map(x => `<option value="${esc(x.id)}" ${x.id === r.driverId ? "selected" : ""}>${esc(x.name)}</option>`).join("");
    const grp = g => { const rs = (j.routes || []).filter(r => r.group === g); return rs.length ? rs.map(r => `<div class="row" style="justify-content:space-between;gap:8px;margin:12px 0;align-items:center;flex-wrap:nowrap">
        <span style="min-width:0"><b style="font-size:17px">${esc(g)}</b><br><small style="color:#6b7385">Today: ${esc(r.name.replace(/^.*?·\s*/, ""))} · ${r.stops.length} stop${r.stops.length === 1 ? "" : "s"} due</small></span>
        <select data-cnum="${esc(r.num)}" style="font-size:16px;padding:8px;border:1px solid var(--line);border-radius:10px;max-width:55%">${opts(r)}</select></div>`).join("") : ""; };
    $("#dlgBody").innerHTML = `<h3>👥 Employees</h3>${dvTabs("commercial", "assign")}
      <p style="margin-top:0;color:#6b7385;font-size:14px">Pick who drives M-F and who drives MP M-S. It stays the same every day: each morning they (and their helpers) see that day's stops under East-West Commercial. M-F only shows what the run-sheet calendar says is due that day.</p>
      ${grp("M-F")}${grp("MP M-S")}
      <p style="font-size:13px;color:#6b7385;margin-top:14px">${sync ? "Routes last synced from the commercial database " + new Date(sync.t).toLocaleString([], {month: "short", day: "numeric", hour: "numeric", minute: "2-digit"}) + "." : "No routes synced yet."} To update them, use ⟳ Sync commercial on the commercial database page (Menu › ⚙ Settings has the button).</p>
      <footer><button class="btn primary" id="caClose">Done</button></footer>`;
    dvWire(); $("#caClose").onclick = () => { d.close(); if (window.__applyComm) window.__applyComm(j); };
    $("#dlgBody").querySelectorAll("[data-cnum]").forEach(sel => sel.onchange = async () => {
      const r = j.routes.find(x => x.num === sel.dataset.cnum); sel.disabled = true;
      const res = await adminApi("commercial.assign", {num: r.num, driverId: sel.value}); sel.disabled = false;
      if (!res || !res.ok){ sel.value = r.driverId || ""; return toast("Couldn't save: " + apiErr(res), 4000); }
      const dr = drs.find(x => x.id === sel.value); r.driverId = dr ? dr.id : ""; r.driver = dr ? dr.name : "";
      toast(r.group + (dr ? " → " + dr.name : ": no driver"), 2500); });
}
// ---------- East-West Disposal: today's sales orders, refreshed every minute; the admin assigns drivers ----------
const DISP = {sig: "", pending: null, timer: null};
if (window.__SECTION === "disposal"){
  document.body.classList.add("disposal");
  if (ADMIN) $("#assignBtn").style.display = "";
  const fetchDisp = async () => { try {
      return ADMIN ? await apiCall({action: "disposal.list", admin: (await getAdminKeys()).pw}, 20000)
                   : await apiCall({action: "disposal.mine", pin: ACCESS.pin}, 20000); } catch(e){ return null; } };
  const applyDisp = j => {
    window.__DISP = j; const l = S.lists[0]; if (!l) return;
    const m = window.__dispMap(j, ADMIN); l.places = m.lists[0].places; l.name = m.lists[0].name;
    const n = (j.orders || []).filter(o => o.status === "check").length, ac = $("#assignCheck"); if (ac) ac.textContent = ADMIN && n ? "· " + n + " to check" : "";
    renderSide(); renderMap();
  };
  DISP.sig = JSON.stringify([(window.__DISP || {}).orders || [], (window.__DISP || {}).pinFix || {}]);
  applyDisp(window.__DISP || {orders: []});
  DISP.timer = setInterval(async () => {          // every minute: pick up new, changed, moved or cancelled orders
    if (document.hidden) return;
    const j = await fetchDisp(); if (!j || !j.ok) return;
    const sig = JSON.stringify([j.orders || [], j.pinFix || {}]);   // a published pin fix also refreshes the list
    if (sig === DISP.sig){ window.__DISP = j; return; }
    if (NAV.on){ DISP.pending = j; if (!DISP.told){ DISP.told = true; toast("Orders changed. The list updates when you leave Drive mode.", 4000); } return; }
    const was = (window.__DISP && window.__DISP.orders || []).length;
    DISP.sig = sig; DISP.told = false; applyDisp(j);
    if (!ADMIN) toast(j.orders.length > was ? "🚛 New order added to your list" : "🚛 Your orders were updated", 3500);
    if ($("#dlg").open && $("#asList") && DV_SEC === "disposal") openAssign();
  }, 60000);
  setInterval(() => { if (!NAV.on && DISP.pending){ const j = DISP.pending; DISP.pending = null; DISP.sig = JSON.stringify(j.orders || []); DISP.told = false; applyDisp(j); } }, 5000);
}
function dispAgo(t){ if (!t) return "never"; const s = Math.round((Date.now() - t) / 1000); return s < 90 ? "just now" : s < 3600 ? Math.round(s / 60) + " min ago" : new Date(t).toLocaleString([], {hour: "numeric", minute: "2-digit", month: "short", day: "numeric"}); }
async function openAssign(fromHub){
  screenIs(openAssign, arguments, "#asList");
  DV_SEC = "disposal";
  if (window.__SECTION !== "disposal" && (fromHub || !window.__DISP_ADM)){
    const d0 = $("#dlg"); $("#dlgBody").innerHTML = `<h3>👥 Employees</h3>${dvTabs("disposal", "assign")}<p>Loading today's orders…</p>`; if (!d0.open) d0.showModal(); dvWire();
    let f = null; try { f = await adminApi("disposal.list"); } catch(e){} if (!d0.open || DV_SEC !== "disposal") return;
    if (!f || !f.ok){ $("#dlgBody").querySelector("p").textContent = "Couldn't load today's orders: " + apiErr(f); return; }
    window.__DISP_ADM = f; }
  const j = (window.__SECTION === "disposal" ? window.__DISP : window.__DISP_ADM) || {orders: [], drivers: []}, drs = (j.drivers || []).slice().sort((a, b) => a.name.localeCompare(b.name));
  const sync = j.sync, stale = !sync || Date.now() - sync.t > 5 * 60e3;
  const opts = sel => `<option value="">— Not assigned —</option>` + drs.map(d => `<option value="${esc(d.id)}" ${d.id === sel ? "selected" : ""}>${esc(d.name)}</option>`).join("");
  const row = o => `<div style="border:1px solid ${o.status === "check" ? "#f29900" : "var(--line)"};background:${o.status === "check" ? "#fff8e6" : "#fff"};border-radius:12px;padding:10px 12px;margin:8px 0">
      <div style="display:flex;gap:8px;align-items:baseline"><b style="min-width:30px">#${esc(o.pin)}</b><div style="flex:1;min-width:0"><b>${esc(o.customer)}</b><br><small style="color:#6b7385">${esc(o.address)}</small>
      ${o.memo ? `<small style="display:block">${esc(o.memo)}</small>` : ""}<small style="display:block;color:#6b7385">Dispatch driver: <b>${esc(o.dispatchDriver || "—")}</b></small>
      ${o.status === "check" ? `<small style="display:block;color:#b06000">⚠️ ${esc(o.reason || "Please check")}</small>` : ""}</div></div>
      <div style="display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap">
        <select data-asel="${esc(o.id)}" style="flex:1;min-width:160px;font-size:16px;padding:8px;border:1px solid var(--line);border-radius:8px">${opts(o.driverId)}</select>
        ${o.status === "check" ? `<button type="button" class="btn primary" data-aok="${esc(o.id)}" style="min-height:38px">✓ Confirm</button>` : ""}
        ${o.dispatchDriver && !/^(HOLD|TBD|NONE)\W*$/i.test(o.dispatchDriver) ? `<label style="display:flex;gap:6px;align-items:center;font-size:13px;color:#6b7385;width:100%"><input type="checkbox" data-arem="${esc(o.id)}"> Always match "${esc(o.dispatchDriver)}" to this driver</label>` : ""}
      </div></div>`;
  const chk = (j.orders || []).filter(o => o.status === "check"), ok = (j.orders || []).filter(o => o.status !== "check");
  $("#dlgBody").innerHTML = `<h3>👥 Employees</h3>${dvTabs("disposal", "assign")}
    <p style="font-size:14px;margin-top:0;color:${stale ? "var(--danger)" : "#6b7385"}">${sync ? `Orders from dispatch updated ${dispAgo(sync.t)} · ${sync.count} orders` : "No orders received from dispatch yet."}${stale ? ` Is the dispatch sync tab open on the office computer? <a href="${esc(DSYNC_BOOKMARKLET)}" data-bm="1" style="font-weight:600">⟳ Sync dispatch</a> (drag to the bookmarks bar there)` : ""}</p>
    <div id="asList">${chk.length ? `<h4 style="margin:10px 0 0;color:#b06000">⚠️ Check these (${chk.length}). Not sent to anyone until confirmed</h4>${chk.map(row).join("")}` : ""}
    <h4 style="margin:14px 0 0">Assigned (${ok.length})</h4>${ok.map(row).join("") || `<p style="color:#6b7385">None yet.</p>`}</div>
    <footer><button class="btn primary" type="button" id="asClose">Done</button></footer>`;
  const d = $("#dlg"); if (!d.open) d.showModal(); dvWire();
  $("#asClose").onclick = () => d.close();
  d.querySelectorAll("[data-bm]").forEach(a => a.onclick = ev => { ev.preventDefault(); toast("Drag this link to the bookmarks bar on the office computer.", 3500); });
  const send = async (id, driverId, btn) => {
    const rem = $(`[data-arem="${id}"]`); btn && (btn.disabled = true);
    const r = await adminApi("disposal.assign", {id, driverId, date: j.date, remember: !!(rem && rem.checked)});
    if (!r || !r.ok){ toast("Couldn't save that: " + apiErr(r), 4000); btn && (btn.disabled = false); return; }
    const o = (j.orders || []).find(x => x.id === id); if (o) Object.assign(o, r.order);
    if (r.also){ const f = await adminApi("disposal.list", {date: j.date}); if (f && f.ok){ if (window.__SECTION === "disposal") window.__DISP = f; else window.__DISP_ADM = f; } }
    toast(driverId ? `✓ #${r.order.pin} → ${r.order.driver}${r.also ? ` (and ${r.also} more ${r.order.dispatchDriver} orders)` : ""}` : `#${r.order.pin} unassigned`, 3000);
    const st = d.querySelector("#asList").scrollTop; openAssign();
    if (window.__SECTION !== "disposal") return;
    const S0 = window.__DISP; const n = (S0.orders || []).filter(o => o.status === "check").length, ac = $("#assignCheck"); if (ac) ac.textContent = n ? "· " + n + " to check" : "";
    const l = S.lists[0]; if (l){ l.places = window.__dispMap(S0, true).lists[0].places; renderSide(); renderMap(); }
  };
  d.querySelectorAll("[data-asel]").forEach(sel => sel.onchange = () => send(sel.dataset.asel, sel.value));
  d.querySelectorAll("[data-aok]").forEach(b => b.onclick = () => { const v = d.querySelector(`[data-asel="${b.dataset.aok}"]`).value; if (!v) return toast("Pick a driver first", 2500); send(b.dataset.aok, v, b); });
}
$("#assignBtn").onclick = () => openAssign();

// ---------- crew phones: report where they are while the app is open (drivers and helpers only) ----------
const LIVEME = {last: null, lastT: 0, pos: null, watch: null, warned: false};
// Keep the GPS running while the app is open: a one-off reading often returns a rough cell-tower/Wi-Fi fix (±1-3 km)
// before the GPS locks on. Watching continuously gives the satellite fix (usually ±5-30 m).
function liveWatch(){
  if (LIVEME.watch != null || !navigator.geolocation || document.hidden || !lsGet(SHIFT)) return;
  LIVEME.watch = navigator.geolocation.watchPosition(q => {
    const f = {lat: q.coords.latitude, lng: q.coords.longitude, acc: q.coords.accuracy || 9999, t: Date.now()}, old = LIVEME.pos;
    // keep a sharp fix over a rough one, unless the sharp one is getting old
    if (!old || f.acc <= old.acc * 1.5 || Date.now() - old.t > 45000) LIVEME.pos = f;
    try { noteNear(f); } catch(e){}
    if (f.acc > 500 && !LIVEME.warned && Date.now() - LIVEME.since > 60000){ LIVEME.warned = true;
      toast(`📍 Your phone is only giving a rough location (±${Math.round(f.acc / 100) / 10} km). Turn on Precise Location for your browser in the phone's Settings.`, 9000); }
  }, () => {}, {enableHighAccuracy: true, maximumAge: 5000, timeout: 30000});
}
function liveUnwatch(){ if (LIVEME.watch != null){ try { navigator.geolocation.clearWatch(LIVEME.watch); } catch(e){} LIVEME.watch = null; } }
async function liveFix(){
  for (let i = 0; i < 16; i++){                      // up to ~8 s for the GPS to answer
    const p = LIVEME.pos; if (p && Date.now() - p.t < 60000 && (p.acc <= 100 || i >= 10)) return p;
    await new Promise(r => setTimeout(r, 500));
  }
  const p = LIVEME.pos; if (p && Date.now() - p.t < 60000) return p;
  return gpsNow();
}
const onBreakNow = () => { try { const sh = lsGet(SHIFT); return !!(sh && brkGet(sh).cur); } catch(e){ return false; } };
async function livePing(off){
  if (!(ACCESS && ACCESS.role === "crew" && ACCESS.pin && (ACCESS.kind || "driver") !== "guest") || !logUrl()) return;
  // 📍 only between Start shift and End shift: off shift, nothing is sent (one "signed off" ping right after the shift ends)
  if (!off && !lsGet(SHIFT)){ liveUnwatch(); if (!LIVEME.onShift) return; off = true; }
  LIVEME.onShift = !off;
  // on break: location sharing pauses (one "signed off" ping, then nothing) until the break ends
  if (!off && onBreakNow()){ if (LIVEME.brk) return; LIVEME.brk = true; liveUnwatch(); off = true; }
  else if (!off && LIVEME.brk){ LIVEME.brk = false; liveWatch(); }
  if (!off && document.hidden && !BGEO.on) return;
  if (!off) liveWatch();
  const g = off ? null : await liveFix(); if (!off && !g) return;
  let nav = ""; try { if (NAV.on && NAV.list){ const st = navStops(NAV.list)[NAV.idx]; nav = `${NAV.list.name} → stop ${st ? st.num : "?"}`; } } catch(e){}
  try { await apiCall({action: "crew.ping", pin: ACCESS.pin, off: !!off, lat: g ? +g.lat.toFixed(6) : "", lng: g ? +g.lng.toFixed(6) : "", acc: g ? Math.round(g.acc || 0) : "",
    shift: !!lsGet(SHIFT), truck: (lsGet("routemaps:driver") || {}).truck || ACCESS.truck || "", nav}, 12000);
    if (g){ LIVEME.last = g; LIVEME.lastT = Date.now(); } } catch(e){}
}
if (ACCESS && ACCESS.role === "crew" && (ACCESS.kind || "driver") !== "guest"){
  setTimeout(() => livePing(), 4000); setInterval(() => livePing(), 30000);   // every 30 s, so the office can tell when a phone loses signal
  LIVEME.since = Date.now(); liveWatch();
  document.addEventListener("visibilitychange", () => { if (!document.hidden){ LIVEME.lastT = 0; liveWatch(); livePing(); } else liveUnwatch(); });
  if (!lsGet("routemaps:liveNote")){ lsSet("routemaps:liveNote", 1); setTimeout(() => toast("📍 Your location is shared with the office only while you're on shift.", 6000), 4000); }
}
// ---------- Android app: background GPS from Shift start to Shift end ----------
// Keeps arrivals / "Left site" and the office's live map going with the screen off, only while a shift is started.
// Uses a foreground service (Android shows a notification while it runs), started only after the driver agrees.
const BGEO = {id: null, on: false, busy: false, plugin: null};
const bgPlugin = () => BGEO.plugin || (NATIVE ? (BGEO.plugin = capPlugin("BackgroundGeolocation")) : null);
const bgWanted = () => NATIVE && ACCESS && ACCESS.role === "crew" && (ACCESS.kind || "driver") !== "guest" && !!lsGet(SHIFT) && !onBreakNow();
function bgAsk(go){
  const ov = mkOverlay("bgAsk");
  ov.style.cssText = OV_BASE + "display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,.45)";
  ov.innerHTML = `<div style="background:#fff;color:#1f2430;border-radius:18px;padding:18px;width:min(440px,100%);box-shadow:0 8px 30px rgba(0,0,0,.3)">
    <b style="font-size:19px">📍 Location while you work</b>
    <p style="font-size:16px;line-height:1.45;margin:10px 0">The East-West app uses your location <b>only from Shift start to Shift end</b>, even when the screen is off or you're in another app.</p>
    <p style="font-size:16px;line-height:1.45;margin:0 0 10px">It records when you arrive at and leave each property and shows the office where the truck is. <b>It stops when you end your shift.</b> A notification shows while it's on.</p>
    <p style="font-size:14px;color:#6b7385;margin:0 0 14px">Next, Android asks for location: pick <b>While using the app</b> (precise).</p>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px"><button type="button" class="btn" data-no>Not now</button><button type="button" class="btn primary" data-ok>Continue</button></div></div>`;
  ov.onclick = e => { if (e.target.closest("[data-ok]")){ lsSet("routemaps:bgOk", Date.now()); ov.remove(); go(); } else if (e.target.closest("[data-no]")){ lsSet("routemaps:bgNo", Date.now()); ov.remove(); } };
  showOv(ov);
}
function bgFix(loc){
  const f = {lat: loc.latitude, lng: loc.longitude, acc: loc.accuracy || 9999, t: loc.time || Date.now()};
  if (!document.hidden) { try { noteNear(f); } catch(e){} return; }   // on screen, the normal GPS already handles everything
  const old = LIVEME.pos; if (!old || f.acc <= old.acc * 1.5 || Date.now() - old.t > 45000) LIVEME.pos = f;
  try { noteNear(f); } catch(e){}
  if (typeof NAV !== "undefined" && NAV.on) try { onPos({coords: {latitude: f.lat, longitude: f.lng, accuracy: f.acc, heading: loc.bearing, speed: loc.speed}}); } catch(e){}
  if (Date.now() - (LIVEME.lastT || 0) > 60000) livePing();
  if ((lsGet(LOGQ) || []).length) flushLog();
}
async function bgStart(){
  const P = bgPlugin(); if (!P || BGEO.on || BGEO.busy || document.hidden) return;   // Android only lets it start while the app is on screen
  if (!lsGet("routemaps:bgOk")){ if (!$("#bgAsk") && Date.now() - (lsGet("routemaps:bgNo") || 0) > 6 * 3600e3) bgAsk(bgStart); return; }
  BGEO.busy = true;
  try {
    BGEO.id = await P.addWatcher({backgroundTitle: "East-West: on shift", backgroundMessage: "Recording arrivals at your stops. Stops when you end your shift.",
      requestPermissions: true, stale: false, distanceFilter: 10}, (loc, err) => {
        if (err){ if (err.code === "NOT_AUTHORIZED"){ bgStop(); lsSet("routemaps:bgOk", null); lsSet("routemaps:bgOn", null); lsSet("routemaps:bgNo", Date.now());
            toast("📍 Location is off for the East-West app. Open Settings → Apps → East-West → Location → Allow while using the app.", 9000); try { P.openSettings(); } catch(e){} }
          return; }
        if (loc) bgFix(loc); });
    BGEO.on = true;
  } catch(e){} finally { BGEO.busy = false; }
}
async function bgStop(){
  const P = bgPlugin(); if (!P || BGEO.id == null) { BGEO.on = false; return; }
  try { await P.removeWatcher({id: BGEO.id}); } catch(e){}
  BGEO.id = null; BGEO.on = false;
}
if (NATIVE){
  document.body.classList.add("native-app");
  const bgSync = window.__bgSync = () => { const w = bgWanted(); if (w && !BGEO.on) bgStart(); else if (!w && BGEO.on) bgStop(); };
  setInterval(bgSync, 4000); setTimeout(bgSync, 2500); document.addEventListener("visibilitychange", bgSync);
}
function openShareDialog(){
  const C = SHARE_CTX;
  const web = /^https?:/.test(location.protocol);
  const cur = ui.openList && getList(ui.openList);
  let canShareFiles = false;
  try { canShareFiles = !!(navigator.canShare && navigator.canShare({files: [new File(["x"], "t.html", {type: "text/html"})]})); } catch(e){}
  const isPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const opt = {...(lsGet("routemaps:shareopts") || {list: false, stops: false}), gmaps: false, file: false, link: true};   // Google Maps link off unless ticked each time
  $("#dlgBody").innerHTML = `<h3>Send to ${esc(C.name)}</h3>
    <div class="pinbox"><div style="font-size:14px">${esc(C.name)}'s PIN</div><div class="pincode">${esc(C.pin)}</div>
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:6px"><button class="btn" id="shCopyPin" style="min-height:36px">Copy PIN</button>
</div>
      <label style="display:flex;gap:8px;align-items:center;margin-top:10px;font-weight:600">📱 Phone
        <input id="shPhone" type="tel" inputmode="tel" placeholder="e.g. 416 555 0123" style="flex:1;min-width:0;font-size:16px;padding:8px 10px;border:1px solid var(--line);border-radius:8px"></label>
      <small style="color:#3c4352;display:block;margin-top:4px">💬 SMS texts this number straight from the office number. WhatsApp opens with the message filled in.</small>
      <small style="color:#3c4352;display:block;margin-top:6px">The PIN is included in the message. Runs right now: ${C.lists.map(l => esc(l.name)).join(", ") || "none"}.</small></div>
    <label style="display:none">Route
      <select id="shScope"><option value="ctx">ctx</option></select></label>
    <div class="section-title">Include</div>
    <div style="display:grid;gap:6px">
      <label class="opt" style="cursor:pointer"><input type="checkbox" id="inLink" checked disabled><span><b>🔑 Sign-in instructions</b><small>The app's web address and how to sign in with their PIN. They'll always see the runs you assign, even after you change them.</small></span></label>
      <label class="opt" style="cursor:pointer"><input type="checkbox" id="inFile" ${opt.file?"checked":""}><span><b>📄 Map file (.html)</b><small>A copy of these runs as a file (access codes hidden). <b>No PIN needed</b>: anyone with the file can open it.</small></span></label>
      <label class="opt" style="cursor:pointer"><input type="checkbox" id="inG" ${opt.gmaps?"checked":""}><span><b>🗺️ Google Maps route link</b><small>Opens the stops in order in the Google Maps app (up to 10 pins per link).</small></span></label>
      <label class="opt" style="cursor:pointer"><input type="checkbox" id="inList" ${opt.list?"checked":""}><span><b>📝 Stop list</b><small>Numbered stops with addresses and notes, written into the message. <label style="display:inline"><input type="checkbox" id="inStops" ${opt.stops?"checked":""}> add a map link for each stop</label></small></span></label>
    </div>
    <details style="margin-top:8px"><summary style="cursor:pointer;color:var(--muted);font-size:13px">Preview / edit message</summary>
      <textarea id="shText" style="width:100%;height:150px;margin-top:6px;border:1px solid var(--line);border-radius:8px;padding:8px;font:12.5px/1.4 ui-monospace,Consolas,monospace" spellcheck="false"></textarea>
      <small id="shCount" style="color:var(--muted)"></small>
    </details>
    <div class="section-title">Send with</div>
    <div class="row" style="flex-wrap:wrap;gap:8px">
      ${canShareFiles ? `<button class="btn primary" id="shNative">📤 Share…</button>` : ""}
      <button class="btn" id="shWa" style="background:#25d366;border-color:#25d366;color:#fff">WhatsApp</button>
      <button class="btn" id="shGmail" style="background:#ea4335;border-color:#ea4335;color:#fff">Gmail</button>
      <button class="btn" id="shMail">✉️ Email app</button>
      <button class="btn" id="shSms">💬 SMS</button>
      <button class="btn" id="shCopy">Copy text</button>
      <button class="btn" id="shCopyMail">📋 Copy for email</button>
      <button class="btn" id="shDl">⬇ Map file only</button>
    </div>
    <p id="shHint" style="font-size:12.5px;color:#6b7385;margin-top:10px"></p>
    <details><summary style="cursor:pointer;color:var(--muted);font-size:13px">More: whole map, KML, copy link</summary>
      <div class="opts" style="margin-top:6px">
        <button class="opt" id="shFile"><span style="font-size:20px">🗂️</span><span><b>Download full map file</b><small>Every route in one file, for someone who needs them all.</small></span></button>
        <button class="opt" id="shLink"><span style="font-size:20px">🔗</span><span><b>Copy phone link</b><small>Copies the web link for the route(s) picked above.</small></span></button>
        <button class="opt" id="shKml"><span style="font-size:20px">🌍</span><span><b>Export KML</b><small>For Google Earth or Google My Maps.</small></span></button>
      </div></details>
    <footer><button class="btn" id="shClose">Close</button></footer>`;
  const d = $("#dlg"); d.showModal();
  const ta = $("#shText"); let edited = false;
  const lists = () => C.lists;
  const title = () => { const ls = lists(); return ls.length === 1 ? ls[0].name : S.title; };
  const inc = () => ({file: $("#inFile").checked, link: $("#inLink").checked, gmaps: $("#inG").checked, list: $("#inList").checked, stops: $("#inStops").checked});
  let linkText = "";
  const build = () => {
    const o = inc(), ls = lists(), parts = [];
    if (o.link && linkText) parts.push(linkText);
    if (o.list) parts.push(shareText(ls, o.stops, false));
    else parts.push(ls.map(l => { const sc = stopCount(l); return `📍 ${l.name} (${sc} stop${sc===1?"":"s"})`; }).join("\n"));
    if (o.gmaps) ls.forEach(l => { const rl = routeLinks(l.places); if (rl.length) parts.push((ls.length > 1 ? l.name + "\n" : "") + (rl.length === 1 ? "Open in Google Maps:\n" : "Open in Google Maps (in parts, 10 pins max per link):\n") + rl.map(r => (rl.length > 1 ? `Pins ${r.from}-${r.to}: ` : "") + r.url).join("\n")); });
    return parts.join("\n\n");
  };
  const makeLinkText = async () => { linkText = "";
    if (!inc().link) return;
    linkText = `🔑 ${C.name}, here's the salt route app.\n\nPlease press on the blue link: ${C.link}\n\nSign in with your PIN: ${C.pin}\nYou'll see the runs the office assigns you, and they update automatically.`; };
  const refresh = async (relink) => { if (relink) { await makeLinkText(); }
    lsSet("routemaps:shareopts", inc()); if (!edited) ta.value = build(); const n = ta.value.length;
    $("#shCount").textContent = n + " characters" + (n > 1800 ? " · long: some email apps cut it off, so use Copy text or Share…" : "");
    $("#shHint").textContent = inc().file
      ? (canShareFiles ? (isPhone ? "Every button opens your phone’s share menu with the map file already attached. Pick the app and send."
                                         : "WhatsApp, Email, SMS and Share… open your computer’s share menu with the map file already attached. Gmail in the browser can’t receive files, so for Gmail the file downloads and you attach it with 📎.")
                       : "This browser can’t attach files for you: the map file downloads and you attach it with 📎 before sending. (Chrome on Windows/Android and Safari on iPhone can attach it automatically.)")
      : "Only the message text is sent. Turn on Map file to send a copy they can open as a map."; };
  ["inFile","inLink","inG","inList","inStops"].forEach(id => $("#" + id).onchange = () => { refresh(id === "inLink" || id === "inPin"); });
  $("#shCopyPin").onclick = async () => { try { await navigator.clipboard.writeText(C.pin); toast("PIN copied"); } catch(e){ toast("Couldn't copy here"); } };
  ta.oninput = () => { edited = true; refresh(); };
  refresh(true);
  const enc = s => encodeURIComponent(s);
  const dlFile = () => { const f = routeFile(lists()); download(f.name, f.html, "text/html"); return f.name; };
  const shareWithFile = async (app) => {
    // Hands the map file + message to the device's share menu; the chosen app gets the file already attached.
    const f = routeFile(lists());
    const data = {title: title(), text: ta.value + `\n\n🗺️ Attached: ${f.name}. Save it, then open it in a web browser (Chrome/Safari) to see the route on a map.`,
                  files: [new File([f.html], f.name, {type: "text/html"})]};
    try { await navigator.share(data); d.close(); toast("Sent to the share menu with the map file attached"); return true; }
    catch(e){ if (e.name === "AbortError") return true; return false; }
  };
  const viaLink = async (url, app) => {
    if (inc().file && canShareFiles && (app !== "Gmail" || isPhone)){
      toast(`Choose ${app === "your email app" ? "your email app" : app === "your messages app" ? "Messages" : app} in the share menu. The map file is already attached.`, 6000);
      if (await shareWithFile(app)) return;
    }
    let n = null;
    if (url.startsWith("http")){ window.open(url, "_blank", "noopener"); if (inc().file) n = dlFile(); }
    else { if (inc().file) n = dlFile(); setTimeout(() => { location.href = url; }, n ? 700 : 0); }
    if (n) showAttachSteps(n, app);
  };
  const showAttachSteps = (n, app) => {
    $("#dlgBody").innerHTML = `<h3>One more step: attach the map file</h3>
      <p>${esc(app)} can't take the file automatically, so it was saved to your <b>Downloads</b> folder:</p>
      <p style="font:13px ui-monospace,Consolas,monospace;background:#f3f5f9;padding:8px;border-radius:6px;word-break:break-all">${esc(n)}</p>
      <ol style="padding-left:18px;color:#3c4352;margin:8px 0">
        <li>In the ${esc(app)} message that just opened, click the 📎 attach button (or drag the file in from Downloads).</li>
        <li>Pick <b>${esc(n)}</b> and send.</li></ol>
      <p style="font-size:12.5px;color:#6b7385">The recipient saves the attachment and opens it in Chrome or Safari. Phone email apps often show HTML files as plain text, so the Google Maps links in the message are the quickest way to view the route on a phone.</p>
      <footer><button class="btn primary" id="okAttach">Done</button></footer>`;
    $("#okAttach").onclick = () => d.close();
  };
  // phone: remembered per person; a PIN that is a phone number is used automatically
  const phones = lsGet("routemaps:phones") || {}, pinDigits = String(C.pin || "").replace(/\D/g, "");
  const ph = $("#shPhone"); ph.value = C.phone || phones[C.name] || (/^1?\d{10}$/.test(pinDigits) ? pinDigits : "");
  ph.onchange = () => { const p2 = lsGet("routemaps:phones") || {}; p2[C.name] = ph.value.trim(); lsSet("routemaps:phones", p2); };
  const intl = () => { let d = ph.value.replace(/\D/g, ""); if (d.length === 10) d = "1" + d; return d.length >= 11 ? d : ""; };
  $("#shWa").onclick = () => { const n = intl(); viaLink("https://wa.me/" + n + "?text=" + enc(ta.value), "WhatsApp"); };
  $("#shMail").onclick = () => viaLink(`mailto:?subject=${enc(title())}&body=${enc(ta.value.replace(/\r?\n/g, "\r\n"))}`, "your email app");
  $("#shGmail").onclick = () => viaLink(`https://mail.google.com/mail/?view=cm&fs=1&su=${enc(title())}&body=${enc(ta.value)}`, "Gmail");
  $("#shSms").onclick = () => { if (!ADMIN){ const n = intl(); return viaLink("sms:" + (n ? "+" + n : "") + "?&body=" + enc(ta.value), "your messages app"); }
    officeSms($("#shSms"), ph.value, ta.value, {name: C.name}); };
  // Email version: "Please press on the blue link" becomes a real link with the address hidden behind it
  $("#shCopyMail").onclick = async () => {
    const lines = ta.value.split("\n").map(line => {
      const m = /^(.*)Please press on the blue link:\s*(https?:\/\/\S+)(.*)$/.exec(line);
      if (m) return `${esc(m[1])}<a href="${esc(m[2])}" style="color:#1F4FB4;font-weight:bold">Please press on the blue link</a>${esc(m[3])}`;
      return esc(line).replace(/(https?:\/\/[^\s<]+)/g, u => `<a href="${u}">${/google\.com\/maps/.test(u) ? "Open in Google Maps" : u}</a>`);
    });
    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">${lines.join("<br>")}</div>`;
    try {
      await navigator.clipboard.write([new ClipboardItem({"text/html": new Blob([html], {type: "text/html"}), "text/plain": new Blob([ta.value], {type: "text/plain"})})]);
      toast("Copied. Paste it into your email: the blue link is ready.", 4000);
    } catch(e){ toast("This browser can't copy links. Use Copy text instead."); }
  };
  $("#shCopy").onclick = async () => { try { await navigator.clipboard.writeText(ta.value); toast("Copied. Paste it into any app."); } catch(e){ toast("Couldn't copy here: open Preview and copy the text"); } };
  $("#shDl").onclick = () => dlFile();
  if (canShareFiles) $("#shNative").onclick = async () => {
    const data = {title: title(), text: ta.value};
    if (inc().file){ const f = routeFile(lists()); data.files = [new File([f.html], f.name, {type: "text/html"})]; data.text += `\n\n🗺️ Attached: ${f.name}. Save it, then open it in a web browser (Chrome/Safari) to see the route on a map.`; }
    try { await navigator.share(data); d.close(); }
    catch(e){ if (e.name !== "AbortError") toast("That app couldn't take the file. Try WhatsApp/Email (file downloads to attach)."); }
  };
  $("#shClose").onclick = () => d.close();
  $("#shFile").onclick = () => { save(); download(slug(S.title) + ".html", buildSelfFile(), "text/html"); };
  $("#shKml").onclick = () => download(slug(S.title) + ".kml", toKML(S.lists), "application/vnd.google-earth.kml+xml");
  $("#shLink").onclick = async () => { try { const u = C.link; await navigator.clipboard.writeText(u); toast("Phone link copied"); } catch(e){ toast("Couldn't copy the link in this browser"); } };
}

// ---------- Location permission ---------- (app build 2026-11-23c)
async function locState(){
  try { if (navigator.permissions && navigator.permissions.query) return (await navigator.permissions.query({name: "geolocation"})).state; } catch(e){}
  return "prompt";
}
function locHelp(){
  const ua = navigator.userAgent, samsung = /SamsungBrowser/i.test(ua), ios = /iPhone|iPad|iPod/i.test(ua), android = /Android/i.test(ua);
  const app = samsung ? "Samsung Internet" : ios ? "Safari" : "Chrome";
  const steps = ios ? [
      "Open the iPhone <b>Settings</b> app → <b>Privacy & Security</b> → <b>Location Services</b>, and turn it on.",
      "Still in Location Services, tap <b>Safari Websites</b> and choose <b>While Using the App</b>, with <b>Precise Location</b> on.",
      "Come back here, tap <b>AA</b> or the page menu in the address bar → <b>Website Settings</b> → <b>Location: Allow</b>.",
      "Reload this page and tap <b>🚗 Drive</b>."]
    : android ? [
      "Swipe down from the top of the screen and turn on <b>Location</b>.",
      `Open phone <b>Settings</b> → <b>Apps</b> → <b>${app}</b> → <b>Permissions</b> → <b>Location</b> → <b>Allow only while using the app</b>, with <b>Use precise location</b> on.`,
      `In ${app}, tap the icon to the left of the web address → <b>Permissions</b> → <b>Location</b> → <b>Allow</b>.`,
      "Reload this page and tap <b>🚗 Drive</b>."]
    : [
      "Click the icon to the left of the web address (a slider or padlock).",
      "Set <b>Location</b> to <b>Allow</b>.",
      "Reload this page and click <b>🚗 Drive</b>."];
  $("#dlgBody").innerHTML = `<h3>📍 Location is blocked</h3>
    <p>Drive mode needs your location to guide you to each stop. It was blocked for this page, so the browser won't ask again until you turn it back on:</p>
    <ol style="padding-left:20px;line-height:1.6;margin:10px 0">${steps.map(s => `<li style="margin-bottom:6px">${s}</li>`).join("")}</ol>
    <p style="font-size:14px;color:#6b7385">Your location stays on this device. It's only used to show your position and work out directions, never saved or sent anywhere else.</p>
    <footer><button class="btn" id="lhRetry">Try again</button><button class="btn primary" id="lhOk">OK</button></footer>`;
  const d = $("#dlg"); if (!d.open) d.showModal();
  $("#lhOk").onclick = () => d.close();
  $("#lhRetry").onclick = () => { d.close(); askLocation(true); };
}
// Shows our own explanation first, then triggers the browser's permission prompt from a tap.
function askLocation(fromUser, then){
  return new Promise(async resolve => {
    if (!navigator.geolocation){ toast("This browser can't use GPS"); return resolve(false); }
    const st = await locState();
    if (st === "granted"){ then && then(); return resolve(true); }
    if (st === "denied"){ locHelp(); return resolve(false); }
    $("#dlgBody").innerHTML = `<div style="text-align:center"><div style="font-size:52px;line-height:1">📍</div>
      <h3 style="margin:8px 0">Turn on location?</h3>
      <p>Drive mode uses your phone's GPS to show where you are and give turn-by-turn directions to each stop on the route.</p>
      <p style="font-size:14px;color:#6b7385">Next, your browser will ask to allow location. Tap <b>Allow</b> (or <b>While using the app</b>). Your location stays on this device and isn't saved or shared.</p></div>
      <footer style="justify-content:center"><button class="btn" id="lpLater">Not now</button><button class="btn primary" id="lpAllow">📍 Allow location</button></footer>`;
    const d = $("#dlg"); if (!d.open) d.showModal();
    $("#lpLater").onclick = () => { d.close(); lsSet("routemaps:locLater", Date.now()); resolve(false); };
    $("#lpAllow").onclick = () => {
      $("#lpAllow").disabled = true; $("#lpAllow").textContent = "Waiting for your browser…";
      navigator.geolocation.getCurrentPosition(
        () => { d.close(); toast("Location is on. Tap 🚗 Drive to start."); then && then(); resolve(true); },
        err => { d.close(); if (err.code === 1) locHelp(); else { toast("Couldn't get a GPS fix yet. Make sure Location is turned on."); } resolve(false); },
        {enableHighAccuracy: true, timeout: 20000, maximumAge: 60000});
    };
  });
}

// ---------- Drive mode: GPS turn-by-turn ----------
const NAV = {on: false, list: null, idx: 0, watch: null, pos: null, route: null, cum: [], lastFetch: 0, fetching: false,
  follow: true, voice: lsGet("routemaps:voice") !== false, spoken: {}, layer: L.layerGroup(), me: null, lock: null, arrivedAt: null};
const doneKey = l => "routemaps:done:" + l.id;
const getDone = l => new Set(lsGet(doneKey(l)) || []);
const setDone = (l, set) => { lsSet(doneKey(l), [...set]); const t = getDoneT(l); Object.keys(t).forEach(k => { if (!set.has(k)) delete t[k]; }); lsSet("routemaps:donet:" + l.id, t); };
const getDoneT = l => lsGet("routemaps:donet:" + l.id) || {};
const stampDone = (l, num, t = Date.now(), by = "") => { const o = getDoneT(l); o[num] = {t, by}; lsSet("routemaps:donet:" + l.id, o); };
function navStops(l){
  const out = [], seen = new Map();
  l.places.forEach((p, i) => { const n = stopNum(p, i); if (!seen.has(n)){ seen.set(n, out.length); out.push({num: n, places: [p]}); } else out[seen.get(n)].places.push(p); });
  return out.map(s => ({...s, target: s.places.find(hasLoc) || null}));
}
const R = 6371000, toRad = d => d * Math.PI / 180;
function hav(a, b){ const dLat = toRad(b[0]-a[0]), dLng = toRad(b[1]-a[1]);
  const x = Math.sin(dLat/2)**2 + Math.cos(toRad(a[0]))*Math.cos(toRad(b[0]))*Math.sin(dLng/2)**2; return 2*R*Math.asin(Math.sqrt(x)); }
function project(p, a, b){ // distance from p to segment ab (metres) and fraction along it
  const k = Math.cos(toRad(p[0])), ax = a[1]*k, ay = a[0], bx = b[1]*k, by = b[0], px = p[1]*k, py = p[0];
  const dx = bx-ax, dy = by-ay, L2 = dx*dx + dy*dy; let t = L2 ? ((px-ax)*dx + (py-ay)*dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
  return {d: hav(p, [ay + t*dy, (ax + t*dx)/k]), t};
}
const fmtDist = m => m >= 1000 ? (m/1000).toFixed(m >= 10000 ? 0 : 1) + " km" : (m >= 100 ? Math.round(m/10)*10 : Math.max(0, Math.round(m))) + " m";
const fmtTime = s => { const m = Math.round(s/60); return m < 60 ? m + " min" : Math.floor(m/60) + " h " + (m%60) + " min"; };
const ARROWS = {"left":"⬅","right":"➡","slight left":"↖","slight right":"↗","sharp left":"↰","sharp right":"↱","uturn":"↩","straight":"⬆"};
function instr(st){
  const m = st.maneuver || {}, mod = m.modifier || "", on = st.name ? ` onto ${st.name}` : "", t = m.type;
  if (t === "depart") return `Head ${m.bearing_after != null ? ["north","northeast","east","southeast","south","southwest","west","northwest"][Math.round(m.bearing_after/45)%8] : ""}${st.name ? " on " + st.name : ""}`;
  if (t === "arrive") return "Arrive at the stop" + (mod === "left" || mod === "right" ? `, on the ${mod}` : "");
  if (t === "roundabout" || t === "rotary") return `At the roundabout, take exit ${m.exit || 1}${on}`;
  if (t === "fork") return `Keep ${mod.replace("slight ","")}${on}`;
  if (t === "on ramp") return `Take the ramp${mod ? " on the " + mod.replace("slight ","") : ""}${on}`;
  if (t === "off ramp") return `Take the exit${mod ? " on the " + mod.replace("slight ","") : ""}${on}`;
  if (t === "merge") return `Merge${on}`;
  if (t === "new name" || t === "continue") return mod === "straight" || !mod ? `Continue${on}` : `Keep ${mod}${on}`;
  if (mod === "uturn") return "Make a U-turn" + (st.name ? " on " + st.name : "");
  if (mod === "straight") return `Continue straight${on}`;
  return `Turn ${mod}${on}`;
}
// Spoken directions. iPhone/iPad (Safari) only lets a page talk after the first speech starts inside a tap,
// drops speech started right after cancel(), and may have no voice for the exact language: all handled here.
const VOX = {ok: false, voices: []};
function loadVoices(){ try { VOX.voices = speechSynthesis.getVoices() || []; } catch(e){} }
if ("speechSynthesis" in window){ loadVoices(); try { speechSynthesis.addEventListener("voiceschanged", loadVoices); } catch(e){} }
function pickVoice(lang){ const v = VOX.voices; if (!v.length) loadVoices();
  return VOX.voices.find(x => x.lang === lang) || VOX.voices.find(x => x.lang && x.lang.slice(0, 2) === lang.slice(0, 2) && x.localService) || VOX.voices.find(x => x.lang && x.lang.slice(0, 2) === lang.slice(0, 2)) || null; }
function unlockSpeech(){   // call straight from a tap (no awaits before it)
  if (!("speechSynthesis" in window)) return;
  try { speechSynthesis.resume(); const u = new SpeechSynthesisUtterance(" "); u.volume = 0; speechSynthesis.speak(u); VOX.ok = true; } catch(e){}
}
function say(text){
  if (!NAV.voice || !("speechSynthesis" in window)) return;
  try {
    const es = window.__LANG === "es", lang = es ? "es-MX" : "en-CA";
    const u = new SpeechSynthesisUtterance(es ? window.__tr(text) : text); u.lang = lang; u.rate = 1; u.volume = 1;
    const v = pickVoice(lang); if (v) u.voice = v;
    const go = () => { try { speechSynthesis.resume(); speechSynthesis.speak(u); } catch(e){} };
    if (speechSynthesis.speaking || speechSynthesis.pending){ speechSynthesis.cancel(); setTimeout(go, 150); } else go();
  } catch(e){}
}
function curStop(){ return NAV.list ? navStops(NAV.list)[NAV.idx] : null; }
function nextUndone(from){ const st = navStops(NAV.list), done = getDone(NAV.list);
  for (let i = from; i < st.length; i++) if (!done.has(st[i].num) && st[i].target) return i; return -1; }
async function startNav(l){
  if (!navigator.geolocation){ toast("This browser can't use GPS"); return; }
  if (uiPref("ptr")) compassStart();   // must start inside the Drive tap (iPhone asks permission for the compass)
  setTimeout(() => { if (!NAV.on || !uiPref("ptr")) return;
    if (COMPASS.h == null || Date.now() - COMPASS.t > 5000)
      toast(COMPASS.denied ? "Compass not allowed, so the arrow shows your driving direction. Allow Motion & Orientation for this site in Safari settings to use the compass."
                           : "No compass reading, so the arrow shows your driving direction. Tap ◎ to try the compass again.", 6000); }, 4000);
  NAV.runt = null; runTime(l).then(r => { NAV.runt = r; }).catch(() => {});
  NAV.list = l; NAV.on = true; NAV.route = null; NAV.follow = true; NAV.spoken = {}; NAV.arrivedAt = null; NAV.topHtml = NAV.botKey = null; NAV.cache = {}; NAV.off = 0; NAV.shown = null;
  // a property the user just tapped (pin or list) is where Drive starts; otherwise the next stop not done
  const picked = ui.selPlace ? navStops(l).findIndex(st => st.target && st.places.some(p => p.id === ui.selPlace)) : -1;
  let i = picked >= 0 ? picked : nextUndone(0);
  if (picked >= 0){ ui.selPlace = null; toast("Starting at stop " + navStops(l)[picked].num + ", the property you selected", 3000); }
  if (i < 0){ NAV.on = false; toast("Every stop on this run is already done.", 3000); return; }
  NAV.idx = i; document.body.classList.add("navmode"); NAV.layer.addTo(map); glRestyle();
  { const st0 = navStops(l)[i]; say(`Heading to stop ${st0.num}, ${st0.target ? st0.target.name : ""}`); }
  ui.openList = l.id; render({noFit: true}); setTimeout(() => map.invalidateSize(), 60);
  navUI("Finding your location…");
  try { if ("wakeLock" in navigator) NAV.lock = await navigator.wakeLock.request("screen"); } catch(e){}
  NAV.watch = navigator.geolocation.watchPosition(onPos, err => {
    if (err.code === 1){ stopNav(); locHelp(); } else navUI("Can't get a GPS fix yet. Make sure location is on.", true);
  }, {enableHighAccuracy: true, maximumAge: 1000, timeout: 20000});
}
function stopNav(){
  try { geofenceEnd(); } catch(e){}
  setTimeout(() => wdPoll(), 800);   // catch up on work other drivers recorded while this phone was in Drive
  setTimeout(glRestyle, 0);   // back to the normal Mapbox map once navmode is off
  if (RELOAD_AFTER_NAV){ setTimeout(() => location.reload(), 800); }
  NAV.on = false; if (NAV.watch != null) navigator.geolocation.clearWatch(NAV.watch); NAV.watch = null;
  try { NAV.lock && NAV.lock.release(); } catch(e){} NAV.lock = null;
  try { speechSynthesis.cancel(); } catch(e){}
  NAV.layer.clearLayers(); map.removeLayer(NAV.layer); NAV.me = null;
  document.body.classList.remove("navmode"); $("#navTop").innerHTML = ""; $("#navBot").innerHTML = ""; NAV.topHtml = NAV.botKey = null; NAV.cache = {}; NAV.off = 0;
  render({noFit: true}); setTimeout(() => map.invalidateSize(), 60);
}
function buildRoute(j){
  const rt = j.routes[0]; const coords = rt.geometry.coordinates.map(c => [c[1], c[0]]);
  const cum = [0]; for (let i = 1; i < coords.length; i++) cum.push(cum[i-1] + hav(coords[i-1], coords[i]));
  const steps = rt.legs[0].steps; const sc = []; let acc = 0; steps.forEach(st => { sc.push(acc); acc += st.distance; });
  const scale = acc ? cum[cum.length-1] / acc : 1; // align step distances with geometry length
  const cong = rt.legs[0].annotation && rt.legs[0].annotation.congestion || null;   // Mapbox: traffic per piece of the line
  return {coords, cum, steps, stepStart: sc.map(x => x * scale), duration: rt.duration, distance: cum[cum.length-1], cong, src: j.src || "osrm", scale};
}
const routePath = (a, b) => `/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson&steps=true`;
// Routes already worked out, by stop number, with where they start. Reused when the driver is still near that start point.
NAV.cache = {};
function cachedRoute(s){
  const c = NAV.cache[s.num]; if (!c || !NAV.pos) return null;
  if (c.to.lat !== s.target.lat || c.to.lng !== s.target.lng || Date.now() - c.t > 30 * 60000) return null;
  if (hav([NAV.pos.lat, NAV.pos.lng], [c.from.lat, c.from.lng]) > 150) return null;
  const r = {...c.route}; return r;
}
// While the driver is heading to / working at this stop, quietly work out the route from this stop to the next one
function prefetchNext(){
  if (!NAV.on || !NAV.list) return;
  const st = navStops(NAV.list), s = curStop(); if (!s || !s.target) return;
  let n = nextUndone(NAV.idx + 1); if (n < 0) n = nextUndone(0); if (n < 0 || n === NAV.idx) return;
  const nx = st[n]; if (!nx || !nx.target) return;
  const c = NAV.cache[nx.num], from = {lat: s.target.lat, lng: s.target.lng};
  if (c && hav([c.from.lat, c.from.lng], [from.lat, from.lng]) < 60 && Date.now() - c.t < 30 * 60000) return;
  if (NAV.prefetching === nx.num) return; NAV.prefetching = nx.num;
  osrm(routePath(from, nx.target), 12000).then(j => { NAV.cache[nx.num] = {from, to: {lat: nx.target.lat, lng: nx.target.lng}, route: buildRoute(j), t: Date.now()}; })
    .catch(() => {}).finally(() => { if (NAV.prefetching === nx.num) NAV.prefetching = null; });
}
async function refreshRoute(s){
  if (NAV.refreshing) return; NAV.refreshing = true;
  const a = {lat: NAV.pos.lat, lng: NAV.pos.lng}, b = s.target, idx = NAV.idx;
  try { const j = await osrm(routePath(a, b)); const r = buildRoute(j);
    NAV.cache[s.num] = {from: a, to: {lat: b.lat, lng: b.lng}, route: r, t: Date.now()};
    if (NAV.on && NAV.idx === idx && !NAV.arrivedAt){ NAV.route = r; NAV.off = 0; drawNav(); update(); }
  } catch(e){}
  NAV.refreshing = false;
}
async function fetchRoute(){
  const s = curStop(); if (!s || !NAV.pos || NAV.fetching) return;
  const hit = cachedRoute(s);
  if (hit){ NAV.route = hit; NAV.spoken = {}; NAV.off = 0; NAV.lastFetch = Date.now(); drawNav(); update(); prefetchNext();
    // worked out more than 5 minutes ago: drive on it now, and quietly get today's traffic for the same trip
    const age = Date.now() - ((NAV.cache[s.num] || {}).t || 0);
    if (age > 5 * 60000 && !MB_OFF) refreshRoute(s);
    return; }
  NAV.fetching = true; NAV.lastFetch = Date.now();
  const a = {lat: NAV.pos.lat, lng: NAV.pos.lng}, b = s.target, idx = NAV.idx;
  try {
    const j = await osrm(routePath(a, b));
    const r = buildRoute(j);
    NAV.cache[s.num] = {from: a, to: {lat: b.lat, lng: b.lng}, route: r, t: Date.now()};
    if (NAV.idx === idx){ NAV.route = r; NAV.spoken = {}; NAV.off = 0; }
  } catch(e){ if (NAV.idx === idx) NAV.route = {error: true}; }
  NAV.fetching = false; drawNav(); update(); prefetchNext();
  if (NAV.idx !== idx && !NAV.route) fetchRoute();   // the driver skipped ahead while this was loading
}
// ---------- Geofence: records arriving at and leaving each stop on the run being driven ----------
const GEO_IN = 50, GEO_OUT = 120, GEO_MAXACC = 75, GEO_COOLDOWN = 3 * 60000;   // "left site" only counts past 120 m
function stopDist(s, here){ let best = Infinity, bp = null; s.places.forEach(p => { if (hasLoc(p)){ const d = hav(here, [p.lat, p.lng]); if (d < best){ best = d; bp = p; } } }); return {d: best, p: bp}; }
const fmtDur = ms => { const m = Math.round(ms / 60000); return m < 1 ? "under 1 min" : m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60) + " min"; };
function geofence(){
  if (!NAV.on || !NAV.list || !NAV.pos) return;
  const G = NAV.geo = NAV.geo || {inside: {}, left: {}}, here = [NAV.pos.lat, NAV.pos.lng], now = Date.now();
  if ((NAV.pos.acc || 999) > GEO_MAXACC) return;   // too fuzzy to count as proof
  navStops(NAV.list).forEach(s => {
    const {d, p} = stopDist(s, here); if (!p) return;
    const ins = G.inside[s.num];
    if (ins && d <= GEO_OUT) G.far && delete G.far[s.num];   // back in range: start the "really left?" count over
    if (!ins && d <= GEO_IN && !(G.left[s.num] && now - G.left[s.num] < GEO_COOLDOWN)){
      G.inside[s.num] = {t: now, p};
      logEvent("arrived", NAV.list, p, s.num, "", {t: now, pos: {...NAV.pos}, dist: Math.round(d)});
      toast(`📍 Arrival at stop ${s.num} recorded`, 2500);
    } else if (ins && d > GEO_OUT){
      G.far = G.far || {}; G.far[s.num] = (G.far[s.num] || 0) + 1;
      if (G.far[s.num] < 2) return;   // one jumpy GPS reading isn't leaving: needs two in a row past 120 m
      delete G.far[s.num]; delete G.inside[s.num]; G.left[s.num] = now;
      logEvent("departed", NAV.list, ins.p, s.num, "", {t: now, pos: {...NAV.pos}, dist: Math.round(d), onsite: fmtDur(now - ins.t)});
    }
  });
}
function geofenceEnd(){
  const G = NAV.geo; if (!G || !NAV.list) return; const now = Date.now();
  // Drive ended: only record "left" if the phone is really more than 120 m from the stop (a driver parked on site hasn't left)
  Object.entries(G.inside).forEach(([num, ins]) => { if (!NAV.pos || !hasLoc(ins.p)) return;
    const d = hav([NAV.pos.lat, NAV.pos.lng], [ins.p.lat, ins.p.lng]); if (d <= GEO_OUT || (NAV.pos.acc || 999) > GEO_MAXACC) return;
    logEvent("departed", NAV.list, ins.p, num, "", {t: now, pos: {...NAV.pos}, dist: Math.round(d), onsite: fmtDur(now - ins.t) + " (drive ended)"}); });
  NAV.geo = null;
}
function onPos(p){
  const c = p.coords; NAV.pos = {lat: c.latitude, lng: c.longitude, acc: c.accuracy, heading: c.heading, speed: c.speed}; NAV.posT = Date.now();
  try { noteNear(NAV.pos); } catch(e){}
  try { geofence(); } catch(e){}
  const ll = [NAV.pos.lat, NAV.pos.lng];
  if (!NAV.me){
    NAV.me = L.marker(ll, {icon: L.divIcon({className: "", iconSize: [26,26], iconAnchor: [13,13], html: '<div class="me"><div class="me-head"></div><div class="me-dot"></div></div>'}), zIndexOffset: 5000, interactive: false}).addTo(NAV.layer);
    NAV.acc = L.circle(ll, {radius: NAV.pos.acc || 20, color: "#1a73e8", weight: 1, opacity: .4, fillOpacity: .08, interactive: false}).addTo(NAV.layer);
    NAV.shown = ll; if (NAV.follow) map.setView(ll, Math.max(map.getZoom(), 17), {animate: false});
  } else glideMe(ll);
  pointMe();
  if (!NAV.route || NAV.route.error && Date.now() - NAV.lastFetch > 15000) fetchRoute(); else update();
}
// ---------- Which way the phone is pointing (the compass), shown by the arrow on the blue dot ----------
// Android: "absolute" orientation (alpha counts anticlockwise from north). iPhone: webkitCompassHeading (needs permission).
// Without a compass, the GPS direction of travel is used while moving.
const COMPASS = {h: null, t: 0, on: false, asked: false, raf: 0, src: ""};
const scrAngle = () => (screen.orientation && typeof screen.orientation.angle === "number") ? screen.orientation.angle : (window.orientation || 0);
// Android gives the phone's tilt too, so work out where the phone really points: the top of the screen when it's lying flat,
// the back (camera side) when it's held up, and a mix in between. alpha = turn from north (anticlockwise), beta = tilt forward, gamma = tilt sideways.
function headingFrom(a, b, g){
  const r = Math.PI / 180, cZ = Math.cos(a * r), sZ = Math.sin(a * r), cX = Math.cos(b * r), sX = Math.sin(b * r), cY = Math.cos(g * r), sY = Math.sin(g * r);
  const o = scrAngle() * r, so = Math.sin(o), co = Math.cos(o);
  // screen's "up" and the phone's back, in east / north terms
  const ux = so * (cZ * cY - sZ * sX * sY) + co * (-sZ * cX), uy = so * (sZ * cY + cZ * sX * sY) + co * (cZ * cX);
  const bx = -(cZ * sY + sZ * sX * cY), by = -(sZ * sY - cZ * sX * cY);
  const x = ux + bx, y = uy + by; if (Math.abs(x) + Math.abs(y) < 1e-3) return null;
  return (Math.atan2(x, y) * 180 / Math.PI + 360) % 360;
}
function compassStart(){
  if (COMPASS.on) return;
  const take = (h, src) => { if (h == null || isNaN(h)) return;
    h %= 360; if (h < 0) h += 360; COMPASS.src = src;
    if (COMPASS.h == null) COMPASS.h = h;
    else { let d = h - COMPASS.h; if (d > 180) d -= 360; if (d < -180) d += 360; COMPASS.h = (COMPASS.h + d * .25 + 360) % 360; }   // smooth out jitter
    COMPASS.t = Date.now();
    if (!COMPASS.raf) COMPASS.raf = requestAnimationFrame(() => { COMPASS.raf = 0; pointMe(); }); };
  const listen = () => { if (COMPASS.on) return; COMPASS.on = true;
    if ("ondeviceorientationabsolute" in window)
      addEventListener("deviceorientationabsolute", e => { if (e.alpha != null) take(headingFrom(e.alpha, e.beta || 0, e.gamma || 0), "android"); });
    addEventListener("deviceorientation", e => {
      if (e.webkitCompassHeading != null) take(e.webkitCompassHeading + scrAngle(), "iphone");   // iPhone: already clockwise from north, tilt handled by iOS
      else if (e.absolute && e.alpha != null && !("ondeviceorientationabsolute" in window)) take(headingFrom(e.alpha, e.beta || 0, e.gamma || 0), "abs"); });
  };
  try {
    if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === "function"){
      if (COMPASS.asked) return; COMPASS.asked = true;
      DeviceOrientationEvent.requestPermission().then(r => { if (r === "granted") listen(); else COMPASS.denied = true; }).catch(() => { COMPASS.asked = false; });
    } else listen();
  } catch(e){}
}
function pointMe(){
  if (!NAV.me) return;
  const el = NAV.me.getElement && NAV.me.getElement(), hd = el && el.querySelector(".me-head"); if (!hd) return;
  if (!uiPref("ptr")){ hd.style.display = "none"; return; }   // turned off in Menu → Direction arrow
  const c = NAV.pos || {}, gps = c.heading != null && !isNaN(c.heading) && (c.speed || 0) > 1.5 ? c.heading : null;
  const h = COMPASS.h != null && Date.now() - COMPASS.t < 5000 ? COMPASS.h : gps;
  if (h == null){ hd.style.display = "none"; return; }
  // the dot stays upright on screen, so turn the arrow with the map when the map has been rotated
  const b = map.getBearing ? map.getBearing() : 0;
  hd.style.display = "block"; hd.style.transform = `rotate(${(h + b + 360) % 360}deg)`;
}
map.on("rotate", () => { if (NAV.on) pointMe(); });
// Slide the blue dot from where it was to the new reading instead of jumping; the map follows gently
function glideMe(to){
  const cur = NAV.me.getLatLng(), from = [cur.lat, cur.lng], d = hav(from, to); NAV.shown = to;
  NAV.acc.setRadius(NAV.pos.acc || 20);
  cancelAnimationFrame(NAV.anim);
  if (d < .5 || d > 300){ NAV.me.setLatLng(to); NAV.acc.setLatLng(to); }       // no real move, or a big jump: just place it
  else { const t0 = performance.now(), dur = 1000;
    // dot and accuracy circle slide together at a steady speed, in step with the map following them, until the next GPS reading
    const step = now => { const k = Math.min(1, (now - t0) / dur), e = k, ll = [from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e];
      NAV.me.setLatLng(ll); NAV.acc.setLatLng(ll); if (k < 1) NAV.anim = requestAnimationFrame(step); };
    NAV.anim = requestAnimationFrame(step); }
  if (NAV.follow && d >= 1.5){
    if (map.getZoom() < 16) map.setView(to, 17, {animate: false});
    else map.panTo(to, {animate: true, duration: 1, easeLinearity: 1, noMoveStart: true});
  }
}
function progress(){
  const rt = NAV.route, p = [NAV.pos.lat, NAV.pos.lng]; let best = {d: Infinity, along: 0};
  for (let i = 1; i < rt.coords.length; i++){ const q = project(p, rt.coords[i-1], rt.coords[i]);
    if (q.d < best.d) best = {d: q.d, along: rt.cum[i-1] + q.t * (rt.cum[i] - rt.cum[i-1])}; }
  return best;
}
function update(){
  if (!NAV.on || !NAV.pos) return;
  const s = curStop(); if (!s) return;
  const here = [NAV.pos.lat, NAV.pos.lng], toStop = hav(here, [s.target.lat, s.target.lng]);
  if (toStop < 40 && !NAV.arrivedAt){ NAV.arrivedAt = Date.now(); say(`Arrived at stop ${s.num}, ${s.target.name}`); }
  if (NAV.arrivedAt){ navArrived(s); return; }
  const rt = NAV.route;
  if (!rt){ navUI("Getting directions…"); return; }
  if (rt.error){ navUI(`Directions unavailable right now. Stop ${s.num} is ${fmtDist(toStop)} away in a straight line.`, false, true); return; }
  const pr = progress();
  // Reroute only when clearly off the route: 60 m+ (more when GPS is shaky), on 3 readings in a row over 4+ seconds, while moving
  const acc = NAV.pos.acc || 30, offBy = Math.max(60, acc * 2);
  if (pr.d > offBy && acc < 50 && (NAV.pos.speed == null || NAV.pos.speed > 1)){
    NAV.off = (NAV.off || 0) + 1; if (NAV.off === 1) NAV.offT = Date.now();
    if (NAV.off >= 3 && Date.now() - NAV.offT > 4000 && Date.now() - NAV.lastFetch > 15000){ NAV.off = 0; say("Rerouting"); NAV.cache[s.num] = null; fetchRoute(); return; }
  } else if (pr.d < offBy * .6) NAV.off = 0;
  let k = 0; for (let i = 0; i < rt.steps.length; i++) if (rt.stepStart[i] <= pr.along + 5) k = i;
  const next = rt.steps[k+1] || rt.steps[k], toMan = (rt.stepStart[k+1] != null ? rt.stepStart[k+1] : rt.distance) - pr.along;
  const remain = Math.max(0, rt.distance - pr.along), eta = rt.duration * (remain / (rt.distance || 1));
  const text = (next.maneuver && next.maneuver.instruction) || instr(next), mod = (next.maneuver || {}).modifier, arrow = next.maneuver && next.maneuver.type === "arrive" ? "🏁" : (ARROWS[mod] || "⬆");
  const vis = (rt.steps[k].voiceInstructions || []).slice().sort((a, b) => a.distanceAlongGeometry - b.distanceAlongGeometry);
  if (vis.length){
    // Mapbox says when to speak each line ("In 400 metres, turn right onto Main Street, then turn left"); speak the latest one that's due
    const sc = rt.scale || 1, due = vis.findIndex(v => toMan <= v.distanceAlongGeometry * sc + 5);
    if (due > -1){ const key = k + ":v" + due;
      if (!NAV.spoken[key]){ for (let j = due; j < vis.length; j++) NAV.spoken[k + ":v" + j] = 1; say(vis[due].announcement); } }
  } else for (const th of [500, 150, 30]){ const key = (k+1) + ":" + th;
    if (toMan <= th && toMan > (th === 30 ? -20 : th * .4) && !NAV.spoken[key]){ NAV.spoken[key] = 1; say(th === 30 ? text : `In ${fmtDist(toMan)}, ${text}`); break; } }
  setTop(`<div class="nav-arrow">${arrow}</div><div class="nav-text"><div class="nav-dist">${fmtDist(toMan)}</div><div class="nav-instr">${esc(text)}</div></div>`);
  const rl = runLeft(eta);
  navBottom(s, `${fmtDist(remain)} · ${fmtTime(eta)}${rl != null ? " · run left ≈ " + fmtTime(rl) : ""}`);
}
// The top banner and bottom card are only rebuilt when something in them really changes, so buttons don't flicker or miss taps
function setTop(html){ if (NAV.topHtml !== html){ NAV.topHtml = html; $("#navTop").innerHTML = html; } }
function navBottom(s, meta, extra=""){
  const st = navStops(NAV.list), doneN = getDone(NAV.list).size;
  const sv = NAV.sv && NAV.sv.get(s.num);
  const key = [NAV.idx, s.num, !!NAV.arrivedAt, doneN, NAV.follow, NAV.voice, extra, !!sv, timerGet(NAV.list, s.num) ? 1 : 0, tollsOk() ? "T" : "", JSON.stringify(s.places.map(q => wdState(NAV.list, s.num, q.name)))].join("|");
  const metaHtml = m => [...String(m || "").split(" · ").filter(Boolean), `Stop ${NAV.idx+1} of ${st.length}`, `${doneN} done`].map(x => `<span>${esc(x)}</span>`).join("");
  if (NAV.botKey === key && $("#nvMeta")){ const m = metaHtml(meta); if (NAV.metaHtml !== m){ NAV.metaHtml = m; $("#nvMeta").innerHTML = m; metaWrap(); } return; }
  NAV.metaHtml = metaHtml(meta);
  NAV.botKey = key;
  $("#navBot").innerHTML = `<div class="nav-stop"><span class="num" style="background:${NAV.list.color}">${s.num}</span>
      <div style="min-width:0;flex:1"><b>${esc(s.target.name)}</b><small class="nvmeta" id="nvMeta">${NAV.metaHtml}</small>
      ${isDispLike() ? scopeHtml(s.places[0], "nav-note") : ""}${sbHtml(s.places[0])}${s.places.map(q => wdHtml(NAV.list, s.num, q)).join("")}</div></div>
    ${extra}
    ${NAV.arrivedAt ? "" : workRows(s)}
    <div class="nav-btns">
      <button class="btn" id="nvPrev" title="Previous stop" aria-label="Previous stop">◀</button>
      <button class="btn" id="nvSkip" title="Next stop" aria-label="Next stop">▶</button>
      <button class="btn${tollsOk() ? " on" : ""}" id="nvToll" title="Use toll roads" aria-pressed="${tollsOk()}">${tollsOk() ? "✓ " : ""}Tolls</button>
      <button class="btn" id="nvCenter" title="Recenter (and turn on the compass)">◎</button>
      <button class="btn" id="nvVoice">${NAV.voice ? "🔊" : "🔇"}</button>
      <button class="btn danger" id="nvEnd">End</button>
    </div>`;
  $("#nvPrev").onclick = () => goStop(-1); $("#nvSkip").onclick = () => goStop(1);
  $("#nvToll").onclick = () => { lsSet("routemaps:tolls", !tollsOk()); NAV.cache = {}; NAV.route = null; NAV.botKey = null; drawNav();
    toast(tollsOk() ? "Tolls on: routes can use toll roads" : "Tolls off: avoiding toll roads"); navUI("Getting directions…"); fetchRoute(); };
  $("#nvCenter").onclick = () => { if (uiPref("ptr")) compassStart(); NAV.follow = true; NAV.pos && map.setView([NAV.pos.lat, NAV.pos.lng], 17); update(); };
  $("#nvVoice").onclick = () => { NAV.voice = !NAV.voice; lsSet("routemaps:voice", NAV.voice); if (!NAV.voice) try{speechSynthesis.cancel();}catch(e){} else { unlockSpeech(); say("Voice on"); } update(); };
  $("#nvEnd").onclick = stopNav;
  metaWrap();
  const smb = $("#navBot [data-sm]"); // site map chip handled by global listener
  wireDone(s);
}
// When the stop info wraps, the new line starts with the next item, never with a " · "
function metaWrap(){
  const el = $("#nvMeta"); if (!el) return;
  el.querySelectorAll(".brk").forEach(b => b.remove());
  const sp = [...el.querySelectorAll("span")];
  for (let i = 1; i < sp.length; i++) if (sp[i].offsetTop > sp[i-1].offsetTop + 2) el.insertBefore(Object.assign(document.createElement("i"), {className: "brk"}), sp[i]);
}
addEventListener("resize", () => metaWrap());
function workRows(s){
  return `<div class="row" style="gap:8px;margin:8px 0">${timerBtnHtml(NAV.list, s.num, `class="btn tbtn" id="nvTimer" style="flex:1;justify-content:center;min-height:46px"`)}${logUrl() ? `<button class="btn" id="nvPhoto">📷 Photo</button>` : ""}${logUrl() && window.__SECTION === "disposal" && s.target ? wlBtnHtml(NAV.list, s.num, `type="button" class="btn wlbtn" id="nvWL" data-wl="${s.target.id}"`) : ""}</div>`;
}
// Start service → (timer runs) → Stop opens Record Progress; saving moves Drive on to the next stop
function wireDone(s){
  const nt = $("#nvTimer"); if (nt) nt.onclick = () => {
    if (!noSvcTimer() && !timerGet(NAV.list, s.num)){ timerStart(NAV.list, s.num); nt.outerHTML = timerBtnHtml(NAV.list, s.num, `class="btn tbtn" id="nvTimer" style="flex:1;justify-content:center;min-height:46px"`); wireDone(s); toast("⏱ Service started"); return; }
    doneForm(NAV.list, s.places, s.num, det => { const d = getDone(NAV.list); d.add(s.num); setDone(NAV.list, d); stampDone(NAV.list, s.num); renderSide(); logEvent("done", NAV.list, s.target, s.num, "", det);
      const n = nextUndone(NAV.idx + 1) >= 0 ? nextUndone(NAV.idx + 1) : nextUndone(0);
      if (n < 0){ say("Route complete"); toast("Route complete. Every stop is done."); stopNav(); return; }
      NAV.idx = n; NAV.arrivedAt = null; NAV.route = null; drawNav(); fetchRoute(); });
  };
  const np = $("#nvPhoto"); if (np) np.onclick = () => takePhoto(NAV.list, s.target, s.num);
}
function navArrived(s){
  setTop(`<div class="nav-arrow">🏁</div><div class="nav-text"><div class="nav-dist">Arrived</div><div class="nav-instr">Stop ${s.num} · ${esc(s.target.name)}</div></div>`);
  const k0 = NAV.botKey;
  navBottom(s, "You're here", (smChip(s.places[0]) ? `<div style="margin:8px 0 0">${smChip(s.places[0])}</div>` : "") + workRows(s));
  if (NAV.botKey !== k0) wireDone(s);
  prefetchNext();
}
function goStop(d){
  const st = navStops(NAV.list); let i = NAV.idx;
  do { i += d; } while (i >= 0 && i < st.length && !st[i].target);
  if (i < 0 || i >= st.length) return toast(d > 0 ? "That's the last stop" : "That's the first stop");
  NAV.idx = i; NAV.arrivedAt = null; NAV.route = null; drawNav(); navUI("Getting directions…"); fetchRoute();
}
function navUI(msg, err, gbtn){
  const s = curStop();
  setTop(`<div class="nav-arrow">${err ? "⚠" : "🧭"}</div><div class="nav-text"><div class="nav-instr">${esc(msg)}</div></div>`);
  if (s && s.target){
    navBottom(s, "", gbtn ? `<button class="btn primary" id="nvGo" style="width:100%;margin:8px 0">🗺️ Navigate to this stop in Google Maps</button>` : "");
    const g = $("#nvGo"); if (g) g.onclick = () => window.open(`https://www.google.com/maps/dir/?api=1&destination=${s.target.lat},${s.target.lng}&travelmode=driving&dir_action=navigate`, "_blank", "noopener");
  }
}
function drawNav(){
  NAV.layer.eachLayer(x => { if (x !== NAV.me && x !== NAV.acc) NAV.layer.removeLayer(x); });
  const s = curStop(); if (!s) return;
  L.circleMarker([s.target.lat, s.target.lng], {radius: 18, color: "#ea4335", weight: 3, fillOpacity: .1, interactive: false}).addTo(NAV.layer);
  if (NAV.route && NAV.route.coords){
    L.polyline(NAV.route.coords, {color: "#ffffff", weight: 5, opacity: .7, interactive: false}).addTo(NAV.layer);
    const cg = NAV.route.cong, C = {moderate: "#f9ab00", heavy: "#e8710a", severe: "#d93025"};
    if (cg && cg.length === NAV.route.coords.length - 1){
      // Mapbox traffic: blue = clear, yellow = slow, orange = heavy, red = stopped
      let i = 0; while (i < cg.length){ const col = C[cg[i]] || "#1a73e8"; let j = i; while (j + 1 < cg.length && (C[cg[j+1]] || "#1a73e8") === col) j++;
        L.polyline(NAV.route.coords.slice(i, j + 2), {color: col, weight: col === "#1a73e8" ? 3 : 4, opacity: .9, interactive: false}).addTo(NAV.layer); i = j + 1; }
    } else L.polyline(NAV.route.coords, {color: "#1a73e8", weight: 3, opacity: .85, interactive: false}).addTo(NAV.layer);
  }
}
map.on("dragstart", () => { if (NAV.on && NAV.follow){ NAV.follow = false; update(); } });
document.addEventListener("visibilitychange", async () => { if (NAV.on && document.visibilityState === "visible" && "wakeLock" in navigator){ try { NAV.lock = await navigator.wakeLock.request("screen"); } catch(e){} } });


// ---------- misc ----------
let toastT;
function toast(msg, ms=2200){ const t = $("#toast");
  // an open window (dialog) sits above the page, so the message goes inside it, or it would be hidden behind it
  const dl = [...document.querySelectorAll("dialog[open]")].pop() || null, home = dl || document.body; if (t.parentNode !== home) home.appendChild(t);
  t.textContent = msg; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), ms); }


// 📞 Call List (☰, under Bulletin; admins only): the office's own notes on calls. Each entry: Property (title), Customer (optional),
// Description, and who wrote it. Firestore "calls": {u, by, prop, cust, desc, t}; only admins can read or write it.
const CALLS = window.__CALLS = {docs: {}, un: null, off: 0, open: null};
function callsListen(){ if (CALLS.un || !FB.db || !isAdminNow()) return;
  CALLS.un = FB.db.collection("calls").orderBy("t", "desc").limit(500).onSnapshot(sn => { sn.docChanges().forEach(c => { if (c.type === "removed") delete CALLS.docs[c.doc.id]; else CALLS.docs[c.doc.id] = Object.assign({id: c.doc.id}, c.doc.data()); }); CALLS.off = 0; callsDraw(); },
    e => { console.warn("[firebase calls]", e && e.code); CALLS.un = null; if (e && e.code === "permission-denied"){ CALLS.off = Date.now(); callsDraw(); } }); }
setInterval(() => { if (!$("#callMark")) return; if (!FB.db) fbStart(); if (!CALLS.off || Date.now() - CALLS.off > 60e3) callsListen(); }, 2000);
function callsDraw(force){
  const box = $("#callList"); if (!box) return;
  if (!force && CALLS.open && box.querySelector(`[data-callasg="${CALLS.open}"]`)) return;   // an Assign to Drivers panel is open: leave it as it is
  const q = (($("#callQ") || {}).value || "").trim().toLowerCase();
  const L = Object.values(CALLS.docs).filter(x => x && x.t && (!q || ((x.prop || "") + " " + (x.cust || "") + " " + (x.desc || "") + " " + (x.by || "")).toLowerCase().includes(q))).sort((a, b) => b.t - a.t);
  const fmtD = t => { const x = new Date(t), td = new Date(), y = new Date(); y.setDate(y.getDate() - 1);
    return x.toDateString() === td.toDateString() ? "Today" : x.toDateString() === y.toDateString() ? "Yesterday" : x.toLocaleDateString("en-US", {weekday: "short", month: "short", day: "numeric", year: x.getFullYear() === td.getFullYear() ? undefined : "numeric"}); };
  const fmtT = t => new Date(t).toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit"});
  box.innerHTML = L.map(x => `<div class="bul-card office">
      <div class="bul-top"><b class="pf-skip">📍 ${esc(x.prop || "")}</b><span class="bul-time">${esc(fmtD(x.t))} ${esc(fmtT(x.t))}</span><button type="button" class="bul-del" data-calldel="${esc(x.id)}" title="Delete this entry" aria-label="Delete this entry">🗑</button></div>
      <div style="display:flex;justify-content:flex-end;margin-top:4px"><button type="button" class="btn" data-callasgbtn="${esc(x.id)}" style="font-size:13.5px;padding:5px 10px;min-height:0">👥 Assign to Drivers ${CALLS.open === x.id ? "▴" : "▾"}</button></div>
      ${x.cust ? `<div class="bul-to">Customer: ${esc(x.cust)}</div>` : ""}
      <div class="bul-msg">${esc(x.desc || "")}</div>
      <div class="eq-meta">Added by ${esc(x.by || "Office")}</div>
      ${CALLS.open === x.id ? `<div class="call-asg" data-callasg="${esc(x.id)}" style="margin-top:10px;border-top:1px solid var(--line);padding-top:10px"></div>` : ""}</div>`).join("")
    || `<p style="color:#6b7385;text-align:center;margin:20px 0">${CALLS.off ? "Follow-Up isn't switched on yet (Firebase rule)." : !FB.db ? "Connecting…" : q ? "Nothing matches." : "No calls yet."}</p>`;
  box.querySelectorAll("[data-callasgbtn]").forEach(b => b.onclick = () => { CALLS.open = CALLS.open === b.dataset.callasgbtn ? null : b.dataset.callasgbtn; callsDraw(true);
    if (CALLS.open) callAssign(CALLS.open); });
  box.querySelectorAll("[data-calldel]").forEach(b => b.onclick = async () => { const x = CALLS.docs[b.dataset.calldel]; if (!x) return;
    if (!confirm(`Delete the call for "${x.prop}"? This can't be undone.`)) return;
    try { await FB.db.collection("calls").doc(x.id).delete(); delete CALLS.docs[x.id]; callsDraw(); toast("🗑 Deleted", 2500); }
    catch(e){ toast("Couldn't delete it. Check your signal.", 3500); } });
}
// 👥 Assign to Drivers (on a Call List entry): who can see that one property (only that stop, not the whole run). Tick / untick drivers, then choose how to tell
// them (SMS, phone notification, Bulletin, any mix, or none). Saved the same way as the Drivers page.
async function callAssign(id){
  const x = CALLS.docs[id], pane = () => $(`[data-callasg="${id}"]`); if (!x || !pane()) return;
  const low = v => String(v || "").trim().toLowerCase(), want = low(x.prop);
  const runs = snowLists().filter(l => (l.places || []).some(p => low(p.name) === want || (p.address && low(p.address).startsWith(want))));
  if (!runs.length){ pane().innerHTML = `<p style="margin:0;color:#6b7385;font-size:14px">“${esc(x.prop)}” isn't on any run. Pick the property from the list when adding a call to assign it.</p>`; return; }
  pane().innerHTML = `<p style="margin:0;color:#6b7385;font-size:14px">Loading drivers…</p>`;
  const j = await adminApi("drivers.list", {section: "snow"}); if (!pane()) return;
  if (!j || !j.ok){ pane().innerHTML = `<p style="margin:0;color:#c5221f;font-size:14px">Couldn't load the drivers: ${esc(apiErr(j))}</p>`; return; }
  const drivers = (j.drivers || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
  let rid = runs[0].id;
  const numOf = id => { const l = runs.find(q => q.id === id); let n = null; (l.places || []).some((p, i) => { if (low(p.name) === want || (p.address && low(p.address).startsWith(want))){ n = stopNum(p, i); return true; } }); return n; };
  const allNums = id => runStops(runs.find(q => q.id === id)).map(q => q.num);
  const whole = d => (d.runs || []).includes(rid) && !(d.stops || {})[rid];
  const draw = () => {
    const num = numOf(rid), has = d => (d.runs || []).includes(rid) && (whole(d) || ((d.stops || {})[rid] || []).map(String).includes(String(num)));
    pane().innerHTML = `${runs.length > 1 ? `<label style="display:block;font-weight:700;font-size:13.5px;margin:0 0 4px">Run</label>
        <select id="caRun" style="width:100%;box-sizing:border-box;font-size:15px;padding:8px 10px;border:1px solid var(--line);border-radius:10px;margin-bottom:8px">${runs.map(l => `<option value="${esc(l.id)}"${l.id === rid ? " selected" : ""}>${esc(l.name)}</option>`).join("")}</select>`
        : `<div style="font-size:13.5px;margin-bottom:6px">Run: <b>${esc(runs[0].name)}</b> · stop #${esc(String(numOf(rid)))}</div>`}
      <div style="font-weight:700;font-size:13.5px;margin:2px 0 4px">Who can see this property</div>
      <div style="font-size:12.5px;color:#6b7385;margin:0 0 6px">Ticking someone gives them only this property, not the rest of the run.</div>
      <div style="display:flex;flex-direction:column;gap:4px;max-height:240px;overflow:auto">${drivers.map(d => `<label style="display:flex;align-items:center;gap:10px;padding:7px 8px;border:1px solid var(--line);border-radius:10px;cursor:pointer;font-size:15px">
        <input type="checkbox" data-cad="${esc(d.id)}"${has(d) ? " checked" : ""} style="width:19px;height:19px;margin:0"> <span style="flex:1">${esc(d.name)}</span>${has(d) ? `<small style="color:#137333">${whole(d) ? "has the whole run" : "has this property"}</small>` : ""}</label>`).join("") || "<p>No drivers yet.</p>"}</div>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px"><button type="button" class="btn" id="caCancel">Cancel</button><button type="button" class="btn primary" id="caSave">Save</button></div>
      <p id="caMsg" style="min-height:18px;margin:6px 0 0;font-size:13.5px;color:#6b7385"></p>`;
    if ($("#caRun")) $("#caRun").onchange = () => { rid = $("#caRun").value; draw(); };
    $("#caCancel").onclick = () => { CALLS.open = null; callsDraw(true); };
    $("#caSave").onclick = () => {
      const pick = new Set([...pane().querySelectorAll("[data-cad]")].filter(c => c.checked).map(c => c.dataset.cad));
      const added = drivers.filter(d => pick.has(String(d.id)) && !has(d)), removed = drivers.filter(d => !pick.has(String(d.id)) && has(d));
      if (!added.length && !removed.length){ $("#caMsg").textContent = "Nothing changed."; return; }
      ask(added, removed);
    };
  };
  // step 2: tell them? SMS / Notifications / Bulletin, any mix
  const ask = (added, removed) => {
    const rn = (runs.find(l => l.id === rid) || {}).name || "the run", num = numOf(rid);
    pane().innerHTML = `<div style="font-weight:700;font-size:14.5px">Let the drivers know?</div>
      <div style="font-size:13.5px;color:#3c4352;margin:4px 0 8px">${added.length ? `Adding: <b>${esc(added.map(d => d.name).join(", "))}</b>` : ""}${added.length && removed.length ? "<br>" : ""}${removed.length ? `Removing: <b>${esc(removed.map(d => d.name).join(", "))}</b>` : ""}</div>
      ${[["sms", "💬 SMS text"], ["push", "🔔 Phone notification"], ["bul", "📣 Bulletin"]].map(([k, l]) => `<label style="display:flex;align-items:center;gap:10px;padding:7px 8px;border:1px solid var(--line);border-radius:10px;margin-bottom:4px;cursor:pointer;font-size:15px"><input type="checkbox" data-cnt="${k}" style="width:19px;height:19px;margin:0"> ${l}</label>`).join("")}
      <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:8px"><button type="button" class="btn" id="caBack">Back</button><button type="button" class="btn" id="caQuiet">Save, don't notify</button><button type="button" class="btn primary" id="caGo">Save &amp; notify</button></div>
      <p id="caMsg" style="min-height:18px;margin:6px 0 0;font-size:13.5px;color:#6b7385"></p>`;
    $("#caBack").onclick = draw;
    const go = async how => {
      if (how && !how.length){ $("#caMsg").textContent = "Tick at least one way to tell them, or tap Save, don't notify."; return; }
      $("#caGo").disabled = $("#caQuiet").disabled = true; $("#caMsg").textContent = "Saving…";
      const ak = await getAdminKeys(); if (!ak){ openCalls(); return; }
      if (num == null){ $("#caMsg").textContent = "Couldn't find that stop on the run."; return; }
      if (!ak.keys[rid]){ if (pane()) $("#caMsg").textContent = `Publish first: ${rn} isn't on the site yet.`; return; }
      let bad = [];
      for (const d of added.concat(removed)){
        // only this one stop: add it to (or take it off) the stops they already have on this run
        const on = added.includes(d), st = {...(d.stops || {})}, hadRun = (d.runs || []).includes(rid);
        let mine = hadRun ? (st[rid] ? st[rid].map(String) : allNums(rid).map(String)) : [];
        mine = on ? [...new Set([...mine, String(num)])] : mine.filter(n => n !== String(num));
        const all = allNums(rid).map(String);
        let r2 = (d.runs || []).filter(v => v !== rid);
        if (mine.length){ r2.push(rid); if (mine.length >= all.length && all.every(n => mine.includes(n))) delete st[rid]; else st[rid] = all.filter(n => mine.includes(n)); }
        else delete st[rid];
        const r = await adminApi("drivers.save", {section: "snow", driver: {...d, runs: r2, stops: st, runNames: accessPlain(r2, st), keys: await accessKeys(ak, r2, st)}});
        if (r && r.ok){ d.runs = r2; d.stops = st; } else bad.push(d.name);
      }
      const ok = d => !bad.includes(d.name), A = added.filter(ok), R = removed.filter(ok);
      const msgFor = on => on ? `You now have ${x.prop} (stop #${num} on ${rn}) for a call${x.cust ? " from Customer: " + x.cust : ""}.\n\nDescription: ${x.desc}` : `${x.prop} (stop #${num} on ${rn}) has been taken off your list.`;
      let sent = [];
      if (how && how.length){
        for (const [grp, on] of [[A, true], [R, false]]) if (grp.length){
          const body = msgFor(on), title = on ? "📞 New call: " + x.prop : "Run change";
          if (how.includes("sms")){ const ph = grp.map(d => d.phone).filter(Boolean);
            if (ph.length) try { const r = await adminApi("sms.send", {to: ph, text: body, app: smsLine()}); if (r && r.ok) sent.push("SMS"); } catch(e){} }
          if (how.includes("push")) try { const r = await adminApi("push.send", {to: grp.map(d => "p_d" + d.id), title: ("From " + String(pfMyName() || "the office") + " · " + title).slice(0, 80), body}); if (r && r.ok) sent.push("notification"); } catch(e){}
          if (how.includes("bul")){ const okb = await bulPost({k: "a", to: [...new Set(grp.map(d => pfKey(d.name)))], tn: grp.map(d => d.name).join(", ").slice(0, 380), title: title.slice(0, 80), msg: body.slice(0, 1000), sec: "snow"}); if (okb) sent.push("bulletin"); }
        }
      }
      toast((bad.length ? "Saved, except " + bad.join(", ") + ". " : "✓ Saved. ") + (sent.length ? "Sent by " + [...new Set(sent)].join(", ") + "." : how && how.length ? "Couldn't send the message." : "Nobody was notified."), 5000);
      if (!$("#callMark")) return openCalls();
      if (pane()) { draw(); }
    };
    $("#caQuiet").onclick = () => go(null);
    $("#caGo").onclick = () => go([...pane().querySelectorAll("[data-cnt]")].filter(c => c.checked).map(c => c.dataset.cnt));
  };
  draw();
}
function callPropList(){
  if (CALLS.props) return CALLS.props;
  const seen = {}, out = [];
  try { const lists = (window.EMBEDDED_MAP && window.EMBEDDED_MAP.lists) || [];
    lists.forEach(l => (l.places || []).forEach(p => { const n = String(p.name || "").trim(); if (!n || seen[n.toLowerCase()]) return; seen[n.toLowerCase()] = 1;
      out.push({n, a: String(p.address || "").split(",").slice(0, 2).join(","), k: (n + " " + (p.address || "")).toLowerCase()}); })); } catch(e){}
  return (CALLS.props = out.sort((a, b) => a.n.localeCompare(b.n)));
}
function callSugWire(inp, box){
  const hide = () => { box.style.display = "none"; box.innerHTML = ""; };
  const show = () => { const q = inp.value.trim().toLowerCase(); if (q.length < 2) return hide();
    const words = q.split(/\s+/), hits = callPropList().filter(x => words.every(w => x.k.includes(w)));
    if (!hits.length || (hits.length === 1 && hits[0].n.toLowerCase() === q)) return hide();
    box.innerHTML = hits.slice(0, 5).map((x, i) => `<button type="button" data-sug="${i}" style="display:block;width:100%;text-align:left;border:0;border-top:${i ? "1px solid #eef0f4" : "0"};background:#fff;padding:9px 12px;font:600 15px system-ui;color:#14306E;cursor:pointer">${esc(x.n)}${x.a && x.a.toLowerCase() !== x.n.toLowerCase() ? `<small style="display:block;font-weight:400;color:#6b7385;font-size:12.5px">${esc(x.a)}</small>` : ""}</button>`).join("");
    box.style.display = "block";
    box.querySelectorAll("[data-sug]").forEach(b => b.onpointerdown = e => { e.preventDefault(); inp.value = hits[+b.dataset.sug].n; hide(); const nx = $("#callCust"); if (nx) nx.focus(); }); };
  inp.oninput = show; inp.onblur = () => setTimeout(hide, 150);
  inp.onkeydown = e => { if (e.key === "Escape") hide(); };
}
function openCalls(){
  if (!isAdminNow()) return;
  const d = $("#dlg"); PG.armed = Date.now(); CALLS.open = null;
  $("#dlgBody").innerHTML = `<h3 id="callMark">📞 Follow-Up</h3>
    <div class="svc-card">
      <label for="callProp">Property</label><div style="position:relative"><input id="callProp" maxlength="120" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="🔍 Search a property or type an address">
      <div id="callSug" style="display:none;position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:5;background:#fff;border:1px solid var(--line);border-radius:12px;box-shadow:0 6px 18px rgba(16,40,89,.15);overflow:hidden"></div></div>
      <label for="callCust">Customer <span style="font-weight:400;color:#6b7385">(optional)</span></label><input id="callCust" maxlength="120" autocomplete="off" placeholder="Who called">
      <label for="callDesc">Description</label><textarea id="callDesc" maxlength="2000" placeholder="What the call was about" style="min-height:76px"></textarea>
      <button type="button" class="btn primary svc-go" id="callGo">＋ Add to Follow-Up</button>
      <p id="callMsg" style="min-height:18px;margin:8px 0 0;color:#6b7385;font-size:14px"></p>
    </div>
    <input id="callQ" type="search" placeholder="🔍 Search property, customer, description or name" style="width:100%;box-sizing:border-box;font-size:16px;padding:10px 12px;border:1px solid var(--line);border-radius:12px;margin:14px 0 6px">
    <div id="callList"></div>
    <footer><button class="btn" id="callClose">Close</button></footer>`;
  if (!d.open) d.showModal(); $("#callClose").onclick = () => d.close();
  $("#callQ").oninput = callsDraw;
  const pr = $("#callProp"), cu = $("#callCust"), ds = $("#callDesc"), go = $("#callGo");
  callSugWire(pr, $("#callSug"));
  go.onclick = async () => { if (viewOnlyStop()) return;
    if (!pr.value.trim() || !ds.value.trim()){ $("#callMsg").textContent = !pr.value.trim() ? "Add the property first." : "Add a description first."; (!pr.value.trim() ? pr : ds).focus(); return; }
    if (!FB.db) try { fbStart(); } catch(e){}
    const u = window.firebase && window.firebase.auth && window.firebase.auth().currentUser;
    if (!FB.db || !u){ $("#callMsg").textContent = "Still connecting… try again in a few seconds."; return; }
    go.disabled = true; $("#callMsg").textContent = "Saving…";
    const doc = {u: u.uid, by: String(pfMyName() || "Office").slice(0, 80), prop: pr.value.trim().slice(0, 120), desc: ds.value.trim().slice(0, 2000), t: Date.now()};
    if (cu.value.trim()) doc.cust = cu.value.trim().slice(0, 120);
    try { const ref = await FB.db.collection("calls").add(doc); CALLS.docs[ref.id] = Object.assign({id: ref.id}, doc);
      pr.value = ""; cu.value = ""; ds.value = ""; $("#callMsg").textContent = ""; toast("📞 Added to Follow-Up", 2500); callsDraw(); }
    catch(e){ $("#callMsg").textContent = e && e.code === "permission-denied" ? "Follow-Up isn't switched on yet (Firebase rule)." : "Couldn't save. Check your signal and try again."; }
    go.disabled = false;
  };
  if (!FB.db) fbStart(); else callsListen();
  callsDraw();
}
window.__openCalls = openCalls; window.__callsDraw = f => callsDraw(f);

// 🔧 Equipment (☰ menu, every section, crew and admins): notes on vehicles / equipment that need servicing or maintenance.
// Firestore "eq": {u, by, name: unit, desc: notes, t, sec, pri}. Crew see the notes they wrote; admins see everyone's, every section,
// and mark them done (which removes them). Needs a Firestore rule for "eq" (same as the one for "svc").
const EQ = {docs: {}, un: [], off: 0, adm: null};
const EQ_SECS = [["snow", "❄️ Snow"], ["disposal", "🚛 Disposal"], ["commercial", "🗑️ Commercial"], ["services", "🧰 Services"]];
const EQ_PRI = [["low", "🟢 When there's time"], ["soon", "🟠 Needs service soon"], ["urgent", "🔴 Urgent · don't use"]];
const eqSecName = s => (EQ_SECS.find(x => x[0] === s) || [0, ""])[1];
const eqPriName = p => (EQ_PRI.find(x => x[0] === p) || [0, ""])[1];
const eqSecNow = () => EQ_SECS.some(x => x[0] === window.__SECTION) ? window.__SECTION : "snow";
const eqReady = () => !!(FB.db && (FB.on || FB.lite) && window.firebase && window.firebase.auth && window.firebase.auth().currentUser);
// The "eq" rule accepts only u, by, name, desc, t, so section and urgency ride at the start of desc as "[[sec:pri]] ".
function eqParse(x){ const m = /^\[\[(\w+):(\w+)\]\] ?/.exec(x.desc || ""); if (m){ x.sec = x.sec || m[1]; x.pri = x.pri || m[2]; x.desc = x.desc.slice(m[0].length); } return x; }
function eqStop(){ EQ.un.forEach(f => { try { f(); } catch(e){} }); EQ.un = []; }
function eqListen(){ if (EQ.un.length || !eqReady()) return;
  const col = FB.db.collection("eq"), u = window.firebase.auth().currentUser, adm = eqAll();
  const take = sn => { sn.docChanges().forEach(c => { if (c.type === "removed") delete EQ.docs[c.doc.id]; else EQ.docs[c.doc.id] = eqParse(Object.assign({id: c.doc.id}, c.doc.data())); }); EQ.off = 0; eqDraw(); };
  const err = e => { console.warn("[firebase eq]", e && e.code); eqStop(); if (e && e.code === "permission-denied"){ EQ.off = Date.now(); eqDraw(); } };
  EQ.un.push(adm ? col.where("t", ">=", Date.now() - 365 * 864e5).onSnapshot(take, err) : col.where("u", "==", u.uid).onSnapshot(take, err));
  EQ.adm = adm;
}
setInterval(() => { if (EQ.adm !== null && EQ.adm !== eqAll()){ eqStop(); EQ.adm = null; EQ.docs = {}; EQ.off = 0; if ($("#eqMark") && !$("#eqDesc").value.trim()) openEquipment(); }   // became (or stopped being) a mechanic
  if (!$("#eqMark")) return;
  if (!FB.db) fbStart();
  if (eqReady() && (!EQ.off || Date.now() - EQ.off > 60e3)) eqListen(); }, 2000);
function eqDraw(){
  try { dashEqPaint(); } catch(e){}
  const box = $("#eqList"); if (!box) return;
  const adm = eqAll(), q = (($("#eqQ") || {}).value || "").trim().toLowerCase(), f = EQ.filt || "all";
  const all = Object.values(EQ.docs).filter(x => x && x.t);
  const L = all.filter(x => (f === "all" || (x.sec || "snow") === f) && (!q || ((x.name || "") + " " + (x.desc || "") + " " + (x.by || "")).toLowerCase().includes(q)))
    .sort((a, b) => ((b.pri === "urgent") - (a.pri === "urgent")) || b.t - a.t);
  const chips = $("#eqChips");
  if (chips) chips.querySelectorAll("[data-eqf]").forEach(b => { const k = b.dataset.eqf, n = all.filter(x => k === "all" || (x.sec || "snow") === k).length;
    b.classList.toggle("on", k === f); b.querySelector("b").textContent = n ? n : ""; });
  const fmtD = t => { const x = new Date(t), td = new Date(), y = new Date(); y.setDate(y.getDate() - 1);
    return x.toDateString() === td.toDateString() ? "Today" : x.toDateString() === y.toDateString() ? "Yesterday" : x.toLocaleDateString("en-US", {weekday: "short", month: "short", day: "numeric", year: x.getFullYear() === td.getFullYear() ? undefined : "numeric"}); };
  const fmtT = t => new Date(t).toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit"});
  box.innerHTML = L.map(x => `<div class="bul-card eq-card eq-${esc(x.pri || "soon")}">
      <div class="bul-top"><b class="pf-skip">🔧 ${esc(x.name || "")}</b>${x.pri ? `<span class="eq-pri">${esc(eqPriName(x.pri))}</span>` : ""}</div>
      <div class="bul-msg">${esc(x.desc || "")}</div>
      <div class="eq-meta">${esc(eqSecName(x.sec || "snow"))} · ${esc(x.by || "Crew")} · ${esc(fmtD(x.t))} ${esc(fmtT(x.t))}</div>
      ${adm ? `<div style="text-align:right;margin-top:8px"><button type="button" class="btn" data-eqdone="${esc(x.id)}" style="font-size:14px;padding:6px 12px;color:#188038;border-color:#188038">✓ Serviced · remove</button></div>` : ""}</div>`).join("")
    || `<p style="color:#6b7385;text-align:center;margin:20px 0">${EQ.off ? "Equipment notes aren't switched on yet. Ask the office." : !eqReady() ? "Connecting…" : q || f !== "all" ? "Nothing here." : adm ? "No equipment needs servicing. 👍" : "Notes you send show here until the office marks them serviced."}</p>`;
  box.querySelectorAll("[data-eqdone]").forEach(b => b.onclick = async () => { const x = EQ.docs[b.dataset.eqdone]; if (x) eqDone(x); });
}
function openEquipment(){
  const d = $("#dlg"), office = isAdminNow(), adm = eqAll(), sec = eqSecNow(), dv = lsGet("routemaps:driver") || {};
  const units = [...new Set(Object.values(EQ.docs).map(x => x.name).filter(Boolean))].slice(0, 50);
  EQ.filt = "all"; FB.want = true;
  $("#dlgBody").innerHTML = `<h3 id="eqMark">🔧 Equipment</h3>
    <div class="svc-card eq-form">
      <label for="eqUnit">Vehicle / equipment</label>
      <input id="eqUnit" maxlength="80" autocomplete="off" list="eqUnits" placeholder="e.g. Truck 12, Plow 3, Salter, Skid steer" value="${esc(office ? "" : dv.truck ? "Truck " + String(dv.truck).replace(/^truck\s*/i, "") : "")}">
      <datalist id="eqUnits">${units.map(u => `<option value="${esc(u)}">`).join("")}</datalist>
      <label for="eqSec">Section</label>
      <select id="eqSec">${EQ_SECS.map(([k, n]) => `<option value="${k}"${k === sec ? " selected" : ""}>${n}</option>`).join("")}</select>
      <label>How soon?</label>
      <div class="eq-pris">${EQ_PRI.map(([k, n], i) => `<label class="eq-p"><input type="radio" name="eqPri" value="${k}"${i === 1 ? " checked" : ""}> ${n}</label>`).join("")}</div>
      <label for="eqDesc">What needs servicing?</label>
      <textarea id="eqDesc" maxlength="2000" placeholder="e.g. Brakes grinding, oil change due, hydraulic leak on the plow"></textarea>
      <button type="button" class="btn primary svc-go" id="eqGo" disabled>＋ Add note</button>
      <p id="eqMsg" style="min-height:18px;margin:8px 0 0;color:#6b7385;font-size:14px"></p>
    </div>
    <h4 style="margin:16px 2px 6px">${adm ? "📋 Needs servicing" : "📋 Your notes"}</h4>
    ${adm ? `<div id="eqChips" class="eq-chips">${[["all", "All"], ...EQ_SECS].map(([k, n]) => `<button type="button" data-eqf="${k}">${n} <b></b></button>`).join("")}</div>
      <input id="eqQ" type="search" placeholder="🔍 Search vehicle, note or name" style="width:100%;box-sizing:border-box;font-size:16px;padding:10px 12px;border:1px solid var(--line);border-radius:12px;margin:6px 0">` : ""}
    <div id="eqList"></div>
    ${office ? `<button type="button" class="btn svc-go" id="eqMech">👷 Choose mechanics</button>` : ""}
    <footer><button class="btn" id="eqClose">Close</button></footer>`;
  if (adm && !office) $("#eqList").after($("#dlgBody .eq-form"));   // mechanics: the list first
  if (office) $("#eqMech").onclick = openMechanics;
  if (!d.open) d.showModal(); $("#eqClose").onclick = () => d.close();
  const un = $("#eqUnit"), ds = $("#eqDesc"), go = $("#eqGo");
  const upd = () => { go.disabled = !un.value.trim() || !ds.value.trim(); };
  un.oninput = upd; ds.oninput = upd; upd();
  if ($("#eqQ")) $("#eqQ").oninput = eqDraw;
  if ($("#eqChips")) $("#eqChips").querySelectorAll("[data-eqf]").forEach(b => b.onclick = () => { EQ.filt = b.dataset.eqf; eqDraw(); });
  go.onclick = async () => { if (viewOnlyStop()) return;
    if (!eqReady()){ fbStart(); $("#eqMsg").textContent = "Not connected yet. Check your signal and try again in a moment."; return; }
    const u = window.firebase.auth().currentUser;
    go.disabled = true; $("#eqMsg").textContent = "Sending…";
    const doc = {u: u.uid, by: String(pfMyName() || (adm ? "Office" : "Crew")).slice(0, 80), name: un.value.trim().slice(0, 80), desc: ds.value.trim().slice(0, 2000), t: Date.now(),
      sec: $("#eqSec").value, pri: (document.querySelector('input[name="eqPri"]:checked') || {}).value || "soon"};
    const row = {u: doc.u, by: doc.by, name: doc.name, desc: ("[[" + doc.sec + ":" + doc.pri + "]] " + doc.desc).slice(0, 2000), t: doc.t};
    try { const ref = await FB.db.collection("eq").add(row); EQ.docs[ref.id] = Object.assign({id: ref.id}, doc);
      ds.value = ""; if (adm) un.value = ""; $("#eqMsg").textContent = ""; toast("🔧 Equipment note sent", 3000); eqDraw(); }
    catch(e){ $("#eqMsg").textContent = e && e.code === "permission-denied" ? "Equipment notes aren't switched on yet. Ask the office." : "Couldn't send. Check your signal and try again."; }
    upd();
  };
  if (!FB.db) fbStart(); else if (eqReady()) eqListen();
  eqDraw();
}
// 🔧 Equipment in the full dashboard (admins): a section on its Overview, right after "Needs attention". Follows the dashboard's
// ALL / SALT / Disposal / Commercial picker. Painted into the dashboard page from here, like its Close and Live buttons.
function dashEqPaint(){
  const pane = $("#dashPane"), fr = $("#dashFrame"); if (!pane || pane.style.display === "none" || !fr || !isAdminNow()) return;
  let doc; try { doc = fr.contentDocument; } catch(e){ return; }
  const att = doc && doc.getElementById("s-attention"); if (!att) return;
  let sec = doc.getElementById("s-equip");
  if (!sec){ sec = doc.createElement("section"); sec.id = "s-equip"; sec.className = "sec"; att.after(sec);
    sec.addEventListener("click", async e => { const b = e.target.closest("[data-eqdone]"); if (!b) return; const x = EQ.docs[b.dataset.eqdone]; if (x) eqDone(x); }); }
  const bc = doc.body.className, pick = /\bsvc-salt\b/.test(bc) ? "snow" : /\bsvc-disposal\b/.test(bc) ? "disposal" : /\bsvc-commercial\b/.test(bc) ? "commercial" : /\bsvc-services\b/.test(bc) ? "services" : "all";
  const L = Object.values(EQ.docs).filter(x => x && x.t && (pick === "all" || (x.sec || "snow") === pick))
    .sort((a, b) => ((b.pri === "urgent") - (a.pri === "urgent")) || b.t - a.t);
  const col = {urgent: ["#fce8e6", "#b3261e"], soon: ["#fef3e0", "#9a4d00"], low: ["#e6f4ea", "#137333"]};
  const when = t => new Date(t).toLocaleString("en-US", {month: "short", day: "numeric", hour: "numeric", minute: "2-digit"});
  const html = `<div class="sec-h"><h2>🔧 Equipment needs servicing</h2><small style="color:var(--muted)">${L.length ? L.length + " open" : ""}</small></div>
    <div class="sec">${L.map(x => { const c = col[x.pri] || col.soon; return `<div class="flag" style="cursor:default">
      <span class="ic" style="background:${c[0]};font-size:20px">🔧</span>
      <div style="flex:1;min-width:0"><b>${esc(x.name || "")} <span style="font-size:12px;font-weight:700;padding:2px 8px;border-radius:999px;background:${c[0]};color:${c[1]};vertical-align:middle">${esc(eqPriName(x.pri || "soon"))}</span></b>
        <div style="white-space:pre-wrap">${esc(x.desc || "")}</div>
        <small>${esc(eqSecName(x.sec || "snow"))} · ${esc(x.by || "Crew")} · ${esc(when(x.t))}</small></div>
      <button type="button" data-eqdone="${esc(x.id)}" style="flex:none;align-self:center;font:600 14px Inter,sans-serif;padding:8px 12px;border-radius:10px;border:1px solid #188038;color:#188038;background:var(--card);cursor:pointer">✓ Serviced</button></div>`; }).join("")
      || `<div class="flag" style="cursor:default"><span class="ic" style="background:#e6f4ea;font-size:20px">👍</span><div><b>${EQ.off ? "Equipment notes aren't switched on yet" : !eqReady() ? "Connecting…" : "No equipment needs servicing"}</b></div></div>`}</div>`;
  if (sec._h !== html){ sec.innerHTML = html; sec._h = html; }
}
setInterval(() => { const p = $("#dashPane"); if (p && p.style.display !== "none" && isAdminNow()){ FB.want = true; if (!FB.db) fbStart();
  if (eqReady() && !EQ.un.length && (!EQ.off || Date.now() - EQ.off > 60e3)) eqListen(); dashEqPaint(); } }, 2000);

// 📋 Inspection (☰ menu, employees only): Ontario daily vehicle inspection (O. Reg. 199/07, Schedule 1).
// Firestore "insp", add-only (nothing is ever changed or deleted from here):
//   k "r" = signed report · k "a" = defect found later in the shift · k "f" = repair logged by an admin / mechanic.
//   o = the phone that made the report, rt = inspection time (on every record, so a month loads with its later defects and repairs), st = server receipt time.
// Every defect also becomes an Equipment note ("eq"): major = 🔴 Urgent, minor = 🟠 soon. Reports save on the phone first and send when there is signal.
const INSP_S1 = [
[1,"Air Brake System",["a) audible air leak.","b) slow air pressure build-up rate."],["a) pushrod stroke of any brake exceeds the adjustment limit. [1]","b) air loss rate exceeds prescribed limit. [2]","c) inoperative towing vehicle (tractor) protection system.","d) low air warning system fails or system is activated.","e) inoperative service, parking or emergency brake."]],
[2,"Cab",["a) occupant compartment door fails to open."],["a) any cab or sleeper door fails to close securely."]],
[3,"Cargo Securement",["a) insecure or improper load covering."],["a) insecure cargo.","b) absence, failure, malfunction or deterioration of required cargo securement device or load covering. [3]"]],
[4,"Coupling Devices",["a) coupler or mounting has loose or missing fastener."],["a) coupler is insecure or movement exceeds prescribed limit. [4]","b) coupling or locking mechanism is damaged or fails to lock.","c) defective, incorrect or missing safety chain or cable."]],
[5,"Dangerous Goods",[],["a) dangerous goods requirements not met. [5]"]],
[6,"Driver Controls",["a) accelerator pedal, clutch, gauges, audible and visual indicators or instruments fail to function properly."],[]],
[7,"Driver Seat",["a) seat is damaged or fails to remain in set position."],["a) seatbelt or tether belt is insecure, missing or malfunctions."]],
[8,"Electric Brake System",["a) loose or insecure wiring or electrical connection."],["a) inoperative breakaway device.","b) inoperative brake."]],
[9,"Emergency Equipment and Safety Devices",["a) emergency equipment is missing, damaged or defective."],[]],
[10,"Exhaust System",["a) exhaust leak, except as described in Column 3."],["a) leak that causes exhaust gas to enter the occupant compartment."]],
[11,"Frame and Cargo Body",["a) damaged frame or cargo body."],["a) visibly shifted, cracked, collapsing or sagging frame member."]],
[12,"Fuel System",["a) missing fuel tank cap."],["a) insecure fuel tank.","b) dripping fuel leak."]],
[13,"General",[],["a) serious damage or deterioration that is noticeable and may affect the vehicle’s safe operation."]],
[14,"Glass and Mirrors",["a) required mirror [6] or window glass fails to provide the required view [7] to the driver as a result of being cracked, broken, damaged, missing or maladjusted.","b) required mirror [6] or glass has broken or damaged attachments onto vehicle body."],[]],
[15,"Heater / Defroster",["a) control or system failure."],["a) defroster fails to provide unobstructed view through the windshield."]],
[16,"Horn",["a) vehicle has no operative horn."],[]],
[17,"Hydraulic Brake System",["a) brake fluid level is below indicated minimum level."],["a) brake boost or power assist is not operative.","b) brake fluid leak.","c) brake pedal fade or insufficient brake pedal reserve.","d) activated (other than anti-lock braking system) warning device.","e) brake fluid reservoir is less than 1/4 full.","f) parking brake is inoperative."]],
[18,"Lamps and Reflectors",["a) required lamp does not function as intended. [8]","b) required reflector is missing or partially missing. [9]"],["When use of lamps is required: a) failure of both low-beam headlamps.","When use of lamps is required: b) failure of both rearmost tail lamps.","At all times: a) failure of a rearmost turn-indicator lamp.","At all times: b) failure of both rearmost brake lamps."]],
[19,"Steering",["a) steering wheel lash (free-play) is greater than normal."],["a) steering wheel is insecure, or does not respond normally.","b) steering wheel lash (free-play) exceeds prescribed limit. [10]"]],
[20,"Suspension System",["a) air leak in air suspension system.","b) a broken spring leaf.","c) suspension fastener is loose, missing or broken."],["a) damaged (patched, cut, bruised, cracked to braid or deflated) air bag or insecurely mounted air bag.","b) cracked or broken main spring leaf or more than one broken spring leaf in any spring assembly.","c) part of spring leaf or suspension is missing, shifted out of place or is in contact with another vehicle component.","d) loose U-bolt."]],
[21,"Tires",["a) damaged tread or sidewall of tire.","b) tire leaking, if leak cannot be heard."],["a) flat tire.","a.1) tire leaking, if leak can be felt or heard.","b) tire tread depth is less than wear limit. [11]","c) tire is in contact with another tire or any vehicle component other than mud-flap.","d) tire is marked ‘Not for highway use’.","e) tire has exposed cords in the tread or outer sidewall area."]],
[22,"Wheels, Hubs and Fasteners",["a) hub oil below minimum level (when fitted with sight glass).","b) leaking wheel seal."],["a) wheel has loose, missing or ineffective fastener.","b) damaged, cracked or broken wheel, rim or attaching part.","c) evidence of imminent wheel, hub or bearing failure."]],
[23,"Windshield Wiper / Washer",["a) control or system malfunction.","b) wiper blade is damaged, missing or fails to adequately clear driver’s field of vision."],["When use of wipers or washer is required: a) wiper or washer fails to adequately clear driver’s field of vision in area swept by driver’s side wiper."]]
];
const INSP_GROUPS=[
["Cab & controls",[2,6,7,14,15,16,23]],
["Brakes & steering",[1,8,17,19]],
["Wheels & suspension",[20,21,22]],
["Body, lights & fluid systems",[10,11,12,13,18]],
["Load, connections & safety",[3,4,5,9]]
];
const INSP_NOTES=[
"Brake adjustment limits: Reg. 587, s. 5.",
"Air loss limits: O. Reg. 199/07, Schedule 7.",
"Cargo and load covering: HTA s. 111; O. Reg. 363/04; Reg. 577.",
"Fifth-wheel fore/aft movement limit: 12.7 mm between upper and lower halves.",
"Dangerous goods: Dangerous Goods Transportation Act and federal Transportation of Dangerous Goods Act, 1992.",
"Mirrors: HTA s. 66.",
"Required view: HTA ss. 66, 74 and O. Reg. 199/07, Schedule 7, s. 1.",
"Lamps: HTA s. 62.",
"Reflectors: HTA s. 103.",
"Steering free-play limits: O. Reg. 199/07, Schedule 7.",
"Tire wear limits: Reg. 625, s. 3."
];
function inspParseT(v){let t=Date.parse(v+"Z");if(!Number.isFinite(t))return NaN;for(let i=0;i<3;i++){const p=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Toronto",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(t));const o=Object.fromEntries(p.map(x=>[x.type,x.value]));const shown=Date.parse(o.year+"-"+o.month+"-"+o.day+"T"+o.hour+":"+o.minute+"Z");const delta=Date.parse(v+"Z")-shown;if(delta===0)return t;t+=delta;}return NaN;}
const INSP_VER = "EW-S1-2026-12-21", INSP_OP = "East-West Disposal Services Ltd.", INSP_DAY = 864e5, INSP_MONTHS = 24;
const INSP_DECL = "I inspected the vehicle(s) in accordance with Ontario Regulation 199/07 and checked every applicable Schedule 1 system and component. All major and minor defects found have been recorded.";
const INSP_L = "routemaps:insp", INSP_Q = "routemaps:inspQ", INSP_D = "routemaps:inspDraft", INSP_U = "routemaps:inspUnits";
const INSP = {un: null, off: 0, busy: false, view: "home", rid: "", step: 1, adding: false, back: "home"};
const INSPA = {ym: "", docs: {}, un: null, filt: "all", q: "", rid: "", off: 0, ready: false, from: ""};   // admin: one month at a time
const INSPW = {docs: {}, un: null, off: 0, ready: false};                                             // admin dashboard: the last 7 days
const inspCan = () => !isAdminNow() && !!(ACCESS && ACCESS.role === "crew" && (ACCESS.kind || "driver") !== "guest");
const inspWhen = t => new Date(t).toLocaleString("en-CA", {dateStyle: "medium", timeStyle: "short", timeZone: "America/Toronto"}) + " ET";
const inspNowIn = () => { const o = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23"}).formatToParts(new Date()).map(x => [x.type, x.value])); return `${o.year}-${o.month}-${o.day}T${o.hour}:${o.minute}`; };
const inspVeh = (r, v) => { const n = String((v === "trailer" ? r.tUnit || r.tPlate : r.unit) || "").trim(), w = v === "trailer" ? "Trailer" : "Truck"; return new RegExp("^" + w, "i").test(n) ? n : w + " " + n; };
const inspTidy = (id, d) => { const x = Object.assign({}, d, {id}); if (x.st && x.st.toMillis) x.st = x.st.toMillis(); else if (typeof x.st !== "number") delete x.st; return x; };
// ---- on this phone: the last reports (readable offline at the roadside) and what still has to be sent
const inspLocal = () => lsGet(INSP_L) || {}, inspQ = () => lsGet(INSP_Q) || [];
function inspKeep(add){   // true only if the phone really saved it (a full phone must not look like a saved report)
  const m = Object.assign(inspLocal(), add), waiting = new Set(inspQ().map(x => x.id));
  const keep = new Set(Object.values(m).filter(x => x.k === "r").sort((a, b) => b.rt - a.rt).slice(0, 60).map(x => x.id)), out = {};
  Object.values(m).forEach(x => { if (keep.has(x.rid || x.id) || waiting.has(x.id)) out[x.id] = x; });
  lsSet(INSP_L, out); const back = inspLocal(); return Object.keys(add).every(k => !out[k] || !!back[k]);
}
function inspQueue(items){ if (viewOnlyStop()) return false; const q = inspQ().concat(items); lsSet(INSP_Q, q); const have = new Set(inspQ().map(x => x.id)); return items.every(x => have.has(x.id)); }
// Same id every time, so a retry after a lost answer can't make a second copy
async function inspPut(col, id, d){
  const ref = FB.db.collection(col).doc(id), late = ms => new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms));
  try { await Promise.race([ref.set(d), late(20000)]); }
  catch(e){ if (!e || e.code !== "permission-denied") throw e;
    let there = false; try { there = (await Promise.race([ref.get({source: "server"}), late(10000)])).exists; } catch(_){} if (!there) throw e; }
}
async function inspFlush(){
  const q = inspQ(); if (!q.length || INSP.busy || !navigator.onLine) return;
  FB.want = true; if (!FB.db) fbStart(); if (!eqReady()) return;
  if (INSP.off && Date.now() - INSP.off < 60e3) return;
  INSP.busy = true; let sent = 0, denied = false;
  try {
    for (const it of q){
      const uid0 = window.firebase.auth().currentUser.uid, d = Object.assign({}, it.d, {u: uid0});
      if (it.col === "insp"){ d.o = uid0; d.st = window.firebase.firestore.FieldValue.serverTimestamp(); }
      try { await inspPut(it.col, it.id, d); lsSet(INSP_Q, inspQ().filter(x => x.id !== it.id)); sent++; }
      catch(e){ console.warn("[firebase insp]", it.col, e && (e.code || e.message)); if (e && e.code === "permission-denied"){ denied = true; continue; } break; }
    }
  } finally { INSP.busy = false; INSP.off = denied ? Date.now() : 0; }
  if (sent && !inspQ().length) toast("✓ Inspection sent to the office", 3000);
  if (sent || denied) inspRedraw();
}
setInterval(inspFlush, 5000); addEventListener("online", () => setTimeout(inspFlush, 1500));
function inspListen(){ if (INSP.un || !eqReady() || !inspCan()) return;
  INSP.un = FB.db.collection("insp").where("o", "==", window.firebase.auth().currentUser.uid).onSnapshot(sn => {
    const add = {}, cut = Date.now() - 45 * INSP_DAY; sn.docChanges().forEach(c => { if (c.type !== "removed" && !c.doc.metadata.hasPendingWrites && c.doc.data().rt > cut) add[c.doc.id] = inspTidy(c.doc.id, c.doc.data()); });
    if (Object.keys(add).length){ inspKeep(add); inspRedraw(); }
  }, e => { console.warn("[firebase insp]", e && e.code); INSP.un = null; INSP.lOff = Date.now(); });
}
// ---- one report put together from its records
function inspReports(docs){
  const by = {}; Object.values(docs).forEach(x => { if (x.k === "r") by[x.id] = {id: x.id, r: x, defs: (x.def || []).map((d, i) => Object.assign({}, d, {n: i, t: x.rt}))}; });
  Object.values(docs).forEach(x => { const p = by[x.rid]; if (!p) return; if (x.k === "a") p.defs.push(Object.assign({}, x.def, {n: x.n, t: x.t, rec: x.rec, by: x.by, later: true})); });
  Object.values(docs).forEach(x => { const p = by[x.rid]; if (!p || x.k !== "f") return; const d = p.defs.find(y => y.n === x.n); if (d) d.fix = {by: x.by, t: x.t, note: x.note || ""}; });
  return Object.values(by).map(p => { p.defs.sort((a, b) => a.n - b.n); return p; }).sort((a, b) => b.r.rt - a.r.rt);
}
function inspState(p){
  const open = p.defs.filter(d => !d.fix), maj = open.some(d => d.sev === "major"), exp = Date.now() >= p.r.rt + INSP_DAY;
  if (maj) return {c: "bad", ic: "⛔", t: "DO NOT OPERATE", s: "Major defect. It must be repaired before the vehicle is used."};
  if (open.length) return {c: "warn", ic: "⚠️", t: "Minor defect recorded", s: exp ? "The 24 hours have ended. A new inspection is required." : "On the Equipment list for the mechanics to fix."};
  if (exp) return {c: "old", ic: "🕓", t: "Expired", s: "The 24 hours have ended. A new inspection is required."};
  return p.defs.length ? {c: "good", ic: "✓", t: "Defects repaired", s: "Every defect on this report is marked repaired."} : {c: "good", ic: "✓", t: "No defects found", s: "Valid for 24 hours from the inspection. Keep checking during the shift."};
}
// For the office the word that matters is what was found, not that yesterday's report has run out
function inspTag(p){ const o = p.defs.filter(d => !d.fix), maj = o.filter(d => d.sev === "major").length;
  return maj ? ["bad", `${maj} major`] : o.length ? ["warn", `${o.length} minor`] : p.defs.length ? ["good", "Repaired"] : ["good", "No defects"]; }
const inspSev = d => `<span class="in-sev ${d.sev}">${d.sev === "major" ? "MAJOR" : "MINOR"}</span>`;
function inspDefs(p){ return p.defs.map(d => `<div class="in-def ${d.sev}"><div>${inspSev(d)} <strong>${esc(inspVeh(p.r, d.veh))} · ${esc(d.comp)}</strong></div>
    <div>${esc(d.text)}</div><div class="in-sub">${esc(d.det)}</div>
    ${d.later ? `<div class="in-sub">Found after the inspection: ${esc(inspWhen(d.t))} · recorded ${esc(inspWhen(d.rec))} · ${esc(d.by || "")}</div>` : ""}
    ${d.fix ? `<div class="in-fix">✓ Repaired ${esc(inspWhen(d.fix.t))} · ${esc(d.fix.by || "")}${d.fix.note ? " · " + esc(d.fix.note) : ""}</div>` : ""}</div>`).join(""); }
function inspBody(p){
  const r = p.r, st = inspState(p), row = (a, b) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`;
  return `<div class="in-st ${st.c}"><strong>${st.ic} <span>${st.t}</span></strong><div>${st.s}</div></div>
    <dl class="in-dl">${row("Operator", r.op)}${row("Inspector", r.insp)}${r.by && r.by !== r.insp ? row("Submitted by", r.by) : ""}${row("Truck", inspVeh(r, "truck") + (r.make ? " · " + r.make : ""))}${row("Truck plate", r.plate + " / " + r.jur)}
      ${r.trailer ? row("Trailer", (r.tUnit ? r.tUnit + " · " : "") + r.tPlate + " / " + r.tJur) : row("Trailer", "None")}${row("Odometer", Number(r.odo).toLocaleString("en-CA") + " km")}${row("Inspected", inspWhen(r.rt))}${row("Valid until", inspWhen(r.rt + INSP_DAY))}${row("Location", r.loc)}</dl>
    <h4>Defects</h4>${p.defs.some(d => !d.later) ? "" : `<p><strong>No major or minor defects were found at the inspection.</strong></p>`}${inspDefs(p)}
    <h4>Declaration</h4><p>${esc(r.decl)}</p><p class="in-sub">Certified by ${esc(r.insp)} · ${esc(inspWhen(r.cert))}<br>Schedule version ${esc(r.ver)} · Report ${esc(p.id)}${r.st ? "<br>Received by the office " + esc(inspWhen(r.st)) : ""}</p>`;
}
const inspS1 = () => `<p class="in-sub">Ontario Regulation 199/07 · Schedule 1 · Daily inspection of trucks, tractors and trailers</p>` + INSP_S1.map(s => `<div class="in-s1"><strong>${s[0]}. ${esc(s[1])}</strong><div class="in-2"><div><em>Minor defects</em>${s[2].map(x => `<p>${esc(x)}</p>`).join("") || "<p>None listed</p>"}</div><div><em>Major defects</em>${s[3].map(x => `<p>${esc(x)}</p>`).join("") || "<p>None listed</p>"}</div></div></div>`).join("")
  + `<h4>Notes</h4>` + INSP_NOTES.map((n, i) => `<p class="in-sub">[${i + 1}] ${esc(n)}</p>`).join("");
function inspPrint(p){
  const f = document.createElement("iframe"); f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0"; f.title = "Print";
  f.srcdoc = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Inspection ${esc(inspVeh(p.r, "truck"))}</title><style>body{font:12pt/1.4 Arial,sans-serif;color:#000;margin:0}h1{font-size:17pt;margin:0 0 2pt}h4{margin:12pt 0 4pt}dl{display:grid;grid-template-columns:1fr 1fr;gap:4pt 14pt}dt{font-size:9pt;color:#444}dd{margin:0;font-weight:bold}.in-st{border:2pt solid #000;padding:6pt;margin:8pt 0}.in-def{border-left:3pt solid #000;padding:3pt 8pt;margin:6pt 0;break-inside:avoid}.in-sev{border:1pt solid #000;padding:0 4pt;font-size:9pt;font-weight:bold}.in-sub{font-size:10pt;color:#333}.in-s1{break-inside:avoid;margin:7pt 0;font-size:9.5pt}.in-2{display:grid;grid-template-columns:1fr 1fr;gap:12pt}.in-s1 p{margin:1pt 0}.sig{margin-top:26pt;border-top:1pt solid #000;width:60%;padding-top:3pt}.s1{break-before:page}</style>
    <h1>Daily vehicle inspection report</h1><div>${esc(INSP_OP)} · O. Reg. 199/07</div>${inspBody(p)}<div class="sig">Signature</div><div class="s1"><h1>Schedule 1</h1>${inspS1()}</div></html>`;
  f.onload = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch(e){ toast("Printing isn't available on this phone.", 3500); } setTimeout(() => f.remove(), 60000); };
  document.body.appendChild(f);
}
// ---- employee screens
const inspDraft = () => { const u = lsGet("routemaps:driver") || {}, unit = String(u.truck || (ACCESS && ACCESS.truck) || "").replace(/^truck\s*/i, ""), k = (lsGet(INSP_U) || {})[unit.toLowerCase()] || {};
  return {insp: pfMyName() || "", unit, plate: k.plate || "", jur: k.jur || "ON", make: k.make || "", odo: "", at: inspNowIn(), loc: "", trailer: false, tUnit: "", tPlate: "", tJur: "ON", groups: [], def: [], t0: Date.now(), who: pfMyName()}; };
let inspDr = null;
const inspSaveDr = () => lsSet(INSP_D, inspDr ? Object.assign({step: INSP.step}, inspDr) : null);
const inspMine = () => inspReports(inspLocal());
function openInspection(){
  if (!inspCan()) return;
  FB.want = true; if (!FB.db) fbStart(); else inspListen();
  INSP.view = "home"; INSP.adding = false; inspDraw(true);
}
function inspRedraw(){   // new data arrived: refresh, unless someone is filling something in
  if ($("#inspMark") && (INSP.view === "home" || (INSP.view === "report" && !INSP.adding))) inspDraw();
  if ($("#inspaMark")) inspaDraw();
}
setInterval(() => { if ($("#inspMark") && eqReady() && (!INSP.lOff || Date.now() - INSP.lOff > 60e3)) inspListen(); }, 2000);
const inspErr = m => { const e = $("#inErr"); if (e){ e.textContent = m; e.scrollIntoView({block: "center"}); } };
const inspF = (id, label, v, attrs = "", wide) => `<label class="in-f${wide ? " wide" : ""}"><span>${label}</span><input id="${id}" value="${esc(v)}" ${attrs}></label>`;
function inspDraw(top){
  const d = $("#dlg"), v = INSP.view, w = {home: inspHome, form: () => [inspStep1, inspStep2, inspStep3][INSP.step - 1](), report: inspReport, s1: () => `<button type="button" class="btn" id="inBack">‹ Go back</button>${inspS1()}`}[v]();
  const sb = $("#dlg > .dlg"), y = sb ? sb.scrollTop : 0;
  $("#dlgBody").innerHTML = `<h3 id="inspMark">📋 Inspection</h3><div class="in">${w}</div>`;
  if (!d.open) d.showModal(); if (sb) sb.scrollTop = top ? 0 : y;
  inspWire();
}
function inspHome(){
  const L = inspMine(), wait = new Set(inspQ().filter(x => x.col === "insp").map(x => x.d.rid || x.id)), dr = lsGet(INSP_D), live = dr && dr.who === pfMyName() && Date.now() - dr.t0 < INSP_DAY;
  const defWait = inspQ().filter(x => x.col === "eq").length;
  return `${inspQ().length ? `<div class="in-st warn"><strong>⏳ <span>Waiting to send</span></strong><div>Saved on this phone. It sends by itself when there is signal.</div>${defWait ? `<div><b>The mechanics haven't received the defect yet. Call the office.</b></div>` : ""}</div>` : ""}
    <button type="button" class="btn primary svc-go" id="inNew">＋ Start inspection</button>
    ${live ? `<button type="button" class="btn svc-go" id="inResume">Continue unfinished inspection</button>` : ""}
    <button type="button" class="btn svc-go" id="inS1">Read Schedule 1</button>
    <h4>Reports on this phone</h4>
    ${L.map(p => { const s = inspState(p); return `<button type="button" class="in-row ${s.c}" data-rid="${esc(p.id)}"><span><strong>${esc(inspVeh(p.r, "truck"))} · ${esc(p.r.plate)}</strong><small>${esc(inspWhen(p.r.rt))} · ${esc(p.r.insp)}</small></span><span class="in-tag ${s.c}">${s.t}</span>${wait.has(p.id) ? `<span class="in-tag old">Not sent yet</span>` : ""}</button>`; }).join("") || `<p class="in-sub">Your inspections show here after you submit them.</p>`}`;
}
const inspBar = () => `<div class="in-steps">${["Vehicle", "Walkaround", "Certify"].map((s, i) => `<span class="${i + 1 === INSP.step ? "on" : i + 1 < INSP.step ? "ok" : ""}"><b>${i + 1}</b> <i>${s}</i></span>`).join("")}</div>`;
function inspStep1(){ const x = inspDr;
  return inspBar() + `<div class="svc-card"><div class="in-g">
    ${inspF("inInsp", "Inspector's full name", x.insp, 'maxlength="80" autocomplete="name"', 1)}
    ${inspF("inUnit", "Truck #", x.unit, 'maxlength="30" placeholder="e.g. 125"')}${inspF("inMake", "Make (optional)", x.make, 'maxlength="40"')}
    ${inspF("inPlate", "Truck plate", x.plate, 'maxlength="15" autocapitalize="characters"')}${inspF("inJur", "Province / state", x.jur, 'maxlength="20" autocapitalize="characters"')}
    ${inspF("inOdo", "Odometer (km)", x.odo, 'type="number" min="0" step="1" inputmode="numeric"')}${inspF("inAt", "Date and time inspected", x.at, 'type="datetime-local"')}
    ${inspF("inLoc", "Inspection location", x.loc, 'maxlength="160" placeholder="City, town or highway"', 1)}
    <div class="wide in-btns"><button type="button" class="btn" id="inYard">Hymus yard</button><button type="button" class="btn" id="inGps">📍 Use my location</button></div>
    <label class="in-chk wide"><input type="checkbox" id="inTr"${x.trailer ? " checked" : ""}><span>Trailer attached</span></label>
    <div class="wide in-g" id="inTrF"${x.trailer ? "" : " hidden"}>${inspF("inTU", "Trailer # (optional)", x.tUnit, 'maxlength="30"')}${inspF("inTP", "Trailer plate", x.tPlate, 'maxlength="15" autocapitalize="characters"')}${inspF("inTJ", "Trailer province / state", x.tJur, 'maxlength="20" autocapitalize="characters"')}</div>
    </div><p id="inErr" role="alert"></p><button type="button" class="btn primary svc-go" id="inNext1">Next: walkaround</button></div>`; }
const inspDefForm = (r, later) => `<div class="svc-card in-df" id="inDF"><h4>${later ? "Defect found during the shift" : "Add a defect"}</h4>
    ${r.trailer ? `<label class="in-f"><span>Which vehicle?</span><select id="dfV"><option value="truck">Truck</option><option value="trailer">Trailer</option></select></label>` : ""}
    <label class="in-f"><span>Part of the vehicle</span><select id="dfP"><option value="">Choose a part</option>${INSP_S1.map(s => `<option value="${s[0]}">${s[0]}. ${esc(s[1])}</option>`).join("")}</select></label>
    <label class="in-f"><span>What is wrong?</span><select id="dfC" disabled><option value="">Choose a part first</option></select></label>
    <div id="dfS"></div>
    <label class="in-f"><span>Where and what did you see?</span><textarea id="dfD" maxlength="600" placeholder="e.g. Left rear tire, outer sidewall"></textarea></label>
    ${later ? inspF("dfT", "When was it found?", inspNowIn(), 'type="datetime-local"') : ""}
    <p id="inErr" role="alert"></p><div class="in-btns"><button type="button" class="btn" id="dfX">✕ Cancel</button><button type="button" class="btn primary" id="dfOk">${later ? "Send defect" : "Save defect"}</button></div></div>`;
function inspStep2(){ const x = inspDr;
  return inspBar() + `<p>Walk around the vehicle and check each group. Tick a group only after you have checked it. Add every defect you find.</p>
    ${INSP_GROUPS.map((g, i) => `<label class="in-grp"><input type="checkbox" data-g="${i}"${x.groups.includes(i) ? " checked" : ""}><span><strong>${esc(g[0])}</strong><small>${g[1].map(n => esc(INSP_S1.find(s => s[0] === n)[1])).join(", ")}</small></span></label>`).join("")}
    <h4>Defects</h4>${x.def.map((d, i) => `<div class="in-def ${d.sev}"><div>${inspSev(d)} <strong>${esc(inspVeh(x, d.veh))} · ${esc(d.comp)}</strong></div><div>${esc(d.text)}</div><div class="in-sub">${esc(d.det)}</div><button type="button" class="btn" data-rm="${i}">Remove</button></div>`).join("") || `<p class="in-sub">None added.</p>`}
    ${INSP.adding ? inspDefForm(x, false) : `<button type="button" class="btn svc-go" id="inAdd">＋ Add a defect</button><p id="inErr" role="alert"></p>
    <div class="in-btns"><button type="button" class="btn" id="inPrev">‹ Previous</button><button type="button" class="btn" id="inS1">Read Schedule 1</button><button type="button" class="btn primary" id="inNext2">Next: certify</button></div>`}`; }
const inspDoc = x => ({k: "r", rt: x.rt, by: String(pfMyName() || "Crew").slice(0, 80), op: INSP_OP, insp: x.insp, unit: x.unit, plate: x.plate, jur: x.jur, make: x.make, odo: x.odo, loc: x.loc, trailer: !!x.trailer, tUnit: x.trailer ? x.tUnit : "", tPlate: x.trailer ? x.tPlate : "", tJur: x.trailer ? x.tJur : "",
  sec: eqSecNow(), groups: INSP_GROUPS.map(g => g[0]), def: x.def, decl: INSP_DECL, cert: Date.now(), ver: INSP_VER, app: APP_VER});
function inspStep3(){ const x = inspDr, maj = x.def.some(d => d.sev === "major"), row = (a, b) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`;
  return inspBar() + `<div class="svc-card"><dl class="in-dl">${row("Inspector", x.insp)}${row("Truck", inspVeh(x, "truck"))}${row("Truck plate", x.plate + " / " + x.jur)}${x.trailer ? row("Trailer", (x.tUnit ? x.tUnit + " · " : "") + x.tPlate + " / " + x.tJur) : ""}${row("Odometer", Number(x.odo).toLocaleString("en-CA") + " km")}${row("Inspected", inspWhen(x.rt))}${row("Location", x.loc)}</dl>
    <h4>Defects</h4>${x.def.length ? inspDefs({r: x, defs: x.def}) : `<div class="in-st good"><strong>✓ <span>No major or minor defects were found.</span></strong></div>`}
    ${maj ? `<div class="in-st bad"><strong>⛔ <span>DO NOT OPERATE</span></strong><div>Major defect. Submit this report and call the office right away.</div></div>` : ""}
    <label class="in-chk"><input type="checkbox" id="inCert"><span>${esc(INSP_DECL)}</span></label><p id="inErr" role="alert"></p>
    <div class="in-btns"><button type="button" class="btn" id="inPrev">‹ Previous</button><button type="button" class="btn primary" id="inSend">✓ Certify and submit</button></div></div>`; }
function inspReport(){ const p = inspMine().find(y => y.id === INSP.rid); if (!p) return `<button type="button" class="btn" id="inBack">‹ Go back</button><p>That report isn't on this phone.</p>`;
  const wait = inspQ().some(x => x.id === p.id || x.id.startsWith(p.id + "_"));
  const defWait = inspQ().some(x => x.col === "eq" && x.id.startsWith(p.id + "_"));
  return `<div class="in-btns"><button type="button" class="btn" id="inBack">‹ All reports</button><button type="button" class="btn" id="inS1">Read Schedule 1</button><button type="button" class="btn" id="inPrint">🖨 Print</button></div>
    ${wait ? `<div class="in-st warn"><strong>⏳ <span>Waiting to send</span></strong><div>Saved on this phone. It sends by itself when there is signal.</div>${defWait ? `<div><b>The mechanics haven't received the defect yet. Call the office.</b></div>` : ""}</div>` : ""}
    ${INSP.adding ? inspDefForm(p.r, true) : ""}<div class="svc-card">${inspBody(p)}</div>${INSP.adding ? "" : `<button type="button" class="btn svc-go" id="inLater">＋ Report a defect found since</button>`}`; }
// Equipment note for one defect. Its id carries the report, so marking it repaired is written back on the report.
const inspEq = (r, rid, d, n, t) => ({col: "eq", id: rid + "_d" + n, d: {by: String(r.insp || "Crew").slice(0, 80), name: inspVeh(r, d.veh).slice(0, 80), t,
  desc: `[[${r.sec}:${d.sev === "major" ? "urgent" : "soon"}]] ${d.sev === "major" ? "MAJOR" : "MINOR"} DEFECT · Inspection\n${d.comp}: ${d.text}\n${d.det}\nPlate ${d.veh === "trailer" ? r.tPlate : r.plate}`.slice(0, 2000)}});
function inspSend(btn){
  const x = inspDr; if (!$("#inCert").checked) return inspErr("Tick the declaration first.");
  if (Date.now() - x.rt >= INSP_DAY) return inspErr("This inspection is more than 24 hours old. Start a new one.");
  btn.disabled = true;
  const r = JSON.parse(JSON.stringify(inspDoc(x))), id = `insp_${r.rt}_${uid().replace(/[^a-z0-9]/gi, "")}`;
  const q = r.def.map((d, n) => inspEq(r, id, d, n, Date.now())).concat([{col: "insp", id, d: r}]);
  if (!inspQueue(q) || !inspKeep({[id]: Object.assign({id}, r)})){ const ids = new Set(q.map(y => y.id)); lsSet(INSP_Q, inspQ().filter(y => !ids.has(y.id))); btn.disabled = false; return inspErr("This phone couldn't save the report. Free up some space, or use a paper form."); }
  const m = lsGet(INSP_U) || {}; m[r.unit.toLowerCase()] = {plate: r.plate, jur: r.jur, make: r.make}; lsSet(INSP_U, m);
  inspDr = null; inspSaveDr(); INSP.view = "report"; INSP.rid = id; INSP.back = "home"; INSP.off = 0; inspDraw(true); inspFlush();
}
function inspGrab(){ if (!$("#inInsp")) return; const g = i => $(i).value.trim().replace(/\s+/g, " ");
  Object.assign(inspDr, {insp: g("#inInsp"), unit: g("#inUnit"), make: g("#inMake"), plate: g("#inPlate").toUpperCase(), jur: g("#inJur").toUpperCase(), odo: g("#inOdo"), at: $("#inAt").value, loc: g("#inLoc"), trailer: $("#inTr").checked, tUnit: g("#inTU"), tPlate: g("#inTP").toUpperCase(), tJur: g("#inTJ").toUpperCase()}); inspSaveDr(); }
function inspWire(){
  const on = (q, f) => { const e = $(q); if (e) e.onclick = f; }, go = (v, st) => { INSP.view = v; if (st) INSP.step = st; INSP.adding = false; if (inspDr) inspSaveDr(); inspDraw(true); };
  on("#inNew", () => { const dr = lsGet(INSP_D); if (dr && dr.who === pfMyName() && Date.now() - dr.t0 < INSP_DAY && (dr.groups.length || dr.def.length) && !confirm("Start over? The unfinished inspection will be cleared.")) return; inspDr = inspDraft(); go("form", 1); });
  on("#inResume", () => { inspDr = lsGet(INSP_D); go("form", inspDr.step || 1); });
  on("#inS1", () => { INSP.from = {v: INSP.view}; INSP.view = "s1"; inspDraw(true); });
  on("#inBack", () => { if (INSP.view === "s1"){ INSP.view = (INSP.from || {}).v || "home"; inspDraw(true); } else go("home"); });
  $("#dlgBody").querySelectorAll("[data-rid]").forEach(b => b.onclick = () => { INSP.rid = b.dataset.rid; go("report"); });
  on("#inPrint", () => { const p = inspMine().find(y => y.id === INSP.rid); if (p) inspPrint(p); });
  if ($("#inInsp")){
    $("#dlgBody .in").oninput = inspGrab; $("#inTr").onchange = () => { $("#inTrF").hidden = !$("#inTr").checked; inspGrab(); };
    $("#inUnit").onchange = () => { const k = (lsGet(INSP_U) || {})[$("#inUnit").value.trim().toLowerCase()] || {}; $("#inPlate").value = k.plate || ""; $("#inJur").value = k.jur || "ON"; $("#inMake").value = k.make || ""; inspGrab(); };   // never leave the last truck's plate on another truck
    on("#inYard", () => { $("#inLoc").value = "201 Hymus Road, Toronto, ON"; inspGrab(); });
    on("#inGps", async e => { const b = e.currentTarget; b.disabled = true; const pos = await gpsNow(), a = pos ? await reverse(pos) : ""; b.disabled = false; if (!$("#inLoc")) return;
      if (a){ $("#inLoc").value = a.slice(0, 160); inspGrab(); } else inspErr("Couldn't get your location. Type it instead."); });
    on("#inNext1", () => { inspGrab(); const x = inspDr, t = inspParseT(x.at), o = Number(x.odo);
      if (!x.insp || !x.unit || !x.plate || !x.jur || !x.loc) return inspErr("Fill in the name, truck #, plate, province and location.");
      if (x.odo === "" || !Number.isInteger(o) || o < 0) return inspErr("Enter the odometer in whole kilometres.");
      if (!Number.isFinite(t) || t > Date.now() + 60e3 || Date.now() - t >= INSP_DAY) return inspErr("Enter when you inspected the vehicle, within the last 24 hours.");
      if (x.trailer && (!x.tPlate || !x.tJur)) return inspErr("Enter the trailer's plate and province.");
      const who = [x.unit, x.plate, x.jur, x.trailer, x.tUnit, x.tPlate, x.tJur].join("|");
      if (x.key && x.key !== who && (x.groups.length || x.def.length)){ if (!confirm("The vehicle changed. The walkaround ticks and defects will be cleared.")) return; x.groups = []; x.def = []; }
      x.key = who; x.rt = t; x.odo = o; go("form", 2); });
  }
  $("#dlgBody").querySelectorAll("[data-g]").forEach(c => c.onchange = () => { const i = +c.dataset.g; inspDr.groups = c.checked ? [...new Set([...inspDr.groups, i])] : inspDr.groups.filter(y => y !== i); inspSaveDr(); });
  $("#dlgBody").querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { inspDr.def.splice(+b.dataset.rm, 1); inspSaveDr(); inspDraw(); });
  on("#inPrev", () => go("form", INSP.step - 1));
  on("#inNext2", () => { if (inspDr.groups.length !== INSP_GROUPS.length) return inspErr("Check and tick all five groups first."); go("form", 3); });
  on("#inSend", e => inspSend(e.currentTarget));
  const addDf = () => { INSP.adding = true; inspDraw(); $("#inDF").scrollIntoView({block: "start"}); }; on("#inAdd", addDf); on("#inLater", addDf);
  on("#dfX", () => { INSP.adding = false; inspDraw(); });
  if ($("#dfP")){
    $("#dfP").onchange = () => { const s = INSP_S1.find(y => y[0] === +$("#dfP").value); $("#dfC").disabled = !s; $("#dfS").innerHTML = "";
      $("#dfC").innerHTML = s ? `<option value="">Choose the defect</option>` + [["minor", s[2]], ["major", s[3]]].map(([k, a]) => a.length ? `<optgroup label="${k.toUpperCase()}">${a.map((t, i) => `<option value="${k}:${i}">${esc(t)}</option>`).join("")}</optgroup>` : "").join("") : `<option value="">Choose a part first</option>`; };
    $("#dfC").onchange = () => { const m = /^major/.test($("#dfC").value); $("#dfS").innerHTML = !$("#dfC").value ? "" : m ? `<div class="in-st bad"><strong>⛔ <span>DO NOT OPERATE</span></strong><div>Major defect. It must be repaired before the vehicle is used.</div></div>` : `<div class="in-st warn"><strong>⚠️ <span>Minor defect</span></strong></div>`; };
    on("#dfOk", () => { const s = INSP_S1.find(y => y[0] === +$("#dfP").value), c = $("#dfC").value, det = $("#dfD").value.trim(); if (!s || !c || !det) return inspErr("Choose the part and the defect, then describe what you saw.");
      const [sev, i] = c.split(":"), def = {veh: $("#dfV") ? $("#dfV").value : "truck", part: s[0], comp: s[1], sev, ref: `S1-${s[0]}-${sev}-${+i + 1}`, text: s[sev === "minor" ? 2 : 3][+i], det};
      if (INSP.view === "form"){ inspDr.def.push(def); INSP.adding = false; inspSaveDr(); inspDraw(); return; }
      const p = inspMine().find(y => y.id === INSP.rid), t = inspParseT($("#dfT").value); if (!Number.isFinite(t) || t > Date.now() + 60e3 || t < p.r.rt - 60e3) return inspErr("Enter when it was found, after the inspection and not in the future.");
      const n = p.defs.reduce((a, d) => Math.max(a, d.n + 1), 0), id = p.id + "_a" + n, a = {k: "a", rid: p.id, rt: p.r.rt, n, t, rec: Date.now(), by: String(pfMyName() || p.r.insp).slice(0, 80), def}, q = [inspEq(Object.assign({}, p.r, {insp: a.by}), p.id, def, n, Date.now()), {col: "insp", id, d: a}];
      if (!inspQueue(q) || !inspKeep({[id]: Object.assign({id}, a)})){ lsSet(INSP_Q, inspQ().filter(y => !q.some(z => z.id === y.id))); return inspErr("This phone couldn't save the report. Free up some space, or use a paper form."); }
      INSP.adding = false; INSP.off = 0; inspDraw(true); inspFlush(); });
  }
}
// ---- Equipment list: "Serviced". For an inspection defect the repair is written on the report first, then the note goes.
async function eqDone(x){
  const m = /^(insp_(\d+)_[a-z0-9]+)_d(\d+)$/i.exec(x.id); let note = "";
  if (m){ note = prompt(`Mark "${x.name}" as repaired? It is recorded on the inspection report.\n\nWhat was done? (optional)`, ""); if (note === null) return; }
  else if (!confirm(`Mark "${x.name}" as serviced and remove this note?`)) return;
  let logged = true;
  try {
    if (m) try { await inspPut("insp", `${m[1]}_f${m[3]}`, {k: "f", rid: m[1], rt: +m[2], n: +m[3], o: x.u, u: window.firebase.auth().currentUser.uid, by: String(pfMyName() || "Office").slice(0, 80), t: Date.now(), note: note.trim().slice(0, 500), st: window.firebase.firestore.FieldValue.serverTimestamp()}); }
      catch(e){ if (!e || e.code !== "permission-denied") throw e; logged = false; }
    if (!logged){ toast("Couldn't record the repair on the report, so the note stays. The inspection rule isn't switched on in Firebase.", 5000); return; }
    await FB.db.collection("eq").doc(x.id).delete(); delete EQ.docs[x.id]; eqDraw(); toast("✓ Marked serviced", 2500);
  } catch(e){ toast("Couldn't remove it. Check your signal.", 3500); }
}
// ---- admin: reports live in the dashboard ("Vehicle inspections"), with every month of the last 24
function inspWatch(W, from, to, cb){
  if (W.un){ try { W.un(); } catch(e){} W.un = null; } W.docs = {}; W.ready = false; W.off = 0;
  if (!eqReady() || !isAdminNow()) return;
  W.un = FB.db.collection("insp").where("rt", ">=", from).where("rt", "<", to).onSnapshot(sn => { sn.docChanges().forEach(c => { if (c.type === "removed") delete W.docs[c.doc.id]; else W.docs[c.doc.id] = inspTidy(c.doc.id, c.doc.data()); }); W.ready = true; cb(); },
    e => { console.warn("[firebase insp]", e && e.code); W.un = null; W.off = Date.now(); cb(); });
}
const inspYm = (back = 0) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - back); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); };
function openInspReports(rid){
  if (!isAdminNow()) return; PG.armed = Date.now(); FB.want = true; if (!FB.db) fbStart();
  INSPA.rid = rid || ""; INSPA.q = ""; INSPA.filt = "all"; inspaMonth(rid ? (d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"))(new Date(+rid.split("_")[1])) : inspYm());
  const d = $("#dlg"); $("#dlgBody").innerHTML = `<h3 id="inspaMark">📋 Inspection reports</h3><div class="in" id="inspaBox"></div>`; if (!d.open) d.showModal(); inspaDraw();
}
function inspaMonth(ym){ INSPA.ym = ym; const [y, m] = ym.split("-").map(Number); inspWatch(INSPA, +new Date(y, m - 1, 1), +new Date(y, m, 1), () => { if ($("#inspaMark")) inspaDraw(); }); }
setInterval(() => { if ($("#inspaMark") && !INSPA.un && eqReady() && (!INSPA.off || Date.now() - INSPA.off > 60e3)) inspaMonth(INSPA.ym); else if (INSPA.un && !$("#inspaMark")){ INSPA.un(); INSPA.un = null; } }, 2000);
$("#dlg").addEventListener("close", () => { if ($("#inspaMark")) $("#dlgBody").innerHTML = ""; });
function inspaDraw(){
  const box = $("#inspaBox"); if (!box) return; const all = inspReports(INSPA.docs), p = INSPA.rid && all.find(x => x.id === INSPA.rid);
  if (INSPA.rid){
    box.innerHTML = `<div class="in-btns"><button type="button" class="btn" id="iaBack">‹ All reports</button>${p ? `<button type="button" class="btn" id="iaPrint">🖨 Print</button>` : ""}</div><div class="svc-card">${p ? inspBody(p) : INSPA.ready ? "That report wasn't found." : "Loading…"}</div>`;
    $("#iaBack").onclick = () => { INSPA.rid = ""; inspaDraw(); }; if (p) $("#iaPrint").onclick = () => inspPrint(p); return;
  }
  if (!$("#iaList")){
    box.innerHTML = `<div class="in-tools"><select id="iaM" aria-label="Month">${Array.from({length: INSP_MONTHS + 1}, (_, i) => { const k = inspYm(i); return `<option value="${k}">${new Date(k + "-15T12:00").toLocaleDateString("en-CA", {month: "long", year: "numeric"})}</option>`; }).join("")}</select>
      <input id="iaQ" type="search" placeholder="🔍 Search truck, plate or name" value="${esc(INSPA.q)}"></div>
      <div class="eq-chips">${[["all", "All"], ["major", "Major defects"], ["minor", "Minor defects"], ["none", "No defects"]].map(([k, n]) => `<button type="button" data-iaf="${k}">${n} <b></b></button>`).join("")}</div><div id="iaList"></div>`;
    $("#iaM").value = INSPA.ym; $("#iaM").onchange = () => { inspaMonth($("#iaM").value); inspaDraw(); }; $("#iaQ").oninput = () => { INSPA.q = $("#iaQ").value; inspaDraw(); };
    box.querySelectorAll("[data-iaf]").forEach(b => b.onclick = () => { INSPA.filt = b.dataset.iaf; inspaDraw(); });
  }
  const has = (x, f) => f === "all" || (f === "none" ? !x.defs.length : x.defs.some(d => d.sev === f)), q = INSPA.q.trim().toLowerCase();
  box.querySelectorAll("[data-iaf]").forEach(b => { const n = all.filter(x => has(x, b.dataset.iaf)).length; b.classList.toggle("on", b.dataset.iaf === INSPA.filt); b.querySelector("b").textContent = n || ""; });
  const L = all.filter(x => has(x, INSPA.filt) && (!q || [x.r.unit, x.r.plate, x.r.tUnit, x.r.tPlate, x.r.insp, x.r.by, x.r.loc].join(" ").toLowerCase().includes(q)));
  $("#iaList").innerHTML = L.map(x => { const t = inspTag(x); return `<button type="button" class="in-row ${t[0]}" data-ia="${esc(x.id)}"><span><strong>${esc(inspVeh(x.r, "truck"))} · ${esc(x.r.plate)}</strong><small>${esc(inspWhen(x.r.rt))} · ${esc(x.r.insp)}</small></span><span class="in-tag ${t[0]}">${t[1]}</span></button>`; }).join("")
    || `<p class="in-sub">${INSPA.off ? "Inspection reports aren't switched on yet (Firebase rule)." : !INSPA.ready ? "Loading…" : all.length ? "Nothing matches." : "No inspections this month."}</p>`;
  $("#iaList").querySelectorAll("[data-ia]").forEach(b => b.onclick = () => { INSPA.rid = b.dataset.ia; inspaDraw(); $("#dlg > .dlg").scrollTop = 0; });
}
function dashInspPaint(){
  const pane = $("#dashPane"), fr = $("#dashFrame"); if (!pane || pane.style.display === "none" || !fr || !isAdminNow()) return;
  let doc; try { doc = fr.contentDocument; } catch(e){ return; } const after = doc && (doc.getElementById("s-equip") || doc.getElementById("s-attention")); if (!after) return;
  let sec = doc.getElementById("s-insp");
  if (!sec){ sec = doc.createElement("section"); sec.id = "s-insp"; sec.className = "sec"; after.after(sec);
    sec.addEventListener("click", e => { const b = e.target.closest("[data-insp]"); if (b) openInspReports(b.dataset.insp); }); }
  const bc = doc.body.className, pick = /\bsvc-salt\b/.test(bc) ? "snow" : (/\bsvc-(disposal|commercial|services)\b/.exec(bc) || [])[1] || "all";
  const L = inspReports(INSPW.docs).filter(p => pick === "all" || p.r.sec === pick), col = {bad: ["#fce8e6", "#b3261e"], warn: ["#fef3e0", "#9a4d00"], good: ["#e6f4ea", "#137333"]};
  const html = `<div class="sec-h"><h2>📋 Vehicle inspections</h2><small style="color:var(--muted)">Last 7 days${L.length ? " · " + L.length : ""}</small></div><div class="sec">${L.slice(0, 6).map(p => { const t = inspTag(p), c = col[t[0]];
      return `<div class="flag" data-insp="${esc(p.id)}" role="button" tabindex="0" style="cursor:pointer"><span class="ic" style="background:${c[0]};font-size:20px">📋</span><div style="flex:1;min-width:0"><b>${esc(inspVeh(p.r, "truck"))} <span style="font-size:12px;font-weight:700;padding:2px 8px;border-radius:999px;background:${c[0]};color:${c[1]}">${t[1]}</span></b><div><small>${esc(p.r.plate)} · ${esc(p.r.insp)} · ${esc(inspWhen(p.r.rt))}</small></div></div></div>`; }).join("")
      || `<div class="flag" style="cursor:default"><span class="ic" style="background:#eef1f5;font-size:20px">📋</span><div><b>${INSPW.off ? "Inspection reports aren't switched on yet (Firebase rule)" : INSPW.ready ? "No inspections in the last 7 days" : "Connecting…"}</b></div></div>`}
    <button type="button" data-insp="" style="margin-top:8px;font:600 14px Inter,sans-serif;padding:10px 14px;border-radius:10px;border:1px solid #1D3F8C;color:#1D3F8C;background:var(--card);cursor:pointer">All inspection reports (24 months)</button></div>`;
  if (sec._h !== html){ sec.innerHTML = html; sec._h = html; }
}
setInterval(() => { const p = $("#dashPane"); if (p && p.style.display !== "none" && isAdminNow()){ if (!INSPW.un && eqReady() && (!INSPW.off || Date.now() - INSPW.off > 60e3)) inspWatch(INSPW, Date.now() - 7 * INSP_DAY, Date.now() + 2 * INSP_DAY, dashInspPaint); dashInspPaint(); }
  else if (INSPW.un){ INSPW.un(); INSPW.un = null; } }, 2000);

// 🔧 Mechanics (chosen by the office on the Equipment page): an employee PIN that sees everyone's Equipment notes and can mark them serviced.
// Firestore "mech/{phone id}" {n: name, by, t}, written by admins only. It belongs to the phone and the name together, so someone else signing in on it gets nothing extra.
const MECH = {me: false, un: null, off: 0, docs: {}, aun: null, aoff: 0, ready: false};
const eqAll = () => isAdminNow() || (MECH.me && !!(ACCESS && ACCESS.role === "crew"));
function mechListen(){ if (MECH.un || !eqReady() || !inspCan() || (MECH.off && Date.now() - MECH.off < 60e3)) return;
  MECH.un = FB.db.collection("mech").doc(window.firebase.auth().currentUser.uid).onSnapshot(s => { const x = s.exists ? s.data() : null, k = pfKey(pfMyName()); MECH.me = !!(x && k && pfKey(x.n) === k); },
    e => { console.warn("[firebase mech]", e && e.code); MECH.un = null; MECH.off = Date.now(); MECH.me = false; }); }
function openMechanics(){
  if (!isAdminNow()) return; PG.armed = Date.now(); FB.want = true; if (!FB.db) fbStart();
  const d = $("#dlg"); $("#dlgBody").innerHTML = `<h3 id="mechMark">👷 Mechanics</h3><div class="in"><button type="button" class="btn" id="mechBack">‹ Equipment</button>
    <p>Tick the employees who fix vehicles. They see every Equipment note and can mark it serviced, using their own PIN.</p><div id="mechList"></div>
    <p class="in-sub">Someone missing? Ask them to open ☰ › Equipment on their phone once.</p></div>`;
  if (!d.open) d.showModal(); $("#mechBack").onclick = () => openEquipment(); mechWatch(); mechDraw();
}
function mechWatch(){ if (!eqReady() || !isAdminNow()) return; tmListen();
  if (!MECH.aun && (!MECH.aoff || Date.now() - MECH.aoff > 60e3)) MECH.aun = FB.db.collection("mech").onSnapshot(sn => { sn.docChanges().forEach(c => { if (c.type === "removed") delete MECH.docs[c.doc.id]; else MECH.docs[c.doc.id] = c.doc.data(); }); MECH.ready = true; MECH.aoff = 0; mechDraw(); },
    e => { console.warn("[firebase mech]", e && e.code); MECH.aun = null; MECH.aoff = Date.now(); mechDraw(); }); }
function mechPeople(){ const by = {}, add = (id, n, on) => { const k = pfKey(n); if (!k) return; const p = by[k] = by[k] || {k, n: String(n).split(" · ")[0].trim(), ids: new Set(), on: new Set()}; p.ids.add(id); if (on) p.on.add(id); };
  Object.entries(TM.docs).forEach(([id, x]) => { if (x && !/^(admin|guest)$/.test(x.g || "") && !/\(admin\)\s*$/i.test(x.n || "")) add(id, x.n, false); });
  Object.entries(MECH.docs).forEach(([id, x]) => add(id, x.n, true));
  return Object.values(by).sort((a, b) => (b.on.size > 0) - (a.on.size > 0) || a.n.localeCompare(b.n)); }
let mechBusy = false;
function mechDraw(){ const box = $("#mechList"); if (!box || mechBusy) return; const L = mechPeople(), live = MECH.ready && !MECH.aoff;
  const html = !live ? `<p class="in-sub">${MECH.aoff ? "Mechanics aren't switched on yet (Firebase rule)." : "Loading…"}</p>` : L.map(p => { const all = p.on.size === p.ids.size;
    return `<label class="in-grp"><input type="checkbox" data-mech="${esc(p.k)}"${all ? " checked" : ""}><span><strong class="pf-skip">${esc(p.n)}</strong>${all ? "<small>Mechanic</small>" : p.on.size ? "<small>Signed in on a new phone. Tick again to give it access.</small>" : ""}</span></label>`; }).join("") || `<p class="in-sub">No employees yet.</p>`;
  if (box._h === html) return; box._h = html; box.innerHTML = html;
  box.querySelectorAll("[data-mech]").forEach(c => c.onchange = async () => { const p = mechPeople().find(x => x.k === c.dataset.mech), u = window.firebase.auth().currentUser; if (!p || !u) return;
    mechBusy = true; c.disabled = true; const col = FB.db.collection("mech");
    try { if (c.checked) for (const id of p.ids){ if (!p.on.has(id)) await col.doc(id).set({n: p.n.slice(0, 80), by: String(pfMyName() || "Office").slice(0, 80), t: Date.now()}); } else for (const id of p.on) await col.doc(id).delete();
      toast(c.checked ? p.n + " is now a mechanic" : p.n + " is no longer a mechanic", 3000); }
    catch(e){ toast(e && e.code === "permission-denied" ? "Mechanics aren't switched on yet (Firebase rule)." : "Couldn't change that. Check your signal.", 3500); }
    mechBusy = false; box._h = ""; mechDraw(); });
}
setInterval(() => { mechListen(); if ($("#eqMark") && inspCan() && eqReady() && !TM.beat) tmPush();   // so the office can find this phone in the list
  if ($("#mechMark")){ if (!FB.db) fbStart(); mechWatch(); mechDraw(); } }, 2000);

// Opening a share link (#map=...) loads that map as a separate copy
window.addEventListener("hashchange", () => { if (/^#map=/.test(location.hash)) location.reload(); });
(async function init(){
  const m = location.hash.match(/^#map=([\w-]+)/);
  if (m && "DecompressionStream" in window){
    try {
      const b = atob(m[1].replace(/-/g, "+").replace(/_/g, "/")); const u8 = Uint8Array.from(b, c => c.charCodeAt(0));
      const ds = new Blob([u8]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      const shared = normalize(JSON.parse(await new Response(ds).text()));
      const local = lsGet("routemaps:" + shared.id);
      S = (local && (local.savedAt||0) > (shared.savedAt||0)) ? normalize(local) : shared;
      history.replaceState(null, "", location.pathname + location.search);
      save(); map.setView([S.view.lat, S.view.lng], S.view.z);
    } catch(e){ toast("That share link couldn't be opened"); }
  }
  if (/^https?:/.test(location.protocol) && !window.EMBEDDED_MAP && !m && !lsGet("routemaps:last")){
    S.title = "SALT Route Maps"; S.lists = []; }
  applyLayout(); applyRole(); applyCrew();
  if (S.lists.length === 1){ ui.openList = S.lists[0].id; }
  render();
  if (S.lists.length === 1) fitList(S.lists[0]);
  if (navigator.geolocation){
    const st = await locState(), later = lsGet("routemaps:locLater") || 0;
    if (st !== "granted" && Date.now() - later > 864e5 && window.__SECTION !== "services") setTimeout(() => {
      if ($("#dlg").open) return;
      if (st === "denied"){ lsSet("routemaps:locLater", Date.now()); locHelp(); } else askLocation(false);
    }, 700);
  }
  initCrew(); if (ADMIN && logUrl() && Date.now() - (lsGet("routemaps:runsSheetAt") || 0) > 12 * 36e5) setTimeout(() => updateRunsSheet(true), 20000);   // keep the sheet's Runs tab fresh
// 🧰 East-West Services → Service: a plain "submit work" page instead of the map (Firestore "svc").
// Crew see what they've sent; admins see everyone's, newest first, grouped by day.
const SVC = {docs: {}, un: [], off: 0};
function svcStop(){ SVC.un.forEach(f => { try { f(); } catch(e){} }); SVC.un = []; }
function svcListen(){ if (SVC.un.length || !FB.db) return;
  const col = FB.db.collection("svc"), u = window.firebase.auth().currentUser; if (!u) return;
  const take = sn => { sn.docChanges().forEach(c => { if (c.type === "removed") delete SVC.docs[c.doc.id]; else SVC.docs[c.doc.id] = Object.assign({id: c.doc.id}, c.doc.data()); }); svcDraw(); };
  const err = e => { console.warn("[firebase svc]", e && e.code); svcStop(); if (e && e.code === "permission-denied"){ SVC.off = Date.now(); svcDraw(); } };
  SVC.un.push(isAdminNow() ? col.where("t", ">=", Date.now() - 60 * 864e5).onSnapshot(take, err) : col.where("u", "==", u.uid).onSnapshot(take, err));
}
function svcDraw(){
  const box = $("#svcList"); if (!box) return;
  const adm = isAdminNow(), q = (($("#svcQ") || {}).value || "").trim().toLowerCase();
  const L = Object.values(SVC.docs).filter(x => x && x.t > Date.now() - 60 * 864e5 && (!q || ((x.name || "") + " " + (x.desc || "") + " " + (x.by || "")).toLowerCase().includes(q))).sort((a, b) => b.t - a.t);
  const fmtD = t => { const x = new Date(t), td = new Date(), y = new Date(); y.setDate(y.getDate() - 1);
    return x.toDateString() === td.toDateString() ? "Today" : x.toDateString() === y.toDateString() ? "Yesterday" : x.toLocaleDateString("en-US", {weekday: "long", month: "short", day: "numeric"}); };
  let day = "", h = "";
  L.forEach(x => { const dd = fmtD(x.t); if (dd !== day){ day = dd; h += `<div class="bul-day">${esc(dd)}</div>`; }
    h += `<div class="bul-card"><div class="bul-top"><b>${esc(adm ? (x.by || "Crew") : x.name || "")}</b><span class="bul-time">${esc(new Date(x.t).toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit"}))}</span></div>
      ${adm ? `<div class="bul-title">${esc(x.name || "")}</div>` : ""}<div class="bul-msg">${esc(x.desc || "")}</div>
      ${adm ? `<div style="text-align:right;margin-top:6px"><button type="button" class="btn" data-svcdel="${esc(x.id)}" style="font-size:13px;padding:4px 10px;color:var(--danger)">Delete</button></div>` : ""}</div>`; });
  box.innerHTML = h || `<p style="color:#6b7385;text-align:center;margin:20px 0">${SVC.off ? "Work submissions aren't switched on yet. Ask the office." : !FB.on ? "Connecting…" : q ? "Nothing matches." : adm ? "No work submitted in the last 60 days." : "Work you submit shows here."}</p>`;
  box.querySelectorAll("[data-svcdel]").forEach(b => b.onclick = async () => { if (!confirm("Delete this work entry? This can't be undone.")) return;
    try { await FB.db.collection("svc").doc(b.dataset.svcdel).delete(); } catch(e){ toast("Couldn't delete. Check your signal.", 3500); } });
}
if (window.__SECTION === "services"){
  { const t = document.createElement("div"); t.id = "svcTitle"; t.textContent = "🧰 East-West Services"; const bar = $("#mapBar"); if (bar) bar.appendChild(t); }
  { const ph = $("#pxHome"); if (ph) ph.textContent = "🧰 Service"; }
  const pane = document.createElement("section"); pane.id = "svcPane";
  pane.innerHTML = `<div class="svc-wrap"><div class="svc-card"><h3>🧰 Submit work</h3>
      <label for="svcName">Title</label><input id="svcName" maxlength="120" autocomplete="off" placeholder="What job? (e.g. Fence repair – 12 Elm St)">
      <label for="svcDesc">Description</label><textarea id="svcDesc" maxlength="2000" placeholder="What did you do?"></textarea>
      <button type="button" class="btn primary svc-go" id="svcGo">✓ Submit work</button><p id="svcMsg" style="min-height:18px;margin:8px 0 0;color:#6b7385;font-size:14px"></p></div>
    <div class="svc-h"><h4 id="svcListH">${isAdminNow() ? "📋 Work submitted by the crew" : "📋 Your submitted work"}</h4></div>
    ${isAdminNow() ? `<input id="svcQ" type="search" placeholder="🔍 Search name, title or description" style="width:100%;box-sizing:border-box;font-size:16px;padding:10px 12px;border:1px solid var(--line);border-radius:12px;margin:4px 0 6px">` : ""}
    <div id="svcList"></div></div>`;
  $("#app").appendChild(pane);
  const nm = $("#svcName"), ds = $("#svcDesc"), go = $("#svcGo");
  const upd = () => { go.disabled = false; };
  nm.oninput = upd; ds.oninput = upd; if ($("#svcQ")) $("#svcQ").oninput = svcDraw;
  go.onclick = async () => {
    if (!nm.value.trim() || !ds.value.trim()){ $("#svcMsg").textContent = !nm.value.trim() ? "Add a title first." : "Add a description first."; (!nm.value.trim() ? nm : ds).focus(); return; }
    if (!FB.db) try { fbStart(); } catch(e){}
    const u = window.firebase && window.firebase.auth && window.firebase.auth().currentUser;
    if (!FB.db || !u){ $("#svcMsg").textContent = "Still connecting… try again in a few seconds."; return; }
    go.disabled = true; $("#svcMsg").textContent = "Sending…";
    const doc = {u: u.uid, by: String(pfMyName() || (isAdminNow() ? "Office" : "Crew")).slice(0, 80), name: nm.value.trim().slice(0, 120), desc: ds.value.trim().slice(0, 2000), t: Date.now()};
    try { const ref = await FB.db.collection("svc").add(doc); SVC.docs[ref.id] = Object.assign({id: ref.id}, doc);
      nm.value = ""; ds.value = ""; $("#svcMsg").textContent = ""; toast("✓ Work submitted", 3000); svcDraw(); }
    catch(e){ $("#svcMsg").textContent = e && e.code === "permission-denied" ? "Work submissions aren't switched on yet. Ask the office." : "Couldn't send. Check your signal and try again."; }
    upd();
  };
  svcDraw();
  setInterval(() => { if (FB.db && FB.on && (!SVC.off || Date.now() - SVC.off > 600e3)) svcListen(); }, 3000);
}
registerSW(); setTimeout(flushLog, 3000); try { initPush(); } catch(e){}
  if (!window.EMBEDDED_MAP && !lsGet("routemaps:seen")){ lsSet("routemaps:seen", 1); toast("Tip: File → Import brings in a Google Takeout CSV or KML", 5000); }
})();
});
