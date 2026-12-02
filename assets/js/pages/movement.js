/* Stock In / Stock Out — compact guided flow with Lot tracking, confirm, idempotent submit
   Stock In  : ระบุ ชนิด / สายพันธุ์ / Lot No. / จำนวน / วันที่รับเข้า
   Stock Out : เลือก Lot ที่มียอด (FIFO แนะนำ Lot เก่าสุด) แล้วตัดได้ไม่เกินยอดของ Lot */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon, S = App.store;

  var FIELDS = ['mvCrop', 'mvVariety', 'mvLot', 'mvQty', 'mvDate', 'mvRef', 'mvOp', 'mvRemark', 'mvPurpose', 'mvPurposeOther',
    'mvExp', 'mvGerm', 'mvPurity', 'mvMoist', 'mvSupplier', 'mvLoc', 'mvLotFind'];
  var QFIELDS = { mvExp: 'expiry', mvGerm: 'germination', mvPurity: 'purity', mvMoist: 'moisture', mvSupplier: 'supplier', mvLoc: 'location' };
  function qLabels(p) {
    return p && p.category === 'BIO'
      ? { germ: 'ความมีชีวิต (Viability) %', purity: 'ความบริสุทธิ์ %', moist: 'ความชื้น %' }
      : { germ: 'ความงอก %', purity: 'ความบริสุทธิ์ %', moist: 'ความชื้น %' };
  }
  function expired(d) { return !!d && d < App.util.ymd(); }

  function lotRequired(p) { return !!p && (APP_CONFIG.LOT_CATEGORIES || []).indexOf(p.category) >= 0; }
  function labels(p) {
    var c = p && p.category;
    if (c === 'BIO') return { crop: 'ชนิดผลิตภัณฑ์ / เชื้อ', cropPh: 'เช่น ไตรโคเดอร์มา', variety: 'สายพันธุ์ (Strain)', varietyPh: 'เช่น T-01' };
    if (c === 'SEED') return { crop: 'ชนิดเมล็ด', cropPh: 'เช่น แตงกวา, ข้าวโพด', variety: 'สายพันธุ์', varietyPh: 'เช่น กรีนภัทรา' };
    return { crop: 'ชนิด', cropPh: 'ถ้ามี', variety: 'สายพันธุ์ / รุ่น', varietyPh: 'ถ้ามี' };
  }
  function lotKey(l) { return String(l || '').trim().toUpperCase(); }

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
          product: null, balance: null, lots: null, lastMeta: null, lot: null, loadingBal: false,
          requestId: U.uuid(), busy: false, done: null, keep: {}
        };
        var alive = true;
        var wantLot = params.lot != null ? String(params.lot) : null;

        function head() {
          return '<div class="page-head"><div><h1>' + I(T.icon) + ' ' + T.title + '</h1><div class="sub">' + T.en + (IN ? ' · ระบุชนิด สายพันธุ์ Lot No. และวันที่รับเข้า' : ' · เลือก Lot ที่ต้องการตัด ระบบตรวจยอดของ Lot ที่เซิร์ฟเวอร์') + '</div></div>' +
            '<div class="actions"><a class="btn sm" href="#/' + (IN ? 'stock-out' : 'stock-in') + '">' + I(IN ? 'out' : 'in') + ' ไป' + (IN ? 'ตัดสต๊อก' : 'รับเข้า') + '</a></div></div>';
        }

        function renderLocked() {
          view.innerHTML = head() + '<div class="card locked"><div class="ei">' + I('lock') + '</div>' +
            '<h2 style="margin:0 0 6px;letter-spacing:-.02em;font-size:18px">ต้องยืนยันสิทธิ์ก่อนทำรายการ</h2>' +
            '<div class="muted" style="max-width:420px;margin:0 auto 16px">โหมด Viewer ดูสต๊อกได้อย่างเดียว การ' + T.verb + 'สินค้าต้องกรอก PIN ของผู้มีสิทธิ์ทำรายการ ระบบจะตรวจสอบที่เซิร์ฟเวอร์</div>' +
            '<button class="btn primary" id="mvUnlock">' + I('unlock') + ' กรอก PIN</button></div>';
          U.$('#mvUnlock', view).onclick = askPin;
        }

        function askPin() {
          App.ui.requirePermission(perm, 'กรอก PIN เพื่อ' + T.verb + 'สินค้า').then(function (ok) { if (alive && ok) render(); });
        }

        /* keep typed values across re-renders */
        function save() { FIELDS.forEach(function (id) { var el = U.$('#' + id, view); if (el) st.keep[id] = el.value; }); }
        function restore() { FIELDS.forEach(function (id) { var el = U.$('#' + id, view); if (el && st.keep[id] != null) el.value = st.keep[id]; }); }

        function field(id, label, req, inner, cls, hint) {
          return '<div class="field' + (cls ? ' ' + cls : '') + '"><label for="' + id + '">' + label + (req ? ' <span class="req">*</span>' : '') + '</label>' + inner +
            (hint != null ? '<div class="hint" id="' + id + 'Hint">' + hint + '</div>' : '') + '</div>';
        }

        function render() {
          if (!S.can(perm)) { renderLocked(); return; }
          if (st.done) { renderDone(); return; }
          save();
          var p = st.product, dis = p ? '' : ' disabled';
          var L = labels(p), req = lotRequired(p);
          var meta = (S.snapshot && S.snapshot.lotMeta) || {};
          var dl = function (id, arr) { return '<datalist id="' + id + '">' + (arr || []).map(function (x) { return '<option value="' + U.esc(x) + '">'; }).join('') + '</datalist>'; };
          var companies = S.companies().filter(function (c) { return c.status === 'ACTIVE'; });
          var QL = qLabels(p);
          var pctIn = function (id) { return '<input class="input num" id="' + id + '" inputmode="decimal" maxlength="6" placeholder="0–100" autocomplete="off"' + dis + '>'; };

          var details;
          if (IN) {
            details =
              '<div class="fgroup-title"><span>1</span> ข้อมูล Lot</div>' +
              '<div class="form-grid c3">' +
              field('mvLot', 'Lot No.', req, '<input class="input mono" id="mvLot" list="dlLot" maxlength="40" placeholder="เช่น L2612-01" autocomplete="off" autocapitalize="characters" spellcheck="false"' + dis + '>', 'f-lot', '') +
              field('mvCrop', L.crop, req, '<input class="input" id="mvCrop" list="dlCrop" maxlength="80" placeholder="' + L.cropPh + '" autocomplete="off"' + dis + '>') +
              field('mvVariety', L.variety, req, '<input class="input" id="mvVariety" list="dlVariety" maxlength="80" placeholder="' + L.varietyPh + '" autocomplete="off"' + dis + '>') +
              '</div>' +
              '<div class="fgroup-title"><span>2</span> จำนวนและเอกสาร</div>' +
              '<div class="form-grid c3">' +
              field('mvQty', 'จำนวนที่รับเข้า', true, qtyInput(dis), '', '') +
              field('mvDate', 'วันที่รับเข้า', true, '<input class="input" id="mvDate" type="date" max="' + U.ymd() + '" value="' + U.ymd() + '"' + dis + '>') +
              field('mvRef', 'เลขที่เอกสาร', false, '<input class="input" id="mvRef" maxlength="100" placeholder="PO / ใบส่งของ"' + dis + '>') +
              field('mvOp', 'ผู้รับสินค้า', true, '<input class="input" id="mvOp" maxlength="100" value="' + U.esc(S.operator()) + '" placeholder="ชื่อ-นามสกุล"' + dis + '>') +
              field('mvRemark', 'หมายเหตุ', false, '<input class="input" id="mvRemark" maxlength="500" placeholder="ถ้ามี"' + dis + '>', 'span2') +
              '</div>' +
              '<details class="lot-q" id="mvQ"' + (st.qOpen ? ' open' : '') + '><summary><span class="fgroup-title" style="margin:0"><span>3</span> ข้อมูลคุณภาพ Lot</span>' +
              '<span class="muted small">ไม่บังคับ · วันหมดอายุ ' + (p && p.category === 'BIO' ? 'ความมีชีวิต' : 'ความงอก') + ' ผู้ผลิต ที่เก็บ</span></summary>' +
              '<div class="lot-q-note muted small" id="mvQNote"></div>' +
              '<div class="form-grid c3">' +
              field('mvExp', 'วันหมดอายุ / ตรวจซ้ำ', false, '<input class="input" id="mvExp" type="date" min="2000-01-01"' + dis + '>') +
              field('mvGerm', QL.germ, false, pctIn('mvGerm')) +
              field('mvPurity', QL.purity, false, pctIn('mvPurity')) +
              field('mvMoist', QL.moist, false, pctIn('mvMoist')) +
              field('mvSupplier', 'ผู้ผลิต / แหล่งที่มา', false, '<input class="input" id="mvSupplier" list="dlSupplier" maxlength="120" placeholder="ถ้ามี" autocomplete="off"' + dis + '>') +
              field('mvLoc', 'ที่เก็บ (คลัง / ชั้น)', false, '<input class="input" id="mvLoc" list="dlLocation" maxlength="80" placeholder="เช่น ห้องเย็น A-2" autocomplete="off"' + dis + '>') +
              '</div></details>' +
              dl('dlCrop', meta.crops) + dl('dlVariety', meta.varieties) + dl('dlSupplier', meta.suppliers) + dl('dlLocation', meta.locations) +
              '<datalist id="dlLot">' + lotDlHtml() + '</datalist>';
          } else {
            details =
              '<div class="fgroup-title"><span>1</span> เลือก Lot ที่จะตัด <span class="req">*</span></div>' +
              '<div class="lot-find">' + I('search') + '<input class="input mono" id="mvLotFind" placeholder="พิมพ์เลข Lot เพื่อค้นหา / เลือก" autocomplete="off" autocapitalize="characters" spellcheck="false"' + dis + '></div>' +
              '<div id="mvLots" class="lot-list">' + lotListHtml() + '</div>' +
              '<div class="fgroup-title"><span>2</span> จำนวนและผู้เบิก</div>' +
              '<div class="form-grid c3">' +
              field('mvQty', 'จำนวนที่ตัดออก', true, qtyInput(dis), '', '') +
              field('mvPurpose', 'วัตถุประสงค์', true, '<select class="select input" id="mvPurpose"' + dis + '><option value="">— เลือก —</option>' +
                APP_CONFIG.STOCK_OUT_PURPOSES.map(function (x) { return '<option>' + U.esc(x) + '</option>'; }).join('') + '</select>') +
              field('mvRef', 'เลขที่เอกสาร', false, '<input class="input" id="mvRef" maxlength="100" placeholder="ใบเบิก / SO"' + dis + '>') +
              field('mvPurposeOther', 'ระบุวัตถุประสงค์', true, '<input class="input" id="mvPurposeOther" maxlength="100">', 'full hidden" id="mvPurposeOtherWrap') +
              field('mvOp', 'ผู้เบิก / ผู้ดำเนินการ', true, '<input class="input" id="mvOp" maxlength="100" value="' + U.esc(S.operator()) + '" placeholder="ชื่อ-นามสกุล"' + dis + '>') +
              field('mvRemark', 'หมายเหตุ', false, '<input class="input" id="mvRemark" maxlength="500" placeholder="ถ้ามี"' + dis + '>', 'span2') +
              '</div>';
          }

          view.innerHTML = head() +
            '<div class="mv-grid"><div class="card">' +
            // 1 — company
            '<div class="step' + (st.company ? ' done' : '') + '"><div class="step-n">' + (st.company ? I('check') : '1') + '</div><div class="step-body">' +
            '<div class="step-title">บริษัทเจ้าของสินค้า <span class="req">*</span></div>' +
            '<div class="co-pick" id="mvCo">' + companies.map(function (c) {
              return '<button type="button" data-co="' + c.code + '" class="' + (st.company === c.code ? 'on' : '') + '" title="' + U.esc(c.name) + '" style="--co:' + U.coColor(c.code) + '">' + U.coLogo(c.code, 22) + '<span>' + c.code + '</span></button>';
            }).join('') + '</div></div></div>' +
            // 2 — product
            '<div class="step' + (p ? ' done' : '') + '"><div class="step-n">' + (p ? I('check') : '2') + '</div><div class="step-body">' +
            '<div class="step-title">สินค้า <span class="req">*</span></div>' +
            (p ? productCard() :
              '<div style="display:flex;gap:8px"><div class="prod-pick" style="flex:1"><input class="input" id="mvSearch" placeholder="' + (st.company ? 'พิมพ์ชื่อ รหัสสินค้า หรือ Barcode' : 'เลือกบริษัทก่อน') + '" ' + (st.company ? '' : 'disabled') + ' autocomplete="off">' +
              '<div class="dropdown hidden" id="mvDrop"></div></div>' +
              '<button class="btn" id="mvScan" ' + (st.company ? '' : 'disabled') + ' title="สแกน Barcode">' + I('scan') + '<span class="hide-s"> สแกน</span></button>' +
              (IN ? '<button class="btn" id="mvNew" ' + (st.company ? '' : 'disabled') + ' title="เพิ่มสินค้าใหม่ (กรอกรหัสเอง)">' + I('plus') + '<span class="hide-s"> สินค้าใหม่</span></button>' : '') +
              '</div>' + (IN && st.company ? '<div class="hint">ไม่พบสินค้าในระบบ? กด <b>สินค้าใหม่</b> เพื่อเพิ่มรหัสสินค้าแล้วรับเข้าได้ทันที</div>' : '')) +
            '</div></div>' +
            // 3 — details
            '<div class="step"><div class="step-n">3</div><div class="step-body"><div class="step-title">รายละเอียดการ' + T.verb + (IN && p && req ? ' <span class="muted small st-sub" style="font-weight:500">' + U.esc(S.categoryName(p.category)) + ' ต้องระบุชนิด สายพันธุ์ และ Lot</span>' : '') + '</div>' +
            details + '</div></div>' +
            '</div>' +
            '<div class="card card-pad summary-card" id="mvSummary"></div></div>';

          restore();
          bind();
          if (IN) lotHint();
          summary();
        }

        function qtyInput(dis) {
          var u = st.product ? st.product.unit : '';
          return '<div class="in-suffix"><input class="input num qty" id="mvQty" type="text" inputmode="decimal" placeholder="0" autocomplete="off"' + dis + '>' +
            (u ? '<span class="sfx">' + U.esc(u) + '</span>' : '') + '</div>';
        }

        function productCard() {
          var p = st.product;
          return '<div class="prod-card">' + U.coLogo(p.company, 34) +
            '<div class="grow"><div class="nm">' + U.esc(p.name) + '</div><div class="muted small mono">' + U.esc(p.code) + (p.barcode ? ' · ' + U.esc(p.barcode) : '') + ' · ' + U.esc(S.categoryName(p.category) || '-') + '</div></div>' +
            '<div class="bal"><div class="muted small">คงเหลือรวม</div><div class="n">' + (st.loadingBal ? '<span class="spinner" style="display:inline-block"></span>' : U.num(st.balance)) + '<span class="n-u">' + U.esc(p.unit) + '</span></div></div>' +
            '<button class="icon-btn" id="mvChange" title="เปลี่ยนสินค้า" aria-label="เปลี่ยนสินค้า">' + I('x') + '</button></div>';
        }

        /* ---------- Stock Out: lot list ---------- */
        function availLots() { return (st.lots || []).filter(function (L) { return L.balance > 1e-9; }); }
        function selLot() {
          if (st.lot == null) return null;
          return availLots().filter(function (L) { return lotKey(L.lot) === st.lot; })[0] || null;
        }
        function lotQuality(L) {
          var a = [];
          if (L.expiry) a.push('<span class="lq' + (expired(L.expiry) ? ' bad' : '') + '">' + (expired(L.expiry) ? 'หมดอายุแล้ว ' : 'หมดอายุ ') + U.date(L.expiry) + '</span>');
          if (L.germination != null && L.germination !== '') a.push('<span class="lq">' + (st.product && st.product.category === 'BIO' ? 'มีชีวิต ' : 'งอก ') + U.num(L.germination) + '%</span>');
          if (L.location) a.push('<span class="lq">' + U.esc(L.location) + '</span>');
          return a.join('');
        }
        function filteredLots() {
          var q = lotKey(st.lotQ);
          var lots = availLots();
          if (!q) return lots;
          return lots.filter(function (L) {
            return lotKey(L.lot).indexOf(q) >= 0 || lotKey([L.crop, L.variety].join(' ')).indexOf(q) >= 0;
          });
        }
        function lotListHtml() {
          if (!st.product) return '<div class="lot-empty muted small">เลือกสินค้าก่อน</div>';
          if (st.lots == null) return '<div class="lot-empty muted small"><span class="spinner" style="display:inline-block;vertical-align:-3px"></span> กำลังโหลด Lot…</div>';
          var all = availLots();
          if (!all.length) return '<div class="lot-empty" style="color:var(--danger)">ไม่มี Lot ที่มียอดคงเหลือ — ตัดสต๊อกไม่ได้</div>';
          var lots = filteredLots();
          if (!lots.length) return '<div class="lot-empty muted small">ไม่พบ Lot “' + U.esc(st.lotQ) + '” ที่มียอดคงเหลือ</div>';
          var fifo = lotKey((all.filter(function (L) { return !expired(L.expiry); })[0] || all[0]).lot);
          return lots.map(function (L) {
            var k = lotKey(L.lot), on = st.lot === k;
            return '<button type="button" class="lot-opt' + (on ? ' on' : '') + (expired(L.expiry) ? ' exp' : '') + '" data-lot="' + U.esc(k) + '">' +
              '<span class="radio"></span><span class="grow"><span class="l1">' + U.lotLabel(L, true) + (k === fifo && all.length > 1 ? ' <span class="pill neutral nodot" style="padding:1px 7px;font-size:11px" title="Lot เก่าสุดที่ยังไม่หมดอายุ (FIFO)">แนะนำ</span>' : '') + '</span>' +
              '<span class="l2">' + U.esc([L.crop, L.variety].filter(Boolean).join(' · ') || (L.lot ? '–' : 'Opening Stock')) + (L.receivedDate ? ' · รับเข้า ' + U.date(L.receivedDate) : '') + '</span>' +
              (lotQuality(L) ? '<span class="l3">' + lotQuality(L) + '</span>' : '') + '</span>' +
              '<span class="q num">' + U.num(L.balance) + '<span class="muted small"> ' + U.esc(st.product.unit) + '</span></span></button>';
          }).join('');
        }
        function chooseLot(k) {
          st.lot = k; drawLots(); summary();
          var L = selLot();
          if (L && expired(L.expiry)) App.ui.toast('Lot นี้เลยวันหมดอายุ/ตรวจซ้ำแล้ว (' + U.date(L.expiry) + ') กรุณาตรวจสอบก่อนตัดจ่าย', 'warn', 4500);
          var q = U.$('#mvQty', view); if (q && window.matchMedia('(pointer:fine)').matches) q.focus();
        }
        function drawLots() {
          var box = U.$('#mvLots', view); if (!box) return;
          box.innerHTML = lotListHtml();
          U.$$('.lot-opt', box).forEach(function (b) { b.onclick = function () { chooseLot(b.getAttribute('data-lot')); }; });
        }
        function lotDlHtml() {
          return (st.lots || []).filter(function (L) { return L.lot; }).map(function (L) {
            return '<option value="' + U.esc(L.lot) + '">' + U.esc([L.crop, L.variety].filter(Boolean).join(' · ') + ' · คงเหลือ ' + U.num(L.balance)) + '</option>';
          }).join('');
        }

        /* ---------- Stock In: existing-lot hint ---------- */
        function lotHint() {
          var h = U.$('#mvLotHint', view); if (!h || !st.product) return;
          var v = lotKey((U.$('#mvLot', view) || {}).value);
          var L = v && (st.lots || []).filter(function (x) { return lotKey(x.lot) === v; })[0];
          var lotEl = U.$('#mvLot', view);
          lotEl.classList.remove('invalid');
          var note = U.$('#mvQNote', view);
          if (note) {
            var qi = L ? lotQuality(L) : '';
            note.innerHTML = L
              ? 'Lot เดิม' + (qi ? ' มีข้อมูลแล้ว: <span class="lq-row">' + qi + '</span>' : '') + ' · ช่องที่กรอกจะเติมเฉพาะค่าที่ยังว่าง (แก้ไขค่าเดิมได้ที่หน้าสินค้า › Lot)'
              : (v ? 'บันทึกพร้อม Lot ใหม่ · ใช้ติดตามคุณภาพเมล็ดพันธุ์/ไบโอแยกตาม Lot' : 'ข้อมูลนี้ผูกกับ Lot No. ที่ระบุในขั้นที่ 1');
          }
          if (!v) { h.innerHTML = ''; return; }
          if (!L) { h.innerHTML = '<span style="color:var(--success)">● Lot ใหม่</span>'; return; }
          var crop = (U.$('#mvCrop', view).value || '').trim(), variety = (U.$('#mvVariety', view).value || '').trim();
          var bad = (L.crop && crop && L.crop.toLowerCase() !== crop.toLowerCase()) || (L.variety && variety && L.variety.toLowerCase() !== variety.toLowerCase());
          if (bad) { lotEl.classList.add('invalid'); h.innerHTML = '<span style="color:var(--danger)">Lot นี้เป็น ' + U.esc(L.crop + ' / ' + L.variety) + '</span>'; return; }
          h.innerHTML = 'Lot เดิม · คงเหลือ ' + U.num(L.balance) + ' — รับเพิ่มเข้า Lot นี้';
        }

        function qtyVal() {
          var el = U.$('#mvQty', view); if (!el) return null;
          var v = el.value.replace(/,/g, '').trim();
          if (!v) return null;
          var n = Number(v);
          return isFinite(n) ? n : NaN;
        }
        function r4(n) { return Math.round(n * 10000) / 10000; }

        function summary() {
          var box = U.$('#mvSummary', view); if (!box) return;
          var q = qtyVal(), p = st.product, bal = st.balance;
          var valid = q != null && !isNaN(q) && q > 0;
          var L = IN ? null : selLot();
          var lotBal = L ? L.balance : null;
          var after = p && bal != null && valid ? r4(IN ? bal + q : bal - q) : null;
          var over = !IN && valid && (lotBal != null ? q > lotBal + 1e-9 : (bal != null && q > bal + 1e-9));
          var qEl = U.$('#mvQty', view);
          if (qEl) qEl.classList.toggle('invalid', (q != null && !valid) || over);
          var hint = U.$('#mvQtyHint', view);
          if (hint && p) hint.innerHTML = over
            ? '<span style="color:var(--danger);font-weight:600">เกินยอดใน Lot (' + U.num(lotBal != null ? lotBal : bal) + ' ' + U.esc(p.unit) + ')</span>'
            : (!IN && L ? 'ตัดได้สูงสุด ' + U.num(lotBal) + ' ' + U.esc(p.unit) : '');

          var lotTxt = '–';
          if (IN) {
            var lv = U.$('#mvLot', view) && U.$('#mvLot', view).value.trim();
            lotTxt = lv ? '<span class="lot-tag">' + U.esc(lv) + '</span>' : (p && !lotRequired(p) ? '<span class="muted small">ไม่ระบุ</span>' : '–');
          } else if (L) lotTxt = U.lotLabel(L, true);

          var ready = p && valid && !over && !st.loadingBal && (IN || L);
          box.innerHTML = '<h3 class="card-title" style="margin-bottom:6px">สรุปรายการ <span class="type ' + mode + '" style="float:right">' + T.en.toUpperCase() + '</span></h3>' +
            row('บริษัท', st.company ? U.coLogo(st.company, 16) + ' <b>' + st.company + '</b>' : '–') +
            row('สินค้า', p ? '<b>' + U.esc(p.name) + '</b>' : '–') +
            row('Lot', lotTxt) +
            (!IN && L ? row('คงเหลือใน Lot', '<b class="num">' + U.num(lotBal) + '</b> → <b class="num" style="color:' + (over ? 'var(--danger)' : 'inherit') + '">' + (valid ? U.num(r4(lotBal - q)) : '–') + '</b>') : '') +
            row('จำนวน' + T.verb, '<b class="num" style="color:' + (IN ? 'var(--success)' : 'var(--danger)') + '">' + (valid ? T.sign + U.num(q) : '–') + '</b>') +
            '<div class="after-box"><div class="muted small">คงเหลือรวมหลังทำรายการ</div><div class="after num" style="color:' + (over ? 'var(--danger)' : 'var(--text)') + '">' +
            (p && bal != null ? '<span class="muted" style="font-size:14px;font-weight:600">' + U.num(bal) + ' →</span> ' : '') + (after != null ? U.num(after) : '–') +
            ' <span class="muted" style="font-size:13px;font-weight:500">' + (p ? U.esc(p.unit) : '') + '</span></div></div>' +
            '<button class="btn ' + T.btn + ' lg block" id="mvSubmit" ' + (ready ? '' : 'disabled') + '>' + I(T.icon) + ' ยืนยัน ' + T.en + '</button>' +
            '<div class="muted small" style="margin-top:10px;display:flex;gap:6px">' + I('shield') + '<span>' + U.esc(S.role()) + ' · บันทึกพร้อมเวลาและผู้ดำเนินการ แก้ไขย้อนหลังไม่ได้</span></div>';
          U.$('#mvSubmit', view).onclick = submit;
        }
        function row(k, v) { return '<div class="row"><span class="muted">' + k + '</span><span style="text-align:right">' + v + '</span></div>'; }

        function bind() {
          U.$$('#mvCo button', view).forEach(function (b) {
            b.onclick = function () {
              var c = b.getAttribute('data-co');
              if (st.company !== c) { st.company = c; resetProduct(); }
              render();
              var s = U.$('#mvSearch', view); if (s) s.focus();
            };
          });
          var search = U.$('#mvSearch', view);
          if (search) {
            App.ui.productSearch(search, U.$('#mvDrop', view), {
              company: function () { return st.company; }, limit: 8,
              onPick: pickProduct,
              onCreate: IN ? function (v) { newProduct(v, false); } : null,
              onEnter: function (v) {
                var m = S.findExact(v, st.company);
                if (m.length) pickProduct(m[0]); else App.ui.toast('ไม่พบสินค้า “' + v + '” ใน ' + st.company, 'warn');
              }
            });
            if (window.matchMedia('(pointer:fine)').matches) search.focus();
          }
          var nb = U.$('#mvNew', view);
          if (nb) nb.onclick = function () { newProduct(((U.$('#mvSearch', view) || {}).value || '').trim(), false); };
          var scan = U.$('#mvScan', view);
          if (scan) scan.onclick = function () {
            App.pages.scanner.quickScan().then(function (code) {
              if (!code) return;
              var m = S.findExact(code, st.company);
              if (m.length) pickProduct(m[0]);
              else {
                var other = S.findExact(code, 'ALL');
                if (other.length) { App.ui.toast('Barcode นี้เป็นสินค้าของ ' + other.map(function (x) { return x.company; }).join(', ') + ' ไม่ใช่ ' + st.company, 'warn', 4500); return; }
                if (!IN) { App.ui.toast('ไม่พบสินค้า “' + code + '” ในระบบ', 'warn', 4500); return; }
                App.ui.confirm({ title: 'ไม่พบสินค้าในระบบ', okText: 'เพิ่มสินค้าใหม่',
                  body: '<div>ไม่พบสินค้าที่มีรหัส/Barcode <b class="mono">' + U.esc(code) + '</b> ใน ' + st.company + '</div><div class="muted small" style="margin-top:6px">ต้องการเพิ่มเป็นสินค้าใหม่หรือไม่? (กรอกรหัสสินค้าเอง)</div>' })
                  .then(function (ok) { if (ok) newProduct(code, true); });
              }
            });
          };
          var lf = U.$('#mvLotFind', view);
          if (lf) {
            lf.addEventListener('input', function () {
              st.lotQ = lf.value.trim();
              var exact = availLots().filter(function (L) { return L.lot && lotKey(L.lot) === lotKey(st.lotQ); })[0];
              var fl = filteredLots();
              if (exact) st.lot = lotKey(exact.lot);
              else if (st.lotQ && fl.length === 1) st.lot = lotKey(fl[0].lot);   // เหลือ Lot เดียว → เลือกให้เลย
              drawLots(); summary();
            });
            lf.addEventListener('keydown', function (e) {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              var f = filteredLots()[0];
              if (f) chooseLot(lotKey(f.lot)); else App.ui.toast('ไม่พบ Lot “' + lf.value.trim() + '”', 'warn');
            });
          }
          var qd = U.$('#mvQ', view);
          if (qd) qd.addEventListener('toggle', function () { st.qOpen = qd.open; });
          ['mvGerm', 'mvPurity', 'mvMoist'].forEach(function (id) {
            var el = U.$('#' + id, view);
            if (el) el.addEventListener('input', function () {
              el.value = el.value.replace(/[^\d.]/g, '');
              var n = Number(el.value);
              el.classList.toggle('invalid', el.value !== '' && !(n >= 0 && n <= 100));
            });
          });
          var ch = U.$('#mvChange', view);
          if (ch) ch.onclick = function () { resetProduct(); render(); };
          var qty = U.$('#mvQty', view);
          if (qty) {
            qty.addEventListener('input', function () { qty.value = qty.value.replace(/[^\d.,]/g, ''); summary(); });
            qty.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
          }
          U.$$('.step-body .input', view).forEach(function (el) {
            if (['mvLot', 'mvQty', 'mvGerm', 'mvPurity', 'mvMoist'].indexOf(el.id) < 0) el.addEventListener('input', function () { el.classList.remove('invalid'); });
          });
          ['mvLot', 'mvCrop', 'mvVariety'].forEach(function (id) {
            var el = U.$('#' + id, view);
            if (el) el.addEventListener('input', function () { lotHint(); summary(); });
          });
          var lotEl = U.$('#mvLot', view);
          if (lotEl) lotEl.addEventListener('change', function () {
            // Lot เดิม → เติมชนิด/สายพันธุ์ให้อัตโนมัติถ้ายังว่าง
            var L = (st.lots || []).filter(function (x) { return x.lot && lotKey(x.lot) === lotKey(lotEl.value); })[0];
            if (L) {
              var c = U.$('#mvCrop', view), v = U.$('#mvVariety', view);
              if (!c.value && L.crop) c.value = L.crop;
              if (!v.value && L.variety) v.value = L.variety;
              lotHint();
            }
          });
          var pur = U.$('#mvPurpose', view);
          if (pur) pur.onchange = function () { U.$('#mvPurposeOtherWrap', view).classList.toggle('hidden', pur.value !== 'อื่น ๆ'); };
          if (pur && pur.value === 'อื่น ๆ') U.$('#mvPurposeOtherWrap', view).classList.remove('hidden');
          if (!IN) drawLots();
          var first = st.product && U.$(IN ? (lotRequired(st.product) && !(U.$('#mvCrop', view) || {}).value ? '#mvCrop' : '#mvLot') : '#mvQty', view);
          if (first && !first.value && window.matchMedia('(pointer:fine)').matches) first.focus();
        }

        function resetProduct() {
          st.product = null; st.balance = null; st.lots = null; st.lastMeta = null; st.lot = null; st.lotQ = '';
          ['mvCrop', 'mvVariety', 'mvLot', 'mvQty', 'mvLotFind'].concat(Object.keys(QFIELDS)).forEach(function (k) { delete st.keep[k]; });
        }

        /** เพิ่มสินค้าใหม่ (ผู้ใช้กรอกรหัสเอง) แล้วเลือกสินค้านั้นเพื่อรับเข้าต่อทันที */
        function newProduct(code, fromScan) {
          App.ui.createProduct({ company: st.company, code: code, fromScan: fromScan }).then(function (np) {
            if (!np || !alive) return;
            st.company = np.company;
            pickProduct(S.product(np.company, np.code) || np);
          });
        }

        function pickProduct(p) {
          if (!st.product || st.product.code !== p.code || st.product.company !== p.company) resetProduct();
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
            st.lots = d.lots || []; st.lastMeta = d.lastMeta || null;
            var c = U.$('.prod-card .bal .n', view); if (c) c.textContent = U.num(st.balance);
            if (IN) {
              // เติมชนิด/สายพันธุ์จากการรับเข้าครั้งล่าสุดของสินค้านี้ (แก้ไขได้)
              var cr = U.$('#mvCrop', view), va = U.$('#mvVariety', view);
              if (st.lastMeta && cr && !cr.value) cr.value = st.lastMeta.crop || '';
              if (st.lastMeta && va && !va.value) va.value = st.lastMeta.variety || '';
              var dlL = U.$('#dlLot', view); if (dlL) dlL.innerHTML = lotDlHtml();
              lotHint();
            } else {
              var av = availLots();
              var want = wantLot != null ? lotKey(wantLot) : null;
              wantLot = null;
              if (st.lot == null || !selLot()) {
                var m = want != null && av.filter(function (L) { return lotKey(L.lot) === want; })[0];
                // FIFO — ข้าม Lot ที่หมดอายุแล้ว (ถ้ามี Lot อื่นที่ยังไม่หมดอายุ)
                var fresh = av.filter(function (L) { return !expired(L.expiry); })[0] || av[0];
                st.lot = m ? want : (fresh ? lotKey(fresh.lot) : null);
              }
              drawLots();
            }
            summary();
          }).catch(function (e) {
            st.loadingBal = false;
            if (st.lots == null) st.lots = [];
            var c = U.$('.prod-card .bal .n', view); if (c) c.textContent = U.num(st.balance);
            if (!IN) drawLots();
            summary();
            App.ui.toast('ดึงยอดล่าสุดไม่สำเร็จ: ' + e.message, 'warn');
          });
        }

        function val(id) { var el = U.$('#' + id, view); return el ? (el.value || '').trim() : ''; }
        function need(id, msg) { var el = U.$('#' + id, view); if (el) { el.focus(); el.classList.add('invalid'); } App.ui.toast(msg, 'warn'); }

        function submit() {
          if (st.busy) return;
          var p = st.product, q = qtyVal();
          var op = val('mvOp'), ref = val('mvRef'), remark = val('mvRemark');
          var purpose = '', lot = '', crop = '', variety = '', rdate = '', L = null;
          if (!p) return App.ui.toast('กรุณาเลือกสินค้า', 'warn');
          if (IN) {
            crop = val('mvCrop'); variety = val('mvVariety'); lot = val('mvLot'); rdate = val('mvDate');
            var Lb = labels(p);
            if (lotRequired(p)) {
              if (!crop) return need('mvCrop', 'กรุณาระบุ' + Lb.crop);
              if (!variety) return need('mvVariety', 'กรุณาระบุ' + Lb.variety);
              if (!lot) return need('mvLot', 'กรุณาระบุ Lot No.');
            }
            if (lot && !/^[A-Za-z0-9฀-๿][A-Za-z0-9฀-๿\-\/\._# ]*$/.test(lot)) return need('mvLot', 'Lot No. ใช้ได้เฉพาะตัวอักษร ตัวเลข และ - / . _ #');
            if (U.$('#mvLot', view).classList.contains('invalid')) return need('mvLot', 'Lot นี้เคยรับเข้าเป็นชนิด/สายพันธุ์อื่น กรุณาตรวจสอบ');
            if (!/^\d{4}-\d{2}-\d{2}$/.test(rdate)) return need('mvDate', 'กรุณาระบุวันที่รับเข้า');
            if (rdate > U.ymd()) return need('mvDate', 'วันที่รับเข้าต้องไม่เป็นวันในอนาคต');
            var lotInfo = {}, qBad = null;
            Object.keys(QFIELDS).forEach(function (id) {
              var v = val(id); if (!v) return;
              if (['mvGerm', 'mvPurity', 'mvMoist'].indexOf(id) >= 0) { var n = Number(v); if (!(n >= 0 && n <= 100)) { qBad = qBad || id; return; } v = n; }
              if (id === 'mvExp' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) { qBad = qBad || id; return; }
              lotInfo[QFIELDS[id]] = v;
            });
            if (qBad) { var qd = U.$('#mvQ', view); if (qd) qd.open = true; return need(qBad, 'ข้อมูลคุณภาพ Lot ไม่ถูกต้อง (เปอร์เซ็นต์ต้องอยู่ระหว่าง 0–100)'); }
            if (Object.keys(lotInfo).length && !lot) { var qd2 = U.$('#mvQ', view); if (qd2) qd2.open = true; return need('mvLot', 'กรุณาระบุ Lot No. เพื่อบันทึกข้อมูลคุณภาพ Lot'); }
          } else {
            L = selLot();
            if (!L) return App.ui.toast('กรุณาเลือก Lot ที่จะตัด', 'warn');
            lot = L.lot;
          }
          if (q == null || isNaN(q) || q <= 0) return need('mvQty', 'กรุณากรอกจำนวนที่ถูกต้อง');
          if (!IN) {
            if (q > L.balance + 1e-9) return need('mvQty', 'จำนวนเกินยอดใน Lot (' + U.num(L.balance) + ')');
            purpose = val('mvPurpose');
            if (purpose === 'อื่น ๆ') purpose = val('mvPurposeOther');
            if (!purpose) return need(val('mvPurpose') === 'อื่น ๆ' ? 'mvPurposeOther' : 'mvPurpose', 'กรุณาระบุวัตถุประสงค์การเบิก');
          }
          if (!op) return need('mvOp', 'กรุณาระบุชื่อผู้ดำเนินการ');

          var after = r4(IN ? st.balance + q : st.balance - q);
          var lotLine = IN
            ? (lot ? '<span class="lot-tag">' + U.esc(lot) + '</span>' : '<span class="muted">ไม่ระบุ</span>') + (crop || variety ? '<div class="muted small">' + U.esc([crop, variety].filter(Boolean).join(' · ')) + '</div>' : '') +
              (IN && Object.keys(lotInfo).length ? '<div class="lq-row" style="margin-top:4px">' + lotQuality(lotInfo) + (lotInfo.supplier ? '<span class="lq">' + U.esc(lotInfo.supplier) + '</span>' : '') +
                (lotInfo.purity != null ? '<span class="lq">บริสุทธิ์ ' + U.num(lotInfo.purity) + '%</span>' : '') + (lotInfo.moisture != null ? '<span class="lq">ความชื้น ' + U.num(lotInfo.moisture) + '%</span>' : '') + '</div>' : '')
            : U.lotLabel(L, true) + '<div class="muted small">' + U.esc([L.crop, L.variety].filter(Boolean).join(' · ')) + ' · คงเหลือ ' + U.num(L.balance) + ' → ' + U.num(r4(L.balance - q)) + '</div>' +
              (lotQuality(L) ? '<div class="lq-row" style="margin-top:4px">' + lotQuality(L) + '</div>' : '');
          App.ui.confirm({
            title: 'ยืนยันการ' + T.verb + 'สินค้า',
            okText: 'ยืนยัน ' + T.en, okClass: T.btn,
            body: '<div class="kv"><div class="k">บริษัท</div><div class="v">' + U.coLogo(p.company, 16) + ' ' + U.esc(p.company + ' — ' + S.companyInfo(p.company).name) + '</div>' +
              '<div class="k">สินค้า</div><div class="v">' + U.esc(p.name) + '<div class="muted small mono">' + U.esc(p.code) + '</div></div>' +
              '<div class="k">Lot</div><div class="v">' + lotLine + '</div>' +
              (IN ? '<div class="k">วันที่รับเข้า</div><div class="v">' + U.date(rdate) + '</div>' : '<div class="k">วัตถุประสงค์</div><div class="v">' + U.esc(purpose) + '</div>') +
              '<div class="k">' + (IN ? 'ผู้รับสินค้า' : 'ผู้เบิก') + '</div><div class="v">' + U.esc(op) + '</div>' +
              (ref ? '<div class="k">เอกสารอ้างอิง</div><div class="v">' + U.esc(ref) + '</div>' : '') + '</div>' +
              '<div class="confirm-big"><div class="muted small">จำนวนที่' + T.verb + '</div><div class="n" style="color:' + (IN ? 'var(--success)' : 'var(--danger)') + '">' + T.sign + U.num(q) + ' <span style="font-size:15px">' + U.esc(p.unit) + '</span></div>' +
              '<div class="flow" style="margin-top:6px"><span class="from">' + U.num(st.balance) + '</span>' + I('chevronRight') + '<span class="to">' + U.num(after) + '</span><span class="muted">' + U.esc(p.unit) + '</span></div>' +
              '<div class="muted small">ยอดคงเหลือรวมหลังทำรายการ</div></div>'
          }).then(function (ok) {
            if (!ok) return;
            st.busy = true;
            var btn = U.$('#mvSubmit', view);
            App.ui.btnBusy(btn, true, 'กำลังบันทึก…');
            S.operator(op);
            var payload = { token: S.token(), requestId: st.requestId, company: p.company, code: p.code, qty: q, operator: op, ref: ref, remark: remark, lot: lot };
            if (IN) { payload.crop = crop; payload.variety = variety; payload.receivedDate = rdate; if (Object.keys(lotInfo).length) payload.lotInfo = lotInfo; }
            else payload.purpose = purpose;
            App.api.call(IN ? 'stockIn' : 'stockOut', payload).then(function (res) {
              st.busy = false;
              st.done = res;
              st.requestId = U.uuid();      // new idempotency key only after success
              S.patchProduct(p.company, p.code, { balance: res.balanceAfter, stockStatus: res.stockStatus || p.stockStatus });
              U.vibrate(40);
              App.ui.toast((res.duplicate ? 'รายการนี้ถูกบันทึกไปแล้ว: ' : T.verb + 'สินค้าสำเร็จ · ') + res.txn.id, 'ok', 4000);
              if (alive) render();
              S.load(false).catch(function () {});
            }).catch(function (e) {
              st.busy = false;
              App.ui.btnBusy(btn, false);
              if (e.code === 'AUTH_REQUIRED') { App.ui.toast(e.message, 'warn'); askPin(); return; }
              if (e.code === 'INSUFFICIENT_STOCK' || e.code === 'INSUFFICIENT_LOT' || e.code === 'LOT_MISMATCH') refreshBalance();
              // NETWORK/TIMEOUT: keep the same requestId → a retry can never double-post
              App.ui.toast(e.message, 'err', 6000);
            });
          });
        }

        function renderDone() {
          var r = st.done, t = r.txn;
          view.innerHTML = head() + '<div class="card success-panel">' +
            '<div class="ok-ic" style="background:' + (IN ? 'var(--success)' : 'var(--primary)') + '">' + I('check') + '</div>' +
            '<h2 style="margin:0 0 2px;letter-spacing:-.02em;font-size:20px">' + T.verb + 'สินค้าสำเร็จ</h2>' +
            '<div class="muted mono small" style="margin-bottom:16px">' + U.esc(t.id) + ' · ' + U.dateTime(t.ts) + '</div>' +
            '<div class="card card-pad" style="max-width:460px;margin:0 auto;text-align:left;box-shadow:none;background:var(--bg)"><div class="kv">' +
            '<div class="k">บริษัท</div><div class="v">' + U.coLogo(t.company, 16) + ' ' + U.esc(t.company) + '</div>' +
            '<div class="k">สินค้า</div><div class="v">' + U.esc(t.name) + '<div class="muted small mono">' + U.esc(t.code) + '</div></div>' +
            '<div class="k">Lot</div><div class="v">' + U.lotLabel(t, true) + (t.crop || t.variety ? '<div class="muted small">' + U.esc([t.crop, t.variety].filter(Boolean).join(' · ')) + (t.receivedDate ? ' · รับเข้า ' + U.date(t.receivedDate) : '') + '</div>' : '') + '</div>' +
            '<div class="k">จำนวน</div><div class="v num" style="color:' + (IN ? 'var(--success)' : 'var(--danger)') + '">' + T.sign + U.num(t.qty) + ' ' + U.esc(t.unit) + '</div>' +
            (t.lotAfter != null ? '<div class="k">คงเหลือใน Lot</div><div class="v num">' + U.num(t.lotAfter) + ' ' + U.esc(t.unit) + '</div>' : '') +
            '<div class="k">คงเหลือรวม</div><div class="v num">' + U.num(t.before) + ' → <b>' + U.num(t.after) + '</b> ' + U.esc(t.unit) + '</div>' +
            '<div class="k">ผู้ดำเนินการ</div><div class="v">' + U.esc(t.operator) + '</div></div></div>' +
            '<div class="actions" style="justify-content:center;margin-top:18px">' +
            '<button class="btn ' + T.btn + '" id="mvAgain">' + I('plus') + ' ทำรายการต่อ</button>' +
            '<button class="btn" id="mvSame">' + I('refresh') + ' สินค้าเดิม</button>' +
            '<a class="btn" href="#/product/' + t.company + '/' + encodeURIComponent(t.code) + '">ดูสินค้า</a>' +
            '<a class="btn" href="#/scanner">' + I('scan') + ' สแกนต่อ</a></div></div>';
          U.$('#mvAgain', view).onclick = function () { st.done = null; resetProduct(); st.keep = {}; render(); };
          U.$('#mvSame', view).onclick = function () {
            var p = S.product(t.company, t.code) || st.product;
            st.done = null; st.keep = {}; resetProduct();
            if (IN) { st.keep.mvCrop = t.crop; st.keep.mvVariety = t.variety; }
            pickProduct(p);
          };
        }

        // preselect from query (from product page / scanner)
        if (params.code && params.company) {
          var pp = S.product(params.company, params.code);
          if (pp) { st.company = pp.company; st.product = pp; st.balance = pp.balance; st.loadingBal = true; }
        }
        render();
        if (!S.can(perm)) askPin();
        else if (st.product) refreshBalance();

        var off1 = S.on('session', function () { if (alive && !st.busy) { render(); if (st.product && st.lots == null) refreshBalance(); } });
        return function () { alive = false; off1(); };
      }
    };
  }

  App.pages.stockIn = make('IN');
  App.pages.stockOut = make('OUT');
})(window.App);
