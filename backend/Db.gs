/**
 * Data-access helpers: spreadsheet, cache, properties, value normalisation.
 */
var DB_ID_OVERRIDE_ = null;   // ใช้โดย Tests.gs เพื่อชี้ไปยังไฟล์ทดสอบ
var SS_ = null;

function ss_() {
  if (!SS_) SS_ = SpreadsheetApp.openById(DB_ID_OVERRIDE_ || CONFIG.SPREADSHEET_ID);
  return SS_;
}

function useSpreadsheet_(id) {
  DB_ID_OVERRIDE_ = id;
  SS_ = null;
  SETTINGS_ = null;
}

function sheet_(name) {
  var sh = ss_().getSheetByName(name);
  if (!sh) throw appError_('NOT_SETUP', 'ไม่พบชีต "' + name + '" กรุณารันฟังก์ชัน setupDatabase() ก่อน');
  return sh;
}

/** อ่านข้อมูลทั้งหมด (ไม่รวมหัวตาราง) ตามจำนวนคอลัมน์ที่กำหนดใน CONFIG.HEADERS */
function readRows_(name) {
  var sh = sheet_(name);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var want = CONFIG.HEADERS[name].length;
  // ชีตเดิมอาจมีคอลัมน์น้อยกว่าโครงสร้างใหม่ (เพิ่มคอลัมน์ภายหลัง) → อ่านเท่าที่มีแล้วเติมค่าว่าง
  var nc = sh.getMaxColumns ? Math.min(want, sh.getMaxColumns()) : want;
  var vals = sh.getRange(2, 1, last - 1, nc).getValues();
  if (nc < want) vals.forEach(function (r) { while (r.length < want) r.push(''); });
  return vals;
}

function appError_(code, message, details) {
  var e = new Error(message);
  e.code = code;
  if (details) e.details = details;
  return e;
}

function props_() { return PropertiesService.getScriptProperties(); }
function cache_() { return CacheService.getScriptCache(); }

/* ---------- data version (cache invalidation) ---------- */
function dataVersion_() { return props_().getProperty('DATA_VERSION') || '0'; }
function bumpVersion_() { props_().setProperty('DATA_VERSION', String(new Date().getTime())); }

/* ---------- chunked JSON cache (CacheService limit = 100KB / key — นับเป็นไบต์) ----------
   ภาษาไทย 1 ตัวอักษร = 3 ไบต์ → ชิ้นละ 30,000 ตัวอักษร (≤ 90KB) ไม่เช่นนั้น putAll ล้มเหลวเงียบ ๆ และ cache ไม่เคยถูกใช้ */
function cachePutJson_(key, obj, ttl) {
  try {
    var s = JSON.stringify(obj);
    var size = 30000, n = Math.ceil(s.length / size), map = {};
    for (var i = 0; i < n; i++) map[key + '_' + i] = s.substr(i * size, size);
    map[key + '_n'] = String(n);
    cache_().putAll(map, ttl || CONFIG.CACHE_SECONDS);
  } catch (e) { /* cache is best-effort */ }
}

function cacheGetJson_(key) {
  try {
    var c = cache_();
    var n = Number(c.get(key + '_n') || 0);
    if (!n) return null;
    var keys = [];
    for (var i = 0; i < n; i++) keys.push(key + '_' + i);
    var parts = c.getAll(keys), s = '';
    for (var j = 0; j < n; j++) {
      if (parts[keys[j]] == null) return null;
      s += parts[keys[j]];
    }
    return JSON.parse(s);
  } catch (e) { return null; }
}

/* ---------- value helpers ---------- */
function round4_(n) { return Math.round(Number(n) * 10000) / 10000; }

function num_(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  var s = String(v == null ? '' : v).replace(/,/g, '').trim();
  if (s === '') return null;
  var n = Number(s);
  return isNaN(n) ? null : n;
}

function str_(v) {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString();
  return String(v).trim();
}

/** ป้องกัน formula injection: ข้อความที่ขึ้นต้นด้วย = + - @ จะถูกบันทึกเป็นข้อความธรรมดา */
function safeText_(v, maxLen) {
  var s = str_(v).replace(/[\u0000-\u001F]/g, ' ');
  if (maxLen && s.length > maxLen) s = s.substr(0, maxLen);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

function toDate_(v) {
  if (v instanceof Date) return v;
  if (v == null || v === '') return null;
  var d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

function fmtDate_(d, pattern) {
  return Utilities.formatDate(d, CONFIG.TIMEZONE, pattern || 'yyyy-MM-dd HH:mm:ss');
}

function key_(company, code) { return company + '|' + code; }

function normCode_(v) {
  if (typeof v === 'number') return String(v);
  return str_(v).replace(/^'/, '');
}

/* ---------- Settings sheet (key/value) ---------- */
var SETTINGS_ = null;
function settings_() {
  if (SETTINGS_) return SETTINGS_;
  // cache 5 นาที: คำขออ่านข้อมูลที่ cache hit จะไม่ต้องเปิด Spreadsheet เลย (เร็วขึ้นมาก)
  var ck = 'settings_' + String(DB_ID_OVERRIDE_ || 'main').substr(0, 10);
  try { var hit = cache_().get(ck); if (hit) return (SETTINGS_ = JSON.parse(hit)); } catch (e) {}
  var out = {}, ok = false;
  try {
    readRows_(CONFIG.SHEETS.SETTINGS).forEach(function (r) {
      if (str_(r[0])) out[str_(r[0])] = r[1] instanceof Date ? r[1].toISOString() : r[1];
    });
    ok = true;
  } catch (e) { /* not setup yet */ }
  if (ok) try { cache_().put(ck, JSON.stringify(out), 300); } catch (e) {}
  SETTINGS_ = out;
  return out;
}

function settingNum_(key, fallback) {
  var v = num_(settings_()[key]);
  return v == null ? fallback : v;
}

/* ---------- Audit log (no secrets are ever written here) ---------- */
function audit_(event, role, client, detail) {
  try {
    sheet_(CONFIG.SHEETS.AUDIT).appendRow([new Date(), event, role || '', safeText_(client, 80), safeText_(detail, 500)]);
  } catch (e) { /* audit must never break a request */ }
}
