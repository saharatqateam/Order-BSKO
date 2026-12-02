/* Inventory list — instant search, filters, sort, export */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon, S = App.store;
  var PAGE = 100;
  var f = { q: '', category: 'ALL', status: 'ALL', pstatus: 'ACTIVE', sort: 'code', limit: PAGE };

  function filtered() {
    var list = f.q ? S.search(f.q) : S.products().slice();
    list = list.filter(function (p) {
      if (f.category !== 'ALL' && (p.category || '') !== (f.category === 'NONE' ? '' : f.category)) return false;
      if (f.pstatus !== 'ALL' && p.status !== f.pstatus) return false;
      if (f.status === 'ALERT') return p.stockStatus !== 'IN';
      if (f.status !== 'ALL' && p.stockStatus !== f.status) return false;
      return true;
    });
    var cmp = {
      code: function (a, b) { return a.company.localeCompare(b.company) || a.code.localeCompare(b.code); },
      name: function (a, b) { return a.name.localeCompare(b.name, 'th'); },
      stockAsc: function (a, b) { return a.balance - b.balance; },
      stockDesc: function (a, b) { return b.balance - a.balance; }
    }[f.sort];
    if (!f.q || f.sort !== 'code') list.sort(cmp);
    return list;
  }

  App.pages.inventory = {
    title: 'Inventory',
    render: function (view, params) {
      if (params.status) f.status = params.status;
      if (params.q != null) f.q = params.q;
      f.limit = PAGE;
      var cats = S.categories();

      view.innerHTML =
        '<div class="page-head"><div><h1>รายการสินค้า</h1><div class="sub" id="invSub"></div></div>' +
        '<div class="actions"><button class="btn primary" id="invNew">' + I('plus') + ' สินค้าใหม่</button><button class="btn" data-exp="csv">' + I('download') + ' CSV</button><button class="btn" data-exp="xlsx">' + I('sheet') + ' Excel</button></div></div>' +
        '<div class="card">' +
        '<div class="toolbar">' +
        '<div class="grow">' + I('search') + '<input class="input" id="invQ" type="search" placeholder="ค้นหา Product Code, ชื่อสินค้า หรือ Barcode" value="' + U.esc(f.q) + '" autocomplete="off"></div>' +
        '<select class="select" id="invCat" aria-label="ประเภทสินค้า"><option value="ALL">ทุกประเภท</option>' +
        cats.map(function (c) { return '<option value="' + c.code + '">' + U.esc(c.code + ' – ' + c.thaiName) + '</option>'; }).join('') + '<option value="NONE">ยังไม่ระบุประเภท</option></select>' +
        '<select class="select" id="invPs" aria-label="สถานะสินค้า"><option value="ACTIVE">สินค้าที่ใช้งาน</option><option value="INACTIVE">ปิดใช้งาน</option><option value="ALL">ทั้งหมด</option></select>' +
        '<select class="select" id="invSort" aria-label="เรียงลำดับ"><option value="code">เรียงตามรหัส</option><option value="name">เรียงตามชื่อ</option><option value="stockAsc">คงเหลือ น้อย → มาก</option><option value="stockDesc">คงเหลือ มาก → น้อย</option></select>' +
        '</div>' +
        '<div class="toolbar" style="padding-top:12px;padding-bottom:12px">' +
        '<button class="chip" data-st="ALL">ทั้งหมด</button><button class="chip" data-st="IN">In Stock</button>' +
        '<button class="chip amber" data-st="LOW">' + I('alert') + ' ใกล้หมด</button><button class="chip red" data-st="OUT">หมดสต๊อก</button>' +
        '</div>' +
        '<div class="table-wrap"><table class="t cards"><thead><tr><th>No.</th><th>Company</th><th>Product Code</th><th>Product Name</th><th>Category</th><th>Unit</th><th class="r sortable" id="thStock">Current Stock ↕</th><th>Status</th></tr></thead><tbody id="invBody"></tbody></table></div>' +
        '<div class="t-foot" id="invFoot"></div></div>';

      var q = U.$('#invQ', view);
      U.$('#invCat', view).value = f.category;
      U.$('#invPs', view).value = f.pstatus;
      U.$('#invSort', view).value = f.sort;

      function draw() {
        var list = filtered();
        U.$$('[data-st]', view).forEach(function (c) { c.classList.toggle('on', c.getAttribute('data-st') === f.status || (f.status === 'ALERT' && c.getAttribute('data-st') === 'LOW')); });
        U.$('#invSub', view).textContent = (S.company === 'ALL' ? 'ทุกบริษัท' : S.company + ' · ' + S.companyInfo(S.company).name) + ' · พบ ' + U.int(list.length) + ' รายการ';
        var body = U.$('#invBody', view);
        if (!list.length) {
          body.innerHTML = '<tr><td colspan="8">' + App.ui.empty('ไม่พบสินค้า', f.q ? 'ลองค้นหาด้วยคำอื่น หรือสแกน Barcode' : 'ไม่มีสินค้าตามเงื่อนไขที่เลือก', 'search') + '</td></tr>';
          U.$('#invFoot', view).innerHTML = '';
          return;
        }
        body.innerHTML = list.slice(0, f.limit).map(function (p, i) {
          return '<tr class="click" data-co="' + p.company + '" data-code="' + U.esc(p.code) + '">' +
            '<td data-m="hide" class="muted num">' + (i + 1) + '</td>' +
            '<td data-m="hide">' + U.coBadge(p.company) + '</td>' +
            '<td data-m="meta" class="mono nowrap"><span class="mobile-co">' + p.company + ' · </span>' + U.esc(p.code) + '</td>' +
            '<td data-m="title" class="t-name">' + U.esc(p.name) + (p.status !== 'ACTIVE' ? ' <span class="pill neutral nodot">ปิดใช้งาน</span>' : '') + '</td>' +
            '<td data-m="hide" class="cat-tag">' + U.esc(p.category || '–') + '</td>' +
            '<td data-m="hide">' + U.esc(p.unit) + '</td>' +
            '<td data-m="right" class="r num"><b style="font-size:15px">' + U.num(p.balance) + '</b><span class="muted small only-m"> ' + U.esc(p.unit) + '</span><div class="only-m" style="margin-top:4px">' + U.pill(p.stockStatus) + '</div></td>' +
            '<td data-m="hide">' + U.pill(p.stockStatus) + '</td></tr>';
        }).join('');
        U.$('#invFoot', view).innerHTML = '<span>แสดง ' + U.int(Math.min(f.limit, list.length)) + ' จาก ' + U.int(list.length) + ' รายการ</span>' +
          (list.length > f.limit ? '<button class="btn sm" id="invMore">แสดงเพิ่ม</button>' : '');
        var more = U.$('#invMore', view);
        if (more) more.onclick = function () { f.limit += PAGE * 2; draw(); };
      }

      q.addEventListener('input', U.debounce(function () { f.q = q.value.trim(); f.limit = PAGE; draw(); }, 80));
      U.$('#invCat', view).onchange = function () { f.category = this.value; draw(); };
      U.$('#invPs', view).onchange = function () { f.pstatus = this.value; draw(); };
      U.$('#invSort', view).onchange = function () { f.sort = this.value; draw(); };
      U.$('#thStock', view).onclick = function () { f.sort = f.sort === 'stockAsc' ? 'stockDesc' : 'stockAsc'; U.$('#invSort', view).value = f.sort; draw(); };
      U.$$('[data-st]', view).forEach(function (c) { c.onclick = function () { f.status = c.getAttribute('data-st'); draw(); }; });
      U.$('#invBody', view).addEventListener('click', function (e) {
        var tr = e.target.closest('tr[data-co]'); if (!tr) return;
        location.hash = '#/product/' + tr.getAttribute('data-co') + '/' + encodeURIComponent(tr.getAttribute('data-code'));
      });
      U.$('#invNew', view).onclick = function () {
        App.ui.createProduct({ code: (U.$('#invQ', view).value || '').trim().replace(/\s/g, '') }).then(function (np) {
          if (!np) return;
          App.ui.confirm({ title: 'เพิ่มสินค้า ' + np.code + ' แล้ว', body: '<div>' + U.esc(np.name) + '</div><div class="muted small" style="margin-top:6px">ยอดเริ่มต้น 0 ' + U.esc(np.unit) + ' — ต้องการรับสินค้าเข้าพร้อมระบุ Lot ตอนนี้เลยหรือไม่?</div>', okText: 'รับเข้าตอนนี้', okClass: 'success', cancelText: 'ภายหลัง' })
            .then(function (go) { if (go) location.hash = '#/stock-in?company=' + np.company + '&code=' + encodeURIComponent(np.code); });
        });
      };
      U.$$('[data-exp]', view).forEach(function (b) {
        b.onclick = function () {
          var list = filtered();
          App.exporter.table(b.getAttribute('data-exp'), 'Inventory Balance (รายการสินค้าคงเหลือ)',
            ['No.', 'Company', 'Product Code', 'Product Name', 'Category', 'Unit', 'Barcode', 'Current Stock', 'Minimum Stock', 'Status'],
            list.map(function (p, i) { return [i + 1, p.company, p.code, p.name, p.category, p.unit, p.barcode, p.balance, p.minEffective == null ? '' : p.minEffective, U.statusLabel[p.stockStatus]]; }),
            'inventory', 1);
        };
      });
      draw();
      if (window.matchMedia('(pointer:fine)').matches) q.focus();
    }
  };
})(window.App);
