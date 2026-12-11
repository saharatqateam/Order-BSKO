/* Core utilities — formatting, DOM helpers, misc */
window.App = window.App || {};
(function (App) {
  'use strict';
  var TZ = (window.APP_CONFIG && APP_CONFIG.TIMEZONE) || 'Asia/Bangkok';
  var nf = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 4 });
  var nf0 = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 });
  var dtf = new Intl.DateTimeFormat('th-TH-u-ca-gregory', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  var df = new Intl.DateTimeFormat('th-TH-u-ca-gregory', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' });
  var dshort = new Intl.DateTimeFormat('th-TH-u-ca-gregory', { timeZone: TZ, day: 'numeric', month: 'short' });
  var tf = new Intl.DateTimeFormat('th-TH-u-ca-gregory', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });

  var U = App.util = {
    esc: function (s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    },
    num: function (n) { return n == null || n === '' || isNaN(n) ? '–' : nf.format(Number(n)); },
    int: function (n) { return n == null || isNaN(n) ? '–' : nf0.format(Number(n)); },
    /** ตัวเลข + หน่วยต่อท้าย จัดแนวแบบบัญชี: จุดทศนิยมตรงกัน หน่วยกว้างเท่ากัน (ติดลบเป็นสีแดง)
     *  sign = '+' / '−' สำหรับรายการเคลื่อนไหว */
    qtyUnit: function (n, unit, sign) {
      var s = U.num(n), i = s.lastIndexOf('.');
      var ip = i < 0 ? s : s.slice(0, i), fp = i < 0 ? '' : s.slice(i);
      return '<span class="qu' + (!sign && Number(n) < 0 ? ' neg' : '') + '"><b>' + (sign || '') + ip + '<span class="qf">' + fp + '</span></b>' +
        '<span class="u" title="' + U.esc(unit || '') + '">' + U.esc(unit || '') + '</span></span>';
    },
    compact: function (n) {
      n = Number(n) || 0;
      if (Math.abs(n) >= 1e6) return nf.format(Math.round(n / 1e5) / 10) + 'M';
      if (Math.abs(n) >= 1e4) return nf.format(Math.round(n / 1e2) / 10) + 'K';
      return nf.format(Math.round(n * 100) / 100);
    },
    dateTime: function (iso) { if (!iso) return '–'; var d = new Date(iso); return isNaN(d) ? '–' : dtf.format(d); },
    date: function (iso) { if (!iso) return '–'; var d = new Date(iso); return isNaN(d) ? '–' : df.format(d); },
    dayLabel: function (ymd) { return dshort.format(new Date(ymd + 'T12:00:00+07:00')); },
    time: function (iso) { return iso ? tf.format(new Date(iso)) : '–'; },
    /** yyyy-MM-dd ในเขตเวลาไทย */
    ymd: function (d) {
      var p = {};
      new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
        .formatToParts(d || new Date()).forEach(function (x) { p[x.type] = x.value; });
      return p.year + '-' + p.month + '-' + p.day;
    },
    addDays: function (ymd, n) {
      var d = new Date(ymd + 'T12:00:00+07:00');
      d.setUTCDate(d.getUTCDate() + n);
      return U.ymd(d);
    },
    uuid: function () {
      if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
      var b = new Uint8Array(16); crypto.getRandomValues(b);
      b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
      var h = Array.from(b, function (x) { return (x + 256).toString(16).slice(1); }).join('');
      return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
    },
    debounce: function (fn, ms) {
      var t; return function () { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms); };
    },
    $: function (sel, root) { return (root || document).querySelector(sel); },
    $$: function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); },
    h: function (html) { var t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; },
    storage: {
      get: function (k, def) { try { var v = localStorage.getItem('bsko.' + k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
      set: function (k, v) { try { localStorage.setItem('bsko.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
      del: function (k) { try { localStorage.removeItem('bsko.' + k); } catch (e) {} }
    },
    session: {
      get: function (k) { try { var v = sessionStorage.getItem('bsko.' + k); return v ? JSON.parse(v) : null; } catch (e) { return null; } },
      set: function (k, v) { try { sessionStorage.setItem('bsko.' + k, JSON.stringify(v)); } catch (e) {} },
      del: function (k) { try { sessionStorage.removeItem('bsko.' + k); } catch (e) {} }
    },
    loadScript: (function () {
      var cache = {};
      return function (src) {
        if (cache[src]) return cache[src];
        cache[src] = new Promise(function (resolve, reject) {
          var s = document.createElement('script');
          s.src = src; s.async = true;
          s.onload = resolve;
          s.onerror = function () { delete cache[src]; reject(new Error('โหลดไลบรารีไม่สำเร็จ: ' + src.split('/').pop() + ' (ตรวจสอบอินเทอร์เน็ต)')); };
          document.head.appendChild(s);
        });
        return cache[src];
      };
    })(),
    /** normalise text for instant search (case-insensitive, ignores spaces/dashes) */
    norm: function (s) { return String(s || '').toLowerCase().replace(/[\s\-_.:]+/g, ''); },
    statusLabel: { IN: 'In Stock', LOW: 'Low Stock', OUT: 'Out of Stock', IDLE: 'ไม่เคลื่อนไหว' },
    statusClass: { IN: 'in', LOW: 'low', OUT: 'out', IDLE: 'idle' },
    pill: function (st) { return '<span class="pill ' + U.statusClass[st] + '">' + U.statusLabel[st] + '</span>'; },
    coColor: function (c) { return (APP_CONFIG.COMPANY_COLORS || {})[c] || '#64748B'; },
    /** แสดง Lot No. (ว่าง = ยอดยกมา / ไม่ระบุ Lot) */
    lotLabel: function (t, bare) {
      if (!t || !t.lot) return '<span class="muted small">ยอดยกมา / ไม่ระบุ Lot</span>';
      return '<span class="lot-tag">' + U.esc(t.lot) + '</span>' + (!bare && t.variety ? ' <span class="muted small">' + U.esc(t.variety) + '</span>' : '');
    },
    coLogoSrc: function (c) { return (APP_CONFIG.COMPANY_LOGOS || {})[c] || ''; },
    /** โลโก้บริษัท (วงกลม) — ถ้าไม่มีไฟล์ใช้ตัวอักษรย่อแทน */
    coLogo: function (c, size) {
      var src = U.coLogoSrc(c), s = size || 20;
      if (!src) return '<span class="co-ico txt" style="width:' + s + 'px;height:' + s + 'px;background:' + U.coColor(c) + '">' + U.esc(String(c).charAt(0)) + '</span>';
      return '<img class="co-ico" src="' + src + '" alt="' + U.esc(c) + '" width="' + s + '" height="' + s + '" loading="lazy" decoding="async">';
    },
    coBadge: function (c) {
      var col = U.coColor(c);
      return '<span class="co-badge" style="color:' + col + ';background:' + col + '14;border-color:' + col + '33">' + U.coLogo(c, 16) + U.esc(c) + '</span>';
    },
    vibrate: function (ms) { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} },
    /** iOS/Android ต้อง "ปลดล็อก" เสียงจากการแตะของผู้ใช้ก่อน — เรียกตอนกดปุ่ม (เช่น เปิดกล้อง) */
    unlockAudio: function () {
      try {
        if (navigator.audioSession && navigator.audioSession.type !== 'transient') navigator.audioSession.type = 'transient';
        var ctx = U._actx(); if (!ctx) return;
        if (ctx.state === 'suspended') ctx.resume();
        var b = ctx.createBuffer(1, 1, 22050), s = ctx.createBufferSource();
        s.buffer = b; s.connect(ctx.destination); s.start(0);
      } catch (e) {}
    },
    _actx: function () {
      var Ctx = window.AudioContext || window.webkitAudioContext; if (!Ctx) return null;
      return U._ac || (U._ac = new Ctx());
    },
    /** เสียง "ติ๊ด" 2 โทนเมื่อสแกนสำเร็จ */
    beep: function () {
      try {
        var ctx = U._actx(); if (!ctx) return;
        if (ctx.state === 'suspended') ctx.resume();
        var t = ctx.currentTime + 0.01;
        [[1760, 0], [2349, 0.085]].forEach(function (n) {
          var o = ctx.createOscillator(), g = ctx.createGain(), at = t + n[1];
          o.type = 'square'; o.frequency.value = n[0];
          g.gain.setValueAtTime(0.0001, at);
          g.gain.exponentialRampToValueAtTime(0.18, at + 0.008);
          g.gain.exponentialRampToValueAtTime(0.0001, at + 0.1);
          o.connect(g); g.connect(ctx.destination); o.start(at); o.stop(at + 0.11);
        });
      } catch (e) {}
    }
  };
})(window.App);
