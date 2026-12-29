// SALT Routes completion log: one tab per day, plus drivers, guests, sign-ins and Info.
// Paste into Extensions → Apps Script of the Google Sheet.
const ADMIN_KEY = "ew1958";        // must match the admin password in the app
const CREW_KEY = "winter-storm-drift-9267";          // must match the crew password in the app
const SALT_CODES = {"Liberty Mowalt": "1598"};   // lockbox combos for Salt Reloading Sites: private, sent only to signed-in crew
const PHOTO_FOLDER = "SALT Route Photos";
const APP_LINK = "https://east-west-disposal-services-ltd.github.io/salt-route-maps/";
const TZ = "America/Toronto";
const HEAD = ["Driver", "Done Time", "Status", "Run", "Stop #", "Property", "Address", "Helpers", "Truck",
  "📍 Sign in", "📍 Sign out", "📍 Shift start", "📍 Shift end", "Shift length", "📍 Service start", "📍 Service end",
  "GPS Lat", "GPS Lng", "Photo", "Entry ID", "GPS accuracy (m)", "Distance from property (m)",
  "Work done", "Not done", "Materials", "Comments"];
const DROP = ["Signed In", "Service Time", "📍 Other", "Time on site", "Service Start", "Service Stop"];   // columns taken off the day tabs
// Column widths (pixels) by name, so dates, names and links aren't cut off
const WIDTH = {"Driver": 170, "Signed In": 190, "Done Time": 190, "Status": 140, "Run": 260, "Stop #": 60, "Property": 220, "Address": 300,
  "Helpers": 220, "Truck": 80, "📍 Sign in": 110, "📍 Sign out": 110, "📍 Shift start": 110, "📍 Shift end": 110, "Shift length": 110,
  "📍 Service start": 120, "📍 Service end": 120, "Service Time": 110, "📍 Other": 110, "Service Start": 190, "Service Stop": 190,
  "GPS Lat": 95, "GPS Lng": 95, "Photo": 260, "Entry ID": 150, "GPS accuracy (m)": 120, "Distance from property (m)": 170, "Time on site": 160,
  "Work done": 360, "Not done": 220, "Materials": 260, "Comments": 320, "Map": 150,
  "Service": 130, "Bin size": 80, "Bin #": 100, "Bin Out #": 100, "Dump site": 170, "Weight": 90, "Company": 110, "Material": 180, "COD $": 90};
const DATE_COLS = ["Signed In", "Done Time", "Service Start", "Service Stop"];
const DATE_FMT = "mmm d, yyyy h:mm:ss am/pm";
const head_ = sh => sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(String);
function format_(sh){
  const h = head_(sh);
  h.forEach((name, i) => { if (WIDTH[name]) sh.setColumnWidth(i + 1, WIDTH[name]);
    if (DATE_COLS.indexOf(name) > -1) sh.getRange(1, i + 1, sh.getMaxRows(), 1).setNumberFormat(DATE_FMT); });
  sh.getRange(1, 1, 1, h.length).setFontWeight("bold").setNumberFormat("@");
  const dt = h.indexOf("Done Time"); if (dt > -1) sh.hideColumns(dt + 1);   // kept for the app's sync, hidden from view
  sh.getRange(1, 1, sh.getMaxRows(), h.length).setWrap(true).setVerticalAlignment("top");   // no text spills over
}
// Status: a recorded stop is Completed (every scope item ticked), Partially Done (some) or Not Attempted (none).
// Other rows say what happened (the old Event column is folded in here).
const OTHER = {arrived: "Arrived", departed: "Left site", photo: "Photo", reset: "Progress cleared", signin: "Signed in", signout: "Signed out", start: "Service started", refill: "Salt refill", refillundo: "Refill undone", shiftstart: "Shift started", shiftend: "Shift ended", progress: "In progress", spotcheck: "Spot Check"};
function status_(event, work, missed){
  if (event !== "done") return OTHER[event] || event || "";
  if (!missed) return "Completed";
  return work ? "Partially Done" : "Not Attempted";
}
const DONE_STATUS = ["Completed", "Partially Done", "Not Attempted"];
const eventOf_ = st => DONE_STATUS.indexOf(st) > -1 ? "done" : (Object.keys(OTHER).find(k => OTHER[k] === st) || "");
const STATUS_COLORS = {"In progress": ["#e8f0fe", "#174ea6"], "Spot Check": ["#fce8e6", "#c5221f"], "Completed": ["#e6f4ea", "#137333"], "Partially Done": ["#fef7e0", "#b06000"], "Not Attempted": ["#fce8e6", "#c5221f"]};
function paintStatus_(sh, row, col){
  const c = sh.getRange(row, col), v = c.getValue(), k = STATUS_COLORS[v];
  if (k) c.setBackground(k[0]).setFontColor(k[1]).setFontWeight("bold"); else c.setBackground(null).setFontColor(null).setFontWeight("normal");
}
// Brings any log tab up to the current columns: old "Time" header, missing Status, the Event column (removed,
// its meaning kept in Status), and new columns (Helpers, Service Start/Stop/Time) added in place.
function migrate_(sh){
  if (sh.getLastRow() < 1) return sh;
  let h = head_(sh), changed = false;
  if (h.join("|") === HEAD.join("|")) return sh;
  if (h[1] === "Time"){ const n = sh.getLastRow(); if (n > 1) sh.getRange(2, 1, n - 1, 1).clearContent(); sh.getRange(1, 1, 1, 2).setValues([["Signed In", "Done Time"]]); h = head_(sh); changed = true; }
  if (h.indexOf("Status") < 0){ sh.insertColumnAfter(2); sh.getRange(1, 3).setValue("Status"); h = head_(sh); changed = true; }
  const ev = h.indexOf("Event");
  if (ev > -1){
    const n = sh.getLastRow(), sc = h.indexOf("Status"), wc = h.indexOf("Work done"), mc = h.indexOf("Not done");
    if (n > 1){
      const v = sh.getRange(2, 1, n - 1, h.length).getValues();
      sh.getRange(2, sc + 1, n - 1, 1).setValues(v.map(r => [r[ev] === "done" ? (r[sc] || status_("done", wc > -1 ? r[wc] : "", mc > -1 ? r[mc] : "")) : status_(r[ev])]));
    }
    sh.deleteColumn(ev + 1); h = head_(sh); changed = true;
  }
  DROP.forEach(name => { const i = h.indexOf(name); if (i > -1){ sh.deleteColumn(i + 1); h = head_(sh); changed = true; } });
  const dIdx = h.indexOf("Driver");
  if (dIdx > 0){ sh.moveColumns(sh.getRange(1, dIdx + 1), 1); h = head_(sh); changed = true; }
  HEAD.forEach((name, i) => {
    if (h.indexOf(name) > -1) return;
    const prev = i ? h.indexOf(HEAD[i - 1]) : -1;
    if (prev > -1) sh.insertColumnAfter(prev + 1); else sh.insertColumnBefore(1);
    sh.getRange(1, prev + 2).setValue(name); h = head_(sh); changed = true;
  });
  if (changed){
    format_(sh);
    const n = sh.getLastRow(), sc = h.indexOf("Status") + 1;
    for (let i = 2; i <= n; i++) paintStatus_(sh, i, sc);
  }
  return sh;
}
// One tab per day, e.g. "2026-11-24 (Tue)", newest first right after Info.
const FIXED_TABS = ["Info", "Runs", "Crew live"];   // always first, in this order; day tabs come after
function orderTabs_(){
  const ss = SpreadsheetApp.getActive(), act = ss.getActiveSheet();
  let pos = 1;
  FIXED_TABS.forEach(n => { const sh = ss.getSheetByName(n); if (!sh) return; if (sh.getIndex() !== pos){ ss.setActiveSheet(sh); ss.moveActiveSheet(pos); } pos++; });
  if (act) ss.setActiveSheet(act);
}
// ---------- small spreadsheet-level note other scripts (the dashboard) can read ----------
function setMeta_(k, v){
  const ss = SpreadsheetApp.getActive(), f = ss.createDeveloperMetadataFinder().withKey(k).find();
  if (f.length) f[0].setValue(v); else ss.addDeveloperMetadata(k, v, SpreadsheetApp.DeveloperMetadataVisibility.DOCUMENT);
}
// ---------- monthly archive: day tabs older than last month move to "SALT Completion Log - Archive YYYY-MM" ----------
const ARCH_TAB = "Archives";
const tabDate_ = n => { const m = /^(?:Disposal |Commercial )?(\d{4}-\d{2}-\d{2}) \(\w{3}\)$/.exec(n); return m ? m[1] : ""; };
function archiveCutoff_(){ const d = new Date(Utilities.formatDate(new Date(), TZ, "yyyy-MM-01") + "T12:00:00"); d.setMonth(d.getMonth() - 1);
  return Utilities.formatDate(d, TZ, "yyyy-MM-01"); }   // keep this month and last month in the main sheet
function archiveTick_(max){
  const props = PropertiesService.getScriptProperties(), month = Utilities.formatDate(new Date(), TZ, "yyyy-MM");
  if (props.getProperty("archDone") === month) return 0;            // already tidy this month: costs one property read
  const lock = LockService.getScriptLock(); if (!lock.tryLock(0)) return 0;
  try {
    const ss = SpreadsheetApp.getActive(), cut = archiveCutoff_(), t0 = Date.now();
    const old = ss.getSheets().map(sh => ({sh: sh, d: tabDate_(sh.getName())})).filter(x => x.d && x.d < cut).sort((a, b) => a.d < b.d ? -1 : 1);
    if (!old.length){ props.setProperty("archDone", month); return 0; }
    let n = 0;
    for (const x of old){
      if (n >= (max || 2) || Date.now() - t0 > 20000) break;
      const arch = archiveBook_(ss, x.d.slice(0, 7)), name = x.sh.getName();
      if (!arch.getSheetByName(name)){ const c = x.sh.copyTo(arch); c.setName(name); }
      const blank = arch.getSheetByName("Sheet1"); if (blank && arch.getSheets().length > 1) arch.deleteSheet(blank);
      ss.deleteSheet(x.sh); n++;
      archiveIndex_(ss, x.d.slice(0, 7), arch);
    }
    return n;
  } finally { lock.releaseLock(); }
}
function archiveBook_(ss, ym){
  const props = PropertiesService.getScriptProperties(), id = props.getProperty("arch:" + ym);
  if (id){ try { return SpreadsheetApp.openById(id); } catch(e){} }
  const arch = SpreadsheetApp.create(ss.getName() + " - Archive " + ym);
  try { const parents = DriveApp.getFileById(ss.getId()).getParents(); if (parents.hasNext()) DriveApp.getFileById(arch.getId()).moveTo(parents.next()); } catch(e){}
  props.setProperty("arch:" + ym, arch.getId());
  return arch;
}
function archiveIndex_(ss, ym, arch){
  let sh = ss.getSheetByName(ARCH_TAB);
  if (!sh){ sh = ss.insertSheet(ARCH_TAB, ss.getSheets().length); sh.appendRow(["Month", "Archive", "Day tabs"]); sh.setFrozenRows(1); sh.getRange(1, 1, 1, 3).setFontWeight("bold"); sh.setColumnWidth(2, 420); }
  const vals = sh.getDataRange().getValues(), row = vals.findIndex(r => String(r[0]).replace(/^'/, "") === ym), tabs = arch.getSheets().filter(x => tabDate_(x.getName())).length;
  const link = '=HYPERLINK("' + arch.getUrl() + '","' + arch.getName().replace(/"/g, "") + '")';
  if (row > 0) sh.getRange(row + 1, 2, 1, 2).setValues([[link, tabs]]); else sh.appendRow(["'" + ym, link, tabs]);
}
/** Run from the editor to archive everything old right now (otherwise it happens a few tabs at a time in the background). */
function archiveNow(){ let n, total = 0; do { n = archiveTick_(10); total += n; } while (n > 0); Logger.log("Archived " + total + " tabs"); }

const dayName_ = t => Utilities.formatDate(new Date(t || Date.now()), TZ, "yyyy-MM-dd (EEE)");
const isDayTab_ = n => /^\d{4}-\d{2}-\d{2} \(\w{3}\)$/.test(n);
function daySheet_(t, section){
  if (section === "disposal") return dispDaySheet_(t);
  if (section === "commercial") return commDaySheet_(t);
  const ss = SpreadsheetApp.getActive(), name = dayName_(t);
  const old = ss.getSheetByName("Sign-ins"); if (old) ss.deleteSheet(old);   // sign-ins now live on each day's log
  let sh = ss.getSheetByName(name);
  if (sh) return migrate_(sh);
  const days = ss.getSheets().filter(x => isDayTab_(x.getName())).map(x => x.getName());
  const newer = days.filter(d => d > name).length;
  const fixed = FIXED_TABS.filter(n => ss.getSheetByName(n)).length;
  sh = ss.insertSheet(name, Math.min(ss.getSheets().length, fixed + newer));
  sh.appendRow(HEAD); sh.setFrozenRows(1); format_(sh);
  return sh;
}
// Disposal's Submit Work checklist adds these columns (only on the Disposal tabs)
const DEXTRA = ["Service", "Bin size", "Bin #", "Bin Out #", "Dump site", "Weight", "Company", "Material", "COD $", "W&L time"];   // Exchange: "Bin #" = Bin In # (bin picked up), "Bin Out #" = bin left on site
// East-West Disposal work goes on its own day tabs, e.g. "Disposal 2026-12-01 (Tue)" (after the snow tabs)
function dispDaySheet_(t){
  const ss = SpreadsheetApp.getActive(), name = "Disposal " + dayName_(t);
  let sh = ss.getSheetByName(name);
  if (sh){ migrate_(sh);                                     // add any checklist column this tab doesn't have yet (e.g. "W&L time")
    const h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    DEXTRA.forEach(k => { if (h.indexOf(k) < 0){ sh.getRange(1, h.length + 1).setValue(k); h.push(k); } });
    return sh; }
  const all = ss.getSheets(), older = all.find(x => /^Disposal \d{4}-/.test(x.getName()) && x.getName() < name);
  sh = ss.insertSheet(name, older ? older.getIndex() - 1 : all.length);
  sh.appendRow(HEAD.concat(DEXTRA)); sh.setFrozenRows(1); format_(sh);
  return sh;
}
// ---------- East-West Commercial: one tab a day, "Commercial 2026-12-03 (Thu)", with the Lifts / Bags checklist ----------
const CEXTRA = ["Lifts", "Bags"];
function commDaySheet_(t){
  const ss = SpreadsheetApp.getActive(), name = "Commercial " + dayName_(t);
  let sh = ss.getSheetByName(name);
  if (sh){ migrate_(sh);
    const h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    CEXTRA.forEach(k => { if (h.indexOf(k) < 0){ sh.getRange(1, h.length + 1).setValue(k); h.push(k); } });
    return sh; }
  const all = ss.getSheets(), older = all.find(x => /^Commercial \d{4}-/.test(x.getName()) && x.getName() < name);
  sh = ss.insertSheet(name, older ? older.getIndex() - 1 : all.length);
  sh.appendRow(HEAD.concat(CEXTRA)); sh.setFrozenRows(1); format_(sh);
  return sh;
}
// Commercial routes (from the commercial database's route maps), kept in a hidden "Commercial data" tab
// M-F rows carry a Date (from the run-sheet calendar: only what is due that day); MP rows are the weekly MP Monday–Saturday routes
const CHD = ["Route #", "Route", "Group", "Order", "Address", "Customer", "Notes", "Service days", "Lat", "Lng", "Updated", "Date"];
function commSheet_(){
  const ss = SpreadsheetApp.getActive(); let sh = ss.getSheetByName("Commercial data");
  if (!sh){ sh = ss.insertSheet("Commercial data"); sh.hideSheet(); }
  sh.getRange(1, 1, 1, CHD.length).setValues([CHD]).setFontWeight("bold"); sh.setFrozenRows(1); sh.getRange("A:H").setNumberFormat("@"); sh.getRange("L:L").setNumberFormat("@");
  return sh;
}
// Is a stop due on this date, going by the commercial database's "service days" code?
//   D = every day the route runs · W + days (M T W R F S) = weekly on those days · S13F = 1st & 3rd Friday of the month
//   M1F / M3M = 1st Friday / 3rd Monday of the month, ML? = last one of the month · BW2023-09-13 = every 2 weeks on Wednesday from that date
// true = due, false = not due, null = code not understood (shown with a "check schedule" tag rather than hidden)
function mpDue_(code, date){
  const c = String(code || "").toUpperCase().replace(/\s+/g, ""); if (!c) return null;
  const d = new Date(date + "T12:00:00"), L = "UMTWRFS", dl = L[d.getDay()], dom = d.getDate();
  const nth = Math.ceil(dom / 7), last = dom + 7 > new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  if (c === "D") return true;
  let m;
  if ((m = /^W([MTWRFS]+)$/.exec(c))) return m[1].indexOf(dl) > -1;
  if ((m = /^S(\d+)([MTWRFS]+)$/.exec(c))) return m[2].indexOf(dl) > -1 && m[1].indexOf(String(nth)) > -1;
  if ((m = /^M(\d|L)([MTWRFS])$/.exec(c))) return m[2] === dl && (m[1] === "L" ? last : +m[1] === nth);
  if ((m = /^B([MTWRFS])(\d{4}-\d{2}-\d{2})$/.exec(c))){
    if (m[1] !== dl) return false;
    const weeks = Math.round((d - new Date(m[2] + "T12:00:00")) / (7 * 86400000)); return weeks >= 0 && weeks % 2 === 0;
  }
  return null;
}
// The day's two lists: "M-F" = what the run sheet says is due that date; "MP M-S" = that weekday's MP route. Drivers are given a group, not a day.
function commRoutes_(date){
  date = String(date || dispToday_());
  const wd = Utilities.formatDate(new Date(date + "T12:00:00"), TZ, "EEEE"), nice = Utilities.formatDate(new Date(date + "T12:00:00"), TZ, "EEE MMM d");
  const sh = commSheet_(), n = sh.getLastRow(), mf = [], mp = [];
  if (n > 1) sh.getRange(2, 1, n - 1, CHD.length).getValues().forEach(r => {
    const st = {order: String(r[3]), address: String(r[4]), customer: String(r[5]), notes: String(r[6]), days: String(r[7]), lat: r[8] === "" ? null : +r[8], lng: r[9] === "" ? null : +r[9]};
    if (String(r[2]) === "M-F" && String(r[11]) === date) mf.push(st);
    else if (String(r[2]) === "MP M-S" && String(r[1]).toLowerCase() === ("MP " + wd).toLowerCase()){
      const due = mpDue_(st.days, date);   // the database's service-days code: only what's due on this date
      if (due === false) return;
      if (due === null) st.notes = "⚠ Check schedule (code " + (st.days || "none") + ")" + (st.notes ? "; " + st.notes : "");
      mp.push(st);
    }
  });
  const as = commAssign_(), drs = driverRows_(), out = [];
  const add = (group, name, stops) => { const dr = drs.find(x => x.id === String(as[group] || ""));
    out.push({num: group, name: name, group: group, date: date, stops: stops.sort((a, b) => (+a.order || 999) - (+b.order || 999)), driverId: dr ? dr.id : "", driver: dr ? dr.name : ""}); };
  add("M-F", "M-F · " + nice, mf);
  add("MP M-S", "MP M-S · MP " + wd, mp);
  return out;
}
const commAssign_ = () => json_(PropertiesService.getScriptProperties().getProperty("commAssign"), {});
function commPush_(d){
  const routes = Array.isArray(d.routes) ? d.routes : [], days = d.days && typeof d.days === "object" ? d.days : {};
  if (!routes.length && !Object.keys(days).length) return {ok: false, error: "no routes"};
  const now = new Date(), rows = [];
  const row = (num, name, group, st, i, date) => [String(num), String(name || ""), String(group || ""), String(st.order || i + 1),
    String(st.address || ""), String(st.customer || ""), String(st.notes || ""), String(st.days || ""),
    st.lat === "" || st.lat == null || isNaN(+st.lat) ? "" : +st.lat, st.lng === "" || st.lng == null || isNaN(+st.lng) ? "" : +st.lng, now, String(date || "")];
  routes.forEach(r => (r.stops || []).forEach((st, i) => rows.push(row(r.num, r.name, r.group, st, i, ""))));
  Object.keys(days).forEach(date => (days[date] || []).forEach((st, i) => rows.push(row("M-F", "M-F", "M-F", st, i, date))));
  const sh = commSheet_(), n = sh.getLastRow();
  if (n > 1) sh.getRange(2, 1, n - 1, CHD.length).clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, CHD.length).setValues(rows);
  if (n > rows.length + 1) sh.deleteRows(rows.length + 2, n - rows.length - 1);
  const st = {t: Date.now(), routes: routes.length, days: Object.keys(days).length, stops: rows.length};
  PropertiesService.getScriptProperties().setProperty("commSync", JSON.stringify(st));
  try { setMeta_("ewCommSync", JSON.stringify(st)); } catch(e){}
  return Object.assign({ok: true}, st);
}
// ---------- Push notifications (OneSignal): a driver's phone (and their helpers' phones) get a notification when the office
// changes their runs or orders. Phones tag themselves "d_<driver id>" when the driver turns notifications on in the app.
// The OneSignal REST API key lives in Project Settings › Script properties as ONESIGNAL_KEY, never in this code. ----------
const OS_APP = "d4b0fe3d-48c1-47c8-8c92-11ee4db5593b";
// Disposal / Commercial pin fixes: address (lower case, single spaces) → [lat, lng]; they win over the location from dispatch / the sheet
const pinKey_ = a => String(a || "").toLowerCase().replace(/\s+/g, " ").trim();
const pinFix_ = () => json_(PropertiesService.getScriptProperties().getProperty("pinFix"), {}) || {};
function pushTo_(driverIds, en, es){ return pushTags_((driverIds || []).map(id => "d_" + id), en, es); }
// Send to phones carrying any of these tags: d_<driver id> = that driver and their helpers; p_d<id> / p_h<id> = just that person
function pushTags_(tags, en, es){
  const ids = (tags || []).map(String).filter((x, i, a) => (/^(d_|p_[dh])./.test(x) || x === "office") && a.indexOf(x) === i).slice(0, 90);
  const key = String(PropertiesService.getScriptProperties().getProperty("ONESIGNAL_KEY") || "").trim();
  let fcm = {ok: false}; if (ids.length) try { fcm = fcmSend_(ids, en, es); } catch(e){}   // phones with the Android app
  if (!ids.length || !key) return fcm.ok ? fcm : {ok: false, error: key ? "nobody" : "no key"};
  const filters = []; ids.forEach((id, i) => { if (i) filters.push({operator: "OR"}); filters.push({field: "tag", key: id, relation: "exists"}); });
  const body = {app_id: OS_APP, target_channel: "push", filters: filters, url: "https://east-west-disposal-services-ltd.github.io/salt-route-maps/",
    headings: {en: en.title, es: (es || en).title}, contents: {en: en.body, es: (es || en).body}, ttl: 6 * 3600,
    priority: 10, require_interaction: true};   // high priority: delivered right away; stays on screen until tapped where the phone allows it
  let res = {ok: false};
  try {
    const r = UrlFetchApp.fetch("https://api.onesignal.com/notifications", {method: "post", contentType: "application/json", muteHttpExceptions: true,
      headers: {Authorization: (/^os_v2_/.test(key) ? "Key " : "Basic ") + key}, payload: JSON.stringify(body)});
    const txt = r.getContentText(), jj = json_(txt, {});
    res = {ok: r.getResponseCode() < 300 && !!jj.id, code: r.getResponseCode(), text: txt.slice(0, 300), error: r.getResponseCode() < 300 && !jj.id ? "nobody subscribed" : ""};
  } catch(e){ res = {ok: false, error: String(e).slice(0, 200)}; }
  if (fcm.ok && !res.ok) res = {ok: true, fcm: fcm.sent, web: res.error || res.code || "none"}; else res.fcm = fcm.sent || 0;
  try { PropertiesService.getScriptProperties().setProperty("pushLast", JSON.stringify({t: new Date().toISOString(), ids: ids, title: en.title, res: res})); } catch(e){}
  return res;
}
const pushSafe_ = (ids, en, es) => { try { return pushTo_(ids, en, es); } catch(e){ return {ok: false}; } };
const nOrders_ = (n, w) => n + " " + w + (n === 1 ? "" : "s");
// Disposal: what each driver has today, so a sync or an office change can tell who to notify
function dispByDriver_(rows, date){
  const m = {}; rows.forEach(r => { if (String(r.Date) !== date || r.Removed || !r["Driver ID"]) return;
    (m[r["Driver ID"]] = m[r["Driver ID"]] || {})[r.ID] = JSON.stringify([r.Customer, r.Address, r.Memo, r.Bin, r.Days, r.Pin]); });
  return m;
}
function dispNotify_(before, after){
  Object.keys(Object.assign({}, before, after)).forEach(id => {
    const b = before[id] || {}, a = after[id] || {};
    const add = Object.keys(a).filter(k => !(k in b)).length, gone = Object.keys(b).filter(k => !(k in a)).length, chg = Object.keys(a).filter(k => k in b && a[k] !== b[k]).length;
    if (!add && !gone && !chg) return;
    const en = [], es = [];
    if (add){ en.push(nOrders_(add, "new order")); es.push(add + (add === 1 ? " orden nueva" : " órdenes nuevas")); }
    if (chg){ en.push(nOrders_(chg, "order") + " changed"); es.push(chg + (chg === 1 ? " orden cambió" : " órdenes cambiaron")); }
    if (gone){ en.push(nOrders_(gone, "order") + " removed"); es.push(gone + (gone === 1 ? " orden quitada" : " órdenes quitadas")); }
    pushSafe_([id], {title: "🚛 Disposal orders updated", body: en.join(", ") + ". Open the app to see today's list."},
      {title: "🚛 Órdenes de Disposal actualizadas", body: es.join(", ") + ". Abra la app para ver la lista de hoy."});
  });
}
// Commercial: each driver's route stops today
function commByDriver_(){
  const m = {}; try { commRoutes_().forEach(r => { if (r.driverId) m[r.driverId] = (m[r.driverId] || "") + JSON.stringify((r.stops || []).map(x => [x.address, x.customer, x.notes, x.order])); }); } catch(e){}
  return m;
}
function commNotify_(before, after){
  Object.keys(Object.assign({}, before, after)).forEach(id => {
    if ((before[id] || "") === (after[id] || "")) return;
    const en = !after[id] ? "A commercial route was taken off your list." : !before[id] ? "You have a commercial route. Open the app to see it." : "Your commercial route changed. Open the app to see it.";
    const es = !after[id] ? "Le quitaron una ruta comercial." : !before[id] ? "Tiene una ruta comercial. Abra la app para verla." : "Su ruta comercial cambió. Abra la app para verla.";
    pushSafe_([id], {title: "🏢 Commercial route updated", body: en}, {title: "🏢 Ruta comercial actualizada", body: es});
  });
}
// Snow: after a Publish, wait until the website has the new runs (meta.json), then notify. Checked when crew phones check in.
function runPendingTick_(){
  const cache = CacheService.getScriptCache(); if (cache.get("rpchk")) return; cache.put("rpchk", "1", 90);
  const props = PropertiesService.getScriptProperties(), p = json_(props.getProperty("runPending"), null); if (!p || !p.who) return;
  if (Date.now() - (p.set || 0) > 2 * 864e5){ props.deleteProperty("runPending"); return; }
  let meta = null; try { meta = JSON.parse(UrlFetchApp.fetch("https://east-west-disposal-services-ltd.github.io/salt-route-maps/meta.json?t=" + Date.now(), {muteHttpExceptions: true}).getContentText()); } catch(e){ return; }
  if (meta && +meta.publishedAt >= +p.at){ props.deleteProperty("runPending"); snowNotify_(p.who, "stops"); }
}
// Snow: runs given to / taken from a driver, or a run's stops changed
function snowNotify_(ids, what){
  const en = what === "runs" ? "The office changed which salt runs you have. Open the app to see them." : "The stops on your salt run changed. Open the app to see the new list.";
  const es = what === "runs" ? "La oficina cambió sus rutas de sal. Abra la app para verlas." : "Cambiaron las paradas de su ruta de sal. Abra la app para ver la nueva lista.";
  pushSafe_(ids, {title: "❄ Salt runs updated", body: en}, {title: "❄ Rutas de sal actualizadas", body: es});
}

/** Run once from the editor: drivers listed twice (same name, e.g. "Jesse M." and "Jesse M") become one driver with one PIN.
 *  Keeps the entry that has Snow runs (else the older one) and its PIN; moves the other's sections, orders, routes and helpers over. */
function mergeDriverDupes(){
  const rows = driverRows_(), groups = {}, out = [];
  rows.forEach(x => { const k = nameKey_(x.name); if (k) (groups[k] = groups[k] || []).push(x); });
  const drop = [];
  Object.keys(groups).forEach(k => {
    const g = groups[k]; if (g.length < 2) return;
    const keep = g.slice().sort((a, b) => ((b.runs || []).length > 0) - ((a.runs || []).length > 0) || a.row - b.row)[0];
    const others = g.filter(x => x !== keep), secs = keep.sections.slice();
    others.forEach(o => { o.sections.forEach(s => { if (secs.indexOf(s) < 0) secs.push(s); });
      if (!keep.phone && o.phone) drivers_().getRange(keep.row, 9).setNumberFormat("@").setValue(String(o.phone)); });
    drivers_().getRange(keep.row, 12).setValue(secs.join(", "));
    const ids = others.map(o => o.id);
    // disposal orders, saved dispatch codes, commercial routes, helpers: point them at the kept driver
    try { const dr = dispRows_(); let ch = false; dr.forEach(r => { if (ids.indexOf(String(r["Driver ID"])) > -1){ r["Driver ID"] = keep.id; r.Driver = keep.name; ch = true; } }); if (ch) dispWrite_(dr); } catch(e){}
    try { const c = dispCodes_(); let ch = false; Object.keys(c).forEach(k2 => { if (ids.indexOf(String(c[k2])) > -1){ c[k2] = keep.id; ch = true; } }); if (ch) PropertiesService.getScriptProperties().setProperty("dispCodes", JSON.stringify(c)); } catch(e){}
    try { const a = commAssign_(); let ch = false; Object.keys(a).forEach(k2 => { if (ids.indexOf(String(a[k2])) > -1){ a[k2] = keep.id; ch = true; } }); if (ch) PropertiesService.getScriptProperties().setProperty("commAssign", JSON.stringify(a)); } catch(e){}
    try { helperRows_().forEach(h => { if (ids.indexOf(h.driverId) > -1) helpers_().getRange(h.row, 5, 1, 2).setValues([[keep.id, keep.name]]); }); } catch(e){}
    others.forEach(o => drop.push(o.row));
    out.push(keep.name + " (PIN " + keep.pin + ") ← merged " + others.map(o => o.name + " (PIN " + o.pin + ")").join(", "));
  });
  drop.sort((a, b) => b - a).forEach(r => drivers_().deleteRow(r));
  try { CacheService.getScriptCache().removeAll(rows.map(x => "who:" + normPin_(x.pin))); } catch(e){}
  refreshInfo_();
  Logger.log(out.length ? out.join("\n") : "No duplicate drivers found");
  return out;
}
// Shared work store: "wk:<run>" = recent [{s: stop, w: work, t}], "wkT" = last change per run (kept 48 h)
// Uses its own (document) lock, not the logging lock, so a quick work.add never waits behind photos or sign-ins
function isSpot_(kind, id){ return !!json_(PropertiesService.getScriptProperties().getProperty("spotCk"), {})[kind + String(id)]; }
// ---------- Firebase (Firestore): the fast copy phones and the dashboard listen to ----------
// The script writes as its owner (Google sign-in, no keys stored). Phones read with an anonymous Firebase sign-in that
// this script lets in (crew/{uid}) only after checking their PIN / crew key. The Sheet stays the full record.
const FS_PROJECT = "east-west-app";
const FS_DOCS = "projects/" + FS_PROJECT + "/databases/(default)/documents";
function fsVal_(v){
  if (v === null || v === undefined) return {nullValue: null};
  if (typeof v === "boolean") return {booleanValue: v};
  if (typeof v === "number") return Number.isInteger(v) ? {integerValue: String(v)} : {doubleValue: v};
  if (v instanceof Date) return {timestampValue: v.toISOString()};
  if (Array.isArray(v)) return {arrayValue: {values: v.map(fsVal_)}};
  if (typeof v === "object") return {mapValue: {fields: fsFields_(v)}};
  return {stringValue: String(v)};
}
function fsFields_(o){ const f = {}; Object.keys(o).forEach(k => { if (o[k] !== undefined) f[k] = fsVal_(o[k]); }); return f; }
// Several documents in one request: [[path, data], ...]  (path like "wk/abc123")
function fsCommit_(docs){
  if (!docs.length) return true;
  try {
    const r = UrlFetchApp.fetch("https://firestore.googleapis.com/v1/" + FS_DOCS + ":commit", {method: "post", contentType: "application/json",
      headers: {Authorization: "Bearer " + ScriptApp.getOAuthToken()}, muteHttpExceptions: true,
      payload: JSON.stringify({writes: docs.map(d => ({update: {name: FS_DOCS + "/" + d[0], fields: fsFields_(d[1])}}))})});
    if (r.getResponseCode() >= 300) console.warn("Firestore " + r.getResponseCode() + ": " + r.getContentText().slice(0, 300));
    return r.getResponseCode() < 300;
  } catch(e){ console.warn("Firestore: " + e); return false; }
}
// A log row as the dashboard reads it (the same text the Sheet shows), keyed like the dashboard's columns ("📍 Shift start" → shiftstart)
function evMirror_(sh, r, h, section){
  const disp = sh.getRange(r, 1, 1, h.length).getDisplayValues()[0], doc = {day: sh.getName(), date: sh.getName().slice(0, 10), sec: section || "", row: r, at: Date.now()};
  h.forEach((k, i) => { const key = String(k).toLowerCase().replace(/[^a-z0-9]/g, ""); if (key && doc[key] === undefined) doc[key] = disp[i]; });
  const id = String(doc.entryid || "").replace(/[^A-Za-z0-9_-]/g, "") || (sh.getName() + "-" + r).replace(/[^A-Za-z0-9_-]/g, "_");
  fsCommit_([["ev/" + id, doc]]);
}
// ---------- Android app notifications: Firebase Cloud Messaging (sent as the script's owner, no keys stored) ----------
// Each phone with the app is a document fcm/<id> {token, tags, lang}; tags are the same as the website's OneSignal tags.
function fsDelete_(path){ try { UrlFetchApp.fetch("https://firestore.googleapis.com/v1/" + FS_DOCS + "/" + path, {method: "delete", headers: {Authorization: "Bearer " + ScriptApp.getOAuthToken()}, muteHttpExceptions: true}); } catch(e){} }
const fcmDocId_ = token => "t" + Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token).map(b => ("0" + (b & 255).toString(16)).slice(-2)).join("").slice(0, 40);
function fcmTokens_(tags){
  const out = {}, auth = {Authorization: "Bearer " + ScriptApp.getOAuthToken()};
  for (let i = 0; i < tags.length; i += 30){
    const q = {structuredQuery: {from: [{collectionId: "fcm"}], limit: 500, where: {fieldFilter: {field: {fieldPath: "tags"}, op: "ARRAY_CONTAINS_ANY",
      value: {arrayValue: {values: tags.slice(i, i + 30).map(t => ({stringValue: t}))}}}}}};
    const r = UrlFetchApp.fetch("https://firestore.googleapis.com/v1/" + FS_DOCS + ":runQuery", {method: "post", contentType: "application/json", headers: auth, muteHttpExceptions: true, payload: JSON.stringify(q)});
    if (r.getResponseCode() >= 300){ console.warn("fcm query " + r.getResponseCode() + " " + r.getContentText().slice(0, 200)); continue; }
    json_(r.getContentText(), []).forEach(x => { const f = x.document && x.document.fields; if (f && f.token) out[x.document.name.split("/").pop()] = {token: f.token.stringValue, lang: f.lang ? f.lang.stringValue : "en"}; });
  }
  return out;
}
// Send to every Android-app phone carrying any of these tags (or just one token, for "Send me a test")
function fcmSend_(tags, en, es, oneToken){
  const list = oneToken ? {[fcmDocId_(oneToken)]: {token: oneToken, lang: "en"}} : fcmTokens_(tags), ids = Object.keys(list);
  if (!ids.length) return {ok: false, sent: 0, error: "nobody"};
  const auth = {Authorization: "Bearer " + ScriptApp.getOAuthToken()};
  const reqs = ids.map(id => { const m = list[id].lang === "es" && es ? es : en;
    return {url: "https://fcm.googleapis.com/v1/projects/" + FS_PROJECT + "/messages:send", method: "post", contentType: "application/json", headers: auth, muteHttpExceptions: true,
      payload: JSON.stringify({message: {token: list[id].token, notification: {title: m.title, body: m.body}, data: {title: m.title, body: m.body},
        android: {priority: "HIGH", ttl: "21600s", notification: {channel_id: "alerts", default_sound: true, default_vibrate_timings: true}}}})}; });
  let sent = 0;
  UrlFetchApp.fetchAll(reqs).forEach((r, i) => {
    if (r.getResponseCode() < 300) sent++;
    else if (r.getResponseCode() === 404 || /UNREGISTERED|INVALID_ARGUMENT/.test(r.getContentText())) fsDelete_("fcm/" + ids[i]);   // app removed or token replaced
    else console.warn("fcm " + r.getResponseCode() + " " + r.getContentText().slice(0, 200));
  });
  return {ok: sent > 0, sent: sent};
}
// Same id the phone uses for the same item, so the phone's own write and this copy land on one document
function wkId_(wid, name){
  const s = String(name || "").toLowerCase().replace(/\s+/g, " ").trim(); let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return (String(wid || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) || Utilities.getUuid().replace(/-/g, "").slice(0, 16)) + "_" + h.toString(36);
}
// Run once from the editor (▶ Run → fbTest) after setup: asks Google for the Firebase permission and writes a test document
function fbTest(){ const ok = fsCommit_([["test/ping", {t: Date.now(), from: "Apps Script"}]]); Logger.log(ok ? "Firebase OK" : "Firebase write failed (see the warning above)"); return ok; }
function workAdd_(run, stop, name, work, t, id, reset){
  const ok = workAddProps_(run, stop, name, work, t, id, reset);
  const doc = {run: run, s: String(stop), n: name.slice(0, 120), t: +t || Date.now(), id: id || ""};
  if (reset) doc.r = reset.slice(0, 500); else doc.w = work.slice(0, 500);
  fsCommit_([["wk/" + wkId_(id, name), doc]]);
  return ok;
}
function workAddProps_(run, stop, name, work, t, id, reset){
  const lk = LockService.getDocumentLock() || LockService.getScriptLock(); if (!lk.tryLock(8000)) return false;
  try {
    const props = PropertiesService.getScriptProperties(), old = Date.now() - 48 * 3600e3;
    const a = json_(props.getProperty("wk:" + run), []).filter(x => x.t > old);
    if (id && a.some(x => x.id === id && x.n === name.slice(0, 120))) return true;   // already added by the quick work.add
    if (reset) a.push({s: stop, n: name.slice(0, 120), r: reset.slice(0, 500), t: +t, id: id || ""});   // reservice: items back on the list
    else a.push({s: stop, n: name.slice(0, 120), w: work.slice(0, 500), t: +t, id: id || ""});
    props.setProperty("wk:" + run, JSON.stringify(a.slice(-150)));
    const T = json_(props.getProperty("wkT"), {}); T[run] = Date.now(); props.setProperty("wkT", JSON.stringify(T));
    return true;
  } finally { lk.releaseLock(); }
}
// ---------- Automation (runs on Google's clock, set up once with setupAutomation) ----------
// 1) weeklySummary(): every Monday morning, last week's work per driver, emailed to the office.
// 2) deadlineCheck(): every 15 minutes, stops whose notes give a real deadline ("by 7am") that aren't done in time.
// Who gets the emails: Project Settings › Script properties › SUMMARY_TO (comma-separated); if blank, the script owner.
function setupAutomation(){
  ScriptApp.getProjectTriggers().forEach(t => { if (["weeklySummary", "deadlineCheck"].indexOf(t.getHandlerFunction()) > -1) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("weeklySummary").timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(7).inTimezone(TZ).create();
  ScriptApp.newTrigger("deadlineCheck").timeBased().everyMinutes(15).create();
  return "Weekly summary: Mondays around 7 AM to " + officeTo_() + ". Deadline checks: every 15 minutes.";
}
function officeTo_(){
  const v = String(PropertiesService.getScriptProperties().getProperty("SUMMARY_TO") || "").trim();
  if (v) return v;
  try { return Session.getEffectiveUser().getEmail(); } catch(e){ return ""; }
}
// Same rule as the app: only a real deadline counts ("by 7am", "before 6:30 AM", "no later than 8:00"); "open at 6am" or "by 7" don't.
function deadlineOf_(text){
  const m = /\b(?:by|before|no later than|not later than|prior to|deadline:?|(?:must be |to be )?(?:done|completed?|cleared|finished|plowed|salted|open(?:ed)?) by)\s*:?\s*(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?\s?m\b\.?|p\.?\s?m\b\.?)?/i.exec(String(text || ""));
  if (!m || (!m[2] && !m[3])) return "";
  let h = +m[1]; const mi = m[2] ? +m[2] : 0, ap = m[3] ? m[3][0].toLowerCase() : "";
  if (h > 23 || mi > 59 || (ap && (h < 1 || h > 12))) return "";
  if (ap === "p" && h < 12) h += 12; if (ap === "a" && h === 12) h = 0;
  return ("0" + h).slice(-2) + ":" + ("0" + mi).slice(-2);
}
const hm12_ = t => { const h = +t.slice(0, 2), m = t.slice(3); return ((h % 12) || 12) + ":" + m + (h < 12 ? " AM" : " PM"); };
// A day tab as objects keyed by header (empty list if the tab doesn't exist)
function tabRows_(name){
  const sh = SpreadsheetApp.getActive().getSheetByName(name); if (!sh || sh.getLastRow() < 2) return [];
  const v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues(), h = v[0].map(String);
  return v.slice(1).map(r => { const o = {}; h.forEach((k, i) => o[k] = r[i]); return o; });
}
function deadlineCheck(){
  const lock = LockService.getScriptLock(); if (!lock.tryLock(5000)) return;
  try {
    const now = new Date(), date = Utilities.formatDate(now, TZ, "yyyy-MM-dd"), nowM = +Utilities.formatDate(now, TZ, "H") * 60 + +Utilities.formatDate(now, TZ, "m");
    const toM = t => +t.slice(0, 2) * 60 + +t.slice(3);
    const props = PropertiesService.getScriptProperties(), key = "dlSent:" + date, sent = json_(props.getProperty(key), {}), log = [];
    const drs = driverRows_();
    const step = (k, dl, ids, what) => {                      // 30 min before: remind the driver; at the deadline: driver + office
      const m = toM(dl.time);
      if (nowM >= m - 30 && nowM < m && !sent["r" + k]){ sent["r" + k] = 1;
        pushSafe_(ids, {title: "⏰ Due by " + hm12_(dl.time), body: what + " has to be done by " + hm12_(dl.time) + "."},
                       {title: "⏰ Antes de las " + hm12_(dl.time), body: what + " debe estar lista antes de las " + hm12_(dl.time) + "."}); }
      if (nowM >= m && nowM < m + 240 && !sent["m" + k]){ sent["m" + k] = 1;
        const who = drs.filter(x => ids.indexOf(x.id) > -1).map(x => x.name).join(", ") || "no driver";
        pushSafe_(ids, {title: "⚠️ Past due: " + hm12_(dl.time), body: what + " was due by " + hm12_(dl.time) + " and isn't recorded yet."},
                       {title: "⚠️ Atrasada: " + hm12_(dl.time), body: what + " debía estar lista a las " + hm12_(dl.time) + " y no está registrada."});
        try { pushTags_(["office"], {title: "⚠️ Missed deadline " + hm12_(dl.time), body: what + " (" + who + ") isn't recorded yet."}); } catch(e){}
        log.push({t: now.getTime(), date: date, time: dl.time, what: what, who: who}); }
    };
    // Snow: deadlines sent by the app at Publish; only checked on a working day (someone recorded a stop or started a shift today)
    const dls = json_(props.getProperty("snowDeadlines"), []);
    if (dls.length){
      const rows = tabRows_(dayName_(now)), done = {};
      const working = rows.some(r => DONE_STATUS.indexOf(String(r.Status)) > -1 || /shift start|signed in/i.test(String(r.Status)));
      rows.forEach(r => { if (DONE_STATUS.indexOf(String(r.Status)) > -1) done[String(r.Run) + "|" + String(r["Stop #"])] = 1; });
      if (working) dls.forEach(dl => {
        if (done[dl.run + "|" + dl.stop]) return;
        const ids = drs.filter(x => inSec_(x, "snow") && String(x.runNames || "").indexOf(dl.run) > -1).map(x => x.id);
        step("s|" + dl.run + "|" + dl.stop + "|" + dl.time, dl, ids, "Stop " + dl.stop + " · " + dl.name + " (" + dl.run + ")");
      });
    }
    // Disposal: today's orders whose memo gives a deadline
    let orders = []; try { orders = dispRows_().filter(r => String(r.Date) === date && !r.Removed && r["Driver ID"]); } catch(e){}
    const due = orders.map(r => ({r: r, time: deadlineOf_(r.Memo + " " + r.Crossroads)})).filter(x => x.time);
    if (due.length){
      const rows = tabRows_("Disposal " + dayName_(now)).filter(r => DONE_STATUS.indexOf(String(r.Status)) > -1);
      const low = s => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
      due.forEach(x => {
        const r = x.r, a = low(r.Address);
        if (rows.some(d => String(d["Stop #"]) === String(r.Pin) || (a && (low(d.Address) === a || low(d.Property) === a)))) return;
        step("d|" + r.ID + "|" + x.time, {time: x.time}, [String(r["Driver ID"])], "Order #" + (r.Pin || "?") + " · " + (r.Customer || r.Address));
      });
    }
    props.setProperty(key, JSON.stringify(sent));
    if (log.length){
      const all = json_(props.getProperty("dlLog"), []).concat(log).slice(-300); props.setProperty("dlLog", JSON.stringify(all));
      const to = officeTo_();
      if (to) try { MailApp.sendEmail({to: to, subject: "⚠️ Missed deadline: " + log.map(l => l.what).join("; ").slice(0, 120),
        htmlBody: "<p>These stops had a deadline in their notes and aren't recorded yet:</p><ul>" +
          log.map(l => "<li><b>" + esc_(l.what) + "</b> · due " + hm12_(l.time) + " · " + esc_(l.who) + "</li>").join("") + "</ul>"}); } catch(e){}
    }
    // tidy: forget yesterday's and older sent-markers
    Object.keys(props.getProperties()).forEach(k => { if (k.indexOf("dlSent:") === 0 && k !== key) props.deleteProperty(k); });
  } finally { lock.releaseLock(); }
}
const esc_ = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
// Monday morning: last Monday–Sunday, per section and driver
function weeklySummary(){
  const end = new Date(); end.setHours(12, 0, 0, 0); end.setDate(end.getDate() - 1);          // yesterday (Sunday)
  const days = []; for (let i = 6; i >= 0; i--){ const d = new Date(end); d.setDate(end.getDate() - i); days.push(d); }
  const fmt = d => Utilities.formatDate(d, TZ, "MMM d"), range = fmt(days[0]) + " – " + fmt(days[6]);
  const SECT = [["❄ Snow", ""], ["🚛 Disposal", "Disposal "], ["🏢 Commercial", "Commercial "]];
  const num = v => { const n = parseFloat(String(v).replace(/[^\d.]/g, "")); return isFinite(n) ? n : null; };
  let html = "<div style=\"font-family:Arial,sans-serif;font-size:14px;color:#202124\"><h2 style=\"margin:0 0 4px\">East-West weekly summary</h2><p style=\"margin:0 0 14px;color:#5f6368\">" + range + "</p>";
  let any = false;
  SECT.forEach(([title, pre]) => {
    const by = {}, tot = {done: 0, part: 0, na: 0, refill: 0, boxR: 0, boxE: 0, gps: 0, days: 0};
    days.forEach(d => {
      const rows = tabRows_(pre + dayName_(d)); if (rows.length) tot.days++;
      rows.forEach(r => {
        const st = String(r.Status), name = String(r.Driver || "").trim() || "(no name)", mats = String(r.Materials || "");
        const b = by[name] = by[name] || {done: 0, part: 0, na: 0, refill: 0, boxR: 0, boxE: 0, gps: 0};
        const add = (k) => { b[k]++; tot[k]++; };
        if (st === "Completed") add("done"); else if (st === "Partially Done") add("part"); else if (st === "Not Attempted") add("na");
        else if (st === "Salt refill") add("refill");
        if (DONE_STATUS.indexOf(st) > -1){
          if (/re-filled salt box/i.test(mats)) add("boxR");
          if (/salt box empty/i.test(mats)) add("boxE");
          const dist = num(r["Distance from property (m)"]); if (dist != null && dist > 300) add("gps");
        }
      });
    });
    const names = Object.keys(by).filter(n => { const b = by[n]; return b.done + b.part + b.na + b.refill > 0; }).sort();
    if (!names.length) return; any = true;
    const snow = !pre, cols = ["Driver", "Completed", "Partial", "Not attempted"].concat(snow ? ["Salt refills", "Boxes re-filled", "Empty boxes"] : []).concat(["GPS flags (>300 m)"]);
    const cell = (v, bold) => "<td style=\"padding:6px 10px;border-bottom:1px solid #eee;" + (bold ? "font-weight:bold;" : "") + "\">" + v + "</td>";
    const row = (n, b, bold) => "<tr>" + cell(esc_(n), bold) + cell(b.done, bold) + cell(b.part, bold) + cell(b.na, bold) + (snow ? cell(b.refill, bold) + cell(b.boxR, bold) + cell(b.boxE, bold) : "") + cell(b.gps, bold) + "</tr>";
    html += "<h3 style=\"margin:18px 0 6px\">" + title + " <span style=\"font-weight:normal;color:#5f6368\">· " + tot.days + " working day" + (tot.days === 1 ? "" : "s") + "</span></h3>" +
      "<table style=\"border-collapse:collapse\"><tr>" + cols.map(c => "<th style=\"text-align:left;padding:6px 10px;background:#f1f3f4\">" + c + "</th>").join("") + "</tr>" +
      names.map(n => row(n, by[n], false)).join("") + row("Total", tot, true) + "</table>";
  });
  const wk = days.map(d => Utilities.formatDate(d, TZ, "yyyy-MM-dd"));
  const missed = json_(PropertiesService.getScriptProperties().getProperty("dlLog"), []).filter(l => wk.indexOf(l.date) > -1);
  if (missed.length){ any = true;
    html += "<h3 style=\"margin:18px 0 6px\">⚠️ Missed deadlines (" + missed.length + ")</h3><ul>" +
      missed.map(l => "<li>" + esc_(l.date) + " · due " + hm12_(l.time) + " · <b>" + esc_(l.what) + "</b> · " + esc_(l.who) + "</li>").join("") + "</ul>"; }
  if (!any) html += "<p>No work was recorded last week.</p>";
  html += "<p style=\"color:#5f6368;font-size:12px;margin-top:18px\">From the SALT Completion Log. Open the dashboard for details and photos.</p></div>";
  const to = officeTo_(); if (!to) return "No SUMMARY_TO address";
  MailApp.sendEmail({to: to, subject: "East-West weekly summary · " + range, htmlBody: html});
  return "Sent to " + to;
}

// ---------- SMS: sent straight through the office's Plivo account. The ID, token and office numbers live in
// Project Settings › Script properties (PLIVO_AUTH_ID, PLIVO_AUTH_TOKEN, SMS_FROM_SNOW, SMS_FROM_DISPATCH), never in this code ----------
function smsCfg_(){
  const p = PropertiesService.getScriptProperties(), g = k => String(p.getProperty(k) || "").trim();
  return {id: g("PLIVO_AUTH_ID"), token: g("PLIVO_AUTH_TOKEN"), snow: g("SMS_FROM_SNOW"), disp: g("SMS_FROM_DISPATCH")};
}
function smsNum_(x){ const n = String(x || "").replace(/\D/g, ""); return n.length === 10 ? "1" + n : n; }
function smsAuth_(c){ return {Authorization: "Basic " + Utilities.base64Encode(c.id + ":" + c.token)}; }
function smsSend_(to, text, app, by){
  const n = String(to || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""), msg = String(text || "").slice(0, 1000), from = app === "Dispatch" ? "Dispatch" : "Snow";
  const res = {to: n, ok: false, error: ""};
  if (n.length !== 10){ res.error = "bad number"; return res; }
  if (!msg.trim()){ res.error = "no text"; return res; }
  try {
    const c = smsCfg_(), src = smsNum_(from === "Dispatch" ? (c.disp || c.snow) : (c.snow || c.disp));
    if (!c.id || !c.token || !src) res.error = "texting isn't set up yet";
    else {
      const r = UrlFetchApp.fetch("https://api.plivo.com/v1/Account/" + c.id + "/Message/", {method: "post", contentType: "application/json",
        payload: JSON.stringify({src: src, dst: "1" + n, text: msg}), headers: smsAuth_(c), muteHttpExceptions: true});
      const code = r.getResponseCode(), body = r.getContentText().slice(0, 2000);
      res.ok = code >= 200 && code < 300 && /message_uuid/.test(body);
      if (!res.ok){ let e = ""; try { e = JSON.parse(body).error; } catch(_){} res.error = (typeof e === "string" && e ? e : "HTTP " + code).slice(0, 200); }
    }
  } catch(e){ res.error = String(e.message || e).slice(0, 200); }
  try {
    const ss = SpreadsheetApp.getActive(); let sh = ss.getSheetByName("SMS log");
    if (!sh){ sh = ss.insertSheet("SMS log", ss.getSheets().length); sh.appendRow(["Time", "From line", "To", "Message", "Status", "Details", "Sent by"]); sh.setFrozenRows(1); sh.getRange(1, 1, 1, 7).setFontWeight("bold"); sh.setColumnWidth(4, 420); }
    sh.appendRow([new Date(), from, "'" + n, msg, res.ok ? "Sent" : "Failed", res.error, by || ""]);
  } catch(e){}
  return res;
}
/** Run from the editor after filling in the Script properties: checks the Plivo login and office numbers. Sends nothing. */
function smsCheck(){
  const c = smsCfg_();
  if (!c.id || !c.token){ Logger.log("Missing PLIVO_AUTH_ID / PLIVO_AUTH_TOKEN in Project Settings › Script properties"); return; }
  const r = UrlFetchApp.fetch("https://api.plivo.com/v1/Account/" + c.id + "/", {headers: smsAuth_(c), muteHttpExceptions: true});
  Logger.log("Plivo login: " + (r.getResponseCode() === 200 ? "OK" : "FAILED (HTTP " + r.getResponseCode() + ")") +
    " · Snow line: " + (smsNum_(c.snow) || "missing") + " · Dispatch line: " + (smsNum_(c.disp) || "missing"));
}
// Run once from the editor (select formatAllTabs, click Run) to update and widen the columns on every tab.
function formatAllTabs(){
  logSheets_().forEach(sh => format_(sh));
  refreshInfo_();
}
function logSheets_(){
  return SpreadsheetApp.getActive().getSheets()
    .filter(sh => sh.getLastRow() > 0 && head_(sh).indexOf("Entry ID") > -1)
    .map(migrate_);
}
function out_(o){ return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function folder_(){
  const it = DriveApp.getFoldersByName(PHOTO_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(PHOTO_FOLDER);
}
const when_ = t => t ? new Date(t) : "";

function doPost(e){
  // location check-ins come in every 30 s from every phone: handled without the script lock so they never hold up logging
  let d = null; try { d = JSON.parse(e.postData.contents); } catch(err){ return out_({ok: false, error: "bad request"}); }
  if (d && (d.action === "crew.ping" || d.action === "work.get" || d.action === "work.add" || d.action === "app.ver" || d.action === "fb.join" || d.action === "fcm.reg" || d.action === "fcm.unreg")) return out_(api_(d));
  // photos go to Drive before taking the lock (that's the slow part), so a photo never holds up other phones' logging
  let photo = "";
  if (!d.action && d.key === CREW_KEY && d.photo){
    if (viewOnlyPin_(d.pin, d.event)) return out_({ok: false, error: "view only"});   // 👀 view-only helper: nothing saved, not even the photo
    try { const name = [d.run, "stop " + d.stop, d.name, new Date(d.t).toISOString()].join(" - ").replace(/[\\/:*?"<>|]/g, "_") + ".jpg";
      photo = folder_().createFile(Utilities.newBlob(Utilities.base64Decode(d.photo), "image/jpeg", name)).getUrl(); }
    catch(err){ return out_({ok: false, error: "busy"}); }                  // the phone keeps it and tries again
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(28000)) return out_({ok: false, error: "busy"});      // never drop an entry: the phone keeps it and tries again
  try {
    if (d.action) return out_(api_(d));
    if (d.key !== CREW_KEY) return out_({ok: false, error: "bad key"});
    if (viewOnlyPin_(d.pin, d.event)) return out_({ok: false, error: "view only"});
    if (d.event === "signout") return out_(signOutPin_(d));
    if (d.event === "shiftend") return out_(endPin_(d, "📍 Shift end", "Shift ended"));
    // Disposal "Save for later" → one "In progress" row per job, updated on each save and removed when the job is submitted
    const draftId = d.draft ? "draft-" + String(d.draft).slice(0, 60) : "";
    if (draftId && d.event !== "progress") try {
      const ds = daySheet_(d.draftT || d.t, d.section), dn = ds.getLastRow(), dh = head_(ds), dc = dh.indexOf("Entry ID") + 1;
      if (dn > 1 && dc > 0){ const di = ds.getRange(2, dc, dn - 1, 1).getValues().flat().lastIndexOf(draftId); if (di > -1) ds.deleteRow(di + 2); }
    } catch(e){}
    const sh = daySheet_(d.event === "progress" && d.draftT ? d.draftT : d.t, d.section), n = sh.getLastRow(), h = head_(sh), idc = h.indexOf("Entry ID") + 1;
    let at = -1;
    if (n > 1){
      const ids = sh.getRange(2, idc, n - 1, 1).getValues().flat();
      if (d.event === "progress") at = ids.lastIndexOf(draftId);
      else if (ids.indexOf(d.id) > -1) return out_({ok: true, dup: true});
    }
    const v = {"Signed In": when_(d.signedIn), "Done Time": new Date(d.t || Date.now()), "Status": status_(d.event, d.work, d.missed),
      "Run": d.run, "Stop #": d.stop, "Property": d.name, "Address": d.address, "Driver": d.driver, "Helpers": d.helpers || "", "Truck": d.truck,
      "Service Start": when_(d.startT), "Service Stop": when_(d.stopT), "Service Time": d.service || "",
      "GPS Lat": d.lat, "GPS Lng": d.lng, "Photo": photo, "Entry ID": d.event === "progress" && draftId ? draftId : d.id, "GPS accuracy (m)": d.acc === undefined ? "" : d.acc,
      "Distance from property (m)": d.dist === undefined ? "" : d.dist, "Time on site": d.onsite || "",
      "Work done": d.work || "", "Not done": d.missed || "", "Materials": d.materials || "", "Comments": d.comment || "",
      "Service": d.dService || "", "Bin size": d.dSize || "", "Bin #": d.dBin || "", "Bin Out #": d.dBinOut || "", "Dump site": d.dDump || "", "Weight": d.dWeight || "", "Company": d.dCompany || "", "Material": d.dMaterial || "", "COD $": d.dCod === undefined || d.dCod === "" ? "" : +d.dCod, "W&L time": d.dWL || "", "Lifts": d.cLifts === undefined || d.cLifts === "" ? "" : +d.cLifts, "Bags": d.cBags === undefined || d.cBags === "" ? "" : +d.cBags};
    const row = h.map(k => v[k] === undefined ? "" : v[k]);
    if (at > -1) sh.getRange(at + 2, 1, 1, h.length).setValues([row]); else sh.appendRow(row);   // a newer save of the same job: update its row
    const r = at > -1 ? at + 2 : sh.getLastRow();
    sh.getRange(r, 1, 1, h.length).setWrap(true).setVerticalAlignment("top");
    setPin_(sh, r, h, "📍 Sign in", d.siLat, d.siLng, d.siT || d.signedIn);
    setPin_(sh, r, h, "📍 Shift start", d.shLat, d.shLng, d.shT);
    if (d.event === "done"){ setPin_(sh, r, h, "📍 Service start", d.stLat, d.stLng, d.startT); setPin_(sh, r, h, "📍 Service end", d.lat, d.lng, d.stopT || d.t); }
    else if (d.event === "shiftstart") setPin_(sh, r, h, "📍 Shift start", d.lat, d.lng, d.shT || d.t);
    else setPin_(sh, r, h, "📍 Other", d.lat, d.lng, d.t, OTHER[d.event]);
    paintStatus_(sh, r, h.indexOf("Status") + 1);
    if (d.event === "done" && !d.section && d.run && d.work) try {   // shared progress, kept per property (two addresses can share a stop #)
      const parts = json_(d.wparts, null);
      if (Array.isArray(parts) && parts.length) parts.forEach(x => { if (x && x.w) workAdd_(String(d.run), String(d.stop), String(x.n || ""), String(x.w), d.t || Date.now(), String(d.wid || "")); });
      else workAdd_(String(d.run), String(d.stop), String(d.name || ""), String(d.work), d.t || Date.now());
    } catch(e){}
    try { evMirror_(sh, r, h, d.section); } catch(e){}   // live copy for the office dashboard
    return out_({ok: true});
  } finally { lock.releaseLock(); }
}

// ---------- Location columns: each cell shows the time, and opens that spot in Google Maps ----------
const gmap_ = (lat, lng) => "https://www.google.com/maps?q=" + lat + "," + lng;
const hm_ = t => Utilities.formatDate(new Date(t || Date.now()), TZ, "h:mm:ss a");
const okLL_ = (a, b) => a !== "" && a !== undefined && a !== null && b !== "" && b !== undefined && b !== null;
function setPin_(sh, row, h, col, lat, lng, t, label){
  const c = h.indexOf(col) + 1; if (c < 1) return;
  if (!okLL_(lat, lng)){ if (t) sh.getRange(row, c).setValue((label ? label + " " : "") + hm_(t) + " (no GPS)"); return; }   // time only, no location
  const text = "📍 " + (label ? label + " " : "") + (t ? hm_(t) : "map");
  sh.getRange(row, c).setRichTextValue(SpreadsheetApp.newRichTextValue().setText(text).setLinkUrl(gmap_(lat, lng)).build());
}
const fmtLen_ = ms => { const t = Math.max(0, Math.round(ms / 1000)), m = Math.floor(t / 60);
  return (m >= 60 ? Math.floor(m / 60) + " h " + (m % 60) + " min" : m + " min") + " " + (t % 60) + " sec"; };
// seconds since midnight from a cell like "📍 7:42:05 AM" (seconds optional)
const clockSecs_ = v => { const m = String(v || "").match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP])M/i); if (!m) return null;
  return ((+m[1] % 12) + (m[4].toUpperCase() === "P" ? 12 : 0)) * 3600 + (+m[2]) * 60 + (+(m[3] || 0)); };
const pinSpan_ = (a, b) => { const x = clockSecs_(a), y = clockSecs_(b); if (x === null || y === null) return null; const d = y - x; return d < 0 ? d + 86400 : d; };
const signOutPin_ = d => endPin_(d, "📍 Sign out", "Signed out");
// Sign out / shift end: goes on that person's last row today; if they recorded nothing, one row of its own
function endPin_(d, col, status){
  const cache = CacheService.getScriptCache(); if (cache.get("ev" + d.id)) return {ok: true, dup: true};
  const sh = daySheet_(d.t, d.section), h = head_(sh), n = sh.getLastRow(), dc = h.indexOf("Driver"), idc = h.indexOf("Entry ID");
  const fill = r => {
    setPin_(sh, r, h, col, d.lat, d.lng, d.t);
    if (col === "📍 Shift end"){ setPin_(sh, r, h, "📍 Shift start", d.shLat, d.shLng, d.shT);
      const lc = h.indexOf("Shift length") + 1; if (lc > 0 && d.shT) sh.getRange(r, lc).setValue(fmtLen_((d.t || Date.now()) - d.shT)); }
    if (col === "📍 Sign out") setPin_(sh, r, h, "📍 Sign in", d.siLat, d.siLng, d.siT || d.signedIn);
  };
  if (n > 1){
    const v = sh.getRange(2, 1, n - 1, h.length).getValues();
    if (v.some(r => r[idc] === d.id)) return {ok: true, dup: true};
    const stc = h.indexOf("Status");
    for (let i = v.length - 1; i >= 0; i--) if (String(v[i][dc]) === String(d.driver)){ fill(i + 2);
      if (col === "📍 Shift end" && v[i][stc] === "Shift started") sh.getRange(i + 2, stc + 1).setValue("Shift started & ended");
      cache.put("ev" + d.id, "1", 21600); return {ok: true, row: i + 2}; }
  }
  const row = {"Signed In": when_(d.signedIn), "Done Time": new Date(d.t || Date.now()), "Status": status, "Driver": d.driver, "Helpers": d.helpers || "", "Truck": d.truck,
    "GPS Lat": d.lat, "GPS Lng": d.lng, "Entry ID": d.id};
  sh.appendRow(h.map(k => row[k] === undefined ? "" : row[k]));
  fill(sh.getLastRow());
  return {ok: true};
}

const svcLen_ = (a, b) => { const d = pinSpan_(a, b); return d === null ? "" : fmtLen_(d * 1000); };
function doGet(e){
  const p = e.parameter || {};
  if (p.key !== CREW_KEY) return out_({ok: false, error: "bad key"});
  const since = Number(p.since) || 0, rows = [];
  logSheets_().forEach(sh => {
    const n = sh.getLastRow(); if (n < 2) return;
    const h = head_(sh), c = k => h.indexOf(k);
    sh.getRange(2, 1, n - 1, h.length).getValues().forEach(r => {
      const g = k => c(k) > -1 ? r[c(k)] : "", t = g("Done Time");
      if (t instanceof Date && t.getTime() >= since)
        rows.push({t: t.getTime(), status: g("Status"), event: eventOf_(g("Status")), run: g("Run"), stop: String(g("Stop #")), name: g("Property"),
          driver: g("Driver"), helpers: g("Helpers"), truck: g("Truck"), photo: g("Photo") ? 1 : 0, work: g("Work done"), missed: g("Not done"),
          materials: g("Materials"), comment: g("Comments"), service: g("Service Time") || svcLen_(g("📍 Service start"), g("📍 Service end"))});
    });
  });
  return out_({ok: true, rows: rows});
}

// ---------- Drivers: name, PIN, phone and the runs (or single properties) each driver may see ----------
const DHEAD = ["ID", "Name", "PIN", "Runs", "Run names", "Keys", "Updated", "Stops", "Phone", "Truck", "Helpers (typed)", "Sections"];
// Each driver belongs to Snow, Disposal and/or Commercial on their own: removing them from one section leaves the others alone.
// A blank Sections cell (drivers added before this) means all three.
const SECS = ["snow", "disposal", "commercial", "services"];
const secList_ = v => { const a = String(v || "").toLowerCase().split(/[,\s]+/).filter(x => SECS.indexOf(x) > -1); return a.length ? a : SECS.slice(); };
const inSec_ = (x, sec) => !sec || (x.sections || SECS).indexOf(sec) > -1;
function drivers_(){
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName("Driver data");
  if (!sh){ const old = ss.getSheetByName("Drivers"); if (old){ old.setName("Driver data"); old.hideSheet(); sh = old; } }
  if (!sh){ sh = ss.insertSheet("Driver data"); sh.hideSheet(); sh.appendRow(DHEAD); sh.setFrozenRows(1); sh.getRange(1, 1, 1, DHEAD.length).setFontWeight("bold");
    [110, 160, 110, 200, 420, 120, 190, 200, 140, 80, 220].forEach((w, i) => sh.setColumnWidth(i + 1, w)); sh.hideColumns(6); sh.getRange("C:C").setNumberFormat("@"); }
  const h = sh.getRange(1, 1, 1, DHEAD.length).getValues()[0];
  if (h.join("|") !== DHEAD.join("|")){ sh.getRange(1, 1, 1, DHEAD.length).setValues([DHEAD]).setFontWeight("bold"); sh.getRange("I:I").setNumberFormat("@"); }
  return sh;
}
const json_ = (v, d) => { try { return v ? JSON.parse(v) : d; } catch(e){ return d; } };
function driverRows_(){
  const sh = drivers_(), n = sh.getLastRow();
  if (n < 2) return [];
  const rg = sh.getRange(2, 1, n - 1, DHEAD.length), vals = rg.getValues(), shown = rg.getDisplayValues();
  return vals.map((r, i) => ({row: i + 2, id: String(r[0]), name: r[1], pin: shown[i][2], runs: json_(r[3], []), runNames: shown[i][4], keys: json_(r[5], {}),
    stops: json_(r[7], {}), phone: shown[i][8], truck: shown[i][9], typedHelpers: shown[i][10], sections: secList_(shown[i][11])}));
}
const nameKey_ = n => String(n || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const normPin_ = p => String(p || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const PIN_OK = p => /^\d{4}$/.test(p);           // new and changed PINs: exactly 4 numbers
// Helpers sign in with their phone number: 10 digits (a leading 1 is dropped)
const phonePin_ = p => { let d = String(p || "").replace(/\D/g, ""); if (d.length === 11 && d[0] === "1") d = d.slice(1); return d.length === 10 ? d : ""; };

// ---------- Helpers: people who ride with a driver, sign in on their own phone and see the same runs ----------
const HHEAD = ["ID", "Name", "Phone", "PIN", "Driver ID", "Driver", "Added by", "Updated", "Can submit"];
function helpers_(){
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName("Helper data");
  if (!sh){ sh = ss.insertSheet("Helper data"); sh.hideSheet(); sh.appendRow(HHEAD); sh.setFrozenRows(1); sh.getRange(1, 1, 1, HHEAD.length).setFontWeight("bold");
    [110, 180, 140, 80, 110, 160, 120, 190, 100].forEach((w, i) => sh.setColumnWidth(i + 1, w)); sh.getRange("C:D").setNumberFormat("@"); }
  if (sh.getRange(1, 9).getValue() !== "Can submit") sh.getRange(1, 9).setValue("Can submit").setFontWeight("bold");
  return sh;
}
function helperRows_(){
  const sh = helpers_(), n = sh.getLastRow(); if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, HHEAD.length).getDisplayValues().map((r, i) => ({row: i + 2, id: r[0], name: r[1], phone: r[2], pin: r[3], driverId: r[4], driver: r[5], by: r[6], canSubmit: r[8] !== "no"}));
}

// ---------- East-West Disposal: today's sales orders (sent every minute by the dispatch sync) and who drives each ----------
const DHD = ["ID", "Date", "Pin", "Customer", "Address", "Crossroads", "Memo", "Bin", "Days", "Lat", "Lng", "Dispatch driver",
  "Driver ID", "Driver", "Status", "Reason", "Updated", "Removed"];
function dispSheet_(){
  const ss = SpreadsheetApp.getActive(); let sh = ss.getSheetByName("Disposal data");
  if (!sh){ sh = ss.insertSheet("Disposal data"); sh.hideSheet(); sh.appendRow(DHD); sh.setFrozenRows(1); sh.getRange(1, 1, 1, DHD.length).setFontWeight("bold");
    sh.getRange("A:I").setNumberFormat("@"); sh.getRange("L:P").setNumberFormat("@"); }
  return sh;
}
function dispRows_(){
  const sh = dispSheet_(), n = sh.getLastRow(); if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, DHD.length).getValues().map(r => { const o = {}; DHD.forEach((k, i) => o[k] = r[i]); return o; });
}
function dispWrite_(rows){
  const sh = dispSheet_(), n = sh.getLastRow();
  if (n > 1) sh.getRange(2, 1, n - 1, DHD.length).clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, DHD.length).setValues(rows.map(o => DHD.map(k => o[k] === undefined || o[k] === null ? "" : o[k])));
  if (n > rows.length + 1) sh.deleteRows(rows.length + 2, n - rows.length - 1);
}
const dispCodes_ = () => json_(PropertiesService.getScriptProperties().getProperty("dispCodes"), {});
const dispToday_ = () => Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd");
// Which app driver a dispatch driver code (e.g. "LEA") means. Only a sure match is assigned straight away;
// anything unsure goes to the office's "Check these" list and isn't sent to a phone until it's confirmed.
function dispMatch_(code, drs, codes){
  const c = String(code || "").trim().toUpperCase();
  if (!c) return {status: "check", reason: "No driver in dispatch"};
  if (codes[c]){ const d = drs.find(x => x.id === codes[c]); if (d) return {driverId: d.id, driver: d.name, status: "auto", reason: "Saved match " + c}; }
  if (/^(HOLD|TBD|NONE|N\/A|-)\W*$/.test(c)) return {status: "check", reason: "Dispatch says " + c};
  const words = d => String(d.name).toUpperCase().replace(/[^A-Z ]/g, " ").split(/\s+/).filter(Boolean);
  const exact = drs.filter(d => words(d)[0] === c || String(d.name).toUpperCase().replace(/[^A-Z]/g, "") === c);
  if (exact.length === 1) return {driverId: exact[0].id, driver: exact[0].name, status: "auto", reason: "Name matches " + c};
  const part = exact.length ? exact : drs.filter(d => { const w = words(d); return w.some(x => c.length >= 2 && (x.indexOf(c) === 0 || (x.length >= 3 && c.indexOf(x) === 0))); });
  if (part.length === 1) return {driverId: part[0].id, driver: part[0].name, status: "check", reason: c + " looks like " + part[0].name + " (please confirm)"};
  if (part.length > 1) return {status: "check", reason: c + " could be " + part.map(d => d.name).join(" or ")};
  return {status: "check", reason: "No app driver matches " + c};
}
function dispPush_(d){
  const date = String(d.date || dispToday_()), now = new Date(), drs = driverRows_(), codes = dispCodes_();
  const incoming = (d.orders || []).filter(o => o && o.id), seen = {};
  let rows = dispRows_().filter(r => String(r.Date) >= Utilities.formatDate(new Date(Date.now() - 3 * 864e5), TZ, "yyyy-MM-dd"));   // keep 3 days
  const pushBefore = dispByDriver_(rows, date);
  const byKey = {}; rows.forEach(r => byKey[r.Date + "|" + r.ID] = r);
  let added = 0, changed = 0, removed = 0;
  incoming.forEach(o => {
    const k = date + "|" + o.id; seen[k] = 1;
    const v = {ID: String(o.id), Date: date, Pin: String(o.pin || ""), Customer: String(o.customer || ""), Address: String(o.address || ""), Crossroads: String(o.crossroads || ""),
      Memo: String(o.memo || ""), Bin: String(o.bin || ""), Days: String(o.days || ""), Lat: o.lat === "" || o.lat == null ? "" : +o.lat, Lng: o.lng === "" || o.lng == null ? "" : +o.lng,
      "Dispatch driver": String(o.driver || "").trim()};
    const r = byKey[k];
    if (!r){
      const m = dispMatch_(v["Dispatch driver"], drs, codes);
      const nr = Object.assign(v, {"Driver ID": m.driverId || "", Driver: m.driver || "", Status: m.status, Reason: m.reason, Updated: now, Removed: ""});
      rows.push(nr); byKey[k] = nr; added++; return;
    }
    const before = JSON.stringify([r.Pin, r.Customer, r.Address, r.Crossroads, r.Memo, r.Bin, r.Days, r.Lat, r.Lng, r["Dispatch driver"], r.Removed]);
    const codeChanged = String(r["Dispatch driver"]) !== v["Dispatch driver"];
    Object.assign(r, v, {Removed: ""});
    if (codeChanged && r.Status !== "set"){           // dispatch changed the driver and the office hadn't picked one by hand
      const m = dispMatch_(v["Dispatch driver"], drs, codes);
      Object.assign(r, {"Driver ID": m.driverId || "", Driver: m.driver || "", Status: m.status, Reason: m.reason});
    }
    if (before !== JSON.stringify([r.Pin, r.Customer, r.Address, r.Crossroads, r.Memo, r.Bin, r.Days, r.Lat, r.Lng, r["Dispatch driver"], r.Removed])){ r.Updated = now; changed++; }
  });
  rows.forEach(r => { if (String(r.Date) === date && !seen[r.Date + "|" + r.ID] && !r.Removed){ r.Removed = "yes"; r.Updated = now; removed++; } });   // gone from dispatch (closed or cancelled)
  rows.sort((a, b) => String(b.Date).localeCompare(String(a.Date)) || (+a.Pin || 999) - (+b.Pin || 999));
  dispWrite_(rows);
  if (date === dispToday_()) dispNotify_(pushBefore, dispByDriver_(rows, date));   // tell drivers whose orders changed
  try { runPendingTick_(); } catch(e){}   // the dispatch sync runs all day: a good moment to check for snow runs waiting to be announced
  const st = {t: Date.now(), date: date, count: incoming.length, added: added, changed: changed, removed: removed};
  PropertiesService.getScriptProperties().setProperty("dispSync", JSON.stringify(st));
  try { setMeta_("ewDispSync", JSON.stringify(st)); } catch(e){}   // the dashboard reads this to warn when dispatch stops syncing
  return Object.assign({ok: true, check: rows.filter(r => String(r.Date) === date && !r.Removed && r.Status === "check").length}, st);
}
const dispOut_ = r => ({id: String(r.ID), pin: String(r.Pin), customer: r.Customer, address: r.Address, crossroads: r.Crossroads, memo: r.Memo, bin: r.Bin, days: r.Days,
  lat: r.Lat === "" ? null : +r.Lat, lng: r.Lng === "" ? null : +r.Lng, dispatchDriver: r["Dispatch driver"], driverId: String(r["Driver ID"] || ""), driver: r.Driver,
  status: r.Status, reason: r.Reason, updated: r.Updated instanceof Date ? r.Updated.getTime() : null});
function dispList_(date){
  date = date || dispToday_();
  return {ok: true, date: date, sync: json_(PropertiesService.getScriptProperties().getProperty("dispSync"), null), codes: dispCodes_(), pinFix: pinFix_(),
    drivers: driverRows_().filter(x => inSec_(x, "disposal")).map(x => ({id: x.id, name: x.name})), orders: dispRows_().filter(r => String(r.Date) === date && !r.Removed).map(dispOut_)};
}
// "Crew live" tab: one row per driver/helper with where their phone last was (no PINs here; the dashboard reads it)
const LHEAD = ["Name", "Role", "With driver", "Truck", "Status", "Last seen", "📍 Location", "Accuracy (m)", "On shift", "Driving to", "Lat", "Lng", "ID"];
function liveSheet_(){
  const ss = SpreadsheetApp.getActive(); let sh = ss.getSheetByName("Crew live");
  if (!sh){ sh = ss.insertSheet("Crew live", Math.min(ss.getSheets().length, 2)); sh.appendRow(LHEAD); sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, LHEAD.length).setFontWeight("bold").setBackground("#e8f0fe");
    [170, 80, 150, 70, 110, 190, 130, 100, 80, 260, 95, 95, 110].forEach((w, i) => sh.setColumnWidth(i + 1, w));
    sh.getRange("F:F").setNumberFormat(DATE_FMT); orderTabs_(); }
  return sh;
}
function writeLive_(id, v){
  const sh = liveSheet_(), n = sh.getLastRow();
  let row = 0; if (n > 1){ const ids = sh.getRange(2, LHEAD.length, n - 1, 1).getValues(); const i = ids.findIndex(r => String(r[0]) === id); if (i > -1) row = i + 2; }
  const st = v.off ? "Signed out" : "Signed in";
  const vals = [v.name, v.kind === "helper" ? "Helper" : "Driver", v.kind === "helper" ? v.driver : "", v.truck || "", st,
    v.t ? new Date(v.t) : "", "", v.acc || "", v.shift ? "Yes" : "No", v.nav || "", v.lat === undefined ? "" : v.lat, v.lng === undefined ? "" : v.lng, id];
  if (row) sh.getRange(row, 1, 1, LHEAD.length).setValues([vals]); else { sh.appendRow(vals); row = sh.getLastRow(); }
  if (isFinite(v.lat) && isFinite(v.lng) && v.lat !== "")
    sh.getRange(row, 7).setRichTextValue(SpreadsheetApp.newRichTextValue().setText("📍 " + hm_(v.t)).setLinkUrl(gmap_(v.lat, v.lng)).build());
  sh.getRange(row, 5).setFontColor(v.off ? "#80868b" : "#188038").setFontWeight("bold");
}
// 👀 True when this PIN is a helper set to "View only" with every driver they ride with (and isn't a driver's PIN).
// Clocking their own shift, signing in/out, and Spot Checks (if they're a Spot Checker) are still allowed.
function viewOnlyPin_(pin, event){
  pin = normPin_(pin); if (pin.length < 4) return false;
  if (["signout", "shiftend", "shiftstart", "signin"].indexOf(String(event || "")) > -1) return false;
  if (driverRows_().some(x => normPin_(x.pin) === pin)) return false;
  const hv = helperRows_().filter(x => x.pin === pin); if (!hv.length || hv.some(x => x.canSubmit)) return false;
  if (event === "spotcheck" && hv.some(x => isSpot_("h", x.id))) return false;
  return true;
}
// Who a crew PIN belongs to (drivers and helpers only; Others aren't tracked)
function crewByPin_(pin){
  pin = normPin_(pin); if (pin.length < 4) return null;
  const cache = CacheService.getScriptCache(), hit = cache.get("who:" + pin);
  if (hit) return json_(hit, null);
  const w = crewByPinRead_(pin); if (w) cache.put("who:" + pin, JSON.stringify(w), 600);   // re-read the sheets every 10 min at most
  return w;
}
function crewByPinRead_(pin){
  const drs = driverRows_(), dr = drs.find(x => normPin_(x.pin) === pin);
  if (dr) return {key: "d:" + dr.id, name: dr.name, kind: "driver", driver: dr.name, truck: dr.truck};
  const h = helperRows_().find(x => x.pin === pin); if (!h) return null;
  const d2 = drs.find(x => x.id === h.driverId);
  return {key: "h:" + h.id, name: h.name, kind: "helper", driver: d2 ? d2.name : h.driver, truck: d2 ? d2.truck : ""};
}

// ---------- Guests: 100 ready-made PINs; the office just attaches a name and what they can see ----------
const GHEAD = ["Code", "Name", "Runs", "Run names", "Stops", "Keys", "Ends", "Updated", "Phone"];
const GUEST_COUNT = 100;
function takenCodes_(){
  const t = {}; driverRows_().forEach(x => t[normPin_(x.pin)] = 1); helperRows_().forEach(x => t[normPin_(x.pin)] = 1);
  const sh = SpreadsheetApp.getActive().getSheetByName("Guest data");
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 1).getDisplayValues().forEach(r => t[r[0]] = 1);
  return t;
}
function newCode_(taken){            // a 4-number PIN nobody else has
  for (let k = 0; k < 20000; k++){ const c = String(Math.floor(Math.random() * 10000)).padStart(4, "0"); if (!taken[c]){ taken[c] = 1; return c; } }
  throw new Error("No free PINs left");
}
function guests_(){
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName("Guest data");
  if (!sh){
    sh = ss.insertSheet("Guest data"); sh.hideSheet(); sh.appendRow(GHEAD); sh.setFrozenRows(1); sh.getRange(1, 1, 1, GHEAD.length).setFontWeight("bold");
    [110, 180, 200, 420, 200, 120, 190, 190, 140].forEach((w, i) => sh.setColumnWidth(i + 1, w)); sh.hideColumns(6);
    sh.getRange("G:H").setNumberFormat(DATE_FMT);
  }
  sh.getRange("A:A").setNumberFormat("@"); sh.getRange("I:I").setNumberFormat("@");
  if (sh.getRange(1, 9).getValue() !== "Phone") sh.getRange(1, 9).setValue("Phone").setFontWeight("bold");
  const have = Math.max(0, sh.getLastRow() - 1), taken = takenCodes_();
  // free slots still holding an old-style PIN get a 4-number one
  if (have){ const v = sh.getRange(2, 1, have, 2).getDisplayValues(); v.forEach((r, i) => { if (!r[1] && !PIN_OK(r[0])) sh.getRange(i + 2, 1).setValue(newCode_(taken)); }); }
  if (have < GUEST_COUNT){
    const rows = [];
    for (let i = have; i < GUEST_COUNT; i++) rows.push([newCode_(taken), "", "", "", "", "", "", "", ""]);
    sh.getRange(have + 2, 1, rows.length, GHEAD.length).setValues(rows);
  }
  return sh;
}
function guestRows_(){
  const sh = guests_(), n = sh.getLastRow();
  const rg = sh.getRange(2, 1, n - 1, GHEAD.length), vals = rg.getValues(), shown = rg.getDisplayValues();
  return vals.map((r, i) => ({row: i + 2, code: shown[i][0], name: String(r[1] || ""), runs: json_(r[2], []), runNames: String(r[3] || ""), stops: json_(r[4], {}),
    keys: json_(r[5], {}), expires: r[6] instanceof Date ? r[6].getTime() : 0, updated: r[7] instanceof Date ? r[7].getTime() : 0, phone: shown[i][8]}));
}
const pinTaken_ = (pin, exceptDriver, exceptHelper, exceptGuestRow) => driverRows_().some(x => x.id !== String(exceptDriver || "") && normPin_(x.pin) === pin)
  || helperRows_().some(x => x.id !== String(exceptHelper || "") && x.pin === pin) || guestRows_().some(x => x.row !== exceptGuestRow && x.code === pin);

// A helper can only be added if their phone number is already on the office's Others list (name optional; taken from Others if blank)
const ph10_ = p => { let x = String(p || "").replace(/\D/g, ""); if (x.length === 11 && x[0] === "1") x = x.slice(1); return x.length === 10 ? x : ""; };
function newHelper_(v, dr, by){
  const ph = ph10_(v.phone); if (!ph) return {ok: false, error: "phone"};
  const g = guestRows_().find(x => x.name && ph10_(x.phone) === ph);
  if (!g) return {ok: false, error: "not in others"};
  const was = helperRows_().find(x => ph10_(x.phone) === ph);        // a helper rides with one driver only (a driver can have many helpers)
  if (was) return was.driverId === dr.id ? {ok: false, error: "already helper"} : {ok: false, error: "helper elsewhere", driver: was.driver};
  const name = String(v.name || "").trim().replace(/\s+/g, " ") || g.name, phone = String(v.phone).trim();
  const pin = g.code, id = Utilities.getUuid().slice(0, 8);          // same PIN they already have under Others
  helpers_().appendRow([id, name, phone, pin, dr.id, dr.name, by, new Date(), v.canSubmit ? "yes" : "no"]);
  refreshInfo_();
  return {ok: true, helper: {id: id, name: name, phone: phone, pin: pin, canSubmit: !!v.canSubmit}};
}
// Combines two drivers' run keys: full access wins; partial access (picked properties) is added together
function mergeKeys_(a, b){
  const out = Object.assign({}, a), full = k => typeof k === "string" || (k && k.k && !k.only);
  Object.keys(b).forEach(id => {
    const x = out[id], y = b[id];
    if (!x || full(y)) out[id] = y;
    else if (full(x)) return;
    else if (x.s && y.s) out[id] = {h: x.h || y.h, s: Object.assign({}, x.s, y.s)};
    else if (x.only && y.only) out[id] = {k: x.k || y.k, only: x.only.concat(y.only.filter(n => x.only.indexOf(n) < 0))};
    else out[id] = y;
  });
  return out;
}
// Keeps each helper's PIN the same as their PIN under Others (matched by phone). Also runnable from the editor.
function syncHelperPins(){
  const gs = guestRows_().filter(x => x.name), sh = helpers_(), hs = helperRows_();
  gs.forEach(g => { const ph = ph10_(g.phone); if (!ph) return;
    const mine = hs.filter(h => ph10_(h.phone) === ph);
    if (mine.length && !mine.some(h => h.pin === g.code)) sh.getRange(mine[0].row, 4).setNumberFormat("@").setValue(g.code); });   // first driver keeps the Others PIN
  refreshInfo_();
}
function api_(d){
  if (d.action === "login"){
    const cache = CacheService.getScriptCache(), fails = Number(cache.get("pinFails") || 0);
    if (fails >= 30) return {ok: false, error: "locked"};
    const pin = normPin_(d.pin);
    const drv = pin.length >= 4 && driverRows_().find(x => normPin_(x.pin) === pin);
    if (drv){
      if (d.log) signIn_(drv.name, d.log, d.device);
      return {ok: true, name: drv.name, runs: drv.runs, keys: drv.keys, logKey: CREW_KEY, kind: "driver", truck: drv.truck, spot: isSpot_("d", drv.id), sections: drv.sections || SECS};
    }
    const hps = pin.length >= 4 ? helperRows_().filter(x => x.pin === pin) : [];
    if (hps.length){
      // a helper can ride with more than one driver: they see all of those drivers' runs
      const drs = driverRows_(), mine = hps.map(h => ({h: h, dr: drs.find(x => x.id === h.driverId)})).filter(x => x.dr);
      if (!mine.length) return {ok: false, error: "bad pin"};
      let runs = [], keys = {};
      mine.forEach(m => { (m.dr.runs || []).forEach(r => { if (runs.indexOf(r) < 0) runs.push(r); }); keys = mergeKeys_(keys, m.dr.keys || {}); });
      const name = hps[0].name + " (Helper)", dn = mine.map(m => m.dr.name).join(" & ");
      return {ok: true, name: name, runs: runs, keys: keys, logKey: CREW_KEY, kind: "helper", driverName: dn, truck: mine[0].dr.truck, canSubmit: mine.some(m => m.h.canSubmit), sections: mine.reduce((a, m) => { (m.dr.sections || SECS).forEach(x => { if (a.indexOf(x) < 0) a.push(x); }); return a; }, []), spot: hps.some(h => isSpot_("h", h.id))};
    }
    const g = pin.length >= 4 && guestRows_().find(x => x.name && x.code === pin);
    if (g){
      if (g.expires && Date.now() > g.expires) return {ok: false, error: "expired"};
      const name = g.name + " (Other)";
      if (d.log) signIn_(name, d.log, d.device);
      return {ok: true, name: name, runs: g.runs, keys: g.keys, logKey: CREW_KEY, guest: true, kind: "guest", sections: ["snow"]};
    }
    cache.put("pinFails", String(fails + 1), 600);
    return {ok: false, error: "bad pin"};
  }
  // ----- a signed-in driver: their truck for the day, and their helpers -----
  if (d.action === "crew.truck" || d.action === "crew.helpers" || d.action === "crew.addHelper" || d.action === "crew.setHelper"){
    const me = driverRows_().find(x => normPin_(x.pin) === normPin_(d.pin) && normPin_(d.pin).length >= 4);
    if (!me) return {ok: false, error: "not a driver"};
    if (d.action === "crew.truck"){ drivers_().getRange(me.row, 10, 1, 2).setValues([[String(d.truck || ""), (d.helpers || []).join(", ")]]); return {ok: true}; }
    if (d.action === "crew.helpers") return {ok: true, helpers: helperRows_().filter(x => x.driverId === me.id).map(x => ({id: x.id, name: x.name, phone: x.phone, pin: x.pin, canSubmit: x.canSubmit}))};
    if (d.action === "crew.setHelper"){ const h = helperRows_().find(x => x.id === String(d.id) && x.driverId === me.id); if (!h) return {ok: false, error: "not your helper"};
      helpers_().getRange(h.row, 9).setValue(d.canSubmit ? "yes" : "no"); refreshInfo_(); return {ok: true}; }
    return newHelper_(d.helper || {}, me, me.name);
  }
  // ----- live location: a signed-in driver or helper phone says where it is (while the app is open) -----
  if (d.action === "crew.ping"){
    const who = crewByPin_(d.pin); if (!who) return {ok: false, error: "not crew"};
    const props = PropertiesService.getScriptProperties(), key = "live:" + who.key, old = json_(props.getProperty(key), {});
    const lat = +d.lat, lng = +d.lng, has = isFinite(lat) && isFinite(lng) && !(lat === 0 && lng === 0);
    if (!has && !d.off) return {ok: false, error: "no gps"};
    props.setProperty(key, JSON.stringify({name: who.name, kind: who.kind, driver: who.driver, truck: String(d.truck || who.truck || ""),
      lat: has ? lat : old.lat, lng: has ? lng : old.lng, acc: has ? Math.round(+d.acc || 0) : old.acc, t: has ? Date.now() : (old.t || Date.now()),
      off: !!d.off, offT: d.off ? Date.now() : "", shift: !!d.shift, nav: String(d.nav || "").slice(0, 120)}));
    try { writeLive_(who.key, json_(props.getProperty(key), {})); } catch(e){}
    try { archiveTick_(2); } catch(e){}   // background: move old day tabs to the monthly archive, a couple at a time
    try { runPendingTick_(); } catch(e){}
    return {ok: true};
  }
  // ----- Shared work: what's been recorded on these runs this storm (only runs that changed since the phone last asked) -----
  // work.add: sent the moment a driver taps Submit (before the photo and log entry), so other phones see it within seconds
  if (d.action === "work.add"){ if (d.key !== CREW_KEY && !crewByPin_(d.pin)) return {ok: false, error: "not crew"};
    if (viewOnlyPin_(d.pin, "work")) return {ok: false, error: "view only"};
    const parts = Array.isArray(d.parts) ? d.parts.slice(0, 10) : [];
    parts.forEach(x => { if (x && (x.w || x.r) && d.run) workAdd_(String(d.run), String(d.stop), String(x.n || ""), String(x.w || ""), +d.t || Date.now(), String(d.wid || ""), x.r ? String(x.r) : ""); });
    return {ok: true}; }
  // ⚡ Force update: every open app asks this about once a minute; a newer stamp than its own makes it reload right away
  if (d.action === "app.ver") return {ok: true, force: +(PropertiesService.getScriptProperties().getProperty("forceT") || 0)};
  // Salt Reloading Sites: lockbox combos, sent only to signed-in crew (never in the public app code)
  if (d.action === "salt.sites"){ if (d.key !== CREW_KEY && !crewByPin_(d.pin)) return {ok: false, error: "not crew"};
    return {ok: true, codes: SALT_CODES}; }
  // Firebase pass: a phone that signed in anonymously to Firebase is let in for 3 days once its PIN / crew key checks out
  if (d.action === "fb.join"){
    const admin = d.admin === ADMIN_KEY, cr = admin || d.key === CREW_KEY ? null : crewByPin_(d.pin);
    if (!admin && d.key !== CREW_KEY && !cr) return {ok: false, error: "not crew"};
    const uid = String(d.uid || ""); if (!/^[A-Za-z0-9]{10,64}$/.test(uid)) return {ok: false, error: "bad uid"};
    const exp = new Date(Date.now() + 3 * 864e5), vo = !admin && viewOnlyPin_(d.pin, "work");
    const ok = fsCommit_([["crew/" + uid, {role: admin ? "admin" : "crew", name: String(d.name || (cr && cr.name) || "").slice(0, 80), exp: exp, vo: vo}]]);
    return ok ? {ok: true, exp: +exp, vo: vo} : {ok: false, error: "firebase"};
  }
  if (d.action === "work.get"){
    if (d.key !== CREW_KEY && !crewByPin_(d.pin)) return {ok: false, error: "not crew"};
    const props = PropertiesService.getScriptProperties(), last = json_(props.getProperty("wkT"), {}), have = d.have || {}, out = {};
    (Array.isArray(d.runs) ? d.runs : []).slice(0, 80).forEach(r => { r = String(r); if (last[r] && last[r] > (+have[r] || 0)) out[r] = json_(props.getProperty("wk:" + r), []); });
    return {ok: true, t: last, runs: out};
  }
  // ----- Notifications: the driver ids a phone should follow (a driver: themself; a helper: the drivers they ride with) -----
  // Android app: register this phone for notifications (same people / tags as the website's push.ids)
  if (d.action === "fcm.reg" || d.action === "fcm.unreg"){
    const token = String(d.token || ""); if (token.length < 20 || token.length > 4096) return {ok: false, error: "bad token"};
    if (d.action === "fcm.unreg"){ fsDelete_("fcm/" + fcmDocId_(token)); return {ok: true}; }
    let tags = [], pin = "";
    if (d.admin === ADMIN_KEY) tags = ["office"];
    else {
      pin = normPin_(d.pin); if (pin.length < 4) return {ok: false, error: "bad pin"};
      const dr = driverRows_().find(x => normPin_(x.pin) === pin);
      const hs = dr ? [] : helperRows_().filter(h => h.pin === pin), ids = dr ? [dr.id] : hs.map(h => h.driverId);
      tags = ids.map(id => "d_" + id).concat(dr ? ["p_d" + dr.id] : hs.map(h => "p_h" + h.id));
    }
    if (!tags.length) return {ok: false, error: "not crew"};
    if (!fsCommit_([["fcm/" + fcmDocId_(token), {token: token, tags: tags, lang: d.lang === "es" ? "es" : "en", t: Date.now()}]])) return {ok: false, error: "firebase"};
    if (d.test){
      const c = CacheService.getScriptCache(), ck = "ftest:" + fcmDocId_(token); if (c.get(ck)) return {ok: false, error: "wait"}; c.put(ck, "1", 60);
      const r = fcmSend_(null, {title: "🔔 Test", body: "Notifications are working on this phone."}, {title: "🔔 Prueba", body: "Las notificaciones funcionan en este teléfono."}, token);
      return {ok: !!r.ok, tags: tags, test: r.ok ? "sent" : (r.error || "failed")};
    }
    return {ok: true, tags: tags};
  }
  if (d.action === "push.ids"){
    const pin = normPin_(d.pin); if (pin.length < 4) return {ok: false, error: "bad pin"};
    const dr = driverRows_().find(x => normPin_(x.pin) === pin);
    const hs = dr ? [] : helperRows_().filter(h => h.pin === pin), ids = dr ? [dr.id] : hs.map(h => h.driverId);
    const me = dr ? ["p_d" + dr.id] : hs.map(h => "p_h" + h.id);
    try { runPendingTick_(); } catch(e){}
    if (d.test && ids.length){                                      // "Send me a test" in the app (once a minute at most)
      const c = CacheService.getScriptCache(); if (c.get("ptest:" + pin)) return {ok: false, error: "wait"}; c.put("ptest:" + pin, "1", 60);
      const r = pushTo_(dr ? [dr.id] : ids.slice(0, 1), {title: "🔔 Test", body: "Notifications are working on this phone."}, {title: "🔔 Prueba", body: "Las notificaciones funcionan en este teléfono."});
      return {ok: !!r.ok, ids: ids, me: me, test: r.ok ? "sent" : (r.error || r.code || "failed")};
    }
    return ids.length ? {ok: true, ids: ids, me: me} : {ok: false, error: "not crew"};
  }
  // ----- East-West Disposal: a driver's (or their helper's) confirmed orders for today -----
  if (d.action === "disposal.mine"){
    const pin = normPin_(d.pin); if (pin.length < 4) return {ok: false, error: "bad pin"};
    const drs = driverRows_(), dr = drs.find(x => normPin_(x.pin) === pin);
    let ids = dr && inSec_(dr, "disposal") ? [dr.id] : [];   // disposal has no helpers
    if (!ids.length) return {ok: true, orders: [], none: true};
    const date = dispToday_();
    return {ok: true, date: date, sync: json_(PropertiesService.getScriptProperties().getProperty("dispSync"), null), pinFix: pinFix_(),
      orders: dispRows_().filter(r => String(r.Date) === date && !r.Removed && r.Status !== "check" && ids.indexOf(String(r["Driver ID"])) > -1).map(dispOut_)};
  }
  // ----- SMS: a driver texts their own helper (only their helper's number) from the office number -----
  if (d.action === "sms.helper"){
    const pin = normPin_(d.pin), me = driverRows_().find(x => normPin_(x.pin) === pin); if (!me) return {ok: false, error: "not a driver"};
    const h = helperRows_().find(x => x.id === String(d.helperId) && x.driverId === me.id); if (!h) return {ok: false, error: "not your helper"};
    const r = smsSend_(h.phone, d.text, "Snow", me.name); return {ok: r.ok, error: r.ok ? "" : (r.error || "not sent"), result: r};
  }
  // ----- Crew contacts: a driver who has work assigned today sees the other drivers' and helpers' numbers -----
  if (d.action === "crew.directory"){
    const pin = normPin_(d.pin), drs = driverRows_(), me = pin.length >= 4 && drs.find(x => normPin_(x.pin) === pin);
    if (!me) return {ok: false, error: "not a driver"};
    // Each section has its own contact list: a snow sign-in sees only snow crew, disposal only disposal, commercial only commercial
    const sec = SECS.indexOf(d.section) > -1 ? d.section : "";
    const inMine = x => !sec || inSec_(x, sec);
    const hasRuns = () => (me.runs || []).length > 0;
    const hasComm = () => { try { return commRoutes_().some(r => r.driverId === me.id); } catch(e){ return false; } };
    const hasDisp = () => { try { const date = dispToday_(); return dispRows_().some(r => String(r.Date) === date && !r.Removed && String(r["Driver ID"]) === me.id); } catch(e){ return false; } };
    const assigned = sec === "snow" ? hasRuns() : sec === "commercial" ? hasComm() : sec === "disposal" ? hasDisp() : (hasRuns() || hasComm() || hasDisp());
    if (!assigned) return {ok: true, assigned: false, people: []};
    const ph = x => String(x || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""), people = [];
    drs.forEach(x => { if (x.id !== me.id && x.name && inMine(x) && ph(x.phone).length === 10) people.push({name: String(x.name), phone: ph(x.phone), kind: "Driver", truck: x.truck || ""}); });
    if (sec !== "disposal") helperRows_().forEach(h => { const dr = drs.find(x => x.id === h.driverId);   // disposal has no helpers
      if (h.name && dr && inMine(dr) && ph(h.phone).length === 10) people.push({name: h.name, phone: ph(h.phone), kind: "Helper", with: String(dr.name)}); });
    people.sort((a, b) => a.name.localeCompare(b.name));
    return {ok: true, assigned: true, people: people};
  }
  // ----- East-West Commercial: the routes given to a driver (or to the driver their helper rides with) -----
  if (d.action === "commercial.mine"){
    const pin = normPin_(d.pin); if (pin.length < 4) return {ok: false, error: "bad pin"};
    const dr = driverRows_().find(x => normPin_(x.pin) === pin);
    const ids = dr ? (inSec_(dr, "commercial") ? [dr.id] : []) : helperRows_().filter(h => h.pin === pin).map(h => h.driverId);
    return {ok: true, sync: json_(PropertiesService.getScriptProperties().getProperty("commSync"), null), pinFix: pinFix_(),
      routes: ids.length ? commRoutes_().filter(r => ids.indexOf(r.driverId) > -1) : [], date: dispToday_()};
  }
  // the dashboard opened from the app carries its private key: it may list the crew and send texts without the passcode
  if (d.dashKey && d.dashKey === DASH_TOKEN && ["drivers.list", "guests.list", "sms.send", "push.send"].indexOf(d.action) > -1) d.admin = ADMIN_KEY;
  if (d.admin !== ADMIN_KEY) return {ok: false, error: "not admin"};
  if (d.action === "commercial.push"){ const b = commByDriver_(), r = commPush_(d); if (r && r.ok) commNotify_(b, commByDriver_()); return r; }
  if (d.action === "dash.link") return {ok: true, url: DASH_EMBED + "?k=" + DASH_TOKEN + "&embed=1"};
  if (d.action === "sms.send"){
    const to = (Array.isArray(d.to) ? d.to : [d.to]).map(x => String(x || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "")).filter(x => x.length === 10);
    const uniq = to.filter((x, i) => to.indexOf(x) === i).slice(0, 60);
    if (!uniq.length) return {ok: false, error: "no numbers"};
    if (!String(d.text || "").trim()) return {ok: false, error: "no text"};
    const results = uniq.map(n => smsSend_(n, d.text, d.app, "Admin"));
    return {ok: results.some(r => r.ok), sent: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, results: results};
  }
  if (d.action === "commercial.list") return {ok: true, pinFix: pinFix_(), date: String(d.date || dispToday_()), routes: commRoutes_(d.date), sync: json_(PropertiesService.getScriptProperties().getProperty("commSync"), null),
    drivers: driverRows_().filter(x => inSec_(x, "commercial")).map(x => ({id: x.id, name: x.name}))};
  if (d.action === "commercial.assign"){
    const pushBefore = commByDriver_();
    const as = commAssign_(), num = String(d.num || ""); if (num !== "M-F" && num !== "MP M-S") return {ok: false, error: "no route"};
    if (d.driverId){ if (!driverRows_().some(x => x.id === String(d.driverId))) return {ok: false, error: "driver not found"}; as[num] = String(d.driverId); }
    else delete as[num];
    PropertiesService.getScriptProperties().setProperty("commAssign", JSON.stringify(as));
    commNotify_(pushBefore, commByDriver_());
    return {ok: true, assign: as};
  }
  if (d.action === "disposal.push") return dispPush_(d);
  if (d.action === "disposal.list") return dispList_(d.date);
  if (d.action === "disposal.assign"){
    const date = String(d.date || dispToday_()), rows = dispRows_(), drs = driverRows_(), codes = dispCodes_();
    const r = rows.find(x => String(x.Date) === date && String(x.ID) === String(d.id)); if (!r) return {ok: false, error: "order not found"};
    const pushBefore = dispByDriver_(rows, date);
    const dr = d.driverId ? drs.find(x => x.id === String(d.driverId)) : null;
    if (d.driverId && !dr) return {ok: false, error: "driver not found"};
    Object.assign(r, {"Driver ID": dr ? dr.id : "", Driver: dr ? dr.name : "", Status: dr ? "set" : "check", Reason: dr ? "Picked by the office" : "Not assigned yet", Updated: new Date()});
    let also = 0;
    if (d.remember && dr && r["Dispatch driver"]){               // "LEA always means this driver": save it and fix that code's other unsure orders
      const c = String(r["Dispatch driver"]).trim().toUpperCase(); codes[c] = dr.id;
      PropertiesService.getScriptProperties().setProperty("dispCodes", JSON.stringify(codes));
      rows.forEach(x => { if (x !== r && String(x.Date) === date && x.Status === "check" && String(x["Dispatch driver"]).trim().toUpperCase() === c){
        Object.assign(x, {"Driver ID": dr.id, Driver: dr.name, Status: "auto", Reason: "Saved match " + c, Updated: new Date()}); also++; } });
    }
    dispWrite_(rows);
    if (date === dispToday_()) dispNotify_(pushBefore, dispByDriver_(rows, date));
    return {ok: true, also: also, order: dispOut_(r)};
  }
  if (d.action === "disposal.forget"){ const codes = dispCodes_(); delete codes[String(d.code || "").toUpperCase()]; PropertiesService.getScriptProperties().setProperty("dispCodes", JSON.stringify(codes)); return {ok: true, codes: codes}; }
  if (d.action === "live.list"){
    const all = PropertiesService.getScriptProperties().getProperties(), old = Date.now() - 30 * 864e5, out = [];
    Object.keys(all).forEach(k => { if (k.indexOf("live:") !== 0) return; const v = json_(all[k], null);
      if (!v || (v.t || 0) < old){ PropertiesService.getScriptProperties().deleteProperty(k); return; }
      v.id = k.slice(5); out.push(v); });
    out.sort((a, b) => (b.t || 0) - (a.t || 0));
    return {ok: true, people: out, now: Date.now()};
  }
  if (d.action === "drivers.list"){
    const hs = helperRows_(), all = driverRows_(), sec = SECS.indexOf(String(d.section || "")) > -1 ? String(d.section) : "";
    return {ok: true, v: 4, section: sec, drivers: all.filter(x => inSec_(x, sec)).map(x => ({id: x.id, name: x.name, pin: x.pin, runs: x.runs, stops: x.stops, phone: x.phone, sections: x.sections, spot: isSpot_("d", x.id),
      helpers: hs.filter(h => h.driverId === x.id).map(h => ({id: h.id, name: h.name, phone: h.phone, pin: h.pin, canSubmit: h.canSubmit, spot: isSpot_("h", h.id)}))})),
      others: sec ? all.filter(x => !inSec_(x, sec)).map(x => ({id: x.id, name: x.name, phone: x.phone, sections: x.sections})) : []};
  }
  // Disposal / Commercial: name, PIN and phone only (Snow runs are left as they are); joins this section
  if (d.action === "drivers.saveBasic"){
    const v = d.driver || {}, sec = String(d.section || ""); if (SECS.indexOf(sec) < 0) return {ok: false, error: "no section"};
    const pin = normPin_(v.pin), rows = driverRows_(); let ex = v.id ? rows.find(x => x.id === String(v.id)) : null;
    if (v.id && !ex) return {ok: false, error: "Driver not found"};
    if (!ex){                                                    // already a driver in another section: one person, one PIN everywhere
      const same = rows.find(x => (nameKey_(x.name) && nameKey_(x.name) === nameKey_(v.name)) || (ph10_(x.phone).length === 10 && ph10_(x.phone) === ph10_(v.phone)));
      if (same){ const secs = same.sections.indexOf(sec) > -1 ? same.sections : same.sections.concat(sec);
        drivers_().getRange(same.row, 12).setValue(secs.join(", ")); refreshInfo_();
        return {ok: true, id: same.id, joined: true, pin: same.pin, name: same.name}; }
    }
    if (!PIN_OK(pin) && !(ex && normPin_(ex.pin) === pin)) return {ok: false, error: "bad pin format"};
    if (pinTaken_(pin, v.id)) return {ok: false, error: "pin taken"};
    const sh = drivers_();
    if (ex){
      const secs = ex.sections.indexOf(sec) > -1 ? ex.sections : ex.sections.concat(sec);
      sh.getRange(ex.row, 3).setNumberFormat("@"); sh.getRange(ex.row, 9).setNumberFormat("@");
      sh.getRange(ex.row, 2, 1, 2).setValues([[v.name, pin]]); sh.getRange(ex.row, 7).setValue(new Date());
      sh.getRange(ex.row, 9).setValue(String(v.phone || "")); sh.getRange(ex.row, 12).setValue(secs.join(", "));
      refreshInfo_(); return {ok: true, id: ex.id};
    }
    const id = Utilities.getUuid().slice(0, 8), row = sh.getLastRow() + 1;
    sh.getRange(row, 3).setNumberFormat("@"); sh.getRange(row, 9).setNumberFormat("@");
    sh.getRange(row, 1, 1, DHEAD.length).setValues([[id, v.name, pin, "[]", "", "{}", new Date(), "{}", String(v.phone || ""), "", "", sec]]).setWrap(true).setVerticalAlignment("top");
    refreshInfo_(); return {ok: true, id: id};
  }
  // add someone who's already a driver in another section
  if (d.action === "drivers.join"){
    const sec = String(d.section || ""), ex = driverRows_().find(x => x.id === String(d.id));
    if (SECS.indexOf(sec) < 0 || !ex) return {ok: false, error: "Driver not found"};
    if (ex.sections.indexOf(sec) < 0) drivers_().getRange(ex.row, 12).setValue(ex.sections.concat(sec).join(", "));
    refreshInfo_(); return {ok: true};
  }
  if (d.action === "drivers.save"){
    const v = d.driver || {}, pin = normPin_(v.pin), rows = driverRows_(), ex = rows.find(x => x.id === String(v.id || "x"));
    if (!PIN_OK(pin) && !(ex && normPin_(ex.pin) === pin)) return {ok: false, error: "bad pin format"};
    if (pinTaken_(pin, v.id)) return {ok: false, error: "pin taken"};
    const id = v.id ? String(v.id) : Utilities.getUuid().slice(0, 8);
    const vals = [id, v.name, pin, JSON.stringify(v.runs || []), (v.runNames || []).join(" · "), JSON.stringify(v.keys || {}), new Date(), JSON.stringify(v.stops || {}),
      String(v.phone || ""), ex ? ex.truck : "", ex ? ex.typedHelpers : "",
      ex ? (d.section && ex.sections.indexOf(d.section) < 0 ? ex.sections.concat(d.section) : ex.sections).join(", ") : (SECS.indexOf(d.section) > -1 ? d.section : "snow")];
    const sh = drivers_(), row = ex ? ex.row : sh.getLastRow() + 1;
    sh.getRange(row, 3).setNumberFormat("@"); sh.getRange(row, 9).setNumberFormat("@");          // keep PINs like 0123 exactly as typed
    sh.getRange(row, 1, 1, DHEAD.length).setValues([vals]).setWrap(true).setVerticalAlignment("top");
    refreshInfo_();
    if (ex && JSON.stringify([ex.runs || [], ex.stops || {}]) !== JSON.stringify([v.runs || [], v.stops || {}])) snowNotify_([id], "runs");
    return {ok: true, id: id};
  }
  if (d.action === "drivers.delete"){
    const ex = driverRows_().find(x => x.id === String(d.id)), sec = String(d.section || "");
    if (ex && SECS.indexOf(sec) > -1 && ex.sections.some(x => x !== sec)){        // still in another section: only leave this one
      const sh = drivers_(); sh.getRange(ex.row, 12).setValue(ex.sections.filter(x => x !== sec).join(", "));
      if (sec === "snow") sh.getRange(ex.row, 4, 1, 5).setValues([["[]", "", "{}", new Date(), "{}"]]);   // no Snow runs any more
      refreshInfo_(); return {ok: true, left: sec};
    }
    if (ex){ drivers_().deleteRow(ex.row); helperRows_().filter(h => h.driverId === ex.id).reverse().forEach(h => helpers_().deleteRow(h.row)); }
    refreshInfo_();
    return {ok: true};
  }
  if (d.action === "helpers.save"){
    const v = d.helper || {}, dr = driverRows_().find(x => x.id === String(v.driverId));
    if (!dr) return {ok: false, error: "Driver not found"};
    return newHelper_(v, dr, "Admin");
  }
  // 🔍 Spot Checker: a driver ("d") or helper ("h") who can submit spot checks (every admin can too)
  if (d.action === "spot.set"){
    const props = PropertiesService.getScriptProperties(), m = json_(props.getProperty("spotCk"), {}), k = (d.kind === "h" ? "h" : "d") + String(d.id || "");
    if (k.length < 2) return {ok: false, error: "no id"};
    if (d.on) m[k] = 1; else delete m[k];
    props.setProperty("spotCk", JSON.stringify(m)); return {ok: true};
  }
  if (d.action === "helpers.permission"){
    const h = helperRows_().find(x => x.id === String(d.id)); if (!h) return {ok: false, error: "Helper not found"};
    helpers_().getRange(h.row, 9).setValue(d.canSubmit ? "yes" : "no"); refreshInfo_(); return {ok: true};
  }
  if (d.action === "helpers.delete"){
    const h = helperRows_().find(x => x.id === String(d.id)); if (h) helpers_().deleteRow(h.row);
    refreshInfo_();
    return {ok: true};
  }
  if (d.action === "runs.save"){
    const runs = d.runs || [], props = PropertiesService.getScriptProperties(), sigs = {};
    writeRuns_(runs);
    // Only a Publish counts: remember which runs changed, and notify their drivers once the new files are live on the website
    runs.forEach(x => { if (x.sig) sigs[x.name] = String(x.sig); });
    if (+d.published && Array.isArray(d.deadlines))           // time-priority stops (a real deadline in the notes) for deadlineCheck
      props.setProperty("snowDeadlines", JSON.stringify(d.deadlines.filter(x => x && x.run && x.stop && /^\d\d:\d\d$/.test(x.time)).slice(0, 400)
        .map(x => ({run: String(x.run), stop: String(x.stop), name: String(x.name || "").slice(0, 80), time: x.time}))));
    if (+d.published && Object.keys(sigs).length){
      const old = json_(props.getProperty("runSigs"), null);
      props.setProperty("runSigs", JSON.stringify(sigs));
      const changed = old ? Object.keys(sigs).filter(n => n in old && old[n] !== sigs[n]) : [];
      const who = changed.length ? driverRows_().filter(x => inSec_(x, "snow") && changed.some(n => String(x.runNames || "").indexOf(n) > -1)).map(x => x.id) : [];
      if (who.length){
        const pend = json_(props.getProperty("runPending"), {who: []});
        props.setProperty("runPending", JSON.stringify({at: +d.published, set: Date.now(), who: pend.who.concat(who).filter((x, i, a) => a.indexOf(x) === i)}));
      }
    }
    return {ok: true};
  }
  if (d.action === "pins.save"){                              // Disposal / Commercial: pins the office moved, published from the app
    const fix = pinFix_(), inc = d.fix && typeof d.fix === "object" ? d.fix : {}; let n = 0;
    Object.keys(inc).forEach(k => { const v = inc[k], key = pinKey_(k); if (!key) return;
      if (v === null){ delete fix[key]; n++; return; }
      const lat = +v[0], lng = +v[1]; if (isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180){ fix[key] = [+lat.toFixed(6), +lng.toFixed(6)]; n++; } });
    PropertiesService.getScriptProperties().setProperty("pinFix", JSON.stringify(fix));
    return {ok: true, saved: n, total: Object.keys(fix).length};
  }
  if (d.action === "app.force"){                              // ☰ → ⚡ Force update (admin): every phone reloads the newest app and routes
    const t = Date.now(); PropertiesService.getScriptProperties().setProperty("forceT", String(t)); return {ok: true, force: t};
  }
  if (d.action === "push.send"){                              // ☰ → 🔔 Send notification: the office picks who and writes the message
    const title = String(d.title || "").trim().slice(0, 80) || "East-West", body = String(d.body || "").trim().slice(0, 500);
    if (!body) return {ok: false, error: "no message"};
    const r = pushTags_(d.to || [], {title: title, body: body});
    return {ok: !!r.ok, error: r.ok ? "" : (r.error || ("code " + r.code)), result: r};
  }
  if (d.action === "push.test"){
    const r = pushTo_([String(d.driverId || "")], {title: "🔔 Test from the office", body: "Notifications are working on this phone."}, {title: "🔔 Prueba de la oficina", body: "Las notificaciones funcionan en este teléfono."});
    return {ok: !!r.ok, result: r};
  }
  if (d.action === "guests.list"){
    const all = guestRows_();
    return {ok: true, free: all.filter(x => !x.name).length,
      guests: all.filter(x => x.name).map(x => ({code: x.code, name: x.name, runs: x.runs, stops: x.stops, expires: x.expires, updated: x.updated, phone: x.phone}))};
  }
  if (d.action === "guests.save"){
    const v = d.guest || {}, all = guestRows_();
    const g = v.code ? all.find(x => x.code === String(v.code)) : all.find(x => !x.name);
    if (!g) return {ok: false, error: v.code ? "Guest not found" : "no free guest"};
    let code = g.code;
    if (v.pin !== undefined && v.pin !== "" && normPin_(v.pin) !== g.code){        // the office chose or changed this guest's PIN
      const np = normPin_(v.pin);
      if (!PIN_OK(np)) return {ok: false, error: "bad pin format"};
      if (pinTaken_(np, "", "", g.row)) return {ok: false, error: "pin taken"};
      guests_().getRange(g.row, 1).setNumberFormat("@").setValue(np); code = np;
    }
    guests_().getRange(g.row, 2, 1, GHEAD.length - 1).setValues([[v.name, JSON.stringify(v.runs || []), (v.runNames || []).join(" · "),
      JSON.stringify(v.stops || {}), JSON.stringify(v.keys || {}), v.expires ? new Date(v.expires) : "", new Date(), String(v.phone || "")]]);
    if (code !== g.code) helperRows_().filter(h => h.pin === g.code).forEach(h => helpers_().getRange(h.row, 4).setNumberFormat("@").setValue(code));   // helper PIN follows
    refreshInfo_();
    return {ok: true, code: code};
  }
  if (d.action === "guests.end"){
    const g = guestRows_().find(x => x.code === String(d.code));
    if (g){ const ph = ph10_(g.phone);                       // their Others access ended, so did helping (for every driver)
      helperRows_().filter(h => h.pin === g.code || (ph && ph10_(h.phone) === ph)).reverse().forEach(h => helpers_().deleteRow(h.row)); }
    if (g) guests_().getRange(g.row, 1, 1, GHEAD.length).setValues([[newCode_(takenCodes_()), "", "", "", "", "", "", "", ""]]);
    refreshInfo_();
    return {ok: true};
  }
  return {ok: false, error: "Unknown action"};
}

// ---------- Runs tab: every run with its stops, distance and time (sent by the app when the admin publishes or updates) ----------
const fmtMin_ = s => { const m = Math.round(s / 60); return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60) + " min"; };
function serviceAvg_(){
  // average Service Start → Service Stop time per run, from every day tab
  const out = {};
  logSheets_().forEach(sh => {
    const n = sh.getLastRow(); if (n < 2) return;
    const h = head_(sh), r = h.indexOf("Run"), a = h.indexOf("📍 Service start"), b = h.indexOf("📍 Service end"); if (r < 0 || a < 0 || b < 0) return;
    sh.getRange(2, 1, n - 1, h.length).getDisplayValues().forEach(v => {
      const d = pinSpan_(v[a], v[b]); if (d){ const k = String(v[r]); (out[k] = out[k] || []).push(d); }
    });
  });
  return out;
}
function writeRuns_(runs){
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName("Runs");
  if (!sh) sh = ss.insertSheet("Runs", 1);
  sh.clear();
  const avg = serviceAvg_();
  const head = ["Run", "Stops", "Distance, first to last stop (km)", "Driving time", "Avg time at each stop (from log)", "Est. total time", "Service runs logged"];
  let tStops = 0, tDist = 0, tDur = 0;
  const rows = runs.map(x => {
    const a = avg[x.name] || [], m = a.length ? a.reduce((p, q) => p + q, 0) / a.length : 0;
    tStops += x.stops || 0; tDist += x.dist || 0; tDur += x.dur || 0;
    return [x.name, x.stops || 0, Math.round((x.dist || 0) / 100) / 10, x.dur ? fmtMin_(x.dur) : "—", m ? fmtMin_(m) : "—",
      x.dur ? fmtMin_(x.dur + (m ? m * (x.stops || 0) : 0)) + (m ? "" : " (driving only)") : "—", a.length];
  });
  const top = [["SALT Routes · Runs", "", "", "", "", "", ""],
    ["Updated " + Utilities.formatDate(new Date(), TZ, "MMM d, yyyy h:mm a") + " from the app. Distance and driving time follow the stops in order; time at each stop comes from Start/Stop service in the log.", "", "", "", "", "", ""],
    ["", "", "", "", "", "", ""], head];
  const all = top.concat(rows, [["Total (" + runs.length + " runs)", tStops, Math.round(tDist / 100) / 10, fmtMin_(tDur), "", "", ""]]);
  sh.getRange(1, 1, all.length, head.length).setValues(all);
  sh.getRange(1, 1).setFontSize(16).setFontWeight("bold");
  sh.getRange(2, 1, 1, head.length).merge().setWrap(true).setFontColor("#5f6368");
  sh.getRange(4, 1, 1, head.length).setFontWeight("bold").setBackground("#e8f0fe").setWrap(true);
  sh.getRange(4, 1, rows.length + 2, head.length).setBorder(true, true, true, true, true, true).setVerticalAlignment("top").setWrap(true);
  sh.getRange(all.length, 1, 1, head.length).setFontWeight("bold").setBackground("#f1f3f4");
  sh.getRange(5, 2, rows.length + 1, 2).setHorizontalAlignment("center");
  [340, 70, 170, 120, 170, 170, 120].forEach((w, i) => sh.setColumnWidth(i + 1, w));
  sh.setFrozenRows(4);
  runs.forEach((x, i) => { if (x.color) sh.getRange(5 + i, 1).setBorder(null, true, null, null, null, null, x.color, SpreadsheetApp.BorderStyle.SOLID_THICK); });
  orderTabs_();
}

// Sign-ins are recorded on each day's log (📍 Sign in / 📍 Sign out); there's no separate Sign-ins tab anymore.
function signIn_(name, how, device){}

// ---------- Info tab: link, passwords and every driver's PIN (rebuilt whenever drivers change) ----------
/** Run from the editor to rebuild the Info tab now. */
function refreshInfo(){ refreshInfo_(); }
// The dashboard opened inside the route app (admins only): its "Anyone" link plus a private key, so no Google sign-in is needed
const DASH_EMBED = "https://script.google.com/macros/s/AKfycbyTOYb7ShQ8QoR341K4yx23iyXbF-x_vgyRqTpBazqEAXcJXK5139AHyg52N8BfVOj6/exec";
const DASH_TOKEN = "60hI_pVYwQ9EpZ9ZVi8Cs11IUCq115Lw";
const DASH_LINK = "https://script.google.com/a/macros/eastwestsnow.com/s/AKfycbyTOYb7ShQ8QoR341K4yx23iyXbF-x_vgyRqTpBazqEAXcJXK5139AHyg52N8BfVOj6/exec";
function refreshInfo_(){
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName("Info");
  if (!sh) sh = ss.insertSheet("Info", 0);
  sh.clear();
  const drv = driverRows_(), dsh = drivers_();
  const names = drv.length ? dsh.getRange(2, 5, drv.length, 1).getDisplayValues().map(r => r[0]) : [];
  const rows = [
    ["SALT Routes · Info", "", ""],
    ["", "", ""],
    ["Link:", APP_LINK, ""],
    ["Admin:", ADMIN_KEY + " (When wanting to make changes and send app to drivers)", ""],
    ["Log:", CREW_KEY + " (Please ignore this; But DO NOT delete)", ""],
    ["Dashboard:", DASH_LINK, DASH_LINK + "?svc=disposal"],
    ["Crew Pin:", "", ""],
    ["Name", "Pin", "Runs they can see"]
  ].concat(drv.map((x, i) => [x.name + (x.phone ? "\n📱 " + x.phone : ""), x.pin, names[i] || "No runs assigned"]));
  const hs = helperRows_(), hStart = rows.length + 2;
  if (hs.length){
    rows.push(["", "", ""], ["Helpers:", "", ""], ["Name", "Pin", "Rides with"]);
    hs.forEach(x => rows.push([x.name + (x.phone ? "\n📱 " + x.phone : ""), x.pin, x.driver + " (added by " + x.by + ") · " + (x.canSubmit ? "can record work" : "view only")]));
  }
  const gs = guestRows_().filter(x => x.name), gStart = rows.length + 2;
  if (gs.length){
    rows.push(["", "", ""], ["Others:", "", ""], ["Name", "Pin", "Can see · Ends"]);
    gs.forEach(x => rows.push([x.name + " (Other)", x.code, (x.runNames || "Nothing assigned") + " · " + (x.expires ? (x.expires < Date.now() ? "ENDED " : "Ends ") + Utilities.formatDate(new Date(x.expires), TZ, "MMM d, h:mm a") : "Until ended in the app")]));
  }
  sh.getRange(1, 1, rows.length, 3).setNumberFormat("@").setValues(rows);
  sh.getRange("B3").setNumberFormat("General").setFormula('=HYPERLINK("' + APP_LINK + '","' + APP_LINK + '")');
  sh.getRange("B6:C6").setNumberFormat("General").setFormulas([['=HYPERLINK("' + DASH_LINK + '","SALT Dashboard")', '=HYPERLINK("' + DASH_LINK + '?svc=disposal","Disposal Dashboard")']]);
  sh.getRange("A1").setFontSize(16).setFontWeight("bold");
  sh.getRange("A3:A7").setFontWeight("bold");
  sh.getRange(8, 1, 1, 3).setFontWeight("bold").setBackground("#e8f0fe");
  if (drv.length) sh.getRange(8, 1, drv.length + 1, 3).setBorder(true, true, true, true, true, true);
  if (hs.length){ sh.getRange(hStart, 1).setFontWeight("bold"); sh.getRange(hStart + 1, 1, 1, 3).setFontWeight("bold").setBackground("#e6f4ea");
    sh.getRange(hStart + 1, 1, hs.length + 1, 3).setBorder(true, true, true, true, true, true); }
  if (gs.length){ sh.getRange(gStart, 1).setFontWeight("bold"); sh.getRange(gStart + 1, 1, 1, 3).setFontWeight("bold").setBackground("#fef7e0");
    sh.getRange(gStart + 1, 1, gs.length + 1, 3).setBorder(true, true, true, true, true, true); }
  sh.getRange(rows.length + 2, 1).setValue("This tab updates itself. Add, edit or remove drivers in the app (👥 Drivers), not here.").setFontColor("#6b7385");
  [170, 520, 520].forEach((w, i) => sh.setColumnWidth(i + 1, w));
  sh.getRange(1, 1, rows.length + 2, 3).setWrap(true).setVerticalAlignment("top");
  ss.setActiveSheet(sh); ss.moveActiveSheet(1);
}

/** Run from the editor: shows what Plivo did with the last 15 texts (delivered / failed and why). Sends nothing. */
function smsStatus(){
  const c = smsCfg_(); if (!c.id || !c.token) return Logger.log("Texting isn't set up");
  const r = UrlFetchApp.fetch("https://api.plivo.com/v1/Account/" + c.id + "/Message/?limit=15", {headers: smsAuth_(c), muteHttpExceptions: true});
  if (r.getResponseCode() !== 200) return Logger.log("Plivo said HTTP " + r.getResponseCode());
  (JSON.parse(r.getContentText()).objects || []).forEach(o => Logger.log([o.message_time, "from " + o.from_number, "to …" + String(o.to_number).slice(-4), o.message_direction, o.message_state, "error " + (o.error_code || "-"), "parts " + o.units].join(" | ")));
}
