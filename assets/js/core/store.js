/* Application state + event bus */
(function (App) {
  'use strict';
  var U = App.util;
  var listeners = {};

  /* พจนานุกรมค้นหา ไทย ↔ อังกฤษ (ชนิดพืช / สินค้า / หน่วย) — 1 แถว = คำที่หมายถึงสิ่งเดียวกัน
     หมายเหตุ: Cucumber ในระบบไม่ได้หมายถึงแตงกวาเสมอไป (เช่น แตงร้าน) · พิมพ์ "แตง" จะได้ทั้ง cucumber และ watermelon */
  var SYNONYMS = [
    ['cucumber', 'แตงกวา', 'แตงร้าน'], ['watermelon', 'แตงโม'], ['melon', 'เมล่อน', 'แคนตาลูป', 'cantaloupe'],
    ['chili', 'chilli', 'chile', 'pepper', 'hotpepper', 'พริก'], ['jalapeno', 'jalapeño', 'จาราปิโน่', 'ฮาลาเปโญ'],
    ['marigold', 'ดาวเรือง'], ['okra', 'กระเจี๊ยบ', 'กระเจี๊ยบเขียว'], ['tomato', 'มะเขือเทศ'], ['eggplant', 'brinjal', 'มะเขือ'],
    ['corn', 'maize', 'ข้าวโพด'], ['sweetcorn', 'ข้าวโพดหวาน'], ['waxycorn', 'ข้าวโพดข้าวเหนียว'], ['babycorn', 'ข้าวโพดฝักอ่อน'],
    ['kale', 'chinesekale', 'คะน้า'], ['lettuce', 'salad', 'ผักสลัด', 'ผักกาดหอม', 'สลัด'], ['celery', 'ขึ้นฉ่าย', 'คื่นฉ่าย', 'คื่นฉาย'],
    ['coriander', 'cilantro', 'ผักชี'], ['shallot', 'หอมแดง'], ['onion', 'หอม', 'หอมใหญ่'], ['celosia', 'สร้อยไก่'],
    ['longbean', 'yardlongbean', 'ถั่วฝักยาว'], ['bean', 'ถั่ว'], ['pumpkin', 'ฟักทอง'], ['bittergourd', 'มะระ'],
    ['radish', 'หัวไชเท้า', 'ผักกาดหัว'], ['cauliflower', 'กะหล่ำดอก'], ['cabbage', 'กะหล่ำ', 'กะหล่ำปลี'],
    ['kangkong', 'morningglory', 'ผักบุ้ง'], ['luffa', 'gourd', 'บวบ'], ['basil', 'โหระพา', 'กะเพรา'], ['spinach', 'ผักโขม'],
    ['bokchoy', 'pakchoi', 'กวางตุ้ง'], ['chinesecabbage', 'ผักกาดขาว'], ['mustard', 'ผักกาด'], ['sunflower', 'ทานตะวัน'],
    ['zinnia', 'บานชื่น'], ['cosmos', 'ดาวกระจาย'], ['papaya', 'มะละกอ'], ['rice', 'ข้าว'],
    ['seed', 'seeds', 'เมล็ด', 'เมล็ดพันธุ์'], ['sample', 'samples', 'ตัวอย่าง'], ['fertilizer', 'ปุ๋ย'], ['plastic', 'พลาสติก'],
    ['net', 'insectnet', 'มุ้ง', 'มุ้งกันแมลง'], ['trap', 'กับดัก', 'ดักแมลง'], ['drip', 'น้ำหยด', 'สายน้ำหยด'], ['filter', 'กรอง', 'ตัวกรอง'],
    ['rope', 'เชือก'], ['soil', 'ดิน'], ['enzyme', 'เอนไซม์'], ['bio', 'ชีวภาพ'],
    ['kg', 'kilo', 'kilogram', 'กิโล', 'กิโลกรัม', 'กก'], ['g', 'gram', 'grams', 'กรัม'], ['l', 'liter', 'litre', 'ลิตร'],
    ['ml', 'มล', 'มิลลิลิตร'], ['pack', 'แพ็ค', 'แพค', 'แพ็ก', 'ซอง'], ['bottle', 'ขวด'], ['roll', 'ม้วน']
  ];
  var SYN_IDX = null;

  var S = App.store = {
    snapshot: null,
    loading: false,
    error: null,
    company: U.storage.get('company', 'ALL'),
    session: U.session.get('session'),   // {token, role, expiresAt, permissions}
    clientId: U.storage.get('clientId', null),

    on: function (ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return function () { S.off(ev, fn); }; },
    off: function (ev, fn) { listeners[ev] = (listeners[ev] || []).filter(function (f) { return f !== fn; }); },
    emit: function (ev, data) {
      // ข้อมูลใหม่มาถึงระหว่าง Splash กำลัง fade → รอให้ fade จบก่อนค่อยวาดหน้าใหม่ (ไม่ให้ภาพกระตุก)
      var sp = window.BSKOSplash;
      if (ev === 'data' && sp && sp.busy) return sp.defer(function () { S.emit(ev, data); });
      (listeners[ev] || []).slice().forEach(function (f) { try { f(data); } catch (e) { console.error(e); } });
    },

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

    /**
     * สถานะที่ใช้แสดง/แจ้งเตือน: ยอด 0 พอดี และไม่มีความเคลื่อนไหวเลย หรือไม่มีใน 90 วัน → 'IDLE' (ไม่นับเป็นหมดสต๊อก)
     * ยอดติดลบยังเป็น OUT เสมอ (เป็นปัญหาข้อมูลที่ต้องตรวจ) · ไม่เปลี่ยนข้อมูลจริง แค่การแสดงผล
     */
    IDLE_DAYS: 90,
    st: function (p) {
      if (!p || p.stockStatus !== 'OUT' || Math.abs(Number(p.balance) || 0) > 1e-9) return p && p.stockStatus;
      var t = p.lastMovement ? Date.parse(p.lastMovement) : NaN;
      return isNaN(t) || Date.now() - t > S.IDLE_DAYS * 864e5 ? 'IDLE' : 'OUT';
    },
    /** ต้องแจ้งเตือน (ใกล้หมด / หมดสต๊อกจริง) */
    isAlert: function (p) { var s = S.st(p); return s === 'LOW' || s === 'OUT'; },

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

    /**
     * ค้นหาแบบ instant: รหัส ชื่อ หรือ barcode — เข้าใจทั้งไทยและอังกฤษ (เช่น พิมพ์ cucumber เจอ "แตงร้าน…", พิมพ์ ดาวเรือง เจอ "Marigold…")
     * หลายคำ = ต้องพบทุกคำ (คำละภาษาก็ได้ เช่น "okra 800")
     */
    search: function (q, opts) {
      opts = opts || {};
      var nq = U.norm(q);
      if (!nq) return [];
      var list = S.products(opts.company);
      var tokens = String(q).toLowerCase().split(/[\s,]+/).map(U.norm).filter(Boolean);
      var alts = tokens.map(S.synonyms);
      var exact = [], starts = [], contains = [], fuzzy = [];
      list.forEach(function (p) {
        var code = U.norm(p.code), bc = U.norm(p.barcode), name = U.norm(p.name);
        if (code === nq || (bc && bc === nq)) exact.push(p);
        else if (code.indexOf(nq) === 0 || (bc && bc.indexOf(nq) === 0)) starts.push(p);
        else if (name.indexOf(nq) >= 0 || code.indexOf(nq) >= 0) contains.push(p);
        else {
          var hay = name + ' ' + code + ' ' + bc;
          if (alts.every(function (a) { return a.some(function (v) { return hay.indexOf(v) >= 0; }); })) fuzzy.push(p);
        }
      });
      var out = exact.concat(starts, contains, fuzzy);
      return opts.limit ? out.slice(0, opts.limit) : out;
    },
    /** คำที่มีความหมายเดียวกัน (ไทย ↔ อังกฤษ) ของคำค้น 1 คำ — คืนค่าแบบ U.norm แล้ว */
    synonyms: function (t) {
      var out = [t];
      if (!SYN_IDX) {
        SYN_IDX = SYNONYMS.map(function (g) { return g.map(U.norm); });
      }
      var thai = /[฀-๿]/.test(t);
      SYN_IDX.forEach(function (g) {
        // คำค้นตรงกับคำในกลุ่ม (หรือพิมพ์ต้นคำ ≥ 3 ตัวอักษร เช่น cucu → cucumber) → ใช้ทุกคำในกลุ่ม
        var hit = g.some(function (w) { return w === t || (t.length >= (thai ? 2 : 3) && w.indexOf(t) === 0); });
        if (hit) g.forEach(function (w) { if (out.indexOf(w) < 0) out.push(w); });
      });
      return out;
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
