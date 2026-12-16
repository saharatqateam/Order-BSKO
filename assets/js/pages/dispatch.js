/* ระบบกระจายงานแพ็กสินค้า — ส่งงาน · ภาพรวมงาน · งานแพ็ก
   ข้อมูลอยู่ที่ Apps Script ระบบกระจายงาน (ชีตงาน/พนักงาน/รูปหลักฐานของตัวเอง) — Browser เรียกผ่าน API เท่านั้น
   เข้าสู่ระบบด้วยชื่อ + PIN ของพนักงานแต่ละคน (ตรวจที่ Backend) */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon, BS = App.store;
  var esc = U.esc;
  var POOL = '__pool__';
  var PRIO_RANK = { 'ด่วนมาก': 2, 'ด่วน': 1, 'ปกติ': 0 };
  var READS = { loginList: 1, summary: 1, bootstrap: 1, listTasks: 1, getTask: 1, getThumbs: 1, getPhoto: 1, pollEvents: 1, getAttachment: 1 };
  var MAX_FILE = 10 * 1024 * 1024;
  var noop = function () {};

  var D = App.dispatch = {
    token: U.storage.get('dpToken', null),
    user: null, cfg: null, mine: [], mineAt: 0, board: null, boardAt: 0,
    filters: { q: '', assigneeId: '', status: 'open', dateFrom: '', dateTo: '', shipping: '', sales: '' },
    tab: '', thumbs: {}, full: {}, dcache: {}, fileCache: {},
    pollRow: 0, timer: null, polling: false, booting: null
  };

  /* ---------------- event bus ---------------- */
  var listeners = {};
  D.on = function (ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return function () { listeners[ev] = (listeners[ev] || []).filter(function (f) { return f !== fn; }); }; };
  D.emit = function (ev, data) { (listeners[ev] || []).slice().forEach(function (f) { try { f(data); } catch (e) { console.error(e); } }); };

  /* ---------------- API ---------------- */
  function DErr(msg, code) { var e = new Error(msg); e.code = code || ''; return e; }
  function apiUrl() { return (window.APP_CONFIG && APP_CONFIG.DISPATCH_API_URL) || ''; }
  var localReady = null;
  function ensureLocal() {
    if (localReady) return localReady;
    var p = window.SpreadsheetApp ? Promise.resolve() : U.loadScript('tests/gas-shim.js');
    localReady = p.then(function () { return window.DispatchLocal ? null : U.loadScript('tests/dispatch-local.js'); })
      .then(function () { return window.DispatchLocal.init(); })
      .catch(function (e) { localReady = null; throw e; });
    return localReady;
  }
  function remote(tok, action, payload, attempt, ms) {
    var url = apiUrl();
    if (!url) return Promise.reject(DErr('ยังไม่ได้ตั้งค่า URL ของระบบกระจายงาน', 'NOT_CONFIGURED'));
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms || 45000);
    var body = JSON.stringify({ action: action, token: tok, payload: payload || {} });
    return fetch(url, { method: 'POST', body: body, redirect: 'follow', signal: ctrl ? ctrl.signal : undefined, headers: { 'Content-Type': 'text/plain;charset=utf-8' } })
      .then(function (r) {
        if (!r.ok) throw DErr('ระบบกระจายงานตอบกลับผิดพลาด (' + r.status + ')', 'HTTP');
        return r.text();
      })
      .then(function (t) {
        try { return JSON.parse(t); } catch (e) { throw DErr('ข้อมูลตอบกลับจากระบบกระจายงานไม่ถูกต้อง — ตรวจว่า Deploy เวอร์ชันล่าสุดแล้ว', 'BAD_RESPONSE'); }
      })
      .catch(function (e) {
        if (e && e.code) throw e;
        var err = e && e.name === 'AbortError'
          ? DErr('ระบบกระจายงานตอบสนองช้าเกินไป กรุณาลองใหม่', 'TIMEOUT')
          : DErr('เชื่อมต่อระบบกระจายงานไม่ได้ ตรวจสอบอินเทอร์เน็ต', 'NETWORK');
        if (READS[action] && !attempt) return remote(tok, action, payload, 1, ms);
        throw err;
      })
      .then(function (v) { clearTimeout(timer); return v; }, function (e) { clearTimeout(timer); throw e; });
  }
  /** D.call(action, payload, {timeout}) → Promise<data> */
  D.call = function (action, payload, opt) {
    var tok = opt && 'token' in opt ? opt.token : D.token;
    var p = App.api.isLocal()
      ? ensureLocal().then(function () { return window.DispatchLocal.call(tok, action, payload || {}); })
      : remote(tok, action, payload, 0, opt && opt.timeout);
    return p.then(function (r) {
      if (!r || typeof r !== 'object') throw DErr('ข้อมูลตอบกลับไม่ถูกต้อง');
      // แจ้งเตือนถูกเก็บเข้าคิวที่หลังบ้าน (ตอบเร็ว) → สั่งส่งต่อเบื้องหลังทันที โดยไม่ให้ผู้ใช้รอ
      if (r.ok && r.data && r.data.nq && !App.api.isLocal()) setTimeout(function () { remote(tok, 'flushNotify', {}, 0, 60000).catch(function () {}); }, 30);
      if (r.ok) return r.data;
      if (r.code === 'AUTH' && action !== 'login' && tok && tok === D.token) signedOut(r.error);
      throw DErr(r.error || 'เกิดข้อผิดพลาด', r.code);
    });
  };

  /* ---------------- session & data ---------------- */
  // สิทธิ์ตามตำแหน่ง (หลังบ้านเป็นผู้ตัดสินจริง — หน้าเว็บใช้ซ่อน/แสดงปุ่มเท่านั้น)
  var SEND_ROLES = { admin: 1, supervisor: 1, stock: 1 };
  /** ผู้สั่งงาน + ผู้ตัดสต๊อก: ผู้ดูแล / พนักงานสต๊อกสินค้า */
  function isMgr() { return !!D.user && (D.user.can ? !!D.user.can.send : !!SEND_ROLES[D.user.role]); }
  /** เห็นภาพรวมงานทั้งหมด + ตรวจคุณภาพ: ผู้สั่งงาน + ควบคุมคุณภาพ */
  function isOffice() { return !!D.user && (D.user.can ? !!D.user.can.office : D.user.role !== 'packer'); }
  /** พนักงานบัญชี: เห็นเฉพาะงานที่แพ็กเสร็จแล้ว · แนบเอกสาร (บิล / อินวอยซ์) · ส่งข้อความถึงพนักงานแพ็ก */
  function isAcct() { return !!D.user && (D.user.can ? !!D.user.can.acct : D.user.role === 'accounting'); }
  /** บันทึกว่าจัดส่งแล้ว: ทุกคนยกเว้นพนักงานบัญชี */
  function canShip() { return !!D.user && !isAcct(); }
  function canDocRole() { return isAcct() || isMgr(); }
  D.isOffice = isOffice;
  D.isMgr = isMgr;
  D.isAcct = isAcct;
  function ST() { return D.cfg.statuses; }
  /* งานส่วนกลาง: ไม่มีผู้รับผิดชอบรายคน — ใครก็เริ่มงานได้ และทุกคนช่วยกันทำต่อ/แนบรูปได้ */
  function canAccept(t) { return !!D.user && t.status === ST().WAITING; }
  function canWork(t) { var st = ST(); return !!D.user && [st.WAITING, st.PACKED, st.CANCELLED].indexOf(t.status) < 0; }
  function helped(t) { return !!D.user && (t.helpers || []).some(function (h) { return h.id === D.user.id; }); }
  D.partners = function () {
    if (D._pp) return D._pp;
    D._pp = D.call('partners', {}, { timeout: 60000 }).catch(function (e) { D._pp = null; throw e; });
    return D._pp;
  };
  function inCompany(t) { return BS.company === 'ALL' || t.company === BS.company; }
  function snapUrl() { return App.api.isLocal() ? 'local' : apiUrl(); }

  function setToken(t) { D.token = t; if (t) U.storage.set('dpToken', t); else U.storage.del('dpToken'); }
  function signedOut(msg) {
    var was = !!(D.user || D.token);
    setToken(null);
    D.user = null; D.cfg = null; D.mine = []; D.board = null; D.boardCache = {}; D.boardTrunc = false; D.dcache = {}; D.mineAt = D.boardAt = 0;
    stopPoll(); U.storage.del('dpSnap'); U.storage.del('dpDet'); closeDrawer();
    applyRole(); updateBadges();
    if (was) { if (msg) App.ui.toast(msg, 'warn', 5000); D.emit('auth'); }
  }
  D.login = function (id, pin) {
    return D.call('login', { employeeId: id, pin: pin, filters: boardFilters(), ua: navigator.userAgent.slice(0, 200) }).then(function (r) {
      setToken(r.token); U.storage.set('dpLast', id); U.storage.del('dpSnap'); U.storage.del('dpDet'); D.dcache = {}; D.use = null; D._pp = null;
      // เซิร์ฟเวอร์รุ่นใหม่ส่งข้อมูลตั้งต้นมาพร้อมผลเข้าสู่ระบบ → ไม่ต้องเรียก bootstrap อีกรอบ
      if (r.boot) { applyBoot(r.boot, false); saveSnap(); startPoll(); D.emit('data'); prefetchWorking(); return r.boot; }
      return D.boot(true);
    }).then(function (b) { D.emit('auth'); return b; });
  };
  D.logout = function () {
    var tok = D.token;
    // ปิดแจ้งเตือนของบัญชีนี้บนเครื่องก่อน (เครื่องใช้ร่วมกันจะไม่ได้รับงานของคนที่ออกไปแล้ว) แล้วจึงยกเลิก session
    var p = U.storage.get('dpPushOn', '') && D.push ? D.push.disable(true).catch(noop) : Promise.resolve();
    p.then(function () { D.call('logout', {}, { token: tok }).catch(noop); });
    signedOut();
    D.emit('auth');
  };

  /* ---------------- แจ้งเตือนบนมือถือ (Web Push) ----------------
     เปิดครั้งเดียวต่อเครื่อง → ได้รับแจ้งเตือนงานแพ็กใหม่แม้ไม่ได้เปิดหน้าเว็บ
     iPhone/iPad ต้องเพิ่มไปยังหน้าจอโฮมแล้วเปิดจากไอคอนก่อน (iOS 16.4+) */
  var Push = D.push = { busy: false, synced: '' };
  Push.supported = function () { return !!(window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.caches); };
  Push.ios = function () { return /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); };
  Push.standalone = function () { return !!((window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone); };
  /** on | off | denied | install | unsupported */
  Push.state = function () {
    if (!Push.supported()) return Push.ios() && !Push.standalone() ? 'install' : 'unsupported';
    if (Notification.permission === 'denied') return 'denied';
    return Notification.permission === 'granted' && D.user && U.storage.get('dpPushOn', '') === D.user.id ? 'on' : 'off';
  };
  function swReady() {
    return navigator.serviceWorker.register('sw.js', { scope: './' }).then(function () { return navigator.serviceWorker.ready; });
  }
  function b64uBytes(s) {
    s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
    var bin = atob(s), a = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a;
  }
  function cfgUrl(reg) { return new URL('__push_cfg', reg.scope).href; }
  function saveCfg(reg, cfg) {
    return caches.open('bsko-push').then(function (c) {
      return cfg ? c.put(cfgUrl(reg), new Response(JSON.stringify(cfg), { headers: { 'Content-Type': 'application/json' } })) : c.delete(cfgUrl(reg));
    });
  }
  function hasCfg(reg) { return caches.open('bsko-push').then(function (c) { return c.match(cfgUrl(reg)); }).then(function (r) { return !!r; }, function () { return false; }); }
  /** เปิดรับแจ้งเตือน (silent = ไม่ถามสิทธิ์ใหม่ ใช้ตอนเข้าสู่ระบบอีกครั้งบนเครื่องที่เคยเปิดไว้) */
  Push.enable = function (silent) {
    if (!Push.supported()) return Promise.reject(DErr(Push.ios() ? 'ต้องเพิ่มไปยังหน้าจอโฮมแล้วเปิดจากไอคอนก่อน' : 'เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือน', 'UNSUPPORTED'));
    if (!D.user) return Promise.reject(DErr('กรุณาเข้าสู่ระบบกระจายงานก่อน', 'AUTH'));
    var uid = D.user.id;
    var perm = Notification.permission === 'granted' || silent ? Promise.resolve(Notification.permission) : Promise.resolve(Notification.requestPermission());
    return perm.then(function (p) {
      if (p !== 'granted') throw DErr(p === 'denied' ? 'เบราว์เซอร์ปิดการแจ้งเตือนของเว็บนี้ไว้ — เปิดได้ที่การตั้งค่าของเว็บไซต์' : 'ยังไม่ได้อนุญาตการแจ้งเตือน', 'DENIED');
      return Promise.all([swReady(), D.call('pushKey', {})]);
    }).then(function (x) {
      var reg = x[0], key = x[1].publicKey;
      return reg.pushManager.getSubscription().then(function (sub) {
        var old = U.storage.get('dpPushKey', '');
        if (sub && old && old !== key) return sub.unsubscribe().then(function () { return null; }, function () { return null; });
        return sub;
      }).then(function (sub) {
        return sub || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uBytes(key) });
      }).then(function (sub) {
        var j = sub.toJSON();
        return D.call('pushSubscribe', { endpoint: j.endpoint, keys: j.keys || {}, ua: navigator.userAgent.slice(0, 200) }).then(function (r) {
          return saveCfg(reg, { api: App.api.isLocal() ? '' : apiUrl(), sid: r.sid, k: r.k }).then(function () {
            U.storage.set('dpPushOn', uid); U.storage.set('dpPushKey', key); U.storage.set('dpPushEp', j.endpoint); U.storage.set('dpPushWant', '1');
            Push.synced = uid; paintPush();
            return r;
          });
        });
      });
    });
  };
  /** ปิดบนเครื่องนี้ (keepWant = ออกจากระบบ: เปิดให้อัตโนมัติเมื่อเข้าสู่ระบบครั้งถัดไป) */
  Push.disable = function (keepWant) {
    var ep = U.storage.get('dpPushEp', '');
    var p = ep && D.token ? D.call('pushUnsubscribe', { endpoint: ep }) : Promise.resolve();
    U.storage.del('dpPushOn'); Push.synced = '';
    if (!keepWant) U.storage.del('dpPushWant');
    var local = Push.supported() ? navigator.serviceWorker.getRegistration('./').then(function (reg) {
      if (!reg) return;
      return saveCfg(reg, null).then(function () {
        if (keepWant) return;
        return reg.pushManager.getSubscription().then(function (s) { if (s) { U.storage.del('dpPushEp'); return s.unsubscribe(); } });
      });
    }).catch(noop) : Promise.resolve();
    paintPush();
    return Promise.all([p, local]);
  };
  /** หลังเข้าสู่ระบบ: เครื่องที่เคยเปิดไว้และยังอนุญาตอยู่ → ลงทะเบียนให้ผู้ใช้คนนี้อัตโนมัติ (ไม่ถามซ้ำ) */
  Push.sync = function () {
    if (!D.user || Push.busy || Push.synced === D.user.id || !Push.supported() || Notification.permission !== 'granted' || U.storage.get('dpPushWant', '') !== '1') return;
    var uid = D.user.id;
    Push.busy = true;
    navigator.serviceWorker.getRegistration('./').then(function (reg) {
      return reg && U.storage.get('dpPushOn', '') === uid ? hasCfg(reg) : false;
    }).then(function (ok) {
      if (ok) { Push.synced = uid; return; }
      return Push.enable(true);
    }).catch(function (e) { console.warn('push sync', e); }).then(function () { Push.busy = false; paintPush(); });
  };
  Push.test = function () { return D.call('pushTest', {}); };
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', function (e) {
      if (e.data && e.data.type === 'push-open' && /^#\//.test(e.data.url || '')) location.hash = e.data.url;
    });
  }

  function pushBtn() {
    var st = Push.state();
    if (st === 'unsupported') return '';
    var on = st === 'on';
    return '<button class="icon-btn dp-bell' + (on ? ' on' : '') + '" data-dp-push title="' + (on ? 'แจ้งเตือนบนเครื่องนี้: เปิดอยู่' : 'เปิดแจ้งเตือนงานใหม่บนเครื่องนี้') + '" aria-label="แจ้งเตือนบนเครื่องนี้">' + I('bell') + (on ? '' : '<i class="dp-bell-dot"></i>') + '</button>';
  }
  function pushBar() {
    var st = Push.state();
    if ((st !== 'off' && st !== 'install') || !D.user) return '';
    var hide = U.storage.get('dpPushHide', 0);
    if (hide && Date.now() < hide) return '';
    return '<div class="dp-pushbar" data-dp-pushbar><span class="dp-pushbar-ic">' + I('bell') + '</span><div class="grow"><b>รับแจ้งเตือนงานแพ็กใหม่บนมือถือเครื่องนี้</b><div class="muted small">' +
      (st === 'install' ? 'iPhone/iPad: แตะ แชร์ → "เพิ่มไปยังหน้าจอโฮม" แล้วเปิดจากไอคอน BSKO ก่อน' : 'มีงานใหม่จะเด้งเตือนทันที แม้ไม่ได้เปิดหน้านี้ไว้') + '</div></div>' +
      (st === 'install' ? '<button class="btn sm" data-dp-push>วิธีเปิด</button>' : '<button class="btn sm primary" data-dp-push>เปิดแจ้งเตือน</button>') +
      '<button class="icon-btn sm" data-dp-pushhide aria-label="ซ่อน" title="ซ่อน 7 วัน">' + I('x') + '</button></div>';
  }
  function paintPush() {
    U.$$('.dp-head .actions [data-dp-push]').forEach(function (b) { var h = pushBtn(); if (h) b.outerHTML = h; else b.remove(); });
    U.$$('[data-dp-pushbar]').forEach(function (b) { var h = pushBar(); if (h) b.outerHTML = h; else b.remove(); });
    bindPush(document);
  }
  function installHelp() {
    App.ui.modal({
      title: 'เปิดแจ้งเตือนบน iPhone / iPad', cls: 'dp-push-help',
      body: '<ol class="dp-steps"><li>เปิดเว็บนี้ด้วย <b>Safari</b></li><li>แตะปุ่ม <b>แชร์</b> (สี่เหลี่ยมมีลูกศรขึ้น)</li><li>เลือก <b>"เพิ่มไปยังหน้าจอโฮม"</b> แล้วกด เพิ่ม</li>' +
        '<li>เปิดแอปจาก <b>ไอคอน BSKO</b> บนหน้าจอโฮม เข้าสู่ระบบ แล้วกด <b>เปิดแจ้งเตือน</b></li></ol><div class="muted small">ต้องใช้ iOS 16.4 ขึ้นไป · Android ใช้ Chrome ได้ทันทีไม่ต้องติดตั้ง</div>',
      foot: '<button class="btn primary" data-close>เข้าใจแล้ว</button>'
    });
  }
  function onPushClick() {
    var st = Push.state();
    if (st === 'install') return installHelp();
    if (st === 'denied') return App.ui.alert ? App.ui.alert({ title: 'การแจ้งเตือนถูกปิดไว้', body: 'เบราว์เซอร์บล็อกการแจ้งเตือนของเว็บนี้ — เปิดได้ที่ การตั้งค่าเว็บไซต์ → การแจ้งเตือน → อนุญาต แล้วกลับมากดอีกครั้ง' })
      : App.ui.toast('เบราว์เซอร์บล็อกการแจ้งเตือนของเว็บนี้ — เปิดได้ที่การตั้งค่าเว็บไซต์', 'warn', 7000);
    if (st === 'on') {
      return menu('แจ้งเตือนบนเครื่องนี้: เปิดอยู่', [
        { label: 'ส่งแจ้งเตือนทดสอบ', icon: 'bell', value: 'test' },
        { label: 'ปิดแจ้งเตือนบนเครื่องนี้', icon: 'x', value: 'off', danger: true }
      ]).then(function (v) {
        if (v === 'test') Push.test().then(function (r) { App.ui.toast('ส่งแล้ว ' + r.sent + ' เครื่อง' + (r.failed ? ' · ไม่สำเร็จ ' + r.failed : '') + ' — รอแจ้งเตือนสักครู่', r.sent ? 'ok' : 'warn'); }, function (e) { App.ui.toast(e.message, 'err'); });
        if (v === 'off') Push.disable(false).then(function () { App.ui.toast('ปิดแจ้งเตือนบนเครื่องนี้แล้ว', 'info'); }, function (e) { App.ui.toast(e.message, 'err'); });
      });
    }
    if (Push.busy) return;
    Push.busy = true;
    Push.enable(false).then(function () {
      App.ui.toast('เปิดแจ้งเตือนแล้ว — มีงานใหม่จะเด้งเตือนบนเครื่องนี้', 'ok', 5000);
      return Push.test().catch(noop);
    }, function (e) { App.ui.toast(e.message, e.code === 'DENIED' ? 'warn' : 'err', 6000); paintPush(); })
      .then(function () { Push.busy = false; });
  }
  function bindPush(root) {
    U.$$('[data-dp-push]', root).forEach(function (b) { b.onclick = onPushClick; });
    U.$$('[data-dp-pushhide]', root).forEach(function (b) {
      b.onclick = function () { U.storage.set('dpPushHide', Date.now() + 7 * 864e5); var bar = b.closest('[data-dp-pushbar]'); if (bar) bar.remove(); };
    });
  }
  /*
   * ภาพรวมงาน: ขอรายการ "ทุกสถานะ" ครั้งเดียว แล้วกรองสถานะในเครื่อง → กดการ์ดสถานะ/เลือกสถานะแสดงผลทันที ไม่ต้องรอเซิร์ฟเวอร์
   * (ตัวเลขสรุป/แยกบริษัท/รายบุคคลไม่ขึ้นกับสถานะอยู่แล้ว) · ถ้างานเกินจำนวนที่เซิร์ฟเวอร์ส่งมา จึงขอเฉพาะสถานะนั้น
   * ผลแต่ละชุดตัวกรองจำไว้ในเครื่อง → สลับตัวกรองกลับไปมาเห็นทันที แล้วค่อยอัปเดตเบื้องหลัง
   */
  D.boardCache = {}; D.boardTrunc = false;
  function boardFilters() {
    var f = {}; Object.keys(D.filters).forEach(function (k) { f[k] = D.filters[k]; });
    f.company = BS.company === 'ALL' ? '' : BS.company;
    var s = f.status || '';
    f.status = s === 'cancelled' || D.boardTrunc ? s : '';
    return f;
  }
  function baseKey(f) { return JSON.stringify([f.q || '', f.assigneeId || '', f.dateFrom || '', f.dateTo || '', f.shipping || '', f.sales || '', f.company || '']); }
  function boardKey(f) { return baseKey(f) + '|' + (f.status || ''); }
  /** เก็บผลภาพรวมที่ได้จากเซิร์ฟเวอร์ — ใช้แสดงเฉพาะเมื่อยังตรงกับตัวกรองปัจจุบัน (กันผลเก่าที่มาช้าทับผลใหม่) */
  function setBoard(d, sent) {
    if (!d || !sent) return false;
    d.fkey = boardKey(sent); d.bkey = baseKey(sent); d.reqStatus = sent.status || '';
    var keys = Object.keys(D.boardCache);
    if (keys.length >= 16) delete D.boardCache[keys[0]];
    D.boardCache[d.fkey] = d;
    if (d.reqStatus === '') D.boardTrunc = d.matched > d.tasks.length;
    if (d.fkey !== boardKey(boardFilters()) && D.board && D.board.bkey === baseKey(boardFilters())) return false;
    D.board = d; D.boardAt = Date.now();
    return true;
  }
  function matchSt(o, key) {
    var st = ST();
    switch (key) {
      case '': return o.status !== st.CANCELLED;
      case 'open': return o.status !== st.PACKED && o.status !== st.CANCELLED;
      case 'waiting': return o.status === st.WAITING;
      case 'inprogress': return (D.cfg.inProgress || []).indexOf(o.status) >= 0;
      case 'packed': return o.status === st.PACKED;
      case 'shipped': return o.status === st.PACKED && o.shipping === D.cfg.ship.YES;
      case 'problem': return o.status === st.PROBLEM;
      case 'overdue': return !!o.overdue;
      case 'cancelled': return o.status === st.CANCELLED;
      default: return o.status === key;
    }
  }
  /** รายการที่จะแสดงตามตัวกรองปัจจุบัน · null = ข้อมูลในเครื่องไม่ตรง ต้องรอโหลด */
  function boardView() {
    var d = D.board, f = boardFilters(), s = D.filters.status || '';
    if (!d || d.bkey !== baseKey(f)) return null;
    if (d.reqStatus === s) return { tasks: d.tasks, matched: d.matched };
    if (d.reqStatus === '' && s !== 'cancelled' && !(d.matched > d.tasks.length)) {
      var l = d.tasks.filter(function (t) { return matchSt(t, s); });
      return { tasks: l, matched: l.length };
    }
    return null;
  }
  function applyBoot(b, cached, sent) {
    D.cfg = b; D.user = b.user; D.mine = b.mine || []; D.mineAt = cached ? 0 : Date.now();
    if (b.board) {
      if (cached) { D.board = b.board; D.boardAt = 0; if (b.board.fkey) D.boardCache[b.board.fkey] = b.board; }
      else setBoard(b.board, sent || boardFilters());
    }
    applyRole(); updateBadges(); loadAvatars(b.avatarRev);
    if (!cached) setTimeout(function () { if (D.push) D.push.sync(); }, 1200);
  }
  function saveSnap() {
    if (App.api.isLocal() || !D.cfg) return;
    var b = {}; Object.keys(D.cfg).forEach(function (k) { b[k] = D.cfg[k]; });
    b.mine = D.mine; b.board = D.board;
    U.storage.set('dpSnap', { url: snapUrl(), b: b });
  }
  function restoreSnap() {
    var s = U.storage.get('dpSnap', null);
    if (!s || !s.b || !s.b.user || !D.token || s.url !== snapUrl()) return false;
    try { applyBoot(s.b, true); loadDet(); return true; } catch (e) { U.storage.del('dpSnap'); return false; }
  }
  /** โหลดค่าตั้งต้น + งานของฉัน + ภาพรวม (ผู้สั่งงาน/QC) ในครั้งเดียว */
  D.boot = function (force) {
    if (!D.token) return Promise.resolve(null);
    if (D.booting && !force) return D.booting;
    var sent = boardFilters();
    var p = D.booting = D.call('bootstrap', { filters: sent }).then(function (b) {
      applyBoot(b, false, sent); saveSnap(); startPoll();
      D.emit('data'); prefetchWorking();
      return b;
    });
    p.then(function () { if (D.booting === p) D.booting = null; }, function () { if (D.booting === p) D.booting = null; });
    return p;
  };
  D.loadMine = function () {
    return D.call('listTasks', { mine: true }).then(function (d) {
      D.mine = d.tasks; D.mineAt = Date.now(); updateBadges(); saveSnap(); D.emit('mine');
    });
  };
  var boardSeq = 0;
  D.loadBoard = function () {
    var seq = ++boardSeq, sent = boardFilters(), hit = D.boardCache[boardKey(sent)];
    // เคยโหลดชุดตัวกรองนี้แล้ว → แสดงทันที แล้วอัปเดตเบื้องหลัง
    if (hit && hit !== D.board) { D.board = hit; D.emit('board'); }
    D.boardLoading = true; D.emit('board');
    return D.call('listTasks', sent).then(function (d) {
      if (seq !== boardSeq) return;
      D.boardLoading = false;
      setBoard(d, sent); updateBadges(); saveSnap(); D.emit('board');
    }, function (e) { if (seq === boardSeq) { D.boardLoading = false; D.emit('board'); } throw e; });
  };
  D.refreshAll = function () { return isOffice() ? D.boot(true) : D.loadMine(); };

  /** ตัวเลขสรุปสำหรับหน้า Dashboard — ไม่ต้องเข้าสู่ระบบ (เซิร์ฟเวอร์ส่งเฉพาะจำนวน) · แสดงจากเครื่องก่อน แล้วโหลดใหม่เบื้องหลัง */
  var sumP = null;
  D.summaryCached = function () {
    var s = U.storage.get('dpSum', null);
    return s && s.url === snapUrl() && s.data ? s : null;
  };
  D.summary = function (force) {
    var c = D.summaryCached();
    if (!force && c && Date.now() - c.at < 60000) return Promise.resolve(c.data);
    if (sumP) return sumP;
    sumP = D.call('summary', {}, { timeout: 30000 }).then(function (d) {
      U.storage.set('dpSum', { url: snapUrl(), at: Date.now(), data: d });
      return d;
    });
    sumP.then(function () { sumP = null; }, function () { sumP = null; });
    return sumP;
  };

  /** อัปเดตงานในรายการหลังเปลี่ยนแปลงจากหน้ารายละเอียด */
  function patchList(task) {
    var lite = {}; Object.keys(task).forEach(function (k) { lite[k] = task[k]; });
    lite.rawText = String(task.rawText || '').slice(0, 600); lite.truncated = String(task.rawText || '').length > 600;
    [D.mine, D.board && D.board.tasks].forEach(function (arr) {
      if (!arr) return;
      for (var i = 0; i < arr.length; i++) if (arr[i].id === task.id) { arr[i] = lite; break; }
    });
    updateBadges(); D.emit('mine'); D.emit('board');
  }

  /* ---------------- sidebar badges & role ---------------- */
  function applyRole() {
    document.body.classList.toggle('dp-packer', !!D.user && !isOffice());
    document.body.classList.toggle('dp-nosend', !!D.user && !isMgr());
    document.body.classList.toggle('dp-acct', !!D.user && isAcct());
  }
  function setBadge(id, n, danger) {
    U.$$('[data-badge="' + id + '"]').forEach(function (b) {
      b.textContent = n > 99 ? '99+' : n; b.classList.toggle('hidden', !n); b.classList.toggle('danger', !!danger);
      b.title = danger ? 'งานที่พบปัญหา' : 'งานรอให้คุณกดรับ';
    });
  }
  function updateBadges() {
    var waiting = D.cfg ? D.mine.filter(canAccept).length : 0;
    setBadge('dispatch-tasks', waiting, false);
    setBadge('dispatch-board', isOffice() && D.board ? D.board.summary.problem : 0, true);
  }
  D.updateBadges = updateBadges;

  /* ---------------- live updates ---------------- */
  function startPoll() {
    if (D.timer || !D.token) return;
    D.pollRow = 0; poll();
    D.timer = setInterval(poll, Math.max(15, (D.cfg && D.cfg.pollSeconds) || 30) * 1000);
  }
  function stopPoll() { if (D.timer) clearInterval(D.timer); D.timer = null; D.pollRow = 0; }
  function chime() {
    try {
      var ctx = U._actx(); if (!ctx) return;
      if (ctx.state === 'suspended') ctx.resume();
      [660, 990].forEach(function (f, i) {
        var o = ctx.createOscillator(), g = ctx.createGain(), t0 = ctx.currentTime + i * 0.14;
        o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.12, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.35);
        o.start(t0); o.stop(t0 + 0.4);
      });
    } catch (e) {}
    U.vibrate([120, 60, 120]);
  }
  function eventText(ev) {
    var pool = !ev.assigneeId;
    if (ev.action === 'สร้างงาน') return (pool ? 'งานใหม่ให้ทุกคน — ใครกดรับก่อนได้งาน · จาก ' : 'งานแพ็กใหม่จาก ') + ev.actor;
    if (ev.action === 'มอบหมายใหม่') return (pool ? 'มีงานให้ทุกคนกดรับ · จาก ' : 'ได้รับมอบหมายงานจาก ') + ev.actor;
    if (ev.action === 'อนุมัติข้อยกเว้นรูปหลักฐาน') return ev.actor + ' อนุมัติข้อยกเว้นรูปแล้ว';
    if (ev.action === 'ข้อความถึงพนักงานแพ็ก') return 'ข้อความจาก ' + ev.actor + ' — ' + ev.detail;
    if (ev.action === 'เอกสารบัญชี') return ev.actor + ': ไม่ต้องแนบบิลไปกับสินค้า (ส่งบิลแยก)' + (ev.detail ? ' — ' + ev.detail : '');
    if (isAcct() && ev.to === ST().PACKED) return 'แพ็กเสร็จแล้ว 1 งาน (' + ev.actor + ') — แนบบิล / อินวอยซ์ได้';
    return ev.actor + ' · ' + ev.to + (ev.detail ? ' — ' + ev.detail : '');
  }
  function poll() {
    if (document.hidden || !D.token || !D.cfg || D.polling) return;
    D.polling = true;
    var first0 = !D.pollRow;
    // มีการเปลี่ยนแปลง → เซิร์ฟเวอร์ส่งรายการล่าสุดมาในคำขอเดียวกัน (ไม่ต้องโหลดซ้ำ)
    var sent = isOffice() ? boardFilters() : null;
    D.call('pollEvents', { sinceRow: D.pollRow, withData: !first0, filters: sent }).then(function (r) {
      var first = !D.pollRow;
      D.pollRow = r.lastRow;
      if (first || !r.changed) return;
      D.dcache = {}; saveDet();
      r.events.forEach(function (ev) { App.ui.toast(eventText(ev), ev.to === ST().PROBLEM ? 'err' : 'info', 8000); });
      if (r.events.length) chime();
      if (r.mine) {
        D.mine = r.mine; D.mineAt = Date.now();
        if (r.board) setBoard(r.board, sent);
        if (r.employees && D.cfg) D.cfg.employees = r.employees;
        updateBadges(); saveSnap(); D.emit('data'); D.emit('mine'); D.emit('board');
        prefetchWorking();
      } else D.refreshAll().catch(noop);
      D.emit('changed', r.events);
    }).catch(noop).then(function () { D.polling = false; });
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden && D.token && D.cfg) poll(); });

  /* ---------------- formatting ---------------- */
  var TH_M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  function fmtDT(s, withTime) {
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(s || '');
    if (!m) return s || '';
    var out = (+m[3]) + ' ' + TH_M[+m[2] - 1];
    if (+m[1] !== new Date().getFullYear()) out += ' ' + String(+m[1] + 543).slice(-2);
    if (withTime !== false && m[4]) out += ' · ' + m[4] + ':' + m[5];
    return out;
  }
  function toDate(s) { return new Date(String(s).replace(' ', 'T') + '+07:00'); }
  function timeAgo(s) {
    if (!s) return '';
    var t = toDate(s).getTime(); if (isNaN(t)) return s;
    var min = Math.round((Date.now() - t) / 60000);
    if (min < 1) return 'เมื่อสักครู่';
    if (min < 60) return min + ' นาทีที่แล้ว';
    if (min < 1440) return Math.floor(min / 60) + ' ชม.ที่แล้ว';
    if (min < 10080) return Math.floor(min / 1440) + ' วันที่แล้ว';
    return fmtDT(s);
  }
  var AV = ['#172B4D', '#2E5AAC', '#8A5A2B', '#6B4F8A', '#0B6B5D', '#8C3B4A', '#4D6B2F', '#55607A'];
  function avatar(name, sm, id) {
    var s = String(name || '?'), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    var init = (s.replace(/^[\sเแโใไ]+/, '').charAt(0) || '?').toUpperCase();
    var img = id && D.av.map[id];
    return '<span class="dp-av' + (sm ? ' sm' : '') + (img ? ' img' : '') + '" style="--avc:' + AV[h % AV.length] + '"' + (id ? ' data-uid="' + esc(id) + '" data-init="' + esc(init) + '"' : '') + '>' +
      (img ? '<img src="' + img + '" alt="">' : esc(init)) + '</span>';
  }
  /* ---------- รูปโปรไฟล์: โหลดเมื่อรุ่นเปลี่ยน (เก็บในเครื่อง) · แต่ละคนเปลี่ยนได้เฉพาะรูปของตัวเอง ---------- */
  D.av = U.storage.get('dpAv', null) || { rev: '', map: {} };
  function paintAvatars() {
    document.querySelectorAll('.dp-av[data-uid]').forEach(function (el) {
      var img = D.av.map[el.getAttribute('data-uid')];
      el.classList.toggle('img', !!img);
      el.innerHTML = img ? '<img src="' + img + '" alt="">' : esc(el.getAttribute('data-init') || '?');
    });
  }
  function loadAvatars(rev) {
    if (!D.user || !rev || rev === D.av.rev || D.avLoading) return;
    D.avLoading = true;
    D.call('avatars', {}).then(function (r) {
      D.av = { rev: r.rev, map: r.map || {} }; U.storage.set('dpAv', D.av); paintAvatars();
    }).catch(noop).then(function () { D.avLoading = false; });
  }
  /** ตัดรูปเป็นสี่เหลี่ยมจัตุรัสตรงกลาง ย่อ 224px JPEG (ลดคุณภาพจนไม่เกินขนาดที่เซิร์ฟเวอร์รับ) */
  function squareAvatar(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight, side = Math.min(w, h), N = 224;
        var c = document.createElement('canvas'); c.width = c.height = N;
        var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, N, N); g.imageSmoothingQuality = 'high';
        g.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, N, N);
        URL.revokeObjectURL(url);
        var q = 0.85, out = c.toDataURL('image/jpeg', q);
        while (out.length > 46000 && q > 0.4) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
        resolve(out);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('เปิดไฟล์รูปนี้ไม่ได้ (รองรับ JPG / PNG / WebP)')); };
      img.src = url;
    });
  }
  function setMyAvatar(dataUrl) {
    return D.call('setAvatar', { image: dataUrl || '' }).then(function (r) {
      if (r.image) D.av.map[r.id] = r.image; else delete D.av.map[r.id];
      D.av.rev = r.rev; U.storage.set('dpAv', D.av); paintAvatars();
      App.ui.toast(r.image ? 'เปลี่ยนรูปโปรไฟล์แล้ว' : 'ลบรูปโปรไฟล์แล้ว', 'ok');
    });
  }
  function changeAvatar() {
    pick(function (files) {
      squareAvatar(files[0]).then(function (img) {
        return App.ui.confirm({ title: 'ใช้รูปนี้เป็นรูปโปรไฟล์?', okText: I('check') + ' ใช้รูปนี้',
          body: '<div class="dp-av-prev"><img src="' + img + '" alt=""></div><div class="muted small" style="text-align:center">ทุกคนในทีมจะเห็นรูปนี้ที่ชื่อของคุณ</div>' })
          .then(function (ok) { if (ok) return setMyAvatar(img); });
      }).catch(function (e) { App.ui.toast(e.message, 'err', 5000); });
    }, { image: true });
  }
  function poolAv(sm) { return '<span class="dp-av pool' + (sm ? ' sm' : '') + '">' + I('users') + '</span>'; }
  /** ผู้ร่วมทำงาน: รูปย่อซ้อนกัน + ชื่อ (ยังไม่มีคนเริ่ม = ไอคอนทีม) */
  function helpersHtml(t, short) {
    var hs = t.helpers || [];
    if (!hs.length) return '<span class="dp-who">' + poolAv(true) + '<span>' + (t.status === ST().WAITING ? 'รอเริ่ม · ทุกคนช่วยกันรับผิดชอบ' : 'ทุกคนช่วยกันรับผิดชอบ') + '</span></span>';
    var names = hs.map(function (h) { return D.user && h.id === D.user.id ? 'คุณ' : h.name; });
    return '<span class="dp-who" title="ผู้ร่วมทำงาน: ' + esc(names.join(', ')) + '"><span class="dp-avs">' + hs.slice(0, 4).map(function (h) { return avatar(h.name, true, h.id); }).join('') + '</span>' +
      '<span class="dp-who-t">' + esc(short && names.length > 2 ? names.slice(0, 2).join(', ') + ' +' + (names.length - 2) : names.join(', ')) + '</span></span>';
  }
  function custHtml(t) {
    var sp = t.salesPerson ? '<span class="dp-sp" title="พนักงานขาย">' + I('tag') + esc(t.salesPerson) + '</span>' : '';
    if (!t.customerName) return sp ? '<div class="dp-cust">' + sp + '</div>' : '';
    return '<div class="dp-cust">' + I('user') + '<b>' + esc(t.customerName) + '</b>' + (t.customerCode ? '<span class="mono muted">' + esc(t.customerCode) + '</span>' : '') + sp + '</div>' +
      (t.customerAddress ? '<div class="dp-addr" title="ที่อยู่จัดส่ง">' + I('truck') + '<span>' + esc(t.customerAddress) + '</span></div>' : '');
  }
  /** รายชื่อพนักงานขาย — จากเซิร์ฟเวอร์งานแพ็ก (สำรอง: รายชื่อของระบบคลัง) */
  function salesList() { return (D.cfg && D.cfg.salesPeople && D.cfg.salesPeople.length) ? D.cfg.salesPeople : App.ui.salesPeople(); }
  function stCls(s) {
    var st = ST();
    if (s === st.WAITING) return 'wait';
    if (s === st.PACKED) return 'done';
    if (s === st.PROBLEM) return 'prob';
    if (s === st.CANCELLED || s === st.PAUSED) return 'idle';
    return 'work';
  }
  function pill(s) { return '<span class="dp-pill ' + stCls(s) + '">' + esc(s) + '</span>'; }
  function coTag(c) { return c ? U.coBadge(c) : ''; }
  function tags(t, withShip) {
    var h = pill(t.status);
    if (t.priority === 'ด่วนมาก') h += '<span class="dp-tag p2">' + I('flag') + 'ด่วนมาก</span>';
    else if (t.priority === 'ด่วน') h += '<span class="dp-tag p1">' + I('flag') + 'ด่วน</span>';
    if (t.dueDate) h += '<span class="dp-tag' + (t.overdue ? ' late' : '') + '">' + I('calendar') + (t.overdue ? 'เกินกำหนด ' : 'กำหนด ') + esc(fmtDT(t.dueDate, false)) + '</span>';
    if (withShip && t.status === ST().PACKED) h += '<span class="dp-tag' + (t.shipping === D.cfg.ship.YES ? ' ship' : '') + '">' + I('truck') + esc(t.shipping) + '</span>';
    return h;
  }
  function isShipped(t) { return t.status === ST().PACKED && t.shipping === D.cfg.ship.YES; }
  /** ขั้นตอนที่ผ่านแล้ว (1–6 = รับงาน…แพ็กเสร็จ · 7 = จัดส่งแล้ว) */
  function stepCount(t) { var i = D.cfg.workflow.indexOf(t.status); return i < 0 ? 0 : i + 1 + (isShipped(t) ? 1 : 0); }
  function stepsBar(t) {
    var st = ST();
    if (t.status === st.CANCELLED || t.status === st.PROBLEM || t.status === st.PAUSED || t.status === st.WAITING) return '';
    var n = stepCount(t), out = '';
    for (var i = 0; i < 7; i++) out += '<i class="' + (i < n ? 'on' : '') + '"></i>';
    return '<div class="dp-steps s7' + (t.status === st.PACKED ? ' done' : '') + '">' + out + '</div>';
  }
  function attachBadge(t) { return t.attachCount ? '<span class="dp-cnt" title="ไฟล์แนบจากผู้สั่งงาน">' + I('clip') + '<b class="num">' + t.attachCount + '</b></span>' : ''; }
  function docBadge(t) { return t.docCount ? '<span class="dp-cnt doc" title="เอกสารบัญชี (บิล / อินวอยซ์)">' + I('file') + '<b class="num">' + t.docCount + '</b></span>' : ''; }
  /** ข้อความล่าสุดจากพนักงานบัญชี / ผู้ดูแล ถึงพนักงานแพ็ก */
  function msgHtml(t, full) {
    if (!t.msg) return '';
    return '<div class="dp-msg' + (full ? ' full' : '') + '">' + I('note') + '<span><b>' + esc(t.msg.by) + '</b> <small>' + esc(fmtDT(t.msg.at)) + '</small><br>' + esc(t.msg.text) + '</span></div>';
  }
  /** บัญชีเลือก "ไม่แนบเอกสารไปกับสินค้า" (ส่งบิลแยก) — ให้พนักงานแพ็กเห็นก่อนส่งของ */
  function noDoc(t) { return t.docMode === 'NONE'; }
  function noDocHtml(t, full) {
    if (!noDoc(t)) return '';
    return '<div class="dp-nodoc">' + I('file') + '<span><b>ไม่ต้องแนบบิลไปกับสินค้า</b> · บัญชีส่งบิลแยก' +
      (full ? '<br><small>' + esc(t.docModeBy) + ' · ' + esc(fmtDT(t.docModeAt)) + '</small>' : '') + '</span></div>';
  }
  /** เอกสารบัญชีแก้ได้เฉพาะงานที่แพ็กเสร็จและยังไม่จัดส่ง */
  function docOpen(t) { return t.status === ST().PACKED && !isShipped(t); }
  /** บัญชีทำรายการกับงานนี้แล้วหรือยัง (แนบเอกสาร / เลือกไม่แนบบิล / ส่งข้อความ) */
  function acctDone(t) { return !!(t.docCount || noDoc(t) || t.msg); }
  /** ปุ่ม/สถานะบัญชีบนการ์ด: ยังไม่ทำ = ปุ่มสีน้ำเงินเด่น · ทำแล้ว = แถบเขียวมีเครื่องหมายถูก (จัดส่งแล้ว = แสดงสถานะอย่างเดียว) */
  function acctBtnHtml(t) {
    var open = docOpen(t), done = acctDone(t);
    if (!done) return open ? '<button class="btn primary block dp-accept dp-acct-todo" data-open="' + esc(t.id) + '">' + I('upload') + ' แนบบิล / อินวอยซ์ · ส่งข้อความ</button>' : '';
    var what = [t.docCount ? 'แนบเอกสารแล้ว ' + t.docCount + ' ไฟล์' : '', noDoc(t) ? 'ไม่แนบบิล (ส่งแยก)' : '', t.msg ? 'ส่งข้อความแล้ว' : ''].filter(Boolean).join(' · ');
    var body = '<span class="dp-acct-ic">' + I('check') + '</span><span class="dp-acct-t"><b>' + esc(what) + '</b><small>' + (open ? 'แตะเพื่อเปิดดู / แก้ไข' : 'จัดส่งแล้ว · ล็อกเอกสาร') + '</small></span>';
    return open ? '<button class="dp-acct-done" type="button" data-open="' + esc(t.id) + '">' + body + I('chevronRight') + '</button>' : '<div class="dp-acct-done ro">' + body + '</div>';
  }
  function photoBadge(t) {
    var req = D.cfg.required.length;
    if (!req || t.status === ST().WAITING || t.status === ST().CANCELLED) return '';
    var miss = (t.missing || []).length, ok = !miss || t.exceptionAt;
    return '<span class="dp-cnt ' + (ok ? 'ok' : 'miss') + '" title="รูปหลักฐานหมวดที่จำเป็น">' + I('camera') + '<b class="num">' + (req - miss) + '/' + req + '</b></span>';
  }
  function byUrgency(a, b) {
    return (PRIO_RANK[b.priority] - PRIO_RANK[a.priority]) || ((b.overdue ? 1 : 0) - (a.overdue ? 1 : 0)) ||
      ((a.dueDate || '9999') < (b.dueDate || '9999') ? -1 : (a.dueDate || '9999') > (b.dueDate || '9999') ? 1 : 0) ||
      (a.createdAt < b.createdAt ? -1 : 1);
  }
  function fmtSize(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  function fileKind(name, mime) {
    var ext = String(name || '').split('.').pop().toLowerCase();
    if (/pdf/.test(mime) || ext === 'pdf') return ['PDF', '#C0392B'];
    if (/sheet|excel|csv/.test(mime) || ['xls', 'xlsx', 'csv'].indexOf(ext) >= 0) return ['XLS', '#1D7044'];
    if (/word|document/.test(mime) || ['doc', 'docx'].indexOf(ext) >= 0) return ['DOC', '#2B5797'];
    if (/^image\//.test(mime)) return ['IMG', '#8A5A2B'];
    if (/zip|compressed/.test(mime) || ['zip', 'rar', '7z'].indexOf(ext) >= 0) return ['ZIP', '#6B4F8A'];
    return [(ext || 'FILE').slice(0, 4).toUpperCase(), '#55607A'];
  }
  function fileBadge(name, mime) { var k = fileKind(name, mime); return '<span class="dp-fb" style="--fc:' + k[1] + '">' + esc(k[0]) + '</span>'; }

  /* ---------------- small dialogs ---------------- */
  function askText(title, label, opt) {
    opt = opt || {};
    return new Promise(function (resolve) {
      var val = null;
      App.ui.modal({
        title: title, subtitle: opt.sub || '', sticky: true,
        body: (opt.html || '') + '<div class="field"><label for="dpAsk">' + esc(label) + (opt.required ? '' : ' <span class="muted">(ไม่บังคับ)</span>') + '</label>' +
          '<textarea class="input dp-ask" id="dpAsk" rows="4" placeholder="' + esc(opt.placeholder || '') + '">' + esc(opt.value || '') + '</textarea></div><div class="dp-err" id="dpAskErr"></div>',
        foot: '<button class="btn" data-close>ยกเลิก</button><button class="btn ' + (opt.cls || 'primary') + '" data-ok>' + esc(opt.okText || 'ตกลง') + '</button>',
        onOpen: function (m) {
          var ta = m.el.querySelector('#dpAsk');
          setTimeout(function () { ta.focus(); }, 60);
          m.el.querySelector('[data-ok]').onclick = function () {
            var v = ta.value.trim();
            if (opt.required && !v) { m.el.querySelector('#dpAskErr').textContent = 'กรุณากรอก' + label; ta.focus(); return; }
            val = v; m.close(true);
          };
        },
        onClose: function () { resolve(val); }
      });
    });
  }
  function menu(title, items) {
    return new Promise(function (resolve) {
      var val = null;
      App.ui.modal({
        title: title, cls: 'dp-menu-modal',
        body: '<div class="dp-menu">' + items.map(function (it, i) {
          return '<button class="' + (it.danger ? 'danger' : '') + '" data-i="' + i + '">' + I(it.icon || 'chevronRight') + '<span>' + esc(it.label) + '</span></button>';
        }).join('') + '</div>',
        onOpen: function (m) {
          m.el.querySelector('.dp-menu').onclick = function (e) { var b = e.target.closest('[data-i]'); if (b) { val = items[+b.getAttribute('data-i')].value; m.close(true); } };
        },
        onClose: function () { resolve(val); }
      });
    });
  }

  /* ---------------- files & images ---------------- */
  function pick(cb, opt) {
    var inp = document.createElement('input');
    inp.type = 'file'; inp.style.display = 'none';
    if (opt.image) inp.accept = 'image/*';
    if (opt.camera) inp.setAttribute('capture', 'environment'); else inp.multiple = true;
    document.body.appendChild(inp);
    inp.onchange = function () { var f = Array.prototype.slice.call(inp.files || []); inp.remove(); if (f.length) cb(f); };
    inp.click();
  }
  function resizeImage(file, maxSide, quality) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var s = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
        var g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', quality));
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('เปิดไฟล์ "' + file.name + '" ไม่ได้ (รองรับ JPG / PNG / WebP)')); };
      img.src = url;
    });
  }
  function readDataUrl(file) {
    return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(r.result); }; r.onerror = function () { rej(new Error('อ่านไฟล์ "' + file.name + '" ไม่ได้')); }; r.readAsDataURL(file); });
  }
  /** รูปภาพ: ย่อเหลือ 1600px (+ รูปย่อ 360px) · ไฟล์อื่น: ส่งตามจริง ไม่เกิน 10 MB */
  function prepFile(file) {
    var isImg = /^image\/(jpeg|png|webp|heic|heif|bmp|gif)/i.test(file.type) || /\.(jpe?g|png|webp|heic|heif|bmp|gif)$/i.test(file.name || '');
    var asFile = function () {
      if (file.size > MAX_FILE) throw new Error('ไฟล์ "' + file.name + '" ใหญ่เกิน 10 MB');
      return readDataUrl(file).then(function (data) {
        return { rid: U.uuid(), name: file.name || 'ไฟล์แนบ', mime: file.type || 'application/octet-stream', size: file.size, data: data, thumb: '', isImage: false };
      });
    };
    if (!isImg) return Promise.resolve().then(asFile);
    return Promise.all([resizeImage(file, 1600, 0.85), resizeImage(file, 360, 0.72)]).then(function (r) {
      var name = (file.name || 'รูปภาพ').replace(/\.[^.]+$/, '') + '.jpg';
      return { rid: U.uuid(), name: name, mime: 'image/jpeg', size: Math.round(r[0].length * 0.75), data: r[0], thumb: r[1], isImage: true };
    }, asFile);
  }
  /** อัปโหลดไฟล์แนบของงาน (พร้อมกัน 2 ไฟล์) */
  function uploadFiles(taskId, files, onProgress, extra) {
    var queue = files.slice(), done = 0, fail = 0;
    function worker() {
      if (!queue.length) return Promise.resolve();
      var f = queue.shift();
      return D.call('uploadAttachment', Object.assign({ taskId: taskId, name: f.name, data: f.data, thumb: f.thumb || '', requestId: f.rid }, extra || {}), { timeout: 120000 })
        .then(function () { done++; }, function (e) { fail++; App.ui.toast('แนบ "' + f.name + '" ไม่สำเร็จ: ' + e.message, 'err', 7000); })
        .then(function () { if (onProgress) onProgress(done + fail, files.length); return worker(); });
    }
    return Promise.all([worker(), worker()]).then(function () { return { done: done, fail: fail }; });
  }

  /* ---------------- page frame ---------------- */
  function meChip() {
    if (!D.user) return '';
    return '<button class="dp-me" data-dp-me title="บัญชีของคุณ — เปลี่ยนรูปโปรไฟล์ / ออกจากระบบ">' + avatar(D.user.name, true, D.user.id) +
      '<span class="dp-me-t"><b>' + esc(D.user.name) + '</b><small>' + esc(D.user.roleLabel) + '</small></span></button>';
  }
  function head(title, sub, actions) {
    return '<div class="page-head dp-head"><div><h1>' + esc(title) + '</h1><div class="muted small" data-dp-sub>' + (sub || '') + '</div></div>' +
      '<div class="actions">' + (actions || '') + (D.user ? pushBtn() : '') + meChip() + '</div></div>' + pushBar();
  }
  function bindHead(view) {
    bindPush(view);
    var me = U.$('[data-dp-me]', view);
    if (me) me.onclick = function () {
      var has = !!D.av.map[D.user.id];
      menu(D.user.name + ' · ' + D.user.roleLabel, [
        { label: has ? 'เปลี่ยนรูปโปรไฟล์' : 'ตั้งรูปโปรไฟล์', icon: 'camera', value: 'photo' },
        has ? { label: 'ลบรูปโปรไฟล์', icon: 'trash', value: 'unphoto' } : null,
        { label: 'ออกจากระบบ', icon: 'logout', value: 'logout', danger: true }
      ].filter(Boolean)).then(function (v) {
        if (v === 'photo') changeAvatar();
        else if (v === 'unphoto') App.ui.confirm({ title: 'ลบรูปโปรไฟล์?', body: '<div class="muted">กลับไปแสดงตัวอักษรย่อของชื่อแทน</div>', okText: 'ลบรูป', okClass: 'danger' })
          .then(function (y) { if (y) setMyAvatar('').catch(function (e) { App.ui.toast(e.message, 'err'); }); });
        else if (v === 'logout') askLogout();
      });
    };
    function askLogout() {
      App.ui.confirm({ title: 'ออกจากระบบกระจายงาน?', body: '<div class="muted">' + esc(D.user.name) + ' · ' + esc(D.user.roleLabel) + '<br>ต้องกรอก PIN ใหม่เมื่อเข้าใช้งานครั้งถัดไป</div>', okText: 'ออกจากระบบ', okClass: 'danger' })
        .then(function (y) { if (y) { D.logout(); App.ui.toast('ออกจากระบบกระจายงานแล้ว', 'info'); } });
    }
  }

  function renderLogin(view, title) {
    view.innerHTML = head(title, 'ระบบกระจายงานแพ็กสินค้า') +
      '<div class="card dp-login"><div class="dp-login-h"><span class="dp-login-ic">' + I('clipboard') + '</span><div><b>เข้าสู่ระบบกระจายงาน</b>' +
      '<div class="muted small">ส่งงาน · รับงาน · ติดตามสถานะและรูปหลักฐาน</div></div></div>' +
      '<div class="field"><label for="dpUser">ชื่อพนักงาน</label><select class="select input" id="dpUser"><option value="">กำลังโหลดรายชื่อ…</option></select></div>' +
      '<div class="field"><label for="dpPin">PIN</label><input class="input" id="dpPin" type="password" inputmode="numeric" autocomplete="current-password" maxlength="12" placeholder="PIN ของคุณ"></div>' +
      '<div class="dp-err" id="dpErr"></div>' +
      '<button class="btn primary lg block" id="dpGo">' + I('unlock') + ' เข้าสู่ระบบ</button>' +
      '<div class="muted small dp-login-f">' + I('shield') + '<span>PIN ตรวจสอบที่เซิร์ฟเวอร์ · กรอกผิด 5 ครั้งระบบพัก 15 นาที · แต่ละคนใช้ PIN ของตัวเอง · เข้าสู่ระบบครั้งเดียว ค้างไว้บนเครื่องนี้จนกว่าจะกดออกจากระบบ</span></div></div>';
    var sel = U.$('#dpUser', view), pin = U.$('#dpPin', view), err = U.$('#dpErr', view), go = U.$('#dpGo', view);
    // รายชื่อจากเครื่องแสดงทันที แล้วโหลดรายชื่อล่าสุดตามหลัง (คงชื่อที่เลือกไว้)
    function fillList(list) {
      var last = sel.value || U.storage.get('dpLast', '');
      sel.innerHTML = '<option value="">เลือกชื่อของคุณ</option>' + list.map(function (e) {
        return '<option value="' + esc(e.id) + '"' + (e.id === last ? ' selected' : '') + '>' + esc(e.name) + ' — ' + esc(e.roleLabel) + '</option>';
      }).join('');
    }
    var cachedList = U.storage.get('dpEmps', null);
    var hadList = !!(cachedList && cachedList.url === snapUrl() && cachedList.list && cachedList.list.length);
    if (hadList) { fillList(cachedList.list); if (window.matchMedia('(pointer:fine)').matches) (sel.value ? pin : sel).focus(); }
    D.call('loginList', {}).then(function (list) {
      if (!App.api.isLocal()) U.storage.set('dpEmps', { url: snapUrl(), list: list });
      if (!document.body.contains(sel)) return;
      fillList(list);
      if (!hadList && window.matchMedia('(pointer:fine)').matches) (sel.value ? pin : sel).focus();
    }).catch(function (e) { if (hadList) return; err.textContent = e.message; sel.innerHTML = '<option value="">โหลดรายชื่อไม่สำเร็จ</option>'; });
    var busy = false;
    function submit() {
      if (busy) return;
      var id = sel.value, p = pin.value.trim();
      if (!id || !p) { err.textContent = 'กรุณาเลือกชื่อและกรอก PIN'; return; }
      busy = true; err.textContent = ''; App.ui.btnBusy(go, true, 'กำลังตรวจสอบ…');
      D.login(id, p).catch(function (e) {
        busy = false; App.ui.btnBusy(go, false);
        pin.value = ''; err.textContent = e.message; U.vibrate([60, 40, 60]); pin.focus();
      });
    }
    go.onclick = submit;
    pin.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
  }

  /** โครงหน้า: ตรวจการเข้าสู่ระบบ → โหลดข้อมูล → แสดงหน้า */
  function page(title, mgrOnly, body) {
    return {
      title: title,
      render: function (view, params) {
        var offs = [D.on('auth', function () { App.refreshView(); })];
        var cleanup = function () { offs.forEach(function (f) { try { f(); } catch (e) {} }); };
        if (!D.token) { renderLogin(view, title); return cleanup; }
        if (!D.cfg) restoreSnap();
        if (!D.cfg) {
          view.innerHTML = head(title, 'กำลังโหลด…') + App.ui.loading(6);
          D.boot().then(function () { App.refreshView(); }, function (e) {
            if (!D.token) return;
            view.innerHTML = head(title, '') + App.ui.errorBox(e, 'dpRetry');
            var r = U.$('#dpRetry', view); if (r) r.onclick = function () { App.refreshView(); };
          });
          return cleanup;
        }
        if (!D.timer) D.boot().catch(noop);   // ข้อมูลจากเครื่อง → โหลดล่าสุดเบื้องหลัง
        // mgrOnly: true = ผู้สั่งงาน (ผู้ดูแล/พนักงานสต๊อกสินค้า) · 'office' = + ควบคุมคุณภาพ
        if (mgrOnly && !(mgrOnly === 'office' ? isOffice() : isMgr())) {
          view.innerHTML = head(title, '') + '<div class="card">' + App.ui.empty(mgrOnly === 'office' ? 'เฉพาะผู้ดูแล พนักงานสต๊อกสินค้า และควบคุมคุณภาพ' : 'เฉพาะผู้ดูแลและพนักงานสต๊อกสินค้า',
            'บัญชี ' + esc(D.user.name) + ' เป็น' + esc(D.user.roleLabel || 'พนักงานแพ็ก') + ' — ดูงานทั้งหมดที่หน้า <a href="#/dispatch-tasks" class="link">รายการงานแพ็ก</a>', 'lock') + '</div>';
          bindHead(view);
          return cleanup;
        }
        var c = body(view, params || {}, offs);
        bindHead(view);
        if (params && params.task) D.open(params.task);
        return function () { if (c) c(); cleanup(); };
      }
    };
  }

  /* =====================================================================
     ส่งงาน (ผู้ดูแล / พนักงานสต๊อกสินค้า)
     ===================================================================== */
  function sendPage(view, params, offs) {
    var st = D.send || (D.send = { company: '', priority: 'ปกติ', files: [], req: null, cust: '' });
    if (BS.company !== 'ALL') st.company = BS.company;
    if (!st.company) st.company = U.storage.get('dpLastCo', '');
    view.innerHTML = head('สั่งงานแพ็ก', 'เลือกบริษัทและลูกค้า วางข้อความออเดอร์จาก LINE แล้วกดส่ง — ทุกคนช่วยกันรับผิดชอบ ไม่ต้องเลือกผู้รับ') +
      '<div class="dp-send">' +
      '<div class="dp-col">' +
      '<section class="card card-pad"><div class="dp-step"><span>1</span><b>ออเดอร์ของบริษัท</b><small class="req">จำเป็น</small></div><div class="dp-cos" id="dpCos"></div></section>' +
      '<section class="card card-pad"><div class="dp-step"><span>2</span><b>ลูกค้า</b><small class="req">จำเป็น</small></div>' +
      '<div class="prod-pick"><input class="input" id="dpCust" maxlength="200" autocomplete="off" placeholder="พิมพ์รหัส ชื่อ หรือเลขผู้เสียภาษีของลูกค้าเพื่อค้นหา">' +
      '<div class="dropdown hidden" id="dpCustDrop"></div></div><div class="muted small dp-cust-hint" id="dpCustHint"></div>' +
      '<div class="field dp-addr-f"><label for="dpAddr">ที่อยู่จัดส่ง <span class="muted">(ไม่บังคับ · เลือกลูกค้าแล้วเติมให้อัตโนมัติ แก้ไขได้)</span></label>' +
      '<textarea class="input" id="dpAddr" rows="3" maxlength="500" placeholder="ชื่อผู้รับ · บ้านเลขที่ ถนน ตำบล อำเภอ จังหวัด รหัสไปรษณีย์ · เบอร์โทร"></textarea></div>' +
      '<div class="field dp-sales"><label for="dpSales">พนักงานขาย <span class="muted">(ไม่บังคับ)</span></label><select class="select input" id="dpSales">' + App.ui.salesOptions(st.sales || '', '— ไม่ระบุ —', salesList()) + '</select></div></section>' +
      '<section class="card dp-paper"><div class="dp-paper-h"><div class="dp-step"><span>3</span><b>ข้อความออเดอร์จาก LINE</b></div>' +
      '<div class="dp-tools"><button class="btn sm ghost" id="dpPaste" type="button">' + I('clipboard') + ' วาง</button><button class="btn sm ghost" id="dpClear" type="button">' + I('x') + ' ล้าง</button></div></div>' +
      '<textarea id="dpText" class="dp-ta" spellcheck="false" placeholder="วางข้อความออเดอร์ที่นี่ — ชื่อสินค้า จำนวน ที่อยู่ และรายละเอียดอื่น ๆ&#10;ระบบเก็บข้อความตามต้นฉบับทุกตัวอักษร"></textarea>' +
      '<div class="dp-paper-f"><span id="dpCount" class="num"></span><span class="hide-s"><kbd>Ctrl</kbd> + <kbd>Enter</kbd> ส่งงาน</span></div></section>' +
      '<section class="card card-pad"><div class="dp-step"><span>4</span><b>ไฟล์แนบให้ผู้แพ็ก</b><small>ไม่บังคับ</small></div>' +
      '<div class="dp-drop" id="dpDrop"><span class="dp-drop-ic">' + I('clip') + '</span><div class="dp-drop-t"><b>แนบรูปหรือไฟล์</b><small>รูปสินค้า ใบสั่งซื้อ PDF Excel ฯลฯ ไฟล์ละไม่เกิน 10 MB<span class="hide-s"> · ลากไฟล์มาวาง หรือกด Ctrl+V วางรูปที่คัดลอกมา</span></small></div>' +
      '<div class="dp-drop-b"><button class="btn sm" type="button" data-add="cam">' + I('camera') + ' ถ่ายรูป</button><button class="btn sm" type="button" data-add="any">' + I('upload') + ' เลือกไฟล์</button></div></div>' +
      '<div class="dp-files" id="dpFiles"></div></section>' +
      '</div>' +
      '<div class="dp-col">' +
      '<section class="card card-pad dp-team"><div class="dp-team-h">' + poolAv() + '<div><b>ทุกคนช่วยกันรับผิดชอบ</b><small>ไม่ต้องเลือกผู้รับงาน — พนักงานแพ็กทุกคนเห็นงานนี้ทันที ใครว่างกด "เริ่มงาน" แล้วช่วยกันทำต่อ แนบรูปหลักฐาน และบันทึกสินค้าที่ใช้ได้ทุกคน</small></div></div></section>' +
      '<section class="card card-pad dp-opts"><div class="field"><label>ความสำคัญ</label><div class="dp-seg" id="dpPrio"></div></div>' +
      '<div class="dp-2"><div class="field"><label for="dpDue">วันครบกำหนด <span class="muted">(ไม่บังคับ)</span></label><input class="input" type="date" id="dpDue"></div>' +
      '<div class="field"><label for="dpNote">หมายเหตุถึงผู้แพ็ก <span class="muted">(ไม่บังคับ)</span></label><input class="input" id="dpNote" placeholder="เช่น ห่อกันกระแทกพิเศษ"></div></div>' +
      '<button class="btn primary lg block" id="dpSend" type="button">' + I('send') + ' ส่งงาน</button></section>' +
      '</div></div>';

    var ta = U.$('#dpText', view), due = U.$('#dpDue', view), note = U.$('#dpNote', view), btn = U.$('#dpSend', view);
    ta.value = U.storage.get('dpDraft', '') || '';
    due.min = U.ymd(); due.value = st.due || ''; note.value = st.note || '';
    function dirty() { st.req = null; }
    function count() { var n = ta.value.length; U.$('#dpCount', view).textContent = n ? U.int(n) + ' ตัวอักษร' : 'ยังไม่มีข้อความ'; }
    function drawCos() {
      var open = {};
      D.mine.forEach(function (t) { if (t.status !== ST().PACKED) open[t.company] = (open[t.company] || 0) + 1; });
      U.$('#dpCos', view).innerHTML = D.cfg.companies.map(function (c) {
        return '<button type="button" class="dp-co' + (st.company === c ? ' on' : '') + '" data-c="' + c + '" style="--coc:' + U.coColor(c) + '">' + U.coLogo(c, 30) +
          '<span><b>' + c + '</b><small>ค้าง ' + (open[c] || 0) + ' งาน</small></span><span class="dp-ck">' + I('check') + '</span></button>';
      }).join('');
    }
    /* ลูกค้า: ค้นจากชีตรายละเอียดลูกค้า + รายละเอียดผู้จำหน่าย (ลูกค้าขึ้นก่อน) · พิมพ์ชื่อใหม่ได้ */
    var custIn = U.$('#dpCust', view);
    custIn.value = st.cust || '';
    function custHint() {
      var h = U.$('#dpCustHint', view); if (!h || !custBox) return;
      var p = custBox.get();
      h.innerHTML = p.partner ? (p.partner.code ? '<span class="mono">' + esc(p.partner.code) + '</span> · ' : '') + (p.partner.added ? '<span class="pill neutral nodot" style="font-size:11px">กรอกใหม่</span> ' : '') + esc(partnerAddr(p.partner).replace(/\n/g, ' · ') || 'ไม่มีที่อยู่ในฐานข้อมูล')
        : p.name ? (custBox.ready ? '<span style="color:var(--warning-700)">ไม่พบในฐานข้อมูล — จะบันทึกเป็นชื่อที่พิมพ์</span>' : '')
        : (custBox.err ? '<span style="color:var(--danger)">' + esc(custBox.err) + '</span>' : 'ค้นหาจากชีต รายละเอียดลูกค้า + รายละเอียดผู้จำหน่าย · พิมพ์ชื่อใหม่ได้');
    }
    var custBox = App.ui.partnerSearch(custIn, U.$('#dpCustDrop', view), {
      kind: function () { return 'CUSTOMER'; },
      load: D.partners,
      onChange: function () { st.cust = custIn.value; custIn.classList.remove('invalid'); dirty(); custHint(); autoAddr(); },
      onError: function (e) { custBox.err = 'โหลดรายชื่อลูกค้าไม่ได้: ' + e.message; custHint(); }
    });
    custHint();
    /* ที่อยู่จัดส่ง: เลือกลูกค้าจากฐานข้อมูล → เติมที่อยู่ + เบอร์โทรให้ (ถ้าช่องว่าง หรือยังเป็นค่าที่เติมให้ครั้งก่อน) · แก้เองได้ */
    var addrEl = U.$('#dpAddr', view);
    addrEl.value = st.addr || '';
    /** ที่อยู่ + เบอร์โทร (ไม่ซ้ำ ถ้าที่อยู่ที่กรอกใหม่มีเบอร์อยู่แล้ว) — รายชื่อเดิมมีที่อยู่ใหม่ที่กรอกไว้ → ใช้ที่อยู่ล่าสุด */
    function partnerAddr(x) {
      var addr = x.addedAddress || x.address || '', digits = String(x.phone || '').replace(/\D/g, '');
      if (x.addedAddress || (digits && addr.replace(/\D/g, '').indexOf(digits) >= 0)) return addr;
      return [addr, x.phone ? 'โทร ' + x.phone : ''].filter(Boolean).join('\n');
    }
    function autoAddr() {
      var p = custBox.get(), cur = addrEl.value.trim();
      if (cur && cur !== (st.addrAuto || '')) return;   // ผู้ใช้พิมพ์เองแล้ว — ไม่ทับ
      var a = p.partner ? partnerAddr(p.partner) : '';
      addrEl.value = a; st.addr = a; st.addrAuto = a;
    }
    addrEl.addEventListener('input', function () { st.addr = addrEl.value; dirty(); });
    function drawPrio() {
      U.$('#dpPrio', view).innerHTML = D.cfg.priorities.map(function (p) {
        return '<button type="button" class="' + (st.priority === p ? 'on' : '') + (p === 'ปกติ' ? '' : ' p') + '" data-v="' + esc(p) + '">' + (p === 'ปกติ' ? '' : I('flag')) + esc(p) + '</button>';
      }).join('');
    }
    function drawFiles() {
      U.$('#dpFiles', view).innerHTML = st.files.map(function (f, i) {
        return '<div class="dp-file">' + (f.isImage ? '<button type="button" class="dp-fth" data-vf="' + i + '"><img src="' + f.thumb + '" alt=""></button>' : fileBadge(f.name, f.mime)) +
          '<span class="dp-fn"><b>' + esc(f.name) + '</b><small>' + fmtSize(f.size) + '</small></span>' +
          '<button type="button" class="icon-btn" data-rm="' + i + '" aria-label="เอาไฟล์ออก">' + I('x') + '</button></div>';
      }).join('');
    }
    function addFiles(list) {
      var chain = Promise.resolve();
      list.forEach(function (f) {
        chain = chain.then(function () { return prepFile(f); }).then(function (x) { st.files.push(x); dirty(); drawFiles(); }, function (e) { App.ui.toast(e.message, 'err', 5000); });
      });
      return chain;
    }
    drawCos(); drawPrio(); drawFiles(); count();

    U.$('#dpCos', view).onclick = function (e) { var b = e.target.closest('[data-c]'); if (!b) return; st.company = b.getAttribute('data-c'); U.storage.set('dpLastCo', st.company); dirty(); drawCos(); };
    U.$('#dpPrio', view).onclick = function (e) { var b = e.target.closest('[data-v]'); if (!b) return; st.priority = b.getAttribute('data-v'); dirty(); drawPrio(); };
    ta.addEventListener('input', function () { U.storage.set('dpDraft', ta.value); dirty(); count(); });
    ta.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); send(); } });
    due.addEventListener('change', function () { st.due = due.value; dirty(); });
    var salesEl = U.$('#dpSales', view);
    salesEl.addEventListener('change', function () { st.sales = salesEl.value; dirty(); });
    note.addEventListener('input', function () { st.note = note.value; dirty(); });
    U.$('#dpClear', view).onclick = function () { ta.value = ''; U.storage.del('dpDraft'); dirty(); count(); ta.focus(); };
    U.$('#dpPaste', view).onclick = function () {
      if (!navigator.clipboard || !navigator.clipboard.readText) { App.ui.toast('เบราว์เซอร์ไม่อนุญาตให้อ่านคลิปบอร์ด — กดค้างในช่องข้อความแล้วเลือก "วาง"', 'info', 5000); ta.focus(); return; }
      navigator.clipboard.readText().then(function (t) {
        if (!t) throw new Error('empty');
        ta.value = ta.value ? ta.value.replace(/\s*$/, '') + '\n' + t : t;
        U.storage.set('dpDraft', ta.value); dirty(); count();
      }).catch(function () { App.ui.toast('เบราว์เซอร์ไม่อนุญาตให้อ่านคลิปบอร์ด — กดค้างในช่องข้อความแล้วเลือก "วาง"', 'info', 5000); ta.focus(); });
    };
    var drop = U.$('#dpDrop', view);
    drop.onclick = function (e) { var b = e.target.closest('[data-add]'); if (b) pick(addFiles, { camera: b.getAttribute('data-add') === 'cam', image: b.getAttribute('data-add') === 'cam' }); };
    ['dragenter', 'dragover'].forEach(function (n) { drop.addEventListener(n, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (n) { drop.addEventListener(n, function () { drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { e.preventDefault(); addFiles(Array.prototype.slice.call(e.dataTransfer.files || [])); });
    scoped(view, offs).addEventListener('paste', function (e) {
      var files = Array.prototype.slice.call((e.clipboardData && e.clipboardData.files) || []);
      if (!files.length) return;
      e.preventDefault(); addFiles(files);
    });
    U.$('#dpFiles', view).onclick = function (e) {
      var x = e.target.closest('[data-rm]');
      if (x) { st.files.splice(+x.getAttribute('data-rm'), 1); dirty(); return drawFiles(); }
      var v = e.target.closest('[data-vf]');
      if (v) { var f = st.files[+v.getAttribute('data-vf')]; if (f) viewer.single(f.data, f.name, 'ตัวอย่างไฟล์แนบ'); }
    };
    btn.onclick = send;

    var sending = false;
    function send() {
      if (sending) return;
      var text = ta.value, cust = custBox.get();
      if (D.cfg.companies.indexOf(st.company) < 0) { App.ui.toast('กรุณาเลือกบริษัทของออเดอร์นี้', 'err'); U.$('#dpCos', view).scrollIntoView({ behavior: (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'), block: 'center' }); return; }
      if (!cust.name) { App.ui.toast('กรุณาเลือกหรือพิมพ์ชื่อลูกค้า', 'err'); custIn.classList.add('invalid'); custIn.focus(); return; }
      if (!text.trim()) { App.ui.toast('กรุณาวางข้อความออเดอร์จาก LINE ก่อน', 'err'); ta.focus(); return; }
      var files = st.files.slice(), company = st.company, dueV = due.value, noteV = note.value.trim(), prio = st.priority, salesV = salesEl.value, addrV = addrEl.value.trim();
      App.ui.confirm({
        title: 'ตรวจสอบก่อนส่งงาน', okText: I('send') + ' ยืนยันส่งงาน',
        body: '<dl class="dp-sum"><dt>บริษัท</dt><dd>' + U.coBadge(company) + '</dd><dt>ลูกค้า</dt><dd>' + esc(cust.name) + (cust.code ? ' <span class="mono muted">' + esc(cust.code) + '</span>' : '') + '</dd>' +
          (addrV ? '<dt>ที่อยู่จัดส่ง</dt><dd style="white-space:pre-line">' + esc(addrV) + '</dd>' : '') +
          (salesV ? '<dt>พนักงานขาย</dt><dd>' + esc(salesV) + '</dd>' : '') +
          '<dt>ผู้รับผิดชอบ</dt><dd>ทุกคนช่วยกัน</dd><dt>ความสำคัญ</dt><dd>' + esc(prio) + '</dd>' +
          (dueV ? '<dt>ครบกำหนด</dt><dd>' + esc(fmtDT(dueV, false)) + '</dd>' : '') + (noteV ? '<dt>หมายเหตุ</dt><dd>' + esc(noteV) + '</dd>' : '') +
          (files.length ? '<dt>ไฟล์แนบ</dt><dd>' + files.length + ' ไฟล์</dd>' : '') + '</dl>' +
          (files.length ? '<div class="dp-sum-files">' + files.map(function (f) { return f.isImage ? '<img src="' + f.thumb + '" alt="">' : fileBadge(f.name, f.mime); }).join('') + '</div>' : '') +
          '<pre class="dp-pre dp-pre-sm">' + esc(text) + '</pre><div class="muted small">ต้องการแก้ไข กด "ยกเลิก" แล้วแก้ในช่องข้อความได้ทันที</div>'
      }).then(function (ok) {
        if (!ok) return;
        sending = true;
        if (!st.req) st.req = U.uuid();   // ส่งซ้ำ (เน็ตหลุด / กดซ้ำ) ด้วยรหัสเดิม → เซิร์ฟเวอร์ไม่สร้างงานซ้ำ
        App.ui.btnBusy(btn, true, 'กำลังส่งงาน…');
        D.call('createTask', { company: company, rawText: text, customerCode: cust.code, customerName: cust.name, address: addrV, salesPerson: salesV, priority: prio, dueDate: dueV, note: noteV, requestId: st.req })
          .then(function (r) {
            var after = files.length ? uploadFiles(r.taskId, files, function (n, all) { btn.innerHTML = '<span class="spinner"></span> แนบไฟล์ ' + n + '/' + all; }) : Promise.resolve(null);
            return after.then(function (res) {
              var msg = company + ' · ' + cust.name + ' — ส่งงานแล้ว ทุกคนช่วยกันรับผิดชอบ';
              if (res) msg += res.fail ? ' · แนบไฟล์ได้ ' + res.done + '/' + files.length + ' (แนบเพิ่มได้ในหน้ารายละเอียดงาน)' : ' · แนบไฟล์ ' + res.done + ' ไฟล์';
              App.ui.toast(msg, res && res.fail ? 'warn' : 'ok', 5000);
              ta.value = ''; due.value = ''; note.value = ''; custIn.value = ''; addrEl.value = ''; st.addr = st.addrAuto = '';
              st.priority = 'ปกติ'; st.files = []; st.due = st.note = st.cust = st.sales = ''; st.req = null; U.storage.del('dpDraft'); salesEl.value = '';
              custHint(); drawPrio(); drawFiles(); count(); custIn.focus();
              D.boardAt = 0; D.refreshAll().catch(noop);
            });
          })
          .catch(function (e) { App.ui.toast(e.message, 'err', 6000); })
          .then(function () { sending = false; App.ui.btnBusy(btn, false); });
      });
    }

    offs.push(D.on('data', function () { drawCos(); }));
    offs.push(BS.on('company', function (c) { if (c !== 'ALL') { st.company = c; dirty(); drawCos(); } }));
  }

  /* =====================================================================
     ภาพรวมงาน (ผู้ดูแล / พนักงานสต๊อกสินค้า / ควบคุมคุณภาพ)
     ===================================================================== */
  var KPI = [['', 'งานทั้งหมด', 'total', 'var(--secondary)', 'inbox'], ['waiting', 'รอรับงาน', 'waiting', 'var(--dp-wait)', 'clock'], ['inprogress', 'กำลังดำเนินการ', 'inprogress', 'var(--warning)', 'box'],
    ['packed', 'แพ็กเสร็จแล้ว', 'packed', 'var(--success)', 'checkCircle'], ['shipped', 'จัดส่งแล้ว', 'shipped', 'var(--primary)', 'truck'], ['problem', 'พบปัญหา', 'problem', 'var(--danger)', 'alert'], ['overdue', 'เกินกำหนด', 'overdue', 'var(--danger)', 'calendar']];
  function boardPage(view, params, offs) {
    var f = D.filters, st = ST();
    var statusOpts = [['open', 'ยังไม่เสร็จ'], ['', 'ทุกสถานะ'], ['waiting', 'รอรับงาน'], ['inprogress', 'กำลังดำเนินการ'], ['packed', 'แพ็กเสร็จแล้ว'], ['shipped', 'จัดส่งแล้ว'], ['problem', 'พบปัญหา'], ['overdue', 'เกินกำหนด']]
      .concat(D.cfg.workStatuses.filter(function (s) { return s !== st.PACKED && s !== st.PROBLEM; }).map(function (s) { return [s, '· ' + s]; }))
      .concat([['cancelled', 'ยกเลิกแล้ว']]);
    view.innerHTML = head('ภาพรวมงาน', '', '<button class="btn sm" id="dpReload" title="โหลดข้อมูลล่าสุด">' + I('refresh') + '<span class="hide-s"> รีเฟรช</span></button>') +
      '<div class="dp-kpis" id="dpKpis"></div>' +
      '<div class="card dp-filters">' +
      '<div class="dp-q">' + I('search') + '<input class="input" type="search" id="dpQ" placeholder="ค้นหาลูกค้า ข้อความ สินค้า ที่อยู่ ชื่อพนักงาน…" autocomplete="off" enterkeyhint="search"></div>' +
      '<button class="btn dp-ftog" id="dpFTog" type="button" aria-expanded="false">' + I('filter') + ' ตัวกรอง<span class="nav-badge hidden" id="dpFCount"></span></button>' +
      '<select class="select input" id="dpFEmp" aria-label="พนักงาน"></select>' +
      '<select class="select input" id="dpFSt" aria-label="สถานะ">' + statusOpts.map(function (o) { return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>'; }).join('') + '</select>' +
      '<select class="select input" id="dpFSp" aria-label="พนักงานขาย">' + App.ui.salesOptions('', 'พนักงานขายทุกคน', salesList()) + '<option value="-">ไม่ระบุพนักงานขาย</option></select>' +
      '<select class="select input" id="dpFShip" aria-label="การจัดส่ง"><option value="">การจัดส่งทั้งหมด</option><option>' + esc(D.cfg.ship.NO) + '</option><option>' + esc(D.cfg.ship.YES) + '</option></select>' +
      '<label class="dp-date"><span>ตั้งแต่</span><input class="input" type="date" id="dpFFrom"></label>' +
      '<label class="dp-date"><span>ถึง</span><input class="input" type="date" id="dpFTo"></label>' +
      '<button class="btn ghost" id="dpFReset" type="button" title="ล้างตัวกรอง">' + I('undo') + '<span class="hide-s"> ล้าง</span></button></div>' +
      '<div class="dp-board"><div class="dp-main"><div class="dp-list-h" id="dpListH"></div><div class="dp-rows" id="dpRows"></div></div>' +
      '<aside class="dp-aside"><section class="card card-pad"><div class="dp-sec-t"><h3>แยกตามบริษัท</h3><span class="muted small">ค้าง / ทั้งหมด</span></div><div class="dp-cosum" id="dpCoSum"></div></section>' +
      '<section class="card card-pad"><div class="dp-sec-t"><h3>การมีส่วนร่วมรายบุคคล</h3><span class="muted small">งานที่ช่วยทำ</span></div><div class="dp-wl" id="dpWl"></div>' +
      '<div class="dp-legend"><span style="--lc:var(--dp-wait)">รอรับ</span><span style="--lc:var(--warning)">กำลังทำ</span><span style="--lc:var(--success)">เสร็จ</span><span style="--lc:var(--danger)">ปัญหา</span></div></section></aside></div>';

    var q = U.$('#dpQ', view);
    q.value = f.q;
    U.$('#dpFEmp', view).innerHTML = '<option value="">ผู้ร่วมทำงานทุกคน</option><option value="' + POOL + '">ยังไม่มีคนเริ่ม</option>' +
      D.cfg.employees.map(function (e) { return '<option value="' + esc(e.id) + '">' + esc(e.name) + '</option>'; }).join('');
    U.$('#dpFEmp', view).value = f.assigneeId; U.$('#dpFSt', view).value = f.status; U.$('#dpFShip', view).value = f.shipping; U.$('#dpFSp', view).value = f.sales || '';
    U.$('#dpFFrom', view).value = f.dateFrom; U.$('#dpFTo', view).value = f.dateTo;

    function draw() {
      var d = D.board;
      U.$('[data-dp-sub]', view).innerHTML = (BS.company === 'ALL' ? 'ทุกบริษัท' : U.coBadge(BS.company)) + ' · ' +
        esc(new Date().toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })) +
        (D.boardAt ? ' · อัปเดต ' + U.time(new Date(D.boardAt).toISOString()) + ' น.' : '');
      if (!d) {
        U.$('#dpKpis', view).innerHTML = KPI.map(function () { return '<div class="dp-kpi"><div class="skel" style="width:60%;height:12px"></div><div class="skel" style="width:40%;height:26px;margin-top:10px"></div></div>'; }).join('');
        U.$('#dpRows', view).innerHTML = App.ui.loading(5);
        return;
      }
      var s = d.summary;
      U.$('#dpKpis', view).innerHTML = KPI.map(function (k) {
        return '<button class="dp-kpi' + (f.status === k[0] ? ' on' : '') + ((k[2] === 'problem' || k[2] === 'overdue') && s[k[2]] ? ' alert' : '') + '" data-kpi="' + k[0] + '" style="--kc:' + k[3] + '">' +
          '<span class="dp-kpi-t">' + I(k[4]) + k[1] + '</span><b class="num">' + U.int(s[k[2]]) + '</b></button>';
      }).join('');
      U.$('#dpCoSum', view).innerHTML = (d.byCompany || []).map(function (c) {
        return '<button class="dp-corow' + (BS.company === c.code ? ' on' : '') + '" data-co="' + c.code + '">' + U.coLogo(c.code, 28) +
          '<span><b>' + c.code + '</b><small>' + (c.problem ? '<span class="t-danger">ปัญหา ' + c.problem + '</span> · ' : '') + 'เสร็จ ' + c.packed + '</small></span>' +
          '<span class="dp-big num">' + c.open + '<small>/ ' + c.total + '</small></span></button>';
      }).join('');
      var max = Math.max.apply(null, [1].concat(d.byEmployee.map(function (e) { return e.total; })));
      var seg = function (n, c) { return n ? '<i style="width:' + (n / max * 100) + '%;background:' + c + '"></i>' : ''; };
      U.$('#dpWl', view).innerHTML = d.byEmployee.map(function (e) {
        return '<button class="dp-wlrow' + (f.assigneeId === e.id ? ' on' : '') + '" data-emp="' + esc(e.id) + '">' + (e.id === POOL ? poolAv(true) : avatar(e.name, true, e.id)) +
          '<span class="dp-wlm"><b>' + esc(e.name) + '</b><span class="dp-wlbar">' + seg(e.waiting, 'var(--dp-wait)') + seg(e.inprogress, 'var(--warning)') + seg(e.packed, 'var(--success)') + seg(e.problem, 'var(--danger)') + '</span></span>' +
          '<span class="dp-wln"><b class="num">' + e.total + '</b>' + (e.overdue ? '<small>เกิน ' + e.overdue + '</small>' : '') + '</span></button>';
      }).join('') || '<p class="muted small">ไม่มีข้อมูลในช่วงที่เลือก</p>';
      var v = boardView();
      U.$('.dp-board', view).classList.toggle('dp-stale', !v);
      var busy = D.boardLoading ? '<span class="dp-busy"><span class="spinner"></span> กำลังอัปเดต…</span>' : '';
      if (!v) {
        U.$('#dpListH', view).innerHTML = '<span>กำลังโหลด…</span>' + busy;
        U.$('#dpRows', view).innerHTML = App.ui.loading(4);
        return;
      }
      U.$('#dpListH', view).innerHTML = '<span>' + U.int(v.matched) + ' งาน' + (v.matched > v.tasks.length ? ' · แสดง ' + v.tasks.length + ' รายการล่าสุด' : '') + '</span>' + busy;
      U.$('#dpRows', view).innerHTML = (v.tasks.length ? groupedRows(v.tasks) : '') ||
        '<div class="card">' + App.ui.empty('ไม่พบงานตามเงื่อนไข', 'ลองเปลี่ยนตัวกรองหรือคำค้นหา', 'search') + '</div>';
    }
    /** กลุ่มสถานะ — เรียงตามความเร่งด่วน (ปัญหา → เกินกำหนด → รอรับ → กำลังทำ → เสร็จ → ยกเลิก) */
    var GROUPS = [['problem', 'พบปัญหา', 'var(--danger)', 'alert'], ['overdue', 'เกินกำหนด', 'var(--danger)', 'calendar'], ['waiting', 'รอรับงาน', 'var(--dp-wait)', 'clock'],
      ['inprogress', 'กำลังดำเนินการ', 'var(--warning)', 'box'], ['packed', 'แพ็กเสร็จ · รอจัดส่ง', 'var(--success)', 'checkCircle'], ['shipped', 'จัดส่งแล้ว', 'var(--primary)', 'truck'], ['cancelled', 'ยกเลิกแล้ว', 'var(--muted)', 'ban']];
    function bucket(t) {
      var st = ST();
      if (t.status === st.CANCELLED) return 'cancelled';
      if (t.status === st.PROBLEM) return 'problem';
      if (t.status === st.PACKED) return isShipped(t) ? 'shipped' : 'packed';
      if (t.overdue) return 'overdue';
      return t.status === st.WAITING ? 'waiting' : 'inprogress';
    }
    function groupedRows(list) {
      var by = {};
      list.forEach(function (t) { (by[bucket(t)] = by[bucket(t)] || []).push(t); });
      var gs = GROUPS.filter(function (g) { return by[g[0]]; });
      // ดูสถานะเดียว → ไม่ต้องมีหัวกลุ่ม
      if (gs.length === 1 && f.status && f.status !== 'open') return list.map(rowHtml).join('');
      return gs.map(function (g) {
        return '<div class="dp-grp" style="--gc:' + g[2] + '">' + I(g[3]) + '<b>' + g[1] + '</b><span class="num">' + by[g[0]].length + '</span></div>' +
          by[g[0]].map(rowHtml).join('');
      }).join('');
    }
    function rowHtml(t) {
      var g = GROUPS.filter(function (x) { return x[0] === bucket(t); })[0];
      return '<div class="dp-row" role="button" tabindex="0" data-open="' + esc(t.id) + '" style="--coc:' + U.coColor(t.company) + ';--stc:' + g[2] + '">' +
        '<span class="dp-stripe"></span>' + U.coLogo(t.company, 30) +
        '<div class="dp-row-m"><div class="dp-tags">' + tags(t, true) + '</div>' + custHtml(t) +
        '<div class="dp-prev">' + esc(t.rawText) + '</div>' +
        (t.status === ST().PROBLEM && t.problemNote ? '<div class="dp-banner prob sm">' + I('alert') + '<span>' + esc(t.problemNote) + '</span></div>' : '') +
        '<div class="dp-meta">' + helpersHtml(t, true) +
        '<span>' + esc(t.status === ST().WAITING ? 'สั่งงาน ' + timeAgo(t.createdAt) : 'อัปเดต ' + timeAgo(t.statusAt)) + '</span></div></div>' +
        '<div class="dp-row-r">' + attachBadge(t) + photoBadge(t) + I('chevronRight') + '</div></div>';
    }
    function fCount() {
      var n = ['assigneeId', 'shipping', 'sales', 'dateFrom', 'dateTo'].filter(function (k) { return f[k]; }).length + (f.status !== 'open' ? 1 : 0);
      var b = U.$('#dpFCount', view); b.textContent = n; b.classList.toggle('hidden', !n);
    }
    function reload() { fCount(); draw(); return D.loadBoard().catch(function (e) { App.ui.toast(e.message, 'err'); }); }
    /** เปลี่ยนสถานะ: มีข้อมูลในเครื่องพอ → แสดงทันที (อัปเดตเบื้องหลังเฉพาะเมื่อข้อมูลเก่าเกิน 1 นาที) */
    function setStatus(s) {
      f.status = s; U.$('#dpFSt', view).value = s; fCount();
      if (boardView()) { draw(); if (Date.now() - D.boardAt > 60000) D.loadBoard().catch(noop); if (window.innerWidth <= 640) { var r = U.$('#dpListH', view); if (r) r.scrollIntoView({ block: 'start', behavior: 'smooth' }); } }
      else reload();
    }
    U.$('#dpFTog', view).onclick = function () {
      var box = this.parentNode, open = !box.classList.contains('open');
      box.classList.toggle('open', open); this.setAttribute('aria-expanded', open);
    };
    fCount();

    var deb = U.debounce(function () { f.q = q.value; reload(); }, 380);
    q.addEventListener('input', deb);
    [['dpFEmp', 'assigneeId'], ['dpFSt', 'status'], ['dpFShip', 'shipping'], ['dpFSp', 'sales'], ['dpFFrom', 'dateFrom'], ['dpFTo', 'dateTo']].forEach(function (x) {
      U.$('#' + x[0], view).addEventListener('change', function () { if (x[1] === 'status') return setStatus(this.value); f[x[1]] = this.value; reload(); });
    });
    U.$('#dpFReset', view).onclick = function () {
      D.filters = f = { q: '', assigneeId: '', status: 'open', dateFrom: '', dateTo: '', shipping: '', sales: '' };
      q.value = ''; U.$('#dpFEmp', view).value = ''; U.$('#dpFSt', view).value = 'open'; U.$('#dpFShip', view).value = ''; U.$('#dpFSp', view).value = ''; U.$('#dpFFrom', view).value = ''; U.$('#dpFTo', view).value = '';
      reload();
    };
    U.$('#dpReload', view).onclick = function () {
      var b = this; App.ui.btnBusy(b, true);
      D.boot(true).catch(function (e) { App.ui.toast(e.message, 'err'); }).then(function () { App.ui.btnBusy(b, false); });
    };
    scoped(view, offs).addEventListener('click', function (e) {
      var k = e.target.closest('[data-kpi]');
      if (k) { setStatus(k.getAttribute('data-kpi')); return; }
      var co = e.target.closest('[data-co]');
      if (co) { var c = co.getAttribute('data-co'); BS.setCompany(BS.company === c ? 'ALL' : c); return; }
      var em = e.target.closest('[data-emp]');
      if (em) { var id = em.getAttribute('data-emp'); f.assigneeId = f.assigneeId === id ? '' : id; U.$('#dpFEmp', view).value = f.assigneeId; return reload(); }
      var o = e.target.closest('[data-open]');
      if (o) D.open(o.getAttribute('data-open'));
    });
    bindRowKeys(view, offs);
    draw();
    if (Date.now() - D.boardAt > 20000) reload();
    offs.push(D.on('board', draw), D.on('data', draw));
    offs.push(BS.on('company', function () { reload(); }));
  }
  /** ผูก event กับกล่องหน้า (#view ใช้ร่วมทุกหน้า) แล้วถอดออกเมื่อออกจากหน้า — กันตัวจัดการค้างของหน้าก่อนทำงานซ้อน */
  function scoped(el, offs) {
    return { addEventListener: function (ev, fn) { el.addEventListener(ev, fn); offs.push(function () { el.removeEventListener(ev, fn); }); } };
  }
  function bindRowKeys(view, offs) {
    scoped(view, offs).addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.matches && e.target.matches('[data-open]')) D.open(e.target.getAttribute('data-open'));
    });
  }

  /* =====================================================================
     งานแพ็ก (ทุกคน) — งานส่วนกลาง ทุกคนเห็นทุกงานและช่วยกันทำ
     ===================================================================== */
  // [key, ชื่อเต็ม, ชื่อสั้นบนมือถือ]
  var TABS = [['open', 'รอเริ่ม'], ['mine', 'กำลังทำ'], ['all', 'ทั้งหมด'], ['packed', 'แพ็กเสร็จแล้ว', 'แพ็กแล้ว'], ['shipped', 'จัดส่งแล้ว', 'ส่งแล้ว']];
  // พนักงานบัญชีเห็นเฉพาะงานที่แพ็กเสร็จแล้ว
  var ACCT_TABS = [['packed', 'แพ็กเสร็จแล้ว · รอจัดส่ง', 'รอจัดส่ง'], ['shipped', 'จัดส่งแล้ว', 'ส่งแล้ว']];
  function tabsFor() { return isAcct() ? ACCT_TABS : TABS; }
  function groups() {
    var P = ST().PACKED, W = ST().WAITING;
    var PR = ST().PROBLEM, prob = function (t) { return t.status === PR ? 1 : 0; };
    var rank = function (t) { return t.status === PR ? -1 : t.status === W ? 0 : t.status === P ? (isShipped(t) ? 3 : 2) : 1; };
    var src = D.mine.filter(inCompany);
    var newest = function (k) { return function (a, b) { return (a[k] || '') < (b[k] || '') ? 1 : -1; }; };
    return {
      open: src.filter(canAccept).sort(byUrgency),
      // งานที่กำลังทำของทีม — งานที่ฉันช่วยอยู่ขึ้นก่อน
      mine: src.filter(canWork).sort(function (a, b) { return (prob(b) - prob(a)) || ((helped(b) ? 1 : 0) - (helped(a) ? 1 : 0)) || byUrgency(a, b); }),
      all: src.slice().sort(function (a, b) { return (rank(a) - rank(b)) || byUrgency(a, b); }),
      packed: src.filter(function (t) { return t.status === P && !isShipped(t); }).sort(newest('packedAt')),
      shipped: src.filter(isShipped).sort(newest('shippedAt'))
    };
  }
  function tasksPage(view, params, offs) {
    view.innerHTML = head('งานแพ็ก', '', '<button class="btn sm" id="dpReload" title="โหลดข้อมูลล่าสุด">' + I('refresh') + '<span class="hide-s"> รีเฟรช</span></button>') +
      '<div id="dpProb"></div><div class="dp-tabs" id="dpTabs" role="tablist"></div><div id="dpCards"></div>';
    function draw() {
      var g = groups(), tabs = tabsFor(), acct = isAcct();
      // งานที่พบปัญหา → กล่องแดงบนสุด เห็นทุกแท็บ พนักงานแพ็กทุกคนเห็นรายละเอียดปัญหาทันที
      var probs = acct ? [] : D.mine.filter(inCompany).filter(function (t) { return t.status === ST().PROBLEM; }).sort(byUrgency);
      U.$('#dpProb', view).innerHTML = probs.length ? '<section class="dp-prob" aria-label="งานที่พบปัญหา"><div class="dp-prob-h">' + I('alert') +
        '<b>งานที่พบปัญหา · ' + probs.length + '</b><span>ทุกคนช่วยกันดู — แตะเพื่อเปิดงาน</span></div>' + probs.map(function (t) {
          return '<button type="button" class="dp-prob-i" data-open="' + esc(t.id) + '"><span class="dp-prob-c">' + coTag(t.company) + '<b>' + esc(t.customerName || t.id) + '</b>' +
            '<small>' + esc(timeAgo(t.updatedAt || t.createdAt)) + '</small></span>' +
            '<span class="dp-prob-n">' + (t.problemNote ? esc(t.problemNote) : 'ยังไม่ได้ระบุรายละเอียดปัญหา') + '</span>' +
            '<span class="dp-prob-go">เปิดดูงาน ' + I('chevronRight') + '</span></button>';
        }).join('') + '</section>' : '';
      // งานที่กำลังทำอยู่สำคัญที่สุดสำหรับคนแพ็ก → เปิดแท็บ "ของฉัน" ก่อน ถ้าไม่มีจึงไป "รอรับ" · พนักงานบัญชี → "แพ็กเสร็จแล้ว"
      if (!D.tab || tabs.every(function (x) { return x[0] !== D.tab; })) D.tab = acct ? 'packed' : g.mine.length ? 'mine' : g.open.length ? 'open' : 'all';
      var sub = acct ? 'แพ็กเสร็จรอจัดส่ง <b>' + g.packed.length + '</b> งาน · จัดส่งแล้ว <b>' + g.shipped.length + '</b> งาน — เปิดงานเพื่อแนบบิล / อินวอยซ์ หรือส่งข้อความถึงพนักงานแพ็ก'
        : g.open.length ? 'มีงานรอเริ่ม <b>' + g.open.length + '</b> งาน — ใครว่างกดเริ่มได้เลย ทุกคนช่วยกันรับผิดชอบ'
        : g.mine.length ? 'ทีมกำลังทำ <b>' + g.mine.length + '</b> งาน — ช่วยกันทำต่อได้ทุกงาน'
        : g.packed.length ? 'แพ็กเสร็จรอจัดส่ง <b>' + g.packed.length + '</b> งาน — ส่งของแล้วกด "จัดส่งแล้ว"' : 'ไม่มีงานค้าง';
      U.$('[data-dp-sub]', view).innerHTML = (BS.company === 'ALL' ? 'ทุกบริษัท' : U.coBadge(BS.company)) + ' · ' + sub;
      var tb = U.$('#dpTabs', view);
      tb.style.setProperty('--n', tabs.length);
      tb.innerHTML = tabs.map(function (x) {
        var label = x[2] ? '<span class="tl-lg">' + x[1] + '</span><span class="tl-sm">' + x[2] + '</span>' : x[1];
        return '<button role="tab" class="' + (D.tab === x[0] ? 'on' : '') + '" data-tab="' + x[0] + '" aria-selected="' + (D.tab === x[0]) + '">' + label +
          ' <span class="num">' + g[x[0]].length + '</span></button>';
      }).join('');
      var list = g[D.tab];
      var EMPTY = {
        open: ['checkCircle', 'ไม่มีงานรอเริ่ม', 'งานใหม่จะแสดงที่นี่ทันทีพร้อมเสียงแจ้งเตือน'],
        mine: ['box', 'ยังไม่มีงานที่กำลังทำ', 'กดเริ่มงานจากแท็บ "รอเริ่ม"'],
        all: ['inbox', 'ยังไม่มีออเดอร์', 'ออเดอร์ทุกงานของทีมจะแสดงที่นี่'],
        packed: ['box', 'ไม่มีงานที่แพ็กเสร็จรอจัดส่ง', 'งานที่แพ็กเสร็จแล้วแต่ยังไม่ได้จัดส่ง จะอยู่ที่นี่จนกว่าจะกดจัดส่ง'],
        shipped: ['truck', 'ยังไม่มีงานที่จัดส่งแล้ว', 'งานที่กด "จัดส่งแล้ว" แสดง ' + (D.cfg.shippedDays || 15) + ' วันหลังจัดส่ง แล้วซ่อนอัตโนมัติ']
      }[D.tab];
      U.$('#dpCards', view).innerHTML = list.length ? '<div class="dp-cards">' + list.map(cardHtml).join('') + '</div>'
        : '<div class="card">' + App.ui.empty(EMPTY[1], EMPTY[2], EMPTY[0]) + '</div>';
    }
    function cardHtml(t) {
      var work = canWork(t), acc = canAccept(t);
      return '<article class="dp-card' + (helped(t) && work ? ' helped' : '') + (isAcct() && acctDone(t) ? ' acct-done' : '') + '" data-open="' + esc(t.id) + '" tabindex="0" style="--coc:' + U.coColor(t.company) + '">' +
        '<div class="dp-card-h">' + coTag(t.company) + '<span class="muted small">' + esc(timeAgo(t.createdAt)) + '</span></div>' +
        '<div class="dp-tags">' + tags(t, true) + '</div>' + stepsBar(t) + custHtml(t) +
        '<div class="dp-prev">' + esc(t.rawText) + (t.truncated ? '…' : '') + '</div>' +
        (t.status === ST().PROBLEM && t.problemNote ? '<div class="dp-banner prob sm">' + I('alert') + '<span>' + esc(t.problemNote) + '</span></div>' : '') +
        (t.note ? '<div class="dp-note">' + I('note') + '<span>' + esc(t.note) + '</span></div>' : '') +
        msgHtml(t, false) + noDocHtml(t, false) +
        '<div class="dp-card-f dp-card-end">' + helpersHtml(t, true) + '<span class="dp-badges">' + attachBadge(t) + docBadge(t) + photoBadge(t) + '</span></div>' +
        '<div class="dp-card-f muted small"><span>' + (t.status === ST().PACKED
          ? 'แพ็กเสร็จ ' + esc(fmtDT(t.packedAt)) + (isShipped(t) ? '<br>จัดส่งโดย ' + esc(t.shippedBy) + ' · ' + esc(fmtDT(t.shippedAt)) : '')
          : 'สั่งงานโดย ' + esc(t.createdByName)) + '</span></div>' +
        (acc ? '<button class="btn primary block dp-accept" data-accept="' + esc(t.id) + '">' + I('play') + ' เริ่มงาน</button>' : '') +
        (work ? quickHtml(t) : '') +
        (t.status === ST().PACKED && !isShipped(t) && canShip() ? '<button class="btn primary block dp-accept" data-ship="' + esc(t.id) + '">' + I('truck') + ' จัดส่งแล้ว</button>' : '') +
        (isAcct() ? acctBtnHtml(t) : '') +
        '</article>';
    }
    /** ปุ่ม "จัดส่งแล้ว" บนการ์ด — พนักงานแพ็กทุกคนกดได้ */
    function shipFromCard(id, btn) {
      var t = D.mine.filter(function (x) { return x.id === id; })[0];
      if (!t) return;
      App.ui.confirm({ title: 'บันทึกว่าจัดส่งแล้ว?', okText: I('truck') + ' จัดส่งแล้ว',
        body: '<div class="muted">' + esc(t.customerName || (t.rawText || '').slice(0, 80)) + '<br>ระบบบันทึกชื่อคุณและเวลาที่กดไว้ในประวัติงาน</div>' })
        .then(function (y) {
          if (!y) return;
          App.ui.btnBusy(btn, true);
          return D.call('setShipping', { taskId: t.id, shipped: true, version: t.version }).then(function (d) {
            App.ui.toast('บันทึกว่าจัดส่งแล้ว', 'ok'); patchList(d.task); D.dcache[t.id] = { d: d, at: Date.now() };
          }, handleErr).then(function () { if (document.body.contains(btn)) App.ui.btnBusy(btn, false); });
        });
    }
    /** ปุ่มขั้นตอนถัดไปบนการ์ด — กดได้ทันทีโดยไม่ต้องเปิดรายละเอียด */
    function quickHtml(t) {
      var q = quickStep(t);
      if (!q) return '';
      if (t.pending) return '<button class="btn block dp-accept" disabled><span class="spinner"></span> กำลังบันทึก · ' + esc(t.status) + '</button>';
      return '<button class="btn ' + (q.kind === 'photo' ? 'warn' : q.kind === 'open' ? '' : 'primary') + ' block dp-accept" data-quick="' + esc(t.id) + '" data-kind="' + q.kind + '"' +
        (q.status ? ' data-st="' + esc(q.status) + '"' : '') + '>' + I(q.icon) + ' ' + esc(q.label) + '</button>';
    }
    scoped(view, offs).addEventListener('click', function (e) {
      var tb = e.target.closest('[data-tab]');
      if (tb) { D.tab = tb.getAttribute('data-tab'); return draw(); }
      var qb = e.target.closest('[data-quick]');
      if (qb) {
        e.stopPropagation();
        if (qb.disabled) return;
        var qid = qb.getAttribute('data-quick'), kind = qb.getAttribute('data-kind');
        if (kind === 'photo') return D.open(qid, { focus: 'photos' });
        if (kind === 'open') return D.open(qid);
        var task = D.mine.filter(function (x) { return x.id === qid; })[0];
        return task && quickStatus(task, qb.getAttribute('data-st'), qb);
      }
      var sb = e.target.closest('[data-ship]');
      if (sb) { e.stopPropagation(); return shipFromCard(sb.getAttribute('data-ship'), sb); }
      var acc = e.target.closest('[data-accept]');
      if (acc) { e.stopPropagation(); return accept(acc.getAttribute('data-accept'), acc); }
      var c = e.target.closest('[data-open]');
      if (c) D.open(c.getAttribute('data-open'));
    });
    U.$('#dpReload', view).onclick = function () {
      var b = this; App.ui.btnBusy(b, true);
      D.refreshAll().catch(function (e) { App.ui.toast(e.message, 'err'); }).then(function () { App.ui.btnBusy(b, false); });
    };
    bindRowKeys(view, offs);
    draw();
    if (Date.now() - D.mineAt > 20000) D.loadMine().catch(noop);
    offs.push(D.on('mine', draw), D.on('data', draw), BS.on('company', draw));
  }

  /* ---------------- actions ---------------- */
  function handleErr(e) {
    App.ui.toast(e.message, 'err', 6000);
    if (e.code === 'CONFLICT' && dr) { delete D.dcache[dr.id]; D.open(dr.id); }
  }
  function accept(id, btn) {
    if (btn) App.ui.btnBusy(btn, true, 'กำลังเริ่มงาน…');
    return D.call('acceptTask', { taskId: id }).then(function (d) {
      var others = (d.task.helpers || []).filter(function (h) { return h.id !== D.user.id; });
      App.ui.toast(others.length ? 'งานนี้เริ่มแล้วโดย ' + others.map(function (h) { return h.name; }).join(', ') + ' — ช่วยกันทำต่อได้เลย' : 'เริ่มงานแล้ว — เพื่อน ๆ ช่วยกันทำต่อได้', 'ok');
      patchList(d.task);
      if (dr && dr.id === id) showDetail(d); else D.dcache[id] = { d: d, at: Date.now() };
    }, function (e) {
      App.ui.toast(e.message, 'err', 6000);
      delete D.dcache[id];
      D.loadMine().catch(noop);
      if (dr && dr.id === id) D.open(id);
    }).then(function () { if (btn && document.body.contains(btn)) App.ui.btnBusy(btn, false); });
  }
  /** ขั้นตอนถัดไปของงานที่กำลังทำ (ใช้บนการ์ด) — ขาดรูปจำเป็น → พาไปถ่ายรูปก่อน · พัก/มีปัญหา → เปิดรายละเอียด */
  function quickStep(t) {
    var st = ST();
    if (!canWork(t)) return null;
    if (t.status === st.PAUSED || t.status === st.PROBLEM) return { kind: 'open', label: 'เปิดงานเพื่อทำต่อ', icon: 'play' };
    var j = D.cfg.workflow.indexOf(t.status);
    if (j < 0 || j >= D.cfg.workflow.length - 1) return null;
    var n = D.cfg.workflow[j + 1];
    if (n === st.PACKED && t.missing && t.missing.length && !t.exceptionAt) return { kind: 'photo', label: 'ถ่ายรูปหลักฐาน · ขาด ' + t.missing.length + ' หมวด', icon: 'camera' };
    if (t.status === st.PHOTO && t.missing && t.missing.length && !t.exceptionAt) return { kind: 'photo', label: 'ถ่ายรูปหลักฐาน · ขาด ' + t.missing.length + ' หมวด', icon: 'camera' };
    return { kind: 'status', status: n, label: n === st.PACKED ? 'แพ็กเสร็จแล้ว' : 'ถัดไป: ' + n, icon: n === st.PACKED ? 'checkCircle' : 'chevronRight' };
  }
  function quickStatus(t, status, btn) {
    var st = ST();
    var go = status === st.PACKED
      ? App.ui.confirm({ title: 'ยืนยันแพ็กเสร็จแล้ว?', okText: I('checkCircle') + ' แพ็กเสร็จแล้ว', okClass: 'success',
          body: '<div class="muted">หลังยืนยัน พนักงานจะแก้ไขสถานะเองไม่ได้<br>"แพ็กเสร็จแล้ว" ไม่ใช่ "จัดส่งแล้ว" — การจัดส่งเป็นขั้นตอนแยก</div>' })
      : Promise.resolve(true);
    go.then(function (y) {
      if (!y) return;
      App.ui.btnBusy(btn, true);
      // อัปเดตบนจอทันที (ไม่ต้องรอเซิร์ฟเวอร์ ~2 วินาที) แล้วยืนยันผลจริงตามหลัง — ถ้าไม่สำเร็จจะคืนค่าเดิม
      var before = t, guess = {};
      Object.keys(t).forEach(function (k) { guess[k] = t[k]; });
      guess.status = status; guess.statusAt = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 19).replace('T', ' ');
      guess.pending = true;
      patchList(guess);
      D.call('updateStatus', { taskId: t.id, status: status, note: '', version: t.version }).then(function (d) {
        App.ui.toast(t.company + ' · ' + status, 'ok');
        D.dcache[t.id] = { d: d, at: Date.now() };
        patchList(d.task);
      }, function (e) {
        App.ui.toast(e.message, 'err', 6000);
        delete D.dcache[t.id];
        patchList(before);
        D.loadMine().catch(noop);
      }).then(function () { if (document.body.contains(btn)) App.ui.btnBusy(btn, false); });
    });
  }

  /** ส่งคำสั่งที่คืนรายละเอียดงานใหม่ แล้วอัปเดตหน้าจอ */
  function act(action, payload, okMsg, btn) {
    if (btn) App.ui.btnBusy(btn, true);
    return D.call(action, payload).then(function (d) {
      if (okMsg) App.ui.toast(okMsg, 'ok');
      patchList(d.task);
      if (dr && dr.id === d.task.id) showDetail(d);
      return d;
    }, function (e) { handleErr(e); return null; }).then(function (d) { if (btn && document.body.contains(btn)) App.ui.btnBusy(btn, false); return d; });
  }

  /* =====================================================================
     รายละเอียดงาน (แผงด้านขวา / เต็มจอบนมือถือ)
     ===================================================================== */
  var dr = null;   // { id, d, ov, el, pending:{cat:[]}, uploading:{} }
  /** โหลดรายละเอียดงาน 1 ครั้งต่อช่วง — คำขอที่กำลังวิ่งอยู่ใช้ร่วมกันได้ (ไม่ยิงซ้ำ) */
  function fetchTask(id) {
    var c = D.dcache[id];
    if (c && c.p) return c.p;
    var p = D.call('getTask', { taskId: id });
    D.dcache[id] = { loading: true, p: p, at: 0, d: c && c.d };
    p.then(function (d) { D.dcache[id] = { d: d, at: Date.now() }; Object.assign(D.thumbs, d.thumbs || {}); saveDet(); },
      function () { var x = D.dcache[id]; if (x && x.p === p) { if (x.d) D.dcache[id] = { d: x.d, at: 0 }; else delete D.dcache[id]; } });
    return p;
  }
  function prefetch(id) {
    var c = D.dcache[id];
    if ((c && Date.now() - c.at < 30000) || (c && c.loading)) return;
    fetchTask(id).catch(noop);
  }
  D.prefetch = prefetch;
  /** โหลดรายละเอียดงานที่ฉันกำลังทำไว้ล่วงหน้า (ทีละงาน ไม่แย่งกัน) → กดเปิดแล้วขึ้นทันที */
  var pfTimer = null;
  function prefetchWorking() {
    if (!D.cfg || !D.user || App.api.isLocal() && !window.DispatchLocal) return;
    var st = ST();
    var ids = D.mine.filter(function (t) { return canWork(t) && helped(t) && t.status !== st.WAITING; })
      .slice(0, 4).map(function (t) { return t.id; });
    clearTimeout(pfTimer);
    (function next(i) {
      if (i >= ids.length) return;
      pfTimer = setTimeout(function () { if (!document.hidden) prefetch(ids[i]); next(i + 1); }, i ? 700 : 300);
    })(0);
  }
  /* เก็บรายละเอียดงานที่เคยเปิดไว้ในเครื่อง (ล่าสุด 20 งาน) — เปิดแอปใหม่แล้วกดดูงานเดิมได้ทันที */
  var detT = null;
  function saveDet() {
    if (App.api.isLocal()) return;
    clearTimeout(detT);
    detT = setTimeout(function () {
      var ids = Object.keys(D.dcache).filter(function (k) { return D.dcache[k] && D.dcache[k].d; })
        .sort(function (a, b) { return (D.dcache[b].at || 0) - (D.dcache[a].at || 0); }).slice(0, 20);
      var m = {};
      ids.forEach(function (k) { var d = {}, s = D.dcache[k].d; Object.keys(s).forEach(function (x) { if (x !== 'thumbs') d[x] = s[x]; }); m[k] = { d: d, at: D.dcache[k].at }; });
      try { U.storage.set('dpDet', { url: snapUrl(), user: D.user && D.user.id, m: m }); } catch (e) { U.storage.del('dpDet'); }
    }, 400);
  }
  function loadDet() {
    var s = U.storage.get('dpDet', null);
    if (!s || s.url !== snapUrl() || !D.user || s.user !== D.user.id || !s.m) return;
    Object.keys(s.m).forEach(function (k) { if (!D.dcache[k]) D.dcache[k] = { d: s.m[k].d, at: 0, stale: true }; });
  }
  function closeDrawer() {
    if (!dr) return;
    var x = dr; dr = null;
    document.removeEventListener('keydown', drKey);
    x.ov.classList.add('out');
    setTimeout(function () { x.ov.remove(); }, 160);
    document.body.classList.remove('dp-lock');
  }
  D.close = closeDrawer;
  function drKey(e) {
    if (e.key !== 'Escape' || !dr) return;
    if (document.querySelector('.overlay')) return;   // มีหน้าต่างยืนยันซ้อนอยู่
    if (viewer.isOpen()) return viewer.close();
    closeDrawer();
  }
  function openShell(id) {
    if (dr && dr.id === id) return;
    if (dr) { dr.ov.remove(); document.removeEventListener('keydown', drKey); }
    var ov = U.h('<div class="dp-ov" role="dialog" aria-modal="true" aria-label="รายละเอียดงาน"><aside class="dp-drawer"></aside></div>');
    document.body.appendChild(ov);
    document.body.classList.add('dp-lock');
    dr = { id: id, d: null, ov: ov, el: ov.querySelector('.dp-drawer'), pending: {}, uploading: {} };
    ov.addEventListener('click', function (e) { if (e.target === ov) closeDrawer(); });
    ov.addEventListener('click', onDrawerClick);
    // เลือกสถานะจากรายการ → เริ่มเปลี่ยนสถานะทันที (ไม่ต้องหาปุ่ม "เปลี่ยนสถานะ" อีก)
    ov.addEventListener('change', function (e) {
      if (e.target && e.target.id === 'dpMSt' && dr && dr.d) setStatus(e.target.value, U.$('[data-act="mgrStatus"]', dr.el));
    });
    document.addEventListener('keydown', drKey);
  }
  /** เปิดรายละเอียดงาน (แสดงข้อมูลที่มีทันที แล้วโหลดล่าสุด) */
  D.open = function (id, opt) {
    if (!D.cfg || !id) return;
    openShell(id);
    if (opt && opt.focus) dr.focus = opt.focus;
    var c = D.dcache[id];
    // มีข้อมูลในเครื่อง (แม้เก่า) → แสดงทันที แล้วโหลดล่าสุดเบื้องหลัง · ข้อมูลเพิ่งโหลด (< 10 วิ) ไม่ต้องโหลดซ้ำ
    if (c && c.d) showDetail(c.d, true);
    else skeleton(findLite(id));
    if (c && c.d && c.at && Date.now() - c.at < 10000) return;
    fetchTask(id).then(function (d) {
      if (dr && dr.id === id) showDetail(d);
    }, function (e) {
      App.ui.toast(e.message, 'err');
      if (dr && dr.id === id && !dr.d) closeDrawer();
    });
  };
  function findLite(id) {
    var all = D.mine.concat(D.board ? D.board.tasks : []);
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }
  function skeleton(t) {
    if (!dr) return;
    dr.d = null;
    dr.el.innerHTML = '<header class="dp-dr-h" style="--coc:' + (t ? U.coColor(t.company) : 'var(--border)') + '"><div class="dp-tags">' + (t ? coTag(t.company) + tags(t, isOffice()) : '<span class="skel" style="width:140px;height:22px"></span>') + '</div>' +
      '<button class="icon-btn" data-act="close" aria-label="ปิด">' + I('x') + '</button></header>' +
      '<div class="dp-dr-b">' + (t ? stepper(t, []) : '') +
      '<div class="dp-order"><div class="dp-order-h"><span>ข้อความจาก LINE</span></div>' + (t ? '<pre class="dp-pre">' + esc(t.rawText) + (t.truncated ? '…' : '') + '</pre>' : App.ui.loading(3)) + '</div>' +
      '<div class="skel" style="height:90px;border-radius:12px"></div><div class="skel" style="height:160px;border-radius:12px;margin-top:14px"></div></div>';
  }
  function showDetail(d, fromCache) {
    if (!dr || dr.id !== d.task.id) return;
    dr.d = d;
    if (!fromCache) D.dcache[d.task.id] = { d: d, at: Date.now() };
    Object.assign(D.thumbs, d.thumbs || {});
    renderDetail();
    loadThumbs();
  }

  var STEP_LABELS = ['รับงาน', 'เตรียม', 'ตรวจสอบ', 'ถ่ายรูป', 'แพ็ก', 'เสร็จ', 'ส่งแล้ว'];
  function resumeTarget(t, log) {
    var st = ST();
    if (t.status === st.PAUSED || t.status === st.PROBLEM) {
      for (var i = log.length - 1; i >= 0; i--) {
        var l = log[i];
        if (l.to === t.status && l.from && D.cfg.workflow.indexOf(l.from) >= 0 && l.from !== st.PACKED) return { status: l.from, label: 'ทำงานต่อ · ' + l.from, icon: 'play' };
      }
      return { status: st.PREPARING, label: 'ทำงานต่อ · ' + st.PREPARING, icon: 'play' };
    }
    var j = D.cfg.workflow.indexOf(t.status);
    if (j >= 0 && j < D.cfg.workflow.length - 1) {
      var n = D.cfg.workflow[j + 1];
      return { status: n, label: n, icon: n === st.PACKED ? 'checkCircle' : 'chevronRight' };
    }
    return null;
  }
  function stepper(t, log) {
    var st = ST();
    if (t.status === st.CANCELLED) return '';
    var n = stepCount(t), mode = '';
    if (t.status === st.PROBLEM || t.status === st.PAUSED) {
      var r = resumeTarget(t, log);
      n = r ? D.cfg.workflow.indexOf(r.status) + 1 : 1;
      mode = t.status === st.PROBLEM ? ' prob' : ' idle';
    }
    return '<div class="dp-stepper s7' + mode + '">' + STEP_LABELS.map(function (l, i) {
      return '<div class="' + (i < n ? 'on' : '') + (i === n - 1 ? ' cur' : '') + '"><i></i><span>' + l + '</span></div>';
    }).join('') + '</div>';
  }
  function renderDetail() {
    if (!dr || !dr.d) return;
    var d = dr.d, t = d.task, st = ST(), mine = canWork(t), mgr = isMgr(), office = isOffice();
    var prevB = U.$('.dp-dr-b', dr.el), scroll = prevB ? prevB.scrollTop : 0;
    var banners = [];
    if (canAccept(t)) banners.push('<div class="dp-banner info">' + I('users') + '<span>งานส่วนกลาง — ทุกคนช่วยกันรับผิดชอบ กด "เริ่มงาน" แล้วเพื่อน ๆ ช่วยทำต่อ แนบรูป และบันทึกสินค้าที่ใช้ได้ทุกคน</span></div>');
    if (t.status === st.CANCELLED) banners.push('<div class="dp-banner idle">' + I('ban') + '<span>งานนี้ถูกยกเลิก' + (t.cancelReason ? ' — ' + esc(t.cancelReason) : '') + '</span></div>');
    if (t.status === st.PROBLEM && t.problemNote) banners.push('<div class="dp-banner prob">' + I('alert') + '<span><b>ปัญหาที่แจ้ง:</b> ' + esc(t.problemNote) + '</span></div>');
    if (t.status === st.PACKED) banners.push('<div class="dp-banner ok">' + I('checkCircle') + '<span>แพ็กเสร็จแล้ว ' + esc(fmtDT(t.packedAt)) + (t.shipping === D.cfg.ship.YES ? ' · จัดส่งแล้ว ' + esc(fmtDT(t.shippedAt)) : ' · ยังไม่จัดส่ง') + '</span></div>');
    if (t.note) banners.push('<div class="dp-banner info">' + I('note') + '<span>' + esc(t.note) + '</span></div>');
    if (t.msg) banners.push(msgHtml(t, true));
    // คนที่กำลังทำงานนี้: รูปหลักฐานอยู่ใต้ข้อความออเดอร์ทันที (ไม่ต้องเลื่อนผ่านข้อมูลอื่น)
    var working = mine && [st.WAITING, st.PACKED, st.CANCELLED].indexOf(t.status) < 0;
    var photoSec = '<section id="dpPhotos">' + photosHtml(d) + '</section>';
    var hasFiles = (d.files || []).length > 0, filesSec = filesHtml(d);

    dr.el.innerHTML = '<header class="dp-dr-h" style="--coc:' + U.coColor(t.company) + '"><div class="dp-tags">' + coTag(t.company) + tags(t, office) + '</div>' +
      '<button class="icon-btn" data-act="close" aria-label="ปิด">' + I('x') + '</button></header>' +
      '<div class="dp-dr-b">' + stepper(t, d.log) + banners.join('') + (hasFiles ? filesSec : '') + custHtml(t) +
      '<div class="dp-order"><div class="dp-order-h"><span>ข้อความจาก LINE</span><button class="btn sm ghost" data-act="copy">' + I('copy') + ' คัดลอก</button></div><pre class="dp-pre">' + esc(t.rawText) + '</pre></div>' +
      (working ? photoSec : '') +
      shipHtml(d, t) +
      (isAcct() ? usageHtml(d, t) + docsHtml(d, t) : docsHtml(d, t) + usageHtml(d, t)) +
      (hasFiles ? '' : filesSec) +
      '<dl class="dp-kv">' +
      '<div class="w"><dt>ผู้ร่วมทำงาน</dt><dd>' + helpersHtml(t, false) + '</dd></div>' +
      '<div><dt>ลูกค้า</dt><dd>' + (t.customerName ? esc(t.customerName) + (t.customerCode ? ' <span class="mono muted">' + esc(t.customerCode) + '</span>' : '') : '–') + '</dd></div>' +
      (t.customerAddress ? '<div class="w"><dt>ที่อยู่จัดส่ง</dt><dd class="dp-addr-full">' + esc(t.customerAddress) + ' <button class="btn sm ghost" type="button" data-act="copyaddr">' + I('copy') + ' คัดลอก</button></dd></div>' : '') +
      '<div><dt>พนักงานขาย</dt><dd>' + (t.salesPerson ? esc(t.salesPerson) : '–') + '</dd></div>' +
      '<div><dt>สั่งงานโดย</dt><dd>' + esc(t.createdByName) + '</dd></div>' +
      '<div><dt>บริษัท</dt><dd>' + esc(t.company || 'ไม่ระบุ') + ' <span class="dp-kv-sep">·</span> ' + esc(t.priority) + '</dd></div>' +
      '<div><dt>สั่งงานเมื่อ</dt><dd class="dp-kv-time"><span>' + esc(fmtDT(t.createdAt)) + '</span><span class="muted">เริ่ม ' + (t.acceptedAt ? esc(fmtDT(t.acceptedAt)) : '–') + '</span></dd></div>' +
      '<div class="w"><dt>เลขที่งาน</dt><dd class="mono">' + esc(t.id) + '</dd></div></dl>' +
      (office ? mgrHtml(t, mgr) : '') +
      (working ? '' : photoSec) +
      '<section><div class="dp-sec-t"><h3>ประวัติ</h3></div>' + timeline(d.log) + '</section>' +
      '</div>' + footerHtml(t, d, mine);
    var b = U.$('.dp-dr-b', dr.el); if (b) b.scrollTop = scroll;
    loadAttFull();
    if (dr.focus === 'photos') {
      dr.focus = null;
      var ps = U.$('#dpPhotos', dr.el);
      if (ps && b) b.scrollTop = Math.max(0, ps.offsetTop - b.offsetTop - 8);
    }
  }
  function footerHtml(t, d, mine) {
    var st = ST();
    if (canAccept(t)) return '<footer class="dp-dr-f"><button class="btn primary lg" data-act="accept">' + I('play') + ' เริ่มงาน</button></footer>';
    if (!mine || t.status === st.PACKED || t.status === st.CANCELLED || t.status === st.WAITING) return '';
    var nx = resumeTarget(t, d.log);
    var blocked = nx && nx.status === st.PACKED && t.missing.length && !t.exceptionAt;
    return '<footer class="dp-dr-f">' +
      (nx ? '<button class="btn ' + (blocked ? 'warn' : 'primary') + ' lg" data-status="' + esc(nx.status) + '">' + I(blocked ? 'camera' : nx.icon) + ' ' + (blocked ? 'ขาดรูป ' + t.missing.length + ' หมวด' : esc(nx.label)) + '</button>' : '') +
      '<button class="btn lg dp-more" data-act="more" aria-label="สถานะอื่น">' + I('more') + '</button></footer>';
  }
  /** ส่วนจัดการงาน — full: ผู้ดูแล/พนักงานสต๊อกสินค้า · ไม่ full: ควบคุมคุณภาพ (เปลี่ยนสถานะ/ตีกลับ) · ไม่มีการอนุมัติข้อยกเว้นรูปแล้ว (ต้องถ่ายทุกหมวดที่จำเป็น) */
  function mgrHtml(t, full) {
    var st = ST(), cancelled = t.status === st.CANCELLED, rows = [];
    if (!full) {
      if (!cancelled) rows.push('<div class="dp-mgr-row"><select class="select input" id="dpMSt" aria-label="สถานะ">' + D.cfg.workStatuses.map(function (s) { return '<option' + (s === t.status ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select>' +
        '<button class="btn" data-act="mgrStatus">เปลี่ยนสถานะ</button></div>');
      if (t.exceptionAt) rows.push('<div class="dp-banner warn">' + I('shield') + '<span>อนุมัติข้อยกเว้นรูปโดย ' + esc(t.exceptionBy) + ' · ' + esc(fmtDT(t.exceptionAt)) + '<br>' + esc(t.exceptionReason) + '</span></div>');
      if (!rows.length) return '';
      return '<section><div class="dp-sec-t"><h3>ตรวจคุณภาพ</h3><span class="muted small">ควบคุมคุณภาพ · ตีกลับงาน/ลบรูปที่ไม่ผ่านได้</span></div><div class="dp-mgr">' + rows.join('') + '</div></section>';
    }
    if (!cancelled) rows.push('<div class="dp-mgr-row"><select class="select input" id="dpMSt" aria-label="สถานะ">' + D.cfg.workStatuses.map(function (s) { return '<option' + (s === t.status ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select>' +
      '<button class="btn" data-act="mgrStatus">เปลี่ยนสถานะ</button></div>');
    if (cancelled) rows.push('<button class="btn block" data-act="reopen">' + I('undo') + ' เปิดงานนี้อีกครั้ง (ส่งให้ทุกคนช่วยกัน)</button>');
    if (t.exceptionAt) rows.push('<div class="dp-banner warn">' + I('shield') + '<span>อนุมัติข้อยกเว้นรูปโดย ' + esc(t.exceptionBy) + ' · ' + esc(fmtDT(t.exceptionAt)) + '<br>' + esc(t.exceptionReason) + '</span></div>');
    if (!cancelled) rows.push('<div class="dp-2"><button class="btn" data-act="edit">' + I('edit') + ' แก้ไขงาน</button><button class="btn danger-soft" data-act="cancel">' + I('ban') + ' ยกเลิกงาน</button></div>');
    return '<section><div class="dp-sec-t"><h3>การจัดการ</h3><span class="muted small">ผู้ดูแล / พนักงานสต๊อกสินค้า</span></div><div class="dp-mgr">' + rows.join('') + '</div></section>';
  }
  /** การจัดส่ง — งานที่แพ็กเสร็จแล้ว: ทุกคน (ยกเว้นพนักงานบัญชี) กด "จัดส่งแล้ว" ได้ · ยกเลิกได้โดยผู้ดูแลหรือคนที่กดเอง */
  function shipHtml(d, t) {
    if (t.status !== ST().PACKED) return '';
    var yes = isShipped(t);
    return '<section><div class="dp-sec-t"><h3>การจัดส่ง</h3></div>' +
      '<div class="dp-ship' + (yes ? ' yes' : '') + '">' + I('truck') + '<span>' + (yes
        ? '<b>จัดส่งแล้ว</b> · ' + esc(t.shippedBy) + ' · ' + esc(fmtDT(t.shippedAt))
        : '<b>ยังไม่จัดส่ง</b> · แพ็กเสร็จ ' + esc(fmtDT(t.packedAt))) + '</span></div>' +
      (d.canShip ? '<button class="btn primary block" data-act="ship">' + I('truck') + ' บันทึกว่าจัดส่งแล้ว</button>' : '') +
      (d.canUnship ? '<button class="btn block" data-act="unship">' + I('undo') + ' ยกเลิกสถานะจัดส่ง</button>' : '') + '</section>';
  }
  /** เอกสารบัญชี (บิล / อินวอยซ์ …) — พนักงานบัญชีแนบได้หลายไฟล์ · แสดงประเภท ผู้แนบ และเวลาที่แนบ · ทุกคนเปิดดูได้ */
  function docsHtml(d, t) {
    var docs = d.docs || [];
    if (!docs.length && !d.canDoc && !d.canMsg && !noDoc(t)) return '';
    var locked = t.status === ST().PACKED && isShipped(t) && canDocRole();
    return '<section id="dpDocs"><div class="dp-sec-t"><h3>เอกสารบัญชี' + (docs.length ? ' · ' + docs.length : '') + '</h3>' +
      '<span class="dp-sec-a">' + (d.canMsg ? '<button class="btn sm" data-act="msg">' + I('note') + ' ส่งข้อความ</button>' : '') +
      (d.canDoc ? '<button class="btn sm primary" data-act="adddoc">' + I('clip') + ' แนบเอกสาร</button>' : '') + '</span></div>' +
      noDocHtml(t, true) +
      (d.canDoc && noDoc(t) ? '<button class="btn block" data-act="docattach">' + I('undo') + ' ยกเลิก "ไม่แนบ" · จะแนบบิลไปกับสินค้า</button>' : '') +
      (d.canDoc && !noDoc(t) && !docs.length ? '<button class="btn block" data-act="nodoc">' + I('file') + ' ไม่แนบเอกสาร · ส่งบิลแยกกับสินค้า</button>' : '') +
      (locked ? '<p class="muted small">' + I('lock') + ' จัดส่งแล้ว — แนบ ลบ หรือแก้ไขเอกสารบัญชีของงานนี้ไม่ได้</p>' : '') +
      (docs.length ? '<div class="dp-files">' + docs.map(function (f) {
        return '<div class="dp-file">' + fileBadge(f.name, f.mime) + '<span class="dp-fn"><b><span class="dp-dtype">' + esc(f.docType || 'เอกสาร') + '</span> ' + esc(f.name) + '</b>' +
          '<small>แนบโดย ' + esc(f.uploadedByName) + ' · ' + esc(fmtDT(f.uploadedAt)) + ' · ' + fmtSize(f.size) + '</small></span>' +
          '<button class="btn sm" data-fopen="' + esc(f.id) + '">' + I('external') + ' เปิด</button>' +
          '<button class="icon-btn" data-fdown="' + esc(f.id) + '" title="ดาวน์โหลด" aria-label="ดาวน์โหลด">' + I('download') + '</button>' +
          (f.canDelete ? '<button class="icon-btn" data-fdel="' + esc(f.id) + '" title="ลบไฟล์" aria-label="ลบไฟล์">' + I('trash') + '</button>' : '') + '</div>';
      }).join('') + '</div>' : noDoc(t) ? '' : '<p class="muted small">' + (d.canDoc ? 'ยังไม่มีเอกสาร — แนบบิล / อินวอยซ์ / ใบเสร็จได้ครั้งละหลายไฟล์ ระบบบันทึกผู้แนบและเวลาให้อัตโนมัติ' : 'ยังไม่มีเอกสารบัญชี') + '</p>') +
      '</section>';
  }
  /** สินค้าที่ใช้แพ็กงานนี้ (จากบันทึกการใช้สินค้า) */
  function usageHtml(d, t) {
    var list = d.usage || [], st = ST();
    var can = t.status !== st.CANCELLED && t.status !== st.WAITING && !isAcct();
    var acct = isAcct();
    if (!list.length && !can && !acct) return '';
    var active = list.filter(function (u) { return u.status !== 'ยกเลิก'; });
    return '<section id="dpUse"><div class="dp-sec-t"><h3>สินค้าที่ใช้แพ็ก' + (active.length ? ' · ' + active.length : '') + '</h3>' +
      (can ? '<button class="btn sm" data-act="usage">' + I('plus') + ' บันทึกสินค้าที่ใช้</button>' : '') + '</div>' +
      (acct ? useSumHtml(active) : '') +
      (acct && !list.length ? '<p class="muted small">พนักงานแพ็กยังไม่ได้บันทึกสินค้าที่ใช้ของงานนี้ — ส่งข้อความถามได้จากหัวข้อเอกสารบัญชี</p></section>' : '') +
      (acct && !list.length ? '' :
      (list.length ? '<div class="dp-use">' + list.map(function (u) {
        return '<div class="dp-use-r' + (u.status === 'ยกเลิก' ? ' void' : '') + '"><div class="grow"><b>' + esc(u.name) + '</b>' +
          '<div class="muted small"><span class="mono">' + esc(u.code) + '</span>' + (u.lot ? ' · Lot <span class="mono">' + esc(u.lot) + '</span>' : '') + ' · ' + esc(u.empName) + ' · ' + esc(fmtDT(u.at)) + '</div></div>' +
          '<span class="num nowrap">' + kQty(u) + '</span>' + usagePill(u.status) + '</div>';
      }).join('') + '</div>' : '<p class="muted small">ยังไม่มีบันทึก — บันทึกสินค้าที่หยิบมาแพ็ก ให้ผู้ตัดสต๊อกตรวจย้อนหลังได้</p>') + '</section>');
  }
  /** สรุปสำหรับเปิดบิล / อินวอยซ์ (พนักงานบัญชี): รวมตามสินค้า + ลอต + หน่วย · ใช้ไป − เพิ่มคืน · ไม่นับรายการที่ลบแล้ว */
  function useSumHtml(active) {
    var g = {}, order = [];
    active.forEach(function (u) {
      var k = [u.code, u.lot, u.unit].join('|');
      if (!g[k]) { g[k] = { code: u.code, name: u.name, lot: u.lot, unit: u.unit, qty: 0 }; order.push(k); }
      g[k].qty += (u.kind === 'ADD' ? -1 : 1) * (Number(u.qty) || 0);
    });
    var rows = order.map(function (k) { return g[k]; }).filter(function (x) { return Math.abs(x.qty) > 1e-9; });
    if (!rows.length) return '';
    return '<div class="dp-usum"><div class="dp-usum-h">' + I('file') + ' สรุปสำหรับเปิดบิล / อินวอยซ์</div>' +
      '<table><thead><tr><th>สินค้า</th><th>Lot</th><th class="r">จำนวน</th></tr></thead><tbody>' +
      rows.map(function (x) {
        return '<tr><td><b>' + esc(x.name) + '</b><div class="mono muted small">' + esc(x.code) + '</div></td><td class="mono">' + esc(x.lot || '–') + '</td>' +
          '<td class="r nowrap"><b>' + U.num(Math.round(x.qty * 1000) / 1000) + '</b> ' + esc(x.unit) + '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<p class="muted small">รวมจากบันทึกการใช้สินค้าของพนักงานแพ็ก (หักรายการเพิ่มคืน · ไม่รวมรายการที่ลบแล้ว) — รายละเอียดแต่ละรายการอยู่ด้านล่าง</p></div>';
  }
  /** จำนวนพร้อมเครื่องหมาย: ใช้ = −, เพิ่ม = + */
  function kQty(u) { var a = u.kind === 'ADD'; return '<b class="du-k ' + (a ? 'add' : 'use') + '">' + (a ? '+' : '−') + U.num(u.qty) + '</b> ' + esc(u.unit); }
  function usagePill(s) { return '<span class="pill nodot ' + (s === 'ตรวจแล้ว' ? 'in' : s === 'ยกเลิก' ? 'out' : 'low') + '">' + esc(s === 'ยกเลิก' ? 'ลบแล้ว' : s) + '</span>'; }
  /** ไฟล์แนบจากผู้สั่งงาน — มีไฟล์: แสดงบนสุดของรายละเอียด รูปใหญ่ชัด · ยังไม่มี: ช่องแนบเล็ก ๆ ด้านล่าง */
  function filesHtml(d) {
    var files = d.files || [];
    if (!files.length && !d.canAttach) return '';
    var imgs = files.filter(function (f) { return f.isImage; }), docs = files.filter(function (f) { return !f.isImage; });
    var top = files.length > 0;
    return '<section class="' + (top ? 'dp-att-top' : '') + '"><div class="dp-sec-t"><h3>' + (top ? I('clip') + ' ' : '') + 'ไฟล์แนบจากผู้สั่งงาน' + (files.length ? ' · ' + files.length : '') + '</h3>' +
      (d.canAttach ? '<button class="btn sm" data-act="addfile">' + I('clip') + ' แนบเพิ่ม</button>' : '') + '</div>' +
      (files.length ? '' : '<p class="muted small">ยังไม่มีไฟล์แนบ</p>') +
      (imgs.length ? '<div class="dp-att-imgs n' + Math.min(imgs.length, 3) + '">' + imgs.map(function (f) {
        var src = (D.fileCache[f.id] && D.fileCache[f.id].data) || D.thumbs[f.id];
        return '<button class="dp-att-im" data-vatt="' + esc(f.id) + '" title="' + esc(f.name) + '" aria-label="ดูรูปเต็ม ' + esc(f.name) + '"><img data-pid="' + esc(f.id) + '" data-att="1" alt=""' + (src ? ' class="ld" src="' + src + '"' : '') + '>' +
          '<span class="dp-att-zoom">' + I('search') + ' แตะเพื่อดูเต็ม</span></button>';
      }).join('') + '</div>' : '') +
      (docs.length ? '<div class="dp-files">' + docs.map(function (f) {
        return '<div class="dp-file">' + fileBadge(f.name, f.mime) + '<span class="dp-fn"><b>' + esc(f.name) + '</b><small>' + fmtSize(f.size) + ' · ' + esc(f.uploadedByName) + '</small></span>' +
          '<button class="btn sm" data-fopen="' + esc(f.id) + '">' + I('external') + ' เปิด</button>' +
          '<button class="icon-btn" data-fdown="' + esc(f.id) + '" title="ดาวน์โหลด" aria-label="ดาวน์โหลด">' + I('download') + '</button>' +
          (f.canDelete ? '<button class="icon-btn" data-fdel="' + esc(f.id) + '" title="ลบไฟล์" aria-label="ลบไฟล์">' + I('trash') + '</button>' : '') + '</div>';
      }).join('') + '</div>' : '') + '</section>';
  }
  function photosHtml(d) {
    var req = D.cfg.required, counts = {};
    d.photos.forEach(function (p) { counts[p.category] = (counts[p.category] || 0) + 1; });
    var have = req.filter(function (c) { return counts[c]; }).length;
    return '<div class="dp-sec-t"><h3>รูปหลักฐาน</h3><span class="muted small num">' + d.photos.length + ' รูป</span></div>' +
      (req.length ? '<div class="dp-phsum"><div class="dp-phbar"><i style="width:' + Math.round(have / req.length * 100) + '%"></i></div><b>' + have + '/' + req.length + ' หมวดที่จำเป็น</b></div>' : '') +
      (d.canUpload && have < req.length ? '<div class="dp-phtip">' + I('camera') + '<span>ต้องถ่ายครบทุกหมวดที่จำเป็น — ถ้างานนี้ไม่มีส่วนนั้นให้ถ่าย ให้ถ่าย<b>ส่วนที่สำคัญของงานนี้</b>แทนในหมวดนั้น (เช่น ฉลาก ชื่อสินค้า เลข Lot)</span></div>' : '') +
      '<div class="dp-pcats">' + D.cfg.photoCats.map(function (c, i) {
        var photos = d.photos.filter(function (p) { return p.category === c; });
        var pend = dr.pending[c] || [], r = req.indexOf(c) >= 0, n = photos.length, up = dr.uploading[c];
        return '<div class="dp-pcat"><div class="dp-pcat-h"><span class="dp-st ' + (n ? 'ok' : r ? 'req' : 'opt') + '">' + (n ? I('check') : '') + '</span>' +
          '<span class="dp-pcat-n">' + esc(c) + (r ? (n ? '' : '<small class="req">จำเป็น</small>') : '<small>ไม่บังคับ</small>') + (n ? ' <span class="muted num">· ' + n + '</span>' : '') + '</span>' +
          (d.canUpload ? '<span class="dp-pcat-a"><button class="icon-btn" data-pick="' + i + '" data-cam="1" title="ถ่ายรูป" aria-label="ถ่ายรูป ' + esc(c) + '">' + I('camera') + '</button>' +
            '<button class="icon-btn" data-pick="' + i + '" title="เลือกรูปจากเครื่อง" aria-label="เลือกรูป ' + esc(c) + '">' + I('image') + '</button></span>' : '') + '</div>' +
          (photos.length || pend.length ? '<div class="dp-thumbs">' + photos.map(function (p) {
            return '<button class="dp-th" data-view="' + esc(p.id) + '" title="' + esc(p.uploadedByName + ' · ' + fmtDT(p.uploadedAt)) + '"><img data-pid="' + esc(p.id) + '" alt=""' + (D.thumbs[p.id] ? ' class="ld" src="' + D.thumbs[p.id] + '"' : '') + '></button>';
          }).join('') + pend.map(function (x, j) {
            return '<div class="dp-th pend" data-pview="' + i + ':' + j + '"><img class="ld" src="' + x.thumb + '" alt="">' +
              (x.up ? '<span class="dp-th-sp"><span class="spinner"></span></span>' : '<button class="dp-th-x" data-prm="' + i + ':' + j + '" aria-label="เอาออก">' + I('x') + '</button>') + '</div>';
          }).join('') + '</div>' : '') +
          (pend.length && !up ? '<div class="dp-pend"><button class="btn sm" data-pclear="' + i + '">ยกเลิก</button><button class="btn sm primary" data-upload="' + i + '">' + I('upload') + ' อัปโหลด ' + pend.length + ' รูป</button></div>' : '') +
          '</div>';
      }).join('') + '</div>';
  }
  function timeline(log) {
    if (!log.length) return '<p class="muted small">ยังไม่มีประวัติ</p>';
    return '<div class="dp-tl">' + log.slice().reverse().map(function (l) {
      return '<div class="dp-tl-i"><span class="dp-tl-d ' + (l.to ? stCls(l.to) : '') + '"></span><div>' +
        '<div class="dp-tl-t"><b>' + esc(l.action) + '</b>' + (l.to ? ' <span class="muted">→</span> ' + esc(l.to) : '') + (l.assignee && l.action !== 'อนุมัติข้อยกเว้นรูปหลักฐาน' ? ' · ' + esc(l.assignee) : '') + '</div>' +
        '<div class="muted small">' + esc(l.actor) + ' · ' + esc(fmtDT(l.at)) + '</div>' +
        (l.detail ? '<div class="dp-tl-x">' + esc(l.detail) + '</div>' : '') + '</div></div>';
    }).join('') + '</div>';
  }
  /** รูปแนบด้านบนแสดงใหญ่ → โหลดรูปเต็ม (1600px) มาแทนรูปย่อให้คมชัด (สูงสุด 4 รูป · ใช้แคชเดิม) */
  function loadAttFull() {
    var id = dr && dr.d && dr.d.task.id;
    if (!id) return;
    U.$$('img[data-att]', dr.el).slice(0, 4).forEach(function (img) {
      var fid = img.getAttribute('data-pid'), c = D.fileCache[fid];
      if (c && c.data) return;
      fetchFile(fid).then(function (f) {
        if (!dr || dr.id !== id || !/^image\//.test(f.mime)) return;
        U.$$('img[data-att][data-pid="' + fid + '"]', dr.el).forEach(function (x) { x.onload = function () { x.classList.add('ld'); }; x.src = f.data; });
      }).catch(noop);
    });
  }
  function loadThumbs() {
    var d = dr && dr.d;
    if (!d) return;
    var need = d.photos.some(function (p) { return !D.thumbs[p.id]; }) || (d.files || []).some(function (f) { return f.isImage && !D.thumbs[f.id]; });
    if (!need) return;
    var id = d.task.id;
    D.call('getThumbs', { taskId: id }).then(function (m) {
      Object.assign(D.thumbs, m);
      if (!dr || dr.id !== id) return;
      U.$$('img[data-pid]', dr.el).forEach(function (img) { var u = D.thumbs[img.getAttribute('data-pid')]; if (u && !img.getAttribute('src')) { img.onload = function () { img.classList.add('ld'); }; img.src = u; } });
    }).catch(noop);
  }

  function onDrawerClick(e) {
    var el = e.target.closest('[data-act],[data-status],[data-pick],[data-upload],[data-pclear],[data-prm],[data-pview],[data-view],[data-vatt],[data-fopen],[data-fdown],[data-fdel]');
    if (!el || !dr) return;
    var a = el.getAttribute('data-act');
    if (a === 'close') return closeDrawer();
    var d = dr.d; if (!d) return;
    var t = d.task, cats = D.cfg.photoCats, ds = el.dataset;
    if (ds.vatt) return viewer.attachments(ds.vatt);
    if (ds.fopen) return openFile(ds.fopen, false);
    if (ds.fdown) return openFile(ds.fdown, true);
    if (ds.fdel) return deleteFile(ds.fdel);
    if (ds.prm) { e.stopPropagation(); var pr = ds.prm.split(':').map(Number); dr.pending[cats[pr[0]]].splice(pr[1], 1); return renderDetail(); }
    if (ds.pview) { var pv = ds.pview.split(':').map(Number); var x = dr.pending[cats[pv[0]]][pv[1]]; return viewer.single(x.full, cats[pv[0]], 'ตัวอย่างก่อนอัปโหลด'); }
    if (ds.view) return viewer.photos(ds.view);
    if (ds.pick !== undefined) return pickPhotos(cats[+ds.pick], !!ds.cam);
    if (ds.pclear !== undefined) { delete dr.pending[cats[+ds.pclear]]; return renderDetail(); }
    if (ds.upload !== undefined) return uploadPending(cats[+ds.upload]);
    if (ds.status) return setStatus(ds.status, el);
    switch (a) {
      case 'copy': return copyText(t.rawText);
      case 'copyaddr': return copyText(t.customerAddress || '');
      case 'accept': return accept(t.id, el);
      case 'more': return moreStatus();
      case 'mgrStatus': return setStatus(U.$('#dpMSt', dr.el).value, el);
      case 'reopen': return reopen(el);
      case 'usage': closeDrawer(); location.hash = '#/dispatch-usage?for=' + encodeURIComponent(t.id) + '&company=' + encodeURIComponent(t.company); return;
      case 'ship': return setShip(true);
      case 'unship': return setShip(false);
      case 'edit': return editTask();
      case 'cancel': return cancelTask();
      case 'addfile': return addTaskFiles();
      case 'adddoc': return addDocs();
      case 'msg': return sendMsg();
      case 'nodoc': return setNoDoc(true);
      case 'docattach': return setNoDoc(false);
    }
  }
  function copyText(s) {
    var done = function () { App.ui.toast('คัดลอกข้อความแล้ว', 'ok', 1800); };
    var fallback = function () {
      var ta = document.createElement('textarea'); ta.value = s; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { App.ui.toast('คัดลอกไม่สำเร็จ', 'err'); }
      ta.remove();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(s).then(done, fallback); else fallback();
  }
  function moreStatus() {
    var t = dr.d.task, st = ST(), nx = resumeTarget(t, dr.d.log);
    var icon = function (s) { return s === st.PROBLEM ? 'alert' : s === st.PAUSED ? 'pause' : s === st.PACKED ? 'checkCircle' : 'chevronRight'; };
    menu('เปลี่ยนสถานะ', D.cfg.workStatuses.filter(function (s) { return s !== t.status && (!nx || s !== nx.status); })
      .map(function (s) { return { label: s, value: s, icon: icon(s), danger: s === st.PROBLEM }; }))
      .then(function (v) { if (v) setStatus(v); });
  }
  function setStatus(status, btn) {
    var d = dr.d, t = d.task, st = ST(), id = t.id;
    // ยกเลิก/ทำไม่สำเร็จ → คืนค่าในรายการเลือกสถานะให้ตรงกับสถานะจริง
    var resetSel = function () { var s = dr && dr.id === id && U.$('#dpMSt', dr.el); if (s) s.value = t.status; };
    if (status === t.status) return App.ui.toast('สถานะเป็น "' + status + '" อยู่แล้ว', 'info');
    var ask = Promise.resolve('');
    if (status === st.PROBLEM) ask = askText('แจ้งปัญหาให้ผู้สั่งงานและ QC ทราบ', 'รายละเอียดปัญหา', { required: true, placeholder: 'เช่น สินค้าไม่พอ · ของชำรุด · ที่อยู่ไม่ชัดเจน', okText: 'แจ้งปัญหา', cls: 'danger' });
    else if (status === st.PAUSED) ask = askText('พักงานชั่วคราว', 'เหตุผล', { placeholder: 'เช่น รอสินค้าเข้า · พักเที่ยง', okText: 'พักงาน' });
    else if (status === st.PACKED) {
      if (t.missing.length && !t.exceptionAt) {
        return App.ui.confirm({
          title: 'ยังปิดงานไม่ได้', okText: 'เข้าใจแล้ว', cancelText: 'ปิด',
          body: '<div class="muted">ต้องแนบรูปหลักฐานให้ครบก่อนกด "แพ็กเสร็จแล้ว"</div><div class="dp-banner warn" style="margin-top:12px">' + I('camera') + '<span>ยังขาด: <b>' + esc(t.missing.join(', ')) + '</b></span></div>' +
            '<div class="muted small" style="margin-top:10px">ถ้างานนี้ไม่มีส่วนนั้นให้ถ่าย (เช่น ซองไม่มีวันหมดอายุ) ให้ถ่าย<b>ส่วนที่สำคัญของงานนี้</b>แทนในหมวดเดียวกัน เช่น ฉลาก ชื่อสินค้า หรือเลข Lot</div>'
        }).then(resetSel);
      }
      ask = App.ui.confirm({ title: 'ยืนยันแพ็กเสร็จแล้ว?', okText: I('checkCircle') + ' แพ็กเสร็จแล้ว', okClass: 'success',
        body: '<div class="muted">หลังยืนยัน พนักงานจะแก้ไขสถานะเองไม่ได้<br>"แพ็กเสร็จแล้ว" ไม่ใช่ "จัดส่งแล้ว" — การจัดส่งเป็นขั้นตอนแยก</div>' }).then(function (y) { return y ? '' : null; });
    }
    ask.then(function (note) {
      if (note === null) return resetSel();
      if (!dr || dr.id !== id) return;
      act('updateStatus', { taskId: id, status: status, note: note, version: t.version }, status, btn).then(function (r) { if (!r) resetSel(); });
    });
  }
  /** เปิดงานที่ยกเลิกแล้วอีกครั้ง → กลับเป็น "รอรับงาน" ให้ทุกคนช่วยกัน */
  function reopen(btn) {
    var t = dr.d.task;
    askText('เปิดงานนี้อีกครั้ง', 'เหตุผล', { sub: 'สถานะจะกลับเป็น "รอรับงาน" และแจ้งพนักงานแพ็กทุกคน', okText: 'เปิดงาน' }).then(function (reason) {
      if (reason === null) return;
      act('reassignTask', { taskId: t.id, assigneeId: '', reason: reason, version: t.version }, 'เปิดงานอีกครั้งแล้ว — ทุกคนช่วยกันรับผิดชอบ', btn);
    });
  }
  function setShip(shipped) {
    var t = dr.d.task;
    App.ui.confirm({ title: shipped ? 'บันทึกว่าจัดส่งแล้ว?' : 'ยกเลิกสถานะจัดส่ง?', body: '<div class="muted">ขั้นตอนจัดส่งแยกจากสถานะการแพ็ก</div>' })
      .then(function (y) { if (y) act('setShipping', { taskId: t.id, shipped: shipped, version: t.version }, shipped ? 'บันทึกการจัดส่งแล้ว' : 'ยกเลิกสถานะจัดส่งแล้ว'); });
  }
  function cancelTask() {
    var t = dr.d.task;
    askText('ยกเลิกงานนี้?', 'เหตุผลการยกเลิก', { required: true, okText: 'ยกเลิกงาน', cls: 'danger' })
      .then(function (r) { if (r !== null) act('cancelTask', { taskId: t.id, reason: r, version: t.version }, 'ยกเลิกงานแล้ว'); });
  }
  function editTask() {
    var t = dr.d.task;
    App.ui.modal({
      title: 'แก้ไขงาน', subtitle: esc(t.id), sticky: true, wide: true,
      body: '<div class="dp-2"><div class="field"><label for="dpECo">บริษัท</label><select class="select input" id="dpECo">' + (t.company ? '' : '<option value="">— ไม่ระบุ —</option>') +
        D.cfg.companies.map(function (c) { return '<option' + (c === t.company ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="dpEPr">ความสำคัญ</label><select class="select input" id="dpEPr">' + D.cfg.priorities.map(function (p) { return '<option' + (p === t.priority ? ' selected' : '') + '>' + esc(p) + '</option>'; }).join('') + '</select></div></div>' +
        '<div class="dp-2 dp-2w"><div class="field"><label for="dpECu">ลูกค้า</label><div class="prod-pick"><input class="input" id="dpECu" maxlength="200" autocomplete="off" placeholder="พิมพ์รหัสหรือชื่อลูกค้าเพื่อค้นหา" value="' +
        esc(t.customerName ? (t.customerCode ? t.customerCode + ' · ' : '') + t.customerName : '') + '"><div class="dropdown hidden" id="dpECuDrop"></div></div></div>' +
        '<div class="field"><label for="dpESp">พนักงานขาย</label><select class="select input" id="dpESp">' + App.ui.salesOptions(t.salesPerson || '', '— ไม่ระบุ —', salesList()) + '</select></div></div>' +
        '<div class="field"><label for="dpEAd">ที่อยู่จัดส่ง <span class="muted">(ไม่บังคับ)</span></label><textarea class="input" id="dpEAd" rows="3" maxlength="500">' + esc(t.customerAddress || '') + '</textarea></div>' +
        '<div class="field"><label for="dpETx">ข้อความจาก LINE</label><textarea class="input dp-ask" id="dpETx" rows="9">' + esc(t.rawText) + '</textarea></div>' +
        '<div class="dp-2"><div class="field"><label for="dpEDue">วันครบกำหนด</label><input class="input" type="date" id="dpEDue" value="' + esc(t.dueDate) + '"></div>' +
        '<div class="field"><label for="dpENote">หมายเหตุ</label><input class="input" id="dpENote" value="' + esc(t.note) + '"></div></div><div class="dp-err" id="dpEErr"></div>',
      foot: '<button class="btn" data-close>ยกเลิก</button><button class="btn primary" data-ok>บันทึก</button>',
      onOpen: function (m) {
        var cuIn = m.el.querySelector('#dpECu');
        var cu = App.ui.partnerSearch(cuIn, m.el.querySelector('#dpECuDrop'), { kind: function () { return 'CUSTOMER'; }, load: D.partners });
        m.el.querySelector('[data-ok]').onclick = function () {
          var raw = m.el.querySelector('#dpETx').value;
          if (!raw.trim()) { m.el.querySelector('#dpEErr').textContent = 'ข้อความต้องไม่ว่าง'; return; }
          var c = cu.get();
          // ไม่ได้แก้ช่องลูกค้า (ยังเป็นค่าเดิมที่แสดง) → คงรหัส/ชื่อเดิม
          if (!c.partner && t.customerCode && c.name === t.customerCode + ' · ' + t.customerName) c = { code: t.customerCode, name: t.customerName };
          if (!c.name) { m.el.querySelector('#dpEErr').textContent = 'กรุณาระบุลูกค้า'; cuIn.focus(); return; }
          var p = { taskId: t.id, rawText: raw, priority: m.el.querySelector('#dpEPr').value, dueDate: m.el.querySelector('#dpEDue').value, note: m.el.querySelector('#dpENote').value.trim(), version: t.version,
            customerCode: c.code, customerName: c.name };
          var co = m.el.querySelector('#dpECo').value; if (co) p.company = co;
          var sp = m.el.querySelector('#dpESp').value; if (sp !== (t.salesPerson || '')) p.salesPerson = sp;
          var ad = m.el.querySelector('#dpEAd').value.trim(); if (ad !== (t.customerAddress || '')) p.address = ad;
          m.close(true);
          act('editTask', p, 'บันทึกการแก้ไขแล้ว');
        };
      }
    });
  }

  /* ---------------- attachments ---------------- */
  function fetchFile(id) {
    if (D.fileCache[id]) return Promise.resolve(D.fileCache[id]);
    return D.call('getAttachment', { fileId: id }, { timeout: 120000 }).then(function (f) {
      var bin = atob(f.data.split(',')[1]), arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      var url = URL.createObjectURL(new Blob([arr], { type: f.mime || 'application/octet-stream' }));
      return (D.fileCache[id] = { name: f.name, mime: f.mime, url: url, data: f.data });
    });
  }
  function download(url, name) { var a = document.createElement('a'); a.href = url; a.download = name || 'ไฟล์แนบ'; document.body.appendChild(a); a.click(); a.remove(); }
  function openFile(id, forceDown) {
    App.ui.toast('กำลังเปิดไฟล์…', 'info', 1500);
    fetchFile(id).then(function (f) {
      if (!forceDown && /^image\//.test(f.mime)) return viewer.single(f.data, f.name, 'ไฟล์แนบจากผู้สั่งงาน');
      if (!forceDown && /^(application\/pdf|text\/)/.test(f.mime) && window.open(f.url, '_blank')) return;
      download(f.url, f.name);
    }).catch(function (e) { App.ui.toast(e.message, 'err'); });
  }
  function addTaskFiles() {
    var id = dr.d.task.id;
    pick(function (list) {
      var prepared = [], chain = Promise.resolve();
      list.forEach(function (f) { chain = chain.then(function () { return prepFile(f); }).then(function (x) { prepared.push(x); }, function (e) { App.ui.toast(e.message, 'err'); }); });
      chain.then(function () {
        if (!prepared.length) return;
        App.ui.toast('กำลังแนบ ' + prepared.length + ' ไฟล์…', 'info', 2500);
        return uploadFiles(id, prepared).then(function (r) {
          if (r.done) App.ui.toast('แนบไฟล์แล้ว ' + r.done + ' ไฟล์', 'ok');
          delete D.dcache[id];
          if (dr && dr.id === id) D.open(id);
        });
      });
    }, {});
  }
  /** แนบเอกสารบัญชี: เลือกไฟล์ (ได้หลายไฟล์) → เลือกประเภทเอกสาร + ข้อความถึงพนักงานแพ็ก (ไม่บังคับ) → อัปโหลด */
  function addDocs() {
    var t = dr.d.task, id = t.id;
    pick(function (list) {
      var types = (D.cfg.docTypes && D.cfg.docTypes.length) ? D.cfg.docTypes : ['บิล', 'อินวอยซ์', 'อื่น ๆ'];
      var val = null;
      App.ui.modal({
        title: 'แนบเอกสารบัญชี', subtitle: list.length + ' ไฟล์ · ' + (t.customerName || 'งาน ' + id), sticky: true,
        body: '<div class="dp-files">' + list.map(function (f) { return '<div class="dp-file">' + fileBadge(f.name, f.type) + '<span class="dp-fn"><b>' + esc(f.name) + '</b><small>' + fmtSize(f.size) + '</small></span></div>'; }).join('') + '</div>' +
          '<div class="field" style="margin-top:12px"><label for="dpDocType">ประเภทเอกสาร</label><select class="select input" id="dpDocType">' +
          types.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('') + '</select></div>' +
          '<div class="field"><label for="dpDocMsg">ข้อความถึงพนักงานแพ็ก <span class="muted">(ไม่บังคับ)</span></label>' +
          '<textarea class="input dp-ask" id="dpDocMsg" rows="3" maxlength="1000" placeholder="เช่น แนบอินวอยซ์แล้ว ใส่ซองไปกับสินค้าด้วย"></textarea></div>' +
          '<p class="muted small">ระบบบันทึกชื่อผู้แนบและเวลาที่แนบให้อัตโนมัติ</p>',
        foot: '<button class="btn" data-close>ยกเลิก</button><button class="btn primary" data-ok>' + I('upload') + ' แนบ ' + list.length + ' ไฟล์</button>',
        onOpen: function (m) {
          m.el.querySelector('[data-ok]').onclick = function () {
            val = { type: m.el.querySelector('#dpDocType').value, text: m.el.querySelector('#dpDocMsg').value.trim() };
            m.close(true);
          };
        },
        onClose: function () {
          if (!val) return;
          var prepared = [], chain = Promise.resolve();
          list.forEach(function (f) { chain = chain.then(function () { return prepFile(f); }).then(function (x) { prepared.push(x); }, function (e) { App.ui.toast(e.message, 'err'); }); });
          chain.then(function () {
            if (!prepared.length) return;
            App.ui.toast('กำลังแนบ ' + prepared.length + ' ไฟล์…', 'info', 2500);
            return uploadFiles(id, prepared, null, { kind: 'ACCT', docType: val.type }).then(function (r) {
              if (r.done) App.ui.toast('แนบ' + val.type + 'แล้ว ' + r.done + ' ไฟล์', 'ok');
              delete D.dcache[id];
              var next = val.text && r.done
                ? D.call('postMessage', { taskId: id, text: val.text, requestId: U.uuid() }).then(function (d) { patchList(d.task); return d; }, function (e) { App.ui.toast('ส่งข้อความไม่สำเร็จ: ' + e.message, 'err', 7000); })
                : Promise.resolve();
              return next.then(function () { D.loadMine().catch(noop); if (dr && dr.id === id) D.open(id); });
            });
          });
        }
      });
    }, {});
  }
  /** เลือก "ไม่แนบเอกสารไปกับสินค้า" (ส่งบิลแยก) หรือยกเลิกตัวเลือกนี้ */
  function setNoDoc(none) {
    var t = dr.d.task;
    var ask = none
      ? askText('ไม่แนบเอกสารไปกับสินค้า', 'เหตุผล / หมายเหตุ', { okText: 'ยืนยัน ไม่แนบ', placeholder: 'เช่น ส่งบิลทางอีเมล / ส่งไปรษณีย์แยก',
          sub: 'พนักงานแพ็กจะเห็นว่า "ไม่ต้องแนบบิลไปกับสินค้า" และได้รับแจ้งเตือน' })
      : App.ui.confirm({ title: 'ยกเลิก "ไม่แนบเอกสาร"?', body: '<div class="muted">กลับไปเป็นแนบบิลไปกับสินค้า — แนบเอกสารได้ตามปกติ</div>', okText: 'ยกเลิกตัวเลือก' })
          .then(function (y) { return y ? '' : null; });
    ask.then(function (note) {
      if (note === null || note === undefined) return;
      act('setDocMode', { taskId: t.id, none: none, note: note, version: t.version, requestId: U.uuid() },
        none ? 'บันทึกแล้ว · ไม่แนบเอกสารไปกับสินค้า' : 'ยกเลิกแล้ว · แนบเอกสารได้ตามปกติ');
    });
  }
  /** ส่งข้อความถึงพนักงานแพ็ก (พนักงานบัญชี / ผู้ดูแล) — แสดงบนการ์ดงาน + แจ้งเตือนผู้ที่ทำงานนี้ */
  function sendMsg() {
    var t = dr.d.task;
    askText('ส่งข้อความถึงพนักงานแพ็ก', 'ข้อความ', { required: true, okText: 'ส่งข้อความ', value: '', placeholder: 'เช่น บิลแนบแล้ว / รอใบกำกับภาษีก่อนส่งของ',
      sub: 'แสดงบนการ์ดงานให้ทุกคนเห็น และแจ้งเตือนคนที่ทำงานนี้' })
      .then(function (text) {
        if (!text) return;
        if (text.length > 1000) return App.ui.toast('ข้อความยาวเกิน 1,000 ตัวอักษร', 'err');
        act('postMessage', { taskId: t.id, text: text, version: t.version, requestId: U.uuid() }, 'ส่งข้อความแล้ว');
      });
  }
  function deleteFile(id) {
    var f = (dr.d.files || []).concat(dr.d.docs || []).filter(function (x) { return x.id === id; })[0];
    if (!f) return;
    App.ui.confirm({ title: 'ลบไฟล์แนบนี้?', body: '<div class="muted">' + esc(f.name) + '<br>ไฟล์จะย้ายไปถังขยะของ Drive (ประวัติยังบันทึกไว้)</div>', okText: 'ลบไฟล์', okClass: 'danger' }).then(function (y) {
      if (!y) return;
      D.call('deleteAttachment', { fileId: id }).then(function () {
        if (!dr) return;
        dr.d.files = dr.d.files.filter(function (x) { return x.id !== id; });
        dr.d.docs = (dr.d.docs || []).filter(function (x) { return x.id !== id; });
        dr.d.task.docCount = dr.d.docs.length;
        dr.d.task.attachCount = dr.d.files.length;
        viewer.close(); renderDetail(); patchList(dr.d.task); delete D.dcache[dr.id];
        App.ui.toast('ลบไฟล์แล้ว', 'ok');
      }, function (e) { App.ui.toast(e.message, 'err'); });
    });
  }

  /* ---------------- evidence photos ---------------- */
  function pickPhotos(cat, camera) {
    var id = dr.id;
    pick(function (files) {
      var chain = Promise.resolve();
      files.forEach(function (f) {
        chain = chain.then(function () { return Promise.all([resizeImage(f, 1600, 0.82), resizeImage(f, 360, 0.72)]); }).then(function (r) {
          if (!dr || dr.id !== id) return;
          (dr.pending[cat] = dr.pending[cat] || []).push({ full: r[0], thumb: r[1], rid: U.uuid() });
          renderDetail();
        }, function (e) { App.ui.toast(e.message, 'err'); });
      });
    }, { image: true, camera: camera });
  }
  /** อัปโหลดพร้อมกัน 2 รูป */
  function uploadPending(cat) {
    if (!dr || dr.uploading[cat]) return;
    var list = dr.pending[cat] || [];
    if (!list.length) return;
    var x0 = dr, taskId = dr.id, ok = 0;
    x0.uploading[cat] = true;
    list.forEach(function (x) { x.up = true; });
    renderDetail();
    var queue = list.slice();
    function worker() {
      if (!queue.length) return Promise.resolve();
      var x = queue.shift();
      return D.call('uploadPhoto', { taskId: taskId, category: cat, data: x.full, thumb: x.thumb, requestId: x.rid }, { timeout: 120000 }).then(function (photo) {
        ok++;
        D.thumbs[photo.id] = x.thumb; D.full[photo.id] = x.full;
        var i = list.indexOf(x); if (i >= 0) list.splice(i, 1);
        if (dr === x0 && dr.d) {
          dr.d.photos.push(photo);
          dr.d.task.missing = dr.d.task.missing.filter(function (c) { return c !== cat; });
          renderDetail();
        }
      }, function (e) { x.up = false; App.ui.toast('อัปโหลดไม่สำเร็จ: ' + e.message, 'err', 6000); }).then(worker);
    }
    Promise.all([worker(), worker()]).then(function () {
      x0.uploading[cat] = false;
      if (!list.length) delete x0.pending[cat];
      if (ok) {
        App.ui.toast('อัปโหลด ' + ok + ' รูปแล้ว · ' + cat, 'ok');
        delete D.dcache[taskId];
        if (dr === x0 && dr.d) patchList(dr.d.task);
      }
      if (dr === x0) renderDetail();
    });
  }

  /* ---------------- image viewer ---------------- */
  var viewer = (function () {
    var v = null, el = null;
    function ensure() {
      if (el) return el;
      el = U.h('<div class="dp-viewer hidden" role="dialog" aria-label="ดูรูป"><div class="dp-v-top"><div class="dp-v-cap" id="dpVCap"></div>' +
        '<button class="icon-btn" data-v="close" aria-label="ปิด">' + I('x') + '</button></div>' +
        '<div class="dp-v-stage"><button class="dp-v-arr l" data-v="prev" aria-label="ก่อนหน้า">' + I('chevronLeft') + '</button><img id="dpVImg" alt="">' +
        '<span class="dp-v-load" id="dpVLoad"><span class="spinner"></span></span><button class="dp-v-arr r" data-v="next" aria-label="ถัดไป">' + I('chevronRight') + '</button></div>' +
        '<div class="dp-v-act" id="dpVAct"></div></div>');
      document.body.appendChild(el);
      el.addEventListener('click', function (e) {
        var b = e.target.closest('[data-v]'); if (!b) { if (e.target === el || e.target.classList.contains('dp-v-stage')) close(); return; }
        var k = b.getAttribute('data-v');
        if (k === 'close') close();
        else if (k === 'prev' && v && v.idx > 0) { v.idx--; show(); }
        else if (k === 'next' && v && v.idx < v.list.length - 1) { v.idx++; show(); }
        else if (k === 'down') openFile(v.list[v.idx], true);
        else if (k === 'fdel') deleteFile(v.list[v.idx]);
        else if (k === 'del' || k === 'retake') removePhoto(k === 'retake');
      });
      var x0 = null;
      el.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
      el.addEventListener('touchend', function (e) {
        if (x0 == null || !v) return;
        var dx = e.changedTouches[0].clientX - x0; x0 = null;
        if (Math.abs(dx) > 60) { if (dx < 0 && v.idx < v.list.length - 1) { v.idx++; show(); } else if (dx > 0 && v.idx > 0) { v.idx--; show(); } }
      }, { passive: true });
      document.addEventListener('keydown', function (e) {
        if (!v || el.classList.contains('hidden')) return;
        if (e.key === 'ArrowLeft' && v.idx > 0) { v.idx--; show(); }
        if (e.key === 'ArrowRight' && v.idx < v.list.length - 1) { v.idx++; show(); }
      });
      return el;
    }
    function open(state) { ensure(); v = state; el.classList.remove('hidden'); show(); }
    function close() { if (!el) return; el.classList.add('hidden'); U.$('#dpVImg', el).removeAttribute('src'); v = null; }
    function arrows() { U.$('[data-v="prev"]', el).classList.toggle('hidden', !v.list.length || v.idx <= 0); U.$('[data-v="next"]', el).classList.toggle('hidden', !v.list.length || v.idx >= v.list.length - 1); }
    function show() {
      var img = U.$('#dpVImg', el), load = U.$('#dpVLoad', el), cap = U.$('#dpVCap', el), actEl = U.$('#dpVAct', el);
      arrows();
      if (v.kind === 'data') { img.src = v.src; load.classList.add('hidden'); cap.innerHTML = '<b>' + esc(v.title) + '</b><br>' + esc(v.sub || ''); actEl.innerHTML = ''; return; }
      var id = v.list[v.idx];
      if (v.kind === 'att') {
        var f = dr && (dr.d.files || []).filter(function (x) { return x.id === id; })[0];
        if (!f) return close();
        cap.innerHTML = '<b>' + esc(f.name) + '</b> <span class="num">' + (v.idx + 1) + '/' + v.list.length + '</span><br>ไฟล์แนบจาก ' + esc(f.uploadedByName) + ' · ' + esc(fmtDT(f.uploadedAt));
        actEl.innerHTML = '<button class="btn" data-v="down">' + I('download') + ' ดาวน์โหลด</button>' + (f.canDelete ? '<button class="btn" data-v="fdel">' + I('trash') + ' ลบไฟล์</button>' : '');
        img.src = D.thumbs[id] || ''; load.classList.remove('hidden');
        fetchFile(id).then(function (full) { if (v && v.list[v.idx] === id) img.src = full.data; }, function (e) { App.ui.toast(e.message, 'err'); })
          .then(function () { if (v && v.list[v.idx] === id) load.classList.add('hidden'); });
        return;
      }
      var p = dr && dr.d.photos.filter(function (x) { return x.id === id; })[0];
      if (!p) return close();
      cap.innerHTML = '<b>' + esc(p.category) + '</b> <span class="num">' + (v.idx + 1) + '/' + v.list.length + '</span><br>' + esc(p.uploadedByName) + ' · ' + esc(fmtDT(p.uploadedAt));
      actEl.innerHTML = p.canDelete ? '<button class="btn" data-v="del">' + I('trash') + ' ลบรูป</button>' + (dr.d.canUpload ? '<button class="btn primary" data-v="retake">' + I('camera') + ' ถ่ายใหม่</button>' : '') : '';
      img.src = D.full[id] || D.thumbs[id] || '';
      if (D.full[id]) { load.classList.add('hidden'); return; }
      load.classList.remove('hidden');
      D.call('getPhoto', { photoId: id }).then(function (url) { D.full[id] = url; if (v && v.list[v.idx] === id) img.src = url; }, function (e) { App.ui.toast(e.message, 'err'); })
        .then(function () { if (v && v.list[v.idx] === id) load.classList.add('hidden'); });
    }
    function removePhoto(retake) {
      var id = v.list[v.idx], p = dr.d.photos.filter(function (x) { return x.id === id; })[0];
      if (!p) return;
      App.ui.confirm({ title: retake ? 'ถ่ายรูปใหม่แทนรูปนี้?' : 'ลบรูปนี้?', body: '<div class="muted">หมวด ' + esc(p.category) + ' — รูปเดิมจะถูกลบ (ประวัติยังบันทึกไว้)</div>', okText: retake ? 'ลบแล้วถ่ายใหม่' : 'ลบรูป', okClass: 'danger' }).then(function (y) {
        if (!y) return;
        D.call('deletePhoto', { photoId: id }).then(function () {
          if (!dr) return;
          dr.d.photos = dr.d.photos.filter(function (x) { return x.id !== id; });
          if (!dr.d.photos.some(function (x) { return x.category === p.category; }) && D.cfg.required.indexOf(p.category) >= 0 && dr.d.task.missing.indexOf(p.category) < 0) dr.d.task.missing.push(p.category);
          close(); renderDetail(); patchList(dr.d.task); delete D.dcache[dr.id];
          App.ui.toast('ลบรูปแล้ว', 'ok');
          if (retake) pickPhotos(p.category, true);
        }, function (e) { App.ui.toast(e.message, 'err'); });
      });
    }
    return {
      isOpen: function () { return !!v && el && !el.classList.contains('hidden'); },
      close: close,
      single: function (src, title, sub) { open({ kind: 'data', list: [], idx: 0, src: src, title: title, sub: sub }); },
      photos: function (id) { var ps = dr.d.photos; open({ kind: 'photo', list: ps.map(function (p) { return p.id; }), idx: Math.max(0, ps.map(function (p) { return p.id; }).indexOf(id)) }); },
      attachments: function (id) { var fs = (dr.d.files || []).filter(function (f) { return f.isImage; }); open({ kind: 'att', list: fs.map(function (f) { return f.id; }), idx: Math.max(0, fs.map(function (f) { return f.id; }).indexOf(id)) }); }
    };
  })();
  // ปิดเฉพาะตัวดูรูป — หยุดไม่ให้ Esc เดียวกันไปปิดหน้ารายละเอียดงานต่อ
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && viewer.isOpen() && !document.querySelector('.overlay')) { e.stopImmediatePropagation(); viewer.close(); }
  });

  /* อัปเดตรายละเอียดที่เปิดอยู่ เมื่อมีคนอื่นเปลี่ยนงานนั้น */
  D.on('changed', function (events) {
    if (!dr || document.querySelector('.overlay') || Object.keys(dr.pending).length) return;
    if (!events.length || events.some(function (e) { return e.taskId === dr.id; })) {
      var id = dr.id;
      D.call('getTask', { taskId: id }).then(function (d) { if (dr && dr.id === id) showDetail(d); }).catch(noop);
    }
  });

  /* =====================================================================
     บันทึกการใช้สินค้า — พนักงานแพ็กบันทึกว่านำสินค้าอะไรมาแพ็ก ให้ผู้ตัดสต๊อกตรวจย้อนหลัง
     (บันทึกเพื่อตรวจสอบเท่านั้น ไม่ตัดสต๊อกอัตโนมัติ · ไม่ลบประวัติ ยกเลิกได้พร้อมเหตุผล)
     ===================================================================== */
  /** รายการสินค้า 1 บรรทัดในฟอร์ม (สร้างจากสินค้าที่เลือก/สแกนแล้วเท่านั้น — ไม่มีแถวว่าง) */
  /** co = บริษัทของสินค้า (ฟอร์มเลือก "ทุกบริษัท" ได้ → แต่ละรายการจำบริษัทของตัวเอง แล้วบันทึกแยกตามบริษัท) */
  function useItem(p, co) { return { co: p.company || co || '', code: p.code || '', name: p.name, unit: p.unit || '', lot: '', qty: '1', at: Date.now() }; }
  /** กุญแจจับคู่รายการ: บริษัท + (มีรหัส → ใช้รหัส · พิมพ์ชื่อเอง (ไม่มีในรายการสินค้า) → ใช้ชื่อ) */
  function useKey(x, co) { return (x.co || x.company || co || '') + '|' + (x.code ? 'c:' + x.code : 'n:' + String(x.name || '').replace(/\s+/g, ' ').trim().toLowerCase()); }
  /** สินค้าที่พิมพ์ชื่อเอง — ไม่สร้างรหัสสินค้า ไม่แตะ Product Master (บันทึกเป็นชื่ออย่างเดียว) */
  function freeProd(name) {
    var n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    return n.length >= 2 ? { code: '', name: n, unit: '' } : null;
  }
  function usagePage(view, params, offs) {
    // สถานะหน้าเก็บไว้ต่อผู้ใช้ — เปลี่ยนคนเข้าสู่ระบบแล้วต้องเริ่มใหม่ (ไม่ให้เห็นข้อมูล/สิทธิ์ของคนก่อน)
    if (D.use && (D.use.uid !== D.user.id || D.use.v !== 3)) D.use = null;
    var st = D.use || (D.use = {
      uid: D.user.id, v: 3, tab: 'form', company: 'ALL', taskId: '', note: '', items: [], req: null,
      f: { dateFrom: U.addDays(U.ymd(), -6), dateTo: U.ymd(), company: '', status: '', employeeId: '', q: '', src: '' }, data: null, sel: {}
    });
    if (params.for) { st.tab = 'form'; st.taskId = params.for; if (params.company) st.company = params.company; }
    if (!st.company) st.company = 'ALL';   // เริ่มที่ "ทุกบริษัท" — บริษัทตามสินค้าที่สแกน
    if (st.kind !== 'ADD') st.kind = 'USE';
    if (st.f.kind == null) st.f.kind = '';
    var mgr = isMgr();
    view.innerHTML = head('บันทึกการใช้สินค้า', 'สแกนสินค้า แล้วกดบันทึก') +
      '<div class="dp-tabs" id="duTabs" role="tablist"></div><div id="duBody"></div>';
    if (App.pages.scanner && App.pages.scanner.preload) App.pages.scanner.preload();   // โหลดตัวอ่าน Barcode ล่วงหน้า → กดสแกนแล้วเปิดเร็ว

    function tabs() {
      var alert = st.stock ? st.stock.low + st.stock.out : 0;
      // ลำดับแท็บ: บันทึกใหม่ → สต๊อกวัสดุ → ประวัติ (ประวัติเป็นบันทึกว่าใครใช้อะไร — ไม่มีขั้นตอนตรวจ)
      U.$('#duTabs', view).innerHTML = [['form', I('scan') + ' บันทึกใหม่', ''],
        ['stock', I('box') + ' <span class="tl-lg">สต๊อกวัสดุแพ็ก</span><span class="tl-sm">สต๊อกวัสดุ</span>', alert ? '<span class="num sk-tab-n" title="ต่ำกว่า Minimum / หมด">' + alert + '</span>' : ''],
        ['hist', I('history') + ' ประวัติ', '']].map(function (x) {
        return '<button role="tab" class="' + (st.tab === x[0] ? 'on' : '') + '" data-tab="' + x[0] + '">' + x[1] + ' ' + x[2] + '</button>';
      }).join('');
      syncScanBtn();
    }
    function draw() { tabs(); if (st.tab === 'form') drawForm(); else if (st.tab === 'stock') drawStock(); else drawHist(); }
    /** ปุ่มสแกนกลางแถบล่าง (มือถือ) ในหน้านี้: แท็บสต๊อกวัสดุ = สแกนตัดสต๊อกวัสดุแพ็ก · แท็บอื่น = สแกนสินค้าลงบันทึกการใช้ */
    function scanHere() {
      // ออกจากระบบกระจายงาน / หน้าเปลี่ยนไปแล้ว → กลับไปใช้หน้าสแกนตัดสต๊อกสินค้าปกติ
      if (!U.$('#duTabs', view) || !document.body.contains(view)) { App.setScanAction(null); location.hash = '#/scanner'; return; }
      if (st.tab === 'stock') {
        if (!st.stock) { App.ui.toast('กำลังโหลดสต๊อกวัสดุ… ลองอีกครั้ง', 'info'); return; }
        return skCam('สแกนหยิบวัสดุไปใช้', 'สแกนบาร์โค้ดที่ติดบนกล่องวัสดุ แล้วใส่จำนวน', skScanHit);
      }
      if (st.tab !== 'form') { st.tab = 'form'; draw(); }
      openCam();
    }
    function syncScanBtn() { App.setScanAction && App.setScanAction(scanHere, st.tab === 'stock' ? 'สแกนหยิบวัสดุแพ็กไปใช้' : 'สแกนสินค้าลงบันทึกการใช้'); }

    /* ---------- บันทึกใหม่ ---------- */
    function taskOpts() {
      var s = ST();
      var all = st.company === 'ALL';
      var list = D.mine.filter(function (t) { return (all || t.company === st.company) && t.status !== s.CANCELLED; })
        .sort(function (a, b) { return (canWork(b) ? 1 : 0) - (canWork(a) ? 1 : 0) || (a.createdAt < b.createdAt ? 1 : -1); });
      var has = list.some(function (t) { return t.id === st.taskId; });
      var lite = !has && st.taskId ? findLite(st.taskId) : null;
      if (lite) list.unshift(lite);
      return '<option value="">— ไม่ระบุงาน —</option>' + list.map(function (t) {
        var first = String(t.rawText || '').split('\n')[0].slice(0, 40);
        return '<option value="' + esc(t.id) + '"' + (t.id === st.taskId ? ' selected' : '') + '>' + esc((all ? t.company + ' · ' : '') + (t.customerName || first) + ' · ' + t.status) + '</option>';
      }).join('') + (st.taskId && !has && !lite ? '<option value="' + esc(st.taskId) + '" selected>' + esc(st.taskId) + '</option>' : '');
    }
    // v1.16.59: ฟอร์มแบบ 3 ขั้น ตัวใหญ่ ปุ่มใหญ่ — ออกแบบให้พนักงานแพ็กที่ไม่ชำนาญ / สูงอายุใช้ได้ง่าย
    function stepH(n, title, sub) { return '<div class="du-sh"><b class="du-sh-n">' + n + '</b><div><div class="du-sh-t">' + title + '</div>' + (sub ? '<div class="du-sh-s">' + sub + '</div>' : '') + '</div></div>'; }
    function itemHtml(it, i) {
      var co = it.co || st.company, p = it.code && co !== 'ALL' ? App.store.product(co, it.code) : null, lotOn = it.lot || it.lotOpen;
      return '<div class="du-item' + (it.hot ? ' hot' : '') + (it.code ? '' : ' free') + '" data-i="' + i + '">' +
        '<div class="du-item-m"><div class="du-item-n">' + esc(it.name) + '</div>' +
        (it.code ? '<div class="du-item-s">' + (it.co ? U.coBadge(it.co) : '') + '<span class="mono">' + esc(it.code) + '</span>' + (p ? '<span>คงเหลือ ' + U.qtyUnit(p.balance, p.unit) + '</span>' : '') + '</div>'
          : '<div class="du-item-s">' + (it.co ? U.coBadge(it.co) : '') + '<span class="du-free">' + I('edit') + ' พิมพ์ชื่อเอง</span>' +
            '<input class="input du-unit" data-f="unit" value="' + esc(it.unit) + '" maxlength="30" placeholder="หน่วย เช่น ชิ้น" aria-label="หน่วยของ ' + esc(it.name) + '" autocomplete="off"></div>') + '</div>' +
        '<div class="du-qty"><span class="du-qty-l">จำนวน' + (it.unit ? ' (' + esc(it.unit) + ')' : '') + '</span>' +
        '<div class="du-step"><button type="button" data-step="-1" aria-label="ลดจำนวน">' + I('minus') + '</button>' +
        '<input class="input num" data-f="qty" value="' + esc(it.qty) + '" inputmode="decimal" aria-label="จำนวน ' + esc(it.name) + '">' +
        '<button type="button" data-step="1" aria-label="เพิ่มจำนวน">' + I('plus') + '</button></div></div>' +
        (lotOn ? '<label class="du-lot"><span>Lot (ถ้ามี)</span><input class="input mono" data-f="lot" value="' + esc(it.lot) + '" maxlength="60" placeholder="พิมพ์เลข Lot" autocapitalize="characters" autocomplete="off"></label>'
          : '<button type="button" class="du-lot-add" data-lot="' + i + '">' + I('plus') + ' ใส่ Lot</button>') +
        '<button type="button" class="du-rm" data-rm="' + i + '" aria-label="ลบ ' + esc(it.name) + '">' + I('trash') + '<span>ลบ</span></button></div>';
    }
    function drawForm() {
      var task = st.taskId ? findLite(st.taskId) : null, n = st.items.length, add = st.kind === 'ADD';
      U.$('#duBody', view).innerHTML = '<div class="du-wrap du-easy' + (add ? ' k-add' : ' k-use') + '">' +
        '<div class="du-side">' +
        // ขั้น 1: ทำอะไร + งานไหน
        '<section class="card card-pad du-meta">' + stepH(1, 'เลือกว่าจะบันทึกอะไร') +
        '<div class="du-kind" role="radiogroup" aria-label="ประเภทการบันทึก">' +
          '<button type="button" role="radio" aria-checked="' + !add + '" class="' + (add ? '' : 'on use') + '" data-kind="USE"><span class="du-k-ic">' + I('minus') + '</span><b>หยิบไปใช้</b><small>เอาของไปแพ็ก</small></button>' +
          '<button type="button" role="radio" aria-checked="' + add + '" class="' + (add ? 'on add' : '') + '" data-kind="ADD"><span class="du-k-ic">' + I('plus') + '</span><b>นำมาเติม</b><small>เอาของมาเพิ่ม</small></button></div>' +
        '<div class="du-meta-r"><label class="du-sel grow"><span>งานแพ็ก <em>(ไม่เลือกก็ได้)</em></span><select class="select input" id="duTask">' + taskOpts() + '</select></label>' +
        '<label class="du-sel du-co"><span>บริษัท</span><select class="select input" id="duCo"><option value="ALL"' + (st.company === 'ALL' ? ' selected' : '') + '>ทุกบริษัท</option>' + D.cfg.companies.map(function (c) { return '<option' + (c === st.company ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></label></div>' +
        (task ? '<div class="du-task">' + custHtml(task) + '<div class="dp-prev">' + esc(task.rawText) + '</div></div>' : '') +
        '</section>' +
        // ขั้น 2: สแกน
        '<section class="card card-pad du-scan">' + stepH(2, 'สแกนสินค้า', 'สแกนชิ้นเดิมซ้ำ = เพิ่มจำนวน +1') +
        '<button type="button" class="du-cam" id="duCam"><span class="du-cam-i">' + I('scan') + '</span><span class="du-cam-t"><b>กดเพื่อสแกน</b><small>เปิดกล้องสแกนบาร์โค้ด</small></span></button>' +
        '<div class="du-or"><span>สแกนไม่ได้? พิมพ์ชื่อสินค้า</span></div>' +
        '<div class="prod-pick du-find">' + I('search') + '<input class="input" id="duFind" placeholder="พิมพ์ชื่อ / รหัสสินค้า" autocomplete="off" enterkeyhint="search" inputmode="search">' +
        '<div class="dropdown hidden" id="duFindDrop"></div></div>' +
        '<div class="muted small du-tip">' + I('info') + '<span>เครื่องยิงบาร์โค้ดแบบ USB/Bluetooth: คลิกช่องนี้แล้วยิงได้ต่อเนื่อง</span></div>' +
        '</section></div>' +
        '<div class="du-main">' +
        // ขั้น 3: ตรวจจำนวน แล้วบันทึก
        '<section class="card du-box">' + stepH(3, 'ตรวจจำนวน แล้วกดบันทึก', n ? (add ? 'สินค้าที่นำมาเติม ' : 'สินค้าที่หยิบไปใช้ ') + n + ' รายการ' : '') +
        (n ? '<div class="du-items" id="duItems">' + st.items.map(itemHtml).join('') + '</div>' +
            '<button type="button" class="du-clear" id="duClear">' + I('trash') + ' ล้างทั้งหมด</button>'
          : '<div class="du-empty">' + I('barcode') + '<b>ยังไม่มีสินค้า</b><span>กดปุ่ม "กดเพื่อสแกน" ด้านบน</span></div>') +
        (st.note || st.noteOpen ? '<div class="du-note"><label for="duNote">หมายเหตุ (ถ้ามี)</label><input class="input" id="duNote" maxlength="500" value="' + esc(st.note) + '" placeholder="เช่น หยิบจากชั้น A2"></div>'
          : '<button type="button" class="du-note-add" id="duNoteAdd">' + I('plus') + ' เพิ่มหมายเหตุ</button>') +
        '</section>' +
        '<div class="du-savebar"><div class="du-who">' + I('shield') + '<span>บันทึกในชื่อ <b>' + esc(D.user.name) + '</b> พร้อมเวลา · บันทึกผิด ลบได้ภายในวันนี้</span></div>' +
        '<button type="button" class="btn ' + (add ? 'success' : 'primary') + ' lg" id="duSave"' + (n ? '' : ' disabled') + '>' + I('check') +
          (n ? (add ? ' บันทึกการเติม ' : ' บันทึกการใช้ ') + n + ' รายการ' : ' สแกนสินค้าก่อน') + '</button></div>' +
        '</div></div>';
      st.items.forEach(function (it) { it.hot = false; });
      tabs();
      bindForm();
    }
    function bindForm() {
      U.$('#duCo', view).onchange = function () {
        var to = this.value;
        // เปลี่ยนเป็น "ทุกบริษัท" → รายการเดิมอยู่ครบ · เปลี่ยนเป็นบริษัทเดียว → เก็บเฉพาะรายการของบริษัทนั้น
        var drop = to === 'ALL' ? [] : st.items.filter(function (x) { return x.co && x.co !== to; });
        var go = function () {
          st.company = to;
          if (to !== 'ALL') { U.storage.set('dpLastCo', to); st.items = st.items.filter(function (x) { return !x.co || x.co === to; }); st.items.forEach(function (x) { x.co = to; }); }
          var t = st.taskId && findLite(st.taskId); if (t && to !== 'ALL' && t.company !== to) st.taskId = '';
          st.req = null; drawForm();
        };
        if (!drop.length) return go();
        App.ui.confirm({ title: 'เปลี่ยนเป็น ' + esc(to) + '?', body: '<div class="muted">สินค้าของบริษัทอื่น ' + drop.length + ' รายการจะถูกเอาออกจากรายการ</div>', okText: 'เปลี่ยนเป็น ' + esc(to) })
          .then(function (y) { if (y) go(); else U.$('#duCo', view).value = st.company; });
      };
      U.$('#duTask', view).onchange = function () { st.taskId = this.value; drawForm(); };
      var nt = U.$('#duNote', view); if (nt) nt.oninput = function () { st.note = this.value; };
      var na = U.$('#duNoteAdd', view); if (na) na.onclick = function () { st.noteOpen = true; drawForm(); var x = U.$('#duNote', view); if (x) x.focus(); };
      U.$('#duSave', view).onclick = save;
      U.$('#duCam', view).onclick = openCam;
      U.$$('[data-kind]', view).forEach(function (b) {
        b.onclick = function () { var k = b.getAttribute('data-kind'); if (k !== st.kind) { st.kind = k; st.req = null; drawForm(); } };
      });
      var clr = U.$('#duClear', view);
      if (clr) clr.onclick = function () {
        App.ui.confirm({ title: 'ล้างรายการทั้งหมด?', body: '<div class="muted">ลบสินค้า ' + st.items.length + ' รายการออกจากฟอร์ม (ยังไม่ได้บันทึก)</div>', okText: 'ล้างทั้งหมด', okClass: 'danger' })
          .then(function (y) { if (y) { st.items = []; st.req = null; drawForm(); } });
      };
      var find = U.$('#duFind', view);
      App.ui.productSearch(find, U.$('#duFindDrop', view), {
        company: function () { return st.company; }, limit: 8,
        onPick: function (p) { find.value = ''; add(p, 'pick'); },
        onFree: function (v) {
          var fp = freeProd(v); if (!fp) { App.ui.toast('พิมพ์ชื่อสินค้าอย่างน้อย 2 ตัวอักษร', 'warn'); return; }
          fp.company = freeCo(); if (!fp.company) { App.ui.toast(FREE_NEED_CO, 'warn', 5000); return; }
          find.value = ''; add(fp, 'pick');
        },
        freeHint: 'ไม่มีในรายการสินค้า — บันทึกเป็นชื่อ (ไม่สร้างรหัสสินค้าใหม่)',
        onEnter: function (v) {
          if (!v) return;
          var r = byCode(v);
          if (r.err) { App.ui.toast(r.err, 'err', 4000); U.vibrate && U.vibrate([60, 60, 60]); find.select(); return; }
          find.value = ''; U.$('#duFindDrop', view).classList.add('hidden');
          U.beep(); add(r.p, 'scan');
        }
      });
      var box = U.$('#duItems', view);
      if (!box) return;
      box.addEventListener('click', function (e) {
        var rm = e.target.closest('[data-rm]');
        if (rm) { st.items.splice(+rm.getAttribute('data-rm'), 1); st.req = null; drawForm(); return; }
        var lo = e.target.closest('[data-lot]');
        if (lo) { var li = +lo.getAttribute('data-lot'); st.items[li].lotOpen = true; drawForm(); var le = U.$('.du-item[data-i="' + li + '"] [data-f="lot"]', view); if (le) le.focus(); return; }
        var sb = e.target.closest('[data-step]');
        if (sb) {
          var row = sb.closest('.du-item'), it = st.items[+row.getAttribute('data-i')], inp = U.$('[data-f="qty"]', row);
          var cur = Number(String(it.qty).replace(/,/g, '')) || 0, nx = Math.round((cur + Number(sb.getAttribute('data-step'))) * 1000) / 1000;
          if (nx <= 0) { App.ui.toast('จำนวนต้องมากกว่า 0 — ถ้าไม่ใช้ให้กดลบรายการ', 'warn'); return; }
          it.qty = String(nx); inp.value = it.qty; inp.classList.remove('invalid'); st.req = null;
        }
      });
      U.$$('.du-item', box).forEach(function (row) {
        var it = st.items[+row.getAttribute('data-i')];
        ['lot', 'qty', 'unit'].forEach(function (f) {
          var el = U.$('[data-f="' + f + '"]', row);
          if (!el) return;
          el.addEventListener('input', function () {
            if (f === 'lot') el.value = el.value.toUpperCase();
            if (f === 'qty') el.value = el.value.replace(/[^\d.,]/g, '');
            it[f] = el.value; el.classList.remove('invalid'); st.req = null;
          });
          el.addEventListener('focus', function () { if (f === 'qty') el.select(); });
          el.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (f === 'lot') U.$('[data-f="qty"]', row).focus(); else { var fd = U.$('#duFind', view); if (fd) fd.focus(); }
          });
        });
      });
    }
    /** หาสินค้าจากรหัส/Barcode (ตรงตัว) ในบริษัทที่เลือก — ถ้าเป็นของบริษัทอื่นและยังไม่มีรายการ เปลี่ยนบริษัทให้อัตโนมัติ */
    function byCode(code) {
      var S = App.store;
      if (st.company === 'ALL') {   // ทุกบริษัท: ใช้บริษัทของสินค้าที่สแกน
        var any = S.findExact(code, 'ALL');
        if (any.length === 1) return { p: any[0] };
        if (any.length) return { err: 'รหัส ' + code + ' มีในหลายบริษัท (' + any.map(function (x) { return x.company; }).join(', ') + ') — เลือกบริษัทในขั้นที่ 1 ก่อน' };
        return { err: 'ไม่พบสินค้า "' + code + '" — ลองพิมพ์ชื่อสินค้าแล้วเลือกจากรายการ' };
      }
      var hit = S.findExact(code, st.company);
      if (hit.length) return { p: hit[0] };
      var other = S.findExact(code, 'ALL');
      if (other.length === 1 && !st.items.length) {
        st.company = other[0].company; U.storage.set('dpLastCo', st.company);
        var t = st.taskId && findLite(st.taskId); if (t && t.company !== st.company) st.taskId = '';
        App.ui.toast('เปลี่ยนเป็นบริษัท ' + st.company + ' ตามสินค้าที่สแกน', 'info');
        return { p: other[0], switched: true };
      }
      if (other.length) return { err: 'สินค้า ' + code + ' เป็นของบริษัท ' + other.map(function (x) { return x.company; }).join(', ') + ' — ไม่ใช่ ' + st.company + ' (บันทึกแยกทีละบริษัท)' };
      return { err: 'ไม่พบสินค้า "' + code + '" ใน ' + st.company + ' — ลองพิมพ์ชื่อสินค้าแล้วเลือกจากรายการ' };
    }
    /** เพิ่มสินค้า: มีอยู่แล้ว (Lot ยังว่าง) → +1 · ไม่งั้นเพิ่มบรรทัดใหม่ไว้บนสุด */
    /** บริษัทของสินค้าที่พิมพ์ชื่อเอง: บริษัทที่เลือก → บริษัทของงานแพ็กที่เลือก → (ทุกบริษัทและไม่มีงาน) ต้องเลือกบริษัทก่อน */
    function freeCo() {
      if (st.company !== 'ALL') return st.company;
      var t = st.taskId ? findLite(st.taskId) : null;
      return t ? t.company : '';
    }
    function coName() { return st.company === 'ALL' ? 'ทุกบริษัท' : st.company; }
    var FREE_NEED_CO = 'สินค้าที่ไม่มีในรายการ: เลือกบริษัทในขั้นที่ 1 ก่อน แล้วพิมพ์ชื่ออีกครั้ง';
    function add(p, how, quiet) {
      var co = p.company || (st.company !== 'ALL' ? st.company : '');
      var k = useKey(p, co), it = st.items.filter(function (x) { return useKey(x) === k && !x.lot; })[0];
      var res;
      if (it) {
        it.qty = String(Math.round(((Number(String(it.qty).replace(/,/g, '')) || 0) + 1) * 1000) / 1000);
        st.items.splice(st.items.indexOf(it), 1); st.items.unshift(it);
        res = { it: it, added: false };
      } else {
        it = useItem(p, co); st.items.unshift(it); res = { it: it, added: true };
      }
      it.hot = true; st.req = null;
      if (!quiet) {
        drawForm();
        var fd = U.$('#duFind', view); if (fd && how !== 'cam') fd.focus();
      }
      return res;
    }

    /** กล้องแบบสแกนต่อเนื่อง: ทุกครั้งที่อ่านได้ → เพิ่มลงรายการทันที (เสียง + สั่น + แสดงผลล่าสุด) */
    function openCam() {
      var SC = App.pages.scanner;
      if (!SC || !SC.Engine) { App.ui.toast('ไม่พบตัวสแกน', 'err'); return; }
      U.unlockAudio && U.unlockAudio();
      var engine = null, hist = [], stopHold = function () {};
      App.ui.modal({
        title: 'สแกนสินค้า', subtitle: 'บริษัท <b id="duCamCo">' + esc(coName()) + '</b> · สแกนต่อเนื่องได้เลย — ชิ้นเดิมซ้ำ = +1', cls: 'du-cam-modal',
        body: '<div class="prod-pick du-find du-mfind">' + I('search') + '<input class="input" id="duMFind" placeholder="หรือพิมพ์รหัส / ชื่อสินค้า / Barcode" autocomplete="off" enterkeyhint="done" inputmode="search" aria-label="พิมพ์ค้นหาสินค้าแทนการสแกน">' +
          '<div class="dropdown hidden" id="duMFindDrop"></div></div>' +
          '<div class="scan-stage du-stage"><div id="duReader"></div><div class="scan-frame"><i></i><div class="scan-line"></div></div><div class="scan-flash" id="duFlash"></div>' +
          '<div class="scan-ctrls hidden" id="duCtrls">' +
          '<button class="glass-btn hidden" id="duFlip" aria-label="สลับกล้อง" title="สลับกล้อง (เลือกเลนส์)">' + I('flip') + '</button>' +
          '<button class="glass-btn zoom" id="duZoom" aria-label="ซูม" title="ซูม (สแกนระยะไกล)">1x</button>' +
          '<button class="glass-btn hidden" id="duTorch" aria-label="ไฟฉาย" title="ไฟฉาย">' + I('torch') + '</button></div>' +
          '<div class="scan-idle" id="duIdle"><div><span class="spinner" style="display:inline-block;width:28px;height:28px"></span><div style="margin-top:10px">กำลังเปิดกล้อง…</div></div></div></div>' +
          '<div class="alert warn hidden" id="duCamErr" style="margin-top:12px"></div>' +
          '<div class="du-last" id="duLast"><span class="muted">เล็ง Barcode ให้อยู่ในกรอบ — อ่านได้แล้วจะเพิ่มลงรายการทันที · สแกนไม่ติด/ไม่มี Barcode พิมพ์ในช่องด้านบนได้</span></div>',
        foot: '<button class="btn" id="duUndo" disabled>' + I('undo') + ' ย้อนรายการล่าสุด</button><button class="btn primary" data-close>' + I('check') + ' เสร็จสิ้น · <span id="duCnt">' + st.items.length + '</span> รายการ</button>',
        onOpen: function (m) {
          var last = U.$('#duLast', m.el), cnt = U.$('#duCnt', m.el), undo = U.$('#duUndo', m.el);
          var mf = U.$('#duMFind', m.el), mdrop = U.$('#duMFindDrop', m.el);
          function show(html, cls) { last.className = 'du-last ' + (cls || ''); last.innerHTML = html; }
          function bad(msg, code) { U.vibrate && U.vibrate([60, 60, 60]); show(I('alert') + '<div><b>' + esc(msg) + '</b>' + (code ? '<small class="mono">' + esc(code) + '</small>' : '') + '</div>', 'err'); }
          /** เพิ่มสินค้า (จากกล้อง / พิมพ์เลือก / พิมพ์ชื่อเอง) แล้วแสดงผลล่าสุด */
          function hit(p, fromCam) {
            var res = add(p, 'cam', true);
            hist.push({ key: useKey(res.it), added: res.added, label: p.code || p.name });
            U.beep(); U.vibrate && U.vibrate(70);
            if (fromCam) { var fl = U.$('#duFlash', m.el); if (fl) { fl.classList.add('on'); setTimeout(function () { fl.classList.remove('on'); }, 60); } }
            var coEl = U.$('#duCamCo', m.el); if (coEl) coEl.textContent = coName();
            show(I('checkCircle') + '<div><b>' + esc(p.name) + '</b><small>' + (p.code ? '<span class="mono">' + esc(p.code) + '</span>' : 'พิมพ์เอง · ไม่มีในรายการสินค้า') + ' · ' + (res.added ? 'เพิ่มใหม่' : 'เพิ่มจำนวน') + '</small></div>' +
              '<span class="du-last-q num">' + esc(res.it.qty) + (res.it.unit ? ' <small>' + esc(res.it.unit) + '</small>' : '') + '</span>', 'ok');
            cnt.textContent = st.items.length; undo.disabled = false;
          }
          // เหมือนสแกนตัดสต๊อก: อ่านได้ 1 ครั้ง → หยุดภาพ (กรอบเขียว) แล้วค่อยสแกนชิ้นถัดไป — กันนับซ้ำ/อ่านพลาดระหว่างเลื่อนกล้อง
          var holdT = 0, closed = false;
          function hold(ms) {
            engine.pause();
            var sg = U.$('.du-stage', m.el); if (sg) sg.classList.add('hit');
            clearTimeout(holdT);
            holdT = setTimeout(function () { if (closed) return; if (sg) sg.classList.remove('hit'); engine.resume(true); }, ms);
          }
          stopHold = function () { closed = true; clearTimeout(holdT); };
          engine = SC.Engine('duReader', function (code) {
            var r = byCode(code);
            if (r.err) { bad(r.err, code); hold(1400); return; }
            hit(r.p, true); hold(900);
          });
          // พิมพ์แทนการสแกน: เลือกจากรายการสินค้า หรือใช้ชื่อที่พิมพ์ (สินค้าไม่มีในรายการ)
          App.ui.productSearch(mf, mdrop, {
            company: function () { return st.company; }, limit: 6,
            onPick: function (p) { mf.value = ''; mf.blur(); hit(p); },
            onFree: function (v) {
              var fp = freeProd(v); if (!fp) { bad('พิมพ์ชื่อสินค้าอย่างน้อย 2 ตัวอักษร'); return; }
              fp.company = freeCo(); if (!fp.company) { bad(FREE_NEED_CO); return; }
              mf.value = ''; mf.blur(); hit(fp);
            },
            freeHint: 'ไม่มีในรายการสินค้า — บันทึกเป็นชื่อ (ไม่สร้างรหัสสินค้าใหม่)',
            onEnter: function (v) {
              if (!v) return;
              var r = byCode(v);
              if (r.err) { bad(r.err + ' — หรือเลือก "ใช้ชื่อที่พิมพ์" จากรายการ', v); mf.select(); return; }
              mf.value = ''; mdrop.classList.add('hidden'); hit(r.p);
            }
          });
          undo.onclick = function () {
            var h = hist.pop(); if (!h) return;
            var it = st.items.filter(function (x) { return useKey(x) === h.key; })[0];
            if (it) {
              var q = (Number(String(it.qty).replace(/,/g, '')) || 0) - 1;
              if (h.added || q <= 0) st.items.splice(st.items.indexOf(it), 1); else it.qty = String(Math.round(q * 1000) / 1000);
            }
            st.req = null; cnt.textContent = st.items.length; undo.disabled = !hist.length;
            show(I('undo') + '<div><b>ย้อนรายการล่าสุดแล้ว</b><small>' + esc(h.label) + '</small></div>', '');
          };
          var zb = U.$('#duZoom', m.el), tb = U.$('#duTorch', m.el), fb = U.$('#duFlip', m.el);
          function camUi() {
            zb.textContent = engine.zoomLabel(); zb.classList.toggle('on', engine.zoomed());
            tb.classList.toggle('hidden', !engine.hasTorch()); tb.classList.remove('on');
          }
          zb.onclick = function () { engine.cycleZoom().then(function (t) { zb.textContent = t; zb.classList.toggle('on', engine.zoomed()); }); };
          tb.onclick = function () { engine.toggleTorch().then(function (on) { tb.classList.toggle('on', on); }).catch(function (e) { App.ui.toast(e.message, 'warn'); }); };
          fb.onclick = function () {
            fb.disabled = true;
            engine.switchCamera().then(function (name) { camUi(); App.ui.toast('ใช้กล้อง: ' + name, 'info'); })
              .catch(function (e) { App.ui.toast(e.message, 'warn'); })
              .then(function () { fb.disabled = false; });
          };
          engine.start().then(function () {
            var i = U.$('#duIdle', m.el); if (i) i.remove();
            U.$('#duCtrls', m.el).classList.remove('hidden');
            camUi();
            // ปุ่มสลับกล้อง: แสดงเมื่อมีกล้องมากกว่า 1 ตัว (เช่น iPhone เลือกเลนส์เองได้ถ้าภาพยังไม่คม)
            if (navigator.mediaDevices.enumerateDevices) navigator.mediaDevices.enumerateDevices().then(function (l) {
              fb.classList.toggle('hidden', (l || []).filter(function (d) { return d.kind === 'videoinput'; }).length < 2);
            }).catch(function () {});
          }).catch(function (e) {
            var i = U.$('#duIdle', m.el); if (i) i.remove();
            var b = U.$('#duCamErr', m.el); b.innerHTML = I('alert') + '<div>' + esc(e.message) + '<div class="small" style="margin-top:4px">พิมพ์รหัส / ชื่อสินค้าในช่องด้านบนแทนได้</div></div>'; b.classList.remove('hidden');
          });
        },
        onClose: function () { stopHold(); if (engine) engine.stop(); if (st.tab === 'form') drawForm(); }
      });
    }
    offs.push(function () { var ov = document.querySelector('.du-cam-modal'); if (ov) { var c = ov.querySelector('[data-close]'); if (c) c.click(); } });

    var saving = false;
    function save() {
      if (saving) return;
      var items = st.items;
      if (!items.length) { App.ui.toast('กรุณาสแกนหรือเลือกสินค้าอย่างน้อย 1 รายการ', 'err'); return; }
      for (var k = 0; k < items.length; k++) {
        var n = Number(String(items[k].qty).replace(/,/g, ''));
        if (!(n > 0)) {
          App.ui.toast('"' + items[k].name + '": กรุณาใส่จำนวนมากกว่า 0', 'err');
          var q = U.$('.du-item[data-i="' + k + '"] [data-f="qty"]', view); if (q) { q.classList.add('invalid'); q.focus(); }
          return;
        }
      }
      var task = st.taskId ? findLite(st.taskId) : null, taskId = st.taskId, kind = st.kind;
      // บริษัทของแต่ละรายการ (ฟอร์ม "ทุกบริษัท" → ตามสินค้าที่สแกน) — บันทึกแยกตามบริษัท ครั้งละ 1 บริษัท
      items.forEach(function (x) { if (!x.co) x.co = st.company !== 'ALL' ? st.company : (task ? task.company : ''); });
      var noCo = items.filter(function (x) { return !x.co; })[0];
      if (noCo) { App.ui.toast('"' + noCo.name + '": ไม่ทราบบริษัท — เลือกบริษัทในขั้นที่ 1 ก่อน', 'err', 5000); return; }
      var cos = []; items.forEach(function (x) { if (cos.indexOf(x.co) < 0) cos.push(x.co); });
      var kAdd = kind === 'ADD', sign = kAdd ? '+' : '−';
      App.ui.confirm({
        title: kAdd ? 'ยืนยันบันทึกการเติมสินค้า' : 'ยืนยันบันทึกการใช้สินค้า', okText: I('check') + ' บันทึก ' + items.length + ' รายการ',
        body: '<dl class="dp-sum"><dt>ประเภท</dt><dd><b class="du-k ' + (kAdd ? 'add' : 'use') + '">' + (kAdd ? 'นำมาเติม (+)' : 'หยิบไปใช้ (−)') + '</b></dd><dt>บริษัท</dt><dd>' + cos.map(function (c) { return U.coBadge(c); }).join(' ') + '</dd><dt>งานแพ็ก</dt><dd>' + (task ? esc(task.customerName || task.id) : 'ไม่ระบุ') + '</dd><dt>ผู้บันทึก</dt><dd>' + esc(D.user.name) + '</dd></dl>' +
          '<div class="du-sum">' + items.map(function (x) { return '<div><span><b>' + esc(x.name) + '</b><small class="mono muted">' + (cos.length > 1 ? esc(x.co) + ' · ' : '') + esc(x.code) + (x.lot ? ' · Lot ' + esc(x.lot) : '') + '</small></span><b class="num nowrap du-k ' + (kAdd ? 'add' : 'use') + '">' + sign + esc(x.qty) + ' ' + esc(x.unit) + '</b></div>'; }).join('') + '</div>'
      }).then(function (ok) {
        if (!ok) return;
        saving = true;
        if (!st.req) st.req = U.uuid();
        var base = st.req, done = 0;
        var btn = U.$('#duSave', view); App.ui.btnBusy(btn, true, 'กำลังบันทึก…');
        // ทีละบริษัท · requestId ต่อบริษัทคงที่ → กดซ้ำ/ส่งซ้ำหลังผิดพลาด ไม่บันทึกซ้ำ · สำเร็จแล้วเอาออกจากฟอร์มทันที
        var chain = Promise.resolve();
        cos.forEach(function (co) {
          chain = chain.then(function () {
            var part = st.items.filter(function (x) { return x.co === co; });
            if (!part.length) return;
            return D.call('addUsage', { kind: kind, company: co, taskId: taskId, note: st.note.trim(), requestId: base + (cos.length > 1 ? '-' + co : ''),
              items: part.map(function (x) { return { code: x.code, name: x.name, lot: x.lot, qty: String(x.qty).replace(/,/g, ''), unit: x.unit }; }) })
              .then(function (r) { done += r.count; st.items = st.items.filter(function (x) { return x.co !== co; }); });
          });
        });
        chain.then(function () {
            App.ui.toast((kAdd ? 'บันทึกการเติมสินค้า ' : 'บันทึกการใช้สินค้า ') + done + ' รายการแล้ว', 'ok');
            st.items = []; st.note = ''; st.noteOpen = false; st.req = null;
            if (taskId) { delete D.dcache[taskId]; }
            st.data = null; drawForm(); loadHist();
          }, function (e) {
            App.ui.toast((done ? 'บันทึกแล้ว ' + done + ' รายการ · ที่เหลือยังไม่ได้บันทึก — ' : '') + e.message, 'err', 7000);
            if (done) { st.data = null; drawForm(); loadHist(); }
          })
          .then(function () { saving = false; var b = U.$('#duSave', view); if (b) { App.ui.btnBusy(b, false); b.disabled = !st.items.length; } });
      });
    }

    /* ---------- ประวัติ: บันทึกว่าใครหยิบ/เติมอะไร เมื่อไร (สินค้า + วัสดุแพ็ก) — ไม่มีขั้นตอนตรวจ ---------- */
    function loadHist() {
      var f = st.f, wantMat = f.src !== 'prod' && !f.company;   // วัสดุแพ็กไม่แยกบริษัท → กรองบริษัทแล้วแสดงเฉพาะสินค้า
      return Promise.all([
        D.call('listUsage', { dateFrom: f.dateFrom, dateTo: f.dateTo, company: f.company, status: '', employeeId: f.employeeId, q: f.q, kind: f.kind }),
        wantMat ? D.call('stockLog', { dateFrom: f.dateFrom, dateTo: f.dateTo, employeeId: f.employeeId, q: f.q }) : Promise.resolve(null)
      ]).then(function (r) { st.data = r[0]; st.mat = r[1]; if (!U.$('#duTabs', view)) return; tabs(); if (st.tab === 'hist') drawHist(); },
        function (e) { if (!U.$('#duTabs', view)) return; App.ui.toast(e.message, 'err'); if (st.tab === 'hist') U.$('#duList', view) && (U.$('#duList', view).innerHTML = App.ui.errorBox(e)); });
    }
    /** รวมรายการสินค้า + วัสดุแพ็ก เรียงเวลาล่าสุดก่อน */
    function histRows() {
      var f = st.f, out = [];
      if (f.src !== 'mat') (st.data ? st.data.rows : []).forEach(function (u) { out.push({ src: 'prod', u: u, at: u.at }); });
      var T = st.mat && st.mat.types;
      if (f.src !== 'prod' && st.mat) st.mat.rows.forEach(function (r) {
        if (r.type === T.EDIT || r.type === T.UNDO) return;   // แก้ชื่อรายการ / แถวคืนยอด (แสดงเป็น "ยกเลิกแล้ว" ที่แถวเดิม)
        if (f.kind === 'USE' && !(r.qty < 0)) return;
        if (f.kind === 'ADD' && !(r.qty > 0)) return;
        out.push({ src: 'mat', u: r, at: r.at });
      });
      return out.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; });
    }
    function drawHist() {
      var f = st.f, d = st.data, emps = {};
      (d && d.employees || []).concat(st.mat && st.mat.employees || []).forEach(function (e) { emps[e.id] = e.name; });
      U.$('#duBody', view).innerHTML = '<div class="card dp-filters du-filters">' +
        '<div class="dp-q">' + I('search') + '<input class="input" type="search" id="duQ" placeholder="ค้นหาสินค้า วัสดุ พนักงาน ลูกค้า…" value="' + esc(f.q) + '"></div>' +
        '<label class="dp-date"><span>ตั้งแต่</span><input class="input" type="date" id="duFrom" value="' + esc(f.dateFrom) + '"></label>' +
        '<label class="dp-date"><span>ถึง</span><input class="input" type="date" id="duTo" value="' + esc(f.dateTo) + '"></label>' +
        '<select class="select input" id="duFSrc"><option value="">สินค้า + วัสดุแพ็ก</option><option value="prod"' + (f.src === 'prod' ? ' selected' : '') + '>เฉพาะสินค้า</option><option value="mat"' + (f.src === 'mat' ? ' selected' : '') + '>เฉพาะวัสดุแพ็ก</option></select>' +
        '<select class="select input" id="duFKind"><option value="">หยิบไปใช้ + นำมาเติม</option><option value="USE"' + (f.kind === 'USE' ? ' selected' : '') + '>เฉพาะหยิบไปใช้ (−)</option><option value="ADD"' + (f.kind === 'ADD' ? ' selected' : '') + '>เฉพาะนำมาเติม / รับเข้า (+)</option></select>' +
        '<select class="select input" id="duFCo"><option value="">ทุกบริษัท</option>' + D.cfg.companies.map(function (c) { return '<option' + (c === f.company ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select>' +
        '<select class="select input" id="duFEmp"><option value="">พนักงานทุกคน</option>' + Object.keys(emps).map(function (id) { return '<option value="' + esc(id) + '"' + (id === f.employeeId ? ' selected' : '') + '>' + esc(emps[id]) + '</option>'; }).join('') + '</select></div>' +
        '<div id="duList">' + (d ? histHtml(d) : App.ui.loading(5)) + '</div>';
      var deb = U.debounce(function () { f.q = U.$('#duQ', view).value; loadHist(); }, 380);
      U.$('#duQ', view).addEventListener('input', deb);
      [['duFrom', 'dateFrom'], ['duTo', 'dateTo'], ['duFCo', 'company'], ['duFSrc', 'src'], ['duFKind', 'kind'], ['duFEmp', 'employeeId']].forEach(function (x) {
        U.$('#' + x[0], view).addEventListener('change', function () { f[x[1]] = this.value; st.data = null; U.$('#duList', view).innerHTML = App.ui.loading(5); loadHist(); });
      });
      if (!d) loadHist();
    }
    function histHtml(d) {
      var f = st.f, list = histRows();
      var tot = f.src !== 'mat' && d.totals.length ? '<section class="card card-pad du-tot"><div class="dp-sec-t"><h3>สรุปยอดสินค้า</h3><span class="muted small">' + esc(fmtDT(d.dateFrom, false)) + ' – ' + esc(fmtDT(d.dateTo, false)) + ' · ไม่รวมรายการที่ลบ</span></div>' +
        '<div class="table-wrap"><table class="t du-st"><thead><tr><th>บริษัท</th><th>รหัส</th><th>สินค้า</th><th class="r">รวม (ใช้ − / เติม +)</th><th class="r">บันทึก</th></tr></thead><tbody>' +
        d.totals.map(function (t) { return '<tr><td class="du-s-co">' + U.coBadge(t.company) + '</td><td class="mono du-s-code">' + esc(t.code) + '</td><td class="du-s-name" title="' + esc(t.name) + '">' + esc(t.name) + '</td><td class="r num nowrap du-s-qty">' + kQty(t) + '</td><td class="r num du-s-n">' + t.lines + '</td>' +
          '<td class="du-s-sub">' + esc(t.company) + ' · <span class="mono">' + esc(t.code || '–') + '</span> · ' + t.lines + ' บันทึก</td></tr>'; }).join('') +
        '</tbody></table></div></section>' : '';
      var more = (d.matched > d.rows.length ? d.matched - d.rows.length : 0) + (st.mat && st.mat.matched > st.mat.rows.length ? st.mat.matched - st.mat.rows.length : 0);
      var rows = list.length ? '<div class="table-wrap"><table class="t du-t"><thead><tr>' +
        '<th>เวลา</th><th>ผู้บันทึก</th><th>งาน / ลูกค้า</th><th>สินค้า / วัสดุ</th><th>Lot</th><th class="r">จำนวน</th><th></th><th></th></tr></thead><tbody>' +
        list.map(function (h) { return h.src === 'mat' ? matRow(h.u) : prodRow(h.u); }).join('') + '</tbody></table></div>' +
        (more ? '<p class="muted small" style="padding:10px 14px">มีอีก ' + more + ' รายการ — ใช้ตัวกรองหรือช่วงวันที่ที่สั้นลงเพื่อดู</p>' : '')
        : App.ui.empty('ไม่มีบันทึกในช่วงที่เลือก', 'ลองเปลี่ยนช่วงวันที่หรือตัวกรอง', 'inbox');
      return tot + '<section class="card du-list">' + rows + '</section>';
    }
    function prodRow(u) {
      var vd = u.status === 'ยกเลิก';
      return '<tr class="' + (vd ? 'void' : '') + '">' +
        '<td class="nowrap du-c-at">' + esc(fmtDT(u.at)) + '</td><td class="du-c-emp">' + esc(u.empName) + '</td>' +
        '<td class="du-c-task">' + U.coBadge(u.company) + (u.taskId ? ' <button class="link" data-task="' + esc(u.taskId) + '">' + esc(u.customer || 'เปิดงาน') + '</button>' : ' <span class="muted">–</span>') + '</td>' +
        '<td class="du-c-prod" title="' + esc(u.name) + '"><span class="du-src s-prod">' + I('box') + 'สินค้า</span><b>' + esc(u.name) + '</b><div class="muted small mono du-c-code">' + esc(u.code) + '</div>' + (u.note ? '<div class="muted small du-c-note">' + esc(u.note) + '</div>' : '') + '</td>' +
        '<td class="du-c-sub">' + esc(fmtDT(u.at)) + ' · <b>' + esc(u.empName) + '</b> · ' + esc(u.company) + (u.lot ? ' · Lot ' + esc(u.lot) : '') + (u.customer ? ' · ' + esc(u.customer) : '') + (u.note ? ' · ' + esc(u.note) : '') + '</td>' +
        '<td class="mono du-c-lot">' + esc(u.lot || '–') + '</td><td class="r num nowrap du-c-qty">' + kQty(u) + '</td>' +
        '<td class="du-c-st">' + (vd ? usagePill(u.status) + '<div class="muted small">' + esc(u.voidBy) + ': ' + esc(u.voidReason) + '</div>' : '') + '</td>' +
        '<td class="nowrap du-c-act">' + (u.canVoid ? '<button class="btn sm ghost du-del" data-void="' + esc(u.id) + '" title="ลบ (ต้องกรอก PIN · เก็บประวัติไว้)">' + I('trash') + ' ลบ</button>' : '') + '</td></tr>';
    }
    function matRow(r) {
      var q = r.qty, cls = q > 0 ? 'add' : 'use', T = st.mat.types;
      var label = r.type === T.USE ? 'หยิบไปใช้' : r.type === T.IN ? 'รับเข้า' : r.type;
      return '<tr class="du-mat' + (r.undone ? ' void' : '') + '">' +
        '<td class="nowrap du-c-at">' + esc(fmtDT(r.at)) + '</td><td class="du-c-emp">' + esc(r.empName) + '</td>' +
        '<td class="du-c-task">' + (r.taskId ? '<button class="link" data-task="' + esc(r.taskId) + '">เปิดงาน</button>' : '<span class="muted">–</span>') + '</td>' +
        '<td class="du-c-prod" title="' + esc(skLabel(r)) + '"><span class="du-src s-mat">' + I('tag') + 'วัสดุแพ็ก</span><b>' + esc(skLabel(r)) + '</b><div class="muted small du-c-code">' + esc(label) + '</div>' + (r.note ? '<div class="muted small du-c-note">' + esc(r.note) + '</div>' : '') + '</td>' +
        '<td class="du-c-sub">' + esc(fmtDT(r.at)) + ' · <b>' + esc(r.empName) + '</b> · ' + esc(label) + (r.note ? ' · ' + esc(r.note) : '') + '</td>' +
        '<td class="mono du-c-lot">–</td><td class="r num nowrap du-c-qty"><b class="du-k ' + cls + '">' + (q > 0 ? '+' : q < 0 ? '−' : '') + U.num(Math.abs(q)) + '</b> ' + esc(r.unit) + '</td>' +
        '<td class="du-c-st">' + (r.undone ? '<span class="pill nodot out">ยกเลิกแล้ว</span><div class="muted small">' + esc(r.undone.by) + (r.undone.note ? ': ' + esc(r.undone.note) : '') + '</div>' : '') + '</td>' +
        '<td class="nowrap du-c-act">' + (r.canUndo ? '<button class="btn sm ghost du-del" data-sk-undo="' + esc(r.id) + '" title="คืนยอด (ต้องระบุเหตุผลและกรอก PIN · เก็บประวัติไว้)">' + I('undo') + ' ยกเลิก</button>' : '') + '</td></tr>';
    }
    /* ---------- สต๊อกวัสดุแพ็ก (ชีต Stock) ----------
       ทุกคน: ดูยอด · ตัดใช้ (ไม่เกินยอดคงเหลือ) · ยกเลิกรายการของตนวันนี้ (เหตุผล + PIN)
       ผู้ดูแล/พนักงานสต๊อก: เพิ่ม/แก้รายการ · Minimum · รับเข้า · ปรับยอดตามนับจริง (เหตุผล + PIN) */
    if (!st.sf) st.sf = { cat: '', q: '', alert: false };
    if (!st.lf) st.lf = { type: '', itemId: '', dateFrom: U.addDays(U.ymd(), -29), dateTo: U.ymd() };
    var SK_ST = { OK: ['in', 'ปกติ'], LOW: ['low', 'ต่ำกว่า Minimum'], OUT: ['out', 'หมด'] };
    function skLabel(x) { return x.name + (x.size ? ' · ' + x.size : ''); }
    function skItem(id) { return ((st.stock && st.stock.items) || []).filter(function (x) { return x.id === id; })[0]; }
    /** บาร์โค้ดของรายการ = บาร์โค้ดที่ผูกไว้ (มีอยู่บนกล่อง) หรือรหัสรายการ (พิมพ์ฉลากติดกล่องเอง) */
    /** ชื่อผู้ดูแลสต๊อกวัสดุ (เพิ่มรายการ / รับเข้า) จากรหัสพนักงานที่หลังบ้านส่งมา */
    function skKeepers() {
      var ids = (st.stock && st.stock.keepers) || [], emps = (D.cfg && D.cfg.employees) || [];
      var names = ids.map(function (id) { var e = emps.filter(function (x) { return String(x.id).toUpperCase() === id; })[0]; return e ? e.name : id; });
      return names.length ? names.join(', ') : 'พนักงานสต๊อก / ผู้ดูแล';
    }
    function skCode(x) { return x.barcode || x.id; }
    function skByCode(code) {
      var k = String(code || '').trim().toLowerCase();
      if (!k) return null;
      return ((st.stock && st.stock.items) || []).filter(function (x) { return (x.barcode && x.barcode.toLowerCase() === k) || x.id.toLowerCase() === k; })[0] || null;
    }
    /** ผลการสแกน: { ok: fn } = เปิดหน้าตัดใช้ · { msg, code, add } = แจ้งเหตุที่ตัดไม่ได้ */
    function skScanHit(code) {
      var x = skByCode(code);
      if (!x) return { msg: 'ไม่พบบาร์โค้ดนี้ในสต๊อกวัสดุแพ็ก', code: code, add: !!(st.stock && st.stock.canManage),
        hint: st.stock && st.stock.canManage ? '' : 'ให้ ' + skKeepers() + ' เพิ่มรายการหรือผูกบาร์โค้ดก่อน' };
      if (!x.active) return { msg: skLabel(x) + ' ปิดใช้งานแล้ว', code: code };
      if (x.balance <= 0) return { msg: skLabel(x) + ' หมดแล้ว — หยิบไปใช้ไม่ได้', code: code };
      return { ok: function () { skMove(x, -1, { scanned: code }); } };
    }
    /** กล้องสแกนครั้งเดียว: onCode(code) → { ok: fn } ปิดกล้องแล้วทำต่อ · { msg } แจ้งแล้วสแกนต่อ */
    function skCam(title, sub, onCode) {
      var SC = App.pages.scanner;
      if (!SC || !SC.Engine) { App.ui.toast('ไม่พบตัวสแกน', 'err'); return; }
      U.unlockAudio && U.unlockAudio();
      var engine = null, holdT = 0, done = false;
      App.ui.modal({
        title: title, subtitle: sub, cls: 'du-cam-modal sk-cam-modal',
        body: '<div class="scan-stage du-stage"><div id="skReader"></div><div class="scan-frame"><i></i><div class="scan-line"></div></div><div class="scan-flash" id="skFlash"></div>' +
          '<div class="scan-ctrls hidden" id="skCtrls"><button class="glass-btn hidden" id="skFlip" aria-label="สลับกล้อง" title="สลับกล้อง (เลือกเลนส์)">' + I('flip') + '</button><button class="glass-btn zoom" id="skZoom" aria-label="ซูม" title="ซูม (สแกนระยะไกล)">1x</button>' +
          '<button class="glass-btn hidden" id="skTorch" aria-label="ไฟฉาย" title="ไฟฉาย">' + I('torch') + '</button></div>' +
          '<div class="scan-idle" id="skIdle"><div><span class="spinner" style="display:inline-block;width:28px;height:28px"></span><div style="margin-top:10px">กำลังเปิดกล้อง…</div></div></div></div>' +
          '<div class="alert warn hidden" id="skCamErr" style="margin-top:12px"></div>' +
          '<div class="du-last" id="skLast"><span class="muted">เล็งบาร์โค้ดบนกล่องให้อยู่ในกรอบ · เอียงหรือกลับหัวก็อ่านได้ — อ่านได้แล้วจะไปขั้นถัดไปทันที</span></div>',
        foot: '<button class="btn" data-close>ปิด</button>',
        onOpen: function (m) {
          var last = U.$('#skLast', m.el), sg = U.$('.du-stage', m.el);
          last.addEventListener('click', function (e) {
            var b = e.target.closest('[data-sk-newbc]'); if (!b) return;
            var c = b.getAttribute('data-sk-newbc'); done = true; m.close(null); skRegister(c);
          });
          engine = SC.Engine('skReader', function (code) {
            if (done) return;
            var r = onCode(code);
            if (r && r.ok) { done = true; U.beep(); U.vibrate && U.vibrate(70); var fl = U.$('#skFlash', m.el); if (fl) fl.classList.add('on'); m.close(code); r.ok(); return; }
            U.vibrate && U.vibrate([60, 60, 60]);
            last.className = 'du-last err';
            last.innerHTML = I('alert') + '<div><b>' + esc(r.msg) + '</b><small class="mono">' + esc(code) + '</small>' + (r.hint ? '<small>' + esc(r.hint) + '</small>' : '') + '</div>' +
              (r.add ? '<button type="button" class="btn sm" data-sk-newbc="' + esc(code) + '">' + I('barcode') + ' ลงทะเบียนบาร์โค้ดนี้</button>' : '');
            engine.pause(); sg.classList.add('hit'); clearTimeout(holdT);
            holdT = setTimeout(function () { if (done) return; sg.classList.remove('hit'); engine.resume(true); }, 1400);
          });
          var zb = U.$('#skZoom', m.el), tb = U.$('#skTorch', m.el);
          zb.onclick = function () { engine.cycleZoom().then(function (t) { zb.textContent = t; zb.classList.toggle('on', engine.zoomed()); }); };
          tb.onclick = function () { engine.toggleTorch().then(function (on) { tb.classList.toggle('on', on); }).catch(function (e) { App.ui.toast(e.message, 'warn'); }); };
          var fb = U.$('#skFlip', m.el);
          function camUi() { zb.textContent = engine.zoomLabel(); zb.classList.toggle('on', engine.zoomed()); tb.classList.toggle('hidden', !engine.hasTorch()); tb.classList.remove('on'); }
          // สลับกล้อง/เลนส์ เหมือนหน้าสแกนตัดสต๊อก — เครื่องจำกล้องที่เลือกไว้ใช้ครั้งต่อไป
          fb.onclick = function () {
            fb.disabled = true;
            engine.switchCamera().then(function (name) { camUi(); App.ui.toast('ใช้กล้อง: ' + name, 'info'); })
              .catch(function (e) { App.ui.toast(e.message, 'warn'); })
              .then(function () { fb.disabled = false; });
          };
          engine.start().then(function () {
            var i = U.$('#skIdle', m.el); if (i) i.remove();
            U.$('#skCtrls', m.el).classList.remove('hidden');
            camUi();
            if (navigator.mediaDevices.enumerateDevices) navigator.mediaDevices.enumerateDevices().then(function (l) {
              fb.classList.toggle('hidden', (l || []).filter(function (d) { return d.kind === 'videoinput'; }).length < 2);
            }).catch(function () {});
          }).catch(function (e) {
            var i = U.$('#skIdle', m.el); if (i) i.remove();
            var b = U.$('#skCamErr', m.el); b.innerHTML = I('alert') + '<div>' + esc(e.message) + '<div class="small" style="margin-top:4px">ใช้เครื่องยิงบาร์โค้ด หรือพิมพ์รหัสในช่องบนหน้าสต๊อกแทนได้</div></div>'; b.classList.remove('hidden');
          });
        },
        onClose: function () { done = true; clearTimeout(holdT); if (engine) engine.stop(); }
      });
    }
    /** Code 128 (ชุด B + ชุด C สำหรับตัวเลขยาว ๆ ให้แท่งสั้นลง) → SVG */
    var C128 = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 ' +
      '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 ' +
      '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 ' +
      '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 ' +
      '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 ' +
      '114131 311141 411131 211412 211214 211232 2331112').split(' ');
    function c128Vals(s) {
      var v = [], set = '', i = 0;
      function to(t) { if (set !== t) { v.push(set ? (t === 'C' ? 99 : 100) : (t === 'C' ? 105 : 104)); set = t; } }
      while (i < s.length) {
        var run = 0; while (i + run < s.length && /\d/.test(s[i + run])) run++;
        if (run >= 4 || (run >= 2 && run === s.length)) {
          if (run % 2) { to('B'); v.push(s.charCodeAt(i) - 32); i++; run--; }
          to('C'); while (run >= 2) { v.push(+s.substr(i, 2)); i += 2; run -= 2; }
        } else { to('B'); v.push(s.charCodeAt(i) - 32); i++; }
      }
      var sum = v[0]; for (var j = 1; j < v.length; j++) sum += j * v[j];
      v.push(sum % 103, 106);
      return v;
    }
    function c128Svg(s) {
      var x = 10, bars = '';
      c128Vals(s).forEach(function (val) {
        C128[val].split('').forEach(function (w, k) { w = +w; if (!(k % 2)) bars += 'M' + x + ' 0h' + w + 'v40h-' + w + 'z'; x += w; });
      });
      return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + (x + 10) + ' 40" preserveAspectRatio="none" shape-rendering="crispEdges"><path d="' + bars + '" fill="#000"/></svg>';
    }
    /** พิมพ์ฉลากบาร์โค้ด (ตัดตามเส้นประแล้วติดที่กล่อง) */
    function skPrint(list) {
      list = list.filter(function (x) { return x.active; });
      if (!list.length) { App.ui.toast('ไม่มีรายการที่พิมพ์ฉลากได้', 'warn'); return; }
      var w = window.open('', '_blank');
      if (!w) { App.ui.toast('เบราว์เซอร์บล็อกหน้าต่างใหม่ — อนุญาต Pop-up แล้วลองอีกครั้ง', 'err', 5000); return; }
      var lbl = list.map(function (x) {
        return '<div class="lb"><div class="n">' + esc(x.name) + '</div><div class="s">' + esc([x.cat, x.size].filter(Boolean).join(' · ')) + '</div>' +
          c128Svg(skCode(x)) + '<div class="c">' + esc(skCode(x)) + '</div></div>';
      }).join('');
      w.document.write('<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ฉลากบาร์โค้ดวัสดุแพ็ก</title><style>' +
        '@page{size:A4;margin:8mm}body{margin:0;font-family:system-ui,"Noto Sans Thai","Leelawadee UI",sans-serif;color:#000}' +
        '.bar{position:sticky;top:0;background:#fff;padding:10px 12px;border-bottom:1px solid #ddd;display:flex;gap:10px;align-items:center;flex-wrap:wrap}' +
        '.bar button{font:inherit;font-weight:700;padding:8px 18px;border-radius:8px;border:0;background:#1e3a8a;color:#fff;cursor:pointer}.bar span{color:#555;font-size:13px}' +
        '.grid{display:flex;flex-wrap:wrap;gap:3mm;padding:3mm}.lb{width:62mm;height:34mm;box-sizing:border-box;border:1px dashed #999;border-radius:2mm;padding:2mm 3mm;display:flex;flex-direction:column;break-inside:avoid;overflow:hidden}' +
        '.n{font-weight:700;font-size:10pt;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.s{font-size:8pt;color:#333;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
        '.lb svg{display:block;width:100%;height:13mm;margin-top:auto}.c{font:8.5pt ui-monospace,Consolas,monospace;text-align:center;letter-spacing:.5px;margin-top:.6mm}' +
        '@media print{.bar{display:none}}</style></head><body><div class="bar"><b>ฉลากบาร์โค้ด ' + list.length + ' รายการ</b><button onclick="print()">พิมพ์</button><span>ตัดตามเส้นประแล้วติดที่กล่อง · สแกนแล้วกรอกจำนวนเพื่อตัดสต๊อก</span></div>' +
        '<div class="grid">' + lbl + '</div></body></html>');
      w.document.close();
      // คอมพิวเตอร์: เปิดหน้าพิมพ์ให้เลย · มือถือ: กดปุ่ม "พิมพ์" / แชร์เอง
      var ua = navigator.userAgent || '';
      if (!/iPad|iPhone|iPod|Android/i.test(ua) && !(/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) setTimeout(function () { try { w.focus(); w.print(); } catch (e) {} }, 350);
    }
    function loadStock() {
      var lf = st.lf;
      return Promise.all([D.call('listStock', {}), D.call('stockLog', { type: lf.type, itemId: lf.itemId, dateFrom: lf.dateFrom, dateTo: lf.dateTo })])
        .then(function (r) {
          st.stock = r[0]; st.slog = r[1];
          if (!U.$('#duTabs', view)) return;
          tabs(); if (st.tab === 'stock') drawStock();
        }, function (e) {
          if (!U.$('#duTabs', view)) return;
          if (st.tab === 'stock') { var b = U.$('#duBody', view); if (b) b.innerHTML = '<div class="card card-pad">' + App.ui.errorBox(e) + '</div>'; }
        });
    }
    function skCard(x, mgr) {
      var s = SK_ST[x.state] || SK_ST.OK, pct = x.min > 0 ? Math.max(x.balance > 0 ? 3 : 0, Math.min(100, x.balance / (x.min * 2) * 100)) : (x.balance > 0 ? 100 : 0);
      return '<article class="card sk-item sk-' + x.state.toLowerCase() + (x.active ? '' : ' off') + '" data-id="' + esc(x.id) + '">' +
        '<div class="sk-i-top"><div class="sk-i-n"><small class="sk-i-cat">' + esc(x.cat) + '</small><b title="' + esc(x.name) + '">' + esc(x.name) + '</b>' + (x.size ? '<span title="' + esc(x.size) + '">' + esc(x.size) + '</span>' : '') + '</div>' +
          (x.active ? '<span class="pill ' + s[0] + '">' + s[1] + '</span>' : '<span class="pill neutral">ปิดใช้งาน</span>') + '</div>' +
        '<div class="sk-i-bal"><b class="num">' + U.num(x.balance) + '</b><span>' + esc(x.unit) + '</span></div>' +
        '<div class="sk-bar" title="' + (x.min > 0 ? 'เส้นกลาง = Minimum ' + U.num(x.min) : 'ยังไม่ได้ตั้ง Minimum') + '"><i style="width:' + pct.toFixed(1) + '%"></i>' + (x.min > 0 ? '<em></em>' : '') + '</div>' +
        (mgr ? '<div class="sk-i-min">Minimum <b class="num">' + (x.min > 0 ? U.num(x.min) + ' ' + esc(x.unit) : 'ไม่ได้ตั้ง') + '</b></div>' +
        '' : '') + (mgr ? '<div class="sk-i-bc" title="' + (x.barcode ? 'บาร์โค้ดบนกล่อง' : 'รหัสรายการ — พิมพ์ฉลากบาร์โค้ดจากเมนู ⋯') + '">' + I('barcode') + '<span class="mono">' + esc(skCode(x)) + '</span></div>' : '') +
        (x.mismatch !== undefined ? '<div class="sk-warn">' + I('alert') + '<span>ยอดในชีต Stock ไม่ตรงกับประวัติ (ประวัติ ' + U.num(x.mismatch) + ') — มีการแก้ตัวเลขในชีตโดยตรง</span></div>' : '') +
        '<div class="sk-i-act">' +
          (x.active ? '<button type="button" class="btn primary sk-use" data-sk-use="' + esc(x.id) + '"' + (x.balance > 0 ? '' : ' disabled title="หมดสต๊อก"') + '>' + I('minus') + ' หยิบไปใช้</button>' : '') +
          (mgr && x.active ? '<button type="button" class="btn success sk-in" data-sk-in="' + esc(x.id) + '">' + I('plus') + ' รับเข้า</button>' : '') +
          '<button type="button" class="icon-btn sk-more" data-sk-more="' + esc(x.id) + '" aria-label="ตัวเลือกเพิ่มเติม ' + esc(skLabel(x)) + '" title="ประวัติ' + (mgr ? ' / ปรับยอด / แก้ไข' : '') + '">' + I('more') + '</button>' +
        '</div></article>';
    }
    function skLogHtml(g) {
      if (!g) return App.ui.loading(4);
      if (!g.rows.length) return App.ui.empty('ไม่มีความเคลื่อนไหวในช่วงที่เลือก', 'ลองเปลี่ยนช่วงวันที่หรือประเภท', 'inbox');
      var T = g.types;
      return '<div class="sk-rows">' + g.rows.map(function (r) {
        var cls = r.qty < 0 ? 'use' : r.qty > 0 ? 'add' : 'zero';
        return '<div class="sk-row' + (r.undone ? ' void' : '') + '">' +
          '<div class="sk-r-t"><span class="sk-type sk-t-' + cls + '">' + esc(r.type) + '</span><b class="sk-r-n" title="' + esc(skLabel(r)) + '">' + esc(skLabel(r)) + '</b></div>' +
          '<div class="sk-r-q num ' + cls + '">' + (r.type === T.EDIT ? '' : (r.qty > 0 ? '+' : r.qty < 0 ? '−' : '') + U.num(Math.abs(r.qty)) + ' <small>' + esc(r.unit) + '</small>') + '</div>' +
          '<div class="sk-r-m"><span>' + esc(fmtDT(r.at)) + '</span><span>' + esc(r.empName) + '</span>' +
            (r.type === T.EDIT ? '' : '<span class="num">คงเหลือ ' + U.num(r.before) + ' → <b>' + U.num(r.after) + '</b></span>') +
            (r.taskId ? '<button class="link" data-task="' + esc(r.taskId) + '">เปิดงาน</button>' : '') + '</div>' +
          (r.note ? '<div class="sk-r-note">' + esc(r.note) + '</div>' : '') +
          (r.undone ? '<div class="sk-r-note sk-r-undo">' + I('undo') + ' ยกเลิกแล้วโดย ' + esc(r.undone.by) + ' · ' + esc(fmtDT(r.undone.at)) + (r.undone.note ? ' · ' + esc(r.undone.note) : '') + '</div>' : '') +
          (r.canUndo ? '<button type="button" class="btn sm ghost sk-r-act" data-sk-undo="' + esc(r.id) + '" title="คืนยอด (ต้องระบุเหตุผลและกรอก PIN · เก็บประวัติไว้)">' + I('undo') + ' ยกเลิก</button>' : '') +
          '</div>';
      }).join('') + '</div>' + (g.matched > g.rows.length ? '<p class="muted small" style="padding:10px 14px">แสดง ' + g.rows.length + ' จาก ' + g.matched + ' รายการ — ใช้ตัวกรองเพื่อดูเพิ่ม</p>' : '');
    }
    function drawStock() {
      var body = U.$('#duBody', view), d = st.stock, sf = st.sf, lf = st.lf;
      if (!d) { body.innerHTML = '<div class="card card-pad">' + App.ui.loading(6) + '</div>'; return; }
      var mgr = d.canManage, q = sf.q.trim().toLowerCase();
      var act = d.items.filter(function (x) { return x.active; });
      var list = d.items.filter(function (x) {
        if (sf.cat && x.cat !== sf.cat) return false;
        if (sf.alert && (!x.active || x.state === 'OK')) return false;
        if (q && [x.name, x.size, x.cat, x.note, x.barcode, x.id].join('\n').toLowerCase().indexOf(q) < 0) return false;
        return true;
      });
      var cats = d.cats.filter(function (c) { return d.items.some(function (x) { return x.cat === c; }); });
      // ตารางเดียวเรียงตามหมวด (หมวดแสดงบนการ์ด) — จอกว้างไม่เหลือช่องว่างเป็นแถว ๆ
      var groups = list.length ? '<div class="sk-grid">' + list.map(function (x) { return skCard(x, mgr); }).join('') + '</div>' : '';
      var logItem = lf.itemId ? skItem(lf.itemId) : null;
      body.innerHTML = '<div class="sk-wrap' + (mgr ? '' : ' sk-worker') + (act.length ? '' : ' sk-none') + '">' +
        '<section class="card card-pad sk-head">' +
          '<div class="sk-scan">' +
            '<button type="button" class="du-cam sk-bigcam" id="skCam"' + (act.length ? '' : ' disabled') + '><span class="du-cam-i">' + I('scan') + '</span><span class="du-cam-t"><b>กดเพื่อสแกน</b><small>สแกนบาร์โค้ดที่กล่อง เพื่อหยิบวัสดุไปใช้</small></span></button>' +
            '<div class="prod-pick du-find sk-scan-in">' + I('barcode') + '<input class="input" id="skScan" placeholder="ยิงเครื่องสแกน หรือพิมพ์บาร์โค้ด" autocomplete="off" enterkeyhint="go" aria-label="บาร์โค้ดวัสดุแพ็ก"' + (act.length ? '' : ' disabled') + '></div>' +
          '</div>' +
          '<div class="sk-sum">' +
            '<button type="button" class="sk-tile' + (!sf.alert ? ' on' : '') + '" data-sk-alert="0"><span>วัสดุทั้งหมด</span><b class="num">' + act.length + '</b></button>' +
            '<button type="button" class="sk-tile warn' + (sf.alert ? ' on' : '') + '" data-sk-alert="1"><span>ต่ำกว่า Minimum</span><b class="num">' + d.low + '</b></button>' +
            '<button type="button" class="sk-tile bad' + (sf.alert ? ' on' : '') + '" data-sk-alert="1"><span>หมดสต๊อก</span><b class="num">' + d.out + '</b></button>' +
            (mgr ? '<div class="sk-mgr">' +
              '<button type="button" class="btn sk-reg" id="skReg">' + I('barcode') + ' <span class="sk-hide-s">ลงทะเบียน</span>บาร์โค้ด</button>' +
              '<button type="button" class="btn sk-add" id="skAdd">' + I('plus') + ' เพิ่มรายการ</button></div>' : '') +
          '</div>' +
          '<div class="sk-filters"><div class="dp-q">' + I('search') + '<input class="input" type="search" id="skQ" placeholder="ค้นหาชื่อ ขนาด บาร์โค้ด…" value="' + esc(sf.q) + '"></div>' +
            '<div class="sk-chips" role="group" aria-label="หมวดวัสดุ"><button type="button" class="chip' + (!sf.cat ? ' on' : '') + '" data-sk-cat="">ทั้งหมด</button>' +
            cats.map(function (c) { return '<button type="button" class="chip' + (sf.cat === c ? ' on' : '') + '" data-sk-cat="' + esc(c) + '">' + esc(c) + '</button>'; }).join('') + '</div></div>' +
          '<div class="muted small sk-note">' + I('shield') + '<span>บันทึกในชื่อ <b>' + esc(D.user.name) + '</b> พร้อมเวลา · ดูย้อนหลังได้ที่แท็บ "ประวัติ"' + (mgr ? '' : ' · เพิ่มรายการและรับเข้าวัสดุ: <b>' + esc(skKeepers()) + '</b>') + '</span></div>' +
        '</section>' +
        (groups || '<div class="card card-pad">' + (d.items.length ? App.ui.empty('ไม่พบวัสดุตามตัวกรอง', 'ลองล้างคำค้นหาหรือเลือกหมวดทั้งหมด', 'search')
          : App.ui.empty('ยังไม่มีรายการวัสดุแพ็ก', mgr ? 'กด "เพิ่มรายการ" เพื่อเริ่มต้น — เช่น สติ๊กเกอร์ ขวด ฝาขวด ซอง กล่อง' : 'ผู้เพิ่มรายการวัสดุได้: ' + skKeepers(), 'box')) + '</div>') +
        (mgr ? '<section class="card sk-log"><div class="sk-log-h"><h3>ความเคลื่อนไหว' + (logItem ? ': ' + esc(skLabel(logItem)) + ' <button type="button" class="link" id="skLogAll">ดูทุกรายการ</button>' : '') + '</h3>' +
          '<div class="sk-log-f"><select class="select input" id="skLType"><option value="">ทุกประเภท</option>' + Object.keys(d.types).map(function (k) { var v = d.types[k]; return '<option' + (lf.type === v ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join('') + '</select>' +
          '<label class="dp-date"><span>ตั้งแต่</span><input class="input" type="date" id="skLFrom" value="' + esc(lf.dateFrom) + '"></label>' +
          '<label class="dp-date"><span>ถึง</span><input class="input" type="date" id="skLTo" value="' + esc(lf.dateTo) + '"></label></div></div>' +
          '<div id="skLog">' + skLogHtml(st.slog) + '</div></section>' : '') +
        '</div>';
      bindStock(body);
    }
    function bindStock(body) {
      var wrap = U.$('.sk-wrap', body);
      var deb = U.debounce(function () { var p = U.$('#skQ', body); if (!p) return; st.sf.q = p.value; var pos = p.selectionStart; drawStock(); var n = U.$('#skQ', body); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} } }, 250);
      U.$('#skQ', body).addEventListener('input', deb);
      var reLog = function () { var lg = U.$('#skLog', body); if (lg) lg.innerHTML = App.ui.loading(4); st.slog = null; loadStock(); };
      // ส่วนความเคลื่อนไหว: แสดงเฉพาะพนักงานสต๊อก / ผู้ดูแล (คนอื่นดูที่แท็บประวัติ)
      if (U.$('#skLType', body)) {
      U.$('#skLType', body).onchange = function () { st.lf.type = this.value; reLog(); };
      U.$('#skLFrom', body).onchange = function () { st.lf.dateFrom = this.value; reLog(); };
      U.$('#skLTo', body).onchange = function () { st.lf.dateTo = this.value; reLog(); };
      }
      // เครื่องยิงบาร์โค้ด (USB / Bluetooth) พิมพ์รหัสแล้วกด Enter ให้เอง
      var scan = U.$('#skScan', body);
      scan.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        var v = scan.value.trim(); if (!v) return;
        var r = skScanHit(v);
        if (r.ok) { scan.value = ''; U.beep(); r.ok(); return; }
        U.vibrate && U.vibrate([60, 60, 60]); scan.select();
        if (r.add) {
          App.ui.confirm({ title: 'ไม่พบบาร์โค้ดนี้', body: '<div class="muted">บาร์โค้ด <b class="mono">' + esc(v) + '</b> ยังไม่ได้ลงทะเบียน — ผูกกับรายการเดิม หรือเพิ่มเป็นรายการใหม่</div>', okText: 'ลงทะเบียนบาร์โค้ด' })
            .then(function (y) { if (y) { scan.value = ''; skRegister(v); } });
        } else App.ui.toast(r.msg + (r.hint ? ' — ' + r.hint : ''), 'err', 4500);
      });
      U.$('#skCam', body).onclick = function () { skCam('สแกนหยิบวัสดุไปใช้', 'สแกนบาร์โค้ดที่ติดบนกล่องวัสดุ แล้วใส่จำนวน', skScanHit); };
      var pr = U.$('#skPrint', body);
      if (pr) pr.onclick = function () {
        var shown = U.$$('.sk-item[data-id]', body).map(function (el) { return skItem(el.getAttribute('data-id')); }).filter(Boolean);
        skPrint(shown);
      };
      wrap.addEventListener('click', function (e) {
        var b;
        if ((b = e.target.closest('[data-sk-cat]'))) { st.sf.cat = b.getAttribute('data-sk-cat'); return drawStock(); }
        if ((b = e.target.closest('[data-sk-alert]'))) { st.sf.alert = b.getAttribute('data-sk-alert') === '1'; return drawStock(); }
        if ((b = e.target.closest('[data-sk-use]'))) return skMove(skItem(b.getAttribute('data-sk-use')), -1);
        if ((b = e.target.closest('[data-sk-in]'))) return skMove(skItem(b.getAttribute('data-sk-in')), 1);
        if ((b = e.target.closest('[data-sk-more]'))) return skMore(skItem(b.getAttribute('data-sk-more')));
        if ((b = e.target.closest('[data-sk-undo]'))) return skUndo(b.getAttribute('data-sk-undo'));
        if (e.target.closest('#skAdd')) return skForm(null);
        if (e.target.closest('#skReg')) return skRegister('');
        if (e.target.closest('#skLogAll')) { st.lf.itemId = ''; return reLog(); }
      });
    }
    /** ตัดใช้ (sign −1) / รับเข้า (sign +1) ทีละรายการ — ส่ง requestId เดิมถ้ากดซ้ำ (กันบันทึกซ้ำ) */
    function skMove(x, sign, opt) {
      if (!x) return;
      var use = sign < 0, req = U.uuid(), busy = false;
      var tasks = use ? D.mine.filter(function (t) { return t.status !== ST().CANCELLED && canWork(t); }) : [];
      App.ui.modal({
        title: use ? 'หยิบวัสดุไปใช้' : 'รับเข้าวัสดุแพ็ก', subtitle: esc(x.cat) + ' · <b>' + esc(skLabel(x)) + '</b>' + (opt && opt.scanned ? ' <span class="sk-scanned">' + I('barcode') + ' สแกนแล้ว</span>' : ''), cls: 'sk-modal', sticky: true,
        body: '<div class="sk-m-bal"><span>คงเหลือตอนนี้</span><b class="num">' + U.num(x.balance) + ' ' + esc(x.unit) + '</b>' + (x.min > 0 ? '<small>Minimum ' + U.num(x.min) + '</small>' : '') + '</div>' +
          '<div class="field"><label for="skQty">จำนวนที่' + (use ? 'ใช้' : 'รับเข้า') + ' (' + esc(x.unit) + ')</label>' +
          '<div class="du-step sk-step"><button type="button" data-st="-1" aria-label="ลดจำนวน">' + I('minus') + '</button><input class="input num" id="skQty" value="1" inputmode="decimal" autocomplete="off"><button type="button" data-st="1" aria-label="เพิ่มจำนวน">' + I('plus') + '</button></div>' +
          '<div class="sk-after" id="skAfter"></div></div>' +
          (use && tasks.length ? '<div class="field"><label for="skTask">งานแพ็ก <span class="muted">(ไม่บังคับ)</span></label><select class="select input" id="skTask"><option value="">— ไม่ระบุงาน —</option>' +
            tasks.map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.company + ' · ' + (t.customerName || String(t.rawText || '').split('\n')[0].slice(0, 40)) + ' · ' + t.status) + '</option>'; }).join('') + '</select></div>' : '') +
          '<div class="field"><label for="skNote">หมายเหตุ <span class="muted">(ไม่บังคับ)</span></label><input class="input" id="skNote" maxlength="300" placeholder="' + (use ? 'เช่น แพ็กออเดอร์ลูกค้า …' : 'เช่น เลขที่ใบส่งของ / ผู้ขาย') + '"></div>' +
          '<div class="dp-err" id="skErr"></div>',
        foot: '<button class="btn" data-close>ยกเลิก</button><button class="btn ' + (use ? 'primary' : 'success') + '" id="skGo">' + I('check') + (use ? ' บันทึกหยิบไปใช้' : ' บันทึกรับเข้า') + '</button>',
        onOpen: function (m) {
          var qi = U.$('#skQty', m.el), after = U.$('#skAfter', m.el), err = U.$('#skErr', m.el), go = U.$('#skGo', m.el);
          function val() { return Number(String(qi.value).replace(/,/g, '')); }
          function upd() {
            var n = val(), left = Math.round((x.balance + sign * (n || 0)) * 1000) / 1000;
            err.textContent = ''; qi.classList.remove('invalid');
            if (!(n > 0)) { after.innerHTML = '<span class="t-warn">ใส่จำนวนมากกว่า 0</span>'; go.disabled = true; return; }
            if (left < 0) { after.innerHTML = '<span class="t-bad">' + I('alert') + ' เกินยอดคงเหลือ — ตัดได้ไม่เกิน ' + U.num(x.balance) + ' ' + esc(x.unit) + '</span>'; go.disabled = true; return; }
            var s = left <= 0 ? 'OUT' : (x.min > 0 && left <= x.min) ? 'LOW' : 'OK';
            after.innerHTML = 'คงเหลือหลังบันทึก <b class="num">' + U.num(left) + ' ' + esc(x.unit) + '</b>' + (s !== 'OK' ? ' <span class="pill ' + SK_ST[s][0] + '">' + SK_ST[s][1] + '</span>' : '');
            go.disabled = false;
          }
          qi.addEventListener('input', function () { qi.value = qi.value.replace(/[^\d.,]/g, ''); upd(); });
          qi.addEventListener('focus', function () { qi.select(); });
          qi.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if (!go.disabled) go.click(); } });
          U.$$('[data-st]', m.el).forEach(function (b) { b.onclick = function () { var n = Math.round(((val() || 0) + Number(b.getAttribute('data-st'))) * 1000) / 1000; if (n > 0) { qi.value = String(n); upd(); } }; });
          setTimeout(function () { qi.focus(); }, 60);
          upd();
          go.onclick = function () {
            if (busy || go.disabled) return;
            busy = true; App.ui.btnBusy(go, true, 'กำลังบันทึก…');
            var tk = U.$('#skTask', m.el);
            D.call(use ? 'useStock' : 'receiveStock', { requestId: req, taskId: tk ? tk.value : '', note: U.$('#skNote', m.el).value.trim(), items: [{ id: x.id, qty: String(val()) }] })
              .then(function (r) {
                var y = r.items[0];
                m.close(true);
                App.ui.toast((use ? 'หยิบไปใช้ ' : 'รับเข้า ') + skLabel(x) + ' ' + U.num(val()) + ' ' + x.unit + ' · คงเหลือ ' + U.num(y.balance), 'ok');
                if (use && y.state !== 'OK') App.ui.toast(skLabel(x) + (y.state === 'OUT' ? ' หมดแล้ว' : ' ต่ำกว่า Minimum แล้ว') + ' — แจ้งพนักงานสต๊อกเพื่อสั่งเพิ่ม', 'warn', 6000);
                if (tk && tk.value) delete D.dcache[tk.value]; st.data = null;   // ประวัติโหลดใหม่เมื่อเปิดแท็บ
                loadStock();
              }, function (e) { err.textContent = e.message; busy = false; App.ui.btnBusy(go, false); });
          };
        }
      });
    }
    function skMore(x) {
      if (!x) return;
      var mgr = st.stock.canManage, items = [{ label: 'ดูประวัติรายการนี้', icon: 'history', value: 'log' }];
      if (x.active) items.push({ label: 'พิมพ์ฉลากบาร์โค้ด', icon: 'print', value: 'print' });
      if (mgr) items.push({ label: 'ปรับยอดตามนับจริง', icon: 'clipboard', value: 'adj' }, { label: 'แก้ไขรายการ / Minimum', icon: 'edit', value: 'edit' });
      menu(skLabel(x), items).then(function (v) {
        if (v === 'log' && !mgr) { st.tab = 'hist'; st.f.q = x.name; st.f.src = 'mat'; st.data = null; return draw(); }
        if (v === 'log') { st.lf.itemId = x.id; st.slog = null; drawStock(); var lg = U.$('.sk-log', view); if (lg) lg.scrollIntoView({ behavior: 'smooth', block: 'start' }); loadStock(); }
        if (v === 'adj') skAdjust(x);
        if (v === 'edit') skForm(x);
        if (v === 'print') skPrint([x]);
      });
    }
    function skAdjust(x) {
      App.ui.modal({
        title: 'ปรับยอดตามนับจริง', subtitle: '<b>' + esc(skLabel(x)) + '</b> · ยอดในระบบ ' + U.num(x.balance) + ' ' + esc(x.unit), sticky: true,
        body: '<div class="form-grid"><div class="field"><label for="skCnt">ยอดที่นับได้จริง (' + esc(x.unit) + ')</label><input class="input num" id="skCnt" inputmode="decimal" autocomplete="off" placeholder="' + esc(String(x.balance)) + '"></div>' +
          '<div class="field"><label>ส่วนต่าง</label><div class="sk-diff" id="skDiff">–</div></div></div>' +
          '<div class="field"><label for="skWhy">เหตุผล</label><input class="input" id="skWhy" maxlength="300" placeholder="เช่น นับสต๊อกสิ้นเดือน · ของชำรุด"></div>' +
          '<div class="muted small">ระบบบันทึกส่วนต่าง ยอดก่อน/หลัง ผู้ปรับ และเวลาในชีต Stock_Log · ขั้นต่อไปต้องกรอก PIN</div><div class="dp-err" id="skErr"></div>',
        foot: '<button class="btn" data-close>ยกเลิก</button><button class="btn primary" id="skGo">ถัดไป</button>',
        onOpen: function (m) {
          var ci = U.$('#skCnt', m.el), df = U.$('#skDiff', m.el), err = U.$('#skErr', m.el);
          ci.addEventListener('input', function () {
            ci.value = ci.value.replace(/[^\d.,]/g, '');
            var n = Number(ci.value.replace(/,/g, '')), d = Math.round((n - x.balance) * 1000) / 1000;
            df.innerHTML = ci.value === '' || !isFinite(n) ? '–' : '<b class="num ' + (d < 0 ? 't-bad' : d > 0 ? 't-ok' : '') + '">' + (d > 0 ? '+' : d < 0 ? '−' : '') + U.num(Math.abs(d)) + ' ' + esc(x.unit) + '</b>';
          });
          setTimeout(function () { ci.focus(); }, 60);
          U.$('#skGo', m.el).onclick = function () {
            var n = Number(ci.value.replace(/,/g, '')), why = U.$('#skWhy', m.el).value.trim();
            if (ci.value === '' || !isFinite(n) || n < 0) { err.textContent = 'กรุณากรอกยอดที่นับได้ (ตั้งแต่ 0 ขึ้นไป)'; ci.focus(); return; }
            if (n === x.balance) { err.textContent = 'ยอดนับจริงตรงกับระบบแล้ว ไม่ต้องปรับ'; return; }
            if (!why) { err.textContent = 'กรุณาระบุเหตุผล'; U.$('#skWhy', m.el).focus(); return; }
            m.close(true);
            var req = U.uuid();
            App.ui.pin('ปรับยอด ' + skLabel(x) + ' เป็น ' + U.num(n) + ' ' + x.unit, {
              title: 'กรอก PIN ของคุณเพื่อปรับยอด', hint: 'PIN ของ ' + D.user.name, manual: true,
              submit: function (pin) { return D.call('adjustStock', { id: x.id, counted: String(n), reason: why, pin: pin, requestId: req }); }
            }).then(function (r) { if (r) { App.ui.toast('ปรับยอด ' + skLabel(x) + ' เป็น ' + U.num(r.balance) + ' ' + x.unit + ' แล้ว', 'ok'); loadStock(); } });
          };
        }
      });
    }
    /** ลงทะเบียนบาร์โค้ด: สแกน / ยิงบาร์โค้ดบนกล่อง → เลือกรายการวัสดุที่จะผูก (หรือเพิ่มรายการใหม่) — เฉพาะผู้ดูแลสต๊อกวัสดุ */
    function skRegister(code) {
      var d = st.stock, req = U.uuid(), busy = false, pick = '', q = '';
      var items = d.items.filter(function (x) { return x.active; });
      App.ui.modal({
        title: 'ลงทะเบียนบาร์โค้ด', subtitle: 'ผูกบาร์โค้ดบนกล่องกับรายการวัสดุ — ครั้งต่อไปสแกนแล้วเจอรายการทันที', sticky: true, cls: 'sk-reg-modal',
        body: '<div class="sk-reg-step"><span class="du-sn">1</span><b>สแกนบาร์โค้ดบนกล่อง</b></div>' +
          '<div class="sk-bc-in"><input class="input mono" id="srCode" maxlength="64" value="' + esc(code || '') + '" placeholder="ยิง / พิมพ์บาร์โค้ด" autocomplete="off" enterkeyhint="next" aria-label="บาร์โค้ด">' +
            '<button type="button" class="btn primary" id="srCam">' + I('scan') + ' สแกน</button></div>' +
          '<div class="sk-reg-msg" id="srMsg"></div>' +
          '<div class="sk-reg-step"><span class="du-sn">2</span><b>เลือกรายการที่จะผูก</b></div>' +
          '<div class="dp-q">' + I('search') + '<input class="input" type="search" id="srQ" placeholder="ค้นหาชื่อ ขนาด…" autocomplete="off"></div>' +
          '<div class="sk-reg-list" id="srList" role="radiogroup" aria-label="รายการวัสดุ"></div>' +
          '<button type="button" class="btn sk-reg-new" id="srNew">' + I('plus') + ' ไม่มีในรายการ — เพิ่มรายการใหม่ด้วยบาร์โค้ดนี้</button>' +
          '<div class="dp-err" id="srErr"></div>',
        foot: '<button class="btn" data-close>ยกเลิก</button><button class="btn primary" id="srGo" disabled>' + I('check') + ' บันทึกบาร์โค้ด</button>',
        onOpen: function (m) {
          var inp = U.$('#srCode', m.el), msg = U.$('#srMsg', m.el), list = U.$('#srList', m.el), err = U.$('#srErr', m.el), go = U.$('#srGo', m.el);
          var val = function () { return inp.value.replace(/\s+/g, '').trim(); };
          var sync = function () {
            var v = val(), o = v ? skByCode(v) : null;
            msg.className = 'sk-reg-msg' + (o ? ' warn' : v ? ' ok' : '');
            msg.innerHTML = o ? I('alert') + '<span>บาร์โค้ดนี้ผูกกับ <b>' + esc(skLabel(o)) + '</b> อยู่แล้ว</span>'
              : v ? I('check') + '<span>บาร์โค้ดใหม่ — เลือกรายการด้านล่าง</span>' : '';
            go.disabled = !v || !!o || !pick;
            U.$('#srNew', m.el).disabled = !v || !!o;
          };
          var drawList = function () {
            var k = q.trim().toLowerCase();
            var rows = items.filter(function (x) { return !k || (x.name + ' ' + x.size + ' ' + x.cat).toLowerCase().indexOf(k) >= 0; });
            list.innerHTML = rows.length ? rows.map(function (x) {
              return '<button type="button" role="radio" aria-checked="' + (pick === x.id) + '" class="sk-reg-it' + (pick === x.id ? ' on' : '') + '" data-sr="' + esc(x.id) + '">' +
                '<span class="sk-reg-n"><small>' + esc(x.cat) + '</small><b>' + esc(skLabel(x)) + '</b></span>' +
                '<span class="sk-reg-bc">' + (x.barcode ? 'มีบาร์โค้ดแล้ว <span class="mono">' + esc(x.barcode) + '</span> · จะเปลี่ยน' : 'ยังไม่มีบาร์โค้ด') + '</span></button>';
            }).join('') : '<div class="muted small" style="padding:10px">ไม่พบรายการ</div>';
          };
          inp.addEventListener('input', sync);
          inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); sync(); U.$('#srQ', m.el).focus(); } });
          U.$('#srQ', m.el).addEventListener('input', function () { q = this.value; drawList(); });
          list.addEventListener('click', function (e) {
            var b = e.target.closest('[data-sr]'); if (!b) return;
            pick = b.getAttribute('data-sr'); err.textContent = ''; drawList(); sync();
          });
          U.$('#srCam', m.el).onclick = function () {
            skCam('ลงทะเบียนบาร์โค้ด', 'เล็งบาร์โค้ดที่ติดบนกล่องวัสดุ', function (c) {
              var o = skByCode(c);
              if (o) return { msg: 'บาร์โค้ดนี้ผูกกับ ' + skLabel(o) + ' อยู่แล้ว' };
              return { ok: function () { inp.value = c; sync(); } };
            });
          };
          U.$('#srNew', m.el).onclick = function () { var v = val(); if (!v) return; m.close(null); skForm(null, v); };
          go.onclick = function () {
            if (busy) return;
            var v = val(), x = skItem(pick);
            if (!v) { err.textContent = 'กรุณาสแกนบาร์โค้ด'; inp.focus(); return; }
            if (!/^[\x21-\x7e]+$/.test(v)) { err.textContent = 'บาร์โค้ดต้องเป็นตัวอักษรภาษาอังกฤษ ตัวเลข หรือสัญลักษณ์เท่านั้น'; inp.focus(); return; }
            if (!x) { err.textContent = 'กรุณาเลือกรายการ'; return; }
            busy = true; App.ui.btnBusy(go, true, 'กำลังบันทึก…');
            D.call('saveStockItem', { id: x.id, requestId: req, cat: x.cat, name: x.name, size: x.size, unit: x.unit, min: x.min, note: x.note || '', barcode: v, active: true })
              .then(function (r) { m.close(true); U.beep && U.beep(); App.ui.toast('ลงทะเบียนบาร์โค้ด ' + v + ' กับ ' + skLabel(r) + ' แล้ว', 'ok'); loadStock(); },
                function (e) { err.textContent = e.message; busy = false; App.ui.btnBusy(go, false); });
          };
          drawList(); sync();
          setTimeout(function () { (val() ? U.$('#srQ', m.el) : inp).focus(); }, 60);
        }
      });
    }
    function skForm(x, newBc) {
      var d = st.stock, isNew = !x, req = U.uuid(), busy = false;
      x = x || { id: '', cat: st.sf.cat || d.cats[0], name: '', size: '', unit: 'ชิ้น', min: 0, active: true, note: '', barcode: newBc || '' };
      App.ui.modal({
        title: isNew ? 'เพิ่มรายการวัสดุแพ็ก' : 'แก้ไขรายการ / Minimum', subtitle: isNew ? 'เพิ่มแล้วจะอยู่ในชีต Stock' : esc(skLabel(x)), sticky: true,
        body: '<div class="form-grid">' +
          '<div class="field"><label for="skCat">หมวด</label><select class="select input" id="skCat">' + d.cats.map(function (c) { return '<option' + (c === x.cat ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></div>' +
          '<div class="field"><label for="skUnit">หน่วย</label><input class="input" id="skUnit" maxlength="20" value="' + esc(x.unit) + '" placeholder="ชิ้น / ดวง / ใบ / ซอง"></div>' +
          '<div class="field full"><label for="skName">ชื่อรายการ</label><input class="input" id="skName" maxlength="120" value="' + esc(x.name) + '" placeholder="เช่น ขวด HDPE · สติ๊กเกอร์ฉลากซอง BSI"></div>' +
          '<div class="field full"><label for="skSize">ขนาด <span class="muted" id="skSizeReq"></span></label><input class="input" id="skSize" maxlength="60" value="' + esc(x.size) + '" placeholder="เช่น 500 มล. · 10 × 15 ซม. · เบอร์ A (14 × 20 × 6 ซม.)"></div>' +
          '<div class="field"><label for="skMin">Minimum stock</label><input class="input num" id="skMin" inputmode="decimal" value="' + esc(String(x.min || '')) + '" placeholder="0 = ไม่แจ้งเตือน"></div>' +
          (isNew ? '<div class="field"><label for="skOpen">ยอดตั้งต้น</label><input class="input num" id="skOpen" inputmode="decimal" placeholder="0"></div>'
            : '<div class="field"><label>ยอดคงเหลือ</label><div class="sk-diff"><b class="num">' + U.num(x.balance) + ' ' + esc(x.unit) + '</b> <span class="muted small">เปลี่ยนผ่านรับเข้า / ปรับยอด</span></div></div>') +
          '<div class="field full"><label for="skBc">บาร์โค้ดบนกล่อง <span class="muted">(ไม่บังคับ)</span></label>' +
            '<div class="sk-bc-in"><input class="input mono" id="skBc" maxlength="64" value="' + esc(x.barcode || '') + '" placeholder="ยิง / สแกนบาร์โค้ดที่มีอยู่บนกล่อง" autocomplete="off" enterkeyhint="done">' +
            '<button type="button" class="btn" id="skBcCam" aria-label="สแกนบาร์โค้ดด้วยกล้อง">' + I('scan') + ' สแกน</button></div>' +
            '<div class="muted small sk-bc-hint">ว่างไว้ = ใช้รหัสรายการ' + (x.id ? ' <b class="mono">' + esc(x.id) + '</b>' : '') + ' เป็นบาร์โค้ด แล้วพิมพ์ฉลากไปติดที่กล่อง (เมนู ⋯ → พิมพ์ฉลากบาร์โค้ด)</div></div>' +
          '<div class="field full"><label for="skNote2">หมายเหตุ <span class="muted">(ไม่บังคับ)</span></label><input class="input" id="skNote2" maxlength="300" value="' + esc(x.note) + '" placeholder="เช่น ผู้ขาย / จุดเก็บ"></div>' +
          (isNew ? '' : '<label class="gc-chk field full"><input type="checkbox" id="skActive"' + (x.active ? ' checked' : '') + '><span>ใช้งานอยู่ (ปิด = ซ่อนจากพนักงาน แต่เก็บประวัติไว้)</span></label>') +
          '</div><div class="dp-err" id="skErr"></div>',
        foot: '<button class="btn" data-close>ยกเลิก</button><button class="btn primary" id="skGo">' + I('check') + (isNew ? ' เพิ่มรายการ' : ' บันทึก') + '</button>',
        onOpen: function (m) {
          var cat = U.$('#skCat', m.el), req2 = U.$('#skSizeReq', m.el), err = U.$('#skErr', m.el), go = U.$('#skGo', m.el);
          var sizeReq = function () { var r = d.sizeRequired.indexOf(cat.value) >= 0; req2.textContent = r ? '(บังคับสำหรับ' + cat.value + ')' : '(ไม่บังคับ)'; return r; };
          cat.onchange = sizeReq; sizeReq();
          ['skMin', 'skOpen'].forEach(function (id) { var el = U.$('#' + id, m.el); if (el) el.addEventListener('input', function () { el.value = el.value.replace(/[^\d.,]/g, ''); }); });
          setTimeout(function () { U.$(isNew ? '#skName' : '#skMin', m.el).focus(); }, 60);
          // บาร์โค้ด: เครื่องยิงส่ง Enter ตามท้าย — ไม่ให้กด Enter แล้วบันทึกทันที · ปุ่มกล้องสแกนใส่ช่องให้
          var bc = U.$('#skBc', m.el);
          var bcTaken = function (v) { var o = skByCode(v); return o && o.id !== x.id ? o : null; };
          bc.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); bc.blur(); } });
          U.$('#skBcCam', m.el).onclick = function () {
            skCam('สแกนบาร์โค้ดบนกล่อง', 'บาร์โค้ดที่สแกนจะใช้ค้นหารายการนี้ตอนตัดสต๊อก', function (code) {
              var o = bcTaken(code);
              if (o) return { msg: 'บาร์โค้ดนี้ใช้กับ ' + skLabel(o) + ' อยู่แล้ว' };
              return { ok: function () { bc.value = code; err.textContent = ''; } };
            });
          };
          go.onclick = function () {
            if (busy) return;
            var name = U.$('#skName', m.el).value.trim(), size = U.$('#skSize', m.el).value.trim();
            var bcv = bc.value.trim(), taken = bcv && bcTaken(bcv);
            if (taken) { err.textContent = 'บาร์โค้ด ' + bcv + ' ใช้กับ ' + skLabel(taken) + ' อยู่แล้ว'; bc.focus(); return; }
            if (name.length < 2) { err.textContent = 'กรุณาระบุชื่อรายการ'; U.$('#skName', m.el).focus(); return; }
            if (sizeReq() && !size) { err.textContent = cat.value + ' ต้องระบุขนาด'; U.$('#skSize', m.el).focus(); return; }
            busy = true; App.ui.btnBusy(go, true, 'กำลังบันทึก…');
            var act = U.$('#skActive', m.el), op = U.$('#skOpen', m.el);
            D.call('saveStockItem', { id: isNew ? '' : x.id, requestId: req, cat: cat.value, name: name, size: size, unit: U.$('#skUnit', m.el).value.trim(),
              min: U.$('#skMin', m.el).value.replace(/,/g, ''), opening: op ? op.value.replace(/,/g, '') : '', note: U.$('#skNote2', m.el).value.trim(), barcode: bcv, active: act ? act.checked : true })
              .then(function (r) { m.close(true); App.ui.toast((isNew ? 'เพิ่ม ' : 'บันทึก ') + skLabel(r) + ' แล้ว', 'ok'); loadStock(); },
                function (e) { err.textContent = e.message; busy = false; App.ui.btnBusy(go, false); });
          };
        }
      });
    }
    function skUndo(id) {
      var r = ((st.slog && st.slog.rows) || []).concat((st.mat && st.mat.rows) || []).filter(function (x) { return x.id === id; })[0] || {};
      askText('ยกเลิกการหยิบไปใช้', 'เหตุผลที่ยกเลิก', { required: true, sub: esc(skLabel(r)) + ' × ' + U.num(Math.abs(r.qty || 0)) + ' ' + esc(r.unit || '') + ' — คืนยอดเข้าสต๊อก (เก็บประวัติเดิมไว้) · ขั้นต่อไปต้องกรอก PIN', okText: 'ถัดไป', cls: 'danger' })
        .then(function (why) {
          if (why === null) return;
          return App.ui.pin('ยกเลิก: ' + skLabel(r), {
            title: 'กรอก PIN ของคุณเพื่อยกเลิก', hint: 'PIN ของ ' + D.user.name, manual: true,
            submit: function (pin) { return D.call('undoStockUse', { id: id, reason: why, pin: pin }); }
          }).then(function (res) { if (res) { App.ui.toast('ยกเลิกแล้ว · คืนยอด ' + skLabel(r) + ' (คงเหลือ ' + U.num(res.balance) + ')', 'ok'); loadStock(); if (st.tab === 'hist') loadHist(); else st.data = null; } });
        });
    }

    scoped(view, offs).addEventListener('click', function (e) {
      var tb = e.target.closest('[data-tab]');
      if (tb) { st.tab = tb.getAttribute('data-tab'); return draw(); }
      var tk = e.target.closest('[data-task]');
      if (tk) return D.open(tk.getAttribute('data-task'));
      // ยกเลิกการหยิบวัสดุแพ็กจากแท็บประวัติ (ในแท็บสต๊อกวัสดุมีตัวจับคลิกของตัวเอง)
      var su = e.target.closest('#duList [data-sk-undo]');
      if (su) return skUndo(su.getAttribute('data-sk-undo'));
      var vd = e.target.closest('[data-void]');
      if (vd) {
        var vid = vd.getAttribute('data-void'), vu = (st.data && st.data.rows || []).filter(function (x) { return x.id === vid; })[0] || {};
        return askText('ลบรายการนี้', 'เหตุผลที่ลบ', { required: true, sub: esc((vu.name || '') + (vu.qty ? ' × ' + U.num(vu.qty) + ' ' + (vu.unit || '') : '')) + ' — ระบบเก็บประวัติไว้ (ไม่นับรวมยอด) · ขั้นต่อไปต้องกรอก PIN', okText: 'ถัดไป', cls: 'danger' })
          .then(function (r) {
            if (r === null) return;
            return App.ui.pin('ลบ: ' + (vu.name || vid), {
              title: 'กรอก PIN ของคุณเพื่อลบ', hint: 'PIN ของ ' + D.user.name, manual: true,
              submit: function (pin) { return D.call('voidUsage', { id: vid, reason: r, pin: pin }); }
            }).then(function (res) { if (res) { App.ui.toast('ลบรายการแล้ว (เก็บประวัติไว้)', 'ok'); loadHist(); } });
          });
      }
    });
    draw();
    if (!st.data) loadHist();
    if (!st.stock || st.tab === 'stock') loadStock();   // ป้ายจำนวนต่ำกว่า Minimum บนแท็บ + ข้อมูลล่าสุดเมื่อเปิดแท็บสต๊อก
    offs.push(D.on('mine', function () { if (st.tab === 'form') { var s = U.$('#duTask', view); if (s && document.activeElement !== s) s.innerHTML = taskOpts(); } }));
  }

  App.pages.dispatchUsage = page('บันทึกการใช้สินค้า', false, usagePage);
  App.pages.dispatchSend = page('สั่งงานแพ็ก', true, sendPage);
  App.pages.dispatchBoard = page('ภาพรวมงาน', 'office', boardPage);
  App.pages.dispatchTasks = page('งานแพ็ก', false, tasksPage);

  /* เริ่มต้น: ผู้ที่เคยเข้าสู่ระบบ → แสดงตัวเลขบนเมนูและรับแจ้งเตือนงานใหม่ได้ทุกหน้า */
  /* เริ่มโหลดรายละเอียดงานตั้งแต่นิ้วแตะ/เมาส์ชี้การ์ด (ก่อนปล่อยนิ้ว) — ได้เวลาเพิ่ม 0.1–0.3 วินาที */
  ['pointerdown', 'pointerover'].forEach(function (ev) {
    document.addEventListener(ev, function (e) {
      if (!D.cfg || !e.target.closest) return;
      var el = e.target.closest('#view [data-open]');
      if (el) prefetch(el.getAttribute('data-open'));
    }, { passive: true });
  });
  D.start = function () {
    if (!D.token) return;
    restoreSnap();
    D.boot().catch(noop);
  };
})(window.App);
