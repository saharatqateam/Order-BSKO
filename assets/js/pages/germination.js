/* Germination test — ผลตรวจความงอกเมล็ดพันธุ์ (อ่านจาก Germ App ผ่าน Backend)
   รายการกระชับ: รูป · Crop · Lot No. · Germination · Date of testing → แตะเพื่อดูรายละเอียด */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon;
  var cache = null, cacheAt = 0;
  var f = { q: '', month: 'ALL', band: 'ALL', limit: 60 };
  var GOOD = 85, FAIR = 70;

  function band(g) { return g == null ? 'na' : g >= GOOD ? 'good' : g >= FAIR ? 'fair' : 'low'; }
  function pct(g) { return g == null ? '–' : (Math.round(g * 10) / 10) + '%'; }
  function thumb(id, w) { return 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(id) + '&sz=w' + (w || 160); }
  function dateTxt(r) { return r.date ? U.date(r.date + 'T12:00:00+07:00') : (r.dateText || '–'); }

  function load(force) {
    if (cache && !force && Date.now() - cacheAt < 120000) return Promise.resolve(cache);
    return App.api.call('germinationList', force ? { force: true } : {}).then(function (d) { cache = d; cacheAt = Date.now(); return d; });
  }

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
        '<select class="select input" id="gtMonth"><option value="ALL">ทุกเดือน</option></select>' +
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
          if (f.band === 'GOOD' && !(r.germ >= GOOD)) return false;
          if (f.band === 'LOW' && !(r.germ != null && r.germ < GOOD)) return false;
          return !s || (r.crop + ' ' + r.lot + ' ' + r.note).toLowerCase().indexOf(s) >= 0;
        });
      }

      function draw() {
        var base = cache.rows.filter(function (r) { return f.month === 'ALL' || r.sheet === f.month; });
        var withG = base.filter(function (r) { return r.germ != null; });
        var avg = withG.length ? withG.reduce(function (a, r) { return a + r.germ; }, 0) / withG.length : null;
        var nGood = withG.filter(function (r) { return r.germ >= GOOD; }).length;
        U.$('#gtSub', view).innerHTML = U.int(base.length) + ' รายการ · ความงอกเฉลี่ย <b>' + pct(avg) + '</b> · อัปเดต ' + U.time(cache.updatedAt) + ' น.';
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
      }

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
          '<span class="gt-crop"><b>' + U.esc(r.crop || '–') + '</b><span class="gt-lot-m mono">' + U.esc(r.lot || '–') + '</span></span>' +
          '<span class="gt-lot mono">' + U.esc(r.lot || '–') + '</span>' +
          '<span class="gt-germ"><span class="gt-pct ' + b + '">' + pct(r.germ) + '</span><span class="gt-bar"><i class="' + b + '" style="width:' + Math.max(0, Math.min(100, r.germ || 0)) + '%"></i></span></span>' +
          '<span class="gt-date">' + U.esc(dateTxt(r)) + '</span></button>';
      }

      U.$('#gtList', view).addEventListener('click', function (e) {
        var row = e.target.closest('.gt-row[data-id]'); if (!row) return;
        var r = cache.rows.filter(function (x) { return x.id === row.getAttribute('data-id'); })[0];
        if (r) detail(r);
      });
      var t = null;
      q.oninput = function () { clearTimeout(t); t = setTimeout(function () { f.q = q.value; f.limit = 60; draw(); }, 150); };
      sel.onchange = function () { f.month = sel.value; f.limit = 60; draw(); };

      function fill(force) {
        if (force) U.$('#gtList', view).innerHTML = App.ui.loading(6);
        return load(force).then(function () {
          if (!alive) return;
          var ms = months(cache.rows);
          if (f.month !== 'ALL' && ms.indexOf(f.month) < 0) f.month = 'ALL';
          sel.innerHTML = '<option value="ALL">ทุกเดือน</option>' + ms.map(function (m) { return '<option' + (m === f.month ? ' selected' : '') + '>' + U.esc(m) + '</option>'; }).join('');
          draw();
        }).catch(function (e) {
          if (!alive) return;
          U.$('#gtSub', view).textContent = 'โหลดข้อมูลไม่สำเร็จ';
          U.$('#gtList', view).innerHTML = App.ui.errorBox(e, 'gtRetry');
          var rb = U.$('#gtRetry', view); if (rb) rb.onclick = function () { fill(true); };
        });
      }
      U.$('#gtRefresh', view).onclick = function () { var b = this; App.ui.btnBusy(b, true); fill(true).then(function () { App.ui.btnBusy(b, false); }); };
      fill(false);
      return function () { alive = false; clearTimeout(t); };
    }
  };

  function imgFallback(img) {
    img.onerror = function () { var s = img.parentNode; if (!s) return; s.classList.add('noimg'); img.remove(); s.insertAdjacentHTML('afterbegin', I('sprout')); };
    if (img.complete && !img.naturalWidth) img.onerror();
  }

  function detail(r) {
    var b = band(r.germ);
    var cell = function (k, v, cls) { return '<div class="gt-kv' + (cls ? ' ' + cls : '') + '"><span>' + k + '</span><b>' + v + '</b></div>'; };
    var n = function (v) { return v == null ? '–' : U.num(v); };
    var photos = r.pics.length
      ? '<div class="gt-photos">' + r.pics.map(function (id, i) {
          return '<a href="' + U.esc(r.links[i] || ('https://drive.google.com/open?id=' + id)) + '" target="_blank" rel="noopener" title="เปิดรูปเต็ม">' +
            '<img class="gt-img" loading="lazy" alt="รูปที่ ' + (i + 1) + '" src="' + thumb(id, 800) + '"></a>';
        }).join('') + '</div>'
      : '<div class="muted small gt-nopic">' + I('sprout') + ' ไม่มีรูปภาพ</div>';
    App.ui.modal({
      title: r.crop || 'Germination test',
      subtitle: '<span class="mono">' + U.esc(r.lot || '–') + '</span> · ' + U.esc(dateTxt(r)),
      body:
        '<div class="gt-hero ' + b + '"><div><div class="muted small">Germination</div><div class="gt-big">' + pct(r.germ) + '</div></div>' +
        '<span class="gt-tag ' + b + '">' + (b === 'good' ? 'ผ่านเกณฑ์' : b === 'fair' ? 'ต่ำกว่าเกณฑ์' : b === 'low' ? 'ต่ำมาก' : 'ไม่มีผล') + '</span></div>' +
        '<div class="gt-grid">' +
        cell('Abnormal Seedling', n(r.abnormal)) + cell('Fresh Seed', n(r.fresh)) + cell('Hard Seed', n(r.hard)) + cell('Dead Seed', n(r.dead)) +
        cell('Date of testing', U.esc(dateTxt(r))) + cell('Number of days', r.days == null ? '–' : U.num(r.days) + ' วัน') +
        cell('Lot No.', '<span class="mono">' + U.esc(r.lot || '–') + '</span>') + cell('เดือน (ชีต)', U.esc(r.sheet)) +
        (r.note ? cell('Note', U.esc(r.note), 'full') : '') +
        '</div>' +
        '<div class="gt-sec">Picture' + (r.pics.length ? ' · ' + r.pics.length + ' รูป · แตะเพื่อเปิดเต็ม' : '') + '</div>' + photos,
      onOpen: function (m) { U.$$('img.gt-img', m.el).forEach(imgFallback); }
    });
  }
})(window.App);
