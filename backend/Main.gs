/**
 * HTTP entry points (Web App)
 * Frontend (GitHub Pages) ส่ง POST แบบ text/plain JSON: { action: '...', ...payload }
 * ตอบกลับ: { ok: true, data } | { ok: false, error: { code, message } }
 * Browser ไม่เคยเข้าถึง Google Sheets โดยตรง — ผ่าน API นี้เท่านั้น
 */
var ROUTES_ = {
  ping: function () { return { app: CONFIG.APP_NAME, version: CONFIG.APP_VERSION, time: new Date().toISOString() }; },
  bootstrap: apiBootstrap_,
  refresh: apiRefresh_,
  getProduct: apiGetProduct_,
  findProduct: apiFindProduct_,
  getTransactions: apiGetTransactions_,
  getTransaction: apiGetTransaction_,
  getReport: apiGetReport_,
  verifyPin: apiVerifyPin_,
  certUnlock: apiCertUnlock_,
  checkSession: apiCheckSession_,
  logout: apiLogout_,
  stockIn: apiStockIn_,
  stockOut: apiStockOut_,
  stockOrder: apiStockOrder_,
  stockConvert: apiStockConvert_,
  getPartners: apiGetPartners_,
  uploadAttachment: apiUploadAttachment_,
  getAttachment: apiGetAttachment_,
  reverseTransaction: apiReverseTransaction_,
  registerBarcode: apiRegisterBarcode_,
  updateProduct: apiUpdateProduct_,
  deleteProduct: apiDeleteProduct_,
  createProduct: apiCreateProduct_,
  updateLot: apiUpdateLot_,
  changePin: apiChangePin_,
  germinationList: apiGerminationList_,
  rcvInit: apiRcvInit_,
  rcvList: apiRcvList_,
  rcvGet: apiRcvGet_,
  rcvSave: apiRcvSave_,
  rcvDelete: apiRcvDelete_,
  rcvEditKey: apiRcvEditKey_,
  rcvAttachment: apiRcvAttachment_,
  renameLot: apiRenameLot_,
  calendarList: apiCalendarList_,
  calendarSave: apiCalendarSave_,
  calendarCancel: apiCalendarCancel_,
  calendarDone: apiCalendarDone_,
  sheetLinks: apiSheetLinks_
};

function handleRequest_(action, payload) {
  try {
    var fn = ROUTES_[action];
    if (!fn) throw appError_('UNKNOWN_ACTION', 'ไม่รู้จักคำสั่ง: ' + action);
    return { ok: true, data: fn(payload || {}) };
  } catch (err) {
    var code = err.code || 'SERVER_ERROR';
    if (code === 'SERVER_ERROR') console.error('[' + action + '] ' + (err && err.stack));
    return {
      ok: false,
      error: { code: code, message: code === 'SERVER_ERROR' ? 'เกิดข้อผิดพลาดในระบบ: ' + err.message : err.message, details: err.details || null }
    };
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  // GET อนุญาตเฉพาะคำสั่งอ่านข้อมูลที่ไม่มีความลับ
  var readOnly = ['ping', 'bootstrap', 'getProduct', 'findProduct', 'getTransactions', 'getTransaction', 'getReport', 'germinationList', 'calendarList'];
  var action = p.action || 'ping';
  if (readOnly.indexOf(action) < 0) return json_({ ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'ใช้ POST สำหรับคำสั่งนี้' } });
  return json_(handleRequest_(action, p));
}

function doPost(e) {
  var body;
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (err) { return json_({ ok: false, error: { code: 'BAD_REQUEST', message: 'รูปแบบข้อมูลไม่ถูกต้อง' } }); }
  return json_(handleRequest_(body.action, body));
}
