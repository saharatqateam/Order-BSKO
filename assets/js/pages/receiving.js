/* ใบรับเข้าเมล็ดพันธุ์ (Seed Receiving Form) — ย้ายมาจากระบบ SEED-RECEIVING
   ใช้ Google Sheet เดิม (แท็บ Receiving / Receiving_Items) ผ่าน Backend เท่านั้น → เปิด/แก้เอกสารเดียวกันได้ทั้งสองระบบ
   เป็นเอกสารรับของ (ไม่ใช่การปรับยอดสต๊อก) · สรุปจำนวนรับเข้าแยกทีละรายการ + รวมตามหน่วย · พิมพ์ A4 1 แผ่น */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon, S = App.store;
  var DRAFT = 'rcvDraft';
  var ABBR = { 'กิโลกรัม': 'กก.', 'กรัม': 'ก.' };
  var FIELDS = ['crop', 'variety', 'productCode', 'lotNumber', 'package', 'quantity', 'unit', 'netWeight', 'remarks'];
  var NUMF = { package: 1, quantity: 1, netWeight: 1 };

  function toNum(v) { v = String(v == null ? '' : v).replace(/,/g, '').trim(); if (!v) return null; var n = Number(v); return isFinite(n) ? n : NaN; }
  function fmt(n, min, max) { return Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: min, maximumFractionDigits: max }); }
  function abbr(u) { return ABBR[u] || u || ''; }
  function dmy(s) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : (s || ''); }
  function blankItem(unit) { return { crop: '', variety: '', productCode: '', lotNumber: '', package: '', quantity: '', unit: unit || 'กิโลกรัม', netWeight: '', remarks: '' }; }
  function blankDoc(co) { return { receivingNo: '', company: co || '', receivingType: 'Regular', receivingDate: U.ymd(), supplier: '', referenceNo: '', receivedBy: S.operator() || '', items: [blankItem()], attachments: [] }; }
  var MAX_ATT = 6;
  var FULL = {};   // id → รูปขนาดเต็ม (dataURL) ที่อัปโหลด/โหลดแล้วในรอบนี้ — ใช้ตอนพิมพ์ ไม่เก็บลงเครื่อง
  function filled(it) { return FIELDS.some(function (f) { return f !== 'unit' && String(it[f] == null ? '' : it[f]).trim() !== ''; }); }

  /** รวมยอด: จำนวนรายการ / หีบห่อ / จำนวนแยกตามหน่วย / น้ำหนักสุทธิ */
  function totals(items) {
    var t = { items: 0, packages: 0, weight: 0, qty: [] }, by = {};
    items.filter(filled).forEach(function (it) {
      t.items++;
      var p = toNum(it.package), q = toNum(it.quantity), w = toNum(it.netWeight);
      if (p > 0) t.packages += p;
      if (w > 0) t.weight += w;
      if (q > 0) { var u = it.unit || '-'; if (!(u in by)) { by[u] = 0; t.qty.push(u); } by[u] += q; }
    });
    t.qty = t.qty.map(function (u) { return { unit: u, value: Math.round(by[u] * 1000) / 1000 }; });
    t.weight = Math.round(t.weight * 1000) / 1000;
    return t;
  }

  App.pages.receiving = {
    title: 'Seed Receiving',
    render: function (view, params) {
      var st = { doc: null, init: null, initErr: null, requestId: U.uuid(), busy: false, up: [], tab: params.tab === 'history' ? 'history' : 'form', list: null, listErr: null, q: '', fco: '', saved: '' };
      var alive = true;
      try { var d = JSON.parse(localStorage.getItem(DRAFT) || 'null'); if (d && d.doc && d.doc.items) { st.doc = d.doc; st.requestId = d.requestId || st.requestId; st.saved = d.saved || ''; } } catch (e) {}
      if (!st.doc) st.doc = blankDoc(S.company !== 'ALL' ? S.company : '');
      if (!Array.isArray(st.doc.attachments)) {   // ร่างจากรุ่นก่อน (ยังไม่มีรูปแนบ)
        st.doc.attachments = [];
        try { var sv = st.saved && JSON.parse(st.saved); if (sv && !sv.attachments) { sv.attachments = []; st.saved = JSON.stringify(sv); } } catch (e) {}
      }
      var can = function () { return S.can('stock.in'); };

      function saveDraft() { try { localStorage.setItem(DRAFT, JSON.stringify({ doc: st.doc, requestId: st.requestId, saved: st.saved })); } catch (e) {} }
      function dirty() { return JSON.stringify(st.doc) !== st.saved; }

      function head(noTabs) {
        return '<div class="page-head"><div><h1>' + I('clipboard') + ' ใบรับเข้าเมล็ดพันธุ์</h1><div class="sub">Seed Receiving Form · บันทึกลงชีตเดียวกับระบบ SEED-RECEIVING เดิม · พิมพ์ A4</div></div>' +
          (noTabs ? '</div>' : '<div class="actions"><div class="rcv-seg" id="rcvTabs"><button type="button" data-tab="form" class="' + (st.tab === 'form' ? 'on' : '') + '">' + I('edit') + ' ใบรับเข้า</button>' +
          '<button type="button" data-tab="history" class="' + (st.tab === 'history' ? 'on' : '') + '">' + I('history') + ' ประวัติเอกสาร</button></div></div></div>');
      }
      function bindTabs() {
        U.$$('#rcvTabs button', view).forEach(function (b) { b.onclick = function () { st.tab = b.getAttribute('data-tab'); render(); }; });
      }

      function renderLocked() {
        view.innerHTML = head(true) + '<div class="card locked"><div class="ei">' + I('lock') + '</div>' +
          '<h2 style="margin:0 0 6px;letter-spacing:-.02em;font-size:18px">ต้องยืนยันสิทธิ์ก่อนใช้งาน</h2>' +
          '<div class="muted" style="max-width:420px;margin:0 auto 16px">ใบรับเข้ามีข้อมูลผู้จำหน่ายและผู้รับสินค้า ต้องกรอก PIN ของผู้มีสิทธิ์รับสินค้าเข้า</div>' +
          '<button class="btn primary" id="rcvUnlock">' + I('unlock') + ' กรอก PIN</button></div>';
        U.$('#rcvUnlock', view).onclick = askPin;
      }
      function askPin() { App.ui.requirePermission('stock.in', 'กรอก PIN เพื่อใช้งานใบรับเข้าเมล็ดพันธุ์').then(function (ok) { if (alive && ok) { st.init = null; st.initErr = null; st.listErr = null; render(); } }); }

      function loadInit() {
        App.api.call('rcvInit', { token: S.token() }).then(function (r) { st.init = r; st.initErr = null; if (alive && st.tab === 'form') render(); })
          .catch(function (e) { st.initErr = e; if (e.code === 'AUTH_REQUIRED') return askPin(); if (alive) render(); });
      }

      function render() {
        if (!can()) { renderLocked(); return; }
        if (st.tab === 'history') return renderHistory();
        if (!st.init && !st.initErr) { view.innerHTML = head() + App.ui.loading(6); bindTabs(); loadInit(); return; }
        if (st.initErr && !st.init) {
          view.innerHTML = head() + App.ui.errorBox(st.initErr) + '<div style="margin-top:10px"><button class="btn" id="rcvRetry">' + I('refresh') + ' ลองใหม่</button></div>';
          bindTabs(); U.$('#rcvRetry', view).onclick = function () { st.initErr = null; render(); }; return;
        }
        var d = st.doc, ini = st.init, cos = ini.companies || [];
        var dl = function (id, arr) { return '<datalist id="' + id + '">' + (arr || []).map(function (x) { return '<option value="' + U.esc(x) + '">'; }).join('') + '</datalist>'; };
        view.innerHTML = head() + '<div class="mv-grid rcv-grid"><div class="card">' +
          (d.receivingNo ? '<div class="rcv-editing">' + I('edit') + ' กำลังแก้ไขเอกสาร <b class="mono">' + U.esc(d.receivingNo) + '</b> — บันทึกแล้วจะแทนที่รายการเดิมของเลขที่นี้</div>' : '') +
          '<div class="step' + (d.company ? ' done' : '') + '"><div class="step-n">' + (d.company ? I('check') : '1') + '</div><div class="step-body"><div class="step-title">รับเข้าในนามบริษัท <span class="req">*</span></div>' +
          '<div class="co-pick" id="rcvCo">' + cos.map(function (c) {
            return '<button type="button" data-co="' + c.code + '" class="' + (d.company === c.code ? 'on' : '') + '" style="--co:' + U.coColor(c.code) + '" title="' + U.esc(c.name) + '">' + U.coLogo(c.code, 22) + '<span>' + c.code + ' <span class="muted small">' + U.esc(c.short) + '</span></span></button>';
          }).join('') + '</div>' +
          '<div class="rcv-seg rcv-type" id="rcvType" style="margin-top:10px"><button type="button" data-t="Regular" class="' + (d.receivingType !== 'Sample' ? 'on' : '') + '">Regular · รับเข้าปกติ</button>' +
          '<button type="button" data-t="Sample" class="' + (d.receivingType === 'Sample' ? 'on' : '') + '">Sample · ตัวอย่าง</button></div></div></div>' +
          '<div class="step"><div class="step-n">2</div><div class="step-body"><div class="step-title">ข้อมูลการรับ</div><div class="form-grid c2">' +
          '<div class="field"><label for="rcvDate">Receiving Date <span class="req">*</span></label><input class="input" type="date" id="rcvDate" data-h="receivingDate" value="' + U.esc(d.receivingDate) + '"></div>' +
          '<div class="field"><label for="rcvSup">Supplier / ผู้จำหน่าย <span class="req">*</span></label><div class="prod-pick"><input class="input" id="rcvSup" maxlength="200" autocomplete="off" placeholder="พิมพ์รหัส ชื่อ หรือเลขผู้เสียภาษีเพื่อค้นหา" value="' + U.esc(d.supplier) + '">' +
          '<div class="dropdown hidden" id="rcvSupDrop"></div></div><div class="hint" id="rcvSupHint"></div></div>' +
          '<div class="field"><label for="rcvRef">Reference No.</label><input class="input mono" id="rcvRef" data-h="referenceNo" maxlength="100" autocomplete="off" placeholder="เช่น PO / Invoice" value="' + U.esc(d.referenceNo) + '"></div>' +
          '<div class="field"><label for="rcvBy">Received By <span class="req">*</span></label><input class="input" id="rcvBy" data-h="receivedBy" list="rcvDlBy" maxlength="100" autocomplete="off" value="' + U.esc(d.receivedBy) + '">' + dl('rcvDlBy', ini.receivers) + '</div>' +
          '</div></div></div>' +
          '<div class="step"><div class="step-n">3</div><div class="step-body"><div class="step-title">รายการเมล็ดพันธุ์ <span class="req">*</span></div>' +
          '<div class="rcv-tips muted small">' + I('info') + '<span><b>Enter</b> = ช่องถัดไป (ช่องสุดท้ายขึ้นรายการใหม่) · พิมพ์ Variety ที่เคยรับจะเติม Crop / รหัสสินค้าให้ · หน่วยกิโลกรัม / กรัม คำนวณ Net Weight ให้อัตโนมัติ</span></div>' +
          '<div id="rcvRows" class="rcv-cards">' + d.items.map(rowHtml).join('') + '</div>' +
          dl('rcvDlCrop', ini.crops) + dl('rcvDlVar', ini.varieties) + codeList() +
          '<button type="button" class="btn block rcv-add" id="rcvAdd">' + I('plus') + ' เพิ่มรายการ</button></div></div>' +
          '<div class="step' + (d.attachments.length ? ' done' : '') + '" id="rcvAttStep"><div class="step-n">' + (d.attachments.length ? I('check') : '4') + '</div><div class="step-body"><div class="step-title">รูปใบเสร็จ / ใบส่งของ <span class="muted small" style="font-weight:500">ไม่บังคับ</span></div>' +
          '<div class="muted small" style="margin:-2px 0 8px">แนบรูปให้ฝ่ายบัญชีเห็นในใบรับเข้าที่พิมพ์ · รูปย่อให้พอดีพื้นที่ว่าง ไม่ทับข้อมูล (ถ้าที่ไม่พอจะขึ้นหน้าถัดไป) · รูปภาพเท่านั้น สูงสุด ' + MAX_ATT + ' รูป</div>' +
          '<div class="att-list" id="rcvAtts"></div>' +
          '<div class="att-actions"><button type="button" class="btn sm" id="rcvCam">' + I('camera') + ' ถ่ายรูป</button>' +
          '<button type="button" class="btn sm" id="rcvPick">' + I('image') + ' เลือกรูป</button></div></div></div>' +
          '</div><div class="card card-pad summary-card" id="rcvSummary"></div></div>';
        bindTabs(); bind(); summary();
      }

      /** รหัสสินค้า: จากสินค้าในระบบของบริษัทที่เลือก (แสดงชื่อสินค้า) + รหัสที่เคยใช้ในใบรับเข้า */
      function productsOf() { return st.doc.company ? S.products(st.doc.company).filter(function (p) { return p.status !== 'INACTIVE'; }) : []; }
      function codeList() {
        var seen = {}, out = [];
        productsOf().forEach(function (p) { if (!seen[p.code]) { seen[p.code] = 1; out.push('<option value="' + U.esc(p.code) + '">' + U.esc(p.name) + '</option>'); } });
        var vm = st.init.varietyMap || {};
        Object.keys(vm).forEach(function (k) { var c = vm[k].productCode; if (c && !seen[c]) { seen[c] = 1; out.push('<option value="' + U.esc(c) + '">' + U.esc(vm[k].crop + ' ' + k) + '</option>'); } });
        return '<datalist id="rcvDlCode">' + out.join('') + '</datalist>';
      }
      function productName(code) {
        code = String(code || '').trim(); if (!code) return '';
        var p = productsOf().filter(function (x) { return x.code === code; })[0];
        return p ? p.name : '';
      }

      /* ---------- รายการ (การ์ดละ 1 รายการ · ไม่ต้องเลื่อนซ้าย-ขวา) ---------- */
      var ORDER = ['crop', 'variety', 'productCode', 'lotNumber', 'package', 'quantity', 'netWeight', 'remarks'];
      var NUM_RULE = { package: { dec: 0, label: 'Package' }, quantity: { dec: 3, label: 'Quantity' }, netWeight: { dec: 3, label: 'Net Weight' } };
      function numShow(v, f) { var n = toNum(v); return n == null || isNaN(n) ? (v == null ? '' : String(v)) : fmt(n, 0, NUM_RULE[f].dec); }
      function autoWeight(it) {
        var q = toNum(it.quantity);
        if (q == null || isNaN(q) || q < 0) return '';
        if (it.unit === 'กิโลกรัม') return String(Math.round(q * 1000) / 1000);
        if (it.unit === 'กรัม') return String(Math.round(q) / 1000);
        return '';
      }

      function rowHtml(it, i) {
        var f = function (name, label, inner, cls) { return '<div class="rcv-f ' + (cls || '') + '"><label for="rcv_' + i + '_' + name + '">' + label + '</label>' + inner + '</div>'; };
        var inp = function (name, cls, extra, val) {
          return '<input class="input ' + (cls || '') + '" id="rcv_' + i + '_' + name + '" data-i="' + i + '" data-f="' + name + '" value="' + U.esc(val != null ? val : (it[name] == null ? '' : it[name])) + '" autocomplete="off"' + (extra || '') + '>';
        };
        var units = (st.init.units || []).map(function (u) { return '<option' + (u === it.unit ? ' selected' : '') + '>' + U.esc(u) + '</option>'; }).join('');
        var auto = it._w != null && String(it.netWeight) === String(it._w) && it._w !== '';
        var pn = productName(it.productCode);
        return '<div class="rcv-card" data-card="' + i + '"><div class="rcv-card-h"><span class="rcv-no">' + (i + 1) + '</span>' +
          '<span class="rcv-card-t">' + (U.esc([it.crop, it.variety].filter(Boolean).join(' ')) || '<span class="muted">รายการใหม่</span>') + '</span>' +
          '<button type="button" class="icon-btn sm" data-dup="' + i + '" title="ทำสำเนารายการ (เปลี่ยน Lot ต่อได้เลย)" aria-label="ทำสำเนารายการที่ ' + (i + 1) + '">' + I('copy') + '</button>' +
          '<button type="button" class="icon-btn sm" data-rm="' + i + '" title="ลบรายการ" aria-label="ลบรายการที่ ' + (i + 1) + '">' + I('trash') + '</button></div>' +
          '<div class="rcv-card-g">' +
          f('crop', 'Crop <span class="req">*</span>', inp('crop', '', ' list="rcvDlCrop" maxlength="80" placeholder="เช่น Cucumber"')) +
          f('variety', 'Variety <span class="req">*</span>', inp('variety', '', ' list="rcvDlVar" maxlength="120" placeholder="เช่น Infinity F1"')) +
          f('productCode', 'Product Code', inp('productCode', 'mono', ' list="rcvDlCode" maxlength="40" inputmode="text" spellcheck="false" placeholder="ค้นหารหัส"') +
            '<div class="rcv-sub" data-pn="' + i + '">' + U.esc(pn) + '</div>') +
          f('lotNumber', 'Lot Number', inp('lotNumber', 'mono', ' maxlength="60" autocapitalize="characters" spellcheck="false" placeholder="เช่น L2612-01"')) +
          f('package', 'Package', inp('package', 'num', ' inputmode="numeric" placeholder="0"', numShow(it.package, 'package')), 'w-sm') +
          f('quantity', 'Quantity <span class="muted">+ หน่วย</span>', '<div class="rcv-qu">' + inp('quantity', 'num', ' inputmode="decimal" placeholder="0"', numShow(it.quantity, 'quantity')) +
            '<select class="select input" id="rcv_' + i + '_unit" data-i="' + i + '" data-f="unit" aria-label="หน่วย">' + units + '</select></div>', 'w-qu') +
          f('netWeight', 'Net Weight (kg)', inp('netWeight', 'num', ' inputmode="decimal" placeholder="0.000"', numShow(it.netWeight, 'netWeight')) +
            '<div class="rcv-sub" data-wa="' + i + '">' + (auto ? 'คำนวณจากจำนวน' : '') + '</div>', 'w-sm') +
          f('remarks', 'Remarks', inp('remarks', '', ' maxlength="300" placeholder="ไม่บังคับ"'), 'w-rm') +
          '</div></div>';
      }
      function redrawRows(focusI, focusF) {
        var box = U.$('#rcvRows', view); if (!box) return;
        box.innerHTML = st.doc.items.map(rowHtml).join('');
        bindRows(); summary(); saveDraft();
        if (focusF != null) { var el = U.$('#rcv_' + focusI + '_' + focusF, view); if (el) { el.focus(); if (el.select) el.select(); } }
      }
      function cardTitle(i) {
        var it = st.doc.items[i], t = U.$('[data-card="' + i + '"] .rcv-card-t', view); if (!t) return;
        t.innerHTML = U.esc([it.crop, it.variety].filter(Boolean).join(' ')) || '<span class="muted">รายการใหม่</span>';
      }
      /** หน่วยกิโลกรัม / กรัม → เติม Net Weight ให้ (ถ้าผู้ใช้ยังไม่ได้แก้เอง) */
      function syncWeight(i) {
        var it = st.doc.items[i], w = autoWeight(it);
        var isAuto = it.netWeight === '' || it.netWeight == null || (it._w != null && String(it.netWeight) === String(it._w));
        var el = U.$('#rcv_' + i + '_netWeight', view), tag = U.$('[data-wa="' + i + '"]', view);
        if (isAuto) {
          it.netWeight = w; it._w = w;
          if (el && document.activeElement !== el) el.value = numShow(w, 'netWeight');
        }
        if (tag) tag.textContent = it._w !== '' && it._w != null && String(it.netWeight) === String(it._w) ? 'คำนวณจากจำนวน' : '';
      }
      function checkNum(el, f) {
        var v = el.value.replace(/,/g, '').trim(), r = NUM_RULE[f];
        if (!v) { el.classList.remove('invalid'); return true; }
        var okNum = /^\d+(\.\d+)?$/.test(v) && (r.dec ? (v.split('.')[1] || '').length <= r.dec : v.indexOf('.') < 0);
        el.classList.toggle('invalid', !okNum);
        if (!okNum) App.ui.toast(r.label + (r.dec ? ' ทศนิยมได้ไม่เกิน ' + r.dec + ' ตำแหน่ง' : ' ต้องเป็นจำนวนเต็ม'), 'warn');
        return okNum;
      }
      function focusNext(i, f) {
        var k = ORDER.indexOf(f);
        if (k < ORDER.length - 1) { var nx = U.$('#rcv_' + i + '_' + ORDER[k + 1], view); if (nx) { nx.focus(); if (nx.select) nx.select(); } return; }
        if (i + 1 >= st.doc.items.length) { st.doc.items.push(blankItem(st.doc.items[i].unit)); redrawRows(i + 1, 'crop'); }
        else { var c = U.$('#rcv_' + (i + 1) + '_crop', view); if (c) c.focus(); }
      }

      function bindRows() {
        U.$$('#rcvRows [data-f]', view).forEach(function (el) {
          var i = +el.getAttribute('data-i'), f = el.getAttribute('data-f'), it = st.doc.items[i];
          if (el.tagName === 'SELECT') {
            el.addEventListener('change', function () { it.unit = el.value; syncWeight(i); summary(); saveDraft(); });
            return;
          }
          if (NUM_RULE[f]) {
            el.addEventListener('focus', function () { el.value = String(it[f] == null ? '' : it[f]); });   // แก้ไขเป็นตัวเลขล้วน
            el.addEventListener('input', function () {
              var v = el.value.replace(/[^\d.]/g, '');
              { var p = v.split('.'); if (p.length > 2) v = p[0] + '.' + p.slice(1).join(''); }
              if (v !== el.value) el.value = v;
              it[f] = v; el.classList.remove('invalid');
              if (f === 'quantity') syncWeight(i);
              if (f === 'netWeight') { var tag = U.$('[data-wa="' + i + '"]', view); if (tag) tag.textContent = ''; }
              summary(); saveDraft();
            });
            el.addEventListener('blur', function () { if (checkNum(el, f)) el.value = numShow(it[f], f); });
          } else {
            el.addEventListener('input', function () {
              if (f === 'lotNumber' || f === 'productCode') { var s = el.selectionStart, up = el.value.toUpperCase().replace(/\s+/g, f === 'productCode' ? '' : ' '); if (up !== el.value) { el.value = up; try { el.setSelectionRange(s, s); } catch (e) {} } }
              it[f] = el.value; el.classList.remove('invalid');
              if (f === 'crop' || f === 'variety') cardTitle(i);
              if (f === 'productCode') { var pn = U.$('[data-pn="' + i + '"]', view); if (pn) pn.textContent = productName(el.value); }
              summary(); saveDraft();
            });
            el.addEventListener('blur', function () { var v = el.value.trim(); if (v !== el.value) { el.value = v; it[f] = v; saveDraft(); } });
          }
          if (f === 'variety') el.addEventListener('change', function () {
            var m = (st.init.varietyMap || {})[el.value.trim().toLowerCase()];
            if (!m) return;
            [['crop', m.crop], ['productCode', m.productCode]].forEach(function (x) {
              if (x[1] && !String(it[x[0]] || '').trim()) { it[x[0]] = x[1]; var o = U.$('#rcv_' + i + '_' + x[0], view); if (o) o.value = x[1]; }
            });
            var pn = U.$('[data-pn="' + i + '"]', view); if (pn) pn.textContent = productName(it.productCode);
            cardTitle(i); summary(); saveDraft();
          });
          el.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter' || e.isComposing) return;
            if (el.list && el.value && e.defaultPrevented) return;
            e.preventDefault();
            if (NUM_RULE[f] && !checkNum(el, f)) return;
            focusNext(i, f);
          });
        });
        U.$$('[data-dup]', view).forEach(function (b) {
          b.onclick = function () {
            var i = +b.getAttribute('data-dup'), c = JSON.parse(JSON.stringify(st.doc.items[i]));
            c.lotNumber = '';
            st.doc.items.splice(i + 1, 0, c); redrawRows(i + 1, 'lotNumber');
          };
        });
        U.$$('[data-rm]', view).forEach(function (b) {
          b.onclick = function () {
            var i = +b.getAttribute('data-rm');
            var go = function () { st.doc.items.splice(i, 1); if (!st.doc.items.length) st.doc.items.push(blankItem()); redrawRows(); };
            if (!filled(st.doc.items[i])) return go();
            App.ui.confirm({ title: 'ลบรายการที่ ' + (i + 1), body: 'ลบ <b>' + U.esc([st.doc.items[i].crop, st.doc.items[i].variety].filter(Boolean).join(' ') || 'รายการนี้') + '</b> ออกจากเอกสาร?', okText: 'ลบรายการ', okClass: 'danger' })
              .then(function (ok) { if (ok) go(); });
          };
        });
      }

      function supplierHint() {
        var h = U.$('#rcvSupHint', view); if (!h || !st.supBox) return;
        var p = st.supBox.get();
        h.innerHTML = p.partner ? '<span class="mono">' + U.esc(p.partner.code) + '</span> · ' + U.esc([p.partner.address, p.partner.taxId ? 'เลขผู้เสียภาษี ' + p.partner.taxId : ''].filter(Boolean).join(' · ') || 'ไม่มีที่อยู่ในฐานข้อมูล')
          : p.name ? (st.supBox.ready ? '<span style="color:var(--warning-700)">ไม่พบในฐานข้อมูลลูกค้า / ผู้จำหน่าย — จะบันทึกเป็นชื่อที่พิมพ์</span>' : '')
          : (st.supBox.err ? '<span style="color:var(--danger)">' + U.esc(st.supBox.err) + '</span>' : 'ค้นหาจากชีต รายละเอียดผู้จำหน่าย + รายละเอียดลูกค้า · พิมพ์ชื่อใหม่ได้');
      }

      /* ---------- รูปใบเสร็จ / ใบส่งของ (อัปโหลดทันทีที่เลือก · ผูกกับเลขที่ตอนบันทึก) ---------- */
      var upSeq = 0;
      function attCount() { return st.doc.attachments.length + st.up.length; }
      function drawAtts() {
        var box = U.$('#rcvAtts', view); if (!box) return;
        var chip = function (a, k, state) {
          return '<div class="att-chip ' + state + '">' + (a.thumb ? '<img src="' + U.esc(a.thumb) + '" alt="">' : '<span class="att-ic">' + I('image') + '</span>') +
            '<span class="grow"><span class="att-nm">' + U.esc(a.name) + '</span><span class="att-sz">' +
            (state === 'up' ? '<span class="spinner" style="display:inline-block;width:10px;height:10px;vertical-align:-1px"></span> กำลังอัปโหลด…' :
              state === 'err' ? '<span style="color:var(--danger)">' + U.esc(a.err || 'อัปโหลดไม่สำเร็จ') + '</span>' : App.ui.fileSize(a.size || 0)) + '</span></span>' +
            (state === 'err' && a.prep ? '<button type="button" class="icon-btn sm" data-aretry="' + k + '" title="ลองใหม่" aria-label="อัปโหลดใหม่">' + I('refresh') + '</button>' : '') +
            (state === 'up' ? '' : '<button type="button" class="icon-btn sm" data-arm="' + k + '" title="นำรูปออก" aria-label="นำรูป ' + U.esc(a.name) + ' ออก">' + I('x') + '</button>') + '</div>';
        };
        box.innerHTML = st.doc.attachments.map(function (a, i) { return chip(a, 'd' + i, 'ok'); }).join('') +
          st.up.map(function (a) { return chip(a, a.k, a.status); }).join('');
        U.$$('[data-arm]', box).forEach(function (b) {
          b.onclick = function () {
            var k = b.getAttribute('data-arm');
            if (k.charAt(0) === 'd') st.doc.attachments.splice(+k.slice(1), 1);
            else st.up = st.up.filter(function (a) { return a.k !== k; });
            saveDraft(); drawAtts(); summary();
          };
        });
        U.$$('[data-aretry]', box).forEach(function (b) {
          b.onclick = function () { var a = st.up.filter(function (x) { return x.k === b.getAttribute('data-aretry'); })[0]; if (a) uploadAtt(a); };
        });
        var full = attCount() >= MAX_ATT;
        ['#rcvCam', '#rcvPick'].forEach(function (s) { var b = U.$(s, view); if (b) b.disabled = full; });
        var step = U.$('#rcvAttStep', view);
        if (step) { step.classList.toggle('done', st.doc.attachments.length > 0); U.$('.step-n', step).innerHTML = st.doc.attachments.length ? I('check') : '4'; }
      }
      function uploadAtt(a) {
        a.status = 'up'; a.err = ''; drawAtts();
        App.api.call('uploadAttachment', { token: S.token(), type: 'IN', name: a.prep.name, data: a.prep.data, operator: st.doc.receivedBy || S.operator() })
          .then(function (r) {
            FULL[r.id] = a.prep.data;
            st.up = st.up.filter(function (x) { return x !== a; });
            st.doc.attachments.push({ id: r.id, name: r.name, mime: r.mime, size: r.size, thumb: a.prep.thumb || '' });
            if (alive) { saveDraft(); drawAtts(); summary(); }
          }).catch(function (e) {
            a.status = 'err'; a.err = e.message;
            if (e.code === 'AUTH_REQUIRED') askPin();
            if (alive) drawAtts();
          });
      }
      function addPhotos(files) {
        var room = MAX_ATT - attCount();
        if (files.length > room) App.ui.toast('แนบได้อีก ' + Math.max(0, room) + ' รูป (สูงสุด ' + MAX_ATT + ' รูปต่อเอกสาร)', 'warn');
        files.slice(0, Math.max(0, room)).forEach(function (file) {
          var mime = App.ui.fileMime(file);
          if (!/^image\/(jpeg|png|webp)$/.test(mime)) { App.ui.toast('"' + file.name + '" ไม่ใช่รูป JPG / PNG / WEBP — ถ้าเป็นรูปจาก iPhone (HEIC) ให้ถ่ายด้วยปุ่ม “ถ่ายรูป” แทน', 'warn', 6000); return; }
          var a = { k: 'u' + (++upSeq), name: file.name, size: file.size, status: 'up' };
          st.up.push(a);
          App.ui.prepareFile(file).then(function (p) { a.prep = p; a.name = p.name; a.size = p.size; a.thumb = p.thumb || ''; uploadAtt(a); })
            .catch(function (e) { st.up = st.up.filter(function (x) { return x !== a; }); App.ui.toast(e.message, 'warn', 5000); drawAtts(); });
        });
        drawAtts();
      }

      function bind() {
        U.$('#rcvCam', view).onclick = function () { App.ui.pickFiles({ camera: true }, addPhotos); };
        U.$('#rcvPick', view).onclick = function () { App.ui.pickFiles({ accept: 'image/jpeg,image/png,image/webp' }, addPhotos); };
        drawAtts();
        U.$$('#rcvCo button', view).forEach(function (b) { b.onclick = function () { st.doc.company = b.getAttribute('data-co'); saveDraft(); render(); }; });
        U.$$('#rcvType button', view).forEach(function (b) { b.onclick = function () { st.doc.receivingType = b.getAttribute('data-t'); saveDraft(); render(); }; });
        U.$$('[data-h]', view).forEach(function (el) {
          el.addEventListener('input', function () { st.doc[el.getAttribute('data-h')] = el.value; el.classList.remove('invalid'); summary(); saveDraft(); });
        });
        var sup = U.$('#rcvSup', view);
        st.supBox = App.ui.partnerSearch(sup, U.$('#rcvSupDrop', view), {
          kind: function () { return 'SUPPLIER'; },
          onChange: function () { st.doc.supplier = st.supBox ? st.supBox.get().name : sup.value.trim(); sup.classList.remove('invalid'); supplierHint(); summary(); saveDraft(); },
          onError: function (e) { if (st.supBox) { st.supBox.err = 'โหลดฐานข้อมูลลูกค้า/ผู้จำหน่ายไม่ได้: ' + e.message; supplierHint(); } }
        });
        supplierHint();
        U.$('#rcvAdd', view).onclick = function () { var its = st.doc.items; its.push(blankItem((its[its.length - 1] || {}).unit)); redrawRows(its.length - 1, 'crop'); };
        bindRows();
      }

      /** สรุปจำนวนรับเข้า — แยกทีละรายการ (รายการซ้ำก็แสดงแยก) แล้วรวมตามหน่วย */
      function summary() {
        var box = U.$('#rcvSummary', view); if (!box) return;
        var d = st.doc, t = totals(d.items), co = (st.init.companies || []).filter(function (c) { return c.code === d.company; })[0];
        var lines = d.items.filter(filled).map(function (it, i) {
          var q = toNum(it.quantity), p = toNum(it.package), w = toNum(it.netWeight);
          var sub = [it.lotNumber ? 'Lot ' + U.esc(it.lotNumber) : '', it.productCode ? '<span class="mono">' + U.esc(it.productCode) + '</span>' : '',
            p > 0 ? fmt(p, 0, 3) + ' หีบห่อ' : '', w > 0 ? fmt(w, 3, 3) + ' kg' : ''].filter(Boolean).join(' · ');
          return '<div class="row rcv-sum-line"><span class="grow"><span class="muted">' + (i + 1) + '.</span> ' + (U.esc([it.crop, it.variety].filter(Boolean).join(' ')) || '<span class="muted">(ยังไม่ระบุ)</span>') +
            (sub ? '<span class="rcv-sum-sub">' + sub + '</span>' : '') + '</span>' +
            '<span class="num" style="color:var(--success)">' + (q > 0 ? '+' + fmt(q, 0, 3) + ' ' + U.esc(abbr(it.unit)) : '–') + '</span></div>';
        }).join('');
        var qty = t.qty.length ? t.qty.map(function (x) { return fmt(x.value, 0, 3) + ' ' + U.esc(abbr(x.unit)); }).join('<br>') : '–';
        box.innerHTML = '<h3 class="card-title" style="margin-bottom:8px">สรุปจำนวนรับเข้า</h3>' +
          (co ? '<div class="row"><span class="muted">บริษัท</span><span>' + U.coLogo(co.code, 16) + ' <b>' + co.code + '</b></span></div>' : '') +
          '<div class="row"><span class="muted">เลขที่</span><b class="mono">' + (d.receivingNo ? U.esc(d.receivingNo) : '<span class="muted" style="font-weight:500">ออกเลขอัตโนมัติ (RCV-YYMM-0001)</span>') + '</b></div>' +
          '<div class="row"><span class="muted">ประเภท</span><span>' + (d.receivingType === 'Sample' ? '<span class="pill low nodot">Sample</span>' : 'Regular') + '</span></div>' +
          '<div class="rcv-sum-h">รายการ</div>' + (lines || '<div class="muted small" style="padding:6px 0">ยังไม่มีรายการ</div>') +
          '<div class="rcv-sum-h">รวม</div>' +
          '<div class="row"><span class="muted">Total Items</span><b class="num">' + fmt(t.items, 0, 0) + '</b></div>' +
          '<div class="row"><span class="muted">Total Packages</span><b class="num">' + fmt(t.packages, 0, 3) + '</b></div>' +
          '<div class="row"><span class="muted">Total Quantity</span><b class="num" style="text-align:right">' + qty + '</b></div>' +
          '<div class="row"><span class="muted">Total Net Weight</span><b class="num">' + fmt(t.weight, 3, 3) + ' kg</b></div>' +
          '<div class="row"><span class="muted">รูปใบเสร็จ / ใบส่งของ</span><span>' + (d.attachments.length ? I('image') + ' <b>' + d.attachments.length + '</b> รูป' : '<span class="muted">ไม่มี</span>') + (st.up.length ? ' <span class="muted small">(+' + st.up.length + ' กำลังอัปโหลด)</span>' : '') + '</span></div>' +
          '<button class="btn primary lg block" id="rcvSave" style="margin-top:12px"' + (t.items ? '' : ' disabled') + '>' + I('check') + ' ' + (d.receivingNo ? 'บันทึกการแก้ไข' : 'บันทึกเอกสาร') + '</button>' +
          '<div class="rcv-btns"><button class="btn sm" id="rcvPrint"' + (t.items ? '' : ' disabled') + '>' + I('download') + ' พิมพ์ A4</button>' +
          '<button class="btn sm ghost" id="rcvNew">' + I('plus') + ' เอกสารใหม่</button></div>' +
          (d.receivingNo && !dirty() ? '<div class="muted small" style="margin-top:8px;display:flex;gap:6px">' + I('checkCircle') + '<span>บันทึกแล้ว · ไม่มีการแก้ไขค้าง</span></div>' :
            d.receivingNo ? '<div class="muted small" style="margin-top:8px;display:flex;gap:6px;color:var(--warning-700)">' + I('alert') + '<span>มีการแก้ไขที่ยังไม่บันทึก</span></div>' : '') +
          '<div class="muted small" style="margin-top:10px;display:flex;gap:6px">' + I('info') + '<span>เป็นเอกสารรับของ ไม่ปรับยอดสต๊อก — รับเข้าสต๊อกที่หน้า “รับสินค้าเข้า”</span></div>';
        U.$('#rcvSave', view).onclick = submit;
        U.$('#rcvPrint', view).onclick = function () { if (d.receivingNo && dirty()) App.ui.toast('พิมพ์ฉบับที่ยังไม่บันทึก — แสดงข้อมูลบนหน้าจอขณะนี้', 'warn'); printWithImages(st.doc); };
        U.$('#rcvNew', view).onclick = newDoc;
      }

      function newDoc() {
        var go = function () { st.doc = blankDoc(st.doc.company); st.up = []; st.requestId = U.uuid(); st.saved = ''; st.editKey = null; saveDraft(); st.tab = 'form'; render(); };
        if (!st.doc.items.some(filled) || (st.doc.receivingNo && !dirty())) return go();
        App.ui.confirm({ title: 'เริ่มเอกสารใหม่', body: 'ล้างข้อมูลที่กรอกไว้บนหน้าจอ' + (st.doc.receivingNo ? ' (การแก้ไขที่ยังไม่บันทึกของ ' + U.esc(st.doc.receivingNo) + ' จะหายไป)' : ' (ยังไม่ได้บันทึก)') + '?', okText: 'ล้างและเริ่มใหม่', okClass: 'danger' })
          .then(function (ok) { if (ok) go(); });
      }

      function need(sel, msg) { var el = U.$(sel, view); if (el) { el.focus(); el.classList.add('invalid'); } App.ui.toast(msg, 'warn'); }

      function submit() {
        if (st.busy) return;
        var d = st.doc;
        if (st.up.some(function (a) { return a.status === 'up'; })) return App.ui.toast('รอรูปแนบอัปโหลดให้เสร็จก่อนบันทึก', 'warn');
        if (st.up.length) return App.ui.toast('มีรูปที่อัปโหลดไม่สำเร็จ — กดลองใหม่ หรือนำออกก่อนบันทึก', 'warn', 5000);
        if (!d.company) return App.ui.toast('กรุณาเลือกบริษัทที่รับเข้าในนาม', 'warn');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d.receivingDate || '')) return need('#rcvDate', 'กรุณาระบุ Receiving Date');
        if (!String(d.supplier || '').trim()) return need('#rcvSup', 'กรุณาระบุ Supplier');
        if (!String(d.receivedBy || '').trim()) return need('#rcvBy', 'กรุณาระบุ Received By');
        var bad = null;
        d.items.forEach(function (it, i) {
          if (bad || !filled(it)) return;
          if (!String(it.crop || '').trim()) bad = ['[data-i="' + i + '"][data-f="crop"]', 'รายการที่ ' + (i + 1) + ': กรุณาระบุ Crop'];
          else if (!String(it.variety || '').trim()) bad = ['[data-i="' + i + '"][data-f="variety"]', 'รายการที่ ' + (i + 1) + ': กรุณาระบุ Variety'];
          else ['package', 'quantity', 'netWeight'].forEach(function (f) {
            if (bad) return;
            var v = String(it[f] == null ? '' : it[f]).replace(/,/g, '').trim(), r = NUM_RULE[f];
            if (v && !(/^\d+(\.\d+)?$/.test(v) && (r.dec ? (v.split('.')[1] || '').length <= r.dec : v.indexOf('.') < 0)))
              bad = ['#rcv_' + i + '_' + f, 'รายการที่ ' + (i + 1) + ': ' + r.label + (r.dec ? ' ทศนิยมได้ไม่เกิน ' + r.dec + ' ตำแหน่ง' : ' ต้องเป็นจำนวนเต็ม')];
          });
          if (!bad && toNum(it.quantity) > 0 && !it.unit) bad = ['#rcv_' + i + '_unit', 'รายการที่ ' + (i + 1) + ': กรุณาเลือกหน่วย'];
        });
        if (bad) return need(bad[0], bad[1]);
        var items = d.items.filter(filled).map(function (it) {
          var o = {}; FIELDS.forEach(function (f) { o[f] = NUMF[f] ? String(it[f] == null ? '' : it[f]).replace(/,/g, '') : String(it[f] || '').trim(); }); return o;
        });
        if (!items.length) return App.ui.toast('กรุณาเพิ่มรายการเมล็ดพันธุ์อย่างน้อย 1 รายการ', 'warn');
        st.busy = true;
        var btn = U.$('#rcvSave', view);
        App.ui.btnBusy(btn, true, 'กำลังบันทึก…');
        S.operator(d.receivedBy);
        var ek = st.editKey && st.editKey.no === d.receivingNo ? st.editKey.key : '';
        var send = function (pin) {
          var body = {
            token: S.token(), requestId: st.requestId, editKey: ek,
            doc: { receivingNo: d.receivingNo, company: d.company, receivingType: d.receivingType, receivingDate: d.receivingDate, supplier: d.supplier, referenceNo: d.referenceNo, receivedBy: d.receivedBy, items: items,
              attachments: d.attachments.map(function (a) { return { id: a.id, thumb: a.thumb || '' }; }) }
          };
          if (pin) { body.pin = pin; body.clientId = S.getClientId(); }
          return App.api.call('rcvSave', body);
        };
        send().catch(function (e) {
          // แก้ไขเอกสารเดิมแต่กุญแจแก้ไขหมดอายุ / ยังไม่ได้กรอก PIN → ขอ PIN แล้วบันทึกพร้อม PIN (ตรวจที่ Backend)
          if (e.code !== 'PIN_REQUIRED') throw e;
          return App.ui.pin('บันทึกการแก้ไข ' + d.receivingNo, { title: 'กรอก PIN เพื่อบันทึกการแก้ไข', submit: send }).then(function (r) {
            if (r) return r;
            var c = new Error('ยกเลิกการบันทึกการแก้ไข'); c.code = 'CANCELLED'; throw c;
          });
        }).then(function (r) {
          st.busy = false;
          d.receivingNo = r.receivingNo;
          d.items = items.length ? items.map(function (x) { return x; }) : d.items;
          st.saved = JSON.stringify(d); st.list = null; saveDraft();
          U.vibrate(40);
          App.ui.toast(r.duplicate ? 'เอกสารนี้ถูกบันทึกไปแล้ว: ' + r.receivingNo : (r.created ? 'บันทึกเอกสาร ' : 'บันทึกการแก้ไข ') + r.receivingNo + ' สำเร็จ', 'ok', 4000);
          if (alive && st.tab === 'form') render();
        }).catch(function (e) {
          st.busy = false;
          App.ui.btnBusy(btn, false);
          if (e.code === 'AUTH_REQUIRED') { App.ui.toast(e.message, 'warn'); askPin(); return; }
          App.ui.toast(e.message, e.code === 'CANCELLED' ? 'warn' : 'err', e.code === 'CANCELLED' ? 3000 : 7000);
        });
      }

      /* ---------------- ประวัติเอกสาร ---------------- */
      function loadList() {
        App.api.call('rcvList', { token: S.token() }).then(function (r) { st.list = r.rows || []; st.listErr = null; if (alive && st.tab === 'history') renderHistory(); })
          .catch(function (e) { st.listErr = e; if (e.code === 'AUTH_REQUIRED') return askPin(); if (alive && st.tab === 'history') renderHistory(); });
      }
      function renderHistory() {
        if (!st.list && !st.listErr) { view.innerHTML = head() + App.ui.loading(8); bindTabs(); loadList(); return; }
        if (st.listErr && !st.list) { view.innerHTML = head() + App.ui.errorBox(st.listErr); bindTabs(); return; }
        var cos = (st.init && st.init.companies) || [{ code: 'BSI' }, { code: 'SPK' }, { code: 'OBI' }, { code: 'KSI' }];
        view.innerHTML = head() + '<div class="card"><div class="toolbar rcv-tools"><input class="input" id="rcvQ" placeholder="ค้นหาเลขที่ / Supplier / Reference / ผู้รับ" value="' + U.esc(st.q) + '">' +
          '<select class="select input" id="rcvFco"><option value="">ทุกบริษัท</option>' + cos.map(function (c) { return '<option' + (st.fco === c.code ? ' selected' : '') + '>' + c.code + '</option>'; }).join('') + '</select>' +
          '<button class="btn sm" id="rcvReload">' + I('refresh') + ' รีเฟรช</button></div><div id="rcvList"></div></div>';
        bindTabs();
        var q = U.$('#rcvQ', view);
        q.addEventListener('input', U.debounce(function () { st.q = q.value; drawList(); }, 150));
        U.$('#rcvFco', view).onchange = function () { st.fco = this.value; drawList(); };
        U.$('#rcvReload', view).onclick = function () { st.list = null; renderHistory(); };
        drawList();
      }
      function drawList() {
        var box = U.$('#rcvList', view); if (!box) return;
        var q = U.norm(st.q);
        var rows = st.list.filter(function (r) {
          if (st.fco && r.company !== st.fco) return false;
          return !q || U.norm([r.receivingNo, r.supplier, r.referenceNo, r.receivedBy, r.companyName].join(' ')).indexOf(q) >= 0;
        });
        if (!rows.length) { box.innerHTML = '<div class="empty muted" style="padding:28px;text-align:center">' + (st.list.length ? 'ไม่พบเอกสารที่ตรงกับการค้นหา' : 'ยังไม่มีเอกสาร') + '</div>'; return; }
        box.innerHTML = '<div class="table-wrap"><table class="t"><thead><tr><th>เลขที่</th><th>วันที่รับ</th><th>บริษัท</th><th>Supplier</th><th>Reference</th><th>ผู้รับ</th><th class="r">รายการ</th><th class="r">หีบห่อ</th><th class="r">Net Wt (kg)</th><th></th></tr></thead><tbody>' +
          rows.slice(0, 300).map(function (r) {
            return '<tr><td><a href="javascript:void 0" class="mono" data-open="' + U.esc(r.receivingNo) + '"><b>' + U.esc(r.receivingNo) + '</b></a>' + (r.receivingType === 'Sample' ? ' <span class="pill low nodot">Sample</span>' : '') + '</td>' +
              '<td>' + U.esc(dmy(r.receivingDate)) + '</td><td>' + (r.company ? U.coLogo(r.company, 16) + ' ' + r.company : '<span class="muted small">' + U.esc(r.companyName || '–') + '</span>') + '</td>' +
              '<td>' + U.esc(r.supplier) + '</td><td class="mono">' + U.esc(r.referenceNo || '–') + '</td><td>' + U.esc(r.receivedBy) + '</td>' +
              '<td class="r num">' + fmt(r.totalItems, 0, 0) + '</td><td class="r num">' + fmt(r.totalPackages, 0, 3) + '</td><td class="r num">' + fmt(r.totalNetWeight, 3, 3) + '</td>' +
              '<td class="rcv-act"><button class="icon-btn sm" data-print="' + U.esc(r.receivingNo) + '" title="พิมพ์" aria-label="พิมพ์">' + I('download') + '</button>' +
              '<button class="icon-btn sm" data-edit="' + U.esc(r.receivingNo) + '" title="แก้ไขเอกสาร (ต้องกรอก PIN)" aria-label="แก้ไขเอกสาร">' + I('edit') + '</button>' +
              '<button class="icon-btn sm" data-delete="' + U.esc(r.receivingNo) + '" title="ลบเอกสาร" aria-label="ลบเอกสาร">' + I('trash') + '</button></td></tr>';
          }).join('') + '</tbody></table></div>' + (rows.length > 300 ? '<div class="muted small" style="padding:8px">แสดง 300 จาก ' + rows.length + ' เอกสาร — ค้นหาเพื่อกรอง</div>' : '');
        U.$$('[data-open]', box).forEach(function (a) { a.onclick = function () { openDoc(a.getAttribute('data-open')); }; });
        U.$$('[data-print]', box).forEach(function (b) {
          b.onclick = function () {
            var w = window.open('', '_blank');   // เปิดหน้าต่างทันทีตอนคลิก (กัน popup blocker) แล้วค่อยเขียนเอกสาร
            App.api.call('rcvGet', { token: S.token(), no: b.getAttribute('data-print') }).then(function (d) { printWithImages(d, w); })
              .catch(function (e) { try { w && w.close(); } catch (x) {} App.ui.toast(e.message, 'err'); });
          };
        });
        U.$$('[data-delete]', box).forEach(function (b) { b.onclick = function () { delDoc(b.getAttribute('data-delete')); }; });
        U.$$('[data-edit]', box).forEach(function (b) { b.onclick = function () { openDoc(b.getAttribute('data-edit')); }; });
      }
      /** เปิดเอกสารเพื่อแก้ไข — ต้องกรอก PIN (ตรวจที่ Backend) ได้กุญแจแก้ไขเฉพาะเลขที่นี้ */
      function openDoc(no) {
        var go = function () {
          App.ui.pin('แก้ไขเอกสาร ' + no, {
            title: 'กรอก PIN เพื่อแก้ไขเอกสาร',
            submit: function (pin) { return App.api.call('rcvEditKey', { token: S.token(), no: no, pin: pin, clientId: S.getClientId() }); }
          }).then(function (r) { if (r && r.editKey) { st.editKey = { no: no, key: r.editKey }; load(); } });
        };
        var load = function () {
          App.api.call('rcvGet', { token: S.token(), no: no }).then(function (d) {
            st.doc = { receivingNo: d.receivingNo, company: d.company, receivingType: d.receivingType, receivingDate: d.receivingDate, supplier: d.supplier, referenceNo: d.referenceNo, receivedBy: d.receivedBy,
              items: (d.items || []).map(function (it) { var o = {}; FIELDS.forEach(function (f) { o[f] = it[f] == null ? '' : String(it[f]); }); if (!o.unit) o.unit = 'กิโลกรัม'; return o; }) };
            st.doc.attachments = (d.attachments || []).map(function (a) { return { id: a.id, name: a.name, mime: a.mime, size: a.size, thumb: a.thumb || '' }; }); st.up = [];
            if (!st.doc.items.length) st.doc.items.push(blankItem());
            st.saved = JSON.stringify(st.doc); st.requestId = U.uuid(); saveDraft();
            if (!d.company) App.ui.toast('ชื่อบริษัทในเอกสารนี้ไม่ตรงกับรายการบริษัท — กรุณาเลือกบริษัทก่อนบันทึก', 'warn', 6000);
            st.tab = 'form'; if (alive) render();
          }).catch(function (e) { App.ui.toast(e.message, 'err'); });
        };
        // เอกสารเดียวกับที่เปิดแก้ไขอยู่แล้ว → กลับไปหน้าแก้ไข (ไม่ทับงานที่ยังไม่บันทึก)
        if (st.doc.receivingNo === no && st.editKey && st.editKey.no === no) { st.tab = 'form'; render(); return; }
        if (!st.doc.items.some(filled) || !dirty()) return go();
        App.ui.confirm({ title: 'เปิดเอกสาร ' + U.esc(no), body: 'ข้อมูลที่กรอกค้างไว้บนหน้าจอ (ยังไม่บันทึก) จะถูกแทนที่', okText: 'เปิดเอกสาร', okClass: 'primary' }).then(function (ok) { if (ok) go(); });
      }
      /** ลบเอกสาร — ยืนยัน แล้วกรอก PIN (ตรวจที่ Backend ทุกครั้ง) */
      function delDoc(no) {
        App.ui.confirm({ title: 'ลบเอกสาร ' + U.esc(no), body: 'ลบใบรับเข้า <b class="mono">' + U.esc(no) + '</b> และรายการทั้งหมดออกจากชีต — <b>กู้คืนไม่ได้</b> (บันทึกผู้ลบใน Audit Log) · ขั้นต่อไปต้องกรอก PIN', okText: 'ลบเอกสาร', okClass: 'danger' })
          .then(function (ok) {
            if (!ok) return;
            return App.ui.pin('ลบเอกสาร ' + no, {
              title: 'กรอก PIN เพื่อลบเอกสาร',
              submit: function (pin) { return App.api.call('rcvDelete', { token: S.token(), no: no, pin: pin, clientId: S.getClientId() }); }
            }).then(function (r) {
              if (!r) return;
              App.ui.toast('ลบเอกสาร ' + no + ' แล้ว', 'ok');
              if (st.doc.receivingNo === no) { st.doc = blankDoc(st.doc.company); st.saved = ''; st.requestId = U.uuid(); st.editKey = null; saveDraft(); }
              st.list = null; if (alive) renderHistory();
            });
          });
      }

      render();
      if (!can()) askPin();
      var off = S.on('session', function () {
        if (!alive || st.busy) return;
        if (can()) { if (st.initErr && st.initErr.code === 'AUTH_REQUIRED') st.initErr = null; if (st.listErr && st.listErr.code === 'AUTH_REQUIRED') { st.listErr = null; st.list = null; } }
        render();
      });
      return function () { alive = false; off(); };
    }
  };

  /* ---------------- พิมพ์ A4 (ขาว-ดำ · Sarabun · ย่อให้พอดี 1 แผ่นอัตโนมัติ) ---------------- */
  var PRINT_CSS = [
    '#printArea{font-family:"Sarabun",sans-serif;color:#000;background:#fff;font-size:var(--fs,10pt);line-height:1.3;-webkit-print-color-adjust:exact;print-color-adjust:exact;width:200mm;margin:0 auto}',
    '.doc{display:flex;flex-direction:column}',
    '#printArea.single .doc{zoom:var(--zoom,1);width:calc(200mm / var(--zoom,1));min-height:calc(280mm / var(--zoom,1))}',
    '.p-grow{flex:1 1 auto;min-height:var(--sp)}',
    '.p-top{display:flex;align-items:center;justify-content:center;gap:4mm;padding-bottom:calc(var(--sp) * .7)}',
    '.p-top img{width:calc(var(--fs) * 4.2);height:calc(var(--fs) * 4.2);object-fit:contain;filter:grayscale(1) contrast(1.1)}',
    '.p-company{font-weight:700;font-size:calc(var(--fs) * 1.5);line-height:1.2}',
    '.p-bar{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:4mm;border-top:2px solid #000;border-bottom:.8px solid #000;padding:calc(var(--pad) * 1.6) 1mm;margin-bottom:var(--sp)}',
    '.p-bar .l{font-size:calc(var(--fs) * .85);color:#444}',
    '.p-bar .c{font-weight:700;font-size:calc(var(--fs) * 1.55);letter-spacing:1.5px;white-space:nowrap}',
    '.p-bar .r{text-align:right;font-weight:700;white-space:nowrap}',
    '.p-bar .r small{display:block;font-weight:500;font-size:calc(var(--fs) * .8);color:#444}',
    '.p-draft{border:1px dashed #000;padding:.3mm 2mm;font-weight:700;display:inline-block}',
    '.p-type{display:inline-block;border:1.5px solid #000;padding:0 2mm;margin-left:2.5mm;font-size:calc(var(--fs) * .95);letter-spacing:1px;vertical-align:middle}',
    'table.p-info{width:100%;border-collapse:collapse;margin-bottom:var(--sp);table-layout:fixed}',
    '.p-info td{border:.8px solid #888;padding:var(--pad) calc(var(--pad) * 1.8);vertical-align:top;overflow-wrap:anywhere}',
    '.p-info td.k{background:#ebebeb;font-weight:700;width:17%;white-space:nowrap}',
    '.p-info td.v{width:33%}',
    'table.p-items{width:100%;border-collapse:collapse;table-layout:auto}',
    '.p-items th{background:#d9d9d9;border:.8px solid #444;font-weight:700;padding:var(--pad) 1.2mm;text-align:center;vertical-align:middle;line-height:1.2;white-space:nowrap}',
    '.p-items td{border:.8px solid #777;padding:var(--pad) 1.4mm;vertical-align:middle;white-space:nowrap}',
    '.p-items td.rm{white-space:normal;overflow-wrap:anywhere;min-width:22mm}',
    '#printArea.one .p-items td.rm{white-space:nowrap}',
    '.p-items tbody tr:nth-child(even) td{background:#f3f3f3}',
    '.p-items .r{text-align:right}.p-items .c{text-align:center}',
    'table.p-sum{width:100%;border-collapse:collapse;table-layout:fixed;margin-top:calc(var(--sp) * .8)}',
    '.p-sum td{border:.8px solid #777;padding:var(--pad) calc(var(--pad) * 1.6);text-align:center;vertical-align:middle}',
    '.p-sum tr.k td{background:#ebebeb;font-weight:700;font-size:calc(var(--fs) * .9)}',
    '.p-sum tr.v td{font-weight:700;font-size:calc(var(--fs) * 1.1)}',
    '.p-sum tr.v td.qd{padding:calc(var(--pad) * .6) calc(var(--pad) * 1.6);font-size:var(--fs)}',
    'table.p-qd{width:100%;border-collapse:collapse;table-layout:fixed}',
    '.p-qd td{border:0!important;padding:.25mm 0!important;text-align:left;font-weight:400;white-space:nowrap;font-size:var(--fs)!important}',
    '.p-qd td.n{width:6mm;padding-right:1mm!important;color:#444}',
    '.p-qd td.nm{overflow:hidden;text-overflow:ellipsis}',
    '.p-qd td.q{width:36%;text-align:right;padding-left:2mm!important}',
    '.p-qd tr.tt td{border-top:.8px solid #777!important;font-weight:700;font-size:calc(var(--fs) * 1.1)!important;padding-top:.6mm!important}',
    '.p-sign{display:grid;grid-template-columns:1fr 1fr;gap:10mm;break-inside:avoid;page-break-inside:avoid}',
    '.p-sign .box{border:.8px solid #777;padding:calc(var(--pad) * 2) 5mm calc(var(--pad) * 2.2);text-align:center}',
    '.p-sign .ttl{font-weight:700}.p-sign .line{border-bottom:.8px solid #000;height:var(--sig);margin:0 6mm}',
    '.p-sign .nm{margin-top:1.2mm}.p-sign .dt{margin-top:calc(var(--pad) * 1.4);color:#333}',
    /* รูปใบเสร็จ / ใบส่งของ: อยู่ในพื้นที่ว่างระหว่างตารางสรุปกับช่องลงชื่อ · ขนาดคำนวณจากที่ว่างจริง (fitScript) ไม่ทับข้อมูล */
    '.p-att{margin-top:calc(var(--sp) * 1.2);break-inside:avoid;page-break-inside:avoid}',
    '.p-att-h{display:flex;justify-content:space-between;gap:4mm;font-weight:700;font-size:calc(var(--fs) * .9);border-bottom:.8px solid #777;padding-bottom:.8mm;margin-bottom:1.6mm}',
    '.p-att-h span{font-weight:400;color:#444}',
    '.p-att-g{display:grid;grid-template-columns:repeat(var(--ac,3),minmax(0,1fr));gap:2.5mm 3mm;align-items:start}',
    '.p-att figure{margin:0;min-width:0;text-align:center;break-inside:avoid;page-break-inside:avoid}',
    '.p-att img{display:block;margin:0 auto;max-width:100%;max-height:var(--ah,40mm);width:auto;height:auto;border:.6px solid #999;background:#fff}',
    '.p-att figcaption{font-size:calc(var(--fs) * .75);color:#333;margin-top:.6mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.p-page2{break-before:page;page-break-before:always;width:200mm}',
    '.p-page2 .p-att{margin-top:0}',
    '.p-page2 .p-ref{font-size:calc(var(--fs) * .85);color:#444;margin-bottom:1.5mm}',
    '@media screen{.p-page2{margin-top:10mm}}',
    '@page{size:A4 portrait;margin:5mm}',
    'html,body{margin:0;background:#fff}',
    '@media screen{body{background:#e9e9ec;padding:12px 0}#printArea{padding:5mm;box-sizing:content-box;box-shadow:0 2px 12px rgba(0,0,0,.15)}}',
    '@media print{#printArea{padding:0}.p-tools{display:none!important}}',
    '.p-tools{position:sticky;top:0;left:0;z-index:10;display:flex;gap:8px;align-items:center;padding:10px 12px;padding-top:max(10px,env(safe-area-inset-top));margin:-12px 0 12px;background:rgba(255,255,255,.96);border-bottom:1px solid #d4d4d8;font-family:"Sarabun",system-ui,sans-serif;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}',
    '.p-tools button{font:inherit;font-size:16px;font-weight:600;border-radius:12px;padding:10px 16px;border:1px solid #d4d4d8;background:#fff;color:#111;cursor:pointer;min-height:44px}',
    '.p-tools .pri{background:#1e3a8a;border-color:#1e3a8a;color:#fff;margin-left:auto}'
  ].join('\n');

  function esc(s) { return App.util.esc(s == null ? '' : s); }

  function buildPrintHtml(d, imgs) {
    var t = totals(d.items || []), co = null;
    (APP_RCV_COMPANIES()).forEach(function (c) { if (c.code === d.company || c.name === d.companyName) co = c; });
    var name = co ? co.name : (d.companyName || '');
    var logo = co && App.util.coLogoSrc(co.code) ? new URL(App.util.coLogoSrc(co.code), location.href).href : '';
    var now = new Date(), pad = function (n) { return (n < 10 ? '0' : '') + n; };
    var printed = pad(now.getDate()) + '/' + pad(now.getMonth() + 1) + '/' + now.getFullYear() + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes());
    var cell = function (v, min, max) { var n = toNum(v); return n == null || isNaN(n) ? '' : fmt(n, min, max); };
    var list = (d.items || []).filter(filled);
    var rows = list.map(function (it, i) {
      var q = toNum(it.quantity);
      return '<tr><td class="c">' + (i + 1) + '</td><td>' + esc(it.crop) + '</td><td>' + esc(it.variety) + '</td><td>' + esc(it.productCode) + '</td><td>' + esc(it.lotNumber) + '</td>' +
        '<td class="r">' + cell(it.package, 0, 3) + '</td><td class="r">' + cell(it.quantity, 0, 3) + (q != null && !isNaN(q) ? ' ' + esc(abbr(it.unit)) : '') + '</td>' +
        '<td class="r">' + cell(it.netWeight, 3, 3) + '</td><td class="rm">' + esc(it.remarks) + '</td></tr>';
    }).join('');
    // Total Quantity แยกทีละรายการ แล้วรวมตามหน่วย
    var qty = '<table class="p-qd">' + list.map(function (it, i) {
      var q = toNum(it.quantity);
      return '<tr><td class="n">' + (i + 1) + '.</td><td class="nm">' + esc([it.crop, it.variety].filter(Boolean).join(' ')) + (it.lotNumber ? ' · ' + esc(it.lotNumber) : '') + '</td>' +
        '<td class="q">' + (q != null && !isNaN(q) ? fmt(q, 0, 3) + ' ' + esc(abbr(it.unit)) : '-') + '</td></tr>';
    }).join('') + (t.qty.length ? t.qty.map(function (x, k) {
      return '<tr class="tt"><td class="n"></td><td class="nm">' + (k ? '' : 'รวม') + '</td><td class="q">' + fmt(x.value, 0, 3) + ' ' + esc(abbr(x.unit)) + '</td></tr>';
    }).join('') : '') + '</table>';
    var hasWt = list.some(function (it) { var w = toNum(it.netWeight); return w != null && !isNaN(w); });
    var no = d.receivingNo || '', sp = function (n) { return new Array(n + 1).join('&nbsp;'); };
    return '<div class="doc"><div class="p-top">' + (logo ? '<img src="' + esc(logo) + '" alt="">' : '') + '<div><div class="p-company">' + esc(name) + '</div></div></div>' +
      '<div class="p-bar"><div class="l">Printed ' + esc(printed) + '</div><div class="c">SEED RECEIVING FORM' + (d.receivingType === 'Sample' ? '<span class="p-type">SAMPLE</span>' : '') + '</div>' +
      '<div class="r">' + (no ? '<small>Receiving No.</small>' + esc(no) : '<span class="p-draft">DRAFT · ยังไม่บันทึก</span>') + '</div></div>' +
      '<table class="p-info"><tr><td class="k">Receiving No.</td><td class="v"><b>' + esc(no || '-') + '</b></td><td class="k">Receiving Date</td><td class="v">' + esc(dmy(d.receivingDate)) + '</td></tr>' +
      '<tr><td class="k">Supplier</td><td class="v">' + esc(d.supplier) + '</td><td class="k">Reference No.</td><td class="v">' + esc(d.referenceNo || '-') + '</td></tr>' +
      '<tr><td class="k">Received By</td><td class="v">' + esc(d.receivedBy) + '</td><td class="k">Receiving Type</td><td class="v">' + (d.receivingType === 'Sample' ? '<b>Sample</b>' : 'Regular / รับเข้าปกติ') + '</td></tr></table>' +
      '<table class="p-items">' +
      '<thead><tr><th>No.</th><th>Crop</th><th>Variety</th><th>Product Code</th><th>Lot Number</th><th>Package</th><th>Quantity</th><th>Net Weight (kg)</th><th>Remarks</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<table class="p-sum"><colgroup><col style="width:13%"><col style="width:13%"><col style="width:56%"><col style="width:18%"></colgroup>' +
      '<tr class="k"><td>Total Items</td><td>Total Packages</td><td>Total Quantity</td><td>Total Net Weight</td></tr>' +
      '<tr class="v"><td>' + fmt(t.items, 0, 0) + '</td><td>' + fmt(t.packages, 0, 3) + '</td><td class="qd">' + qty + '</td><td>' + (hasWt ? fmt(t.weight, 3, 3) + ' kg' : '-') + '</td></tr></table>' +
      attHtml(imgs, no) +
      '<div class="p-grow"></div><div class="p-sign">' +
      '<div class="box"><div class="ttl">Received By / ผู้รับสินค้า</div><div class="line"></div><div class="nm">( ' + (esc(d.receivedBy) || sp(40)) + ' )</div><div class="dt">Date ......../......../............</div></div>' +
      '<div class="box"><div class="ttl">Checked By / ผู้ตรวจสอบ</div><div class="line"></div><div class="nm">( ' + sp(50) + ' )</div><div class="dt">Date ......../......../............</div></div>' +
      '</div></div>';
  }
  /** ส่วนรูปแนบในใบพิมพ์ (ตำแหน่ง/ขนาดจริงจัดใน fitScript) */
  function attHtml(imgs, no) {
    if (!imgs || !imgs.length) return '';
    return '<div class="p-att" id="pAtt" data-no="' + esc(no || 'DRAFT') + '"><div class="p-att-h">รูปใบเสร็จ / ใบส่งของ (Attachments)<span>' + imgs.length + ' รูป</span></div><div class="p-att-g">' +
      imgs.map(function (m, i) {
        return '<figure><img src="' + esc(m.src) + '" alt="รูปแนบที่ ' + (i + 1) + '"><figcaption>' + (i + 1) + '. ' + esc(m.name) + (m.low ? ' (ภาพย่อ)' : '') + '</figcaption></figure>';
      }).join('') + '</div></div>';
  }

  /** พิมพ์พร้อมรูปแนบ: ใช้รูปเต็มที่มีในเครื่อง หรือโหลดผ่าน API (rcvAttachment) · โหลดไม่ได้ใช้ภาพย่อแทน */
  function printWithImages(d, w) {
    var atts = d.attachments || [];
    w = w || window.open('', '_blank');
    if (!w) { App.ui.toast('เบราว์เซอร์บล็อกหน้าต่างพิมพ์ — กรุณาอนุญาต Pop-up', 'warn', 6000); return; }
    if (!atts.length) return printDoc(d, w);
    try { w.document.open(); w.document.write('<p style="font-family:sans-serif;padding:24px;color:#555">กำลังเตรียมเอกสารและรูปแนบ…</p>'); } catch (e) {}
    var S = App.store;
    Promise.all(atts.map(function (a) {
      if (FULL[a.id]) return { name: a.name, src: FULL[a.id] };
      var low = { name: a.name, src: a.thumb, low: true };
      if (!d.receivingNo) return low;
      return App.api.call('rcvAttachment', { token: S.token(), no: d.receivingNo, id: a.id })
        .then(function (r) { FULL[a.id] = r.data; return { name: a.name, src: r.data }; })
        .catch(function () { return low; });
    })).then(function (imgs) {
      imgs = imgs.filter(function (m) { return m.src; });
      if (imgs.some(function (m) { return m.low; })) App.ui.toast('โหลดรูปขนาดเต็มบางรูปไม่ได้ — ใช้ภาพย่อแทน', 'warn', 5000);
      printDoc(d, w, imgs);
    });
  }
  function APP_RCV_COMPANIES() {
    return [{ code: 'BSI', name: 'บริษัท พัลซาร์ อินเตอร์เนชั่นแนล จำกัด' }, { code: 'SPK', name: 'บริษัท สุวรรณ์พิงคาร จำกัด' },
      { code: 'OBI', name: 'บริษัท ออร์บิ ไบโอไซเอนซ์ จำกัด' }, { code: 'KSI', name: 'บริษัท เค็งโคโซได อินเตอร์เนชั่นแนล จำกัด' }];
  }

  /* สคริปต์ในหน้าต่างพิมพ์: ลดขนาดตัวอักษร 10.5 → 7pt จนพอดี A4 ถ้ายังเกินจึงย่อทั้งเอกสาร (zoom) — ไม่ตัดข้อมูล แล้วสั่งพิมพ์ */
  function fitScript() {
    var pa = document.getElementById('printArea'), doc = pa.querySelector('.doc');
    var limit = 287 * 96 / 25.4 * 0.98;
    function set(fs) {
      var r = Math.max(0, Math.min(1, (fs - 7) / 3.5));
      pa.style.setProperty('--fs', fs + 'pt'); pa.style.setProperty('--pad', (0.45 + r * 1.15).toFixed(2) + 'mm');
      pa.style.setProperty('--sp', (2 + r * 3).toFixed(2) + 'mm'); pa.style.setProperty('--sig', (9 + r * 6).toFixed(2) + 'mm');
    }
    var MM = 96 / 25.4;
    /* จัดรูปแนบในกรอบ (box) ให้สูงรวมไม่เกิน free px: ลองจำนวนคอลัมน์ 1..n เลือกแบบที่รูปใหญ่ที่สุด (ไม่ครอป) → ความสูงรูปสูงสุด (px) หรือ 0 ถ้าไม่พอ */
    function layoutAtt(box, free, measure, maxH) {
      var figs = [].slice.call(box.querySelectorAll('figure')), n = figs.length, g = box.querySelector('.p-att-g');
      var best = null;
      for (var c = 1; c <= n; c++) {
        var rows = Math.ceil(n / c);
        if (c > 1 && Math.ceil(n / (c - 1)) === rows) continue;
        box.style.setProperty('--ac', c); box.style.setProperty('--ah', '0px');
        var base = measure(), ah = Math.min(maxH, (free - base) / rows - 2);
        if (ah <= 0) continue;
        var cw = (g.clientWidth - (c - 1) * 3 * MM) / c, area = 0;
        figs.forEach(function (f) {
          var im = f.querySelector('img'), iw = im.naturalWidth || 3, ih = im.naturalHeight || 4, s = Math.min(ah / ih, cw / iw, 1e9);
          area += s * s * iw * ih;
        });
        if (!best || area > best.area) best = { c: c, ah: ah, area: area };
      }
      if (!best) return 0;
      box.style.setProperty('--ac', best.c);
      var h = Math.floor(best.ah);
      box.style.setProperty('--ah', h + 'px');
      while (measure() > free && h > 20) { h -= 4; box.style.setProperty('--ah', h + 'px'); }   // กันเกินจากการปัดเศษ
      return h;
    }
    function run() {
      var fit = false;
      var tbl = doc.querySelector('.p-items');
      var att = document.getElementById('pAtt');
      if (att) att.style.display = 'none';   // จัดข้อมูลให้พอดีก่อน — รูปใช้เฉพาะที่ว่างที่เหลือ ไม่เบียดข้อมูล
      var ok = function () { return doc.scrollHeight <= limit && tbl.scrollWidth <= doc.clientWidth + 1; };
      // รอบแรก: ทุกช่องบรรทัดเดียว (รวมหมายเหตุ) · ถ้า 7pt ยังไม่พอ จึงให้หมายเหตุขึ้นบรรทัดใหม่ได้
      pa.className = 'one';
      for (var fs = 10.5; fs >= 6.999; fs -= 0.25) { set(+fs.toFixed(2)); if (ok()) { fit = true; break; } }
      if (!fit) { pa.className = ''; for (fs = 10.5; fs >= 6.999; fs -= 0.25) { set(+fs.toFixed(2)); if (ok()) { fit = true; break; } } }
      var one = pa.className;
      var z = fit ? 1 : Math.floor(Math.min(1, limit / doc.scrollHeight, doc.clientWidth / tbl.scrollWidth) * 1000) / 1000;
      pa.style.setProperty('--zoom', z);
      if (att) {
        // ที่ว่างหน้าแรกพอ (รูปสูงได้ ≥ 30 มม.) → วางระหว่างตารางสรุปกับช่องลงชื่อ · ไม่พอ → ขึ้นหน้า 2 ทั้งชุด
        att.style.display = '';
        var h = fit ? layoutAtt(att, limit, function () { return doc.scrollHeight; }, 95 * MM) : 0;
        if (h < 30 * MM) {
          var p2 = document.createElement('div');
          p2.className = 'p-page2';
          p2.innerHTML = '<div class="p-ref">เอกสารแนบของใบรับเข้า ' + att.getAttribute('data-no').replace(/[<>&"]/g, '') + ' · หน้า 2</div>';
          p2.appendChild(att);
          pa.appendChild(p2);
          layoutAtt(att, limit, function () { return p2.scrollHeight; }, 135 * MM);
        }
      }
      pa.className = 'single ' + one;
      while (doc.getBoundingClientRect().height > limit && z > 0.15) { z = Math.floor(z * 0.98 * 1000) / 1000; pa.style.setProperty('--zoom', z); }
      setTimeout(function () { try { window.focus(); window.print(); } catch (e) {} }, 300);
    }
    var imgs = [].slice.call(document.images).filter(function (i) { return !i.complete; });
    var wait = Promise.all(imgs.map(function (i) { return new Promise(function (r) { i.onload = i.onerror = r; }); }));
    var fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    Promise.race([Promise.all([wait, fonts]), new Promise(function (r) { setTimeout(r, 3000); })]).then(run);
  }

  /* แถบเครื่องมือในหน้าต่างพิมพ์ (ไม่ถูกพิมพ์): "กลับ" ปิดหน้าต่างนี้ ถ้าปิดไม่ได้ (มือถือ / แอปบนหน้าจอโฮม) จะพากลับหน้าเดิมของระบบ */
  function toolScript(back) {
    function goBack() {
      try { if (window.opener && !window.opener.closed) window.opener.focus(); } catch (e) {}
      try { window.close(); } catch (e) {}
      setTimeout(function () { if (!window.closed) location.replace(back); }, 300);
    }
    document.getElementById('pBack').onclick = goBack;
    document.getElementById('pPrint').onclick = function () { try { window.print(); } catch (e) {} };
  }
  /** พิมพ์ — w = หน้าต่างที่เปิดไว้แล้วตอนคลิก (ถ้าไม่มีจะเปิดใหม่) · imgs = รูปแนบ [{name, src}] */
  function printDoc(d, w, imgs) {
    w = w || window.open('', '_blank');
    if (!w) { App.ui.toast('เบราว์เซอร์บล็อกหน้าต่างพิมพ์ — กรุณาอนุญาต Pop-up', 'warn', 6000); return; }
    var T = function (s) { return '<' + s + '>'; };
    var html = T('!DOCTYPE html') + T('html lang="th"') + T('head') + T('meta charset="utf-8"') + T('meta name="viewport" content="width=device-width, initial-scale=1"') +
      T('title') + 'Seed Receiving Form ' + esc(d.receivingNo || '') + T('/title') +
      T('link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;500;600;700&display=swap" rel="stylesheet"') +
      T('style') + PRINT_CSS + T('/style') + T('/head') + T('body') +
      '<div class="p-tools"><button type="button" id="pBack">&larr; กลับ</button><button type="button" class="pri" id="pPrint">พิมพ์ / บันทึก PDF</button></div>' +
      '<div id="printArea">' + buildPrintHtml(d, imgs) + '</div>' +
      T('script') + '(' + toolScript.toString() + ')(' + JSON.stringify(location.href.split('?')[0].replace(/#.*$/, '') + '#/receiving') + ');' + T('/script') +
      T('script') + '(' + fitScript.toString() + ')();' + T('/script') + T('/body') + T('/html');
    try { w.document.open(); w.document.write(html); w.document.close(); }
    catch (e) { App.ui.toast('เปิดหน้าต่างพิมพ์ไม่สำเร็จ', 'err'); }
  }
})(window.App);
