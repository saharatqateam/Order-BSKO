/* Stock In / Stock Out — ทำรายการตามออเดอร์ (1 ออเดอร์มีได้หลายรายการ)
   - เพิ่มสินค้าทีละรายการลงออเดอร์ แล้วยืนยันครั้งเดียว: ทั้งออเดอร์สำเร็จหรือไม่บันทึกเลย (ตรวจที่เซิร์ฟเวอร์)
   - Stock In  : ระบุ ชนิด / สายพันธุ์ / Lot No. / จำนวน ต่อรายการ · วันที่รับเข้า เลขที่เอกสาร ผู้รับ ต่อออเดอร์
   - Stock Out : เลือก Lot ที่มียอด (FIFO) ต่อรายการ · ยอด Lot หักรายการที่อยู่ในออเดอร์แล้ว ห้ามตัดเกิน
   - ร่างออเดอร์เก็บในเครื่อง (localStorage) กันข้อมูลหายเมื่อเปลี่ยนหน้า */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon, S = App.store;

  var LINE_FIELDS = ['mvCrop', 'mvVariety', 'mvLot', 'mvQty', 'mvLotFind', 'mvExp', 'mvGerm', 'mvPurity', 'mvMoist', 'mvSupplier', 'mvLoc', 'mvProdDate', 'mvProdPlace'];
  var HEAD_FIELDS = ['mvDate', 'mvDoc', 'mvDocNo', 'mvPartner', 'mvOp', 'mvSales', 'mvRemark'];
  var FIELDS = LINE_FIELDS.concat(HEAD_FIELDS);
  var QFIELDS = { mvExp: 'expiry', mvGerm: 'germination', mvPurity: 'purity', mvMoist: 'moisture', mvSupplier: 'supplier', mvLoc: 'location', mvProdDate: 'prodDate', mvProdPlace: 'prodPlace' };
  var PARENT_CO = 'PAR';   // สต๊อกเมล็ดพ่อแม่พันธุ์: บังคับ สายพันธุ์ Lot วันที่ผลิต สถานที่ผลิต
  var MAX_LINES = 60;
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
  function prodText(x) {
    var i = x.lotInfo || {};
    return i.prodDate ? ' · ผลิต ' + App.util.date(i.prodDate) + (i.prodPlace ? ' ' + App.util.esc(i.prodPlace) : '') : '';
  }
  function lotKey(l) { return String(l || '').trim().toUpperCase(); }
  function r4(n) { return Math.round(n * 10000) / 10000; }

  function make(mode) {
    var IN = mode === 'IN';
    var perm = IN ? 'stock.in' : 'stock.out';
    var T = IN
      ? { title: 'รับสินค้าเข้า', en: 'Stock In', verb: 'รับเข้า', btn: 'success', icon: 'in', sign: '+' }
      : { title: 'ตัดสต๊อกสินค้า', en: 'Stock Out', verb: 'ตัดออก', btn: 'danger', icon: 'out', sign: '−' };
    var DRAFT = 'mvDraft:' + mode;

    return {
      title: T.en,
      render: function (view, params) {
        var st = {
          company: params.company || (S.company !== 'ALL' ? S.company : ''),
          product: null, balance: null, lots: null, lastMeta: null, lot: null, loadingBal: false,
          lines: [], badLine: null, atts: [],
          requestId: U.uuid(), busy: false, done: null, keep: {}
        };
        var alive = true;
        var wantLot = params.lot != null ? String(params.lot) : null;

        /* ---------- ร่างออเดอร์ (เก็บในเครื่อง) ---------- */
        function loadDraft() {
          try {
            var d = JSON.parse(localStorage.getItem(DRAFT) || 'null');
            if (!d || ((!d.lines || !d.lines.length) && !(d.atts || []).length)) return;
            d.lines = d.lines || [];
            if (params.company && d.company !== params.company) return;
            st.company = d.company; st.lines = d.lines; st.requestId = d.requestId || st.requestId;
            st.atts = (d.atts || []).filter(function (a) { return a.id; });
            HEAD_FIELDS.forEach(function (k) { if (d.head && d.head[k] != null) st.keep[k] = d.head[k]; });
          } catch (e) {}
        }
        function saveDraft() {
          try {
            if (!st.lines.length && !st.atts.some(function (a) { return a.id; })) { localStorage.removeItem(DRAFT); return; }
            var head = {};
            HEAD_FIELDS.forEach(function (k) { var el = U.$('#' + k, view); head[k] = el ? el.value : (st.keep[k] || ''); });
            localStorage.setItem(DRAFT, JSON.stringify({ company: st.company, lines: st.lines, head: head, requestId: st.requestId, at: Date.now(),
              atts: st.atts.filter(function (a) { return a.id; }).map(function (a) { return { id: a.id, name: a.name, mime: a.mime, size: a.size, thumb: a.thumb }; }) }));
          } catch (e) {}
        }

        function head() {
          return '<div class="page-head"><div><h1>' + I(T.icon) + ' ' + T.title + '</h1><div class="sub">' + T.en + ' · ทำรายการตามออเดอร์ เพิ่มได้หลายรายการแล้วยืนยันครั้งเดียว</div></div>' +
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

        function lineDetails() {
          var p = st.product;
          if (!p) return '';
          var L = labels(p), req = lotRequired(p);
          var meta = (S.snapshot && S.snapshot.lotMeta) || {};
          var dl = function (id, arr) { return '<datalist id="' + id + '">' + (arr || []).map(function (x) { return '<option value="' + U.esc(x) + '">'; }).join('') + '</datalist>'; };
          var QL = qLabels(p);
          var pctIn = function (id) { return '<input class="input num" id="' + id + '" inputmode="decimal" maxlength="6" placeholder="0–100" autocomplete="off">'; };
          var addBtn = '<div class="field ol-add-f"><label class="hide-s">&nbsp;</label><button type="button" class="btn primary block" id="mvAdd">' + I('plus') + ' เพิ่มลงออเดอร์</button></div>';
          if (IN && p.company === PARENT_CO) {
            return '<div class="ol-line">' +
              '<div class="par-box"><div class="par-head">' + I('in') + ' <b>ข้อมูลรับเข้าพ่อแม่พันธุ์</b><span class="muted small">ระบุให้ครบทุกช่องที่มี <span class="req">*</span> ตามการรับเข้าเมล็ดพันธุ์พ่อแม่</span></div>' +
              '<div class="form-grid c3">' +
              field('mvVariety', 'สายพันธุ์', true, '<input class="input" id="mvVariety" list="dlVariety" maxlength="80" placeholder="เช่น พ่อพันธุ์ M-12" autocomplete="off">') +
              field('mvLot', 'Lot No.', true, '<input class="input mono" id="mvLot" list="dlLot" maxlength="40" placeholder="เช่น P2612-01" autocomplete="off" autocapitalize="characters" spellcheck="false">', 'f-lot', '') +
              field('mvCrop', L.crop, req, '<input class="input" id="mvCrop" list="dlCrop" maxlength="80" placeholder="' + L.cropPh + '" autocomplete="off">') +
              field('mvProdDate', 'วันที่ผลิต', true, '<input class="input" id="mvProdDate" type="date" min="1990-01-01" max="' + U.ymd() + '">') +
              field('mvProdPlace', 'สถานที่ผลิต', true, '<input class="input" id="mvProdPlace" list="dlProdPlace" maxlength="120" placeholder="เช่น แปลงผลิต / ฟาร์ม / จังหวัด" autocomplete="off">') +
              field('mvQty', 'จำนวนที่รับเข้า', true, qtyInput(), '', '') +
              addBtn + '</div></div>' +
              '<details class="lot-q" id="mvQ"' + (st.qOpen ? ' open' : '') + '><summary><span class="fgroup-title" style="margin:0">ข้อมูลคุณภาพ Lot</span>' +
              '<span class="muted small">ไม่บังคับ · วันหมดอายุ ความงอก ความชื้น ที่เก็บ</span></summary>' +
              '<div class="lot-q-note muted small" id="mvQNote"></div>' +
              '<div class="form-grid c3">' +
              field('mvExp', 'วันหมดอายุ / ตรวจซ้ำ', false, '<input class="input" id="mvExp" type="date" min="2000-01-01">') +
              field('mvGerm', QL.germ, false, pctIn('mvGerm')) +
              field('mvPurity', QL.purity, false, pctIn('mvPurity')) +
              field('mvMoist', QL.moist, false, pctIn('mvMoist')) +
              field('mvSupplier', 'ผู้ผลิต / แหล่งที่มา', false, '<input class="input" id="mvSupplier" list="dlSupplier" maxlength="120" placeholder="ถ้ามี" autocomplete="off">') +
              field('mvLoc', 'ที่เก็บ (คลัง / ชั้น)', false, '<input class="input" id="mvLoc" list="dlLocation" maxlength="80" placeholder="เช่น ห้องเย็น A-2" autocomplete="off">') +
              '</div></details>' +
              dl('dlCrop', meta.crops) + dl('dlVariety', meta.varieties) + dl('dlSupplier', meta.suppliers) + dl('dlLocation', meta.locations) + dl('dlProdPlace', meta.prodPlaces) +
              '<datalist id="dlLot">' + lotDlHtml() + '</datalist></div>';
          }
          if (IN) {
            return '<div class="ol-line">' +
              '<div class="form-grid c3">' +
              field('mvLot', 'Lot No.', req, '<input class="input mono" id="mvLot" list="dlLot" maxlength="40" placeholder="เช่น L2612-01" autocomplete="off" autocapitalize="characters" spellcheck="false">', 'f-lot', '') +
              field('mvCrop', L.crop, req, '<input class="input" id="mvCrop" list="dlCrop" maxlength="80" placeholder="' + L.cropPh + '" autocomplete="off">') +
              field('mvVariety', L.variety, req, '<input class="input" id="mvVariety" list="dlVariety" maxlength="80" placeholder="' + L.varietyPh + '" autocomplete="off">') +
              field('mvQty', 'จำนวนที่รับเข้า', true, qtyInput(), '', '') + addBtn +
              '</div>' +
              '<details class="lot-q" id="mvQ"' + (st.qOpen ? ' open' : '') + '><summary><span class="fgroup-title" style="margin:0">ข้อมูลคุณภาพ Lot</span>' +
              '<span class="muted small">ไม่บังคับ · วันหมดอายุ ' + (p.category === 'BIO' ? 'ความมีชีวิต' : 'ความงอก') + ' ผู้ผลิต ที่เก็บ</span></summary>' +
              '<div class="lot-q-note muted small" id="mvQNote"></div>' +
              '<div class="form-grid c3">' +
              field('mvExp', 'วันหมดอายุ / ตรวจซ้ำ', false, '<input class="input" id="mvExp" type="date" min="2000-01-01">') +
              field('mvGerm', QL.germ, false, pctIn('mvGerm')) +
              field('mvPurity', QL.purity, false, pctIn('mvPurity')) +
              field('mvMoist', QL.moist, false, pctIn('mvMoist')) +
              field('mvSupplier', 'ผู้ผลิต / แหล่งที่มา', false, '<input class="input" id="mvSupplier" list="dlSupplier" maxlength="120" placeholder="ถ้ามี" autocomplete="off">') +
              field('mvLoc', 'ที่เก็บ (คลัง / ชั้น)', false, '<input class="input" id="mvLoc" list="dlLocation" maxlength="80" placeholder="เช่น ห้องเย็น A-2" autocomplete="off">') +
              '</div></details>' +
              dl('dlCrop', meta.crops) + dl('dlVariety', meta.varieties) + dl('dlSupplier', meta.suppliers) + dl('dlLocation', meta.locations) +
              '<datalist id="dlLot">' + lotDlHtml() + '</datalist></div>';
          }
          return '<div class="ol-line">' +
            '<div class="fgroup-title" style="margin-top:0">เลือก Lot ที่จะตัด <span class="req">*</span></div>' +
            '<div class="lot-find">' + I('search') + '<input class="input mono" id="mvLotFind" placeholder="พิมพ์เลข Lot เพื่อค้นหา / เลือก" autocomplete="off" autocapitalize="characters" spellcheck="false"></div>' +
            '<div id="mvLots" class="lot-list">' + lotListHtml() + '</div>' +
            '<div class="form-grid c3" style="margin-top:10px">' +
            field('mvQty', 'จำนวนที่ตัดออก', true, qtyInput(), '', '') + addBtn +
            '</div></div>';
        }

        /* ---------- ไฟล์แนบ / รูปถ่ายของออเดอร์ ---------- */
        var MAX_FILES = 10, attSeq = 0;
        function attBox() {
          return '<div class="att-box"><div class="att-head"><span class="att-title">' + I('clip') + ' ไฟล์แนบ / รูปถ่าย</span>' +
            '<span class="muted small">ไม่บังคับ · เช่น ใบส่งของ ใบเบิก รูปสินค้า · รูป PDF Word Excel ไม่เกิน 10 MB · สูงสุด ' + MAX_FILES + ' ไฟล์</span></div>' +
            '<div class="att-list" id="mvAtts"></div>' +
            '<div class="att-actions"><button type="button" class="btn sm" id="mvCam"' + (st.company ? '' : ' disabled') + '>' + I('camera') + ' ถ่ายรูป</button>' +
            '<button type="button" class="btn sm" id="mvFile"' + (st.company ? '' : ' disabled') + '>' + I('upload') + ' เลือกไฟล์ / รูป</button></div></div>';
        }
        function attChip(a) {
          var st8 = a.status || 'ok';
          return '<div class="att-chip ' + st8 + '" data-k="' + a.k + '">' +
            (a.thumb ? '<img src="' + U.esc(a.thumb) + '" alt="">' : '<span class="att-ic">' + I(/pdf$/.test(a.mime) ? 'pdf' : /sheet|excel|csv/.test(a.mime) ? 'sheet' : 'file') + '</span>') +
            '<span class="grow"><span class="att-nm">' + U.esc(a.name) + '</span><span class="att-sz">' +
            (st8 === 'up' ? '<span class="spinner" style="display:inline-block;width:10px;height:10px;vertical-align:-1px"></span> กำลังอัปโหลด…' :
              st8 === 'err' ? '<span style="color:var(--danger)">' + U.esc(a.err || 'อัปโหลดไม่สำเร็จ') + '</span>' : App.ui.fileSize(a.size || 0)) + '</span></span>' +
            (st8 === 'err' && a.prep ? '<button type="button" class="icon-btn sm" data-retry="' + a.k + '" title="ลองใหม่" aria-label="อัปโหลดใหม่">' + I('refresh') + '</button>' : '') +
            '<button type="button" class="icon-btn sm" data-rm="' + a.k + '" title="นำออก" aria-label="นำไฟล์ออก">' + I('x') + '</button></div>';
        }
        function drawAtts() {
          var box = U.$('#mvAtts', view);
          if (box) {
            st.atts.forEach(function (a) { if (!a.k) a.k = 'a' + (++attSeq); });
            box.innerHTML = st.atts.map(attChip).join('');
            U.$$('[data-rm]', box).forEach(function (b) {
              b.onclick = function () { st.atts = st.atts.filter(function (a) { return a.k !== b.getAttribute('data-rm'); }); saveDraft(); drawAtts(); };
            });
            U.$$('[data-retry]', box).forEach(function (b) {
              b.onclick = function () { var a = st.atts.filter(function (x) { return x.k === b.getAttribute('data-retry'); })[0]; if (a) upload(a); };
            });
          }
          var full = st.atts.length >= MAX_FILES;
          ['#mvCam', '#mvFile'].forEach(function (s) { var b = U.$(s, view); if (b) b.disabled = full || !st.company; });
          if (U.$('#mvSummary', view)) summary();
        }
        function upload(a) {
          a.status = 'up'; a.err = ''; drawAtts();
          App.api.call('uploadAttachment', { token: S.token(), type: mode, name: a.prep.name, data: a.prep.data, operator: val('mvOp') || S.operator() })
            .then(function (r) {
              a.id = r.id; a.name = r.name; a.size = r.size; a.mime = r.mime; a.status = 'ok'; a.prep = null;
              if (alive) { saveDraft(); drawAtts(); }
            }).catch(function (e) {
              a.status = 'err'; a.err = e.message;
              if (e.code === 'AUTH_REQUIRED') askPin();
              if (alive) drawAtts();
            });
        }
        function addFiles(files) {
          var room = MAX_FILES - st.atts.length;
          if (files.length > room) App.ui.toast('แนบได้อีก ' + Math.max(0, room) + ' ไฟล์ (สูงสุด ' + MAX_FILES + ' ไฟล์ต่อออเดอร์)', 'warn');
          files.slice(0, Math.max(0, room)).forEach(function (file) {
            var a = { k: 'a' + (++attSeq), name: file.name, mime: App.ui.fileMime(file), size: file.size, status: 'up' };
            st.atts.push(a);
            App.ui.prepareFile(file).then(function (p) {
              a.prep = p; a.name = p.name; a.mime = p.mime; a.size = p.size; a.thumb = p.thumb || '';
              upload(a);
            }).catch(function (e) {
              st.atts = st.atts.filter(function (x) { return x !== a; });
              App.ui.toast(e.message, 'warn', 5000);
              drawAtts();
            });
          });
          drawAtts();
        }

        /* ---------- ประเภทเอกสาร (วัตถุประสงค์) + เลขที่ → รหัสเอกสาร เช่น IV6812001 ---------- */
        function docCode() { return val('mvDoc'); }
        function partnerKind() {
          var d = App.ui.docType(docCode());
          return d && d.partner ? d.partner : (IN ? 'SUPPLIER' : 'CUSTOMER');
        }
        function headDetails() {
          var dis = st.company ? '' : ' disabled';
          var docF = field('mvDoc', IN ? 'ประเภทเอกสาร' : 'วัตถุประสงค์การตัด', !IN,
            '<select class="select input" id="mvDoc"' + dis + '>' + App.ui.docOptions(mode, IN ? '— ไม่ระบุ —' : '— เลือกวัตถุประสงค์ —') + '</select>');
          var noF = field('mvDocNo', IN ? 'เลขที่เอกสาร' : 'เลขที่เอกสาร (ต่อท้ายตัวย่อ)', !IN,
            '<div class="in-prefix"><span class="pfx" id="mvDocPfx"></span><input class="input mono" id="mvDocNo" maxlength="40" placeholder="' + (IN ? 'เช่น 6812001 / ใบส่งของ' : 'เช่น 6812001') + '" autocomplete="off" autocapitalize="characters" spellcheck="false"' + dis + '></div>', '', '');
          var ptF = field('mvPartner', '<span id="mvPartnerLbl">' + App.ui.partnerKindLabel(partnerKind()) + '</span>', false,
            '<div class="prod-pick"><input class="input" id="mvPartner" maxlength="200" placeholder="พิมพ์รหัสหรือชื่อเพื่อค้นหา" autocomplete="off"' + dis + '>' +
            '<div class="dropdown hidden" id="mvPartnerDrop"></div></div>', 'span2', '');
          var opF = field('mvOp', IN ? 'ผู้รับสินค้า' : 'ผู้เบิก / ผู้ดำเนินการ', true, '<input class="input" id="mvOp" maxlength="100" value="' + U.esc(S.operator()) + '" placeholder="ชื่อ-นามสกุล"' + dis + '>');
          return '<div class="form-grid c3">' +
            (IN ? field('mvDate', 'วันที่รับเข้า', true, '<input class="input" id="mvDate" type="date" max="' + U.ymd() + '" value="' + U.ymd() + '"' + dis + '>') : '') +
            docF + noF + (IN ? '' : opF) + ptF + (IN ? opF : field('mvSales', 'พนักงานขาย', false, '<select class="select input" id="mvSales"' + dis + '>' + App.ui.salesOptions('') + '</select>')) +
            field('mvRemark', 'หมายเหตุ', false, '<input class="input" id="mvRemark" maxlength="500" placeholder="ถ้ามี"' + dis + '>', 'full') +
            '</div>';
        }
        var partnerBox = null;
        function syncDoc() {
          var code = docCode(), pfx = U.$('#mvDocPfx', view), no = U.$('#mvDocNo', view);
          if (pfx) { pfx.textContent = code; pfx.classList.toggle('hidden', !code); }
          if (no) no.parentNode.classList.toggle('on', !!code);
          var h = U.$('#mvDocNoHint', view);
          if (h) {
            var n = App.ui.docNo(code, no ? no.value : '');
            var d = App.ui.docType(code);
            h.innerHTML = code && n ? (App.ui.docNoValid(n) ? 'รหัสเอกสาร <b class="mono">' + U.esc(code + n) + '</b>' + (d ? ' · ' + U.esc(d.name) : '')
              : '<span style="color:var(--danger)">ใช้ได้เฉพาะ A–Z 0–9 - / .</span>') : (code ? 'พิมพ์เลขต่อท้าย ' + code : '');
          }
          var lbl = U.$('#mvPartnerLbl', view); if (lbl) lbl.textContent = App.ui.partnerKindLabel(partnerKind());
          partnerInfo();
        }
        function partnerInfo() {
          var h = U.$('#mvPartnerHint', view); if (!h || !partnerBox) return;
          var p = partnerBox.get();
          h.innerHTML = p.partner ? U.esc([p.partner.address, p.partner.taxId ? 'เลขผู้เสียภาษี ' + p.partner.taxId : '', p.partner.branch].filter(Boolean).join(' · ') || 'ไม่มีที่อยู่ในฐานข้อมูล')
            : (p.name ? (partnerBox.ready ? '<span style="color:var(--warning)">ไม่พบในฐานข้อมูล — จะบันทึกเป็นชื่อที่พิมพ์</span>' : '') : (partnerBox.err ? '<span style="color:var(--danger)">' + U.esc(partnerBox.err) + '</span>' : 'ไม่บังคับ · ค้นหาจากฐานข้อมูลลูกค้า / ผู้จำหน่าย'));
        }

        function render() {
          if (!S.can(perm)) { renderLocked(); return; }
          if (st.done) { renderDone(); return; }
          save();
          var p = st.product, n = st.lines.length;
          var companies = S.companies().filter(function (c) { return c.status === 'ACTIVE'; });

          view.innerHTML = head() +
            '<div class="mv-grid"><div class="card">' +
            // 1 — company
            '<div class="step' + (st.company ? ' done' : '') + '"><div class="step-n">' + (st.company ? I('check') : '1') + '</div><div class="step-body">' +
            '<div class="step-title">บริษัทเจ้าของสินค้า <span class="req">*</span></div>' +
            '<div class="co-pick" id="mvCo">' + companies.map(function (c) {
              return '<button type="button" data-co="' + c.code + '" class="' + (st.company === c.code ? 'on' : '') + '" title="' + U.esc(c.name) + '" style="--co:' + U.coColor(c.code) + '">' + U.coLogo(c.code, 22) + '<span>' + c.code + '</span></button>';
            }).join('') + '</div></div></div>' +
            // 2 — add lines
            '<div class="step' + (n ? ' done' : '') + '"><div class="step-n">' + (n ? I('check') : '2') + '</div><div class="step-body">' +
            '<div class="step-title">เพิ่มสินค้าลงออเดอร์ <span class="req">*</span>' + (n ? ' <button type="button" class="pill neutral nodot ol-count" title="ดูรายการในออเดอร์">ในออเดอร์ ' + n + ' รายการ</button>' : '') +
            (IN && p && p.company === PARENT_CO ? ' <span class="muted small st-sub" style="font-weight:500">พ่อแม่พันธุ์ ต้องระบุ สายพันธุ์ Lot วันที่ผลิต และสถานที่ผลิต</span>' :
             IN && p && lotRequired(p) ? ' <span class="muted small st-sub" style="font-weight:500">' + U.esc(S.categoryName(p.category)) + ' ต้องระบุชนิด สายพันธุ์ และ Lot</span>' : '') + '</div>' +
            (p ? productCard() :
              '<div style="display:flex;gap:8px"><div class="prod-pick" style="flex:1"><input class="input" id="mvSearch" placeholder="' + (st.company ? 'พิมพ์ชื่อ รหัสสินค้า หรือ Barcode' : 'เลือกบริษัทก่อน') + '" ' + (st.company ? '' : 'disabled') + ' autocomplete="off">' +
              '<div class="dropdown hidden" id="mvDrop"></div></div>' +
              '<button class="btn" id="mvScan" ' + (st.company ? '' : 'disabled') + ' title="สแกน Barcode">' + I('scan') + '<span class="hide-s"> สแกน</span></button>' +
              (IN ? '<button class="btn" id="mvNew" ' + (st.company ? '' : 'disabled') + ' title="เพิ่มสินค้าใหม่ (กรอกรหัสเอง)">' + I('plus') + '<span class="hide-s"> สินค้าใหม่</span></button>' : '') +
              '</div>' + (st.company ? '<div class="hint">' + (n ? 'เพิ่มสินค้ารายการถัดไป หรือกด <b>ยืนยัน</b> เมื่อครบออเดอร์' : (IN ? 'ไม่พบสินค้าในระบบ? กด <b>สินค้าใหม่</b> เพื่อเพิ่มรหัสสินค้าแล้วรับเข้าได้ทันที' : 'เลือกสินค้า → Lot → จำนวน แล้วกด <b>เพิ่มลงออเดอร์</b> ทำซ้ำจนครบทุกรายการ')) + '</div>' : '')) +
            lineDetails() +
            '</div></div>' +
            // 3 — order header
            '<div class="step"><div class="step-n">3</div><div class="step-body"><div class="step-title">ข้อมูลออเดอร์</div>' +
            headDetails() + attBox() + '</div></div>' +
            '</div>' +
            '<div class="card card-pad summary-card" id="mvSummary"></div></div>';

          restore();
          bind();
          if (IN) lotHint();
          drawAtts();
          summary();
        }

        function qtyInput() {
          var u = st.product ? st.product.unit : '';
          return '<div class="in-suffix"><input class="input num qty" id="mvQty" type="text" inputmode="decimal" placeholder="0" autocomplete="off">' +
            (u ? '<span class="sfx">' + U.esc(u) + '</span>' : '') + '</div>';
        }

        function productCard() {
          var p = st.product;
          return '<div class="prod-card">' + U.coLogo(p.company, 34) +
            '<div class="grow"><div class="nm">' + U.esc(p.name) + '</div><div class="muted small mono">' + U.esc(p.code) + (p.barcode ? ' · ' + U.esc(p.barcode) : '') + ' · ' + U.esc(S.categoryName(p.category) || '-') + '</div>' +
            (p.company === PARENT_CO && p.parentRole ? '<div style="margin-top:3px"><span class="par-chip">' + U.esc(App.ui.PARENT_ROLES[p.parentRole] || p.parentRole) + '</span> <span class="small">' + U.esc([p.crop, p.variety].filter(Boolean).join(' · ')) + '</span></div>' : '') + '</div>' +
            '<div class="bal"><div class="muted small">คงเหลือรวม</div><div class="n">' + (st.loadingBal ? '<span class="spinner" style="display:inline-block"></span>' : U.num(st.balance)) + '<span class="n-u">' + U.esc(p.unit) + '</span></div></div>' +
            '<button class="icon-btn" id="mvChange" title="เปลี่ยนสินค้า" aria-label="เปลี่ยนสินค้า">' + I('x') + '</button></div>';
        }

        /* ---------- ยอดที่อยู่ในออเดอร์แล้ว ---------- */
        function cartQty(p, lk) {
          var s = 0;
          st.lines.forEach(function (x) { if (x.company === p.company && x.code === p.code && (lk == null || lotKey(x.lot) === lk)) s += x.qty; });
          return r4(s);
        }
        function lotAvail(L) { return st.product ? r4(L.balance - cartQty(st.product, lotKey(L.lot))) : L.balance; }

        /* ---------- Stock Out: lot list ---------- */
        function availLots() { return (st.lots || []).filter(function (L) { return lotAvail(L) > 1e-9; }); }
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
          if (!st.product) return '';
          if (st.lots == null) return '<div class="lot-empty muted small"><span class="spinner" style="display:inline-block;vertical-align:-3px"></span> กำลังโหลด Lot…</div>';
          var all = availLots();
          if (!all.length) return '<div class="lot-empty" style="color:var(--danger)">' + (cartQty(st.product) ? 'ยอดทุก Lot อยู่ในออเดอร์นี้แล้ว — ไม่มียอดเหลือให้ตัดเพิ่ม' : 'ไม่มี Lot ที่มียอดคงเหลือ — ตัดสต๊อกไม่ได้') + '</div>';
          var lots = filteredLots();
          if (!lots.length) return '<div class="lot-empty muted small">ไม่พบ Lot “' + U.esc(st.lotQ) + '” ที่มียอดคงเหลือ</div>';
          var fifo = lotKey((all.filter(function (L) { return !expired(L.expiry); })[0] || all[0]).lot);
          return lots.map(function (L) {
            var k = lotKey(L.lot), on = st.lot === k, inCart = cartQty(st.product, k);
            return '<button type="button" class="lot-opt' + (on ? ' on' : '') + (expired(L.expiry) ? ' exp' : '') + '" data-lot="' + U.esc(k) + '">' +
              '<span class="radio"></span><span class="grow"><span class="l1">' + U.lotLabel(L, true) + (k === fifo && all.length > 1 ? ' <span class="pill neutral nodot" style="padding:1px 7px;font-size:11px" title="Lot เก่าสุดที่ยังไม่หมดอายุ (FIFO)">แนะนำ</span>' : '') + '</span>' +
              '<span class="l2">' + U.esc([L.crop, L.variety].filter(Boolean).join(' · ') || (L.lot ? '–' : 'Opening Stock')) + (L.receivedDate ? ' · รับเข้า ' + U.date(L.receivedDate) : '') + '</span>' +
              (inCart ? '<span class="l3"><span class="lq">อยู่ในออเดอร์แล้ว ' + U.num(inCart) + '</span></span>' : '') +
              (lotQuality(L) ? '<span class="l3">' + lotQuality(L) + '</span>' : '') + '</span>' +
              '<span class="q num">' + U.num(lotAvail(L)) + '<span class="muted small"> ' + U.esc(st.product.unit) + '</span></span></button>';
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
        /** Lot ที่รับเข้าในออเดอร์นี้แล้ว (ยังไม่บันทึก) — ใช้ตรวจชนิด/สายพันธุ์ให้ตรงกัน */
        function cartLot(p, lk) {
          return st.lines.filter(function (x) { return x.company === p.company && x.code === p.code && x.lot && lotKey(x.lot) === lk; })[0] || null;
        }

        /* ---------- Stock In: existing-lot hint ---------- */
        function lotHint() {
          var h = U.$('#mvLotHint', view); if (!h || !st.product) return;
          var v = lotKey((U.$('#mvLot', view) || {}).value);
          var L = v && ((st.lots || []).filter(function (x) { return lotKey(x.lot) === v; })[0] || cartLot(st.product, v));
          var lotEl = U.$('#mvLot', view);
          lotEl.classList.remove('invalid');
          var note = U.$('#mvQNote', view);
          if (note) {
            var qi = L && L.balance != null ? lotQuality(L) : '';
            note.innerHTML = L
              ? 'Lot เดิม' + (qi ? ' มีข้อมูลแล้ว: <span class="lq-row">' + qi + '</span>' : '') + ' · ช่องที่กรอกจะเติมเฉพาะค่าที่ยังว่าง (แก้ไขค่าเดิมได้ที่หน้าสินค้า › Lot)'
              : (v ? 'บันทึกพร้อม Lot ใหม่ · ใช้ติดตามคุณภาพเมล็ดพันธุ์/ไบโอแยกตาม Lot' : 'ข้อมูลนี้ผูกกับ Lot No. ที่ระบุ');
          }
          if (!v) { h.innerHTML = ''; return; }
          if (!L) { h.innerHTML = '<span style="color:var(--success)">● Lot ใหม่</span>'; return; }
          var crop = (U.$('#mvCrop', view).value || '').trim(), variety = (U.$('#mvVariety', view).value || '').trim();
          var bad = (L.crop && crop && L.crop.toLowerCase() !== crop.toLowerCase()) || (L.variety && variety && L.variety.toLowerCase() !== variety.toLowerCase());
          if (bad) { lotEl.classList.add('invalid'); h.innerHTML = '<span style="color:var(--danger)">Lot นี้เป็น ' + U.esc(L.crop + ' / ' + L.variety) + '</span>'; return; }
          h.innerHTML = L.balance != null ? 'Lot เดิม · คงเหลือ ' + U.num(L.balance) + ' — รับเพิ่มเข้า Lot นี้' : 'Lot นี้อยู่ในออเดอร์แล้ว — จะรวมจำนวนให้';
        }

        function qtyVal() {
          var el = U.$('#mvQty', view); if (!el) return null;
          var v = el.value.replace(/,/g, '').trim();
          if (!v) return null;
          var n = Number(v);
          return isFinite(n) ? n : NaN;
        }

        /* ---------- สรุปออเดอร์ ---------- */
        function lineHtml(x, i) {
          return '<div class="ol-row' + (st.badLine === i + 1 ? ' bad' : '') + '" data-i="' + i + '">' +
            '<span class="ol-n">' + (i + 1) + '</span>' +
            '<span class="grow"><span class="ol-nm">' + U.esc(x.name) + '</span>' +
            '<span class="ol-sub"><span class="mono">' + U.esc(x.code) + '</span> · ' + U.lotLabel(x, true) + (x.variety ? ' <span>' + U.esc(x.variety) + '</span>' : '') + prodText(x) + '</span></span>' +
            '<span class="ol-q num ' + mode + '">' + T.sign + U.num(x.qty) + '<span class="muted small"> ' + U.esc(x.unit) + '</span></span>' +
            '<button type="button" class="icon-btn sm ol-del" data-del="' + i + '" title="ลบรายการนี้" aria-label="ลบรายการที่ ' + (i + 1) + '">' + I('x') + '</button></div>';
        }

        /** รวมจำนวนตามหน่วย (แสดงเมื่อมีมากกว่า 1 รายการ — แต่ละรายการยังแสดงแยกบรรทัด) */
        function lineTotals() {
          if (st.lines.length < 2) return '';
          var by = {}, order = [];
          st.lines.forEach(function (x) { if (!(x.unit in by)) { by[x.unit] = 0; order.push(x.unit); } by[x.unit] = Math.round((by[x.unit] + x.qty) * 10000) / 10000; });
          return '<div class="row"><span class="muted">รวม ' + st.lines.length + ' รายการ</span><b class="num" style="text-align:right;color:' + (IN ? 'var(--success)' : 'var(--danger)') + '">' +
            order.map(function (u) { return T.sign + U.num(by[u]) + ' ' + U.esc(u); }).join('<br>') + '</b></div>';
        }

        function lineState() {
          var p = st.product, q = qtyVal();
          var valid = q != null && !isNaN(q) && q > 0;
          var L = IN ? null : selLot();
          var cap = !IN && L ? lotAvail(L) : null;
          var over = !IN && valid && cap != null && q > cap + 1e-9;
          return { p: p, q: q, valid: valid, L: L, cap: cap, over: over, ready: !!p && valid && !over && !st.loadingBal && (IN || !!L) };
        }

        function summary() {
          var box = U.$('#mvSummary', view); if (!box) return;
          var s = lineState(), p = s.p, n = st.lines.length;
          var qEl = U.$('#mvQty', view);
          if (qEl) qEl.classList.toggle('invalid', (s.q != null && !s.valid) || s.over);
          var hint = U.$('#mvQtyHint', view);
          if (hint && p) hint.innerHTML = s.over
            ? '<span style="color:var(--danger);font-weight:600">เกินยอดที่ตัดได้ใน Lot (' + U.num(s.cap) + ' ' + U.esc(p.unit) + ')</span>'
            : (!IN && s.L ? 'ตัดได้สูงสุด ' + U.num(s.cap) + ' ' + U.esc(p.unit) + (cartQty(p, lotKey(s.L.lot)) ? ' (หักที่อยู่ในออเดอร์แล้ว)' : '') : '');
          var add = U.$('#mvAdd', view); if (add) add.disabled = !s.ready;

          var pending = s.ready ? 1 : 0;
          var total = n + pending;
          box.innerHTML = '<h3 class="card-title" style="margin-bottom:6px">ออเดอร์ ' + (n ? '<span class="muted small" style="font-weight:600">' + n + ' รายการ</span>' : '') + ' <span class="type ' + mode + '" style="float:right">' + T.en.toUpperCase() + '</span></h3>' +
            (st.company ? '<div class="row"><span class="muted">บริษัท</span><span>' + U.coLogo(st.company, 16) + ' <b>' + st.company + '</b></span></div>' : '') +
            (n ? '<div class="ol-list">' + st.lines.map(lineHtml).join('') + '</div>' + lineTotals() :
              '<div class="ol-empty muted small">ยังไม่มีรายการในออเดอร์<br>เลือกสินค้าแล้วกด <b>เพิ่มลงออเดอร์</b></div>') +
            (pending ? '<div class="ol-pending muted small">' + I('plus') + ' <span>รายการที่กรอกอยู่ (' + U.esc(p.name) + ' ' + T.sign + U.num(s.q) + ') จะถูกเพิ่มเมื่อกดยืนยัน</span></div>' : '') +
            (st.atts.length ? '<div class="row"><span class="muted">' + I('clip') + ' ไฟล์แนบ</span><span>' + st.atts.length + ' ไฟล์' +
              (st.atts.some(function (a) { return a.status === 'up'; }) ? ' <span class="muted small">· กำลังอัปโหลด…</span>' : '') +
              (st.atts.some(function (a) { return a.status === 'err'; }) ? ' <span class="small" style="color:var(--danger)">· มีไฟล์ไม่สำเร็จ</span>' : '') + '</span></div>' : '') +
            '<button class="btn ' + T.btn + ' lg block" id="mvSubmit" ' + (total && !(p && !s.ready && s.q != null) ? '' : 'disabled') + '>' + I(T.icon) + ' ยืนยัน ' + T.en + (total ? ' · ' + total + ' รายการ' : '') + '</button>' +
            (n ? '<button class="btn sm ghost block" id="mvClear" style="margin-top:6px">' + I('trash') + ' ล้างออเดอร์</button>' : '') +
            '<div class="muted small" style="margin-top:10px;display:flex;gap:6px">' + I('shield') + '<span>' + U.esc(S.role()) + ' · บันทึกทั้งออเดอร์พร้อมกัน ถ้ามีรายการใดยอดไม่พอจะไม่บันทึกเลย แก้ไขย้อนหลังไม่ได้</span></div>';
          U.$('#mvSubmit', view).onclick = submit;
          var clr = U.$('#mvClear', view);
          if (clr) clr.onclick = function () {
            App.ui.confirm({ title: 'ล้างออเดอร์', body: 'ลบทั้ง ' + n + ' รายการออกจากออเดอร์นี้? (ยังไม่มีการบันทึกสต๊อก)', okText: 'ล้างออเดอร์', okClass: 'danger' })
              .then(function (ok) { if (ok) { st.lines = []; st.badLine = null; saveDraft(); render(); } });
          };
          U.$$('[data-del]', box).forEach(function (b) {
            b.onclick = function () {
              var i = Number(b.getAttribute('data-del'));
              st.lines.splice(i, 1); st.badLine = null; saveDraft();
              if (st.product && !IN) drawLots();
              if (st.product && IN) lotHint();
              summary();
              var c = U.$('.ol-count', view); if (c) c.textContent = 'ในออเดอร์ ' + st.lines.length + ' รายการ';
            };
          });
        }

        function bind() {
          U.$$('#mvCo button', view).forEach(function (b) {
            b.onclick = function () {
              var c = b.getAttribute('data-co');
              if (st.company === c) return;
              var go = function () {
                st.company = c; st.lines = []; st.badLine = null; resetProduct(); saveDraft(); render();
                var s = U.$('#mvSearch', view); if (s) s.focus();
              };
              if (!st.lines.length) return go();
              App.ui.confirm({ title: 'เปลี่ยนบริษัท', body: '1 ออเดอร์ต้องเป็นสินค้าของบริษัทเดียว — เปลี่ยนเป็น <b>' + c + '</b> จะล้าง ' + st.lines.length + ' รายการในออเดอร์ปัจจุบัน', okText: 'เปลี่ยนและล้างออเดอร์', okClass: 'danger' })
                .then(function (ok) { if (ok) go(); });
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
          var cam = U.$('#mvCam', view), fb = U.$('#mvFile', view);
          if (cam) cam.onclick = function () { App.ui.pickFiles({ camera: true }, addFiles); };
          if (fb) fb.onclick = function () { App.ui.pickFiles({}, addFiles); };
          var oc = U.$('.ol-count', view);
          if (oc) oc.onclick = function () { var sm = U.$('#mvSummary', view); if (sm) sm.scrollIntoView({ behavior: (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'), block: 'start' }); };
          var ch = U.$('#mvChange', view);
          if (ch) ch.onclick = function () { resetProduct(); render(); };
          var add = U.$('#mvAdd', view);
          if (add) add.onclick = function () { addLine(); };
          var qty = U.$('#mvQty', view);
          if (qty) {
            qty.addEventListener('input', function () { qty.value = qty.value.replace(/[^\d.,]/g, ''); summary(); });
            qty.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addLine(); } });
          }
          U.$$('.step-body .input', view).forEach(function (el) {
            if (['mvLot', 'mvQty', 'mvGerm', 'mvPurity', 'mvMoist'].indexOf(el.id) < 0) el.addEventListener('input', function () { el.classList.remove('invalid'); });
          });
          HEAD_FIELDS.forEach(function (id) {
            var el = U.$('#' + id, view);
            if (el) el.addEventListener('change', saveDraft);
          });
          ['mvLot', 'mvCrop', 'mvVariety'].forEach(function (id) {
            var el = U.$('#' + id, view);
            if (el) el.addEventListener('input', function () { lotHint(); summary(); });
          });
          var lotEl = U.$('#mvLot', view);
          if (lotEl) lotEl.addEventListener('change', function () {
            // Lot เดิม → เติมชนิด/สายพันธุ์ให้อัตโนมัติถ้ายังว่าง
            var k = lotKey(lotEl.value);
            var L = (st.lots || []).filter(function (x) { return x.lot && lotKey(x.lot) === k; })[0] || cartLot(st.product, k);
            if (L) {
              var c = U.$('#mvCrop', view), v = U.$('#mvVariety', view);
              if (!c.value && L.crop) c.value = L.crop;
              if (!v.value && L.variety) v.value = L.variety;
              var pdE = U.$('#mvProdDate', view), ppE = U.$('#mvProdPlace', view);
              if (pdE && !pdE.value && L.prodDate) pdE.value = L.prodDate;
              if (ppE && !ppE.value && L.prodPlace) ppE.value = L.prodPlace;
              lotHint();
            }
          });
          var doc = U.$('#mvDoc', view), dno = U.$('#mvDocNo', view);
          if (doc) doc.addEventListener('change', function () { doc.classList.remove('invalid'); syncDoc(); saveDraft(); });
          if (dno) {
            dno.addEventListener('input', function () { dno.classList.remove('invalid'); syncDoc(); });
            dno.addEventListener('blur', function () { var c = docCode(); if (c) { dno.value = App.ui.docNo(c, dno.value); syncDoc(); } });
          }
          var pin = U.$('#mvPartner', view);
          if (pin && st.company) {
            partnerBox = App.ui.partnerSearch(pin, U.$('#mvPartnerDrop', view), {
              kind: partnerKind,
              onChange: function () { partnerInfo(); },
              onError: function (e) { if (partnerBox) { partnerBox.err = 'โหลดฐานข้อมูลลูกค้า/ผู้จำหน่ายไม่ได้: ' + e.message; partnerInfo(); } }
            });
            pin.addEventListener('change', saveDraft);
          } else partnerBox = null;
          syncDoc();
          if (!IN) drawLots();
          var first = st.product && U.$(IN ? (st.product.company === PARENT_CO && !(U.$('#mvVariety', view) || {}).value ? '#mvVariety' : lotRequired(st.product) && !(U.$('#mvCrop', view) || {}).value ? '#mvCrop' : '#mvLot') : '#mvQty', view);
          if (first && !first.value && window.matchMedia('(pointer:fine)').matches) first.focus();
        }

        function resetProduct() {
          st.product = null; st.balance = null; st.lots = null; st.lastMeta = null; st.lot = null; st.lotQ = '';
          LINE_FIELDS.forEach(function (k) { delete st.keep[k]; });
        }

        /** เพิ่มสินค้าใหม่ (ผู้ใช้กรอกรหัสเอง) แล้วเลือกสินค้านั้นเพื่อรับเข้าต่อทันที */
        function newProduct(code, fromScan) {
          App.ui.createProduct({ company: st.company, code: code, fromScan: fromScan }).then(function (np) {
            if (!np || !alive) return;
            if (np.company !== st.company && st.lines.length) { App.ui.toast('สินค้าใหม่อยู่คนละบริษัทกับออเดอร์นี้', 'warn'); return; }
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
            var c = U.$('.prod-card .bal .n', view); if (c) c.innerHTML = U.num(st.balance) + '<span class="n-u">' + U.esc(p.unit) + '</span>';
            if (IN) {
              // เติมชนิด/สายพันธุ์จากการรับเข้าครั้งล่าสุดของสินค้านี้ (แก้ไขได้)
              var cr = U.$('#mvCrop', view), va = U.$('#mvVariety', view);
              // พ่อแม่พันธุ์: ใช้ชนิดพืช / สายพันธุ์ตามข้อมูลสินค้าก่อนเสมอ
              if (p.company === PARENT_CO) {
                if (cr && !cr.value && p.crop) cr.value = p.crop;
                if (va && !va.value && p.variety) va.value = p.variety;
              }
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
        function need(id, msg) { var el = U.$('#' + id, view); if (el) { el.focus(); el.classList.add('invalid'); } App.ui.toast(msg, 'warn'); return null; }

        /** อ่าน + ตรวจรายการที่กำลังกรอก → line object หรือ null (แจ้งเตือนแล้ว) */
        function readLine() {
          var p = st.product, q = qtyVal();
          if (!p) { App.ui.toast('กรุณาเลือกสินค้า', 'warn'); return null; }
          if (st.loadingBal) { App.ui.toast('กำลังโหลดยอดล่าสุด กรุณารอสักครู่', 'warn'); return null; }
          var line = { company: p.company, code: p.code, name: p.name, unit: p.unit, category: p.category, lot: '', crop: '', variety: '' };
          if (IN) {
            line.crop = val('mvCrop'); line.variety = val('mvVariety'); line.lot = val('mvLot');
            var Lb = labels(p);
            if (lotRequired(p)) {
              if (!line.crop) return need('mvCrop', 'กรุณาระบุ' + Lb.crop);
              if (!line.variety) return need('mvVariety', 'กรุณาระบุ' + Lb.variety);
              if (!line.lot) return need('mvLot', 'กรุณาระบุ Lot No.');
            }
            if (line.lot && !/^[A-Za-z0-9฀-๿][A-Za-z0-9฀-๿\-\/\._# ]*$/.test(line.lot)) return need('mvLot', 'Lot No. ใช้ได้เฉพาะตัวอักษร ตัวเลข และ - / . _ #');
            if (U.$('#mvLot', view).classList.contains('invalid')) return need('mvLot', 'Lot นี้เคยรับเข้าเป็นชนิด/สายพันธุ์อื่น กรุณาตรวจสอบ');
            var lotInfo = {}, qBad = null;
            Object.keys(QFIELDS).forEach(function (id) {
              var v = val(id); if (!v) return;
              if (['mvGerm', 'mvPurity', 'mvMoist'].indexOf(id) >= 0) { var n = Number(v); if (!(n >= 0 && n <= 100)) { qBad = qBad || id; return; } v = n; }
              if ((id === 'mvExp' || id === 'mvProdDate') && !/^\d{4}-\d{2}-\d{2}$/.test(v)) { qBad = qBad || id; return; }
              if (id === 'mvProdDate' && v > U.ymd()) { qBad = qBad || id; return; }
              lotInfo[QFIELDS[id]] = v;
            });
            if (qBad === 'mvProdDate') return need(qBad, 'วันที่ผลิตไม่ถูกต้อง (ต้องไม่เป็นวันในอนาคต)');
            if (p.company === PARENT_CO) {
              if (!line.variety) return need('mvVariety', 'รับเข้าพ่อแม่พันธุ์: กรุณาระบุสายพันธุ์');
              if (p.variety && line.variety.toLowerCase() !== p.variety.toLowerCase()) return need('mvVariety', 'สายพันธุ์ต้องตรงกับข้อมูลพ่อแม่พันธุ์ของสินค้า (' + p.variety + ')');
              if (p.crop && line.crop && line.crop.toLowerCase() !== p.crop.toLowerCase()) return need('mvCrop', 'ชนิดพืชต้องตรงกับข้อมูลพ่อแม่พันธุ์ของสินค้า (' + p.crop + ')');
              if (!line.lot) return need('mvLot', 'รับเข้าพ่อแม่พันธุ์: กรุณาระบุ Lot No.');
              if (!lotInfo.prodDate) return need('mvProdDate', 'รับเข้าพ่อแม่พันธุ์: กรุณาระบุวันที่ผลิต');
              if (!lotInfo.prodPlace) return need('mvProdPlace', 'รับเข้าพ่อแม่พันธุ์: กรุณาระบุสถานที่ผลิต');
            }
            if (qBad) { var qd = U.$('#mvQ', view); if (qd) qd.open = true; return need(qBad, 'ข้อมูลคุณภาพ Lot ไม่ถูกต้อง (เปอร์เซ็นต์ต้องอยู่ระหว่าง 0–100)'); }
            if (Object.keys(lotInfo).length && !line.lot) { var qd2 = U.$('#mvQ', view); if (qd2) qd2.open = true; return need('mvLot', 'กรุณาระบุ Lot No. เพื่อบันทึกข้อมูลคุณภาพ Lot'); }
            if (Object.keys(lotInfo).length) line.lotInfo = lotInfo;
          } else {
            var L = selLot();
            if (!L) { App.ui.toast('กรุณาเลือก Lot ที่จะตัด', 'warn'); return null; }
            line.lot = L.lot; line.crop = L.crop || ''; line.variety = L.variety || ''; line.expiry = L.expiry || '';
          }
          if (q == null || isNaN(q) || q <= 0) return need('mvQty', 'กรุณากรอกจำนวนที่ถูกต้อง');
          if (Math.abs(r4(q) - q) > 1e-9) return need('mvQty', 'ทศนิยมได้ไม่เกิน 4 ตำแหน่ง');
          if (!IN && q > lotAvail(L) + 1e-9) return need('mvQty', 'จำนวนเกินยอดที่ตัดได้ใน Lot (' + U.num(lotAvail(L)) + ')');
          line.qty = q;
          return line;
        }

        /** เพิ่มเป็นบรรทัดใหม่เสมอ — สินค้า / Lot เดียวกันก็แยกรายการ (ยอดรวมต่อ Lot ยังตรวจไม่ให้เกินคงเหลือ) */
        function pushLine(line) {
          if (st.lines.length >= MAX_LINES) { App.ui.toast('1 ออเดอร์ทำได้ไม่เกิน ' + MAX_LINES + ' รายการ', 'warn'); return null; }
          st.lines.push(line);
          return true;
        }

        function addLine() {
          var line = readLine(); if (!line) return false;
          var r = pushLine(line);
          if (r === null) return false;
          st.badLine = null;
          resetProduct(); saveDraft(); render();
          U.vibrate(15);
          App.ui.toast('เพิ่ม ' + line.name + ' ' + T.sign + U.num(line.qty) + ' ' + line.unit + ' · ในออเดอร์ ' + st.lines.length + ' รายการ', 'ok', 2200);
          var s = U.$('#mvSearch', view); if (s && window.matchMedia('(pointer:fine)').matches) s.focus();
          return true;
        }

        function submit() {
          if (st.busy) return;
          // รายการที่กรอกค้างไว้ (เลือกสินค้าและใส่จำนวนแล้ว) → เพิ่มให้อัตโนมัติ
          if (st.product && qtyVal() != null) { if (!addLine()) return; }
          if (!st.lines.length) return App.ui.toast('กรุณาเพิ่มสินค้าอย่างน้อย 1 รายการ', 'warn');
          var op = val('mvOp'), remark = val('mvRemark'), sales = IN ? '' : val('mvSales');
          var rdate = '', code = docCode(), dinfo = App.ui.docType(code);
          var docNo = code ? App.ui.docNo(code, val('mvDocNo')) : val('mvDocNo');
          var ref = code ? code + docNo : docNo;
          if (IN) {
            rdate = val('mvDate');
            if (!/^\d{4}-\d{2}-\d{2}$/.test(rdate)) return need('mvDate', 'กรุณาระบุวันที่รับเข้า');
            if (rdate > U.ymd()) return need('mvDate', 'วันที่รับเข้าต้องไม่เป็นวันในอนาคต');
          } else if (!code) return need('mvDoc', 'กรุณาเลือกวัตถุประสงค์การตัด (ประเภทเอกสาร)');
          if (code && !docNo) return need('mvDocNo', 'กรุณาระบุเลขที่เอกสารต่อท้าย ' + code);
          if (code && !App.ui.docNoValid(docNo)) return need('mvDocNo', 'เลขที่เอกสารใช้ได้เฉพาะ A–Z 0–9 - / . (ไม่เกิน 30 ตัว)');
          var partner = partnerBox ? partnerBox.get() : { code: '', name: '' };
          if (!op) return need('mvOp', 'กรุณาระบุชื่อผู้ดำเนินการ');
          if (st.atts.some(function (a) { return a.status === 'up'; })) return App.ui.toast('กรุณารอไฟล์แนบอัปโหลดให้เสร็จก่อน', 'warn');
          if (st.atts.some(function (a) { return a.status === 'err'; })) return App.ui.toast('มีไฟล์แนบที่อัปโหลดไม่สำเร็จ — กดลองใหม่หรือนำออกก่อน', 'warn');
          var lines = st.lines.slice();
          var atts = st.atts.filter(function (a) { return a.id; });

          // รวมจำนวนต่อหน่วย (แสดงในหน้ายืนยัน)
          var byUnit = {};
          lines.forEach(function (x) { byUnit[x.unit] = r4((byUnit[x.unit] || 0) + x.qty); });
          var totals = Object.keys(byUnit).map(function (u) { return T.sign + U.num(byUnit[u]) + ' ' + U.esc(u); }).join(' · ');

          App.ui.confirm({
            title: 'ยืนยันการ' + T.verb + 'สินค้า · ' + lines.length + ' รายการ', wide: true,
            okText: 'ยืนยัน ' + T.en + ' ' + lines.length + ' รายการ', okClass: T.btn,
            body: '<div class="kv"><div class="k">บริษัท</div><div class="v">' + U.coLogo(st.company, 16) + ' ' + U.esc(st.company + ' — ' + S.companyInfo(st.company).name) + '</div>' +
              (ref ? '<div class="k">' + (code ? 'รหัสเอกสาร' : 'เลขที่เอกสาร') + '</div><div class="v"><b class="mono">' + U.esc(ref) + '</b>' + (dinfo ? ' · ' + U.esc(dinfo.name) : '') + '</div>' : '') +
              (IN ? '<div class="k">วันที่รับเข้า</div><div class="v">' + U.date(rdate) + '</div>' : '') +
              (partner.name ? '<div class="k">' + App.ui.partnerKindLabel(partnerKind()) + '</div><div class="v">' + (partner.code ? '<span class="mono">' + U.esc(partner.code) + '</span> · ' : '') + U.esc(partner.name) + '</div>' : '') +
              (sales ? '<div class="k">พนักงานขาย</div><div class="v">' + U.esc(sales) + '</div>' : '') +
              '<div class="k">' + (IN ? 'ผู้รับสินค้า' : 'ผู้เบิก') + '</div><div class="v">' + U.esc(op) + '</div></div>' +
              '<div class="ol-list ol-confirm">' + lines.map(function (x, i) {
                return '<div class="ol-row"><span class="ol-n">' + (i + 1) + '</span><span class="grow"><span class="ol-nm">' + U.esc(x.name) + '</span>' +
                  '<span class="ol-sub"><span class="mono">' + U.esc(x.code) + '</span> · ' + U.lotLabel(x, true) + (x.variety ? ' ' + U.esc(x.variety) : '') + prodText(x) + '</span></span>' +
                  '<span class="ol-q num ' + mode + '">' + T.sign + U.num(x.qty) + '<span class="muted small"> ' + U.esc(x.unit) + '</span></span></div>';
              }).join('') + '</div>' +
              '<div class="ol-total"><span class="muted">รวม ' + lines.length + ' รายการ</span><b class="num" style="color:' + (IN ? 'var(--success)' : 'var(--danger)') + '">' + totals + '</b></div>' +
              (atts.length ? '<div class="att-confirm"><div class="muted small">' + I('clip') + ' ไฟล์แนบ ' + atts.length + ' ไฟล์</div>' + App.ui.attGrid(atts) + '</div>' : '') +
              '<div class="muted small" style="margin-top:8px">ระบบตรวจยอดทุกรายการที่เซิร์ฟเวอร์ ถ้ามีรายการใดไม่ผ่าน จะไม่บันทึกทั้งออเดอร์</div>'
          }).then(function (ok) {
            if (!ok) return;
            st.busy = true;
            var btn = U.$('#mvSubmit', view);
            App.ui.btnBusy(btn, true, 'กำลังบันทึก ' + lines.length + ' รายการ…');
            S.operator(op);
            var payload = {
              token: S.token(), requestId: st.requestId, type: mode, company: st.company, operator: op, ref: ref, remark: remark,
              items: lines.map(function (x) {
                var it = { code: x.code, qty: x.qty, lot: x.lot };
                if (IN) { it.crop = x.crop; it.variety = x.variety; if (x.lotInfo) it.lotInfo = x.lotInfo; }
                return it;
              }),
              attachments: atts.map(function (a) { return { id: a.id, thumb: a.thumb || '' }; })
            };
            if (IN) payload.receivedDate = rdate;
            if (code) { payload.docType = code; payload.docNo = docNo; }
            if (partner.name) payload.partner = { code: partner.code, name: partner.name };
            if (sales) payload.salesPerson = sales;
            App.api.call('stockOrder', payload).then(function (res) {
              st.busy = false;
              st.done = { res: res, ref: ref, lines: lines, atts: res.attachments || atts };
              st.lines = []; st.badLine = null; st.atts = [];
              st.requestId = U.uuid();      // new idempotency key only after success
              saveDraft();
              (res.balances || []).forEach(function (b) { S.patchProduct(st.company, b.code, { balance: b.balanceAfter, stockStatus: b.stockStatus }); });
              U.vibrate(40);
              App.ui.toast(res.duplicate ? 'ออเดอร์นี้ถูกบันทึกไปแล้ว' : T.verb + 'สินค้าสำเร็จ ' + res.count + ' รายการ', 'ok', 4000);
              if (alive) render();
              S.load(false).catch(function () {});
            }).catch(function (e) {
              st.busy = false;
              App.ui.btnBusy(btn, false);
              if (e.code === 'AUTH_REQUIRED') { App.ui.toast(e.message, 'warn'); askPin(); return; }
              var d = e.details || {};
              if (d.line) {
                st.badLine = d.line;
                // ยอดเปลี่ยนไปแล้ว → ปรับออเดอร์ใหม่ได้ (requestId ใหม่ เพราะเนื้อหาออเดอร์จะเปลี่ยน)
                st.requestId = U.uuid(); saveDraft();
                summary();
                if (st.product) refreshBalance();
              }
              // NETWORK/TIMEOUT: keep the same requestId → a retry can never double-post
              App.ui.toast(e.message, 'err', 7000);
            });
          });
        }

        function renderDone() {
          var r = st.done.res, txns = r.txns || [], t0 = txns[0] || {};
          view.innerHTML = head() + '<div class="card success-panel">' +
            '<div class="ok-ic" style="background:' + (IN ? 'var(--success)' : 'var(--primary)') + '">' + I('check') + '</div>' +
            '<h2 style="margin:0 0 2px;letter-spacing:-.02em;font-size:20px">' + T.verb + 'สินค้าสำเร็จ ' + txns.length + ' รายการ</h2>' +
            '<div class="muted small" style="margin-bottom:16px">' + (t0.ref ? (t0.docType ? 'รหัสเอกสาร' : 'ออเดอร์') + ' <b class="mono">' + U.esc(t0.ref) + '</b> · ' : '') + U.coLogo(t0.company, 14) + ' ' + U.esc(t0.company || '') + ' · ' + U.dateTime(t0.ts) + ' · ' + U.esc(t0.operator || '') +
            (t0.partnerName ? '<br>' + App.ui.partnerKindLabel(App.ui.partnerKindOf(t0)) + ': ' + (t0.partnerCode ? '<span class="mono">' + U.esc(t0.partnerCode) + '</span> · ' : '') + U.esc(t0.partnerName) : '') +
            (t0.salesPerson ? '<br>พนักงานขาย: ' + U.esc(t0.salesPerson) : '') + '</div>' +
            '<div class="card ol-done" style="max-width:620px;margin:0 auto;text-align:left;box-shadow:none;background:var(--bg)"><div class="ol-list">' +
            txns.map(function (t, i) {
              return '<div class="ol-row"><span class="ol-n">' + (i + 1) + '</span><span class="grow"><span class="ol-nm">' + U.esc(t.name) + '</span>' +
                '<span class="ol-sub"><span class="mono">' + U.esc(t.id) + '</span> · ' + U.lotLabel(t, true) + (t.lotAfter != null ? ' <span>เหลือใน Lot ' + U.num(t.lotAfter) + '</span>' : '') + '</span></span>' +
                '<span class="ol-q num ' + mode + '">' + T.sign + U.num(t.qty) + '<span class="muted small"> ' + U.esc(t.unit) + '</span>' +
                '<span class="ol-after muted small">' + U.num(t.before) + ' → ' + U.num(t.after) + '</span></span></div>';
            }).join('') + '</div>' +
            ((st.done.atts || []).length ? '<div class="att-done"><div class="muted small">' + I('clip') + ' ไฟล์แนบ ' + st.done.atts.length + ' ไฟล์</div>' + App.ui.attGrid(st.done.atts) + '</div>' : '') +
            '</div>' +
            '<div class="actions" style="justify-content:center;margin-top:18px">' +
            '<button class="btn ' + T.btn + '" id="mvAgain">' + I('plus') + ' ออเดอร์ใหม่</button>' +
            '<a class="btn" href="#/transactions?q=' + encodeURIComponent(t0.ref || t0.id || '') + '">ดูประวัติ</a>' +
            '<a class="btn" href="#/scanner">' + I('scan') + ' สแกนต่อ</a></div></div>';
          App.ui.bindAttGrid(view, st.done.atts);
          U.$('#mvAgain', view).onclick = function () {
            var keepHead = {};
            ['mvOp', 'mvDoc', 'mvDate'].forEach(function (k) { if (st.keep[k] != null) keepHead[k] = st.keep[k]; });
            st.done = null; resetProduct(); st.keep = keepHead; render();
          };
        }

        loadDraft();
        // preselect from query (from product page / scanner)
        if (params.code && params.company) {
          var pp = S.product(params.company, params.code);
          if (pp && (!st.lines.length || pp.company === st.company)) { st.company = pp.company; st.product = pp; st.balance = pp.balance; st.loadingBal = true; }
        }
        render();
        if (st.lines.length) App.ui.toast('กู้คืนร่างออเดอร์ ' + st.lines.length + ' รายการที่ยังไม่ได้บันทึก', 'info', 3500);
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
