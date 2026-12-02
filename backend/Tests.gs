/**
 * Acceptance tests (Test 1–10 ตามข้อกำหนด)
 * รันจาก Apps Script Editor: เลือกฟังก์ชัน runAcceptanceTests แล้วกด Run
 * ระบบจะสร้าง "ไฟล์ทดสอบแยก" (สำเนา Master1) จึงไม่กระทบข้อมูลจริงและประวัติ Append-only
 * หลังทดสอบลบไฟล์ "BSKO Inventory – Acceptance Test ..." ใน Google Drive ได้
 */
function runAcceptanceTests() {
  var src = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID).getSheetByName(CONFIG.SOURCE_SHEET).getDataRange().getValues();
  var tmp = SpreadsheetApp.create('BSKO Inventory – Acceptance Test ' + new Date().toISOString());
  var result;
  try {
    useSpreadsheet_(tmp.getId());
    tmp.insertSheet(CONFIG.SOURCE_SHEET).getRange(1, 1, src.length, src[0].length).setValues(src);
    setupDatabase();
    importFromMaster1();
    result = runAcceptanceSuite_(src, CONFIG.DEFAULT_PIN);
  } finally {
    useSpreadsheet_(null);
    bumpVersion_();
  }
  Logger.log(result.report + '\nไฟล์ทดสอบ: ' + tmp.getUrl());
  return result;
}

/** ชุดทดสอบ (ใช้ได้ทั้งใน Apps Script และ Local Test Harness) */
function runAcceptanceSuite_(masterData, staffPin) {
  var results = [];
  var t = function (name, fn) {
    try { var d = fn(); results.push({ name: name, pass: true, detail: d || '' }); }
    catch (e) { results.push({ name: name, pass: false, detail: e.message }); }
  };
  var assert = function (cond, msg) { if (!cond) throw new Error(msg); };
  var call = function (action, p) { return handleRequest_(action, p); };
  var rid = function () { return 'test-' + Utilities.getUuid(); };
  var bal = function (c, code) {
    var r = call('getProduct', { company: c, code: code });
    if (!r.ok) throw new Error(r.error.message);
    return r.data.product.balance;
  };
  var expectErr = function (res, code) {
    assert(!res.ok, 'คาดว่าจะถูกปฏิเสธ (' + code + ') แต่สำเร็จ');
    assert(res.error.code === code, 'คาด error ' + code + ' แต่ได้ ' + res.error.code + ': ' + res.error.message);
  };
  var testClient = 'acc-test-' + new Date().getTime();

  var snap = call('bootstrap', { force: true }).data;
  var products = snap.products;
  var byKey = {};
  products.forEach(function (p) { byKey[key_(p.company, p.code)] = p; });

  // Test 1: ยอดตั้งต้นตรงกับ Master1
  t('Test 1: Initial Stock ตรงกับ Google Sheets (Master1)', function () {
    var head = masterData[0].map(String), seen = {}, checked = 0, bad = [];
    var ci = head.indexOf('บริษัท'), cc = head.indexOf('รหัส'), cq = head.indexOf('ปริมาณ');
    for (var i = 1; i < masterData.length; i++) {
      var k = key_(String(masterData[i][ci]).trim().toUpperCase(), normCode_(masterData[i][cc]));
      if (!normCode_(masterData[i][cc]) || seen[k]) continue;
      seen[k] = true;
      var p = byKey[k];
      if (!p) { bad.push(k + ' ไม่ถูกนำเข้า'); continue; }
      if (Math.abs(p.balance - round4_(num_(masterData[i][cq]) || 0)) > 1e-9) bad.push(k + ' ' + p.balance);
      checked++;
    }
    assert(bad.length === 0, 'ยอดไม่ตรง: ' + bad.slice(0, 5).join(', '));
    return 'ตรวจ ' + checked + ' รายการ ตรงทั้งหมด';
  });

  // Test 4: PIN ผิด
  t('Test 4: Invalid PIN ถูกปฏิเสธ', function () {
    var r = call('verifyPin', { pin: '0000', clientId: testClient });
    expectErr(r, 'PIN_INVALID');
    var noAuth = call('stockOut', { company: 'BSI', code: products[0].code, qty: 1, operator: 'x', purpose: 'x', requestId: rid() });
    expectErr(noAuth, 'AUTH_REQUIRED');
    var fake = call('stockOut', { token: 'a'.repeat(64), company: 'BSI', code: products[0].code, qty: 1, operator: 'x', purpose: 'x', requestId: rid() });
    expectErr(fake, 'AUTH_REQUIRED');
    assert(JSON.stringify(r).indexOf('0000') < 0, 'PIN ไม่ควรถูกส่งกลับ');
    return 'PIN ผิดถูกปฏิเสธ และไม่มี token ก็ตัดสต๊อกไม่ได้';
  });

  // Test 5: PIN ถูก
  var token;
  t('Test 5: Correct PIN เข้าสู่โหมดตัดสต๊อกได้', function () {
    var r = call('verifyPin', { pin: staffPin, clientId: testClient });
    assert(r.ok, r.error && r.error.message);
    assert(r.data.role === 'STAFF' || r.data.role === 'ADMIN', 'role ไม่ถูกต้อง');
    assert(JSON.stringify(r).indexOf(staffPin) < 0, 'PIN ไม่ควรถูกส่งกลับ');
    token = r.data.token;
    return 'ได้ session role ' + r.data.role;
  });

  // หา product code ที่มีหลายบริษัท (ใช้ทดสอบการแยกบริษัท)
  var shared = null;
  products.forEach(function (p) {
    if (shared || p.company !== 'BSI') return;
    products.forEach(function (q) { if (!shared && q.company !== 'BSI' && q.code === p.code) shared = { bsi: p, other: q }; });
  });
  var target = shared ? shared.bsi : products.filter(function (p) { return p.company === 'BSI'; })[0];
  var before = bal(target.company, target.code);
  var others = {};
  products.forEach(function (p) { if (p.company !== 'BSI') others[key_(p.company, p.code)] = p.balance; });
  var txnCountBefore = call('getTransactions', { limit: 1 }).data.total;

  t('Test 2: Stock In +100', function () {
    var r = call('stockIn', { token: token, company: target.company, code: target.code, qty: 100, ref: 'PO-TEST', operator: 'Tester', remark: 'test', requestId: rid() });
    assert(r.ok, r.error && r.error.message);
    var now = bal(target.company, target.code);
    assert(Math.abs(now - round4_(before + 100)) < 1e-9, 'ยอดคาด ' + round4_(before + 100) + ' ได้ ' + now);
    return target.company + '/' + target.code + ': ' + before + ' → ' + now;
  });

  t('Test 3: Stock Out −20', function () {
    var b = bal(target.company, target.code);
    var r = call('stockOut', { token: token, company: target.company, code: target.code, qty: 20, operator: 'Tester', purpose: 'ทดสอบ', requestId: rid() });
    assert(r.ok, r.error && r.error.message);
    var now = bal(target.company, target.code);
    assert(Math.abs(now - round4_(b - 20)) < 1e-9, 'ยอดคาด ' + round4_(b - 20) + ' ได้ ' + now);
    assert(r.data.txn.before === b && r.data.txn.after === now, 'Balance Before/After ไม่ถูกต้อง');
    return b + ' → ' + now;
  });

  t('Test 6: Insufficient Stock ถูกปฏิเสธ', function () {
    var b = bal(target.company, target.code);
    var r = call('stockOut', { token: token, company: target.company, code: target.code, qty: round4_(b + 1), operator: 'Tester', purpose: 'ทดสอบเกิน', requestId: rid() });
    expectErr(r, 'INSUFFICIENT_STOCK');
    assert(bal(target.company, target.code) === b, 'ยอดเปลี่ยนทั้งที่ถูกปฏิเสธ');
    var neg = products.filter(function (p) { return p.balance <= 0; })[0];
    if (neg) expectErr(call('stockOut', { token: token, company: neg.company, code: neg.code, qty: 1, operator: 'T', purpose: 'T', requestId: rid() }), 'INSUFFICIENT_STOCK');
    expectErr(call('stockOut', { token: token, company: target.company, code: target.code, qty: -5, operator: 'T', purpose: 'T', requestId: rid() }), 'INVALID_QTY');
    return 'ปฏิเสธการเบิกเกินยอด / ยอดติดลบ / จำนวนติดลบ';
  });

  t('Test 7: Company Separation', function () {
    var changed = [];
    call('bootstrap', { force: true }).data.products.forEach(function (p) {
      if (p.company === 'BSI') return;
      if (p.balance !== others[key_(p.company, p.code)]) changed.push(p.company + '/' + p.code);
    });
    assert(changed.length === 0, 'ยอดบริษัทอื่นเปลี่ยน: ' + changed.join(', '));
    return shared ? 'รหัส ' + shared.bsi.code + ' มีทั้ง BSI และ ' + shared.other.company + ' — ยอด ' + shared.other.company + ' ไม่เปลี่ยน' : 'บริษัทอื่นไม่เปลี่ยน';
  });

  t('Test 8 (Backend): ค้นหาด้วย Barcode / รหัสสินค้า', function () {
    var p = products.filter(function (x) { return x.company === 'KSI'; })[0] || products[1];
    var r = call('registerBarcode', { token: token, company: p.company, code: p.code, barcode: '8850000000017', operator: 'Tester' });
    assert(r.ok, r.error && r.error.message);
    expectErr(call('registerBarcode', { token: token, company: p.company, code: p.code, barcode: '8850000000024', operator: 'Tester' }), 'ALREADY_HAS_BARCODE');
    var f = call('findProduct', { q: '8850000000017' });
    assert(f.ok && f.data.matches.length === 1 && f.data.matches[0].code === p.code, 'ค้นหาด้วย Barcode ไม่พบ');
    var f2 = call('findProduct', { q: target.code });
    assert(f2.ok && f2.data.matches.length >= 1, 'ค้นหาด้วยรหัสไม่พบ');
    expectErr(call('registerBarcode', { company: p.company, code: p.code, barcode: '123456' }), 'AUTH_REQUIRED');
    return 'Barcode → ' + p.company + '/' + p.code + ' (รหัสสินค้าเดิมไม่ถูกแก้ไข)';
  });

  t('Test 9: Transaction History บันทึกครบ', function () {
    var r = call('getTransactions', { limit: 5000 }).data;
    assert(r.total === txnCountBefore + 2, 'คาด ' + (txnCountBefore + 2) + ' รายการ ได้ ' + r.total);
    r.rows.forEach(function (x) { assert(x.id && x.ts && x.operator && x.company && x.code, 'ข้อมูลไม่ครบ ' + x.id); });
    return r.total + ' รายการ มี ID, เวลา, บริษัท, ผู้ดำเนินการครบ';
  });

  t('Test 10: Concurrent / Duplicate submissions', function () {
    var b = bal(target.company, target.code);
    var id = rid();
    var a1 = call('stockIn', { token: token, company: target.company, code: target.code, qty: 10, operator: 'A', requestId: id });
    var a2 = call('stockIn', { token: token, company: target.company, code: target.code, qty: 10, operator: 'A', requestId: id });
    assert(a1.ok && a2.ok && a2.data.duplicate === true, 'ไม่ตรวจจับการส่งซ้ำ');
    assert(bal(target.company, target.code) === round4_(b + 10), 'ส่งซ้ำทำให้ยอดเพิ่มสองครั้ง');
    var cur = round4_(b + 10), part = round4_(cur * 0.6);
    var u1 = call('stockOut', { token: token, company: target.company, code: target.code, qty: part, operator: 'User 1', purpose: 'C', requestId: rid() });
    var u2 = call('stockOut', { token: token, company: target.company, code: target.code, qty: part, operator: 'User 2', purpose: 'C', requestId: rid() });
    assert(u1.ok, 'ผู้ใช้คนแรกควรสำเร็จ');
    expectErr(u2, 'INSUFFICIENT_STOCK');
    var end = bal(target.company, target.code);
    assert(end >= 0 && end === round4_(cur - part), 'ยอดผิดพลาด ' + end);
    return 'ส่งซ้ำบันทึกครั้งเดียว, ผู้ใช้ 2 คนเบิกพร้อมกัน → คนที่ 2 ถูกปฏิเสธ, ยอดคงเหลือ ' + end;
  });

  t('Extra: Reversal (append-only correction)', function () {
    var b = bal(target.company, target.code);
    var r = call('stockIn', { token: token, company: target.company, code: target.code, qty: 5, operator: 'T', requestId: rid() });
    var rv = call('reverseTransaction', { token: token, txnId: r.data.txn.id, reason: 'คีย์ผิด', operator: 'T', requestId: rid() });
    assert(rv.ok, rv.error && rv.error.message);
    assert(rv.data.txn.relatedId === r.data.txn.id && rv.data.txn.type === 'OUT', 'รายการย้อนกลับไม่เชื่อมโยง');
    assert(bal(target.company, target.code) === b, 'ยอดไม่กลับเท่าเดิม');
    expectErr(call('reverseTransaction', { token: token, txnId: r.data.txn.id, reason: 'x', operator: 'T', requestId: rid() }), 'ALREADY_REVERSED');
    return r.data.txn.id + ' ← ' + rv.data.txn.id;
  });

  t('Extra: Security — formula injection & PIN lockout', function () {
    var r = call('stockIn', { token: token, company: target.company, code: target.code, qty: 1, operator: '=HYPERLINK("x")', remark: '+cmd', requestId: rid() });
    assert(r.ok && r.data.txn.operator.charAt(0) === "'" && r.data.txn.remark.charAt(0) === "'", 'ข้อความสูตรไม่ถูก escape');
    var client = testClient + '-lock', last;
    for (var i = 0; i < 6; i++) last = call('verifyPin', { pin: '9999', clientId: client });
    expectErr(last, 'PIN_LOCKED');
    expectErr(call('verifyPin', { pin: staffPin, clientId: client }), 'PIN_LOCKED');
    cache_().removeAll(['pinlock_' + client, 'pinfail_' + client, 'pinfail_global', 'pinfail_' + testClient]);
    return 'escape สูตร และล็อกหลังกรอกผิด ' + CONFIG.PIN_MAX_ATTEMPTS + ' ครั้ง';
  });

  t('Extra: Reports', function () {
    var types = ['BALANCE', 'STOCK_IN', 'STOCK_OUT', 'TRANSACTIONS', 'LOW_STOCK', 'COMPANY'], out = [];
    types.forEach(function (ty) {
      var r = call('getReport', { type: ty, company: 'ALL' });
      assert(r.ok, ty + ': ' + (r.error && r.error.message));
      assert(r.data.columns.indexOf('Company') >= 0, ty + ' ไม่มีคอลัมน์ Company');
      out.push(ty + '=' + r.data.rows.length);
    });
    var bsi = call('getReport', { type: 'BALANCE', company: 'BSI' }).data;
    assert(bsi.rows.every(function (r) { return r[0] === 'BSI'; }), 'รายงาน BSI มีบริษัทอื่นปน');
    return out.join(', ');
  });

  call('logout', { token: token });
  var passed = results.filter(function (r) { return r.pass; }).length;
  var report = results.map(function (r) { return (r.pass ? '✅ ' : '❌ ') + r.name + ' — ' + r.detail; }).join('\n');
  report += '\n\nผลรวม: ผ่าน ' + passed + '/' + results.length;
  return { passed: passed, total: results.length, results: results, report: report };
}
