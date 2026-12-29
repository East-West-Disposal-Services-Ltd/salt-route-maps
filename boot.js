
// Hosted site: every run is encrypted with its own key (runs.enc).
// Admin password opens keys.enc (all keys). Drivers sign in with their PIN; the office's Google Sheet
// (Apps Script) checks it and returns the keys for only the runs assigned to them right now.
(async function(){
  const run = () => { try { return window.__appMain(); } finally { window.__bootDone(); } };
  const ok = window.crypto && crypto.subtle && "DecompressionStream" in window;
  if (window.EMBEDDED_MAP || /[#&]map=/.test(location.hash) || !/^https?:/.test(location.protocol) || !ok) return run();
  const b64d = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  const gunzip = async buf => JSON.parse(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
  async function decPw(buf, pw){
    try {
      if (new TextDecoder().decode(buf.slice(0, 6)) !== "RMENC1") return null;
      const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
      const key = await crypto.subtle.deriveKey({name: "PBKDF2", salt: buf.slice(6, 22), iterations: 200000, hash: "SHA-256"}, base, {name: "AES-GCM", length: 256}, false, ["decrypt"]);
      return await gunzip(await crypto.subtle.decrypt({name: "AES-GCM", iv: buf.slice(22, 34)}, key, buf.slice(34)));
    } catch(e){ return null; }
  }
  async function decRaw(b64, keyB64){
    try {
      const buf = b64d(b64), key = await crypto.subtle.importKey("raw", b64d(keyB64), "AES-GCM", false, ["decrypt"]);
      return await gunzip(await crypto.subtle.decrypt({name: "AES-GCM", iv: buf.slice(0, 12)}, key, buf.slice(12)));
    } catch(e){ return null; }
  }
  const getJSON = async f => { const r = await fetch(f, {cache: "no-cache"}); if (!r.ok) throw new Error(f); return r.json(); };
  // ⚡ Fast start: the passcode screen shows right away. The routes (runs.enc) come from the copy saved on this phone and
  // are checked for a newer version in the background; the first time, they download while the passcode is being typed.
  // Site-map pictures are a separate file (sitemaps.bin) that loads after the map is up.
  const DC = "rm-data-v1";
  const cGet = async (n, bin) => { try { const r = await (await caches.open(DC)).match(n, {ignoreSearch: true}); return r ? (bin ? await r.arrayBuffer() : await r.text()) : null; } catch(e){ return null; } };
  const cPut = async (n, body) => { try { await (await caches.open(DC)).put(n, new Response(body)); } catch(e){} };
  const netText = n => fetch(n, {cache: "no-cache"}).then(r => { if (!r.ok) throw new Error(n); return r.text(); });
  let meta, runs = null, runsUsed = false;
  {
    const mc = await cGet("meta.json"), mn = netText("meta.json").then(t => { cPut("meta.json", t); return t; });
    try { meta = JSON.parse(mc || await mn); if (mc) mn.catch(() => {}); }
    catch(e){
      try { const d = await getJSON("routes.json"); window.__FROM_SITE = true; window.EMBEDDED_MAP = d.map; window.EMBEDDED_SITEMAPS = d.sm || {}; } catch(e2){}
      return run();
    }
  }
  const runsReady = (async () => {
    const rc = await cGet("runs.enc"), rn = netText("runs.enc");
    if (rc){
      try { runs = JSON.parse(rc); } catch(e){ runs = null; }
      if (runs){
        rn.then(async t => { if (t === rc) return; await cPut("runs.enc", t);   // saved first, so the reload opens the new routes
          if (!runsUsed){ try { runs = JSON.parse(t); } catch(e){} } else if (window.__routesUpdated) window.__routesUpdated(); else window.__routesPending = true; }).catch(() => {});
        return;
      }
    }
    const t = await rn; runs = JSON.parse(t); cPut("runs.enc", t);
  })();
  runsReady.catch(() => {});
  const api = window.__rmApi = async (body, ms = 15000) => {
    const url = meta.config && meta.config.logUrl; if (!url) throw new Error("no server");
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    try { const r = await fetch(url, {method: "POST", headers: {"Content-Type": "text/plain;charset=utf-8"}, body: JSON.stringify(body), signal: c.signal}); return await r.json(); }
    finally { clearTimeout(t); }
  };
  const store = v => { try { v ? localStorage.setItem("routemaps:access", JSON.stringify(v)) : localStorage.removeItem("routemaps:access"); } catch(e){} };
  // v2 runs.enc: each run has a header + one locked piece per stop, so the office can share single properties.
  // Piece keys come from the run key: HMAC-SHA256(runKey, "head") and HMAC-SHA256(runKey, "stop:<n>").
  const subKey = window.__rmSubKey = async (keyB64, label) => {
    const k = await crypto.subtle.importKey("raw", b64d(keyB64), {name: "HMAC", hash: "SHA-256"}, false, ["sign"]);
    const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(label)));
    let s = ""; sig.forEach(c => s += String.fromCharCode(c)); return btoa(s);
  };
  async function openRun(id, k, admin){
    const r = runs.runs[id]; if (!r || !k) return null;
    if (typeof k === "object" && k.k){                      // some properties only, on a site published the old way: open the run, keep just those stops
      const o = await openRun(id, k.k, admin); if (!o) return null;
      const only = new Set((k.only || []).map(String)), num = (p, i) => { const m = /^#\s*(\d+)/.exec(p.note || ""); return m ? m[1] : (p.stopNo || String(i + 1)); };
      o.list.places = o.list.places.map((p, i) => ({...p, stopNo: num(p, i)})).filter(p => only.has(p.stopNo));
      return o.list.places.length ? o : null;
    }
    if (typeof r === "string") return typeof k === "string" ? decRaw(r, k) : null;           // v1 file (whole run, one key)
    const full = typeof k === "string";
    const head = await decRaw(r.h, full ? await subKey(k, "head") : k.h); if (!head) return null;
    const list = head.list, sm = {}, smk = {}; list.places = [];
    const parts = await Promise.all(r.s.map(async ([num, blob]) => {
      const sk = full ? await subKey(k, "stop:" + num) : (k.s || {})[num];
      return sk ? decRaw(blob, sk) : null;
    }));
    parts.forEach((o, i) => { if (!o) return; o.places.forEach(p => { if (admin) delete p.stopNo; list.places.push(p); }); Object.assign(sm, o.sm || {}); Object.assign(smk, o.smk || {}); });
    if (!full && !list.places.length) return null;
    return {list, sm, smk};
  }
  async function openWith(access){
    if (!runs){ const st = document.querySelector("#unlock #ulErr"); if (st){ st.style.color = "#5f6368"; st.textContent = "Loading the routes… The first time on a phone this can take a little while."; } }
    try { await runsReady; } catch(e){}
    if (!runs){ try { runs = JSON.parse(await netText("runs.enc")); } catch(e){ runs = {v: 2, order: [], runs: {}}; } }
    runsUsed = true;
    const lists = [], sm = {}, smk = {};
    window.__RUNS_V = runs.v || 1;
    for (const id of runs.order){
      const o = await openRun(id, access.keys[id], access.role === "admin"); if (!o) continue;
      lists.push(o.list); Object.assign(sm, o.sm || {}); Object.assign(smk, o.smk || {});
    }
    window.__FROM_SITE = true; window.__ACCESS = access;
    window.EMBEDDED_MAP = {...meta, lists}; window.__SNOW_MAP = window.EMBEDDED_MAP;
    window.EMBEDDED_SITEMAPS = sm;
    window.__smReady = Object.keys(smk).length ? loadSiteMaps(smk, sm) : Promise.resolve(true);
    return true;
  }
  // 📄 sitemaps.bin: "RMSM1" + header length (4 bytes) + header {id: [offset, length]} + the pictures, each locked with its own key.
  // A picture's key sits inside the locked stop that uses it, so people only see site maps for stops they were given.
  async function loadSiteMaps(smk, into){
    const apply = async buf => {
      try {
        const u8 = new Uint8Array(buf); if (new TextDecoder().decode(u8.slice(0, 5)) !== "RMSM1") return false;
        const hl = new DataView(buf).getUint32(5, true), idx = JSON.parse(new TextDecoder().decode(u8.slice(9, 9 + hl))), base = 9 + hl;
        await Promise.all(Object.entries(smk).map(async ([id, kb]) => { const e = idx[id]; if (!e) return;
          try {
            const key = await crypto.subtle.importKey("raw", b64d(kb), "AES-GCM", false, ["decrypt"]);
            const pt = new Uint8Array(await crypto.subtle.decrypt({name: "AES-GCM", iv: new Uint8Array(12)}, key, u8.slice(base + e[0], base + e[0] + e[1])));
            const nl = pt.indexOf(10), mime = new TextDecoder().decode(pt.slice(0, nl)), body = pt.slice(nl + 1);
            into[id] = mime === "text/x-raw" ? new TextDecoder().decode(body)
              : await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => res(""); fr.readAsDataURL(new Blob([body], {type: mime})); });
          } catch(e){} }));
        if (window.__smRefresh) try { window.__smRefresh(); } catch(e){}
        return true;
      } catch(e){ return false; }
    };
    const same = async (a, b) => { if (!a || !b || a.byteLength !== b.byteLength) return false;
      const [x, y] = await Promise.all([crypto.subtle.digest("SHA-256", a), crypto.subtle.digest("SHA-256", b)]);
      return new Uint8Array(x).every((v, i) => v === new Uint8Array(y)[i]); };
    const cached = await cGet("sitemaps.bin", true);
    const net = fetch("sitemaps.bin", {cache: "no-cache"}).then(r => r.ok ? r.arrayBuffer() : null).catch(() => null);
    if (cached){ const ok = await apply(cached); net.then(async b => { if (b && !(await same(b, cached))){ cPut("sitemaps.bin", b); apply(b); } }); return ok; }
    const b = await net; if (!b) return false; cPut("sitemaps.bin", b); return apply(b);
  }
  async function adminOpen(pw){
    try {
      let r = null;
      for (let n = 0; n < 3 && !(r && r.ok); n++){ try { r = await fetch("keys.enc", {cache: "no-cache"}); } catch(e){ r = null; } if (!(r && r.ok)) await new Promise(z => setTimeout(z, 1200)); }
      if (!r || !r.ok) return null;   // no connection (not a wrong password)
      const o = await decPw(new Uint8Array(await r.arrayBuffer()), pw); if (!o) return false;
      window.__ADMIN_PW = pw;
      return openWith({role: "admin", name: "Admin", keys: o.keys, logKey: o.logKey, signedAt: Date.now()});
    } catch(e){ return false; }
  }
  // Ask the office sheet which runs this PIN may see right now.
  const device = () => { const u = navigator.userAgent;
    const os = /Android/i.test(u) ? "Android" : /iPhone|iPad/i.test(u) ? "iPhone" : /Windows/i.test(u) ? "Windows" : /Mac/i.test(u) ? "Mac" : "Other";
    const br = /SamsungBrowser/i.test(u) ? "Samsung Internet" : /Edg\//i.test(u) ? "Edge" : /CriOS|Chrome/i.test(u) ? "Chrome" : /Safari/i.test(u) ? "Safari" : /Firefox/i.test(u) ? "Firefox" : "Browser";
    return os + " · " + br; };
  // Up to 3 tries (15s, 25s, 30s) so a slow signal or the office script waking up doesn't stop a sign-in; onTry(n) lets the screen say "Still connecting…"
  async function driverLogin(pin, how, onTry, once){
    const waits = once ? [15000] : [15000, 25000, 30000];
    for (let n = 0; n < waits.length; n++){
      if (n){ onTry && onTry(n); await new Promise(r => setTimeout(r, 1500)); }
      try { const j = await api({action: "login", pin, log: how, device: device()}, waits[n]); if (j && typeof j === "object") return j; } catch(e){}
    }
    return null;
  }
  const wantAdmin = /[#&]admin\b/.test(location.hash);
  const clearHash = () => history.replaceState(null, "", location.pathname + location.search);
  const box = document.createElement("div"); box.id = "unlock";
  box.style.cssText = "position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:20px;background:#eef1f5;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#202124";
  const field = 'width:100%;box-sizing:border-box;font-size:20px;padding:12px 14px;border:1px solid #c4c7cc;border-radius:10px';
  const btn = 'width:100%;font-size:18px;padding:12px;border:0;border-radius:10px;background:#1a73e8;color:#fff;font-weight:600;margin-top:12px;cursor:pointer';
  const card = inner => `<div style="background:#fff;border-radius:16px;padding:26px 22px;max-width:380px;width:100%;box-shadow:0 10px 40px rgba(0,0,0,.18);text-align:center">${inner}</div>`;
  const brand = `<img src="icon-192.png" alt="" style="width:64px;height:64px;border-radius:14px"><h2 style="margin:8px 0 4px;font-size:22px">East-West Services</h2>`;
  // ---------- "Add to Home Screen" under the sign-in button: one tap on Android, a short how-to on iPhone ----------
  const isStandalone = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) || window.__installed || (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  const installBtn = () => isStandalone() ? "" : `<button type="button" id="ulInstall" style="display:block;width:100%;margin-top:12px;padding:12px;border-radius:12px;border:1.5px solid #d93025;background:#d93025;color:#fff;font:600 17px system-ui;cursor:pointer">📲 Add to Home Screen</button><div id="ulInstallHelp" style="display:none;text-align:left;margin-top:10px;padding:12px;border-radius:12px;background:#e8f0fe;color:#1f2430;font-size:15px;line-height:1.45"></div>`;
  function wireInstall(){
    const b = box.querySelector("#ulInstall"), help = box.querySelector("#ulInstallHelp"); if (!b) return;
    b.onclick = async () => {
      const ev = window.__installEvt;
      if (ev){ try { ev.prompt(); const r = await ev.userChoice; if (r && r.outcome === "accepted"){ window.__installEvt = null; b.textContent = "✓ Added to your home screen"; b.disabled = true; help.style.display = "none"; return; } } catch(e){} }
      const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), chromeIos = /CriOS/.test(ua);
      help.innerHTML = ios
        ? (chromeIos ? "<b>On iPhone (Chrome):</b><br>1. Tap the <b>Share</b> button <b>⬆</b> at the top right.<br>2. Tap <b>Add to Home Screen</b>.<br>3. Tap <b>Add</b>."
                     : "<b>On iPhone (Safari):</b><br>1. Tap the <b>Share</b> button <b>⬆</b> at the bottom of the screen.<br>2. Scroll down and tap <b>Add to Home Screen</b>.<br>3. Tap <b>Add</b>.")
        : "<b>On Android:</b><br>1. Tap the <b>⋮</b> menu at the top right of the browser.<br>2. Tap <b>Add to Home screen</b> (or <b>Install app</b>).<br>3. Tap <b>Add</b> / <b>Install</b>.";
      help.style.display = "block";
    };
  }
  const langLink = () => `<a href="#" id="ulLang" style="display:inline-block;margin-top:14px;color:#5f6368;font-size:15px;text-decoration:none">${window.__LANG === "es" ? "English" : "Español " + window.__flagMX}</a>`;
  const wireLang = () => { const ll = box.querySelector("#ulLang"); if (ll) ll.onclick = e => { e.preventDefault(); window.__setLang(window.__LANG === "es" ? "en" : "es"); }; };

  // ---------- after signing in: pick which part of East-West to open (one passcode works for all of them) ----------
  function chooser(){
    const who = (window.__ACCESS && window.__ACCESS.name) || "";
    const sec = (id, icon, name, sub, ready) => `<button type="button" data-sec="${id}" style="display:flex;align-items:center;gap:14px;width:100%;text-align:left;margin-top:12px;padding:14px 16px;border-radius:14px;border:1.5px solid ${ready ? "#1a73e8" : "#dadce0"};background:${ready ? "#1a73e8" : "#f8f9fa"};color:${ready ? "#fff" : "#5f6368"};cursor:pointer;font:inherit">
        <span style="font-size:30px;line-height:1">${icon}</span><span><b style="font-size:18px;display:block">${name}</b><small style="opacity:.85">${sub}</small></span></button>`;
    box.innerHTML = card(`${brand}<p style="margin:0 0 4px;color:#5f6368">${who ? "Signed in as <b>" + esc0(who) + "</b>" : ""}</p>
      ${sec("snow", "❄️", "East-West Snow", "Salt runs, Drive mode, site maps", true)}
      ${sec("disposal", "🚛", "East-West Disposal", "Today's sales orders", true)}
      ${sec("commercial", "🗑️", "East-West Commercial", "Garbage routes · M-F and MP M-S", true)}
      ${sec("services", "🧰", "East-West Services", "Clock, time card, submit work", true)}
      <p id="secMsg" style="color:#5f6368;min-height:22px;margin:12px 0 0;font-size:14px"></p>${installBtn()}${langLink()}`);
    wireLang(); wireInstall();
    box.querySelectorAll("[data-sec]").forEach(b => b.onclick = () => {
      if (b.dataset.sec === "snow"){ box.remove(); run(); return; }
      if (b.dataset.sec === "disposal") return openDisposal(b);
      if (b.dataset.sec === "commercial") return openCommercial(b);
      if (b.dataset.sec === "services"){ window.__SECTION = "services"; document.body.classList.add("sec-nosalt", "sec-services");
        window.EMBEDDED_MAP = {...meta, id: "services", title: "East-West Services", savedAt: Date.now(), publishedAt: 0, showLines: false, lists: []}; window.EMBEDDED_SITEMAPS = {};
        box.remove(); run(); return; }
    });
    if (/^#live/.test(location.hash) && window.__ACCESS && window.__ACCESS.role === "admin"){ box.remove(); run(); return; }
    if (!box.isConnected) document.body.appendChild(box);
    window.__bootDone();
  }
  // Pins the office moved in Disposal / Commercial: published fixes from the script, plus (admin) ones moved here but not yet published
  const pinKey = a => String(a || "").toLowerCase().replace(/\s+/g, " ").trim();
  window.__pinKey = pinKey;
  const pinFix = (places, j, admin) => {
    let pend = {}; if (admin) try { pend = JSON.parse(localStorage.getItem("routemaps:pinfixPending")) || {}; } catch(e){}
    const fix = Object.assign({}, (j && j.pinFix) || {}, pend);
    places.forEach(p => { const v = fix[p.pinKey]; if (v && isFinite(v[0]) && isFinite(v[1])){ p.lat = +v[0]; p.lng = +v[1]; } });
    return places;
  };
  // East-West Disposal: today's orders from dispatch (all of them for the admin, only their own for a driver or helper)
  window.__dispMap = (j, admin) => {
    const date = j.date || new Date().toISOString().slice(0, 10), nice = new Date(date + "T12:00:00").toLocaleDateString([], {weekday: "short", month: "short", day: "numeric"});
    const orders = (j.orders || []).slice().sort((a, b) => (+a.pin || 999) - (+b.pin || 999));
    const places = orders.map(o => ({id: "o" + o.id, name: o.customer || o.address, address: o.address || "", sitemap: "", smimg: "",
      note: "#" + (o.pin || "?") + " - " + (o.memo || "") + (o.crossroads ? " · Crossroads: " + o.crossroads : "") + (o.bin ? " · Bin " + o.bin : "")
        + (admin ? " · 👤 " + (o.driver || "Not assigned") + (o.status === "check" ? " (⚠️ check)" : "") : ""),
      lat: o.lat == null || o.lat === "" ? null : +o.lat, lng: o.lng == null || o.lng === "" ? null : +o.lng, stopNo: String(o.pin || ""), pinKey: pinKey(o.address || o.customer)}));
    pinFix(places, j, admin);
    return {...meta, id: "disposal-" + date, title: "East-West Disposal", savedAt: Date.now(), showLines: false,
      lists: [{id: "disp-" + date, name: "Disposal · " + nice, color: "#e8710a", visible: true, places}]};
  };
  // East-West Commercial: one list per route, grouped M-F (Monday–Friday) and MP M-S (MP Monday–Saturday)
  window.__commMap = (j, admin) => {
    const lists = (j.routes || []).map((r, i) => ({id: "comm-" + r.num.replace(/\W+/g, "") + "-" + (r.date || j.date || ""), name: r.name, group: r.group, driver: r.driver || "",
      color: r.group === "M-F" ? COMM_COLORS[i % COMM_COLORS.length] : COMM_MP[i % COMM_MP.length], visible: true,
      places: (r.stops || []).map((st, k) => ({id: "c" + r.num + "-" + (st.order || k + 1) + "-" + k, name: st.address, address: st.customer || "", sitemap: "", smimg: "",
        note: "#" + (st.order || k + 1) + " - " + (st.notes || ""), lat: st.lat == null || st.lat === "" ? null : +st.lat, lng: st.lng == null || st.lng === "" ? null : +st.lng,
        stopNo: String(st.order || k + 1), pinKey: pinKey(st.address || st.customer)}))}));
    lists.forEach(l => pinFix(l.places, j, admin));
    return {...meta, id: "commercial", title: "East-West Commercial", savedAt: Date.now(), publishedAt: 0, showLines: true, lists};
  };
  const COMM_COLORS = ["#188038", "#1a73e8", "#9334e6", "#e37400", "#d93025"], COMM_MP = ["#00796b", "#3949ab", "#8e24aa", "#ef6c00", "#c62828", "#5d4037"];
  async function openCommercial(b){
    const a = window.__ACCESS || {}, msg = box.querySelector("#secMsg");
    if (a.role !== "admin" && a.kind === "guest"){ msg.textContent = "East-West Commercial is for drivers and helpers."; return; }
    msg.textContent = "Loading the commercial routes…"; b.disabled = true;
    const ck = "routemaps:comm:" + (a.role === "admin" ? "admin" : a.pin);
    let j = null; try { j = a.role === "admin" ? await api({action: "commercial.list", admin: window.__ADMIN_PW}) : await api({action: "commercial.mine", pin: a.pin}); } catch(e){}
    if (j && j.ok){ try { localStorage.setItem(ck, JSON.stringify(j)); } catch(e){} }
    else { try { j = JSON.parse(localStorage.getItem(ck)); } catch(e){ j = null; } }   // no signal: the routes this phone got last
    b.disabled = false;
    if (!box.isConnected) return;
    if (!j || !j.ok){ msg.textContent = "Couldn't load the commercial routes. Check your signal and try again."; return; }
    window.__SECTION = "commercial"; window.__COMM = j; document.body.classList.add("sec-nosalt");
    window.EMBEDDED_MAP = window.__commMap(j, a.role === "admin"); window.EMBEDDED_SITEMAPS = {};
    box.remove(); run();
  }
  async function openDisposal(b){
    const a = window.__ACCESS || {}, msg = box.querySelector("#secMsg");
    if (a.role !== "admin" && (a.kind === "guest" || a.kind === "helper")){ msg.textContent = "East-West Disposal is for drivers."; return; }
    msg.textContent = "Loading today's orders…"; b.disabled = true;
    const ck = "routemaps:disp:" + (a.role === "admin" ? "admin" : a.pin);
    let j = null; try { j = a.role === "admin" ? await api({action: "disposal.list", admin: window.__ADMIN_PW}) : await api({action: "disposal.mine", pin: a.pin}); } catch(e){}
    if (j && j.ok){ try { localStorage.setItem(ck, JSON.stringify(j)); } catch(e){} }
    else { try { j = JSON.parse(localStorage.getItem(ck)); } catch(e){ j = null; } }   // no signal: last orders this phone got
    b.disabled = false;
    if (!box.isConnected) return;                                   // they opened another section meanwhile
    if (!j || !j.ok){ msg.textContent = "Couldn't load today's orders. Check your signal and try again."; return; }
    window.__SECTION = "disposal"; window.__DISP = j; document.body.classList.add("sec-nosalt");
    window.EMBEDDED_MAP = window.__dispMap(j, a.role === "admin"); window.EMBEDDED_SITEMAPS = {};
    box.remove(); run();
  }
  const esc0 = v => String(v).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));

  let stored = null; try { stored = JSON.parse(localStorage.getItem("routemaps:access")); } catch(e){}
  if (!wantAdmin && stored){
    if (stored.role === "admin"){ const ok = await adminOpen(stored.pw); if (ok) return chooser(); if (ok === false) store(null); }
    else if (stored.pin){
      const j = await driverLogin(stored.pin, "Opened the app", null, true);   // one try: with no signal the phone opens what it already has
      if (j && j.ok){ const a = {role: "crew", name: j.name, keys: j.keys || {}, logKey: j.logKey || "", pin: stored.pin, runs: j.runs || [], kind: j.kind || "driver", driverName: j.driverName || "", truck: j.truck || "", canSubmit: j.canSubmit !== false, sections: Array.isArray(j.sections) ? j.sections : null, spot: !!j.spot, signedAt: stored.signedAt || Date.now()}; store(a); await openWith(a); return chooser(); }
      if (j && !j.ok && (j.error === "bad pin" || j.error === "expired")) store(null);   // removed, PIN changed or guest access ended
      else { await openWith({...stored, offline: true, signedAt: Date.now()}); return chooser(); }        // no signal: use what this phone already has
    }
  }

  // ---------- sign-in screen: one passcode box for crew PINs and the admin password ----------
  function screen(){
    box.innerHTML = card(`${brand}<p style="margin:0 0 14px;color:#5f6368">Enter your passcode.</p>
        <form id="ulForm"><input id="ulPin" type="text" inputmode="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Your passcode" style="${field};text-align:center;font-size:24px">
        <button style="${btn}">Sign In</button>${installBtn()}<p id="ulErr" style="color:#d93025;min-height:22px;margin:10px 0 0"></p></form>${langLink()}`);
    wireLang(); wireInstall();
    const f = box.querySelector("#ulForm"), inp = f.querySelector("input"), err = f.querySelector("#ulErr"), go = f.querySelector("button"); inp.focus();
    f.onsubmit = async e => {
      e.preventDefault(); err.textContent = ""; const raw = inp.value.trim(); if (!raw) return inp.focus();
      go.disabled = true; const label = go.textContent; go.textContent = "Signing in…";
      let okd = false;
      if (await adminOpen(raw)){ store({role: "admin", pw: raw}); okd = true; }          // the office's admin password
      else {
        const pin = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");                          // a driver, helper or Others passcode
        const j = pin ? await driverLogin(pin, "Signed in with PIN", () => { go.textContent = "Still connecting…"; err.style.color = "#5f6368"; err.textContent = "The office is slow to answer. Trying again…"; }) : null;
        err.style.color = "#d93025";
        if (!j) err.textContent = navigator.onLine === false ? "This phone is offline. Turn on Wi-Fi or mobile data, then tap Sign In." : "Couldn't reach the office. Check your signal and try again.";
        else if (!j.ok) err.textContent = j.error === "locked" ? "Too many wrong tries. Wait 10 minutes and try again." : j.error === "expired" ? "Your access has ended. Ask the office for a new passcode." : "That passcode isn't right. Check it and try again.";
        else { const acc = {role: "crew", name: j.name, keys: j.keys || {}, logKey: j.logKey || "", pin, runs: j.runs || [], kind: j.kind || "driver", driverName: j.driverName || "", truck: j.truck || "", canSubmit: j.canSubmit !== false, sections: Array.isArray(j.sections) ? j.sections : null, spot: !!j.spot, signedAt: Date.now(), fresh: true}; store(acc); await openWith(acc); okd = true; }
      }
      if (okd){ clearHash(); chooser(); } else { go.disabled = false; go.textContent = label; inp.select(); }
    };
  }
  document.body.appendChild(box); window.__bootDone();
  screen();
})();
