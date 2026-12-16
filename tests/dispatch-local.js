/**
 * DispatchLocal — รันหลังบ้านระบบกระจายงานจริง (backend-dispatch/Dispatch.gs) ในเบราว์เซอร์ บนฐานข้อมูลจำลอง
 * ใช้กับโหมด Local ของ BSKO Warehouse และ tests/run-tests.html — ไม่แตะชีตจริง
 * ต้องโหลด tests/gas-shim.js ก่อน (SpreadsheetApp / Utilities / LockService ฯลฯ)
 * โค้ดหลังบ้านถูกรันในขอบเขตแยก (ไม่ชนกับตัวแปรของหลังบ้าน BSKO) และมี Cache ของตัวเอง
 */
(function (global) {
  'use strict';

  function makeCache() {
    var store = {};
    var c = {
      get: function (k) { var e = store[k]; if (!e) return null; if (e.exp < Date.now()) { delete store[k]; return null; } return e.v; },
      put: function (k, v, ttl) { store[k] = { v: String(v), exp: Date.now() + (ttl || 600) * 1000 }; },
      putAll: function (m, ttl) { Object.keys(m).forEach(function (k) { c.put(k, m[k], ttl); }); },
      getAll: function (keys) { var o = {}; keys.forEach(function (k) { var v = c.get(k); if (v != null) o[k] = v; }); return o; },
      remove: function (k) { delete store[k]; },
      removeAll: function (keys) { keys.forEach(function (k) { delete store[k]; }); }
    };
    return { getScriptCache: function () { return c; }, _store: store };
  }

  /* ---------- Utilities ที่หลังบ้านกระจายงานใช้เพิ่ม ---------- */
  function b64ToBytes(s) { var bin = atob(s), out = new Array(bin.length); for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
  function bytesToB64(b) { var s = ''; for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i] & 255); return btoa(s); }
  function Blob_(bytes, mime, name) { this.b = bytes; this.m = mime; this.n = name; }
  Blob_.prototype.getBytes = function () { return this.b; };
  Blob_.prototype.getContentType = function () { return this.m; };
  Blob_.prototype.getName = function () { return this.n; };
  Blob_.prototype.setName = function (n) { this.n = n; return this; };

  var U2 = Object.create(global.Utilities);
  U2.base64Decode = b64ToBytes;
  U2.base64Encode = bytesToB64;
  U2.newBlob = function (bytes, mime, name) { return new Blob_(bytes, mime, name); };

  /* ---------- Drive จำลอง ---------- */
  var files = {}, folders = {}, seq = 0;
  function nid(p) { return p + (++seq) + Math.random().toString(36).slice(2, 8); }
  function Folder(name) { this.id = nid('fd'); this.name = name; folders[this.id] = this; }
  Folder.prototype.getId = function () { return this.id; };
  Folder.prototype.getName = function () { return this.name; };
  Folder.prototype.getUrl = function () { return 'local://drive/' + this.id; };
  Folder.prototype.createFolder = function (n) { return new Folder(n); };
  Folder.prototype.createFile = function (blob) {
    var f = { id: nid('fl'), blob: blob, trashed: false };
    f.getId = function () { return f.id; };
    f.getUrl = function () { return 'local://drive/' + f.id; };
    f.setDescription = function () { return f; };
    f.getBlob = function () { return f.blob; };
    f.setTrashed = function (v) { f.trashed = !!v; return f; };
    files[f.id] = f;
    return f;
  };
  var DriveApp = {
    getFolderById: function (id) { if (!folders[id]) throw new Error('No folder ' + id); return folders[id]; },
    getFileById: function (id) { if (!files[id]) throw new Error('No file ' + id); return files[id]; }
  };

  var sent = [], pushes = [];
  var env = {
    CacheService: makeCache(),
    Utilities: U2,
    DriveApp: DriveApp,
    MailApp: { sendEmail: function (o) { sent.push(o); } },
    UrlFetchApp: {
      fetch: function () { return { getResponseCode: function () { return 200; } }; },
      // Web Push: เก็บคำขอไว้ตรวจในการทดสอบ (ไม่ส่งออกจริง) — ปลายทางที่ลงท้าย /gone จำลองเครื่องที่ยกเลิกแล้ว (410)
      fetchAll: function (reqs) { return reqs.map(function (r) { pushes.push(r); var c = /\/gone$/.test(r.url) ? 410 : 201; return { getResponseCode: function () { return c; } }; }); }
    },
    ScriptApp: { getService: function () { return { getUrl: function () { return 'local://dispatch'; } }; } },
    HtmlService: { createHtmlOutput: function () { return { setTitle: function () { return this; }, addMetaTag: function () { return this; } }; } },
    Session: { getEffectiveUser: function () { return { getEmail: function () { return ''; } }; }, getActiveUser: function () { return { getEmail: function () { return ''; } }; } }
  };

  var ready = null, scope = null;

  /** ข้อมูลตัวอย่าง: ตำแหน่งตามจริง — ผู้ดูแล / พนักงานสต๊อกสินค้า / พนักงานแพ็ก 2 คน / ควบคุมคุณภาพ (PIN 111111 / 222222 / 333333 / 444444 / 555555) */
  function seed(S) {
    var book = SpreadsheetApp._createWithId(S.SPREADSHEET_ID, 'Dispatch (local sample)');
    Object.keys(S.SCHEMA).forEach(function (name) {
      var sh = book.insertSheet(name), h = S.SCHEMA[name];
      var P = Object.getPrototypeOf(sh);
      if (!P.getMaxColumns) {
        P.getMaxColumns = function () { return Math.max(26, this.getLastColumn()); };
        P.insertColumnsAfter = P.insertRowsAfter = function () { return this; };
      }
      sh.getRange(1, 1, 1, h.length).setValues([h]);
      sh.getRange(2, 1, 999, h.length).setNumberFormat('@');
    });
    var root = new Folder('รูปภาพระบบกระจายงาน (local)');
    var emp = book.getSheetByName('Employees');
    [['E001', 'ผู้ดูแลระบบ', 'ผู้ดูแล', '111111'], ['E002', 'พนักงานสต๊อก', 'พนักงานสต๊อกสินค้า', '222222'],
     ['E003', 'พนักงานแพ็ก 1', 'พนักงานแพ็ก', '333333'], ['E004', 'พนักงานแพ็ก 2', 'พนักงานแพ็ก', '444444'], ['E005', 'QC', 'ควบคุมคุณภาพ', '555555'],
     ['E006', 'บัญชี (ทดสอบ)', 'พนักงานบัญชี', '666666']]
      .forEach(function (e, i) { emp.getRange(2 + i, 1, 1, 5).setValues([[e[0], e[1], e[2], e[3], true]]); });
    var st = book.getSheetByName('Settings');
    S.DEFAULT_SETTINGS.forEach(function (d, i) {
      st.getRange(2 + i, 1, 1, 3).setValues([[d[0], d[0] === 'PHOTO_FOLDER_ID' ? root.getId() : d[1], d[2]]]);
    });
    // งานตัวอย่าง (สร้างผ่าน API จริง เพื่อให้ประวัติครบ)
    var admin = { id: 'E002', name: 'พนักงานสต๊อก', role: 'stock' };
    var mk = function (co, text, cust, prio, due) {
      return S.createTask_(admin, { company: co, rawText: text, customerCode: cust[0], customerName: cust[1], priority: prio || 'ปกติ', dueDate: due || '' }).taskId;
    };
    var today = S.today_();
    mk('BSI', 'คุณสมศรี ใจดี 081-234-5678\nเมล็ดพันธุ์แตงกวา OM14-60 ขนาด 100 กรัม × 5 ซอง\nส่ง: 99/1 ม.3 ต.บ้านใหม่ อ.เมือง จ.เชียงใหม่ 50000', ['', 'คุณสมศรี ใจดี'], 'ด่วน', today);
    mk('KSI', 'ร้านเกษตรรุ่งเรือง\nข้าวโพดหวาน 84 × 20 ถุง\nพริก #2 × 10 ซอง\nเก็บเงินปลายทาง', ['C-BETA', 'Beta Agro Trading']);
    var t3 = mk('SPK', 'ลูกค้า LINE: @farm.dee\nแตงโม Black Beauty 50 กรัม × 3\nห่อกันกระแทก', ['C-ALPHA', 'Alpha Seeds Co., Ltd.'], 'ด่วนมาก');
    var t4 = mk('OBI', 'คุณประยุทธ\nปุ๋ยชีวภาพ OBI-Max 1 กก. × 2\nส่ง Kerry', ['', 'คุณประยุทธ']);
    var t5 = mk('BSI', 'Order #5521 — ผักชี 320-06013036 × 15 ซอง', ['C-GAMMA', 'Gamma Farm Export Pte.'], 'ปกติ', S.daysAgo_(1));
    var p3 = { id: 'E003', name: 'พนักงานแพ็ก 1', role: 'packer' }, p4 = { id: 'E004', name: 'พนักงานแพ็ก 2', role: 'packer' };
    S.acceptTask_(p3, { taskId: t3 });
    S.updateStatus_(p3, { taskId: t3, status: S.ST.PREPARING });
    S.updateStatus_(p4, { taskId: t3, status: S.ST.CHECKING });   // งานส่วนกลาง: อีกคนช่วยทำต่อได้
    S.addUsage_(p3, { company: 'SPK', taskId: t3, items: [{ code: 'SPK-WM-BB50', name: 'แตงโม Black Beauty 50 กรัม', lot: 'L2611', qty: 3, unit: 'ซอง' }], note: 'หยิบจากชั้น A2' });
    S.acceptTask_(p4, { taskId: t4 });
    S.updateStatus_(p4, { taskId: t4, status: S.ST.PROBLEM, note: 'สินค้าในคลังไม่พอ เหลือ 1 ถุง' });
    S.acceptTask_(p4, { taskId: t5 });
    // ข้อยกเว้นที่อนุมัติไว้ก่อนยกเลิกระบบนี้ (bsko14) — จำลองเป็นประวัติเดิมในชีต
    S.mutateTask_(admin, { taskId: t5 }, function (r) { r.ExceptionReason = 'ทดสอบ: ลูกค้ารับเองที่หน้าร้าน'; r.ExceptionBy = admin.name; r.ExceptionAt = S.now_(); });
    S.updateStatus_(p4, { taskId: t5, status: S.ST.PACKED });
    // สต๊อกวัสดุแพ็กตัวอย่าง (ชีต Stock) — มีทั้งยอดปกติ ใกล้หมด และหมด
    var mkS = function (cat, name, size, unit, opening, min, barcode) { return S.saveStockItem_(p4, { cat: cat, name: name, size: size, unit: unit, opening: opening, min: min, barcode: barcode }).id; };
    var sSeed = mkS('สติ๊กเกอร์เมล็ดพันธุ์', 'สติ๊กเกอร์ฉลากซอง BSI', '5 × 3 ซม.', 'ดวง', 2400, 500);
    mkS('สติ๊กเกอร์ขวดไบโอ', 'สติ๊กเกอร์ขวด OBI-Max', '1 ลิตร', 'ดวง', 180, 200);
    mkS('ฝาขวด', 'ฝาขวดเกลียว สีขาว', '28 มม.', 'ชิ้น', 650, 300, '8851234500017');
    var sBottle = mkS('ขวด', 'ขวด HDPE', '500 มล.', 'ใบ', 320, 100);
    mkS('ขวด', 'ขวด HDPE', '1 ลิตร', 'ใบ', 0, 50);
    mkS('ซอง', 'ซองฟอยล์ซิปล็อก', '10 × 15 ซม.', 'ซอง', 1200, 400);
    mkS('กล่อง', 'กล่องลูกฟูก', 'เบอร์ A (14 × 20 × 6 ซม.)', 'ใบ', 85, 40);
    mkS('กล่อง', 'กล่องลูกฟูก', 'เบอร์ C (20 × 30 × 11 ซม.)', 'ใบ', 36, 40);
    S.useStock_(p3, { taskId: t3, items: [{ id: sSeed, qty: 3 }, { id: sBottle, qty: 2 }], note: 'แพ็กงานแตงโม' });
  }

  function init() {
    if (ready) return ready;
    ready = fetch((global.DISPATCH_SRC || 'backend-dispatch/Dispatch.gs') + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('โหลด backend-dispatch/Dispatch.gs ไม่ได้ (' + r.status + ')');
      return r.text();
    }).then(function (src) {
      var names = Object.keys(env);
      var exportList = ['api', 'doPost', 'SPREADSHEET_ID', 'SCHEMA', 'DEFAULT_SETTINGS', 'ST', 'createTask_', 'acceptTask_', 'updateStatus_',
        'approveException_', 'mutateTask_', 'now_', 'addUsage_', 'saveStockItem_', 'useStock_', 'today_', 'daysAgo_', 'calendarPush_', 'calEventsOn_', 'calOccursOn_'];
      // eslint-disable-next-line no-new-func
      var factory = new Function(names.join(','), src + '\n;return {' + exportList.map(function (k) { return k + ':' + k; }).join(',') + '};');
      scope = factory.apply(null, names.map(function (k) { return env[k]; }));
      seed(scope);
      return true;
    }).catch(function (e) { ready = null; throw e; });
    return ready;
  }

  /** เหมือนเรียกผ่าน HTTP: ส่ง JSON เข้า doPost แล้วคืน JSON ที่ parse แล้ว */
  function call(token, action, payload) {
    return init().then(function () {
      return new Promise(function (resolve) {
        setTimeout(function () {
          var body = JSON.stringify({ action: action, token: token, payload: payload || {} });
          var out = scope.doPost({ postData: { contents: body } });
          resolve(JSON.parse(out.getContent()));
        }, 90 + Math.random() * 160);
      });
    });
  }

  global.DispatchLocal = { init: init, call: call, _env: env, _sent: sent, _push: pushes, _files: files, scope: function () { return scope; } };
})(window);
