/* UI primitives: toast, modal, confirm, PIN gate, states, product combobox */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon, S = App.store;

  var UI = App.ui = {};

  /* ---------------- Toast ---------------- */
  UI.toast = function (msg, type, ms) {
    type = type || 'info';
    var ic = { ok: 'check', err: 'x', warn: 'alert', info: 'info' }[type];
    var el = U.h('<div class="toast ' + type + '" role="status"><span class="ti">' + I(ic) + '</span><div>' + U.esc(msg) + '</div></div>');
    U.$('#toasts').appendChild(el);
    setTimeout(function () { el.style.transition = 'opacity .3s, transform .3s'; el.style.opacity = '0'; el.style.transform = 'translateY(-6px)'; }, ms || 3200);
    setTimeout(function () { el.remove(); }, (ms || 3200) + 350);
  };

  /* ---------------- Modal ---------------- */
  var openModals = [];
  /** ปิดหน้าต่างที่เปิดค้างทั้งหมด (เรียกเมื่อเปลี่ยนหน้า — กันหน้าต่าง PIN ซ้อนกัน) */
  UI.closeAll = function () { openModals.slice().forEach(function (c) { c(null); }); };
  UI.modal = function (opts) {
    var ov = U.h('<div class="overlay" role="dialog" aria-modal="true"><div class="modal ' + (opts.wide ? 'wide' : '') + '">' +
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
      ov.remove();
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
        title: o.title, body: o.body, sticky: true,
        foot: '<button class="btn" data-close>' + (o.cancelText || 'ยกเลิก') + '</button>' +
          '<button class="btn ' + (o.okClass || 'primary') + '" data-ok>' + (o.okText || 'ยืนยัน') + '</button>',
        onOpen: function (m) { m.el.querySelector('[data-ok]').onclick = function () { m.close(true); }; },
        onClose: function (v) { resolve(v === true); }
      });
    });
  };

  /* ---------------- PIN gate ---------------- */
  /** แสดงหน้าต่างกรอก PIN — ตรวจสอบที่ Backend เท่านั้น. resolve(session) | resolve(null) */
  UI.pin = function (reason) {
    return new Promise(function (resolve) {
      var pin = '', busy = false, result = null;
      var keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'del'];
      var m = UI.modal({
        title: 'ยืนยันสิทธิ์ผู้ทำรายการ',
        subtitle: U.esc(reason || 'กรอก PIN เพื่อเข้าสู่โหมด Authorized Staff'),
        body: '<div class="pin-dots" id="pinDots">' + '<span></span>'.repeat(4) + '</div>' +
          '<div class="pin-msg muted" id="pinMsg">PIN 4 หลัก</div>' +
          '<input class="sr-only" id="pinInput" type="password" inputmode="numeric" autocomplete="off" maxlength="12" aria-label="PIN">' +
          '<div class="pin-pad">' + keys.map(function (k) {
            if (k === 'clear') return '<button class="fn" data-k="clear">ล้าง</button>';
            if (k === 'del') return '<button class="fn" data-k="del" aria-label="ลบ">' + I('chevronLeft') + '</button>';
            return '<button data-k="' + k + '">' + k + '</button>';
          }).join('') + '</div>',
        onOpen: function (mm) {
          var input = mm.el.querySelector('#pinInput');
          setTimeout(function () { if (window.matchMedia('(pointer:fine)').matches) input.focus(); }, 50);
          // ส่งตรวจอัตโนมัติเมื่อกรอกครบ ≥4 หลักแล้วหยุดพิมพ์ (รองรับ Admin PIN ที่ยาวกว่า 4 หลัก)
          var timer = null;
          function schedule() { clearTimeout(timer); if (pin.length >= 4) timer = setTimeout(submit, pin.length === 4 ? 550 : 900); }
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
        App.api.call('verifyPin', { pin: sent, clientId: S.getClientId() }).then(function (s) {
          sent = null;
          result = s; S.setSession(s);
          UI.toast('ยืนยันสิทธิ์สำเร็จ — โหมด ' + (s.role === 'ADMIN' ? 'Admin' : 'Authorized Staff'), 'ok');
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
    if (S.isStaff()) { UI.toast('สิทธิ์ปัจจุบันไม่สามารถทำรายการนี้ได้', 'err'); return Promise.resolve(false); }
    return UI.pin(reason).then(function (s) { return !!s && S.can(perm); });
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
          '<div class="r num" style="text-align:right"><b>' + U.num(p.balance) + '</b><div class="muted small">' + U.esc(p.unit) + '</div></div></div>';
      }).join('') : '<div class="dd-empty">ไม่พบสินค้า “' + U.esc(q) + '”</div>';
      drop.classList.remove('hidden');
    }
    function pick(i) { var p = items[i]; if (!p) return; drop.classList.add('hidden'); opts.onPick(p); }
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
    drop.addEventListener('mousedown', function (e) { var it = e.target.closest('.dd-item'); if (it) { e.preventDefault(); pick(+it.getAttribute('data-i')); } });
    document.addEventListener('click', function (e) { if (!drop.contains(e.target) && e.target !== input) drop.classList.add('hidden'); });
    return { refresh: render };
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
})(window.App);
