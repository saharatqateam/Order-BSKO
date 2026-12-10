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
  var today = fmtDate_(new Date(), 'yyyy-MM-dd');
  var LOT = 'TEST-' + new Date().getTime();
  var lotIn = function (o, lot) {
    o.lot = lot || LOT; o.crop = 'แตงกวา'; o.variety = 'พันธุ์ทดสอบ'; o.receivedDate = today;
    return o;
  };
  var lotBal = function (c, code, lot) {
    var L = call('getProduct', { company: c, code: code }).data.lots.filter(function (x) { return lotKey_(x.lot) === lotKey_(lot); })[0];
    return L ? L.balance : 0;
  };

  t('Test 2: Stock In +100 (ระบุ ชนิด / สายพันธุ์ / Lot / วันที่รับเข้า)', function () {
    var r = call('stockIn', lotIn({ token: token, company: target.company, code: target.code, qty: 100, ref: 'PO-TEST', operator: 'Tester', remark: 'test', requestId: rid() }));
    assert(r.ok, r.error && r.error.message);
    var now = bal(target.company, target.code);
    assert(Math.abs(now - round4_(before + 100)) < 1e-9, 'ยอดคาด ' + round4_(before + 100) + ' ได้ ' + now);
    assert(r.data.txn.lot === LOT && r.data.txn.receivedDate === today && r.data.txn.variety === 'พันธุ์ทดสอบ', 'ข้อมูล Lot ไม่ถูกบันทึก');
    assert(lotBal(target.company, target.code, LOT) === 100, 'ยอด Lot ไม่ถูกต้อง');
    return target.company + '/' + target.code + ': ' + before + ' → ' + now + ' · Lot ' + LOT + ' = 100';
  });

  t('Test 3: Stock Out −20 จาก Lot', function () {
    var b = bal(target.company, target.code);
    var r = call('stockOut', { token: token, company: target.company, code: target.code, qty: 20, operator: 'Tester', purpose: 'ทดสอบ', lot: LOT, requestId: rid() });
    assert(r.ok, r.error && r.error.message);
    var now = bal(target.company, target.code);
    assert(Math.abs(now - round4_(b - 20)) < 1e-9, 'ยอดคาด ' + round4_(b - 20) + ' ได้ ' + now);
    assert(r.data.txn.before === b && r.data.txn.after === now, 'Balance Before/After ไม่ถูกต้อง');
    assert(r.data.txn.lot === LOT && r.data.txn.variety === 'พันธุ์ทดสอบ' && r.data.lotAfter === 80, 'ข้อมูล Lot ของรายการตัดออกไม่ถูกต้อง');
    return b + ' → ' + now + ' · Lot คงเหลือ 80';
  });

  t('Test 6: Insufficient Stock ถูกปฏิเสธ', function () {
    var b = bal(target.company, target.code);
    var r = call('stockOut', { token: token, company: target.company, code: target.code, qty: round4_(b + 1), operator: 'Tester', purpose: 'ทดสอบเกิน', lot: LOT, requestId: rid() });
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
    var a1 = call('stockIn', lotIn({ token: token, company: target.company, code: target.code, qty: 10, operator: 'A', requestId: id }));
    var a2 = call('stockIn', lotIn({ token: token, company: target.company, code: target.code, qty: 10, operator: 'A', requestId: id }));
    assert(a1.ok && a2.ok && a2.data.duplicate === true, 'ไม่ตรวจจับการส่งซ้ำ');
    assert(bal(target.company, target.code) === round4_(b + 10), 'ส่งซ้ำทำให้ยอดเพิ่มสองครั้ง');
    var cur = round4_(b + 10), lb = lotBal(target.company, target.code, LOT), part = round4_(lb * 0.6);
    var u1 = call('stockOut', { token: token, company: target.company, code: target.code, qty: part, operator: 'User 1', purpose: 'C', lot: LOT, requestId: rid() });
    var u2 = call('stockOut', { token: token, company: target.company, code: target.code, qty: part, operator: 'User 2', purpose: 'C', lot: LOT, requestId: rid() });
    assert(u1.ok, 'ผู้ใช้คนแรกควรสำเร็จ');
    assert(!u2.ok && (u2.error.code === 'INSUFFICIENT_LOT' || u2.error.code === 'INSUFFICIENT_STOCK'), 'ผู้ใช้คนที่ 2 ควรถูกปฏิเสธ');
    var end = bal(target.company, target.code);
    assert(end === round4_(cur - part), 'ยอดผิดพลาด ' + end);
    assert(lotBal(target.company, target.code, LOT) === round4_(lb - part), 'ยอด Lot ผิดพลาด');
    return 'ส่งซ้ำบันทึกครั้งเดียว, ผู้ใช้ 2 คนเบิก Lot เดียวกันพร้อมกัน → คนที่ 2 ถูกปฏิเสธ, Lot คงเหลือ ' + round4_(lb - part);
  });

  t('Extra: ออเดอร์หลายรายการ (รับเข้า / ตัดออก ทั้งออเดอร์)', function () {
    var p2 = products.filter(function (x) { return x.company === target.company && x.code !== target.code; })[0];
    assert(p2, 'ไม่มีสินค้าที่ 2 ในบริษัทเดียวกัน');
    var OL = 'ORD-' + new Date().getTime();
    var line = function (code, qty, lot) { return { code: code, qty: qty, lot: lot || OL, crop: 'แตงกวา', variety: 'พันธุ์ทดสอบ' }; };
    var b1 = bal(target.company, target.code), b2 = bal(p2.company, p2.code);
    var id = rid();
    var inp = { token: token, type: 'IN', company: target.company, ref: 'SO-TEST', operator: 'Tester', receivedDate: today, requestId: id,
      items: [line(target.code, 5), line(p2.code, 7), line(target.code, 3)] };
    var r = call('stockOrder', inp);
    assert(r.ok, r.error && r.error.message);
    assert(r.data.count === 3 && r.data.txns.length === 3, 'ควรได้ 3 ธุรกรรม');
    assert(r.data.txns[2].before === round4_(b1 + 5) && r.data.txns[2].after === round4_(b1 + 8), 'ยอดสะสมในออเดอร์ไม่ถูกต้อง');
    var again = call('stockOrder', inp);
    assert(again.ok && again.data.duplicate === true && again.data.txns.length === 3, 'ส่งออเดอร์ซ้ำไม่ถูกตรวจจับ');
    assert(bal(target.company, target.code) === round4_(b1 + 8) && bal(p2.company, p2.code) === round4_(b2 + 7), 'ยอดหลังรับเข้าทั้งออเดอร์ไม่ถูกต้อง');
    // ตัดออก: Lot เดียวกัน 2 บรรทัดรวมเกินยอด → ปฏิเสธทั้งออเดอร์ ไม่มีบรรทัดใดถูกบันทึก
    var cnt = call('getTransactions', { limit: 1 }).data.total;
    var bad = call('stockOrder', { token: token, type: 'OUT', company: target.company, purpose: 'ขาย', operator: 'Tester', requestId: rid(),
      items: [{ code: p2.code, qty: 1, lot: OL }, { code: target.code, qty: 6, lot: OL }, { code: target.code, qty: 6, lot: OL }] });
    expectErr(bad, 'INSUFFICIENT_LOT');
    assert(bad.error.details.line === 3, 'ควรแจ้งบรรทัดที่ 3');
    assert(call('getTransactions', { limit: 1 }).data.total === cnt, 'ออเดอร์ที่ถูกปฏิเสธต้องไม่บันทึกบรรทัดใดเลย');
    var ok = call('stockOrder', { token: token, type: 'OUT', company: target.company, purpose: 'ขาย', ref: 'SO-TEST', operator: 'Tester', requestId: rid(),
      items: [{ code: target.code, qty: 6, lot: OL }, { code: p2.code, qty: 7, lot: OL }, { code: target.code, qty: 2, lot: OL }] });
    assert(ok.ok, ok.error && ok.error.message);
    assert(lotBal(target.company, target.code, OL) === 0 && lotBal(p2.company, p2.code, OL) === 0, 'ยอด Lot หลังตัดทั้งออเดอร์ไม่ถูกต้อง');
    assert(ok.data.txns[0].remark.indexOf('ขาย') === 0 && ok.data.txns[0].ref === 'SO-TEST', 'วัตถุประสงค์/เลขออเดอร์ไม่ถูกบันทึก');
    expectErr(call('stockOrder', { token: 'a'.repeat(64), type: 'OUT', company: target.company, purpose: 'x', operator: 'x', requestId: rid(), items: [{ code: target.code, qty: 1 }] }), 'AUTH_REQUIRED');
    expectErr(call('stockOrder', { token: token, type: 'OUT', company: target.company, purpose: 'x', operator: 'x', requestId: rid(), items: [] }), 'BAD_REQUEST');
    return 'รับเข้า 3 บรรทัด/2 สินค้า, ส่งซ้ำไม่บันทึกซ้ำ, ออเดอร์ตัดเกินถูกปฏิเสธทั้งออเดอร์, ตัดทั้งออเดอร์สำเร็จ';
  });

  t('Extra: ไฟล์แนบของออเดอร์ (รูป / เอกสาร)', function () {
    var png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    var thumb = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
    expectErr(call('uploadAttachment', { type: 'IN', name: 'x.png', data: png }), 'AUTH_REQUIRED');
    expectErr(call('uploadAttachment', { token: token, type: 'IN', name: 'x.exe', data: 'data:application/x-msdownload;base64,TVqQ' }), 'BAD_FILE');
    var u1 = call('uploadAttachment', { token: token, type: 'IN', name: 'ใบส่งของ.png', data: png, operator: 'Tester' });
    var u2 = call('uploadAttachment', { token: token, type: 'IN', name: '=HYPERLINK.pdf', data: 'data:application/pdf;base64,JVBERi0xLjQK', operator: 'Tester' });
    assert(u1.ok && u2.ok, (u1.error || u2.error || {}).message);
    assert(u2.data.name.charAt(0) !== '=', 'ชื่อไฟล์ต้องกันสูตร');
    expectErr(call('stockOrder', { token: token, type: 'IN', company: target.company, operator: 'T', receivedDate: today, requestId: rid(),
      items: [lotIn({ code: target.code, qty: 1 })], attachments: [{ id: 'forged-file-id-123' }] }), 'BAD_FILE');
    var r = call('stockOrder', { token: token, type: 'IN', company: target.company, operator: 'Tester', receivedDate: today, ref: 'PO-ATT', requestId: rid(),
      items: [lotIn({ code: target.code, qty: 1 })], attachments: [{ id: u1.data.id, thumb: thumb }, { id: u2.data.id, thumb: thumb }] });
    assert(r.ok, r.error && r.error.message);
    assert(r.data.attachments.length === 2 && r.data.attachments[0].thumb === thumb && r.data.attachments[1].thumb === '', 'ข้อมูลไฟล์แนบไม่ถูกต้อง');
    var tid = r.data.txns[0].id;
    var d = call('getTransaction', { id: tid }).data;
    assert(d.attachments.length === 2, 'รายละเอียดธุรกรรมต้องแสดงไฟล์แนบ');
    var list = call('getTransactions', { q: 'PO-ATT' }).data.rows;
    assert(list[0].att === 2, 'รายการประวัติต้องบอกจำนวนไฟล์แนบ');
    expectErr(call('getAttachment', { id: u1.data.id }), 'AUTH_REQUIRED');
    var g = call('getAttachment', { token: token, id: u1.data.id });
    assert(g.ok && g.data.data === png, 'เปิดไฟล์แนบไม่ได้/ข้อมูลไม่ตรง');
    expectErr(call('getAttachment', { token: token, id: 'not-linked-file-id' }), 'NOT_FOUND');
    return 'อัปโหลดต้องใช้ PIN, กันไฟล์อันตราย/ชื่อสูตร, ปลอมรหัสไฟล์ถูกปฏิเสธ, ผูกไฟล์กับออเดอร์ และเปิดไฟล์ได้เมื่อยืนยัน PIN';
  });

  t('Extra: วัตถุประสงค์การตัด (รหัสเอกสาร) + ลูกค้า / ผู้จำหน่าย', function () {
    var DL = 'DOC-' + new Date().getTime();
    var r0 = call('stockOrder', { token: token, type: 'IN', company: target.company, operator: 'Tester', receivedDate: today, requestId: rid(),
      docType: 'RI', docNo: '6812-001', partner: { code: 'ACSEN', name: 'ACSEN Agriscience' }, items: [lotIn({ code: target.code, qty: 10 }, DL)] });
    assert(r0.ok, r0.error && r0.error.message);
    var t0 = r0.data.txns[0];
    assert(t0.ref === 'RI6812-001' && t0.docType === 'RI' && t0.docNo === 'RI6812-001' && t0.partnerCode === 'ACSEN', 'รหัสเอกสาร/ผู้จำหน่ายรับเข้าไม่ถูกบันทึก: ' + t0.ref);
    var out = function (o) {
      var x = { token: token, type: 'OUT', company: target.company, operator: 'Tester', requestId: rid(), items: [{ code: target.code, qty: 2, lot: DL }] };
      Object.keys(o).forEach(function (k) { x[k] = o[k]; });
      return call('stockOrder', x);
    };
    expectErr(out({}), 'BAD_REQUEST');                                   // ไม่ระบุวัตถุประสงค์
    expectErr(out({ docType: 'QQ', docNo: '1' }), 'BAD_REQUEST');        // ไม่มีในรายการ
    expectErr(out({ docType: 'IV', docNo: '' }), 'BAD_REQUEST');         // ไม่มีเลขที่
    expectErr(out({ docType: 'IV', docNo: '=1+1' }), 'BAD_REQUEST');     // อักขระไม่อนุญาต
    expectErr(call('stockOrder', { token: token, type: 'IN', company: target.company, operator: 'T', receivedDate: today, requestId: rid(),
      docType: 'IV', docNo: '1', items: [lotIn({ code: target.code, qty: 1 }, DL)] }), 'BAD_REQUEST');   // IV ใช้กับรับเข้าไม่ได้
    expectErr(out({ docType: 'IV', docNo: '6812004', salesPerson: 'คนนอกรายชื่อ' }), 'BAD_REQUEST');   // พนักงานขายต้องอยู่ในรายชื่อ
    var sales0 = CONFIG.SALES_PEOPLE[2];
    var r1 = out({ docType: 'IV', docNo: 'iv 6812005', partner: { code: 'ALAM', name: 'ALAM AL Engaz FZ-LLC' }, salesPerson: sales0 });
    assert(r1.ok, r1.error && r1.error.message);
    var t1 = r1.data.txns[0];
    assert(txnById_(t1.id).salesPerson === sales0, 'ไม่ได้บันทึกพนักงานขาย');
    var bs = call('getReport', { type: 'BY_SALES', company: target.company, from: today, to: today, sales: sales0 }).data;
    assert(bs.rows.length && bs.rows.every(function (x) { return x[0] === sales0; }) && bs.rows.some(function (x) { return x[1] === 'รวม ' + sales0; }), 'รายงานแยกตามพนักงานขายไม่ถูกต้อง');
    var so1 = call('getReport', { type: 'STOCK_OUT', company: target.company, from: today, to: today, sales: sales0 }).data;
    var spCol = so1.columns.indexOf('Sales Person');
    assert(spCol > 0 && so1.rows.length && so1.rows.every(function (x) { return x[spCol] === sales0; }), 'กรอง Stock Out ตามพนักงานขายไม่ถูกต้อง');
    assert(t1.ref === 'IV6812005' && t1.docType === 'IV' && t1.docNo === 'IV6812005' && t1.partnerName === 'ALAM AL Engaz FZ-LLC', 'รหัสการตัดไม่ถูกต้อง: ' + t1.ref);
    var r2 = out({ docType: 'ZZ', docNo: '0001' });
    assert(r2.ok && r2.data.txns[0].ref === 'ZZ0001', 'ตัด reject ไม่สำเร็จ');
    var list = call('getTransactions', { docType: 'IV', q: 'ALAM' }).data.rows;
    assert(list.length >= 1 && list[0].id === t1.id, 'กรองประวัติตามประเภทเอกสาร/ลูกค้าไม่ได้');
    var rep = call('getReport', { type: 'BY_DOC', company: target.company, from: today, to: today }).data;
    var row = rep.rows.filter(function (x) { return x[4] === 'IV6812005' && x[2] === 'Stock Out'; })[0];
    assert(row && row[3] === 'IV' && row[5] === 'ขายเงินเชื่อ' && row[9] === 1 && row[7] === 'ALAM AL Engaz FZ-LLC', 'รายงานสรุปตามวัตถุประสงค์ต้องแยกเอกสาร IV6812005');
    assert(rep.rows.some(function (x) { return x[4] === 'รวม IV'; }), 'ไม่มีแถวรวมของ IV');
    var only = call('getReport', { type: 'BY_DOC', company: target.company, from: today, to: today, docType: 'IV' }).data;
    assert(only.rows.length && only.rows.every(function (x) { return x[3] === 'IV'; }), 'กรองวัตถุประสงค์ IV ไม่ถูกต้อง');
    var so = call('getReport', { type: 'STOCK_OUT', company: target.company, from: today, to: today, docType: 'IV' }).data;
    assert(so.rows.length && so.rows.every(function (x) { return String(x[14]).indexOf('IV') === 0; }), 'กรอง Stock Out ตามวัตถุประสงค์ไม่ถูกต้อง');
    expectErr(call('getReport', { type: 'BY_DOC', company: target.company, docType: 'XX' }), 'BAD_REQUEST');
    // ฐานข้อมูลลูกค้า / ผู้จำหน่าย: ต้องยืนยัน PIN
    expectErr(call('getPartners', {}), 'AUTH_REQUIRED');
    var pr = call('getPartners', { token: token });
    assert(pr.ok, pr.error && pr.error.message);
    assert(pr.data.customers.length > 0 && pr.data.suppliers.length > 0, 'อ่านรายชื่อลูกค้า/ผู้จำหน่ายไม่ได้');
    var c0 = pr.data.customers[0];
    assert(c0.code && c0.name && c0.address, 'ข้อมูลลูกค้าไม่ครบ: ' + JSON.stringify(c0));
    assert(!pr.data.customers.concat(pr.data.suppliers).some(function (x) { return /^รหัส/.test(x.code); }), 'หัวตารางซ้ำถูกอ่านเป็นคู่ค้า');
    // รูปแบบข้อมูลที่พบในชีตจริง (ทดสอบตัวอ่านโดยตรง ไม่ขึ้นกับข้อมูลในชีต)
    var pb = parsePartnerBlocks_([
      ['รหัส', 'คำนำหน้า+ชื่อ', '', '', ''],
      ['X1', 'Test Co., Ltd.,', 'ที่อยู่:', 'Road 1,', ''], ['', '', '', 'City', ''], ['', '', '', '', '10110'],
      ['', '', 'โทร. :', '#ERROR!', ''], ['', '', 'เลขที่ประจำตัวผู้เสียภาษี', '135500000002', ''], ['', '', '', 'a@b.co', ''],
      ['รหัส', 'คำนำหน้า+ชื่อ', '', '', ''],
      ['X2', 'Two', 'ที่อยู่', 'Bangkokเงื่อนไขการชำร 10200', ''], ['', '', 'เบอร์โทรศัพท์', '-9.63E+11', ''], ['', '', 'สาขา', 'สำนักงานใหญ่', ''],
      ['X3', 'Three', 'ที่อยู่', '', ''], ['', '', 'เบอร์โทรศัพท์', '-317882466', '']
    ]);
    assert(pb.length === 3, 'จำนวนคู่ค้าไม่ถูกต้อง: ' + pb.length);
    assert(pb[0].name === 'Test Co., Ltd.' && pb[0].address === 'Road 1, City 10110' && pb[0].phone === '' && pb[0].taxId === '0135500000002' && pb[0].note === 'a@b.co',
      'อ่านบล็อกแรกไม่ถูกต้อง: ' + JSON.stringify(pb[0]));
    assert(pb[1].address === 'Bangkok 10200' && pb[1].phone === '' && pb[1].branch === 'สำนักงานใหญ่', 'ทำความสะอาดที่อยู่/เบอร์ไม่ถูกต้อง: ' + JSON.stringify(pb[1]));
    assert(pb[2].phone === '317882466', 'เบอร์โทรติดลบไม่ถูกแก้: ' + pb[2].phone);
    return 'รับเข้า RI6812-001 จากผู้จำหน่าย, ตัด IV6812005 ให้ลูกค้า, ปฏิเสธเอกสารผิดประเภท/ไม่มีเลข, สรุปตามวัตถุประสงค์, ลูกค้า ' +
      pr.data.customers.length + ' / ผู้จำหน่าย ' + pr.data.suppliers.length + ' ราย';
  });

  t('Extra: แปลงสินค้า PD-PI (ปรับปรุงสต๊อก)', function () {
    var p2 = products.filter(function (x) { return x.company === target.company && x.code !== target.code; })[1];
    assert(p2, 'ไม่มีสินค้าปลายทาง');
    var CL = 'CV-' + new Date().getTime();
    var r0 = call('stockOrder', { token: token, type: 'IN', company: target.company, operator: 'T', receivedDate: today, requestId: rid(), docType: 'HP', docNo: '1',
      items: [{ code: target.code, qty: 5, lot: CL, crop: 'แตงร้าน', variety: 'กรีนภัทรา', lotInfo: { germination: 92, expiry: '2027-06-30' } }] });
    assert(r0.ok, r0.error && r0.error.message);
    var b1 = bal(target.company, target.code), b2 = bal(p2.company, p2.code);
    var conv = function (o) {
      var x = { token: token, company: target.company, docNo: '6812-01', date: today, operator: 'Tester', requestId: rid(),
        from: [{ code: target.code, lot: CL, qty: 2 }], to: [{ code: p2.code, qty: 20 }] };
      Object.keys(o).forEach(function (k) { x[k] = o[k]; });
      return call('stockConvert', x);
    };
    expectErr(conv({ from: [{ code: target.code, lot: CL, qty: 6 }] }), 'INSUFFICIENT_LOT');   // ตัดต้นทางเกิน Lot
    expectErr(conv({ to: [] }), 'BAD_REQUEST');
    expectErr(conv({ to: [{ code: target.code, qty: 1 }] }), 'BAD_REQUEST');                   // ปลายทางซ้ำต้นทาง
    assert(bal(target.company, target.code) === b1 && bal(p2.company, p2.code) === b2, 'คำสั่งที่ถูกปฏิเสธต้องไม่เปลี่ยนยอด');
    var id = rid();
    var r = conv({ requestId: id });
    assert(r.ok, r.error && r.error.message);
    var tx = r.data.txns;
    assert(tx.length === 2 && tx[0].type === 'OUT' && tx[0].ref === target.company + '6812-01' && tx[0].docType === 'PD' && tx[0].docNo === 'PD6812-01' && tx[1].type === 'IN' && tx[1].ref === target.company + '6812-01' && tx[1].docNo === 'PI6812-01', 'เลขที่เอกสาร (ตัวย่อบริษัท + เลข) / Doc Type PD-PI ไม่ถูกต้อง: ' + tx[0].ref + ' ' + tx[0].docNo);
    assert(tx[1].lot === CL && tx[1].crop === 'แตงร้าน' && tx[1].variety === 'กรีนภัทรา', 'Lot ปลายทางต้องรับช่วงจากต้นทาง');
    assert(bal(target.company, target.code) === round4_(b1 - 2) && bal(p2.company, p2.code) === round4_(b2 + 20), 'ยอดหลังแปลงไม่ถูกต้อง');
    var again = conv({ requestId: id });
    assert(again.ok && again.data.duplicate, 'ส่งคำสั่งแปลงซ้ำต้องไม่บันทึกซ้ำ');
    var r2 = conv({ docNo: target.company + '6812-02', from: [{ code: target.code, lot: CL, qty: 1 }], to: [{ code: p2.code, lot: CL + '-P', qty: 10 }] });
    assert(r2.ok, r2.error && r2.error.message);
    assert(r2.data.txns[0].ref === target.company + '6812-02' && r2.data.txns[1].docNo === 'PI6812-02' && r2.data.txns[1].lot === CL + '-P' && r2.data.txns[1].crop === 'แตงร้าน', 'Lot ปลายทางที่พิมพ์เองต้องใช้ได้ (ไม่จำเป็นต้องเหมือนต้นทาง)');
    var lots = call('getProduct', { company: p2.company, code: p2.code }).data.lots;
    var L = lots.filter(function (x) { return x.lot === CL; })[0];
    assert(L && L.balance === 20 && L.germination === 92 && L.expiry === '2027-06-30', 'ข้อมูลคุณภาพ Lot ต้องคัดลอกไปปลายทาง');
    var rep = call('getReport', { type: 'CONVERSION', company: target.company, from: today, to: today }).data;
    assert(rep.rows.filter(function (x) { return x[2] === 'PD6812-01' || x[2] === 'PI6812-01'; }).length === 2, 'รายงาน PD-PI ไม่ครบ');
    var dash = call('bootstrap', { force: true }).data.dashboard;
    var m = (dash.conversions[target.company] || [])[0];
    assert(m && m.month === today.substr(0, 7) && m.count >= 1, 'สรุปการแปลงรายเดือนไม่ถูกต้อง');
    return 'ตัด ' + target.code + ' 2 → รับเข้า ' + p2.code + ' 20 (Lot เดิม + ข้อมูลคุณภาพ), ปฏิเสธตัดเกิน/ปลายทางซ้ำ, ส่งซ้ำไม่บันทึกซ้ำ, เดือนนี้แปลง ' + m.count + ' ครั้ง';
  });

  t('Extra: Lot tracking (Seed / Bio)', function () {
    var base = { token: token, company: target.company, code: target.code, qty: 1, operator: 'T' };
    var copy = function (o) { var x = {}; Object.keys(base).forEach(function (k) { x[k] = base[k]; }); Object.keys(o).forEach(function (k) { x[k] = o[k]; }); x.requestId = rid(); return x; };
    if (CONFIG.LOT_REQUIRED_CATEGORIES.indexOf(target.category) >= 0) {
      expectErr(call('stockIn', copy({ receivedDate: today, crop: 'แตงกวา', variety: 'X' })), 'LOT_REQUIRED');
      expectErr(call('stockIn', copy({ receivedDate: today, lot: 'L1', crop: 'แตงกวา' })), 'LOT_REQUIRED');
    }
    expectErr(call('stockIn', copy({ lot: LOT, crop: 'แตงกวา', variety: 'พันธุ์ทดสอบ' })), 'BAD_REQUEST');                 // ไม่มีวันที่รับเข้า
    expectErr(call('stockIn', copy({ lot: LOT, crop: 'แตงกวา', variety: 'พันธุ์ทดสอบ', receivedDate: '2999-01-01' })), 'BAD_REQUEST');
    expectErr(call('stockIn', copy({ lot: LOT, crop: 'แตงกวา', variety: 'พันธุ์อื่น', receivedDate: today })), 'LOT_MISMATCH');
    expectErr(call('stockOut', copy({ purpose: 'T', lot: 'NO-SUCH-LOT' })), 'INSUFFICIENT_LOT');
    var lots = call('getProduct', { company: target.company, code: target.code }).data.lots;
    assert(lots.some(function (L) { return L.lot === LOT && L.crop === 'แตงกวา'; }), 'ไม่พบ Lot ในรายละเอียดสินค้า');
    var sum = round4_(lots.reduce(function (s, L) { return s + L.balance; }, 0));
    assert(sum === bal(target.company, target.code), 'ผลรวมทุก Lot (' + sum + ') ไม่เท่ายอดคงเหลือ');
    var rep = call('getReport', { type: 'LOTS', company: target.company }).data;
    assert(rep.rows.some(function (r) { return r[6] === LOT; }), 'รายงาน Stock by Lot ไม่มี Lot ทดสอบ');
    return lots.length + ' Lot · ผลรวม Lot = ยอดคงเหลือ ' + sum + ' · บังคับชนิด/สายพันธุ์/Lot/วันที่';
  });

  t('Extra: Lot register (germination / purity / expiry)', function () {
    var L2 = LOT + '-Q';
    var info = { germination: 92.5, purity: 99, moisture: 7.2, expiry: '2027-06-30', supplier: 'ฟาร์มทดสอบ', location: 'A-01' };
    var r = call('stockIn', lotIn({ token: token, company: target.company, code: target.code, qty: 3, operator: 'T', requestId: rid(), lotInfo: info }, L2));
    assert(r.ok, r.error && r.error.message);
    expectErr(call('stockIn', lotIn({ token: token, company: target.company, code: target.code, qty: 1, operator: 'T', requestId: rid(), lotInfo: { germination: 150 } }, L2 + 'X')), 'BAD_REQUEST');
    var L = call('getProduct', { company: target.company, code: target.code }).data.lots.filter(function (x) { return x.lot === L2; })[0];
    assert(L && L.germination === 92.5 && L.purity === 99 && L.expiry === '2027-06-30' && L.supplier === 'ฟาร์มทดสอบ', 'ข้อมูล Lot ไม่ถูกบันทึก');
    // รับเพิ่มเข้า Lot เดิม ไม่ทับข้อมูลเดิม
    call('stockIn', lotIn({ token: token, company: target.company, code: target.code, qty: 1, operator: 'T', requestId: rid(), lotInfo: { germination: 50 } }, L2));
    L = call('getProduct', { company: target.company, code: target.code }).data.lots.filter(function (x) { return x.lot === L2; })[0];
    assert(L.germination === 92.5, 'การรับเข้าซ้ำไม่ควรทับค่าความงอกเดิม');
    // แก้ไขผลตรวจภายหลัง (ไม่กระทบยอด)
    var b = bal(target.company, target.code);
    expectErr(call('updateLot', { company: target.company, code: target.code, lot: L2, info: { germination: 88 } }), 'AUTH_REQUIRED');
    var u = call('updateLot', { token: token, company: target.company, code: target.code, lot: L2, info: { germination: 88, note: 'ตรวจซ้ำ' } });
    assert(u.ok && u.data.lot.germination === 88 && u.data.lot.note === 'ตรวจซ้ำ', 'แก้ไขข้อมูล Lot ไม่สำเร็จ');
    assert(bal(target.company, target.code) === b, 'แก้ไขข้อมูล Lot ไม่ควรเปลี่ยนยอด');
    expectErr(call('updateLot', { token: token, company: target.company, code: target.code, lot: 'NO-SUCH', info: {} }), 'NOT_FOUND');
    var rep = call('getReport', { type: 'LOTS', company: target.company }).data;
    var row = rep.rows.filter(function (x) { return x[6] === L2; })[0];
    assert(row && row[11] === 88 && row[10] === '2027-06-30', 'รายงาน Stock by Lot ไม่มีข้อมูลคุณภาพ Lot');
    return 'บันทึกความงอก/ความบริสุทธิ์/ความชื้น/วันหมดอายุ · รับซ้ำไม่ทับ · แก้ผลตรวจได้โดยยอดไม่เปลี่ยน';
  });

  t('Extra: Add new product (manual code, opening 0)', function () {
    var code = 'NEW' + String(new Date().getTime()).slice(-7);
    var np = { company: 'BSI', code: code, name: 'เมล็ดพันธุ์ทดสอบใหม่', category: 'SEED', unit: 'Kg.' };
    var cp = function (o) { var x = { token: token }; Object.keys(np).forEach(function (k) { x[k] = np[k]; }); Object.keys(o || {}).forEach(function (k) { x[k] = o[k]; }); return x; };
    expectErr(call('createProduct', np), 'AUTH_REQUIRED');
    expectErr(call('createProduct', cp({ code: 'มี เว้นวรรค' })), 'BAD_REQUEST');
    expectErr(call('createProduct', cp({ category: 'NOPE' })), 'BAD_REQUEST');
    expectErr(call('createProduct', cp({ code: target.code, company: target.company })), 'DUPLICATE_CODE');
    var r = call('createProduct', cp());
    assert(r.ok, r.error && r.error.message);
    assert(r.data.product.code === code && r.data.product.balance === 0, 'สินค้าใหม่ไม่ถูกต้อง');
    expectErr(call('createProduct', cp({ code: code.toLowerCase() })), 'DUPLICATE_CODE');
    assert(bal('BSI', code) === 0, 'ยอดตั้งต้นต้องเป็น 0');
    var si = call('stockIn', lotIn({ token: token, company: 'BSI', code: code, qty: 12, operator: 'T', requestId: rid() }, LOT + '-N'));
    assert(si.ok && bal('BSI', code) === 12, 'รับเข้าสินค้าใหม่ไม่สำเร็จ');
    var other = call('createProduct', cp({ company: 'KSI' }));
    assert(other.ok, 'รหัสเดียวกันต่างบริษัทควรสร้างได้');
    return 'สร้าง ' + code + ' (ยอด 0) · กันรหัสซ้ำ/รูปแบบผิด · รับเข้าได้ทันที · รหัสเดียวกันใช้ได้ต่างบริษัท';
  });

  t('Extra: Delete product (PIN ทุกครั้ง · soft delete · ประวัติคงอยู่)', function () {
    var code = 'DEL' + String(new Date().getTime()).slice(-7), dc = 'del-test-' + new Date().getTime();
    var mk = call('createProduct', { token: token, company: 'BSI', code: code, name: 'สินค้าทดสอบลบ', category: 'SEED', unit: 'Kg.' });
    assert(mk.ok, mk.error && mk.error.message);
    var si = call('stockIn', lotIn({ token: token, company: 'BSI', code: code, qty: 3, operator: 'T', requestId: rid() }, LOT + '-D'));
    assert(si.ok, si.error && si.error.message);
    var base = { clientId: dc, company: 'BSI', code: code, reason: 'ทดสอบ', operator: 'Tester' };
    var dp = function (o) { var x = {}; Object.keys(base).forEach(function (k) { x[k] = base[k]; }); Object.keys(o || {}).forEach(function (k) { x[k] = o[k]; }); return call('deleteProduct', x); };
    expectErr(dp({ token: token }), 'PIN_INVALID');                 // มี session แล้วก็ยังต้องกรอก PIN
    expectErr(dp({ pin: '0000' }), 'PIN_INVALID');
    expectErr(dp({ pin: staffPin, reason: '' }), 'BAD_REQUEST');
    expectErr(dp({ pin: staffPin, code: 'NOPE-' + code }), 'NOT_FOUND');
    var r = dp({ pin: staffPin });
    assert(r.ok && r.data.deleted && r.data.balance === 3, r.error ? r.error.message : 'ลบไม่สำเร็จ');
    assert(dp({ pin: staffPin }).data.already, 'ลบซ้ำควรคืน already');
    assert(!call('bootstrap', { force: true }).data.products.some(function (p) { return p.company === 'BSI' && p.code === code; }), 'สินค้าที่ลบยังแสดงอยู่');
    assert(loadTransactions_().some(function (t) { return t.company === 'BSI' && t.code === code; }), 'ประวัติรายการเดิมหาย');
    expectErr(call('stockIn', lotIn({ token: token, company: 'BSI', code: code, qty: 1, operator: 'T', requestId: rid() }, LOT + '-D')), 'NOT_FOUND');
    expectErr(call('createProduct', { token: token, company: 'BSI', code: code, name: 'ซ้ำ', category: 'SEED', unit: 'Kg.' }), 'DUPLICATE_CODE');
    var audit = readRows_(CONFIG.SHEETS.AUDIT).filter(function (a) { return a[1] === 'PRODUCT_DELETED' && String(a[4]).indexOf(code) >= 0; });
    assert(audit.length === 1 && String(audit[0][4]).indexOf('Tester') >= 0, 'Audit Log ไม่ครบ');
    assert(String(audit[0][4]).split(code).join('').indexOf(staffPin) < 0, 'ห้ามบันทึก PIN ใน Audit Log');
    return 'PIN ผิด/ไม่มี PIN ถูกปฏิเสธ · ลบแล้วหายจากสต๊อก · ประวัติยังอยู่ · ทำรายการ/สร้างรหัสเดิมไม่ได้ · Audit ไม่มี PIN';
  });

  t('Extra: Reversal (append-only correction)', function () {
    var b = bal(target.company, target.code);
    var r = call('stockIn', lotIn({ token: token, company: target.company, code: target.code, qty: 5, operator: 'T', requestId: rid() }, LOT + '-R'));
    var rv = call('reverseTransaction', { token: token, txnId: r.data.txn.id, reason: 'คีย์ผิด', operator: 'T', requestId: rid() });
    assert(rv.ok, rv.error && rv.error.message);
    assert(rv.data.txn.relatedId === r.data.txn.id && rv.data.txn.type === 'OUT', 'รายการย้อนกลับไม่เชื่อมโยง');
    assert(bal(target.company, target.code) === b, 'ยอดไม่กลับเท่าเดิม');
    assert(rv.data.txn.lot === LOT + '-R' && lotBal(target.company, target.code, LOT + '-R') === 0, 'รายการย้อนกลับไม่ตัดจาก Lot เดิม');
    expectErr(call('reverseTransaction', { token: token, txnId: r.data.txn.id, reason: 'x', operator: 'T', requestId: rid() }), 'ALREADY_REVERSED');
    return r.data.txn.id + ' ← ' + rv.data.txn.id;
  });

  t('Extra: Security — formula injection & PIN lockout', function () {
    var r = call('stockIn', lotIn({ token: token, company: target.company, code: target.code, qty: 1, operator: '=HYPERLINK("x")', remark: '+cmd', requestId: rid() }));
    assert(r.ok && r.data.txn.operator.charAt(0) === "'" && r.data.txn.remark.charAt(0) === "'", 'ข้อความสูตรไม่ถูก escape');
    var client = testClient + '-lock', last;
    for (var i = 0; i < 6; i++) last = call('verifyPin', { pin: '9999', clientId: client });
    expectErr(last, 'PIN_LOCKED');
    expectErr(call('verifyPin', { pin: staffPin, clientId: client }), 'PIN_LOCKED');
    cache_().removeAll(['pinlock_' + client, 'pinfail_' + client, 'pinfail_global', 'pinfail_' + testClient]);
    return 'escape สูตร และล็อกหลังกรอกผิด ' + CONFIG.PIN_MAX_ATTEMPTS + ' ครั้ง';
  });

  t('Extra: ใบรับเข้าเมล็ดพันธุ์ (Seed Receiving)', function () {
    // ใช้ไฟล์ทดสอบแทนชีตใบรับเข้าจริง (ไม่กระทบเอกสารจริง)
    var keepSs = RCV_SS_;
    RCV_SS_ = ss_();
    try {
      var day = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd');
      var pre = 'RCV-' + day.slice(2, 4) + day.slice(5, 7) + '-';
      var it = function (o) { var x = { crop: 'แตงกวา', variety: 'ทดสอบ A', productCode: 'P-1', lotNumber: 'L1', package: '2', quantity: '1.5', unit: 'กิโลกรัม', netWeight: '1.5', remarks: '' }; Object.keys(o || {}).forEach(function (k) { x[k] = o[k]; }); return x; };
      var doc = function (o) { var x = { company: 'BSI', receivingType: 'Regular', receivingDate: day, supplier: 'Supplier T', referenceNo: 'PO-1', receivedBy: 'Tester', items: [it(), it({ quantity: '500', unit: 'กรัม', netWeight: '0.5', package: '1' })] }; Object.keys(o || {}).forEach(function (k) { x[k] = o[k]; }); return x; };
      expectErr(call('rcvList', {}), 'AUTH_REQUIRED');
      expectErr(call('rcvSave', { doc: doc() }), 'AUTH_REQUIRED');
      expectErr(call('rcvSave', { token: token, doc: doc({ company: 'XXX' }) }), 'BAD_REQUEST');
      expectErr(call('rcvSave', { token: token, doc: doc({ supplier: '' }) }), 'BAD_REQUEST');
      expectErr(call('rcvSave', { token: token, doc: doc({ items: [it({ variety: '' })] }) }), 'BAD_REQUEST');
      expectErr(call('rcvSave', { token: token, doc: doc({ items: [it({ quantity: '-1' })] }) }), 'BAD_REQUEST');
      var req = rid();
      var a = call('rcvSave', { token: token, requestId: req, doc: doc() });
      assert(a.ok && a.data.receivingNo.indexOf(pre) === 0 && a.data.created, a.error ? a.error.message : 'เลขที่ไม่ถูกต้อง');
      var dup = call('rcvSave', { token: token, requestId: req, doc: doc() });
      assert(dup.ok && dup.data.duplicate && dup.data.receivingNo === a.data.receivingNo, 'ส่งซ้ำสร้างเอกสารซ้ำ');
      var b = call('rcvSave', { token: token, requestId: rid(), doc: doc({ company: 'OBI', receivingType: 'Sample' }) });
      assert(b.ok && Number(b.data.receivingNo.slice(-4)) === Number(a.data.receivingNo.slice(-4)) + 1, 'เลขที่ถัดไปไม่ต่อเนื่อง');
      var g = call('rcvGet', { token: token, no: a.data.receivingNo }).data;
      assert(g.company === 'BSI' && g.companyName === 'บริษัท พัลซาร์ อินเตอร์เนชั่นแนล จำกัด' && g.items.length === 2 && g.totalPackages === 3 && g.totalNetWeight === 2, 'ข้อมูลเอกสารไม่ถูกต้อง');
      assert(g.items[1].quantity === 500 && g.items[1].unit === 'กรัม', 'หน่วยรายการไม่ถูกต้อง');
      // แก้ไขเอกสารเดิมต้องยืนยัน PIN: ไม่มีกุญแจ → PIN_REQUIRED · PIN ผิด → PIN_INVALID · กุญแจของเลขที่อื่นใช้ไม่ได้
      var upd = doc({ receivingNo: a.data.receivingNo, items: [it({ lotNumber: 'L9' })] });
      expectErr(call('rcvSave', { token: token, requestId: rid(), doc: upd }), 'PIN_REQUIRED');
      expectErr(call('rcvEditKey', { token: token, no: a.data.receivingNo, pin: '0000', clientId: testClient }), 'PIN_INVALID');
      expectErr(call('rcvEditKey', { no: a.data.receivingNo, pin: staffPin, clientId: testClient }), 'AUTH_REQUIRED');
      var kb = call('rcvEditKey', { token: token, no: b.data.receivingNo, pin: staffPin, clientId: testClient });
      assert(kb.ok && /^[a-f0-9]{64}$/.test(kb.data.editKey), kb.error ? kb.error.message : 'ไม่ได้กุญแจแก้ไข');
      expectErr(call('rcvSave', { token: token, requestId: rid(), editKey: kb.data.editKey, doc: upd }), 'PIN_REQUIRED');
      var ka = call('rcvEditKey', { token: token, no: a.data.receivingNo, pin: staffPin, clientId: testClient }).data.editKey;
      var u = call('rcvSave', { token: token, requestId: rid(), editKey: ka, doc: upd });
      assert(u.ok && !u.data.created && u.data.receivingNo === a.data.receivingNo, 'แก้ไขเอกสารไม่สำเร็จ');
      var g2 = call('rcvGet', { token: token, no: a.data.receivingNo }).data;
      assert(g2.items.length === 1 && g2.items[0].lotNumber === 'L9' && call('rcvGet', { token: token, no: b.data.receivingNo }).data.items.length === 2, 'แก้ไขแล้วรายการไม่ถูกแทนที่ / กระทบเอกสารอื่น');
      var list = call('rcvList', { token: token }).data.rows;
      assert(list.some(function (x) { return x.receivingNo === b.data.receivingNo && x.company === 'OBI' && x.receivingType === 'Sample'; }), 'ประวัติไม่แสดงเอกสาร');
      expectErr(call('rcvDelete', { token: token, no: b.data.receivingNo }), 'PIN_REQUIRED');
      expectErr(call('rcvDelete', { token: token, no: b.data.receivingNo, pin: '0000', clientId: testClient }), 'PIN_INVALID');
      cache_().removeAll(['pinfail_' + testClient, 'pinfail_global']);
      assert(call('rcvDelete', { token: token, no: b.data.receivingNo, pin: staffPin, clientId: testClient }).ok, 'ลบไม่สำเร็จ');
      expectErr(call('rcvGet', { token: token, no: b.data.receivingNo }), 'NOT_FOUND');
      assert(call('rcvGet', { token: token, no: a.data.receivingNo }).data.items.length === 1, 'ลบแล้วกระทบเอกสารอื่น');
      var audit = readRows_(CONFIG.SHEETS.AUDIT).filter(function (x) { return String(x[1]).indexOf('RCV_') === 0; });
      assert(audit.length >= 4 && audit.every(function (x) { return String(x[4]).indexOf(staffPin) < 0; }), 'Audit Log ไม่ครบ / มี PIN');
      var ini = call('rcvInit', { token: token }).data;
      assert(ini.varietyMap['ทดสอบ a'] && ini.varietyMap['ทดสอบ a'].crop === 'แตงกวา' && ini.suppliers.indexOf('Supplier T') >= 0, 'rcvInit ไม่มีรายการแนะนำ');
      return a.data.receivingNo + ' สร้าง/ส่งซ้ำ/แก้ไข/ลบ · ต้องมี PIN · แก้ไข/ลบต้องกรอก PIN ซ้ำ · ตรวจข้อมูล · Audit';
    } finally {
      RCV_SS_ = keepSs;
    }
  });

  t('Extra: Reports', function () {
    var types = ['BALANCE', 'STOCK_IN', 'STOCK_OUT', 'TRANSACTIONS', 'LOW_STOCK', 'COMPANY', 'LOTS'], out = [];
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
