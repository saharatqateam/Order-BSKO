/* Export: CSV (UTF-8 BOM สำหรับ Excel/ภาษาไทย) · XLSX (SheetJS) · PDF (หน้าพิมพ์ A4 ของเบราว์เซอร์ → พิมพ์ / บันทึก PDF)
   PDF ใช้การพิมพ์ของเบราว์เซอร์ (ไม่ใช่ภาพ) → ตัวอักษรไทยถูกต้อง เลือก/ค้นหาข้อความได้ หัวตารางซ้ำทุกหน้า ไม่ตัดแถวกลางหน้า
   และย่อขนาดตัวอักษรอัตโนมัติให้ทุกคอลัมน์อยู่ในขอบกระดาษ — ใช้ได้กับรายงานหลายพันแถว (เดิมเป็นภาพเดียว ใหญ่เกินบน iPad) */
(function (App) {
  'use strict';
  var U = App.util;

  function stamp() { return U.ymd().replace(/-/g, '') + '-' + new Date().toTimeString().slice(0, 5).replace(':', ''); }
  function download(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function csvCell(v) {
    if (v == null) return '';
    var s = String(v);
    if (/^[=+\-@]/.test(s) && isNaN(Number(s))) s = "'" + s;   // CSV injection guard
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function rangeText(m) { return m.from || m.to ? (m.from || '…') + ' ถึง ' + (m.to || '…') : ''; }
  function isSumRow(r) { return r.some(function (v) { return typeof v === 'string' && v.indexOf('รวม ') === 0; }); }
  /** แยกแถวตามบริษัท (คอลัมน์ Company) — คืน [{key, rows}] เรียงตามรหัสบริษัท · ไม่มีคอลัมน์บริษัท = กลุ่มเดียว */
  function groupsOf(report) {
    var gi = report.groupBy;
    if (gi == null || gi < 0 || !report.rows.length) return [{ key: '', rows: report.rows }];   // ไม่มีข้อมูล → 1 กลุ่มว่าง (ไม่ให้ PDF / Excel พัง)
    var m = {}, keys = [];
    report.rows.forEach(function (r) { var k = String(r[gi] == null ? '' : r[gi]); if (!m[k]) { m[k] = []; keys.push(k); } m[k].push(r); });
    return keys.sort().map(function (k) { return { key: k, rows: m[k] }; });
  }
  function companyLabel(code) {
    var info = code && App.store.companyInfo ? App.store.companyInfo(code) : null;
    return code + (info && info.name ? ' — ' + info.name + (info.thaiName ? ' (' + info.thaiName + ')' : '') : '');
  }

  /* ---------- Excel: วันที่เป็นวันที่จริง · ตัวเลขมีจุลภาค · ตัวกรองที่หัวตาราง ---------- */
  var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/;
  function excelSerial(m) {
    var ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    return (ms - Date.UTC(1899, 11, 30)) / 86400000;
  }

  /* ---------- PDF (หน้าพิมพ์) ---------- */
  /** คอลัมน์คู่ที่รวมเป็นช่องเดียวบนกระดาษ: [บรรทัดบน (ตัวหนา), บรรทัดล่าง, หัวคอลัมน์] */
  var STACK = [['Product Code', 'Product Name', 'Product'], ['Customer / Supplier Code', 'Customer / Supplier', 'Customer / Supplier'],
    ['Doc Type', 'Purpose', 'Doc Type / Purpose'], ['Crop / Type', 'Variety', 'Crop / Variety']];
  var WRAP_COL =/name|remark|purpose|supplier|customer|variety|crop|source|location|operator|status|direction|category|doc type|reference/i;
  var PRINT_CSS = [
    '@page{size:A4 var(--orient,landscape);margin:9mm 8mm 10mm}',
    'html,body{margin:0;background:#fff}',
    'body{font-family:"Sarabun",system-ui,sans-serif;color:#0f1b33;-webkit-print-color-adjust:exact;print-color-adjust:exact}',
    '#rp{font-size:var(--fs,9pt);line-height:1.3;width:var(--pw);margin:0 auto}',
    '.rp-h{display:flex;justify-content:space-between;align-items:flex-end;gap:6mm;border-bottom:2px solid #0f1b33;padding-bottom:2mm;margin-bottom:2.5mm}',
    '.rp-h h1{font-size:15pt;margin:0;line-height:1.2}',
    '.rp-h .brand{font-weight:700;font-size:10pt;white-space:nowrap;text-align:right}',
    '.rp-h .brand small{display:block;font-weight:400;font-size:8pt;color:#475569}',
    '.rp-meta{display:flex;flex-wrap:wrap;gap:1mm 6mm;font-size:8.5pt;color:#334155;margin-bottom:3mm}',
    '.rp-meta b{color:#0f1b33}',
    'h2{font-size:10.5pt;margin:4mm 0 1.5mm;padding:1.2mm 2.5mm;background:#e8eef7;border-left:3px solid #1e3a8a;break-after:avoid;page-break-after:avoid}',
    'h2 span{font-weight:400;color:#475569;font-size:9pt}',
    'table{width:100%;border-collapse:collapse;table-layout:auto}',
    'thead{display:table-header-group}',
    'th{background:#dde5f0;font-weight:700;text-align:left;vertical-align:bottom;white-space:nowrap}',
    'th,td{border:.6px solid #9aa7b8;padding:.55mm 1.2mm}',
    'td{vertical-align:top;white-space:nowrap}',
    'td.w{white-space:normal;overflow-wrap:break-word;min-width:16mm}',
    'td.w.s{min-width:34mm}td.w.l{min-width:28mm}',
    '#rp.wrapall th,#rp.wrapall td{white-space:normal;overflow-wrap:normal;word-break:normal}#rp.wrapall td.w{overflow-wrap:break-word}#rp.wrapall td.w.s{min-width:26mm}#rp.wrapall td.w.l{min-width:20mm}',
    'td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}',
    'td b.k{font-weight:700;white-space:nowrap}',
    'tr{break-inside:avoid;page-break-inside:avoid}',
    'tbody tr:nth-child(even) td{background:#f5f7fa}',
    'tr.sum td{font-weight:700;background:#eef2f8!important;border-top:1.2px solid #0f1b33}',
    '.rp-empty{padding:10mm;text-align:center;color:#64748b;border:1px dashed #cbd5e1}',
    '.rp-foot{margin-top:3mm;font-size:7.5pt;color:#64748b;text-align:right}',
    '@media screen{body{background:#e9e9ec;padding:0 0 16px}#rp{background:#fff;padding:9mm 8mm;box-shadow:0 2px 14px rgba(0,0,0,.15);box-sizing:content-box}}',
    '@media print{.p-tools{display:none!important}#rp{width:auto}}',
    '.p-tools{position:sticky;top:0;z-index:5;display:flex;gap:8px;align-items:center;padding:10px 12px;padding-top:max(10px,env(safe-area-inset-top));margin-bottom:12px;background:rgba(255,255,255,.96);border-bottom:1px solid #d4d4d8;font-family:"Sarabun",system-ui,sans-serif;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}',
    '.p-tools button{font:inherit;font-size:16px;font-weight:600;border-radius:12px;padding:10px 16px;border:1px solid #d4d4d8;background:#fff;color:#111;cursor:pointer;min-height:44px}',
    '.p-tools .pri{background:#1e3a8a;border-color:#1e3a8a;color:#fff;margin-left:auto}',
    '.p-tools .info{font-size:13px;color:#52525b}'
  ].join('\n');

  /** สคริปต์ในหน้าพิมพ์: ลดตัวอักษร 9 → 6pt จนทุกตารางกว้างไม่เกินขอบกระดาษ (ยังไม่พอ → ให้ทุกช่องตัดบรรทัดได้) แล้วเปิดหน้าพิมพ์ */
  function fitScript(autoPrint) {
    var rp = document.getElementById('rp');
    function tooWide() {
      var w = parseFloat(getComputedStyle(rp).width) + 1, t = rp.querySelectorAll('table');   // ความกว้างพิมพ์ได้จริง (ไม่รวม padding บนจอ)
      for (var i = 0; i < t.length; i++) if (t[i].scrollWidth > w) return true;
      return false;
    }
    function run() {
      var fs = 9;
      for (; fs >= 6; fs -= 0.25) { rp.style.setProperty('--fs', fs + 'pt'); if (!tooWide()) break; }
      if (fs < 6) {
        rp.classList.add('wrapall');
        for (fs = 7.5; fs >= 5.5; fs -= 0.25) { rp.style.setProperty('--fs', fs + 'pt'); if (!tooWide()) break; }
      }
      document.getElementById('pFs').textContent = 'ขนาดตัวอักษร ' + Math.max(fs, 5.5).toFixed(1) + 'pt · ทุกคอลัมน์อยู่ในขอบกระดาษ';
      if (autoPrint) setTimeout(function () { try { window.focus(); window.print(); } catch (e) {} }, 350);
    }
    var fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    Promise.race([fonts, new Promise(function (r) { setTimeout(r, 2500); })]).then(run);
  }
  function toolScript(back) {
    document.getElementById('pBack').onclick = function () {
      try { if (window.opener && !window.opener.closed) window.opener.focus(); } catch (e) {}
      try { window.close(); } catch (e) {}
      setTimeout(function () { if (!window.closed) location.replace(back); }, 300);
    };
    document.getElementById('pPrint').onclick = function () { try { window.print(); } catch (e) {} };
  }

  var E = App.exporter = {
    /**
     * report = {title, columns, rows, meta: {companyName, from, to, generatedAt}, groupBy: index ของคอลัมน์ Company (ไม่มี = -1/null)}
     */
    csv: function (report, filename) {
      var lines = [];
      lines.push(csvCell(report.title));
      lines.push(csvCell('จัดทำเมื่อ: ' + report.meta.generatedAt) + ',' + csvCell('บริษัท: ' + report.meta.companyName) +
        (rangeText(report.meta) ? ',' + csvCell('ช่วงวันที่: ' + rangeText(report.meta)) : ''));
      lines.push('');
      lines.push(report.columns.map(csvCell).join(','));
      report.rows.forEach(function (r) { lines.push(r.map(csvCell).join(',')); });
      download(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), (filename || 'report') + '-' + stamp() + '.csv');
    },

    xlsx: function (report, filename) {
      return U.loadScript(APP_CONFIG.LIBS.xlsx).then(function () {
        var wb = XLSX.utils.book_new();
        var header = [[report.title], ['จัดทำเมื่อ', report.meta.generatedAt], ['บริษัท', report.meta.companyName]];
        if (rangeText(report.meta)) header.push(['ช่วงวันที่', rangeText(report.meta)]);
        header.push([]);
        var hr = header.length;   // แถวหัวคอลัมน์ (0-based)
        var dateCol = report.columns.map(function (c) { return /date|expiry/i.test(c); });
        var addSheet = function (name, rows) {
          var ws = XLSX.utils.aoa_to_sheet(header.concat([report.columns], rows));
          rows.forEach(function (r, ri) {
            r.forEach(function (v, ci) {
              var cell = ws[XLSX.utils.encode_cell({ r: hr + 1 + ri, c: ci })];
              if (!cell) return;
              if (typeof v === 'number') cell.z = Math.abs(v % 1) > 1e-9 ? '#,##0.0###' : '#,##0';
              else if (dateCol[ci] && typeof v === 'string') {
                var m = DATE_RE.exec(v.trim());
                if (m) { cell.t = 'n'; cell.v = excelSerial(m); cell.z = m[4] ? 'yyyy-mm-dd hh:mm' : 'yyyy-mm-dd'; delete cell.w; }
              }
            });
          });
          ws['!cols'] = report.columns.map(function (c, i) {
            var w = Math.max(String(c).length, 8);
            rows.slice(0, 300).forEach(function (r) { var v = r[i]; w = Math.max(w, typeof v === 'number' ? U.num(v).length : String(v == null ? '' : v).length); });
            return { wch: Math.min(w + 2, dateCol[i] ? 18 : 60) };
          });
          if (rows.length) ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: hr, c: 0 }, e: { r: hr + rows.length, c: report.columns.length - 1 } }) };
          XLSX.utils.book_append_sheet(wb, ws, String(name).replace(/[\\\/?*\[\]:]/g, '_').substr(0, 31) || 'Report');
        };
        var groups = groupsOf(report);
        if (groups.length > 1) {
          addSheet('All', report.rows);
          groups.forEach(function (g) { addSheet(g.key || '-', g.rows); });   // แยกชีตตามบริษัท
        } else addSheet(groups[0].key || 'Report', report.rows);
        XLSX.writeFile(wb, (filename || 'report') + '-' + stamp() + '.xlsx');
      });
    },

    /** PDF: เปิดหน้าพิมพ์ A4 (w = หน้าต่างที่เปิดไว้ตั้งแต่ตอนคลิก กัน popup blocker) → พิมพ์ / บันทึกเป็น PDF */
    pdf: function (report, filename, w) {
      w = w || window.open('', '_blank');
      if (!w) return Promise.reject(new Error('เบราว์เซอร์บล็อกหน้าต่าง PDF — กรุณาอนุญาต Pop-up แล้วลองใหม่'));
      var esc = U.esc, groups = groupsOf(report), grouped = groups.length > 1 || !!groups[0].key;
      var C = report.columns, ix = function (name) { return C.indexOf(name); };
      var numCol = C.map(function (c, i) { return report.rows.some(function (r) { return typeof r[i] === 'number'; }); });
      // คอลัมน์บนกระดาษ: ซ่อนบริษัท (แสดงเป็นหัวข้อกลุ่ม) และชื่อบริษัทที่ซ้ำทุกแถว · รวมคอลัมน์คู่ที่อ่านด้วยกัน (รหัส + ชื่อ) เป็นช่องเดียว 2 บรรทัด
      var skip = {}, pcols = [];
      C.forEach(function (c, i) { if (c === 'Company Name' || (grouped && i === report.groupBy)) skip[i] = 1; });
      var pairs = {};
      STACK.forEach(function (s) { var a = ix(s[0]), b = ix(s[1]); if (a >= 0 && b >= 0 && !skip[a] && !skip[b]) { pairs[a] = { b: b, label: s[2] }; skip[b] = 1; } });
      C.forEach(function (c, i) {
        if (skip[i] && !pairs[i]) return;
        if (pairs[i]) pcols.push({ label: pairs[i].label, a: i, b: pairs[i].b, wrap: true });
        else pcols.push({ label: c, a: i, num: numCol[i], wrap: WRAP_COL.test(c) && !/code|date|no\.?$/i.test(c) });
      });
      var orient = pcols.length > 7 ? 'landscape' : 'portrait';
      var pw = orient === 'landscape' ? '281mm' : '194mm';
      var thead = '<thead><tr>' + pcols.map(function (p) { return '<th' + (p.num ? ' class="n"' : '') + '>' + esc(p.label) + '</th>'; }).join('') + '</tr></thead>';
      // ช่องข้อความยาว: กว้างขั้นต่ำตามความสำคัญ (ชื่อสินค้า / ลูกค้า กว้างสุด) — ไม่บีบจนตัดคำทีละตัวอักษร
      pcols.forEach(function (p) { p.size = p.b != null && /Product|Customer|Doc Type/.test(p.label) ? ' s' : /Name|Remark|Supplier|Purpose/i.test(p.label) ? ' l' : ''; });
      var txt = function (v) {
        if (typeof v === 'number') return esc(U.num(v));
        return esc(v == null ? '' : String(v).replace(/^(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}):\d{2}$/, '$1'));   // วันเวลาบนกระดาษ: ไม่ต้องมีวินาที
      };
      var table = function (rows) {
        return '<table>' + thead + '<tbody>' + rows.map(function (r) {
          return '<tr' + (isSumRow(r) ? ' class="sum"' : '') + '>' + pcols.map(function (p) {
            if (p.b != null) {
              var a = txt(r[p.a]), b = txt(r[p.b]);
              return '<td class="w' + p.size + '">' + (a ? '<b class="k">' + a + '</b>' : '') + (a && b ? '<br>' : '') + b + '</td>';
            }
            var v = r[p.a], cls = typeof v === 'number' ? 'n' : (p.wrap ? 'w' + p.size : '');
            return '<td' + (cls ? ' class="' + cls + '"' : '') + '>' + txt(v) + '</td>';
          }).join('') + '</tr>';
        }).join('') + '</tbody></table>';
      };
      var body = !report.rows.length ? '<div class="rp-empty">ไม่มีข้อมูลตามเงื่อนไขที่เลือก</div>' :
        groups.map(function (g) { return (grouped ? '<h2>' + esc(companyLabel(g.key)) + ' <span>· ' + U.int(g.rows.length) + ' รายการ</span></h2>' : '') + table(g.rows); }).join('');
      var m = report.meta;
      var T = function (s) { return '<' + s + '>'; };
      var html = T('!DOCTYPE html') + T('html lang="th"') + T('head') + T('meta charset="utf-8"') + T('meta name="viewport" content="width=device-width, initial-scale=1"') +
        T('title') + esc((filename || 'report') + '-' + stamp()) + T('/title') +
        T('link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;700&display=swap" rel="stylesheet"') +
        T('style') + PRINT_CSS.replace('var(--orient,landscape)', orient).replace('var(--pw)', pw) + T('/style') + T('/head') + T('body') +
        '<div class="p-tools"><button type="button" id="pBack">&larr; กลับ</button><span class="info" id="pFs">กำลังจัดหน้า…</span>' +
        '<button type="button" class="pri" id="pPrint">พิมพ์ / บันทึก PDF</button></div>' +
        '<div id="rp"><div class="rp-h"><h1>' + esc(report.title) + '</h1><div class="brand">BSKO Warehouse<small>A4 ' + (orient === 'landscape' ? 'แนวนอน' : 'แนวตั้ง') + '</small></div></div>' +
        '<div class="rp-meta"><span>บริษัท: <b>' + esc(m.companyName || '') + '</b></span>' +
        (rangeText(m) ? '<span>ช่วงวันที่: <b>' + esc(rangeText(m)) + '</b></span>' : '') +
        '<span>จำนวน: <b>' + U.int(report.rows.length) + '</b> รายการ</span><span>จัดทำเมื่อ: ' + esc(m.generatedAt || '') + '</span></div>' +
        body + '<div class="rp-foot">BSKO Warehouse · ' + esc(report.title) + ' · จัดทำเมื่อ ' + esc(m.generatedAt || '') + '</div></div>' +
        T('script') + '(' + toolScript.toString() + ')(' + JSON.stringify(location.href.split('?')[0].replace(/#.*$/, '') + '#/reports') + ');' + T('/script') +
        T('script') + '(' + fitScript.toString() + ')(' + (E.autoPrint !== false) + ');' + T('/script') + T('/body') + T('/html');
      try { w.document.open(); w.document.write(html); w.document.close(); }
      catch (e) { return Promise.reject(new Error('เปิดหน้าต่าง PDF ไม่สำเร็จ')); }
      return Promise.resolve();
    },

    /** ส่งออกจากตารางในหน้าจอ (Inventory / Transactions) */
    table: function (format, title, columns, rows, filename, groupBy) {
      var co = App.store.company;
      var report = {
        title: title, columns: columns, rows: rows, groupBy: groupBy,
        meta: { generatedAt: U.dateTime(new Date().toISOString()), companyName: co === 'ALL' ? 'ทุกบริษัท (แยกตามบริษัท)' : co + ' — ' + App.store.companyInfo(co).name }
      };
      return E.run(format, report, filename);
    },

    /** w = หน้าต่างที่เปิดไว้แล้ว (เฉพาะ PDF) */
    run: function (format, report, filename, w) {
      var p;
      try {
        if (format === 'csv') { E.csv(report, filename); p = Promise.resolve(); }
        else if (format === 'xlsx') p = E.xlsx(report, filename);
        else p = E.pdf(report, filename, w);
      } catch (e) { p = Promise.reject(e); }
      return p.then(function () { App.ui.toast(format === 'pdf' ? 'เปิดหน้า PDF แล้ว — กด “พิมพ์ / บันทึก PDF” แล้วเลือกบันทึกเป็น PDF' : 'ส่งออกไฟล์ ' + format.toUpperCase() + ' แล้ว', 'ok', format === 'pdf' ? 5000 : 2500); })
        .catch(function (e) { try { if (w && !w.closed) w.close(); } catch (x) {} App.ui.toast(e.message || 'ส่งออกไม่สำเร็จ', 'err', 5000); });
    }
  };
})(window.App);
