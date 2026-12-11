/* Germination test — ผลตรวจความงอกเมล็ดพันธุ์ (อ่านจาก Germ App ผ่าน Backend)
   รายการกระชับ: รูป · Crop · Lot No. · Germination · Date of testing → แตะเพื่อดูรายละเอียด */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon;
  var cache = null, cacheAt = 0;
  var f = { q: '', month: 'ALL', band: 'ALL', crop: 'ALL', sort: 'dateDesc', limit: 60 };
  var GOOD = 85, FAIR = 70;

  /* ชนิดพืช — จัดกลุ่มชื่อพันธุ์ (เช่น "Cucumber OM14-60/Green Pattra") ให้เป็นชนิดพืชหลัก (คำหลายคำต้องมาก่อน) */
  var SPECIES = [
    ['sweet corn', 'Sweet Corn', 'ข้าวโพดหวาน'], ['waxy corn', 'Waxy Corn', 'ข้าวโพดข้าวเหนียว'], ['baby corn', 'Baby Corn', 'ข้าวโพดฝักอ่อน'],
    ['hot pepper', 'Hot Pepper', 'พริก'], ['jalapeno', 'Jalapeño', 'พริกฮาลาเปโญ'], ['yard long bean', 'Yard Long Bean', 'ถั่วฝักยาว'],
    ['chinese kale', 'Chinese Kale', 'คะน้า'], ['watermelon', 'Watermelon', 'แตงโม'], ['melon', 'Melon', 'เมล่อน'],
    ['cucumber', 'Cucumber', 'แตง'], ['marigold', 'Marigold', 'ดาวเรือง'], ['shallot', 'Shallot', 'หอมแดง'],
    ['okra', 'Okra', 'กระเจี๊ยบเขียว'], ['tomato', 'Tomato', 'มะเขือเทศ'], ['pumpkin', 'Pumpkin', 'ฟักทอง'],
    ['radish', 'Radish', 'หัวไชเท้า'], ['cauliflower', 'Cauliflower', 'กะหล่ำดอก'], ['celery', 'Celery', 'ขึ้นฉ่าย'],
    ['coriander', 'Coriander', 'ผักชี'], ['kangkong', 'Kangkong', 'ผักบุ้ง'], ['lettuce', 'Lettuce', 'ผักกาดหอม'],
    ['celosia', 'Celosia', 'สร้อยไก่'], ['chili', 'Hot Pepper', 'พริก'], ['eggplant', 'Eggplant', 'มะเขือ'], ['bitter gourd', 'Bitter Gourd', 'มะระ']
  ];
  var TH = {}; SPECIES.forEach(function (s) { TH[s[1]] = s[2]; });
  function species(crop) {
    var c = String(crop || '').toLowerCase().replace(/^f1\s+/, '');
    for (var i = 0; i < SPECIES.length; i++) if (c.indexOf(SPECIES[i][0]) >= 0) return SPECIES[i][1];
    var w = (String(crop || '').replace(/^f1\s+/i, '').match(/^[A-Za-z]+/) || [''])[0];
    return w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : 'อื่น ๆ';
  }
  var SORTS = {
    dateDesc: ['วันที่ทดสอบ ล่าสุดก่อน', function (a, b) { return (b.date || '').localeCompare(a.date || ''); }],
    dateAsc: ['วันที่ทดสอบ เก่าสุดก่อน', function (a, b) { return (a.date || '9').localeCompare(b.date || '9'); }],
    germDesc: ['ความงอก มาก → น้อย', function (a, b) { return (b.germ == null ? -1 : b.germ) - (a.germ == null ? -1 : a.germ); }],
    germAsc: ['ความงอก น้อย → มาก', function (a, b) { return (a.germ == null ? 999 : a.germ) - (b.germ == null ? 999 : b.germ); }],
    crop: ['ชื่อพันธุ์ A → Z', function (a, b) { return a.crop.localeCompare(b.crop) || (b.date || '').localeCompare(a.date || ''); }]
  };

  function band(g) { return g == null ? 'na' : g >= GOOD ? 'good' : g >= FAIR ? 'fair' : 'low'; }
  function pct(g) { return g == null ? '–' : (Math.round(g * 10) / 10) + '%'; }
  function thumb(id, w) { return 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(id) + '&sz=w' + (w || 160); }
  function dateTxt(r) { return r.date ? U.date(r.date + 'T12:00:00+07:00') : (r.dateText || '–'); }

  function prep(d) { d.rows.forEach(function (r) { r.sp = species(r.crop); r.links = r.links || []; }); return d; }

  /** ข้อมูลที่เคยโหลด (ในหน่วยความจำ หรือในเครื่อง) → แสดงได้ทันทีโดยไม่ต้องรอเซิร์ฟเวอร์ */
  function warm() {
    if (cache) return true;
    var c = U.storage.get('germCache', null);
    if (!c || !c.data || !c.data.rows || c.url !== App.api.url()) return false;
    cache = prep(c.data); cacheAt = 0;
    return true;
  }

  function load(force) {
    return App.api.call('germinationList', force ? { force: true } : {}).then(function (d) {
      cache = prep(d); cacheAt = Date.now();
      if (!App.api.isLocal()) U.storage.set('germCache', { url: App.api.url(), data: d });
      return d;
    });
  }

  /** ใช้ร่วมกับหน้า Dashboard (ข้อมูลชุดเดียวกัน ไม่โหลดซ้ำ) */
  App.germ = {
    GOOD: GOOD, FAIR: FAIR, species: species, th: TH,
    data: function () { return warm() ? cache : null; },
    fresh: function () { return !!cache && Date.now() - cacheAt < 10 * 60000; },
    load: function (force) { return load(force); }
  };

  function months(rows) {
    var seen = {}, out = [];
    rows.forEach(function (r) { if (!seen[r.sheet]) { seen[r.sheet] = 1; out.push(r.sheet); } });   // rows เรียงวันที่ล่าสุดก่อน → เดือนล่าสุดก่อน
    return out;
  }

  App.pages.germination = {
    title: 'Germination test',
    render: function (view) {
      var alive = true;
      view.innerHTML =
        '<div class="page-head gt-head"><div><h1>Germination test</h1><div class="muted small" id="gtSub">กำลังโหลด…</div></div>' +
        '<div class="actions"><button class="btn sm" id="gtRefresh" title="โหลดข้อมูลล่าสุด">' + I('refresh') + '<span class="hide-s"> รีเฟรช</span></button></div></div>' +
        '<div class="card gt-card">' +
        '<div class="gt-tools">' +
        '<div class="gt-search">' + I('search') + '<input class="input" id="gtQ" type="search" placeholder="ค้นหา Crop หรือ Lot No." autocomplete="off" enterkeyhint="search"></div>' +
        '<select class="select input gt-sort" id="gtSort" aria-label="เรียงตาม">' + Object.keys(SORTS).map(function (k) { return '<option value="' + k + '"' + (f.sort === k ? ' selected' : '') + '>' + SORTS[k][0] + '</option>'; }).join('') + '</select>' +
        '<div class="gt-sels"><select class="select input" id="gtMonth" aria-label="เดือน"><option value="ALL">ทุกเดือน</option></select>' +
        '<select class="select input" id="gtCrop" aria-label="ชนิดพืช"><option value="ALL">ทุกชนิดพืช</option></select></div>' +
        '</div>' +
        '<div class="gt-chips" id="gtChips"></div>' +
        '<div class="gt-list" id="gtList">' + App.ui.loading(6) + '</div>' +
        '<div class="t-foot" id="gtFoot"></div></div>';

      var q = U.$('#gtQ', view), sel = U.$('#gtMonth', view);
      q.value = f.q;

      function filtered() {
        var s = f.q.trim().toLowerCase();
        return cache.rows.filter(function (r) {
          if (f.month !== 'ALL' && r.sheet !== f.month) return false;
          if (f.crop !== 'ALL' && r.sp !== f.crop) return false;
          if (f.band === 'GOOD' && !(r.germ >= GOOD)) return false;
          if (f.band === 'LOW' && !(r.germ != null && r.germ < GOOD)) return false;
          return !s || (r.crop + ' ' + r.lot + ' ' + r.note).toLowerCase().indexOf(s) >= 0;
        }).sort(SORTS[f.sort][1]);
      }

      /** ตัวเลือกชนิดพืช (แบบเดียวกับเลือกเดือน): ชื่อ · ชื่อไทย (จำนวน · ความงอกเฉลี่ย) ตามเดือนที่เลือก เรียงตามชื่อ */
      function drawCrops() {
        var inMonth = cache.rows.filter(function (r) { return f.month === 'ALL' || r.sheet === f.month; });
        var g = {};
        inMonth.forEach(function (r) {
          var x = g[r.sp] || (g[r.sp] = { n: 0 });
          x.n++;
        });
        var keys = Object.keys(g).sort(function (a, b) { return a.localeCompare(b); });
        if (f.crop !== 'ALL' && !g[f.crop]) f.crop = 'ALL';
        U.$('#gtCrop', view).innerHTML = '<option value="ALL">ทุกชนิดพืช</option>' + keys.map(function (k) {
          return '<option value="' + U.esc(k) + '"' + (f.crop === k ? ' selected' : '') + '>' + U.esc(k) + (TH[k] ? ' · ' + U.esc(TH[k]) : '') +
            ' (' + U.int(g[k].n) + ')</option>';
        }).join('');
      }

      function draw() {
        drawCrops();
        var base = cache.rows.filter(function (r) { return (f.month === 'ALL' || r.sheet === f.month) && (f.crop === 'ALL' || r.sp === f.crop); });
        var withG = base.filter(function (r) { return r.germ != null; });
        var avg = withG.length ? withG.reduce(function (a, r) { return a + r.germ; }, 0) / withG.length : null;
        var nGood = withG.filter(function (r) { return r.germ >= GOOD; }).length;
        U.$('#gtSub', view).innerHTML = (f.crop !== 'ALL' ? '<b>' + U.esc(f.crop) + '</b> · ' : '') + U.int(base.length) + ' รายการ · ความงอกเฉลี่ย <b>' + pct(avg) + '</b> · อัปเดต ' + U.time(cache.updatedAt) + ' น.';
        U.$('#gtChips', view).innerHTML =
          chip('ALL', 'ทั้งหมด', base.length) + chip('GOOD', '≥ ' + GOOD + '%', nGood, 'good') + chip('LOW', '< ' + GOOD + '%', withG.length - nGood, 'low');
        U.$$('[data-band]', view).forEach(function (b) { b.onclick = function () { f.band = b.getAttribute('data-band'); f.limit = 60; draw(); }; });

        var list = filtered(), box = U.$('#gtList', view);
        if (!list.length) {
          box.innerHTML = App.ui.empty('ไม่พบผลตรวจความงอก', f.q ? 'ลองค้นหาด้วยคำอื่น' : 'ไม่มีข้อมูลตามเงื่อนไขที่เลือก', 'search');
          U.$('#gtFoot', view).innerHTML = ''; return;
        }
        box.innerHTML = '<div class="gt-row gt-th" aria-hidden="true"><span>Picture</span><span>Crop</span><span>Lot No.</span><span class="r">Germination</span><span class="r">Date of testing</span></div>' +
          list.slice(0, f.limit).map(rowHtml).join('');
        U.$('#gtFoot', view).innerHTML = '<span>แสดง ' + U.int(Math.min(f.limit, list.length)) + ' จาก ' + U.int(list.length) + ' รายการ</span>' +
          (list.length > f.limit ? '<button class="btn sm" id="gtMore">แสดงเพิ่ม</button>' : '');
        var more = U.$('#gtMore', view); if (more) more.onclick = function () { f.limit += 120; draw(); };
        U.$$('img.gt-img', box).forEach(imgFallback);
        fitNames(box);
      }

      /**
       * มือถือ: ชื่อพันธุ์และ Lot สำคัญที่สุด — ห้ามซ่อน/ตัดด้วย "…"
       * ให้อยู่บรรทัดเดียวโดยลดขนาดตัวอักษรเท่าที่จำเป็น (ชื่อไม่เล็กกว่า 12.5px · Lot ไม่เล็กกว่า 11px)
       * ถ้ายังยาวเกิน → ขึ้นบรรทัดใหม่ แสดงครบทุกตัวอักษร
       */
      function fitNames(box) {
        var phone = window.matchMedia('(max-width: 640px)').matches;
        U.$$('.gt-row[data-id]', box).forEach(function (row) {
          [['.gt-crop b', 15, 12.5], ['.gt-lot-m', 12.5, 11]].forEach(function (c) {
            var el = U.$(c[0], row); if (!el) return;
            el.style.fontSize = ''; el.classList.remove('wrap');
            if (!phone || el.scrollWidth <= el.clientWidth + 1) return;
            var s = c[1];
            while (el.scrollWidth > el.clientWidth + 1 && s > c[2]) { s -= 0.5; el.style.fontSize = s + 'px'; }
            if (el.scrollWidth > el.clientWidth + 1) el.classList.add('wrap');
          });
        });
      }
      var fitT = 0;
      function refit() { clearTimeout(fitT); fitT = setTimeout(function () { var b = U.$('#gtList', view); if (b) fitNames(b); }, 120); }
      window.addEventListener('resize', refit);

      function chip(k, label, n, cls) {
        return '<button class="chip' + (cls ? ' ' + cls : '') + (f.band === k ? ' on' : '') + '" data-band="' + k + '">' + label + ' <b>' + U.int(n) + '</b></button>';
      }

      function rowHtml(r) {
        var b = band(r.germ);
        var pic = r.pics.length
          ? '<img class="gt-img" loading="lazy" decoding="async" alt="" src="' + thumb(r.pics[0], 120) + '">' + (r.pics.length > 1 ? '<i class="gt-n">' + r.pics.length + '</i>' : '')
          : I('sprout');
        return '<button class="gt-row" data-id="' + U.esc(r.id) + '">' +
          '<span class="gt-pic">' + pic + '</span>' +
          '<span class="gt-crop"><b title="' + U.esc(r.crop || '') + '">' + U.esc(r.crop || '–') + '</b><span class="gt-lot-m mono">' + U.esc(r.lot || '–') + '</span></span>' +
          '<span class="gt-lot mono">' + U.esc(r.lot || '–') + '</span>' +
          '<span class="gt-germ"><span class="gt-pct ' + b + '">' + pct(r.germ) + '</span><span class="gt-bar"><i class="' + b + '" style="width:' + Math.max(0, Math.min(100, r.germ || 0)) + '%"></i></span></span>' +
          '<span class="gt-date">' + U.esc(dateTxt(r)) + '</span></button>';
      }

      U.$('#gtList', view).addEventListener('click', function (e) {
        var row = e.target.closest('.gt-row[data-id]'); if (!row) return;
        var r = cache.rows.filter(function (x) { return x.id === row.getAttribute('data-id'); })[0];
        if (r) detail(r, filtered());
      });
      var t = null;
      q.oninput = function () { clearTimeout(t); t = setTimeout(function () { f.q = q.value; f.limit = 60; draw(); }, 150); };
      sel.onchange = function () { f.month = sel.value; f.limit = 60; draw(); };
      U.$('#gtCrop', view).onchange = function () { f.crop = this.value; f.limit = 60; draw(); };
      U.$('#gtSort', view).onchange =function () { f.sort = this.value; f.limit = 60; draw(); };

      function paint() {
        var ms = months(cache.rows);
        if (f.month !== 'ALL' && ms.indexOf(f.month) < 0) f.month = 'ALL';
        sel.innerHTML = '<option value="ALL">ทุกเดือน</option>' + ms.map(function (m) { return '<option' + (m === f.month ? ' selected' : '') + '>' + U.esc(m) + '</option>'; }).join('');
        draw();
      }
      /** แสดงข้อมูลที่มีอยู่ทันที แล้วดึงข้อมูลล่าสุดเบื้องหลัง (ข้อมูลอายุไม่เกิน 2 นาทีไม่ต้องดึงซ้ำ) */
      function fill(force) {
        var shown = !force && warm();
        if (shown) paint();
        else if (force) U.$('#gtList', view).innerHTML = App.ui.loading(6);
        if (shown && Date.now() - cacheAt < 120000) return Promise.resolve();
        var refreshBtn = U.$('#gtRefresh', view);
        if (shown) refreshBtn.classList.add('spin');
        return load(force).then(function () {
          if (alive) paint();
        }).catch(function (e) {
          if (!alive) return;
          if (shown) return App.ui.toast('อัปเดตผลความงอกไม่สำเร็จ — แสดงข้อมูลล่าสุดที่มี', 'warn');
          U.$('#gtSub', view).textContent = 'โหลดข้อมูลไม่สำเร็จ';
          U.$('#gtList', view).innerHTML = App.ui.errorBox(e, 'gtRetry');
          var rb = U.$('#gtRetry', view); if (rb) rb.onclick = function () { fill(true); };
        }).then(function () { refreshBtn.classList.remove('spin'); });
      }
      U.$('#gtRefresh', view).onclick = function () { var b = this; App.ui.btnBusy(b, true); fill(true).then(function () { App.ui.btnBusy(b, false); }); };
      fill(false);
      return function () { alive = false; clearTimeout(t); clearTimeout(fitT); window.removeEventListener('resize', refit); };
    }
  };

  function imgFallback(img) {
    img.onerror = function () { var s = img.parentNode; if (!s) return; s.classList.add('noimg'); img.remove(); s.insertAdjacentHTML('afterbegin', I('sprout')); };
    if (img.complete && !img.naturalWidth) img.onerror();
  }

  /** รายละเอียดผลความงอก — เลื่อนดูผลก่อนหน้า/ถัดไปได้ (ลูกศร · ปุ่ม ← → · ปัดซ้าย/ขวาที่รูป) ตามลำดับรายการที่กรอง/เรียงอยู่ */
  function detail(r, list) {
    list = list && list.length ? list : [r];
    var idx = Math.max(0, list.indexOf(r));
    var multi = list.length > 1;
    var href = function (id) { return 'https://drive.google.com/open?id=' + encodeURIComponent(id); };
    var cell = function (k, v, cls) { return '<div class="gt-kv' + (cls ? ' ' + cls : '') + '"><span>' + k + '</span><b>' + v + '</b></div>'; };
    var n = function (v) { return v == null ? '–' : U.num(v); };
    function sub(x) { return 'Lot <span class="mono gt-sub-lot">' + U.esc(x.lot || '–') + '</span> · ' + U.esc(dateTxt(x)) + (x.pics.length ? ' · ' + x.pics.length + ' รูป' : ''); }
    function body(x) {
      var b = band(x.germ), extra = x.links || [];
      // รูปที่ 1 = รูปผลความงอก (สำคัญที่สุด) แสดงใหญ่ · รูปอื่นเป็นแถวเล็กด้านล่าง
      var main = x.pics.length
        ? '<a class="gt-main" href="' + U.esc(href(x.pics[0])) + '" target="_blank" rel="noopener" title="เปิดรูปเต็ม">' +
            '<img class="gt-img" alt="รูปผลความงอก" src="' + thumb(x.pics[0], 1600) + '"><span class="gt-open">' + I('external') + ' เปิดรูปเต็ม</span></a>'
        : '<div class="gt-main gt-main-empty">' + I('sprout') + '<span>ไม่มีรูปภาพ</span></div>';
      var arrows = multi ? '<button type="button" class="gt-arrow prev" data-nav="-1" aria-label="ผลก่อนหน้า"' + (idx ? '' : ' disabled') + '>' + I('chevronLeft') + '</button>' +
        '<button type="button" class="gt-arrow next" data-nav="1" aria-label="ผลถัดไป"' + (idx < list.length - 1 ? '' : ' disabled') + '>' + I('chevronRight') + '</button>' : '';
      var photos = '<div class="gt-stage">' + main + arrows + '</div>' +
        (x.pics.length > 1 ? '<div class="gt-photos">' + x.pics.slice(1).map(function (id, i) {
          return '<a href="' + U.esc(href(id)) + '" target="_blank" rel="noopener" title="เปิดรูปเต็ม">' +
            '<img class="gt-img" loading="lazy" alt="รูปที่ ' + (i + 2) + '" src="' + thumb(id, 600) + '"></a>';
        }).join('') + '</div>' : '');
      var links = extra.length ? '<div class="gt-links">' + extra.map(function (u, i) { return '<a class="btn sm" href="' + U.esc(u) + '" target="_blank" rel="noopener">' + I('external') + ' ลิงก์รูป ' + (i + 1) + '</a>'; }).join('') + '</div>' : '';
      return '<div class="gt-detail"><div class="gt-media">' + photos + links + '</div>' +
        '<div class="gt-info">' +
        '<div class="gt-lotbig"><span>Lot No.</span><b class="mono">' + U.esc(x.lot || '–') + '</b></div>' +
        '<div class="gt-hero ' + b + '"><div><div class="muted small">Germination</div><div class="gt-big">' + pct(x.germ) + '</div></div>' +
        '<span class="gt-tag ' + b + '">' + (b === 'good' ? 'ผ่านเกณฑ์' : b === 'fair' ? 'ต่ำกว่าเกณฑ์' : b === 'low' ? 'ต่ำมาก' : 'ไม่มีผล') + '</span></div>' +
        '<div class="gt-grid">' +
        cell('Abnormal Seedling', n(x.abnormal)) + cell('Fresh Seed', n(x.fresh)) + cell('Hard Seed', n(x.hard)) + cell('Dead Seed', n(x.dead)) +
        cell('Date of testing', U.esc(dateTxt(x))) + cell('Number of days', x.days == null ? '–' : U.num(x.days) + ' วัน') +
        cell('ชนิดพืช', U.esc(x.sp || species(x.crop)) + (TH[x.sp] ? ' · ' + TH[x.sp] : '')) +
        (x.note ? cell('Note', U.esc(x.note), 'full') : '') +
        '</div>' +
        '<button type="button" class="btn primary block gt-cert" id="gtCert">' + I('file') + ' ออกใบรับรอง <span class="gt-cert-l">ไทย / English</span></button>' +
        '</div></div>';
    }
    var m = null, ro = null;
    /** โหลดรูปหลักของผลข้าง ๆ ไว้ล่วงหน้า กดถัดไปแล้วขึ้นทันที */
    function preload() {
      [idx - 1, idx + 1].forEach(function (k) { var x = list[k]; if (x && x.pics.length) { var im = new Image(); im.src = thumb(x.pics[0], 1600); } });
    }
    function bindBody() {
      U.$$('.modal-body img.gt-img', m.el).forEach(imgFallback);
      var cb = U.$('#gtCert', m.el);
      if (cb) cb.onclick = function () {
        var x = list[idx], sp = x.sp || species(x.crop);
        if (!App.germCert) return App.ui.toast('โหลดตัวออกใบรับรองไม่สำเร็จ กรุณารีเฟรชหน้า', 'err');
        // ลำดับการทดสอบในวันเดียวกัน (ตามลำดับแถวใน Germ App) → ใช้รันเลขที่ใบรับรอง
        var key = function (r) { return String(r.id || '').split('-').map(function (n) { return ('00000' + n).slice(-6); }).join('-'); };
        var same = ((cache && cache.rows) || list).filter(function (r) { return r.date && r.date === x.date; })
          .sort(function (a, b) { return key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0; });
        var seq = Math.max(1, same.indexOf(x) + 1);
        App.germCert.open(x, { species: sp, th: TH[sp] || '', seq: seq });
      };
      U.$$('.gt-stage [data-nav]', m.el).forEach(function (b) { b.onclick = function (e) { e.preventDefault(); e.stopPropagation(); go(+b.getAttribute('data-nav')); }; });
      var st = U.$('.gt-stage', m.el); if (!st || !multi) return;
      var sx = 0, sy = 0, swiped = false;
      st.addEventListener('touchstart', function (e) { var t = e.touches[0]; sx = t.clientX; sy = t.clientY; swiped = false; }, { passive: true });
      st.addEventListener('touchend', function (e) {
        var t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { swiped = true; go(dx < 0 ? 1 : -1); }
      });
      // ปัดแล้วไม่ให้เปิดลิงก์รูปเต็มโดยไม่ตั้งใจ
      st.addEventListener('click', function (e) { if (swiped) { e.preventDefault(); swiped = false; } }, true);
    }
    function show() {
      var x = list[idx];
      U.$('.modal-head h2', m.el).textContent = x.crop || 'Germination test';
      var s = U.$('.modal-head .muted.small', m.el); if (s) s.innerHTML = sub(x);
      var c = U.$('.gt-count', m.el); if (c) c.textContent = (idx + 1) + ' / ' + list.length;
      U.$$('.gt-hnav [data-nav], .gt-side', m.el.parentNode).forEach(function (b) { b.disabled = +b.getAttribute('data-nav') < 0 ? !idx : idx >= list.length - 1; });
      var bd = U.$('.modal-body', m.el);
      bd.innerHTML = body(x); bd.scrollTop = 0;
      bindBody(); preload(); place();
    }
    /** ลูกศรด้านข้าง: วางนอกขอบหน้าต่าง (บนพื้นหลัง) กึ่งกลางแนวตั้ง · จอแคบไม่มีที่ว่าง → ใช้ลูกศรบนรูปแทน */
    function placeSoon() { place(); requestAnimationFrame(function () { requestAnimationFrame(place); }); }
    function place() {
      if (!multi || !m || !m.el.parentNode) return;
      var ov = m.el.parentNode, md = m.el, L = md.offsetLeft, R = ov.clientWidth - L - md.offsetWidth;
      var out = Math.min(L, R) >= 68;
      ov.classList.toggle('gt-out', out);
      if (!out) return;
      var top = Math.round(md.offsetTop + md.offsetHeight / 2 - 26) + 'px';
      U.$$('.gt-side', ov).forEach(function (b) {
        var prev = +b.getAttribute('data-nav') < 0;
        b.style.top = top;
        b.style.left = Math.round(prev ? Math.max(8, L - 64) : L + md.offsetWidth + 12) + 'px';
      });
    }
    function go(d) {
      var k = idx + d;
      if (k < 0 || k >= list.length) return;
      idx = k; show();
    }
    function onKey(e) {
      if (e.altKey || e.ctrlKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '')) return;
      if (document.querySelector('.gc-modal')) return;   // หน้าต่างออกใบรับรองเปิดอยู่ด้านบน
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    }
    App.ui.modal({
      title: r.crop || 'Germination test',
      subtitle: sub(r),
      cls: 'gt-modal',
      body: body(r),
      onOpen: function (mm) {
        m = mm;
        if (multi) {
          var head = U.$('.modal-head', m.el), hn = document.createElement('div');
          hn.className = 'gt-hnav';
          hn.innerHTML = '<button type="button" class="icon-btn" data-nav="-1" aria-label="ผลก่อนหน้า (←)" title="ผลก่อนหน้า (←)"' + (idx ? '' : ' disabled') + '>' + I('chevronLeft') + '</button>' +
            '<span class="gt-count" aria-live="polite">' + (idx + 1) + ' / ' + list.length + '</span>' +
            '<button type="button" class="icon-btn" data-nav="1" aria-label="ผลถัดไป (→)" title="ผลถัดไป (→)"' + (idx < list.length - 1 ? '' : ' disabled') + '>' + I('chevronRight') + '</button>';
          head.insertBefore(hn, U.$('[data-close]', head));
          U.$$('[data-nav]', hn).forEach(function (b) { b.onclick = function () { go(+b.getAttribute('data-nav')); }; });
          var ov = m.el.parentNode;
          [-1, 1].forEach(function (d) {
            var b = document.createElement('button');
            b.type = 'button'; b.className = 'gt-side ' + (d < 0 ? 'prev' : 'next'); b.setAttribute('data-nav', d);
            b.setAttribute('aria-label', d < 0 ? 'ผลก่อนหน้า' : 'ผลถัดไป'); b.title = d < 0 ? 'ผลก่อนหน้า (←)' : 'ผลถัดไป (→)';
            b.disabled = d < 0 ? !idx : idx >= list.length - 1;
            b.innerHTML = I(d < 0 ? 'chevronLeft' : 'chevronRight');
            b.onclick = function (e) { e.stopPropagation(); go(d); };
            ov.appendChild(b);
          });
          document.addEventListener('keydown', onKey);
          window.addEventListener('resize', placeSoon);
          place();
          if (window.ResizeObserver) { ro = new ResizeObserver(placeSoon); ro.observe(m.el); }
        }
        bindBody(); preload();
      },
      onClose: function () { document.removeEventListener('keydown', onKey); window.removeEventListener('resize', placeSoon); if (ro) ro.disconnect(); }
    });
  }
})(window.App);
