/* Product detail + movement history */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon, S = App.store;

  App.pages.product = {
    title: 'Product Detail',
    render: function (view, params) {
      var company = params.company, code = params.code;
      var data = null, hf = { from: '', to: '', type: 'ALL' }, alive = true;
      var cached = S.product(company, code);

      view.innerHTML = '<a class="back-link" href="#/inventory">' + I('chevronLeft') + ' รายการสินค้า</a><div id="pdBody">' + App.ui.loading(8) + '</div>';
      load();

      function load() {
        App.api.call('getProduct', { company: company, code: code }).then(function (d) {
          if (!alive) return;
          data = d; draw();
        }).catch(function (e) {
          if (!alive) return;
          U.$('#pdBody', view).innerHTML = App.ui.errorBox(e, 'pdRetry');
          var r = U.$('#pdRetry', view); if (r) r.onclick = load;
        });
      }

      function draw() {
        var p = data.product, info = S.companyInfo(p.company);
        var history = data.history.filter(function (t) {
          if (hf.type !== 'ALL' && t.type !== hf.type) return false;
          if (hf.from && t.day < hf.from) return false;
          if (hf.to && t.day > hf.to) return false;
          return true;
        });
        var reversed = {};
        data.history.forEach(function (t) { if (t.relatedId) reversed[t.relatedId] = t.id; });

        U.$('#pdBody', view).innerHTML =
          '<div class="card" style="margin-top:12px">' +
          '<div class="pd-hero"><div style="min-width:0;flex:1">' +
          '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' + U.coLogo(p.company, 28) + '<b style="color:' + U.coColor(p.company) + '">' + p.company + '</b><span class="muted">' + U.esc(info.name) + ' · ' + U.esc(info.thaiName) + '</span></div>' +
          '<h1>' + U.esc(p.name) + '</h1><div class="mono muted">' + U.esc(p.code) + '</div>' +
          '<div class="actions" style="margin-top:16px">' +
          '<a class="btn success" href="#/stock-in?company=' + p.company + '&code=' + encodeURIComponent(p.code) + '">' + I('in') + ' รับเข้า</a>' +
          '<a class="btn danger" href="#/stock-out?company=' + p.company + '&code=' + encodeURIComponent(p.code) + '">' + I('out') + ' ตัดสต๊อก</a>' +
          (!p.barcode ? '<button class="btn" id="pdBarcode">' + I('barcode') + ' ลงทะเบียน Barcode</button>' : '') +
          '</div></div>' +
          '<div class="pd-stock"><div class="muted small">Current Stock</div><div class="n">' + U.num(p.balance) + '</div><div class="muted">' + U.esc(p.unit) + '</div><div style="margin-top:8px">' + U.pill(p.stockStatus) + '</div></div></div>' +
          '<div class="info-grid">' +
          cell('Company', p.company + ' — ' + info.name) + cell('Product Code', '<span class="mono">' + U.esc(p.code) + '</span>', true) +
          cell('Category', S.categoryName(p.category)) + cell('Barcode', p.barcode ? '<span class="mono">' + U.esc(p.barcode) + '</span>' : '<span class="muted">ยังไม่มี</span>', true) +
          cell('Unit', p.unit) + cell('Minimum Stock', p.minEffective == null ? 'ไม่ได้กำหนด' : U.num(p.minEffective)) +
          cell('Stock Status', U.statusLabel[p.stockStatus]) + cell('Opening Stock', U.num(p.opening)) +
          cell('รับเข้าทั้งหมด', '+' + U.num(p.totalIn)) + cell('ตัดออกทั้งหมด', '−' + U.num(p.totalOut)) +
          cell('Storage Location', p.location || '–') + cell('Product Status', p.status) +
          '</div></div>' +

          lotsSection(p, data.lots || []) +

          '<div class="section-title">Transaction History</div>' +
          '<div class="card"><div class="toolbar">' +
          '<label class="muted small">จาก</label><input class="input" type="date" id="hFrom" value="' + hf.from + '">' +
          '<label class="muted small">ถึง</label><input class="input" type="date" id="hTo" value="' + hf.to + '">' +
          '<select class="select" id="hType"><option value="ALL">ทุกประเภท</option><option value="IN">รับเข้า (IN)</option><option value="OUT">ตัดออก (OUT)</option></select>' +
          '<span class="muted small" style="margin-left:auto">' + history.length + ' รายการ · บริษัท ' + p.company + '</span></div>' +
          (history.length ? '<div class="table-wrap"><table class="t cards"><thead><tr><th>Date</th><th>Transaction ID</th><th>Type</th><th>Lot</th><th class="r">Quantity</th><th class="r">Balance After</th><th>Operator</th><th>Remark</th><th></th></tr></thead><tbody>' +
            history.map(function (t) {
              var canRev = !t.relatedId && !reversed[t.id];
              return '<tr>' +
                '<td data-m="meta" class="nowrap">' + U.dateTime(t.ts) + '</td>' +
                '<td data-m="title" class="mono nowrap">' + U.esc(t.id) + (t.relatedId ? ' <span class="pill neutral nodot">ย้อนกลับ ' + U.esc(t.relatedId) + '</span>' : '') + (reversed[t.id] ? ' <span class="pill neutral nodot">ถูกกลับรายการ</span>' : '') + '</td>' +
                '<td data-m="hide"><span class="type ' + t.type + '">' + t.type + '</span></td>' +
                '<td data-m="meta">' + U.lotLabel(t) + '</td>' +
                '<td data-m="right" class="r num" style="font-weight:700;color:' + (t.type === 'IN' ? 'var(--success)' : 'var(--danger)') + '">' + (t.type === 'IN' ? '+' : '−') + U.num(t.qty) + '</td>' +
                '<td data-m="meta" class="r num">คงเหลือ ' + U.num(t.after) + '</td>' +
                '<td data-m="meta">' + U.esc(t.operator) + '</td>' +
                '<td data-m="meta" class="muted">' + U.esc([t.ref, t.remark].filter(Boolean).join(' · ') || '–') + '</td>' +
                '<td data-m="hide" class="r">' + (canRev ? '<button class="btn sm ghost" data-rev="' + U.esc(t.id) + '" title="สร้างรายการย้อนกลับ">' + I('undo') + '</button>' : '') + '</td></tr>';
            }).join('') + '</tbody></table></div>'
            : App.ui.empty('ไม่มีประวัติการเคลื่อนไหว', 'ยอดคงเหลือเท่ากับ Opening Stock', 'history')) + '</div>';

        U.$('#hFrom', view).onchange = function () { hf.from = this.value; draw(); };
        U.$('#hTo', view).onchange = function () { hf.to = this.value; draw(); };
        U.$('#hType', view).value = hf.type;
        U.$('#hType', view).onchange = function () { hf.type = this.value; draw(); };
        var bc = U.$('#pdBarcode', view);
        if (bc) bc.onclick = function () { App.pages.scanner.registerFlow(p, null, function () { load(); }); };
        U.$$('[data-rev]', view).forEach(function (b) {
          b.onclick = function () { App.pages.transactions.reverseFlow(data.history.filter(function (t) { return t.id === b.getAttribute('data-rev'); })[0], load); };
        });
      }

      function lotsSection(p, lots) {
        var live = lots.filter(function (L) { return Math.abs(L.balance) > 1e-9; });
        var empty = lots.length - live.length;
        return '<div class="section-title">Stock by Lot <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:500">· ' + live.length + ' Lot คงเหลือ' + (empty ? ' · หมดแล้ว ' + empty : '') + '</span></div>' +
          '<div class="card">' + (live.length ? '<div class="table-wrap"><table class="t cards"><thead><tr><th>Lot No.</th><th>ชนิด</th><th>สายพันธุ์</th><th>วันที่รับเข้า</th><th class="r">รับเข้า</th><th class="r">ตัดออก</th><th class="r">คงเหลือ</th><th></th></tr></thead><tbody>' +
            live.map(function (L) {
              return '<tr><td data-m="title">' + U.lotLabel(L, true) + '</td>' +
                '<td data-m="meta">' + U.esc(L.crop || '–') + '</td><td data-m="meta">' + U.esc(L.variety || '–') + '</td>' +
                '<td data-m="meta" class="nowrap">' + (L.receivedDate ? U.date(L.receivedDate) : '–') + '</td>' +
                '<td data-m="hide" class="r num">' + U.num(L.opening + L.inQty) + '</td><td data-m="hide" class="r num">' + U.num(L.outQty) + '</td>' +
                '<td data-m="right" class="r num"><b style="color:' + (L.balance < 0 ? 'var(--danger)' : 'inherit') + '">' + U.num(L.balance) + '</b> <span class="muted small">' + U.esc(p.unit) + '</span></td>' +
                '<td data-m="hide" class="r">' + (L.balance > 0 ? '<a class="btn sm" href="#/stock-out?company=' + p.company + '&code=' + encodeURIComponent(p.code) + '&lot=' + encodeURIComponent(L.lot) + '">' + I('out') + ' ตัด</a>' : '') + '</td></tr>';
            }).join('') + '</tbody></table></div>'
            : App.ui.empty('ยังไม่มี Lot คงเหลือ', 'รับสินค้าเข้าพร้อมระบุ Lot No. เพื่อติดตามสต๊อกแยกตาม Lot', 'layers')) + '</div>';
      }

      function cell(k, v, html) { return '<div><div class="k">' + k + '</div><div class="v">' + (html ? v : U.esc(v)) + '</div></div>'; }

      var off = S.on('data', function () { if (alive && data) load(); });
      return function () { alive = false; off(); };
    }
  };
})(window.App);
