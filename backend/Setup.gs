/**
 * Setup & first import
 * 1) setupDatabase()     — สร้างชีตทั้งหมด + ข้อมูลตั้งต้น + PIN (ปลอดภัย รันซ้ำได้)
 * 2) importFromMaster1() — นำเข้าสินค้าจากชีต Master1 ไปยัง Products (รันซ้ำได้ จะเพิ่มเฉพาะสินค้าที่ยังไม่มี)
 */

var SHEET_STYLE_ = {
  Companies: '#172B4D', Products: '#172B4D', Transactions: '#16A34A', Settings: '#64748B',
  Users: '#64748B', Categories: '#64748B', Audit_Log: '#94A3B8', Import_Issues: '#F59E0B', Lots: '#0B5A3A'
};

function ensureSheet_(name) {
  var ss = ss_();
  var sh = ss.getSheetByName(name);
  var headers = CONFIG.HEADERS[name];
  if (!sh) sh = ss.insertSheet(name);
  var current = sh.getLastRow() >= 1 ? sh.getRange(1, 1, 1, headers.length).getValues()[0] : [];
  var empty = current.every(function (v) { return v === '' || v == null; });
  if (empty) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  } else {
    // เติมคอลัมน์ที่ขาด (รองรับการอัปเกรดโครงสร้าง) โดยไม่แตะข้อมูลเดิม
    for (var i = 0; i < headers.length; i++) if (!current[i]) sh.getRange(1, i + 1).setValue(headers[i]);
  }
  sh.getRange(1, 1, 1, headers.length)
    .setFontWeight('bold').setBackground(SHEET_STYLE_[name] || '#172B4D').setFontColor('#FFFFFF');
  sh.setFrozenRows(1);
  sh.setTabColor(SHEET_STYLE_[name] || '#172B4D');
  return sh;
}

function setupDatabase() {
  var S = CONFIG.SHEETS, log = [];
  Object.keys(S).forEach(function (k) { ensureSheet_(S[k]); });

  // คอลัมน์รหัสให้เป็นข้อความเสมอ (กันเลข 0 นำหน้าหาย / รหัสยาวกลายเป็น 1.1E+9)
  var maxRows = 50000;
  sheet_(S.PRODUCTS).getRange(2, 2, maxRows, 1).setNumberFormat('@');
  sheet_(S.PRODUCTS).getRange(2, 7, maxRows, 1).setNumberFormat('@');
  sheet_(S.TRANSACTIONS).getRange(2, 4, maxRows, 1).setNumberFormat('@');
  sheet_(S.TRANSACTIONS).getRange(2, 2, maxRows, 1).setNumberFormat('yyyy-mm-dd hh:mm:ss');
  sheet_(S.TRANSACTIONS).getRange(2, 18, maxRows, 4).setNumberFormat('@');   // Lot No., Crop, Variety, Received Date
  sheet_(S.LOTS).getRange(2, 1, 20000, 7).setNumberFormat('@');               // รหัส / Lot / วันที่ เป็นข้อความ

  seedIfEmpty_(S.COMPANIES, CONFIG.COMPANIES); log.push('Companies OK');
  seedIfEmpty_(S.CATEGORIES, CONFIG.CATEGORIES); log.push('Categories OK');
  seedIfEmpty_(S.USERS, [['U0001', 'Shared Staff (PIN)', 'STAFF', 'ACTIVE'], ['U0002', 'Administrator', 'ADMIN', 'INACTIVE']]);

  var defaults = [
    ['PIN_STORAGE', 'Script Properties (SHA-256 + salt)', 'PIN ไม่ถูกเก็บในชีต เพื่อความปลอดภัย — เปลี่ยนด้วย setStaffPin() / setAdminPin()'],
    ['DEFAULT_MIN_STOCK', '', 'ค่า Minimum Stock เริ่มต้นเมื่อสินค้าไม่ได้กำหนด (เว้นว่าง = ไม่แจ้งเตือน LOW STOCK)'],
    ['SESSION_MINUTES', CONFIG.SESSION_MINUTES, 'อายุ session หลังยืนยัน PIN (นาที)'],
    ['PIN_MAX_ATTEMPTS', CONFIG.PIN_MAX_ATTEMPTS, 'จำนวนครั้งที่กรอก PIN ผิดได้ต่อเครื่องก่อนถูกล็อก'],
    ['PIN_LOCK_MINUTES', CONFIG.PIN_LOCK_MINUTES, 'ระยะเวลาล็อก (นาที)'],
    ['PIN_GLOBAL_MAX', CONFIG.PIN_GLOBAL_MAX, 'จำนวนครั้งที่ผิดรวมทุกเครื่องใน 15 นาที ก่อนล็อกทั้งระบบ'],
    ['TIMEZONE', CONFIG.TIMEZONE, 'เขตเวลา (อ่านอย่างเดียว)'],
    ['APP_VERSION', CONFIG.APP_VERSION, 'เวอร์ชันระบบ']
  ];
  var sh = sheet_(S.SETTINGS);
  var existing = {};
  readRows_(S.SETTINGS).forEach(function (r) { existing[str_(r[0])] = true; });
  defaults.forEach(function (d) { if (!existing[d[0]]) sh.appendRow(d); });
  log.push('Settings OK');

  if (!props_().getProperty('PIN_HASH_STAFF')) { storePin_('STAFF', CONFIG.DEFAULT_PIN); log.push('STAFF PIN initialised'); }

  SETTINGS_ = null;
  bumpVersion_();
  SpreadsheetApp.flush();
  Logger.log(log.join('\n'));
  return log;
}

function seedIfEmpty_(name, rows) {
  var sh = sheet_(name);
  if (sh.getLastRow() < 2 && rows.length) sh.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
}

/** เดาประเภทสินค้าจากชื่อ/รหัส (แก้ไขได้ภายหลังในชีต Products คอลัมน์ Category) */
function inferCategory_(name, code, unit) {
  var n = String(name || '');
  if (/พลาสติก|มุ้ง|สายน้ำ|ลวด|เชือก|ตัวกรอง|กับดัก|ดักแมลง|ฝาจุก|trap|rope/i.test(n)) return 'MATERIAL';
  if (/\bBIO\b|ปุ๋ย|ENZYME|สารปรุงแต่ง|ENERGA|PROTECT|KOLOR|NEMAFIN|STOP|BORATECH|REFORZAX|ADJUGOLD|HUMIBOND|FITOPLUS|EXAMIN|น้ำยา|BIOPOWER|BIOMIN|LEVOAMIN|ALGAFERT|GROVERMIN|GOWER|GOVER/i.test(n)) return 'BIO';
  if (/เมล็ด|seed|marigold|cucumber|melon|พริก|แตง|หอม|กระเจี๊ยบ|celosia|^HV/i.test(n)) return 'SEED';
  var c = String(code || '');
  if (c.length >= 10) {
    if (/^[12]/.test(c)) return 'SEED';
    if (/^[348]/.test(c)) return 'BIO';
    if (/^[5679]/.test(c)) return 'MATERIAL';
  }
  return '';
}

/** นำเข้าข้อมูลสินค้าชุดแรกจาก Master1 */
function importFromMaster1() {
  var src = ss_().getSheetByName(CONFIG.SOURCE_SHEET);
  if (!src) throw new Error('ไม่พบชีต ' + CONFIG.SOURCE_SHEET);
  var data = src.getDataRange().getValues();
  if (data.length < 2) throw new Error('ชีต ' + CONFIG.SOURCE_SHEET + ' ไม่มีข้อมูล');

  var head = data[0].map(function (h) { return str_(h); });
  var col = function (names) {
    for (var i = 0; i < head.length; i++) if (names.indexOf(head[i]) >= 0) return i;
    return -1;
  };
  var cCompany = col(['บริษัท', 'Company', 'Company Code']);
  var cCode = col(['รหัส', 'รหัสสินค้า', 'Product Code']);
  var cName = col(['ชื่อสินค้า', 'Product Name']);
  var cUnit = col(['หน่วย', 'Unit']);
  var cQty = col(['ปริมาณ', 'จำนวน', 'Quantity']);
  if ([cCompany, cCode, cName, cUnit, cQty].some(function (x) { return x < 0; })) {
    throw new Error('หัวตาราง Master1 ต้องมี: บริษัท, รหัส, ชื่อสินค้า, หน่วย, ปริมาณ');
  }

  var validCompanies = {};
  loadCompanies_().forEach(function (c) { validCompanies[c.code] = true; });

  return withLock_(function () {
    var existing = {};
    loadProducts_(true).forEach(function (p) { existing[key_(p.company, p.code)] = true; });
    var seen = {}, toAdd = [], issues = [], now = new Date(), skipped = 0;

    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      var company = str_(r[cCompany]).toUpperCase();
      var code = normCode_(r[cCode]);
      var name = str_(r[cName]), unit = str_(r[cUnit]);
      var qtyRaw = r[cQty], qty = num_(qtyRaw);
      if (!company && !code && !name) continue;
      var issue = function (msg) { issues.push([i + 1, company, code, name, unit, str_(qtyRaw), msg, now]); };

      if (!validCompanies[company]) { issue('รหัสบริษัทไม่ถูกต้อง'); continue; }
      if (!code) { issue('ไม่มีรหัสสินค้า — ไม่ได้นำเข้า กรุณาเพิ่มรหัสใน Master1 แล้วรันนำเข้าอีกครั้ง'); continue; }
      if (qty == null) { issue('ปริมาณไม่ใช่ตัวเลข — นำเข้าเป็น 0'); qty = 0; }
      var k = key_(company, code);
      if (seen[k]) { issue('รหัสซ้ำกับแถว ' + seen[k] + ' ในบริษัทเดียวกัน — ไม่ได้นำเข้า (ห้ามสร้างรหัสใหม่อัตโนมัติ) กรุณาแก้รหัสใน Master1'); continue; }
      seen[k] = i + 1;
      if (existing[k]) { skipped++; continue; }
      if (qty < 0) issue('ยอดตั้งต้นติดลบ (' + qty + ') — นำเข้าตามจริง สถานะจะเป็น OUT OF STOCK และไม่สามารถตัดออกได้จนกว่าจะรับเข้า');
      toAdd.push([company, code, name, inferCategory_(name, code, unit), unit, round4_(qty), '', '', '', 'ACTIVE', now, now]);
    }

    var sh = sheet_(CONFIG.SHEETS.PRODUCTS);
    if (toAdd.length) {
      var start = sh.getLastRow() + 1;
      sh.getRange(start, 2, toAdd.length, 1).setNumberFormat('@');
      sh.getRange(start, 7, toAdd.length, 1).setNumberFormat('@');
      sh.getRange(start, 1, toAdd.length, toAdd[0].length).setValues(toAdd);
    }

    var ish = sheet_(CONFIG.SHEETS.ISSUES);
    if (ish.getLastRow() > 1) ish.getRange(2, 1, ish.getLastRow() - 1, CONFIG.HEADERS.Import_Issues.length).clearContent();
    if (issues.length) ish.getRange(2, 1, issues.length, issues[0].length).setValues(issues);

    SpreadsheetApp.flush();
    bumpVersion_();
    var result = { imported: toAdd.length, alreadyExisted: skipped, issues: issues.length };
    audit_('IMPORT_MASTER1', 'ADMIN', 'editor', JSON.stringify(result));
    Logger.log('นำเข้าใหม่ ' + toAdd.length + ' รายการ, มีอยู่แล้ว ' + skipped + ', ปัญหา ' + issues.length + ' (ดูชีต Import_Issues)');
    return result;
  });
}

/** ตรวจสอบยอดหลังนำเข้า: ยอดคงเหลือ = Opening + ธุรกรรม (ใช้ยืนยัน Test 1) */
function verifyOpeningBalances() {
  var snap = buildSnapshot_(), mismatch = 0;
  snap.products.forEach(function (p) {
    if (p.txnCount === 0 && p.balance !== p.opening) mismatch++;
  });
  Logger.log('สินค้า ' + snap.products.length + ' รายการ, ยอดไม่ตรง ' + mismatch);
  return mismatch;
}
