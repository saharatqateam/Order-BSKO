/**
 * LocalBackend — runs the real Apps Script backend (backend/*.gs) in the browser on top of gas-shim.js.
 * Used by tests/run-tests.html and by the frontend when API_URL is set to "local".
 * Requires: gas-shim.js and all backend/*.gs files loaded before this script.
 */
(function (global) {
  'use strict';

  function parseCsv(text) {
    var rows = [], row = [], cur = '', q = false;
    text = text.replace(/^﻿/, '');
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cur); rows.push(row); row = []; cur = '';
      } else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return c !== ''; }); });
  }

  var ready = null;

  function init(csvUrl) {
    if (ready) return ready;
    ready = fetch(csvUrl, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('โหลด Master1 fixture ไม่ได้ (' + r.status + ')');
      return r.text();
    }).then(function (text) {
      var rows = parseCsv(text);
      var book = SpreadsheetApp._createWithId(CONFIG.SPREADSHEET_ID, 'Local DB');
      var sh = book.insertSheet(CONFIG.SOURCE_SHEET);
      sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows);  // shim parses numbers like Sheets does
      setupDatabase();
      var imp = importFromMaster1();
      if (CONFIG.GERM_SPREADSHEET_ID) seedGerm();
      if (CONFIG.PARTNER_SPREADSHEET_ID) seedPartners();
      if (CONFIG.RECEIVING_SPREADSHEET_ID) seedReceiving();
      return { rows: rows.length - 1, import: imp, masterData: sh.getDataRange().getValues() };
    });
    return ready;
  }

  /** ลูกค้า / ผู้จำหน่ายตัวอย่าง (ข้อมูลสมมติ) — จำลองลักษณะชีตจริง: ที่อยู่หลายบรรทัด, รหัสไปรษณีย์อยู่คอลัมน์ E,
   *  หัวตารางซ้ำกลางชีต, เลขผู้เสียภาษี 0 นำหน้าหาย, เบอร์โทรที่กลายเป็นสูตร/ตัวเลข, ข้อความเงื่อนไขการชำระเงินติดในที่อยู่ */
  function seedPartners() {
    var b = SpreadsheetApp._createWithId(CONFIG.PARTNER_SPREADSHEET_ID, 'Partners (local sample)');
    var cus = [
      ['รหัส', 'คำนำหน้า+ชื่อลูกค้า', '', '', ''],
      ['C-ALPHA', 'Alpha Seeds Co., Ltd.,', 'ที่อยู่:', '12 Sample Road,', ''],
      ['', '', '', 'Bangkok', ''],
      ['', '', '', '', '10110'],
      ['', '', 'โทร. :', '02-000-0001', ''],
      ['', '', 'TAX ID:', '0105500000001', ''],
      ['', '', '', '', ''],
      ['C-BETA', 'Beta Agro Trading', 'ที่อยู่:', '99 Test Street, Chiang Mai', ''],
      ['', '', 'โทร. :', '#ERROR!', ''],
      ['C-GAMMA', 'Gamma Farm Export Pte.', 'ที่อยู่:', 'Singapore 000001', ''],
      ['', '', 'โทร. :', '-9.63E+11', '']
    ];
    var sup = [
      ['รหัส', 'คำนำหน้า+ชื่อผู้จำหน่าย', '', '', ''],
      ['S-ONE', 'บริษัท ตัวอย่างหนึ่ง จำกัด', 'ที่อยู่', '1 หมู่ 1 ต.ทดสอบ อ.เมือง จ.ปทุมธานีเงื่อนไขการชำระเงิน 12000', ''],
      ['', '', 'เบอร์โทรศัพท์', '080-000-0000', ''],
      ['', '', 'เลขที่ประจำตัวผู้เสียภาษี', '135500000002', ''],
      ['', '', '', 'buyer@example.com', ''],
      ['', '', 'สาขา', 'สำนักงานใหญ่', ''],
      ['รหัส', 'คำนำหน้า+ชื่อผู้จำหน่าย', '', '', ''],
      ['S-TWO', 'Sample Seed Supplier Ltd.', 'ที่อยู่', 'Bangalore, India', ''],
      ['', '', 'เบอร์โทรศัพท์', '-317882466', ''],
      ['', '', 'สาขา', 'สำนักงานใหญ่', ''],
      ['', '', 'หมายเหตุ', 'Cr 15 วัน', '']
    ];
    [[CONFIG.PARTNER_SHEETS.CUSTOMER, cus], [CONFIG.PARTNER_SHEETS.SUPPLIER, sup]].forEach(function (x) {
      var sh = b.insertSheet(x[0]); sh.getRange(1, 1, x[1].length, 5).setValues(x[1]);
    });
  }

  /** ใบรับเข้าเมล็ดพันธุ์ตัวอย่าง (โหมด Local) — ข้อมูลสมมติ รูปแบบคอลัมน์เดียวกับชีตจริง */
  function seedReceiving() {
    var b = SpreadsheetApp._createWithId(CONFIG.RECEIVING_SPREADSHEET_ID, 'Seed Receiving (local sample)');
    var h = b.insertSheet('Receiving'), it = b.insertSheet('Receiving_Items');
    h.getRange(1, 1, 1, 12).setValues([['Receiving No.', 'Receiving Date', 'Supplier', 'Reference No.', 'Received By',
      'Total Items', 'Total Packages', 'Total Net Weight (kg)', 'Created At', 'Updated At', 'Company', 'Receiving Type']]);
    it.getRange(1, 1, 1, 11).setValues([['Receiving No.', 'No.', 'Crop', 'Variety', 'Product Code', 'Lot Number',
      'Package', 'Quantity', 'Net Weight (kg)', 'Remarks', 'Unit']]);
    h.getRange(2, 1, 2, 12).setNumberFormats([['@', '@', '@', '@', '@', '0', '0', '0', '@', '@', '@', '@'], ['@', '@', '@', '@', '@', '0', '0', '0', '@', '@', '@', '@']]).setValues([
      ['RCV-2612-0001', '2026-12-01', 'Sample Seed Supplier Co.', 'PO-0001', 'Tester', 2, 3, 12.5, '2026-12-01 09:00:00', '2026-12-01 09:00:00', 'บริษัท พัลซาร์ อินเตอร์เนชั่นแนล จำกัด', 'Regular'],
      ['RCV-2612-0002', '2026-12-02', 'Demo Agro Ltd.', '', 'Tester', 1, 1, 0.5, '2026-12-02 10:00:00', '2026-12-02 10:00:00', 'บริษัท ออร์บิ ไบโอไซเอนซ์ จำกัด', 'Sample']]);
    var fmt = ['@', '0', '@', '@', '@', '@', '0', '0', '0', '@', '@'];
    it.getRange(2, 1, 3, 11).setNumberFormats([fmt, fmt, fmt]).setValues([
      ['RCV-2612-0001', 1, 'แตงร้าน', 'กรีนภัทรา', '1101011020', 'GP2612-01', 2, 10, 10, '', 'กิโลกรัม'],
      ['RCV-2612-0001', 2, 'แตงกวา', 'พันธุ์ทดสอบ', '', 'CU2612-01', 1, 2500, 2.5, 'ถุงฟอยล์', 'กรัม'],
      ['RCV-2612-0002', 1, 'มะเขือเทศ', 'ตัวอย่าง A', '', 'TM-S01', 1, 500, 0.5, 'Sample', 'เมล็ด']]);
  }

  /** ข้อมูลตัวอย่าง Germination test (โหมด Local) — รูปเป็น id สมมติ */
  function seedGerm() {
    var b = SpreadsheetApp._createWithId(CONFIG.GERM_SPREADSHEET_ID, 'Germ (local sample)');
    var H = ['Crop', 'Lot No.', 'Germination', 'Abnormal Seedling', 'Fresh Seed', 'Hard Seed', 'Dead Seed', 'Date of Testing', 'Number of days', 'Note', 'Picture'];
    var pic = function (n) { var a = []; for (var i = 0; i < n; i++) a.push('https://drive.google.com/open?id=LOCALSAMPLE' + Math.random().toString(36).slice(2, 12)); return a.join(', '); };
    var data = {
      'ตุลาคม': [
        ['Hot Pepper #2', '', 100, '', '', '', '', '29/9/2026', 8, 'Paper', pic(1)],
        ['Cucumber OM14-60', '2069N', 94, 2, '', '', 4, '8/10/2026', 5, '', pic(2)],
        ['Marigold SP Orange', '1504H969-26-7', 78, 6, '', '', 16, '15/10/2026', 7, 'Re-test', pic(2)]
      ],
      'พฤศจิกายน': [
        ['Cucumber OM14-60', '2071N', 90, 5, '', '', 5, '12/11/2026', 5, '', pic(2)],
        ['Sweet corn 84', 'Raw Seeds', 97, 2, '', '', 1, '18/11/2026', 6, '', pic(3)],
        ['Coriander', '320-06013036-D FC', 65, '', '', '', 35, '24/11/2026', 14, 'Low vigor', pic(1)],
        ['Cucumber TH14-51/มณฑิรา (Pearl)', '8550N', 91, 1, '', '', 8, '26/11/26', 4, '', ''],
        ['Watermelon Black Beauty', 'WM-2611-03', 86.5, 3, 1, '', 9.5, '28/11/2026', 7, '', pic(1)]
      ]
    };
    Object.keys(data).forEach(function (name) {
      var sh = b.insertSheet(name), rows = [H].concat(data[name]);
      sh.getRange(1, 1, rows.length, H.length).setValues(rows);
    });
  }

  /** Same contract as the HTTP API: resolves to {ok, data} | {ok:false, error} after a JSON round-trip */
  function call(action, payload) {
    return ready.then(function () {
      return new Promise(function (resolve) {
        setTimeout(function () {
          var res = handleRequest_(action, JSON.parse(JSON.stringify(payload || {})));
          resolve(JSON.parse(JSON.stringify(res)));
        }, 120 + Math.random() * 180); // simulate network latency
      });
    });
  }

  global.LocalBackend = { init: init, call: call, parseCsv: parseCsv };
})(window);
