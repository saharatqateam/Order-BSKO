/* Application state + event bus */
(function (App) {
  'use strict';
  var U = App.util;
  var listeners = {};

  var S = App.store = {
    snapshot: null,
    loading: false,
    error: null,
    company: U.storage.get('company', 'ALL'),
    session: U.session.get('session'),   // {token, role, expiresAt, permissions}
    clientId: U.storage.get('clientId', null),

    on: function (ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return function () { S.off(ev, fn); }; },
    off: function (ev, fn) { listeners[ev] = (listeners[ev] || []).filter(function (f) { return f !== fn; }); },
    emit: function (ev, data) { (listeners[ev] || []).slice().forEach(function (f) { try { f(data); } catch (e) { console.error(e); } }); },

    setCompany: function (c) {
      S.company = c || 'ALL';
      U.storage.set('company', S.company);
      S.emit('company', S.company);
    },

    load: function (force) {
      if (S._pending && !force) return S._pending;
      S.loading = true; S.emit('loading', true);
      S._pending = App.api.call(force ? 'refresh' : 'bootstrap', {})
        .then(function (snap) {
          S.snapshot = snap; S.error = null; S.stale = false;
          S._index = null;
          S.saveCache(snap);
          S.emit('data', snap);
          return snap;
        })
        .catch(function (e) { S.error = e; S.emit('error', e); throw e; })
        .finally(function () { S.loading = false; S._pending = null; S.emit('loading', false); });
      return S._pending;
    },

    /**
     * เปิดแอปเร็ว: เก็บ snapshot ล่าสุดในเครื่อง (ผูกกับ URL Backend) → แสดงทันทีตอนเปิด แล้วโหลดของจริงเบื้องหลัง
     * การรับเข้า/ตัดออกยังตรวจยอดจริงที่ Backend เสมอ (หน้าเบิกดึงยอดสดของสินค้าที่เลือกทุกครั้ง)
     */
    restoreCache: function () {
      var c = U.storage.get('snapCache', null);
      if (!c || !c.snap || c.url !== App.api.url() || Date.now() - c.at > 7 * 864e5) return false;
      S.snapshot = c.snap; S.stale = true; S._index = null;
      return true;
    },
    saveCache: function (snap) {
      if (App.api.isLocal()) return;
      U.storage.set('snapCache', { url: App.api.url(), at: Date.now(), snap: snap });
    },

    /** อัปเดตยอดสินค้าใน snapshot ทันทีหลังทำรายการ (แล้วโหลดใหม่เบื้องหลัง) */
    patchProduct: function (company, code, fields) {
      var p = S.product(company, code);
      if (p) Object.assign(p, fields);
      S.emit('data', S.snapshot);
    },

    products: function (company) {
      var list = (S.snapshot && S.snapshot.products) || [];
      company = company || S.company;
      return company === 'ALL' ? list : list.filter(function (p) { return p.company === company; });
    },
    product: function (company, code) {
      var list = (S.snapshot && S.snapshot.products) || [];
      for (var i = 0; i < list.length; i++) if (list[i].company === company && list[i].code === code) return list[i];
      return null;
    },
    companies: function () { return (S.snapshot && S.snapshot.companies) || []; },
    companyInfo: function (code) { return S.companies().filter(function (c) { return c.code === code; })[0] || { code: code, name: code, thaiName: '' }; },
    categories: function () { return (S.snapshot && S.snapshot.categories) || []; },
    categoryName: function (code) {
      var c = S.categories().filter(function (x) { return x.code === code; })[0];
      return c ? c.code + ' – ' + c.thaiName : (code || '–');
    },

    /** ค้นหาแบบ instant: รหัส ชื่อ หรือ barcode */
    search: function (q, opts) {
      opts = opts || {};
      var nq = U.norm(q);
      if (!nq) return [];
      var list = S.products(opts.company);
      var exact = [], starts = [], contains = [];
      list.forEach(function (p) {
        var code = U.norm(p.code), bc = U.norm(p.barcode), name = U.norm(p.name);
        if (code === nq || (bc && bc === nq)) exact.push(p);
        else if (code.indexOf(nq) === 0 || (bc && bc.indexOf(nq) === 0)) starts.push(p);
        else if (name.indexOf(nq) >= 0 || code.indexOf(nq) >= 0) contains.push(p);
      });
      var out = exact.concat(starts, contains);
      return opts.limit ? out.slice(0, opts.limit) : out;
    },
    /** หาสินค้าแบบตรงตัวจาก barcode / product code (สำหรับเครื่องสแกน) */
    findExact: function (code, company) {
      var q = String(code || '').trim().toUpperCase();
      return S.products(company || 'ALL').filter(function (p) {
        return (p.barcode && p.barcode.toUpperCase() === q) || p.code.toUpperCase() === q;
      });
    },

    /* ---------- session / roles ---------- */
    role: function () { return S.isStaff() ? S.session.role : 'VIEWER'; },
    isStaff: function () { return !!(S.session && S.session.token && S.session.expiresAt > Date.now()); },
    can: function (perm) { return S.isStaff() && (S.session.permissions || []).indexOf(perm) >= 0; },
    setSession: function (s) { S.session = s; U.session.set('session', s); S.emit('session', s); },
    clearSession: function (expired) {
      if (!S.session) return;
      S.session = null; U.session.del('session'); S.emit('session', null);
      if (expired) S.emit('sessionExpired');
    },
    token: function () { return S.isStaff() ? S.session.token : ''; },
    getClientId: function () {
      if (!S.clientId) { S.clientId = U.uuid(); U.storage.set('clientId', S.clientId); }
      return S.clientId;
    },
    operator: function (v) {
      if (v !== undefined) U.storage.set('operator', v);
      return U.storage.get('operator', '');
    }
  };
})(window.App);
