/**
 * Write model — ทุกการเปลี่ยนแปลงยอดสต๊อกผ่านไฟล์นี้เท่านั้น
 * - Transactions เป็น Append-only (ไม่มีการแก้ไข/ลบแถวเดิม)
 * - ใช้ LockService ครอบการ "อ่านยอด → ตรวจสอบ → เขียน" เพื่อป้องกัน race condition
 * - ใช้ Request ID (idempotency key) ป้องกันการบันทึกซ้ำ
 */

function validateQty_(v) {
  var n = num_(v);
  if (n == null || !isFinite(n) || n <= 0) throw appError_('INVALID_QTY', 'จำนวนต้องเป็นตัวเลขมากกว่า 0');
  if (n > CONFIG.MAX_QTY) throw appError_('INVALID_QTY', 'จำนวนมากเกินไป');
  if (Math.abs(round4_(n) - n) > 1e-9) throw appError_('INVALID_QTY', 'ทศนิยมได้ไม่เกิน 4 ตำแหน่ง');
  return round4_(n);
}

function validateRequestId_(v) {
  var id = str_(v);
  if (!/^[A-Za-z0-9\-]{8,64}$/.test(id)) throw appError_('BAD_REQUEST', 'Request ID ไม่ถูกต้อง');
  return id;
}

/** ยอดคงเหลือสดจากชีต: รวม และแยกตาม Lot (ใช้ภายใน lock เท่านั้น) */
function liveStock_(product) {
  var sh = sheet_(CONFIG.SHEETS.TRANSACTIONS);
  var last = sh.getLastRow(), txns = [];
  if (last >= 2) {
    var vals = sh.getRange(2, 3, last - 1, 19).getValues(); // C..U: company, code, type, qty … lot, crop, variety, received
    for (var i = 0; i < vals.length; i++) {
      if (str_(vals[i][0]).toUpperCase() !== product.company || mapCode_(product.company, normCode_(vals[i][1])) !== product.code) continue;
      txns.push({
        type: str_(vals[i][2]).toUpperCase(), qty: num_(vals[i][3]) || 0,
        lot: mapLot_(product.company, product.code, normCode_(vals[i][15])), crop: str_(vals[i][16]), variety: str_(vals[i][17]), receivedDate: dayStr_(vals[i][18])
      });
    }
  }
  var total = product.opening;
  txns.forEach(function (t) { total += t.type === 'IN' ? t.qty : (t.type === 'OUT' ? -t.qty : 0); });
  var lots = {};
  computeLots_(product, txns).forEach(function (L) { lots[lotKey_(L.lot)] = L; });
  return { total: round4_(total), lots: lots };
}

function liveBalance_(product) { return liveStock_(product).total; }

function validateLotNo_(v) {
  var s = normCode_(v);
  if (!s) return '';
  if (s.length > 40 || !/^[A-Za-z0-9฀-๿][A-Za-z0-9฀-๿\-\/\._# ]*$/.test(s)) {
    throw appError_('BAD_REQUEST', 'Lot No. ใช้ได้เฉพาะตัวอักษร ตัวเลข และ - / . _ # (ไม่เกิน 40 ตัว)');
  }
  return s;
}

function validateDay_(v, label) {
  var s = str_(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw appError_('BAD_REQUEST', 'กรุณาระบุ' + label + ' (รูปแบบ ปปปป-ดด-วว)');
  var d = new Date(s + 'T00:00:00Z');
  if (isNaN(d.getTime()) || d.toISOString().substr(0, 10) !== s) throw appError_('BAD_REQUEST', label + 'ไม่ถูกต้อง');
  if (s > fmtDate_(new Date(), 'yyyy-MM-dd')) throw appError_('BAD_REQUEST', label + 'ต้องไม่เป็นวันในอนาคต');
  if (s < '2000-01-01') throw appError_('BAD_REQUEST', label + 'ไม่ถูกต้อง');
  return s;
}

/** ข้อมูลประจำ Lot (ไม่บังคับ) — คืนเฉพาะช่องที่กรอกมา */
function validateLotInfo_(raw) {
  raw = raw || {};
  var out = {};
  var ex = str_(raw.expiry);
  if (ex) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ex) || isNaN(new Date(ex + 'T00:00:00Z').getTime()) || ex < '2000-01-01' || ex > '2100-12-31') {
      throw appError_('BAD_REQUEST', 'วันหมดอายุ / วันทดสอบซ้ำ ไม่ถูกต้อง');
    }
    out.expiry = ex;
  }
  [['germination', 'ความงอก'], ['purity', 'ความบริสุทธิ์'], ['moisture', 'ความชื้น']].forEach(function (f) {
    var v = raw[f[0]];
    if (v === '' || v == null) return;
    var n = num_(v);
    if (n == null || n < 0 || n > 100) throw appError_('BAD_REQUEST', f[1] + ' ต้องเป็นตัวเลข 0–100 %');
    out[f[0]] = round4_(n);
  });
  if (str_(raw.supplier)) out.supplier = safeText_(raw.supplier, 120);
  if (str_(raw.location)) out.location = shelfCode_(raw.location) || safeText_(raw.location, 80);   // รหัสชั้นห้องเก็บเมล็ด → รูปแบบมาตรฐาน เช่น C2
  if (str_(raw.note)) out.note = safeText_(raw.note, 500);
  var pk = str_(raw.pack).toUpperCase();
  if (pk) { if (pk !== 'BOX' && pk !== 'SACK') throw appError_('BAD_REQUEST', 'ลักษณะการวางต้องเป็นกล่องหรือกระสอบ'); out.pack = pk; }
  var pd = str_(raw.prodDate);
  if (pd) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(pd) || isNaN(new Date(pd + 'T00:00:00Z').getTime()) || pd < '1990-01-01') throw appError_('BAD_REQUEST', 'วันที่ผลิตไม่ถูกต้อง');
    if (pd > fmtDate_(new Date(), 'yyyy-MM-dd')) throw appError_('BAD_REQUEST', 'วันที่ผลิตต้องไม่เป็นวันในอนาคต');
    out.prodDate = pd;
  }
  if (str_(raw.prodPlace)) out.prodPlace = safeText_(raw.prodPlace, 120);
  return out;
}

/** รับเข้าสต๊อกพ่อแม่พันธุ์ (PAR): ต้องระบุ สายพันธุ์ Lot วันที่ผลิต สถานที่ผลิต ครบทุกรายการ */
var PARENT_COMPANY_ = 'PAR';
function requireParentInfo_(company, tag, lot, variety, info) {
  if (company !== PARENT_COMPANY_) return;
  tag = tag || '';
  if (!variety) throw appError_('LOT_REQUIRED', tag + 'รับเข้าพ่อแม่พันธุ์: กรุณาระบุสายพันธุ์');
  if (!lot) throw appError_('LOT_REQUIRED', tag + 'รับเข้าพ่อแม่พันธุ์: กรุณาระบุ Lot No.');
  if (!info || !info.prodDate) throw appError_('LOT_REQUIRED', tag + 'รับเข้าพ่อแม่พันธุ์: กรุณาระบุวันที่ผลิต');
  if (!info.prodPlace) throw appError_('LOT_REQUIRED', tag + 'รับเข้าพ่อแม่พันธุ์: กรุณาระบุสถานที่ผลิต');
}

/** รับเข้า PAR: ชนิด/สายพันธุ์ต้องตรงกับข้อมูลพ่อแม่พันธุ์ของสินค้า (ไม่กรอก = ใช้ค่าจากสินค้า) → { crop, variety } */
function parentMatch_(company, product, crop, variety, tag) {
  if (company !== PARENT_COMPANY_) return { crop: crop, variety: variety };
  tag = tag || '';
  if (product.variety && variety && !sameText_(product.variety, variety)) {
    throw appError_('LOT_MISMATCH', tag + 'สายพันธุ์ไม่ตรงกับข้อมูลพ่อแม่พันธุ์ของสินค้า (' + product.variety + ')');
  }
  if (product.crop && crop && !sameText_(product.crop, crop)) {
    throw appError_('LOT_MISMATCH', tag + 'ชนิดพืชไม่ตรงกับข้อมูลพ่อแม่พันธุ์ของสินค้า (' + product.crop + ')');
  }
  return { crop: crop || product.crop || '', variety: variety || product.variety || '' };
}

/** ข้อมูลพ่อแม่พันธุ์ของสินค้า (Product Master) — บังคับสำหรับบริษัท PAR */
var PARENT_ROLES_ = { MALE: 'พ่อพันธุ์', FEMALE: 'แม่พันธุ์' };
function validateParentProduct_(company, p) {
  if (company !== PARENT_COMPANY_) return null;
  var out = { crop: safeText_(p.crop, 80), variety: safeText_(p.variety, 80), parentRole: str_(p.parentRole).toUpperCase() };
  if (!out.crop) throw appError_('BAD_REQUEST', 'พ่อแม่พันธุ์: กรุณาระบุชนิดพืช');
  if (!out.variety) throw appError_('BAD_REQUEST', 'พ่อแม่พันธุ์: กรุณาระบุสายพันธุ์');
  if (!PARENT_ROLES_[out.parentRole]) throw appError_('BAD_REQUEST', 'พ่อแม่พันธุ์: กรุณาเลือก พ่อพันธุ์ หรือ แม่พันธุ์');
  return out;
}

/** ชีต Products เดิมมี 12 คอลัมน์ → เพิ่มคอลัมน์ข้อมูลพ่อแม่พันธุ์ให้อัตโนมัติ (ไม่แตะข้อมูลเดิม) */
var PRODUCT_COLS_OK_ = false;
function ensureProductCols_(sh) {
  if (PRODUCT_COLS_OK_) return;
  var H = CONFIG.HEADERS[CONFIG.SHEETS.PRODUCTS];
  if (sh.getMaxColumns && sh.getMaxColumns() < H.length) sh.insertColumnsAfter(sh.getMaxColumns(), H.length - sh.getMaxColumns());
  var cur = sh.getRange(1, 1, 1, H.length).getValues()[0];
  for (var i = 12; i < H.length; i++) if (!cur[i]) sh.getRange(1, i + 1).setValue(H[i]);
  PRODUCT_COLS_OK_ = true;
}

var LOT_INFO_COL_ = { expiry: 7, germination: 8, purity: 9, moisture: 10, supplier: 11, location: 12, note: 13, prodDate: 17, prodPlace: 18,
  editCrop: 19, editVariety: 20, editReceived: 21, pack: 22 };

/** ชีต Lots เดิมมี 16 คอลัมน์ → เพิ่มคอลัมน์ วันที่ผลิต / สถานที่ผลิต ให้อัตโนมัติ (ไม่แตะข้อมูลเดิม) */
var LOT_COLS_OK_ = false;
function ensureLotCols_(sh) {
  if (LOT_COLS_OK_) return;
  var H = CONFIG.HEADERS[CONFIG.SHEETS.LOTS];
  if (sh.getMaxColumns && sh.getMaxColumns() < H.length) sh.insertColumnsAfter(sh.getMaxColumns(), H.length - sh.getMaxColumns());
  var cur = sh.getRange(1, 1, 1, H.length).getValues()[0];
  for (var i = 16; i < H.length; i++) if (!cur[i]) sh.getRange(1, i + 1).setValue(H[i]);
  LOT_COLS_OK_ = true;
}

/**
 * บันทึก/อัปเดตทะเบียน Lot (ใช้ภายใน lock เท่านั้น)
 * fillBlankOnly = true: ตอนรับเข้า จะเติมเฉพาะช่องที่ยังว่าง (ไม่ทับข้อมูลเดิม)
 */
function upsertLotInfo_(company, code, lot, base, info, by, fillBlankOnly) {
  if (!lot) return null;
  var sh = sheet_(CONFIG.SHEETS.LOTS);
  if ('prodDate' in info || 'prodPlace' in info || 'editCrop' in info || 'editVariety' in info || 'editReceived' in info || 'pack' in info) ensureLotCols_(sh);
  var rows = readRows_(CONFIG.SHEETS.LOTS), found = null;
  for (var i = 0; i < rows.length; i++) {
    if (str_(rows[i][0]).toUpperCase() === company && normCode_(rows[i][1]) === code && lotKey_(rows[i][2]) === lotKey_(lot)) { found = lotInfoFromRow_(rows[i], i); break; }
  }
  var now = new Date();
  if (!found) {
    var r = [company, code, lot, base.crop || '', base.variety || '', base.receivedDate || '',
      info.expiry || '', info.germination != null ? info.germination : '', info.purity != null ? info.purity : '',
      info.moisture != null ? info.moisture : '', info.supplier || '', info.location || '', info.note || '', now, now, safeText_(by, 100)];
    // คอลัมน์ 17–22 (วันที่ผลิต … ลักษณะการวาง) เติมเท่าที่มีค่า ตัดช่องว่างท้ายแถวออก
    var extra = [info.prodDate || '', info.prodPlace || '', info.editCrop || '', info.editVariety || '', info.editReceived || '', info.pack || ''];
    while (extra.length && extra[extra.length - 1] === '') extra.pop();
    r = r.concat(extra);
    var at = sh.getLastRow() + 1;
    sh.getRange(at, 1, 1, 7).setNumberFormat('@');
    if (r.length > 16) sh.getRange(at, 17).setNumberFormat('@');
    if (r.length > 18) sh.getRange(at, 19, 1, Math.min(3, r.length - 18)).setNumberFormat('@');
    sh.getRange(at, 1, 1, r.length).setValues([r]);
    return { created: true };
  }
  var changed = false;
  Object.keys(info).forEach(function (f) {
    var cur = found[f];
    if (fillBlankOnly && cur !== '' && cur != null) return;
    if (f === 'expiry' || f === 'prodDate' || f === 'editCrop' || f === 'editVariety' || f === 'editReceived') sh.getRange(found.row, LOT_INFO_COL_[f]).setNumberFormat('@');
    sh.getRange(found.row, LOT_INFO_COL_[f]).setValue(info[f]);
    changed = true;
  });
  if (!found.crop && base.crop) { sh.getRange(found.row, 4).setValue(base.crop); changed = true; }
  if (!found.variety && base.variety) { sh.getRange(found.row, 5).setValue(base.variety); changed = true; }
  if (!found.receivedDate && base.receivedDate) { sh.getRange(found.row, 6).setNumberFormat('@').setValue(base.receivedDate); changed = true; }
  if (changed) { sh.getRange(found.row, 15).setValue(now); sh.getRange(found.row, 16).setValue(safeText_(by, 100)); }
  return { created: false, changed: changed };
}

function sameText_(a, b) { return str_(a).replace(/^'/, '').toLowerCase() === str_(b).replace(/^'/, '').toLowerCase(); }

/** หา Request ID ที่เคยบันทึกแล้ว (cache ก่อน แล้วค่อยสแกน 1,000 แถวล่าสุด) */
function findByRequestId_(requestId) {
  var cached = cache_().get('req_' + requestId);
  if (cached) return cached;
  var sh = sheet_(CONFIG.SHEETS.TRANSACTIONS);
  var last = sh.getLastRow();
  if (last < 2) return null;
  var start = Math.max(2, last - 999);
  var a = sh.getRange(start, 1, last - start + 1, 1).getValues();
  var r = sh.getRange(start, 14, last - start + 1, 1).getValues();
  for (var i = r.length - 1; i >= 0; i--) if (str_(r[i][0]) === requestId) return str_(a[i][0]);
  return null;
}

function nextTxnId_() {
  var day = fmtDate_(new Date(), 'yyyyMMdd');
  var p = props_(), k = 'TXN_SEQ_' + day;
  var n = Number(p.getProperty(k) || 0) + 1;
  p.setProperty(k, String(n));
  var s = String(n);
  while (s.length < 4) s = '0' + s;
  return 'TXN-' + day + '-' + s;
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(CONFIG.LOCK_WAIT_MS)) throw appError_('BUSY', 'ระบบกำลังบันทึกรายการอื่นอยู่ กรุณาลองใหม่อีกครั้ง');
  try { return fn(); }
  finally { lock.releaseLock(); }
}

function findProductFresh_(company, code) {
  var list = loadProducts_();
  var p = findProductInList_(list, company, code);
  if (!p) throw appError_('NOT_FOUND', 'ไม่พบสินค้า ' + company + ' / ' + code + ' ในระบบ');
  return p;
}

function txnById_(id) {
  var rows = readRows_(CONFIG.SHEETS.TRANSACTIONS);
  for (var i = 0; i < rows.length; i++) if (str_(rows[i][0]) === id) return txnFromRow_(rows[i]);
  return null;
}

/**
 * แกนกลางการบันทึกธุรกรรม
 * spec: {type:'IN'|'OUT', company, code, qty, ref, operator, remark, requestId, relatedId, session}
 */
function commitMovement_(spec) {
  var company = str_(spec.company).toUpperCase();
  var code = normCode_(spec.code);
  if (!company || !code) throw appError_('BAD_REQUEST', 'กรุณาระบุบริษัทและรหัสสินค้า');
  code = mapCode_(company, code);
  var qty = validateQty_(spec.qty);
  var operator = safeText_(spec.operator, 100);
  if (!operator) throw appError_('BAD_REQUEST', 'กรุณาระบุชื่อผู้ดำเนินการ');
  var requestId = validateRequestId_(spec.requestId);

  // ข้อมูล Lot (ตรวจรูปแบบก่อนเข้า lock)
  var lot = mapLot_(company, code, validateLotNo_(spec.lot));
  var crop = safeText_(spec.crop, 80), variety = safeText_(spec.variety, 80);
  var receivedDate = '', lotInfo = {};
  if (spec.type === 'IN' && !spec.relatedId) {
    receivedDate = validateDay_(spec.receivedDate, 'วันที่รับเข้า');
    lotInfo = validateLotInfo_(spec.lotInfo);
  }

  return withLock_(function () {
    var dup = findByRequestId_(requestId);
    if (dup) {
      var prev = txnById_(dup);
      return { duplicate: true, txn: prev, balanceAfter: prev ? prev.after : null };
    }
    if (spec.guard) spec.guard();   // ตรวจเงื่อนไขเพิ่มเติมภายใน lock

    var product = findProductFresh_(company, code);
    if (product.status !== 'ACTIVE') throw appError_('INACTIVE', 'สินค้านี้ถูกปิดการใช้งาน ไม่สามารถทำรายการได้');

    var stock = liveStock_(product);
    var before = stock.total;
    var after = spec.type === 'IN' ? round4_(before + qty) : round4_(before - qty);
    if (spec.type === 'OUT' && qty > before + 1e-9) {
      throw appError_('INSUFFICIENT_STOCK',
        'ยอดคงเหลือไม่พอ: คงเหลือ ' + before + ' ' + product.unit + ' แต่ต้องการเบิก ' + qty,
        { balance: before, requested: qty });
    }

    var L = stock.lots[lotKey_(lot)] || null;
    var lotLabel = lot || 'ยอดยกมา / ไม่ระบุ Lot';
    if (spec.type === 'IN' && !spec.relatedId) {
      var pm = parentMatch_(company, product, crop, variety, '');
      crop = pm.crop; variety = pm.variety;
      if (CONFIG.LOT_REQUIRED_CATEGORIES.indexOf(product.category) >= 0) {
        if (!crop) throw appError_('LOT_REQUIRED', 'กรุณาระบุชนิด (เมล็ด/ผลิตภัณฑ์)');
        if (!variety) throw appError_('LOT_REQUIRED', 'กรุณาระบุสายพันธุ์');
        if (!lot) throw appError_('LOT_REQUIRED', 'กรุณาระบุ Lot No.');
      }
      requireParentInfo_(company, '', lot, variety || (L && L.variety), lotInfo);
      // Lot เดิม: ชนิด/สายพันธุ์ต้องตรงกับที่เคยรับเข้า
      if (L && lot) {
        if ((L.crop && crop && !sameText_(L.crop, crop)) || (L.variety && variety && !sameText_(L.variety, variety))) {
          throw appError_('LOT_MISMATCH', 'Lot ' + lot + ' เคยรับเข้าเป็น ' + L.crop + ' / ' + L.variety +
            ' — ชนิดหรือสายพันธุ์ไม่ตรงกัน กรุณาตรวจสอบ Lot No.', { lot: L });
        }
        if (!crop) crop = L.crop;
        if (!variety) variety = L.variety;
      }
    } else {
      // ตัดออก (หรือรายการย้อนกลับ): ต้องตัดจาก Lot ที่มีอยู่ และห้ามเกินยอดของ Lot
      if (spec.type === 'OUT') {
        var lotBal = L ? L.balance : 0;
        if (qty > lotBal + 1e-9) {
          throw appError_('INSUFFICIENT_LOT',
            'ยอดใน Lot ' + lotLabel + ' ไม่พอ: คงเหลือ ' + Math.max(0, lotBal) + ' ' + product.unit + ' แต่ต้องการเบิก ' + qty,
            { lot: lot, balance: lotBal, requested: qty });
        }
      }
      if (L) {
        lot = L.lot || lot;
        crop = crop || L.crop; variety = variety || L.variety;
        receivedDate = receivedDate || L.receivedDate || '';
      }
      if (!receivedDate && spec.receivedDate) receivedDate = dayStr_(spec.receivedDate);
    }
    var lotAfter = round4_((L ? L.balance : 0) + (spec.type === 'IN' ? qty : -qty));

    var id = nextTxnId_();
    var now = new Date();
    var row = [id, now, company, code, spec.type, qty, before, after,
      safeText_(spec.ref, 100), operator, safeText_(spec.remark, 500),
      product.name, product.unit, requestId, safeText_(spec.relatedId, 40),
      spec.session.role, spec.session.token.substr(0, 8),
      safeText_(lot, 40), crop, variety, receivedDate, lotAfter];
    var sh = sheet_(CONFIG.SHEETS.TRANSACTIONS);
    var at = sh.getLastRow() + 1;
    sh.getRange(at, 18, 1, 4).setNumberFormat('@');
    sh.getRange(at, 1, 1, row.length).setValues([row]);
    // ทะเบียน Lot: สร้างเมื่อรับเข้า Lot ใหม่ / เติมข้อมูลที่ยังว่างของ Lot เดิม
    if (spec.type === 'IN' && !spec.relatedId && lot) {
      try { upsertLotInfo_(company, code, lot, { crop: crop, variety: variety, receivedDate: receivedDate }, lotInfo, operator, true); }
      catch (e) { console.error('lot register: ' + e.message); }   // ห้ามทำให้ธุรกรรมที่บันทึกแล้วล้มเหลว
    }
    SpreadsheetApp.flush();

    cache_().put('req_' + requestId, id, 21600);
    bumpVersion_();

    var txn = txnFromRow_(row);
    return {
      duplicate: false,
      txn: txn,
      balanceBefore: before,
      balanceAfter: after,
      lotAfter: lotAfter,
      stockStatus: stockStatus_(after, effectiveMin_(product)),
      product: { company: company, code: code, name: product.name, unit: product.unit }
    };
  });
}

/* ================== Order (หลายรายการใน 1 ออเดอร์) ================== */

/** ยอดสดของหลายสินค้า อ่านชีต Transactions ครั้งเดียว (ใช้ภายใน lock เท่านั้น) */
function liveStockMany_(products) {
  var want = {};
  products.forEach(function (p) { want[key_(p.company, p.code)] = { product: p, txns: [] }; });
  var sh = sheet_(CONFIG.SHEETS.TRANSACTIONS);
  var last = sh.getLastRow();
  if (last >= 2) {
    var vals = sh.getRange(2, 3, last - 1, 19).getValues();
    for (var i = 0; i < vals.length; i++) {
      var vco = str_(vals[i][0]).toUpperCase(), vcode = mapCode_(vco, normCode_(vals[i][1]));
      var w = want[key_(vco, vcode)];
      if (!w) continue;
      w.txns.push({
        type: str_(vals[i][2]).toUpperCase(), qty: num_(vals[i][3]) || 0,
        lot: mapLot_(vco, vcode, normCode_(vals[i][15])), crop: str_(vals[i][16]), variety: str_(vals[i][17]), receivedDate: dayStr_(vals[i][18])
      });
    }
  }
  var out = {};
  Object.keys(want).forEach(function (k) {
    var w = want[k], total = w.product.opening, lots = {};
    w.txns.forEach(function (t) { total += t.type === 'IN' ? t.qty : (t.type === 'OUT' ? -t.qty : 0); });
    computeLots_(w.product, w.txns).forEach(function (L) { lots[lotKey_(L.lot)] = L; });
    out[k] = { total: round4_(total), lots: lots };
  });
  return out;
}

function nextTxnIds_(n) {
  var day = fmtDate_(new Date(), 'yyyyMMdd');
  var p = props_(), k = 'TXN_SEQ_' + day;
  var start = Number(p.getProperty(k) || 0);
  p.setProperty(k, String(start + n));
  var ids = [];
  for (var i = 1; i <= n; i++) {
    var s = String(start + i);
    while (s.length < 4) s = '0' + s;
    ids.push('TXN-' + day + '-' + s);
  }
  return ids;
}

function lineRequestId_(base, i) { return base + '-' + (i < 9 ? '0' : '') + (i + 1); }

/** รายการของออเดอร์ที่บันทึกไปแล้ว (กันส่งซ้ำ) — คืน [] ถ้ายังไม่เคยบันทึก */
function findOrderTxns_(base) {
  var first = lineRequestId_(base, 0);
  if (!findByRequestId_(first)) return [];
  var rows = readRows_(CONFIG.SHEETS.TRANSACTIONS), out = [];
  for (var i = rows.length - 1; i >= 0 && i >= rows.length - 3000; i--) {
    var r = str_(rows[i][13]);
    if (r.indexOf(base + '-') === 0) out.unshift(txnFromRow_(rows[i]));
  }
  return out;
}

/**
 * บันทึกออเดอร์ที่มีหลายรายการ — ทั้งออเดอร์สำเร็จหรือไม่บันทึกเลย (All-or-nothing)
 * spec: {type, company, items:[{code, qty, lot, crop, variety, lotInfo}], ref, operator, remark, receivedDate, requestId, session}
 * - ตรวจยอดรวมและยอดราย Lot แบบสะสมภายในออเดอร์ (สินค้า/Lot เดียวกันหลายบรรทัดก็ห้ามติดลบ)
 * - แต่ละบรรทัดเป็น 1 ธุรกรรม (Append-only) ใช้ Ref เดียวกัน และ Request ID = <ออเดอร์>-01, -02 …
 */
function commitOrder_(spec) {
  var otype = spec.type;   // 'IN' | 'OUT' | 'CONVERT' (แปลงสินค้า PD-PI: แต่ละบรรทัดกำหนด type เอง)
  var company = str_(spec.company).toUpperCase();
  if (!company) throw appError_('BAD_REQUEST', 'กรุณาเลือกบริษัท');
  var operator = safeText_(spec.operator, 100);
  if (!operator) throw appError_('BAD_REQUEST', 'กรุณาระบุชื่อผู้ดำเนินการ');
  var base = validateRequestId_(spec.requestId);
  if (base.length > 60) throw appError_('BAD_REQUEST', 'Request ID ไม่ถูกต้อง');
  var raw = spec.items;
  if (!raw || !raw.length) throw appError_('BAD_REQUEST', 'กรุณาเพิ่มสินค้าอย่างน้อย 1 รายการ');
  if (raw.length > CONFIG.MAX_ORDER_LINES) throw appError_('BAD_REQUEST', '1 ออเดอร์ทำได้ไม่เกิน ' + CONFIG.MAX_ORDER_LINES + ' รายการ');
  var hasIn = otype === 'IN' || raw.some(function (it) { return it && it.type === 'IN'; });
  var receivedDate = hasIn ? validateDay_(spec.receivedDate, otype === 'CONVERT' ? 'วันที่แปลงสินค้า' : 'วันที่รับเข้า') : '';
  var ref = safeText_(spec.ref, 100), remark = safeText_(spec.remark, 500);
  var docType = str_(spec.docType).toUpperCase();
  var partnerCode = safeText_(spec.partnerCode, 40), partnerName = safeText_(spec.partnerName, 200);
  var salesPerson = validateSalesPerson_(spec.salesPerson);

  // ตรวจรูปแบบแต่ละบรรทัดก่อนเข้า lock
  var items = raw.map(function (it, i) {
    var tag = 'รายการที่ ' + (i + 1) + ': ';
    var code = normCode_(it && it.code);
    if (!code) throw appError_('BAD_REQUEST', tag + 'ไม่ระบุรหัสสินค้า');
    code = mapCode_(company, code);   // รหัสเดิมที่ถูกเปลี่ยนแล้ว → รหัสปัจจุบัน
    var t = otype === 'CONVERT' ? str_(it.type).toUpperCase() : otype;
    if (t !== 'IN' && t !== 'OUT') throw appError_('BAD_REQUEST', tag + 'ประเภทรายการไม่ถูกต้อง');
    try {
      return {
        n: i + 1, tag: tag, code: code, type: t, qty: validateQty_(it.qty), lot: mapLot_(company, code, validateLotNo_(it.lot)),
        crop: safeText_(it.crop, 80), variety: safeText_(it.variety, 80),
        lotInfo: t === 'IN' ? validateLotInfo_(it.lotInfo) : {},
        docType: str_(it.docType).toUpperCase() || docType,
        ref: it.ref != null ? safeText_(it.ref, 100) : ref,
        docNo: safeText_(it.docNo, 40).toUpperCase()
      };
    } catch (e) { e.message = tag + e.message; throw e; }
  });
  var atts = resolveAttachments_(spec.attachments, otype);

  return withLock_(function () {
    var prev = findOrderTxns_(base);
    if (prev.length) return { duplicate: true, txns: prev, count: prev.length };

    var all = loadProducts_(), prods = {};
    items.forEach(function (it) {
      var k = key_(company, it.code);
      if (prods[k]) return;
      var p = findProductInList_(all, company, it.code);
      if (!p) throw appError_('NOT_FOUND', it.tag + 'ไม่พบสินค้า ' + company + ' / ' + it.code + ' ในระบบ');
      if (p.status !== 'ACTIVE') throw appError_('INACTIVE', it.tag + 'สินค้า ' + p.code + ' ถูกปิดการใช้งาน');
      prods[k] = p;
    });
    var stock = liveStockMany_(Object.keys(prods).map(function (k) { return prods[k]; }));

    // ยอดที่เปลี่ยนไประหว่างออเดอร์ (สะสม)
    var runTotal = {}, runLot = {}, seenLot = {};
    var rows = [], lines = [], src = null;   // src = บรรทัดตัดออกแรก (ต้นทางของการแปลงสินค้า)
    items.forEach(function (it) {
      var type = it.type;
      // แปลงสินค้า: สินค้าปลายทางที่ไม่ระบุ Lot / ชนิด / สายพันธุ์ → ใช้ของ Lot ต้นทาง (ติดตามย้อนกลับได้)
      if (otype === 'CONVERT' && type === 'IN' && src) {
        if (!it.lot) it.lot = src.lot;
        if (!it.crop) it.crop = src.crop;
        if (!it.variety) it.variety = src.variety;
      }
      var k = key_(company, it.code), product = prods[k], st = stock[k];
      if (runTotal[k] == null) runTotal[k] = st.total;
      var lk = k + '|' + lotKey_(it.lot);
      var L = st.lots[lotKey_(it.lot)] || null;
      if (runLot[lk] == null) runLot[lk] = L ? L.balance : 0;
      var before = runTotal[k];
      var lot = it.lot, crop = it.crop, variety = it.variety, rdate = receivedDate;
      if (type === 'OUT') {
        if (it.qty > runLot[lk] + 1e-9) {
          throw appError_('INSUFFICIENT_LOT', it.tag + product.code + ' Lot ' + (lot || 'ยอดยกมา / ไม่ระบุ Lot') + ' คงเหลือ ' +
            Math.max(0, round4_(runLot[lk])) + ' ' + product.unit + ' แต่ต้องการตัด ' + it.qty,
            { line: it.n, code: product.code, lot: lot, balance: runLot[lk], requested: it.qty });
        }
        if (it.qty > before + 1e-9) {
          throw appError_('INSUFFICIENT_STOCK', it.tag + product.code + ' คงเหลือ ' + before + ' ' + product.unit + ' แต่ต้องการตัด ' + it.qty,
            { line: it.n, code: product.code, balance: before, requested: it.qty });
        }
        if (L) { lot = L.lot || lot; crop = L.crop; variety = L.variety; rdate = L.receivedDate || ''; }
        if (!src) src = { code: product.code, lot: lot, crop: crop, variety: variety };
      } else {
        // แปลงสินค้า: ปลายทางรับช่วง Lot ของต้นทาง หรือใช้ Lot ที่พิมพ์เอง — ต้นทางไม่มี Lot (ยอดยกมา) ก็รับเข้าแบบไม่ระบุ Lot ได้
        if (otype !== 'CONVERT') {
          var pm = parentMatch_(company, product, crop, variety, it.tag + product.code + ' ');
          crop = pm.crop; variety = pm.variety;
        }
        if (otype !== 'CONVERT' && CONFIG.LOT_REQUIRED_CATEGORIES.indexOf(product.category) >= 0) {
          if (!crop) throw appError_('LOT_REQUIRED', it.tag + product.code + ' กรุณาระบุชนิด');
          if (!variety) throw appError_('LOT_REQUIRED', it.tag + product.code + ' กรุณาระบุสายพันธุ์');
          if (!lot) throw appError_('LOT_REQUIRED', it.tag + product.code + ' กรุณาระบุ Lot No.');
        }
        if (otype !== 'CONVERT') requireParentInfo_(company, it.tag + product.code + ' ', lot, variety || (L && L.variety), it.lotInfo);
        if (L && lot) {
          if ((L.crop && crop && !sameText_(L.crop, crop)) || (L.variety && variety && !sameText_(L.variety, variety))) {
            throw appError_('LOT_MISMATCH', it.tag + 'Lot ' + lot + ' เคยรับเข้าเป็น ' + L.crop + ' / ' + L.variety + ' — ชนิดหรือสายพันธุ์ไม่ตรงกัน',
              { line: it.n, lot: L });
          }
          if (!crop) crop = L.crop;
          if (!variety) variety = L.variety;
        }
        // Lot ใหม่ที่รับเข้าหลายบรรทัดในออเดอร์เดียวกัน: ชนิด/สายพันธุ์ต้องตรงกัน
        var seen = lot && seenLot[lk];
        if (seen && ((seen.crop && crop && !sameText_(seen.crop, crop)) || (seen.variety && variety && !sameText_(seen.variety, variety)))) {
          throw appError_('LOT_MISMATCH', it.tag + 'Lot ' + lot + ' ในออเดอร์นี้ระบุเป็น ' + seen.crop + ' / ' + seen.variety + ' แล้ว — ชนิดหรือสายพันธุ์ไม่ตรงกัน', { line: it.n });
        }
        if (lot && !seen) seenLot[lk] = { crop: crop, variety: variety };
      }
      var after = round4_(type === 'IN' ? before + it.qty : before - it.qty);
      runTotal[k] = after;
      runLot[lk] = round4_(runLot[lk] + (type === 'IN' ? it.qty : -it.qty));
      lines.push({ it: it, product: product, before: before, after: after, lot: lot, crop: crop, variety: variety, rdate: rdate, lotAfter: runLot[lk] });
    });

    var ids = nextTxnIds_(lines.length), now = new Date();
    lines.forEach(function (x, i) {
      x.row = [ids[i], now, company, x.product.code, x.it.type, x.it.qty, x.before, x.after,
        x.it.ref, operator, remark, x.product.name, x.product.unit, lineRequestId_(base, i), '',
        spec.session.role, spec.session.token.substr(0, 8),
        safeText_(x.lot, 40), x.crop, x.variety, x.rdate, x.lotAfter,
        docCell_(x.it), partnerCode, partnerName, salesPerson];
      rows.push(x.row);
    });
    var sh = sheet_(CONFIG.SHEETS.TRANSACTIONS);
    ensureTxnColumns_(sh);
    var at = sh.getLastRow() + 1;
    sh.getRange(at, 18, rows.length, 4).setNumberFormat('@');
    sh.getRange(at, 23, rows.length, 2).setNumberFormat('@');
    sh.getRange(at, 1, rows.length, rows[0].length).setValues(rows);
    if (atts.length) {
      var ash = hasSheet_(CONFIG.SHEETS.ATTACHMENTS) ? sheet_(CONFIG.SHEETS.ATTACHMENTS) : ensureSheet_(CONFIG.SHEETS.ATTACHMENTS);
      var txnIds = ids.join(',');
      var arows = atts.map(function (a) {
        return [a.id, base, txnIds, company, ref, otype, a.name, a.mime, a.size, a.thumb || '', now, operator, spec.session.role];
      });
      var aat = ash.getLastRow() + 1;
      ash.getRange(aat, 1, arows.length, 1).setNumberFormat('@');
      ash.getRange(aat, 1, arows.length, arows[0].length).setValues(arows);
    }
    if (hasIn) {
      // แปลงสินค้า: คัดลอกข้อมูลคุณภาพของ Lot ต้นทาง (วันหมดอายุ ความงอก ฯลฯ) ไปยัง Lot ปลายทางที่ยังว่าง
      var srcInfo = {};
      if (otype === 'CONVERT' && src && src.lot) {
        var si = loadLotInfo_()[lotInfoKey_(company, src.code, src.lot)];
        if (si) ['expiry', 'germination', 'purity', 'moisture', 'supplier'].forEach(function (f) { if (si[f] !== '' && si[f] != null) srcInfo[f] = si[f]; });
        srcInfo.note = 'แปลงจาก ' + src.code + ' Lot ' + src.lot;
      }
      lines.forEach(function (x) {
        if (x.it.type !== 'IN' || !x.lot) return;
        var info = x.it.lotInfo;
        if (otype === 'CONVERT') { info = {}; Object.keys(srcInfo).forEach(function (f) { info[f] = srcInfo[f]; }); Object.keys(x.it.lotInfo).forEach(function (f) { info[f] = x.it.lotInfo[f]; }); }
        try { upsertLotInfo_(company, x.product.code, x.lot, { crop: x.crop, variety: x.variety, receivedDate: x.rdate }, info, operator, true); }
        catch (e) { console.error('lot register: ' + e.message); }
      });
    }
    SpreadsheetApp.flush();
    var c = cache_();
    lines.forEach(function (x, i) { c.put('req_' + lineRequestId_(base, i), ids[i], 21600); });
    bumpVersion_();

    var balances = {};
    lines.forEach(function (x) {
      balances[x.product.code] = { code: x.product.code, balanceAfter: x.after, stockStatus: stockStatus_(x.after, effectiveMin_(x.product)) };
    });
    return {
      duplicate: false, count: lines.length,
      txns: rows.map(txnFromRow_),
      attachments: atts.map(function (a) { return { id: a.id, name: a.name, mime: a.mime, size: a.size, thumb: a.thumb || '' }; }),
      balances: Object.keys(balances).map(function (k) { return balances[k]; })
    };
  });
}

/* ================== ไฟล์แนบของออเดอร์ (รูป / เอกสาร) ==================
 * - อัปโหลดก่อนยืนยันออเดอร์ (ต้องมีสิทธิ์ stock.in / stock.out) → ไฟล์อยู่ในโฟลเดอร์ Drive ของระบบ (ส่วนตัว ไม่แชร์ลิงก์)
 * - ตอนยืนยันออเดอร์: ตรวจว่าไฟล์อยู่ในโฟลเดอร์ของระบบจริง แล้วบันทึกแถวในชีต Attachments ผูกกับทุกธุรกรรมของออเดอร์
 * - เปิดไฟล์ผ่าน API เท่านั้น (ต้องยืนยัน PIN) — Browser ไม่เข้าถึง Drive/Sheets โดยตรง
 */
var ATTACH_MIME_ = /^(image\/(jpeg|png|webp|gif|heic|heif)|application\/pdf|text\/(plain|csv)|application\/(msword|vnd\.ms-excel|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation)))$/;

/** โฟลเดอร์เก็บไฟล์แนบ (สร้างครั้งแรกอัตโนมัติ เก็บ ID ใน Script Properties) */
function attachFolder_() {
  var p = props_(), id = p.getProperty('ATTACH_FOLDER_ID');
  if (id) { try { var f = DriveApp.getFolderById(id); f.getName(); return f; } catch (e) { /* ถูกลบ/ไม่มีสิทธิ์ → สร้างใหม่ */ } }
  var folder = DriveApp.createFolder(CONFIG.ATTACH_FOLDER_NAME);
  p.setProperty('ATTACH_FOLDER_ID', folder.getId());
  return folder;
}

/** รันครั้งเดียวใน Apps Script Editor เพื่ออนุญาตสิทธิ์ Google Drive และสร้างโฟลเดอร์/ชีตไฟล์แนบ */
function setupAttachments() {
  var f = attachFolder_();
  ensureSheet_(CONFIG.SHEETS.ATTACHMENTS);
  Logger.log('โฟลเดอร์ไฟล์แนบ: ' + f.getName() + ' — ' + f.getUrl());
  return f.getUrl();
}

function safeFileName_(v) {
  var s = str_(v).replace(/[\\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^[=+\-@]+/, '').trim();
  return (s || 'ไฟล์แนบ').slice(0, 150);
}

function validThumb_(v) {
  var s = str_(v);
  return /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(s) && s.length <= 45000 ? s : '';
}

function apiUploadAttachment_(p) {
  var type = str_(p.type).toUpperCase();
  var s = requirePermission_(p, type === 'IN' ? 'stock.in' : 'stock.out');
  var name = safeFileName_(p.name);
  var m = /^data:([A-Za-z0-9.+\/\-]*);base64,([A-Za-z0-9+\/=\s]+)$/.exec(String(p.data || ''));
  if (!m) throw appError_('BAD_REQUEST', 'ไฟล์ "' + name + '" ไม่ถูกต้อง');
  var mime = m[1].toLowerCase();
  if (!ATTACH_MIME_.test(mime)) throw appError_('BAD_FILE', 'ไม่รองรับไฟล์ประเภทนี้ (' + (mime || 'ไม่ทราบ') + ') — ใช้รูป, PDF, Word, Excel หรือ CSV');
  var bytes = Utilities.base64Decode(m[2].replace(/\s/g, ''));
  if (!bytes.length) throw appError_('BAD_FILE', 'ไฟล์ว่างเปล่า');
  if (bytes.length > CONFIG.MAX_ATTACH_BYTES) throw appError_('BAD_FILE', 'ไฟล์ "' + name + '" ใหญ่เกิน ' + Math.round(CONFIG.MAX_ATTACH_BYTES / 1048576) + ' MB');
  var stamp = fmtDate_(new Date(), 'yyyyMMdd_HHmmss');
  var file = attachFolder_().createFile(Utilities.newBlob(bytes, mime, stamp + '_' + name));
  file.setDescription((type === 'IN' ? 'รับเข้า' : 'ตัดออก') + ' · แนบโดย ' + safeText_(p.operator, 100) + ' (' + s.role + ') · รอผูกกับออเดอร์');
  var meta = { id: file.getId(), name: name, mime: mime, size: bytes.length, type: type };
  cachePutJson_('att_' + meta.id, meta, 21600);
  return meta;
}

/** ตรวจไฟล์ที่จะผูกกับออเดอร์ (นอก lock) — ต้องเป็นไฟล์ที่อัปโหลดเข้าโฟลเดอร์ของระบบ */
function resolveAttachments_(list, type) {
  if (!list || !list.length) return [];
  if (list.length > CONFIG.MAX_ORDER_FILES) throw appError_('BAD_REQUEST', 'แนบไฟล์ได้ไม่เกิน ' + CONFIG.MAX_ORDER_FILES + ' ไฟล์ต่อออเดอร์');
  var folderId = null, seen = {};
  return list.map(function (a) {
    var id = str_(a && a.id);
    if (!/^[A-Za-z0-9_\-]{10,120}$/.test(id)) throw appError_('BAD_REQUEST', 'รหัสไฟล์แนบไม่ถูกต้อง');
    if (seen[id]) return null;
    seen[id] = true;
    var meta = cacheGetJson_('att_' + id);
    if (!meta) {
      // cache หมดอายุ: ตรวจกับ Drive โดยตรง
      var f;
      try { f = DriveApp.getFileById(id); } catch (e) { throw appError_('BAD_FILE', 'ไม่พบไฟล์แนบ กรุณาแนบใหม่'); }
      folderId = folderId || attachFolder_().getId();
      var parents = f.getParents(), ok = false;
      while (parents.hasNext()) if (parents.next().getId() === folderId) ok = true;
      if (!ok) throw appError_('BAD_FILE', 'ไฟล์แนบไม่ได้อยู่ในโฟลเดอร์ของระบบ');
      meta = { id: id, name: safeFileName_(f.getName().replace(/^\d{8}_\d{6}_/, '')), mime: f.getMimeType(), size: f.getSize(), type: type };
    }
    meta.thumb = /^image\//.test(meta.mime) ? validThumb_(a.thumb) : '';
    return meta;
  }).filter(Boolean);
}

function hasSheet_(name) { return !!ss_().getSheetByName(name); }

/** txnId → [ไฟล์แนบ] (โหลดเฉพาะเมื่อมีชีต) */
function loadAttachmentIndex_() {
  var idx = {};
  if (!hasSheet_(CONFIG.SHEETS.ATTACHMENTS)) return idx;
  readRows_(CONFIG.SHEETS.ATTACHMENTS).forEach(function (r) {
    var a = { id: str_(r[0]), name: str_(r[6]), mime: str_(r[7]), size: num_(r[8]) || 0, thumb: str_(r[9]) };
    if (!a.id) return;
    str_(r[2]).split(',').forEach(function (t) { t = t.trim(); if (t) (idx[t] = idx[t] || []).push(a); });
  });
  return idx;
}

/** เปิดไฟล์แนบ — ต้องยืนยัน PIN (ไฟล์ใน Drive ยังเป็นส่วนตัว) */
function apiGetAttachment_(p) {
  var s = getSession_(p.token);
  if (!s) throw appError_('AUTH_REQUIRED', 'กรุณายืนยัน PIN เพื่อเปิดไฟล์แนบ');
  var id = str_(p.id);
  if (!hasSheet_(CONFIG.SHEETS.ATTACHMENTS)) throw appError_('NOT_FOUND', 'ไม่พบไฟล์แนบ');
  var row = readRows_(CONFIG.SHEETS.ATTACHMENTS).filter(function (r) { return str_(r[0]) === id; })[0];
  if (!row) throw appError_('NOT_FOUND', 'ไม่พบไฟล์แนบ');
  var blob = DriveApp.getFileById(id).getBlob();
  return { id: id, name: str_(row[6]), mime: str_(row[7]) || blob.getContentType(), data: 'data:' + (str_(row[7]) || blob.getContentType()) + ';base64,' + Utilities.base64Encode(blob.getBytes()) };
}

/* ================== ประเภทเอกสาร (วัตถุประสงค์) ================== */

function docTypeInfo_(code) {
  code = str_(code).toUpperCase();
  for (var i = 0; i < CONFIG.DOC_TYPES.length; i++) if (CONFIG.DOC_TYPES[i].code === code) return CONFIG.DOC_TYPES[i];
  return null;
}

/**
 * ค่าในคอลัมน์ Doc Type = วัตถุประสงค์ + เลขที่กรอก (เช่น IV6900152, RI6900111, PD6812001)
 * แถวเก่าที่เก็บแค่ตัวย่อ (IV) ยังอ่านได้ — ดู docCodeOf_()
 */
function docCell_(it) {
  if (!it.docType) return '';
  if (it.docNo) return it.docNo;
  var r = str_(it.ref).toUpperCase();
  return r.indexOf(it.docType) === 0 && r.length > it.docType.length ? r : it.docType;
}

/** ตัวย่อวัตถุประสงค์จากค่าในคอลัมน์ Doc Type ('IV6900152' → 'IV', 'IV' → 'IV') */
function docCodeOf_(v) {
  var s = str_(v).toUpperCase();
  if (!s || docTypeInfo_(s)) return s;
  for (var i = 0; i < CONFIG.DOC_TYPES.length; i++) {
    var c = CONFIG.DOC_TYPES[i].code;
    if (s.indexOf(c) === 0) return c;
  }
  return s;
}

/** เลขที่เอกสารที่ผู้ทำรายการพิมพ์ต่อท้ายตัวย่อ (ถ้าพิมพ์ตัวย่อมาด้วยจะตัดออกให้) */
function validateDocNo_(docType, v) {
  var s = str_(v).toUpperCase().replace(/\s+/g, '');
  if (docType && s.indexOf(docType) === 0 && /^[0-9\-]/.test(s.substr(docType.length))) s = s.substr(docType.length);
  if (!s) throw appError_('BAD_REQUEST', 'กรุณาระบุเลขที่เอกสารต่อท้าย ' + docType);
  if (!/^[A-Z0-9][A-Z0-9\-\/\.]{0,29}$/.test(s)) throw appError_('BAD_REQUEST', 'เลขที่เอกสารใช้ได้เฉพาะตัวอักษรอังกฤษ ตัวเลข และ - / . (ไม่เกิน 30 ตัว)');
  return s;
}

/** พนักงานขาย: ว่าง = ไม่ระบุ · ต้องเป็นชื่อในรายชื่อ CONFIG.SALES_PEOPLE เท่านั้น */
function validateSalesPerson_(v) {
  var s = str_(v).replace(/\s+/g, ' ');
  if (!s) return '';
  if (CONFIG.SALES_PEOPLE.indexOf(s) < 0) throw appError_('BAD_REQUEST', 'ไม่พบพนักงานขาย "' + safeText_(s, 40) + '" ในรายชื่อ');
  return s;
}

/** หัวคอลัมน์ใหม่ของชีต Transactions (เพิ่มให้อัตโนมัติครั้งแรกที่ใช้ — ไม่แตะข้อมูลเดิม) */
function ensureTxnColumns_(sh) {
  var H = CONFIG.HEADERS.Transactions;
  if (sh.getMaxColumns && sh.getMaxColumns() < H.length) sh.insertColumnsAfter(sh.getMaxColumns(), H.length - sh.getMaxColumns());
  var cur = sh.getRange(1, 1, 1, H.length).getValues()[0];
  for (var i = 0; i < H.length; i++) if (!cur[i]) sh.getRange(1, i + 1).setValue(H[i]);
}

/* ======================= API ======================= */

/** รับเข้า / ตัดออกตามออเดอร์ (หลายรายการ) */
function apiStockOrder_(p) {
  var type = str_(p.type).toUpperCase();
  if (type !== 'IN' && type !== 'OUT') throw appError_('BAD_REQUEST', 'ประเภทรายการไม่ถูกต้อง');
  var s = requirePermission_(p, type === 'IN' ? 'stock.in' : 'stock.out');
  var remark = str_(p.remark), ref = p.ref, docType = '';
  var dt = str_(p.docType).toUpperCase();
  if (dt) {
    var info = docTypeInfo_(dt);
    if (!info || info.dirs.indexOf(type) < 0) throw appError_('BAD_REQUEST', 'ประเภทเอกสาร ' + dt + ' ใช้กับรายการ' + (type === 'IN' ? 'รับเข้า' : 'ตัดสต๊อก') + 'ไม่ได้');
    docType = info.code;
    ref = docType + validateDocNo_(docType, p.docNo);
  } else if (type === 'OUT') {
    // หน้าเว็บรุ่นก่อน (ยังไม่รีเฟรช) ส่งวัตถุประสงค์เป็นข้อความ
    var purpose = str_(p.purpose);
    if (!purpose) throw appError_('BAD_REQUEST', 'กรุณาเลือกวัตถุประสงค์การตัด (ประเภทเอกสาร)');
    remark = purpose + (remark ? ' — ' + remark : '');
  }
  var partner = p.partner || {};
  var res = commitOrder_({
    type: type, company: p.company, items: p.items, ref: ref, operator: p.operator, remark: remark,
    receivedDate: p.receivedDate, requestId: p.requestId, session: s, attachments: p.attachments,
    docType: docType, partnerCode: partner.code, partnerName: partner.name,
    salesPerson: type === 'OUT' ? p.salesPerson : ''
  });
  // ลูกค้า / ผู้จำหน่ายที่กรอกใหม่ → บันทึกลงรายชื่อ (เฉพาะเอกสารที่มีคู่ค้า)
  var pk = docType ? (docTypeInfo_(docType) || {}).partner : (type === 'IN' ? 'SUPPLIER' : 'CUSTOMER');
  if (res && !res.duplicate && pk && (partner.name || partner.code)) {
    notePartner_({ kind: pk, code: partner.code, name: partner.name, source: type === 'IN' ? 'รับเข้า' : 'ตัดสต๊อก',
      company: str_(p.company).toUpperCase(), ref: ref, by: p.operator, role: s.role });
  }
  return res;
}

/**
 * แปลงสินค้า PD-PI (ปรับปรุงสต๊อก) — เช่น เมล็ดเปลือย Kg. → เมล็ดเคลือบ / แพ็กซอง 100g.
 * ตัดสินค้าต้นทาง (PD<เลขที่>) แล้วรับเข้าสินค้าปลายทาง (PI<เลขที่>) ในธุรกรรมเดียว — สำเร็จทั้งหมดหรือไม่บันทึกเลย
 * p: {company, docNo, date, operator, remark, requestId, from:[{code, lot, qty}], to:[{code, qty, lot?, crop?, variety?}]}
 * สินค้าปลายทางที่ไม่ระบุ Lot จะใช้ Lot / ชนิด / สายพันธุ์ ของต้นทาง และคัดลอกข้อมูลคุณภาพ Lot ให้
 */
function apiStockConvert_(p) {
  requirePermission_(p, 'stock.in');
  var s = requirePermission_(p, 'stock.out');
  // เลขที่เอกสาร = ตัวย่อบริษัท + เลขที่กรอก (เช่น BSI6812001) · Doc Type = PD6812001 / PI6812001
  var co = str_(p.company).toUpperCase(), raw = str_(p.docNo).toUpperCase().replace(/\s+/g, '');
  [co, 'PD', 'PI'].forEach(function (x) { if (x && raw.indexOf(x) === 0 && /^[0-9\-]/.test(raw.substr(x.length))) raw = raw.substr(x.length); });
  var no = validateDocNo_('PD', raw);
  var from = p.from || [], to = p.to || [];
  if (!from.length) throw appError_('BAD_REQUEST', 'กรุณาเพิ่มสินค้าต้นทางที่จะตัด (PD) อย่างน้อย 1 รายการ');
  if (!to.length) throw appError_('BAD_REQUEST', 'กรุณาเพิ่มสินค้าปลายทางที่จะรับเข้า (PI) อย่างน้อย 1 รายการ');
  var srcCodes = {};
  from.forEach(function (x) { srcCodes[normCode_(x && x.code)] = true; });
  to.forEach(function (x) {
    if (srcCodes[normCode_(x && x.code)]) throw appError_('BAD_REQUEST', 'สินค้าปลายทาง ' + normCode_(x.code) + ' ต้องไม่ใช่สินค้าเดียวกับต้นทาง');
  });
  var ref = co + no;
  var items = from.map(function (x) { return { type: 'OUT', docType: 'PD', docNo: 'PD' + no, ref: ref, code: x.code, qty: x.qty, lot: x.lot }; })
    .concat(to.map(function (x) {
      return { type: 'IN', docType: 'PI', docNo: 'PI' + no, ref: ref, code: x.code, qty: x.qty, lot: x.lot, crop: x.crop, variety: x.variety };
    }));
  return commitOrder_({
    type: 'CONVERT', company: p.company, items: items, ref: ref, operator: p.operator,
    remark: 'แปลงสินค้า PD-PI ' + ref + (str_(p.remark) ? ' — ' + str_(p.remark) : ''),
    receivedDate: p.date, requestId: p.requestId, session: s, attachments: p.attachments
  });
}

/* ================== ลูกค้า / ผู้จำหน่าย ==================
 * อ่านจาก Google Sheet "รายละเอียดลูกค้า - ผู้จำหน่าย" (อ่านอย่างเดียว) ทั้ง 2 แท็บ ชีตเป็นบล็อก:
 *   A = รหัส (แถวแรกของบล็อก) · B = ชื่อ · C = หัวข้อ (ที่อยู่ / โทร / เลขผู้เสียภาษี / สาขา / หมายเหตุ) · D, E, … = ค่า
 *   แถวที่หัวข้อว่าง = บรรทัดต่อของหัวข้อก่อนหน้า (ที่อยู่หลายบรรทัด · รหัสไปรษณีย์บางแถวอยู่คอลัมน์ E)
 * ทำความสะอาดข้อมูลที่พบในชีตจริง: แถวหัวตารางซ้ำกลางชีต · เลขผู้เสียภาษี 12 หลัก (0 นำหน้าหาย) ·
 *   เบอร์โทรที่ชีตแปลงเป็นสูตร/ตัวเลข (#ERROR!, 9.63E+11, -317882466) · ข้อความ "เงื่อนไขการชำระเงิน" ที่ติดมาในที่อยู่ ·
 *   จุลภาคท้ายชื่อ
 * ต้องยืนยัน PIN ก่อน (ข้อมูลคู่ค้าไม่เปิดให้ผู้ชมทั่วไป)
 */
var PARTNER_MAX_COLS_ = 8;

function partnerFieldOf_(label) {
  var l = String(label || '').replace(/[:：]/g, '').trim().toLowerCase();
  if (!l) return null;
  if (l.indexOf('ที่อยู่') >= 0 || l.indexOf('address') >= 0) return 'address';
  if (l.indexOf('โทร') >= 0 || l.indexOf('tel') >= 0 || l.indexOf('phone') >= 0 || l.indexOf('มือถือ') >= 0) return 'phone';
  if (l.indexOf('ภาษี') >= 0 || l.indexOf('tax') >= 0) return 'taxId';
  if (l.indexOf('สาขา') >= 0 || l.indexOf('branch') >= 0) return 'branch';
  return 'note';
}

function partnerCleanPhone_(v) {
  v = String(v || '').trim();
  if (!v || /^#/.test(v)) return '';                         // #ERROR! / #N/A
  if (/^-?\d+(\.\d+)?E[+-]?\d+$/i.test(v)) return '';        // 9.63E+11 — ตัวเลขถูกปัดจนไม่ใช่เบอร์เดิม
  return v.replace(/^[-=]+/, '').trim();                       // -317882466 → 317882466
}

function partnerCleanTax_(v) {
  var d = String(v || '').replace(/[\s\-]/g, '');
  if (/^\d{12}$/.test(d)) return '0' + d;                     // 0 นำหน้าหายเพราะชีตเก็บเป็นตัวเลข
  return /^\d{13}$/.test(d) ? d : String(v || '').trim();
}

var PARTNER_JUNK_RE_ = (function () {
  // "เงื่อนไขการชำระเงิน" และแบบถูกตัดท้าย (เงื่อนไขกา / เงื่อนไขการชำร …)
  var tail = 'การชำระเงิน', re = '';
  for (var i = tail.length - 1; i >= 0; i--) re = '(?:' + tail.charAt(i) + re + ')?';
  return new RegExp('เงื่อนไข' + re, 'g');
})();

function partnerCleanAddress_(v) {
  return String(v || '')
    .replace(PARTNER_JUNK_RE_, ' ')                             // ข้อความหัวข้อเงื่อนไขการชำระเงินที่ติดมาในช่องที่อยู่
    .replace(/\s*,\s*/g, ', ').replace(/\s+/g, ' ').replace(/^[,\s]+|[,\s]+$/g, '');
}

function parsePartnerBlocks_(rows) {
  var out = [], cur = null, last = null, seen = {};
  rows.forEach(function (r) {
    var code = str_(r[0]), name = str_(r[1]), label = str_(r[2]);
    if (/^รหัส/.test(code) || /^code$/i.test(code)) { cur = null; last = null; return; }   // หัวตาราง (มีซ้ำกลางชีต)
    var vals = [];
    for (var c = 3; c < r.length; c++) {
      var v = str_(r[c]);
      if (v && !/^#(ERROR|REF|N\/A|VALUE|NAME|DIV)/i.test(v)) vals.push(v);
    }
    if (code) {
      if (seen[code.toUpperCase()]) { cur = seen[code.toUpperCase()]; }   // รหัสซ้ำ = ต่อข้อมูลเดิม
      else { cur = { code: code, name: name, address: '', phone: '', taxId: '', branch: '', note: '' }; out.push(cur); seen[code.toUpperCase()] = cur; }
      last = null;
    } else if (cur && name && !cur.name) cur.name = name;
    if (!cur) return;
    var f = partnerFieldOf_(label) || last;
    if (!f) return;
    if (label) last = f;
    vals.forEach(function (v) {
      var g = f;
      if (/@/.test(v) || (f === 'taxId' && !/^[\d\s\-]+$/.test(v))) g = 'note';   // อีเมล / ข้อความที่ไม่ใช่เลขผู้เสียภาษี
      if (g === 'phone') v = partnerCleanPhone_(v);
      if (!v) return;
      cur[g] = cur[g] ? cur[g] + (g === 'address' ? ' ' : ', ') + v : v;
    });
  });
  return out.filter(function (x) { return x.code && x.name; }).map(function (x) {
    x.name = x.name.replace(/\s+/g, ' ').replace(/[,\s]+$/, '').trim();
    x.address = partnerCleanAddress_(x.address);
    x.taxId = partnerCleanTax_(x.taxId);
    Object.keys(x).forEach(function (k) { x[k] = String(x[k]).replace(/\s+/g, ' ').trim().substr(0, k === 'address' ? 300 : 160); });
    return x;
  });
}

function loadPartners_(force) {
  var ck = 'partners_v2';
  if (!force) { var hit = cacheGetJson_(ck); if (hit) return hit; }
  var book = SpreadsheetApp.openById(CONFIG.PARTNER_SPREADSHEET_ID);
  var read = function (name) {
    var sh = book.getSheetByName(name);
    if (!sh || sh.getLastRow() < 1) return [];
    var nc = Math.min(PARTNER_MAX_COLS_, Math.max(4, sh.getLastColumn()));
    var rg = sh.getRange(1, 1, sh.getLastRow(), nc);
    return parsePartnerBlocks_(rg.getDisplayValues ? rg.getDisplayValues() : rg.getValues());
  };
  var data = { customers: read(CONFIG.PARTNER_SHEETS.CUSTOMER), suppliers: read(CONFIG.PARTNER_SHEETS.SUPPLIER), loadedAt: new Date().toISOString() };
  cachePutJson_(ck, data, 21600);
  return data;
}

function apiGetPartners_(p) {
  var s = getSession_(p.token);
  if (!s) throw appError_('AUTH_REQUIRED', 'กรุณายืนยัน PIN เพื่อดูข้อมูลลูกค้า / ผู้จำหน่าย');
  var base;
  try { base = loadPartners_(p.force === true); }
  catch (e) { throw appError_('PARTNER_UNAVAILABLE', 'เปิดชีตลูกค้า / ผู้จำหน่ายไม่ได้: ' + e.message); }
  return mergePartnerAdded_(base, readPartnerAdded_());
}

/* ========== ลูกค้า / ผู้จำหน่ายที่กรอกใหม่ (ชีต Partner_Added · Append-only) ==========
 * บันทึกเมื่อกรอกชื่อที่ยังไม่มีในชีตรายชื่อ หรือกรอกที่อยู่ที่ต่างจากที่มีอยู่ — จากหน้ารับเข้า / ตัดสต๊อก / ใบรับเข้าเมล็ดพันธุ์
 * และออเดอร์งานแพ็ก (ระบบงานแพ็กเขียนลงชีตเดียวกันในฐานข้อมูลนี้) · ไม่แก้ไข/ลบชีตรายชื่อเดิมและแถวเดิม */
function partnerNorm_(s) { return str_(s).replace(/^'/, '').replace(/\s+/g, ' ').trim().toLowerCase(); }
/** เทียบที่อยู่: ไม่สนช่องว่าง / ขึ้นบรรทัด / คำว่า "โทร" */
function partnerAddrKey_(s) { return str_(s).replace(/^'/, '').replace(/โทร\.?|tel\.?/gi, '').replace(/[\s,]+/g, '').toLowerCase(); }
function readPartnerAdded_() {
  if (!hasSheet_(CONFIG.SHEETS.PARTNER_ADDED)) return [];
  var un = function (v) { return str_(v).replace(/^'/, ''); };
  return readRows_(CONFIG.SHEETS.PARTNER_ADDED).map(function (r) {
    return { at: r[0] instanceof Date ? r[0].toISOString() : str_(r[0]), kind: str_(r[1]) === 'SUPPLIER' ? 'SUPPLIER' : 'CUSTOMER',
      code: un(r[2]), name: un(r[3]), address: un(r[4]), phone: un(r[5]), source: str_(r[6]), company: str_(r[7]), ref: un(r[8]), by: un(r[9]) };
  }).filter(function (x) { return x.name || x.code; });
}
/** หาคู่ค้าในรายการตามรหัส (ถ้ามี) หรือชื่อ */
function partnerFind_(list, code, name) {
  var c = partnerNorm_(code), n = partnerNorm_(name);
  for (var i = 0; i < list.length; i++) {
    var x = list[i];
    if (c && partnerNorm_(x.code) === c) return x;
    if (n && partnerNorm_(x.name) === n) return x;
  }
  return null;
}
/** รวมรายชื่อที่กรอกใหม่เข้ากับชีตรายชื่อ:
 *  - มีในชีตแล้ว → แนบที่อยู่ใหม่ล่าสุดที่กรอก (addedAddress) ไว้กับรายการเดิม
 *  - ยังไม่มี → เพิ่มเป็นรายการใหม่ (added: true) ที่อยู่ = ล่าสุดที่กรอก · เลือกได้ในช่องค้นหาลูกค้า/ผู้จำหน่ายทันที */
function mergePartnerAdded_(base, added) {
  var out = { customers: (base.customers || []).map(function (x) { return Object.assign({}, x); }),
    suppliers: (base.suppliers || []).map(function (x) { return Object.assign({}, x); }), loadedAt: base.loadedAt };
  var all = out.customers.concat(out.suppliers);
  added.slice().sort(function (a, b) { return a.at < b.at ? -1 : 1; }).forEach(function (a) {
    var hit = partnerFind_(all, a.code, a.name);
    if (hit && !hit.added) {
      if (a.address && partnerAddrKey_(a.address) !== partnerAddrKey_(hit.address)) {
        hit.addedAddress = a.address; hit.addedAt = a.at; hit.addedBy = a.by; hit.addedSource = a.source;
      }
      return;
    }
    if (hit) {   // รายการที่กรอกใหม่ซ้ำชื่อเดิม → ข้อมูลล่าสุดแทนที่ (ค่าว่างไม่ทับ)
      if (a.address) hit.address = a.address;
      if (a.phone) hit.phone = a.phone;
      if (a.code && !hit.code) hit.code = a.code;
      hit.updatedAt = a.at; hit.updatedBy = a.by;
      return;
    }
    var x = { code: a.code, name: a.name || a.code, address: a.address, phone: a.phone, taxId: '', branch: '', note: '',
      added: true, source: a.source, company: a.company, ref: a.ref, recordedBy: a.by, recordedAt: a.at, updatedAt: a.at, updatedBy: a.by };
    (a.kind === 'SUPPLIER' ? out.suppliers : out.customers).push(x);
    all.push(x);
  });
  return out;
}
/**
 * บันทึกลูกค้า / ผู้จำหน่ายที่กรอกใหม่ — เรียกหลังบันทึกรายการหลักสำเร็จแล้ว (ผิดพลาดไม่กระทบรายการหลัก)
 * x: {kind, code, name, address, phone, source, company, ref, by, role} · คืน true เมื่อเพิ่มแถวใหม่
 */
function notePartner_(x) {
  try {
    var name = safeText_(x.name, 200), code = safeText_(x.code, 40);
    if (!partnerNorm_(name) && !partnerNorm_(code)) return false;
    var addr = safeText_(str_(x.address).replace(/\r/g, ''), 500), phone = safeText_(x.phone, 80);
    var kind = x.kind === 'SUPPLIER' ? 'SUPPLIER' : 'CUSTOMER';
    var base = { customers: [], suppliers: [] };
    try { base = loadPartners_(false); } catch (e) { /* ชีตรายชื่อเปิดไม่ได้ → เทียบกับรายการที่กรอกไว้แล้วเท่านั้น */ }
    var dir = (base.customers || []).concat(base.suppliers || []);
    var known = function (list) {
      var hit = partnerFind_(list, code, name);
      if (!hit) return false;
      if (!addr) return true;
      var k = partnerAddrKey_(addr);
      return k === partnerAddrKey_(hit.address) || k === partnerAddrKey_(str_(hit.address) + (hit.phone || ''));
    };
    if (known(dir)) return false;
    var added = readPartnerAdded_().reverse();   // ล่าสุดก่อน
    if (known(added)) return false;
    var name0 = CONFIG.SHEETS.PARTNER_ADDED;
    var sh = hasSheet_(name0) ? sheet_(name0) : ensureSheet_(name0);
    var row = [new Date(), kind, code, name, addr, phone, safeText_(x.source, 60), safeText_(x.company, 10), safeText_(x.ref, 100), safeText_(x.by, 100), safeText_(x.role, 30)];
    var at = sh.getLastRow() + 1;
    sh.getRange(at, 3, 1, 4).setNumberFormat('@');
    sh.getRange(at, 1, 1, row.length).setValues([row]);
    return true;
  } catch (e) { console.error('notePartner: ' + e.message); return false; }
}

function apiStockIn_(p) {
  var s = requirePermission_(p, 'stock.in');
  return commitMovement_({
    type: 'IN', company: p.company, code: p.code, qty: p.qty,
    ref: p.ref, operator: p.operator, remark: p.remark, requestId: p.requestId, session: s,
    lot: p.lot, crop: p.crop, variety: p.variety, receivedDate: p.receivedDate, lotInfo: p.lotInfo
  });
}

function apiStockOut_(p) {
  var s = requirePermission_(p, 'stock.out');
  var purpose = str_(p.purpose);
  if (!purpose) throw appError_('BAD_REQUEST', 'กรุณาระบุวัตถุประสงค์ในการเบิก');
  var remark = purpose + (str_(p.remark) ? ' — ' + str_(p.remark) : '');
  return commitMovement_({
    type: 'OUT', company: p.company, code: p.code, qty: p.qty,
    ref: p.ref, operator: p.operator, remark: remark, requestId: p.requestId, session: s,
    lot: p.lot
  });
}

/** สร้างรายการย้อนกลับ (Reversal) ที่อ้างอิงรายการเดิม — ไม่แก้ไขรายการเดิม */
function apiReverseTransaction_(p) {
  var s = requirePermission_(p, 'txn.reverse');
  var id = str_(p.txnId);
  var reason = str_(p.reason);
  if (!reason) throw appError_('BAD_REQUEST', 'กรุณาระบุเหตุผลการกลับรายการ');
  var orig = txnById_(id);
  if (!orig) throw appError_('NOT_FOUND', 'ไม่พบธุรกรรม ' + id);
  if (orig.relatedId) throw appError_('NOT_ALLOWED', 'รายการนี้เป็นรายการย้อนกลับอยู่แล้ว ไม่สามารถกลับซ้ำได้');

  var res = commitMovement_({
    guard: function () {
      var already = loadTransactions_().filter(function (t) { return t.relatedId === id; });
      if (already.length) throw appError_('ALREADY_REVERSED', 'รายการนี้ถูกกลับรายการแล้ว (' + already[0].id + ')');
    },
    type: orig.type === 'IN' ? 'OUT' : 'IN',
    company: orig.company, code: orig.code, qty: orig.qty,
    ref: id, operator: p.operator, remark: 'REVERSAL of ' + id + ': ' + reason,
    requestId: p.requestId, relatedId: id, session: s,
    lot: orig.lot, crop: orig.crop, variety: orig.variety, receivedDate: orig.receivedDate
  });
  audit_('TXN_REVERSED', s.role, s.client, id + ' -> ' + (res.txn && res.txn.id));
  return res;
}

/** ลงทะเบียน Barcode ให้สินค้าที่ยังไม่มี Barcode (ไม่แก้ไขรหัสสินค้าเดิม) */
function apiRegisterBarcode_(p) {
  var s = requirePermission_(p, 'barcode.register');
  var company = str_(p.company).toUpperCase(), code = normCode_(p.code);
  var barcode = normCode_(p.barcode);
  if (!/^[A-Za-z0-9\-\.\/_ ]{4,64}$/.test(barcode)) throw appError_('BAD_REQUEST', 'รูปแบบ Barcode ไม่ถูกต้อง');

  return withLock_(function () {
    var sh = sheet_(CONFIG.SHEETS.PRODUCTS);
    var rows = readRows_(CONFIG.SHEETS.PRODUCTS);
    var target = -1;
    for (var i = 0; i < rows.length; i++) {
      var c = str_(rows[i][0]).toUpperCase(), pc = normCode_(rows[i][1]), bc = normCode_(rows[i][6]);
      if (str_(rows[i][9]).toUpperCase() === 'DELETED') continue;
      if (c === company && pc === code) target = i;
      else if (c === company && bc && bc.toUpperCase() === barcode.toUpperCase()) {
        throw appError_('BARCODE_IN_USE', 'Barcode นี้ถูกใช้กับสินค้า ' + pc + ' ของ ' + c + ' แล้ว');
      }
    }
    if (target < 0) throw appError_('NOT_FOUND', 'ไม่พบสินค้า ' + company + ' / ' + code);
    var current = normCode_(rows[target][6]);
    if (current) throw appError_('ALREADY_HAS_BARCODE', 'สินค้านี้มี Barcode แล้ว (' + current + ') การเปลี่ยนต้องทำโดยผู้ดูแลระบบ');
    sh.getRange(target + 2, 7).setNumberFormat('@').setValue(barcode);
    sh.getRange(target + 2, 12).setValue(new Date());
    SpreadsheetApp.flush();
    bumpVersion_();
    audit_('BARCODE_REGISTERED', s.role, s.client, company + '/' + code + ' = ' + barcode + ' by ' + safeText_(p.operator, 100));
    return { company: company, code: code, barcode: barcode };
  });
}

/**
 * เพิ่มสินค้าใหม่ (ผู้ใช้กรอกรหัสเอง — ระบบไม่สร้าง/เปลี่ยนรหัสให้อัตโนมัติ)
 * ยอดตั้งต้น = 0 เสมอ: สต๊อกต้องเข้าผ่าน Stock In เท่านั้น
 */
function apiCreateProduct_(p) {
  var s = requirePermission_(p, 'product.create');
  var company = str_(p.company).toUpperCase();
  var code = normCode_(p.code);
  var name = safeText_(p.name, 200), unit = safeText_(p.unit, 30);
  var category = str_(p.category).toUpperCase();
  var barcode = normCode_(p.barcode);
  var location = safeText_(p.location, 100);
  var minStock = p.minStock === '' || p.minStock == null ? '' : num_(p.minStock);

  var co = loadCompanies_().filter(function (c) { return c.code === company && c.status === 'ACTIVE'; })[0];
  if (!co) throw appError_('BAD_REQUEST', 'กรุณาเลือกบริษัทที่ถูกต้อง');
  if (!/^[A-Za-z0-9][A-Za-z0-9\-\._\/]{1,39}$/.test(code)) {
    throw appError_('BAD_REQUEST', 'รหัสสินค้าใช้ได้เฉพาะ A-Z 0-9 และ - . _ / ยาว 2–40 ตัว (ห้ามเว้นวรรค)');
  }
  if (!name) throw appError_('BAD_REQUEST', 'กรุณาระบุชื่อสินค้า');
  if (!unit) throw appError_('BAD_REQUEST', 'กรุณาระบุหน่วย');
  var parent = validateParentProduct_(company, p);   // PAR: ชนิดพืช สายพันธุ์ พ่อ/แม่พันธุ์ (บังคับ) · ประเภท = SEED
  if (parent) category = 'SEED';
  if (!loadCategories_().some(function (c) { return c.code === category && c.status === 'ACTIVE'; })) throw appError_('BAD_REQUEST', 'กรุณาเลือกประเภทสินค้า');
  if (barcode && !/^[A-Za-z0-9\-\.\/_ ]{4,64}$/.test(barcode)) throw appError_('BAD_REQUEST', 'รูปแบบ Barcode ไม่ถูกต้อง');
  if (minStock !== '' && (minStock == null || minStock < 0)) throw appError_('BAD_REQUEST', 'Minimum Stock ไม่ถูกต้อง');

  return withLock_(function () {
    var list = loadProducts_(true);   // รวมสินค้าที่ถูกลบ: ห้ามใช้รหัสเดิมซ้ำ (ประวัติเดิมยังผูกกับรหัสนั้น)
    var CU = code.toUpperCase(), BU = barcode.toUpperCase();
    resetRenames_();
    if (isRetiredCode_(company, code)) throw appError_('DUPLICATE_CODE', 'รหัส ' + code + ' เคยถูกเปลี่ยนเป็น ' + mapCode_(company, code) + ' แล้ว — ประวัติเดิมผูกกับรหัสนี้ กรุณาใช้รหัสอื่น', { code: mapCode_(company, code) });
    list.forEach(function (x) {
      if (x.company !== company) return;
      if (x.code.toUpperCase() === CU && x.status === 'DELETED') throw appError_('DUPLICATE_CODE', 'รหัส ' + code + ' เคยถูกใช้กับสินค้าที่ลบไปแล้ว (' + x.name + ') — ประวัติเดิมยังผูกกับรหัสนี้ กรุณาใช้รหัสอื่น', { code: x.code });
      if (x.status === 'DELETED') return;
      if (x.code.toUpperCase() === CU) throw appError_('DUPLICATE_CODE', 'รหัส ' + code + ' มีอยู่แล้วใน ' + company + ' (' + x.name + ')', { code: x.code });
      if (x.barcode && x.barcode.toUpperCase() === CU) throw appError_('DUPLICATE_CODE', 'รหัส ' + code + ' ซ้ำกับ Barcode ของสินค้า ' + x.code);
      if (BU && ((x.barcode && x.barcode.toUpperCase() === BU) || x.code.toUpperCase() === BU)) throw appError_('BARCODE_IN_USE', 'Barcode นี้ถูกใช้กับสินค้า ' + x.code + ' แล้ว');
    });
    var now = new Date();
    var row = [company, code, name, category, unit, 0, barcode, minStock, location, 'ACTIVE', now, now];
    var sh = sheet_(CONFIG.SHEETS.PRODUCTS);
    if (parent) { ensureProductCols_(sh); row.push(parent.crop, parent.variety, parent.parentRole); }
    var at = sh.getLastRow() + 1;
    sh.getRange(at, 2).setNumberFormat('@');
    sh.getRange(at, 7).setNumberFormat('@');
    sh.getRange(at, 1, 1, row.length).setValues([row]);
    SpreadsheetApp.flush();
    bumpVersion_();
    audit_('PRODUCT_CREATED', s.role, s.client, company + '/' + code + ' ' + name +
      (parent ? ' · ' + PARENT_ROLES_[parent.parentRole] + ' ' + parent.crop + ' / ' + parent.variety : '') + ' by ' + safeText_(p.operator, 100));
    var prod = productFromRow_(row, at - 2);
    delete prod.row;
    prod.balance = 0; prod.totalIn = 0; prod.totalOut = 0; prod.txnCount = 0; prod.lastMovement = '';
    prod.minEffective = effectiveMin_(prod);
    prod.stockStatus = stockStatus_(0, prod.minEffective);
    return { product: prod };
  });
}

/** แก้ไขข้อมูลประจำ Lot (ความงอก ความบริสุทธิ์ ความชื้น วันหมดอายุ ฯลฯ) — ไม่กระทบยอดสต๊อก/ประวัติ */
function apiUpdateLot_(p) {
  var s = requirePermission_(p, 'lot.edit');
  var company = str_(p.company).toUpperCase(), code = normCode_(p.code), lot = validateLotNo_(p.lot);
  if (!lot) throw appError_('BAD_REQUEST', 'กรุณาระบุ Lot No.');
  var info = validateLotInfo_(p.info);
  return withLock_(function () {
    var prod = findProductFresh_(company, code);
    var txns = loadTransactions_().filter(function (t) { return t.company === company && t.code === code; });
    var L = computeLots_(prod, txns).filter(function (x) { return x.lot && lotKey_(x.lot) === lotKey_(lot); })[0];
    if (!L) throw appError_('NOT_FOUND', 'ไม่พบ Lot ' + lot + ' ของสินค้านี้');
    // อนุญาตให้ล้างค่าได้: ช่องที่ส่งมาเป็น '' = ล้าง
    var raw = p.info || {};
    LOT_INFO_FIELDS_.forEach(function (f) { if (raw[f] === '' && !(f in info)) info[f] = ''; });
    if (company === PARENT_COMPANY_ && (info.prodDate === '' || info.prodPlace === '')) throw appError_('BAD_REQUEST', 'Lot พ่อแม่พันธุ์ต้องมีวันที่ผลิตและสถานที่ผลิต — ลบค่าไม่ได้');
    // ชนิด / สายพันธุ์ / วันที่รับเข้า: เก็บเป็นค่าแก้ไขในทะเบียน Lot (ไม่แก้แถวประวัติรับเข้า) · ค่าเท่ากับประวัติหรือว่าง = กลับไปใช้ค่าจากประวัติ
    var reg = loadLotInfo_()[lotInfoKey_(company, code, L.lot)] || {}, edits = [];
    var editField = function (key, val, orig, label) {
      var next = val === orig ? '' : val, stored = reg[key] || '';
      if (next === stored) return;
      info[key] = next;
      edits.push(label + ': ' + (stored || orig || '-') + ' → ' + (val || '-') + (next ? '' : ' (ค่าจากประวัติ)'));
    };
    if (p.crop !== undefined) editField('editCrop', safeText_(p.crop, 80) || L.crop, L.crop, 'ชนิด');
    if (p.variety !== undefined) editField('editVariety', safeText_(p.variety, 120) || L.variety, L.variety, 'สายพันธุ์');
    if (p.receivedDate !== undefined) {
      var rd = str_(p.receivedDate);
      if (rd && (!/^\d{4}-\d{2}-\d{2}$/.test(rd) || isNaN(new Date(rd + 'T00:00:00Z').getTime()) || rd < '2000-01-01')) throw appError_('BAD_REQUEST', 'วันที่รับเข้าไม่ถูกต้อง');
      if (rd > fmtDate_(new Date(), 'yyyy-MM-dd')) throw appError_('BAD_REQUEST', 'วันที่รับเข้าต้องไม่เป็นวันในอนาคต');
      editField('editReceived', rd || L.receivedDate, L.receivedDate, 'วันที่รับเข้า');
    }
    var res = upsertLotInfo_(company, code, L.lot, { crop: L.crop, variety: L.variety, receivedDate: L.receivedDate }, info, p.operator || s.role, false);
    SpreadsheetApp.flush();
    bumpVersion_();
    audit_('LOT_UPDATED', s.role, s.client, company + '/' + code + ' lot ' + L.lot + ' ' + Object.keys(info).join(',') +
      (edits.length ? ' · ' + edits.join(' · ') : '') + ' · by ' + safeText_(p.operator || s.role, 100));
    return { updated: true, created: !!(res && res.created), lot: attachLotInfo_(company, code, [L])[0] };
  });
}

/**
 * แก้ไขรายละเอียดสินค้า (Staff / Admin) — ชื่อ ประเภท หน่วย Minimum Stock ที่เก็บ และรหัสสินค้า
 * - ไม่แตะ Opening Stock และไม่แก้แถวประวัติ Transactions เดิม
 * - เปลี่ยนรหัส: แก้รหัสในแถวสินค้า + บันทึกในชีต Code_Changes → ประวัติเดิมถูกอ่านเป็นรหัสใหม่ (ยอด/Lot ต่อเนื่อง)
 *   รหัสเดิมใช้สร้างสินค้าใหม่ไม่ได้อีก · ต้องระบุเหตุผล · บันทึกผู้แก้ไข เวลา และค่าเดิม→ใหม่ใน Audit Log
 */
function apiUpdateProduct_(p) {
  var s = requirePermission_(p, 'product.edit');
  var company = str_(p.company).toUpperCase(), code = normCode_(p.code);
  var operator = safeText_(p.operator, 100);
  if (!operator) throw appError_('BAD_REQUEST', 'กรุณาระบุชื่อผู้แก้ไข');
  var reason = safeText_(p.reason, 200);
  var upd = {};
  if (p.name != null) { upd.name = safeText_(p.name, 200); if (!upd.name) throw appError_('BAD_REQUEST', 'กรุณาระบุชื่อสินค้า'); }
  if (p.unit != null) { upd.unit = safeText_(p.unit, 30); if (!upd.unit) throw appError_('BAD_REQUEST', 'กรุณาระบุหน่วย'); }
  if (p.category != null) {
    upd.category = str_(p.category).toUpperCase();
    if (!loadCategories_().some(function (c) { return c.code === upd.category && c.status === 'ACTIVE'; })) throw appError_('BAD_REQUEST', 'ประเภทสินค้าไม่ถูกต้อง');
  }
  if (p.minStock != null) {
    upd.minStock = p.minStock === '' ? '' : num_(p.minStock);
    if (upd.minStock !== '' && (upd.minStock == null || upd.minStock < 0)) throw appError_('BAD_REQUEST', 'Minimum Stock ไม่ถูกต้อง');
  }
  if (p.location != null) upd.location = safeText_(p.location, 100);
  var parentIn = company === PARENT_COMPANY_ && (p.crop != null || p.variety != null || p.parentRole != null) ? validateParentProduct_(company, p) : null;
  if (company === PARENT_COMPANY_ && upd.category && upd.category !== 'SEED') throw appError_('BAD_REQUEST', 'สินค้าพ่อแม่พันธุ์ต้องเป็นประเภท SEED');
  if (p.status != null) {
    upd.status = str_(p.status).toUpperCase();
    if (['ACTIVE', 'INACTIVE'].indexOf(upd.status) < 0) throw appError_('BAD_REQUEST', 'Status ไม่ถูกต้อง');
  }
  var newCode = p.newCode != null ? normCode_(p.newCode) : '';
  if (newCode && newCode !== code) {
    if (!/^[A-Za-z0-9][A-Za-z0-9\-\._\/]{1,39}$/.test(newCode)) throw appError_('BAD_REQUEST', 'รหัสสินค้าใช้ได้เฉพาะ A-Z 0-9 และ - . _ / ยาว 2–40 ตัว (ห้ามเว้นวรรค)');
    if (!reason) throw appError_('BAD_REQUEST', 'กรุณาระบุเหตุผลที่เปลี่ยนรหัสสินค้า');
  } else newCode = '';

  return withLock_(function () {
    resetRenames_();
    var rows = readRows_(CONFIG.SHEETS.PRODUCTS), all = rows.map(productFromRow_);
    var i = -1;
    for (var j = 0; j < all.length; j++) if (all[j].company === company && all[j].code === code && all[j].status !== 'DELETED') { i = j; break; }
    if (i < 0) throw appError_('NOT_FOUND', 'ไม่พบสินค้า ' + company + ' / ' + code);
    var cur = all[i], sh = sheet_(CONFIG.SHEETS.PRODUCTS), r = cur.row, changes = [];
    var put = function (col, val, label, before) {
      if (String(before == null ? '' : before) === String(val == null ? '' : val)) return;
      sh.getRange(r, col).setValue(val);
      changes.push(label + ': ' + (before === '' || before == null ? '-' : before) + ' → ' + (val === '' || val == null ? '-' : val));
    };
    if (newCode) {
      var NU = newCode.toUpperCase();
      all.forEach(function (x, k) {
        if (k === i || x.company !== company) return;
        if (x.code.toUpperCase() === NU) throw appError_('DUPLICATE_CODE', 'รหัส ' + newCode + ' มีอยู่แล้วใน ' + company + ' (' + x.name + (x.status === 'DELETED' ? ' · ถูกลบแล้ว' : '') + ')');
        if (x.barcode && x.barcode.toUpperCase() === NU) throw appError_('DUPLICATE_CODE', 'รหัส ' + newCode + ' ซ้ำกับ Barcode ของสินค้า ' + x.code);
      });
      if (isRetiredCode_(company, newCode)) throw appError_('DUPLICATE_CODE', 'รหัส ' + newCode + ' เคยถูกเปลี่ยนเป็นรหัสอื่นแล้ว — ประวัติเดิมผูกกับรหัสนี้ กรุณาใช้รหัสอื่น');
      sh.getRange(r, 2).setNumberFormat('@').setValue(newCode);
      ensureSheet_(CONFIG.SHEETS.RENAMES);
      var rs = sheet_(CONFIG.SHEETS.RENAMES), at = rs.getLastRow() + 1;
      rs.getRange(at, 1, 1, 9).setNumberFormat('@');
      rs.getRange(at, 1, 1, 9).setValues([[fmtDate_(new Date(), 'yyyy-MM-dd HH:mm:ss'), company, 'CODE', code, code, newCode, operator, s.role, reason]]);
      // ทะเบียน Lot (ข้อมูลประจำ Lot) ย้ายไปรหัสใหม่ — ไม่ใช่ประวัติรายการ
      try {
        var lrows = readRows_(CONFIG.SHEETS.LOTS), ls = sheet_(CONFIG.SHEETS.LOTS);
        lrows.forEach(function (x, k) { if (str_(x[0]).toUpperCase() === company && normCode_(x[1]) === code) ls.getRange(k + 2, 2).setNumberFormat('@').setValue(newCode); });
      } catch (e) { /* ยังไม่มีชีต Lots */ }
      changes.push('รหัสสินค้า: ' + code + ' → ' + newCode);
    }
    if ('name' in upd) put(3, upd.name, 'ชื่อ', cur.name);
    if ('category' in upd) put(4, upd.category, 'ประเภท', cur.category);
    if ('unit' in upd) put(5, upd.unit, 'หน่วย', cur.unit);
    if ('minStock' in upd) put(8, upd.minStock, 'Minimum Stock', cur.minStock == null ? '' : cur.minStock);
    if ('location' in upd) put(9, upd.location, 'ที่เก็บ', cur.location);
    if ('status' in upd) put(10, upd.status, 'สถานะ', cur.status);
    if (parentIn) {
      ensureProductCols_(sh);
      put(13, parentIn.crop, 'ชนิดพืช', cur.crop);
      put(14, parentIn.variety, 'สายพันธุ์', cur.variety);
      put(15, parentIn.parentRole, 'พ่อ/แม่พันธุ์', cur.parentRole);
    }
    if (!changes.length) return { updated: false, code: code };
    sh.getRange(r, 12).setValue(new Date());
    SpreadsheetApp.flush();
    resetRenames_();
    bumpVersion_();
    audit_('PRODUCT_UPDATED', s.role, s.client, company + '/' + code + ' · ' + changes.join(' · ') + ' · by ' + operator + (reason ? ' · reason: ' + reason : ''));
    return { updated: true, code: newCode || code, changes: changes };
  });
}

/**
 * เปลี่ยน Lot No. ของสินค้า (Staff / Admin) — ไม่แก้แถวประวัติเดิม: บันทึกในชีต Code_Changes แล้วระบบอ่าน Lot เดิมเป็น Lot ใหม่
 * ย้ายข้อมูลประจำ Lot (ความงอก วันหมดอายุ ฯลฯ) ไปที่ Lot ใหม่ · ต้องระบุเหตุผล · บันทึกผู้แก้ไขใน Audit Log
 */
function apiRenameLot_(p) {
  var s = requirePermission_(p, 'lot.edit');
  var company = str_(p.company).toUpperCase(), code = normCode_(p.code);
  var oldLot = validateLotNo_(p.lot), newLot = validateLotNo_(p.newLot);
  var operator = safeText_(p.operator, 100), reason = safeText_(p.reason, 200);
  if (!oldLot) throw appError_('BAD_REQUEST', 'เปลี่ยนได้เฉพาะ Lot ที่มีหมายเลขแล้ว');
  if (!newLot) throw appError_('BAD_REQUEST', 'กรุณาระบุ Lot No. ใหม่');
  if (!operator) throw appError_('BAD_REQUEST', 'กรุณาระบุชื่อผู้แก้ไข');
  if (!reason) throw appError_('BAD_REQUEST', 'กรุณาระบุเหตุผลที่เปลี่ยน Lot No.');
  if (lotKey_(oldLot) === lotKey_(newLot) && oldLot === newLot) throw appError_('BAD_REQUEST', 'Lot No. ใหม่ต้องไม่ซ้ำกับเดิม');
  return withLock_(function () {
    resetRenames_();
    var prod = findProductFresh_(company, code);
    var txns = loadTransactions_().filter(function (t) { return t.company === company && t.code === code; });
    var lots = computeLots_(prod, txns);
    var L = lots.filter(function (x) { return x.lot && lotKey_(x.lot) === lotKey_(oldLot); })[0];
    if (!L) throw appError_('NOT_FOUND', 'ไม่พบ Lot ' + oldLot + ' ของสินค้านี้');
    if (lotKey_(oldLot) !== lotKey_(newLot)) {
      if (lots.some(function (x) { return x.lot && lotKey_(x.lot) === lotKey_(newLot); })) throw appError_('DUPLICATE_LOT', 'สินค้านี้มี Lot ' + newLot + ' อยู่แล้ว — ใช้หมายเลขอื่น');
      if (isRetiredLot_(company, code, newLot)) throw appError_('DUPLICATE_LOT', 'Lot ' + newLot + ' เคยถูกเปลี่ยนเป็นหมายเลขอื่นแล้ว — ใช้หมายเลขอื่น');
    }
    ensureSheet_(CONFIG.SHEETS.RENAMES);
    var rs = sheet_(CONFIG.SHEETS.RENAMES), at = rs.getLastRow() + 1;
    rs.getRange(at, 1, 1, 9).setNumberFormat('@');
    rs.getRange(at, 1, 1, 9).setValues([[fmtDate_(new Date(), 'yyyy-MM-dd HH:mm:ss'), company, 'LOT', code, L.lot, newLot, operator, s.role, reason]]);
    try {
      var lrows = readRows_(CONFIG.SHEETS.LOTS), ls = sheet_(CONFIG.SHEETS.LOTS), now = new Date();
      lrows.forEach(function (x, k) {
        if (str_(x[0]).toUpperCase() !== company || normCode_(x[1]) !== code || lotKey_(x[2]) !== lotKey_(L.lot)) return;
        ls.getRange(k + 2, 3).setNumberFormat('@').setValue(newLot);
        ls.getRange(k + 2, 15, 1, 2).setValues([[now, operator]]);
      });
    } catch (e) { /* ยังไม่มีชีต Lots */ }
    SpreadsheetApp.flush();
    resetRenames_();
    bumpVersion_();
    audit_('LOT_RENAMED', s.role, s.client, company + '/' + code + ' lot ' + L.lot + ' → ' + newLot + ' (คงเหลือ ' + L.balance + ') · by ' + operator + ' · reason: ' + reason);
    return { renamed: true, lot: newLot, from: L.lot };
  });
}

/**
 * ลบสินค้า (Soft delete) — ต้องกรอก PIN ใหม่ทุกครั้ง ตรวจที่ Backend (นับครั้งผิด/ล็อกเหมือนเข้าสู่ระบบ)
 * - เปลี่ยน Status เป็น DELETED: สินค้าหายจากรายการ/รายงาน/การทำรายการ
 * - ไม่ลบแถวสินค้า และไม่แตะประวัติ Transactions / Lots (ตรวจสอบย้อนหลังได้)
 * - บันทึก Audit Log: ผู้ลบ เวลา เหตุผล ยอดคงเหลือขณะลบ (ไม่บันทึก PIN)
 */
function apiDeleteProduct_(p) {
  var role = checkPinAttempt_(p);
  if ((PERMISSIONS[role] || []).indexOf('product.delete') < 0) throw appError_('FORBIDDEN', 'สิทธิ์ ' + role + ' ไม่สามารถลบสินค้าได้');
  var client = clientId_(p);
  var company = str_(p.company).toUpperCase(), code = normCode_(p.code);
  var reason = safeText_(p.reason, 200), operator = safeText_(p.operator, 100);
  if (!reason) throw appError_('BAD_REQUEST', 'กรุณาระบุเหตุผลที่ลบสินค้า');
  if (!operator) throw appError_('BAD_REQUEST', 'กรุณาระบุชื่อผู้ลบ');
  return withLock_(function () {
    var rows = readRows_(CONFIG.SHEETS.PRODUCTS);
    for (var i = 0; i < rows.length; i++) {
      if (str_(rows[i][0]).toUpperCase() !== company || normCode_(rows[i][1]) !== code) continue;
      var prod = productFromRow_(rows[i], i);
      if (prod.status === 'DELETED') return { deleted: true, already: true };
      var txns = loadTransactions_().filter(function (t) { return t.company === company && t.code === code; });
      var bal = prod.opening;
      txns.forEach(function (t) { if (t.type === 'IN') bal += t.qty; else if (t.type === 'OUT') bal -= t.qty; });
      bal = round4_(bal);
      var sh = sheet_(CONFIG.SHEETS.PRODUCTS), r = i + 2;
      sh.getRange(r, 10).setValue('DELETED');
      sh.getRange(r, 12).setValue(new Date());
      SpreadsheetApp.flush();
      bumpVersion_();
      audit_('PRODUCT_DELETED', role, client, company + '/' + code + ' ' + prod.name + ' · balance ' + bal + ' ' + prod.unit +
        ' · txns ' + txns.length + ' · by ' + operator + ' · reason: ' + reason);
      return { deleted: true, company: company, code: code, balance: bal, txnCount: txns.length };
    }
    throw appError_('NOT_FOUND', 'ไม่พบสินค้า ' + company + ' / ' + code);
  });
}
