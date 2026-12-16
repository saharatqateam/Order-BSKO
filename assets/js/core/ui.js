/* UI primitives: toast, modal, confirm, PIN gate, states, product combobox */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon, S = App.store;

  var UI = App.ui = {};

  /* ---------------- Toast ---------------- */
  /** ผู้ใช้ตั้งค่าเครื่องให้ลดการเคลื่อนไหว → ปิดหน้าต่าง/แจ้งเตือนทันที ไม่รอแอนิเมชัน */
  UI.reducedMotion = function () { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); };
  UI.toast = function (msg, type, ms) {
    type = type || 'info';
    var ic = { ok: 'check', err: 'x', warn: 'alert', info: 'info' }[type];
    var el = U.h('<div class="toast ' + type + '" role="status"><span class="ti">' + I(ic) + '</span><div>' + U.esc(msg) + '</div></div>');
    U.$('#toasts').appendChild(el);
    var t = setTimeout(dismiss, ms || 3200), done = false;
    // ออก: จางออก → ยุบความสูง (toast อื่นเลื่อนตามนุ่ม ๆ) → ลบ
    function dismiss() {
      if (done) return; done = true; clearTimeout(t);
      if (UI.reducedMotion()) { el.remove(); return; }
      el.classList.add('out');
      setTimeout(function () {
        el.style.height = el.offsetHeight + 'px';
        el.classList.add('gone');
        void el.offsetHeight;
        el.style.height = '0px'; el.style.paddingTop = el.style.paddingBottom = '0px'; el.style.marginTop = '-8px';
      }, 170);
      setTimeout(function () { el.remove(); }, 420);
    }
    el.addEventListener('click', dismiss);   // แตะเพื่อปิด
  };

  /* ---------------- Modal ---------------- */
  var openModals = [];
  /** ปิดหน้าต่างที่เปิดค้างทั้งหมด (เรียกเมื่อเปลี่ยนหน้า — กันหน้าต่าง PIN ซ้อนกัน) */
  UI.closeAll = function () { openModals.slice().forEach(function (c) { c(null); }); };
  UI.modal = function (opts) {
    var ov = U.h('<div class="overlay" role="dialog" aria-modal="true"><div class="modal ' + (opts.wide ? 'wide' : '') + (opts.cls ? ' ' + opts.cls : '') + '">' +
      '<div class="modal-head"><div><h2>' + U.esc(opts.title || '') + '</h2>' + (opts.subtitle ? '<div class="muted small">' + opts.subtitle + '</div>' : '') + '</div>' +
      (opts.noClose ? '' : '<button class="icon-btn" data-close aria-label="ปิด">' + I('x') + '</button>') + '</div>' +
      '<div class="modal-body">' + (opts.body || '') + '</div>' +
      (opts.foot ? '<div class="modal-foot">' + opts.foot + '</div>' : '') + '</div></div>');
    var prevFocus = document.activeElement;
    var closed = false;
    function close(val) {
      if (closed) return; closed = true;
      var oi = openModals.indexOf(close); if (oi >= 0) openModals.splice(oi, 1);
      document.removeEventListener('keydown', onKey);
      // ปิดแบบมีแอนิเมชันสั้น ๆ (sheet เลื่อนลง / ย่อจางออก) — ตัดสิทธิ์โต้ตอบทันที แล้วลบเมื่อจบ
      if (UI.reducedMotion()) ov.remove();
      else {
        ov.classList.add('out'); ov.setAttribute('aria-hidden', 'true'); ov.inert = true;
        var gone = false, rm = function () { if (!gone) { gone = true; ov.remove(); } };
        ov.addEventListener('animationend', function (e) { if (e.target === ov) rm(); });
        setTimeout(rm, 260);
      }
      if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (e) {}
      opts.onClose && opts.onClose(val);
    }
    function onKey(e) { if (e.key === 'Escape' && !opts.noClose) close(null); }
    ov.addEventListener('click', function (e) {
      if (e.target === ov && !opts.noClose && !opts.sticky) close(null);
      if (e.target.closest('[data-close]')) close(null);
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(ov);
    openModals.push(close);
    var m = { el: ov.querySelector('.modal'), close: close };
    opts.onOpen && opts.onOpen(m);
    var f = ov.querySelector('[autofocus]') || ov.querySelector('.modal-foot .btn.primary, .modal-foot .btn.danger, .modal-foot .btn.success');
    if (f) setTimeout(function () { f.focus(); }, 30);
    return m;
  };

  /** confirm({title, body, okText, okClass}) → Promise<boolean> */
  UI.confirm = function (o) {
    return new Promise(function (resolve) {
      UI.modal({
        title: o.title, body: o.body, sticky: true, wide: o.wide,
        foot: '<button class="btn" data-close>' + (o.cancelText || 'ยกเลิก') + '</button>' +
          '<button class="btn ' + (o.okClass || 'primary') + '" data-ok>' + (o.okText || 'ยืนยัน') + '</button>',
        onOpen: function (m) { m.el.querySelector('[data-ok]').onclick = function () { m.close(true); }; },
        onClose: function (v) { resolve(v === true); }
      });
    });
  };

  /* ---------------- PIN gate ---------------- */
  /** แสดงหน้าต่างกรอก PIN — ตรวจสอบที่ Backend เท่านั้น. resolve(session) | resolve(null) */
  /** opt.submit(pin) → Promise: ใช้ PIN ยืนยันการทำรายการเฉพาะครั้ง (ไม่สร้าง session) — resolve(ผลลัพธ์) | resolve(null) */
  UI.pin = function (reason, opt) {
    opt = opt || {};
    return new Promise(function (resolve) {
      var pin = '', busy = false, result = null;
      var keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'del'];
      var m = UI.modal({
        title: opt.title || 'ยืนยันสิทธิ์ผู้ทำรายการ',
        subtitle: U.esc(reason || 'กรอก PIN เพื่อเข้าสู่โหมด Authorized Staff'),
        body: '<div class="pin-dots" id="pinDots">' + '<span></span>'.repeat(4) + '</div>' +
          '<div class="pin-msg muted" id="pinMsg">' + U.esc(opt.hint || 'PIN 4 หลัก') + '</div>' +
          '<input class="sr-only" id="pinInput" type="password" inputmode="numeric" autocomplete="off" maxlength="12" aria-label="PIN">' +
          '<div class="pin-pad">' + keys.map(function (k) {
            if (k === 'clear') return '<button class="fn" data-k="clear">ล้าง</button>';
            if (k === 'del') return '<button class="fn" data-k="del" aria-label="ลบ">' + I('chevronLeft') + '</button>';
            return '<button data-k="' + k + '">' + k + '</button>';
          }).join('') + '</div>' + (opt.manual ? '<button class="btn primary lg block pin-ok" id="pinOk" disabled>' + I('check') + ' ยืนยัน</button>' : ''),
        onOpen: function (mm) {
          var input = mm.el.querySelector('#pinInput');
          setTimeout(function () { if (window.matchMedia('(pointer:fine)').matches) input.focus(); }, 50);
          // ส่งตรวจอัตโนมัติเมื่อกรอกครบ ≥4 หลักแล้วหยุดพิมพ์ (รองรับ Admin PIN ที่ยาวกว่า 4 หลัก)
          var timer = null;
          // opt.manual: PIN ความยาวไม่แน่นอน (เช่น PIN พนักงาน) → ไม่ส่งอัตโนมัติ ต้องกด "ยืนยัน" (กันเสียสิทธิ์กรอกผิดเพราะยังพิมพ์ไม่ครบ)
          var ok = mm.el.querySelector('#pinOk');
          if (ok) ok.onclick = function () { if (pin.length >= 4) submit(); };
          function schedule() { clearTimeout(timer); if (ok) { ok.disabled = pin.length < 4; return; } if (pin.length >= 4) timer = setTimeout(submit, pin.length === 4 ? 550 : 900); }
          input.addEventListener('input', function () { pin = input.value.replace(/\D/g, '').slice(0, 12); input.value = pin; render(); schedule(); });
          input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && pin.length >= 4) { clearTimeout(timer); submit(); } });
          mm.el.querySelector('.pin-pad').addEventListener('click', function (e) {
            var b = e.target.closest('button'); if (!b || busy) return;
            var k = b.getAttribute('data-k');
            if (k === 'clear') pin = ''; else if (k === 'del') pin = pin.slice(0, -1); else if (pin.length < 12) pin += k;
            input.value = pin; render(); schedule();
          });
        },
        onClose: function () { resolve(result); }
      });
      var dots = m.el.querySelector('#pinDots'), msg = m.el.querySelector('#pinMsg');
      function render() {
        var n = Math.max(4, pin.length);
        if (dots.children.length !== n) dots.innerHTML = '<span></span>'.repeat(n);
        U.$$('span', dots).forEach(function (s, i) { s.classList.toggle('f', i < pin.length); });
      }
      function submit() {
        if (busy) return; busy = true;
        msg.className = 'pin-msg muted'; msg.innerHTML = '<span class="spinner" style="display:inline-block;vertical-align:-3px"></span> กำลังตรวจสอบ…';
        var sent = pin;
        pin = ''; m.el.querySelector('#pinInput').value = '';
        var req = opt.submit ? opt.submit(sent) : App.api.call('verifyPin', { pin: sent, clientId: S.getClientId() });
        req.then(function (s) {
          sent = null;
          result = s;
          if (!opt.submit) {
            S.setSession(s);
            UI.toast('ยืนยันสิทธิ์สำเร็จ — โหมด ' + (s.role === 'ADMIN' ? 'Admin' : 'Authorized Staff'), 'ok');
          }
          m.close(s);
        }).catch(function (e) {
          sent = null; busy = false; render();
          dots.classList.remove('shake'); void dots.offsetWidth; dots.classList.add('shake');
          U.vibrate([60, 40, 60]);
          msg.className = 'pin-msg'; msg.style.color = 'var(--danger)';
          msg.textContent = e.message;
        });
      }
    });
  };

  /** ต้องมีสิทธิ์ perm ก่อนทำงานต่อ → Promise<boolean> */
  UI.requirePermission = function (perm, reason) {
    if (S.can(perm)) return Promise.resolve(true);
    if (S.isStaff()) {
      // สิทธิ์ที่จำไว้ในเครื่องอาจเก่ากว่าเซิร์ฟเวอร์ (เช่น เพิ่งเพิ่มสิทธิ์ให้ Staff) → ถามสิทธิ์ล่าสุดจาก Backend ก่อนปฏิเสธ
      return App.api.call('checkSession', { token: S.token() }).then(function (r) {
        if (r && r.valid && r.permissions) { S.session.permissions = r.permissions; S.setSession(S.session); }
        if (S.can(perm)) return true;
        UI.toast('สิทธิ์ปัจจุบันไม่สามารถทำรายการนี้ได้', 'err'); return false;
      }, function () { UI.toast('สิทธิ์ปัจจุบันไม่สามารถทำรายการนี้ได้', 'err'); return false; });
    }
    return UI.pin(reason).then(function (s) { return !!s && S.can(perm); });
  };

  /* ---------------- ไฟล์แนบ (รูป / เอกสาร) ---------------- */
  var ATT_MAX = 10 * 1024 * 1024;
  var EXT_MIME = {
    pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
    heic: 'image/heic', heif: 'image/heif', csv: 'text/csv', txt: 'text/plain', doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  };
  var ATT_OK = /^(image\/(jpeg|png|webp|gif|heic|heif)|application\/pdf|text\/(plain|csv)|application\/(msword|vnd\.ms-excel|vnd\.openxmlformats-officedocument\..+))$/;
  UI.ATT_ACCEPT = 'image/*,.pdf,.doc,.docx,.xls,.xlsx,.pptx,.csv,.txt';
  UI.fileMime = function (file) {
    var ext = (String(file.name).split('.').pop() || '').toLowerCase();
    return EXT_MIME[ext] && (!file.type || file.type === 'application/octet-stream') ? EXT_MIME[ext] : (file.type || EXT_MIME[ext] || '');
  };
  UI.fileSize = function (n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; };
  /** เปิดตัวเลือกไฟล์ (opt.camera = ถ่ายรูปด้วยกล้อง) */
  UI.pickFiles = function (opt, cb) {
    var inp = document.createElement('input');
    inp.type = 'file'; inp.style.display = 'none';
    inp.accept = opt.camera ? 'image/*' : (opt.accept || UI.ATT_ACCEPT);
    if (opt.camera) inp.setAttribute('capture', 'environment'); else inp.multiple = true;
    document.body.appendChild(inp);
    inp.onchange = function () { var f = Array.prototype.slice.call(inp.files || []); inp.remove(); if (f.length) cb(f); };
    inp.click();
  };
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
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('เปิดรูป "' + file.name + '" ไม่ได้')); };
      img.src = url;
    });
  }
  function readDataUrl(file, mime) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { res(String(r.result).replace(/^data:[^;,]*;base64,/, 'data:' + mime + ';base64,')); };
      r.onerror = function () { rej(new Error('อ่านไฟล์ "' + file.name + '" ไม่ได้')); };
      r.readAsDataURL(file);
    });
  }
  /** เตรียมไฟล์ก่อนอัปโหลด → {name, mime, size, data, thumb} — รูปถูกย่อเหลือด้านยาว 1800px (JPEG) */
  UI.prepareFile = function (file) {
    var mime = UI.fileMime(file);
    if (!ATT_OK.test(mime)) return Promise.reject(new Error('ไม่รองรับไฟล์ "' + file.name + '" — ใช้รูป, PDF, Word, Excel หรือ CSV'));
    var resizable = /^image\/(jpeg|png|webp)$/.test(mime);
    if (resizable) {
      return Promise.all([resizeImage(file, 1800, 0.82), resizeImage(file, 200, 0.6)]).then(function (r) {
        var name = String(file.name).replace(/\.(png|webp|jpe?g)$/i, '') + '.jpg';
        var size = Math.round((r[0].length - r[0].indexOf(',') - 1) * 3 / 4);
        return { name: name, mime: 'image/jpeg', size: size, data: r[0], thumb: r[1] };
      });
    }
    if (file.size > ATT_MAX) return Promise.reject(new Error('ไฟล์ "' + file.name + '" ใหญ่เกิน 10 MB'));
    return readDataUrl(file, mime).then(function (data) {
      var thumb = /^image\//.test(mime) ? resizeImage(file, 200, 0.6).catch(function () { return ''; }) : '';
      return Promise.resolve(thumb).then(function (t) { return { name: file.name, mime: mime, size: file.size, data: data, thumb: t }; });
    });
  };
  function attIcon(mime) { return /^image\//.test(mime) ? 'image' : /pdf$/.test(mime) ? 'pdf' : /sheet|excel|csv/.test(mime) ? 'sheet' : 'file'; }
  /** รายการไฟล์แนบแบบอ่านอย่างเดียว (กดเพื่อเปิด) */
  UI.attGrid = function (list) {
    return '<div class="att-grid">' + (list || []).map(function (a) {
      return '<button type="button" class="att-it" data-att="' + U.esc(a.id) + '" title="' + U.esc(a.name) + '">' +
        (a.thumb ? '<img src="' + U.esc(a.thumb) + '" alt="" loading="lazy">' : '<span class="att-ic">' + I(attIcon(a.mime)) + '</span>') +
        '<span class="att-nm">' + U.esc(a.name) + '</span><span class="att-sz">' + (a.size ? UI.fileSize(a.size) : '') + '</span></button>';
    }).join('') + '</div>';
  };
  UI.bindAttGrid = function (root, list) {
    U.$$('[data-att]', root).forEach(function (b) {
      b.onclick = function () {
        var a = (list || []).filter(function (x) { return x.id === b.getAttribute('data-att'); })[0];
        if (a) UI.openAttachment(a);
      };
    });
  };
  /** เปิดไฟล์แนบผ่าน API (ต้องยืนยัน PIN — ไฟล์ใน Drive ไม่ถูกแชร์สาธารณะ) */
  UI.openAttachment = function (a) {
    var go = function () {
      var t = UI.toast('กำลังเปิด ' + a.name + '…', 'info', 2500);
      return App.api.call('getAttachment', { token: S.token(), id: a.id }).then(function (r) {
        var m = /^data:([^;,]*);base64,(.*)$/.exec(r.data || ''), bin = atob(m[2]), arr = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        var url = URL.createObjectURL(new Blob([arr], { type: r.mime || m[1] }));
        var img = /^image\/(jpeg|png|webp|gif)$/.test(r.mime);
        UI.modal({
          title: r.name, wide: true,
          body: img ? '<img class="att-view" src="' + url + '" alt="' + U.esc(r.name) + '">' :
            '<div class="att-file-view">' + I(attIcon(r.mime)) + '<div><b>' + U.esc(r.name) + '</b><div class="muted small">' + U.esc(r.mime) + ' · ' + UI.fileSize(arr.length) + '</div></div></div>',
          foot: '<a class="btn" href="' + url + '" download="' + U.esc(r.name) + '">' + I('download') + ' ดาวน์โหลด</a>' +
            '<a class="btn primary" href="' + url + '" target="_blank" rel="noopener">' + I('external') + ' เปิดในแท็บใหม่</a>',
          onClose: function () { setTimeout(function () { URL.revokeObjectURL(url); }, 60000); }
        });
      }).catch(function (e) {
        if (e.code === 'AUTH_REQUIRED') return UI.pin('กรอก PIN เพื่อเปิดไฟล์แนบ').then(function (s) { if (s) go(); });
        UI.toast(e.message, 'err', 5000);
      });
    };
    if (!S.isStaff()) return UI.pin('กรอก PIN เพื่อเปิดไฟล์แนบ').then(function (s) { if (s) go(); });
    return go();
  };

  /* ---------------- States ---------------- */
  UI.loading = function (rows) {
    var out = '<div class="card card-pad">';
    for (var i = 0; i < (rows || 6); i++) out += '<div class="skel" style="height:18px;margin:12px 0;width:' + (60 + (i * 13) % 40) + '%"></div>';
    return out + '</div>';
  };
  UI.empty = function (title, text, icon) {
    return '<div class="empty"><div class="ei">' + I(icon || 'box') + '</div><h3>' + U.esc(title) + '</h3><div>' + (text || '') + '</div></div>';
  };
  UI.errorBox = function (e, retryId) {
    return '<div class="card"><div class="empty"><div class="ei" style="color:var(--danger)">' + I('alert') + '</div>' +
      '<h3>โหลดข้อมูลไม่สำเร็จ</h3><div>' + U.esc(e && e.message || e) + '</div>' +
      (retryId ? '<div style="margin-top:16px"><button class="btn" id="' + retryId + '">' + I('refresh') + ' ลองใหม่</button></div>' : '') + '</div></div>';
  };
  UI.btnBusy = function (btn, busy, text) {
    if (!btn) return;
    if (busy) { btn._html = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>' + (text ? ' ' + U.esc(text) : ''); }
    else { btn.disabled = false; if (btn._html) btn.innerHTML = btn._html; }
  };

  /* ---------------- Product combobox (instant search) ---------------- */
  /**
   * UI.productSearch(inputEl, dropEl, {company: fn→code, onPick(p), limit})
   */
  UI.productSearch = function (input, drop, opts) {
    var items = [], active = -1;
    function render() {
      var q = input.value.trim();
      if (!q) { drop.classList.add('hidden'); return; }
      items = S.search(q, { company: opts.company ? opts.company() : 'ALL', limit: opts.limit || 8 });
      active = items.length ? 0 : -1;
      drop.innerHTML = items.length ? items.map(function (p, i) {
        return '<div class="dd-item' + (i === 0 ? ' active' : '') + '" data-i="' + i + '">' + U.coBadge(p.company) +
          '<div class="grow"><div class="t">' + U.esc(p.name) + '</div><div class="muted small mono">' + U.esc(p.code) + (p.barcode ? ' · ' + U.esc(p.barcode) : '') + '</div></div>' +
          '<div class="r num nowrap" style="text-align:right">' + U.qtyUnit(p.balance, p.unit) + '</div></div>';
      }).join('') : '<div class="dd-empty">ไม่พบสินค้า “' + U.esc(q) + '”</div>';
      if (opts.onCreate) drop.innerHTML += '<div class="dd-item dd-new" data-new="1">' + I('plus') + '<div class="grow"><div class="t">เพิ่มสินค้าใหม่</div><div class="muted small">' +
        (items.length ? 'ไม่ใช่รายการด้านบน? สร้างรหัสสินค้าใหม่' : 'สร้างสินค้ารหัส <span class="mono">' + U.esc(q) + '</span>') + '</div></div></div>';
      if (opts.onFree) drop.innerHTML += '<div class="dd-item dd-new" data-free="1">' + I('edit') + '<div class="grow"><div class="t">ใช้ชื่อที่พิมพ์ “' + U.esc(q) + '”</div><div class="muted small">' + (opts.freeHint || 'สินค้าที่ไม่มีในรายการ') + '</div></div></div>';
      drop.classList.remove('hidden');
    }
    function pick(i) { var p = items[i]; if (!p) return; drop.classList.add('hidden'); opts.onPick(p); }
    function create() { drop.classList.add('hidden'); opts.onCreate(input.value.trim()); }
    input.addEventListener('input', render);
    input.addEventListener('focus', function () { if (input.value.trim()) render(); });
    input.addEventListener('keydown', function (e) {
      if (drop.classList.contains('hidden')) {
        if (e.key === 'Enter' && opts.onEnter && input.value.trim()) { e.preventDefault(); opts.onEnter(input.value.trim()); }
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        active = Math.max(0, Math.min(items.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)));
        U.$$('.dd-item', drop).forEach(function (el, i) { el.classList.toggle('active', i === active); });
      } else if (e.key === 'Enter') { e.preventDefault(); if (active >= 0) pick(active); else if (opts.onEnter) opts.onEnter(input.value.trim()); }
      else if (e.key === 'Escape') drop.classList.add('hidden');
    });
    drop.addEventListener('mousedown', function (e) {
      var it = e.target.closest('.dd-item'); if (!it) return;
      e.preventDefault();
      if (it.hasAttribute('data-free')) { drop.classList.add('hidden'); opts.onFree(input.value.trim()); }
      else if (it.hasAttribute('data-new')) create(); else pick(+it.getAttribute('data-i'));
    });
    document.addEventListener('click', function (e) { if (!drop.contains(e.target) && e.target !== input) drop.classList.add('hidden'); });
    return { refresh: render };
  };

  /* ---------- ข้อมูลพ่อแม่พันธุ์ของสินค้า (บริษัท PAR) — ใช้ร่วมกันในหน้าต่างเพิ่ม / แก้ไขสินค้า ---------- */
  UI.PARENT_ROLES = { MALE: 'พ่อพันธุ์', FEMALE: 'แม่พันธุ์' };
  UI.parentFields = function (px, v, hidden) {
    v = v || {};
    var meta = (S.snapshot && S.snapshot.lotMeta) || {};
    var dl = function (id, arr) { return '<datalist id="' + id + '">' + (arr || []).map(function (x) { return '<option value="' + U.esc(x) + '">'; }).join('') + '</datalist>'; };
    var role = function (k) {
      return '<label class="par-role-o"><input type="radio" name="' + px + 'Role" value="' + k + '"' + (v.parentRole === k ? ' checked' : '') + '><span>' + UI.PARENT_ROLES[k] + '</span></label>';
    };
    return '<div class="par-box" id="' + px + 'Par" style="grid-column:1/-1"' + (hidden ? ' hidden' : '') + '>' +
      '<div class="par-head">' + I('in') + ' <b>ข้อมูลพ่อแม่พันธุ์</b><span class="muted small">บังคับสำหรับสต๊อกพ่อแม่พันธุ์ · Lot วันที่ผลิต สถานที่ผลิต กรอกตอนรับเข้า (Stock In)</span></div>' +
      '<div class="form-grid c3">' +
      '<div class="field"><label>พ่อพันธุ์ / แม่พันธุ์ <span class="req">*</span></label><div class="par-role" id="' + px + 'RoleBox">' + role('FEMALE') + role('MALE') + '</div></div>' +
      '<div class="field"><label for="' + px + 'Crop">ชนิดพืช <span class="req">*</span></label><input class="input" id="' + px + 'Crop" list="' + px + 'DlCrop" maxlength="80" placeholder="เช่น แตงกวา, พริก" autocomplete="off" value="' + U.esc(v.crop || '') + '"></div>' +
      '<div class="field"><label for="' + px + 'Variety">สายพันธุ์ <span class="req">*</span></label><input class="input" id="' + px + 'Variety" list="' + px + 'DlVar" maxlength="80" placeholder="เช่น F-12, M-07" autocomplete="off" value="' + U.esc(v.variety || '') + '"></div>' +
      '</div>' + dl(px + 'DlCrop', meta.crops) + dl(px + 'DlVar', meta.varieties) + '</div>';
  };
  UI.readParent = function (root, px) {
    var q = function (s) { return root.querySelector(s); };
    var r = q('input[name="' + px + 'Role"]:checked');
    return { crop: (q('#' + px + 'Crop').value || '').trim(), variety: (q('#' + px + 'Variety').value || '').trim(), parentRole: r ? r.value : '' };
  };
  /** ตรวจข้อมูลพ่อแม่พันธุ์ → ข้อความผิดพลาด หรือ null */
  UI.checkParent = function (root, px, v) {
    var f = function (id) { var el = root.querySelector('#' + px + id); if (el) { el.focus(); el.classList.add('invalid'); } };
    if (!v.parentRole) { var b = root.querySelector('#' + px + 'RoleBox'); if (b) b.classList.add('invalid'); return 'พ่อแม่พันธุ์: กรุณาเลือก พ่อพันธุ์ หรือ แม่พันธุ์'; }
    if (!v.crop) { f('Crop'); return 'พ่อแม่พันธุ์: กรุณาระบุชนิดพืช'; }
    if (!v.variety) { f('Variety'); return 'พ่อแม่พันธุ์: กรุณาระบุสายพันธุ์'; }
    return null;
  };

  /**
   * เพิ่มสินค้าใหม่ — ผู้ใช้กรอกรหัสเอง (ระบบไม่สร้างรหัสให้) ยอดเริ่มต้น 0 แล้วรับเข้าผ่าน Stock In
   * UI.createProduct({company, code}) → Promise<product|null>
   */
  UI.createProduct = function (o) {
    o = o || {};
    return UI.requirePermission('product.create', 'กรอก PIN เพื่อเพิ่มสินค้าใหม่').then(function (ok) {
      if (!ok) return null;
      return new Promise(function (resolve) {
        var created = null, busy = false;
        var cos = S.companies().filter(function (c) { return c.status === 'ACTIVE'; });
        var cats = S.categories().filter(function (c) { return c.status === 'ACTIVE'; });
        var units = {};
        S.products('ALL').forEach(function (p) { if (p.unit) units[p.unit] = 1; });
        var company = o.company || (S.company !== 'ALL' ? S.company : '');
        var looksBarcode = /^\d{8,14}$/.test(o.code || '') && o.fromScan;
        UI.modal({
          title: 'เพิ่มสินค้าใหม่', subtitle: 'กรอกรหัสสินค้าเอง · ยอดเริ่มต้น 0 แล้วรับเข้าผ่าน Stock In', wide: true, sticky: true,
          body:
            '<div class="np-sec">บริษัทเจ้าของสินค้า <span class="req">*</span></div>' +
            '<div class="co-pick" id="npCo">' + cos.map(function (c) {
              return '<button type="button" data-co="' + c.code + '" class="' + (company === c.code ? 'on' : '') + '" style="--co:' + U.coColor(c.code) + '">' + U.coLogo(c.code, 22) + '<span>' + c.code + '</span></button>';
            }).join('') + '</div>' +
            '<div class="form-grid" style="margin-top:14px">' +
            '<div class="field"><label for="npCode">รหัสสินค้า <span class="req">*</span></label><input class="input mono" id="npCode" maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="เช่น 1101011099" value="' + U.esc(looksBarcode ? '' : (o.code || '')) + '"><div class="hint" id="npCodeHint">A-Z 0-9 และ - . _ / · ห้ามเว้นวรรค</div></div>' +
            '<div class="field"><label for="npCat">ประเภทสินค้า <span class="req">*</span></label><select class="select input" id="npCat"><option value="">— เลือก —</option>' +
              cats.map(function (c) { return '<option value="' + c.code + '">' + U.esc(c.code + ' – ' + c.thaiName) + '</option>'; }).join('') + '</select></div>' +
            UI.parentFields('np', {}, company !== 'PAR') +
            '<div class="field full"><label for="npName">ชื่อสินค้า <span class="req">*</span></label><input class="input" id="npName" maxlength="200" placeholder="เช่น เมล็ดพันธุ์แตงกวา กรีนภัทรา 1 Kg."></div>' +
            '<div class="field"><label for="npUnit">หน่วย <span class="req">*</span></label><input class="input" id="npUnit" list="npUnits" maxlength="30" placeholder="เช่น Kg., ซอง, ขวด"></div>' +
            '<div class="field"><label for="npBc">Barcode</label><input class="input mono" id="npBc" maxlength="64" placeholder="ถ้ามี" value="' + U.esc(looksBarcode ? o.code : '') + '"></div>' +
            '<div class="field"><label for="npMin">Minimum Stock</label><input class="input num" id="npMin" inputmode="decimal" placeholder="ถ้ามี (แจ้งเตือนใกล้หมด)"></div>' +
            '<div class="field"><label for="npLoc">ที่เก็บ</label><input class="input" id="npLoc" maxlength="100" placeholder="ถ้ามี"></div>' +
            '</div><datalist id="npUnits">' + Object.keys(units).sort().map(function (u) { return '<option value="' + U.esc(u) + '">'; }).join('') + '</datalist>',
          foot: '<button class="btn" data-close>ยกเลิก</button><button class="btn primary" id="npSave">' + I('plus') + ' บันทึกสินค้าใหม่</button>',
          onOpen: function (m) {
            var $ = function (s) { return m.el.querySelector(s); };
            var code = $('#npCode'), hint = $('#npCodeHint');
            U.$$('#npCo button', m.el).forEach(function (b) {
              b.onclick = function () { company = b.getAttribute('data-co'); U.$$('#npCo button', m.el).forEach(function (x) { x.classList.toggle('on', x === b); }); check(); parSync(); };
            });
            // บริษัท PAR (พ่อแม่พันธุ์): แสดงช่องข้อมูลพ่อแม่พันธุ์ · ประเภท = SEED · เสนอชื่อสินค้าอัตโนมัติ (แก้เองได้)
            var nameAuto = true, catEl = $('#npCat'), nameEl = $('#npName');
            function parSync() {
              var par = company === 'PAR';
              $('#npPar').hidden = !par;
              if (par) catEl.value = 'SEED';
              catEl.disabled = par;
              if (par) autoName();
            }
            function autoName() {
              if (company !== 'PAR' || !nameAuto) return;
              var v = UI.readParent(m.el, 'np');
              var n = ['เมล็ด' + (UI.PARENT_ROLES[v.parentRole] || 'พ่อแม่พันธุ์'), v.crop, v.variety].filter(Boolean).join(' ');
              nameEl.value = v.crop || v.variety ? n : '';
            }
            ['#npCrop', '#npVariety'].forEach(function (s) { $(s).addEventListener('input', function () { this.classList.remove('invalid'); autoName(); }); });
            U.$$('input[name="npRole"]', m.el).forEach(function (r) { r.addEventListener('change', function () { $('#npRoleBox').classList.remove('invalid'); autoName(); }); });
            nameEl.addEventListener('input', function () { nameAuto = !this.value.trim(); });
            parSync();
            function dup() {
              var v = code.value.trim().toUpperCase(); if (!v || !company) return null;
              return S.products(company).filter(function (p) { return p.code.toUpperCase() === v || (p.barcode && p.barcode.toUpperCase() === v); })[0] || null;
            }
            function check() {
              var v = code.value.trim(), d = dup();
              code.classList.toggle('invalid', !!d || (v !== '' && !/^[A-Za-z0-9][A-Za-z0-9\-\._\/]{1,39}$/.test(v)));
              hint.innerHTML = d ? '<span style="color:var(--danger);font-weight:600">รหัสนี้มีอยู่แล้วใน ' + company + ': ' + U.esc(d.name) + '</span>'
                : (v && !/^[A-Za-z0-9][A-Za-z0-9\-\._\/]{1,39}$/.test(v) ? '<span style="color:var(--danger)">ใช้ได้เฉพาะ A-Z 0-9 และ - . _ / (2–40 ตัว)</span>' : 'A-Z 0-9 และ - . _ / · ห้ามเว้นวรรค');
            }
            code.addEventListener('input', check); check();
            $('#npName').addEventListener('input', function () {
              // เดาประเภทจากชื่อ (เลือกเองได้)
              var n = this.value, cat = $('#npCat');
              if (cat.value) return;
              if (/เมล็ด|seed/i.test(n)) cat.value = 'SEED'; else if (/bio|ชีวภาพ|ปุ๋ย|เชื้อ/i.test(n)) cat.value = 'BIO';
            });
            setTimeout(function () { (company ? (code.value ? $('#npName') : code) : $('#npCo button')).focus(); }, 60);
            $('#npSave').onclick = function () {
              if (busy) return;
              var need = function (sel, msg) { var el = $(sel); if (el && el.focus) { el.focus(); el.classList && el.classList.add('invalid'); } UI.toast(msg, 'warn'); };
              var p = { token: S.token(), company: company, code: code.value.trim(), name: $('#npName').value.trim(), category: $('#npCat').value,
                unit: $('#npUnit').value.trim(), barcode: $('#npBc').value.trim(), minStock: $('#npMin').value.replace(/,/g, '').trim(), location: $('#npLoc').value.trim(), operator: S.operator() };
              if (!p.company) return UI.toast('กรุณาเลือกบริษัท', 'warn');
              if (!p.code) return need('#npCode', 'กรุณากรอกรหัสสินค้า');
              if (code.classList.contains('invalid')) return need('#npCode', 'รหัสสินค้าไม่ถูกต้องหรือซ้ำ');
              if (p.company === 'PAR') {
                var pv = UI.readParent(m.el, 'np'), perr = UI.checkParent(m.el, 'np', pv);
                if (perr) return UI.toast(perr, 'warn');
                p.crop = pv.crop; p.variety = pv.variety; p.parentRole = pv.parentRole; p.category = 'SEED';
              }
              if (!p.category) return need('#npCat', 'กรุณาเลือกประเภทสินค้า');
              if (!p.name) return need('#npName', 'กรุณากรอกชื่อสินค้า');
              if (!p.unit) return need('#npUnit', 'กรุณากรอกหน่วย');
              if (p.minStock && !(Number(p.minStock) >= 0)) return need('#npMin', 'Minimum Stock ต้องเป็นตัวเลข');
              busy = true; UI.btnBusy($('#npSave'), true, 'กำลังบันทึก…');
              App.api.call('createProduct', p).then(function (r) {
                created = r.product;
                if (S.snapshot && S.snapshot.products) { S.snapshot.products.push(created); S._index = null; }
                UI.toast('เพิ่มสินค้า ' + created.company + ' / ' + created.code + ' แล้ว', 'ok');
                m.close(created);
                S.load(false).catch(function () {});
              }).catch(function (e) {
                busy = false; UI.btnBusy($('#npSave'), false);
                if (e.code === 'DUPLICATE_CODE') { code.classList.add('invalid'); code.focus(); }
                UI.toast(e.message, 'err', 5000);
              });
            };
          },
          onClose: function () { resolve(created); }
        });
      });
    });
  };

  /** Modal ให้เลือกสินค้า (ใช้ตอนลงทะเบียน Barcode) → Promise<product|null> */
  UI.pickProduct = function (title, company) {
    return new Promise(function (resolve) {
      var chosen = null;
      UI.modal({
        title: title || 'เลือกสินค้า', wide: true,
        body: '<div class="prod-pick"><input class="input" id="ppIn" placeholder="พิมพ์ชื่อหรือรหัสสินค้า" autofocus autocomplete="off">' +
          '<div class="dropdown hidden" id="ppDrop" style="position:static;margin-top:8px;box-shadow:none"></div></div>' +
          '<div class="muted small" style="margin-top:10px">แสดงเฉพาะสินค้าที่ยังไม่มี Barcode จะลงทะเบียนได้</div>',
        onOpen: function (m) {
          UI.productSearch(m.el.querySelector('#ppIn'), m.el.querySelector('#ppDrop'), {
            company: function () { return company || S.company; }, limit: 12,
            onPick: function (p) { chosen = p; m.close(p); }
          });
        },
        onClose: function () { resolve(chosen); }
      });
    });
  };

  /* ---------- ประเภทเอกสาร (วัตถุประสงค์การตัด / รับเข้า) ---------- */
  var DOC_GROUPS = [['ขาย', ['HS', 'IV', 'IN']], ['เบิก', ['PD', 'PI', 'OU', 'XS']], ['ตัดออก', ['ZZ']], ['ซื้อ', ['HP', 'RR', 'RI']]];
  UI.docTypes = function (dir) {
    var s = S.snapshot, list = (s && s.settings && s.settings.docTypes) || APP_CONFIG.DOC_TYPES || [];
    return dir ? list.filter(function (d) { return (d.dirs || []).indexOf(dir) >= 0; }) : list;
  };
  /* ---------------- พนักงานฝ่ายขาย ---------------- */
  UI.salesPeople = function () {
    var s = S.snapshot, list = s && s.settings && s.settings.salesPeople;
    return (list && list.length ? list : APP_CONFIG.SALES_PEOPLE) || [];
  };
  /** <option> รายชื่อพนักงานขาย · cur = ชื่อที่เลือกไว้ (ชื่อเดิมที่ไม่อยู่ในรายชื่อแล้วก็ยังแสดง) */
  UI.salesOptions = function (cur, blank, list) {
    list = (list || UI.salesPeople()).slice();
    if (cur && list.indexOf(cur) < 0) list.push(cur);
    return '<option value="">' + U.esc(blank || '— ไม่ระบุ —') + '</option>' +
      list.map(function (n) { return '<option value="' + U.esc(n) + '"' + (n === cur ? ' selected' : '') + '>' + U.esc(n) + '</option>'; }).join('');
  };
  UI.docType = function (code) { return UI.docTypes().filter(function (d) { return d.code === code; })[0] || null; };
  /** <option> จัดกลุ่ม ขาย / เบิก / ตัดออก / ซื้อ */
  UI.docOptions = function (dir, blank) {
    var list = UI.docTypes(dir), used = {};
    var opt = function (d) { used[d.code] = 1; return '<option value="' + d.code + '">' + U.esc(d.code + ' — ' + d.name) + '</option>'; };
    var html = '<option value="">' + U.esc(blank || '— เลือก —') + '</option>';
    DOC_GROUPS.forEach(function (g) {
      var items = list.filter(function (d) { return g[1].indexOf(d.code) >= 0; });
      if (items.length) html += '<optgroup label="' + g[0] + '">' + items.map(opt).join('') + '</optgroup>';
    });
    var rest = list.filter(function (d) { return !used[d.code]; });
    if (rest.length) html += '<optgroup label="อื่น ๆ">' + rest.map(opt).join('') + '</optgroup>';
    return html;
  };
  /** เลขที่ต่อท้ายตัวย่อ: ตัวพิมพ์ใหญ่ ไม่มีช่องว่าง (ถ้าพิมพ์ตัวย่อมาด้วยจะตัดออก) */
  UI.docNo = function (code, v) {
    var s = String(v || '').toUpperCase().replace(/\s+/g, '');
    if (code && s.indexOf(code) === 0 && /^[0-9\-]/.test(s.slice(code.length))) s = s.slice(code.length);
    return s;
  };
  UI.docNoValid = function (s) { return /^[A-Z0-9][A-Z0-9\-\/\.]{0,29}$/.test(s); };
  /** ป้ายประเภทเอกสาร (ใช้ในประวัติ / สรุป) */
  UI.docBadge = function (t) {
    if (!t || !t.docType) return '';
    var d = UI.docType(t.docType);
    var name = t.docType === 'PI' && t.type === 'IN' ? 'รับเข้าจากการปรับเปลี่ยนสินค้า' : (d ? d.name : '');
    return '<span class="doc-badge' + (t.type === 'IN' ? ' in' : '') + '" title="' + U.esc(name) + '">' + U.esc(t.docNo || t.docType) + '</span>';
  };

  /* ---------- ลูกค้า / ผู้จำหน่าย (โหลดครั้งเดียวต่อการเปิดแอป · ต้องยืนยัน PIN) ---------- */
  var partnersP = null;
  UI.partners = function (force) {
    if (partnersP && !force) return partnersP;
    partnersP = App.api.call('getPartners', { token: S.token(), force: !!force }).catch(function (e) { partnersP = null; throw e; });
    return partnersP;
  };
  UI.partnerKindOf = function (t) {
    var d = t && t.docType ? UI.docType(t.docType) : null;
    return d && d.partner ? d.partner : (t && t.type === 'IN' ? 'SUPPLIER' : 'CUSTOMER');
  };
  UI.partnerKindLabel = function (kind) { return kind === 'SUPPLIER' ? 'ผู้จำหน่าย' : kind === 'CUSTOMER' ? 'ลูกค้า' : 'ลูกค้า / ผู้จำหน่าย'; };
  /** ช่องค้นหาลูกค้า/ผู้จำหน่าย (รหัส ชื่อ เลขผู้เสียภาษี) — ค้นจากทั้ง 2 ชีตเสมอ (รายละเอียดลูกค้า + รายละเอียดผู้จำหน่าย)
   *  opts.kind() บอกแค่ชีตที่ควรขึ้นก่อน · พิมพ์ชื่อที่ไม่มีในฐานข้อมูลได้ (บันทึกเป็นชื่ออย่างเดียว) */
  UI.partnerSearch = function (input, drop, opts) {
    var items = [], active = -1, data = null;
    function pool() {
      if (!data) return [];
      var k = opts.kind ? opts.kind() : 'BOTH';
      var c = (data.customers || []).map(function (x) { x.kind = 'CUSTOMER'; return x; }), s = (data.suppliers || []).map(function (x) { x.kind = 'SUPPLIER'; return x; });
      return k === 'SUPPLIER' ? s.concat(c) : c.concat(s);   // ชีตที่ตรงกับเอกสารขึ้นก่อน
    }
    function pref(x) { var k = opts.kind ? opts.kind() : 'BOTH'; return k === 'BOTH' || x.kind === k ? 0 : 1; }
    function label(x) { return x.code ? x.code + ' · ' + x.name : String(x.name || ''); }
    function match() {
      var v = input.value.trim().toLowerCase();
      if (!v) return null;
      return pool().filter(function (x) { return label(x).toLowerCase() === v || x.code.toLowerCase() === v; })[0] ||
        pool().filter(function (x) { return String(x.name || '').trim().toLowerCase() === v; })[0] || null;
    }
    function render() {
      var q = input.value.trim().toLowerCase();
      if (!q || !data) { drop.classList.add('hidden'); return; }
      var words = q.split(/\s+/);
      items = pool().filter(function (x) {
        var hay = (x.code + ' ' + x.name + ' ' + x.taxId).toLowerCase();
        return words.every(function (w) { return hay.indexOf(w) >= 0; });
      }).sort(function (a, b) {
        var ac = a.code.toLowerCase().indexOf(q) === 0 ? 0 : 1, bc = b.code.toLowerCase().indexOf(q) === 0 ? 0 : 1;
        return ac - bc || pref(a) - pref(b) || (a.code < b.code ? -1 : 1);
      }).slice(0, 10);
      active = items.length ? 0 : -1;
      drop.innerHTML = items.length ? items.map(function (x, i) {
        return '<div class="dd-item' + (i === 0 ? ' active' : '') + '" data-i="' + i + '">' + (x.code ? '<span class="pt-code mono">' + U.esc(x.code) + '</span>' : '<span class="pt-code muted small">กรอกใหม่</span>') +
          '<div class="grow"><div class="t">' + U.esc(x.name) + '</div><div class="muted small pt-addr">' + U.esc(x.address || '–') + '</div></div>' +
          '<span class="pill ' + (x.kind === 'SUPPLIER' ? 'in' : 'neutral') + ' nodot" style="font-size:11px;white-space:nowrap">' + UI.partnerKindLabel(x.kind) + '</span></div>';
      }).join('') : '<div class="dd-empty">ไม่พบ “' + U.esc(input.value.trim()) + '” ในฐานข้อมูล — จะบันทึกเป็นชื่อที่พิมพ์</div>';
      drop.classList.remove('hidden');
    }
    function changed() { if (opts.onChange) opts.onChange(api.get()); }
    function pick(i) { var x = items[i]; if (!x) return; input.value = label(x); drop.classList.add('hidden'); changed(); }
    input.addEventListener('input', function () { render(); changed(); });
    input.addEventListener('focus', function () { if (input.value.trim()) render(); });
    input.addEventListener('keydown', function (e) {
      if (drop.classList.contains('hidden')) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        active = Math.max(0, Math.min(items.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)));
        U.$$('.dd-item', drop).forEach(function (el, i) { el.classList.toggle('active', i === active); });
      } else if (e.key === 'Enter') { e.preventDefault(); if (active >= 0) pick(active); else drop.classList.add('hidden'); }
      else if (e.key === 'Escape') drop.classList.add('hidden');
    });
    drop.addEventListener('mousedown', function (e) {
      var it = e.target.closest('.dd-item'); if (!it) return;
      e.preventDefault(); pick(+it.getAttribute('data-i'));
    });
    document.addEventListener('click', function (e) { if (!drop.contains(e.target) && e.target !== input) drop.classList.add('hidden'); });
    var api = {
      /** {code, name, partner|null} — code ว่างถ้าพิมพ์ชื่อเอง */
      get: function () {
        var m = match(), v = input.value.trim();
        if (m) return { code: m.code, name: m.name, partner: m };
        return { code: '', name: v, partner: null };
      },
      ready: false
    };
    (opts.load ? opts.load() : UI.partners()).then(function (d) { data = d; api.ready = true; if (document.activeElement === input) render(); changed(); })
      .catch(function (e) { if (opts.onError) opts.onError(e); });
    return api;
  };
})(window.App);
