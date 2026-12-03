/* Executive Inventory Dashboard — ข้อมูลจริงที่เทียบกันได้ (ไม่รวมปริมาณต่างหน่วยกัน) */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon, S = App.store;
  App.pages = App.pages || {};

  var charts = [];
  function destroyCharts() { charts.forEach(function (c) { try { c.destroy(); } catch (e) {} }); charts = []; }

  function stat(label, value, foot, icon, tone, href) {
    return '<' + (href ? 'a href="' + href + '"' : 'div') + ' class="card stat">' +
      '<div class="stat-top"><span>' + label + '</span><span class="stat-ic ' + (tone || '') + '">' + I(icon) + '</span></div>' +
      '<div class="stat-val">' + value + '</div><div class="stat-foot">' + foot + '</div></' + (href ? 'a' : 'div') + '>';
  }
  function card(id, title, sub, extra) {
    return '<div class="card db-chart"><div class="card-head"><div><h3 class="card-title">' + title + '</h3><div class="card-sub">' + sub + '</div></div>' + (extra || '') + '</div>' +
      '<div class="chart-box db"><canvas id="' + id + '"></canvas></div></div>';
  }
  function sum(a) { return a.reduce(function (s, x) { return s + x; }, 0); }

  App.pages.dashboard = {
    title: 'Dashboard',
    render: function (view) {
      var snap = S.snapshot, co = S.company;
      var products = S.products().filter(function (p) { return p.status === 'ACTIVE'; });
      var all = (snap.products || []).filter(function (p) { return p.status === 'ACTIVE'; });
      var d = snap.dashboard, series = d.series[co] || d.series.ALL, last = d.days.length - 1;
      var low = products.filter(function (p) { return p.stockStatus === 'LOW'; });
      var out = products.filter(function (p) { return p.stockStatus === 'OUT'; });
      var ex = (d.lotExpiry && (d.lotExpiry[co] || d.lotExpiry.ALL)) || { expired: 0, d30: 0, d90: 0, later: 0, none: 0 };
      var expiring = (d.expiring && (d.expiring[co] || d.expiring.ALL)) || [];
      var coLabel = co === 'ALL' ? 'ทั้ง 4 บริษัท' : co + ' · ' + S.companyInfo(co).name;
      var companies = S.companies().filter(function (c) { return c.status === 'ACTIVE'; });
      var txn30 = sum(series.inCount) + sum(series.outCount);

      view.innerHTML =
        '<div class="page-head db-head"><div><h1>ภาพรวมคลังสินค้า</h1><div class="sub">' + U.esc(coLabel) + ' · อัปเดต ' + U.time(snap.generatedAt) + ' น.</div></div>' +
        '<div class="actions"><button class="btn sm" id="dbRefresh">' + I('refresh') + '<span class="hide-s"> รีเฟรช</span></button>' +
        '<a class="btn sm primary" href="#/scanner">' + I('scan') + ' สแกน</a></div></div>' +

        '<div class="grid g-6 db-kpi">' +
        stat('สินค้าที่ใช้งาน', U.int(products.length), 'รายการ', 'box', '', '#/inventory') +
        stat('รับเข้าวันนี้', U.int(series.inCount[last]), 'รายการ · 30 วัน ' + U.int(sum(series.inCount)), 'in', 'green', '#/transactions?type=IN&range=today') +
        stat('ตัดออกวันนี้', U.int(series.outCount[last]), 'รายการ · 30 วัน ' + U.int(sum(series.outCount)), 'out', 'red', '#/transactions?type=OUT&range=today') +
        stat('ใกล้หมด', U.int(low.length), '≤ Minimum Stock', 'alert', 'amber', '#/inventory?status=LOW') +
        stat('หมดสต๊อก', U.int(out.length), 'ยอด ≤ 0', 'x', 'red', '#/inventory?status=OUT') +
        stat('Lot ใกล้หมดอายุ', U.int(ex.expired + ex.d30 + ex.d90), (ex.expired ? '<span style="color:var(--danger);font-weight:600">หมดอายุแล้ว ' + ex.expired + '</span> · ' : '') + 'ภายใน 90 วัน', 'calendar', ex.expired ? 'red' : 'amber', '#/reports') +
        '</div>' +

        '<div class="db-cos">' + companies.map(function (c) {
          var ps = all.filter(function (p) { return p.company === c.code; });
          var se = d.series[c.code] || { inCount: [0], outCount: [0] };
          var lo = ps.filter(function (p) { return p.stockStatus === 'LOW'; }).length;
          var ou = ps.filter(function (p) { return p.stockStatus === 'OUT'; }).length;
          return '<div class="card co-card db-co' + (co === c.code ? ' on' : '') + '" data-co="' + c.code + '" role="button" tabindex="0" title="' + U.esc(c.name) + '">' +
            U.coLogo(c.code, 30) + '<div class="db-co-b"><div class="db-co-n"><b style="color:' + U.coColor(c.code) + '">' + c.code + '</b> ' + U.int(ps.length) + ' รายการ</div>' +
            '<div class="db-co-m"><span style="color:var(--success)">+' + U.int(se.inCount[last]) + '</span> <span style="color:var(--danger)">−' + U.int(se.outCount[last]) + '</span> วันนี้' +
            (lo ? ' · <span class="pill low">' + lo + '</span>' : '') + (ou ? ' <span class="pill out">' + ou + '</span>' : '') + '</div></div></div>';
        }).join('') + '</div>' +

        '<div class="grid g-2 db-charts">' +
        card('chIO', 'ธุรกรรมรับเข้า / ตัดออก — 14 วัน', 'จำนวนรายการต่อวัน · 30 วันรวม ' + U.int(txn30) + ' รายการ') +
        card('chStatus', 'สถานะสต๊อกแยกบริษัท', 'จำนวนรายการสินค้า ปกติ / ใกล้หมด / หมด') +
        '<div class="card db-chart"><div class="card-head"><div><h3 class="card-title">สินค้าที่เบิกออกบ่อยสุด — 30 วัน</h3><div class="card-sub">จำนวนครั้งที่ตัดออก และปริมาณรวม · ' + U.esc(coLabel) + '</div></div></div>' +
          (function () {
            var top = (d.topOut && (d.topOut[co] || d.topOut.ALL)) || [];
            if (!top.length) return '<div class="db-empty muted small">ยังไม่มีการตัดออกใน 30 วันล่าสุด</div>';
            var mx = top[0].count || 1;
            return '<div class="hbars">' + top.map(function (x) {
              return '<a class="hbar" href="#/product/' + x.company + '/' + encodeURIComponent(x.code) + '"><div class="hb-t"><span class="hb-n">' + U.esc(x.name) + '</span>' +
                '<span class="hb-v"><b>' + U.int(x.count) + '</b> ครั้ง · ' + U.num(x.qty) + ' ' + U.esc(x.unit) + '</span></div>' +
                '<div class="hb-track"><span style="width:' + Math.max(3, x.count / mx * 100).toFixed(1) + '%;background:' + U.coColor(x.company) + '"></span></div></a>';
            }).join('') + '</div>';
          })() + '</div>' +
        card('chExp', 'อายุ Lot คงเหลือ', 'จำนวน Lot ที่ยังมียอด แยกตามวันหมดอายุ / ตรวจซ้ำ') +
        '</div>' +

        '<div class="grid g-main db-lists">' +
        '<div class="card"><div class="card-head"><div><h3 class="card-title">สินค้าใกล้หมด / หมดสต๊อก</h3><div class="card-sub">' + (low.length + out.length) + ' รายการต้องติดตาม</div></div>' +
        '<a class="btn sm" href="#/inventory?status=ALERT">ทั้งหมด ' + I('chevronRight') + '</a></div><div class="db-list">' +
        (low.length + out.length ? low.concat(out).sort(function (a, b) { return a.balance - b.balance; }).slice(0, 8).map(function (p) {
          return '<a class="list-row click" href="#/product/' + p.company + '/' + encodeURIComponent(p.code) + '">' + U.coLogo(p.company, 22) +
            '<div class="grow"><div class="t1">' + U.esc(p.name) + '</div><div class="t2"><span class="mono">' + U.esc(p.code) + '</span> · ' + p.company + '</div></div>' +
            '<div class="db-qty"><div class="num nowrap">' + U.qtyUnit(p.balance, p.unit) + '</div>' + U.pill(p.stockStatus) + '</div></a>';
        }).join('') : App.ui.empty('ไม่มีสินค้าที่ต้องแจ้งเตือน', 'สต๊อกทุกรายการอยู่ในระดับปกติ', 'check')) + '</div></div>' +

        '<div class="db-side">' +
        '<div class="card"><div class="card-head"><div><h3 class="card-title">Lot ใกล้หมดอายุ</h3><div class="card-sub">ภายใน 90 วัน · เรียงตามวันหมดอายุ</div></div></div><div class="db-list">' +
        (expiring.length ? expiring.map(function (x) {
          var expd = x.expiry < U.ymd();
          return '<a class="list-row click" href="#/product/' + x.company + '/' + encodeURIComponent(x.code) + '"><span class="lot-tag">' + U.esc(x.lot) + '</span>' +
            '<div class="grow"><div class="t1">' + U.esc(x.name) + '</div><div class="t2">' + x.company + ' · คงเหลือ ' + U.num(x.balance) + ' ' + U.esc(x.unit) + '</div></div>' +
            '<span class="lq' + (expd ? ' bad' : '') + '">' + (expd ? 'หมดอายุ ' : '') + U.date(x.expiry) + '</span></a>';
        }).join('') : '<div class="db-empty muted small">ไม่มี Lot ที่จะหมดอายุภายใน 90 วัน' + (ex.none ? ' · ' + ex.none + ' Lot ยังไม่ระบุวันหมดอายุ' : '') + '</div>') + '</div></div>' +

        '<div class="card"><div class="card-head"><div><h3 class="card-title">ธุรกรรมล่าสุด</h3></div>' +
        '<a class="btn sm" href="#/transactions">ทั้งหมด ' + I('chevronRight') + '</a></div><div class="db-list">' +
        (function () {
          var rec = (snap.recent || []).filter(function (t) { return co === 'ALL' || t.company === co; }).slice(0, 6);
          if (!rec.length) return '<div class="db-empty muted small">ยังไม่มีธุรกรรม</div>';
          return rec.map(function (t) {
            return '<a class="list-row click" href="#/product/' + t.company + '/' + encodeURIComponent(t.code) + '"><span class="type ' + t.type + '">' + t.type + '</span>' +
              '<div class="grow"><div class="t1">' + U.esc(t.name) + '</div><div class="t2">' + U.esc(t.company) + (t.lot ? ' · Lot ' + U.esc(t.lot) : '') + ' · ' + U.dateTime(t.ts) + '</div></div>' +
              '<div class="num db-qty" style="font-weight:700;color:' + (t.type === 'IN' ? 'var(--success)' : 'var(--danger)') + '">' + U.qtyUnit(t.qty, t.unit, t.type === 'IN' ? '+' : '−') + '</div></a>';
          }).join('');
        })() + '</div></div></div></div>';

      U.$('#dbRefresh', view).onclick = function () {
        var b = this; App.ui.btnBusy(b, true);
        S.load(true).then(function () { App.ui.toast('อัปเดตข้อมูลล่าสุดแล้ว', 'ok'); }).catch(function (e) { App.ui.toast(e.message, 'err'); App.ui.btnBusy(b, false); });
      };
      U.$$('.co-card', view).forEach(function (el) {
        var go = function () { var c = el.getAttribute('data-co'); S.setCompany(S.company === c ? 'ALL' : c); };
        el.onclick = go; el.onkeydown = function (e) { if (e.key === 'Enter') go(); };
      });

      drawCharts({ d: d, series: series, all: all, companies: companies, co: co, ex: ex });
      return destroyCharts;
    }
  };

  var waitT = null;
  function drawCharts(o) {
    destroyCharts();
    clearInterval(waitT);   // วาดได้แค่ชุดล่าสุด (หน้าอาจ render ซ้ำ: ข้อมูลในเครื่อง → ข้อมูลใหม่)
    if (!window.Chart) {
      var tries = 0;
      waitT = setInterval(function () {
        if (window.Chart || ++tries > 40) { clearInterval(waitT); if (window.Chart && document.getElementById('chIO')) drawCharts(o); }
      }, 150);
      return;
    }
    if (!document.getElementById('chIO') || !document.getElementById('chStatus')) return;
    var mobile = window.matchMedia('(max-width: 640px)').matches;
    Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    Chart.defaults.font.size = mobile ? 11 : 12;
    Chart.defaults.color = '#64748B';
    Chart.defaults.plugins.legend.labels.usePointStyle = true;
    Chart.defaults.plugins.legend.labels.boxWidth = 7;
    Chart.defaults.plugins.legend.labels.padding = 10;
    var grid = { color: 'rgba(15,27,51,.06)', drawTicks: false };
    var tipBase = { backgroundColor: '#111A2E', padding: 9, cornerRadius: 8, titleFont: { weight: '600' } };
    var intTick = { precision: 0, callback: function (v) { return Number.isInteger(v) ? U.int(v) : ''; } };
    var d = o.d, s = o.series;

    // 1) ธุรกรรมต่อวัน 14 วัน (นับรายการ — เทียบกันได้ทุกหน่วย)
    var n = 14, days = d.days.slice(-n);
    charts.push(new Chart(document.getElementById('chIO'), {
      type: 'bar',
      data: { labels: days.map(U.dayLabel), datasets: [
        { label: 'รับเข้า', data: s.inCount.slice(-n), backgroundColor: '#16A34A', borderRadius: 4, maxBarThickness: 14 },
        { label: 'ตัดออก', data: s.outCount.slice(-n), backgroundColor: '#DC2626', borderRadius: 4, maxBarThickness: 14 }] },
      options: { maintainAspectRatio: false, plugins: { tooltip: tipBase, legend: { position: 'top', align: 'end' } },
        scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: mobile ? 7 : 14 } }, y: { grid: grid, border: { display: false }, beginAtZero: true, ticks: intTick } } }
    }));

    // 2) สถานะสต๊อกแยกบริษัท (stacked)
    var cos = o.companies.map(function (c) { return c.code; });
    var cnt = function (st) { return cos.map(function (c) { return o.all.filter(function (p) { return p.company === c && p.stockStatus === st; }).length; }); };
    charts.push(new Chart(document.getElementById('chStatus'), {
      type: 'bar',
      data: { labels: cos, datasets: [
        { label: 'ปกติ', data: cnt('IN'), backgroundColor: '#22C55E', borderRadius: 3, maxBarThickness: 18 },
        { label: 'ใกล้หมด', data: cnt('LOW'), backgroundColor: '#F59E0B', borderRadius: 3, maxBarThickness: 18 },
        { label: 'หมด', data: cnt('OUT'), backgroundColor: '#EF4444', borderRadius: 3, maxBarThickness: 18 }] },
      options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { tooltip: Object.assign({ mode: 'index' }, tipBase), legend: { position: 'top', align: 'end' } },
        scales: { x: { stacked: true, grid: grid, border: { display: false }, ticks: intTick }, y: { stacked: true, grid: { display: false },
          ticks: { color: function (c) { return o.co !== 'ALL' && cos[c.index] === o.co ? '#172B4D' : '#64748B'; }, font: { weight: '600' } } } } }
    }));

    // 4) อายุ Lot คงเหลือ
    var ex = o.ex, labels = ['หมดอายุแล้ว', '≤ 30 วัน', '31–90 วัน', '> 90 วัน', 'ไม่ระบุ'];
    var vals = [ex.expired, ex.d30, ex.d90, ex.later, ex.none];
    var boxExp = document.getElementById('chExp');
    if (!boxExp) return;
    if (!sum(vals)) boxExp.parentNode.innerHTML = '<div class="db-empty muted small">ยังไม่มี Lot ที่มียอดคงเหลือ — รับสินค้าเข้าพร้อมระบุ Lot และวันหมดอายุเพื่อติดตามที่นี่</div>';
    else charts.push(new Chart(boxExp, {
      type: 'bar',
      data: { labels: labels, datasets: [{ label: 'Lot', data: vals, backgroundColor: ['#DC2626', '#F97316', '#F59E0B', '#16A34A', '#94A3B8'], borderRadius: 4, maxBarThickness: 30 }] },
      options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: Object.assign({}, tipBase, { callbacks: { label: function (c) { return ' ' + U.int(c.parsed.y) + ' Lot'; } } }) },
        scales: { x: { grid: { display: false }, ticks: { maxRotation: 0 } }, y: { grid: grid, border: { display: false }, beginAtZero: true, ticks: intTick } } }
    }));
  }
})(window.App);
