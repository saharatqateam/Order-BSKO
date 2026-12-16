/* Reports & Export (Excel / CSV / PDF) */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon, S = App.store;
  var TYPES = [
    { id: 'BALANCE', t: 'Inventory Balance', d: 'ยอดคงเหลือ ณ วันที่สิ้นสุด พร้อมยอดรับ/จ่ายในช่วง', icon: 'box', range: true },
    { id: 'STOCK_IN', t: 'Stock In', d: 'รายการรับสินค้าเข้าในช่วงวันที่', icon: 'in', range: true },
    { id: 'STOCK_OUT', t: 'Stock Out', d: 'รายการตัดสต๊อก / เบิกออกในช่วงวันที่', icon: 'out', range: true },
    { id: 'TRANSACTIONS', t: 'Transaction History', d: 'ความเคลื่อนไหวสต๊อกทั้งหมด (รับเข้า + ตัดออก)', icon: 'history', range: true },
    { id: 'BY_SALES', t: 'Stock Out by Sales Person', d: 'สรุปการตัดสต๊อกแยกตามพนักงานขาย — จำนวนออเดอร์ ลูกค้า และจำนวนสินค้าของแต่ละคน', icon: 'users', range: true },
    { id: 'BY_DOC', t: 'Summary by Purpose', d: 'สรุปตามวัตถุประสงค์การตัด / ประเภทเอกสาร (HS IV IN PD PI OU XS ZZ …)', icon: 'tag', range: true },
    { id: 'CONVERSION', t: 'PD-PI Conversion', d: 'การปรับเปลี่ยนสินค้า: ตัดต้นทาง (PD) → รับเข้าปลายทาง (PI)', icon: 'swap', range: true },
    { id: 'LOW_STOCK', t: 'Low Stock', d: 'สินค้าใกล้หมดและหมดสต๊อก ณ ปัจจุบัน', icon: 'alert', range: false },
    { id: 'COMPANY', t: 'Company Inventory', d: 'สรุปตามบริษัท × ประเภทสินค้า', icon: 'building', range: true },
    { id: 'LOTS', t: 'Stock by Lot', d: 'คงเหลือแยกตาม Lot · ชนิด · สายพันธุ์ · วันที่รับเข้า', icon: 'layers', range: true },
    { id: 'PACK_SALES', t: 'Packing Jobs by Sales Person', d: 'งานแพ็กแยกตามพนักงานขาย — จำนวนงาน แพ็กเสร็จ ค้าง และจัดส่งแล้ว ของแต่ละคน', icon: 'users', range: true, pack: true },
    { id: 'PACK_USAGE', t: 'Pack Usage Summary', d: 'สรุปการใช้สินค้าในงานแพ็ก (บันทึกการใช้สินค้า) รวมตามสินค้า', icon: 'clipboard', range: true, pack: true },
    { id: 'PACK_USAGE_LOG', t: 'Pack Usage Log', d: 'รายการบันทึกการใช้ / เพิ่มสินค้าในงานแพ็ก ทุกบรรทัด พร้อมผู้บันทึกและสถานะตรวจ', icon: 'history', range: true, pack: true },
    { id: 'PARTNERS', t: 'Customer & Supplier Directory', d: 'รายชื่อ ที่อยู่ เบอร์โทร และเลขผู้เสียภาษี ของลูกค้าและผู้จำหน่ายทั้งหมด (ใช้ร่วมกันทุกบริษัท) รวมรายชื่อที่กรอกใหม่จากออเดอร์และรับเข้า', icon: 'users', range: false, partners: true }
  ];
  /** รายชื่อลูกค้า / ผู้จำหน่าย — ข้อมูลชุดเดียวใช้ร่วมกันทุกบริษัท · ต้องยืนยัน PIN (ข้อมูลส่วนบุคคล) */
  function partnerReport() {
    var load = function () { return App.ui.partners(); };
    return load().catch(function (e) {
      if (e.code !== 'AUTH_REQUIRED') throw e;
      return App.ui.pin('กรอก PIN เพื่อดูรายชื่อและที่อยู่ลูกค้า / ผู้จำหน่าย').then(function (s) {
        if (!s) throw new Error('ต้องยืนยัน PIN ก่อนดูรายชื่อลูกค้า / ผู้จำหน่าย');
        return load();
      });
    }).then(function (d) {
      // ชีตรายชื่อก่อน (เรียงตามรหัส) แล้วตามด้วยรายชื่อที่กรอกใหม่ (ล่าสุดก่อน)
      var order = function (a, b) {
        if (!!a.added !== !!b.added) return a.added ? 1 : -1;
        if (a.added) return (a.updatedAt || '') < (b.updatedAt || '') ? 1 : -1;
        return String(a.code).localeCompare(String(b.code), 'th', { numeric: true });
      };
      var dt = function (s) { var t = s ? new Date(s) : null; return t && !isNaN(t) ? t.toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : ''; };
      var nNew = 0, nAddr = 0;
      var row = function (kind) {
        return function (x) {
          var note = x.note || '', src = 'ชีตรายชื่อ', by = '', at = '';
          if (x.added) {
            nNew++;
            src = 'กรอกใหม่ — ' + (x.source || '') + (x.ref ? ' ' + x.ref : '') + (x.company ? ' · ' + x.company : '');
            by = x.updatedBy || x.recordedBy || ''; at = dt(x.updatedAt || x.recordedAt);
          } else if (x.addedAddress) {
            nAddr++;
            note = (note ? note + ' · ' : '') + 'ที่อยู่ใหม่ที่กรอก: ' + x.addedAddress.replace(/\n/g, ' ');
            src = 'ชีตรายชื่อ + ที่อยู่ใหม่จาก' + (x.addedSource || 'การกรอก');
            by = x.addedBy || ''; at = dt(x.addedAt);
          }
          return [kind, x.code, x.name, x.branch || '', (x.address || '').replace(/\n/g, ' '), x.phone || '', x.taxId || '', note, src, by, at];
        };
      };
      var cs = (d.customers || []).slice().sort(order), ss = (d.suppliers || []).slice().sort(order);
      var rows = cs.map(row('ลูกค้า')).concat(ss.map(row('ผู้จำหน่าย')));
      return {
        title: 'Customer & Supplier Directory (รายชื่อและที่อยู่ลูกค้า / ผู้จำหน่าย)',
        columns: ['ประเภท', 'รหัส', 'ชื่อ', 'สาขา', 'ที่อยู่', 'โทรศัพท์', 'เลขผู้เสียภาษี', 'หมายเหตุ', 'ที่มา', 'บันทึกโดย', 'วันที่บันทึก'],
        rows: rows,
        groupBy: 0,
        meta: { generatedAt: new Date().toLocaleString('th-TH'), companyName: 'ทุกบริษัท · ลูกค้า ' + cs.length + ' ราย · ผู้จำหน่าย ' + ss.length + ' ราย' +
          (nNew ? ' · กรอกใหม่ ' + nNew + ' ราย' : '') + (nAddr ? ' · มีที่อยู่ใหม่ ' + nAddr + ' ราย' : ''), from: '', to: '' }
      };
    });
  }
  /** รายงานงานแพ็ก: ดึงจากระบบกระจายงาน (บันทึกข้อมูลเท่านั้น ไม่ตัดสต๊อก) — ต้องเข้าสู่ระบบงานแพ็กในเครื่องนี้ */
  function packReport(type, company, from, to, sales) {
    var D = App.dispatch;
    if (!D || !D.token) return Promise.reject(new Error('รายงานงานแพ็กต้องเข้าสู่ระบบงานแพ็กก่อน — เปิดเมนู "งานแพ็ก" แล้วเข้าสู่ระบบ จากนั้นกลับมาที่หน้านี้'));
    var t = U.ymd();
    if (type === 'PACK_SALES') return packSales(D, company, from, to, sales);
    return D.call('listUsage', { dateFrom: from || '2000-01-01', dateTo: to || t, company: company === 'ALL' ? '' : company }, { timeout: 60000 }).then(function (r) {
      var kindTh = function (k) { return k === 'ADD' ? 'เพิ่ม (+)' : 'ใช้ (−)'; };
      var co = company === 'ALL' ? 'ทุกบริษัท' : ((S.companies().filter(function (c) { return c.code === company; })[0] || {}).name || company);
      var base = { meta: { generatedAt: new Date().toLocaleString('th-TH'), companyName: co, from: r.dateFrom, to: r.dateTo } };
      if (type === 'PACK_USAGE') {
        var tot = (r.totals || []).slice().sort(function (a, b) {
          return a.company !== b.company ? (a.company < b.company ? -1 : 1) : a.kind !== b.kind ? (a.kind === 'USE' ? -1 : 1) : (a.code < b.code ? -1 : 1);
        });
        return Object.assign(base, {
          title: 'Pack Usage Summary (สรุปการใช้สินค้าในงานแพ็ก)',
          columns: ['Company', 'ประเภท', 'Product Code', 'Product Name', 'จำนวนรวม', 'หน่วย', 'จำนวนบันทึก', 'รอตรวจ'],
          rows: tot.map(function (x) { return [x.company, kindTh(x.kind), x.code, x.name, x.qty, x.unit, x.lines, x.pending]; }),
          groupBy: 0
        });
      }
      if (r.matched > (r.rows || []).length) App.ui.toast('แสดง ' + r.rows.length + ' จาก ' + r.matched + ' รายการ — กรุณาเลือกช่วงวันที่ให้สั้นลง', 'warn');
      return Object.assign(base, {
        title: 'Pack Usage Log (บันทึกการใช้สินค้าในงานแพ็ก)',
        columns: ['Company', 'วันที่เวลา', 'ประเภท', 'Product Code', 'Product Name', 'Lot', 'จำนวน', 'หน่วย', 'ลูกค้า / งาน', 'ผู้บันทึก', 'สถานะ', 'ผู้ตรวจ', 'หมายเหตุ'],
        rows: (r.rows || []).slice().sort(function (a, b) { return a.company !== b.company ? (a.company < b.company ? -1 : 1) : (a.at < b.at ? -1 : 1); }).map(function (u) {
          return [u.company, u.at, kindTh(u.kind), u.code, u.name, u.lot, u.qty, u.unit, u.customer || u.taskId || '', u.empName, u.status + (u.voidReason ? ' — ' + u.voidReason : ''), u.checkedBy, u.note];
        }),
        groupBy: 0
      });
    });
  }
  /** งานแพ็กแยกตามพนักงานขาย: รายการงานของแต่ละคน + แถว "รวม <ชื่อ>" (ไม่รวมงานที่ยกเลิก) */
  function packSales(D, company, from, to, sales) {
    return D.call('salesJobs', { dateFrom: from || '', dateTo: to || '', company: company === 'ALL' ? '' : company, sales: sales || '' }, { timeout: 60000 }).then(function (r) {
      var NONE = 'ไม่ระบุพนักงานขาย', order = r.salesPeople || App.ui.salesPeople();
      var rank = function (n) { var i = order.indexOf(n); return i < 0 ? 99 : i; };
      var by = {};
      (r.rows || []).forEach(function (t) { (by[t.salesPerson || NONE] = by[t.salesPerson || NONE] || []).push(t); });
      var rows = [];
      Object.keys(by).sort(function (a, b) { return rank(a) - rank(b) || (a < b ? -1 : 1); }).forEach(function (who) {
        var list = by[who].sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : 1; }), cust = {}, packed = 0, shipped = 0;
        list.forEach(function (t) {
          if (t.customerName) cust[t.customerCode || t.customerName] = 1;
          if (t.status === r.packed) packed++;
          if (t.shippedAt) shipped++;
          rows.push([who, t.company, String(t.createdAt).slice(0, 16).replace('T', ' '), t.id, t.customerName + (t.customerCode ? ' (' + t.customerCode + ')' : ''),
            t.priority, t.status, String(t.packedAt || '').slice(0, 16).replace('T', ' '), t.shipping, t.createdBy]);
        });
        rows.push([who, 'รวม ' + who, '', list.length + ' งาน', Object.keys(cust).length + ' ลูกค้า', '', 'แพ็กเสร็จ ' + packed + ' · ค้าง ' + (list.length - packed), '', 'จัดส่งแล้ว ' + shipped, '']);
      });
      var co = company === 'ALL' ? 'ทุกบริษัท' : ((S.companies().filter(function (c) { return c.code === company; })[0] || {}).name || company);
      return {
        title: 'Packing Jobs by Sales Person (งานแพ็กแยกตามพนักงานขาย)' + (sales ? ' — ' + (sales === '-' ? NONE : sales) : ''),
        columns: ['Sales Person', 'Company', 'วันที่สั่งงาน', 'Task ID', 'ลูกค้า', 'ความสำคัญ', 'สถานะ', 'แพ็กเสร็จเมื่อ', 'การจัดส่ง', 'ผู้สั่งงาน'],
        rows: rows, groupBy: 0,
        meta: { generatedAt: new Date().toLocaleString('th-TH'), companyName: co, from: r.dateFrom, to: r.dateTo }
      };
    });
  }
  var DOC_REPORTS = ['BY_DOC', 'STOCK_IN', 'STOCK_OUT', 'TRANSACTIONS', 'BY_SALES'];   // รายงานที่กรองตามวัตถุประสงค์ได้
  var SALES_REPORTS = ['BY_SALES', 'PACK_SALES', 'STOCK_OUT', 'TRANSACTIONS'];       // รายงานที่กรองตามพนักงานขายได้
  var f = { type: 'BALANCE', company: null, from: '', to: '', doc: '', sales: '' };

  App.pages.reports = {
    title: 'Reports',
    render: function (view) {
      var today = U.ymd();
      if (!f.from) { f.from = today.slice(0, 8) + '01'; f.to = today; }
      if (!f.company) f.company = S.company;
      var last = null, alive = true;

      view.innerHTML =
        '<div class="page-head"><div><h1>รายงาน</h1><div class="sub">เลือกประเภทรายงาน บริษัท และช่วงวันที่ แล้วส่งออกเป็น Excel, CSV หรือ PDF</div></div></div>' +
        '<div class="card card-pad"><div class="rep-types" id="repTypes">' + TYPES.map(function (t) {
          return '<button class="rep-type" data-t="' + t.id + '"><span class="stat-ic">' + I(t.icon) + '</span><span><div class="t">' + t.t + ' Report</div><div class="d">' + t.d + '</div></span></button>';
        }).join('') + '</div>' +
        '<div class="form-grid rep-form" style="margin-top:20px" id="repForm">' +
        '<div class="field"><label>บริษัท</label><select class="select input" id="repCo"><option value="ALL">ทุกบริษัท (แยกตามบริษัท)</option>' +
        S.companies().map(function (c) { return '<option value="' + c.code + '">' + U.esc(c.code + ' — ' + c.name) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>วัตถุประสงค์ / Doc Type</label><select class="select input" id="repDoc">' + App.ui.docOptions(null, 'ทุกวัตถุประสงค์') + '<option value="-">ไม่ระบุประเภทเอกสาร</option></select></div>' +
        '<div class="field"><label>พนักงานขาย</label><select class="select input" id="repSales">' + App.ui.salesOptions('', 'พนักงานขายทุกคน') + '<option value="-">ไม่ระบุพนักงานขาย</option></select></div>' +
        '<div class="field"><label>ช่วงเวลา</label><select class="select input" id="repPreset"><option value="month">เดือนนี้</option><option value="today">วันนี้</option><option value="7">7 วันล่าสุด</option><option value="30">30 วันล่าสุด</option><option value="year">ปีนี้</option><option value="all">ทั้งหมด</option><option value="custom">กำหนดเอง</option></select></div>' +
        '<div class="field"><label>ตั้งแต่วันที่</label><input class="input" type="date" id="repFrom"></div>' +
        '<div class="field"><label>ถึงวันที่</label><input class="input" type="date" id="repTo"></div></div>' +
        '<div class="actions" style="margin-top:20px">' +
        '<button class="btn primary" id="repPreview">' + I('report') + ' แสดงตัวอย่าง</button>' +
        '<span style="flex:1"></span>' +
        '<button class="btn" data-fmt="xlsx">' + I('sheet') + ' Excel (.xlsx)</button>' +
        '<button class="btn" data-fmt="csv">' + I('download') + ' CSV</button>' +
        '<button class="btn" data-fmt="pdf">' + I('pdf') + ' PDF</button></div></div>' +
        '<div id="repOut" style="margin-top:16px"></div>';

      var coSel = U.$('#repCo', view), fromEl = U.$('#repFrom', view), toEl = U.$('#repTo', view);
      var docSel = U.$('#repDoc', view), salesSel = U.$('#repSales', view);
      coSel.value = f.company; fromEl.value = f.from; toEl.value = f.to; docSel.value = f.doc; salesSel.value = f.sales;
      U.$('#repPreset', view).value = 'month';

      function syncTypes() {
        U.$$('.rep-type', view).forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-t') === f.type); });
        var t = TYPES.filter(function (x) { return x.id === f.type; })[0];
        [fromEl, toEl, U.$('#repPreset', view)].forEach(function (el) { el.disabled = !t.range; });
        docSel.disabled = DOC_REPORTS.indexOf(f.type) < 0;
        salesSel.disabled = SALES_REPORTS.indexOf(f.type) < 0;
        coSel.disabled = !!t.partners;   // รายชื่อลูกค้า / ผู้จำหน่ายใช้ร่วมกันทุกบริษัท
      }
      U.$$('.rep-type', view).forEach(function (b) { b.onclick = function () { f.type = b.getAttribute('data-t'); last = null; syncTypes(); U.$('#repOut', view).innerHTML = ''; }; });
      coSel.onchange = function () { f.company = this.value; last = null; };
      docSel.onchange = function () { f.doc = this.value; last = null; };
      salesSel.onchange = function () { f.sales = this.value; last = null; };
      fromEl.onchange = function () { f.from = this.value; U.$('#repPreset', view).value = 'custom'; last = null; };
      toEl.onchange = function () { f.to = this.value; U.$('#repPreset', view).value = 'custom'; last = null; };
      U.$('#repPreset', view).onchange = function () {
        var v = this.value, t = U.ymd();
        if (v === 'today') { f.from = t; f.to = t; }
        else if (v === '7' || v === '30') { f.from = U.addDays(t, -(+v - 1)); f.to = t; }
        else if (v === 'month') { f.from = t.slice(0, 8) + '01'; f.to = t; }
        else if (v === 'year') { f.from = t.slice(0, 5) + '01-01'; f.to = t; }
        else if (v === 'all') { f.from = ''; f.to = ''; }
        fromEl.value = f.from; toEl.value = f.to; last = null;
      };

      function fetchReport() {
        if (f.from && f.to && f.from > f.to) return Promise.reject(new Error('วันที่เริ่มต้องไม่มากกว่าวันที่สิ้นสุด'));
        if (last) return Promise.resolve(last);
        var t = TYPES.filter(function (x) { return x.id === f.type; })[0];
        var doc = DOC_REPORTS.indexOf(f.type) >= 0 ? f.doc : '';
        if (t.partners) return partnerReport().then(function (r) { last = r; return r; });
        if (t.pack) return packReport(f.type, f.company, f.from, f.to, SALES_REPORTS.indexOf(f.type) >= 0 ? f.sales : '').then(function (r) { last = r; return r; });
        var sales = SALES_REPORTS.indexOf(f.type) >= 0 ? f.sales : '';
        return App.api.call('getReport', { type: f.type, company: f.company, from: t.range ? f.from : '', to: t.range ? f.to : '', docType: doc, sales: sales }).then(function (r) {
          last = {
            title: r.title + (r.docTypeName ? ' — ' + r.docTypeName : '') + (r.salesName ? ' — ' + r.salesName : ''), columns: r.columns, rows: r.rows, groupBy: f.type === 'BY_SALES' ? 0 : r.columns.indexOf('Company'),
            meta: { generatedAt: r.generatedAt, companyName: r.companyName, from: r.from, to: r.to }
          };
          return last;
        });
      }

      function preview(rep) {
        U.$('#repOut', view).innerHTML = '<div class="card"><div class="card-head"><div><h3 class="card-title">' + U.esc(rep.title) + '</h3>' +
          '<div class="card-sub">' + U.esc(rep.meta.companyName) + (rep.meta.from || rep.meta.to ? ' · ' + U.esc((rep.meta.from || '…') + ' ถึง ' + (rep.meta.to || '…')) : '') + ' · จัดทำเมื่อ ' + U.esc(rep.meta.generatedAt) + ' · ' + U.int(rep.rows.length) + ' แถว</div></div></div>' +
          (rep.rows.length ? '<div class="table-wrap" style="margin-top:12px;max-height:520px"><table class="t"><thead><tr>' + rep.columns.map(function (c) { return '<th>' + U.esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
            rep.rows.slice(0, 200).map(function (r) { return '<tr' + (r.some(function (v) { return typeof v === 'string' && v.indexOf('รวม ') === 0; }) ? ' class="sum-row"' : '') + '>' + r.map(function (v) { return '<td class="' + (typeof v === 'number' ? 'r num' : '') + '">' + U.esc(typeof v === 'number' ? U.num(v) : v) + '</td>'; }).join('') + '</tr>'; }).join('') +
            '</tbody></table></div>' + (rep.rows.length > 200 ? '<div class="t-foot">ตัวอย่าง 200 แถวแรก — ไฟล์ที่ส่งออกมีครบทุกแถว</div>' : '')
            : App.ui.empty('ไม่มีข้อมูล', 'ไม่มีรายการตามเงื่อนไขที่เลือก', 'report')) + '</div>';
      }

      U.$('#repPreview', view).onclick = function () {
        var b = this; App.ui.btnBusy(b, true, 'กำลังสร้าง…');
        fetchReport().then(function (r) { if (alive) preview(r); }).catch(function (e) { App.ui.toast(e.message, 'err'); }).finally(function () { App.ui.btnBusy(b, false); });
      };
      U.$$('[data-fmt]', view).forEach(function (b) {
        b.onclick = function () {
          var fmt = b.getAttribute('data-fmt');
          // PDF: เปิดหน้าต่างทันทีตอนคลิก (กัน popup blocker) แล้วค่อยเขียนรายงานเมื่อข้อมูลมาถึง
          var w = fmt === 'pdf' ? window.open('', '_blank') : null;
          if (w) try { w.document.write('<p style="font-family:sans-serif;padding:24px;color:#555">กำลังสร้างรายงาน…</p>'); } catch (x) {}
          App.ui.btnBusy(b, true);
          fetchReport().then(function (r) { if (alive) preview(r); return App.exporter.run(fmt, r, f.type === 'PARTNERS' ? 'customers-suppliers' : f.type.toLowerCase() + '-' + f.company.toLowerCase(), w); })
            .catch(function (e) { try { if (w) w.close(); } catch (x) {} App.ui.toast(e.message, 'err'); }).finally(function () { App.ui.btnBusy(b, false); });
        };
      });
      syncTypes();
      return function () { alive = false; };
    }
  };
})(window.App);
