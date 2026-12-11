/* ปรับเปลี่ยนสินค้า PD-PI (ปรับปรุงสต๊อก)
   ตัดสินค้าต้นทาง (PD<เลขที่>) แล้วรับเข้าเป็นสินค้าปลายทาง (PI<เลขที่>) ในคำสั่งเดียว — สำเร็จทั้งหมดหรือไม่บันทึกเลย
   เช่น 1101011020 เมล็ดพันธุ์แตงร้านกรีนภัทรา Kg. → 1101014330 เมล็ดพันธุ์แตงร้านกรีนภัทรา Green 100g.
   สินค้าปลายทางที่ไม่ระบุ Lot จะใช้ Lot / ชนิด / สายพันธุ์ และข้อมูลคุณภาพของ Lot ต้นทาง */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon, S = App.store;
  var DRAFT = 'cvDraft';
  var KEEP = ['cvSrcQty', 'cvDstQty', 'cvDstLot', 'cvDstCrop', 'cvDstVariety', 'cvNo', 'cvDate', 'cvOp', 'cvRemark'];
  function r4(n) { return Math.round(n * 10000) / 10000; }
  function lotKey(l) { return String(l || '').trim().toUpperCase(); }
  function numVal(v) { v = String(v || '').replace(/,/g, '').trim(); if (!v) return null; var n = Number(v); return isFinite(n) ? n : NaN; }

  App.pages.convert = {
    title: 'Conversion PD-PI',
    render: function (view, params) {
      var st = {
        company: params.company || (S.company !== 'ALL' ? S.company : ''),
        src: [], dst: [], sp: null, dp: null, keep: {}, requestId: U.uuid(), busy: false, done: null
      };
      var alive = true;
      try {
        var d = JSON.parse(localStorage.getItem(DRAFT) || 'null');
        if (d && (d.src.length || d.dst.length)) { st.company = d.company; st.src = d.src; st.dst = d.dst; st.requestId = d.requestId || st.requestId; st.keep = d.keep || {}; }
      } catch (e) {}
      function saveDraft() {
        try {
          save();
          if (!st.src.length && !st.dst.length) { localStorage.removeItem(DRAFT); return; }
          localStorage.setItem(DRAFT, JSON.stringify({ company: st.company, src: st.src, dst: st.dst, requestId: st.requestId, keep: { cvNo: st.keep.cvNo, cvOp: st.keep.cvOp, cvRemark: st.keep.cvRemark, cvDate: st.keep.cvDate } }));
        } catch (e) {}
      }
      function save() { KEEP.forEach(function (id) { var el = U.$('#' + id, view); if (el) st.keep[id] = el.value; }); }
      function restore() { KEEP.forEach(function (id) { var el = U.$('#' + id, view); if (el && st.keep[id] != null) el.value = st.keep[id]; }); }
      function val(id) { var el = U.$('#' + id, view); return el ? (el.value || '').trim() : ''; }
      function clearEl(ids) { ids.forEach(function (id) { var el = U.$('#' + id, view); if (el) el.value = ''; st.keep[id] = ''; }); }
      function need(id, msg) { var el = U.$('#' + id, view); if (el) { el.focus(); el.classList.add('invalid'); } App.ui.toast(msg, 'warn'); return null; }
      var can = function () { return S.can('stock.out') && S.can('stock.in'); };

      function head() {
        return '<div class="page-head"><div><h1>' + I('swap') + ' ปรับเปลี่ยนสินค้า (PD-PI)</h1><div class="sub">ปรับปรุงสต๊อก · ตัดสินค้าต้นทาง (PD) แล้วรับเข้าเป็นสินค้าใหม่ (PI) เช่น เมล็ดเปลือย Kg. → เมล็ดเคลือบ / แพ็กซอง</div></div>' +
          '<div class="actions"><a class="btn sm" href="#/reports">' + I('report') + ' รายงาน PD-PI</a></div></div>';
      }

      function renderLocked() {
        view.innerHTML = head() + '<div class="card locked"><div class="ei">' + I('lock') + '</div>' +
          '<h2 style="margin:0 0 6px;letter-spacing:-.02em;font-size:18px">ต้องยืนยันสิทธิ์ก่อนทำรายการ</h2>' +
          '<div class="muted" style="max-width:420px;margin:0 auto 16px">การปรับเปลี่ยนสินค้าเป็นทั้งการตัดสต๊อกและรับเข้า ต้องกรอก PIN ของผู้มีสิทธิ์ทำรายการ</div>' +
          '<button class="btn primary" id="cvUnlock">' + I('unlock') + ' กรอก PIN</button></div>';
        U.$('#cvUnlock', view).onclick = askPin;
      }
      function askPin() { App.ui.requirePermission('stock.out', 'กรอก PIN เพื่อปรับเปลี่ยนสินค้า').then(function (ok) { if (alive && ok) render(); }); }

      /* ---------- ยอด Lot ต้นทาง (หักที่อยู่ในคำสั่งแล้ว) ---------- */
      function inCart(code, lk) { var s = 0; st.src.forEach(function (x) { if (x.code === code && lotKey(x.lot) === lk) s += x.qty; }); return r4(s); }
      function lotAvail(L) { return r4(L.balance - inCart(st.sp.product.code, lotKey(L.lot))); }

      function lineRow(x, i, side) {
        var sign = side === 'src' ? '−' : '+';
        var lot = side === 'dst' && !x.lot ? '<span class="muted">Lot ต้นทาง</span>' : U.lotLabel(x, true);
        return '<div class="ol-row"><span class="ol-n">' + (i + 1) + '</span><span class="grow"><span class="ol-nm">' + U.esc(x.name) + '</span>' +
          '<span class="ol-sub"><span class="mono">' + U.esc(x.code) + '</span> · ' + lot + (x.variety ? ' <span>' + U.esc(x.variety) + '</span>' : '') + '</span></span>' +
          '<span class="ol-q num ' + (side === 'src' ? 'OUT' : 'IN') + '">' + sign + U.num(x.qty) + '<span class="muted small"> ' + U.esc(x.unit) + '</span></span>' +
          '<button type="button" class="icon-btn sm" data-del="' + side + ':' + i + '" aria-label="ลบรายการ">' + I('x') + '</button></div>';
      }

      function pickBox(side) {
        var p = side === 'src' ? st.sp : st.dp, dis = st.company ? '' : ' disabled';
        if (!p) {
          return '<div class="prod-pick"><input class="input" id="cv' + side + 'Search" placeholder="' + (st.company ? 'พิมพ์ชื่อ รหัสสินค้า หรือ Barcode' : 'เลือกบริษัทก่อน') + '" autocomplete="off"' + dis + '>' +
            '<div class="dropdown hidden" id="cv' + side + 'Drop"></div></div>';
        }
        var pr = p.product;
        var card = '<div class="prod-card">' + U.coLogo(pr.company, 30) + '<div class="grow"><div class="nm">' + U.esc(pr.name) + '</div><div class="muted small mono">' + U.esc(pr.code) + ' · ' + U.esc(pr.unit) + '</div></div>' +
          '<button class="icon-btn" data-clear="' + side + '" aria-label="เปลี่ยนสินค้า">' + I('x') + '</button></div>';
        if (side === 'src') {
          var lots = (p.lots || []).filter(function (L) { return lotAvail(L) > 1e-9; });
          var opts = p.lots == null ? '<option>กำลังโหลด Lot…</option>' : lots.length ? lots.map(function (L) {
            return '<option value="' + U.esc(lotKey(L.lot)) + '"' + (lotKey(L.lot) === p.lot ? ' selected' : '') + '>' + U.esc((L.lot || 'ยอดยกมา / ไม่ระบุ Lot') + ([L.crop, L.variety].filter(Boolean).length ? ' · ' + [L.crop, L.variety].filter(Boolean).join(' ') : '') + ' · คงเหลือ ' + U.num(lotAvail(L)) + ' ' + pr.unit) + '</option>';
          }).join('') : '<option value="">ไม่มี Lot ที่มียอดคงเหลือ</option>';
          return card + '<div class="form-grid c3 cv-line"><div class="field span2"><label for="cvSrcLot">Lot ที่จะตัด <span class="req">*</span></label><select class="select input mono" id="cvSrcLot">' + opts + '</select></div>' +
            '<div class="field"><label for="cvSrcQty">จำนวนที่ตัด (' + U.esc(pr.unit) + ') <span class="req">*</span></label><input class="input num" id="cvSrcQty" inputmode="decimal" placeholder="0" autocomplete="off"></div>' +
            '<div class="field full"><button type="button" class="btn danger block" id="cvSrcAdd">' + I('plus') + ' เพิ่มต้นทาง (PD)</button></div></div>';
        }
        var s0 = st.src[0] || {};
        var meta = (S.snapshot && S.snapshot.lotMeta) || {};
        var dl = function (id, arr) { return '<datalist id="' + id + '">' + (arr || []).map(function (x) { return '<option value="' + U.esc(x) + '">'; }).join('') + '</datalist>'; };
        var srcLots = st.src.map(function (x) { return x.lot; }).filter(function (l, i, a) { return l && a.indexOf(l) === i; });
        return card + '<div class="form-grid c3 cv-line"><div class="field"><label for="cvDstQty">จำนวนที่รับเข้า (' + U.esc(pr.unit) + ') <span class="req">*</span></label><input class="input num" id="cvDstQty" inputmode="decimal" placeholder="0" autocomplete="off"></div>' +
          '<div class="field span2"><label for="cvDstLot">Lot No. ปลายทาง <span class="muted small" style="font-weight:500">ใช้ Lot ต้นทาง หรือพิมพ์ Lot ใหม่</span></label>' +
          '<input class="input mono" id="cvDstLot" list="cvDlLot" maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="' + (s0.lot ? 'เช่น ' + U.esc(s0.lot) : 'ไม่ระบุ = ไม่ระบุ Lot เหมือนต้นทาง') + '">' + dl('cvDlLot', srcLots) +
          '<div class="hint cv-lot-pick">' + (srcLots.length ? srcLots.map(function (l) { return '<button type="button" class="pill neutral nodot" data-uselot="' + U.esc(l) + '">ใช้ Lot ต้นทาง ' + U.esc(l) + '</button>'; }).join(' ') + ' · ' : 'ต้นทางเป็นยอดยกมา (ไม่มี Lot) · ') +
          'พิมพ์ Lot ใหม่ได้ ไม่จำเป็นต้องเหมือนต้นทาง</div></div>' +
          '<div class="field"><label for="cvDstCrop">ชนิด</label><input class="input" id="cvDstCrop" list="cvDlCrop" maxlength="80" autocomplete="off" placeholder="' + U.esc(s0.crop || 'ไม่บังคับ') + '"></div>' +
          '<div class="field span2"><label for="cvDstVariety">สายพันธุ์</label><input class="input" id="cvDstVariety" list="cvDlVar" maxlength="80" autocomplete="off" placeholder="' + U.esc(s0.variety || 'ไม่บังคับ') + '">' +
          '<div class="hint">เว้นว่าง = ใช้ชนิด / สายพันธุ์ของต้นทาง</div></div>' +
          dl('cvDlCrop', meta.crops) + dl('cvDlVar', meta.varieties) +
          '<div class="field full"><button type="button" class="btn success block" id="cvDstAdd">' + I('plus') + ' เพิ่มปลายทาง (PI)</button></div></div>';
      }
      function lotRequired(p) { return !!p && (APP_CONFIG.LOT_CATEGORIES || []).indexOf(p.category) >= 0; }

      function render() {
        if (!can()) { renderLocked(); return; }
        if (st.done) { renderDone(); return; }
        save();
        var companies = S.companies().filter(function (c) { return c.status === 'ACTIVE'; });
        var dis = st.company ? '' : ' disabled';
        view.innerHTML = head() + '<div class="mv-grid"><div class="card">' +
          '<div class="step' + (st.company ? ' done' : '') + '"><div class="step-n">' + (st.company ? I('check') : '1') + '</div><div class="step-body"><div class="step-title">บริษัท <span class="req">*</span></div>' +
          '<div class="co-pick" id="cvCo">' + companies.map(function (c) {
            return '<button type="button" data-co="' + c.code + '" class="' + (st.company === c.code ? 'on' : '') + '" style="--co:' + U.coColor(c.code) + '">' + U.coLogo(c.code, 22) + '<span>' + c.code + '</span></button>';
          }).join('') + '</div></div></div>' +
          '<div class="step' + (st.src.length ? ' done' : '') + '"><div class="step-n">' + (st.src.length ? I('check') : '2') + '</div><div class="step-body"><div class="step-title">ต้นทาง — ตัดออก <span class="doc-badge">PD</span> <span class="req">*</span></div>' +
          (st.src.length ? '<div class="ol-list cv-list">' + st.src.map(function (x, i) { return lineRow(x, i, 'src'); }).join('') + '</div>' : '') + pickBox('src') + '</div></div>' +
          '<div class="step' + (st.dst.length ? ' done' : '') + '"><div class="step-n">' + (st.dst.length ? I('check') : '3') + '</div><div class="step-body"><div class="step-title">ปลายทาง — รับเข้า <span class="doc-badge in">PI</span> <span class="req">*</span></div>' +
          (st.dst.length ? '<div class="ol-list cv-list">' + st.dst.map(function (x, i) { return lineRow(x, i, 'dst'); }).join('') + '</div>' : '') + pickBox('dst') + '</div></div>' +
          '<div class="step"><div class="step-n">4</div><div class="step-body"><div class="step-title">ข้อมูลเอกสาร</div><div class="form-grid c3">' +
          '<div class="field"><label for="cvNo">เลขที่เอกสาร <span class="req">*</span></label><div class="in-prefix on"><span class="pfx">' + U.esc(st.company || 'บริษัท') + '</span><input class="input mono" id="cvNo" maxlength="40" placeholder="เช่น 6812001" autocomplete="off" autocapitalize="characters" spellcheck="false"' + dis + '></div><div class="hint" id="cvNoHint"></div></div>' +
          '<div class="field"><label for="cvDate">วันที่ปรับเปลี่ยน <span class="req">*</span></label><input class="input" id="cvDate" type="date" max="' + U.ymd() + '" value="' + U.ymd() + '"' + dis + '></div>' +
          '<div class="field"><label for="cvOp">ผู้ดำเนินการ <span class="req">*</span></label><input class="input" id="cvOp" maxlength="100" value="' + U.esc(S.operator()) + '"' + dis + '></div>' +
          '<div class="field full"><label for="cvRemark">หมายเหตุ</label><input class="input" id="cvRemark" maxlength="400" placeholder="เช่น เคลือบเมล็ด / แพ็กซอง 100g."' + dis + '></div>' +
          '</div></div></div></div>' +
          '<div class="card card-pad summary-card" id="cvSummary"></div></div>';
        restore();
        bind();
        noHint();
        summary();
      }

      /** เลขที่พิมพ์ (ตัดตัวย่อบริษัท / PD / PI ที่พิมพ์ซ้ำมาออก) — เลขที่เอกสาร = ตัวย่อบริษัท + เลข, Doc Type = PD/PI + เลข */
      function docNoOf(v) {
        var s = String(v || '').toUpperCase().replace(/\s+/g, '');
        [st.company, 'PD', 'PI'].forEach(function (p) { if (p && s.indexOf(p) === 0 && /^[0-9\-]/.test(s.slice(p.length))) s = s.slice(p.length); });
        return s;
      }
      function docHtml(co, n) {
        return '<b class="mono">' + U.esc((co || '') + n) + '</b> <span class="muted">(</span><span class="doc-badge">PD' + U.esc(n) + '</span> → <span class="doc-badge in">PI' + U.esc(n) + '</span><span class="muted">)</span>';
      }

      function noHint() {
        var h = U.$('#cvNoHint', view); if (!h) return;
        var n = docNoOf(val('cvNo'));
        h.innerHTML = n ? (App.ui.docNoValid(n) ? 'เลขที่เอกสาร <b class="mono">' + U.esc((st.company || '') + n) + '</b> · Doc Type <b class="mono">PD' + U.esc(n) + '</b> / <b class="mono">PI' + U.esc(n) + '</b>' : '<span style="color:var(--danger)">ใช้ได้เฉพาะ A–Z 0–9 - / .</span>') : 'เลขที่เอกสาร = ตัวย่อบริษัท + เลขที่กรอก';
      }

      function totals(list) {
        var by = {};
        list.forEach(function (x) { by[x.unit] = r4((by[x.unit] || 0) + x.qty); });
        return Object.keys(by).map(function (u) { return U.num(by[u]) + ' ' + U.esc(u); }).join(' · ') || '–';
      }

      /** สรุปแยกทีละรายการ (สินค้าเดียวกันก็แสดงแยกบรรทัด) + รวมต่อหน่วยเมื่อมีมากกว่า 1 รายการ */
      function sumSide(side, label, badge) {
        var list = st[side], out = side === 'src', color = out ? 'var(--danger)' : 'var(--success)', sign = out ? '−' : '+';
        var head = '<div class="row"><span class="muted">' + label + ' ' + badge + '</span><span class="num" style="color:' + color + '">' +
          (list.length ? (list.length > 1 ? list.length + ' รายการ' : '') : '–') + '</span></div>';
        if (!list.length) return head;
        var lines = list.map(function (x, i) {
          var lot = x.lot ? 'Lot ' + U.esc(x.lot) : (out ? 'ยอดยกมา' : 'Lot ต้นทาง');
          return '<div class="row cv-sum-line"><span><span class="muted">' + (i + 1) + '.</span> <span class="mono">' + U.esc(x.code) + '</span> <span class="muted small">· ' + lot + '</span></span>' +
            '<span class="num" style="color:' + color + '">' + sign + U.num(x.qty) + ' ' + U.esc(x.unit) + '</span></div>';
        }).join('');
        var total = list.length > 1 ? '<div class="row cv-sum-line"><span class="muted">รวม</span><b class="num" style="color:' + color + '">' + sign + totals(list) + '</b></div>' : '';
        return head + lines + total;
      }

      function summary() {
        var box = U.$('#cvSummary', view); if (!box) return;
        var n = docNoOf(val('cvNo'));
        var ready = st.src.length && st.dst.length;
        box.innerHTML = '<h3 class="card-title" style="margin-bottom:8px">สรุปการปรับเปลี่ยน</h3>' +
          (st.company ? '<div class="row"><span class="muted">บริษัท</span><span>' + U.coLogo(st.company, 16) + ' <b>' + st.company + '</b></span></div>' : '') +
          (st.company && n ? '<div class="row"><span class="muted">เลขที่เอกสาร</span><b class="mono">' + U.esc(st.company + n) + '</b></div>' : '') +
          sumSide('src', 'ตัดออก', '<span class="doc-badge">PD' + U.esc(n) + '</span>') +
          sumSide('dst', 'รับเข้า', '<span class="doc-badge in">PI' + U.esc(n) + '</span>') +
          '<button class="btn primary lg block" id="cvSubmit" style="margin-top:12px"' + (ready ? '' : ' disabled') + '>' + I('swap') + ' ยืนยันการปรับเปลี่ยน</button>' +
          (st.src.length || st.dst.length ? '<button class="btn sm ghost block" id="cvClear" style="margin-top:6px">' + I('trash') + ' ล้างคำสั่ง</button>' : '') +
          '<div class="muted small" style="margin-top:10px;display:flex;gap:6px">' + I('shield') + '<span>บันทึกการตัดและรับเข้าพร้อมกัน ถ้ายอดต้นทางไม่พอจะไม่บันทึกทั้งคำสั่ง แก้ไขย้อนหลังไม่ได้ (ใช้กลับรายการ)</span></div>';
        U.$('#cvSubmit', view).onclick = submit;
        var c = U.$('#cvClear', view);
        if (c) c.onclick = function () {
          App.ui.confirm({ title: 'ล้างคำสั่งปรับเปลี่ยนสินค้า', body: 'ลบรายการต้นทางและปลายทางทั้งหมด? (ยังไม่มีการบันทึกสต๊อก)', okText: 'ล้าง', okClass: 'danger' })
            .then(function (ok) { if (ok) { st.src = []; st.dst = []; st.sp = null; st.dp = null; saveDraft(); render(); } });
        };
      }

      function pick(side, p) {
        if (side === 'src') {
          st.sp = { product: p, lots: null, lot: null };
          render();
          App.api.call('getProduct', { company: p.company, code: p.code }).then(function (d) {
            if (!alive || !st.sp || st.sp.product !== p) return;
            st.sp.lots = d.lots || [];
            var first = st.sp.lots.filter(function (L) { return lotAvail(L) > 1e-9; })[0];
            st.sp.lot = first ? lotKey(first.lot) : null;
            render();
            var q = U.$('#cvSrcQty', view); if (q && window.matchMedia('(pointer:fine)').matches) q.focus();
          }).catch(function (e) { App.ui.toast('ดึงยอด Lot ไม่สำเร็จ: ' + e.message, 'err'); if (st.sp) st.sp.lots = []; render(); });
        } else {
          if (st.src.some(function (x) { return x.code === p.code; })) { App.ui.toast('สินค้าปลายทางต้องไม่ใช่สินค้าเดียวกับต้นทาง', 'warn'); return; }
          st.dp = { product: p };
          // ค่าเริ่มต้น = Lot ของต้นทาง (แก้ / พิมพ์ใหม่ / ลบทิ้งได้)
          if (!st.keep.cvDstLot && st.src[0] && st.src[0].lot) st.keep.cvDstLot = st.src[0].lot;
          render();
          var q = U.$('#cvDstQty', view); if (q && window.matchMedia('(pointer:fine)').matches) q.focus();
        }
      }

      function addSrc() {
        var sp = st.sp; if (!sp || !sp.lots) return;
        var lk = val('cvSrcLot'), q = numVal(val('cvSrcQty'));
        var L = sp.lots.filter(function (x) { return lotKey(x.lot) === lk; })[0];
        if (!L || lotAvail(L) <= 1e-9) return App.ui.toast('กรุณาเลือก Lot ที่มียอดคงเหลือ', 'warn');
        if (q == null || isNaN(q) || q <= 0) return need('cvSrcQty', 'กรุณากรอกจำนวนที่ถูกต้อง');
        if (Math.abs(r4(q) - q) > 1e-9) return need('cvSrcQty', 'ทศนิยมได้ไม่เกิน 4 ตำแหน่ง');
        if (q > lotAvail(L) + 1e-9) return need('cvSrcQty', 'เกินยอดใน Lot (' + U.num(lotAvail(L)) + ' ' + sp.product.unit + ')');
        if (st.dst.some(function (x) { return x.code === sp.product.code; })) return App.ui.toast('สินค้านี้อยู่ในปลายทางแล้ว', 'warn');
        var p = sp.product;
        st.src.push({ code: p.code, name: p.name, unit: p.unit, lot: L.lot, crop: L.crop || '', variety: L.variety || '', qty: q });
        st.sp = null; clearEl(['cvSrcQty']);
        saveDraft(); render();
      }

      function addDst() {
        var dp = st.dp; if (!dp) return;
        var q = numVal(val('cvDstQty')), lot = val('cvDstLot');
        if (q == null || isNaN(q) || q <= 0) return need('cvDstQty', 'กรุณากรอกจำนวนที่ถูกต้อง');
        if (Math.abs(r4(q) - q) > 1e-9) return need('cvDstQty', 'ทศนิยมได้ไม่เกิน 4 ตำแหน่ง');
        if (lot && !/^[A-Za-z0-9฀-๿][A-Za-z0-9฀-๿\-\/\._# ]*$/.test(lot)) return need('cvDstLot', 'Lot No. ใช้ได้เฉพาะตัวอักษร ตัวเลข และ - / . _ #');
        var p = dp.product, crop = val('cvDstCrop'), variety = val('cvDstVariety');
        st.dst.push({ code: p.code, name: p.name, unit: p.unit, lot: lot, crop: crop, variety: variety, qty: q });
        st.dp = null; clearEl(['cvDstQty', 'cvDstLot', 'cvDstCrop', 'cvDstVariety']);
        saveDraft(); render();
      }

      function bind() {
        U.$$('#cvCo button', view).forEach(function (b) {
          b.onclick = function () {
            var c = b.getAttribute('data-co'); if (c === st.company) return;
            var go = function () { st.company = c; st.src = []; st.dst = []; st.sp = null; st.dp = null; saveDraft(); render(); };
            if (!st.src.length && !st.dst.length) return go();
            App.ui.confirm({ title: 'เปลี่ยนบริษัท', body: 'การปรับเปลี่ยนต้องเป็นสินค้าของบริษัทเดียว — เปลี่ยนเป็น <b>' + c + '</b> จะล้างรายการที่เพิ่มไว้', okText: 'เปลี่ยนและล้าง', okClass: 'danger' })
              .then(function (ok) { if (ok) go(); });
          };
        });
        ['src', 'dst'].forEach(function (side) {
          var inp = U.$('#cv' + side + 'Search', view);
          if (inp) App.ui.productSearch(inp, U.$('#cv' + side + 'Drop', view), {
            company: function () { return st.company; }, limit: 8,
            onPick: function (p) { pick(side, p); },
            onEnter: function (v) { var m = S.findExact(v, st.company); if (m.length) pick(side, m[0]); else App.ui.toast('ไม่พบสินค้า “' + v + '” ใน ' + st.company, 'warn'); }
          });
        });
        U.$$('[data-clear]', view).forEach(function (b) { b.onclick = function () { if (b.getAttribute('data-clear') === 'src') st.sp = null; else st.dp = null; render(); }; });
        U.$$('[data-del]', view).forEach(function (b) {
          b.onclick = function () {
            var a = b.getAttribute('data-del').split(':');
            st[a[0]].splice(+a[1], 1); saveDraft(); render();
          };
        });
        var sl = U.$('#cvSrcLot', view); if (sl) sl.onchange = function () { if (st.sp) st.sp.lot = sl.value; };
        var sa = U.$('#cvSrcAdd', view); if (sa) sa.onclick = addSrc;
        var da = U.$('#cvDstAdd', view); if (da) da.onclick = addDst;
        U.$$('[data-uselot]', view).forEach(function (b) {
          b.onclick = function () {
            var el = U.$('#cvDstLot', view); if (!el) return;
            el.value = b.getAttribute('data-uselot'); st.keep.cvDstLot = el.value; el.classList.remove('invalid');
            var q = U.$('#cvDstQty', view); if (q) q.focus();
          };
        });
        [['cvSrcQty', addSrc], ['cvDstQty', addDst], ['cvDstLot', addDst]].forEach(function (x) {
          var el = U.$('#' + x[0], view);
          if (el) el.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); x[1](); } });
          if (el && x[0] !== 'cvDstLot') el.addEventListener('input', function () { el.value = el.value.replace(/[^\d.,]/g, ''); el.classList.remove('invalid'); });
        });
        var no = U.$('#cvNo', view);
        if (no) {
          no.addEventListener('input', function () { no.classList.remove('invalid'); noHint(); summary(); });
          no.addEventListener('blur', function () { no.value = docNoOf(no.value); noHint(); saveDraft(); });
        }
        ['cvOp', 'cvRemark', 'cvDate'].forEach(function (id) { var el = U.$('#' + id, view); if (el) el.addEventListener('change', saveDraft); });
      }

      function submit() {
        if (st.busy) return;
        if (!st.src.length) return App.ui.toast('กรุณาเพิ่มสินค้าต้นทาง (PD)', 'warn');
        if (!st.dst.length) return App.ui.toast('กรุณาเพิ่มสินค้าปลายทาง (PI)', 'warn');
        var no = docNoOf(val('cvNo')), date = val('cvDate'), op = val('cvOp'), remark = val('cvRemark');
        if (!no) return need('cvNo', 'กรุณาระบุเลขที่เอกสาร (ต่อท้ายตัวย่อบริษัท)');
        if (!App.ui.docNoValid(no)) return need('cvNo', 'เลขที่เอกสารใช้ได้เฉพาะ A–Z 0–9 - / .');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > U.ymd()) return need('cvDate', 'วันที่ปรับเปลี่ยนไม่ถูกต้อง');
        if (!op) return need('cvOp', 'กรุณาระบุชื่อผู้ดำเนินการ');
        var src = st.src.slice(), dst = st.dst.slice(), s0 = src[0];
        var rows = function (list, side) {
          return list.map(function (x, i) {
            return '<div class="ol-row"><span class="ol-n">' + (i + 1) + '</span><span class="grow"><span class="ol-nm">' + U.esc(x.name) + '</span><span class="ol-sub"><span class="mono">' + U.esc(x.code) + '</span> · ' +
              (side === 'dst' && !x.lot ? U.lotLabel(s0, true) + ' <span class="muted">(Lot ต้นทาง)</span>' : U.lotLabel(x, true)) + '</span></span>' +
              '<span class="ol-q num ' + (side === 'src' ? 'OUT' : 'IN') + '">' + (side === 'src' ? '−' : '+') + U.num(x.qty) + '<span class="muted small"> ' + U.esc(x.unit) + '</span></span></div>';
          }).join('');
        };
        App.ui.confirm({
          title: 'ยืนยันการปรับเปลี่ยนสินค้า PD-PI', wide: true, okText: 'ยืนยันการปรับเปลี่ยน', okClass: 'primary',
          body: '<div class="kv"><div class="k">บริษัท</div><div class="v">' + U.coLogo(st.company, 16) + ' ' + U.esc(st.company) + '</div>' +
            '<div class="k">เลขที่เอกสาร</div><div class="v">' + docHtml(st.company, no) + '</div>' +
            '<div class="k">วันที่</div><div class="v">' + U.date(date) + '</div><div class="k">ผู้ดำเนินการ</div><div class="v">' + U.esc(op) + '</div></div>' +
            '<div class="cv-confirm-h">ตัดออก (PD)</div><div class="ol-list ol-confirm">' + rows(src, 'src') + '</div>' +
            '<div class="cv-confirm-h">รับเข้า (PI)</div><div class="ol-list ol-confirm">' + rows(dst, 'dst') + '</div>' +
            '<div class="muted small">ระบบตรวจยอดต้นทางที่เซิร์ฟเวอร์ ถ้าไม่พอจะไม่บันทึกทั้งคำสั่ง</div>'
        }).then(function (ok) {
          if (!ok) return;
          st.busy = true;
          var btn = U.$('#cvSubmit', view);
          App.ui.btnBusy(btn, true, 'กำลังบันทึก…');
          S.operator(op);
          App.api.call('stockConvert', {
            token: S.token(), requestId: st.requestId, company: st.company, docNo: no, date: date, operator: op, remark: remark,
            from: src.map(function (x) { return { code: x.code, lot: x.lot, qty: x.qty }; }),
            to: dst.map(function (x) { return { code: x.code, lot: x.lot, crop: x.crop || '', variety: x.variety || '', qty: x.qty }; })
          }).then(function (res) {
            st.busy = false;
            st.done = { res: res, no: no };
            st.src = []; st.dst = []; st.sp = null; st.dp = null; st.requestId = U.uuid();
            clearEl(['cvNo', 'cvRemark']);
            saveDraft();
            (res.balances || []).forEach(function (b) { S.patchProduct(st.company, b.code, { balance: b.balanceAfter, stockStatus: b.stockStatus }); });
            U.vibrate(40);
            App.ui.toast(res.duplicate ? 'คำสั่งนี้ถูกบันทึกไปแล้ว' : 'ปรับเปลี่ยนสินค้าสำเร็จ', 'ok', 4000);
            if (alive) render();
            S.load(false).catch(function () {});
          }).catch(function (e) {
            st.busy = false;
            App.ui.btnBusy(btn, false);
            if (e.code === 'AUTH_REQUIRED') { App.ui.toast(e.message, 'warn'); askPin(); return; }
            if (e.details && e.details.line) { st.requestId = U.uuid(); saveDraft(); }
            App.ui.toast(e.message, 'err', 7000);
          });
        });
      }

      function renderDone() {
        var r = st.done.res, txns = r.txns || [], t0 = txns[0] || {};
        view.innerHTML = head() + '<div class="card success-panel"><div class="ok-ic" style="background:var(--primary)">' + I('check') + '</div>' +
          '<h2 style="margin:0 0 2px;letter-spacing:-.02em;font-size:20px">ปรับเปลี่ยนสินค้าสำเร็จ</h2>' +
          '<div class="muted small" style="margin-bottom:16px">' + docHtml(t0.company, st.done.no) + ' · ' + U.coLogo(t0.company, 14) + ' ' + U.esc(t0.company || '') + ' · ' + U.dateTime(t0.ts) + '</div>' +
          '<div class="card ol-done" style="max-width:620px;margin:0 auto;text-align:left;box-shadow:none;background:var(--bg)"><div class="ol-list">' +
          txns.map(function (t, i) {
            return '<div class="ol-row"><span class="ol-n">' + (i + 1) + '</span><span class="grow"><span class="ol-nm">' + U.esc(t.name) + '</span>' +
              '<span class="ol-sub"><span class="doc-badge' + (t.type === 'IN' ? ' in' : '') + '">' + U.esc(t.docNo || t.docType) + '</span> <span class="mono">' + U.esc(t.id) + '</span> · ' + U.lotLabel(t, true) + '</span></span>' +
              '<span class="ol-q num ' + t.type + '">' + (t.type === 'IN' ? '+' : '−') + U.num(t.qty) + '<span class="muted small"> ' + U.esc(t.unit) + '</span>' +
              '<span class="ol-after muted small">' + U.num(t.before) + ' → ' + U.num(t.after) + '</span></span></div>';
          }).join('') + '</div></div>' +
          '<div class="actions" style="justify-content:center;margin-top:18px"><button class="btn primary" id="cvAgain">' + I('plus') + ' ปรับเปลี่ยนรายการใหม่</button>' +
          '<a class="btn" href="#/transactions?q=' + encodeURIComponent(st.done.no) + '">ดูประวัติ</a></div></div>';
        U.$('#cvAgain', view).onclick = function () { st.done = null; render(); };
      }

      render();
      if (!can()) askPin();
      var off = S.on('session', function () { if (alive && !st.busy) render(); });
      return function () { alive = false; off(); };
    }
  };
})(window.App);
