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
  /** ช่องตัวเลข "วันนี้ในคลัง" · id ใช้เติมค่าภายหลัง (#idV ค่า, #idF คำอธิบาย) */
  function tile(id, label, icon, tone, href, value, foot) {
    return '<a class="card db-tile ' + (tone || '') + '" id="' + id + '" href="' + href + '">' +
      '<span class="db-tile-ic">' + I(icon) + '</span><span class="db-tile-l">' + label + '</span>' +
      '<b class="db-tile-v num" id="' + id + 'V">' + value + '</b><span class="db-tile-f" id="' + id + 'F">' + foot + '</span></a>';
  }
  function setTile(view, id, value, foot, tone) {
    var el = U.$('#' + id, view); if (!el) return;
    U.$('#' + id + 'V', el).innerHTML = value; U.$('#' + id + 'F', el).innerHTML = foot;
    if (tone != null) el.className = 'card db-tile ' + tone;
  }
  var TH_DAY = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  function longToday() {
    var p = U.ymd().split('-'), dt = new Date(+p[0], +p[1] - 1, +p[2]);
    return 'วัน' + TH_DAY[dt.getDay()] + 'ที่ ' + (+p[2]) + ' ' + ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'][+p[1] - 1] + ' ' + (+p[0] + 543);
  }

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

  /** การปรับเปลี่ยนสินค้า PD-PI รายเดือน (6 เดือนล่าสุดที่มีรายการ) */
  function convCard(d, co, coLabel) {
    var rows = (d.conversions && (d.conversions[co] || [])) || [];
    var cur = rows.filter(function (r) { return r.month === d.month; })[0];
    return '<div class="card db-chart"><div class="card-head"><div><h3 class="card-title">ปรับเปลี่ยนสินค้า PD-PI รายเดือน</h3>' +
      '<div class="card-sub">' + (cur ? 'เดือนนี้ ' + U.int(cur.count) + ' ครั้ง · ' + U.int(cur.lines) + ' รายการ' : 'เดือนนี้ยังไม่มีการปรับเปลี่ยนสินค้า') + ' · ' + U.esc(coLabel) + '</div></div>' +
      '<a class="btn sm ghost" href="#/convert">' + I('swap') + ' ปรับเปลี่ยนสินค้า</a></div>' +
      (rows.length ? '<table class="doc-tbl"><tbody>' + rows.map(function (r) {
        return '<tr><td class="nm nowrap"><b>' + U.esc(monthLabel(r.month)) + '</b><div class="muted small">' + U.int(r.count) + ' ครั้ง · ' + U.int(r.lines) + ' รายการ</div></td>' +
          '<td class="r num"><div style="color:var(--danger)"><span class="doc-badge">PD</span> −' + qtyList(r.out) + '</div>' +
          '<div style="color:var(--success);margin-top:3px"><span class="doc-badge in">PI</span> +' + qtyList(r['in']) + '</div></td></tr>';
      }).join('') + '</tbody></table>' : '<div class="db-empty muted small">ยังไม่มีการปรับเปลี่ยนสินค้า PD-PI</div>') + '</div>';
  }

  /**
   * คงเหลือจริงรวมตามชื่อสินค้า + หน่วย (ไม่สนรหัสสินค้า)
   * ชื่อเทียบแบบไม่สนตัวพิมพ์/ช่องว่างซ้ำ · หน่วยต่างกัน = คนละบรรทัด (ไม่บวกต่างหน่วย)
   */
  function nameGroups(products) {
    var g = {}, list = [];
    products.forEach(function (p) {
      var nk = String(p.name || '').trim().replace(/\s+/g, ' ').toLowerCase();
      var uk = String(p.unit || '').trim().toLowerCase();
      if (!nk) return;
      var k = nk + '\u0001' + uk;
      var x = g[k];
      if (!x) { x = g[k] = { name: String(p.name).trim().replace(/\s+/g, ' '), unit: String(p.unit || '').trim(), total: 0, items: [], cos: {} }; list.push(x); }
      x.total += Number(p.balance) || 0;
      x.items.push(p); x.cos[p.company] = 1;
    });
    list.forEach(function (x) { x.total = Math.round(x.total * 1e6) / 1e6; x.hay = U.norm(x.name + ' ' + x.items.map(function (p) { return p.code; }).join(' ')); });
    return list.sort(function (a, b) { return b.items.length - a.items.length || a.name.localeCompare(b.name, 'th'); });
  }

  /** คงเหลือรวมตามชื่อ + หน่วย — เปิดเป็นหน้าต่างจากการ์ด "รวมตามชื่อสินค้า" (ไม่กินพื้นที่หน้าภาพรวม) */
  function bindNames(view, groups, nCodes, coLabel) {
    var go = U.$('.db-names-go', view);
    if (go) go.onclick = function () {
      App.ui.modal({
        title: 'คงเหลือจริงรวมตามชื่อสินค้า', wide: true,
        subtitle: U.int(groups.length) + ' ชื่อ · จาก ' + U.int(nCodes) + ' รหัส · ' + U.esc(coLabel),
        body: '<input class="input db-names-q" id="dbNamesQ" type="search" placeholder="ค้นหาชื่อสินค้า (ไทย / English)" autocomplete="off">' +
          '<div class="db-list db-names-list" id="dbNamesList"></div>' +
          '<div class="db-note">' + I('info') + '<span>หมายเหตุ: คำนวณจาก<b>ชื่อสินค้าและหน่วย</b> — รวมยอดคงเหลือของทุกรหัสที่ชื่อและหน่วยตรงกัน ไม่แยกตามรหัสสินค้า (หน่วยต่างกันแสดงแยกบรรทัด)</span></div>',
        onOpen: function (m) {
          m.el.addEventListener('click', function (e) { if (e.target.closest('.db-nm-d a')) m.close(); });
          namesList(m.el, groups);
        }
      });
    };
  }
  function namesList(root, groups) {
    var listEl = U.$('#dbNamesList', root), q = U.$('#dbNamesQ', root), open = {};
    function draw() {
      var s = q.value.trim(), rows = groups;
      if (s) {
        var alts = String(s).toLowerCase().split(/[\s,]+/).map(U.norm).filter(Boolean).map(S.synonyms);
        rows = groups.filter(function (x) { return alts.every(function (a) { return a.some(function (v) { return x.hay.indexOf(v) >= 0; }); }); });
      }
      var shown = rows.slice(0, s ? 80 : 40);
      listEl.innerHTML = shown.length ? shown.map(function (x, i) {
        var k = x.name + '|' + x.unit, on = open[k];
        return '<div class="db-nm' + (on ? ' on' : '') + '"><button type="button" class="list-row click db-nm-h" data-k="' + U.esc(k) + '">' +
          '<div class="grow"><div class="t1">' + U.esc(x.name) + '</div><div class="t2">' + x.items.length + ' รหัส · ' + Object.keys(x.cos).sort().join(', ') + '</div></div>' +
          '<div class="num nowrap db-nm-q' + (x.total <= 0 ? ' neg' : '') + '">' + U.qtyUnit(x.total, x.unit) + '</div></button>' +
          (on ? '<div class="db-nm-d">' + x.items.map(function (p) {
            return '<a href="#/product/' + p.company + '/' + encodeURIComponent(p.code) + '"><span>' + U.coBadge(p.company) + ' <span class="mono">' + U.esc(p.code) + '</span></span><span class="num">' + U.qtyUnit(p.balance, p.unit) + '</span></a>';
          }).join('') + '</div>' : '') + '</div>';
      }).join('') + (rows.length > shown.length ? '<div class="db-empty muted small">แสดง ' + shown.length + ' จาก ' + rows.length + ' ชื่อ — พิมพ์ค้นหาเพื่อกรอง</div>' : '')
        : '<div class="db-empty muted small">ไม่พบชื่อสินค้าที่ค้นหา</div>';
      U.$$('.db-nm-h', listEl).forEach(function (b) { b.onclick = function () { var k = b.getAttribute('data-k'); open[k] = !open[k]; draw(); }; });
    }
    q.oninput = U.debounce ? U.debounce(draw, 120) : draw;
    draw();
    if (window.matchMedia('(pointer:fine)').matches) setTimeout(function () { q.focus(); }, 60);
  }

  App.pages.dashboard = {
    title: 'Dashboard',
    render: function (view) {
      var snap = S.snapshot, co = S.company;
      var products = S.products().filter(function (p) { return p.status === 'ACTIVE'; });
      var all = (snap.products || []).filter(function (p) { return p.status === 'ACTIVE'; });
      var d = snap.dashboard, series = d.series[co] || d.series.ALL, last = d.days.length - 1;
      var low = products.filter(function (p) { return S.st(p) === 'LOW'; });
      var out = products.filter(function (p) { return S.st(p) === 'OUT'; });
      var coLabel = co === 'ALL' ? 'ทุกบริษัท' : co + ' · ' + S.companyInfo(co).name;
      var companies = S.companies().filter(function (c) { return c.status === 'ACTIVE'; });
      var txn30 = sum(series.inCount) + sum(series.outCount);
      var groups = nameGroups(products);

      var alertN = low.length + out.length;
      var TOP =
        // หัวหน้า: ศูนย์ภาพรวมคลังสินค้า — วันที่ · บริษัท · เวลาอัปเดต
        '<div class="page-head db-head"><div><h1>ภาพรวมคลังสินค้า</h1><div class="sub">' + U.esc(longToday()) + ' · ' + (co === 'ALL' ? 'ทุกบริษัท' : co) + ' · อัปเดต ' + U.time(snap.generatedAt) + ' น.</div></div>' +
        '<div class="actions"><button class="btn sm" id="dbRefresh" aria-label="รีเฟรช">' + I('refresh') + '<span class="hide-s"> รีเฟรช</span></button>' +
        '<a class="btn sm primary hide-s" href="#/scanner">' + I('scan') + ' สแกน</a></div></div>' +

        // ปฏิทินประจำเดือน (บนสุด): กิจกรรม / ตารางทำความสะอาดคลัง + กำหนดส่งงานแพ็ก (Dead Line จากระบบงานแพ็ก)
        sec('calendar', 'ปฏิทินประจำเดือน') +
        '<section class="card db-cal" id="dbCal" aria-label="ปฏิทินกิจกรรมประจำเดือน"></section>' +

        // วันนี้ในคลัง: ตัวเลขสำคัญของทุกระบบในแถวเดียว (สต๊อกแสดงทันที · งานแพ็ก/ความงอกเติมจากข้อมูลในเครื่องแล้วอัปเดตเบื้องหลัง)
        sec('dashboard', 'วันนี้ในคลัง') +
        '<div class="db-today">' +
        tile('tIn', 'รับเข้าวันนี้', 'in', 'green', '#/transactions?type=IN&range=today', U.int(series.inCount[last]), 'รายการ · 30 วัน ' + U.int(sum(series.inCount))) +
        tile('tOut', 'ตัดออกวันนี้', 'out', 'red', '#/transactions?type=OUT&range=today', U.int(series.outCount[last]), 'รายการ · 30 วัน ' + U.int(sum(series.outCount))) +
        tile('tPack', 'งานแพ็กรอเริ่ม', 'clipboard', 'blue', '#/dispatch-tasks', '…', 'กำลังโหลด') +
        tile('tDue', 'กำหนดส่ง 7 วัน', 'calendar', 'amber', '#/dispatch-tasks', '…', 'กำลังโหลด') +
        tile('tStock', 'สต๊อกต้องติดตาม', 'alert', alertN ? 'amber' : '', '#/inventory?status=ALERT', U.int(alertN), 'หมด ' + U.int(out.length) + ' · ใกล้หมด ' + U.int(low.length)) +
        tile('tGerm', 'ความงอกเดือนนี้', 'sprout', 'green', '#/germination', '…', 'กำลังโหลด') +
        '</div>' +

        // ต้องดำเนินการ: รวมเรื่องที่ต้องจัดการจากทุกระบบไว้ที่เดียว
        '<section class="card db-act" id="dbAct" aria-label="เรื่องที่ต้องดำเนินการ"></section>' +

        // งานแพ็ก (ระบบกระจายงาน) + ผลตรวจความงอก — โหลดแยก ไม่ทำให้หน้าคลังช้าลง
        sec('clipboard', 'งานแพ็ก & ผลตรวจความงอก') +
        '<div class="grid g-2 db-mods">' +
        '<section class="card db-mod" id="dbDp" aria-label="สรุปงานแพ็ก"></section>' +
        '<section class="card db-mod" id="dbGt" aria-label="สรุปผลตรวจความงอก"></section>' +
        '</div>' +

        // ห้องเก็บรักษาเมล็ด 3D: Lot ที่รับเข้าพร้อมระบุที่เก็บเป็นรหัสชั้น (เช่น C2) แสดงเป็นกล่อง — ให้พนักงานแพ็กหาเมล็ดได้เร็ว
        sec('box', 'ห้องเก็บรักษาเมล็ด 3D') +
        '<section class="card db-room" id="dbRoom" aria-label="ตำแหน่งเมล็ดในห้องเก็บ"></section>' +

        sec('box', 'สต๊อกสินค้า', '#/inventory', 'สินค้าทั้งหมด') +
        '<div class="grid g-4 db-kpi">' +
        stat('สินค้าที่ใช้งาน', U.int(products.length), 'รายการ', 'box', '', '#/inventory') +
        stat('ใกล้หมด', U.int(low.length), '≤ Minimum Stock', 'alert', 'amber', '#/inventory?status=LOW') +
        stat('หมดสต๊อก', U.int(out.length), 'ยอด ≤ 0', 'x', 'red', '#/inventory?status=OUT') +
        '<button type="button" class="card stat db-names-go">' +
          '<div class="stat-top"><span>รวมตามชื่อสินค้า</span><span class="stat-ic">' + I('layers') + '</span></div>' +
          '<div class="stat-val">' + U.int(groups.length) + '</div><div class="stat-foot">ชื่อ + หน่วย · ไม่แยกรหัส</div></button>' +
        '</div>' +

        // การ์ดบริษัท: แสดงเฉพาะตอนดูทุกบริษัท (เลือกบริษัทแล้วไม่จำเป็น)
        (co !== 'ALL' ? '' : '<div class="db-cos">' + companies.map(function (c) {
          var ps = all.filter(function (p) { return p.company === c.code; });
          var se = d.series[c.code];
          var inT = se ? Number(se.inCount[last]) || 0 : 0, outT = se ? Number(se.outCount[last]) || 0 : 0;
          var lo = ps.filter(function (p) { return S.st(p) === 'LOW'; }).length;
          var ou = ps.filter(function (p) { return S.st(p) === 'OUT'; }).length;
          return '<div class="card co-card db-co' + (co === c.code ? ' on' : '') + (ps.length ? '' : ' empty') + '" data-co="' + c.code + '" role="button" tabindex="0" title="' + U.esc(c.name) + '">' +
            U.coLogo(c.code, 30) + '<div class="db-co-b"><div class="db-co-n"><b style="color:' + U.coColor(c.code) + '">' + c.code + '</b> ' + U.int(ps.length) + ' รายการ</div>' +
            '<div class="db-co-m">' + (ps.length
              ? '<span style="color:var(--success)">+' + U.int(inT) + '</span> <span style="color:var(--danger)">−' + U.int(outT) + '</span> วันนี้' +
                (lo ? ' · <span class="pill low">' + lo + '</span>' : '') + (ou ? ' <span class="pill out">' + ou + '</span>' : '')
              : 'ยังไม่มีสินค้า') + '</div></div></div>';
        }).join('') + '</div>');

      var CHARTS =
        '<div class="grid g-2 db-charts">' +
        card('chIO', 'รายการรับเข้า / ตัดออก — 14 วัน', 'จำนวนรายการต่อวัน · 30 วันรวม ' + U.int(txn30) + ' รายการ') +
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
        docMonthCard(d, co, coLabel) + convCard(d, co, coLabel) +
        '</div>';

      var LISTS =
        '<div class="grid g-main db-lists">' +
        '<div class="card db-alert"><div class="card-head"><div><h3 class="card-title">สินค้าใกล้หมด / หมดสต๊อก</h3><div class="card-sub">' + (alertN ? 'ใกล้หมด ' + U.int(low.length) + ' · หมด ' + U.int(out.length) + ' · ยอดน้อยสุดก่อน' : 'สต๊อกทุกรายการอยู่ในระดับปกติ') + '</div></div></div><div class="db-list">' +
        (low.length + out.length ? low.concat(out).sort(function (a, b) { return a.balance - b.balance; }).slice(0, 6).map(function (p) {
          return '<a class="list-row click" href="#/product/' + p.company + '/' + encodeURIComponent(p.code) + '">' + U.coLogo(p.company, 22) +
            '<div class="grow"><div class="t1">' + U.esc(p.name) + '</div><div class="t2"><span class="mono">' + U.esc(p.code) + '</span> · ' + p.company + '</div></div>' +
            '<div class="db-qty"><div class="num nowrap">' + U.qtyUnit(p.balance, p.unit) + '</div>' + U.pill(S.st(p)) + '</div></a>';
        }).join('') : '<div class="db-empty muted small">' + I('check') + ' ไม่มีสินค้าที่ต้องแจ้งเตือน</div>') + '</div></div>' +

        '<div class="db-side">' +
        '<div class="card"><div class="card-head"><div><h3 class="card-title">ความเคลื่อนไหวล่าสุด</h3></div>' +
        '<a class="btn sm" href="#/transactions">ทั้งหมด ' + I('chevronRight') + '</a></div><div class="db-list">' +
        (function () {
          var rec = (snap.recent || []).filter(function (t) { return co === 'ALL' || t.company === co; }).slice(0, 6);
          if (!rec.length) return '<div class="db-empty muted small">ยังไม่มีความเคลื่อนไหว</div>';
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

      bindNames(view, groups, products.length, coLabel);
      // กราฟแนวโน้มอยู่ท้ายหน้า → วาดเมื่อเลื่อนใกล้ถึง (หน้าแรกแสดงเร็วขึ้น)
      var chartData = { d: d, series: series, all: all, companies: companies, co: co }, io = null;
      var chEl = U.$('.db-charts', view);
      if (window.IntersectionObserver && chEl) {
        var fire = function () { if (!io) return; io.disconnect(); io = null; clearTimeout(chT); drawCharts(chartData); };
        io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) fire(); }, { rootMargin: '400px 0px' });
        var chT = setTimeout(fire, 2500);   // กันพลาด: ถ้ายังไม่ถูกเลื่อนถึง วาดหลังหน้าแรกแสดงเสร็จ
        io.observe(chEl);
      } else drawCharts(chartData);
      var stock = { low: low.length, out: out.length };
      var stopMods = mods(view, co, stock);
      var stopCal = App.calendar ? App.calendar.mount(U.$('#dbCal', view), 'ALL') : function () {};   // ปฏิทินรวมทุกบริษัทเสมอ (ไม่กรองตามบริษัทที่เลือก)
      var stopRoom = roomSection(U.$('#dbRoom', view), (d.shelf || []).filter(function (x) { return co === 'ALL' || x.company === co; }), coLabel);
      return function () { if (io) { io.disconnect(); io = null; } destroyCharts(); stopMods(); stopCal(); stopRoom(); };
    }
  };

  /* ===================== ห้องเก็บรักษาเมล็ด 3D ===================== */
  /**
   * รายการ Lot ที่มีที่เก็บเป็นรหัสชั้น + ช่องค้นหา + ภาพ 3D (โหลดไลบรารีเมื่อเลื่อนมาถึงส่วนนี้เท่านั้น)
   * แตะรายการ → กล้องเลื่อนไปที่กล่อง · แตะกล่องในภาพ → แสดงรายละเอียด
   */
  function roomSection(box, items, coLabel) {
    if (!box || !App.room3d) return function () {};
    var R3 = App.room3d, room = null, alive = true, io = null, q = '', picked = null;
    items = items.slice().sort(function (a, b) { return a.loc < b.loc ? -1 : a.loc > b.loc ? 1 : String(a.name).localeCompare(String(b.name), 'th'); });
    var nLoc = {}; items.forEach(function (x) { nLoc[x.loc] = 1; });
    box.innerHTML =
      '<div class="card-head"><div><h3 class="card-title">ตำแหน่งเมล็ดในห้องเก็บ</h3><div class="card-sub">' +
      (items.length ? U.int(items.length) + ' Lot · ' + U.int(Object.keys(nLoc).length) + ' ชั้น · ' : 'ยังไม่มี Lot ที่ระบุรหัสชั้น · ') + U.esc(coLabel) +
      ' · ที่เก็บระบุตอนรับเข้า (รหัสชั้น เช่น C2)</div></div></div>' +
      '<div class="r3-wrap"><div class="r3-stage"><div class="r3-msg muted small">' + (window.THREE ? '' : 'กำลังโหลดภาพ 3D…') + '</div></div>' +
      '<aside class="r3-side"><input class="input" type="search" id="r3Q" placeholder="ค้นหาสินค้า · Lot · รหัสชั้น" autocomplete="off" aria-label="ค้นหาตำแหน่งเมล็ด">' +
      '<div class="r3-info" id="r3Info" hidden></div><div class="r3-list" id="r3List"></div></aside></div>';
    var stage = box.querySelector('.r3-stage'), listEl = box.querySelector('#r3List'), infoEl = box.querySelector('#r3Info');

    function match(x) {
      if (!q) return true;
      var hay = U.norm([x.name, x.code, x.lot, x.loc, x.crop, x.variety, x.company].join(' '));
      return U.norm(q).split(/\s+/).every(function (w) { return hay.indexOf(w) >= 0; });
    }
    function drawList() {
      var rows = items.filter(match);
      listEl.innerHTML = rows.length ? rows.slice(0, 200).map(function (x) {
        var i = items.indexOf(x);
        return '<button type="button" class="r3-row' + (x === picked ? ' on' : '') + '" data-i="' + i + '"><span class="r3-loc mono">' + U.esc(x.loc) + '</span>' +
          '<span class="grow"><span class="t1">' + U.esc(x.name) + '</span><span class="t2">' + U.esc(x.company) + ' · Lot ' + U.esc(x.lot) +
          ([x.crop, x.variety].filter(Boolean).length ? ' · ' + U.esc([x.crop, x.variety].filter(Boolean).join(' ')) : '') + '</span></span>' +
          '<span class="num r3-q">' + U.qtyUnit(x.balance, x.unit) + '</span></button>';
      }).join('') : '<div class="db-empty muted small">' + (items.length ? 'ไม่พบ “' + U.esc(q) + '”' :
        'เมื่อรับเข้าเมล็ดแล้วกรอก “ที่เก็บ” เป็นรหัสชั้น (เช่น C2) กล่องจะขึ้นในห้อง 3D ที่นี่') + '</div>';
    }
    function info(x) {
      picked = x || null;
      if (!x) { infoEl.hidden = true; drawList(); return; }
      infoEl.hidden = false;
      infoEl.innerHTML = '<div class="r3-ih"><b class="mono r3-big">' + U.esc(x.loc) + '</b><button type="button" class="btn sm ghost" data-x aria-label="ปิด">' + I('x') + '</button></div>' +
        '<div class="muted small">' + U.esc(R3.describe(x.loc)) + '</div>' +
        '<div class="r3-it"><b>' + U.esc(x.name) + '</b><div class="muted small">' + U.esc(x.company + ' · ' + x.code + ' · Lot ' + x.lot) + '</div>' +
        ([x.crop, x.variety].filter(Boolean).length ? '<div class="small">' + U.esc([x.crop, x.variety].filter(Boolean).join(' · ')) + '</div>' : '') +
        '<div class="small">คงเหลือ <b class="num">' + U.qtyUnit(x.balance, x.unit) + '</b>' + (x.receivedDate ? ' · รับเข้า ' + U.date(x.receivedDate) : '') + '</div></div>' +
        '<a class="btn sm" href="#/product/' + encodeURIComponent(x.company) + '/' + encodeURIComponent(x.code) + '">ดูสินค้า ' + I('chevronRight') + '</a>';
      infoEl.querySelector('[data-x]').onclick = function () { if (room) room.focus(null); info(null); };
      drawList();
    }
    listEl.onclick = function (e) {
      var b = e.target.closest('.r3-row'); if (!b) return;
      var x = items[+b.getAttribute('data-i')];
      info(x); if (room) room.focus(x);
      if (window.matchMedia('(max-width:860px)').matches) stage.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    box.querySelector('#r3Q').oninput = function () {
      q = this.value.trim(); drawList();
      var rows = items.filter(match);
      if (q && rows.length === 1) { info(rows[0]); if (room) room.focus(rows[0]); }
    };
    drawList();

    function start() {
      if (room || !alive) return;
      R3.load().then(function () {
        if (!alive) return;
        try {
          room = R3.mount(stage, { items: items, color: U.coColor, onPick: function (x) { info(x); } });
          if (picked) room.focus(picked);
        } catch (e) { stage.innerHTML = '<div class="r3-msg muted small">เปิดภาพ 3D ไม่ได้ — เบราว์เซอร์นี้อาจไม่รองรับ WebGL</div>'; }
      }, function (e) { if (alive) stage.innerHTML = '<div class="r3-msg muted small">' + U.esc(e.message) + '</div>'; });
    }
    if (window.IntersectionObserver) {
      io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); io = null; start(); } }, { rootMargin: '200px 0px' });
      io.observe(stage);
    } else start();
    // กันพลาด: บางเบราว์เซอร์ไม่แจ้ง IntersectionObserver (เช่นแท็บอยู่เบื้องหลังตอนวาดหน้า) → ตรวจตอนเลื่อนหน้าด้วย
    function near() { var r = stage.getBoundingClientRect(); if (r.height && r.top < innerHeight + 200 && r.bottom > -200) { removeEventListener('scroll', near, true); start(); } }
    addEventListener('scroll', near, { passive: true, capture: true }); setTimeout(near, 600);
    return function () { alive = false; removeEventListener('scroll', near, true); if (io) io.disconnect(); if (room) room.destroy(); room = null; };
  }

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
    // ผลตรวจ 5 รายการล่าสุด (ใหม่สุดก่อน)
    var latest = rows.map(function (r, i) { return { r: r, i: i }; }).sort(function (a, b) {
      var x = a.r.date || '', y = b.r.date || '';
      return x < y ? 1 : x > y ? -1 : a.i - b.i;
    }).slice(0, 5).map(function (o) { return o.r; });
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
      '<div class="db-sub-t">ผลตรวจ 5 รายการล่าสุด</div><div class="db-list">' + latest.map(function (r) {
        var b = r.germ == null ? '' : r.germ >= G.GOOD ? 'good' : r.germ >= G.FAIR ? 'fair' : 'low';
        var dt = r.date ? U.date(r.date + 'T12:00:00+07:00') : (r.dateText || '');
        return '<a class="list-row click" href="#/germination"><div class="grow"><div class="t1">' + U.esc(r.crop || r.sp) + '</div><div class="t2">Lot <span class="mono">' + U.esc(r.lot || '–') + '</span>' + (dt ? ' · ' + U.esc(dt) : '') + '</div></div>' +
          '<span class="db-germ ' + b + ' num">' + (r.germ == null ? '–' : (Math.round(r.germ * 10) / 10) + '%') + '</span></a>';
      }).join('') + '</div>';
  }

  /** เติมการ์ดสรุป: แสดงข้อมูลในเครื่องทันที แล้วโหลดล่าสุดเบื้องหลัง */
  /** สรุปความงอกเดือนล่าสุด (ใช้ทั้งการ์ดและช่อง "วันนี้ในคลัง") */
  function germStats(g) {
    var G = App.germ, rows = (g && g.rows) || [];
    if (!rows.length) return null;
    var month = rows[0].sheet, inM = rows.filter(function (r) { return r.sheet === month; });
    var withG = inM.filter(function (r) { return r.germ != null; });
    return { month: month, n: inM.length, avg: withG.length ? withG.reduce(function (a, r) { return a + r.germ; }, 0) / withG.length : null,
      low: withG.filter(function (r) { return r.germ < G.FAIR; }).length };
  }
  /** ช่อง "วันนี้ในคลัง" + รายการ "ต้องดำเนินการ" จากทุกระบบ · s / g = null ระหว่างรอโหลด */
  function paintTop(view, co, stock, s, g, sErr) {
    var D = App.dispatch, mgr = D && D.isMgr && D.isMgr(), jobs = mgr ? '#/dispatch-board' : '#/dispatch-tasks';
    var x = s ? (co !== 'ALL' && s.byCompany[co] ? s.byCompany[co] : s.all) : null;
    var today = U.ymd(), in7 = U.addDays(today, 7), tmr = U.addDays(today, 1);
    var due = s ? (s.due || []).filter(function (t) { return co === 'ALL' || t.company === co; }) : [];
    var dueToday = due.filter(function (t) { return t.due === today; }).length;
    var due7 = due.filter(function (t) { return !t.overdue && t.due >= today && t.due <= in7; }).length;
    var dueSoon = due.filter(function (t) { return !t.overdue && t.due >= today && t.due <= tmr; }).length;
    if (x) {
      setTile(view, 'tPack', U.int(x.waiting), 'กำลังทำ ' + U.int(x.inprogress) + (x.problem ? ' · <span class="bad">ปัญหา ' + U.int(x.problem) + '</span>' : ''), x.waiting ? 'blue' : '');
      setTile(view, 'tDue', U.int(due7), (dueToday ? '<span class="bad">วันนี้ ' + U.int(dueToday) + '</span>' : 'วันนี้ 0') + (x.overdue ? ' · <span class="bad">เกิน ' + U.int(x.overdue) + '</span>' : ''), x.overdue || dueToday ? 'red hot' : due7 ? 'amber' : '');
    } else if (sErr) { setTile(view, 'tPack', '–', 'โหลดไม่ได้', ''); setTile(view, 'tDue', '–', 'โหลดไม่ได้', ''); }
    var gs = germStats(g);
    if (gs) setTile(view, 'tGerm', gs.avg == null ? '–' : (Math.round(gs.avg * 10) / 10) + '%', 'ตรวจ ' + U.int(gs.n) + ' lot' + (gs.low ? ' · <span class="bad">ต่ำ ' + U.int(gs.low) + '</span>' : ''), 'green');
    else if (g) setTile(view, 'tGerm', '–', 'ยังไม่มีผลตรวจ', '');

    var box = U.$('#dbAct', view); if (!box) return;
    var G = App.germ, items = [];
    function add(tone, icon, n, text, href) { if (n > 0) items.push('<a class="db-act-i ' + tone + '" href="' + href + '">' + I(icon) + '<b class="num">' + U.int(n) + '</b><span>' + text + '</span></a>'); }
    if (x) {
      add('red', 'clock', x.overdue, 'งานแพ็กเกินกำหนด', jobs);
      add('red', 'alert', x.problem, 'งานแพ็กพบปัญหา', jobs);
      add('amber', 'calendar', dueSoon, 'ต้องส่งวันนี้ / พรุ่งนี้', jobs);
      add('blue', 'users', co === 'ALL' ? s.pool : 0, 'งานรอคนรับ', '#/dispatch-tasks');
    }
    add('red', 'x', stock.out, 'สินค้าหมดสต๊อก', '#/inventory?status=OUT');
    add('amber', 'alert', stock.low, 'สินค้าใกล้หมด', '#/inventory?status=LOW');
    if (gs && G) add('amber', 'sprout', gs.low, 'Lot ความงอกต่ำกว่า ' + G.FAIR + '%', '#/germination');
    box.innerHTML = '<div class="db-act-h">' + I('bell') + '<h3 class="card-title">ต้องดำเนินการ</h3><span class="card-sub">' +
      (items.length ? U.int(items.length) + ' เรื่อง · แตะเพื่อเปิด' : 'ไม่มีเรื่องค้าง') + (s ? '' : ' · กำลังโหลดงานแพ็ก…') + '</span></div>' +
      (items.length ? '<div class="db-act-l">' + items.join('') + '</div>' : '<div class="db-act-ok">' + I('check') + ' ทุกอย่างเรียบร้อย</div>');
  }

  function mods(view, co, stock) {
    var alive = true;
    var dpBox = U.$('#dbDp', view), gtBox = U.$('#dbGt', view);
    var D = App.dispatch, lastS = null, lastG = null, sErr = false;
    function top() { if (alive) paintTop(view, co, stock, lastS, lastG, sErr); }
    function dp(force) {
      if (!D || !D.summary) { dpBox.classList.add('hidden'); sErr = true; top(); return; }
      var c = D.summaryCached();
      if (c) { drawDispatch(dpBox, c.data, co); lastS = c.data; }
      else dpBox.innerHTML = modHead('clipboard', 'blue', 'งานแพ็กสินค้า', 'กำลังโหลด…', '', '') + '<div class="skel" style="height:120px;border-radius:12px"></div>';
      top();
      D.summary(force).then(function (s) { if (alive) { drawDispatch(dpBox, s, co); lastS = s; top(); } }, function (e) {
        if (alive && !c) { sErr = true; top(); modErr(dpBox, 'งานแพ็กสินค้า', 'clipboard', 'โหลดสรุปงานแพ็กไม่ได้ — ' + e.message, function () { dp(true); }); }
      });
    }
    function gt(force) {
      var G = App.germ;
      if (!G) { gtBox.classList.add('hidden'); return; }
      var c = G.data();
      if (c) { drawGerm(gtBox, c); lastG = c; top(); }
      else gtBox.innerHTML = modHead('sprout', 'green', 'Germination test', 'กำลังโหลด…', '', '') + '<div class="skel" style="height:120px;border-radius:12px"></div>';
      if (!force && G.fresh()) return;
      G.load(force).then(function (d) { if (alive) { drawGerm(gtBox, d); lastG = d; top(); } }, function (e) {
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

    // 1) รายการต่อวัน 14 วัน (นับรายการ — เทียบกันได้ทุกหน่วย)
    var n = 14, days = d.days.slice(-n);
    var ioBox = document.getElementById('chIO');
    if (!sum(s.inCount.slice(-n)) && !sum(s.outCount.slice(-n))) {
      ioBox.parentNode.outerHTML = '<div class="db-empty muted small">ยังไม่มีรายการรับเข้า / ตัดออกใน 14 วันล่าสุด</div>';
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
    var cnt = function (st) { return cos.map(function (c) { return o.all.filter(function (p) { return p.company === c && S.st(p) === st; }).length; }); };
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

  }
})(window.App);
