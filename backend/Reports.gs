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
  LOTS: 'Stock by Lot Report'
};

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
  } else {
    columns = ['Date & Time', 'Transaction ID', 'Company', 'Product Code', 'Product Name', 'Type', 'Quantity', 'Unit',
      'Lot No.', 'Crop / Type', 'Variety', 'Received Date', 'Balance Before', 'Balance After', 'Reference No.', 'Operator', 'Remark'];
    var want = type === 'STOCK_IN' ? 'IN' : (type === 'STOCK_OUT' ? 'OUT' : null);
    rows = txns.filter(function (t) { return inRange(t) && (!want || t.type === want); })
      .sort(function (a, b) { return a.company < b.company ? -1 : a.company > b.company ? 1 : (a.ts < b.ts ? -1 : 1); })
      .map(function (t) {
        return [fmtDate_(new Date(t.ts)), t.id, t.company, t.code, t.name, t.type, t.qty, t.unit,
          t.lot, t.crop, t.variety, t.receivedDate, t.before, t.after, t.ref, t.operator, t.remark];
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
