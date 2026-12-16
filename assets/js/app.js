/* App shell: navigation, router, top bar, session timer, auto refresh */
(function (App) {
  'use strict';
  // ช่วงเทศกาล (1 ธ.ค. – 7 ม.ค.): ใส่หมวกซานต้าบนตัว O ของโลโก้
  (function () { var d = new Date(), m = d.getMonth(); if (m === 11 || (m === 0 && d.getDate() <= 7)) document.documentElement.classList.add('xmas'); })();
  // แตะ/คลิกหมวก → หิมะตก (แตะย้ำ = หิมะเพิ่ม, จำกัดจำนวนไม่ให้เครื่องหน่วง)
  (function () {
    var MAX = 240, PER_TAP = 30;
    function snow(n) {
      if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      var layer = document.getElementById('snowLayer');
      if (!layer) { layer = document.createElement('div'); layer.id = 'snowLayer'; layer.className = 'snow-layer'; layer.setAttribute('aria-hidden', 'true'); document.body.appendChild(layer); }
      n = Math.min(n, MAX - layer.childElementCount);
      var frag = document.createDocumentFragment();
      for (var i = 0; i < n; i++) {
        var f = document.createElement('i'), glyph = Math.random() < .3, R = Math.random;
        if (glyph) { f.className = 'g'; f.textContent = '❄︎'; }
        f.style.cssText = '--x:' + (R() * 100).toFixed(1) + 'vw;--s:' + (glyph ? 11 + R() * 11 : 4 + R() * 6).toFixed(1) + 'px;--d:' + (4.5 + R() * 4).toFixed(2) + 's;--dl:' + (R() * 1.4).toFixed(2) + 's;--dx:' + ((R() - .5) * 140).toFixed(0) + 'px;--r:' + ((R() - .5) * 540).toFixed(0) + 'deg;--o:' + (.75 + R() * .25).toFixed(2);
        f.addEventListener('animationend', function () { this.remove(); });
        frag.appendChild(f);
      }
      layer.appendChild(frag);
    }
    document.addEventListener('click', function (e) {
      var hat = e.target.closest && e.target.closest('#xmasHat');
      if (!hat) return;
      e.preventDefault(); e.stopPropagation();
      hat.classList.remove('tap'); void hat.offsetWidth; hat.classList.add('tap');
      snow(PER_TAP);
    });
  })();
  var U = App.util, I = App.icon, S = App.store;

  var NAV = [
    // group = หมวดในเมนูด้านข้าง (เรียงตามลำดับนี้) · en = ชื่ออังกฤษ แสดงเป็น tooltip
    { id: 'dashboard', label: 'ภาพรวม', en: 'Dashboard', th: 'ภาพรวม', icon: 'dashboard', rerender: ['data', 'company'], group: '' },
    { id: 'inventory', label: 'รายการสินค้า', en: 'Inventory', th: 'สินค้า', icon: 'box', rerender: ['data', 'company'], group: 'คลังสินค้า' },
    { id: 'stock-in', label: 'รับสินค้าเข้า', en: 'Stock In', th: 'รับเข้า', icon: 'in', page: 'stockIn', lock: 'stock.in', group: 'คลังสินค้า' },
    { id: 'stock-out', label: 'ตัดสต๊อกออก', en: 'Stock Out', th: 'ตัดสต๊อก', icon: 'out', page: 'stockOut', lock: 'stock.out', group: 'คลังสินค้า' },
    { id: 'convert', label: 'ปรับเปลี่ยนสินค้า (PD-PI)', en: 'Conversion PD-PI', th: 'ปรับเปลี่ยนสินค้า', icon: 'swap', page: 'convert', lock: 'stock.out', group: 'คลังสินค้า' },
    { id: 'receiving', label: 'ใบรับเข้าเมล็ดพันธุ์', en: 'Seed Receiving Form', th: 'ใบรับเข้า', icon: 'clipboard', page: 'receiving', lock: 'stock.in', group: 'คลังสินค้า' },
    { id: 'scanner', label: 'สแกนบาร์โค้ด', en: 'Barcode Scanner', th: 'สแกน', icon: 'scan', group: 'คลังสินค้า' },
    { id: 'transactions', label: 'ความเคลื่อนไหวสต๊อก', en: 'Transactions', th: 'ประวัติ', icon: 'history', rerender: ['company'], group: 'ประวัติและรายงาน' },
    { id: 'reports', label: 'รายงาน', en: 'Reports', th: 'รายงาน', icon: 'report', group: 'ประวัติและรายงาน' },
    { id: 'dispatch-tasks', label: 'รายการงานแพ็ก', en: 'Packing tasks', th: 'งานแพ็ก', icon: 'clipboard', page: 'dispatchTasks', badge: true, group: 'งานแพ็กสินค้า' },
    { id: 'dispatch', label: 'สั่งงานแพ็ก', en: 'Assign task', th: 'ส่งงาน', icon: 'send', page: 'dispatchSend', mgr: true, group: 'งานแพ็กสินค้า' },
    { id: 'dispatch-usage', label: 'บันทึกการใช้สินค้า', en: 'Product usage log', th: 'ใช้สินค้า', icon: 'note', page: 'dispatchUsage', noacct: true, group: 'งานแพ็กสินค้า' },
    { id: 'dispatch-board', label: 'ติดตามงาน', en: 'Task board', th: 'ภาพรวมงาน', icon: 'chart', page: 'dispatchBoard', mgr: 'office', badge: true, group: 'งานแพ็กสินค้า' },
    { id: 'germination', label: 'ผลตรวจความงอก', en: 'Germination test', th: 'ความงอก', icon: 'sprout', group: 'คุณภาพเมล็ดพันธุ์' },
    { id: 'settings', label: 'ตั้งค่า', en: 'Settings', th: 'ตั้งค่า', icon: 'settings', rerender: ['data'], group: 'ระบบ' }
  ];
  var current = { id: null, cleanup: null, params: {} };
  var view = U.$('#view');

  /* ---------------- Router ---------------- */
  function parseHash() {
    var h = location.hash.replace(/^#\/?/, '');
    var qi = h.indexOf('?'), path = qi >= 0 ? h.slice(0, qi) : h, qs = qi >= 0 ? h.slice(qi + 1) : '';
    var params = {};
    qs.split('&').forEach(function (kv) { if (!kv) return; var p = kv.split('='); params[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || ''); });
    var parts = path.split('/').filter(Boolean);
    var id = parts[0] || 'dashboard';
    if (id === 'product') { params.company = parts[1]; params.code = decodeURIComponent(parts[2] || ''); }
    return { id: id, params: params };
  }

  /** หน้าไหนมีการสแกนเฉพาะของตัวเอง เรียก App.setScanAction(fn, 'ชื่อ') — null = สแกนตัดสต๊อกสินค้าปกติ (#/scanner) */
  var scanAction = null;
  App.setScanAction = function (fn, label) {
    scanAction = typeof fn === 'function' ? { fn: fn, label: label || 'สแกน' } : null;
    var a = document.querySelector('#tabbar a.scan');
    if (!a) return;
    var t = scanAction ? scanAction.label : 'สแกน Barcode';
    a.setAttribute('aria-label', t); a.setAttribute('title', t);
    a.classList.toggle('ctx', !!scanAction);
  };

  function route() {
    var r = parseHash();
    var nav = NAV.filter(function (n) { return n.id === r.id; })[0];
    var pageKey = r.id === 'product' ? 'product' : (nav && (nav.page || nav.id));
    var page = App.pages[pageKey];
    if (!page) { location.hash = '#/dashboard'; return; }
    document.body.classList.remove('nav-open');
    document.body.setAttribute('data-page', r.id);
    if (current.cleanup) { try { current.cleanup(); } catch (e) {} }
    App.setScanAction(null);   // ปุ่มสแกนกลางแถบล่างกลับเป็นสแกนสินค้าปกติ — หน้าที่มีการสแกนของตัวเองค่อยตั้งใหม่ตอนแสดงผล
    if (current.id !== null && (current.id !== r.id || JSON.stringify(current.params) !== JSON.stringify(r.params))) App.ui.closeAll();
    current = { id: r.id, params: r.params, nav: nav, cleanup: null };
    highlight(r.id === 'product' ? 'inventory' : r.id);
    document.title = page.title + ' · BSKO Warehouse';

    if (!S.snapshot) {
      if (!App.api.url()) { renderOnboarding(); return; }
      view.innerHTML = '<div class="page-head"><div><div class="skel" style="width:220px;height:30px"></div><div class="skel" style="width:300px;height:14px;margin-top:10px"></div></div></div><div class="grid g-6">' +
        '<div class="card skel" style="height:124px"></div>'.repeat(6) + '</div>' + '<div style="margin-top:20px">' + App.ui.loading(8) + '</div>';
      if (S.error && !S.loading) renderLoadError();
      return;
    }
    try { current.cleanup = page.render(view, r.params) || null; }
    catch (e) { console.error(e); view.innerHTML = App.ui.errorBox(e); }
    // Motion: เปลี่ยนหน้า = เลื่อนขึ้นเบาๆ ทีละส่วน, เปลี่ยนบริษัท = จางเข้าเร็วๆ, รีเฟรชข้อมูลเฉยๆ = ไม่ขยับ
    var key = r.id + '|' + JSON.stringify(r.params);
    var kind = key !== lastKey ? 'pg-in' : S.company !== lastCo ? 'pg-sw' : '';
    if (key !== lastKey) window.scrollTo(0, 0);
    lastKey = key; lastCo = S.company;
    if (kind) {
      view.classList.remove('pg-in', 'pg-sw');
      void view.offsetWidth;          // เริ่มแอนิเมชันใหม่
      view.classList.add(kind);
      clearTimeout(motionT);
      motionT = setTimeout(function () { view.classList.remove('pg-in', 'pg-sw'); }, 700);
    }
  }
  var lastKey = null, lastCo = null, motionT = null;
  App.refreshView = function () {
    if (current.cleanup) { try { current.cleanup(); } catch (e) {} current.cleanup = null; }
    route();
  };

  function renderLoadError() {
    var e = S.error;
    view.innerHTML = '<div style="padding-top:24px">' + App.ui.errorBox(e, 'bootRetry') + '</div>' +
      '<div style="text-align:center;margin-top:12px"><a class="btn ghost" href="#/settings" id="bootSettings">' + I('settings') + ' ตั้งค่าการเชื่อมต่อ</a></div>';
    U.$('#bootRetry').onclick = function () { S.load(true).catch(function () {}); route(); };
    U.$('#bootSettings').onclick = function (ev) { ev.preventDefault(); S.snapshot = { products: [], companies: [], categories: [] }; location.hash = '#/settings'; route(); S.snapshot = null; };
  }

  function renderOnboarding() {
    view.innerHTML = '<div style="max-width:560px;margin:48px auto 0"><div class="card card-pad" style="padding:32px">' +
      '<div class="brand-logos lg" style="margin-bottom:18px">' + ['BSI', 'KSI', 'SPK', 'OBI'].map(function (c) { return U.coLogo(c, 40); }).join('') + '</div>' +
      '<h1 style="margin:0 0 6px;letter-spacing:-.03em">ยินดีต้อนรับสู่ BSKO Warehouse</h1>' +
      '<div class="muted" style="margin-bottom:22px">เชื่อมต่อกับ Google Apps Script Web App ที่ Deploy แล้ว เพื่อเริ่มใช้งานกับข้อมูลจริงใน Google Sheets</div>' +
      '<div class="field"><label for="obUrl">Web App URL</label><input class="input mono" id="obUrl" placeholder="https://script.google.com/macros/s/…/exec"></div>' +
      '<button class="btn primary lg block" id="obGo" style="margin-top:14px">เชื่อมต่อ</button>' +
      '<div class="muted small" style="margin-top:18px">ยังไม่ได้ Deploy? ดูขั้นตอนใน docs/INSTALL.md' + (location.hostname === 'localhost' ? ' · <a href="#" id="obLocal" style="text-decoration:underline">ทดลองโหมด Local (ฐานข้อมูลจำลองในเครื่อง)</a>' : '') + '</div></div></div>';
    U.$('#obGo').onclick = function () {
      var v = U.$('#obUrl').value.trim();
      if (!/^https:\/\/script\.google(usercontent)?\.com\/.+\/exec$/.test(v)) { App.ui.toast('URL ต้องขึ้นต้นด้วย https://script.google.com/ และลงท้ายด้วย /exec', 'err', 5000); return; }
      U.storage.set('apiUrl', v); boot();
    };
    var lc = U.$('#obLocal'); if (lc) lc.onclick = function (e) { e.preventDefault(); U.storage.set('apiUrl', 'local'); boot(); };
  }

  /* ---------------- Shell ---------------- */
  function buildNav() {
    // จัดเป็นหมวดตาม n.group — แต่ละหมวดเป็นกล่องแยก มีหัวข้อชัดเจน
    var html = '', g = null;
    NAV.forEach(function (n) {
      if (n.group !== g) {
        if (g !== null) html += '</div>';
        g = n.group;
        html += '<div class="nav-group' + (g ? '' : ' top') + '">' + (g ? '<div class="nav-label">' + U.esc(g) + '</div>' : '');
      }
      html += '<a href="#/' + n.id + '" data-nav="' + n.id + '" title="' + U.esc(n.en || n.label) + '"' + (n.mgr === 'office' ? ' data-office' : n.mgr ? ' data-mgr' : '') + (n.noacct ? ' data-noacct' : '') + '>' + I(n.icon) + '<span>' + n.label + '</span>' +
        (n.lock ? '<span class="lock" data-lock>' + I('lock') + '</span>' : '') +
        (n.badge ? '<span class="nav-badge hidden" data-badge="' + n.id + '"></span>' : '') + '</a>';
    });
    U.$('#nav').innerHTML = html + '</div>';
    // แถบล่างบนมือถือ: ภาพรวม · สินค้า · [สแกน] · งานแพ็ก · ความงอก (รับเข้า/ตัดสต๊อกอยู่ในเมนูด้านข้าง)
    var tabs = [['dashboard', 'ภาพรวม', 'dashboard'], ['inventory', 'สินค้า', 'box'], ['scanner', 'สแกน', 'scan'], ['dispatch-tasks', 'งานแพ็ก', 'clipboard', 'dispatch'], ['germination', 'ความงอก', 'sprout']];
    U.$('#tabbar').innerHTML = tabs.map(function (t) {
      return t[0] === 'scanner'
        ? '<a href="#/scanner" class="scan" data-nav="scanner" aria-label="สแกน Barcode"><span class="fab">' + I('scan') + '</span></a>'
        : '<a href="#/' + t[0] + '" data-nav="' + t[0] + '"' + (t[3] ? ' data-navgroup="' + t[3] + '"' : '') + '>' + I(t[2]) + '<span>' + t[1] + '</span>' +
          (t[0] === 'dispatch-tasks' ? '<span class="nav-badge hidden" data-badge="dispatch-tasks"></span>' : '') + '</a>';
    }).join('');
    U.$('#menuBtn').innerHTML = I('menu');
    U.$('#bellBtn').innerHTML = I('bell') + '<span class="badge-dot hidden" id="bellCount"></span>';
    U.$('#mobileSearchBtn').innerHTML = I('search');
    App.hydrateIcons(document.getElementById('searchWrap'));
    fitSidebar();
  }
  /** คอม: เพิ่มระดับความกระชับของเมนูด้านข้างทีละขั้นจนแสดงครบโดยไม่ต้องเลื่อน (มือถือใช้เมนูแบบเลื่อนเปิดตามเดิม) */
  var SB_LEVELS = ['sb-d1', 'sb-d2', 'sb-d3', 'sb-d4'];
  function fitSidebar() {
    var sb = U.$('.sidebar'); if (!sb) return;
    sb.classList.remove.apply(sb.classList, SB_LEVELS);
    sb.style.removeProperty('--sb-fill');
    if (window.innerWidth <= 900) return;
    for (var i = 0; i < SB_LEVELS.length && sb.scrollHeight > sb.clientHeight + 1; i++) sb.classList.add(SB_LEVELS[i]);
    // พื้นที่ที่เหลือด้านล่าง → เฉลี่ยเป็นระยะห่างของแต่ละเมนู ให้เมนูเต็มความสูงพอดี (ไม่เหลือช่องว่างท้าย)
    var nav = U.$('.nav', sb); if (!nav) return;
    // ช่องว่างจริง = จากเมนูสุดท้าย ถึงกล่องท้ายเมนู (ถ้าแสดง ซึ่งชิดล่างเสมอ) หรือถึงขอบล่าง
    var foot = U.$('.sidebar-foot', sb), fr = foot && foot.offsetParent !== null ? foot.getBoundingClientRect() : null;
    var end = fr && fr.height ? fr.top - 12 : sb.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(sb).paddingBottom) || 0);
    var slack = end - nav.getBoundingClientRect().bottom - 2;
    var n = U.$$('.nav a', sb).filter(function (a) { return a.offsetParent !== null; }).length;
    if (slack > 4 && n) sb.style.setProperty('--sb-fill', Math.min(14, Math.floor(slack / n)) + 'px');
  }
  App.fitSidebar = fitSidebar;
  window.addEventListener('resize', U.debounce(fitSidebar, 120));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitSidebar);
  function highlight(id) {
    setTimeout(fitSidebar, 0);   // เมนูบางรายการแสดง/ซ่อนตามสิทธิ์ → ตรวจความพอดีใหม่เมื่อเปลี่ยนหน้า
    U.$$('[data-nav]').forEach(function (a) {
      var g = a.getAttribute('data-navgroup');   // แท็บงานแพ็กบนมือถือ: ติดสถานะในทุกหน้าของงานแพ็ก
      a.classList.toggle('active', a.getAttribute('data-nav') === id || !!(g && String(id).indexOf(g) === 0));
    });
  }

  function buildCompany() {
    var cos = [{ code: 'ALL', name: 'ทั้งหมด' }].concat(S.companies().filter(function (c) { return c.status === 'ACTIVE'; }));
    U.$('#companySeg').innerHTML = cos.map(function (c) { return '<button role="tab" data-co="' + c.code + '" title="' + U.esc(c.name) + '">' + (c.code === 'ALL' ? 'ทั้งหมด' : U.coLogo(c.code, 18) + c.code) + '</button>'; }).join('');
    U.$('#companySelect').innerHTML = cos.map(function (c) { return '<option value="' + c.code + '">' + (c.code === 'ALL' ? 'ทุกบริษัท' : c.code + ' · ' + U.esc(c.name)) + '</option>'; }).join('');
    syncCompany();
  }
  function syncCompany() {
    U.$$('#companySeg button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-co') === S.company); b.setAttribute('aria-selected', b.getAttribute('data-co') === S.company); });
    U.$('#companySelect').value = S.company;
    var sl = U.$('#companySelLogo');
    if (sl) sl.innerHTML = S.company === 'ALL' ? '' : U.coLogo(S.company, 26);
  }

  /* ---------- กระดิ่งแจ้งเตือน: รวมเรื่องจริงจากทุกส่วนงาน (งานแพ็ก · ปฏิทิน · ความงอก · สต๊อก) ---------- */
  var BN = { s: null, g: null, cal: null, at: 0, busy: false };
  var BN_TYPE = { TASK: 'งานที่ต้องทำ', CLEANING: 'ทำความสะอาดคลัง', HOLIDAY: 'วันหยุด', OTHER: 'กิจกรรม' };
  /** โหลดข้อมูลแจ้งเตือนจากระบบอื่น (อ่านอย่างเดียว · เว้นช่วงอย่างน้อย 60 วินาที เว้นแต่ force) */
  function bellLoad(force) {
    if (BN.busy || (!force && Date.now() - BN.at < 60000)) return;
    BN.busy = true; BN.at = Date.now();
    var D = App.dispatch, G = App.germ, today = U.ymd(), jobs = [];
    if (D && D.summary) {
      var c = D.summaryCached && D.summaryCached();
      if (c && !BN.s) BN.s = c.data;
      jobs.push(D.summary(false).then(function (s) { BN.s = s; }, function () {}));
    }
    if (G) {
      if (G.data()) BN.g = G.data();
      if (!G.fresh()) jobs.push(G.load(false).then(function (d) { BN.g = d; }, function () {}));
    }
    jobs.push(App.api.call('calendarList', { from: today, to: U.addDays(today, 1) }).then(function (d) { BN.cal = (d && d.events) || []; }, function () {}));
    updateBell();
    Promise.all(jobs).then(function () { BN.busy = false; updateBell(); });
  }

  App.bellRefresh = function () { bellLoad(true); };

  function updateBell() {
    var co = S.company, today = U.ymd(), tmr = U.addDays(today, 1), groups = [], total = 0, hot = 0;
    function row(href, icon, tone, title, sub, right) {
      return '<a class="dd-item bn-i ' + tone + '" href="' + href + '"><span class="bn-ic">' + I(icon) + '</span><div class="grow"><div class="t">' + title + '</div>' +
        (sub ? '<div class="muted small">' + sub + '</div>' : '') + '</div>' + (right || '') + '</a>';
    }
    function group(icon, name, n, rows, more) {
      if (!rows.length) return;
      total += n;
      groups.push('<div class="bn-g"><div class="bn-gh">' + I(icon) + '<span>' + name + '</span><b class="num">' + U.int(n) + '</b></div>' + rows.join('') + (more || '') + '</div>');
    }
    function moreLink(href, text) { return '<a class="bn-more" href="' + href + '">' + text + ' ›</a>'; }

    // 1) งานแพ็ก: เกินกำหนด / ต้องส่งวันนี้-พรุ่งนี้ · พบปัญหา · รอคนรับ
    var s = BN.s, D = App.dispatch;
    if (s) {
      var jobs = D && D.isMgr && D.isMgr() ? '#/dispatch-board' : '#/dispatch-tasks';
      var x = (co !== 'ALL' && s.byCompany && s.byCompany[co]) || (co === 'ALL' ? s.all : null) || {};
      var due = (s.due || []).filter(function (t) { return (co === 'ALL' || t.company === co) && (t.overdue || t.due <= tmr); })
        .sort(function (a, b) { return (b.overdue ? 1 : 0) - (a.overdue ? 1 : 0) || (a.due < b.due ? -1 : a.due > b.due ? 1 : 0); });
      var pr = [];
      if (x.problem) { pr.push(row(jobs, 'alert', 'red', 'งานแพ็กพบปัญหา ' + U.int(x.problem) + ' งาน', 'ต้องตรวจสอบและแก้ไข')); hot += x.problem; }
      due.slice(0, 5).forEach(function (t) {
        var late = t.overdue || t.due < today, now = late || t.due === today;
        if (now) hot++;
        pr.push(row(jobs, late ? 'clock' : 'truck', now ? 'red' : 'amber',
          (late ? 'งานแพ็กเกินกำหนดส่ง' : t.due === today ? 'งานแพ็กต้องส่งวันนี้' : 'งานแพ็กต้องส่งพรุ่งนี้') + (t.priority && t.priority !== 'ปกติ' ? ' · <span class="bn-pri">' + U.esc(t.priority) + '</span>' : ''),
          'กำหนดส่ง ' + U.dayLabel(t.due) + (t.status ? ' · ' + U.esc(t.status) : ''), U.coBadge(t.company)));
      });
      var pool = co === 'ALL' ? (s.pool || 0) : 0;
      if (pool) pr.push(row('#/dispatch-tasks', 'users', 'blue', 'งานรอคนรับ ' + U.int(pool) + ' งาน', 'ยังไม่มีผู้รับผิดชอบ'));
      group('clipboard', 'งานแพ็กสินค้า', (x.problem || 0) + due.length + pool, pr, due.length > 5 ? moreLink(jobs, 'ดูงานแพ็กทั้งหมด') : '');
    }

    // 2) ปฏิทิน: กิจกรรมวันนี้ / พรุ่งนี้ที่ยังไม่เสร็จ
    if (BN.cal && App.calendar) {
      var occ = [];
      BN.cal.forEach(function (ev) {
        if (co !== 'ALL' && ev.company && ev.company !== co) return;
        App.calendar.occurrences(ev, today, tmr).forEach(function (d) { if ((ev.done || []).indexOf(d) < 0) occ.push({ ev: ev, d: d }); });
      });
      occ.sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : 0; });
      group('calendar', 'ปฏิทิน', occ.length, occ.slice(0, 5).map(function (o) {
        var hol = o.ev.type === 'HOLIDAY';
        if (o.d === today && !hol) hot++;
        return row('#/dashboard', hol ? 'flag' : 'calendar', hol ? 'red' : o.d === today ? 'amber' : 'blue', U.esc(o.ev.title || BN_TYPE[o.ev.type] || 'กิจกรรม'),
          (o.d === today ? 'วันนี้' : 'พรุ่งนี้') + ' · ' + (BN_TYPE[o.ev.type] || 'กิจกรรม'), o.ev.company ? U.coBadge(o.ev.company) : '');
      }), occ.length > 5 ? moreLink('#/dashboard', 'ดูปฏิทิน') : '');
    }

    // 3) ความงอก: Lot เดือนล่าสุดที่ต่ำกว่าเกณฑ์
    var G = App.germ, rows = (BN.g && BN.g.rows) || [];
    if (G && rows.length) {
      var month = rows[0].sheet;
      var low = rows.filter(function (r) { return r.sheet === month && r.germ != null && r.germ < G.FAIR; }).sort(function (a, b) { return a.germ - b.germ; });
      group('sprout', 'ผลตรวจความงอก', low.length, low.slice(0, 4).map(function (r) {
        var nm = U.esc(r.crop || r.sp || ''), pct = 'ความงอก ' + (Math.round(r.germ * 10) / 10) + '%', when = r.dateText || (r.date ? U.dayLabel(r.date) : '');
        return row('#/germination', 'sprout', 'amber', (r.lot ? 'Lot ' + U.esc(r.lot) : nm || 'Lot ไม่ระบุ') + ' ' + pct,
          [r.lot ? nm : '', 'ต่ำกว่าเกณฑ์ ' + G.FAIR + '%', when ? 'ตรวจ ' + U.esc(when) : ''].filter(Boolean).join(' · '));
      }), low.length > 4 ? moreLink('#/germination', 'ดูผลตรวจทั้งหมด ' + U.int(low.length) + ' lot') : '');
    }

    // 4) สต๊อก: หมด / ใกล้หมด
    var list = S.products().filter(function (p) { return p.status === 'ACTIVE' && S.isAlert(p); })
      .sort(function (a, b) { return (S.st(a) === 'LOW' ? 0 : 1) - (S.st(b) === 'LOW' ? 0 : 1) || a.balance - b.balance; });
    var nLow = list.filter(function (p) { return S.st(p) === 'LOW'; }).length;
    group('box', 'สต๊อกสินค้า · หมด ' + U.int(list.length - nLow) + ' · ใกล้หมด ' + U.int(nLow), list.length, list.slice(0, 4).map(function (p) {
      return '<a class="dd-item" href="#/product/' + p.company + '/' + encodeURIComponent(p.code) + '">' + U.coBadge(p.company) + '<div class="grow"><div class="t">' + U.esc(p.name) + '</div><div class="muted small">คงเหลือ ' + U.num(p.balance) + ' ' + U.esc(p.unit) + '</div></div>' + U.pill(p.stockStatus) + '</a>';
    }), list.length > 4 ? moreLink('#/inventory?status=ALERT', 'ดูสต๊อกที่ต้องติดตามทั้งหมด ' + U.int(list.length) + ' รายการ') : '');

    var c = U.$('#bellCount');
    c.textContent = total > 99 ? '99+' : total;
    c.classList.toggle('hidden', !total);
    var waiting = BN.busy && !BN.s;
    U.$('#bellDrop').innerHTML = '<div class="bd-head"><b>การแจ้งเตือน' + (co !== 'ALL' ? ' · ' + U.esc(co) : '') + '</b><span class="muted small">' +
      (total ? U.int(total) + ' เรื่อง' + (hot ? ' · <span class="bn-hot">ด่วน ' + U.int(hot) + '</span>' : '') : 'ไม่มีเรื่องค้าง') + (waiting ? ' · กำลังโหลด…' : '') + '</span></div>' +
      (groups.length ? groups.join('') : '<div class="dd-empty">' + I('check') + '<div>' + (waiting ? 'กำลังโหลดการแจ้งเตือน…' : 'ทุกอย่างเรียบร้อย ไม่มีเรื่องที่ต้องแจ้งเตือน') + '</div></div>');
  }

  function updateRole() {
    var chip = U.$('#roleChip'), staff = S.isStaff();
    chip.className = 'role-chip' + (staff ? ' staff' : '');
    var left = staff ? Math.max(0, S.session.expiresAt - Date.now()) : 0;
    var mm = Math.floor(left / 60000), ss = Math.floor(left / 1000) % 60;
    chip.innerHTML = '<span class="av">' + I(staff ? 'unlock' : 'user') + '</span><span class="lbl">' + (staff ? (S.role() === 'ADMIN' ? 'Admin' : 'Staff') : 'Viewer') + '</span>' +
      (staff ? '<span class="timer num">' + mm + ':' + (ss < 10 ? '0' : '') + ss + '</span>' : '');
    chip.title = staff ? 'โหมดทำรายการ — คลิกเพื่อออก' : 'โหมดดูอย่างเดียว — คลิกเพื่อกรอก PIN';
    U.$$('[data-lock]').forEach(function (l) { l.classList.toggle('hidden', staff); });
    U.$('#sidebarFoot').innerHTML = (App.api.isLocal() ? '<div style="color:var(--warning-700);font-weight:600;margin-bottom:6px">● LOCAL TEST MODE</div>' : '') +
      'สิทธิ์: <b>' + (staff ? (S.role() === 'ADMIN' ? 'Admin' : 'Authorized Staff') : 'Viewer') + '</b><br>' +
      (S.snapshot ? 'ข้อมูล ณ ' + U.time(S.snapshot.generatedAt) + ' น.' : '');
  }

  App.logout = function () {
    var tok = S.token();
    S.clearSession();
    if (tok) App.api.call('logout', { token: tok }).catch(function () {});
    App.ui.toast('ออกจากโหมดทำรายการแล้ว', 'info');
  };

  function bindShell() {
    // คอมพิวเตอร์ (จอกว้าง): ปุ่มเมนูซ่อน/แสดง Sidebar (จำค่าไว้ในเครื่อง) · มือถือ: เปิดเมนูแบบลิ้นชัก
    var wide = function () { return window.matchMedia('(min-width: 901px)').matches; };
    var syncNavBtn = function () {
      var hidden = document.body.classList.contains('nav-hidden');
      U.$('#menuBtn').setAttribute('aria-label', wide() ? (hidden ? 'แสดงเมนูด้านข้าง' : 'ซ่อนเมนูด้านข้าง') : 'เปิดเมนู');
      U.$('#menuBtn').title = wide() ? (hidden ? 'แสดงเมนูด้านข้าง' : 'ซ่อนเมนูด้านข้าง') : '';
    };
    if (U.storage.get('navHidden') === true) document.body.classList.add('nav-hidden');
    syncNavBtn();
    U.$('#menuBtn').onclick = function () {
      if (wide()) {
        var h = document.body.classList.toggle('nav-hidden');
        U.storage.set('navHidden', h);
        syncNavBtn();
        window.dispatchEvent(new Event('resize'));   // ให้กราฟปรับขนาดตามพื้นที่ใหม่
      } else document.body.classList.toggle('nav-open');
    };
    U.$('#scrim').onclick = function () { document.body.classList.remove('nav-open'); };
    U.$('#companySeg').onclick = function (e) { var b = e.target.closest('button[data-co]'); if (b) S.setCompany(b.getAttribute('data-co')); };
    U.$('#companySelect').onchange = function () { S.setCompany(this.value); };
    U.$('#roleChip').onclick = function () {
      if (S.isStaff()) App.ui.confirm({ title: 'ออกจากโหมดทำรายการ?', body: '<div class="muted">กลับสู่โหมด Viewer — ต้องกรอก PIN ใหม่เมื่อต้องการทำรายการ</div>', okText: 'ออก' }).then(function (y) { if (y) App.logout(); });
      else App.ui.pin();
    };
    // ปลดล็อกเสียงตั้งแต่การแตะครั้งแรก (iOS ไม่ยอมเล่นเสียงก่อนผู้ใช้แตะหน้าจอ)
    var unlock = function () { U.unlockAudio(); document.removeEventListener('touchend', unlock, true); document.removeEventListener('click', unlock, true); };
    document.addEventListener('touchend', unlock, true); document.addEventListener('click', unlock, true);
    var bell = U.$('#bellBtn'), drop = U.$('#bellDrop');
    bell.onclick = function (e) { e.stopPropagation(); if (!drop.classList.toggle('hidden')) bellLoad(false); };
    setInterval(function () { if (document.visibilityState === 'visible') bellLoad(false); }, 90000);
    document.addEventListener('click', function (e) { if (!drop.contains(e.target)) drop.classList.add('hidden'); });
    drop.addEventListener('click', function (e) { if (e.target.closest('a')) drop.classList.add('hidden'); });

    var gs = U.$('#globalSearch'), wrap = U.$('#searchWrap');
    App.ui.productSearch(gs, U.$('#searchDrop'), {
      company: function () { return S.company; }, limit: 8,
      onPick: function (p) { gs.value = ''; wrap.classList.remove('mobile-open'); location.hash = '#/product/' + p.company + '/' + encodeURIComponent(p.code); },
      onEnter: function (v) { wrap.classList.remove('mobile-open'); location.hash = '#/inventory?q=' + encodeURIComponent(v); }
    });
    U.$('#mobileSearchBtn').onclick = function () { wrap.classList.add('mobile-open'); gs.focus(); };
    gs.addEventListener('blur', function () { setTimeout(function () { wrap.classList.remove('mobile-open'); }, 200); });
    document.addEventListener('keydown', function (e) {
      if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); gs.focus(); }
    });
    window.addEventListener('scroll', function () { U.$('#topbar').classList.toggle('scrolled', window.scrollY > 4); }, { passive: true });
    // มือถือ: ไม่ให้ซูมเข้า-ออกด้วยสองนิ้ว (iPhone Safari ไม่สนใจ user-scalable=no จึงต้องกันเอง) · แตะสองครั้งไม่ซูม (touch-action ใน CSS)
    ['gesturestart', 'gesturechange'].forEach(function (t) { document.addEventListener(t, function (e) { e.preventDefault(); }, { passive: false }); });
    document.addEventListener('touchmove', function (e) { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });
    window.addEventListener('hashchange', route);
    // ปุ่มสแกนกลางแถบล่าง: ถ้าหน้าปัจจุบันตั้งการสแกนของตัวเองไว้ (เช่น บันทึกการใช้สินค้า) ให้ใช้แบบนั้นแทนการไปหน้าสแกนตัดสต๊อก
    U.$('#tabbar').addEventListener('click', function (e) {
      var a = e.target.closest('a.scan');
      if (!a || !scanAction) return;
      e.preventDefault();
      try { scanAction.fn(); } catch (err) { console.error(err); App.ui.toast(err.message, 'err'); }
    });

    S.on('company', function () {
      syncCompany(); updateBell();
      if (current.nav && (current.nav.rerender || []).indexOf('company') >= 0) App.refreshView();
    });
    S.on('data', function () {
      buildCompany(); updateBell(); updateRole(); bellLoad(false);
      if (current.nav && (current.nav.rerender || []).indexOf('data') >= 0) App.refreshView();
    });
    S.on('session', updateRole);
    S.on('sessionExpired', function () { App.ui.toast('Session หมดอายุ — กรุณากรอก PIN ใหม่', 'warn', 5000); });

    // session countdown + auto-expire
    setInterval(function () {
      if (S.session && S.session.expiresAt <= Date.now()) S.clearSession(true);
      updateRole();
    }, 1000);
    // background refresh (keeps dashboard current while visible)
    setInterval(function () {
      if (document.visibilityState === 'visible' && S.snapshot && !S.loading && !/stock-|scanner/.test(current.id || '')) S.load(false).catch(function () {});
    }, (APP_CONFIG.AUTO_REFRESH_SECONDS || 120) * 1000);
    // mobile scanner layout: show search icon on narrow screens
    var mq = window.matchMedia('(max-width: 900px)');
    var onMq = function () { U.$('#mobileSearchBtn').classList.toggle('hidden', !mq.matches); };
    mq.addEventListener ? mq.addEventListener('change', onMq) : mq.addListener(onMq); onMq();
  }

  /* Splash (อยู่ใน index.html): แจ้งความคืบหน้า แล้วปิดเมื่อข้อมูล + หน้าแรก + ฟอนต์พร้อม */
  var SP = window.BSKOSplash || { step: function () {}, done: function () {} };
  function splashDone() {
    SP.step(92, 'กำลังจัดหน้าจอ…');
    var fonts = (document.fonts && document.fonts.ready) || Promise.resolve();
    Promise.race([fonts, new Promise(function (r) { setTimeout(r, 1500); })]).then(function () {
      requestAnimationFrame(function () { requestAnimationFrame(SP.done); });   // รอให้หน้าแรกวาดเสร็จก่อนเปิด
    });
  }

  function boot() {
    var warm = App.api.url() && S.restoreCache();
    SP.step(warm ? 40 : 22, 'กำลังเชื่อมต่อระบบ…');
    route();
    if (warm) S.emit('data', S.snapshot);   // หัวเว็บ/แจ้งเตือน แสดงจากข้อมูลในเครื่องทันที
    if (!App.api.url()) { splashDone(); return; }
    // มีข้อมูลในเครื่อง: หน้าแสดงแล้ว ข้อมูลใหม่มาถึงจะ re-render ผ่าน event 'data'
    setTimeout(function () { SP.step(55, 'กำลังโหลดสินค้าและสต๊อก…'); }, 500);
    S.load(false).then(function () { SP.step(85, 'โหลดข้อมูลครบแล้ว'); if (!warm) route(); splashDone(); })
      .catch(function () { if (!warm) route(); splashDone(); });
    if (S.session) App.api.call('checkSession', { token: S.session.token }).then(function (r) {
      if (!r.valid) S.clearSession();
      else if (S.session && JSON.stringify(r.permissions) !== JSON.stringify(S.session.permissions)) {
        var s = Object.assign({}, S.session, { permissions: r.permissions }); S.setSession(s);   // สิทธิ์ใหม่หลังอัปเดตระบบ
      }
    }).catch(function () {});
  }

  /* ---------------- อัปเดตเวอร์ชันอัตโนมัติ ----------------
     iPhone (เพิ่มลงหน้าจอโฮม) มักเปิดหน้าเดิมจากแคชไว้นาน → ตรวจ index.html ล่าสุดเมื่อเปิดแอป/กลับเข้าแอป
     ถ้ามีเวอร์ชันใหม่: หน้าที่ไม่มีการกรอกข้อมูลจะโหลดใหม่ทันที หน้าอื่นแสดงปุ่ม "อัปเดต" */
  var me = document.querySelector('script[src*="assets/js/app.js"]');
  var MY_V = ((me && me.getAttribute('src').match(/[?&]v=([\w.-]+)/)) || [])[1] || '';
  App.version = MY_V;
  var SAFE_PAGES = /^(dashboard|inventory|transactions|reports|germination|dispatch-board|dispatch-tasks|product)$/;
  var updChecking = false, updShown = false, lastUpd = 0;
  function applyUpdate(v) {
    var url = location.pathname + '?v=' + encodeURIComponent(v) + location.hash;   // URL ใหม่ → ไม่ใช้หน้าเดิมจากแคช
    location.replace(url);
  }
  function checkUpdate(auto) {
    if (!MY_V || updChecking || location.protocol === 'file:' || Date.now() - lastUpd < 60000) return;
    updChecking = true; lastUpd = Date.now();
    fetch('index.html?_=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (html) {
      var v = ((html.match(/assets\/js\/app\.js\?v=([\w.-]+)/)) || [])[1];
      if (!v || v === MY_V) return;
      var typing = /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '') || document.querySelector('.overlay, .dp-ov');
      if (auto && !typing && SAFE_PAGES.test(current.id || '')) return applyUpdate(v);
      if (updShown) return;
      updShown = true;
      var bar = U.h('<div class="upd-bar" role="status">' + I('refresh') + '<span>มีระบบเวอร์ชันใหม่ ' + U.esc(v) + '</span><button class="btn sm">อัปเดต</button></div>');
      bar.querySelector('button').onclick = function () { applyUpdate(v); };
      document.body.appendChild(bar);
    }).catch(function () {}).then(function () { updChecking = false; });
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') checkUpdate(true); });
  window.addEventListener('pageshow', function (e) { if (e.persisted) checkUpdate(true); });
  setInterval(function () { if (document.visibilityState === 'visible') checkUpdate(false); }, 10 * 60000);

  buildNav();
  bindShell();
  updateRole();
  boot();
  setTimeout(function () { checkUpdate(true); }, 1500);
  if (App.dispatch) App.dispatch.start();   // ระบบกระจายงาน: ตัวเลขบนเมนู + แจ้งเตือนงานใหม่
})(window.App);
