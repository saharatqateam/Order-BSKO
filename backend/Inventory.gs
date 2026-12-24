/**
 * Inventory read model
 * ยอดคงเหลือ = Opening Stock + ΣIN − ΣOUT  (คำนวณจากชีต Transactions เสมอ ไม่เขียนทับยอดใน Product Master)
 */

function productFromRow_(r, i) {
  return {
    row: i + 2,
    company: str_(r[0]).toUpperCase(),
    code: normCode_(r[1]),
    name: str_(r[2]),
    category: str_(r[3]).toUpperCase(),
    unit: str_(r[4]),
    opening: num_(r[5]) || 0,
    barcode: normCode_(r[6]),
    minStock: num_(r[7]),
    location: str_(r[8]),
    status: (str_(r[9]) || 'ACTIVE').toUpperCase(),
    crop: str_(r[12]), variety: str_(r[13]), parentRole: str_(r[14]).toUpperCase()
  };
}

/** สินค้าที่ถูกลบ (Status = DELETED) ไม่แสดง/ใช้งานในระบบ แต่แถวและประวัติยังอยู่ครบ — includeDeleted ใช้ตอนตรวจรหัสซ้ำ */
function loadProducts_(includeDeleted) {
  return readRows_(CONFIG.SHEETS.PRODUCTS)
    .map(productFromRow_)
    .filter(function (p) { return p.company && p.code && (includeDeleted || p.status !== 'DELETED'); });
}

/* ---------- เปลี่ยนรหัสสินค้า / Lot No. (ไม่แก้แถวประวัติเดิม) ----------
 * แถวใน Transactions ยังเก็บรหัส/Lot เดิมตามที่บันทึกจริง — ตอนอ่านข้อมูลระบบแปลงเป็นรหัส/Lot ปัจจุบันตามชีต Code_Changes
 * ทุกการคำนวณยอด (รวม/แยก Lot/รายงาน) จึงต่อเนื่องกับประวัติเดิมครบ */
var RENAMES_ = null;
function resetRenames_() { RENAMES_ = null; }
function renames_() {
  if (RENAMES_) return RENAMES_;
  var out = { code: {}, lot: {} }, rows = [];
  try { if (ss_().getSheetByName(CONFIG.SHEETS.RENAMES)) rows = readRows_(CONFIG.SHEETS.RENAMES); } catch (e) { rows = []; }
  var lots = [];
  rows.forEach(function (r) {
    var co = str_(r[1]).toUpperCase(), kind = str_(r[2]).toUpperCase(), oldV = normCode_(r[4]), newV = normCode_(r[5]);
    if (!co || !oldV || !newV) return;
    if (kind === 'CODE') out.code[co + '|' + oldV.toUpperCase()] = newV;
    else if (kind === 'LOT') lots.push({ co: co, code: normCode_(r[3]), oldV: oldV, newV: newV });
  });
  RENAMES_ = out;
  lots.forEach(function (x) { out.lot[x.co + '|' + mapCode_(x.co, x.code).toUpperCase() + '|' + lotKey_(x.oldV)] = x.newV; });
  return out;
}
/** รหัสปัจจุบันของรหัสที่บันทึกไว้ (ตามลำดับการเปลี่ยน A→B→C) */
function mapCode_(company, code) {
  var R = renames_(), c = code, n = 0;
  while (c && R.code[company + '|' + String(c).toUpperCase()] && n++ < 20) c = R.code[company + '|' + String(c).toUpperCase()];
  return c;
}
/** Lot ปัจจุบันของ Lot ที่บันทึกไว้ (code = รหัสปัจจุบันแล้ว) */
function mapLot_(company, code, lot) {
  if (!lot) return lot;
  var R = renames_(), l = lot, n = 0, k = company + '|' + String(code).toUpperCase() + '|';
  while (R.lot[k + lotKey_(l)] && n++ < 20) l = R.lot[k + lotKey_(l)];
  return l;
}
/** รหัส/Lot นี้เคยถูกเปลี่ยนไปแล้ว (ห้ามนำกลับมาใช้ใหม่ — ประวัติเดิมผูกกับค่านี้) */
function isRetiredCode_(company, code) { return !!renames_().code[company + '|' + String(code).toUpperCase()]; }
function isRetiredLot_(company, code, lot) { return !!renames_().lot[company + '|' + String(code).toUpperCase() + '|' + lotKey_(lot)]; }

function txnFromRow_(r) {
  var ts = toDate_(r[1]);
  var co0 = str_(r[2]).toUpperCase(), code0 = normCode_(r[3]), lot0 = normCode_(r[17]);
  var code1 = mapCode_(co0, code0), lot1 = mapLot_(co0, code1, lot0);
  return {
    id: str_(r[0]),
    ts: ts ? ts.toISOString() : '',
    day: ts ? fmtDate_(ts, 'yyyy-MM-dd') : '',
    company: co0,
    code: code1,
    origCode: code1 !== code0 ? code0 : '',
    origLot: lot1 !== lot0 ? lot0 : '',
    type: str_(r[4]).toUpperCase(),
    qty: num_(r[5]) || 0,
    before: num_(r[6]),
    after: num_(r[7]),
    ref: str_(r[8]),
    operator: str_(r[9]),
    remark: str_(r[10]),
    name: str_(r[11]),
    unit: str_(r[12]),
    requestId: str_(r[13]),
    relatedId: str_(r[14]),
    role: str_(r[15]),
    lot: lot1,
    crop: str_(r[18]),
    variety: str_(r[19]),
    receivedDate: dayStr_(r[20]),
    lotAfter: num_(r[21]),
    docType: docCodeOf_(r[22]),
    // Doc Type แบบเต็ม (ตัวย่อ + เลข) — แถวเก่าที่เก็บแค่ตัวย่อ ใช้เลขอ้างอิงที่ขึ้นต้นด้วยตัวย่อแทน
    docNo: (function (d, c, ref) { return d.length > c.length ? d : (c && ref.indexOf(c) === 0 ? ref : d); })(str_(r[22]).toUpperCase().replace(/\s+/g, ''), docCodeOf_(r[22]), str_(r[8]).toUpperCase()),
    partnerCode: str_(r[23]),
    partnerName: str_(r[24]),
    salesPerson: str_(r[25])
  };
}

/** วันที่แบบ yyyy-MM-dd (รองรับทั้งข้อความและ Date จากชีต) */
function dayStr_(v) {
  if (v instanceof Date) return fmtDate_(v, 'yyyy-MM-dd');
  return str_(v).replace(/^'/, '').substr(0, 10);
}

/* ======================= Lots ======================= */

/** คีย์ Lot (ไม่สนตัวพิมพ์เล็ก/ใหญ่) — '' = ไม่ระบุ Lot (รวมยอดยกมา Opening Stock) */
function lotKey_(lot) { return normCode_(lot).toUpperCase(); }

/**
 * ยอดคงเหลือแยกตาม Lot ของสินค้าหนึ่งรายการ
 * txns = ธุรกรรมของสินค้านั้น (ลำดับใดก็ได้)  → array เรียงแบบ FIFO (รับเข้าก่อน ออกก่อน)
 */
function computeLots_(product, txns) {
  var lots = {};
  var get = function (lot) {
    var k = lotKey_(lot);
    return lots[k] || (lots[k] = { lot: normCode_(lot), crop: '', variety: '', receivedDate: '', inQty: 0, outQty: 0, opening: 0, txnCount: 0 });
  };
  if (product.opening) get('').opening = product.opening;
  txns.forEach(function (t) {
    var L = get(t.lot);
    L.txnCount++;
    if (t.type === 'IN') {
      L.inQty += t.qty;
      if (!L.crop && t.crop) L.crop = t.crop;
      if (!L.variety && t.variety) L.variety = t.variety;
      if (t.receivedDate && (!L.receivedDate || t.receivedDate < L.receivedDate)) L.receivedDate = t.receivedDate;
    } else if (t.type === 'OUT') {
      L.outQty += t.qty;
    }
  });
  return Object.keys(lots).map(function (k) {
    var L = lots[k];
    L.inQty = round4_(L.inQty); L.outQty = round4_(L.outQty);
    L.balance = round4_(L.opening + L.inQty - L.outQty);
    return L;
  }).sort(function (a, b) {
    if (!a.lot !== !b.lot) return a.lot ? 1 : -1;              // ยอดยกมา/ไม่ระบุ Lot ก่อน
    var da = a.receivedDate || '9999', db = b.receivedDate || '9999';
    if (da !== db) return da < db ? -1 : 1;                      // FIFO ตามวันที่รับเข้า
    return a.lot < b.lot ? -1 : a.lot > b.lot ? 1 : 0;
  });
}

/* ---------- ทะเบียน Lot (ข้อมูลคุณภาพ/รายละเอียดประจำ Lot) ---------- */
var LOT_INFO_FIELDS_ = ['expiry', 'germination', 'purity', 'moisture', 'supplier', 'location', 'note', 'prodDate', 'prodPlace', 'pack'];

function lotInfoFromRow_(r, i) {
  return {
    row: i + 2,
    company: str_(r[0]).toUpperCase(), code: normCode_(r[1]), lot: normCode_(r[2]),
    crop: str_(r[3]), variety: str_(r[4]), receivedDate: dayStr_(r[5]),
    expiry: dayStr_(r[6]), germination: num_(r[7]), purity: num_(r[8]), moisture: num_(r[9]),
    supplier: str_(r[10]), location: str_(r[11]), note: str_(r[12]),
    updatedAt: toDate_(r[14]) ? toDate_(r[14]).toISOString() : '', updatedBy: str_(r[15]),
    prodDate: dayStr_(r[16]), prodPlace: str_(r[17]),
    editCrop: str_(r[18]).replace(/^'/, ''), editVariety: str_(r[19]).replace(/^'/, ''), editReceived: dayStr_(r[20]),
    pack: /^(BOX|SACK)$/.test(str_(r[21]).toUpperCase()) ? str_(r[21]).toUpperCase() : ''
  };
}

function lotInfoKey_(company, code, lot) { return company + '|' + code + '|' + lotKey_(lot); }

/** map: company|code|LOT -> ข้อมูล Lot  (ถ้ายังไม่มีชีต Lots คืนค่าว่าง) */
function loadLotInfo_() {
  var out = {};
  var rows;
  try { rows = readRows_(CONFIG.SHEETS.LOTS); } catch (e) { return out; }
  rows.forEach(function (r, i) {
    var x = lotInfoFromRow_(r, i);
    if (x.company && x.code && x.lot) out[lotInfoKey_(x.company, x.code, x.lot)] = x;
  });
  return out;
}

/** เติมข้อมูลจากทะเบียน Lot ลงในผล computeLots_ */
function attachLotInfo_(company, code, lots, infoMap) {
  infoMap = infoMap || loadLotInfo_();
  lots.forEach(function (L) {
    var x = L.lot ? infoMap[lotInfoKey_(company, code, L.lot)] : null;
    LOT_INFO_FIELDS_.forEach(function (f) { L[f] = x ? x[f] : (f === 'germination' || f === 'purity' || f === 'moisture' ? null : ''); });
    // ชนิด / สายพันธุ์ / วันที่รับเข้า ที่ Staff แก้ไข → แสดงแทนค่าจากประวัติรับเข้า (orig* = ค่าเดิมจากประวัติ)
    L.origCrop = L.crop; L.origVariety = L.variety; L.origReceivedDate = L.receivedDate; L.edited = [];
    if (x && x.editCrop) { L.crop = x.editCrop; L.edited.push('crop'); }
    if (x && x.editVariety) { L.variety = x.editVariety; L.edited.push('variety'); }
    if (x && x.editReceived) { L.receivedDate = x.editReceived; L.edited.push('receivedDate'); }
  });
  return lots;
}

/** รายการ ชนิด / สายพันธุ์ ที่เคยบันทึก (ใช้เป็นตัวเลือกช่วยกรอก) */
function lotMeta_(txns) {
  var crops = {}, varieties = {};
  txns.forEach(function (t) {
    if (t.type !== 'IN') return;
    if (t.crop) crops[t.crop] = 1;
    if (t.variety) varieties[t.variety] = 1;
  });
  return { crops: Object.keys(crops).sort().slice(0, 500), varieties: Object.keys(varieties).sort().slice(0, 1000) };
}

/** ตัวเลือกช่วยกรอก: ชนิด สายพันธุ์ ผู้ผลิต/แหล่งที่มา ที่เก็บ */
function lotMetaFull_(txns) {
  var m = lotMeta_(txns), sup = {}, loc = {}, pp = {};
  var info = loadLotInfo_();
  Object.keys(info).forEach(function (k) {
    if (info[k].supplier) sup[info[k].supplier] = 1;
    if (info[k].location) loc[info[k].location] = 1;
    if (info[k].prodPlace) pp[info[k].prodPlace] = 1;
  });
  m.suppliers = Object.keys(sup).sort().slice(0, 300);
  m.locations = Object.keys(loc).sort().slice(0, 300);
  m.prodPlaces = Object.keys(pp).sort().slice(0, 300);
  return m;
}

function loadTransactions_() {
  return readRows_(CONFIG.SHEETS.TRANSACTIONS).map(txnFromRow_).filter(function (t) { return t.id; });
}

function stockStatus_(balance, minStock) {
  if (balance <= 0) return 'OUT';
  if (minStock != null && minStock > 0 && balance <= minStock) return 'LOW';
  return 'IN';
}

function effectiveMin_(p) {
  if (p.minStock != null) return p.minStock;
  var d = num_(settings_().DEFAULT_MIN_STOCK);
  return d == null ? null : d;
}

/** อ่านข้อมูลบริษัท / ประเภทสินค้า */
function loadCompanies_() {
  var seen = {};
  var list = readRows_(CONFIG.SHEETS.COMPANIES).map(function (r) {
    return { code: str_(r[0]).toUpperCase(), name: str_(r[1]), thaiName: str_(r[2]), status: (str_(r[3]) || 'ACTIVE').toUpperCase() };
  }).filter(function (c) { if (!c.code || seen[c.code]) return false; seen[c.code] = 1; return true; });
  // สต๊อกที่เพิ่มใน CONFIG ภายหลัง (เช่น SMP / PAR) → เติมลงชีต Companies ให้อัตโนมัติครั้งแรก (ไม่แก้แถวเดิม)
  var missing = CONFIG.COMPANIES.filter(function (c) { return !seen[c[0]]; });
  if (missing.length) {
    try {
      var lock = LockService.getScriptLock();
      if (lock.tryLock(5000)) {
        try {
          var sh = sheet_(CONFIG.SHEETS.COMPANIES);
          var have = {};
          readRows_(CONFIG.SHEETS.COMPANIES).forEach(function (r) { have[str_(r[0]).toUpperCase()] = 1; });
          var add = missing.filter(function (c) { return !have[c[0]]; });
          if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, 4).setValues(add);
        } finally { lock.releaseLock(); }
      }
    } catch (e) { console.warn('ensure companies', e); }
    missing.forEach(function (c) { list.push({ code: c[0], name: c[1], thaiName: c[2], status: c[3] }); });
  }
  return list;
}

function loadCategories_() {
  return readRows_(CONFIG.SHEETS.CATEGORIES).map(function (r) {
    return { code: str_(r[0]).toUpperCase(), name: str_(r[1]), thaiName: str_(r[2]), status: (str_(r[3]) || 'ACTIVE').toUpperCase() };
  }).filter(function (c) { return c.code; });
}

/** สร้าง snapshot ทั้งหมดของระบบ (ใช้ cache ตาม DATA_VERSION) */
function buildSnapshot_() {
  var products = loadProducts_();
  var txns = loadTransactions_();
  var agg = {};
  txns.forEach(function (t) {
    var k = key_(t.company, t.code);
    var a = agg[k] || (agg[k] = { inQty: 0, outQty: 0, count: 0, last: '' });
    if (t.type === 'IN') a.inQty += t.qty; else if (t.type === 'OUT') a.outQty += t.qty;
    a.count++;
    if (t.ts > a.last) a.last = t.ts;
  });

  products.forEach(function (p) {
    var a = agg[key_(p.company, p.code)] || { inQty: 0, outQty: 0, count: 0, last: '' };
    p.totalIn = round4_(a.inQty);
    p.totalOut = round4_(a.outQty);
    p.balance = round4_(p.opening + a.inQty - a.outQty);
    p.minEffective = effectiveMin_(p);
    p.stockStatus = stockStatus_(p.balance, p.minEffective);
    p.txnCount = a.count;
    p.lastMovement = a.last;
    delete p.row;
  });

  var recent = txns.slice(-30).reverse();
  var issues = 0;
  try { issues = Math.max(0, sheet_(CONFIG.SHEETS.ISSUES).getLastRow() - 1); } catch (e) {}

  return {
    generatedAt: new Date().toISOString(),
    dataVersion: dataVersion_(),
    companies: loadCompanies_(),
    categories: loadCategories_(),
    products: products,
    recent: recent,
    dashboard: buildDashboard_(products, txns),
    lotMeta: lotMetaFull_(txns),
    lotCategories: CONFIG.LOT_REQUIRED_CATEGORIES,
    importIssues: issues,
    txnTotal: txns.length
  };
}

function buildDashboard_(products, txns) {
  var DAYS = 30, now = new Date();
  var days = [];
  for (var i = DAYS - 1; i >= 0; i--) days.push(fmtDate_(new Date(now.getTime() - i * 86400000), 'yyyy-MM-dd'));
  var dayIndex = {};
  days.forEach(function (d, i) { dayIndex[d] = i; });

  var scopes = ['ALL'];
  products.forEach(function (p) { if (scopes.indexOf(p.company) < 0) scopes.push(p.company); });
  var series = {};
  scopes.forEach(function (s) {
    series[s] = { inQty: zeros_(DAYS), outQty: zeros_(DAYS), inCount: zeros_(DAYS), outCount: zeros_(DAYS), level: zeros_(DAYS), stock: 0 };
  });

  txns.forEach(function (t) {
    var i = dayIndex[t.day];
    if (i == null) return;
    [series.ALL, series[t.company]].forEach(function (s) {
      if (!s) return;
      if (t.type === 'IN') { s.inQty[i] += t.qty; s.inCount[i]++; }
      else if (t.type === 'OUT') { s.outQty[i] += t.qty; s.outCount[i]++; }
    });
  });

  products.forEach(function (p) {
    if (p.status !== 'ACTIVE') return;
    series.ALL.stock += p.balance;
    if (series[p.company]) series[p.company].stock += p.balance;
  });

  // ระดับสต๊อกรวม ณ สิ้นวัน ย้อนหลัง (คำนวณถอยหลังจากยอดปัจจุบัน)
  Object.keys(series).forEach(function (k) {
    var s = series[k], level = s.stock;
    for (var i = DAYS - 1; i >= 0; i--) {
      s.level[i] = round4_(level);
      level = level - s.inQty[i] + s.outQty[i];
    }
    ['inQty', 'outQty'].forEach(function (f) { s[f] = s[f].map(round4_); });
    s.stock = round4_(s.stock);
  });

  // ---- สินค้าที่ตัดออกมากสุด 30 วัน (หน่วยเดียวกันต่อสินค้า จึงเทียบได้จริง) ----
  var pmap = {};
  products.forEach(function (p) { pmap[key_(p.company, p.code)] = p; });
  var outBy = {};
  txns.forEach(function (t) {
    if (t.type !== 'OUT' || dayIndex[t.day] == null) return;
    var k = key_(t.company, t.code);
    var o = outBy[k] || (outBy[k] = { company: t.company, code: t.code, qty: 0, count: 0 });
    o.qty += t.qty; o.count++;
  });
  var topOut = {};
  scopes.forEach(function (s) {
    topOut[s] = Object.keys(outBy).map(function (k) { return outBy[k]; })
      .filter(function (o) { return s === 'ALL' || o.company === s; })
      .sort(function (a, b) { return b.count - a.count || b.qty - a.qty; }).slice(0, 8)
      .map(function (o) { var p = pmap[key_(o.company, o.code)] || {}; return { company: o.company, code: o.code, name: p.name || o.code, unit: p.unit || '', qty: round4_(o.qty), count: o.count }; });
  });

  // ---- อายุ Lot ที่ยังมียอด (หมดอายุ / ≤30 / 31–90 / >90 วัน / ไม่ระบุ) ----
  var byProd = {};
  txns.forEach(function (t) { (byProd[key_(t.company, t.code)] = byProd[key_(t.company, t.code)] || []).push(t); });
  var info = loadLotInfo_(), today = days[DAYS - 1];
  var addDays = function (n) { return fmtDate_(new Date(now.getTime() + n * 86400000), 'yyyy-MM-dd'); };
  var d30 = addDays(30), d90 = addDays(90);
  var expiry = {}, expiring = {}, shelf = [];
  scopes.forEach(function (s) { expiry[s] = { expired: 0, d30: 0, d90: 0, later: 0, none: 0 }; expiring[s] = []; });
  Object.keys(byProd).forEach(function (k) {
    var p = pmap[k]; if (!p || p.status !== 'ACTIVE') return;
    attachLotInfo_(p.company, p.code, computeLots_(p, byProd[k]), info).forEach(function (L) {
      if (!L.lot || L.balance <= 1e-9) return;
      // Lot ที่ระบุที่เก็บเป็นรหัสชั้นในห้องเก็บเมล็ด → แสดงเป็นกล่องในผัง 3D หน้าภาพรวม
      var sc = shelfCode_(L.location);
      if (sc) shelf.push({ loc: sc, pack: L.pack || '', company: p.company, code: p.code, name: p.name, unit: p.unit, lot: L.lot,
        crop: L.crop, variety: L.variety, balance: L.balance, receivedDate: L.receivedDate, expiry: L.expiry });
      var b = !L.expiry ? 'none' : L.expiry < today ? 'expired' : L.expiry <= d30 ? 'd30' : L.expiry <= d90 ? 'd90' : 'later';
      [expiry.ALL, expiry[p.company]].forEach(function (e) { if (e) e[b]++; });
      if (b === 'expired' || b === 'd30' || b === 'd90') {
        var row = { company: p.company, code: p.code, name: p.name, unit: p.unit, lot: L.lot, expiry: L.expiry, balance: L.balance };
        expiring.ALL.push(row); if (expiring[p.company]) expiring[p.company].push(row);
      }
    });
  });
  Object.keys(expiring).forEach(function (s) { expiring[s] = expiring[s].sort(function (a, b) { return a.expiry < b.expiry ? -1 : 1; }).slice(0, 8); });

  // ---- เดือนนี้: แยกตามวัตถุประสงค์ (ประเภทเอกสาร) · การแปลงสินค้า PD-PI ย้อนหลัง 6 เดือน ----
  var month = today.substr(0, 7), docMonth = {}, conversions = {};
  scopes.forEach(function (s) { docMonth[s] = {}; });
  txns.forEach(function (t) {
    if (t.day.substr(0, 7) !== month || (t.type !== 'IN' && t.type !== 'OUT')) return;
    var code = t.docType || (t.relatedId ? 'REV' : '');
    if (!code && t.type === 'IN') return;           // รับเข้าที่ไม่ระบุประเภทเอกสาร ไม่ต้องสรุป
    var k = t.type + '|' + (code || '-');
    [docMonth.ALL, docMonth[t.company]].forEach(function (m) {
      if (!m) return;
      var r = m[k] || (m[k] = { type: t.type, code: code || '-', label: docTypeLabel_(t), docs: {}, lines: 0, qty: {} });
      r.docs[t.ref || orderIdOf_(t) || t.id] = 1; r.lines++;
      r.qty[t.unit || '-'] = round4_((r.qty[t.unit || '-'] || 0) + t.qty);
    });
  });
  scopes.forEach(function (s) {
    docMonth[s] = Object.keys(docMonth[s]).map(function (k) { var r = docMonth[s][k]; r.docs = Object.keys(r.docs).length; return r; })
      .sort(function (a, b) { return a.type !== b.type ? (a.type === 'OUT' ? -1 : 1) : b.lines - a.lines; });
    conversions[s] = conversionByMonth_(s === 'ALL' ? txns : txns.filter(function (t) { return t.company === s; })).slice(0, 6);
  });

  return { days: days, today: days[DAYS - 1], series: series, topOut: topOut, lotExpiry: expiry, expiring: expiring,
    month: month, docMonth: docMonth, conversions: conversions, shelf: shelf };
}

/**
 * รหัสชั้นในห้องเก็บเมล็ด = อักษรช่อง + เลขระดับ เช่น C2 (ตามผัง 3D หน้าภาพรวม)
 * ช่อง: ซ้ายทางเดิน A–E (A ติดประตู → E ท้ายห้อง) · ขวา F–J (F ท้ายห้อง → J ติดประตู) · ระดับ 1–4 นับจากพื้น
 * รับรูปแบบที่พิมพ์ต่างกันเล็กน้อย (ตัวเล็ก เว้นวรรค ขีด) และรหัสแบบเดิม A-02-3-1 → B3 · ไม่ใช่รหัสชั้น → ''
 */
function shelfCode_(s) {
  var t = str_(s).replace(/^'/, '').toUpperCase().replace(/\s+/g, '');
  var m = t.match(/^([A-J])-?([1-4])$/);
  if (m) return m[1] + m[2];
  m = t.match(/^([AB])-?0?([1-5])-?([1-4])-?([12])$/);
  if (!m || (m[2] === '1' && m[4] === '2')) return '';
  return (m[1] === 'B' ? 'JIHGF' : 'ABCDE').charAt(+m[2] - 1) + m[3];
}

function zeros_(n) { var a = []; for (var i = 0; i < n; i++) a.push(0); return a; }

function getSnapshot_(force) {
  var k = 'snap_' + String(DB_ID_OVERRIDE_ || 'main').substr(0, 10) + '_' + dataVersion_();
  if (!force) {
    var c = cacheGetJson_(k);
    if (c) return c;
  }
  var s = buildSnapshot_();
  cachePutJson_(k, s, CONFIG.CACHE_SECONDS);
  return s;
}

/* ======================= API ======================= */

function apiBootstrap_(p) {
  var s = getSnapshot_(p.force === true);
  s.settings = {
    defaultMinStock: num_(settings_().DEFAULT_MIN_STOCK),
    sessionMinutes: settingNum_('SESSION_MINUTES', CONFIG.SESSION_MINUTES),
    timezone: CONFIG.TIMEZONE,
    appVersion: CONFIG.APP_VERSION,
    docTypes: CONFIG.DOC_TYPES,
    salesPeople: CONFIG.SALES_PEOPLE
  };
  return s;
}

function apiRefresh_() {
  bumpVersion_();
  return apiBootstrap_({ force: true });
}

function findProductInList_(products, company, code) {
  for (var i = 0; i < products.length; i++) {
    if (products[i].company === company && products[i].code === code) return products[i];
  }
  return null;
}

/** action: getProduct {company, code} -> product + transaction history */
function apiGetProduct_(p) {
  var company = str_(p.company).toUpperCase(), code = normCode_(p.code);
  var snap = getSnapshot_(false);
  var prod = findProductInList_(snap.products, company, code);
  if (!prod && mapCode_(company, code) !== code) { code = mapCode_(company, code); prod = findProductInList_(snap.products, company, code); }   // ลิงก์/ป้ายรหัสเดิม
  if (!prod) throw appError_('NOT_FOUND', 'ไม่พบสินค้า ' + company + ' / ' + code);
  var history = loadTransactions_().filter(function (t) { return t.company === company && t.code === code; }).reverse();
  // ยอดล่าสุดจริงจากธุรกรรม (กรณี cache ยังไม่อัปเดต)
  var bal = prod.opening;
  history.forEach(function (t) { bal += t.type === 'IN' ? t.qty : (t.type === 'OUT' ? -t.qty : 0); });
  prod.balance = round4_(bal);
  prod.stockStatus = stockStatus_(prod.balance, prod.minEffective);
  var lastIn = null;
  for (var i = 0; i < history.length; i++) if (history[i].type === 'IN' && history[i].crop) { lastIn = history[i]; break; }
  return {
    product: prod,
    history: history,
    lots: attachLotInfo_(company, code, computeLots_(prod, history)),
    lastMeta: lastIn ? { crop: lastIn.crop, variety: lastIn.variety } : null
  };
}

/** action: findProduct {q, company?} -> ค้นหาแบบตรงตัวด้วย Barcode หรือ Product Code */
function apiFindProduct_(p) {
  var q = normCode_(p.q).toUpperCase();
  if (!q) throw appError_('BAD_REQUEST', 'กรุณาระบุ Barcode หรือรหัสสินค้า');
  var company = str_(p.company).toUpperCase();
  var matches = getSnapshot_(false).products.filter(function (x) {
    if (company && company !== 'ALL' && x.company !== company) return false;
    var q2 = mapCode_(x.company, q).toUpperCase();   // สแกนป้ายรหัสเดิม → สินค้ารหัสใหม่
    return (x.barcode && x.barcode.toUpperCase() === q) || x.code.toUpperCase() === q || x.code.toUpperCase() === q2;
  });
  return { query: q, matches: matches };
}

/** action: getTransactions {company,type,from,to,q,limit,offset} */
function apiGetTransactions_(p) {
  var company = str_(p.company).toUpperCase();
  var type = str_(p.type).toUpperCase();
  var doc = str_(p.docType).toUpperCase();
  var from = str_(p.from), to = str_(p.to);
  var q = str_(p.q).toLowerCase();
  var limit = Math.min(Math.max(Number(p.limit) || 500, 1), 5000);
  var offset = Math.max(Number(p.offset) || 0, 0);

  var rows = loadTransactions_().filter(function (t) {
    if (company && company !== 'ALL' && t.company !== company) return false;
    if (type && type !== 'ALL' && t.type !== type) return false;
    if (doc && doc !== 'ALL' && t.docType !== doc) return false;
    if (from && t.day < from) return false;
    if (to && t.day > to) return false;
    if (q && [t.id, t.code, t.name, t.ref, t.operator, t.lot, t.crop, t.variety, t.docType, t.docNo, t.partnerCode, t.partnerName, t.salesPerson].join(' ').toLowerCase().indexOf(q) < 0) return false;
    return true;
  }).reverse();
  var page = rows.slice(offset, offset + limit);
  var att = loadAttachmentIndex_();
  page.forEach(function (t) { if (att[t.id]) t.att = att[t.id].length; });
  return { total: rows.length, offset: offset, rows: page };
}

function apiGetTransaction_(p) {
  var id = str_(p.id);
  var all = loadTransactions_();
  var t = null, reversals = [];
  all.forEach(function (x) {
    if (x.id === id) t = x;
    if (x.relatedId === id) reversals.push(x);
  });
  if (!t) throw appError_('NOT_FOUND', 'ไม่พบธุรกรรม ' + id);
  return { txn: t, reversals: reversals, attachments: loadAttachmentIndex_()[id] || [] };
}
