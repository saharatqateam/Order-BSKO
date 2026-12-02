/* Stock In / Stock Out — guided 3-step flow with confirm, idempotent submit */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon, S = App.store;

  function make(mode) {
    var IN = mode === 'IN';
    var perm = IN ? 'stock.in' : 'stock.out';
    var T = IN
      ? { title: 'รับสินค้าเข้า', en: 'Stock In', verb: 'รับเข้า', btn: 'success', icon: 'in', sign: '+' }
      : { title: 'ตัดสต๊อกสินค้า', en: 'Stock Out', verb: 'ตัดออก', btn: 'danger', icon: 'out', sign: '−' };

    return {
      title: T.en,
      render: function (view, params) {
        var st = {
          company: params.company || (S.company !== 'ALL' ? S.company : ''),
          product: null, balance: null, loadingBal: false,
          requestId: U.uuid(), busy: false, done: null
        };
        var alive = true;

        function head() {
          return '<div class="page-head"><div><h1>' + T.title + '</h1><div class="sub">' + T.en + ' · บันทึกลง Google Sheets ทันที และคำนวณยอดคงเหลือใหม่อัตโนมัติ</div></div>' +
            '<div class="actions"><a class="btn" href="#/' + (IN ? 'stock-out' : 'stock-in') + '">' + I(IN ? 'out' : 'in') + ' ไป' + (IN ? 'ตัดสต๊อก' : 'รับเข้า') + '</a></div></div>';
        }

        function renderLocked() {
          view.innerHTML = head() + '<div class="card locked"><div class="ei">' + I('lock') + '</div>' +
            '<h2 style="margin:0 0 6px;letter-spacing:-.02em">ต้องยืนยันสิทธิ์ก่อนทำรายการ</h2>' +
            '<div class="muted" style="max-width:420px;margin:0 auto 20px">โหมด Viewer ดูสต๊อกได้อย่างเดียว การ' + T.verb + 'สินค้าต้องกรอก PIN ของผู้มีสิทธิ์ทำรายการ ระบบจะตรวจสอบที่เซิร์ฟเวอร์</div>' +
            '<button class="btn primary lg" id="mvUnlock">' + I('unlock') + ' กรอก PIN</button></div>';
          U.$('#mvUnlock', view).onclick = askPin;
        }

        function askPin() {
          App.ui.requirePermission(perm, 'กรอก PIN เพื่อ' + T.verb + 'สินค้า').then(function (ok) { if (alive && ok) render(); });
        }

        function render() {
          if (!S.can(perm)) { renderLocked(); return; }
          if (st.done) { renderDone(); return; }
          var companies = S.companies().filter(function (c) { return c.status === 'ACTIVE'; });
          view.innerHTML = head() +
            '<div class="mv-grid"><div class="card">' +
            // Step 1
            '<div class="step' + (st.company ? ' done' : '') + '"><div class="step-n">' + (st.company ? I('check') : '1') + '</div><div class="step-body">' +
            '<div class="step-title">เลือกบริษัทเจ้าของสินค้า <span style="color:var(--danger)">*</span></div>' +
            '<div class="segmented" style="display:inline-flex;flex-wrap:wrap" id="mvCo">' + companies.map(function (c) {
              return '<button type="button" data-co="' + c.code + '" class="' + (st.company === c.code ? 'on' : '') + '">' + c.code + '</button>';
            }).join('') + '</div>' +
            (st.company ? '<div class="muted small">' + U.esc(S.companyInfo(st.company).name + ' · ' + S.companyInfo(st.company).thaiName) + '</div>' : '') +
            '</div></div>' +
            // Step 2
            '<div class="step' + (st.product ? ' done' : '') + '"><div class="step-n">' + (st.product ? I('check') : '2') + '</div><div class="step-body">' +
            '<div class="step-title">ค้นหาสินค้า</div>' +
            (st.product ? productCard() :
              '<div style="display:flex;gap:8px"><div class="prod-pick" style="flex:1"><input class="input" id="mvSearch" placeholder="' + (st.company ? 'พิมพ์ชื่อ รหัสสินค้า หรือ Barcode' : 'เลือกบริษัทก่อน') + '" ' + (st.company ? '' : 'disabled') + ' autocomplete="off">' +
              '<div class="dropdown hidden" id="mvDrop"></div></div>' +
              '<button class="btn" id="mvScan" ' + (st.company ? '' : 'disabled') + ' style="height:44px">' + I('scan') + '<span class="hide-s"> สแกน</span></button></div>') +
            '</div></div>' +
            // Step 3
            '<div class="step"><div class="step-n">3</div><div class="step-body"><div class="step-title">รายละเอียดการ' + T.verb + '</div>' +
            '<div class="form-grid">' +
            '<div class="field full"><label for="mvQty">จำนวนที่' + T.verb + ' <span class="req">*</span></label>' +
            '<input class="input xl num" id="mvQty" type="text" inputmode="decimal" placeholder="0" autocomplete="off" ' + (st.product ? '' : 'disabled') + '>' +
            '<div class="hint" id="mvQtyHint">' + (st.product ? 'หน่วย: ' + U.esc(st.product.unit) : 'เลือกสินค้าก่อน') + '</div></div>' +
            '<div class="field"><label for="mvOp">' + (IN ? 'ผู้รับสินค้า (Operator)' : 'ผู้เบิก / ผู้ดำเนินการ') + ' <span class="req">*</span></label><input class="input" id="mvOp" maxlength="100" value="' + U.esc(S.operator()) + '" placeholder="ชื่อ-นามสกุล"></div>' +
            '<div class="field"><label for="mvRef">เลขที่เอกสารอ้างอิง</label><input class="input" id="mvRef" maxlength="100" placeholder="' + (IN ? 'เช่น PO / ใบส่งของ' : 'เช่น ใบเบิก / SO') + '"></div>' +
            (IN ? '' :
              '<div class="field"><label for="mvPurpose">วัตถุประสงค์การเบิก <span class="req">*</span></label><select class="select input" id="mvPurpose"><option value="">— เลือก —</option>' +
              APP_CONFIG.STOCK_OUT_PURPOSES.map(function (x) { return '<option>' + U.esc(x) + '</option>'; }).join('') + '</select></div>' +
              '<div class="field hidden" id="mvPurposeOtherWrap"><label for="mvPurposeOther">ระบุวัตถุประสงค์ <span class="req">*</span></label><input class="input" id="mvPurposeOther" maxlength="100"></div>') +
            '<div class="field full"><label for="mvRemark">หมายเหตุ</label><textarea class="input" id="mvRemark" maxlength="500" rows="2" placeholder="ถ้ามี"></textarea></div>' +
            '</div></div></div>' +
            '</div>' +
            // Summary
            '<div class="card card-pad summary-card" id="mvSummary"></div></div>';

          bind();
          summary();
        }

        function productCard() {
          var p = st.product;
          return '<div class="prod-card">' + U.coBadge(p.company) +
            '<div class="grow"><div class="nm">' + U.esc(p.name) + '</div><div class="muted small mono">' + U.esc(p.code) + (p.barcode ? ' · ' + U.esc(p.barcode) : '') + ' · ' + U.esc(p.category || '-') + '</div>' +
            '<button class="btn sm ghost" id="mvChange" style="margin-top:6px;padding-left:0">' + I('refresh') + ' เปลี่ยนสินค้า</button></div>' +
            '<div class="bal"><div class="muted small">คงเหลือปัจจุบัน</div><div class="n">' + (st.loadingBal ? '<span class="spinner" style="display:inline-block"></span>' : U.num(st.balance)) + '</div><div class="muted small">' + U.esc(p.unit) + '</div></div></div>';
        }

        function qtyVal() {
          var el = U.$('#mvQty', view); if (!el) return null;
          var v = el.value.replace(/,/g, '').trim();
          if (!v) return null;
          var n = Number(v);
          return isFinite(n) ? n : NaN;
        }

        function summary() {
          var box = U.$('#mvSummary', view); if (!box) return;
          var q = qtyVal(), p = st.product, bal = st.balance;
          var valid = q != null && !isNaN(q) && q > 0;
          var after = p && bal != null && valid ? Math.round((IN ? bal + q : bal - q) * 10000) / 10000 : null;
          var over = !IN && after != null && after < 0;
          var qEl = U.$('#mvQty', view);
          if (qEl) qEl.classList.toggle('invalid', (q != null && !valid) || over);
          var hint = U.$('#mvQtyHint', view);
          if (hint && p) hint.innerHTML = over ? '<span style="color:var(--danger);font-weight:600">จำนวนเกินยอดคงเหลือ (' + U.num(bal) + ' ' + U.esc(p.unit) + ')</span>' : 'หน่วย: ' + U.esc(p.unit) + (IN ? '' : ' · เบิกได้สูงสุด ' + U.num(Math.max(0, bal || 0)));
          box.innerHTML = '<h3 class="card-title" style="margin-bottom:8px">สรุปรายการ</h3>' +
            '<div class="row"><span class="muted">ประเภท</span><span class="type ' + mode + '">' + T.en.toUpperCase() + '</span></div>' +
            '<div class="row"><span class="muted">บริษัท</span><b>' + (st.company || '–') + '</b></div>' +
            '<div class="row"><span class="muted">สินค้า</span><b style="text-align:right">' + (p ? U.esc(p.name) : '–') + '</b></div>' +
            '<div class="row"><span class="muted">คงเหลือปัจจุบัน</span><b class="num">' + (p && bal != null ? U.num(bal) : '–') + '</b></div>' +
            '<div class="row"><span class="muted">จำนวน' + T.verb + '</span><b class="num" style="color:' + (IN ? 'var(--success)' : 'var(--danger)') + '">' + (valid ? T.sign + U.num(q) : '–') + '</b></div>' +
            '<div style="padding:16px 0 18px"><div class="muted small">คงเหลือหลังทำรายการ</div><div class="after num" style="color:' + (over ? 'var(--danger)' : 'var(--text)') + '">' + (after != null ? U.num(after) : '–') + ' <span class="muted" style="font-size:14px;font-weight:500">' + (p ? U.esc(p.unit) : '') + '</span></div></div>' +
            '<button class="btn ' + T.btn + ' lg block" id="mvSubmit" ' + (p && valid && !over && !st.loadingBal ? '' : 'disabled') + '>' + I(T.icon) + ' ยืนยัน ' + T.en + '</button>' +
            '<div class="muted small" style="margin-top:12px;display:flex;gap:6px">' + I('shield') + '<span>ผู้ทำรายการ: ' + U.esc(S.role()) + ' · ทุกรายการถูกบันทึกพร้อมเวลาและผู้ดำเนินการ ไม่สามารถแก้ไขย้อนหลังได้</span></div>';
          U.$('#mvSubmit', view).onclick = submit;
        }

        function bind() {
          U.$$('#mvCo button', view).forEach(function (b) {
            b.onclick = function () {
              var c = b.getAttribute('data-co');
              if (st.company !== c) { st.company = c; st.product = null; st.balance = null; }
              render();
              var s = U.$('#mvSearch', view); if (s) s.focus();
            };
          });
          var search = U.$('#mvSearch', view);
          if (search) {
            App.ui.productSearch(search, U.$('#mvDrop', view), {
              company: function () { return st.company; }, limit: 8,
              onPick: pickProduct,
              onEnter: function (v) {
                var m = S.findExact(v, st.company);
                if (m.length) pickProduct(m[0]); else App.ui.toast('ไม่พบสินค้า “' + v + '” ใน ' + st.company, 'warn');
              }
            });
            if (window.matchMedia('(pointer:fine)').matches) search.focus();
          }
          var scan = U.$('#mvScan', view);
          if (scan) scan.onclick = function () {
            App.pages.scanner.quickScan().then(function (code) {
              if (!code) return;
              var m = S.findExact(code, st.company);
              if (m.length) pickProduct(m[0]);
              else {
                var other = S.findExact(code, 'ALL');
                App.ui.toast(other.length ? 'Barcode นี้เป็นสินค้าของ ' + other.map(function (x) { return x.company; }).join(', ') + ' ไม่ใช่ ' + st.company : 'ไม่พบสินค้า “' + code + '” ในระบบ', 'warn', 4500);
              }
            });
          };
          var ch = U.$('#mvChange', view);
          if (ch) ch.onclick = function () { st.product = null; st.balance = null; render(); };
          var qty = U.$('#mvQty', view);
          if (qty) {
            qty.addEventListener('input', function () { qty.value = qty.value.replace(/[^\d.,]/g, ''); summary(); });
            qty.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
            if (st.product && window.matchMedia('(pointer:fine)').matches) qty.focus();
          }
          var pur = U.$('#mvPurpose', view);
          if (pur) pur.onchange = function () { U.$('#mvPurposeOtherWrap', view).classList.toggle('hidden', pur.value !== 'อื่น ๆ'); };
        }

        function pickProduct(p) {
          st.product = p; st.balance = p.balance; st.loadingBal = true;
          render();
          refreshBalance();
        }

        function refreshBalance() {
          var p = st.product; if (!p) return Promise.resolve();
          st.loadingBal = true;
          return App.api.call('getProduct', { company: p.company, code: p.code }).then(function (d) {
            if (!alive || st.product !== p) return;
            st.balance = d.product.balance; st.loadingBal = false;
            var c = U.$('.prod-card .bal .n', view); if (c) c.textContent = U.num(st.balance);
            summary();
          }).catch(function (e) {
            st.loadingBal = false;
            var c = U.$('.prod-card .bal .n', view); if (c) c.textContent = U.num(st.balance);
            summary();
            App.ui.toast('ดึงยอดล่าสุดไม่สำเร็จ: ' + e.message, 'warn');
          });
        }

        function submit() {
          if (st.busy) return;
          var p = st.product, q = qtyVal();
          var op = (U.$('#mvOp', view).value || '').trim();
          var ref = (U.$('#mvRef', view).value || '').trim();
          var remark = (U.$('#mvRemark', view).value || '').trim();
          var purpose = '';
          if (!p) return App.ui.toast('กรุณาเลือกสินค้า', 'warn');
          if (q == null || isNaN(q) || q <= 0) { U.$('#mvQty', view).focus(); return App.ui.toast('กรุณากรอกจำนวนที่ถูกต้อง', 'warn'); }
          if (!op) { U.$('#mvOp', view).focus(); return App.ui.toast('กรุณาระบุชื่อผู้ดำเนินการ', 'warn'); }
          if (!IN) {
            purpose = U.$('#mvPurpose', view).value;
            if (purpose === 'อื่น ๆ') purpose = (U.$('#mvPurposeOther', view).value || '').trim();
            if (!purpose) return App.ui.toast('กรุณาระบุวัตถุประสงค์การเบิก', 'warn');
            if (q > st.balance) return App.ui.toast('จำนวนเกินยอดคงเหลือ ไม่สามารถตัดสต๊อกได้', 'err');
          }
          var after = Math.round((IN ? st.balance + q : st.balance - q) * 10000) / 10000;
          App.ui.confirm({
            title: 'ยืนยันการ' + T.verb + 'สินค้า',
            okText: 'ยืนยัน ' + T.en, okClass: T.btn,
            body: '<div class="kv"><div class="k">บริษัท</div><div class="v">' + U.esc(p.company + ' — ' + S.companyInfo(p.company).name) + '</div>' +
              '<div class="k">สินค้า</div><div class="v">' + U.esc(p.name) + '<div class="muted small mono">' + U.esc(p.code) + '</div></div>' +
              '<div class="k">' + (IN ? 'ผู้รับสินค้า' : 'ผู้เบิก') + '</div><div class="v">' + U.esc(op) + '</div>' +
              (IN ? '' : '<div class="k">วัตถุประสงค์</div><div class="v">' + U.esc(purpose) + '</div>') +
              (ref ? '<div class="k">เอกสารอ้างอิง</div><div class="v">' + U.esc(ref) + '</div>' : '') + '</div>' +
              '<div class="confirm-big"><div class="muted small">จำนวนที่' + T.verb + '</div><div class="n" style="color:' + (IN ? 'var(--success)' : 'var(--danger)') + '">' + T.sign + U.num(q) + ' <span style="font-size:16px">' + U.esc(p.unit) + '</span></div>' +
              '<div class="flow" style="margin-top:10px"><span class="from">' + U.num(st.balance) + '</span>' + I('chevronRight') + '<span class="to">' + U.num(after) + '</span><span class="muted">' + U.esc(p.unit) + '</span></div>' +
              '<div class="muted small">ยอดคงเหลือหลังทำรายการ</div></div>'
          }).then(function (ok) {
            if (!ok) return;
            st.busy = true;
            var btn = U.$('#mvSubmit', view);
            App.ui.btnBusy(btn, true, 'กำลังบันทึก…');
            S.operator(op);
            var payload = { token: S.token(), requestId: st.requestId, company: p.company, code: p.code, qty: q, operator: op, ref: ref, remark: remark };
            if (!IN) payload.purpose = purpose;
            App.api.call(IN ? 'stockIn' : 'stockOut', payload).then(function (res) {
              st.busy = false;
              st.done = res;
              st.requestId = U.uuid();      // new idempotency key for the next transaction only after success
              S.patchProduct(p.company, p.code, { balance: res.balanceAfter, stockStatus: res.stockStatus || p.stockStatus });
              U.vibrate(40);
              App.ui.toast((res.duplicate ? 'รายการนี้ถูกบันทึกไปแล้ว: ' : T.verb + 'สินค้าสำเร็จ · ') + res.txn.id, 'ok', 4000);
              if (alive) render();
              S.load(false).catch(function () {});
            }).catch(function (e) {
              st.busy = false;
              App.ui.btnBusy(btn, false);
              if (e.code === 'AUTH_REQUIRED') { App.ui.toast(e.message, 'warn'); askPin(); return; }
              if (e.code === 'INSUFFICIENT_STOCK') { refreshBalance(); }
              // NETWORK/TIMEOUT: keep the same requestId → a retry can never double-post
              App.ui.toast(e.message, 'err', 6000);
            });
          });
        }

        function renderDone() {
          var r = st.done, t = r.txn;
          view.innerHTML = head() + '<div class="card success-panel">' +
            '<div class="ok-ic" style="background:' + (IN ? 'var(--success)' : 'var(--primary)') + '">' + I('check') + '</div>' +
            '<h2 style="margin:0 0 4px;letter-spacing:-.02em">' + T.verb + 'สินค้าสำเร็จ</h2>' +
            '<div class="muted mono" style="margin-bottom:20px">' + U.esc(t.id) + ' · ' + U.dateTime(t.ts) + '</div>' +
            '<div class="card card-pad" style="max-width:460px;margin:0 auto;text-align:left;box-shadow:none;background:var(--bg)"><div class="kv">' +
            '<div class="k">บริษัท</div><div class="v">' + U.esc(t.company) + '</div>' +
            '<div class="k">สินค้า</div><div class="v">' + U.esc(t.name) + '<div class="muted small mono">' + U.esc(t.code) + '</div></div>' +
            '<div class="k">จำนวน</div><div class="v num" style="color:' + (IN ? 'var(--success)' : 'var(--danger)') + '">' + T.sign + U.num(t.qty) + ' ' + U.esc(t.unit) + '</div>' +
            '<div class="k">คงเหลือ</div><div class="v num">' + U.num(t.before) + ' → <b>' + U.num(t.after) + '</b> ' + U.esc(t.unit) + '</div>' +
            '<div class="k">ผู้ดำเนินการ</div><div class="v">' + U.esc(t.operator) + '</div></div></div>' +
            '<div class="actions" style="justify-content:center;margin-top:24px">' +
            '<button class="btn ' + T.btn + ' lg" id="mvAgain">' + I('plus') + ' ทำรายการต่อ</button>' +
            '<a class="btn lg" href="#/product/' + t.company + '/' + encodeURIComponent(t.code) + '">ดูสินค้า</a>' +
            '<a class="btn lg" href="#/scanner">' + I('scan') + ' สแกนต่อ</a></div></div>';
          U.$('#mvAgain', view).onclick = function () { st.done = null; st.product = null; st.balance = null; render(); };
        }

        // preselect from query (from product page / scanner)
        if (params.code && params.company) {
          var pp = S.product(params.company, params.code);
          if (pp) { st.company = pp.company; st.product = pp; st.balance = pp.balance; st.loadingBal = true; }
        }
        render();
        if (!S.can(perm)) askPin();
        else if (st.product) refreshBalance();

        var off1 = S.on('session', function () { if (alive && !st.busy) render(); });
        return function () { alive = false; off1(); };
      }
    };
  }

  App.pages.stockIn = make('IN');
  App.pages.stockOut = make('OUT');
})(window.App);
