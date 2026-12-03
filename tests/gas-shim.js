/**
 * In-memory shim of the Google Apps Script services used by the backend.
 * Lets the real backend/*.gs code run in a browser for local testing and the "local" demo mode.
 * Mimics key Sheets behaviours: numeric auto-parsing (unless the column is '@' text format),
 * apostrophe-prefixed text, formulas, getLastRow semantics.
 */
(function (global) {
  'use strict';

  function looksNumeric(s) { return /^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(s); }

  function Sheet(name) {
    this.name = name;
    this.data = [];          // 2D array, 0-based
    this.textCols = [];      // [{col, from, to}] ranges formatted as '@'
  }
  Sheet.prototype.getName = function () { return this.name; };
  Sheet.prototype.isText = function (r, c) {
    return this.textCols.some(function (t) { return t.col === c && r >= t.from && r <= t.to; });
  };
  Sheet.prototype.getLastRow = function () {
    for (var r = this.data.length - 1; r >= 0; r--) {
      var row = this.data[r];
      if (row && row.some(function (v) { return v !== '' && v != null; })) return r + 1;
    }
    return 0;
  };
  Sheet.prototype.getLastColumn = function () {
    var m = 0;
    this.data.forEach(function (row) { for (var c = row.length - 1; c >= 0; c--) if (row[c] !== '' && row[c] != null) { m = Math.max(m, c + 1); break; } });
    return m;
  };
  Sheet.prototype.getMaxRows = function () { return Math.max(1000, this.data.length); };
  Sheet.prototype.cell = function (r, c) { var row = this.data[r - 1]; return row && row[c - 1] != null ? row[c - 1] : ''; };
  Sheet.prototype.put = function (r, c, v) {
    while (this.data.length < r) this.data.push([]);
    var row = this.data[r - 1];
    while (row.length < c) row.push('');
    if (typeof v === 'string') {
      if (v.charAt(0) === "'") v = v.substr(1);                 // apostrophe = forced text
      else if (v.charAt(0) === '=') v = '#FORMULA:' + v;         // marks an (unwanted) formula
      else if (!this.isText(r, c) && looksNumeric(v.trim())) v = Number(v.trim().replace(/,/g, ''));
    }
    if (v instanceof Date) v = new Date(v.getTime());
    row[c - 1] = v == null ? '' : v;
  };
  Sheet.prototype.getRange = function (r, c, nr, nc) {
    if (typeof r === 'string') throw new Error('A1 notation not supported in shim');
    return new Range(this, r, c, nr || 1, nc || 1);
  };
  Sheet.prototype.getDataRange = function () { return new Range(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); };
  // ลบแถว (ใช้โดยใบรับเข้า) — เลื่อนช่วงคอลัมน์ข้อความที่อยู่ใต้แถวที่ลบขึ้นตาม
  Sheet.prototype.deleteRows = function (r, n) {
    this.data.splice(r - 1, n);
    this.textCols = this.textCols.filter(function (t) { return !(t.from >= r && t.to <= r + n - 1); })
      .map(function (t) { return t.from > r + n - 1 ? { col: t.col, from: t.from - n, to: t.to - n } : t; });
    return this;
  };
  Sheet.prototype.deleteRow = function (r) { return this.deleteRows(r, 1); };
  Sheet.prototype.insertRowsAfter = function () { return this; };
  Sheet.prototype.appendRow = function (arr) { var r = this.getLastRow() + 1, self = this; arr.forEach(function (v, i) { self.put(r, i + 1, v); }); return this; };
  ['setFrozenRows', 'setTabColor', 'setColumnWidth', 'autoResizeColumns', 'hideSheet'].forEach(function (m) { Sheet.prototype[m] = function () { return this; }; });

  function Range(sheet, r, c, nr, nc) { this.s = sheet; this.r = r; this.c = c; this.nr = nr; this.nc = nc; }
  Range.prototype.getValues = function () {
    var out = [];
    for (var i = 0; i < this.nr; i++) {
      var row = [];
      for (var j = 0; j < this.nc; j++) {
        var v = this.s.cell(this.r + i, this.c + j);
        row.push(v instanceof Date ? new Date(v.getTime()) : v);
      }
      out.push(row);
    }
    return out;
  };
  Range.prototype.getValue = function () { return this.getValues()[0][0]; };
  Range.prototype.setValues = function (vals) {
    if (vals.length !== this.nr || vals[0].length !== this.nc) throw new Error('setValues: dimension mismatch ' + vals.length + 'x' + vals[0].length + ' vs ' + this.nr + 'x' + this.nc);
    for (var i = 0; i < this.nr; i++) for (var j = 0; j < this.nc; j++) this.s.put(this.r + i, this.c + j, vals[i][j]);
    return this;
  };
  Range.prototype.setValue = function (v) {
    for (var i = 0; i < this.nr; i++) for (var j = 0; j < this.nc; j++) this.s.put(this.r + i, this.c + j, v);
    return this;
  };
  Range.prototype.clearContent = function () { return this.setValue(''); };
  Range.prototype.setNumberFormat = function (f) {
    if (f === '@') for (var j = 0; j < this.nc; j++) this.s.textCols.push({ col: this.c + j, from: this.r, to: this.r + this.nr - 1 });
    return this;
  };
  Range.prototype.setNumberFormats = function (fmts) {
    for (var i = 0; i < this.nr; i++) for (var j = 0; j < this.nc; j++) {
      if (fmts[i] && fmts[i][j] === '@') this.s.textCols.push({ col: this.c + j, from: this.r + i, to: this.r + i });
    }
    return this;
  };
  ['setFontWeight', 'setBackground', 'setFontColor', 'setHorizontalAlignment', 'setWrap', 'setBorder', 'setFontSize'].forEach(function (m) {
    Range.prototype[m] = function () { return this; };
  });

  var books = {};
  function Spreadsheet(id, name) { this.id = id; this.name = name; this.sheets = []; books[id] = this; }
  Spreadsheet.prototype.getId = function () { return this.id; };
  Spreadsheet.prototype.getUrl = function () { return 'local://' + this.id; };
  Spreadsheet.prototype.getSheetByName = function (n) { return this.sheets.filter(function (s) { return s.name === n; })[0] || null; };
  Spreadsheet.prototype.getSheets = function () { return this.sheets.slice(); };
  Spreadsheet.prototype.insertSheet = function (n) { var s = new Sheet(n); this.sheets.push(s); return s; };

  global.SpreadsheetApp = {
    openById: function (id) { if (!books[id]) throw new Error('Spreadsheet not found: ' + id); return books[id]; },
    create: function (name) { return new Spreadsheet('tmp' + Math.random().toString(36).slice(2, 12), name); },
    flush: function () {},
    _books: books,
    _createWithId: function (id, name) { return new Spreadsheet(id, name); }
  };

  /* ---------------- Cache / Properties / Lock ---------------- */
  var cacheStore = {};
  global.CacheService = {
    getScriptCache: function () {
      return {
        get: function (k) { var e = cacheStore[k]; if (!e) return null; if (e.exp < Date.now()) { delete cacheStore[k]; return null; } return e.v; },
        put: function (k, v, ttl) { cacheStore[k] = { v: String(v), exp: Date.now() + (ttl || 600) * 1000 }; },
        putAll: function (m, ttl) { var self = this; Object.keys(m).forEach(function (k) { self.put(k, m[k], ttl); }); },
        getAll: function (keys) { var self = this, o = {}; keys.forEach(function (k) { var v = self.get(k); if (v != null) o[k] = v; }); return o; },
        remove: function (k) { delete cacheStore[k]; },
        removeAll: function (keys) { keys.forEach(function (k) { delete cacheStore[k]; }); }
      };
    },
    _store: cacheStore
  };

  var propStore = {};
  global.PropertiesService = {
    getScriptProperties: function () {
      return {
        getProperty: function (k) { return propStore.hasOwnProperty(k) ? propStore[k] : null; },
        setProperty: function (k, v) { propStore[k] = String(v); return this; },
        setProperties: function (o) { Object.keys(o).forEach(function (k) { propStore[k] = String(o[k]); }); return this; },
        deleteProperty: function (k) { delete propStore[k]; return this; },
        getProperties: function () { return JSON.parse(JSON.stringify(propStore)); }
      };
    },
    _store: propStore
  };

  var lockHeld = false;
  global.LockService = {
    getScriptLock: function () {
      var mine = false;
      return {
        tryLock: function () { if (lockHeld) return false; lockHeld = true; mine = true; return true; },
        waitLock: function () { if (!this.tryLock()) throw new Error('Lock timeout'); },
        releaseLock: function () { if (mine) { lockHeld = false; mine = false; } },
        hasLock: function () { return mine; }
      };
    }
  };

  /* ---------------- Utilities ---------------- */
  function utf8(str) { return Array.from(new TextEncoder().encode(str)); }

  function sha256(bytes) {
    var K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var l = bytes.length, m = bytes.slice();
    m.push(0x80);
    while (m.length % 64 !== 56) m.push(0);
    var bits = l * 8;
    for (var i = 7; i >= 0; i--) m.push(i >= 4 ? 0 : (bits >>> (i * 8)) & 0xff);
    var w = new Array(64);
    for (var o = 0; o < m.length; o += 64) {
      for (var t = 0; t < 16; t++) w[t] = (m[o + t * 4] << 24) | (m[o + t * 4 + 1] << 16) | (m[o + t * 4 + 2] << 8) | m[o + t * 4 + 3];
      for (t = 16; t < 64; t++) {
        var s0 = ror(w[t - 15], 7) ^ ror(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        var s1 = ror(w[t - 2], 17) ^ ror(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (t = 0; t < 64; t++) {
        var S1 = ror(e, 6) ^ ror(e, 11) ^ ror(e, 25), ch = (e & f) ^ (~e & g);
        var t1 = (h + S1 + ch + K[t] + w[t]) | 0;
        var S0 = ror(a, 2) ^ ror(a, 13) ^ ror(a, 22), mj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + mj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    var out = [];
    H.forEach(function (x) { for (var k = 3; k >= 0; k--) { var b = (x >>> (k * 8)) & 0xff; out.push(b > 127 ? b - 256 : b); } });
    return out;
    function ror(x, n) { return (x >>> n) | (x << (32 - n)); }
  }

  function formatDate(d, tz, pattern) {
    var parts = {};
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(d).forEach(function (p) { parts[p.type] = p.value; });
    return pattern.replace(/yyyy|yy|MM|dd|HH|mm|ss/g, function (t) {
      return { yyyy: parts.year, yy: String(parts.year).slice(-2), MM: parts.month, dd: parts.day, HH: parts.hour, mm: parts.minute, ss: parts.second }[t];
    });
  }

  global.Utilities = {
    DigestAlgorithm: { SHA_256: 'SHA_256', MD5: 'MD5' },
    Charset: { UTF_8: 'UTF_8' },
    computeDigest: function (alg, text) { return sha256(utf8(String(text))); },
    base64EncodeWebSafe: function (bytes) {
      var s = ''; for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i] & 255);
      return btoa(s).replace(/\+/g, '-').replace(/\//g, '_');
    },
    getUuid: function () { return crypto.randomUUID(); },
    formatDate: formatDate,
    sleep: function () {},
    base64Decode: function (s) { var bin = atob(s), out = new Array(bin.length); for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; },
    base64Encode: function (b) { var s = ''; for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i] & 255); return btoa(s); },
    newBlob: function (bytes, mime, name) {
      var bl = { b: bytes, m: mime, n: name };
      bl.getBytes = function () { return bl.b; };
      bl.getContentType = function () { return bl.m; };
      bl.getName = function () { return bl.n; };
      bl.setName = function (n) { bl.n = n; return bl; };
      return bl;
    }
  };

  /* ---------- Google Drive จำลอง (ไฟล์แนบ) ---------- */
  var dFiles = {}, dFolders = {}, dSeq = 0;
  function dId(p) { return p + (++dSeq) + Math.random().toString(36).slice(2, 12); }
  function DFolder(name) { this.id = dId('fd'); this.name = name; dFolders[this.id] = this; }
  DFolder.prototype.getId = function () { return this.id; };
  DFolder.prototype.getName = function () { return this.name; };
  DFolder.prototype.getUrl = function () { return 'local://drive/' + this.id; };
  DFolder.prototype.createFile = function (blob) {
    var parent = this, f = { id: dId('fl'), blob: blob, trashed: false, desc: '' };
    f.getId = function () { return f.id; };
    f.getName = function () { return f.blob.getName(); };
    f.getMimeType = function () { return f.blob.getContentType(); };
    f.getSize = function () { return f.blob.getBytes().length; };
    f.getUrl = function () { return 'local://drive/' + f.id; };
    f.setDescription = function (d) { f.desc = d; return f; };
    f.getBlob = function () { return f.blob; };
    f.setTrashed = function (v) { f.trashed = !!v; return f; };
    f.getParents = function () { var done = false; return { hasNext: function () { return !done; }, next: function () { done = true; return parent; } }; };
    dFiles[f.id] = f;
    return f;
  };
  global.DriveApp = {
    createFolder: function (n) { return new DFolder(n); },
    getFolderById: function (id) { if (!dFolders[id]) throw new Error('No folder ' + id); return dFolders[id]; },
    getFileById: function (id) { if (!dFiles[id]) throw new Error('No file ' + id); return dFiles[id]; }
  };

  global.ContentService = {
    MimeType: { JSON: 'application/json' },
    createTextOutput: function (s) { return { content: s, setMimeType: function () { return this; }, getContent: function () { return s; } }; }
  };
  global.Logger = { log: function () { console.log.apply(console, arguments); } };
})(window);
