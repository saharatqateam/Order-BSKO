/**
 * ปฏิทินกิจกรรมประจำเดือน (หน้าภาพรวม) — งานที่ต้องทำ / ตารางทำความสะอาดคลังสินค้า / วันหยุด / อื่น ๆ (เลือกสีแสดงผลได้)
 * - ทุกคนดูได้ (ไม่มีข้อมูลลับ) · เพิ่ม / แก้ไข / ยกเลิก / ทำเครื่องหมายเสร็จ ต้องยืนยัน PIN (calendar.edit)
 * - ไม่ลบแถว: ยกเลิก = Status CANCELLED · บันทึกผู้ทำรายการและเวลาทุกครั้ง (ชีต + Audit Log)
 * - Repeat: NONE | WEEKLY | MONTHLY (ถึงวันที่ Until ถ้าระบุ) — หน้าเว็บกระจายเป็นวันในเดือนที่แสดงเอง
 * - กำหนดส่งงานแพ็ก (Dead Line) มาจากระบบกระจายงานแพ็กโดยตรง (summary.due) ไม่เก็บซ้ำที่นี่
 */
var CAL_TYPES_ = ['TASK', 'CLEANING', 'HOLIDAY', 'OTHER'];
/** สีที่ผู้ใช้เลือก: '' = ตามประเภท · หรือ #rrggbb เท่านั้น */
function calColor_(v) { var s = str_(v).toLowerCase(); return /^#[0-9a-f]{6}$/.test(s) ? s : ''; }
var CAL_REPEATS_ = ['NONE', 'WEEKLY', 'MONTHLY'];

/** วันที่ปฏิทิน (อนาคตได้ · ปี 2000–2100) */
function calDay_(v, label) {
  var s = str_(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw appError_('BAD_REQUEST', 'กรุณาระบุ' + label + ' (รูปแบบ ปปปป-ดด-วว)');
  var d = new Date(s + 'T00:00:00Z');
  if (isNaN(d.getTime()) || d.toISOString().substr(0, 10) !== s || s < '2000-01-01' || s > '2100-12-31') throw appError_('BAD_REQUEST', label + 'ไม่ถูกต้อง');
  return s;
}

function calSheet_() {
  if (!hasSheet_(CONFIG.SHEETS.CALENDAR)) return ensureSheet_(CONFIG.SHEETS.CALENDAR);
  var sh = sheet_(CONFIG.SHEETS.CALENDAR);
  if (!str_(sh.getRange(1, 15).getValue())) sh.getRange(1, 15).setValue('Color');   // ชีตเดิม: เพิ่มหัวคอลัมน์สี
  return sh;
}

function calFromRow_(r, i) {
  return {
    row: i + 2, id: str_(r[0]), date: dayStr_(r[1]), title: str_(r[2]), type: str_(r[3]).toUpperCase() || 'TASK',
    company: str_(r[4]).toUpperCase(), repeat: str_(r[5]).toUpperCase() || 'NONE', until: dayStr_(r[6]), note: str_(r[7]),
    status: str_(r[8]).toUpperCase() || 'ACTIVE', createdAt: toDate_(r[9]) ? toDate_(r[9]).toISOString() : '', createdBy: str_(r[10]),
    updatedAt: toDate_(r[11]) ? toDate_(r[11]).toISOString() : '', updatedBy: str_(r[12]),
    done: str_(r[13]).split(',').map(function (x) { return x.trim(); }).filter(function (x) { return /^\d{4}-\d{2}-\d{2}$/.test(x); }),
    color: calColor_(r[14])
  };
}

function calRows_() {
  if (!hasSheet_(CONFIG.SHEETS.CALENDAR)) return [];
  return readRows_(CONFIG.SHEETS.CALENDAR).map(calFromRow_).filter(function (e) { return e.id && e.date; });
}

function calPublic_(e) {
  return { id: e.id, date: e.date, title: e.title, type: e.type, company: e.company, repeat: e.repeat, until: e.until, note: e.note,
    createdBy: e.createdBy, createdAt: e.createdAt, updatedBy: e.updatedBy, updatedAt: e.updatedAt, done: e.done, color: e.color || '' };
}

/** action: calendarList {from, to} — กิจกรรมที่อาจเกิดในช่วงวันที่ (รวมรายการทำซ้ำที่เริ่มก่อนช่วง) */
function apiCalendarList_(p) {
  var from = /^\d{4}-\d{2}-\d{2}$/.test(str_(p.from)) ? str_(p.from) : '0000-00-00';
  var to = /^\d{4}-\d{2}-\d{2}$/.test(str_(p.to)) ? str_(p.to) : '9999-12-31';
  var list = calRows_().filter(function (e) {
    if (e.status !== 'ACTIVE' || e.date > to) return false;
    if (e.repeat === 'NONE') return e.date >= from;
    return !e.until || e.until >= from;
  }).map(calPublic_);
  return { events: list, from: from, to: to };
}

function calValidate_(ev) {
  var date = calDay_(ev.date, 'วันที่');
  var title = safeText_(ev.title, 120);
  if (!title) throw appError_('BAD_REQUEST', 'กรุณาระบุชื่อกิจกรรม');
  var type = str_(ev.type).toUpperCase() || 'TASK';
  if (CAL_TYPES_.indexOf(type) < 0) throw appError_('BAD_REQUEST', 'ประเภทกิจกรรมไม่ถูกต้อง');
  var repeat = str_(ev.repeat).toUpperCase() || 'NONE';
  if (CAL_REPEATS_.indexOf(repeat) < 0) throw appError_('BAD_REQUEST', 'รูปแบบการทำซ้ำไม่ถูกต้อง');
  var until = str_(ev.until) ? calDay_(ev.until, 'ทำซ้ำถึงวันที่') : '';
  if (until && until < date) throw appError_('BAD_REQUEST', 'วันที่สิ้นสุดการทำซ้ำต้องไม่ก่อนวันเริ่ม');
  var company = str_(ev.company).toUpperCase();
  if (company && company !== 'ALL' && !loadCompanies_().some(function (c) { return c.code === company; })) throw appError_('BAD_REQUEST', 'บริษัทไม่ถูกต้อง');
  if (company === 'ALL') company = '';
  return { date: date, title: title, type: type, repeat: repeat, until: repeat === 'NONE' ? '' : until, company: company, note: safeText_(ev.note, 500), color: calColor_(ev.color) };
}

/** action: calendarSave {token, operator, event:{id?, date, title, type, company, repeat, until, note}} */
function apiCalendarSave_(p) {
  var s = requirePermission_(p, 'calendar.edit');
  var operator = safeText_(p.operator, 100);
  if (!operator) throw appError_('BAD_REQUEST', 'กรุณาระบุชื่อผู้บันทึก');
  var v = calValidate_(p.event || {});
  var id = str_(p.event && p.event.id);
  return withLock_(function () {
    var sh = calSheet_(), now = new Date();
    if (!id) {
      var requestId = str_(p.requestId).replace(/[^\w-]/g, '').substr(0, 64);
      if (requestId) {   // กดบันทึกซ้ำ / ส่งซ้ำ → ไม่สร้างซ้ำ
        var hit = cache_().get('calreq_' + requestId);
        if (hit) return { event: calPublic_(calRows_().filter(function (e) { return e.id === hit; })[0] || {}), duplicate: true };
      }
      id = 'EV' + fmtDate_(now, 'yyMMddHHmmss') + Math.floor(Math.random() * 900 + 100);
      var row = [id, v.date, v.title, v.type, v.company, v.repeat, v.until, v.note, 'ACTIVE', now, operator, now, operator, '', v.color];
      var at = sh.getLastRow() + 1;
      sh.getRange(at, 1, 1, 15).setNumberFormat('@');
      sh.getRange(at, 10).setNumberFormat('yyyy-mm-dd hh:mm:ss'); sh.getRange(at, 12).setNumberFormat('yyyy-mm-dd hh:mm:ss');
      sh.getRange(at, 1, 1, row.length).setValues([row]);
      if (requestId) cache_().put('calreq_' + requestId, id, 600);
      audit_('CALENDAR_ADDED', s.role, s.client, id + ' ' + v.date + ' ' + v.type + ' ' + v.title + ' by ' + operator);
      return { event: calPublic_(calFromRow_(row, at - 2)) };
    }
    var cur = calRows_().filter(function (e) { return e.id === id; })[0];
    if (!cur || cur.status !== 'ACTIVE') throw appError_('NOT_FOUND', 'ไม่พบกิจกรรมนี้ (อาจถูกยกเลิกแล้ว)');
    sh.getRange(cur.row, 2, 1, 7).setValues([[v.date, v.title, v.type, v.company, v.repeat, v.until, v.note]]);
    sh.getRange(cur.row, 15).setNumberFormat('@').setValue(v.color);
    sh.getRange(cur.row, 12, 1, 2).setValues([[now, operator]]);
    audit_('CALENDAR_UPDATED', s.role, s.client, id + ' ' + cur.date + ' ' + cur.title + ' → ' + v.date + ' ' + v.title + ' by ' + operator);
    var out = calFromRow_(sh.getRange(cur.row, 1, 1, 15).getValues()[0], cur.row - 2);
    return { event: calPublic_(out) };
  });
}

/** action: calendarCancel {token, operator, id} — ยกเลิก (ไม่ลบแถว) */
function apiCalendarCancel_(p) {
  var s = requirePermission_(p, 'calendar.edit');
  var operator = safeText_(p.operator, 100);
  if (!operator) throw appError_('BAD_REQUEST', 'กรุณาระบุชื่อผู้ยกเลิก');
  var id = str_(p.id);
  return withLock_(function () {
    var cur = calRows_().filter(function (e) { return e.id === id; })[0];
    if (!cur) throw appError_('NOT_FOUND', 'ไม่พบกิจกรรมนี้');
    if (cur.status !== 'ACTIVE') return { cancelled: true, already: true };
    var sh = calSheet_();
    sh.getRange(cur.row, 9).setValue('CANCELLED');
    sh.getRange(cur.row, 12, 1, 2).setValues([[new Date(), operator]]);
    audit_('CALENDAR_CANCELLED', s.role, s.client, id + ' ' + cur.date + ' ' + cur.title + ' by ' + operator);
    return { cancelled: true };
  });
}

/** action: calendarDone {token, operator, id, date, done} — ทำเครื่องหมายเสร็จ / ยังไม่เสร็จ ของวันนั้น (รายการทำซ้ำแยกวัน) */
function apiCalendarDone_(p) {
  var s = requirePermission_(p, 'calendar.edit');
  var operator = safeText_(p.operator, 100);
  if (!operator) throw appError_('BAD_REQUEST', 'กรุณาระบุชื่อผู้บันทึก');
  var id = str_(p.id), day = calDay_(p.date, 'วันที่');
  var done = p.done !== false;
  return withLock_(function () {
    var cur = calRows_().filter(function (e) { return e.id === id; })[0];
    if (!cur || cur.status !== 'ACTIVE') throw appError_('NOT_FOUND', 'ไม่พบกิจกรรมนี้');
    var set = cur.done.filter(function (d) { return d !== day; });
    if (done) set.push(day);
    set.sort();
    var sh = calSheet_();
    sh.getRange(cur.row, 14).setNumberFormat('@').setValue(set.slice(-400).join(','));
    sh.getRange(cur.row, 12, 1, 2).setValues([[new Date(), operator]]);
    audit_(done ? 'CALENDAR_DONE' : 'CALENDAR_UNDONE', s.role, s.client, id + ' ' + day + ' ' + cur.title + ' by ' + operator);
    return { id: id, date: day, done: done, doneDates: set };
  });
}

/**
 * ลิงก์ Google Sheets ทุกไฟล์ที่ระบบใช้ (หน้าตั้งค่า) — ต้องกรอก PIN ทุกครั้งที่ขอ ตรวจที่ Backend (นับครั้งผิด / ล็อกเหมือนเข้าสู่ระบบ)
 * คืนเฉพาะ URL (การเปิดไฟล์ยังต้องมีสิทธิ์ในบัญชี Google ของผู้ใช้เอง) · บันทึกผู้ขอและเวลาใน Audit Log · ไม่บันทึก PIN
 */
var DISPATCH_SPREADSHEET_ID_ = '1m6oChZFXa5BhhphlnJJp5oXgELP_0VEH6IQ2pKj_XrI';
function apiSheetLinks_(p) {
  var role = checkPinAttempt_(p);
  var operator = safeText_(p.operator, 100);
  var u = function (id) { return 'https://docs.google.com/spreadsheets/d/' + id + '/edit'; };
  var links = [
    { name: 'ฐานข้อมูลคลังสินค้า (BSKO Inventory)', desc: 'สินค้า · ธุรกรรมรับเข้า/ตัดออก · Lot · ปฏิทิน · Audit Log · Master1', url: u(CONFIG.SPREADSHEET_ID) },
    { name: 'ระบบกระจายงานแพ็กสินค้า', desc: 'งานแพ็ก · พนักงาน · รูปหลักฐาน · บันทึกการใช้สินค้า', url: u(DISPATCH_SPREADSHEET_ID_) },
    { name: 'Germination test', desc: 'ผลตรวจความงอก (ชีตแยกตามเดือน)', url: u(CONFIG.GERM_SPREADSHEET_ID) },
    { name: 'รายละเอียดลูกค้า - ผู้จำหน่าย', desc: 'ฐานข้อมูลลูกค้า / ผู้จำหน่าย', url: u(CONFIG.PARTNER_SPREADSHEET_ID) },
    { name: 'ใบรับเข้าเมล็ดพันธุ์ (Seed Receiving)', desc: 'Receiving · Receiving_Items · รูปแนบ', url: u(CONFIG.RECEIVING_SPREADSHEET_ID) }
  ];
  audit_('SHEET_LINKS_VIEWED', role, clientId_(p), 'by ' + (operator || '-'));
  return { links: links, role: role };
}
