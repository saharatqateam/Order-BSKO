/* Executive Inventory Dashboard */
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

  App.pages.dashboard = {
    title: 'Dashboard',
    render: function (view) {
      var snap = S.snapshot, co = S.company;
      var products = S.products().filter(function (p) { return p.status === 'ACTIVE'; });
      var all = (snap.products || []).filter(function (p) { return p.status === 'ACTIVE'; });
      var d = snap.dashboard, series = d.series[co] || d.series.ALL, last = d.days.length - 1;
      var low = products.filter(function (p) { return p.stockStatus === 'LOW'; });
      var out = products.filter(function (p) { return p.stockStatus === 'OUT'; });
      var totalStock = products.reduce(function (s, p) { return s + Math.max(0, p.balance); }, 0);
      var coLabel = co === 'ALL' ? 'ทั้ง 4 บริษัท' : co + ' · ' + S.companyInfo(co).name;

      var companies = S.companies().filter(function (c) { return c.status === 'ACTIVE'; });
      var grand = all.reduce(function (s, p) { return s + Math.max(0, p.balance); }, 0) || 1;

      view.innerHTML =
        '<div class="page-head"><div><h1>ภาพรวมคลังสินค้า</h1><div class="sub">' + U.esc(coLabel) + ' · อัปเดต ' + U.time(snap.generatedAt) + ' น.</div></div>' +
        '<div class="actions"><button class="btn" id="dbRefresh">' + I('refresh') + ' รีเฟรช</button>' +
        '<a class="btn primary" href="#/scanner">' + I('scan') + ' สแกน Barcode</a></div></div>' +

        '<div class="grid g-6">' +
        stat('Total Products', U.int(products.length), 'รายการสินค้าที่ใช้งาน', 'box', '', '#/inventory') +
        stat('Total Stock Quantity', U.compact(totalStock), 'คงเหลือรวม (ทุกหน่วยนับ)', 'layers') +
        stat('Stock In Today', U.compact(series.inQty[last]), U.int(series.inCount[last]) + ' รายการวันนี้', 'in', 'green', '#/transactions?type=IN&range=today') +
        stat('Stock Out Today', U.compact(series.outQty[last]), U.int(series.outCount[last]) + ' รายการวันนี้', 'out', 'red', '#/transactions?type=OUT&range=today') +
        stat('Low Stock Items', U.int(low.length), 'ต่ำกว่าหรือเท่ากับ Min Stock', 'alert', 'amber', '#/inventory?status=LOW') +
        stat('Out of Stock', U.int(out.length), 'ยอดคงเหลือ 0 หรือต่ำกว่า', 'x', 'red', '#/inventory?status=OUT') +
        '</div>' +

        '<div class="section-title">Company Overview</div>' +
        '<div class="grid g-4">' + companies.map(function (c) {
          var ps = all.filter(function (p) { return p.company === c.code; });
          var stock = ps.reduce(function (s, p) { return s + Math.max(0, p.balance); }, 0);
          var se = d.series[c.code] || { inQty: [0], outQty: [0] };
          var lo = ps.filter(function (p) { return p.stockStatus === 'LOW'; }).length;
          var ou = ps.filter(function (p) { return p.stockStatus === 'OUT'; }).length;
          return '<div class="card co-card' + (co === c.code ? ' on' : '') + '" data-co="' + c.code + '" role="button" tabindex="0">' +
            '<div class="co-head">' + U.coLogo(c.code, 40) +
            '<div style="min-width:0"><div class="co-name">' + U.esc(c.name) + ' <span class="co-code" style="color:' + U.coColor(c.code) + '">' + c.code + '</span></div><div class="co-thai">' + U.esc(c.thaiName) + '</div></div></div>' +
            '<div class="co-metrics">' +
            '<div><div class="k">สินค้า</div><div class="v">' + U.int(ps.length) + ' รายการ</div></div>' +
            '<div><div class="k">คงเหลือรวม</div><div class="v">' + U.compact(stock) + '</div></div>' +
            '<div><div class="k">รับเข้า / ตัดออก วันนี้</div><div class="v"><span style="color:var(--success)">+' + U.compact(se.inQty[last]) + '</span> / <span style="color:var(--danger)">−' + U.compact(se.outQty[last]) + '</span></div></div>' +
            '<div><div class="k">แจ้งเตือน</div><div class="v">' + (lo ? '<span class="pill low">' + lo + '</span> ' : '') + (ou ? '<span class="pill out">' + ou + '</span>' : '') + (!lo && !ou ? '<span class="pill in">ปกติ</span>' : '') + '</div></div>' +
            '</div><div class="bar"><span style="width:' + Math.max(2, stock / grand * 100).toFixed(1) + '%;background:' + U.coColor(c.code) + '"></span></div></div>';
        }).join('') + '</div>' +

        '<div class="section-title">Inventory Analytics</div>' +
        '<div class="grid g-2">' +
        '<div class="card"><div class="card-head"><div><h3 class="card-title">รับเข้า vs ตัดออก — 7 วันล่าสุด</h3><div class="card-sub">ปริมาณรวมต่อวัน</div></div></div><div class="chart-box"><canvas id="chIO"></canvas></div></div>' +
        '<div class="card"><div class="card-head"><div><h3 class="card-title">แนวโน้มสต๊อกคงเหลือ — 30 วัน</h3><div class="card-sub">ยอดคงเหลือรวม ณ สิ้นวัน</div></div></div><div class="chart-box"><canvas id="chTrend"></canvas></div></div>' +
        '<div class="card"><div class="card-head"><div><h3 class="card-title">สัดส่วนสินค้าคงเหลือแยกตามบริษัท</h3><div class="card-sub">ปริมาณคงเหลือ (ทุกหน่วย)</div></div></div><div class="chart-box sm"><canvas id="chCo"></canvas></div></div>' +
        '<div class="card"><div class="card-head"><div><h3 class="card-title">สัดส่วนสินค้าตามประเภท</h3><div class="card-sub">จำนวนรายการสินค้า · ' + U.esc(coLabel) + '</div></div></div><div class="chart-box sm"><canvas id="chCat"></canvas></div></div>' +
        '</div>' +

        '<div class="section-title">Alerts & Activity</div>' +
        '<div class="grid g-main">' +
        '<div class="card"><div class="card-head"><div><h3 class="card-title">สินค้าใกล้หมด / หมดสต๊อก</h3><div class="card-sub">' + (low.length + out.length) + ' รายการต้องติดตาม</div></div>' +
        '<a class="btn sm" href="#/inventory?status=ALERT">ดูทั้งหมด ' + I('chevronRight') + '</a></div><div style="padding-top:8px">' +
        (low.length + out.length ? low.concat(out).sort(function (a, b) { return a.balance - b.balance; }).slice(0, 8).map(function (p) {
          return '<a class="list-row click" href="#/product/' + p.company + '/' + encodeURIComponent(p.code) + '">' + U.coBadge(p.company) +
            '<div class="grow"><div class="t1">' + U.esc(p.name) + '</div><div class="t2 mono">' + U.esc(p.code) + '</div></div>' +
            '<div style="text-align:right"><div class="num"><b>' + U.num(p.balance) + '</b> <span class="muted small">' + U.esc(p.unit) + '</span></div>' + U.pill(p.stockStatus) + '</div></a>';
        }).join('') : App.ui.empty('ไม่มีสินค้าที่ต้องแจ้งเตือน', 'สต๊อกทุกรายการอยู่ในระดับปกติ', 'check')) + '</div></div>' +
        '<div class="card"><div class="card-head"><div><h3 class="card-title">ธุรกรรมล่าสุด</h3><div class="card-sub">Recent Transactions</div></div>' +
        '<a class="btn sm" href="#/transactions">ทั้งหมด ' + I('chevronRight') + '</a></div><div style="padding-top:8px">' +
        (function () {
          var rec = (snap.recent || []).filter(function (t) { return co === 'ALL' || t.company === co; }).slice(0, 8);
          if (!rec.length) return App.ui.empty('ยังไม่มีธุรกรรม', 'เริ่มรับสินค้าเข้าหรือตัดสต๊อกเพื่อดูประวัติที่นี่', 'history');
          return rec.map(function (t) {
            return '<a class="list-row click" href="#/product/' + t.company + '/' + encodeURIComponent(t.code) + '"><span class="type ' + t.type + '">' + t.type + '</span>' +
              '<div class="grow"><div class="t1">' + U.esc(t.name) + '</div><div class="t2">' + U.esc(t.company) + (t.lot ? ' · Lot ' + U.esc(t.lot) : '') + ' · ' + U.dateTime(t.ts) + ' · ' + U.esc(t.operator) + '</div></div>' +
              '<div class="num" style="font-weight:700;color:' + (t.type === 'IN' ? 'var(--success)' : 'var(--danger)') + '">' + (t.type === 'IN' ? '+' : '−') + U.num(t.qty) + '</div></a>';
          }).join('');
        })() + '</div></div></div>';

      U.$('#dbRefresh', view).onclick = function () {
        var b = this; App.ui.btnBusy(b, true, 'กำลังโหลด');
        S.load(true).then(function () { App.ui.toast('อัปเดตข้อมูลล่าสุดแล้ว', 'ok'); }).catch(function (e) { App.ui.toast(e.message, 'err'); App.ui.btnBusy(b, false); });
      };
      U.$$('.co-card', view).forEach(function (el) {
        var go = function () { var c = el.getAttribute('data-co'); S.setCompany(S.company === c ? 'ALL' : c); };
        el.onclick = go; el.onkeydown = function (e) { if (e.key === 'Enter') go(); };
      });

      drawCharts(snap, series, products, companies, all);
      return destroyCharts;
    }
  };

  function drawCharts(snap, series, products, companies, all) {
    destroyCharts();
    if (!window.Chart) {
      // Chart.js โหลดแบบ defer — รอแล้ววาดใหม่
      var tries = 0, t = setInterval(function () {
        if (window.Chart || ++tries > 40) { clearInterval(t); if (window.Chart && document.getElementById('chIO')) drawCharts(snap, series, products, companies, all); }
      }, 150);
      return;
    }
    Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    Chart.defaults.color = '#64748B';
    Chart.defaults.plugins.legend.labels.usePointStyle = true;
    Chart.defaults.plugins.legend.labels.boxWidth = 8;
    var grid = { color: '#EEF1F5', drawTicks: false }, d = snap.dashboard;
    var tip = { backgroundColor: '#111A2E', padding: 10, cornerRadius: 10, titleFont: { weight: '600' }, callbacks: { label: function (c) { return ' ' + c.dataset.label + ': ' + U.num(c.parsed.y != null ? c.parsed.y : c.parsed); } } };

    var d7 = d.days.slice(-7);
    charts.push(new Chart(document.getElementById('chIO'), {
      type: 'bar',
      data: { labels: d7.map(U.dayLabel), datasets: [
        { label: 'รับเข้า', data: series.inQty.slice(-7), backgroundColor: '#16A34A', borderRadius: 6, maxBarThickness: 26 },
        { label: 'ตัดออก', data: series.outQty.slice(-7), backgroundColor: '#DC2626', borderRadius: 6, maxBarThickness: 26 }] },
      options: { maintainAspectRatio: false, plugins: { tooltip: tip, legend: { position: 'top', align: 'end' } }, scales: { x: { grid: { display: false } }, y: { grid: grid, border: { display: false }, beginAtZero: true, ticks: { callback: function (v) { return U.compact(v); } } } } }
    }));

    var ctx = document.getElementById('chTrend').getContext('2d');
    var grad = ctx.createLinearGradient(0, 0, 0, 240); grad.addColorStop(0, 'rgba(23,43,77,.18)'); grad.addColorStop(1, 'rgba(23,43,77,0)');
    charts.push(new Chart(ctx, {
      type: 'line',
      data: { labels: d.days.map(U.dayLabel), datasets: [{ label: 'คงเหลือรวม', data: series.level, borderColor: '#172B4D', backgroundColor: grad, fill: true, tension: .35, pointRadius: 0, pointHoverRadius: 4, borderWidth: 2 }] },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: tip },
        scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 7 } }, y: { grid: grid, border: { display: false }, ticks: { callback: function (v) { return U.compact(v); } } } } }
    }));

    var coData = companies.map(function (c) { return all.filter(function (p) { return p.company === c.code; }).reduce(function (s, p) { return s + Math.max(0, p.balance); }, 0); });
    charts.push(new Chart(document.getElementById('chCo'), {
      type: 'doughnut',
      data: { labels: companies.map(function (c) { return c.code + ' · ' + c.name; }), datasets: [{ label: 'คงเหลือ', data: coData, backgroundColor: companies.map(function (c) { return U.coColor(c.code); }), borderWidth: 3, borderColor: '#fff', hoverOffset: 6 }] },
      options: { maintainAspectRatio: false, cutout: '68%', plugins: { legend: { position: 'right' }, tooltip: { backgroundColor: '#111A2E', padding: 10, cornerRadius: 10, callbacks: { label: function (c) {
        var tot = coData.reduce(function (a, b) { return a + b; }, 0) || 1; return ' ' + U.num(c.parsed) + ' (' + (c.parsed / tot * 100).toFixed(1) + '%)'; } } } } }
    }));

    var cats = {};
    products.forEach(function (p) { var k = p.category || 'ไม่ระบุ'; cats[k] = (cats[k] || 0) + 1; });
    var catKeys = Object.keys(cats).sort(function (a, b) { return cats[b] - cats[a]; });
    var catColors = { SEED: '#16A34A', BIO: '#0EA5E9', MATERIAL: '#F59E0B' };
    charts.push(new Chart(document.getElementById('chCat'), {
      type: 'doughnut',
      data: { labels: catKeys.map(function (k) { return S.categoryName(k); }), datasets: [{ label: 'รายการ', data: catKeys.map(function (k) { return cats[k]; }), backgroundColor: catKeys.map(function (k, i) { return catColors[k] || ['#94A3B8', '#8B5CF6', '#14B8A6'][i % 3]; }), borderWidth: 3, borderColor: '#fff', hoverOffset: 6 }] },
      options: { maintainAspectRatio: false, cutout: '68%', plugins: { legend: { position: 'right' }, tooltip: { backgroundColor: '#111A2E', padding: 10, cornerRadius: 10, callbacks: { label: function (c) { return ' ' + U.int(c.parsed) + ' รายการ'; } } } } }
    }));
  }
})(window.App);
