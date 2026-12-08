/* API client — talks to the Apps Script Web App (never to Google Sheets directly) */
(function (App) {
  'use strict';
  var U = App.util;

  function ApiError(code, message, details) {
    this.name = 'ApiError'; this.code = code; this.message = message; this.details = details;
  }
  ApiError.prototype = Object.create(Error.prototype);

  var LOCAL_SCRIPTS = ['tests/gas-shim.js', 'backend/Config.gs', 'backend/Db.gs', 'backend/Auth.gs', 'backend/Inventory.gs',
    'backend/Transactions.gs', 'backend/Reports.gs', 'backend/Setup.gs', 'backend/Germination.gs', 'backend/Receiving.gs', 'backend/Calendar.gs', 'backend/Main.gs', 'tests/local-backend.js'];
  var localReady = null;

  function apiUrl() {
    var raw = null; try { raw = localStorage.getItem('bsko.apiUrl'); } catch (e) {}
    if (raw === 'local') return 'local';   // ค่าที่ไม่ได้เป็น JSON ห้ามตกไปใช้ระบบจริงโดยไม่ตั้งใจ
    return U.storage.get('apiUrl', '') || (window.APP_CONFIG && APP_CONFIG.API_URL) || '';
  }
  function isLocal() { return apiUrl() === 'local'; }

  function ensureLocal() {
    if (localReady) return localReady;
    localReady = LOCAL_SCRIPTS.reduce(function (p, src) {
      return p.then(function () { return U.loadScript(src + '?t=' + Date.now()); });
    }, Promise.resolve()).then(function () {
      return window.LocalBackend.init('tests/fixtures/master1.csv');
    }).catch(function (e) { localReady = null; throw e; });
    return localReady;
  }

  var READ_ACTIONS = { ping: 1, bootstrap: 1, getProduct: 1, findProduct: 1, getTransactions: 1, getTransaction: 1, getReport: 1, checkSession: 1 };

  function remote(action, payload, attempt) {
    var url = apiUrl();
    if (!url) return Promise.reject(new ApiError('NOT_CONFIGURED', 'ยังไม่ได้ตั้งค่า URL ของ Backend (ไปที่หน้า Settings)'));
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { ctrl && ctrl.abort(); }, APP_CONFIG.REQUEST_TIMEOUT_MS || 45000);
    var body = JSON.stringify(Object.assign({ action: action }, payload || {}));
    // text/plain = "simple request" → no CORS preflight (Apps Script does not answer OPTIONS)
    return fetch(url, { method: 'POST', body: body, redirect: 'follow', signal: ctrl ? ctrl.signal : undefined, headers: { 'Content-Type': 'text/plain;charset=utf-8' } })
      .then(function (r) {
        if (!r.ok) throw new ApiError('HTTP_' + r.status, 'เซิร์ฟเวอร์ตอบกลับผิดพลาด (' + r.status + ')');
        return r.text();
      })
      .then(function (t) {
        try { return JSON.parse(t); }
        catch (e) { throw new ApiError('BAD_RESPONSE', 'ข้อมูลตอบกลับไม่ถูกต้อง — ตรวจสอบว่า Deploy Web App แบบ "Anyone" แล้ว'); }
      })
      .catch(function (e) {
        if (e instanceof ApiError) throw e;
        var err = e && e.name === 'AbortError'
          ? new ApiError('TIMEOUT', 'เซิร์ฟเวอร์ตอบสนองช้าเกินไป กรุณาลองใหม่')
          : new ApiError('NETWORK', 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ตรวจสอบอินเทอร์เน็ต');
        if (READ_ACTIONS[action] && !attempt) return remote(action, payload, 1);
        throw err;
      })
      .finally(function () { clearTimeout(timer); });
  }

  /** call(action, payload) → Promise<data>; rejects with ApiError */
  function call(action, payload) {
    var p = isLocal()
      ? ensureLocal().then(function () { return LocalBackend.call(action, Object.assign({ action: action }, payload || {})); })
      : remote(action, payload, 0);
    return p.then(function (res) {
      if (!res || typeof res !== 'object') throw new ApiError('BAD_RESPONSE', 'ข้อมูลตอบกลับไม่ถูกต้อง');
      if (!res.ok) {
        var e = res.error || {};
        if (e.code === 'AUTH_REQUIRED' && App.store) App.store.clearSession(true);
        throw new ApiError(e.code || 'ERROR', e.message || 'เกิดข้อผิดพลาด', e.details);
      }
      return res.data;
    });
  }

  App.api = { call: call, url: apiUrl, isLocal: isLocal, ApiError: ApiError };
})(window.App);
