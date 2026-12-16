/**
 * ระบบกระจายงานแพ็กสินค้า — Google Apps Script (Standalone · ไฟล์เดียวจบ)
 * ฐานข้อมูล: Google Sheets | ที่เก็บรูป: Google Drive
 * หลักการ: คัดลอกข้อความ LINE → วาง → เลือกคน → ส่งงาน → ติดตามผล
 *
 * วิธีติดตั้ง (Standalone — ไม่ต้องเปิดจากชีต):
 *  1) ไปที่ https://script.google.com → New project → ตั้งชื่อโปรเจกต์
 *  2) ลบโค้ดเดิมใน Code.gs แล้ววางไฟล์นี้ทั้งไฟล์ → กดบันทึก
 *  3) (แนะนำ) Project Settings → ติ๊ก "Show appsscript.json" → วางเนื้อหา appsscript.json ที่ให้มา
 *     หรือตั้ง Time zone = (GMT+07:00) Bangkok เอง
 *  4) เลือกฟังก์ชัน setup → Run → อนุญาตสิทธิ์ (ต้องใช้บัญชีที่แก้ไขชีตและโฟลเดอร์รูปได้)
 *  5) Deploy → New deployment → Web app → Execute as: Me → Who has access: Anyone → Deploy
 *  6) ส่งลิงก์ที่ลงท้ายด้วย /exec ให้ทีม
 *  อัปเดตโค้ดภายหลัง: Deploy → Manage deployments → แก้ไข → Version: New version (ลิงก์เดิมใช้ต่อได้)
 *
 * ผู้ใช้เข้าสู่ระบบด้วยชื่อ + PIN จากชีต Employees — ไม่มีรหัสลับ Google อยู่ในหน้าเว็บ
 *
 * เชื่อมกับ BSKO Warehouse (GitHub Pages): หน้าเว็บ BSKO เรียก doPost เป็น JSON {action, token, payload}
 * ผ่านลิงก์ /exec เดียวกัน — Browser ไม่เข้าถึง Google Sheets โดยตรง ตรวจ PIN / สิทธิ์ที่ฝั่งนี้ทั้งหมด
 * ไฟล์ในโปรเจกต์: Dispatch.gs (หลังบ้าน) + LegacyPage.gs (หน้าเว็บเดิม เปิดได้ที่ลิงก์ /exec)
 */

const APP_VERSION = '2026.12.16-bsko22';   // แสดงที่หน้าโหลดและ ?diag=1 — ใช้ตรวจว่า Deploy เวอร์ชันล่าสุดแล้ว
const SPREADSHEET_ID = '1m6oChZFXa5BhhphlnJJp5oXgELP_0VEH6IQ2pKj_XrI';
// โฟลเดอร์ Drive สำหรับเก็บรูปหลักฐาน: https://drive.google.com/drive/folders/1l7_wIkjTXzkTPzqN3vSY2LEiKUInYsJx
const PHOTO_FOLDER_ID = '1l7_wIkjTXzkTPzqN3vSY2LEiKUInYsJx';
const TZ = 'Asia/Bangkok';
const SESSION_CHECK_SECONDS = 3600;   // เข้าสู่ระบบค้างไว้ในเครื่อง (ไม่หมดอายุ) — ตรวจกับชีต Device_Sessions ทุก 1 ชม.
const MAX_TEXT = 45000;          // ขีดจำกัด 1 เซลล์ของ Google Sheets คือ 50,000 ตัวอักษร
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_ATTACH_BYTES = 10 * 1024 * 1024;   // ไฟล์แนบจากผู้สั่งงาน ต่อไฟล์

const ST = {
  WAITING: 'รอรับงาน',
  ACCEPTED: 'รับงานแล้ว',
  PREPARING: 'กำลังเตรียมสินค้า',
  CHECKING: 'กำลังตรวจสอบสินค้า',
  PHOTO: 'กำลังถ่ายรูปหลักฐาน',
  PACKING: 'กำลังแพ็กลงกล่อง',
  PACKED: 'แพ็กเสร็จแล้ว',
  PROBLEM: 'พบปัญหา',
  PAUSED: 'พักงานชั่วคราว',
  CANCELLED: 'ยกเลิกแล้ว'
};
const WORKFLOW = [ST.ACCEPTED, ST.PREPARING, ST.CHECKING, ST.PHOTO, ST.PACKING, ST.PACKED];
const WORK_STATUSES = [ST.ACCEPTED, ST.PREPARING, ST.CHECKING, ST.PHOTO, ST.PACKING, ST.PACKED, ST.PROBLEM, ST.PAUSED];
const IN_PROGRESS = [ST.ACCEPTED, ST.PREPARING, ST.CHECKING, ST.PHOTO, ST.PACKING, ST.PAUSED];
const PRIORITIES = ['ปกติ', 'ด่วน', 'ด่วนมาก'];
/** พนักงานฝ่ายขาย (เลือกได้ตอนสั่งงานแพ็ก · ใช้แยกรายงานตามบุคคล) — ต้องตรงกับ CONFIG.SALES_PEOPLE ของ BSKO Warehouse */
const SALES_PEOPLE = ['คุณอิศระพงษ์', 'คุณเฉลิมชัย', 'คุณผกามาศ', 'คุณอัครเดช', 'คุณศิริชัย', 'คุณชาติประชา', 'คุณเพ็ญวิภา'];
const SHIP = { NO: 'ยังไม่จัดส่ง', YES: 'จัดส่งแล้ว' };
const PHOTO_CATS = ['ด้านหน้าซอง', 'ด้านหลังซอง', 'วันหมดอายุ', 'สินค้าก่อนปิดกล่อง', 'กล่องหลังแพ็กเสร็จ'];
const ROLE = { ADMIN: 'admin', SUP: 'supervisor', STOCK: 'stock', QC: 'qc', PACKER: 'packer', ACCT: 'accounting' };
const POOL_ID = '__pool__';      // ส่งงานให้ทุกคน — ใครกดรับก่อนได้งาน
const POOL_LABEL = 'ทุกคน';
/** บริษัทในเครือ — ทุกงานต้องระบุว่าเป็นออเดอร์ของบริษัทใด */
const COMPANIES = ['BSI', 'SPK', 'KSI', 'OBI'];
const ROLE_LABEL = { admin: 'ผู้ดูแล', supervisor: 'หัวหน้างาน', stock: 'พนักงานสต๊อกสินค้า', qc: 'ควบคุมคุณภาพ', packer: 'พนักงานแพ็ก', accounting: 'พนักงานบัญชี' };
/** ชื่อตำแหน่งที่ใช้ในชีต Employees (คอลัมน์ Role) */
const ROLE_NAMES = ['ผู้ดูแล', 'พนักงานสต๊อกสินค้า', 'ควบคุมคุณภาพ', 'พนักงานแพ็ก', 'หัวหน้างาน', 'พนักงานบัญชี'];
/** พนักงานบัญชี: เห็นเฉพาะงานที่แพ็กเสร็จแล้ว · แนบเอกสาร (บิล / อินวอยซ์ …) · ส่งข้อความถึงพนักงานแพ็ก */
const DOC_TYPES = ['บิล', 'อินวอยซ์', 'ใบเสร็จรับเงิน', 'ใบกำกับภาษี', 'ใบส่งของ', 'อื่น ๆ'];
const DOC_KIND = 'ACCT';   // Task_Files.Kind ของเอกสารบัญชี (ไฟล์แนบจากผู้สั่งงาน = ค่าว่าง)
const MAX_MSG = 1000;
/** ฐานข้อมูลลูกค้า / ผู้จำหน่าย (ชีตเดียวกับ BSKO Warehouse · อ่านอย่างเดียว) — ใช้เลือกลูกค้าตอนสั่งงานแพ็ก */
const PARTNER_SPREADSHEET_ID = '1l5qMppMhd2rgIoq9_-NfnKSWboRxskHDYMRIBsaQH1g';
const PARTNER_SHEETS = { CUSTOMER: 'รายละเอียดลูกค้า', SUPPLIER: 'รายละเอียดผู้จำหน่าย' };
/** งานแพ็กเป็นงานส่วนกลาง: ไม่ระบุผู้รับผิดชอบ ทุกคนช่วยกันทำ — ผู้ร่วมทำงานนับจากประวัติการกระทำเหล่านี้ */
const HELP_ACTIONS = { 'รับงาน': 1, 'เริ่มงาน': 1, 'เปลี่ยนสถานะ': 1, 'แนบรูป': 1, 'บันทึกการใช้สินค้า': 1 };
/** บันทึกการใช้สินค้า — พนักงานแพ็กบันทึกสินค้าที่นำมาแพ็ก ให้ผู้ตัดสต๊อกตรวจย้อนหลัง (ไม่ลบ/ไม่แก้แถวเดิม · ยกเลิกได้พร้อมเหตุผล) */
const USAGE_ST = { PENDING: 'รอตรวจ', CHECKED: 'ตรวจแล้ว', VOID: 'ยกเลิก' };
const USAGE_MAX_ITEMS = 50;

const SCHEMA = {
  Tasks: ['TaskId', 'CreatedAt', 'CreatedById', 'CreatedByName', 'AssigneeId', 'AssigneeName', 'RawText',
    'Priority', 'DueDate', 'Note', 'Status', 'StatusUpdatedAt', 'StatusUpdatedBy', 'AcceptedAt', 'PackedAt',
    'ProblemNote', 'ShippingStatus', 'ShippedAt', 'ShippedBy', 'ExceptionReason', 'ExceptionBy', 'ExceptionAt',
    'CancelReason', 'PhotoFolderId', 'UpdatedAt', 'Version', 'Company', 'CustomerCode', 'CustomerName', 'SalesPerson',
    'ShippedById', 'MsgText', 'MsgAt', 'MsgBy', 'DocMode', 'DocModeAt', 'DocModeBy', 'CustomerAddress'],
  Employees: ['EmployeeId', 'Name', 'Role', 'PIN', 'Active', 'Email', 'LineUserId', 'LastLoginAt'],
  Task_Photos: ['PhotoId', 'TaskId', 'Category', 'FileId', 'ThumbFileId', 'FileUrl', 'UploadedById',
    'UploadedByName', 'UploadedAt', 'Deleted', 'DeletedBy', 'DeletedAt'],
  Task_Status_Log: ['LogId', 'TaskId', 'Timestamp', 'ActorId', 'ActorName', 'Action', 'FromStatus', 'ToStatus',
    'AssigneeId', 'AssigneeName', 'Detail'],
  Settings: ['Key', 'Value', 'Description'],
  // ไฟล์/รูปที่ผู้สั่งงานแนบมากับออเดอร์ ให้พนักงานแพ็กเปิดดู
  Task_Files: ['FileRowId', 'TaskId', 'FileId', 'ThumbFileId', 'Name', 'MimeType', 'Size', 'FileUrl',
    'UploadedById', 'UploadedByName', 'UploadedAt', 'Deleted', 'DeletedBy', 'DeletedAt', 'Kind', 'DocType'],
  // สินค้าที่พนักงานนำมาแพ็ก (1 แถว = 1 รายการสินค้า · BatchId = บันทึกครั้งเดียวกัน)
  // รูปโปรไฟล์พนักงาน (1 แถว = 1 คน · รูป JPEG ย่อ 224px เก็บเป็น data URL) — แต่ละคนเปลี่ยนได้เฉพาะรูปของตัวเอง
  Avatars: ['EmployeeId', 'Image', 'UpdatedAt', 'UpdatedBy'],
  Usage_Log: ['UsageId', 'BatchId', 'CreatedAt', 'EmployeeId', 'EmployeeName', 'Company', 'TaskId', 'CustomerName',
    'ProductCode', 'ProductName', 'Lot', 'Qty', 'Unit', 'Note', 'Status', 'CheckedBy', 'CheckedAt', 'CheckNote',
    'VoidBy', 'VoidAt', 'VoidReason', 'Kind'],
  // สต๊อกวัสดุแพ็ก (สติ๊กเกอร์ ขวด ฝา ซอง กล่อง …) — 1 แถว = 1 รายการ · Balance เปลี่ยนผ่านระบบเท่านั้น (ทุกครั้งมีแถวใน Stock_Log)
  Stock: ['ItemId', 'Category', 'Name', 'Size', 'Unit', 'Balance', 'MinStock', 'Active', 'Note',
    'CreatedAt', 'CreatedBy', 'UpdatedAt', 'UpdatedBy', 'Barcode'],
  // ความเคลื่อนไหวสต๊อกวัสดุแพ็ก — เพิ่มแถวอย่างเดียว ไม่แก้/ไม่ลบแถวเดิม · Qty มีเครื่องหมาย (− ใช้ / + รับเข้า) · Before/After = ยอดก่อน/หลัง
  Stock_Log: ['LogId', 'BatchId', 'Timestamp', 'EmployeeId', 'EmployeeName', 'Type', 'ItemId', 'Category', 'ItemName',
    'Size', 'Unit', 'Qty', 'Before', 'After', 'TaskId', 'RefLogId', 'Note'],
  // ข้อผิดพลาดจากหน้าเว็บ (ช่วยหาสาเหตุเมื่อเปิดระบบไม่ได้)
  Client_Log: ['Timestamp', 'Version', 'Stage', 'Message', 'Detail', 'UserAgent'],
  // เครื่องที่เปิดรับแจ้งเตือน (Web Push) — 1 แถว = 1 เบราว์เซอร์/มือถือ
  // เครื่องที่เข้าสู่ระบบค้างไว้ (เก็บเฉพาะค่าแฮชของ token) — ตั้ง Active = FALSE เพื่อให้เครื่องนั้นออกจากระบบ
  Device_Sessions: ['TokenHash', 'EmployeeId', 'EmployeeName', 'CreatedAt', 'LastSeenAt', 'UserAgent', 'Active', 'EndedAt', 'EndedBy'],
  Push_Subs: ['SubId', 'EmployeeId', 'EmployeeName', 'Endpoint', 'P256dh', 'Auth', 'Secret', 'UserAgent', 'CreatedAt', 'LastSentAt', 'LastStatus', 'Active']
};

const DEFAULT_SETTINGS = [
  ['APP_NAME', 'ระบบกระจายงานแพ็กสินค้า', 'ชื่อที่แสดงบนหน้าเว็บ'],
  ['PHOTO_FOLDER_ID', PHOTO_FOLDER_ID, 'ID โฟลเดอร์ Google Drive ที่เก็บรูปหลักฐาน (แต่ละงานจะมีโฟลเดอร์ย่อยของตัวเอง)'],
  ['REQUIRED_PHOTO_CATEGORIES', PHOTO_CATS.slice(0, 3).join(','), 'หมวดรูปที่บังคับก่อนกด "แพ็กเสร็จแล้ว" (คั่นด้วยจุลภาค) — หมวดอื่นแนบได้แต่ไม่บังคับ'],
  ['NOTIFY_EMAIL', 'FALSE', 'TRUE = ส่งอีเมลแจ้งเตือนถึงผู้ที่มีอีเมลในชีต Employees'],
  ['DONE_VISIBLE_DAYS', '7', 'จำนวนวันที่พนักงานยังเห็นงานที่แพ็กเสร็จแล้วในรายการของตน'],
  ['SHIPPED_VISIBLE_DAYS', '15', 'จำนวนวันที่พนักงานและพนักงานบัญชียังเห็นงานที่จัดส่งแล้ว (นับจากวันที่กดจัดส่ง) — เลยกำหนดจะซ่อนจากรายการงานแพ็ก (หัวหน้ายังค้นดูได้ในหน้าติดตามงาน)'],
  ['POLL_SECONDS', '30', 'ความถี่ (วินาที) ที่หน้าเว็บตรวจหางานใหม่และการแจ้งเตือน'],
  ['LIST_LIMIT', '300', 'จำนวนงานสูงสุดที่แสดงในหน้าติดตามงานต่อการค้นหาหนึ่งครั้ง'],
  ['STOCK_KEEPERS', 'E004', 'รหัสพนักงานที่เพิ่มรายการ / รับเข้า / ปรับยอด / แก้ไขวัสดุแพ็กได้ (คั่นด้วยจุลภาค เช่น E004,E002) — ว่าง = ผู้ดูแล หัวหน้างาน และพนักงานสต๊อก'] 
];

/* ============================== Web entry ============================== */

/** ชื่อแอปสำหรับหน้าแรก — อ่านจาก cache เท่านั้น ไม่เปิดชีต เพื่อให้หน้าเว็บขึ้นเร็วที่สุด */
function fastAppName_() {
  try {
    const c = CacheService.getScriptCache().get('settings');
    if (c) return JSON.parse(c).APP_NAME || DEFAULT_SETTINGS[0][1];
  } catch (e) { /* ใช้ชื่อตั้งต้น */ }
  return DEFAULT_SETTINGS[0][1];
}

function doGet(e) {
  if (e && e.parameter && e.parameter.diag) return diag_();
  const name = fastAppName_();
  const esc = function (s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  const html = PAGE_HTML.split('{{APP_NAME}}').join(esc(name))
    .split('{{APP_URL}}').join(esc(ScriptApp.getService().getUrl() || ''))
    .split('{{APP_VERSION}}').join(APP_VERSION);
  return HtmlService.createHtmlOutput(html)
    .setTitle(name)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

/** จุดเรียกใช้เดียวจากหน้าเว็บ — คืนค่าเป็น JSON string เสมอ */
function api(token, action, payload) {
  MEMO_ = {};
  try {
    payload = payload || {};
    if (action === 'clientLog') return ok_(clientLog_(payload));
    if (action === 'loginList') return ok_(loginList_());
    if (action === 'summary') return ok_(summary_());   // ตัวเลขสรุปสำหรับหน้า Dashboard (ไม่มีข้อความออเดอร์)
    if (action === 'pushPeek') return ok_(pushPeek_(payload));   // Service Worker รับข้อความแจ้งเตือน (ใช้รหัสลับประจำเครื่อง)
    if (action === 'login') {
      // เข้าสู่ระบบแล้วส่งข้อมูลตั้งต้นกลับไปในคำขอเดียว (ไม่ต้องเรียก bootstrap ซ้ำ ประหยัด ~2 วินาที)
      const res = login_(payload);
      try { res.boot = bootstrap_(auth_(res.token), payload); } catch (e) { /* หน้าเว็บจะเรียก bootstrap เอง */ }
      return ok_(res);
    }
    if (action === 'logout') {
      try { endSession_(token, 'ออกจากระบบ'); } catch (e) { console.warn('logout', e); }
      return ok_(true);
    }
    const fn = ACTIONS[action];
    if (!fn) throw err_('ไม่รู้จักคำสั่ง: ' + action);
    const user = auth_(token);
    return ok_(fn(user, payload));
  } catch (e) {
    console.warn(action, e && e.stack || e);
    return JSON.stringify({ ok: false, error: String(e && e.message || e), code: (e && e.code) || '' });
  }
}

/**
 * JSON API สำหรับ BSKO Warehouse — POST แบบ text/plain (ไม่มี CORS preflight)
 * body: { action, token, payload } → { ok, data } | { ok:false, error, code }
 */
function doPost(e) {
  let body = null;
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (x) { body = null; }
  const out = body && typeof body === 'object'
    ? api(body.token ? String(body.token) : null, String(body.action || ''), body.payload && typeof body.payload === 'object' ? body.payload : {})
    : JSON.stringify({ ok: false, error: 'รูปแบบข้อมูลไม่ถูกต้อง', code: 'BAD_REQUEST' });
  return ContentService.createTextOutput(out).setMimeType(ContentService.MimeType.JSON);
}

const ACTIONS = {
  bootstrap: bootstrap_,
  listTasks: listTasks_,
  getTask: getTask_,
  createTask: createTask_,
  acceptTask: acceptTask_,
  updateStatus: updateStatus_,
  editTask: editTask_,
  reassignTask: reassignTask_,
  cancelTask: cancelTask_,
  approveException: approveException_,
  setShipping: setShipping_,
  postMessage: postMessage_,
  setDocMode: setDocMode_,
  setAvatar: setAvatar_,
  avatars: avatars_,
  uploadPhoto: uploadPhoto_,
  deletePhoto: deletePhoto_,
  getThumbs: getThumbs_,
  getPhoto: getPhoto_,
  uploadAttachment: uploadAttachment_,
  deleteAttachment: deleteAttachment_,
  getAttachment: getAttachment_,
  pollEvents: pollEvents_,
  partners: partnersAll_,
  addUsage: addUsage_,
  listUsage: listUsage_,
  salesJobs: salesJobs_,
  checkUsage: checkUsage_,
  voidUsage: voidUsage_,
  listStock: listStock_,
  stockLog: stockLog_,
  useStock: useStock_,
  receiveStock: receiveStock_,
  adjustStock: adjustStock_,
  saveStockItem: saveStockItem_,
  undoStockUse: undoStockUse_,
  pushKey: pushKey_,
  pushSubscribe: pushSubscribe_,
  pushUnsubscribe: pushUnsubscribe_,
  pushTest: pushTest_,
  flushNotify: function () { return flushNotify_(); }
};

/* ============================== Diagnostics ============================== */

/** บันทึกข้อผิดพลาดจากหน้าเว็บลงชีต Client_Log (จำกัด 30 ครั้ง/นาที) */
function clientLog_(p) {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get('clog') || 0);
  if (n > 30) return false;
  cache.put('clog', String(n + 1), 60);
  ensureSheet_('Client_Log');
  append_('Client_Log', {
    Timestamp: now_(), Version: String(p.version || '').slice(0, 30), Stage: String(p.stage || '').slice(0, 80),
    Message: String(p.message || '').slice(0, 1000), Detail: String(p.detail || '').slice(0, 3000), UserAgent: String(p.ua || '').slice(0, 300)
  });
  return true;
}

/** เปิด .../exec?diag=1 เพื่อทดสอบระบบหลังบ้าน (ไม่แสดงข้อมูลออเดอร์ แสดงแค่จำนวนและเวลา) */
function diag_() {
  const out = { version: APP_VERSION, time: now_(), steps: [] };
  const step = function (name, fn) {
    const t0 = Date.now();
    try { const r = fn(); out.steps.push({ step: name, ok: true, ms: Date.now() - t0, result: r }); }
    catch (e) { out.steps.push({ step: name, ok: false, ms: Date.now() - t0, error: String(e && e.message || e) }); }
  };
  MEMO_ = {};
  step('openSpreadsheet', function () { return ss_().getName(); });
  step('sheets', function () { return ss_().getSheets().map(function (s) { return s.getName() + ':' + s.getLastRow(); }); });
  step('settings', function () { return Object.keys(settings_()).length + ' keys'; });
  step('employees', function () { return activeEmployees_().length + ' active'; });
  step('photoFolder', function () { return rootFolder_().getName(); });
  step('loginList', function () { return loginList_().length; });
  step('bootstrapAsManager', function () {
    const m = activeEmployees_().filter(function (x) { return x.role !== ROLE.PACKER; })[0];
    if (!m) return 'no manager';
    const b = bootstrap_(m, { filters: { status: 'open' } });
    return { mine: b.mine.length, board: b.board ? b.board.tasks.length : 0, jsonKB: Math.round(JSON.stringify(b).length / 1024) };
  });
  step('bootstrapAsPacker', function () {
    const p = activeEmployees_().filter(function (x) { return x.role === ROLE.PACKER; })[0];
    if (!p) return 'no packer';
    const b = bootstrap_(p, {});
    return { mine: b.mine.length, jsonKB: Math.round(JSON.stringify(b).length / 1024) };
  });
  out.ok = out.steps.every(function (s) { return s.ok; });
  return ContentService.createTextOutput(JSON.stringify(out, null, 2)).setMimeType(ContentService.MimeType.JSON);
}

/* ============================== Setup ============================== */

/**
 * รันครั้งแรกจากตัวแก้ไข Apps Script (เลือกฟังก์ชัน setup แล้วกด Run)
 * สร้างชีต/หัวตาราง/ค่าตั้งต้น/โฟลเดอร์รูป — รันซ้ำได้ ไม่ลบข้อมูลเดิม
 */
function setup() {
  const me = Session.getEffectiveUser().getEmail();
  if (!me || Session.getActiveUser().getEmail() !== me) throw new Error('setup ต้องรันจากตัวแก้ไข Apps Script โดยเจ้าของสคริปต์เท่านั้น');

  const ss = ss_();
  Object.keys(SCHEMA).forEach(function (name) {
    const sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sh.getMaxRows() < 1000) sh.insertRowsAfter(sh.getMaxRows(), 1000 - sh.getMaxRows());
    const lastCol = sh.getLastColumn();
    const headers = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
    while (headers.length && !headers[headers.length - 1]) headers.pop();
    SCHEMA[name].forEach(function (h) { if (headers.indexOf(h) < 0) headers.push(h); });
    if (sh.getMaxColumns() < headers.length) sh.insertColumnsAfter(sh.getMaxColumns(), headers.length - sh.getMaxColumns());
    sh.getRange(1, 1, 1, headers.length).setValues([headers])
      .setFontWeight('bold').setBackground('#0f766e').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    // เก็บทุกค่าเป็นข้อความ เพื่อไม่ให้ Sheets แปลงวันที่/ตัวเลข/สูตรเอง
    headers.forEach(function (h, i) {
      if (name === 'Employees' && h === 'Active') return;
      sh.getRange(2, i + 1, sh.getMaxRows() - 1, 1).setNumberFormat('@');
    });
  });

  // Employees — ตัวอย่างผู้ใช้ (แก้ชื่อ/PIN ในชีตได้ทันที PIN จะถูกเข้ารหัสอัตโนมัติเมื่อเข้าสู่ระบบครั้งแรก)
  const emp = table_('Employees');
  const activeCol = emp.headers.indexOf('Active') + 1;
  const roleCol = emp.headers.indexOf('Role') + 1;
  emp.sh.getRange(2, activeCol, 300, 1).insertCheckboxes();
  emp.sh.getRange(2, roleCol, 300, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(ROLE_NAMES, true).setAllowInvalid(true).build());
  if (!emp.rows.some(function (r) { return r.Name; })) {
    const seed = [
      ['E001', 'ผู้ดูแลระบบ', 'ผู้ดูแล', '111111'],
      ['E002', 'พนักงานสต๊อก', 'พนักงานสต๊อกสินค้า', '222222'],
      ['E003', 'พนักงานแพ็ก 1', 'พนักงานแพ็ก', '333333'],
      ['E004', 'พนักงานแพ็ก 2', 'พนักงานแพ็ก', '444444']
    ];
    seed.forEach(function (s, i) {
      const row = emp.headers.map(function (h) {
        return { EmployeeId: s[0], Name: s[1], Role: s[2], PIN: s[3], Active: true }[h];
      }).map(function (v) { return v === undefined ? '' : v; });
      emp.sh.getRange(2 + i, 1, 1, row.length).setValues([row]);
    });
  }

  // Settings — เพิ่มเฉพาะคีย์ที่ยังไม่มี
  const st = table_('Settings');
  const have = {};
  st.rows.forEach(function (r) { if (r.Key) have[String(r.Key).trim()] = r; });
  DEFAULT_SETTINGS.forEach(function (d) {
    if (!have[d[0]]) append_('Settings', { Key: d[0], Value: d[1], Description: d[2] });
  });
  CacheService.getScriptCache().remove('settings');

  // โฟลเดอร์รูปใน Google Drive (ผู้ใช้ดูรูปผ่านระบบที่ตรวจสิทธิ์เท่านั้น)
  const t = table_('Settings');
  const row = t.rows.filter(function (r) { return r.Key === 'PHOTO_FOLDER_ID'; })[0];
  const id = s_(row && row.Value).trim() || PHOTO_FOLDER_ID;
  let folder;
  try { folder = DriveApp.getFolderById(id); folder.getName(); } catch (e) {
    throw new Error('เปิดโฟลเดอร์รูป ' + id + ' ไม่ได้ — บัญชีที่รันสคริปต์ต้องมีสิทธิ์ "ผู้แก้ไข" ในโฟลเดอร์นี้');
  }
  if (s_(row.Value).trim() !== id) setCell_(t, row, 'Value', id);
  Logger.log('โฟลเดอร์เก็บรูป: ' + folder.getName() + ' — ' + folder.getUrl());
  CacheService.getScriptCache().remove('settings');
  CacheService.getScriptCache().remove('emps');
  Logger.log('setup เสร็จแล้ว — ตรวจชีต Employees เปลี่ยนชื่อและ PIN ก่อนใช้งานจริง จากนั้น Deploy เป็น Web app');
}

/* ============================== Sheet helpers ============================== */

/* ความเร็ว: อ่านแต่ละชีตครั้งเดียวต่อคำขอ (ล้างเมื่อเขียน/เข้า lock) */
let MEMO_ = {};
let SS_ = null;
function ss_() { return SS_ || (SS_ = SpreadsheetApp.openById(SPREADSHEET_ID)); }

function sheet_(name) {
  const key = 'sh:' + name;
  if (MEMO_[key]) return MEMO_[key];
  const sh = ss_().getSheetByName(name);
  if (!sh) throw err_('ไม่พบชีต "' + name + '" กรุณารันฟังก์ชัน setup ก่อน');
  return (MEMO_[key] = sh);
}

function table_(name) {
  const key = 'tb:' + name;
  if (MEMO_[key]) return MEMO_[key];
  return (MEMO_[key] = readTable_(name));
}

function readTable_(name) {
  const sh = sheet_(name);
  const values = sh.getDataRange().getValues();
  const headers = (values.shift() || []).map(String);
  const rows = values.map(function (r, i) {
    const o = { _row: i + 2, _raw: r };
    headers.forEach(function (h, j) { if (h) o[h] = r[j]; });
    return o;
  });
  return { sh: sh, headers: headers, rows: rows };
}

/** แปลงค่าก่อนเขียนลงเซลล์ข้อความ: ใส่ ' นำหน้าค่าที่ขึ้นต้นด้วย = + - @ เพื่อกันการตีความเป็นสูตร (อ่านกลับได้ค่าเดิม) */
function toCell_(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd HH:mm:ss');
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  const s = String(v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function append_(name, obj) {
  const sh = sheet_(name);
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  const row = headers.map(function (h) { return toCell_(obj[h]); });
  const r = sh.getLastRow() + 1;
  sh.getRange(r, 1, 1, row.length).setNumberFormat('@').setValues([row]);
  delete MEMO_['tb:' + name];
  if (name === 'Task_Status_Log') delete MEMO_.helpers;
  bumpRev_(name);
  if (name === 'Task_Status_Log') { try { CacheService.getScriptCache().put('logLast', String(r), 600); } catch (e) {} }
}

/* ---------- รุ่นข้อมูล (revision): เปลี่ยนทุกครั้งที่มีการบันทึกงาน/รูป/ไฟล์ → ใช้เป็นคีย์ cache ของข้อมูลที่อ่านบ่อย ---------- */
const REV_SHEETS = { Tasks: 1, Task_Photos: 1, Task_Files: 1, Task_Status_Log: 1, Usage_Log: 1 };
function rev_() {
  if (MEMO_.rev) return MEMO_.rev;
  const cache = CacheService.getScriptCache();
  let v = cache.get('rev');
  if (!v) { v = String(Date.now()); cache.put('rev', v, 21600); }
  return (MEMO_.rev = v);
}
function bumpRev_(name) {
  if (!REV_SHEETS[name]) return;
  const v = String(Date.now()) + Math.floor(Math.random() * 1000);
  try { CacheService.getScriptCache().put('rev', v, 21600); } catch (e) {}
  MEMO_.rev = v;
}
/* CacheService จำกัด 100KB ต่อคีย์ → แบ่งเป็นชิ้น (ภาษาไทย 3 ไบต์/ตัวอักษร → ชิ้นละ 30,000 ตัวอักษร) */
function cachePut_(key, obj, sec) {
  try {
    const s = JSON.stringify(obj), size = 30000, n = Math.ceil(s.length / size), map = {};
    if (n > 40) return;
    for (let i = 0; i < n; i++) map[key + ':' + i] = s.substr(i * size, size);
    map[key + ':n'] = String(n);
    CacheService.getScriptCache().putAll(map, sec);
  } catch (e) {}
}
function cacheGet_(key) {
  try {
    const cache = CacheService.getScriptCache();
    const n = Number(cache.get(key + ':n')); if (!n) return null;
    const keys = []; for (let i = 0; i < n; i++) keys.push(key + ':' + i);
    const got = cache.getAll(keys); let s = '';
    for (let j = 0; j < n; j++) { if (got[keys[j]] == null) return null; s += got[keys[j]]; }
    return JSON.parse(s);
  } catch (e) { return null; }
}

/** สร้างชีตพร้อมหัวตารางให้อัตโนมัติถ้ายังไม่มี (ไม่ต้องรัน setup ใหม่) */
function ensureSheet_(name) {
  if (MEMO_['ok:' + name]) return;
  const ss = ss_();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    const h = SCHEMA[name];
    sh.getRange(1, 1, 1, h.length).setValues([h]).setFontWeight('bold').setBackground('#0f766e').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    sh.getRange(2, 1, sh.getMaxRows() - 1, h.length).setNumberFormat('@');
    delete MEMO_['sh:' + name];
  }
  MEMO_['ok:' + name] = true;
}
function hasSheet_(name) {
  if (MEMO_['ok:' + name]) return true;
  const ok = !!ss_().getSheetByName(name);
  if (ok) MEMO_['ok:' + name] = true;
  return ok;
}

/** เพิ่มหัวคอลัมน์ที่ยังไม่มีให้อัตโนมัติ (ระบบเดิมที่ยังไม่ได้รัน setup ใหม่ก็ใช้ได้ทันที) */
function ensureHeader_(name, header) {
  const sh = sheet_(name);
  const lastCol = sh.getLastColumn();
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  if (headers.indexOf(header) >= 0) return;
  if (sh.getMaxColumns() <= lastCol) sh.insertColumnsAfter(lastCol, 1);
  sh.getRange(1, lastCol + 1).setValue(header).setFontWeight('bold').setBackground('#0f766e').setFontColor('#ffffff');
  sh.getRange(2, lastCol + 1, Math.max(sh.getMaxRows() - 1, 1), 1).setNumberFormat('@');
  delete MEMO_['tb:' + name];
}
/** หัวคอลัมน์นี้ตรวจแล้ว (จำใน cache 6 ชม.) — ไม่ต้องอ่านแถวหัวตารางทุกครั้งที่สั่งงาน/แก้งาน (เร็วขึ้น) */
function hdrKnown_(name, header) {
  const k = 'hdr:' + name + ':' + header;
  if (MEMO_[k]) return true;
  try { if (CacheService.getScriptCache().get(k)) { MEMO_[k] = true; return true; } } catch (e) {}
  return false;
}
function ensureHeaderOnce_(name, header) {
  if (hdrKnown_(name, header)) return;
  ensureHeader_(name, header);
  const k = 'hdr:' + name + ':' + header;
  MEMO_[k] = true;
  try { CacheService.getScriptCache().put(k, '1', 21600); } catch (e) {}
}

function save_(t, obj) {
  const row = t.headers.map(function (h, j) { return h ? toCell_(obj[h]) : obj._raw[j]; });
  t.sh.getRange(obj._row, 1, 1, row.length).setNumberFormat('@').setValues([row]);
  bumpRev_(t.sh.getName());
}

function setCell_(t, obj, col, val) {
  const c = t.headers.indexOf(col);
  if (c < 0 || !obj) return;
  t.sh.getRange(obj._row, c + 1).setValue(toCell_(val));
  obj[col] = val;
  bumpRev_(t.sh.getName());
}

function s_(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd HH:mm:ss');
  return String(v);
}
function truthy_(v) { return v === true || /^(true|ใช่|yes|y|1)$/i.test(String(v).trim()); }
function now_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'); }
function today_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function daysAgo_(n) { return Utilities.formatDate(new Date(Date.now() - n * 864e5), TZ, 'yyyy-MM-dd'); }
function newId_(prefix) {
  return prefix + Utilities.formatDate(new Date(), TZ, 'yyMMddHHmmss') + Math.random().toString(36).slice(2, 6).toUpperCase();
}
function ok_(data) { return JSON.stringify({ ok: true, data: data }); }
function err_(msg, code) { const e = new Error(msg); e.code = code || ''; return e; }

/**
 * กันการบันทึกซ้ำ (กดซ้ำ / ส่งคำขอเดิมซ้ำ): คำขอที่มี requestId เดิมของผู้ใช้เดียวกันภายใน 10 นาที
 * จะได้ผลลัพธ์เดิมกลับไปโดยไม่บันทึกซ้ำ — ระหว่างกำลังบันทึก คำขอซ้ำจะถูกปฏิเสธ
 */
function once_(user, p, fn) {
  const rid = String((p && p.requestId) || '').replace(/[^\w-]/g, '').slice(0, 64);
  if (!rid) return fn();
  const key = 'req_' + user.id + '_' + rid;
  const cache = CacheService.getScriptCache();
  const hit = cache.get(key);
  if (hit === '__pending__') throw err_('รายการนี้กำลังบันทึกอยู่ กรุณารอสักครู่', 'PENDING');
  if (hit) return JSON.parse(hit);
  cache.put(key, '__pending__', 120);
  let out;
  try { out = fn(); } catch (e) { cache.remove(key); throw e; }
  try { cache.put(key, JSON.stringify(out === undefined ? null : out), 600); } catch (e) { cache.remove(key); }
  return out;
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw err_('ระบบกำลังบันทึกข้อมูลของผู้อื่น กรุณาลองใหม่อีกครั้ง');
  // ข้อมูลที่อ่านก่อนเข้า lock อาจเก่า — อ่านใหม่ภายใน lock เสมอ
  Object.keys(MEMO_).forEach(function (k) { if (k.indexOf('tb:') === 0) delete MEMO_[k]; });
  try { return fn(); } finally { lock.releaseLock(); }
}

function settings_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('settings');
  if (hit) return JSON.parse(hit);
  const o = {};
  table_('Settings').rows.forEach(function (r) {
    if (r.Key) o[String(r.Key).trim()] = s_(r.Value).trim();
  });
  cache.put('settings', JSON.stringify(o), 300);
  return o;
}

function requiredCats_() {
  const v = settings_().REQUIRED_PHOTO_CATEGORIES;
  if (v === undefined) return PHOTO_CATS.slice();
  return String(v).split(',').map(function (x) { return x.trim(); })
    .filter(function (x) { return PHOTO_CATS.indexOf(x) >= 0; });
}

/* ============================== Auth ============================== */

function normRole_(v) {
  const s = String(v || '').toLowerCase();
  if (/account|บัญชี/.test(s)) return ROLE.ACCT;
  if (/admin|ผู้ดูแล/.test(s)) return ROLE.ADMIN;
  if (/super|หัวหน้า/.test(s)) return ROLE.SUP;
  if (/stock|สต๊อก|สต็อก|สต๊อค|สต็อค|คลัง/.test(s)) return ROLE.STOCK;
  if (/\bqc\b|qa|quality|คุณภาพ/.test(s)) return ROLE.QC;
  return ROLE.PACKER;
}

function empOut_(r) {
  return {
    id: s_(r.EmployeeId), name: s_(r.Name), role: normRole_(r.Role),
    email: s_(r.Email).trim(), lineUserId: s_(r.LineUserId).trim()
  };
}

/** รายชื่อพนักงานที่ใช้งานอยู่ — cache 2 นาที (แก้ชีต Employees แล้วมีผลภายใน 2 นาที หรือทันทีเมื่อมีคนเปิดหน้าเข้าสู่ระบบ) */
function activeEmployees_() {
  if (MEMO_.emps) return MEMO_.emps;
  const cache = CacheService.getScriptCache();
  const hit = cache.get('emps');
  if (hit) return (MEMO_.emps = JSON.parse(hit));
  const list = table_('Employees').rows
    .filter(function (r) { return r.EmployeeId && r.Name && truthy_(r.Active); })
    .map(empOut_);
  try { cache.put('emps', JSON.stringify(list), 300); } catch (e) { /* ใหญ่เกิน cache */ }
  return (MEMO_.emps = list);
}
function clearEmpCache_() { CacheService.getScriptCache().remove('emps'); delete MEMO_.emps; }

function hashPin_(pin, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|' + pin, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

function loginList_() {
  clearEmpCache_(); // หน้าเข้าสู่ระบบอ่านชีตสดเสมอ
  // สร้างรหัสพนักงานอัตโนมัติให้แถวที่ผู้ดูแลเพิ่มเฉพาะชื่อ
  let t = table_('Employees');
  if (t.rows.some(function (r) { return r.Name && !r.EmployeeId; })) {
    withLock_(function () {
      t = table_('Employees');
      t.rows.forEach(function (r) { if (r.Name && !r.EmployeeId) setCell_(t, r, 'EmployeeId', newId_('E')); });
    });
  }
  return t.rows
    .filter(function (r) { return r.EmployeeId && r.Name && truthy_(r.Active); })
    .map(function (r) { const e = empOut_(r); return { id: e.id, name: e.name, roleLabel: ROLE_LABEL[e.role] }; });
}

/**
 * ตรวจ PIN ของพนักงาน (Backend เท่านั้น) — นับครั้งที่ผิดต่อคน + รวมทั้งระบบ แล้วพัก 15 นาที · คืนแถวพนักงาน
 * ใช้ทั้งตอนเข้าสู่ระบบ และตอนยืนยันการทำรายการสำคัญ (เช่น ลบบันทึกการใช้สินค้า) · PIN ไม่ถูกบันทึกลงที่ใด
 */
function checkEmpPin_(id, pin) {
  id = String(id || ''); pin = String(pin == null ? '' : pin).trim();
  if (!id || !pin) throw err_('กรุณากรอก PIN', 'PIN_REQUIRED');
  const cache = CacheService.getScriptCache();
  const fk = 'fail_' + id;
  const fails = Number(cache.get(fk) || 0);
  if (fails >= 5) throw err_('กรอก PIN ผิดหลายครั้ง กรุณารอ 15 นาทีแล้วลองใหม่', 'PIN_LOCKED');
  // จำกัดรวมทั้งระบบ — กันการสุ่ม PIN ไล่ทีละชื่อ
  const gk = 'fail_all';
  const gfails = Number(cache.get(gk) || 0);
  if (gfails >= 30) throw err_('มีการกรอก PIN ผิดจำนวนมาก ระบบพักการเข้าสู่ระบบชั่วคราว 15 นาที', 'PIN_LOCKED');

  const t = table_('Employees');
  const r = t.rows.filter(function (x) { return s_(x.EmployeeId) === id && truthy_(x.Active); })[0];
  if (!r) throw err_('ไม่พบผู้ใช้งาน หรือบัญชีถูกปิดใช้งาน');
  const stored = s_(r.PIN).trim();
  if (!stored) throw err_('ยังไม่ได้ตั้ง PIN ให้ผู้ใช้นี้ กรุณาติดต่อผู้ดูแล');

  let good = false;
  if (stored.indexOf('h$') === 0) {
    const parts = stored.split('$');
    good = hashPin_(pin, parts[1]) === parts[2];
  } else {
    good = stored === pin;
    if (good) {
      const salt = Utilities.getUuid().slice(0, 8);
      setCell_(t, r, 'PIN', 'h$' + salt + '$' + hashPin_(pin, salt));
    }
  }
  if (!good) {
    cache.put(fk, String(fails + 1), 900);
    cache.put(gk, String(gfails + 1), 900);
    const left = 5 - (fails + 1);
    throw err_(left > 0 ? 'PIN ไม่ถูกต้อง (เหลือ ' + left + ' ครั้ง)' : 'กรอก PIN ผิดครบ 5 ครั้ง กรุณารอ 15 นาทีแล้วลองใหม่', left > 0 ? 'PIN_INVALID' : 'PIN_LOCKED');
  }
  cache.remove(fk);
  return { t: t, r: r };
}

/**
 * เข้าสู่ระบบค้างไว้ในแต่ละเครื่อง (ไม่หมดอายุ) — เพื่อให้แตะแจ้งเตือนแล้วเปิดงานได้ทันทีโดยไม่ต้องกรอก PIN ใหม่
 * - ชีต Device_Sessions เก็บเฉพาะ "ค่าแฮช" ของ token (ไม่เก็บ token จริง) — 1 แถว = 1 ครั้งที่เข้าสู่ระบบบนเครื่องหนึ่ง
 * - สิ้นสุดเมื่อ: กดออกจากระบบ · ผู้ดูแลตั้ง Active = FALSE ในชีตนี้ (มีผลภายใน 1 ชม.) · ปิดบัญชีพนักงาน (มีผลภายใน 5 นาที)
 * - งานสำคัญ (เช่น ลบบันทึก) ยังต้องกรอก PIN ทุกครั้งเหมือนเดิม
 */
function sessHash_(token) { return b64u_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'sess|' + String(token))); }

function login_(p) {
  const id = String(p.employeeId || '');
  const pin = String(p.pin || '').trim();
  if (!id || !pin) throw err_('กรุณาเลือกชื่อและกรอก PIN');
  const x = checkEmpPin_(id, pin);
  const cache = CacheService.getScriptCache();
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const now = now_();
  withLock_(function () {
    ensureSheet_('Device_Sessions');
    append_('Device_Sessions', {
      TokenHash: sessHash_(token), EmployeeId: id, EmployeeName: s_(x.r.Name), CreatedAt: now, LastSeenAt: now,
      UserAgent: String(p.ua || '').slice(0, 200), Active: 'TRUE', EndedAt: '', EndedBy: ''
    });
  });
  cache.put('sess_' + token, id, SESSION_CHECK_SECONDS);
  setCell_(x.t, x.r, 'LastLoginAt', now);
  return { token: token };
}

function auth_(token) {
  if (!token) throw err_('กรุณาเข้าสู่ระบบ', 'AUTH');
  const cache = CacheService.getScriptCache();
  let id = cache.get('sess_' + token);
  if (!id) {
    // ไม่อยู่ใน cache (ครบ 1 ชม. หรือ cache ถูกล้าง) → ตรวจกับชีต แล้วจำไว้อีก 1 ชม.
    const row = hasSheet_('Device_Sessions') && table_('Device_Sessions').rows.filter(function (r) { return s_(r.TokenHash) === sessHash_(token); })[0];
    if (!row || !truthy_(row.Active)) throw err_('หมดเวลาการใช้งาน กรุณาเข้าสู่ระบบใหม่', 'AUTH');
    id = s_(row.EmployeeId);
    try { setCell_(table_('Device_Sessions'), row, 'LastSeenAt', now_()); } catch (e) { console.warn('sess seen', e); }
    cache.put('sess_' + token, id, SESSION_CHECK_SECONDS);
  }
  const e = activeEmployees_().filter(function (x) { return x.id === id; })[0];
  if (!e) {
    cache.remove('sess_' + token);
    endSession_(token, 'บัญชีถูกปิดใช้งาน');
    throw err_('บัญชีนี้ถูกปิดใช้งาน', 'AUTH');
  }
  return e;
}

/** ออกจากระบบ / ยกเลิกการเข้าสู่ระบบของเครื่องนี้ */
function endSession_(token, by) {
  if (!token) return;
  CacheService.getScriptCache().remove('sess_' + token);
  if (!hasSheet_('Device_Sessions')) return;
  withLock_(function () {
    const t = table_('Device_Sessions');
    const h = sessHash_(token);
    t.rows.forEach(function (r) {
      if (s_(r.TokenHash) !== h || !truthy_(r.Active)) return;
      r.Active = 'FALSE'; r.EndedAt = now_(); r.EndedBy = String(by || '').slice(0, 80);
      save_(t, r);
    });
  });
}

/**
 * สิทธิ์ตามตำแหน่งจริง
 *  - ผู้ดูแล / หัวหน้างาน / พนักงานสต๊อกสินค้า = ผู้สั่งงาน (isMgr_): สั่งงาน แก้ไข/ยกเลิกงาน จัดส่ง ไฟล์แนบ
 *    และเป็นผู้ตัดสต๊อก — ตรวจ "บันทึกการใช้สินค้า"
 *  - ควบคุมคุณภาพ: ดูภาพรวมงานทั้งหมด ตรวจรูปหลักฐาน (ลบรูปที่ไม่ผ่าน) และเปลี่ยนสถานะ/ตีกลับงานได้
 *  - พนักงานแพ็ก: เริ่มงาน/ช่วยทำงาน แนบรูป และบันทึกการใช้สินค้า
 */
function isMgr_(user) { return user.role === ROLE.ADMIN || user.role === ROLE.SUP || user.role === ROLE.STOCK; }
function isQc_(user) { return user.role === ROLE.QC; }
/** ผู้ดูแลงานในภาพรวม (เห็นบอร์ด · ตรวจคุณภาพ) = ผู้สั่งงาน + ควบคุมคุณภาพ */
function isOffice_(user) { return isMgr_(user) || isQc_(user); }
function requireMgr_(user) { if (!isMgr_(user)) throw err_('เฉพาะผู้ดูแลหรือพนักงานสต๊อกสินค้าเท่านั้น'); }
function requireOffice_(user) { if (!isOffice_(user)) throw err_('เฉพาะผู้ดูแล พนักงานสต๊อกสินค้า หรือควบคุมคุณภาพเท่านั้น'); }
/** ผู้ดูแลสต๊อกวัสดุแพ็ก (เพิ่มรายการ · รับเข้า · ปรับยอด · แก้ไข) = รหัสพนักงานในค่า STOCK_KEEPERS ของชีต Settings
 *  ไม่มีค่าในชีต = ใช้ค่าเริ่มต้นใน DEFAULT_SETTINGS · ตั้งเป็นค่าว่าง = ผู้ดูแล / หัวหน้างาน / พนักงานสต๊อก ตามเดิม */
function stockKeepers_() {
  let v = settings_().STOCK_KEEPERS;
  if (v === undefined) v = DEFAULT_SETTINGS.filter(function (x) { return x[0] === 'STOCK_KEEPERS'; })[0][1];
  return String(v || '').split(/[,\s]+/).map(function (x) { return x.trim().toUpperCase(); }).filter(String);
}
function isStockKeeper_(user) {
  const ks = stockKeepers_();
  return ks.length ? ks.indexOf(String(user.id || '').toUpperCase()) >= 0 : isMgr_(user);
}
function requireStockKeeper_(user) {
  if (!isStockKeeper_(user)) throw err_('เพิ่ม / รับเข้า / ปรับยอดวัสดุแพ็ก ได้เฉพาะผู้ดูแลสต๊อกวัสดุ (ตั้งในชีต Settings: STOCK_KEEPERS)');
}
/** งานส่วนกลาง: ทุกคนเห็นทุกงาน และช่วยกันทำ/แนบรูปได้ทุกงานที่เริ่มแล้วและยังไม่เสร็จ */
function canSee_(user, r) { return !isAcct_(user) || (s_(r.Status) === ST.PACKED && packedVisible_(r, daysAgo_(shippedDays_()))); }
/** พนักงานบัญชี — เห็นเฉพาะงานที่แพ็กเสร็จแล้ว (canSee_) · แนบเอกสารบัญชี · ส่งข้อความถึงพนักงานแพ็ก · ไม่ทำงานแพ็ก */
function isAcct_(user) { return user.role === ROLE.ACCT; }
function requireNotAcct_(user) { if (isAcct_(user)) throw err_('พนักงานบัญชีไม่มีสิทธิ์ทำรายการนี้'); }
/** แนบเอกสารบัญชี / ส่งข้อความถึงพนักงานแพ็ก = พนักงานบัญชี + ผู้สั่งงาน */
function canDoc_(user) { return isAcct_(user) || isMgr_(user); }
/** บันทึกว่าจัดส่งแล้ว = ทุกคนยกเว้นพนักงานบัญชี (พนักงานแพ็กทุกคนกดได้) */
function canShip_(user) { return !isAcct_(user); }
/** เอกสารบัญชีแก้ได้เฉพาะช่วง "แพ็กเสร็จแล้ว · ยังไม่จัดส่ง" — จัดส่งแล้ว = ล็อก (แนบ/ลบ/เลือกไม่แนบ/ส่งข้อความไม่ได้) */
function docOpen_(r) { return s_(r.Status) === ST.PACKED && (s_(r.ShippingStatus) || SHIP.NO) !== SHIP.YES; }
const DOC_MODE_NONE = 'NONE';
function canUpload_(user, r) {
  const st = s_(r.Status);
  if (st === ST.CANCELLED || isAcct_(user)) return false;
  if (isOffice_(user)) return true;
  return st !== ST.WAITING && st !== ST.PACKED;
}

/* ============================== Data shaping ============================== */

function photoIndex_() {
  const counts = {};
  table_('Task_Photos').rows.forEach(function (p) {
    if (!p.TaskId || truthy_(p.Deleted)) return;
    const c = counts[p.TaskId] || (counts[p.TaskId] = {});
    c[p.Category] = (c[p.Category] || 0) + 1;
  });
  return counts;
}

/** จำนวนไฟล์แนบจากผู้สั่งงานต่องาน */
function fileIndex_() {
  const counts = {};
  if (!hasSheet_('Task_Files')) return counts;
  table_('Task_Files').rows.forEach(function (f) {
    if (f.TaskId && !truthy_(f.Deleted) && s_(f.Kind) !== DOC_KIND) counts[f.TaskId] = (counts[f.TaskId] || 0) + 1;
  });
  return counts;
}
/** จำนวนเอกสารบัญชี (บิล / อินวอยซ์ …) ต่องาน */
function docIndex_() {
  const counts = {};
  if (!hasSheet_('Task_Files')) return counts;
  table_('Task_Files').rows.forEach(function (f) {
    if (f.TaskId && !truthy_(f.Deleted) && s_(f.Kind) === DOC_KIND) counts[f.TaskId] = (counts[f.TaskId] || 0) + 1;
  });
  return counts;
}

function isOverdue_(r, today) {
  const due = s_(r.DueDate).slice(0, 10);
  const st = s_(r.Status);
  return !!due && st !== ST.PACKED && st !== ST.CANCELLED && today > due;
}

function taskOut_(r, ctx, full) {
  const counts = ctx.counts[r.TaskId] || {};
  const missing = ctx.required.filter(function (c) { return !counts[c]; });
  const raw = s_(r.RawText);
  return {
    id: s_(r.TaskId), company: s_(r.Company), createdAt: s_(r.CreatedAt), createdById: s_(r.CreatedById), createdByName: s_(r.CreatedByName),
    assigneeId: s_(r.AssigneeId), assigneeName: s_(r.AssigneeName),
    rawText: full ? raw : raw.slice(0, 600), truncated: !full && raw.length > 600,
    priority: s_(r.Priority) || 'ปกติ', dueDate: s_(r.DueDate).slice(0, 10), note: s_(r.Note),
    status: s_(r.Status), statusAt: s_(r.StatusUpdatedAt), statusBy: s_(r.StatusUpdatedBy),
    acceptedAt: s_(r.AcceptedAt), packedAt: s_(r.PackedAt), problemNote: s_(r.ProblemNote),
    shipping: s_(r.ShippingStatus) || SHIP.NO, shippedAt: s_(r.ShippedAt), shippedBy: s_(r.ShippedBy), shippedById: s_(r.ShippedById),
    msg: s_(r.MsgText) ? { text: s_(r.MsgText), at: s_(r.MsgAt), by: s_(r.MsgBy) } : null,
    docCount: (ctx.docs && ctx.docs[r.TaskId]) || 0,
    docMode: s_(r.DocMode), docModeAt: s_(r.DocModeAt), docModeBy: s_(r.DocModeBy),
    exceptionReason: s_(r.ExceptionReason), exceptionBy: s_(r.ExceptionBy), exceptionAt: s_(r.ExceptionAt),
    cancelReason: s_(r.CancelReason), updatedAt: s_(r.UpdatedAt), version: Number(r.Version) || 1,
    photoCounts: counts, missing: missing, overdue: isOverdue_(r, ctx.today),
    attachCount: (ctx.files && ctx.files[r.TaskId]) || 0,
    customerCode: s_(r.CustomerCode), customerName: s_(r.CustomerName), salesPerson: s_(r.SalesPerson),
    customerAddress: s_(r.CustomerAddress),
    helpers: helpersOf_(r, ctx.helpers)
  };
}

/** ผู้ร่วมทำงานต่องาน (จากประวัติ) — taskId → [{id, name}] เรียงตามลำดับที่เข้ามาช่วย */
function helperIndex_() {
  if (MEMO_.helpers) return MEMO_.helpers;
  const idx = {};
  table_('Task_Status_Log').rows.forEach(function (l) {
    if (!l.TaskId || !HELP_ACTIONS[s_(l.Action)] || !s_(l.ActorId)) return;
    const list = idx[l.TaskId] || (idx[l.TaskId] = []);
    if (!list.some(function (x) { return x.id === s_(l.ActorId); })) list.push({ id: s_(l.ActorId), name: s_(l.ActorName) });
  });
  return (MEMO_.helpers = idx);
}
function helpersOf_(r, idx) {
  const list = ((idx && idx[r.TaskId]) || []).slice();
  // งานเดิมที่เคยระบุผู้รับผิดชอบ → นับเป็นผู้ร่วมทำงานด้วย
  const aid = s_(r.AssigneeId);
  if (aid && !list.some(function (x) { return x.id === aid; })) list.unshift({ id: aid, name: s_(r.AssigneeName) });
  return list;
}

function ctx_() { return { counts: photoIndex_(), files: fileIndex_(), docs: docIndex_(), helpers: helperIndex_(), required: requiredCats_(), today: today_() }; }

function findTask_(t, id) {
  const r = t.rows.filter(function (x) { return s_(x.TaskId) === String(id || ''); })[0];
  if (!r) throw err_('ไม่พบงานนี้ (อาจถูกลบออกจากชีต)');
  return r;
}

function log_(taskId, user, action, from, to, assignee, detail) {
  append_('Task_Status_Log', {
    LogId: newId_('L'), TaskId: taskId, Timestamp: now_(), ActorId: user.id, ActorName: user.name,
    Action: action, FromStatus: from || '', ToStatus: to || '',
    // 1 เซลล์เก็บได้ไม่เกิน 50,000 ตัวอักษร (เช่น ข้อความเดิมตอนแก้ไขงานยาว ๆ)
    AssigneeId: assignee ? assignee.id : '', AssigneeName: assignee ? assignee.name : '', Detail: String(detail || '').slice(0, MAX_TEXT)
  });
}

/** อ่าน-แก้-เขียนงานภายใต้ lock พร้อมตรวจ version กันข้อมูลชนกัน */
function mutateTask_(user, p, fn) {
  return withLock_(function () {
    const t = table_('Tasks');
    const r = findTask_(t, p.taskId);
    if (!canSee_(user, r)) throw err_('คุณไม่มีสิทธิ์ในงานนี้');
    if (p.version !== undefined && p.version !== null && p.version !== '' &&
        Number(p.version) !== (Number(r.Version) || 1)) {
      throw err_('งานนี้เพิ่งถูกแก้ไขโดยผู้อื่น ระบบโหลดข้อมูลล่าสุดให้แล้ว กรุณาตรวจสอบอีกครั้ง', 'CONFLICT');
    }
    const result = fn(r, t) || {};
    r.Version = (Number(r.Version) || 1) + 1;
    r.UpdatedAt = now_();
    save_(t, r);
    return result;
  });
}

/* ============================== Actions ============================== */

/** โหลดครั้งเดียวได้ครบ: ค่าตั้งต้น + งานของฉัน + ภาพรวม (ลดการเรียกเซิร์ฟเวอร์ตอนเปิดแอป) */
function bootstrap_(user, p) {
  const st = settings_();
  const out = {
    user: { id: user.id, name: user.name, role: user.role, roleLabel: ROLE_LABEL[user.role], can: { send: isMgr_(user), office: isOffice_(user), checkUsage: isMgr_(user), qc: isOffice_(user), acct: isAcct_(user), doc: canDoc_(user), ship: canShip_(user) } },
    docTypes: DOC_TYPES, acctDays: acctDays_(), shippedDays: shippedDays_(),
    appName: st.APP_NAME || DEFAULT_SETTINGS[0][1], version: APP_VERSION,
    statuses: ST, workflow: WORKFLOW, workStatuses: WORK_STATUSES, inProgress: IN_PROGRESS,
    priorities: PRIORITIES, salesPeople: SALES_PEOPLE, ship: SHIP, photoCats: PHOTO_CATS, required: requiredCats_(), companies: COMPANIES,
    avatarRev: avatarRev_(),
    pollSeconds: Math.max(15, Number(st.POLL_SECONDS) || 30),
    doneDays: Number(st.DONE_VISIBLE_DAYS) || 7,
    employees: []
  };
  if (isOffice_(user)) {
    out.employees = empsOpen_();
    out.board = listTasks_(user, (p && p.filters) || { status: 'open' });
  }
  out.mine = listTasks_(user, { mine: true }).tasks;
  return out;
}

/** รายชื่อพนักงาน + จำนวนงานค้างต่อคน — cache ตามรุ่นข้อมูล */
function empsOpen_() {
  const key = 'eo:' + rev_();
  const hit = cacheGet_(key);
  if (hit) return hit;
  const open = {};
  table_('Tasks').rows.forEach(function (r) {
    const s = s_(r.Status);
    if (r.TaskId && s !== ST.PACKED && s !== ST.CANCELLED) open[r.AssigneeId] = (open[r.AssigneeId] || 0) + 1;
  });
  const out = activeEmployees_().map(function (e) {
    return { id: e.id, name: e.name, role: e.role, roleLabel: ROLE_LABEL[e.role], openCount: open[e.id] || 0 };
  });
  cachePut_(key, out, 300);
  return out;
}

/** คีย์ cache สั้น ๆ จากเงื่อนไขค้นหา (คีย์ CacheService ยาวได้ไม่เกิน 250 ตัวอักษร) */
function hashKey_(obj) {
  const b = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(obj || {}), Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(b).replace(/=+$/, '');
}

function matchStatus_(o, key) {
  switch (key) {
    case '': return o.status !== ST.CANCELLED;
    case 'open': return o.status !== ST.PACKED && o.status !== ST.CANCELLED;
    case 'waiting': return o.status === ST.WAITING;
    case 'inprogress': return IN_PROGRESS.indexOf(o.status) >= 0;
    case 'packed': return o.status === ST.PACKED;
    case 'shipped': return o.status === ST.PACKED && o.shipping === SHIP.YES;
    case 'problem': return o.status === ST.PROBLEM;
    case 'overdue': return o.overdue;
    case 'cancelled': return o.status === ST.CANCELLED;
    default: return o.status === key;
  }
}

/** พนักงานบัญชีเห็นงานที่แพ็กเสร็จย้อนหลังกี่วัน (ตั้งได้ในชีต Settings: ACCT_VISIBLE_DAYS · ค่าเริ่มต้น 60) */
function acctDays_() { return Number(settings_().ACCT_VISIBLE_DAYS) || 60; }

/** งานที่จัดส่งแล้วยังแสดงในรายการงานแพ็ก (พนักงาน + บัญชี) กี่วันนับจากวันที่กดจัดส่ง — Settings: SHIPPED_VISIBLE_DAYS (ค่าเริ่มต้น 15) */
function shippedDays_() { return Number(settings_().SHIPPED_VISIBLE_DAYS) || 15; }
/** งานแพ็กเสร็จ: ยังไม่จัดส่ง = แสดงเสมอ (ต้องรอกดจัดส่ง) · จัดส่งแล้ว = แสดงถึง SHIPPED_VISIBLE_DAYS วันหลังจัดส่ง แล้วซ่อน */
function packedVisible_(r, shipCut) {
  if ((s_(r.ShippingStatus) || SHIP.NO) !== SHIP.YES) return true;
  return (s_(r.ShippedAt) || s_(r.PackedAt)).slice(0, 10) >= shipCut;
}

function listTasks_(user, f) {
  // พนักงานบัญชี: เฉพาะงานที่แพ็กเสร็จแล้ว (ยังไม่จัดส่ง + จัดส่งแล้วไม่เกิน SHIPPED_VISIBLE_DAYS วัน) — ทุกคนในตำแหน่งนี้เห็นเหมือนกัน
  if (isAcct_(user)) {
    const akey = 'acct:' + rev_() + ':' + today_();
    const ahit = cacheGet_(akey);
    if (ahit) return ahit;
    const actx = ctx_();
    const ashipCut = daysAgo_(shippedDays_());
    const atasks = table_('Tasks').rows.filter(function (r) {
      return r.TaskId && s_(r.Status) === ST.PACKED && packedVisible_(r, ashipCut);
    }).map(function (r) { return taskOut_(r, actx, false); });
    const aout = { tasks: atasks };
    cachePut_(akey, aout, 120);
    return aout;
  }
  // หน้างานแพ็ก:ทุกคนเห็นออเดอร์ทั้งหมดที่ยังไม่ยกเลิก (งานที่แพ็กเสร็จแล้วแสดงย้อนหลัง DONE_VISIBLE_DAYS วัน)
  // รายการนี้เหมือนกันทุกคน → เก็บ cache ตามรุ่นข้อมูล (เปิดแอปพร้อมกันหลายเครื่องไม่ต้องอ่านชีตซ้ำ)
  if (!isOffice_(user) || f.mine) {
    const key = 'mine:' + rev_() + ':' + today_();
    const hit = cacheGet_(key);
    if (hit) return hit;
    const ctx0 = ctx_();
    const shipCut = daysAgo_(shippedDays_());
    const tasks = table_('Tasks').rows.filter(function (r) {
      if (!r.TaskId) return false;
      const st = s_(r.Status);
      if (st === ST.CANCELLED) return false;
      return st !== ST.PACKED || packedVisible_(r, shipCut);
    }).map(function (r) { return taskOut_(r, ctx0, false); });
    const out = { tasks: tasks };
    cachePut_(key, out, 120);
    return out;
  }

  // หน้าติดตามงาน (หัวหน้า): cache ตามรุ่นข้อมูล + เงื่อนไขค้นหา — เปลี่ยนตัวกรองกลับไปมา/เปิดหลายเครื่องไม่ต้องอ่านชีตซ้ำ
  const fkey = { q: f.q || '', a: f.assigneeId || '', s: f.status || '', df: f.dateFrom || '', dt: f.dateTo || '', sh: f.shipping || '', c: f.company || '', sp: f.sales || '' };
  const bkey = 'board:' + rev_() + ':' + today_() + ':' + hashKey_(fkey);
  const bhit = cacheGet_(bkey);
  if (bhit) return bhit;
  const res = listBoard_(f);
  cachePut_(bkey, res, 120);
  return res;
}

function listBoard_(f) {
  const ctx = ctx_();
  const all = table_('Tasks').rows.filter(function (r) { return r.TaskId; });

  const q = String(f.q || '').trim().toLowerCase();
  const from = String(f.dateFrom || ''), to = String(f.dateTo || '');
  const company = COMPANIES.indexOf(f.company) >= 0 ? f.company : '';
  const base0 = all.filter(function (r) {
    const d = s_(r.CreatedAt).slice(0, 10);
    if (from && d < from) return false;
    if (to && d > to) return false;
    if (f.shipping && (s_(r.ShippingStatus) || SHIP.NO) !== f.shipping) return false;
    if (f.sales && (f.sales === '-' ? s_(r.SalesPerson) : s_(r.SalesPerson) !== f.sales)) return false;
    if (q) {
      const hay = [r.RawText, r.Note, r.AssigneeName, r.CreatedByName, r.ProblemNote, r.Status, r.Company, r.CustomerName, r.CustomerCode, r.SalesPerson, r.CustomerAddress]
        .map(s_).join('\n').toLowerCase() + '\n' + helpersOf_(r, ctx.helpers).map(function (h) { return h.name; }).join('\n').toLowerCase();
      if (hay.indexOf(q) < 0) return false;
    }
    return true;
  }).map(function (r) { return taskOut_(r, ctx, false); })
    // ตัวกรองพนักงาน = งานที่คนนั้นร่วมทำ · POOL_ID = งานที่ยังไม่มีใครเริ่ม
    .filter(function (o) {
      if (f.assigneeId === POOL_ID) return !o.helpers.length;
      if (f.assigneeId) return o.helpers.some(function (h) { return h.id === f.assigneeId; });
      return true;
    });

  // สรุปแยกบริษัท (ไม่ขึ้นกับบริษัทที่เลือก เพื่อให้เห็นภาพรวมทุกบริษัทเสมอ)
  const byCompany = COMPANIES.map(function (c) { return { code: c, total: 0, open: 0, problem: 0, packed: 0 }; });
  base0.forEach(function (o) {
    const c = byCompany[COMPANIES.indexOf(o.company)];
    if (!c || o.status === ST.CANCELLED) return;
    c.total++;
    if (o.status === ST.PACKED) c.packed++; else c.open++;
    if (o.status === ST.PROBLEM) c.problem++;
  });
  const base = company ? base0.filter(function (o) { return o.company === company; }) : base0;

  const sum = { total: 0, waiting: 0, inprogress: 0, packed: 0, shipped: 0, problem: 0, overdue: 0, cancelled: 0 };
  const byEmp = {};
  base.forEach(function (o) {
    if (o.status === ST.CANCELLED) { sum.cancelled++; return; }
    sum.total++;
    ['waiting', 'inprogress', 'packed', 'shipped', 'problem', 'overdue'].forEach(function (k) { if (matchStatus_(o, k)) sum[k]++; });
    // การมีส่วนร่วมรายบุคคล: 1 งานนับให้ทุกคนที่ช่วยกันทำ
    const people = o.helpers.length ? o.helpers : [{ id: POOL_ID, name: 'ยังไม่มีคนเริ่ม' }];
    people.forEach(function (h) {
      const e = byEmp[h.id] || (byEmp[h.id] = { id: h.id, name: h.name, total: 0, waiting: 0, inprogress: 0, packed: 0, problem: 0, overdue: 0 });
      e.total++;
      ['waiting', 'inprogress', 'packed', 'problem', 'overdue'].forEach(function (k) { if (matchStatus_(o, k)) e[k]++; });
    });
  });

  const limit = Number(settings_().LIST_LIMIT) || 300;
  const list = base.filter(function (o) { return matchStatus_(o, f.status || ''); })
    .sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0; });
  return {
    summary: sum, byCompany: byCompany,
    byEmployee: Object.keys(byEmp).map(function (k) { return byEmp[k]; })
      .sort(function (a, b) { return b.total - a.total; }),
    matched: list.length,
    tasks: list.slice(0, limit)
  };
}

/** รายละเอียดงาน — cache ตามรุ่นข้อมูล + ผู้ใช้ (สิทธิ์ลบรูป/อัปโหลดต่างกันตามผู้ใช้) · รูปย่อดึงจาก cache ทุกครั้ง */
function getTask_(user, p) {
  const key = 'gt:' + rev_() + ':' + user.id + ':' + String(p.taskId || '');
  let out = cacheGet_(key);
  if (!out) { out = getTaskFresh_(user, p); cachePut_(key, out, 300); }
  const ids = out.photos.map(function (x) { return x.id; })
    .concat(out.files.filter(function (f) { return f.isImage; }).map(function (f) { return f.id; }));
  const thumbs = {};
  if (ids.length) {
    const hits = CacheService.getScriptCache().getAll(ids.map(function (id) { return 'th_' + id; }));
    ids.forEach(function (id) { if (hits['th_' + id]) thumbs[id] = hits['th_' + id]; });
  }
  out.thumbs = thumbs;
  return out;
}

function getTaskFresh_(user, p) {
  const r = findTask_(table_('Tasks'), p.taskId);
  if (!canSee_(user, r)) throw err_('คุณไม่มีสิทธิ์ดูงานนี้');
  const st = s_(r.Status);
  const photos = table_('Task_Photos').rows
    .filter(function (x) { return s_(x.TaskId) === s_(r.TaskId) && !truthy_(x.Deleted); })
    .map(function (x) {
      const mine = s_(x.UploadedById) === user.id;
      return {
        id: s_(x.PhotoId), category: s_(x.Category), uploadedById: s_(x.UploadedById),
        uploadedByName: s_(x.UploadedByName), uploadedAt: s_(x.UploadedAt),
        canDelete: st !== ST.CANCELLED && (isOffice_(user) || (mine && st !== ST.PACKED))
      };
    });
  const counts = {};
  photos.forEach(function (x) { counts[x.category] = (counts[x.category] || 0) + 1; });
  const c = { counts: {}, required: requiredCats_(), today: today_(), helpers: helperIndex_() };
  c.counts[r.TaskId] = counts;
  const log = table_('Task_Status_Log').rows
    .filter(function (x) { return s_(x.TaskId) === s_(r.TaskId); })
    .map(function (x) {
      return {
        at: s_(x.Timestamp), actor: s_(x.ActorName), action: s_(x.Action), from: s_(x.FromStatus),
        to: s_(x.ToStatus), assignee: s_(x.AssigneeName), detail: s_(x.Detail)
      };
    });
  const all = attachmentsOf_(s_(r.TaskId)).map(function (f) { return fileOut_(f, user, r); });
  const files = all.filter(function (f) { return f.kind !== DOC_KIND; });
  const docs = all.filter(function (f) { return f.kind === DOC_KIND; });
  c.files = {}; c.files[r.TaskId] = files.length;
  c.docs = {}; c.docs[r.TaskId] = docs.length;
  const packed = st === ST.PACKED;
  // รูปย่อแนบใน getTask_ จาก cache (ไม่อ่าน Drive) — ที่เหลือหน้าเว็บค่อยขอผ่าน getThumbs
  return {
    task: taskOut_(r, c, true), photos: photos, files: files, docs: docs, log: log,
    usage: usageRows_().filter(function (u) { return s_(u.TaskId) === s_(r.TaskId); }).map(function (u) { return usageOut_(u, user); }),
    canUpload: canUpload_(user, r), canAttach: isMgr_(user) && st !== ST.CANCELLED,
    canDoc: canDoc_(user) && docOpen_(r), canMsg: canDoc_(user) && docOpen_(r),
    canShip: canShip_(user) && packed && (s_(r.ShippingStatus) || SHIP.NO) !== SHIP.YES,
    canUnship: packed && (s_(r.ShippingStatus) || SHIP.NO) === SHIP.YES && (isMgr_(user) || (canShip_(user) && s_(r.ShippedById) === user.id)),
    thumbs: {}
  };
}

/* ============================== Attachments (ไฟล์แนบจากผู้สั่งงาน) ============================== */

function attachmentsOf_(taskId) {
  if (!hasSheet_('Task_Files')) return [];
  return table_('Task_Files').rows.filter(function (f) { return s_(f.TaskId) === taskId && !truthy_(f.Deleted); });
}
function fileOut_(f, user, r) {
  const mime = s_(f.MimeType);
  return {
    id: s_(f.FileRowId), name: s_(f.Name), mime: mime, size: Number(f.Size) || 0,
    isImage: /^image\//.test(mime) && !!s_(f.ThumbFileId),
    uploadedByName: s_(f.UploadedByName), uploadedAt: s_(f.UploadedAt),
    kind: s_(f.Kind), docType: s_(f.DocType),
    canDelete: canDeleteFile_(user, f, r)
  };
}
/** ลบไฟล์: ผู้สั่งงานลบได้ทุกไฟล์ · พนักงานบัญชีลบได้เฉพาะเอกสารบัญชีที่ตัวเองแนบ */
function canDeleteFile_(user, f, r) {
  if (s_(r.Status) === ST.CANCELLED) return false;
  if (s_(f.Kind) === DOC_KIND && !docOpen_(r)) return false;   // จัดส่งแล้ว → เอกสารบัญชีล็อก
  if (isMgr_(user)) return true;
  return isAcct_(user) && s_(f.Kind) === DOC_KIND && s_(f.UploadedById) === user.id;
}
function parseAnyDataUrl_(s, name, max) {
  const m = /^data:([^;,]*)(;base64)?,([\s\S]*)$/.exec(String(s || ''));
  if (!m || !m[2]) throw err_('ไฟล์ไม่ถูกต้อง');
  const bytes = Utilities.base64Decode(m[3]);
  if (bytes.length > max) throw err_('ไฟล์ "' + name + '" ใหญ่เกิน ' + Math.round(max / 1048576) + ' MB');
  return Utilities.newBlob(bytes, m[1] || 'application/octet-stream', name);
}
/** โฟลเดอร์ Drive ของงาน (สร้างครั้งแรกที่มีการแนบ) */
function taskFolder_(taskId) {
  return withLock_(function () {
    const t = table_('Tasks');
    const r = findTask_(t, taskId);
    let folder = null;
    if (s_(r.PhotoFolderId)) { try { folder = DriveApp.getFolderById(s_(r.PhotoFolderId)); } catch (e) { folder = null; } }
    if (!folder) {
      folder = rootFolder_().createFolder(s_(r.CreatedAt).slice(0, 10) + '_' + (s_(r.Company) || 'งาน') + '_' + s_(r.TaskId));
      setCell_(t, r, 'PhotoFolderId', folder.getId());
    }
    return { folder: folder, row: r };
  });
}

/**
 * แนบไฟล์ของงาน
 *  - ไฟล์คำสั่งงาน (ค่าเริ่มต้น): เฉพาะผู้สั่งงาน
 *  - เอกสารบัญชี (p.kind = 'ACCT' + p.docType เช่น บิล / อินวอยซ์): พนักงานบัญชี + ผู้สั่งงาน · เฉพาะงานที่แพ็กเสร็จแล้ว
 *  บันทึกผู้แนบและเวลาที่แนบทุกครั้ง (UploadedByName / UploadedAt + ประวัติงาน)
 */
function uploadAttachment_(user, p) {
  if (p.kind === DOC_KIND) {
    if (!canDoc_(user)) throw err_('แนบเอกสารบัญชีได้เฉพาะพนักงานบัญชีหรือผู้ดูแล');
  } else requireMgr_(user);
  return once_(user, p, function () { return uploadAttachmentOnce_(user, p); });
}
function uploadAttachmentOnce_(user, p) {
  const doc = p.kind === DOC_KIND;
  const docType = doc ? (DOC_TYPES.indexOf(p.docType) >= 0 ? p.docType : 'อื่น ๆ') : '';
  const name = String(p.name || 'ไฟล์แนบ').replace(/[\\/:*?"<>|]/g, '_').slice(0, 150);
  const blob = parseAnyDataUrl_(p.data, name, MAX_ATTACH_BYTES);
  const thumb = p.thumb ? parseDataUrl_(p.thumb, 'thumb_' + name + '.jpg') : null;
  const tf = taskFolder_(p.taskId);
  if (s_(tf.row.Status) === ST.CANCELLED) throw err_('งานนี้ถูกยกเลิกแล้ว');
  if (doc && !docOpen_(tf.row)) throw err_(s_(tf.row.Status) === ST.PACKED ? 'งานนี้จัดส่งแล้ว แนบเอกสารบัญชีไม่ได้' : 'แนบเอกสารบัญชีได้เฉพาะงานที่แพ็กเสร็จแล้ว');
  const f1 = tf.folder.createFile(blob.setName((doc ? docType + '_' : 'ไฟล์แนบ_') + name));
  f1.setDescription((doc ? 'เอกสารบัญชี (' + docType + '): ' : 'ไฟล์แนบจากผู้สั่งงาน: ') + user.name + ' | งาน: ' + s_(tf.row.TaskId));
  const f2 = thumb ? tf.folder.createFile(thumb) : null;
  const row = {
    FileRowId: newId_('A'), TaskId: s_(tf.row.TaskId), FileId: f1.getId(), ThumbFileId: f2 ? f2.getId() : '',
    Name: name, MimeType: blob.getContentType(), Size: blob.getBytes().length, FileUrl: f1.getUrl(),
    UploadedById: user.id, UploadedByName: user.name, UploadedAt: now_(), Deleted: 'FALSE',
    Kind: doc ? DOC_KIND : '', DocType: docType
  };
  withLock_(function () {
    ensureSheet_('Task_Files');
    if (doc) { ensureHeaderOnce_('Task_Files', 'Kind'); ensureHeaderOnce_('Task_Files', 'DocType'); }
    append_('Task_Files', row);
    log_(row.TaskId, user, doc ? 'แนบเอกสารบัญชี' : 'แนบไฟล์คำสั่งงาน', '', '', null, doc ? docType + ': ' + name : name);
    // เคยเลือก "ไม่แนบเอกสาร" ไว้ → แนบเอกสารแล้วถือว่ายกเลิกตัวเลือกนั้นอัตโนมัติ
    if (doc) {
      const tt = table_('Tasks'), tr = findTask_(tt, row.TaskId);
      if (s_(tr.DocMode) === DOC_MODE_NONE) {
        tr.DocMode = ''; tr.DocModeAt = now_(); tr.DocModeBy = user.name;
        tr.Version = (Number(tr.Version) || 1) + 1; tr.UpdatedAt = now_();
        save_(tt, tr);
        log_(row.TaskId, user, 'เอกสารบัญชี', 'ไม่แนบเอกสาร (ส่งแยก)', 'แนบไปกับสินค้า', null, '');
      }
    }
  });
  if (p.thumb) { try { CacheService.getScriptCache().put('th_' + row.FileRowId, p.thumb, 21600); } catch (e) { } }
  return fileOut_(row, user, tf.row);
}

function deleteAttachment_(user, p) {
  if (!canDoc_(user)) throw err_('เฉพาะผู้ดูแลหรือพนักงานบัญชีเท่านั้น');
  const ids = withLock_(function () {
    ensureSheet_('Task_Files');
    const t = table_('Task_Files');
    const f = t.rows.filter(function (x) { return s_(x.FileRowId) === String(p.fileId || ''); })[0];
    if (!f || truthy_(f.Deleted)) throw err_('ไม่พบไฟล์นี้ หรือถูกลบไปแล้ว');
    const fr = findTask_(table_('Tasks'), s_(f.TaskId));
    if (s_(f.Kind) === DOC_KIND && !docOpen_(fr)) throw err_('งานนี้จัดส่งแล้ว ลบเอกสารบัญชีไม่ได้');
    if (!canDeleteFile_(user, f, fr)) throw err_('ลบได้เฉพาะเอกสารที่คุณแนบเอง');
    f.Deleted = 'TRUE'; f.DeletedBy = user.name; f.DeletedAt = now_();
    save_(t, f);
    const doc = s_(f.Kind) === DOC_KIND;
    log_(s_(f.TaskId), user, doc ? 'ลบเอกสารบัญชี' : 'ลบไฟล์แนบ', '', '', null, (doc && s_(f.DocType) ? s_(f.DocType) + ': ' : '') + s_(f.Name));
    return [s_(f.FileId), s_(f.ThumbFileId)];
  });
  ids.forEach(function (id) { try { if (id) DriveApp.getFileById(id).setTrashed(true); } catch (e) { } });
  return true;
}

/** ดาวน์โหลด/เปิดไฟล์แนบ — ทุกคนที่เข้าสู่ระบบดูได้ (ไฟล์ใน Drive ยังเป็นส่วนตัว) */
function getAttachment_(user, p) {
  if (!hasSheet_('Task_Files')) throw err_('ไม่พบไฟล์');
  const f = table_('Task_Files').rows.filter(function (x) { return s_(x.FileRowId) === String(p.fileId || ''); })[0];
  if (!f || truthy_(f.Deleted)) throw err_('ไม่พบไฟล์นี้ หรือถูกลบไปแล้ว');
  if (!canSee_(user, findTask_(table_('Tasks'), s_(f.TaskId)))) throw err_('คุณไม่มีสิทธิ์ดูไฟล์นี้');
  const blob = DriveApp.getFileById(s_(f.FileId)).getBlob();
  return { name: s_(f.Name), mime: s_(f.MimeType), data: blobToDataUrl_(blob) };
}

function cleanDue_(v) {
  v = String(v || '').trim();
  if (!v) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw err_('รูปแบบวันครบกำหนดไม่ถูกต้อง');
  return v;
}
function cleanPriority_(v) { return PRIORITIES.indexOf(v) >= 0 ? v : 'ปกติ'; }
function checkText_(v) {
  v = String(v == null ? '' : v);
  if (!v.trim()) throw err_('กรุณาวางข้อความออเดอร์จาก LINE');
  if (v.length > MAX_TEXT) throw err_('ข้อความยาวเกิน ' + MAX_TEXT + ' ตัวอักษร กรุณาแบ่งเป็นหลายงาน');
  return v; // เก็บข้อความต้นฉบับตามที่วางทุกตัวอักษร
}
function findEmp_(id) {
  const e = activeEmployees_().filter(function (x) { return x.id === String(id || ''); })[0];
  if (!e) throw err_('ไม่พบพนักงานที่เลือก หรือบัญชีถูกปิดใช้งาน');
  return e;
}
/** ผู้รับงาน: ว่าง / POOL_ID = ส่งให้ทุกคน (ใครกดรับก่อนได้งาน) */
function pickAssignee_(id) {
  id = String(id || '');
  return (!id || id === POOL_ID) ? { id: '', name: POOL_LABEL, pool: true } : findEmp_(id);
}
/** ผู้ที่ต้องแจ้งเตือนเมื่อมีงาน: ส่งรายคน → คนนั้น, ส่งให้ทุกคน → พนักงานแพ็กทุกคน */
function notifyTargets_(assignee) {
  return assignee.pool ? activeEmployees_().filter(function (e) { return e.role === ROLE.PACKER; }) : [assignee];
}

function cleanCompany_(v) {
  v = String(v || '').trim().toUpperCase();
  if (COMPANIES.indexOf(v) < 0) throw err_('กรุณาเลือกบริษัท (' + COMPANIES.join(' / ') + ')');
  return v;
}

/** ลูกค้าของงาน (เลือกจากชีตลูกค้า/ผู้จำหน่าย หรือพิมพ์ชื่อเอง) */
function cleanCustomer_(p) {
  const name = String(p.customerName == null ? '' : p.customerName).replace(/\s+/g, ' ').trim().slice(0, 200);
  const code = name ? String(p.customerCode == null ? '' : p.customerCode).replace(/\s+/g, '').trim().slice(0, 40) : '';
  return { code: code, name: name };
}
/** ที่อยู่จัดส่งของลูกค้า (ไม่บังคับ · สูงสุด 500 ตัวอักษร · เก็บการขึ้นบรรทัดใหม่) */
function cleanAddress_(v) {
  return String(v == null ? '' : v).replace(/\r/g, '').split('\n').map(function (l) { return l.replace(/[ \t]+/g, ' ').trim(); })
    .filter(Boolean).join('\n').slice(0, 500);
}

/** พนักงานขาย: ว่าง = ไม่ระบุ · ต้องเป็นชื่อในรายชื่อ SALES_PEOPLE เท่านั้น */
function cleanSales_(v) {
  const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if (SALES_PEOPLE.indexOf(s) < 0) throw err_('ไม่พบพนักงานขาย "' + s.slice(0, 40) + '" ในรายชื่อ');
  return s;
}

function createTask_(user, p) {
  requireMgr_(user);
  const text = checkText_(p.rawText);
  const company = cleanCompany_(p.company);
  // งานส่วนกลางเสมอ: ไม่ระบุผู้รับผิดชอบ ทุกคนช่วยกันรับผิดชอบ
  const assignee = pickAssignee_('');
  const customer = cleanCustomer_(p);
  const address = cleanAddress_(p.address);
  const sales = cleanSales_(p.salesPerson);
  const priority = cleanPriority_(p.priority), due = cleanDue_(p.dueDate);
  let created = false;
  // ตรวจคำขอซ้ำภายใน lock — กดส่งซ้ำ / เน็ตหลุดแล้วส่งใหม่ จะไม่เกิดงานซ้ำ
  const res = withLock_(function () {
    return once_(user, p, function () {
      const id = newId_('T');
      const now = now_();
      ensureHeaderOnce_('Tasks', 'Company');
      ensureHeaderOnce_('Tasks', 'CustomerCode');
      ensureHeaderOnce_('Tasks', 'CustomerName');
      if (sales) ensureHeaderOnce_('Tasks', 'SalesPerson');
      if (address) ensureHeaderOnce_('Tasks', 'CustomerAddress');
      append_('Tasks', {
        TaskId: id, Company: company, CreatedAt: now, CreatedById: user.id, CreatedByName: user.name,
        AssigneeId: '', AssigneeName: '', RawText: text,
        CustomerCode: customer.code, CustomerName: customer.name, SalesPerson: sales, CustomerAddress: address,
        Priority: priority, DueDate: due, Note: String(p.note || '').trim(),
        Status: ST.WAITING, StatusUpdatedAt: now, StatusUpdatedBy: user.name,
        ShippingStatus: SHIP.NO, UpdatedAt: now, Version: 1
      });
      log_(id, user, 'สร้างงาน', '', ST.WAITING, assignee, [customer.name ? 'ลูกค้า: ' + customer.name + (customer.code ? ' (' + customer.code + ')' : '') : '', sales ? 'พนักงานขาย: ' + sales : ''].filter(String).join('\n'));
      created = true;
      return { taskId: id, assigneeName: assignee.name };
    });
  });
  if (created) {
    const subject = '[' + company + '] งานแพ็กใหม่ (ช่วยกันรับผิดชอบ) จาก ' + user.name;
    const body = (priority !== 'ปกติ' ? '[' + priority + '] ' : '') + (customer.name ? 'ลูกค้า: ' + customer.name + '\n' : '') + text.slice(0, 400);
    const packers = notifyTargets_(assignee);
    // ทุกออเดอร์แจ้งเตือนบนมือถือถึงทุกคนที่เปิดรับไว้ (ผู้ดูแล / สต๊อก / QC ด้วย) — ยกเว้นผู้สั่งงานเอง · ส่งเบื้องหลัง (ไม่ให้ผู้สั่งงานรอ)
    const sent = {}; packers.forEach(function (e) { sent[e.id] = 1; });
    notify_(packers, subject, body, activeEmployees_().filter(function (e) { return e.id !== user.id && !sent[e.id] && e.role !== ROLE.ACCT; }));
    if (res && typeof res === 'object') res.nq = true;
    // ลูกค้า / ที่อยู่ที่กรอกใหม่ → บันทึกลงรายชื่อลูกค้า
    if (customer.name || customer.code) noteCustomer_(user, { code: customer.code, name: customer.name, address: address, company: company, taskId: res && res.taskId });
  }
  return res;
}

/**
 * เริ่มงาน — งานส่วนกลาง ใครเริ่มก็ได้ และคนอื่นช่วยกันทำต่อได้ทันที (ไม่ผูกงานกับคนใดคนหนึ่ง)
 * มีคนเริ่มไปแล้ว → คืนรายละเอียดงานล่าสุด (ไม่ถือเป็นข้อผิดพลาด) · ตรวจสถานะภายใน lock กันเริ่มซ้ำ
 */
function acceptTask_(user, p) {
  try {
    mutateTask_(user, { taskId: p.taskId }, function (r) {
      const from = s_(r.Status);
      if (from === ST.CANCELLED) throw err_('งานนี้ถูกยกเลิกแล้ว');
      if (from !== ST.WAITING) throw err_('งานนี้เริ่มแล้ว', 'STARTED');
      const now = now_();
      r.Status = ST.ACCEPTED; r.AcceptedAt = now; r.StatusUpdatedAt = now; r.StatusUpdatedBy = user.name;
      log_(r.TaskId, user, 'เริ่มงาน', from, ST.ACCEPTED, null, '');
    });
  } catch (e) {
    if (e.code !== 'STARTED') throw e;
  }
  return getTask_(user, p);
}

function updateStatus_(user, p) {
  const to = String(p.status || '');
  const note = String(p.note || '').trim();
  if (WORK_STATUSES.indexOf(to) < 0) throw err_('สถานะไม่ถูกต้อง');
  if (to === ST.PROBLEM && !note) throw err_('กรุณาระบุรายละเอียดปัญหา');
  let notifyMgr = null;
  mutateTask_(user, p, function (r) {
    const from = s_(r.Status);
    if (from === ST.CANCELLED) throw err_('งานนี้ถูกยกเลิกแล้ว');
    if (!isOffice_(user)) {
      if (from === ST.WAITING) throw err_('กรุณากด "เริ่มงาน" ก่อน');
      if (from === ST.PACKED) throw err_('งานแพ็กเสร็จแล้ว หากต้องแก้ไขกรุณาแจ้งฝ่ายควบคุมคุณภาพหรือพนักงานสต๊อกสินค้า');
    }
    if (from === to) throw err_('สถานะเป็น "' + to + '" อยู่แล้ว');
    // หัวหน้าย้อนสถานะงานที่แพ็กเสร็จแล้ว: ต้องยกเลิกสถานะจัดส่งก่อน และล้างเวลาแพ็กเสร็จ
    if (from === ST.PACKED) {
      if ((s_(r.ShippingStatus) || SHIP.NO) === SHIP.YES) throw err_('งานนี้บันทึกว่าจัดส่งแล้ว — กด "ยกเลิกสถานะจัดส่ง" ก่อนเปลี่ยนสถานะ');
      r.PackedAt = '';
    }
    if (to === ST.PACKED && !s_(r.ExceptionAt)) {
      const counts = {};
      table_('Task_Photos').rows.forEach(function (x) {
        if (s_(x.TaskId) === s_(r.TaskId) && !truthy_(x.Deleted)) counts[x.Category] = 1;
      });
      const missing = requiredCats_().filter(function (c) { return !counts[c]; });
      if (missing.length) throw err_('ยังขาดรูปหลักฐาน: ' + missing.join(', ') + ' — ถ้างานนี้ไม่มีส่วนนั้นให้ถ่าย ให้ถ่ายส่วนที่สำคัญของงานนี้แทนในหมวดนั้น', 'PHOTO_MISSING');
    }
    const now = now_();
    r.Status = to; r.StatusUpdatedAt = now; r.StatusUpdatedBy = user.name;
    if (to === ST.PACKED) r.PackedAt = now;
    if (to === ST.PROBLEM) r.ProblemNote = note;
    if (from === ST.WAITING && !s_(r.AcceptedAt)) r.AcceptedAt = now;
    // หมายเหตุ: ไม่แตะ ShippingStatus — การจัดส่งเป็นขั้นตอนแยกของผู้สั่งงาน
    log_(r.TaskId, user, 'เปลี่ยนสถานะ', from, to, null, note);
    if (to === ST.PROBLEM || to === ST.PACKED) {
      notifyMgr = { packed: to === ST.PACKED,
        subject: (to === ST.PROBLEM ? '⚠️ งานพบปัญหา' : '✅ แพ็กเสร็จแล้ว') + ' — ' + user.name,
        body: (s_(r.CustomerName) ? 'ลูกค้า: ' + s_(r.CustomerName) + '\n' : '') + (note ? 'รายละเอียด: ' + note + '\n\n' : '') + s_(r.RawText).slice(0, 300)
      };
    }
  });
  if (notifyMgr) notify_(managers_().filter(function (e) { return e.id !== user.id; }), notifyMgr.subject, notifyMgr.body,
    // แพ็กเสร็จ → แจ้งพนักงานบัญชีทางมือถือด้วย (พร้อมแนบบิล / อินวอยซ์)
    notifyMgr.packed ? activeEmployees_().filter(function (e) { return e.role === ROLE.ACCT && e.id !== user.id; }) : null);
  const out = getTask_(user, p);
  if (notifyMgr && out && typeof out === 'object') out.nq = true;
  return out;
}

function editTask_(user, p) {
  requireMgr_(user);
  if (p.company !== undefined && !hdrKnown_('Tasks', 'Company')) withLock_(function () { ensureHeaderOnce_('Tasks', 'Company'); });
  if (p.customerName !== undefined && !(hdrKnown_('Tasks', 'CustomerCode') && hdrKnown_('Tasks', 'CustomerName'))) withLock_(function () { ensureHeaderOnce_('Tasks', 'CustomerCode'); ensureHeaderOnce_('Tasks', 'CustomerName'); });
  if (p.salesPerson !== undefined && !hdrKnown_('Tasks', 'SalesPerson')) withLock_(function () { ensureHeaderOnce_('Tasks', 'SalesPerson'); });
  if (p.address !== undefined && !hdrKnown_('Tasks', 'CustomerAddress')) withLock_(function () { ensureHeaderOnce_('Tasks', 'CustomerAddress'); });
  let custNote = null;
  mutateTask_(user, p, function (r) {
    const changes = [];
    if (p.address !== undefined || p.customerName !== undefined) custNote = r;
    if (p.address !== undefined) {
      const a = cleanAddress_(p.address);
      if (a !== s_(r.CustomerAddress)) { changes.push('ที่อยู่จัดส่ง: ' + (s_(r.CustomerAddress) || '-') + ' → ' + (a || '-')); r.CustomerAddress = a; }
    }
    if (p.salesPerson !== undefined) {
      const raw = String(p.salesPerson == null ? '' : p.salesPerson).replace(/\s+/g, ' ').trim();
      if (raw !== s_(r.SalesPerson)) {
        const v = cleanSales_(raw);
        changes.push('พนักงานขาย: ' + (s_(r.SalesPerson) || '-') + ' → ' + (v || '-'));
        r.SalesPerson = v;
      }
    }
    if (p.customerName !== undefined) {
      const c = cleanCustomer_(p);
      if (c.name !== s_(r.CustomerName) || c.code !== s_(r.CustomerCode)) {
        changes.push('ลูกค้า: ' + (s_(r.CustomerName) || '-') + ' → ' + (c.name || '-') + (c.code ? ' (' + c.code + ')' : ''));
        r.CustomerName = c.name; r.CustomerCode = c.code;
      }
    }
    if (p.company !== undefined) {
      const v = cleanCompany_(p.company);
      if (v !== s_(r.Company)) { changes.push('บริษัท: ' + (s_(r.Company) || '-') + ' → ' + v); r.Company = v; }
    }
    if (p.rawText !== undefined) {
      const text = checkText_(p.rawText);
      if (text !== s_(r.RawText)) { changes.push('แก้ข้อความ (ข้อความเดิม):\n' + s_(r.RawText)); r.RawText = text; }
    }
    if (p.priority !== undefined) {
      const v = cleanPriority_(p.priority);
      if (v !== (s_(r.Priority) || 'ปกติ')) { changes.push('ความสำคัญ: ' + (s_(r.Priority) || 'ปกติ') + ' → ' + v); r.Priority = v; }
    }
    if (p.dueDate !== undefined) {
      const v = cleanDue_(p.dueDate);
      if (v !== s_(r.DueDate).slice(0, 10)) { changes.push('วันครบกำหนด: ' + (s_(r.DueDate) || '-') + ' → ' + (v || '-')); r.DueDate = v; }
    }
    if (p.note !== undefined) {
      const v = String(p.note || '').trim();
      if (v !== s_(r.Note)) { changes.push('หมายเหตุ: ' + (s_(r.Note) || '-') + ' → ' + (v || '-')); r.Note = v; }
    }
    if (!changes.length) throw err_('ไม่มีข้อมูลที่เปลี่ยนแปลง');
    log_(r.TaskId, user, 'แก้ไขงาน', '', '', null, changes.join('\n'));
  });
  // แก้ลูกค้า / ที่อยู่ → ชื่อหรือที่อยู่ใหม่บันทึกลงรายชื่อลูกค้า
  if (custNote && (s_(custNote.CustomerName) || s_(custNote.CustomerCode))) {
    noteCustomer_(user, { code: s_(custNote.CustomerCode), name: s_(custNote.CustomerName), address: s_(custNote.CustomerAddress), company: s_(custNote.Company), taskId: s_(custNote.TaskId) });
  }
  return getTask_(user, p);
}

function reassignTask_(user, p) {
  requireMgr_(user);
  const to = pickAssignee_(p.assigneeId);
  const reason = String(p.reason || '').trim();
  let text = '';
  mutateTask_(user, p, function (r) {
    const from = s_(r.Status);
    if (from === ST.PACKED) throw err_('งานแพ็กเสร็จแล้ว ไม่สามารถโอนงานได้');
    if (s_(r.AssigneeId) === to.id && from !== ST.CANCELLED && (!to.pool || from === ST.WAITING)) {
      throw err_(to.pool ? 'งานนี้รอให้ทุกคนกดรับอยู่แล้ว' : 'งานนี้เป็นของ ' + to.name + ' อยู่แล้ว');
    }
    const prev = s_(r.AssigneeName) || POOL_LABEL;
    const now = now_();
    r.AssigneeId = to.id; r.AssigneeName = to.pool ? '' : to.name;
    r.Status = ST.WAITING; r.StatusUpdatedAt = now; r.StatusUpdatedBy = user.name;
    r.AcceptedAt = ''; r.CancelReason = '';
    text = s_(r.RawText);
    log_(r.TaskId, user, 'มอบหมายใหม่', from, ST.WAITING, to, 'จาก ' + prev + (reason ? '\nเหตุผล: ' + reason : ''));
  });
  notify_(notifyTargets_(to), (to.pool ? 'มีงานแพ็กให้กดรับ (ใครรับก่อนได้งาน) จาก ' : 'ได้รับมอบหมายงานแพ็กจาก ') + user.name, text.slice(0, 400));
  const out = getTask_(user, p);
  if (out && typeof out === 'object') out.nq = true;
  return out;
}

function cancelTask_(user, p) {
  requireMgr_(user);
  const reason = String(p.reason || '').trim();
  if (!reason) throw err_('กรุณาระบุเหตุผลการยกเลิก');
  mutateTask_(user, p, function (r) {
    const from = s_(r.Status);
    if (from === ST.CANCELLED) throw err_('งานนี้ถูกยกเลิกแล้ว');
    const now = now_();
    r.Status = ST.CANCELLED; r.CancelReason = reason; r.StatusUpdatedAt = now; r.StatusUpdatedBy = user.name;
    log_(r.TaskId, user, 'ยกเลิกงาน', from, ST.CANCELLED, null, reason);
  });
  return getTask_(user, p);
}

function approveException_(user, p) {
  // ยกเลิกการอนุมัติข้อยกเว้นรูปแล้ว (2026-12-11): ทุกงานต้องถ่ายครบทุกหมวดที่จำเป็น
  // ถ้างานไหนไม่มีส่วนนั้นให้ถ่าย ให้ถ่ายส่วนที่สำคัญของงานนั้นแทนในหมวดเดียวกัน · ข้อยกเว้นที่อนุมัติไว้ก่อนหน้ายังคงอยู่ในประวัติ
  throw err_('ไม่มีการอนุมัติข้อยกเว้นรูปแล้ว — ให้ถ่ายส่วนที่สำคัญของงานนี้แทนในหมวดที่ขาด', 'EXCEPTION_DISABLED');
}

/**
 * บันทึกว่าจัดส่งแล้ว — พนักงานแพ็กทุกคน / ควบคุมคุณภาพ / ผู้สั่งงาน (ไม่รวมพนักงานบัญชี) · เฉพาะงานที่แพ็กเสร็จแล้ว
 * ยกเลิกสถานะจัดส่ง: ผู้สั่งงาน หรือคนที่กดจัดส่งเอง · ทุกครั้งบันทึกผู้ทำ + เวลาในประวัติงาน
 */
function setShipping_(user, p) {
  if (!canShip_(user)) throw err_('พนักงานบัญชีบันทึกการจัดส่งไม่ได้');
  const shipped = !!p.shipped;
  ensureHeaderOnce_('Tasks', 'ShippedById');
  mutateTask_(user, p, function (r) {
    if (shipped && s_(r.Status) !== ST.PACKED) throw err_('บันทึกการจัดส่งได้เฉพาะงานที่แพ็กเสร็จแล้ว');
    const to = shipped ? SHIP.YES : SHIP.NO;
    const from = s_(r.ShippingStatus) || SHIP.NO;
    if (from === to) throw err_('สถานะการจัดส่งเป็น "' + to + '" อยู่แล้ว');
    if (!shipped && !isMgr_(user) && s_(r.ShippedById) !== user.id) throw err_('ยกเลิกสถานะจัดส่งได้เฉพาะผู้ดูแล หรือคนที่กดจัดส่ง (' + s_(r.ShippedBy) + ')');
    r.ShippingStatus = to;
    r.ShippedAt = shipped ? now_() : '';
    r.ShippedBy = shipped ? user.name : '';
    r.ShippedById = shipped ? user.id : '';
    log_(r.TaskId, user, 'การจัดส่ง', from, to, null, String(p.note || '').trim().slice(0, MAX_MSG));
  });
  return getTask_(user, p);
}

/**
 * ข้อความถึงพนักงานแพ็ก (เช่น พนักงานบัญชีแจ้งเรื่องบิล / อินวอยซ์) — เก็บข้อความล่าสุดไว้ที่งาน + ทุกข้อความในประวัติงาน
 * แจ้งเตือนผู้ที่ร่วมทำงานนี้ (ถ้ายังไม่มีใคร → พนักงานแพ็กทุกคน)
 */
function postMessage_(user, p) {
  if (!canDoc_(user)) throw err_('ส่งข้อความได้เฉพาะพนักงานบัญชีหรือผู้ดูแล');
  const text = String(p.text || '').trim();
  if (!text) throw err_('กรุณาพิมพ์ข้อความ');
  if (text.length > MAX_MSG) throw err_('ข้อความยาวเกิน ' + MAX_MSG + ' ตัวอักษร');
  return once_(user, p, function () {
    ['MsgText', 'MsgAt', 'MsgBy'].forEach(function (h) { ensureHeaderOnce_('Tasks', h); });
    let task = null;
    mutateTask_(user, p, function (r) {
      if (!docOpen_(r)) throw err_(s_(r.Status) === ST.PACKED ? 'งานนี้จัดส่งแล้ว ส่งข้อความไม่ได้' : 'ส่งข้อความได้เฉพาะงานที่แพ็กเสร็จแล้ว');
      r.MsgText = text; r.MsgAt = now_(); r.MsgBy = user.name;
      log_(r.TaskId, user, 'ข้อความถึงพนักงานแพ็ก', '', '', null, text);
      task = { id: s_(r.TaskId), cust: s_(r.CustomerName), co: s_(r.Company) };
    });
    try {
      const helpers = (helperIndex_()[task.id] || []).map(function (h) { return h.id; });
      const emps = activeEmployees_().filter(function (e) {
        return e.id !== user.id && (helpers.length ? helpers.indexOf(e.id) >= 0 : e.role === ROLE.PACKER);
      });
      notify_(emps, 'ข้อความจาก' + (ROLE_LABEL[user.role] || '') + ' ' + user.name + (task.cust ? ' · ' + task.cust : ''), text);
    } catch (e) { console.warn('postMessage notify', e); }
    return getTask_(user, p);
  });
}

/**
 * พนักงานบัญชีเลือก "ไม่แนบเอกสารไปกับสินค้า" (ส่งบิลแยก) หรือยกเลิกตัวเลือกนี้ — ทำได้เฉพาะงานที่แพ็กเสร็จและยังไม่จัดส่ง
 * p.none = true → ไม่แนบ (ต้องยังไม่มีเอกสารบัญชีในงาน) · false → ยกเลิก · p.note = เหตุผล (ถ้ามี)
 */
function setDocMode_(user, p) {
  if (!canDoc_(user)) throw err_('เฉพาะผู้ดูแลหรือพนักงานบัญชีเท่านั้น');
  const none = !!p.none;
  const note = String(p.note || '').trim().slice(0, MAX_MSG);
  return once_(user, p, function () {
    ['DocMode', 'DocModeAt', 'DocModeBy'].forEach(function (h) { ensureHeaderOnce_('Tasks', h); });
    const docs = hasSheet_('Task_Files') ? table_('Task_Files').rows.filter(function (f) {
      return s_(f.TaskId) === String(p.taskId || '') && s_(f.Kind) === DOC_KIND && !truthy_(f.Deleted);
    }).length : 0;
    let task = null;
    mutateTask_(user, p, function (r) {
      if (!docOpen_(r)) throw err_(s_(r.Status) === ST.PACKED ? 'งานนี้จัดส่งแล้ว เปลี่ยนไม่ได้' : 'เลือกได้เฉพาะงานที่แพ็กเสร็จแล้ว');
      const cur = s_(r.DocMode) === DOC_MODE_NONE;
      if (cur === none) throw err_(none ? 'เลือก "ไม่แนบเอกสาร" ไว้แล้ว' : 'ยังไม่ได้เลือก "ไม่แนบเอกสาร"');
      if (none && docs) throw err_('งานนี้มีเอกสารบัญชีแนบอยู่ ' + docs + ' ไฟล์ — ลบเอกสารก่อน หากต้องการส่งบิลแยก');
      r.DocMode = none ? DOC_MODE_NONE : ''; r.DocModeAt = now_(); r.DocModeBy = user.name;
      log_(r.TaskId, user, 'เอกสารบัญชี', none ? 'แนบไปกับสินค้า' : 'ไม่แนบเอกสาร (ส่งแยก)', none ? 'ไม่แนบเอกสาร (ส่งแยก)' : 'แนบไปกับสินค้า', null, note);
      task = { id: s_(r.TaskId), cust: s_(r.CustomerName) };
    });
    if (none) {
      try {
        const helpers = (helperIndex_()[task.id] || []).map(function (h) { return h.id; });
        const emps = activeEmployees_().filter(function (e) {
          return e.id !== user.id && (helpers.length ? helpers.indexOf(e.id) >= 0 : e.role === ROLE.PACKER);
        });
        notify_(emps, 'ไม่ต้องแนบบิลไปกับสินค้า' + (task.cust ? ' · ' + task.cust : ''), 'บัญชีจะส่งบิล/อินวอยซ์แยก' + (note ? ' — ' + note : ''));
      } catch (e) { console.warn('setDocMode notify', e); }
    }
    return getTask_(user, p);
  });
}

/* ============================== Photos ============================== */

function parseDataUrl_(s, name) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(s || ''));
  if (!m) throw err_('ไฟล์รูปไม่ถูกต้อง');
  const bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > MAX_IMAGE_BYTES) throw err_('ไฟล์รูปใหญ่เกินไป');
  return Utilities.newBlob(bytes, m[1], name);
}

function rootFolder_() {
  const id = settings_().PHOTO_FOLDER_ID || PHOTO_FOLDER_ID;
  try { return DriveApp.getFolderById(id); } catch (e) {
    throw err_('เปิดโฟลเดอร์เก็บรูปไม่ได้ — ตรวจ PHOTO_FOLDER_ID ในชีต Settings และสิทธิ์ผู้แก้ไขของเจ้าของสคริปต์');
  }
}

function uploadPhoto_(user, p) {
  return once_(user, p, function () { return uploadPhotoOnce_(user, p); });
}
function uploadPhotoOnce_(user, p) {
  const cat = String(p.category || '');
  if (PHOTO_CATS.indexOf(cat) < 0) throw err_('หมวดรูปไม่ถูกต้อง');
  const stamp = Utilities.formatDate(new Date(), TZ, 'yyyyMMdd_HHmmss');
  const base = cat + '_' + stamp + '_' + user.name.replace(/[\\/:*?"<>|]/g, '');
  const full = parseDataUrl_(p.data, base + '.jpg');
  const thumb = parseDataUrl_(p.thumb, 'thumb_' + base + '.jpg');

  // ตรวจสิทธิ์ก่อนสร้างโฟลเดอร์ แล้วใช้โฟลเดอร์งานเดียวกับไฟล์แนบ (ชื่อโฟลเดอร์รูปแบบเดียวกัน)
  if (!canUpload_(user, findTask_(table_('Tasks'), p.taskId))) throw err_('ไม่สามารถแนบรูปได้ (ต้องเริ่มงานก่อน และงานต้องยังไม่แพ็กเสร็จ)');
  const tf = taskFolder_(p.taskId);
  if (!canUpload_(user, tf.row)) throw err_('ไม่สามารถแนบรูปได้ (ต้องเริ่มงานก่อน และงานต้องยังไม่แพ็กเสร็จ)');
  const info = { taskId: s_(tf.row.TaskId) };
  const folder = tf.folder;
  const f1 = folder.createFile(full);
  const f2 = folder.createFile(thumb);
  f1.setDescription('หมวด: ' + cat + ' | ผู้ถ่าย: ' + user.name + ' | งาน: ' + info.taskId);
  const photo = {
    PhotoId: newId_('P'), TaskId: info.taskId, Category: cat, FileId: f1.getId(), ThumbFileId: f2.getId(),
    FileUrl: f1.getUrl(), UploadedById: user.id, UploadedByName: user.name, UploadedAt: now_(), Deleted: 'FALSE'
  };
  withLock_(function () {
    append_('Task_Photos', photo);
    log_(info.taskId, user, 'แนบรูป', '', '', null, cat);
  });
  try { CacheService.getScriptCache().put('th_' + photo.PhotoId, p.thumb, 21600); } catch (e) { /* ใหญ่เกิน cache */ }
  return {
    id: photo.PhotoId, category: cat, uploadedById: user.id, uploadedByName: user.name,
    uploadedAt: photo.UploadedAt, canDelete: true
  };
}

function deletePhoto_(user, p) {
  const files = withLock_(function () {
    const pt = table_('Task_Photos');
    const ph = pt.rows.filter(function (x) { return s_(x.PhotoId) === String(p.photoId || ''); })[0];
    if (!ph || truthy_(ph.Deleted)) throw err_('ไม่พบรูปนี้ หรือถูกลบไปแล้ว');
    const r = findTask_(table_('Tasks'), ph.TaskId);
    const st = s_(r.Status);
    const allowed = st !== ST.CANCELLED && (isOffice_(user) || (s_(ph.UploadedById) === user.id && st !== ST.PACKED));
    if (!allowed) throw err_('คุณไม่มีสิทธิ์ลบรูปนี้');
    ph.Deleted = 'TRUE'; ph.DeletedBy = user.name; ph.DeletedAt = now_();
    save_(pt, ph);
    log_(s_(ph.TaskId), user, 'ลบรูป', '', '', null, s_(ph.Category));
    return [s_(ph.FileId), s_(ph.ThumbFileId)];
  });
  // ย้ายไปถังขยะของ Drive (กู้คืนได้ภายใน 30 วัน) — ประวัติยังอยู่ในชีต
  files.forEach(function (id) { try { if (id) DriveApp.getFileById(id).setTrashed(true); } catch (e) { console.warn(e); } });
  CacheService.getScriptCache().remove('th_' + p.photoId);
  return true;
}

function blobToDataUrl_(blob) {
  return 'data:' + (blob.getContentType() || 'image/jpeg') + ';base64,' + Utilities.base64Encode(blob.getBytes());
}

function getThumbs_(user, p) {
  const r = findTask_(table_('Tasks'), p.taskId);
  if (!canSee_(user, r)) throw err_('คุณไม่มีสิทธิ์ดูรูปของงานนี้');
  // รูปหลักฐาน + รูปย่อของไฟล์แนบที่เป็นภาพ
  const items = table_('Task_Photos').rows
    .filter(function (x) { return s_(x.TaskId) === s_(r.TaskId) && !truthy_(x.Deleted); })
    .map(function (x) { return { id: s_(x.PhotoId), fileId: s_(x.ThumbFileId) || s_(x.FileId) }; })
    .concat(attachmentsOf_(s_(r.TaskId)).filter(function (f) { return s_(f.ThumbFileId); })
      .map(function (f) { return { id: s_(f.FileRowId), fileId: s_(f.ThumbFileId) }; }));
  const cache = CacheService.getScriptCache();
  const hits = cache.getAll(items.map(function (x) { return 'th_' + x.id; }));
  const out = {};
  items.forEach(function (x) {
    const key = 'th_' + x.id;
    if (hits[key]) { out[x.id] = hits[key]; return; }
    try {
      const url = blobToDataUrl_(DriveApp.getFileById(x.fileId).getBlob());
      out[x.id] = url;
      if (url.length < 95000) cache.put(key, url, 21600);
    } catch (e) { out[x.id] = ''; }
  });
  return out;
}

function getPhoto_(user, p) {
  const ph = table_('Task_Photos').rows.filter(function (x) { return s_(x.PhotoId) === String(p.photoId || ''); })[0];
  if (!ph || truthy_(ph.Deleted)) throw err_('ไม่พบรูปนี้');
  const r = findTask_(table_('Tasks'), ph.TaskId);
  if (!canSee_(user, r)) throw err_('คุณไม่มีสิทธิ์ดูรูปนี้');
  return blobToDataUrl_(DriveApp.getFileById(s_(ph.FileId)).getBlob());
}

/* ============================== Notifications ============================== */

function managers_() {
  return activeEmployees_().filter(function (e) { return isOffice_(e); });
}

/**
 * แจ้งเตือนในหน้าเว็บทำงานผ่าน pollEvents อยู่แล้ว
 * ช่องทางเสริม: อีเมล (Settings NOTIFY_EMAIL=TRUE) และ LINE Messaging API
 * (ตั้ง Script Property ชื่อ LINE_CHANNEL_ACCESS_TOKEN และใส่ LineUserId ในชีต Employees)
 */
/**
 * แจ้งเตือนแบบไม่ให้ผู้ใช้รอ: เก็บงานแจ้งเตือนเข้าคิว (cache) แล้วตอบหน้าเว็บทันที
 * หน้าเว็บเรียก flushNotify ต่อทันทีเบื้องหลัง · ถ้าไม่ได้เรียก pollEvents ของเครื่องใดก็ได้จะส่งให้ภายใน ~30 วินาที
 * pushOnly: ส่งเฉพาะแจ้งเตือนมือถือ (ไม่ส่งอีเมล/LINE) — รวมเป็นการส่ง Web Push ครั้งเดียว
 */
const NQ_KEY = 'notifyQ';
function notify_(emps, subject, body, pushOnly) {
  const ids = (emps || []).map(function (e) { return e && e.id; }).filter(Boolean);
  const push = (pushOnly || []).map(function (e) { return e && e.id; }).filter(Boolean);
  if (!ids.length && !push.length) return;
  const job = { ids: ids, push: push, subject: String(subject || '').slice(0, 300), body: String(body || '').slice(0, 1200), at: Date.now() };
  const lock = LockService.getScriptLock();
  let queued = false;
  try {
    if (lock.tryLock(3000)) {
      try {
        const c = CacheService.getScriptCache();
        let q = []; try { q = JSON.parse(c.get(NQ_KEY) || '[]'); } catch (e) { q = []; }
        q.push(job);
        c.put(NQ_KEY, JSON.stringify(q.slice(-40)), 21600);
        queued = true;
      } finally { lock.releaseLock(); }
    }
  } catch (e) { console.warn('notify queue', e); }
  if (!queued) sendJob_(job);   // คิวไม่ว่าง → ส่งทันทีแบบเดิม (ไม่ให้แจ้งเตือนหาย)
}

/** ส่งแจ้งเตือนที่ค้างในคิว (action: flushNotify · และเรียกจาก pollEvents) */
function flushNotify_() {
  const c = CacheService.getScriptCache();
  if (!c.get(NQ_KEY)) return { sent: 0 };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return { sent: 0, busy: true };
  let q = [];
  try {
    try { q = JSON.parse(c.get(NQ_KEY) || '[]'); } catch (e) { q = []; }
    c.remove(NQ_KEY);
  } finally { lock.releaseLock(); }
  q.forEach(function (job) { try { sendJob_(job); } catch (e) { console.warn('notify send', e); } });
  return { sent: q.length };
}

function sendJob_(job) {
  const byId = {};
  activeEmployees_().forEach(function (e) { byId[e.id] = e; });
  const emps = job.ids.map(function (id) { return byId[id]; }).filter(Boolean);
  const extra = job.push.map(function (id) { return byId[id]; }).filter(Boolean);
  notifyNow_(emps, job.subject, job.body, extra);
}

function notifyNow_(emps, subject, body, pushExtra) {
  emps = emps || [];
  if (!emps.length && !(pushExtra && pushExtra.length)) return;
  let st = {}, url = '', lineToken = '';
  try {
    st = settings_();
    url = ScriptApp.getService().getUrl() || '';
    lineToken = PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN') || '';
  } catch (e) { console.warn(e); }
  const app = st.APP_NAME || DEFAULT_SETTINGS[0][1];
  emps.forEach(function (e) {
    if (truthy_(st.NOTIFY_EMAIL) && e.email) {
      try {
        MailApp.sendEmail({ to: e.email, subject: '[' + app + '] ' + subject, body: body + (url ? '\n\nเปิดระบบ: ' + url : '') });
      } catch (x) { console.warn('mail', x); }
    }
    if (lineToken && e.lineUserId) {
      try {
        UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
          method: 'post', contentType: 'application/json', muteHttpExceptions: true,
          headers: { Authorization: 'Bearer ' + lineToken },
          payload: JSON.stringify({ to: e.lineUserId, messages: [{ type: 'text', text: (subject + '\n' + body + (url ? '\n' + url : '')).slice(0, 4900) }] })
        });
      } catch (x) { console.warn('line', x); }
    }
  });
  // แจ้งเตือนเข้ามือถือ (Web Push) — แสดงแค่ 3 บรรทัดแรกบนหน้าจอล็อก · ส่งครั้งเดียวรวมผู้รับเฉพาะ push
  try {
    pushTo_(emps.concat(pushExtra || []), { title: subject, body: pushBody_(body) });
  } catch (x) { console.warn('push', x); }
}

/* ============================== Web Push (แจ้งเตือนบนมือถือ) ==============================
 * ส่งแจ้งเตือนเข้ามือถือ/คอมของพนักงานแม้ไม่ได้เปิดหน้าเว็บ — มาตรฐาน Web Push + VAPID (ไม่ต้องสมัครบริการภายนอก)
 * - กุญแจ VAPID สร้างอัตโนมัติครั้งแรก เก็บใน Script Properties (VAPID_PUBLIC / VAPID_PRIVATE) — กุญแจลับไม่ออกจากเซิร์ฟเวอร์
 * - ส่งแบบไม่มีเนื้อหา (ไม่ต้องเข้ารหัส payload) แล้วให้ Service Worker มารับข้อความจากคิวด้วยรหัสลับของเครื่องนั้น
 * - iPhone/iPad: ต้อง "เพิ่มไปยังหน้าจอโฮม" แล้วเปิดจากไอคอนก่อน (iOS 16.4 ขึ้นไป)
 */
const PUSH_HOST_RE = /^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)$/;
const PUSH_QUEUE_MAX = 10;

/** ECDSA P-256 (ES256) ด้วย BigInt — Apps Script ไม่มีฟังก์ชันลงนาม ES256 ในตัว */
const EC_ = (function () {
  const H = function (h) { return BigInt('0x' + h); };
  const P = H('ffffffff00000001000000000000000000000000ffffffffffffffffffffffff');
  const N = H('ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
  const G = [H('6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'),
    H('4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5'), BigInt(1)];
  const ZERO = BigInt(0), ONE = BigInt(1), TWO = BigInt(2), THREE = BigInt(3), FOUR = BigInt(4), EIGHT = BigInt(8);
  const INF = [ZERO, ONE, ZERO];
  function mod(a, m) { const r = a % m; return r < ZERO ? r + m : r; }
  function inv(a, m) {
    let lm = ONE, hm = ZERO, low = mod(a, m), high = m;
    while (low > ONE) { const q = high / low; const nm = hm - lm * q, nw = high - low * q; hm = lm; high = low; lm = nm; low = nw; }
    return mod(lm, m);
  }
  // จุดแบบ Jacobian [X, Y, Z] — Z = 0 คือจุดอนันต์
  function dbl(p) {
    if (p[2] === ZERO || p[1] === ZERO) return INF;
    const zz = mod(p[2] * p[2], P), yy = mod(p[1] * p[1], P);
    const m = mod(THREE * (p[0] - zz) * (p[0] + zz), P);
    const s = mod(FOUR * p[0] * yy, P);
    const x3 = mod(m * m - TWO * s, P);
    return [x3, mod(m * (s - x3) - EIGHT * yy * yy, P), mod(TWO * p[1] * p[2], P)];
  }
  function add(p, q) {
    if (p[2] === ZERO) return q;
    if (q[2] === ZERO) return p;
    const z1 = mod(p[2] * p[2], P), z2 = mod(q[2] * q[2], P);
    const u1 = mod(p[0] * z2, P), u2 = mod(q[0] * z1, P);
    const s1 = mod(p[1] * q[2] * z2, P), s2 = mod(q[1] * p[2] * z1, P);
    const h = mod(u2 - u1, P), r = mod(s2 - s1, P);
    if (h === ZERO) return r === ZERO ? dbl(p) : INF;
    const hh = mod(h * h, P), hhh = mod(h * hh, P), v = mod(u1 * hh, P);
    const x3 = mod(r * r - hhh - TWO * v, P);
    return [x3, mod(r * (v - x3) - s1 * hhh, P), mod(p[2] * q[2] * h, P)];
  }
  function mul(k, pt) {
    let r = INF, a = pt;
    while (k > ZERO) { if (k & ONE) r = add(r, a); a = dbl(a); k >>= ONE; }
    return r;
  }
  function affine(p) { const zi = inv(p[2], P), zi2 = mod(zi * zi, P); return [mod(p[0] * zi2, P), mod(p[1] * zi2 * zi, P)]; }
  function hex32(x) { let h = x.toString(16); while (h.length < 64) h = '0' + h; return h; }
  function toHex(bytes) { let s = ''; for (let i = 0; i < bytes.length; i++) { const v = (bytes[i] + 256) % 256; s += (v < 16 ? '0' : '') + v.toString(16); } return s; }
  function fromHex(h) { const out = []; for (let i = 0; i < h.length; i += 2) { const v = parseInt(h.substr(i, 2), 16); out.push(v > 127 ? v - 256 : v); } return out; }
  function sha(text) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text); }
  function randScalar() {
    for (let i = 0; i < 20; i++) {
      const k = H(toHex(sha(Utilities.getUuid() + Utilities.getUuid() + Date.now() + ':' + Math.random() + ':' + i)));
      if (k > ZERO && k < N) return k;
    }
    throw new Error('random');
  }
  return {
    N: N, hex32: hex32, toHex: toHex, fromHex: fromHex, randScalar: randScalar,
    /** กุญแจสาธารณะแบบ uncompressed (65 ไบต์) */
    publicBytes: function (d) { const q = affine(mul(d, G)); return [4].concat(fromHex(hex32(q[0]) + hex32(q[1]))); },
    /** ลงนามข้อความ ASCII → r||s 64 ไบต์ (รูปแบบ JWS) */
    sign: function (text, d) {
      const e = H(toHex(sha(text)));
      for (;;) {
        const k = randScalar();
        const r = mod(affine(mul(k, G))[0], N);
        if (r === ZERO) continue;
        const s = mod(inv(k, N) * (e + r * d), N);
        if (s === ZERO) continue;
        return fromHex(hex32(r) + hex32(s));
      }
    }
  };
})();

/** ข้อความบนหน้าจอล็อก: 3 บรรทัดแรกที่ไม่ว่าง ไม่เกิน 160 ตัวอักษร */
function pushBody_(body) {
  return String(body || '').split('\n').filter(function (x) { return x.trim(); }).slice(0, 3).join('\n').slice(0, 160);
}

function b64u_(bytes) { return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, ''); }
function ascii_(s) { const out = []; for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 127); return out; }

/** กุญแจ VAPID ของระบบ (สร้างครั้งแรกอัตโนมัติ) */
function vapidKeys_() {
  const props = PropertiesService.getScriptProperties();
  let pub = props.getProperty('VAPID_PUBLIC'), prv = props.getProperty('VAPID_PRIVATE');
  if (pub && prv) return { pub: pub, prv: prv };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw err_('ระบบไม่ว่าง กรุณาลองใหม่อีกครั้ง');
  try {
    pub = props.getProperty('VAPID_PUBLIC'); prv = props.getProperty('VAPID_PRIVATE');
    if (!(pub && prv)) {
      const d = EC_.randScalar();
      prv = EC_.hex32(d);
      pub = b64u_(EC_.publicBytes(d));
      props.setProperties({ VAPID_PUBLIC: pub, VAPID_PRIVATE: prv });
    }
  } finally { lock.releaseLock(); }
  return { pub: pub, prv: prv };
}

/** หัวข้อ Authorization ของ VAPID ต่อปลายทาง (จำไว้ 5 ชม. · JWT อายุ 12 ชม.) */
function vapidAuth_(endpoint, keys) {
  const aud = (String(endpoint).match(/^https:\/\/[^\/]+/) || [''])[0];
  const cache = CacheService.getScriptCache();
  const ck = 'vapid_' + b64u_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, aud + '|' + keys.pub)).slice(0, 24);
  let jwt = cache.get(ck);
  if (!jwt) {
    let sub = '';
    try { sub = ScriptApp.getService().getUrl() || ''; } catch (e) {}
    if (!/^https:\/\//.test(sub)) sub = 'https://script.google.com';
    const head = b64u_(ascii_(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
    const body = b64u_(ascii_(JSON.stringify({ aud: aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: sub })));
    jwt = head + '.' + body + '.' + b64u_(EC_.sign(head + '.' + body, BigInt('0x' + keys.prv)));
    try { cache.put(ck, jwt, 5 * 3600); } catch (e) {}
  }
  return 'vapid t=' + jwt + ', k=' + keys.pub;
}

function pushBoxKey_(sid, secret) {
  return 'pbox_' + b64u_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(sid) + ':' + String(secret))).slice(0, 40);
}

function cleanEndpoint_(v) {
  const ep = String(v || '').trim();
  const m = ep.match(/^https:\/\/([^\/:?#]+)(\/|$)/);
  if (!m || ep.length > 1000 || !PUSH_HOST_RE.test(m[1].toLowerCase())) throw err_('เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือน (ปลายทางไม่ถูกต้อง)');
  return ep;
}

/** ส่ง public key ให้หน้าเว็บใช้สมัครรับแจ้งเตือน */
function pushKey_(user) {
  return { publicKey: vapidKeys_().pub };
}

/** ลงทะเบียนเครื่องนี้ให้รับแจ้งเตือนของผู้ใช้ที่เข้าสู่ระบบอยู่ (เครื่องเดิมเปลี่ยนเจ้าของได้ — ยึดคนล่าสุด) */
function pushSubscribe_(user, p) {
  const ep = cleanEndpoint_(p.endpoint);
  const keys = p.keys || {};
  const p256 = String(keys.p256dh || '').replace(/[^\w-]/g, '').slice(0, 200);
  const auth = String(keys.auth || '').replace(/[^\w-]/g, '').slice(0, 100);
  const secret = b64u_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid())).slice(0, 32);
  const ua = String(p.ua || '').slice(0, 200);
  const sid = withLock_(function () {
    ensureSheet_('Push_Subs');
    const t = table_('Push_Subs');
    const now = now_();
    const ex = t.rows.filter(function (r) { return s_(r.Endpoint) === ep; })[0];
    if (ex) {
      ex.EmployeeId = user.id; ex.EmployeeName = user.name; ex.P256dh = p256; ex.Auth = auth; ex.Secret = secret;
      ex.UserAgent = ua; ex.Active = 'TRUE'; ex.LastStatus = 'ลงทะเบียนใหม่ ' + now;
      save_(t, ex);
      return s_(ex.SubId);
    }
    const id = newId_('PS');
    append_('Push_Subs', {
      SubId: id, EmployeeId: user.id, EmployeeName: user.name, Endpoint: ep, P256dh: p256, Auth: auth, Secret: secret,
      UserAgent: ua, CreatedAt: now, LastSentAt: '', LastStatus: '', Active: 'TRUE'
    });
    return id;
  });
  return { sid: sid, k: secret };
}

/** เลิกรับแจ้งเตือนบนเครื่องนี้ (เช่น ออกจากระบบบนเครื่องที่ใช้ร่วมกัน) */
function pushUnsubscribe_(user, p) {
  if (!hasSheet_('Push_Subs')) return { count: 0 };
  const ep = String(p.endpoint || '').trim();
  if (!ep) return { count: 0 };
  return withLock_(function () {
    const t = table_('Push_Subs');
    let n = 0;
    t.rows.forEach(function (r) {
      if (s_(r.Endpoint) !== ep || !truthy_(r.Active)) return;
      if (s_(r.EmployeeId) !== user.id && !isMgr_(user)) return;
      r.Active = 'FALSE'; r.LastStatus = 'ปิดโดย ' + user.name + ' ' + now_();
      save_(t, r); n++;
    });
    return { count: n };
  });
}

/** ส่งแจ้งเตือนทดสอบไปทุกเครื่องของผู้ใช้เอง */
function pushTest_(user) {
  const r = pushTo_([user], { title: 'ทดสอบการแจ้งเตือน', body: 'เครื่องนี้รับแจ้งเตือนงานแพ็กได้แล้ว — ' + user.name });
  if (!r.total) throw err_('ยังไม่มีเครื่องที่เปิดรับแจ้งเตือนของคุณ');
  return r;
}

/** Service Worker มารับข้อความ (ไม่ต้องมี token — ใช้รหัสลับประจำเครื่องแทน) */
function pushPeek_(p) {
  const sid = String(p.sid || '').slice(0, 40), k = String(p.k || '').slice(0, 64);
  if (!sid || !k) return null;
  const cache = CacheService.getScriptCache();
  const key = pushBoxKey_(sid, k);
  let q = [];
  try { q = JSON.parse(cache.get(key) || '[]'); } catch (e) { q = []; }
  if (!q.length) return null;
  const msg = q.shift();
  if (q.length) cache.put(key, JSON.stringify(q), 21600); else cache.remove(key);
  msg.more = q.length;
  return msg;
}

/**
 * ส่งแจ้งเตือนถึงพนักงาน (ทุกเครื่องที่เปิดรับไว้) — ไม่ทำให้การบันทึกงานล้มเหลวแม้ส่งไม่สำเร็จ
 * msg: { title, body, url }
 */
function pushTo_(emps, msg) {
  const out = { total: 0, sent: 0, failed: 0, removed: 0 };
  if (!emps || !emps.length || !hasSheet_('Push_Subs')) return out;
  const ids = {};
  emps.forEach(function (e) { if (e && e.id) ids[e.id] = 1; });
  const t = table_('Push_Subs');
  const subs = t.rows.filter(function (r) { return ids[s_(r.EmployeeId)] && truthy_(r.Active) && s_(r.Endpoint); });
  out.total = subs.length;
  if (!subs.length) return out;
  const keys = vapidKeys_();
  const cache = CacheService.getScriptCache();
  const item = {
    id: newId_('N'), at: now_(),
    title: String(msg.title || 'งานแพ็กสินค้า').slice(0, 120),
    body: String(msg.body || '').slice(0, 240),
    url: String(msg.url || '#/dispatch-tasks').slice(0, 200)
  };
  const reqs = [];
  subs.forEach(function (r) {
    try {
      const key = pushBoxKey_(s_(r.SubId), s_(r.Secret));
      let q = [];
      try { q = JSON.parse(cache.get(key) || '[]'); } catch (e) { q = []; }
      q.push(item);
      cache.put(key, JSON.stringify(q.slice(-PUSH_QUEUE_MAX)), 21600);
      reqs.push({
        url: s_(r.Endpoint), method: 'post', payload: '', muteHttpExceptions: true, followRedirects: false,
        headers: { TTL: '86400', Urgency: 'high', Authorization: vapidAuth_(s_(r.Endpoint), keys) }
      });
    } catch (e) { console.warn('push prep', e); reqs.push(null); }
  });
  let res = [];
  try { res = UrlFetchApp.fetchAll(reqs.filter(function (x) { return x; })); } catch (e) { console.warn('push send', e); }
  let j = 0;
  const now = now_();
  subs.forEach(function (r, i) {
    if (!reqs[i]) { out.failed++; return; }
    const resp = res[j++];
    const code = resp ? resp.getResponseCode() : 0;
    try {
      if (code >= 200 && code < 300) { out.sent++; setCell_(t, r, 'LastSentAt', now); setCell_(t, r, 'LastStatus', 'ส่งแล้ว ' + code); }
      else if (code === 404 || code === 410) { out.removed++; setCell_(t, r, 'Active', 'FALSE'); setCell_(t, r, 'LastStatus', 'เครื่องยกเลิกการรับแจ้งเตือน (' + code + ') ' + now); }
      else { out.failed++; setCell_(t, r, 'LastStatus', 'ส่งไม่สำเร็จ ' + code + ' ' + now); }
    } catch (e) { console.warn('push status', e); }
  });
  return out;
}

/* ===================== แจ้งเตือนปฏิทิน BSKO ผ่านมือถือ (Web Push) =====================
 * อ่านชีต Calendar ของ BSKO Warehouse (อ่านอย่างเดียว) แล้วส่งแจ้งเตือนถึงพนักงานทุกคนที่เปิดรับแจ้งเตือนไว้
 * - ทุกวันหลัง CAL_PUSH_HOUR น.: สรุปกิจกรรมวันนี้ (+ จำนวนของพรุ่งนี้) 1 ครั้ง
 * - กิจกรรมของวันนี้ที่เพิ่มภายหลัง: แจ้งเพิ่มเฉพาะรายการใหม่ (ไม่ส่งซ้ำ)
 * - ไม่ต้องติดตั้ง Trigger: ตรวจแบบ lazy ทุก ~10 นาที เมื่อมีหน้าเว็บเรียก pollEvents / summary
 */
const BSKO_SPREADSHEET_ID = '1nkotoSZ7Vtsy8rAvM2youKiHqYabGNK2Os2Osga5L2Q';
const CAL_PUSH_HOUR = 7;
const CAL_TYPE_TH = { TASK: 'งาน', CLEANING: 'ทำความสะอาด', OTHER: 'อื่น ๆ' };

function calDayStr_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  const t = String(v == null ? '' : v).trim().replace(/^'/, '');
  return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : '';
}

/** วันนี้เป็นวันของกิจกรรมนี้หรือไม่ (ทำซ้ำรายสัปดาห์ / รายเดือน — วันที่เกินสิ้นเดือนเลื่อนเป็นวันสุดท้ายของเดือน) */
function calOccursOn_(ev, day) {
  if (day < ev.date || (ev.until && day > ev.until)) return false;
  if (ev.repeat === 'WEEKLY') {
    const diff = Math.round((Date.parse(day + 'T00:00:00Z') - Date.parse(ev.date + 'T00:00:00Z')) / 86400000);
    return diff % 7 === 0;
  }
  if (ev.repeat === 'MONTHLY') {
    const y = +day.slice(0, 4), m = +day.slice(5, 7), d = +day.slice(8, 10);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return d === Math.min(+ev.date.slice(8, 10), last);
  }
  return day === ev.date;
}

function calRowsBsko_() {
  const sh = SpreadsheetApp.openById(BSKO_SPREADSHEET_ID).getSheetByName('Calendar');
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 14).getValues().map(function (r) {
    return {
      id: s_(r[0]), date: calDayStr_(r[1]), title: s_(r[2]), type: s_(r[3]).toUpperCase() || 'TASK', company: s_(r[4]).toUpperCase(),
      repeat: s_(r[5]).toUpperCase() || 'NONE', until: calDayStr_(r[6]), status: s_(r[8]).toUpperCase() || 'ACTIVE',
      done: s_(r[13]).split(',').map(function (x) { return x.trim(); })
    };
  });
}

function calEventsOn_(day, rows) {
  return (rows || calRowsBsko_()).filter(function (e) {
    return e.id && e.date && e.title && e.status === 'ACTIVE' && e.done.indexOf(day) < 0 && calOccursOn_(e, day);
  });
}

function calLine_(e) {
  return '• ' + (CAL_TYPE_TH[e.type] ? '[' + CAL_TYPE_TH[e.type] + '] ' : '') + e.title + (e.company ? ' (' + e.company + ')' : '');
}

/** force = true: ข้ามการหน่วงเวลา/ชั่วโมง (ใช้ทดสอบ) */
function calendarPush_(force) {
  const cache = CacheService.getScriptCache();
  if (!force && cache.get('calChk')) return null;
  cache.put('calChk', '1', 600);
  if (!force && Number(Utilities.formatDate(new Date(), TZ, 'H')) < CAL_PUSH_HOUR) return null;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(2000)) return null;
  try {
    const props = PropertiesService.getScriptProperties();
    const today = today_();
    let st = {};
    try { st = JSON.parse(props.getProperty('calPushSent') || '{}'); } catch (e) { st = {}; }
    if (st.d !== today) st = { d: today, ids: [] };
    const rows = calRowsBsko_();
    const list = calEventsOn_(today, rows);
    const fresh = list.filter(function (e) { return st.ids.indexOf(e.id) < 0; });
    const first = !st.sent;
    if (!fresh.length && !first) return { sent: 0 };
    let msg = null;
    if (first) {
      const tmr = Utilities.formatDate(new Date(Date.now() + 86400000), TZ, 'yyyy-MM-dd');
      const nT = calEventsOn_(tmr, rows).length;
      if (list.length) {
        msg = {
          title: 'ปฏิทินวันนี้ · ' + list.length + ' รายการ',
          body: list.slice(0, 5).map(calLine_).join('\n') + (list.length > 5 ? '\nและอีก ' + (list.length - 5) + ' รายการ' : '') + (nT ? '\nพรุ่งนี้มี ' + nT + ' รายการ' : '')
        };
      } else if (nT) {
        msg = { title: 'ปฏิทินพรุ่งนี้ · ' + nT + ' รายการ', body: 'วันนี้ไม่มีกิจกรรมในปฏิทิน · พรุ่งนี้มี ' + nT + ' รายการ เปิดดูที่หน้าภาพรวม' };
      }
    } else {
      msg = { title: 'เพิ่มในปฏิทินวันนี้ · ' + fresh.length + ' รายการ', body: fresh.slice(0, 5).map(calLine_).join('\n') };
    }
    let out = { sent: 0 };
    if (msg) { msg.url = '#/dashboard'; out = pushTo_(activeEmployees_(), msg); out.title = msg.title; out.body = msg.body; }
    st.sent = 1;
    st.ids = list.map(function (e) { return e.id; }).slice(0, 300);
    props.setProperty('calPushSent', JSON.stringify(st));
    return out;
  } finally { lock.releaseLock(); }
}

/** หน้าเว็บเรียกทุก POLL_SECONDS วินาที — คืนเหตุการณ์ใหม่ที่เกี่ยวกับผู้ใช้ */
function pollEvents_(user, p) {
  // ส่งแจ้งเตือนที่ค้างคิว (กรณีหน้าเว็บที่สั่งงานปิดไปก่อนเรียก flushNotify) — คิวว่าง = อ่าน cache ครั้งเดียว
  try { flushNotify_(); } catch (e) { console.warn('flush in poll', e); }
  try { calendarPush_(); } catch (e) { console.warn('calendar push', e); }
  const since = Number(p.sinceRow) || 0;
  // ทางลัด: ไม่มีบันทึกใหม่ตั้งแต่ครั้งก่อน → ตอบทันทีโดยไม่ต้องเปิดชีต (หน้าเว็บถามทุก 30 วินาที)
  const known = Number(CacheService.getScriptCache().get('logLast') || 0);
  if (since && known && known <= since) return { lastRow: since, events: [], changed: false, rev: rev_() };
  const sh = sheet_('Task_Status_Log');
  const last = sh.getLastRow();
  try { CacheService.getScriptCache().put('logLast', String(last), 600); } catch (e) {}
  const out = { lastRow: last, events: [], changed: false };
  if (!since || last <= since) return out;
  out.changed = true; // มีความเคลื่อนไหวใหม่ — หน้าเว็บรีเฟรชรายการเงียบ ๆ (เช่น มีคนรับงานส่วนกลางไปแล้ว)
  const start = Math.max(since + 1, last - 299, 2);
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  const rows = sh.getRange(start, 1, last - start + 1, headers.length).getValues();
  const mgr = isOffice_(user), acct = isAcct_(user);
  rows.forEach(function (row) {
    const x = {};
    headers.forEach(function (h, i) { x[h] = s_(row[i]); });
    if (x.ActorId === user.id) return;
    let hit = false;
    if ((x.Action === 'สร้างงาน' || x.Action === 'มอบหมายใหม่' || x.Action === 'อนุมัติข้อยกเว้นรูปหลักฐาน') &&
        x.AssigneeId === user.id) hit = true;
    // งานส่งให้ทุกคน: แจ้งพนักงานแพ็กทุกคน
    if ((x.Action === 'สร้างงาน' || x.Action === 'มอบหมายใหม่') && !x.AssigneeId && !mgr) hit = true;
    if (mgr && (x.ToStatus === ST.PROBLEM || x.ToStatus === ST.PACKED) && x.Action === 'เปลี่ยนสถานะ') hit = true;
    // ข้อความจากพนักงานบัญชี / ผู้ดูแล → แจ้งพนักงานในหน้าเว็บ · พนักงานบัญชี: แจ้งเฉพาะงานที่เพิ่งแพ็กเสร็จ (พร้อมแนบบิล)
    if (x.Action === 'ข้อความถึงพนักงานแพ็ก' && !acct) hit = true;
    if (x.Action === 'เอกสารบัญชี' && x.ToStatus === 'ไม่แนบเอกสาร (ส่งแยก)' && !acct) hit = true;
    if (acct) hit = x.Action === 'เปลี่ยนสถานะ' && x.ToStatus === ST.PACKED;
    if (hit) out.events.push({ taskId: x.TaskId, action: x.Action, actor: x.ActorName, to: x.ToStatus, assigneeId: x.AssigneeId, detail: x.Detail.slice(0, 200) });
  });
  // ส่งรายการล่าสุดกลับไปพร้อมกันเลย — หน้าเว็บไม่ต้องเรียกโหลดซ้ำอีกรอบ (เร็วขึ้น ~2 วินาทีต่อการเปลี่ยนแปลง)
  if (p.withData) {
    out.mine = listTasks_(user, { mine: true }).tasks;
    if (mgr) {
      out.employees = empsOpen_();
      out.board = listTasks_(user, (p.filters && typeof p.filters === 'object') ? p.filters : { status: 'open' });
    }
  }
  return out;
}

/* ============================== ลูกค้า / ผู้จำหน่าย ============================== */
/* อ่านชีตแบบบล็อก (A รหัส · B ชื่อ · C หัวข้อ · D… ค่า) — ตรรกะเดียวกับ BSKO Warehouse (backend/Transactions.gs) */

const PARTNER_MAX_COLS_ = 8;
function partnerFieldOf_(label) {
  const l = String(label || '').replace(/[:：]/g, '').trim().toLowerCase();
  if (!l) return null;
  if (l.indexOf('ที่อยู่') >= 0 || l.indexOf('address') >= 0) return 'address';
  if (l.indexOf('โทร') >= 0 || l.indexOf('tel') >= 0 || l.indexOf('phone') >= 0 || l.indexOf('มือถือ') >= 0) return 'phone';
  if (l.indexOf('ภาษี') >= 0 || l.indexOf('tax') >= 0) return 'taxId';
  if (l.indexOf('สาขา') >= 0 || l.indexOf('branch') >= 0) return 'branch';
  return 'note';
}
function partnerCleanPhone_(v) {
  v = String(v || '').trim();
  if (!v || /^#/.test(v)) return '';
  if (/^-?\d+(\.\d+)?E[+-]?\d+$/i.test(v)) return '';
  return v.replace(/^[-=]+/, '').trim();
}
function partnerCleanTax_(v) {
  const d = String(v || '').replace(/[\s\-]/g, '');
  if (/^\d{12}$/.test(d)) return '0' + d;
  return /^\d{13}$/.test(d) ? d : String(v || '').trim();
}
const PARTNER_JUNK_RE_ = (function () {
  const tail = 'การชำระเงิน'; let re = '';
  for (let i = tail.length - 1; i >= 0; i--) re = '(?:' + tail.charAt(i) + re + ')?';
  return new RegExp('เงื่อนไข' + re, 'g');
})();
function partnerCleanAddress_(v) {
  return String(v || '').replace(PARTNER_JUNK_RE_, ' ')
    .replace(/\s*,\s*/g, ', ').replace(/\s+/g, ' ').replace(/^[,\s]+|[,\s]+$/g, '');
}
function parsePartnerBlocks_(rows) {
  const out = [], seen = {}; let cur = null, last = null;
  rows.forEach(function (r) {
    const code = s_(r[0]).trim(), name = s_(r[1]).trim(), label = s_(r[2]).trim();
    if (/^รหัส/.test(code) || /^code$/i.test(code)) { cur = null; last = null; return; }
    const vals = [];
    for (let c = 3; c < r.length; c++) {
      const v = s_(r[c]).trim();
      if (v && !/^#(ERROR|REF|N\/A|VALUE|NAME|DIV)/i.test(v)) vals.push(v);
    }
    if (code) {
      const k = code.toUpperCase();
      if (seen[k]) cur = seen[k];
      else { cur = { code: code, name: name, address: '', phone: '', taxId: '', branch: '', note: '' }; out.push(cur); seen[k] = cur; }
      last = null;
    } else if (cur && name && !cur.name) cur.name = name;
    if (!cur) return;
    const f = partnerFieldOf_(label) || last;
    if (!f) return;
    if (label) last = f;
    vals.forEach(function (v) {
      let g = f;
      if (/@/.test(v) || (f === 'taxId' && !/^[\d\s\-]+$/.test(v))) g = 'note';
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
/** รายชื่อลูกค้า + ผู้จำหน่าย (ทั้ง 2 ชีต) สำหรับช่องเลือกลูกค้าตอนสั่งงาน — เฉพาะผู้สั่งงาน (ผู้ดูแล/พนักงานสต๊อกสินค้า) · cache 6 ชม. */
function partners_(user, p) {
  requireMgr_(user);
  const key = 'partners_v2';
  if (!p.force) { const hit = cacheGet_(key); if (hit) return hit; }
  let book;
  try { book = SpreadsheetApp.openById(PARTNER_SPREADSHEET_ID); }
  catch (e) { throw err_('เปิดชีตรายละเอียดลูกค้า / ผู้จำหน่ายไม่ได้: ' + (e && e.message || e)); }
  const read = function (name) {
    const sh = book.getSheetByName(name);
    if (!sh || sh.getLastRow() < 1) return [];
    const rg = sh.getRange(1, 1, sh.getLastRow(), Math.min(PARTNER_MAX_COLS_, Math.max(4, sh.getLastColumn())));
    return parsePartnerBlocks_(rg.getDisplayValues ? rg.getDisplayValues() : rg.getValues());
  };
  const out = { customers: read(PARTNER_SHEETS.CUSTOMER), suppliers: read(PARTNER_SHEETS.SUPPLIER), loadedAt: now_() };
  cachePut_(key, out, 21600);
  return out;
}
/** รายชื่อสำหรับช่องเลือกลูกค้า = ชีตรายชื่อ + รายชื่อที่กรอกใหม่ (ชีต Partner_Added ในฐานข้อมูลคลัง) */
function partnersAll_(user, p) {
  const base = partners_(user, p);
  let added = [];
  try { added = partnerAddedRows_(); } catch (e) { console.error('partnerAdded read: ' + (e && e.message || e)); }
  return mergePartnerAdded_(base, added);
}

/* ========== ลูกค้าที่กรอกใหม่จากออเดอร์ (ชีต Partner_Added ในฐานข้อมูลคลัง · Append-only) ==========
 * ใช้ชีตเดียวกับระบบคลัง (หน้ารับเข้า / ตัดสต๊อก / ใบรับเข้า) — หัวตารางต้องตรงกับ CONFIG.HEADERS.Partner_Added ของระบบคลัง */
const PARTNER_ADDED_SHEET = 'Partner_Added';
const PARTNER_ADDED_COLS = ['Recorded At', 'Kind', 'Partner Code', 'Partner Name', 'Address', 'Phone', 'Source', 'Company Code', 'Reference', 'Recorded By', 'Role'];
function partnerNorm_(s) { return String(s == null ? '' : s).replace(/^'/, '').replace(/\s+/g, ' ').trim().toLowerCase(); }
function partnerAddrKey_(s) { return String(s == null ? '' : s).replace(/^'/, '').replace(/โทร\.?|tel\.?/gi, '').replace(/[\s,]+/g, '').toLowerCase(); }
function partnerAddedSheet_(create) {
  const book = SpreadsheetApp.openById(BSKO_SPREADSHEET_ID);
  let sh = book.getSheetByName(PARTNER_ADDED_SHEET);
  if (!sh && create) {
    sh = book.insertSheet(PARTNER_ADDED_SHEET);
    sh.getRange(1, 1, 1, PARTNER_ADDED_COLS.length).setValues([PARTNER_ADDED_COLS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}
function partnerAddedRows_() {
  const sh = partnerAddedSheet_(false);
  if (!sh || sh.getLastRow() < 2) return [];
  const un = function (v) { return s_(v).replace(/^'/, ''); };
  return sh.getRange(2, 1, sh.getLastRow() - 1, PARTNER_ADDED_COLS.length).getValues().map(function (r) {
    return { at: r[0] instanceof Date ? r[0].toISOString() : s_(r[0]), kind: s_(r[1]) === 'SUPPLIER' ? 'SUPPLIER' : 'CUSTOMER',
      code: un(r[2]), name: un(r[3]), address: un(r[4]), phone: un(r[5]), source: s_(r[6]), company: s_(r[7]), ref: un(r[8]), by: un(r[9]) };
  }).filter(function (x) { return x.name || x.code; });
}
function partnerFind_(list, code, name) {
  const c = partnerNorm_(code), n = partnerNorm_(name);
  for (let i = 0; i < list.length; i++) {
    const x = list[i];
    if (c && partnerNorm_(x.code) === c) return x;
    if (n && partnerNorm_(x.name) === n) return x;
  }
  return null;
}
/** เหมือน mergePartnerAdded_ ของระบบคลัง: มีในชีตแล้ว → แนบที่อยู่ใหม่ (addedAddress) · ยังไม่มี → เพิ่มรายการใหม่ (added) */
function mergePartnerAdded_(base, added) {
  const out = { customers: (base.customers || []).map(function (x) { return Object.assign({}, x); }),
    suppliers: (base.suppliers || []).map(function (x) { return Object.assign({}, x); }), loadedAt: base.loadedAt };
  const all = out.customers.concat(out.suppliers);
  added.slice().sort(function (a, b) { return a.at < b.at ? -1 : 1; }).forEach(function (a) {
    const hit = partnerFind_(all, a.code, a.name);
    if (hit && !hit.added) {
      if (a.address && partnerAddrKey_(a.address) !== partnerAddrKey_(hit.address)) { hit.addedAddress = a.address; hit.addedAt = a.at; hit.addedBy = a.by; hit.addedSource = a.source; }
      return;
    }
    if (hit) {
      if (a.address) hit.address = a.address;
      if (a.phone) hit.phone = a.phone;
      if (a.code && !hit.code) hit.code = a.code;
      hit.updatedAt = a.at; hit.updatedBy = a.by;
      return;
    }
    const x = { code: a.code, name: a.name || a.code, address: a.address, phone: a.phone, taxId: '', branch: '', note: '',
      added: true, source: a.source, company: a.company, ref: a.ref, recordedBy: a.by, recordedAt: a.at, updatedAt: a.at, updatedBy: a.by };
    (a.kind === 'SUPPLIER' ? out.suppliers : out.customers).push(x);
    all.push(x);
  });
  return out;
}
/** ลูกค้าในออเดอร์: ชื่อที่ยังไม่มีในรายชื่อ หรือที่อยู่ที่ต่างจากเดิม → เพิ่มแถวใหม่ (เรียกหลังบันทึกงานสำเร็จ · ผิดพลาดไม่กระทบงาน) */
function noteCustomer_(user, c) {
  try {
    const name = String(c.name || '').trim(), code = String(c.code || '').trim(), addr = cleanAddress_(c.address);
    if (!name && !code) return false;
    let base = { customers: [], suppliers: [] };
    try { base = partners_(user, {}); } catch (e) { /* ชีตรายชื่อเปิดไม่ได้ → เทียบกับรายการที่กรอกไว้แล้วเท่านั้น */ }
    const known = function (list) {
      const hit = partnerFind_(list, code, name);
      if (!hit) return false;
      if (!addr) return true;
      const k = partnerAddrKey_(addr);
      return k === partnerAddrKey_(hit.address) || k === partnerAddrKey_(String(hit.address || '') + (hit.phone || ''));
    };
    if (known((base.customers || []).concat(base.suppliers || []))) return false;
    if (known(partnerAddedRows_().reverse())) return false;
    const safe = function (v, n) { let t = String(v == null ? '' : v).slice(0, n); if (/^[=+\-@]/.test(t)) t = "'" + t; return t; };
    // เบอร์โทรอยู่ในช่องที่อยู่ (ระบบเติม "โทร xxx" ให้) → แยกเก็บในช่อง Phone ด้วย
    const pm = addr.match(/(?:โทร\.?|tel\.?)\s*([0-9][0-9\-\s,]{6,})/i);
    const sh = partnerAddedSheet_(true);
    const row = [new Date(), 'CUSTOMER', safe(code, 40), safe(name, 200), safe(addr, 500), safe(pm ? pm[1].trim() : '', 80),
      'ออเดอร์งานแพ็ก', safe(c.company, 10), safe(c.taskId, 100), safe(user.name, 100), safe(user.role, 30)];
    const at = sh.getLastRow() + 1;
    sh.getRange(at, 3, 1, 4).setNumberFormat('@');
    sh.getRange(at, 1, 1, row.length).setValues([row]);
    return true;
  } catch (e) { console.error('noteCustomer: ' + (e && e.message || e)); return false; }
}

/* ============================== บันทึกการใช้สินค้า ============================== */

function usageRows_() {
  if (!hasSheet_('Usage_Log')) return [];
  return table_('Usage_Log').rows.filter(function (u) { return u.UsageId; });
}
function usageOut_(u, user) {
  const st = s_(u.Status) || USAGE_ST.PENDING;
  const own = s_(u.EmployeeId) === user.id;
  return {
    id: s_(u.UsageId), batchId: s_(u.BatchId), at: s_(u.CreatedAt), empId: s_(u.EmployeeId), empName: s_(u.EmployeeName),
    company: s_(u.Company), taskId: s_(u.TaskId), customer: s_(u.CustomerName),
    code: s_(u.ProductCode), name: s_(u.ProductName), lot: s_(u.Lot), qty: Number(u.Qty) || 0, unit: s_(u.Unit), note: s_(u.Note),
    status: st, checkedBy: s_(u.CheckedBy), checkedAt: s_(u.CheckedAt), checkNote: s_(u.CheckNote),
    voidBy: s_(u.VoidBy), voidAt: s_(u.VoidAt), voidReason: s_(u.VoidReason),
    kind: s_(u.Kind) === USAGE_KIND.ADD ? 'ADD' : 'USE',
    // ลบ (= ยกเลิก เก็บประวัติไว้): ผู้ตัดสต๊อกลบได้ทุกรายการที่ยังไม่ถูกลบ · เจ้าของรายการลบได้เฉพาะที่ยังไม่ตรวจและบันทึกวันนี้
    canVoid: st !== USAGE_ST.VOID && (isMgr_(user) || (st === USAGE_ST.PENDING && own && s_(u.CreatedAt).slice(0, 10) === today_()))
  };
}
function cleanQty_(v) {
  const n = Number(String(v == null ? '' : v).replace(/,/g, ''));
  if (!isFinite(n) || n <= 0) throw err_('จำนวนต้องมากกว่า 0');
  if (n > 1e7) throw err_('จำนวนมากเกินไป');
  return Math.round(n * 1000) / 1000;
}

/** ประเภทบันทึก (คอลัมน์ Kind): ใช้ไป / เพิ่มเข้า — เป็นการบันทึกข้อมูลเท่านั้น ไม่ตัดหรือรับเข้าสต๊อกจริง */
const USAGE_KIND = { USE: 'ใช้', ADD: 'เพิ่ม' };

/** บันทึกสินค้าที่นำมาแพ็ก / ที่เพิ่มเข้า (หลายรายการต่อครั้ง) — ทุกคนที่เข้าสู่ระบบบันทึกได้ · requestId กันบันทึกซ้ำ */
function addUsage_(user, p) {
  requireNotAcct_(user);
  const kind = p.kind === 'ADD' ? USAGE_KIND.ADD : USAGE_KIND.USE;
  const company = cleanCompany_(p.company);
  const raw = Array.isArray(p.items) ? p.items : [];
  if (!raw.length) throw err_('กรุณาเพิ่มสินค้าอย่างน้อย 1 รายการ');
  if (raw.length > USAGE_MAX_ITEMS) throw err_('บันทึกได้ครั้งละไม่เกิน ' + USAGE_MAX_ITEMS + ' รายการ');
  const items = raw.map(function (it, i) {
    const code = String(it && it.code || '').trim().slice(0, 60);
    const name = String(it && it.name || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!code && !name) throw err_('รายการที่ ' + (i + 1) + ': กรุณาเลือกสินค้า');
    let qty;
    try { qty = cleanQty_(it.qty); } catch (e) { throw err_('รายการที่ ' + (i + 1) + ': ' + e.message); }
    return { code: code, name: name || code, lot: String(it.lot || '').trim().toUpperCase().slice(0, 60), qty: qty, unit: String(it.unit || '').trim().slice(0, 30) };
  });
  const note = String(p.note || '').trim().slice(0, 500);
  const taskId = String(p.taskId || '').trim();
  return withLock_(function () {
    return once_(user, p, function () {
      let customer = '';
      if (taskId) {
        const r = findTask_(table_('Tasks'), taskId);
        if (s_(r.Status) === ST.CANCELLED) throw err_('งานนี้ถูกยกเลิกแล้ว');
        customer = s_(r.CustomerName);
      }
      ensureSheet_('Usage_Log');
      ensureHeaderOnce_('Usage_Log', 'Kind');
      const batch = newId_('U'), now = now_();
      const rows = items.map(function (it, i) {
        return {
          UsageId: batch + '-' + (i + 1), BatchId: batch, CreatedAt: now, EmployeeId: user.id, EmployeeName: user.name,
          Company: company, TaskId: taskId, CustomerName: customer, ProductCode: it.code, ProductName: it.name,
          Lot: it.lot, Qty: it.qty, Unit: it.unit, Note: note, Status: USAGE_ST.PENDING, Kind: kind
        };
      });
      appendMany_('Usage_Log', rows);
      if (taskId) {
        log_(taskId, user, kind === USAGE_KIND.ADD ? 'บันทึกการเพิ่มสินค้า' : 'บันทึกการใช้สินค้า', '', '', null, items.map(function (it) {
          return (it.code ? it.code + ' ' : '') + it.name + (it.lot ? ' · Lot ' + it.lot : '') + ' × ' + it.qty + (it.unit ? ' ' + it.unit : '');
        }).join('\n'));
      }
      return { batchId: batch, count: rows.length };
    });
  });
}

/** เขียนหลายแถวในครั้งเดียว */
function appendMany_(name, objs) {
  if (!objs.length) return;
  const sh = sheet_(name);
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  const rows = objs.map(function (o) { return headers.map(function (h) { return toCell_(o[h]); }); });
  const r = sh.getLastRow() + 1;
  sh.getRange(r, 1, rows.length, headers.length).setNumberFormat('@').setValues(rows);
  delete MEMO_['tb:' + name];
  bumpRev_(name);
}

/**
 * รายงานงานแพ็กตามพนักงานขาย (หน้า "รายงาน" ของ BSKO Warehouse) — เฉพาะผู้ดูแล / สต๊อก / QC
 * f: {dateFrom, dateTo, company, sales ('-' = ไม่ระบุ)} · นับตามวันที่สั่งงาน · ไม่รวมงานที่ยกเลิก
 */
function salesJobs_(user, f) {
  requireOffice_(user);
  f = f || {};
  const from = /^\d{4}-\d{2}-\d{2}$/.test(f.dateFrom || '') ? f.dateFrom : '';
  const to = /^\d{4}-\d{2}-\d{2}$/.test(f.dateTo || '') ? f.dateTo : '';
  const company = COMPANIES.indexOf(f.company) >= 0 ? f.company : '';
  const sales = String(f.sales || '').trim();
  const rows = table_('Tasks').rows.filter(function (r) {
    if (!r.TaskId || s_(r.Status) === ST.CANCELLED) return false;
    const d = s_(r.CreatedAt).slice(0, 10);
    if ((from && d < from) || (to && d > to)) return false;
    if (company && s_(r.Company) !== company) return false;
    if (sales && (sales === '-' ? s_(r.SalesPerson) : s_(r.SalesPerson) !== sales)) return false;
    return true;
  }).map(function (r) {
    return {
      id: s_(r.TaskId), company: s_(r.Company), createdAt: s_(r.CreatedAt), createdBy: s_(r.CreatedByName),
      salesPerson: s_(r.SalesPerson), customerCode: s_(r.CustomerCode), customerName: s_(r.CustomerName),
      priority: s_(r.Priority) || 'ปกติ', status: s_(r.Status), packedAt: s_(r.PackedAt),
      shipping: s_(r.ShippingStatus) || SHIP.NO, shippedAt: s_(r.ShippedAt)
    };
  });
  return { dateFrom: from, dateTo: to, salesPeople: SALES_PEOPLE, packed: ST.PACKED, rows: rows };
}

/** ประวัติการใช้สินค้า — ทุกคนดูได้ (ตรวจสอบย้อนหลัง) · ตัวกรอง: ช่วงวันที่ บริษัท สถานะ พนักงาน งาน คำค้น */
function listUsage_(user, f) {
  f = f || {};
  const from = /^\d{4}-\d{2}-\d{2}$/.test(f.dateFrom || '') ? f.dateFrom : daysAgo_(6);
  const to = /^\d{4}-\d{2}-\d{2}$/.test(f.dateTo || '') ? f.dateTo : today_();
  const company = COMPANIES.indexOf(f.company) >= 0 ? f.company : '';
  const q = String(f.q || '').trim().toLowerCase();
  // พนักงานบัญชี: เห็นเฉพาะบันทึกของงานที่แพ็กเสร็จแล้ว (เหมือน canSee_)
  let packedIds = null;
  if (isAcct_(user)) {
    packedIds = {};
    const ucut = daysAgo_(shippedDays_());
    table_('Tasks').rows.forEach(function (r) { if (s_(r.Status) === ST.PACKED && packedVisible_(r, ucut)) packedIds[s_(r.TaskId)] = 1; });
  }
  const list = usageRows_().filter(function (u) {
    if (packedIds && !packedIds[s_(u.TaskId)]) return false;
    const d = s_(u.CreatedAt).slice(0, 10);
    if (!f.taskId && (d < from || d > to)) return false;
    if (f.taskId && s_(u.TaskId) !== f.taskId) return false;
    if (company && s_(u.Company) !== company) return false;
    if (f.employeeId && s_(u.EmployeeId) !== f.employeeId) return false;
    if (f.status && (s_(u.Status) || USAGE_ST.PENDING) !== f.status) return false;
    if (f.kind && (s_(u.Kind) === USAGE_KIND.ADD ? 'ADD' : 'USE') !== f.kind) return false;
    if (q) {
      const hay = [u.ProductCode, u.ProductName, u.Lot, u.EmployeeName, u.CustomerName, u.TaskId, u.Note, u.BatchId].map(s_).join('\n').toLowerCase();
      if (hay.indexOf(q) < 0) return false;
    }
    return true;
  }).map(function (u) { return usageOut_(u, user); })
    .sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : (a.id < b.id ? -1 : 1); });
  // สรุปยอดรวมต่อสินค้า (ไม่นับรายการที่ยกเลิก)
  const tot = {};
  list.forEach(function (u) {
    if (u.status === USAGE_ST.VOID) return;
    const k = u.kind + '|' + u.company + '|' + u.code + '|' + u.unit;
    const t = tot[k] || (tot[k] = { kind: u.kind, company: u.company, code: u.code, name: u.name, unit: u.unit, qty: 0, lines: 0, pending: 0 });
    t.qty = Math.round((t.qty + u.qty) * 1000) / 1000; t.lines++;
    if (u.status === USAGE_ST.PENDING) t.pending++;
  });
  const people = {};
  usageRows_().forEach(function (u) { if (s_(u.EmployeeId)) people[s_(u.EmployeeId)] = s_(u.EmployeeName); });
  return {
    dateFrom: from, dateTo: to, matched: list.length, rows: list.slice(0, 1000),
    totals: Object.keys(tot).map(function (k) { return tot[k]; }).sort(function (a, b) { return a.kind !== b.kind ? (a.kind === "USE" ? -1 : 1) : a.code < b.code ? -1 : 1; }),
    employees: Object.keys(people).map(function (id) { return { id: id, name: people[id] }; }),
    statuses: USAGE_ST, canCheck: isMgr_(user)
  };
}

/** ผู้ตัดสต๊อก (พนักงานสต๊อกสินค้า/ผู้ดูแล) ทำเครื่องหมาย "ตรวจแล้ว" หรือยกเลิกการตรวจ — บันทึกชื่อและเวลาทุกครั้ง */
function checkUsage_(user, p) {
  requireMgr_(user);
  const ids = (Array.isArray(p.ids) ? p.ids : []).map(String).slice(0, 1000);
  if (!ids.length) throw err_('กรุณาเลือกรายการ');
  const undo = !!p.undo;
  const note = String(p.note || '').trim().slice(0, 300);
  return withLock_(function () {
    ensureSheet_('Usage_Log');
    const t = table_('Usage_Log');
    const want = {}; ids.forEach(function (id) { want[id] = 1; });
    let n = 0;
    t.rows.forEach(function (u) {
      if (!want[s_(u.UsageId)]) return;
      const st = s_(u.Status) || USAGE_ST.PENDING;
      if (undo ? st !== USAGE_ST.CHECKED : st !== USAGE_ST.PENDING) return;
      if (undo) { u.Status = USAGE_ST.PENDING; u.CheckNote = 'ยกเลิกการตรวจโดย ' + user.name + ' ' + now_() + (s_(u.CheckedBy) ? ' (เดิม: ' + s_(u.CheckedBy) + ' ' + s_(u.CheckedAt) + ')' : ''); u.CheckedBy = ''; u.CheckedAt = ''; }
      else { u.Status = USAGE_ST.CHECKED; u.CheckedBy = user.name; u.CheckedAt = now_(); u.CheckNote = note; }
      save_(t, u); n++;
    });
    if (!n) throw err_(undo ? 'ไม่มีรายการที่ตรวจแล้วในที่เลือก' : 'ไม่มีรายการที่รอตรวจในที่เลือก');
    return { count: n };
  });
}

/** ลบรายการ = ยกเลิก (ไม่ลบแถว · เก็บผู้ลบ เวลา เหตุผล) — ต้องระบุเหตุผล และกรอก PIN ของผู้ลบเอง (ตรวจที่ Backend) */
function voidUsage_(user, p) {
  const reason = String(p.reason || '').trim().slice(0, 300);
  if (!reason) throw err_('กรุณาระบุเหตุผลการลบ');
  checkEmpPin_(user.id, p.pin);
  return withLock_(function () {
    ensureSheet_('Usage_Log');
    const t = table_('Usage_Log');
    const u = t.rows.filter(function (x) { return s_(x.UsageId) === String(p.id || ''); })[0];
    if (!u) throw err_('ไม่พบรายการนี้');
    const st = s_(u.Status) || USAGE_ST.PENDING;
    if (!usageOut_(u, user).canVoid) throw err_(st === USAGE_ST.VOID ? 'รายการนี้ถูกลบไปแล้ว' : st !== USAGE_ST.PENDING ? 'รายการนี้' + st + ' — ให้พนักงานสต๊อกสินค้าเป็นผู้ลบ' : 'ลบได้เฉพาะรายการของคุณที่บันทึกวันนี้ (หรือให้พนักงานสต๊อกสินค้าลบ)');
    const was = st === USAGE_ST.CHECKED ? ' (เดิมตรวจแล้วโดย ' + s_(u.CheckedBy) + ' ' + s_(u.CheckedAt) + ')' : '';
    u.Status = USAGE_ST.VOID; u.VoidBy = user.name; u.VoidAt = now_(); u.VoidReason = reason + was;
    save_(t, u);
    if (s_(u.TaskId)) log_(s_(u.TaskId), user, 'ลบบันทึกการใช้สินค้า', '', '', null, s_(u.ProductCode) + ' ' + s_(u.ProductName) + ' × ' + s_(u.Qty) + ' ' + s_(u.Unit) + '\nเหตุผล: ' + reason);
    return usageOut_(u, user);
  });
}

/* ============================== สต๊อกวัสดุแพ็ก (ชีต Stock / Stock_Log) ==============================
 * ทุกคนที่มีบัญชี: ดูสต๊อก · บันทึกตัดใช้ (ตัดได้ไม่เกินยอดคงเหลือ — ไม่ติดลบ)
 * ผู้ดูแล / หัวหน้างาน / พนักงานสต๊อก: เพิ่ม/แก้รายการ · ตั้ง Minimum · รับเข้า · ปรับยอดตามนับจริง (ต้องมีเหตุผล + PIN)
 * ยอดคงเหลือเปลี่ยนภายใน Lock เท่านั้น และทุกครั้งเพิ่มแถวใน Stock_Log (ผู้ทำ เวลา ยอดก่อน/หลัง) — ไม่แก้/ไม่ลบประวัติเดิม
 * ยกเลิกการตัดใช้ = เพิ่มแถว "ยกเลิกการใช้" คืนยอด (อ้างอิงแถวเดิมใน RefLogId) */
const STOCK_CATS = ['สติ๊กเกอร์เมล็ดพันธุ์', 'สติ๊กเกอร์ขวดไบโอ', 'ฝาขวด', 'ขวด', 'ซอง', 'กล่อง', 'อื่น ๆ'];
const STOCK_SIZE_REQUIRED = { 'กล่อง': 1 };
const STOCK_T = { USE: 'ใช้', IN: 'รับเข้า', ADJ: 'ปรับยอด', OPEN: 'ยอดตั้งต้น', UNDO: 'ยกเลิกการใช้', EDIT: 'แก้ไขรายการ' };
const STOCK_MAX_ITEMS = 30;
/** อ่านตัวเลขจากเซลล์ — toCell_ ใส่ ' นำหน้าค่าติดลบ (กันสูตร) จึงตัดออกก่อนแปลง */
function numCell_(v) { const n = Number(String(v == null ? '' : v).replace(/^'/, '').replace(/,/g, '')); return isFinite(n) ? n : 0; }

function stockRows_() {
  if (!hasSheet_('Stock')) return [];
  return table_('Stock').rows.filter(function (r) { return s_(r.ItemId); });
}
function stockLogRows_() {
  if (!hasSheet_('Stock_Log')) return [];
  return table_('Stock_Log').rows.filter(function (r) { return s_(r.LogId); });
}
function r3_(n) { return Math.round(n * 1000) / 1000; }
/** จำนวน ≥ 0 (ยอดตั้งต้น / นับจริง / Minimum) */
function cleanNonNeg_(v, label) {
  const t = String(v == null ? '' : v).replace(/,/g, '').trim();
  const n = t === '' ? 0 : Number(t);
  if (!isFinite(n) || n < 0) throw err_(label + 'ต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป');
  if (n > 1e8) throw err_(label + 'มากเกินไป');
  return r3_(n);
}
function stockState_(bal, min) { return bal <= 0 ? 'OUT' : (min > 0 && bal <= min) ? 'LOW' : 'OK'; }
function stockOut_(r) {
  const bal = numCell_(r.Balance), min = numCell_(r.MinStock);
  return {
    id: s_(r.ItemId), cat: s_(r.Category), name: s_(r.Name), size: s_(r.Size), unit: s_(r.Unit) || 'ชิ้น',
    balance: bal, min: min, active: s_(r.Active).toUpperCase() !== 'FALSE', note: s_(r.Note), barcode: s_(r.Barcode),
    state: stockState_(bal, min), updatedAt: s_(r.UpdatedAt), updatedBy: s_(r.UpdatedBy)
  };
}
function stockLabel_(r) { return s_(r.Name) + (s_(r.Size) ? ' · ' + s_(r.Size) : ''); }

/** รายการสต๊อกวัสดุแพ็ก — ทุกคนดูได้ · ผู้ดูแลเห็นรายการที่ปิดใช้งานด้วย */
function listStock_(user) {
  const mgr = isStockKeeper_(user);
  // ตรวจย้อนหลัง: ยอดในชีต Stock ต้องเท่ากับ "ยอดหลัง" ของประวัติล่าสุด — ไม่ตรง = มีคนแก้ตัวเลขในชีตโดยตรง
  const lastAfter = {};
  stockLogRows_().forEach(function (r) { lastAfter[s_(r.ItemId)] = numCell_(r.After); });
  const items = stockRows_().map(function (r) {
    const o = stockOut_(r), exp = lastAfter[o.id];
    if (exp !== undefined && Math.abs(exp - o.balance) > 1e-9) o.mismatch = exp;
    return o;
  }).filter(function (x) { return mgr || x.active; })
    .sort(function (a, b) {
      const ca = STOCK_CATS.indexOf(a.cat), cb = STOCK_CATS.indexOf(b.cat);
      return (ca < 0 ? 99 : ca) - (cb < 0 ? 99 : cb) || (a.name < b.name ? -1 : a.name > b.name ? 1 : (a.size < b.size ? -1 : 1));
    });
  const act = items.filter(function (x) { return x.active; });
  return {
    items: items, cats: STOCK_CATS, sizeRequired: Object.keys(STOCK_SIZE_REQUIRED), types: STOCK_T, canManage: mgr, keepers: stockKeepers_(),
    low: act.filter(function (x) { return x.state === 'LOW'; }).length,
    out: act.filter(function (x) { return x.state === 'OUT'; }).length
  };
}

/** ความเคลื่อนไหวสต๊อกวัสดุแพ็ก — ทุกคนดูได้ (ตรวจสอบย้อนหลังร่วมกัน) */
function stockLog_(user, f) {
  f = f || {};
  const from = /^\d{4}-\d{2}-\d{2}$/.test(f.dateFrom || '') ? f.dateFrom : daysAgo_(29);
  const to = /^\d{4}-\d{2}-\d{2}$/.test(f.dateTo || '') ? f.dateTo : today_();
  const q = String(f.q || '').trim().toLowerCase();
  const all = stockLogRows_();
  const undone = {};
  all.forEach(function (r) { if (s_(r.Type) === STOCK_T.UNDO && s_(r.RefLogId)) undone[s_(r.RefLogId)] = r; });
  const mgr = isMgr_(user) || isStockKeeper_(user), today = today_();
  const rows = all.filter(function (r) {
    const d = s_(r.Timestamp).slice(0, 10);
    if (d < from || d > to) return false;
    if (f.itemId && s_(r.ItemId) !== f.itemId) return false;
    if (f.type && s_(r.Type) !== f.type) return false;
    if (f.employeeId && s_(r.EmployeeId) !== f.employeeId) return false;
    if (q && [r.ItemName, r.Size, r.Category, r.EmployeeName, r.Note, r.TaskId].map(s_).join('\n').toLowerCase().indexOf(q) < 0) return false;
    return true;
  }).map(function (r) {
    const id = s_(r.LogId), u = undone[id];
    const isUse = s_(r.Type) === STOCK_T.USE;
    return {
      id: id, batchId: s_(r.BatchId), at: s_(r.Timestamp), empId: s_(r.EmployeeId), empName: s_(r.EmployeeName), type: s_(r.Type),
      itemId: s_(r.ItemId), cat: s_(r.Category), name: s_(r.ItemName), size: s_(r.Size), unit: s_(r.Unit),
      qty: numCell_(r.Qty), before: numCell_(r.Before), after: numCell_(r.After),
      taskId: s_(r.TaskId), ref: s_(r.RefLogId), note: s_(r.Note),
      undone: u ? { by: s_(u.EmployeeName), at: s_(u.Timestamp), note: s_(u.Note) } : null,
      canUndo: isUse && !u && (mgr || (s_(r.EmployeeId) === user.id && s_(r.Timestamp).slice(0, 10) === today))
    };
  }).reverse().sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; });   // เวลาเดียวกัน → แถวล่างสุดในชีต (ล่าสุด) ก่อน (sort แบบคงลำดับ)
  const people = {};
  all.forEach(function (r) { if (s_(r.EmployeeId)) people[s_(r.EmployeeId)] = s_(r.EmployeeName); });
  return {
    dateFrom: from, dateTo: to, matched: rows.length, rows: rows.slice(0, 1000), types: STOCK_T,
    employees: Object.keys(people).map(function (id) { return { id: id, name: people[id] }; })
  };
}

/** รายการ [{id, qty}] → รวมรายการซ้ำ · ตรวจจำนวน (> 0) */
function stockLines_(p) {
  const raw = Array.isArray(p.items) ? p.items : [];
  if (!raw.length) throw err_('กรุณาเลือกรายการอย่างน้อย 1 รายการ');
  if (raw.length > STOCK_MAX_ITEMS) throw err_('บันทึกได้ครั้งละไม่เกิน ' + STOCK_MAX_ITEMS + ' รายการ');
  const by = {}, order = [];
  raw.forEach(function (it, i) {
    const id = String(it && it.id || '').trim();
    if (!id) throw err_('รายการที่ ' + (i + 1) + ': กรุณาเลือกรายการ');
    let q;
    try { q = cleanQty_(it.qty); } catch (e) { throw err_('รายการที่ ' + (i + 1) + ': ' + e.message); }
    if (!by[id]) { by[id] = 0; order.push(id); }
    by[id] = r3_(by[id] + q);
  });
  return order.map(function (id) { return { id: id, qty: by[id] }; });
}
function stockLogRow_(user, batch, now, type, r, qty, before, after, extra) {
  extra = extra || {};
  return {
    LogId: batch + '-' + (extra.i || 1), BatchId: batch, Timestamp: now, EmployeeId: user.id, EmployeeName: user.name, Type: type,
    ItemId: s_(r.ItemId), Category: s_(r.Category), ItemName: s_(r.Name), Size: s_(r.Size), Unit: s_(r.Unit) || 'ชิ้น',
    Qty: qty, Before: before, After: after, TaskId: extra.taskId || '', RefLogId: extra.ref || '', Note: extra.note || ''
  };
}
/** ตัด/รับเข้าหลายรายการแบบ "ทั้งหมดหรือไม่เลย" ภายใน Lock — sign −1 = ใช้ · +1 = รับเข้า */
function stockMove_(user, p, sign) {
  const lines = stockLines_(p);
  const note = String(p.note || '').trim().slice(0, 300);
  const taskId = sign < 0 ? String(p.taskId || '').trim() : '';
  return withLock_(function () {
    return once_(user, p, function () {
      if (taskId) {
        const tr = findTask_(table_('Tasks'), taskId);
        if (s_(tr.Status) === ST.CANCELLED) throw err_('งานนี้ถูกยกเลิกแล้ว');
      }
      ensureSheet_('Stock'); ensureSheet_('Stock_Log');
      const t = table_('Stock');
      const plan = lines.map(function (ln) {
        const r = t.rows.filter(function (x) { return s_(x.ItemId) === ln.id; })[0];
        if (!r) throw err_('ไม่พบรายการวัสดุนี้ (อาจถูกลบออกจากชีต) — กรุณาโหลดใหม่');
        if (s_(r.Active).toUpperCase() === 'FALSE') throw err_(stockLabel_(r) + ' ถูกปิดใช้งานแล้ว');
        const before = numCell_(r.Balance), after = r3_(before + sign * ln.qty);
        if (after < 0) throw err_(stockLabel_(r) + ' คงเหลือ ' + before + ' ' + (s_(r.Unit) || 'ชิ้น') + ' — ตัดได้ไม่เกินยอดคงเหลือ', 'INSUFFICIENT');
        return { r: r, qty: ln.qty, before: before, after: after };
      });
      const batch = newId_(sign < 0 ? 'SU' : 'SI'), now = now_();
      const logs = plan.map(function (x, i) {
        x.r.Balance = x.after; x.r.UpdatedAt = now; x.r.UpdatedBy = user.name;
        save_(t, x.r);
        return stockLogRow_(user, batch, now, sign < 0 ? STOCK_T.USE : STOCK_T.IN, x.r, r3_(sign * x.qty), x.before, x.after, { i: i + 1, taskId: taskId, note: note });
      });
      appendMany_('Stock_Log', logs);
      if (taskId) log_(taskId, user, 'บันทึกการใช้วัสดุแพ็ก', '', '', null, plan.map(function (x) { return stockLabel_(x.r) + ' × ' + x.qty + ' ' + (s_(x.r.Unit) || 'ชิ้น'); }).join('\n'));
      return { batchId: batch, count: logs.length, items: plan.map(function (x) { return stockOut_(x.r); }) };
    });
  });
}
/** บันทึกตัดใช้ — ทุกคนที่เข้าสู่ระบบ */
function useStock_(user, p) { requireNotAcct_(user); return stockMove_(user, p, -1); }
/** รับเข้า — ผู้ดูแล / หัวหน้างาน / พนักงานสต๊อก */
function receiveStock_(user, p) { requireStockKeeper_(user); return stockMove_(user, p, 1); }

/** ปรับยอดตามนับจริง — ต้องมีเหตุผลและ PIN ของผู้ปรับ (บันทึกส่วนต่างใน Stock_Log) */
function adjustStock_(user, p) {
  requireStockKeeper_(user);
  const counted = cleanNonNeg_(p.counted, 'ยอดนับจริง');
  const reason = String(p.reason || '').trim().slice(0, 300);
  if (!reason) throw err_('กรุณาระบุเหตุผลการปรับยอด');
  checkEmpPin_(user.id, p.pin);
  return withLock_(function () {
    return once_(user, p, function () {
      ensureSheet_('Stock'); ensureSheet_('Stock_Log');
      const t = table_('Stock');
      const r = t.rows.filter(function (x) { return s_(x.ItemId) === String(p.id || ''); })[0];
      if (!r) throw err_('ไม่พบรายการวัสดุนี้');
      const before = numCell_(r.Balance);
      if (counted === before) throw err_('ยอดนับจริงตรงกับยอดในระบบแล้ว ไม่ต้องปรับ');
      const now = now_();
      r.Balance = counted; r.UpdatedAt = now; r.UpdatedBy = user.name;
      save_(t, r);
      appendMany_('Stock_Log', [stockLogRow_(user, newId_('SA'), now, STOCK_T.ADJ, r, r3_(counted - before), before, counted, { note: reason })]);
      return stockOut_(r);
    });
  });
}

/** เพิ่ม / แก้ไขรายการ (หมวด ชื่อ ขนาด หน่วย Minimum เปิด-ปิดใช้งาน) — แก้ยอดคงเหลือที่นี่ไม่ได้ */
function saveStockItem_(user, p) {
  requireStockKeeper_(user);
  const cat = String(p.cat || '').trim();
  if (STOCK_CATS.indexOf(cat) < 0) throw err_('กรุณาเลือกหมวด');
  const name = String(p.name || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (name.length < 2) throw err_('กรุณาระบุชื่อรายการ');
  const size = String(p.size || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (STOCK_SIZE_REQUIRED[cat] && !size) throw err_(cat + ' ต้องระบุขนาด');
  const unit = String(p.unit || '').trim().slice(0, 20) || 'ชิ้น';
  const min = cleanNonNeg_(p.min, 'Minimum stock ');
  const note = String(p.note || '').trim().slice(0, 300);
  const active = p.active === false || String(p.active).toUpperCase() === 'FALSE' ? 'FALSE' : 'TRUE';
  // บาร์โค้ดที่ติดบนกล่อง (ไม่บังคับ) — ว่าง = ใช้รหัสรายการ (ItemId) เป็นบาร์โค้ดสำหรับพิมพ์ฉลาก
  const barcode = String(p.barcode || '').replace(/[\u0000- \u007f]/g, '').trim();
  if (barcode.length > 64) throw err_('บาร์โค้ดยาวเกินไป (ไม่เกิน 64 ตัวอักษร)');
  if (barcode && !/^[\x21-\x7e]+$/.test(barcode)) throw err_('บาร์โค้ดต้องเป็นตัวอักษรภาษาอังกฤษ ตัวเลข หรือสัญลักษณ์เท่านั้น');
  return withLock_(function () {
    return once_(user, p, function () {
      ensureSheet_('Stock'); ensureSheet_('Stock_Log');
      ensureHeaderOnce_('Stock', 'Barcode');
      const t = table_('Stock');
      if (barcode) {
        const bk = barcode.toLowerCase();
        const taken = t.rows.filter(function (x) {
          return s_(x.ItemId) && s_(x.ItemId) !== String(p.id || '') && (s_(x.Barcode).toLowerCase() === bk || s_(x.ItemId).toLowerCase() === bk);
        })[0];
        if (taken) throw err_('บาร์โค้ด ' + barcode + ' ใช้กับรายการ ' + stockLabel_(taken) + ' อยู่แล้ว');
      }
      const key = (cat + '|' + name + '|' + size).toLowerCase();
      const dup = t.rows.filter(function (x) {
        return s_(x.ItemId) && s_(x.ItemId) !== String(p.id || '') && s_(x.Active).toUpperCase() !== 'FALSE' &&
          (s_(x.Category) + '|' + s_(x.Name) + '|' + s_(x.Size)).toLowerCase() === key;
      })[0];
      if (dup && active === 'TRUE') throw err_('มีรายการ ' + stockLabel_(dup) + ' ในหมวด' + cat + ' อยู่แล้ว');
      const now = now_();
      if (p.id) {
        const r = t.rows.filter(function (x) { return s_(x.ItemId) === String(p.id); })[0];
        if (!r) throw err_('ไม่พบรายการวัสดุนี้');
        const was = { Category: s_(r.Category), Name: s_(r.Name), Size: s_(r.Size), Unit: s_(r.Unit), MinStock: String(numCell_(r.MinStock)), Active: s_(r.Active).toUpperCase() === 'FALSE' ? 'FALSE' : 'TRUE', Note: s_(r.Note), Barcode: s_(r.Barcode) };
        const nw = { Category: cat, Name: name, Size: size, Unit: unit, MinStock: String(min), Active: active, Note: note, Barcode: barcode };
        const lab = { Category: 'หมวด', Name: 'ชื่อ', Size: 'ขนาด', Unit: 'หน่วย', MinStock: 'Minimum', Active: 'ใช้งาน', Note: 'หมายเหตุ', Barcode: 'บาร์โค้ด' };
        const diff = Object.keys(nw).filter(function (k) { return was[k] !== nw[k]; }).map(function (k) { return lab[k] + ': ' + (was[k] || '–') + ' → ' + (nw[k] || '–'); });
        if (!diff.length) return stockOut_(r);
        Object.keys(nw).forEach(function (k) { r[k] = nw[k]; });
        r.UpdatedAt = now; r.UpdatedBy = user.name;
        save_(t, r);
        const bal = numCell_(r.Balance);
        appendMany_('Stock_Log', [stockLogRow_(user, newId_('SE'), now, STOCK_T.EDIT, r, 0, bal, bal, { note: diff.join(' · ').slice(0, 500) })]);
        return stockOut_(r);
      }
      const opening = cleanNonNeg_(p.opening, 'ยอดตั้งต้น');
      const row = {
        ItemId: newId_('S'), Category: cat, Name: name, Size: size, Unit: unit, Balance: opening, MinStock: min, Active: active, Note: note,
        CreatedAt: now, CreatedBy: user.name, UpdatedAt: now, UpdatedBy: user.name, Barcode: barcode
      };
      appendMany_('Stock', [row]);
      appendMany_('Stock_Log', [stockLogRow_(user, newId_('SO'), now, STOCK_T.OPEN, row, opening, 0, opening, { note: 'เพิ่มรายการใหม่' })]);
      return stockOut_(row);
    });
  });
}

/** ยกเลิกการตัดใช้ (คืนยอด) — เจ้าของรายการภายในวันเดียวกัน หรือผู้ดูแล · ต้องมีเหตุผลและ PIN */
function undoStockUse_(user, p) {
  const reason = String(p.reason || '').trim().slice(0, 300);
  if (!reason) throw err_('กรุณาระบุเหตุผลการยกเลิก');
  checkEmpPin_(user.id, p.pin);
  return withLock_(function () {
    ensureSheet_('Stock'); ensureSheet_('Stock_Log');
    const logs = stockLogRows_();
    const src = logs.filter(function (r) { return s_(r.LogId) === String(p.id || ''); })[0];
    if (!src || s_(src.Type) !== STOCK_T.USE) throw err_('ไม่พบรายการตัดใช้นี้');
    if (logs.some(function (r) { return s_(r.Type) === STOCK_T.UNDO && s_(r.RefLogId) === s_(src.LogId); })) throw err_('รายการนี้ถูกยกเลิกไปแล้ว');
    const own = s_(src.EmployeeId) === user.id && s_(src.Timestamp).slice(0, 10) === today_();
    if (!isMgr_(user) && !isStockKeeper_(user) && !own) throw err_('ยกเลิกได้เฉพาะรายการของคุณที่บันทึกวันนี้ — รายการอื่นให้พนักงานสต๊อกหรือผู้ดูแลยกเลิก');
    const t = table_('Stock');
    const r = t.rows.filter(function (x) { return s_(x.ItemId) === s_(src.ItemId); })[0];
    if (!r) throw err_('ไม่พบรายการวัสดุนี้ในชีต Stock');
    const back = Math.abs(numCell_(src.Qty)), before = numCell_(r.Balance), after = r3_(before + back), now = now_();
    r.Balance = after; r.UpdatedAt = now; r.UpdatedBy = user.name;
    save_(t, r);
    appendMany_('Stock_Log', [stockLogRow_(user, newId_('SX'), now, STOCK_T.UNDO, r, back, before, after, { ref: s_(src.LogId), taskId: s_(src.TaskId), note: reason })]);
    if (s_(src.TaskId)) log_(s_(src.TaskId), user, 'ยกเลิกการใช้วัสดุแพ็ก', '', '', null, stockLabel_(r) + ' × ' + back + '\nเหตุผล: ' + reason);
    return stockOut_(r);
  });
}

/* ============================== Dashboard summary ============================== */

/**
 * ตัวเลขสรุปสำหรับหน้า Dashboard ของ BSKO — ไม่ต้องเข้าสู่ระบบ จึงส่งเฉพาะจำนวน (ไม่มีข้อความออเดอร์ ที่อยู่ หรือรูป)
 * cache ตามรุ่นข้อมูล: เปิด Dashboard พร้อมกันหลายเครื่องอ่านชีตครั้งเดียว
 */
function summary_() {
  try { calendarPush_(); } catch (e) { console.warn('calendar push', e); }
  const today = today_();
  const key = 'sum:' + rev_() + ':' + today;
  const hit = cacheGet_(key);
  if (hit) return hit;

  const DAYS = 14;
  const days = [];
  for (let i = DAYS - 1; i >= 0; i--) days.push(daysAgo_(i));
  const dayIdx = {}; days.forEach(function (d, i) { dayIdx[d] = i; });
  const blank = function () {
    return { open: 0, waiting: 0, inprogress: 0, problem: 0, paused: 0, overdue: 0, packedToday: 0, createdToday: 0,
      packed: days.map(function () { return 0; }), created: days.map(function () { return 0; }), packMin: [] };
  };
  const all = blank(), by = {};
  COMPANIES.forEach(function (c) { by[c] = blank(); });
  const load = {}; let pool = 0;
  const due = [];
  const cutoff30 = daysAgo_(30);
  const helpers = helperIndex_();
  const names = {};
  activeEmployees_().forEach(function (e) { names[e.id] = e.name; });

  table_('Tasks').rows.forEach(function (r) {
    if (!r.TaskId) return;
    const st = s_(r.Status);
    if (st === ST.CANCELLED) return;
    const co = s_(r.Company);
    const targets = by[co] ? [all, by[co]] : [all];
    const created = s_(r.CreatedAt).slice(0, 10), packed = s_(r.PackedAt).slice(0, 10);
    const done = st === ST.PACKED;
    const overdue = isOverdue_(r, today);
    let mins = null;
    if (done && packed >= cutoff30 && s_(r.AcceptedAt)) {
      const a = parseTs_(s_(r.AcceptedAt)), b = parseTs_(s_(r.PackedAt));
      if (a && b && b > a) mins = Math.round((b - a) / 60000);
    }
    targets.forEach(function (o) {
      if (!done) o.open++;
      if (st === ST.WAITING) o.waiting++;
      else if (st === ST.PROBLEM) o.problem++;
      else if (st === ST.PAUSED) { o.paused++; o.inprogress++; }
      else if (IN_PROGRESS.indexOf(st) >= 0) o.inprogress++;
      if (overdue) o.overdue++;
      if (created === today) o.createdToday++;
      if (done && packed === today) o.packedToday++;
      if (dayIdx[created] !== undefined) o.created[dayIdx[created]]++;
      if (done && dayIdx[packed] !== undefined) o.packed[dayIdx[packed]]++;
      if (mins !== null && mins < 24 * 60) o.packMin.push(mins);
    });
    if (!done) {
      // กำหนดส่ง (Dead Line) สำหรับปฏิทินหน้าภาพรวม — ส่งเฉพาะรหัสงาน บริษัท วันที่ สถานะ (ไม่มีชื่อลูกค้า/รายละเอียดงาน)
      const dueDay = s_(r.DueDate).slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(dueDay) && dueDay >= daysAgo_(60)) {
        due.push({ id: s_(r.TaskId), company: co, due: dueDay, status: st, priority: s_(r.Priority), overdue: overdue });
      }
      // งานส่วนกลาง: ยังไม่มีคนเริ่ม = รอคนเริ่ม · งานที่เริ่มแล้วนับให้ทุกคนที่ร่วมทำ
      const hs = helpersOf_(r, helpers);
      if (st === ST.WAITING || !hs.length) pool++;
      else hs.forEach(function (h) { load[h.id] = (load[h.id] || 0) + 1; if (!names[h.id]) names[h.id] = h.name; });
    }
  });

  const median = function (a) {
    if (!a.length) return null;
    const s = a.slice().sort(function (x, y) { return x - y; }), m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
  };
  const fin = function (o) { o.packMinutes = median(o.packMin); o.packSample = o.packMin.length; delete o.packMin; return o; };
  fin(all); COMPANIES.forEach(function (c) { fin(by[c]); });

  const workload = Object.keys(load).map(function (id) { return { name: names[id] || 'ไม่ทราบชื่อ', open: load[id] }; })
    .sort(function (a, b) { return b.open - a.open; }).slice(0, 8);

  due.sort(function (a, b) { return a.due < b.due ? -1 : a.due > b.due ? 1 : 0; });
  const out = { generatedAt: now_(), version: APP_VERSION, days: days, all: all, byCompany: by, pool: pool, workload: workload, due: due.slice(0, 300) };
  cachePut_(key, out, 120);
  return out;
}

/** 'yyyy-MM-dd HH:mm:ss' (เวลาไทย) → milliseconds */
function parseTs_(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 7, +m[5], +(m[6] || 0));
}
/* ============================== รูปโปรไฟล์ ============================== */
const MAX_AVATAR_CHARS = 48000;   // ต่ำกว่าขีดจำกัดเซลล์ 50,000 ตัวอักษร
function avatarRows_() {
  return hasSheet_('Avatars') ? table_('Avatars').rows.filter(function (r) { return r.EmployeeId; }) : [];
}
/** รุ่นของรูปโปรไฟล์ทั้งหมด — หน้าเว็บโหลดรูปใหม่เฉพาะเมื่อรุ่นเปลี่ยน */
function avatarRev_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('avRev');
  if (hit) return hit;
  const v = hashKey_(avatarRows_().map(function (r) { return s_(r.EmployeeId) + '@' + s_(r.UpdatedAt); }).join('|'));
  try { cache.put('avRev', v, 21600); } catch (e) {}
  return v;
}
/** รูปโปรไฟล์ของพนักงานที่ยังใช้งานอยู่ (ต้องเข้าสู่ระบบแล้ว) */
function avatars_(user, p) {
  const active = {};
  activeEmployees_().forEach(function (e) { active[e.id] = 1; });
  const map = {};
  avatarRows_().forEach(function (r) {
    const id = s_(r.EmployeeId), img = s_(r.Image);
    if (active[id] && img) map[id] = img;
  });
  return { rev: avatarRev_(), map: map };
}
/** เปลี่ยน / ลบรูปโปรไฟล์ของตัวเอง (p.image = data URL JPEG · ว่าง = ลบรูป) — บันทึกผู้ทำและเวลา */
function setAvatar_(user, p) {
  const img = String(p.image || '');
  if (img) {
    if (img.length > MAX_AVATAR_CHARS) throw err_('รูปใหญ่เกินไป กรุณาเลือกรูปใหม่');
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(img);
    if (!m) throw err_('ไฟล์รูปไม่ถูกต้อง (รองรับ JPG / PNG / WebP)');
    const b = Utilities.base64Decode(m[1]);
    if (b.length < 4 || (b[0] & 255) !== 0xFF || (b[1] & 255) !== 0xD8) throw err_('ไฟล์รูปไม่ถูกต้อง');
  }
  return withLock_(function () {
    ensureSheet_('Avatars');
    const t = table_('Avatars');
    const row = t.rows.filter(function (r) { return s_(r.EmployeeId) === user.id; })[0];
    const now = now_();
    if (row) {
      const vals = t.headers.map(function (h) {
        return h === 'Image' ? img : h === 'UpdatedAt' ? now : h === 'UpdatedBy' ? user.name : h === 'EmployeeId' ? user.id : row[h];
      });
      t.sh.getRange(row._row, 1, 1, vals.length).setNumberFormat('@').setValues([vals.map(toCell_)]);
      delete MEMO_['tb:Avatars'];
    } else if (img) {
      append_('Avatars', { EmployeeId: user.id, Image: img, UpdatedAt: now, UpdatedBy: user.name });
    }
    try { CacheService.getScriptCache().remove('avRev'); } catch (e) {}
    return { rev: avatarRev_(), id: user.id, image: img };
  });
}
