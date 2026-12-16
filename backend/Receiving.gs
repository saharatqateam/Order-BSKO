/**
 * ใบรับเข้าเมล็ดพันธุ์ (Seed Receiving Form) — ย้ายมาจากระบบ SEED-RECEIVING
 * ---------------------------------------------------------------------------
 * ใช้ชีตเดิม (CONFIG.RECEIVING_SPREADSHEET_ID) โครงสร้างคอลัมน์เดิมทุกอย่าง
 *   Receiving       : 1 แถวต่อ 1 เลขที่เอกสาร (RCV-YYMM-0001)
 *   Receiving_Items : รายการเมล็ดพันธุ์ หลายแถวต่อ 1 เลขที่
 * → เอกสารที่สร้างจากที่นี่ เปิดในระบบเดิมได้ และกลับกัน
 *
 * ความปลอดภัย: Browser ไม่เข้าถึงชีตโดยตรง · อ่านต้องยืนยัน PIN (มีชื่อผู้จำหน่าย / ผู้รับ)
 * บันทึก / แก้ไข / ลบ ต้องมีสิทธิ์ stock.in · บันทึกผู้ทำและเวลาลง Audit ทุกครั้ง · ส่งซ้ำ (requestId เดิม) ไม่สร้างเลขที่ซ้ำ
 */
var RCV_SHEET_HEADER_ = 'Receiving';
var RCV_SHEET_ITEMS_ = 'Receiving_Items';
var RCV_HEADER_COLS_ = ['Receiving No.', 'Receiving Date', 'Supplier', 'Reference No.', 'Received By',
  'Total Items', 'Total Packages', 'Total Net Weight (kg)', 'Created At', 'Updated At', 'Company', 'Receiving Type'];
var RCV_HEADER_FMT_ = ['@', '@', '@', '@', '@', '0', '#,##0', '#,##0.000', '@', '@', '@', '@'];
var RCV_ITEM_COLS_ = ['Receiving No.', 'No.', 'Crop', 'Variety', 'Product Code', 'Lot Number',
  'Package', 'Quantity', 'Net Weight (kg)', 'Remarks', 'Unit'];
var RCV_ITEM_FMT_ = ['@', '0', '@', '@', '@', '@', '#,##0', '#,##0.###', '#,##0.000', '@', '@'];
var RCV_PREFIX_ = 'RCV';
var RCV_MAX_ITEMS_ = 200;

var RCV_SS_ = null;
function rcvSs_() {
  if (!RCV_SS_) RCV_SS_ = SpreadsheetApp.openById(CONFIG.RECEIVING_SPREADSHEET_ID);
  return RCV_SS_;
}

/** เปิดแท็บ (สร้าง/ตั้งหัวคอลัมน์ให้ถ้ายังไม่มี — ไม่แตะข้อมูลเดิม) */
function rcvSheet_(name, cols) {
  var ss = rcvSs_();
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  var lc = sh.getLastColumn();
  var cur = lc > 0 ? sh.getRange(1, 1, 1, Math.max(lc, cols.length)).getValues()[0] : [];
  if (cols.some(function (c, i) { return String(cur[i] == null ? '' : cur[i]) !== c; })) {
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold').setBackground('#e6e6e6');
    sh.setFrozenRows(1);
  }
  return sh;
}

function rcvEnsureRows_(sh, neededLastRow) {
  var max = sh.getMaxRows();
  if (max < neededLastRow) sh.insertRowsAfter(max, neededLastRow - max);
}

function rcvStr_(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return Utilities.formatDate(v, CONFIG.TIMEZONE, 'yyyy-MM-dd');
  return String(v).trim();
}

function rcvNum_(v) {
  if (v === null || v === undefined || String(v).trim() === '') return '';
  var n = Number(String(v).replace(/,/g, ''));
  return isNaN(n) ? '' : n;
}

function rcvNow_() { return Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm:ss'); }

function rcvCompanyByName_(name) {
  for (var i = 0; i < CONFIG.RECEIVING_COMPANIES.length; i++) if (CONFIG.RECEIVING_COMPANIES[i].name === name) return CONFIG.RECEIVING_COMPANIES[i];
  return null;
}
function rcvCompanyByCode_(code) {
  code = str_(code).toUpperCase();
  for (var i = 0; i < CONFIG.RECEIVING_COMPANIES.length; i++) if (CONFIG.RECEIVING_COMPANIES[i].code === code) return CONFIG.RECEIVING_COMPANIES[i];
  return null;
}

/** เลขที่ถัดไป: RCV-YYMM-0001 นับใหม่ทุกเดือนตาม Receiving Date */
function rcvNextNo_(existingNos, dateStr) {
  var prefix = RCV_PREFIX_ + '-' + dateStr.slice(2, 4) + dateStr.slice(5, 7) + '-';
  var max = 0;
  existingNos.forEach(function (n) {
    if (n.indexOf(prefix) === 0) {
      var s = parseInt(n.slice(prefix.length), 10);
      if (!isNaN(s) && s > max) max = s;
    }
  });
  var seq = String(max + 1);
  while (seq.length < 4) seq = '0' + seq;
  return prefix + seq;
}

/** ลบแถวรายการของเลขที่นี้ (ลบจากล่างขึ้นบน เป็นช่วงต่อเนื่อง) */
function rcvDeleteItems_(sh, no) {
  var last = sh.getLastRow();
  if (last < 2) return;
  rcvEnsureRows_(sh, last + 1);   // กันกรณีลบแถวข้อมูลทั้งหมดจนเหลือแค่แถวหัว
  var vals = sh.getRange(2, 1, last - 1, 1).getValues();
  var i = vals.length - 1;
  while (i >= 0) {
    if (rcvStr_(vals[i][0]) === no) {
      var end = i;
      while (i >= 0 && rcvStr_(vals[i][0]) === no) i--;
      var startIdx = i + 1;
      sh.deleteRows(startIdx + 2, end - startIdx + 1);
    } else {
      i--;
    }
  }
}

function rcvUniq_(arr) {
  var seen = {}, out = [];
  arr.forEach(function (v) {
    v = rcvStr_(v);
    if (v && !seen[v.toLowerCase()]) { seen[v.toLowerCase()] = 1; out.push(v); }
  });
  return out.sort(function (a, b) { return a.localeCompare(b); });
}

function rcvHeadObj_(r) {
  var co = rcvCompanyByName_(rcvStr_(r[10]));
  return {
    receivingNo: rcvStr_(r[0]), receivingDate: rcvStr_(r[1]), supplier: rcvStr_(r[2]),
    referenceNo: rcvStr_(r[3]), receivedBy: rcvStr_(r[4]),
    totalItems: Number(r[5]) || 0, totalPackages: Number(r[6]) || 0, totalNetWeight: Number(r[7]) || 0,
    createdAt: rcvStr_(r[8]), updatedAt: rcvStr_(r[9]),
    companyName: rcvStr_(r[10]), company: co ? co.code : '',
    receivingType: rcvStr_(r[11]) === 'Sample' ? 'Sample' : 'Regular'
  };
}

/* ======================= API ======================= */

/** ข้อมูลเริ่มต้น: บริษัท หน่วย และรายการแนะนำ (Supplier / ผู้รับ / Crop / Variety → Crop + รหัสสินค้า) */
function apiRcvInit_(p) {
  requirePermission_(p, 'read');
  var hs = rcvSheet_(RCV_SHEET_HEADER_, RCV_HEADER_COLS_);
  var is = rcvSheet_(RCV_SHEET_ITEMS_, RCV_ITEM_COLS_);
  var suppliers = [], receivers = [], crops = [], varieties = [], varietyMap = {};
  var hl = hs.getLastRow();
  if (hl > 1) {
    var hv = hs.getRange(2, 3, hl - 1, 3).getValues();   // Supplier, Ref, Received By
    suppliers = rcvUniq_(hv.map(function (r) { return r[0]; }));
    receivers = rcvUniq_(hv.map(function (r) { return r[2]; }));
  }
  var il = is.getLastRow();
  if (il > 1) {
    var iv = is.getRange(2, 3, il - 1, 3).getValues();   // Crop, Variety, Product Code
    crops = rcvUniq_(iv.map(function (r) { return r[0]; }));
    varieties = rcvUniq_(iv.map(function (r) { return r[1]; }));
    iv.forEach(function (r) {
      var v = rcvStr_(r[1]);
      if (v) varietyMap[v.toLowerCase()] = { crop: rcvStr_(r[0]), productCode: rcvStr_(r[2]) };
    });
  }
  return {
    companies: CONFIG.RECEIVING_COMPANIES, units: CONFIG.RECEIVING_UNITS,
    suppliers: suppliers, receivers: receivers, crops: crops, varieties: varieties, varietyMap: varietyMap
  };
}

/** ประวัติเอกสาร (ใหม่สุดก่อน) */
function apiRcvList_(p) {
  requirePermission_(p, 'read');
  var hs = rcvSheet_(RCV_SHEET_HEADER_, RCV_HEADER_COLS_);
  var last = hs.getLastRow();
  if (last < 2) return { rows: [] };
  var rows = hs.getRange(2, 1, last - 1, RCV_HEADER_COLS_.length).getValues()
    .filter(function (r) { return rcvStr_(r[0]); })
    .map(rcvHeadObj_)
    .sort(function (a, b) { return (b.receivingDate + b.createdAt).localeCompare(a.receivingDate + a.createdAt); });
  return { rows: rows };
}

/** เปิดเอกสาร (ส่วนหัว + รายการ) */
function apiRcvGet_(p) {
  requirePermission_(p, 'read');
  var no = rcvStr_(p.no);
  if (!no) throw appError_('BAD_REQUEST', 'ไม่พบเลขที่เอกสาร');
  var hs = rcvSheet_(RCV_SHEET_HEADER_, RCV_HEADER_COLS_);
  var is = rcvSheet_(RCV_SHEET_ITEMS_, RCV_ITEM_COLS_);
  var hl = hs.getLastRow();
  var r = hl > 1 ? hs.getRange(2, 1, hl - 1, RCV_HEADER_COLS_.length).getValues().filter(function (x) { return rcvStr_(x[0]) === no; })[0] : null;
  if (!r) throw appError_('NOT_FOUND', 'ไม่พบเอกสาร ' + no);
  var il = is.getLastRow();
  var items = il > 1 ? is.getRange(2, 1, il - 1, RCV_ITEM_COLS_.length).getValues()
    .filter(function (x) { return rcvStr_(x[0]) === no; })
    .sort(function (a, b) { return (Number(a[1]) || 0) - (Number(b[1]) || 0); })
    .map(function (x) {
      return {
        crop: rcvStr_(x[2]), variety: rcvStr_(x[3]), productCode: rcvStr_(x[4]), lotNumber: rcvStr_(x[5]),
        package: x[6] === '' ? '' : Number(x[6]), quantity: x[7] === '' ? '' : Number(x[7]),
        netWeight: x[8] === '' ? '' : Number(x[8]), remarks: rcvStr_(x[9]),
        unit: rcvStr_(x[10]) || (x[7] === '' ? '' : 'เมล็ด')
      };
    }) : [];
  var h = rcvHeadObj_(r);
  h.items = items;
  h.attachments = rcvAttRows_(no).filter(function (a) { return a.active; }).map(rcvAttPublic_);
  return h;
}

/** บันทึก (สร้างใหม่ / แก้ไข) — p: {token, requestId, doc:{receivingNo?, company, receivingType, receivingDate, supplier, referenceNo, receivedBy, items[]}} */
function apiRcvSave_(p) {
  var s = requirePermission_(p, 'stock.in');
  var d = p.doc || {};
  var co = rcvCompanyByCode_(d.company);
  var h = {
    receivingNo: rcvStr_(d.receivingNo),
    company: co ? co.name : '',
    receivingDate: rcvStr_(d.receivingDate),
    supplier: safeText_(d.supplier, 200),
    referenceNo: safeText_(d.referenceNo, 100),
    receivedBy: safeText_(d.receivedBy, 100),
    receivingType: rcvStr_(d.receivingType) === 'Sample' ? 'Sample' : 'Regular'
  };
  if (!co) throw appError_('BAD_REQUEST', 'กรุณาเลือกบริษัทที่รับเข้าในนาม');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(h.receivingDate)) throw appError_('BAD_REQUEST', 'กรุณาระบุ Receiving Date');
  if (!h.supplier) throw appError_('BAD_REQUEST', 'กรุณาระบุ Supplier');
  if (!h.receivedBy) throw appError_('BAD_REQUEST', 'กรุณาระบุ Received By');
  // แก้ไขเอกสารเดิม: ต้องยืนยัน PIN ซ้ำ (กุญแจแก้ไขจาก rcvEditKey ของเลขที่นี้ หรือส่ง PIN มาพร้อมคำขอ)
  var editBy = s.role;
  if (h.receivingNo) {
    if (String(p.pin == null ? '' : p.pin).trim()) editBy = rcvConfirmPin_(p);
    else if (!rcvEditKeyOk_(p.editKey, h.receivingNo, s.client)) throw appError_('PIN_REQUIRED', 'การแก้ไขเอกสาร ' + h.receivingNo + ' ต้องยืนยัน PIN — กรุณากรอก PIN');
  }

  var items = (d.items || []).map(function (it) {
    it = it || {};
    return {
      crop: safeText_(it.crop, 80), variety: safeText_(it.variety, 120), productCode: safeText_(it.productCode, 40),
      lotNumber: safeText_(it.lotNumber, 60), package: rcvNum_(it.package), quantity: rcvNum_(it.quantity),
      unit: rcvStr_(it.unit), netWeight: rcvNum_(it.netWeight), remarks: safeText_(it.remarks, 300)
    };
  }).filter(function (it) {
    return it.crop || it.variety || it.productCode || it.lotNumber || it.remarks ||
      it.package !== '' || it.quantity !== '' || it.netWeight !== '';
  });
  if (!items.length) throw appError_('BAD_REQUEST', 'กรุณาเพิ่มรายการเมล็ดพันธุ์อย่างน้อย 1 รายการ');
  if (items.length > RCV_MAX_ITEMS_) throw appError_('BAD_REQUEST', '1 เอกสารมีได้ไม่เกิน ' + RCV_MAX_ITEMS_ + ' รายการ');
  items.forEach(function (it, i) {
    var tag = 'รายการที่ ' + (i + 1) + ': ';
    if (!it.crop || !it.variety) throw appError_('BAD_REQUEST', tag + 'กรุณาระบุ Crop และ Variety');
    ['package', 'quantity', 'netWeight'].forEach(function (f) {
      if (it[f] !== '' && it[f] < 0) throw appError_('BAD_REQUEST', tag + 'ตัวเลขต้องไม่ติดลบ');
    });
    if (it.quantity !== '' && CONFIG.RECEIVING_UNITS.indexOf(it.unit) < 0) throw appError_('BAD_REQUEST', tag + 'กรุณาเลือกหน่วย');
    if (it.quantity === '') it.unit = '';
  });
  var totalPackages = items.reduce(function (a, it) { return a + (Number(it.package) || 0); }, 0);
  var atts = rcvResolveAtts_(d.attachments, h.receivingNo);
  var totalNetWeight = Math.round(items.reduce(function (a, it) { return a + (Number(it.netWeight) || 0); }, 0) * 1000) / 1000;

  // ส่งซ้ำ (เน็ตหลุดแล้วกดใหม่ / กดสองครั้ง) → คืนเลขที่เดิม ไม่สร้างเอกสารซ้ำ
  var reqId = safeText_(p.requestId, 80);
  var reqKey = reqId ? 'rcvreq_' + reqId : '';

  var saved = withLock_(function () {
    if (reqKey && !h.receivingNo) {
      var prev = cache_().get(reqKey);
      if (prev) return { receivingNo: prev, duplicate: true };
    }
    var hs = rcvSheet_(RCV_SHEET_HEADER_, RCV_HEADER_COLS_);
    var is = rcvSheet_(RCV_SHEET_ITEMS_, RCV_ITEM_COLS_);
    var now = rcvNow_();
    var last = hs.getLastRow();
    var nos = last > 1 ? hs.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return rcvStr_(r[0]); }) : [];
    var rowNum, createdAt, isNew = !h.receivingNo;
    if (!isNew) {
      var idx = nos.indexOf(h.receivingNo);
      if (idx < 0) throw appError_('NOT_FOUND', 'ไม่พบเลขที่เอกสาร ' + h.receivingNo + ' ในระบบ');
      rowNum = idx + 2;
      createdAt = rcvStr_(hs.getRange(rowNum, 9).getValue()) || now;
    } else {
      h.receivingNo = rcvNextNo_(nos, h.receivingDate);
      rowNum = last + 1;
      createdAt = now;
    }
    var row = [h.receivingNo, h.receivingDate, h.supplier, h.referenceNo, h.receivedBy,
      items.length, totalPackages, totalNetWeight, createdAt, now, h.company, h.receivingType];
    rcvEnsureRows_(hs, rowNum);
    hs.getRange(rowNum, 1, 1, row.length).setNumberFormats([RCV_HEADER_FMT_]).setValues([row]);

    // แทนที่รายการเดิมทั้งหมดของเลขที่นี้
    rcvDeleteItems_(is, h.receivingNo);
    var rows = items.map(function (it, i) {
      return [h.receivingNo, i + 1, it.crop, it.variety, it.productCode, it.lotNumber,
        it.package, it.quantity, it.netWeight, it.remarks, it.unit];
    });
    var start = is.getLastRow() + 1;
    rcvEnsureRows_(is, start + rows.length - 1);
    is.getRange(start, 1, rows.length, RCV_ITEM_COLS_.length)
      .setNumberFormats(rows.map(function () { return RCV_ITEM_FMT_; }))
      .setValues(rows);
    var att = atts ? rcvSyncAtts_(h.receivingNo, atts, h.receivedBy + ' (' + (isNew ? s.role : editBy) + ')') : null;
    SpreadsheetApp.flush();
    if (reqKey && isNew) cache_().put(reqKey, h.receivingNo, 21600);
    audit_(isNew ? 'RCV_CREATE' : 'RCV_UPDATE', isNew ? s.role : editBy, s.client, h.receivingNo + ' · ' + co.code + ' · ' + items.length + ' รายการ · โดย ' + h.receivedBy +
      (att && (att.count || att.removed) ? ' · รูปแนบ ' + att.count + (att.added ? ' (+' + att.added + ')' : '') + (att.removed ? ' (นำออก ' + att.removed + ')' : '') : ''));
    return { receivingNo: h.receivingNo, updatedAt: now, created: isNew, attachments: att ? att.count : undefined };
  });
  // Supplier ที่กรอกใหม่ → บันทึกลงรายชื่อผู้จำหน่าย (ไม่กระทบเอกสารถ้าบันทึกไม่ได้)
  if (saved && !saved.duplicate) {
    notePartner_({ kind: 'SUPPLIER', name: h.supplier, source: 'ใบรับเข้าเมล็ดพันธุ์', company: co.code, ref: saved.receivingNo, by: h.receivedBy, role: s.role });
  }
  return saved;
}

/** ลบเอกสาร (ส่วนหัว + รายการทั้งหมด) — กู้คืนไม่ได้ บันทึกลง Audit */
function apiRcvDelete_(p) {
  var s = requirePermission_(p, 'stock.in');
  var role = rcvConfirmPin_(p);   // ลบต้องกรอก PIN ซ้ำทุกครั้ง (ตรวจที่ Backend · นับครั้งผิด/ล็อกเหมือนเข้าสู่ระบบ)
  var no = rcvStr_(p.no);
  if (!no) throw appError_('BAD_REQUEST', 'ไม่พบเลขที่เอกสาร');
  return withLock_(function () {
    var hs = rcvSheet_(RCV_SHEET_HEADER_, RCV_HEADER_COLS_);
    var is = rcvSheet_(RCV_SHEET_ITEMS_, RCV_ITEM_COLS_);
    var last = hs.getLastRow();
    var nos = last > 1 ? hs.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return rcvStr_(r[0]); }) : [];
    var idx = nos.indexOf(no);
    if (idx < 0) throw appError_('NOT_FOUND', 'ไม่พบเอกสาร ' + no + ' ในระบบ');
    rcvEnsureRows_(hs, last + 1);   // กันกรณีลบแถวข้อมูลสุดท้าย
    hs.deleteRow(idx + 2);
    rcvDeleteItems_(is, no);
    var att = rcvSs_().getSheetByName(RCV_SHEET_ATT_) ? rcvSyncAtts_(no, [], 'ลบเอกสาร (' + role + ')') : { removed: 0 };   // รูปแนบ: ปิดใช้งาน ไม่ลบแถวประวัติ
    SpreadsheetApp.flush();
    audit_('RCV_DELETE', role, s.client, no + ' · ยืนยัน PIN' + (att.removed ? ' · ปิดรูปแนบ ' + att.removed + ' รูป' : ''));
    return { deleted: no };
  });
}

/* ---------------- ยืนยัน PIN ซ้ำสำหรับแก้ไข / ลบ ---------------- */
var RCV_EDIT_MIN_ = 30;   // กุญแจแก้ไขใช้ได้ 30 นาที เฉพาะเอกสารเลขที่นั้น และเครื่องเดิม

/** ตรวจ PIN (Backend เท่านั้น · นับครั้งผิด + ล็อก · ไม่บันทึก PIN ลง Log) → role ที่มีสิทธิ์รับสินค้าเข้า */
function rcvConfirmPin_(p) {
  if (!String(p.pin == null ? '' : p.pin).trim()) throw appError_('PIN_REQUIRED', 'กรุณากรอก PIN เพื่อยืนยัน');
  var role = checkPinAttempt_(p);
  if ((PERMISSIONS[role] || []).indexOf('stock.in') < 0) throw appError_('FORBIDDEN', 'PIN นี้ไม่มีสิทธิ์แก้ไข/ลบใบรับเข้า');
  return role;
}

function rcvEditKeyOk_(key, no, client) {
  key = rcvStr_(key);
  if (!/^[a-f0-9]{64}$/.test(key)) return false;
  var raw = cache_().get('rcvedit_' + key);
  if (!raw) return false;
  try { var g = JSON.parse(raw); return g.no === no && g.client === client; } catch (e) { return false; }
}

/** ปุ่ม "แก้ไข": {token, no, pin, clientId} → {editKey, minutes} — กรอก PIN ถูกต้องจึงเปิดแก้ไขเอกสารนั้นได้ */
function apiRcvEditKey_(p) {
  var s = requirePermission_(p, 'stock.in');
  var no = rcvStr_(p.no);
  if (!no) throw appError_('BAD_REQUEST', 'ไม่พบเลขที่เอกสาร');
  var role = rcvConfirmPin_(p);
  var hs = rcvSheet_(RCV_SHEET_HEADER_, RCV_HEADER_COLS_), last = hs.getLastRow();
  var nos = last > 1 ? hs.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return rcvStr_(r[0]); }) : [];
  if (nos.indexOf(no) < 0) throw appError_('NOT_FOUND', 'ไม่พบเอกสาร ' + no + ' ในระบบ');
  var key = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  cache_().put('rcvedit_' + key, JSON.stringify({ no: no, client: s.client }), RCV_EDIT_MIN_ * 60);
  audit_('RCV_EDIT_UNLOCK', role, s.client, no);
  return { editKey: key, minutes: RCV_EDIT_MIN_ };
}

/* ---------------- รูปแนบของใบรับเข้า (ใบเสร็จ / ใบส่งของ) ----------------
 * - อัปโหลดผ่าน uploadAttachment (type IN · สิทธิ์ stock.in) → ไฟล์อยู่ในโฟลเดอร์ Drive ของระบบ (ส่วนตัว)
 * - ผูกกับเลขที่ตอนบันทึกเอกสาร: 1 แถวต่อ 1 รูป ในแท็บ Receiving_Attachments (แท็บใหม่ ไม่กระทบระบบเดิม)
 * - นำรูปออก = ตั้ง Active เป็น FALSE + ผู้ทำ/เวลา (ไม่ลบแถวประวัติ)
 * - เปิดรูปผ่าน API เท่านั้น (ต้องมี session) — Browser ไม่เข้าถึง Drive/Sheets โดยตรง
 */
var RCV_SHEET_ATT_ = 'Receiving_Attachments';
var RCV_ATT_COLS_ = ['Receiving No.', 'File ID', 'File Name', 'MIME', 'Size (bytes)', 'Thumbnail', 'Added At', 'Added By', 'Active', 'Removed At', 'Removed By'];
var RCV_MAX_FILES_ = 6;
var RCV_ATT_MIME_ = /^image\/(jpeg|png|webp)$/;

/** รูปแนบของเลขที่นี้ → [{row, id, name, mime, size, thumb, active}] (เฉพาะเมื่อมีแท็บแล้ว) */
function rcvAttRows_(no, sh) {
  sh = sh || rcvSs_().getSheetByName(RCV_SHEET_ATT_);
  if (!sh || sh.getLastRow() < 2) return [];
  var out = [];
  sh.getRange(2, 1, sh.getLastRow() - 1, RCV_ATT_COLS_.length).getValues().forEach(function (r, i) {
    if (rcvStr_(r[0]) !== no || !rcvStr_(r[1])) return;
    out.push({ row: i + 2, id: rcvStr_(r[1]), name: rcvStr_(r[2]), mime: rcvStr_(r[3]), size: Number(r[4]) || 0, thumb: rcvStr_(r[5]),
      active: r[8] === true || String(r[8]).toUpperCase() === 'TRUE' });
  });
  return out;
}
function rcvAttPublic_(a) { return { id: a.id, name: a.name, mime: a.mime, size: a.size, thumb: a.thumb }; }

/** ตรวจรายการรูปที่ส่งมากับ rcvSave (นอก lock) — รูปเดิมของเลขที่นี้ผ่านเลย · รูปใหม่ต้องอยู่ในโฟลเดอร์ของระบบ และเป็นรูปภาพ */
function rcvResolveAtts_(list, no) {
  if (list == null) return null;   // ไม่ส่งมา = ไม่เปลี่ยนรูปแนบ (เช่น ไคลเอนต์รุ่นเก่า)
  if (!Array.isArray(list)) throw appError_('BAD_REQUEST', 'รายการรูปแนบไม่ถูกต้อง');
  if (list.length > RCV_MAX_FILES_) throw appError_('BAD_REQUEST', 'แนบรูปได้ไม่เกิน ' + RCV_MAX_FILES_ + ' รูปต่อเอกสาร');
  var old = {};
  if (no) rcvAttRows_(no).forEach(function (a) { if (a.active) old[a.id] = a; });
  var fresh = list.filter(function (a) { return !old[str_(a && a.id)]; });
  var metas = {};
  resolveAttachments_(fresh, 'IN').forEach(function (m) {
    if (!RCV_ATT_MIME_.test(m.mime)) throw appError_('BAD_FILE', 'แนบได้เฉพาะรูปภาพ (JPG / PNG / WEBP) — "' + m.name + '"');
    metas[m.id] = m;
  });
  var seen = {};
  return list.map(function (a) {
    var id = str_(a && a.id);
    if (!id || seen[id]) return null;
    seen[id] = 1;
    return old[id] ? rcvAttPublic_(old[id]) : metas[id] ? { id: id, name: metas[id].name, mime: metas[id].mime, size: metas[id].size, thumb: metas[id].thumb || '' } : null;
  }).filter(Boolean);
}

/** บันทึกรูปแนบของเลขที่ (ใน lock): เพิ่มแถวรูปใหม่ · รูปที่ถูกนำออกตั้ง Active = FALSE → {count, added, removed} */
function rcvSyncAtts_(no, atts, by) {
  var sh = rcvSheet_(RCV_SHEET_ATT_, RCV_ATT_COLS_), now = rcvNow_();
  var cur = rcvAttRows_(no, sh).filter(function (a) { return a.active; });
  var keep = {}, curIds = {};
  atts.forEach(function (a) { keep[a.id] = 1; });
  cur.forEach(function (a) { curIds[a.id] = 1; });
  var removed = 0;
  cur.forEach(function (a) {
    if (keep[a.id]) return;
    sh.getRange(a.row, 9, 1, 3).setNumberFormats([['@', '@', '@']]).setValues([[false, now, by]]);
    removed++;
  });
  var rows = atts.filter(function (a) { return !curIds[a.id]; }).map(function (a) {
    return [no, a.id, safeFileName_(a.name), a.mime, a.size || 0, validThumb_(a.thumb), now, by, true, '', ''];
  });
  if (rows.length) {
    var start = sh.getLastRow() + 1;
    rcvEnsureRows_(sh, start + rows.length - 1);
    sh.getRange(start, 1, rows.length, RCV_ATT_COLS_.length)
      .setNumberFormats(rows.map(function () { return ['@', '@', '@', '@', '0', '@', '@', '@', '@', '@', '@']; }))
      .setValues(rows);
  }
  return { count: atts.length, added: rows.length, removed: removed };
}

/** เปิดรูปแนบ (ขนาดเต็มสำหรับพิมพ์ / ดู): {token, no, id} → {id, name, mime, data} */
function apiRcvAttachment_(p) {
  requirePermission_(p, 'read');
  var no = rcvStr_(p.no), id = rcvStr_(p.id);
  var a = no && id ? rcvAttRows_(no).filter(function (x) { return x.id === id && x.active; })[0] : null;
  if (!a) throw appError_('NOT_FOUND', 'ไม่พบรูปแนบของเอกสารนี้');
  var blob = DriveApp.getFileById(a.id).getBlob();
  var mime = a.mime || blob.getContentType();
  return { id: a.id, name: a.name, mime: mime, data: 'data:' + mime + ';base64,' + Utilities.base64Encode(blob.getBytes()) };
}
