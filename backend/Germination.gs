/**
 * Germination test — อ่านผลตรวจความงอกจาก Google Sheet ของ Germ App (อ่านอย่างเดียว)
 * ชีตแยกตามเดือน หัวคอลัมน์: Crop | Lot no. | Germination | Abnormal Seedling | Fresh Seed | Hard Seed |
 *                            Dead Seed | Date of Testing | (Number of days) | Note | Picture
 * Browser ไม่เข้าถึงชีตโดยตรง — Backend อ่านแล้วส่งเฉพาะข้อมูลที่จัดรูปแล้ว
 */
var GERM_CACHE_KEY_ = 'germ:v2';
var GERM_CACHE_SEC_ = 1800;   // 30 นาที (กดรีเฟรชในหน้าเว็บ = อ่านใหม่ทันที)

function apiGerminationList_(p) {
  var cache = CacheService.getScriptCache();
  if (!p || !p.force) {
    var hit = cacheGetChunked_(cache, GERM_CACHE_KEY_);
    if (hit) { hit.cached = true; return hit; }
  }
  var data = readGermination_();
  cachePutChunked_(cache, GERM_CACHE_KEY_, data, GERM_CACHE_SEC_);
  return data;
}

function readGermination_() {
  var ss = SpreadsheetApp.openById(CONFIG.GERM_SPREADSHEET_ID);
  var rows = [];
  ss.getSheets().forEach(function (sh, sIdx) {
    var lr = sh.getLastRow(), lc = sh.getLastColumn();
    if (lr < 2 || lc < 1) return;
    var v = sh.getRange(1, 1, lr, lc).getValues();
    var h = v[0].map(function (x) { return String(x).trim().toLowerCase(); });
    var col = function (test) { for (var i = 0; i < h.length; i++) if (h[i] && test(h[i])) return i; return -1; };
    var C = {
      crop: col(function (x) { return x === 'crop' || x === 'species' || x === 'ชนิดพืช' || x === 'พืช'; }),
      lot: col(function (x) { return /^lot/.test(x); }),
      germ: col(function (x) { return x.indexOf('germination') >= 0 || x.indexOf('ความงอก') >= 0; }),
      abn: col(function (x) { return x.indexOf('abnormal') >= 0; }),
      fresh: col(function (x) { return x.indexOf('fresh') >= 0; }),
      hard: col(function (x) { return x.indexOf('hard') >= 0; }),
      dead: col(function (x) { return x.indexOf('dead') >= 0; }),
      date: col(function (x) { return x.indexOf('date') >= 0 || x.indexOf('วันที่') >= 0; }),
      days: col(function (x) { return x.indexOf('number of days') >= 0 || x === 'days'; }),
      note: col(function (x) { return x === 'note' || x === 'notes' || x === 'หมายเหตุ'; }),
      pic: col(function (x) { return x.indexOf('picture') >= 0 || x.indexOf('photo') >= 0 || x.indexOf('รูป') >= 0; })
    };
    if (C.crop < 0 && C.lot < 0) return;
    var get = function (r, k) { return C[k] < 0 ? '' : r[C[k]]; };
    for (var i = 1; i < v.length; i++) {
      var r = v[i];
      var crop = String(get(r, 'crop') || '').replace(/\s+/g, ' ').trim();
      var lot = String(get(r, 'lot') || '').trim();
      var gRaw = get(r, 'germ');
      if (!crop && !lot && (gRaw === '' || gRaw == null)) continue;
      var links = String(get(r, 'pic') || '').split(/[\s,]+/).filter(function (x) { return /^https?:\/\//.test(x); });
      var pics = links.map(function (u) { var m = u.match(/[?&]id=([\w-]{10,})|\/d\/([\w-]{10,})/); return m ? (m[1] || m[2]) : null; });
      rows.push({
        id: sIdx + '-' + (i + 1),
        sheet: sh.getName(),
        crop: crop,
        lot: lot,
        germ: germPct_(gRaw),
        abnormal: germNum_(get(r, 'abn')),
        fresh: germNum_(get(r, 'fresh')),
        hard: germNum_(get(r, 'hard')),
        dead: germNum_(get(r, 'dead')),
        date: germDate_(get(r, 'date')),
        dateText: get(r, 'date') instanceof Date ? '' : String(get(r, 'date') || '').trim(),
        days: germNum_(get(r, 'days')),
        note: String(get(r, 'note') || '').trim(),
        pics: pics.filter(Boolean),
        // ส่งลิงก์เฉพาะที่แปลงเป็น Drive ID ไม่ได้ (ลดขนาดข้อมูล — ลิงก์ Drive สร้างจาก ID ได้)
        links: links.filter(function (u, k) { return !pics[k]; })
      });
    }
  });
  rows.sort(function (a, b) { return (b.date || '').localeCompare(a.date || '') || a.crop.localeCompare(b.crop); });
  return { rows: rows, updatedAt: new Date().toISOString() };
}

function germNum_(x) {
  if (x === '' || x == null) return null;
  var n = parseFloat(String(x).replace(/[%,\s]/g, ''));
  return isNaN(n) ? null : n;
}

function germPct_(x) {
  if (x === '' || x == null) return null;
  var s = String(x), n = germNum_(s);
  if (n == null) return null;
  if (typeof x === 'number' && n > 0 && n <= 1) n = n * 100;   // เซลล์รูปแบบ % ใน Sheets เก็บเป็น 0.88
  return Math.round(n * 10) / 10;
}

/** วันที่ → 'yyyy-MM-dd' (รับ Date หรือข้อความ d/m/yyyy, d/m/yy, พ.ศ.) */
function germDate_(x) {
  if (x instanceof Date && !isNaN(x)) return Utilities.formatDate(x, CONFIG.TIMEZONE, 'yyyy-MM-dd');
  var m = String(x || '').trim().match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
  if (!m) return '';
  var d = +m[1], mo = +m[2], y = +m[3];
  if (y < 100) y += 2000;
  if (y > 2400) y -= 543;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
  return y + '-' + (mo < 10 ? '0' : '') + mo + '-' + (d < 10 ? '0' : '') + d;
}

/* CacheService จำกัด 100KB (ไบต์) ต่อคีย์ → แบ่งเป็นชิ้น
   ภาษาไทย = 3 ไบต์/ตัวอักษร จึงใช้ชิ้นละ 30,000 ตัวอักษร (≤ 90KB เสมอ) */
function cachePutChunked_(cache, key, obj, sec) {
  try {
    var s = JSON.stringify(obj), size = 30000, n = Math.ceil(s.length / size), map = {};
    if (n > 60) return;
    for (var i = 0; i < n; i++) map[key + ':' + i] = s.substr(i * size, size);
    map[key + ':n'] = String(n);
    cache.putAll(map, sec);
  } catch (e) {}
}
function cacheGetChunked_(cache, key) {
  try {
    var n = +cache.get(key + ':n'); if (!n) return null;
    var keys = []; for (var i = 0; i < n; i++) keys.push(key + ':' + i);
    var got = cache.getAll(keys), s = '';
    for (var j = 0; j < n; j++) { if (got[keys[j]] == null) return null; s += got[keys[j]]; }
    return JSON.parse(s);
  } catch (e) { return null; }
}
