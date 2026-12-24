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
      // เปิดเร็ว: แสดงข้อมูลสินค้าจาก snapshot ทันที แล้วค่อยเติมประวัติ/Lot จาก Backend
      if (cached) { data = { product: cached, history: [], lots: [], partial: true }; draw(); }
      load();

      function load() {
        App.api.call('getProduct', { company: company, code: code }).then(function (d) {
          if (!alive) return;
          data = d; draw();
        }).catch(function (e) {
          if (!alive) return;
          if (data && data.partial) return App.ui.toast('โหลดประวัติสินค้าไม่สำเร็จ: ' + e.message, 'err', 5000);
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
          '<button class="btn" id="pdEdit" title="แก้ไขชื่อ ประเภท รหัส หน่วย Minimum Stock (ต้องยืนยัน PIN)">' + I('edit') + ' แก้ไขรายละเอียด</button>' +
          '<button class="btn ghost pd-del" id="pdDelete" title="ลบสินค้า (ต้องกรอก PIN ทุกครั้ง)">' + I('trash') + ' ลบสินค้า</button>' +
          '</div></div>' +
          '<div class="pd-stock"><div class="muted small">Current Stock</div><div class="n' + (p.balance < 0 ? ' neg' : '') + '">' + U.num(p.balance) + '<span class="n-u">' + U.esc(p.unit) + '</span></div><div style="margin-top:8px">' + U.pill(p.stockStatus) + '</div></div></div>' +
          '<div class="info-grid">' +
          cell('Company', p.company + ' — ' + info.name) + cell('Product Code', '<span class="mono">' + U.esc(p.code) + '</span>', true) +
          cell('Category', S.categoryName(p.category)) + cell('Barcode', p.barcode ? '<span class="mono">' + U.esc(p.barcode) + '</span>' : '<span class="muted">ยังไม่มี</span>', true) +
          cell('Unit', p.unit) + cell('Minimum Stock', p.minEffective == null ? 'ไม่ได้กำหนด' : U.num(p.minEffective)) +
          cell('Stock Status', U.statusLabel[S.st(p)]) + cell('Opening Stock', U.num(p.opening)) +
          cell('รับเข้าทั้งหมด', '+' + U.num(p.totalIn)) + cell('ตัดออกทั้งหมด', '−' + U.num(p.totalOut)) +
          cell('Storage Location', p.location || '–') + cell('Product Status', p.status) +
          (p.company === 'PAR' ? cell('พ่อพันธุ์ / แม่พันธุ์', p.parentRole ? '<span class="par-chip">' + U.esc(App.ui.PARENT_ROLES[p.parentRole] || p.parentRole) + '</span>' : '<span style="color:var(--danger)">ยังไม่ระบุ — กดแก้ไขสินค้า</span>', true) +
            cell('ชนิดพืช / สายพันธุ์', [p.crop, p.variety].filter(Boolean).join(' · ') || '–') : '') +
          '</div></div>' +

          (data.partial ? '<div class="section-title">Stock by Lot · Transaction History</div><div class="card">' + App.ui.loading(4) + '</div>' :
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
                '<td data-m="meta">' + U.lotLabel(t) +
                  (t.origLot && t.origLot !== t.lot ? ' <span class="muted small" title="Lot No. เดิมตอนบันทึก">(เดิม ' + U.esc(t.origLot) + ')</span>' : '') +
                  (t.origCode && t.origCode !== t.code ? ' <span class="muted small" title="รหัสสินค้าเดิมตอนบันทึก">รหัสเดิม ' + U.esc(t.origCode) + '</span>' : '') + '</td>' +
                '<td data-m="right" class="r num" style="font-weight:700;color:' + (t.type === 'IN' ? 'var(--success)' : 'var(--danger)') + '">' + (t.type === 'IN' ? '+' : '−') + U.num(t.qty) + '</td>' +
                '<td data-m="meta" class="r num">คงเหลือ ' + U.num(t.after) + '</td>' +
                '<td data-m="meta">' + U.esc(t.operator) + '</td>' +
                '<td data-m="meta" class="muted">' + U.esc([t.ref, t.remark].filter(Boolean).join(' · ') || '–') + '</td>' +
                '<td data-m="hide" class="r">' + (canRev ? '<button class="btn sm ghost" data-rev="' + U.esc(t.id) + '" title="สร้างรายการย้อนกลับ">' + I('undo') + '</button>' : '') + '</td></tr>';
            }).join('') + '</tbody></table></div>'
            : App.ui.empty('ไม่มีประวัติการเคลื่อนไหว', 'ยอดคงเหลือเท่ากับ Opening Stock', 'history')) + '</div>');

        if (data.partial) {
          U.$('#pdEdit', view).onclick = U.$('#pdDelete', view).onclick = function () { App.ui.toast('กำลังโหลดข้อมูลล่าสุด…', 'info'); };
          return;
        }
        U.$('#hFrom', view).onchange = function () { hf.from = this.value; draw(); };
        U.$('#hTo', view).onchange = function () { hf.to = this.value; draw(); };
        U.$('#hType', view).value = hf.type;
        U.$('#hType', view).onchange = function () { hf.type = this.value; draw(); };
        U.$('#pdEdit', view).onclick = function () { editFlow(p); };
        U.$('#pdDelete', view).onclick = function () { deleteFlow(p); };
        U.$$('[data-lotrename]', view).forEach(function (b) {
          b.onclick = function () { editLot(p, (data.lots || [])[+b.getAttribute('data-lotrename')], true); };
        });
        U.$$('[data-rev]', view).forEach(function (b) {
          b.onclick = function () { App.pages.transactions.reverseFlow(data.history.filter(function (t) { return t.id === b.getAttribute('data-rev'); })[0], load); };
        });
        U.$$('[data-lotedit]', view).forEach(function (b) {
          b.onclick = function () { editLot(p, (data.lots || [])[+b.getAttribute('data-lotedit')]); };
        });
      }

      /**
       * แก้ไขรายละเอียดสินค้า (Staff / PIN) — ชื่อ ประเภท รหัส หน่วย Minimum Stock ที่เก็บ สถานะ
       * เปลี่ยนรหัส: Backend บันทึก Code_Changes แล้ว map ประวัติเดิมตอนอ่าน (ไม่แก้ไขแถวประวัติเดิม) · รหัสเดิมนำกลับมาใช้ไม่ได้
       */
      function editFlow(p) {
        App.ui.requirePermission('product.edit', 'กรอก PIN เพื่อแก้ไขรายละเอียดสินค้า').then(function (ok) {
          if (!ok || !alive) return;
          var busy = false, v = function (x) { return x == null ? '' : U.esc(String(x)); };
          var units = {};
          S.products('ALL').forEach(function (x) { if (x.unit) units[x.unit] = 1; });
          var cats = S.categories().filter(function (c) { return c.status !== 'INACTIVE' || c.code === p.category; });
          App.ui.modal({
            title: 'แก้ไขรายละเอียดสินค้า',
            subtitle: U.esc(p.company + ' · ' + p.code + ' · ' + p.name),
            wide: true, sticky: true,
            body: '<div class="form-grid c2">' +
              '<div class="field"><label for="peCode">รหัสสินค้า</label><input class="input mono" id="peCode" maxlength="40" value="' + v(p.code) + '" autocomplete="off"></div>' +
              '<div class="field"><label for="peCat">ชนิดสินค้า (Category)</label><select class="select" id="peCat">' +
                cats.map(function (c) { return '<option value="' + U.esc(c.code) + '"' + (c.code === p.category ? ' selected' : '') + '>' + U.esc(c.code + ' – ' + c.thaiName) + '</option>'; }).join('') + '</select></div>' +
              App.ui.parentFields('pe', p, p.company !== 'PAR') +
              '<div class="field full"><label for="peName">ชื่อสินค้า</label><input class="input" id="peName" maxlength="200" value="' + v(p.name) + '"></div>' +
              '<div class="field"><label for="peUnit">หน่วย</label><input class="input" id="peUnit" list="peDlUnit" maxlength="30" value="' + v(p.unit) + '"></div>' +
              '<div class="field"><label for="peMin">Minimum Stock</label><input class="input num" id="peMin" inputmode="decimal" maxlength="12" placeholder="ไม่กำหนด" value="' + v(p.minStock) + '"></div>' +
              '<div class="field"><label for="peLoc">ที่เก็บ</label><input class="input" id="peLoc" maxlength="80" value="' + v(p.location) + '"></div>' +
              '<div class="field"><label for="peStatus">สถานะสินค้า</label><select class="select" id="peStatus"><option value="ACTIVE">ACTIVE</option><option value="INACTIVE">INACTIVE</option></select></div>' +
              '<div class="field"><label for="peOp">ผู้แก้ไข <span class="req">*</span></label><input class="input" id="peOp" maxlength="100" value="' + U.esc(S.operator()) + '"></div>' +
              '<div class="field" id="peReasonF" hidden><label for="peReason">เหตุผลที่เปลี่ยนรหัส <span class="req">*</span></label><input class="input" id="peReason" maxlength="200" placeholder="เช่น รหัสพิมพ์ผิด / ปรับตามมาตรฐานใหม่"></div>' +
              '</div><div class="hint" style="margin-top:10px">' + I('shield') + ' Lot No. ชนิด สายพันธุ์ วันที่รับเข้า แก้ได้ที่ปุ่ม ' + I('edit') + ' ในตาราง Stock by Lot · การเปลี่ยนรหัสไม่แก้ไขประวัติเดิม (ระบบจับคู่รหัสเดิม → ใหม่ให้อัตโนมัติ) และรหัสเดิมจะนำกลับมาใช้ไม่ได้ · บันทึกผู้แก้ไขและเวลาใน Audit Log</div>' +
              '<datalist id="peDlUnit">' + Object.keys(units).sort().map(function (x) { return '<option value="' + U.esc(x) + '">'; }).join('') + '</datalist>',
            foot: '<button class="btn" data-close>ยกเลิก</button><button class="btn primary" id="peSave">' + I('check') + ' บันทึก</button>',
            onOpen: function (m) {
              var $ = function (s) { return m.el.querySelector(s); };
              $('#peStatus').value = p.status || 'ACTIVE';
              if (p.company === 'PAR') { $('#peCat').value = 'SEED'; $('#peCat').disabled = true; }
              U.$$('#peCrop, #peVariety', m.el).forEach(function (el) { el.addEventListener('input', function () { el.classList.remove('invalid'); }); });
              U.$$('input[name="peRole"]', m.el).forEach(function (r) { r.addEventListener('change', function () { $('#peRoleBox').classList.remove('invalid'); }); });
              $('#peCode').oninput = function () { $('#peReasonF').hidden = this.value.trim().toUpperCase() === String(p.code).toUpperCase(); };
              $('#peSave').onclick = function () {
                if (busy) return;
                var newCode = $('#peCode').value.trim(), op = $('#peOp').value.trim(), reason = $('#peReason').value.trim();
                var codeChanged = newCode.toUpperCase() !== String(p.code).toUpperCase();
                var minV = $('#peMin').value.trim();
                if (!$('#peName').value.trim()) return App.ui.toast('กรุณาระบุชื่อสินค้า', 'warn');
                if (!$('#peUnit').value.trim()) return App.ui.toast('กรุณาระบุหน่วย', 'warn');
                if (minV !== '' && !(Number(minV) >= 0)) return App.ui.toast('Minimum Stock ต้องเป็นตัวเลข ≥ 0', 'warn');
                if (!op) { $('#peOp').focus(); return App.ui.toast('กรุณาระบุชื่อผู้แก้ไข', 'warn'); }
                if (codeChanged && !reason) { $('#peReason').focus(); return App.ui.toast('กรุณาระบุเหตุผลที่เปลี่ยนรหัส', 'warn'); }
                S.operator(op);
                var body = {
                  token: S.token(), operator: op, company: p.company, code: p.code,
                  name: $('#peName').value.trim(), unit: $('#peUnit').value.trim(), category: $('#peCat').value,
                  minStock: minV, location: $('#peLoc').value.trim(), status: $('#peStatus').value
                };
                if (codeChanged) { body.newCode = newCode; body.reason = reason; }
                if (p.company === 'PAR') {
                  var pv = App.ui.readParent(m.el, 'pe'), perr = App.ui.checkParent(m.el, 'pe', pv);
                  if (perr) return App.ui.toast(perr, 'warn');
                  body.crop = pv.crop; body.variety = pv.variety; body.parentRole = pv.parentRole; body.category = 'SEED';
                }
                busy = true; App.ui.btnBusy($('#peSave'), true, 'กำลังบันทึก…');
                App.api.call('updateProduct', body).then(function (r) {
                  m.close(true);
                  var nc = (r && r.code) || p.code;
                  App.ui.toast(r && r.changes && r.changes.length ? 'บันทึกแล้ว: ' + r.changes.join(', ') : 'ไม่มีการเปลี่ยนแปลง', 'ok', 4000);
                  if (nc !== p.code) { alive = false; location.hash = '#/product/' + encodeURIComponent(p.company) + '/' + encodeURIComponent(nc); }
                  S.load(true).catch(function () {});
                }).catch(function (e) {
                  busy = false; App.ui.btnBusy($('#peSave'), false);
                  App.ui.toast(e.message, 'err', 5000);
                });
              };
            }
          });
        });
      }

      /**
       * ลบสินค้า: ระบุเหตุผล + ผู้ลบ → กรอก PIN ใหม่ทุกครั้ง (ตรวจที่ Backend ไม่ใช้ session เดิม)
       * Soft delete — ประวัติรายการเดิมยังอยู่ครบ
       */
      function deleteFlow(p) {
        var lots = (data.lots || []).filter(function (L) { return Math.abs(L.balance) > 1e-9 && L.lot; }).length;
        var warn = Math.abs(p.balance) > 1e-9;
        App.ui.modal({
          title: 'ลบสินค้า',
          subtitle: U.esc(p.company + ' · ' + p.code + ' · ' + p.name),
          sticky: true,
          body:
            '<div class="del-sum"><div><span class="k">ยอดคงเหลือ</span><b class="num' + (warn ? ' warn' : '') + '">' + U.num(p.balance) + ' ' + U.esc(p.unit) + '</b></div>' +
            '<div><span class="k">ประวัติรายการ</span><b class="num">' + U.num(p.txnCount || (data.history || []).length) + '</b></div>' +
            (lots ? '<div><span class="k">Lot คงเหลือ</span><b class="num">' + lots + '</b></div>' : '') + '</div>' +
            (warn ? '<div class="del-warn">' + I('alert') + '<span>สินค้านี้ยังมียอดคงเหลือ — หลังลบจะไม่แสดงในสต๊อกและรับเข้า/ตัดออกไม่ได้อีก</span></div>' : '') +
            '<div class="field"><label for="delReason">เหตุผลที่ลบ <span class="req">*</span></label><input class="input" id="delReason" maxlength="200" placeholder="เช่น สร้างซ้ำ / เลิกจำหน่าย / รหัสผิด"></div>' +
            '<div class="field"><label for="delOp">ผู้ลบ <span class="req">*</span></label><input class="input" id="delOp" maxlength="100" value="' + U.esc(S.operator()) + '"></div>' +
            '<div class="hint">' + I('shield') + ' ต้องกรอก PIN ทุกครั้งที่ลบ · ประวัติรายการเดิมถูกเก็บไว้ครบ · บันทึกผู้ลบ เวลา และเหตุผลใน Audit Log · ใช้รหัสนี้สร้างสินค้าใหม่ไม่ได้</div>',
          foot: '<button class="btn" data-close>ยกเลิก</button><button class="btn danger" id="delGo">' + I('trash') + ' กรอก PIN เพื่อลบ</button>',
          onOpen: function (m) {
            var $ = function (s) { return m.el.querySelector(s); };
            $('#delGo').onclick = function () {
              var reason = $('#delReason').value.trim(), op = $('#delOp').value.trim();
              if (!reason) { $('#delReason').focus(); return App.ui.toast('กรุณาระบุเหตุผลที่ลบ', 'warn'); }
              if (!op) { $('#delOp').focus(); return App.ui.toast('กรุณาระบุชื่อผู้ลบ', 'warn'); }
              S.operator(op);
              var requestId = U.uuid();
              m.close(false);
              App.ui.pin('ยืนยันการลบ ' + p.code + ' — ' + p.name, {
                title: 'กรอก PIN เพื่อลบสินค้า',
                submit: function (pin) {
                  return App.api.call('deleteProduct', {
                    pin: pin, clientId: S.getClientId(), company: p.company, code: p.code,
                    reason: reason, operator: op, requestId: requestId
                  });
                }
              }).then(function (r) {
                if (!r) return;
                App.ui.toast('ลบสินค้า ' + p.code + ' แล้ว — ประวัติเดิมยังเก็บไว้', 'ok', 4000);
                alive = false;
                location.hash = '#/inventory';
                S.load(true);
              });
            };
          }
        });
      }

      function qualityHtml(p, L) {
        var a = [], today = U.ymd();
        if (L.expiry) a.push('<span class="lq' + (L.expiry < today ? ' bad' : '') + '">' + (L.expiry < today ? 'หมดอายุแล้ว ' : 'หมดอายุ ') + U.date(L.expiry) + '</span>');
        if (L.germination != null && L.germination !== '') a.push('<span class="lq">' + (p.category === 'BIO' ? 'มีชีวิต ' : 'งอก ') + U.num(L.germination) + '%</span>');
        if (L.purity != null && L.purity !== '') a.push('<span class="lq">บริสุทธิ์ ' + U.num(L.purity) + '%</span>');
        if (L.moisture != null && L.moisture !== '') a.push('<span class="lq">ชื้น ' + U.num(L.moisture) + '%</span>');
        if (L.prodDate) a.push('<span class="lq">ผลิต ' + U.date(L.prodDate) + '</span>');
        if (L.prodPlace) a.push('<span class="lq">แหล่งผลิต ' + U.esc(L.prodPlace) + '</span>');
        if (L.location) a.push('<span class="lq">' + U.esc(L.location) + '</span>');
        return a.length ? '<span class="lq-row">' + a.join('') + '</span>' : '';
      }

      /**
       * แก้ไข Lot (Staff / Admin · PIN) — Lot No. · ชนิด · สายพันธุ์ · วันที่รับเข้า · ข้อมูลประจำ Lot
       * - ไม่แก้ไขแถวประวัติเดิม: เปลี่ยน Lot No. บันทึกใน Code_Changes (จับคู่ Lot เดิม → ใหม่ตอนอ่าน · Lot เดิมนำกลับมาใช้ไม่ได้ · ต้องระบุเหตุผล)
       *   ชนิด / สายพันธุ์ / วันที่รับเข้า เก็บเป็นค่าแก้ไขในทะเบียน Lot (ล้างช่อง = กลับไปใช้ค่าจากประวัติรับเข้า)
       * - ไม่กระทบยอดสต๊อก · บันทึกผู้แก้ไขและเวลาใน Audit Log
       */
      function editLot(p, L, focusLot) {
        if (!L || !L.lot) return;
        App.ui.requirePermission('lot.edit', 'กรอก PIN เพื่อแก้ไขข้อมูล Lot').then(function (ok) {
          if (!ok || !alive) return;
          var bio = p.category === 'BIO', busy = false;
          var v = function (x) { return x == null ? '' : U.esc(String(x)); };
          var meta = (S.snapshot && S.snapshot.lotMeta) || {};
          var fld = function (id, label, inner, cls) { return '<div class="field' + (cls ? ' ' + cls : '') + '"><label for="' + id + '">' + label + '</label>' + inner + '</div>'; };
          var pct = function (id, val) { return '<input class="input num" id="' + id + '" inputmode="decimal" maxlength="6" placeholder="0–100" value="' + v(val) + '">'; };
          var orig = function (k, val, fmt) { return (L.edited || []).indexOf(k) >= 0 ? '<div class="muted small" style="margin-top:3px">จากประวัติรับเข้า: ' + U.esc(fmt ? fmt(val) : val || '–') + '</div>' : ''; };
          var dl = function (id, list) { return '<datalist id="' + id + '">' + (list || []).map(function (x) { return '<option value="' + U.esc(x) + '">'; }).join('') + '</datalist>'; };
          App.ui.modal({
            title: 'แก้ไข Lot ' + L.lot,
            subtitle: U.esc(p.company + ' · ' + p.code + ' · ' + p.name) + ' · คงเหลือ ' + U.num(L.balance) + ' ' + U.esc(p.unit),
            wide: true, sticky: true,
            body: '<div class="form-grid c3">' +
              fld('leLot', 'Lot No. <span class="req">*</span>', '<input class="input mono" id="leLot" maxlength="40" value="' + v(L.lot) + '" autocomplete="off">') +
              fld('leCrop', 'ชนิด', '<input class="input" id="leCrop" list="leDlCrop" maxlength="80" value="' + v(L.crop) + '">' + orig('crop', L.origCrop)) +
              fld('leVariety', 'สายพันธุ์', '<input class="input" id="leVariety" list="leDlVar" maxlength="120" value="' + v(L.variety) + '">' + orig('variety', L.origVariety)) +
              fld('leRcv', 'วันที่รับเข้า', '<input class="input" id="leRcv" type="date" min="2000-01-01" max="' + U.ymd() + '" value="' + v(L.receivedDate) + '">' + orig('receivedDate', L.origReceivedDate, function (d) { return d ? U.date(d) : '–'; })) +
              '<div class="field full" id="leReasonF" hidden><label for="leReason">เหตุผลที่เปลี่ยน Lot No. <span class="req">*</span></label><input class="input" id="leReason" maxlength="200" placeholder="เช่น พิมพ์ Lot ผิด"></div>' +
              '</div><div class="section-title" style="margin:14px 0 6px">ข้อมูลประจำ Lot</div><div class="form-grid c3">' +
              fld('leExp', 'วันหมดอายุ / ตรวจซ้ำ', '<input class="input" id="leExp" type="date" min="2000-01-01" value="' + v(L.expiry) + '">') +
              fld('leGerm', bio ? 'ความมีชีวิต (Viability) %' : 'ความงอก %', pct('leGerm', L.germination)) +
              fld('lePurity', 'ความบริสุทธิ์ %', pct('lePurity', L.purity)) +
              fld('leMoist', 'ความชื้น %', pct('leMoist', L.moisture)) +
              fld('leSupplier', 'ผู้ผลิต / แหล่งที่มา', '<input class="input" id="leSupplier" list="leDlSup" maxlength="120" value="' + v(L.supplier) + '">') +
              fld('leLoc', 'ที่เก็บ (รหัสชั้น / คลัง)', App.room3d.locInput('leLoc', L.location, 'leDlLoc', '', L.pack), 'full') +
              fld('leProdDate', 'วันที่ผลิต' + (p.company === 'PAR' ? ' <span class="req">*</span>' : ''), '<input class="input" id="leProdDate" type="date" min="1990-01-01" max="' + U.ymd() + '" value="' + v(L.prodDate) + '">') +
              fld('leProdPlace', 'สถานที่ผลิต' + (p.company === 'PAR' ? ' <span class="req">*</span>' : ''), '<input class="input" id="leProdPlace" maxlength="120" value="' + v(L.prodPlace) + '">') +
              fld('leOp', 'ผู้แก้ไข <span class="req">*</span>', '<input class="input" id="leOp" maxlength="100" value="' + U.esc(S.operator()) + '">') +
              fld('leNote', 'หมายเหตุ Lot', '<input class="input" id="leNote" maxlength="500" value="' + v(L.note) + '">', 'full') +
              '</div><div class="hint" style="margin-top:10px">' + I('shield') + ' ไม่กระทบยอดสต๊อก และไม่แก้ไขแถวประวัติเดิม — ชนิด / สายพันธุ์ / วันที่รับเข้า ที่แก้จะแสดงแทนค่าจากประวัติ (ล้างช่องเพื่อกลับไปใช้ค่าเดิม) · เปลี่ยน Lot No. แล้วประวัติจะแสดง "เดิม …" กำกับ และ Lot เดิมนำกลับมาใช้ไม่ได้ · บันทึกผู้แก้ไขและเวลาใน Audit Log</div>' +
              dl('leDlCrop', meta.crops) + dl('leDlVar', meta.varieties) + dl('leDlSup', meta.suppliers) + dl('leDlLoc', meta.locations),
            foot: '<button class="btn" data-close>ยกเลิก</button><button class="btn primary" id="leSave">' + I('check') + ' บันทึก</button>',
            onOpen: function (m) {
              var $ = function (s) { return m.el.querySelector(s); };
              var lotChanged = function () { var nl = $('#leLot').value.trim(); return !!nl && nl !== L.lot; };
              $('#leLot').oninput = function () { $('#leReasonF').hidden = !lotChanged(); };
              if (focusLot) setTimeout(function () { $('#leLot').focus(); $('#leLot').select(); }, 50);
              $('#leSave').onclick = function () {
                if (busy) return;
                var nl = $('#leLot').value.trim(), reason = $('#leReason').value.trim(), op = $('#leOp').value.trim();
                var info = {
                  expiry: $('#leExp').value.trim(), germination: $('#leGerm').value.trim(), purity: $('#lePurity').value.trim(), moisture: $('#leMoist').value.trim(),
                  supplier: $('#leSupplier').value.trim(), location: $('#leLoc').value.trim(), pack: $('#leLocPack').value, note: $('#leNote').value.trim(),
                  prodDate: $('#leProdDate').value.trim(), prodPlace: $('#leProdPlace').value.trim()
                };
                if (!nl) { $('#leLot').focus(); return App.ui.toast('กรุณาระบุ Lot No.', 'warn'); }
                if (lotChanged() && !reason) { $('#leReason').focus(); return App.ui.toast('กรุณาระบุเหตุผลที่เปลี่ยน Lot No.', 'warn'); }
                if (!op) { $('#leOp').focus(); return App.ui.toast('กรุณาระบุชื่อผู้แก้ไข', 'warn'); }
                if (p.company === 'PAR' && (!info.prodDate || !info.prodPlace)) return App.ui.toast('Lot พ่อแม่พันธุ์ต้องระบุวันที่ผลิตและสถานที่ผลิต', 'warn');
                var bad = ['germination', 'purity', 'moisture'].filter(function (k) { var n = Number(info[k]); return info[k] !== '' && !(n >= 0 && n <= 100); })[0];
                if (bad) return App.ui.toast('เปอร์เซ็นต์ต้องอยู่ระหว่าง 0–100', 'warn');
                var rcv = $('#leRcv').value.trim();
                if (rcv && rcv > U.ymd()) return App.ui.toast('วันที่รับเข้าต้องไม่เป็นวันในอนาคต', 'warn');
                S.operator(op);
                busy = true; App.ui.btnBusy($('#leSave'), true, 'กำลังบันทึก…');
                // เปลี่ยน Lot No. ก่อน (ถ้าไม่ผ่าน จะยังไม่มีอะไรถูกบันทึก) แล้วบันทึกข้อมูลอื่นที่ Lot ใหม่
                var step = lotChanged()
                  ? App.api.call('renameLot', { token: S.token(), operator: op, company: p.company, code: p.code, lot: L.lot, newLot: nl, reason: reason })
                  : Promise.resolve(null);
                step.then(function (r) {
                  var lot = r ? (r.lot || nl) : L.lot;
                  return App.api.call('updateLot', {
                    token: S.token(), company: p.company, code: p.code, lot: lot, info: info, operator: op,
                    crop: $('#leCrop').value.trim(), variety: $('#leVariety').value.trim(), receivedDate: rcv
                  }).then(function () { return lot; }, function (e) {
                    if (r) { e.message = 'เปลี่ยน Lot No. เป็น ' + lot + ' แล้ว แต่บันทึกข้อมูลอื่นไม่สำเร็จ: ' + e.message; }
                    throw e;
                  });
                }).then(function (lot) {
                  App.ui.toast('บันทึก Lot ' + lot + ' แล้ว' + (lot !== L.lot ? ' (เดิม ' + L.lot + ')' : ''), 'ok', 4000);
                  m.close(true);
                  load();
                }).catch(function (e) {
                  busy = false; App.ui.btnBusy($('#leSave'), false);
                  App.ui.toast(e.message, 'err', 6000);
                  if (/Lot No\. เป็น .* แล้ว/.test(e.message)) { m.close(true); load(); }
                });
              };
            }
          });
        });
      }

      /** ป้ายกำกับค่าที่แก้ไขแล้ว (ค่าเดิมจากประวัติรับเข้าแสดงใน tooltip) */
      function edMark(L, keys) {
        var e = (L.edited || []).filter(function (k) { return keys.indexOf(k) >= 0; });
        if (!e.length) return '';
        var was = e.map(function (k) { return k === 'receivedDate' ? (L.origReceivedDate ? U.date(L.origReceivedDate) : '–') : (k === 'crop' ? L.origCrop : L.origVariety) || '–'; }).join(' · ');
        return ' <span class="muted small" title="ค่าจากประวัติรับเข้า: ' + U.esc(was) + '">(แก้ไขแล้ว)</span>';
      }

      function lotsSection(p, lots) {
        var live = lots.filter(function (L) { return Math.abs(L.balance) > 1e-9; });
        var empty = lots.length - live.length;
        return '<div class="section-title">Stock by Lot <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:500">· ' + live.length + ' Lot คงเหลือ' + (empty ? ' · หมดแล้ว ' + empty : '') + '</span></div>' +
          '<div class="card">' + (live.length ? '<div class="table-wrap"><table class="t cards lot-table"><thead><tr><th>Lot No.</th><th>ชนิด · สายพันธุ์</th><th>วันที่รับเข้า</th><th>คุณภาพ / หมดอายุ</th><th class="r">รับเข้า</th><th class="r">ตัดออก</th><th class="r">คงเหลือ</th><th></th></tr></thead><tbody>' +
            live.map(function (L) {
              var ix = lots.indexOf(L);
              return '<tr><td data-m="title">' + U.lotLabel(L, true) + '</td>' +
                '<td data-m="meta">' + U.esc([L.crop, L.variety].filter(Boolean).join(' · ') || '–') + edMark(L, ['crop', 'variety']) + '</td>' +
                '<td data-m="meta" class="nowrap">' + (L.receivedDate ? 'รับเข้า ' + U.date(L.receivedDate) : '–') + edMark(L, ['receivedDate']) + '</td>' +
                '<td data-m="meta">' + (qualityHtml(p, L) || '<span class="muted">–</span>') + '</td>' +
                '<td data-m="hide" class="r num">' + U.num(L.opening + L.inQty) + '</td><td data-m="hide" class="r num">' + U.num(L.outQty) + '</td>' +
                '<td data-m="right" class="r num">' + U.qtyUnit(L.balance, p.unit) + '</td>' +
                '<td data-m="acts" class="r nowrap">' + (L.lot ? '<button class="btn sm" data-lotedit="' + ix + '" title="แก้ไข Lot No. ชนิด สายพันธุ์ วันที่รับเข้า และข้อมูล Lot">' + I('tag') + ' ข้อมูล Lot</button> ' +
                  '<button class="btn sm ghost" data-lotrename="' + ix + '" title="แก้ไข Lot (Lot No. ชนิด สายพันธุ์ วันที่รับเข้า)">' + I('edit') + '</button> ' : '') +
                (L.balance > 0 ? '<a class="btn sm" href="#/stock-out?company=' + p.company + '&code=' + encodeURIComponent(p.code) + '&lot=' + encodeURIComponent(L.lot) + '">' + I('out') + ' ตัด</a>' : '') + '</td></tr>';
            }).join('') + '</tbody></table></div>'
            : App.ui.empty('ยังไม่มี Lot คงเหลือ', 'รับสินค้าเข้าพร้อมระบุ Lot No. เพื่อติดตามสต๊อกแยกตาม Lot', 'layers')) + '</div>';
      }

      function cell(k, v, html) { return '<div><div class="k">' + k + '</div><div class="v">' + (html ? v : U.esc(v)) + '</div></div>'; }

      var off = S.on('data', function () { if (alive && data) load(); });
      return function () { alive = false; off(); };
    }
  };
})(window.App);
