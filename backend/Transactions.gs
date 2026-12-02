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

/** ยอดคงเหลือสดจากชีต (ใช้ภายใน lock เท่านั้น) */
function liveBalance_(product) {
  var sh = sheet_(CONFIG.SHEETS.TRANSACTIONS);
  var last = sh.getLastRow(), bal = product.opening;
  if (last >= 2) {
    var vals = sh.getRange(2, 3, last - 1, 4).getValues(); // C..F: company, code, type, qty
    for (var i = 0; i < vals.length; i++) {
      if (str_(vals[i][0]).toUpperCase() !== product.company || normCode_(vals[i][1]) !== product.code) continue;
      var t = str_(vals[i][2]).toUpperCase(), q = num_(vals[i][3]) || 0;
      if (t === 'IN') bal += q; else if (t === 'OUT') bal -= q;
    }
  }
  return round4_(bal);
}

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
  var qty = validateQty_(spec.qty);
  var operator = safeText_(spec.operator, 100);
  if (!operator) throw appError_('BAD_REQUEST', 'กรุณาระบุชื่อผู้ดำเนินการ');
  var requestId = validateRequestId_(spec.requestId);

  return withLock_(function () {
    var dup = findByRequestId_(requestId);
    if (dup) {
      var prev = txnById_(dup);
      return { duplicate: true, txn: prev, balanceAfter: prev ? prev.after : null };
    }
    if (spec.guard) spec.guard();   // ตรวจเงื่อนไขเพิ่มเติมภายใน lock

    var product = findProductFresh_(company, code);
    if (product.status !== 'ACTIVE') throw appError_('INACTIVE', 'สินค้านี้ถูกปิดการใช้งาน ไม่สามารถทำรายการได้');

    var before = liveBalance_(product);
    var after = spec.type === 'IN' ? round4_(before + qty) : round4_(before - qty);
    if (spec.type === 'OUT' && qty > before + 1e-9) {
      throw appError_('INSUFFICIENT_STOCK',
        'ยอดคงเหลือไม่พอ: คงเหลือ ' + before + ' ' + product.unit + ' แต่ต้องการเบิก ' + qty,
        { balance: before, requested: qty });
    }

    var id = nextTxnId_();
    var now = new Date();
    var row = [id, now, company, code, spec.type, qty, before, after,
      safeText_(spec.ref, 100), operator, safeText_(spec.remark, 500),
      product.name, product.unit, requestId, safeText_(spec.relatedId, 40),
      spec.session.role, spec.session.token.substr(0, 8)];
    var sh = sheet_(CONFIG.SHEETS.TRANSACTIONS);
    var at = sh.getLastRow() + 1;
    sh.getRange(at, 1, 1, row.length).setValues([row]);
    SpreadsheetApp.flush();

    cache_().put('req_' + requestId, id, 21600);
    bumpVersion_();

    var txn = txnFromRow_(row);
    return {
      duplicate: false,
      txn: txn,
      balanceBefore: before,
      balanceAfter: after,
      stockStatus: stockStatus_(after, effectiveMin_(product)),
      product: { company: company, code: code, name: product.name, unit: product.unit }
    };
  });
}

/* ======================= API ======================= */

function apiStockIn_(p) {
  var s = requirePermission_(p, 'stock.in');
  return commitMovement_({
    type: 'IN', company: p.company, code: p.code, qty: p.qty,
    ref: p.ref, operator: p.operator, remark: p.remark, requestId: p.requestId, session: s
  });
}

function apiStockOut_(p) {
  var s = requirePermission_(p, 'stock.out');
  var purpose = str_(p.purpose);
  if (!purpose) throw appError_('BAD_REQUEST', 'กรุณาระบุวัตถุประสงค์ในการเบิก');
  var remark = purpose + (str_(p.remark) ? ' — ' + str_(p.remark) : '');
  return commitMovement_({
    type: 'OUT', company: p.company, code: p.code, qty: p.qty,
    ref: p.ref, operator: p.operator, remark: remark, requestId: p.requestId, session: s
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
    requestId: p.requestId, relatedId: id, session: s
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

/** แก้ไขข้อมูลเสริมของสินค้า (ADMIN) — ห้ามแก้ Company/Code/Opening Stock */
function apiUpdateProduct_(p) {
  var s = requirePermission_(p, 'product.edit');
  var company = str_(p.company).toUpperCase(), code = normCode_(p.code);
  return withLock_(function () {
    var rows = readRows_(CONFIG.SHEETS.PRODUCTS);
    for (var i = 0; i < rows.length; i++) {
      if (str_(rows[i][0]).toUpperCase() !== company || normCode_(rows[i][1]) !== code) continue;
      var sh = sheet_(CONFIG.SHEETS.PRODUCTS), r = i + 2;
      if (p.category != null) sh.getRange(r, 4).setValue(safeText_(p.category, 30).toUpperCase());
      if (p.minStock != null) {
        var m = p.minStock === '' ? '' : num_(p.minStock);
        if (m !== '' && (m == null || m < 0)) throw appError_('BAD_REQUEST', 'Minimum Stock ไม่ถูกต้อง');
        sh.getRange(r, 8).setValue(m);
      }
      if (p.location != null) sh.getRange(r, 9).setValue(safeText_(p.location, 100));
      if (p.status != null) {
        var st = str_(p.status).toUpperCase();
        if (['ACTIVE', 'INACTIVE'].indexOf(st) < 0) throw appError_('BAD_REQUEST', 'Status ไม่ถูกต้อง');
        sh.getRange(r, 10).setValue(st);
      }
      sh.getRange(r, 12).setValue(new Date());
      SpreadsheetApp.flush();
      bumpVersion_();
      audit_('PRODUCT_UPDATED', s.role, s.client, company + '/' + code);
      return { updated: true };
    }
    throw appError_('NOT_FOUND', 'ไม่พบสินค้า');
  });
}
