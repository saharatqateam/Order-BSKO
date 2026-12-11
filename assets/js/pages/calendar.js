/* ปฏิทินประจำเดือน (หน้าภาพรวม)
   - กิจกรรมที่ต้องทำ / ตารางทำความสะอาดคลังสินค้า / อื่น ๆ — เก็บที่ Backend (ชีต Calendar) · ดูได้ทุกคน · เพิ่ม/แก้ไข/ยกเลิก/ทำเสร็จ ต้องยืนยัน PIN
   - กำหนดส่งงานแพ็ก (Dead Line) ใช้ข้อมูลเดียวกับระบบงานแพ็ก (summary.due) — ไม่เก็บซ้ำ
   - แสดงจากข้อมูลในเครื่องทันที แล้วโหลดล่าสุดเบื้องหลัง */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon, S = App.store;

  var TYPES = {
    TASK: { label: 'งานที่ต้องทำ', cls: 'task' },
    CLEANING: { label: 'ทำความสะอาดคลัง', cls: 'clean' },
    HOLIDAY: { label: 'วันหยุด', cls: 'hol' },
    OTHER: { label: 'อื่น ๆ', cls: 'other' }
  };
  // สีที่เลือกเองได้ ('' = ตามประเภท) — Backend รับเฉพาะ #rrggbb
  var COLORS = [
    { v: '#dc2626', n: 'แดง' }, { v: '#ea580c', n: 'ส้ม' }, { v: '#ca8a04', n: 'เหลือง' }, { v: '#16a34a', n: 'เขียว' },
    { v: '#0d9488', n: 'เขียวน้ำทะเล' }, { v: '#2563eb', n: 'น้ำเงิน' }, { v: '#7c3aed', n: 'ม่วง' }, { v: '#db2777', n: 'ชมพู' }, { v: '#475569', n: 'เทา' }
  ];
  // สีตามประเภท (ตรงกับ .task/.clean/.hol/.other/.due ใน app.css) — ใช้เป็นสีพื้นของช่องวัน
  var DAY_COLOR = { task: '#2563EB', clean: '#0D9488', hol: '#DC2626', other: '#64748B', due: '#D97706', late: '#DC2626' };
  function okColor(c) { return /^#[0-9a-f]{6}$/i.test(c || '') ? c : ''; }
  function tcls(ev) { return TYPES[ev.type] ? TYPES[ev.type].cls : 'other'; }
  function cstyle(ev) { var c = okColor(ev && ev.color); return c ? ' style="--cc:' + c + '"' : ''; }
  var REPEATS = { NONE: 'ครั้งเดียว', WEEKLY: 'ทุกสัปดาห์', MONTHLY: 'ทุกเดือน' };
  var TH_MONTH = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  var TH_DOW = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }
  function daysIn(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  function addDays(s, n) { var d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function diffDays(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5); }
  function thDate(s) { var p = s.split('-'); return (+p[2]) + ' ' + TH_MONTH[+p[1] - 1] + ' ' + (+p[0] + 543); }

  /** วันที่ที่กิจกรรมเกิดในช่วง [from, to] (รวมรายการทำซ้ำ) */
  function occurrences(ev, from, to) {
    var out = [], until = ev.until || '9999-12-31';
    if (ev.repeat === 'WEEKLY') {
      var d = ev.date;
      if (d < from) d = addDays(d, Math.ceil(diffDays(d, from) / 7) * 7);
      for (; d <= to && d <= until; d = addDays(d, 7)) out.push(d);
    } else if (ev.repeat === 'MONTHLY') {
      var dd = +ev.date.slice(8, 10), y = +from.slice(0, 4), m = +from.slice(5, 7);
      for (var i = 0; i < 3; i++) {
        var c = ymd(y, m, Math.min(dd, daysIn(y, m)));
        if (c > to) break;
        if (c >= from && c >= ev.date && c <= until) out.push(c);
        m++; if (m > 12) { m = 1; y++; }
      }
    } else if (ev.date >= from && ev.date <= to) out.push(ev.date);
    return out;
  }

  /* ---------- cache ในเครื่อง (เปิดเร็ว) ---------- */
  function cacheGet(ym) {
    var c = U.storage.get('calCache', null);
    return c && c.url === App.api.url() && c.m && c.m[ym] ? c.m[ym] : null;
  }
  function cachePut(ym, events) {
    var c = U.storage.get('calCache', null);
    if (!c || c.url !== App.api.url()) c = { url: App.api.url(), m: {} };
    c.m[ym] = { at: Date.now(), events: events };
    Object.keys(c.m).sort(function (a, b) { return c.m[b].at - c.m[a].at; }).slice(4).forEach(function (k) { delete c.m[k]; });
    U.storage.set('calCache', c);
  }

  /** ชื่อผู้ทำรายการ: ใช้ชื่อที่จำไว้ ถ้ายังไม่มีให้ถาม */
  function askOperator() {
    var cur = S.operator();
    if (cur) return Promise.resolve(cur);
    return new Promise(function (resolve) {
      var val = null;
      App.ui.modal({
        title: 'ชื่อผู้บันทึก', sticky: true,
        body: '<div class="field"><label for="calOpQ">ชื่อผู้บันทึก <span class="req">*</span></label><input class="input" id="calOpQ" maxlength="100" autofocus></div>',
        foot: '<button class="btn" data-close>ยกเลิก</button><button class="btn primary" id="calOpOk">ตกลง</button>',
        onOpen: function (m) {
          var inp = m.el.querySelector('#calOpQ');
          m.el.querySelector('#calOpOk').onclick = function () {
            var v = inp.value.trim(); if (!v) return inp.focus();
            S.operator(v); val = v; m.close(true);
          };
        },
        onClose: function () { resolve(val); }
      });
    });
  }

  App.calendar = {
    occurrences: occurrences,
    /** แสดงปฏิทินใน box · คืนฟังก์ชันหยุด */
    mount: function (box, co) {
      if (!box) return function () {};
      var alive = true, today = U.ymd();
      var cur = { y: +today.slice(0, 4), m: +today.slice(5, 7) };
      var events = null, due = [], err = null, seq = 0;

      function range() { return { from: ymd(cur.y, cur.m, 1), to: ymd(cur.y, cur.m, daysIn(cur.y, cur.m)), ym: cur.y + '-' + pad(cur.m) }; }

      function loadDue(force) {
        var D = App.dispatch;
        if (!D || !D.summary) return;
        var c = D.summaryCached && D.summaryCached();
        if (c && c.data && c.data.due) { due = c.data.due; }
        D.summary(force).then(function (s) { if (alive && s) { due = s.due || []; draw(); } }, function () {});
      }

      function load(force) {
        var r = range(), my = ++seq;
        var c = cacheGet(r.ym);
        events = c ? c.events : null; err = null;
        draw();
        if (c && !force && Date.now() - c.at < 30000) return;
        App.api.call('calendarList', { from: r.from, to: r.to }).then(function (d) {
          if (!alive || my !== seq) return;
          events = d.events || []; cachePut(r.ym, events); draw();
        }).catch(function (e) {
          if (!alive || my !== seq) return;
          err = e; draw();
        });
      }

      /** รวมรายการของแต่ละวันในเดือน: {day: {ev:[{ev, done}], due:[...]}} */
      function byDay() {
        var r = range(), out = {};
        var get = function (d) { return out[d] || (out[d] = { ev: [], due: [] }); };
        (events || []).forEach(function (ev) {
          if (co !== 'ALL' && ev.company && ev.company !== co) return;
          occurrences(ev, r.from, r.to).forEach(function (d) { get(d).ev.push({ ev: ev, done: (ev.done || []).indexOf(d) >= 0 }); });
        });
        dueList().forEach(function (t) {
          if (t.due < r.from || t.due > r.to) return;
          if (co !== 'ALL' && t.company !== co) return;
          get(t.due).due.push(t);
        });
        return out;
      }

      /** กำหนดส่ง: เข้าสู่ระบบงานแพ็กแล้ว → ใช้รายการงานล่าสุดในเครื่อง (อัปเดตทันทีเมื่อมีงานใหม่) · ไม่ได้เข้าสู่ระบบ → ใช้สรุปจากเซิร์ฟเวอร์ */
      function dueList() {
        var D = App.dispatch;
        if (!D || !D.token || !D.cfg || !D.mine || !D.mine.length) return due;
        var st = D.cfg.statuses || {};
        return D.mine.filter(function (t) { return t.dueDate && t.status !== st.PACKED && t.status !== st.CANCELLED; })
          .map(function (t) { return { id: t.id, company: t.company, due: t.dueDate, status: t.status, priority: t.priority, overdue: t.overdue }; });
      }
      /** รายละเอียดงานแพ็กจากข้อมูลที่โหลดไว้แล้วในระบบงานแพ็ก (ต้องเข้าสู่ระบบ) · null = ยังไม่มีสิทธิ์/ยังไม่โหลด */
      function jobOf(id) {
        var D = App.dispatch; if (!D || !D.token || !D.cfg) return null;
        var lists = [D.mine || [], (D.board && D.board.tasks) || []];
        for (var i = 0; i < lists.length; i++) for (var j = 0; j < lists[i].length; j++) if (lists[i][j].id === id) return lists[i][j];
        return null;
      }
      function custLabel(j) {
        if (!j) return '';
        var n = j.customerName || j.customerCode;
        if (n) return n;
        var line = String(j.rawText || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean)[0] || '';
        return line.length > 40 ? line.slice(0, 40) + '…' : line;
      }
      /** ข้อความงานแพ็ก 1 งาน: ลูกค้า · เซลล์ (HTML) */
      function jobHtml(t) {
        var j = jobOf(t.id);
        if (!j) return 'งานแพ็ก <span class="muted small mono">' + U.esc(t.id) + '</span>';
        var c = custLabel(j);
        return '<b>' + U.esc(c || 'งานแพ็ก') + '</b>' + (j.salesPerson ? ' <span class="cal-sales">' + I('tag') + U.esc(j.salesPerson) + '</span>' : '');
      }

      function chip(cls, text, done, ev) { return '<span class="cal-chip ' + cls + (done ? ' done' : '') + '"' + cstyle(ev) + '>' + U.esc(text) + '</span>'; }

      function draw() {
        if (!alive) return;
        var r = range(), map = byDay();
        var first = new Date(Date.UTC(cur.y, cur.m - 1, 1)).getUTCDay(), n = daysIn(cur.y, cur.m);
        var cells = [];
        for (var i = 0; i < first; i++) cells.push('<div class="cal-cell out"></div>');
        for (var d = 1; d <= n; d++) {
          var ds = ymd(cur.y, cur.m, d), x = map[ds] || { ev: [], due: [] };
          var items = x.ev.map(function (o) { return chip(tcls(o.ev), o.ev.title, o.done, o.ev); });
          var hol = x.ev.some(function (o) { return o.ev.type === 'HOLIDAY'; });
          if (x.due.length) {
            var od = x.due.some(function (t) { return t.overdue; });
            items.unshift(chip('due' + (od ? ' late' : ''), 'ส่งงานแพ็ก ' + x.due.length));
          }
          // ช่องวันแบบกะทัดรัด: เลขวัน + จุดสีตามประเภท (รายละเอียดอยู่ในรายการด้านข้าง / กดดูรายวัน)
          var dots = (x.due.length ? '<i class="due' + (x.due.some(function (t) { return t.overdue; }) ? ' late' : '') + '"></i>' : '') +
            x.ev.slice(0, 3).map(function (o) { return '<i class="' + tcls(o.ev) + (o.done ? ' done' : '') + '"' + cstyle(o.ev) + '></i>'; }).join('');
          var tip = (x.due.length ? ['ส่งงานแพ็ก ' + x.due.length + ' งาน'].concat(x.due.map(function (t) { var j = jobOf(t.id); return j ? '  • ' + (custLabel(j) || 'งานแพ็ก') + (j.salesPerson ? ' (เซลล์ ' + j.salesPerson + ')' : '') : ''; }).filter(Boolean)) : []).concat(x.ev.map(function (o) { return (o.done ? '✓ ' : '') + o.ev.title; }));
          // สีพื้นของช่องวัน (สีหลักของวัน): วันหยุด → ส่งงานแพ็กเลยกำหนด → ส่งงานแพ็ก → รายการแรกของวัน (สีที่เลือกเอง หรือสีตามประเภท)
          var hEv = x.ev.filter(function (o) { return o.ev.type === 'HOLIDAY'; })[0];
          var dc = hEv ? (okColor(hEv.ev.color) || DAY_COLOR.hol)
            : x.due.length ? (x.due.some(function (t) { return t.overdue; }) ? DAY_COLOR.late : DAY_COLOR.due)
            : x.ev.length ? (okColor(x.ev[0].ev.color) || DAY_COLOR[tcls(x.ev[0].ev)] || DAY_COLOR.other) : '';
          cells.push('<button type="button" class="cal-cell' + (ds === today ? ' today' : '') + (hol ? ' hol-day' : '') + (ds < today ? ' past' : '') + (items.length ? ' has' : '') + (dc ? ' ev-day' : '') + '"' + (dc ? ' style="--dc:' + dc + '"' : '') + ' data-day="' + ds + '" title="' + U.esc(tip.join('\n')) + '" aria-label="' + thDate(ds) + (items.length ? ' · ' + items.length + ' รายการ' : '') + '">' +
            '<span class="cal-d">' + d + '</span><span class="cal-dots">' + dots + '</span></button>');
        }
        while (cells.length % 7) cells.push('<div class="cal-cell out"></div>');

        // รายการถัดไปในเดือน (อ่านง่ายบนมือถือ)
        var start = r.from > today ? r.from : today, agenda = [];
        Object.keys(map).sort().forEach(function (ds) {
          if (ds < start) return;
          var dl = map[ds].due;
          if (dl.length && dl.every(function (t) { return jobOf(t.id); })) {
            // เข้าสู่ระบบงานแพ็กแล้ว → แสดงทีละงาน: ลูกค้า + เซลล์
            dl.forEach(function (t) { agenda.push({ d: ds, html: chip('due' + (t.overdue ? ' late' : ''), 'กำหนดส่ง') + ' ' + jobHtml(t) }); });
          } else if (dl.length) agenda.push({ d: ds, html: chip('due' + (dl.some(function (t) { return t.overdue; }) ? ' late' : ''), 'กำหนดส่ง') + ' งานแพ็ก ' + dl.length + ' งาน' });
          map[ds].ev.forEach(function (o) { if (!o.done) agenda.push({ d: ds, html: chip(tcls(o.ev), (TYPES[o.ev.type] || TYPES.OTHER).label, false, o.ev) + ' ' + U.esc(o.ev.title) }); });
        });

        var thisMonth = r.ym === today.slice(0, 7);
        box.innerHTML =
          '<div class="cal-wrap"><div class="cal-main">' +
          '<div class="cal-head"><div class="cal-nav">' +
          '<button class="icon-btn cal-nb" data-nav="-1" aria-label="เดือนก่อน">' + I('chevronLeft') + '</button>' +
          '<h3 class="card-title">' + TH_MONTH[cur.m - 1] + ' ' + (cur.y + 543) + '</h3>' +
          '<button class="icon-btn cal-nb" data-nav="1" aria-label="เดือนถัดไป">' + I('chevronRight') + '</button>' +
          (thisMonth ? '' : '<button class="btn sm ghost" data-nav="0">วันนี้</button>') + '</div>' +
          '<button class="btn sm primary" id="calAdd">' + I('plus') + '<span class="hide-s"> เพิ่ม</span></button></div>' +
          (err ? '<div class="db-empty muted small">โหลดกิจกรรมไม่ได้ — ' + U.esc(err.message) + ' <button class="btn sm ghost" id="calRetry">' + I('refresh') + ' ลองใหม่</button></div>' : '') +
          '<div class="cal-grid' + (events === null && !err ? ' loading' : '') + '">' + TH_DOW.map(function (w, i) { return '<div class="cal-dow' + (i === 0 || i === 6 ? ' we' : '') + '">' + w + '</div>'; }).join('') + cells.join('') + '</div>' +
          '<div class="cal-legend"><span><i class="task"></i>งาน</span><span><i class="clean"></i>ทำความสะอาด</span><span><i class="hol"></i>วันหยุด</span><span><i class="other"></i>อื่น ๆ</span><span><i class="due"></i>ส่งงานแพ็ก</span></div>' +
          '</div><div class="cal-side"><div class="db-sub-t">' + (thisMonth ? 'กำลังจะถึง' : 'รายการเดือนนี้') + (agenda.length ? ' · ' + agenda.length : '') + '</div>' +
          (agenda.length ? '<div class="cal-agenda">' + agenda.slice(0, 7).map(function (a) {
            return '<button type="button" class="cal-ag" data-day="' + a.d + '"><span class="cal-ag-d"><b>' + (+a.d.slice(8)) + '</b><small>' + TH_MONTH[+a.d.slice(5, 7) - 1].slice(0, 3) + '.</small></span><span class="grow">' + a.html + '</span></button>';
          }).join('') + (agenda.length > 7 ? '<div class="muted small cal-more">และอีก ' + (agenda.length - 7) + ' รายการ — กดวันที่ในปฏิทินเพื่อดู</div>' : '') + '</div>'
            : '<div class="cal-none muted small">' + I('check') + ' ไม่มีกิจกรรมที่กำลังจะถึง</div>') +
          '</div></div>';

        U.$$('[data-nav]', box).forEach(function (b) {
          b.onclick = function () {
            var v = +b.getAttribute('data-nav');
            if (!v) { cur.y = +today.slice(0, 4); cur.m = +today.slice(5, 7); }
            else { cur.m += v; if (cur.m < 1) { cur.m = 12; cur.y--; } if (cur.m > 12) { cur.m = 1; cur.y++; } }
            load(false);
          };
        });
        U.$$('[data-day]', box).forEach(function (b) { b.onclick = function () { dayModal(b.getAttribute('data-day')); }; });
        U.$('#calAdd', box).onclick = function () { editEvent(null, today >= r.from && today <= r.to ? today : r.from); };
        var rt = U.$('#calRetry', box); if (rt) rt.onclick = function () { load(true); };
      }

      /** รายละเอียดวัน: กิจกรรม + กำหนดส่งงานแพ็ก */
      function dayModal(ds) {
        var x = byDay()[ds] || { ev: [], due: [] };
        var D = App.dispatch, link = D && D.isMgr && D.isMgr() ? '#/dispatch-board' : '#/dispatch-tasks';
        App.ui.modal({
          title: thDate(ds), subtitle: co === 'ALL' ? 'ทุกบริษัท' : co,
          body:
            (x.ev.length ? '<div class="cal-list">' + x.ev.map(function (o, i) {
              var e = o.ev, t = TYPES[e.type] || TYPES.OTHER;
              return '<div class="cal-li' + (o.done ? ' done' : '') + '">' +
                '<button class="cal-tick" data-done="' + i + '" title="' + (o.done ? 'ทำเครื่องหมายว่ายังไม่เสร็จ' : 'ทำเครื่องหมายว่าเสร็จแล้ว') + '" aria-pressed="' + o.done + '">' + (o.done ? I('check') : '') + '</button>' +
                '<div class="grow"><div class="t1">' + chip(t.cls, t.label, false, e) + ' ' + U.esc(e.title) + '</div>' +
                '<div class="t2 muted small">' + [e.company || 'ทุกบริษัท', REPEATS[e.repeat] + (e.repeat !== 'NONE' && e.until ? ' ถึง ' + U.date(e.until) : ''), e.note].filter(Boolean).map(U.esc).join(' · ') + '</div>' +
                '<div class="t2 muted small">บันทึกโดย ' + U.esc(e.updatedBy || e.createdBy || '–') + (e.updatedAt ? ' · ' + U.dateTime(e.updatedAt) : '') + '</div></div>' +
                '<div class="nowrap"><button class="btn sm ghost" data-edit="' + i + '" title="แก้ไข">' + I('edit') + '</button>' +
                '<button class="btn sm ghost" data-cancel="' + i + '" title="ยกเลิกกิจกรรม">' + I('trash') + '</button></div></div>';
            }).join('') + '</div>' : '<div class="db-empty muted small">ยังไม่มีกิจกรรมในวันนี้</div>') +
            (x.due.length ? '<div class="db-sub-t" style="margin-top:12px">กำหนดส่งงานแพ็ก ' + x.due.length + ' งาน</div><div class="cal-list">' + x.due.map(function (t) {
              var j = jobOf(t.id), c = custLabel(j);
              return '<a class="cal-li cal-job" href="' + link + '" data-job="' + U.esc(t.id) + '">' + U.coBadge(t.company) + '<div class="grow">' +
                (j ? '<div class="t1"><b>' + U.esc(c || 'งานแพ็ก') + '</b>' + (j.customerName && j.customerCode ? ' <span class="muted small mono">' + U.esc(j.customerCode) + '</span>' : '') + '</div>' +
                  '<div class="t2 small">' + I('tag') + ' เซลล์: <b>' + U.esc(j.salesPerson || 'ไม่ระบุ') + '</b></div>'
                  : '<div class="t1 mono">' + U.esc(t.id) + '</div>') +
                '<div class="t2 muted small">' + U.esc(t.status || '–') + (t.priority && t.priority !== 'ปกติ' ? ' · ' + U.esc(t.priority) : '') + (j ? ' · ' + U.esc(t.id) : '') + '</div></div>' +
                (t.overdue ? '<span class="pill out">เกินกำหนด</span>' : '') + '</a>';
            }).join('') + '</div>' +
              (x.due.some(function (t) { return !jobOf(t.id); }) ? '<div class="hint" style="margin-top:8px">' + I('lock') + ' เข้าสู่ระบบงานแพ็กเพื่อดูชื่อลูกค้าและเซลล์ของแต่ละงาน</div>' : '') : ''),
          foot: '<button class="btn" data-close>ปิด</button><button class="btn primary" id="calDayAdd">' + I('plus') + ' เพิ่มกิจกรรมวันนี้</button>',
          onOpen: function (m) {
            var $$ = function (s) { return Array.prototype.slice.call(m.el.querySelectorAll(s)); };
            m.el.querySelector('#calDayAdd').onclick = function () { m.close(); editEvent(null, ds); };
            // กดงาน → ไปหน้างานแพ็กแล้วเปิดรายละเอียดงานนั้นทันที (เมื่อเข้าสู่ระบบแล้ว)
            $$('[data-job]').forEach(function (a) {
              a.onclick = function (e) {
                var id = a.getAttribute('data-job');
                if (!jobOf(id) || !D.open) return;
                e.preventDefault(); m.close(); location.hash = link;
                setTimeout(function () { D.open(id); }, 350);
              };
            });
            $$('[data-edit]').forEach(function (b) { b.onclick = function () { m.close(); editEvent(x.ev[+b.getAttribute('data-edit')].ev, ds); }; });
            $$('[data-cancel]').forEach(function (b) { b.onclick = function () { m.close(); cancelEvent(x.ev[+b.getAttribute('data-cancel')].ev); }; });
            $$('[data-done]').forEach(function (b) {
              b.onclick = function () { var o = x.ev[+b.getAttribute('data-done')]; m.close(); toggleDone(o.ev, ds, !o.done); };
            });
          }
        });
      }

      function gate(reason) { return App.ui.requirePermission('calendar.edit', reason).then(function (ok) { return ok && alive ? askOperator() : null; }); }

      function editEvent(ev, ds) {
        gate(ev ? 'กรอก PIN เพื่อแก้ไขกิจกรรม' : 'กรอก PIN เพื่อเพิ่มกิจกรรม').then(function (op) {
          if (!op) return;
          var e = ev || { date: ds, title: '', type: 'TASK', company: co === 'ALL' ? '' : co, repeat: 'NONE', until: '', note: '' };
          var requestId = U.uuid(), busy = false;
          var cos = S.companies().filter(function (c) { return c.status === 'ACTIVE'; });
          App.ui.modal({
            title: ev ? 'แก้ไขกิจกรรม' : 'เพิ่มกิจกรรม', sticky: true,
            body: '<div class="form-grid c2">' +
              '<div class="field full"><label for="ceTitle">ชื่อกิจกรรม <span class="req">*</span></label><input class="input" id="ceTitle" maxlength="120" value="' + U.esc(e.title) + '" placeholder="เช่น ทำความสะอาดคลัง A / นับสต๊อกประจำเดือน" autofocus></div>' +
              '<div class="field"><label for="ceType">ประเภท</label><select class="select" id="ceType">' + Object.keys(TYPES).map(function (k) { return '<option value="' + k + '">' + TYPES[k].label + '</option>'; }).join('') + '</select></div>' +
              '<div class="field"><label for="ceDate">วันที่ <span class="req">*</span></label><input class="input" type="date" id="ceDate" value="' + U.esc(e.date) + '"></div>' +
              '<div class="field"><label for="ceRepeat">ทำซ้ำ</label><select class="select" id="ceRepeat">' + Object.keys(REPEATS).map(function (k) { return '<option value="' + k + '">' + REPEATS[k] + '</option>'; }).join('') + '</select></div>' +
              '<div class="field" id="ceUntilF"><label for="ceUntil">ทำซ้ำถึงวันที่ (ไม่บังคับ)</label><input class="input" type="date" id="ceUntil" value="' + U.esc(e.until || '') + '"></div>' +
              '<div class="field"><label for="ceCo">บริษัท / สต๊อก</label><select class="select" id="ceCo"><option value="">ทุกบริษัท</option>' + cos.map(function (c) { return '<option value="' + c.code + '">' + U.esc(c.code + ' · ' + (c.thaiName || c.name)) + '</option>'; }).join('') + '</select></div>' +
              '<div class="field full"><label id="ceColL">สีที่แสดง</label><div class="ce-colors" role="radiogroup" aria-labelledby="ceColL">' +
                '<button type="button" class="ce-sw auto" data-c="" role="radio" title="ตามประเภท" aria-label="สีตามประเภท"><span>ตามประเภท</span></button>' +
                COLORS.map(function (c) { return '<button type="button" class="ce-sw" data-c="' + c.v + '" style="--cc:' + c.v + '" role="radio" title="' + c.n + '" aria-label="สี' + c.n + '"></button>'; }).join('') +
              '</div></div>' +
              '<div class="field full"><label for="ceNote">หมายเหตุ</label><input class="input" id="ceNote" maxlength="500" value="' + U.esc(e.note || '') + '"></div>' +
              '</div><div class="hint" style="margin-top:8px">' + I('shield') + ' บันทึกโดย <b>' + U.esc(op) + '</b> · บันทึกผู้ทำรายการและเวลาทุกครั้ง · กำหนดส่งงานแพ็กแสดงจากระบบงานแพ็กอัตโนมัติ</div>',
            foot: '<button class="btn" data-close>ยกเลิก</button><button class="btn primary" id="ceSave">' + I('check') + ' บันทึก</button>',
            onOpen: function (m) {
              var $ = function (s) { return m.el.querySelector(s); };
              $('#ceType').value = e.type; $('#ceRepeat').value = e.repeat || 'NONE'; $('#ceCo').value = e.company || '';
              var syncU = function () { $('#ceUntilF').hidden = $('#ceRepeat').value === 'NONE'; };
              $('#ceRepeat').onchange = syncU; syncU();
              // สี: ปุ่ม "ตามประเภท" แสดงสีของประเภทที่เลือกอยู่ · เลือกได้ทีละสี
              var color = okColor(e.color).toLowerCase(), sws = Array.prototype.slice.call(m.el.querySelectorAll('.ce-sw'));
              var paintSw = function () {
                sws.forEach(function (b) { var on = b.getAttribute('data-c') === color; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
                var auto = m.el.querySelector('.ce-sw.auto'); auto.className = 'ce-sw auto ' + (TYPES[$('#ceType').value] || TYPES.OTHER).cls + (color ? '' : ' on');
              };
              sws.forEach(function (b) { b.onclick = function () { color = b.getAttribute('data-c'); paintSw(); }; });
              $('#ceType').onchange = paintSw; paintSw();
              $('#ceSave').onclick = function () {
                if (busy) return;
                var body = {
                  id: ev ? ev.id : '', date: $('#ceDate').value, title: $('#ceTitle').value.trim(), type: $('#ceType').value,
                  repeat: $('#ceRepeat').value, until: $('#ceRepeat').value === 'NONE' ? '' : $('#ceUntil').value, company: $('#ceCo').value, note: $('#ceNote').value.trim(), color: color
                };
                if (!body.title) { $('#ceTitle').focus(); return App.ui.toast('กรุณาระบุชื่อกิจกรรม', 'warn'); }
                if (!body.date) { $('#ceDate').focus(); return App.ui.toast('กรุณาระบุวันที่', 'warn'); }
                if (body.until && body.until < body.date) return App.ui.toast('วันที่สิ้นสุดการทำซ้ำต้องไม่ก่อนวันเริ่ม', 'warn');
                busy = true; App.ui.btnBusy($('#ceSave'), true, 'กำลังบันทึก…');
                App.api.call('calendarSave', { token: S.token(), operator: op, requestId: requestId, event: body }).then(function () {
                  m.close(true);
                  App.ui.toast(ev ? 'แก้ไขกิจกรรมแล้ว' : 'เพิ่มกิจกรรมแล้ว', 'ok');
                  cur.y = +body.date.slice(0, 4); cur.m = +body.date.slice(5, 7);
                  load(true);
                }).catch(function (err2) {
                  busy = false; App.ui.btnBusy($('#ceSave'), false);
                  App.ui.toast(err2.message, 'err', 5000);
                });
              };
            }
          });
        });
      }

      function cancelEvent(ev) {
        App.ui.confirm({
          title: 'ยกเลิกกิจกรรม', okText: 'ยกเลิกกิจกรรม', okClass: 'danger', cancelText: 'ไม่ยกเลิก',
          body: '<p><b>' + U.esc(ev.title) + '</b> · ' + thDate(ev.date) + (ev.repeat !== 'NONE' ? ' (' + REPEATS[ev.repeat] + ' — ยกเลิกทุกครั้ง)' : '') + '</p><p class="muted small">ระบบเก็บประวัติไว้ (สถานะ ยกเลิก) ไม่ลบข้อมูลเดิม</p>'
        }).then(function (yes) {
          if (!yes) return;
          return gate('กรอก PIN เพื่อยกเลิกกิจกรรม').then(function (op) {
            if (!op) return;
            return App.api.call('calendarCancel', { token: S.token(), operator: op, id: ev.id }).then(function () {
              App.ui.toast('ยกเลิกกิจกรรมแล้ว', 'ok'); load(true);
            });
          });
        }).catch(function (e) { App.ui.toast(e.message, 'err', 5000); });
      }

      function toggleDone(ev, ds, done) {
        gate('กรอก PIN เพื่อบันทึกสถานะกิจกรรม').then(function (op) {
          if (!op) return;
          return App.api.call('calendarDone', { token: S.token(), operator: op, id: ev.id, date: ds, done: done }).then(function (r) {
            ev.done = r.doneDates || ev.done; draw();
            App.ui.toast(done ? 'ทำเครื่องหมายเสร็จแล้ว' : 'ยกเลิกเครื่องหมายเสร็จแล้ว', 'ok');
            load(true);
          });
        }).catch(function (e) { App.ui.toast(e.message, 'err', 5000); });
      }

      loadDue(false);
      load(false);
      var off = S.on('session', function () { if (alive) draw(); });
      // รายละเอียดงาน (ลูกค้า/เซลล์) มาจากระบบงานแพ็กเมื่อเข้าสู่ระบบแล้วเท่านั้น — ข้อมูลสรุปแบบไม่ล็อกอินส่งแค่จำนวน
      var D0 = App.dispatch, offs = [];
      if (D0 && D0.on) {
        offs = ['data', 'mine', 'board'].map(function (ev) { return D0.on(ev, function () { if (alive) draw(); }); });
        if (D0.token && !D0.cfg && D0.boot) D0.boot().catch(function () {});
      }
      return function () { alive = false; off(); offs.forEach(function (f) { f(); }); };
    }
  };
})(window.App);
