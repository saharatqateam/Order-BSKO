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
  /** หัวข้อหมวด: ไอคอน + ชื่อ + ลิงก์ด้านขวา (ถ้ามี) */
  function sec(icon, title, href, linkText) {
    return '<div class="db-sec">' + I(icon) + '<h2>' + title + '</h2>' +
      (href ? '<a href="' + href + '">' + linkText + ' ' + I('chevronRight') + '</a>' : '') + '</div>';
  }
  function sum(a) { return a.reduce(function (s, x) { return s + x; }, 0); }

  var TH_MONTH = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  function monthLabel(ym) { var p = String(ym || '').split('-'); return p.length < 2 ? ym : TH_MONTH[+p[1] - 1] + ' ' + (+p[0] + 543); }
  function qtyList(o) { return Object.keys(o || {}).map(function (u) { return U.num(o[u]) + ' ' + U.esc(u); }).join(' · ') || '–'; }

  /** สรุปเดือนนี้ตามวัตถุประสงค์การตัด / ประเภทเอกสาร */
  function docMonthCard(d, co, coLabel) {
    var rows = (d.docMonth && (d.docMonth[co] || [])) || [];
    return '<div class="card db-chart"><div class="card-head"><div><h3 class="card-title">สรุปตามวัตถุประสงค์ — ' + U.esc(monthLabel(d.month)) + '</h3>' +
      '<div class="card-sub">จำนวนเอกสาร · รายการ · ปริมาณ แยกตามรหัสเอกสาร · ' + U.esc(coLabel) + '</div></div>' +
      '<a class="btn sm ghost" href="#/reports">รายงาน</a></div>' +
      (rows.length ? '<table class="doc-tbl"><tbody>' + rows.map(function (r) {
        var t = { docType: r.code === '-' || r.code === 'REV' ? '' : r.code, type: r.type };
        return '<tr><td>' + (t.docType ? App.ui.docBadge(t) : '<span class="type ' + r.type + '">' + r.type + '</span>') + '</td>' +
          '<td class="nm">' + U.esc(r.label) + '<div class="muted small">' + U.int(r.docs) + ' เอกสาร · ' + U.int(r.lines) + ' รายการ</div></td>' +
          '<td class="r num" style="color:' + (r.type === 'IN' ? 'var(--success)' : 'var(--danger)') + '">' + qtyList(r.qty) + '</td></tr>';
      }).join('') + '</tbody></table>' : '<div class="db-empty muted small">ยังไม่มีรายการในเดือนนี้</div>') + '</div>';
  }

  /** การแปลงสินค้า PD-PI รายเดือน (6 เดือนล่าสุดที่มีรายการ) */
  function convCard(d, co, coLabel) {
    var rows = (d.conversions && (d.conversions[co] || [])) || [];
    var cur = rows.filter(function (r) { return r.month === d.month; })[0];
    return '<div class="card db-chart"><div class="card-head"><div><h3 class="card-title">แปลงสินค้า PD-PI รายเดือน</h3>' +
      '<div class="card-sub">' + (cur ? 'เดือนนี้ ' + U.int(cur.count) + ' ครั้ง · ' + U.int(cur.lines) + ' รายการ' : 'เดือนนี้ยังไม่มีการแปลง') + ' · ' + U.esc(coLabel) + '</div></div>' +
      '<a class="btn sm ghost" href="#/convert">' + I('swap') + ' แปลงสินค้า</a></div>' +
      (rows.length ? '<table class="doc-tbl"><tbody>' + rows.map(function (r) {
        return '<tr><td class="nm nowrap"><b>' + U.esc(monthLabel(r.month)) + '</b><div class="muted small">' + U.int(r.count) + ' ครั้ง · ' + U.int(r.lines) + ' รายการ</div></td>' +
          '<td class="r num"><div style="color:var(--danger)"><span class="doc-badge">PD</span> −' + qtyList(r.out) + '</div>' +
          '<div style="color:var(--success);margin-top:3px"><span class="doc-badge in">PI</span> +' + qtyList(r['in']) + '</div></td></tr>';
      }).join('') + '</tbody></table>' : '<div class="db-empty muted small">ยังไม่มีการแปลงสินค้า PD-PI</div>') + '</div>';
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
      var ex = (d.lotExpiry && (d.lotExpiry[co] || d.lotExpiry.ALL)) || { expired: 0, d30: 0, d90: 0, later: 0, none: 0 };
      var expiring = (d.expiring && (d.expiring[co] || d.expiring.ALL)) || [];
      var coLabel = co === 'ALL' ? 'ทั้ง 4 บริษัท' : co + ' · ' + S.companyInfo(co).name;
      var companies = S.companies().filter(function (c) { return c.status === 'ACTIVE'; });
      var txn30 = sum(series.inCount) + sum(series.outCount);

      var alertN = low.length + out.length;
      var TOP =
        // หัวหน้า: แถวเดียวเสมอทุกบริษัท (ชื่อเต็มของบริษัทอยู่ที่ตัวเลือกด้านบนแล้ว)
        '<div class="page-head db-head"><div><h1>ภาพรวม</h1><div class="sub">' + (co === 'ALL' ? 'ทุกบริษัท' : co) + ' · อัปเดต ' + U.time(snap.generatedAt) + ' น.</div></div>' +
        '<div class="actions"><button class="btn sm" id="dbRefresh" aria-label="รีเฟรช">' + I('refresh') + '<span class="hide-s"> รีเฟรช</span></button>' +
        '<a class="btn sm primary hide-s" href="#/scanner">' + I('scan') + ' สแกน</a></div></div>' +

        sec('box', 'สต๊อกสินค้า', '#/inventory', 'สินค้าทั้งหมด') +
        '<div class="grid g-6 db-kpi">' +
        stat('สินค้าที่ใช้งาน', U.int(products.length), 'รายการ', 'box', '', '#/inventory') +
        stat('รับเข้าวันนี้', U.int(series.inCount[last]), 'รายการ · 30 วัน ' + U.int(sum(series.inCount)), 'in', 'green', '#/transactions?type=IN&range=today') +
        stat('ตัดออกวันนี้', U.int(series.outCount[last]), 'รายการ · 30 วัน ' + U.int(sum(series.outCount)), 'out', 'red', '#/transactions?type=OUT&range=today') +
        stat('ใกล้หมด', U.int(low.length), '≤ Minimum Stock', 'alert', 'amber', '#/inventory?status=LOW') +
        stat('หมดสต๊อก', U.int(out.length), 'ยอด ≤ 0', 'x', 'red', '#/inventory?status=OUT') +
        stat('Lot ใกล้หมดอายุ', U.int(ex.expired + ex.d30 + ex.d90), (ex.expired ? '<span style="color:var(--danger);font-weight:600">หมดอายุแล้ว ' + ex.expired + '</span> · ' : '') + 'ภายใน 90 วัน', 'calendar', ex.expired ? 'red' : 'amber', '#/reports') +
        '</div>' +

        // การ์ดบริษัท: แสดงเฉพาะตอนดูทุกบริษัท (เลือกบริษัทแล้วไม่จำเป็น)
        (co !== 'ALL' ? '' : '<div class="db-cos">' + companies.map(function (c) {
          var ps = all.filter(function (p) { return p.company === c.code; });
          var se = d.series[c.code] || { inCount: [0], outCount: [0] };
          var lo = ps.filter(function (p) { return p.stockStatus === 'LOW'; }).length;
          var ou = ps.filter(function (p) { return p.stockStatus === 'OUT'; }).length;
          return '<div class="card co-card db-co' + (co === c.code ? ' on' : '') + '" data-co="' + c.code + '" role="button" tabindex="0" title="' + U.esc(c.name) + '">' +
            U.coLogo(c.code, 30) + '<div class="db-co-b"><div class="db-co-n"><b style="color:' + U.coColor(c.code) + '">' + c.code + '</b> ' + U.int(ps.length) + ' รายการ</div>' +
            '<div class="db-co-m"><span style="color:var(--success)">+' + U.int(se.inCount[last]) + '</span> <span style="color:var(--danger)">−' + U.int(se.outCount[last]) + '</span> วันนี้' +
            (lo ? ' · <span class="pill low">' + lo + '</span>' : '') + (ou ? ' <span class="pill out">' + ou + '</span>' : '') + '</div></div></div>';
        }).join('') + '</div>') +

        // งานแพ็ก (ระบบกระจายงาน) + ผลตรวจความงอก — โหลดแยก ไม่ทำให้หน้าคลังช้าลง
        sec('clipboard', 'งานแพ็ก & ผลตรวจความงอก') +
        '<div class="grid g-2 db-mods">' +
        '<section class="card db-mod" id="dbDp" aria-label="สรุปงานแพ็ก"></section>' +
        '<section class="card db-mod" id="dbGt" aria-label="สรุปผลตรวจความงอก"></section>' +
        '</div>' +

        sec('alert', 'ต้องติดตาม', alertN ? '#/inventory?status=ALERT' : '', alertN ? 'ทั้งหมด ' + U.int(alertN) : '');

      var CHARTS =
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
        docMonthCard(d, co, coLabel) + convCard(d, co, coLabel) +
        '</div>';

      var LISTS =
        '<div class="grid g-main db-lists">' +
        '<div class="card db-alert"><div class="card-head"><div><h3 class="card-title">สินค้าใกล้หมด / หมดสต๊อก</h3><div class="card-sub">' + (alertN ? 'ใกล้หมด ' + U.int(low.length) + ' · หมด ' + U.int(out.length) + ' · ยอดน้อยสุดก่อน' : 'สต๊อกทุกรายการอยู่ในระดับปกติ') + '</div></div></div><div class="db-list">' +
        (low.length + out.length ? low.concat(out).sort(function (a, b) { return a.balance - b.balance; }).slice(0, 6).map(function (p) {
          return '<a class="list-row click" href="#/product/' + p.company + '/' + encodeURIComponent(p.code) + '">' + U.coLogo(p.company, 22) +
            '<div class="grow"><div class="t1">' + U.esc(p.name) + '</div><div class="t2"><span class="mono">' + U.esc(p.code) + '</span> · ' + p.company + '</div></div>' +
            '<div class="db-qty"><div class="num nowrap">' + U.qtyUnit(p.balance, p.unit) + '</div>' + U.pill(p.stockStatus) + '</div></a>';
        }).join('') : '<div class="db-empty muted small">' + I('check') + ' ไม่มีสินค้าที่ต้องแจ้งเตือน</div>') + '</div></div>' +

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

      view.innerHTML = TOP + LISTS + sec('chart', 'แนวโน้ม', '#/reports', 'รายงาน') + CHARTS;

      U.$('#dbRefresh', view).onclick = function () {
        var b = this; App.ui.btnBusy(b, true);
        S.load(true).then(function () { App.ui.toast('อัปเดตข้อมูลล่าสุดแล้ว', 'ok'); }).catch(function (e) { App.ui.toast(e.message, 'err'); App.ui.btnBusy(b, false); });
      };
      U.$$('.co-card', view).forEach(function (el) {
        var go = function () { var c = el.getAttribute('data-co'); S.setCompany(S.company === c ? 'ALL' : c); };
        el.onclick = go; el.onkeydown = function (e) { if (e.key === 'Enter') go(); };
      });

      drawCharts({ d: d, series: series, all: all, companies: companies, co: co, ex: ex });
      var stopMods = mods(view, co);
      return function () { destroyCharts(); stopMods(); };
    }
  };

  /* ===================== สรุประบบกระจายงาน + Germination ===================== */
  function modHead(icon, tone, title, sub, href, linkText) {
    return '<div class="db-mod-h"><span class="stat-ic ' + tone + '">' + I(icon) + '</span><div class="grow"><h3 class="card-title">' + title + '</h3>' +
      '<div class="card-sub">' + sub + '</div></div>' + (href ? '<a class="btn sm" href="' + href + '">' + linkText + ' ' + I('chevronRight') + '</a>' : '') + '</div>';
  }
  function mini(label, n, tone, href) {
    return '<a class="db-mini ' + (tone || '') + (n ? '' : ' zero') + '" href="' + href + '"><b class="num">' + U.int(n) + '</b><span>' + label + '</span></a>';
  }
  function modErr(box, title, icon, msg, retry) {
    box.innerHTML = modHead(icon, '', title, '', '', '') + '<div class="db-empty muted small">' + U.esc(msg) + ' <button class="btn sm ghost" data-retry>' + I('refresh') + ' ลองใหม่</button></div>';
    var b = box.querySelector('[data-retry]'); if (b) b.onclick = retry;
  }
  function fmtMin(m) { return m == null ? '–' : m < 60 ? m + ' นาที' : Math.floor(m / 60) + ' ชม. ' + (m % 60 ? (m % 60) + ' นาที' : ''); }

  function drawDispatch(box, s, co) {
    var D = App.dispatch, x = co !== 'ALL' && s.byCompany[co] ? s.byCompany[co] : s.all;
    var mgr = D && D.isMgr && D.isMgr();
    var link = mgr ? '#/dispatch-board' : '#/dispatch-tasks';
    var mx = Math.max.apply(null, [1].concat(x.packed, x.created));
    var active14 = sum(x.packed) + sum(x.created);
    var t = String(s.generatedAt || '').slice(11, 16);
    var first = !box.getAttribute('data-drawn'); box.setAttribute('data-drawn', '1');
    box.classList.toggle('anim', first);
    box.innerHTML = modHead('clipboard', 'blue', 'งานแพ็กสินค้า', (co === 'ALL' ? 'ทุกบริษัท' : co) + (t ? ' · อัปเดต ' + t + ' น.' : ''), link, 'ดูงาน') +
      '<div class="db-minis">' +
      mini('รอรับงาน', x.waiting, 'blue', '#/dispatch-tasks') +
      mini('กำลังทำ', x.inprogress, 'amber', link) +
      mini('พบปัญหา', x.problem, 'red', link) +
      mini('เกินกำหนด', x.overdue, 'red', link) +
      '</div>' +
      '<div class="db-line"><span>วันนี้ สั่งงาน <b class="num">' + U.int(x.createdToday) + '</b></span><span>แพ็กเสร็จ <b class="num" style="color:var(--success)">' + U.int(x.packedToday) + '</b></span>' +
      (x.packMinutes != null ? '<span title="ค่ากลางจากรับงาน → แพ็กเสร็จ ใน 30 วัน (' + x.packSample + ' งาน)">เวลาแพ็ก ~<b>' + fmtMin(x.packMinutes) + '</b></span>' : '') +
      (active14 ? '' : '<span class="muted">· ไม่มีงานใหม่ใน 14 วัน</span>') + '</div>' +
      // กราฟ 14 วัน แสดงเมื่อมีข้อมูลเท่านั้น (ไม่เปลืองพื้นที่ว่าง)
      (active14 ? '<div class="db-spark" role="img" aria-label="จำนวนงานที่สั่งและแพ็กเสร็จ 14 วันล่าสุด">' + s.days.map(function (d, i) {
        return '<span title="' + U.esc(U.dayLabel ? U.dayLabel(d) : d) + ' · สั่ง ' + x.created[i] + ' · แพ็กเสร็จ ' + x.packed[i] + '">' +
          '<i class="c" style="height:' + (x.created[i] / mx * 100).toFixed(1) + '%"></i><i class="p" style="height:' + (x.packed[i] / mx * 100).toFixed(1) + '%"></i></span>';
      }).join('') + '</div>' +
      '<div class="db-legend"><span class="c">สั่งงาน</span><span class="p">แพ็กเสร็จ</span><span class="muted">14 วันล่าสุด</span></div>' : '') +
      // งานค้างรายคน: ข้อมูลรวมทุกบริษัท จึงแสดงเฉพาะมุมมองทุกบริษัท
      (co === 'ALL' && (s.workload.length || s.pool) ? '<div class="db-load">' + (s.pool ? '<span class="pool">' + I('users') + ' รอคนรับ <b>' + s.pool + '</b></span>' : '') +
        s.workload.map(function (w) { return '<span>' + U.esc(w.name) + ' <b>' + w.open + '</b></span>'; }).join('') + '</div>' : '');
  }

  function drawGerm(box, g) {
    var G = App.germ, rows = g.rows || [];
    if (!rows.length) { box.innerHTML = modHead('sprout', 'green', 'Germination test', 'ยังไม่มีผลตรวจ', '#/germination', 'เปิด'); return; }
    var month = rows[0].sheet;
    var inM = rows.filter(function (r) { return r.sheet === month; });
    var withG = inM.filter(function (r) { return r.germ != null; });
    var avg = withG.length ? withG.reduce(function (a, r) { return a + r.germ; }, 0) / withG.length : null;
    var good = withG.filter(function (r) { return r.germ >= G.GOOD; }).length;
    var low = withG.filter(function (r) { return r.germ < G.FAIR; }).length;
    var pctGood = withG.length ? Math.round(good / withG.length * 100) : 0;
    // แสดงเฉพาะรายการที่ไม่ผ่านเกณฑ์ (ถ้าผ่านทั้งหมดไม่ต้องแสดงรายการ)
    var worst = withG.filter(function (r) { return r.germ < G.GOOD; }).sort(function (a, b) { return a.germ - b.germ; }).slice(0, 3);
    var last = rows[0].date ? U.date(rows[0].date + 'T12:00:00+07:00') : (rows[0].dateText || '–');
    var first = !box.getAttribute('data-drawn'); box.setAttribute('data-drawn', '1');
    box.classList.toggle('anim', first);
    box.innerHTML = modHead('sprout', 'green', 'ผลตรวจความงอก', U.esc(month) + ' · ล่าสุด ' + U.esc(last), '#/germination', 'ดูทั้งหมด') +
      '<div class="db-minis">' +
      mini('ตรวจเดือนนี้', inM.length, '', '#/germination') +
      '<a class="db-mini green" href="#/germination"><b class="num">' + (avg == null ? '–' : (Math.round(avg * 10) / 10) + '%') + '</b><span>งอกเฉลี่ย</span></a>' +
      '<a class="db-mini green" href="#/germination"><b class="num">' + pctGood + '%</b><span>ผ่าน ≥ ' + G.GOOD + '%</span></a>' +
      mini('ต่ำกว่า ' + G.FAIR + '%', low, 'red', '#/germination') +
      '</div>' +
      '<div class="db-gbar" title="สัดส่วนผลตรวจเดือนนี้"><i class="good" style="width:' + pctGood + '%"></i><i class="fair" style="width:' + (withG.length ? Math.round((withG.length - good - low) / withG.length * 100) : 0) + '%"></i><i class="low" style="width:' + (withG.length ? Math.round(low / withG.length * 100) : 0) + '%"></i></div>' +
      (worst.length ? '<div class="db-sub-t">ต่ำกว่าเกณฑ์ ' + G.GOOD + '% เดือนนี้</div><div class="db-list">' + worst.map(function (r) {
        var b = r.germ >= G.GOOD ? 'good' : r.germ >= G.FAIR ? 'fair' : 'low';
        return '<a class="list-row click" href="#/germination"><div class="grow"><div class="t1">' + U.esc(r.crop || r.sp) + '</div><div class="t2">Lot <span class="mono">' + U.esc(r.lot || '–') + '</span></div></div>' +
          '<span class="db-germ ' + b + ' num">' + (Math.round(r.germ * 10) / 10) + '%</span></a>';
      }).join('') + '</div>' : '');
  }

  /** เติมการ์ดสรุป: แสดงข้อมูลในเครื่องทันที แล้วโหลดล่าสุดเบื้องหลัง */
  function mods(view, co) {
    var alive = true;
    var dpBox = U.$('#dbDp', view), gtBox = U.$('#dbGt', view);
    var D = App.dispatch;
    function dp(force) {
      if (!D || !D.summary) { dpBox.classList.add('hidden'); return; }
      var c = D.summaryCached();
      if (c) drawDispatch(dpBox, c.data, co);
      else dpBox.innerHTML = modHead('clipboard', 'blue', 'งานแพ็กสินค้า', 'กำลังโหลด…', '', '') + '<div class="skel" style="height:120px;border-radius:12px"></div>';
      D.summary(force).then(function (s) { if (alive) drawDispatch(dpBox, s, co); }, function (e) {
        if (alive && !c) modErr(dpBox, 'งานแพ็กสินค้า', 'clipboard', 'โหลดสรุปงานแพ็กไม่ได้ — ' + e.message, function () { dp(true); });
      });
    }
    function gt(force) {
      var G = App.germ;
      if (!G) { gtBox.classList.add('hidden'); return; }
      var c = G.data();
      if (c) drawGerm(gtBox, c);
      else gtBox.innerHTML = modHead('sprout', 'green', 'Germination test', 'กำลังโหลด…', '', '') + '<div class="skel" style="height:120px;border-radius:12px"></div>';
      if (!force && G.fresh()) return;
      G.load(force).then(function (d) { if (alive) drawGerm(gtBox, d); }, function (e) {
        if (alive && !c) modErr(gtBox, 'Germination test', 'sprout', 'โหลดผลตรวจความงอกไม่ได้ — ' + e.message, function () { gt(true); });
      });
    }
    dp(false); gt(false);
    var b = U.$('#dbRefresh', view);
    if (b) b.addEventListener('click', function () { dp(true); gt(true); });
    var tm = setInterval(function () { if (document.visibilityState === 'visible') dp(false); }, 90000);
    return function () { alive = false; clearInterval(tm); };
  }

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
    if (!document.getElementById('chIO') || !document.getElementById('chStatus') || !document.getElementById('chIO').isConnected) return;
    var mobile = window.matchMedia('(max-width: 640px)').matches;
    Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    Chart.defaults.font.size = mobile ? 11 : 12;
    Chart.defaults.color = '#64748B';
    Chart.defaults.plugins.legend.labels.usePointStyle = true;
    Chart.defaults.plugins.legend.labels.boxWidth = 8;
    Chart.defaults.plugins.legend.labels.boxHeight = 8;   // จุดเท่ากับพื้นที่ที่จองไว้ — ไม่ทับตัวหนังสือ
    Chart.defaults.plugins.legend.labels.padding = 10;
    var grid = { color: 'rgba(15,27,51,.06)', drawTicks: false };
    var tipBase = { backgroundColor: '#111A2E', padding: 9, cornerRadius: 8, titleFont: { weight: '600' } };
    var intTick = { precision: 0, callback: function (v) { return Number.isInteger(v) ? U.int(v) : ''; } };
    var d = o.d, s = o.series;

    // 1) ธุรกรรมต่อวัน 14 วัน (นับรายการ — เทียบกันได้ทุกหน่วย)
    var n = 14, days = d.days.slice(-n);
    var ioBox = document.getElementById('chIO');
    if (!sum(s.inCount.slice(-n)) && !sum(s.outCount.slice(-n))) {
      ioBox.parentNode.outerHTML = '<div class="db-empty muted small">ยังไม่มีธุรกรรมรับเข้า / ตัดออกใน 14 วันล่าสุด</div>';
    } else charts.push(new Chart(document.getElementById('chIO'), {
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
