/**
 * Reports — คืนข้อมูลตาราง (columns + rows) ให้ Frontend นำไป Export เป็น Excel / CSV / PDF
 * ทุกรายงานมีคอลัมน์ Company และ meta วันที่จัดทำ
 */
var REPORT_TYPES = {
  BALANCE: 'Inventory Balance Report',
  STOCK_IN: 'Stock In Report',
  STOCK_OUT: 'Stock Out Report',
  TRANSACTIONS: 'Transaction History Report',
  LOW_STOCK: 'Low Stock Report',
  COMPANY: 'Company Inventory Report',
  LOTS: 'Stock by Lot Report',
  BY_DOC: 'Summary by Purpose / Doc Type Report',
  CONVERSION: 'PD-PI Conversion Report'
};

/** รหัสคำสั่ง (Request ID ของออเดอร์) — บรรทัดในออเดอร์เดียวกันมี Request ID = <ออเดอร์>-01, -02 … */
function orderIdOf_(t) { return str_(t.requestId).replace(/-\d{2}$/, ''); }

/** ชื่อประเภทเอกสาร (รายการเดิมที่ไม่มีประเภท = ข้อมูลก่อนระบบรหัสเอกสาร) */
function docTypeLabel_(t) {
  if (t.docType === 'PI' && t.type === 'IN') return 'รับเข้าจากการแปลงสินค้า (PI)';
  var d = t.docType ? docTypeInfo_(t.docType) : null;
  if (d) return d.name;
  if (t.relatedId) return 'กลับรายการ (Reversal)';
  return t.type === 'IN' ? 'รับเข้า (ไม่ระบุประเภทเอกสาร)' : 'ตัดออก (ไม่ระบุประเภทเอกสาร)';
}

/**
 * สรุปการแปลงสินค้า PD-PI ตามเดือน — นับ 1 ครั้งต่อ 1 คำสั่งแปลง
 * คืน [{month, count, lines, out:{unit:qty}, in:{unit:qty}}] เรียงจากเดือนล่าสุด
 */
function conversionByMonth_(txns) {
  var orders = {};
  txns.forEach(function (t) {
    if (t.docType !== 'PD' && t.docType !== 'PI') return;
    var oid = orderIdOf_(t);
    var o = orders[oid] || (orders[oid] = { month: t.day.substr(0, 7), hasIn: false, hasOut: false, lines: [] });
    if (t.type === 'IN' && t.docType === 'PI') o.hasIn = true;
    if (t.type === 'OUT' && t.docType === 'PD') o.hasOut = true;
    o.lines.push(t);
  });
  var months = {};
  Object.keys(orders).forEach(function (k) {
    var o = orders[k];
    if (!o.hasIn || !o.hasOut) return;           // PD ที่ตัดแยกเดี่ยว ๆ ไม่นับเป็นการแปลง
    var m = months[o.month] || (months[o.month] = { month: o.month, count: 0, lines: 0, out: {}, 'in': {} });
    m.count++;
    o.lines.forEach(function (t) {
      m.lines++;
      var bag = t.type === 'IN' ? m['in'] : m.out;
      bag[t.unit || '-'] = round4_((bag[t.unit || '-'] || 0) + t.qty);
    });
  });
  return Object.keys(months).sort().reverse().map(function (k) { return months[k]; });
}

function apiGetReport_(p) {
  var type = str_(p.type).toUpperCase();
  if (!REPORT_TYPES[type]) throw appError_('BAD_REQUEST', 'ไม่รู้จักประเภทรายงาน ' + type);
  var company = str_(p.company).toUpperCase() || 'ALL';
  var from = str_(p.from), to = str_(p.to);
  if (from && to && from > to) throw appError_('BAD_REQUEST', 'วันที่เริ่มต้องไม่มากกว่าวันที่สิ้นสุด');

  var products = loadProducts_().filter(function (x) { return company === 'ALL' || x.company === company; });
  var txns = loadTransactions_().filter(function (t) { return company === 'ALL' || t.company === company; });
  var inRange = function (t) { return (!from || t.day >= from) && (!to || t.day <= to); };
  var companies = {};
  loadCompanies_().forEach(function (c) { companies[c.code] = c; });
  var cname = function (c) { return companies[c] ? companies[c].name : c; };

  // ยอดสะสม ณ วันที่ "to" (หรือปัจจุบัน) และยอดเคลื่อนไหวในช่วง
  var agg = {};
  txns.forEach(function (t) {
    var k = key_(t.company, t.code);
    var a = agg[k] || (agg[k] = { asOf: 0, inR: 0, outR: 0 });
    var sign = t.type === 'IN' ? 1 : (t.type === 'OUT' ? -1 : 0);
    if (!to || t.day <= to) a.asOf += sign * t.qty;
    if (inRange(t)) { if (sign > 0) a.inR += t.qty; else if (sign < 0) a.outR += t.qty; }
  });
  products.forEach(function (x) {
    var a = agg[key_(x.company, x.code)] || { asOf: 0, inR: 0, outR: 0 };
    x.balance = round4_(x.opening + a.asOf);
    x.inR = round4_(a.inR); x.outR = round4_(a.outR);
    x.min = effectiveMin_(x);
    x.st = stockStatus_(x.balance, x.min);
  });
  var statusLabel = { IN: 'IN STOCK', LOW: 'LOW STOCK', OUT: 'OUT OF STOCK' };
  var sortP = function (a, b) { return a.company < b.company ? -1 : a.company > b.company ? 1 : (a.code < b.code ? -1 : a.code > b.code ? 1 : 0); };

  var columns, rows;
  if (type === 'BALANCE' || type === 'LOW_STOCK') {
    columns = ['Company', 'Company Name', 'Product Code', 'Product Name', 'Category', 'Unit', 'Opening Stock', 'Received', 'Issued', 'Balance', 'Minimum Stock', 'Status'];
    var list = products.slice().sort(sortP);
    if (type === 'LOW_STOCK') list = list.filter(function (x) { return x.status === 'ACTIVE' && x.st !== 'IN'; });
    rows = list.map(function (x) {
      return [x.company, cname(x.company), x.code, x.name, x.category, x.unit, x.opening, x.inR, x.outR, x.balance, x.min == null ? '' : x.min, statusLabel[x.st]];
    });
  } else if (type === 'COMPANY') {
    columns = ['Company', 'Company Name', 'Category', 'Items', 'Received', 'Issued', 'Total Balance', 'Low Stock Items', 'Out of Stock Items'];
    var g = {};
    products.forEach(function (x) {
      if (x.status !== 'ACTIVE') return;
      var k = x.company + '|' + (x.category || '-');
      var r = g[k] || (g[k] = { company: x.company, category: x.category || '-', items: 0, inR: 0, outR: 0, bal: 0, low: 0, out: 0 });
      r.items++; r.inR += x.inR; r.outR += x.outR; r.bal += x.balance;
      if (x.st === 'LOW') r.low++; if (x.st === 'OUT') r.out++;
    });
    rows = Object.keys(g).sort().map(function (k) {
      var r = g[k];
      return [r.company, cname(r.company), r.category, r.items, round4_(r.inR), round4_(r.outR), round4_(r.bal), r.low, r.out];
    });
  } else if (type === 'LOTS') {
    columns = ['Company', 'Company Name', 'Product Code', 'Product Name', 'Category', 'Unit', 'Lot No.', 'Crop / Type', 'Variety', 'Received Date',
      'Expiry / Retest', 'Germination %', 'Purity %', 'Moisture %', 'Supplier / Source', 'Storage Location', 'Received', 'Issued', 'Lot Balance'];
    var byProduct = {}, lotInfo = loadLotInfo_();
    txns.forEach(function (t) {
      if (to && t.day > to) return;
      (byProduct[key_(t.company, t.code)] = byProduct[key_(t.company, t.code)] || []).push(t);
    });
    rows = [];
    products.slice().sort(sortP).forEach(function (x) {
      attachLotInfo_(x.company, x.code, computeLots_(x, byProduct[key_(x.company, x.code)] || []), lotInfo).forEach(function (L) {
        if (Math.abs(L.balance) < 1e-9) return;
        var pct = function (v) { return v == null ? '' : v; };
        rows.push([x.company, cname(x.company), x.code, x.name, x.category, x.unit,
          L.lot || 'ยอดยกมา / ไม่ระบุ Lot', L.crop, L.variety, L.receivedDate,
          L.expiry || '', pct(L.germination), pct(L.purity), pct(L.moisture), L.supplier || '', L.location || '',
          round4_(L.opening + L.inQty), L.outQty, L.balance]);
      });
    });
  } else if (type === 'BY_DOC') {
    // สรุปตามวัตถุประสงค์ / ประเภทเอกสาร: จำนวนเอกสาร รายการ และปริมาณ (แยกหน่วย)
    columns = ['Company', 'Company Name', 'Type', 'Doc Type', 'Purpose', 'Unit', 'Documents', 'Lines', 'Quantity'];
    var gd = {};
    txns.forEach(function (t) {
      if (!inRange(t) || (t.type !== 'IN' && t.type !== 'OUT')) return;
      var k = [t.company, t.type, t.docType || '-', t.relatedId ? 'R' : '', t.unit].join('|');
      var r = gd[k] || (gd[k] = { company: t.company, type: t.type, doc: t.docType || '-', label: docTypeLabel_(t), unit: t.unit, docs: {}, lines: 0, qty: 0 });
      r.docs[t.ref || orderIdOf_(t) || t.id] = 1; r.lines++; r.qty += t.qty;
    });
    var order = {};
    CONFIG.DOC_TYPES.forEach(function (d, i) { order[d.code] = i; });
    rows = Object.keys(gd).map(function (k) { return gd[k]; }).sort(function (a, b) {
      return a.company < b.company ? -1 : a.company > b.company ? 1 : a.type !== b.type ? (a.type === 'OUT' ? -1 : 1) :
        (order[a.doc] == null ? 99 : order[a.doc]) - (order[b.doc] == null ? 99 : order[b.doc]) || (a.unit < b.unit ? -1 : 1);
    }).map(function (r) {
      return [r.company, cname(r.company), r.type === 'IN' ? 'Stock In' : 'Stock Out', r.doc, r.label, r.unit, Object.keys(r.docs).length, r.lines, round4_(r.qty)];
    });
  } else if (type === 'CONVERSION') {
    columns = ['Date & Time', 'Doc No.', 'Doc Type', 'Company', 'Direction', 'Product Code', 'Product Name', 'Lot No.', 'Crop / Type', 'Variety', 'Quantity', 'Unit', 'Operator', 'Remark', 'Transaction ID'];
    var convIds = {};
    txns.forEach(function (t) { if (t.docType === 'PI' && t.type === 'IN') convIds[orderIdOf_(t)] = 1; });
    rows = txns.filter(function (t) { return inRange(t) && (t.docType === 'PD' || t.docType === 'PI') && convIds[orderIdOf_(t)]; })
      .sort(function (a, b) { return a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : (a.id < b.id ? -1 : 1); })
      .map(function (t) {
        return [fmtDate_(new Date(t.ts)), t.ref, t.docNo || t.docType, t.company, t.type === 'OUT' ? 'PD ตัดต้นทาง' : 'PI รับเข้าปลายทาง', t.code, t.name,
          t.lot, t.crop, t.variety, t.qty, t.unit, t.operator, t.remark, t.id];
      });
  } else {
    columns = ['Date & Time', 'Transaction ID', 'Company', 'Product Code', 'Product Name', 'Type', 'Quantity', 'Unit',
      'Lot No.', 'Crop / Type', 'Variety', 'Received Date', 'Balance Before', 'Balance After', 'Doc Type', 'Purpose', 'Reference No.',
      'Customer / Supplier Code', 'Customer / Supplier', 'Operator', 'Remark'];
    var want = type === 'STOCK_IN' ? 'IN' : (type === 'STOCK_OUT' ? 'OUT' : null);
    rows = txns.filter(function (t) { return inRange(t) && (!want || t.type === want); })
      .sort(function (a, b) { return a.company < b.company ? -1 : a.company > b.company ? 1 : (a.ts < b.ts ? -1 : 1); })
      .map(function (t) {
        return [fmtDate_(new Date(t.ts)), t.id, t.company, t.code, t.name, t.type, t.qty, t.unit,
          t.lot, t.crop, t.variety, t.receivedDate, t.before, t.after, t.docNo || t.docType, t.docType ? docTypeLabel_(t) : '', t.ref,
          t.partnerCode, t.partnerName, t.operator, t.remark];
      });
  }

  return {
    type: type,
    title: REPORT_TYPES[type],
    company: company,
    companyName: company === 'ALL' ? 'All Companies (แยกตามบริษัท)' : cname(company),
    from: from, to: to,
    generatedAt: fmtDate_(new Date()),
    columns: columns,
    rows: rows
  };
}
