/* Transaction History — append-only audit trail */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon, S = App.store;
  var f = { q: '', type: 'ALL', doc: 'ALL', from: '', to: '' };

  App.pages.transactions = {
    title: 'Transactions',
    render: function (view, params) {
      var rows = null, alive = true, reqSeq = 0;
      if (params.type) f.type = params.type;
      if (params.q != null) { f.q = String(params.q); f.type = 'ALL'; f.doc = 'ALL'; }
      if (params.range === 'today') { f.from = f.to = U.ymd(); }
      if (!f.from && !f.to) { f.from = U.addDays(U.ymd(), -29); f.to = U.ymd(); }

      view.innerHTML =
        '<div class="page-head tx-head"><div><h1>ความเคลื่อนไหวสต๊อก</h1><div class="sub" id="txSub">Transaction History · บันทึกแบบ Append-only แก้ไขด้วยรายการย้อนกลับเท่านั้น</div></div>' +
        '<div class="actions"><button class="btn" data-exp="csv">' + I('download') + ' CSV</button><button class="btn" data-exp="xlsx">' + I('sheet') + ' Excel</button></div></div>' +
        '<div class="card"><div class="toolbar tx-tools">' +
        '<div class="grow">' + I('search') + '<input class="input" id="txQ" type="search" placeholder="ค้นหา รหัสเอกสาร, รหัส/ชื่อสินค้า, ลูกค้า/ผู้จำหน่าย, ผู้ดำเนินการ" value="' + U.esc(f.q) + '" autocomplete="off"></div>' +
        '<select class="select" id="txType"><option value="ALL">ทุกประเภท</option><option value="IN">รับเข้า (IN)</option><option value="OUT">ตัดออก (OUT)</option></select>' +
        '<select class="select" id="txDoc">' + App.ui.docOptions(null, 'ทุกวัตถุประสงค์') + '</select>' +
        '<input class="input" type="date" id="txFrom" value="' + f.from + '" aria-label="ตั้งแต่วันที่">' +
        '<input class="input" type="date" id="txTo" value="' + f.to + '" aria-label="ถึงวันที่">' +
        '</div><div id="txBody">' + App.ui.loading(6) + '</div></div>';

      U.$('#txType', view).value = f.type;
      U.$('#txDoc', view).value = f.doc === 'ALL' ? '' : f.doc;   // ตัวเลือก "ทุกวัตถุประสงค์" มีค่าว่าง

      function load() {
        var my = ++reqSeq;
        U.$('#txBody', view).innerHTML = App.ui.loading(6);
        App.api.call('getTransactions', { company: S.company, type: f.type, from: f.from, to: f.to, limit: 5000 }).then(function (d) {
          if (!alive || my !== reqSeq) return;
          rows = d.rows; draw();
          if (d.total > d.rows.length) App.ui.toast('แสดง ' + d.rows.length + ' จาก ' + d.total + ' รายการ — กรุณาจำกัดช่วงวันที่', 'warn');
        }).catch(function (e) {
          if (!alive) return;
          U.$('#txBody', view).innerHTML = App.ui.errorBox(e, 'txRetry');
          U.$('#txRetry', view).onclick = load;
        });
      }

      function visible() {
        var q = f.q.toLowerCase();
        return rows.filter(function (t) {
          if (f.doc !== 'ALL' && t.docType !== f.doc) return false;
          return !q || [t.id, t.code, t.name, t.operator, t.ref, t.lot, t.crop, t.variety, t.docType, t.docNo, t.partnerCode, t.partnerName, t.salesPerson].join(' ').toLowerCase().indexOf(q) >= 0;
        });
      }

      function draw() {
        var list = visible();
        var inQ = 0, outQ = 0;
        list.forEach(function (t) { if (t.type === 'IN') inQ += t.qty; else outQ += t.qty; });
        U.$('#txSub', view).innerHTML = (S.company === 'ALL' ? 'ทุกบริษัท' : U.esc(S.company)) + ' · ' + U.int(list.length) + ' รายการ · <span style="color:var(--success)">รับเข้า +' + U.num(inQ) + '</span> · <span style="color:var(--danger)">ตัดออก −' + U.num(outQ) + '</span>';
        if (!list.length) { U.$('#txBody', view).innerHTML = App.ui.empty('ไม่พบรายการ', 'ลองเปลี่ยนช่วงวันที่หรือเงื่อนไขการค้นหา', 'history'); return; }
        if (phone.matches) return drawPhone(list);
        U.$('#txBody', view).innerHTML = '<div class="table-wrap"><table class="t cards"><thead><tr><th>Date &amp; Time</th><th>Transaction ID</th><th>Company</th><th>Product Code</th><th>Product Name</th><th>Lot</th><th>Type</th><th class="r">Quantity</th><th>Doc / Partner</th><th>Operator</th></tr></thead><tbody>' +
          list.slice(0, 1000).map(function (t, i) {
            return '<tr class="click" data-i="' + i + '">' +
              '<td data-m="meta" class="nowrap">' + U.dateTime(t.ts) + '</td>' +
              '<td data-m="meta" class="mono nowrap">' + U.esc(t.id) + (t.relatedId ? ' ' + I('undo') : '') + (t.att ? ' <span class="tx-att" title="มีไฟล์แนบ ' + t.att + ' ไฟล์">' + I('clip') + '</span>' : '') + '</td>' +
              '<td data-m="hide">' + U.coBadge(t.company) + '</td>' +
              '<td data-m="hide" class="mono">' + U.esc(t.code) + '</td>' +
              '<td data-m="title" class="t-name">' + U.esc(t.name) + '</td>' +
              '<td data-m="meta">' + U.lotLabel(t) + '</td>' +
              '<td data-m="hide"><span class="type ' + t.type + '">' + t.type + '</span></td>' +
              '<td data-m="right" class="r num" style="font-weight:700;color:' + (t.type === 'IN' ? 'var(--success)' : 'var(--danger)') + '">' + U.qtyUnit(t.qty, t.unit, t.type === 'IN' ? '+' : '−') + '</td>' +
              '<td data-m="meta">' + (t.ref || t.docType ? App.ui.docBadge(t) + (t.ref && t.ref !== t.docNo ? ' <span class="mono">' + U.esc(t.ref) + '</span>' : '') : '') + (t.partnerName ? ' · ' + U.esc(t.partnerName) : '') + '</td>' +
              '<td data-m="meta">' + U.esc(t.company) + ' · ' + U.esc(t.operator) + '</td></tr>';
          }).join('') + '</tbody></table></div>' +
          (list.length > 1000 ? '<div class="t-foot">แสดง 1,000 รายการแรก — ใช้ Export เพื่อดูทั้งหมด</div>' : '');
        U.$('#txBody tbody', view).onclick = function (e) {
          var tr = e.target.closest('tr[data-i]'); if (tr) App.pages.transactions.detail(list[+tr.getAttribute('data-i')], load);
        };
      }

      /* มือถือ: รายการแบบกระชับ — บรรทัดแรก ชื่อสินค้า + จำนวน (สำคัญสุด) · บรรทัดสอง Lot / เอกสาร / คู่ค้า · บรรทัดเล็ก วันเวลา บริษัท ผู้ทำ รหัส */
      var phone = window.matchMedia('(max-width: 640px)');
      function drawPhone(list) {
        var body = U.$('#txBody', view);
        body.innerHTML = '<div class="txm-list">' + list.slice(0, 1000).map(function (t, i) {
          var IN = t.type === 'IN';
          var doc = (t.ref || t.docType ? App.ui.docBadge(t) + (t.ref && t.ref !== t.docNo ? ' <span class="mono">' + U.esc(t.ref) + '</span>' : '') : '');
          var tags = [U.lotLabel(t), doc, t.partnerName ? '<span class="txm-partner">' + U.esc(t.partnerName) + '</span>' : ''].filter(Boolean).join('');
          return '<button type="button" class="txm ' + t.type + '" data-i="' + i + '">' +
            '<span class="txm-top"><span class="txm-name">' + U.esc(t.name) + '</span>' +
              '<span class="txm-q num">' + U.qtyUnit(t.qty, t.unit, IN ? '+' : '−') + '</span></span>' +
            (tags ? '<span class="txm-tags">' + tags + '</span>' : '') +
            '<span class="txm-meta">' + U.dateTime(t.ts) + ' · ' + U.esc(t.company) + ' · ' + U.esc(t.operator) +
              '<span class="txm-id mono">' + U.esc(t.id) + (t.relatedId ? ' ' + I('undo') : '') + (t.att ? ' ' + I('clip') : '') + '</span></span>' +
            '</button>';
        }).join('') + '</div>' + (list.length > 1000 ? '<div class="t-foot">แสดง 1,000 รายการแรก — ใช้ Export เพื่อดูทั้งหมด</div>' : '');
        U.$('.txm-list', body).onclick = function (e) {
          var b = e.target.closest('.txm[data-i]'); if (b) App.pages.transactions.detail(list[+b.getAttribute('data-i')], load);
        };
      }
      var onBp = function () { if (alive && rows) draw(); };   // หมุนจอ/ปรับขนาด ข้ามจุด 640px → วาดรูปแบบที่ตรงกัน
      phone.addEventListener ? phone.addEventListener('change', onBp) : phone.addListener(onBp);

      U.$('#txQ', view).addEventListener('input', U.debounce(function () { f.q = this.value.trim(); if (rows) draw(); }, 80));
      U.$('#txType', view).onchange = function () { f.type = this.value; load(); };
      U.$('#txDoc', view).onchange = function () { f.doc = this.value || 'ALL'; if (rows) draw(); };
      U.$('#txFrom', view).onchange = function () { f.from = this.value; load(); };
      U.$('#txTo', view).onchange = function () { f.to = this.value; load(); };
      U.$$('[data-exp]', view).forEach(function (b) {
        b.onclick = function () {
          if (!rows) return;
          App.exporter.table(b.getAttribute('data-exp'), 'Transaction History Report (' + (f.from || '…') + ' ถึง ' + (f.to || '…') + ')',
            ['Date & Time', 'Transaction ID', 'Company', 'Product Code', 'Product Name', 'Type', 'Quantity', 'Unit', 'Lot No.', 'Crop / Type', 'Variety', 'Received Date', 'Balance Before', 'Balance After', 'Doc Type', 'Reference No.', 'Customer / Supplier Code', 'Customer / Supplier', 'Sales Person', 'Operator', 'Remark', 'Related Txn ID'],
            visible().map(function (t) { return [U.dateTime(t.ts), t.id, t.company, t.code, t.name, t.type, t.qty, t.unit, t.lot, t.crop, t.variety, t.receivedDate, t.before, t.after, t.docNo || t.docType, t.ref, t.partnerCode, t.partnerName, t.salesPerson || '', t.operator, t.remark, t.relatedId]; }),
            'transactions', 2);
        };
      });
      load();
      var off = S.on('data', function () { if (alive) load(); });
      return function () { alive = false; off(); phone.removeEventListener ? phone.removeEventListener('change', onBp) : phone.removeListener(onBp); };
    },

    detail: function (t, reload) {
      App.ui.modal({
        title: 'รายละเอียดรายการ', subtitle: '<span class="mono">' + U.esc(t.id) + '</span>',
        body: '<div class="kv">' +
          '<div class="k">วันที่และเวลา</div><div class="v">' + U.dateTime(t.ts) + '</div>' +
          '<div class="k">ประเภท</div><div class="v"><span class="type ' + t.type + '">' + (t.type === 'IN' ? 'IN · รับเข้า' : 'OUT · ตัดออก') + '</span></div>' +
          '<div class="k">บริษัท</div><div class="v">' + U.esc(t.company + ' — ' + S.companyInfo(t.company).name) + '</div>' +
          '<div class="k">สินค้า</div><div class="v">' + U.esc(t.name) + '<div class="muted small mono">' + U.esc(t.code) + '</div></div>' +
          '<div class="k">Lot No.</div><div class="v">' + U.lotLabel(t, true) + (t.lotAfter != null ? ' <span class="muted small">· คงเหลือใน Lot ' + U.num(t.lotAfter) + '</span>' : '') + '</div>' +
          (t.crop || t.variety ? '<div class="k">ชนิด / สายพันธุ์</div><div class="v">' + U.esc([t.crop, t.variety].filter(Boolean).join(' · ')) + '</div>' : '') +
          (t.receivedDate ? '<div class="k">วันที่รับเข้า</div><div class="v">' + U.date(t.receivedDate) + '</div>' : '') +
          '<div class="k">จำนวน</div><div class="v num">' + (t.type === 'IN' ? '+' : '−') + U.num(t.qty) + ' ' + U.esc(t.unit) + '</div>' +
          '<div class="k">ยอดก่อน → หลัง</div><div class="v num">' + U.num(t.before) + ' → ' + U.num(t.after) + '</div>' +
          '<div class="k">' + (t.docType ? 'รหัสเอกสาร' : 'เอกสารอ้างอิง') + '</div><div class="v">' + (t.docType ? App.ui.docBadge(t) + ' ' : '') + (t.docType && t.ref === t.docNo ? '' : '<span class="mono">' + U.esc(t.ref || '–') + '</span>') +
            (t.docType ? '<div class="muted small">' + U.esc(t.docType === 'PI' && t.type === 'IN' ? 'รับเข้าจากการปรับเปลี่ยนสินค้า (PD-PI)' : ((App.ui.docType(t.docType) || {}).name || '')) + '</div>' : '') + '</div>' +
          (t.partnerName ? '<div class="k">' + App.ui.partnerKindLabel(App.ui.partnerKindOf(t)) + '</div><div class="v">' + U.esc(t.partnerName) + (t.partnerCode ? '<div class="muted small mono">' + U.esc(t.partnerCode) + '</div>' : '') + '</div>' : '') +
          (t.salesPerson ? '<div class="k">พนักงานขาย</div><div class="v">' + U.esc(t.salesPerson) + '</div>' : '') +
          '<div class="k">ผู้ดำเนินการ</div><div class="v">' + U.esc(t.operator) + ' <span class="muted small">(' + U.esc(t.role || '-') + ')</span></div>' +
          '<div class="k">หมายเหตุ</div><div class="v">' + U.esc(t.remark || '–') + '</div>' +
          (t.relatedId ? '<div class="k">ย้อนกลับรายการ</div><div class="v mono">' + U.esc(t.relatedId) + '</div>' : '') +
          '</div>' +
          (t.att ? '<div class="att-detail" id="tdAtt"><div class="muted small">' + I('clip') + ' ไฟล์แนบของออเดอร์ ' + t.att + ' ไฟล์</div>' +
            '<div class="muted small" style="padding:8px 0"><span class="spinner" style="display:inline-block;vertical-align:-3px"></span> กำลังโหลด…</div></div>' : ''),
        foot: '<a class="btn" href="#/product/' + t.company + '/' + encodeURIComponent(t.code) + '" data-close>ดูสินค้า</a>' +
          (!t.relatedId ? '<button class="btn" id="tdRev">' + I('undo') + ' กลับรายการ</button>' : '') +
          '<button class="btn primary" data-close>ปิด</button>',
        onOpen: function (m) {
          var b = U.$('#tdRev', m.el);
          if (b) b.onclick = function () { m.close(); App.pages.transactions.reverseFlow(t, reload); };
          var box = U.$('#tdAtt', m.el);
          if (box) App.api.call('getTransaction', { id: t.id }).then(function (d) {
            var list = d.attachments || [];
            box.innerHTML = '<div class="muted small">' + I('clip') + ' ไฟล์แนบของออเดอร์ ' + list.length + ' ไฟล์ · กดเพื่อเปิด (ต้องยืนยัน PIN)</div>' + App.ui.attGrid(list);
            App.ui.bindAttGrid(box, list);
          }).catch(function (e) { box.innerHTML = '<div class="muted small" style="color:var(--danger)">โหลดไฟล์แนบไม่สำเร็จ: ' + U.esc(e.message) + '</div>'; });
        }
      });
    },

    /** สร้างรายการย้อนกลับ (ไม่แก้ไขรายการเดิม) */
    reverseFlow: function (t, reload) {
      if (!t) return;
      App.ui.requirePermission('txn.reverse', 'กรอก PIN เพื่อกลับรายการ').then(function (ok) {
        if (!ok) return;
        var rid = U.uuid();
        App.ui.modal({
          title: 'กลับรายการ (Reversal)', subtitle: 'ระบบจะสร้างรายการ ' + (t.type === 'IN' ? 'OUT' : 'IN') + ' ใหม่ที่อ้างอิง ' + U.esc(t.id) + ' — รายการเดิมจะไม่ถูกลบหรือแก้ไข',
          body: '<div class="alert warn" style="margin-bottom:14px">' + I('alert') + '<div>' + U.esc(t.name) + ' · ' + (t.type === 'IN' ? '+' : '−') + U.num(t.qty) + ' ' + U.esc(t.unit) + '</div></div>' +
            '<div class="field"><label>เหตุผล <span class="req">*</span></label><input class="input" id="rvReason" maxlength="200" placeholder="เช่น คีย์จำนวนผิด" autofocus></div>' +
            '<div class="field" style="margin-top:12px"><label>ผู้ดำเนินการ <span class="req">*</span></label><input class="input" id="rvOp" maxlength="100" value="' + U.esc(S.operator()) + '"></div>',
          foot: '<button class="btn" data-close>ยกเลิก</button><button class="btn danger" id="rvOk">ยืนยันกลับรายการ</button>',
          onOpen: function (m) {
            U.$('#rvOk', m.el).onclick = function () {
              var reason = U.$('#rvReason', m.el).value.trim(), op = U.$('#rvOp', m.el).value.trim();
              if (!reason || !op) return App.ui.toast('กรุณากรอกเหตุผลและผู้ดำเนินการ', 'warn');
              var btn = this; App.ui.btnBusy(btn, true);
              App.api.call('reverseTransaction', { token: S.token(), txnId: t.id, reason: reason, operator: op, requestId: rid }).then(function (r) {
                m.close(); App.ui.toast('สร้างรายการย้อนกลับ ' + r.txn.id + ' แล้ว', 'ok');
                S.load(false).catch(function () {}); reload && reload();
              }).catch(function (e) { App.ui.btnBusy(btn, false); App.ui.toast(e.message, 'err', 6000); });
            };
          }
        });
      });
    }
  };
})(window.App);
