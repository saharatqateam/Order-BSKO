/* Export: CSV (UTF-8 BOM for Excel/Thai), XLSX (SheetJS), PDF (html2pdf, Thai-safe via canvas) */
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

  var E = App.exporter = {
    /**
     * report = {title, columns, rows, meta: {company, companyName, from, to, generatedAt}, groupBy: index of company column}
     */
    csv: function (report, filename) {
      var lines = [];
      lines.push(csvCell(report.title));
      lines.push(csvCell('จัดทำเมื่อ: ' + report.meta.generatedAt) + ',' + csvCell('บริษัท: ' + report.meta.companyName) +
        (report.meta.from || report.meta.to ? ',' + csvCell('ช่วงวันที่: ' + (report.meta.from || '…') + ' ถึง ' + (report.meta.to || '…')) : ''));
      lines.push('');
      lines.push(report.columns.map(csvCell).join(','));
      report.rows.forEach(function (r) { lines.push(r.map(csvCell).join(',')); });
      download(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), (filename || 'report') + '-' + stamp() + '.csv');
    },

    xlsx: function (report, filename) {
      return U.loadScript(APP_CONFIG.LIBS.xlsx).then(function () {
        var wb = XLSX.utils.book_new();
        var header = [[report.title], ['จัดทำเมื่อ', report.meta.generatedAt], ['บริษัท', report.meta.companyName]];
        if (report.meta.from || report.meta.to) header.push(['ช่วงวันที่', (report.meta.from || '…') + ' ถึง ' + (report.meta.to || '…')]);
        header.push([]);
        var addSheet = function (name, rows) {
          var ws = XLSX.utils.aoa_to_sheet(header.concat([report.columns], rows));
          ws['!cols'] = report.columns.map(function (c, i) {
            var w = Math.max(String(c).length, 8);
            rows.slice(0, 200).forEach(function (r) { w = Math.max(w, String(r[i] == null ? '' : r[i]).length); });
            return { wch: Math.min(w + 2, 60) };
          });
          XLSX.utils.book_append_sheet(wb, ws, name.substr(0, 31));
        };
        addSheet(report.groupBy != null ? 'All' : 'Report', report.rows);
        if (report.groupBy != null) {
          // แยกชีตตามบริษัท เพื่อให้ข้อมูลแต่ละบริษัทแยกกันชัดเจน
          var groups = {};
          report.rows.forEach(function (r) { (groups[r[report.groupBy]] = groups[r[report.groupBy]] || []).push(r); });
          Object.keys(groups).sort().forEach(function (g) { addSheet(g, groups[g]); });
        }
        XLSX.writeFile(wb, (filename || 'report') + '-' + stamp() + '.xlsx');
      });
    },

    pdf: function (report, filename) {
      return U.loadScript(APP_CONFIG.LIBS.html2pdf).then(function () {
        var groups = {};
        if (report.groupBy != null) report.rows.forEach(function (r) { (groups[r[report.groupBy]] = groups[r[report.groupBy]] || []).push(r); });
        else groups[''] = report.rows;
        var thead = '<tr>' + report.columns.map(function (c) { return '<th>' + U.esc(c) + '</th>'; }).join('') + '</tr>';
        var body = Object.keys(groups).sort().map(function (g) {
          var info = g ? App.store.companyInfo(g) : null;
          return (g ? '<h2>' + U.esc(g + ' — ' + info.name + (info.thaiName ? ' (' + info.thaiName + ')' : '')) + ' · ' + groups[g].length + ' รายการ</h2>' : '') +
            '<table><thead>' + thead + '</thead><tbody>' + groups[g].map(function (r) {
              return '<tr>' + r.map(function (v) { return '<td>' + U.esc(typeof v === 'number' ? U.num(v) : v) + '</td>'; }).join('') + '</tr>';
            }).join('') + '</tbody></table>';
        }).join('');
        var el = U.h('<div class="print-report"><h1>' + U.esc(report.title) + '</h1><div class="meta">จัดทำเมื่อ ' + U.esc(report.meta.generatedAt) +
          ' · บริษัท: ' + U.esc(report.meta.companyName) +
          (report.meta.from || report.meta.to ? ' · ช่วงวันที่ ' + U.esc((report.meta.from || '…') + ' ถึง ' + (report.meta.to || '…')) : '') +
          ' · ' + report.rows.length + ' รายการ · BSKO Inventory</div>' + (report.rows.length ? body : '<p>ไม่มีข้อมูล</p>') + '</div>');
        var wide = report.columns.length > 9;
        return html2pdf().set({
          margin: [8, 8, 10, 8],
          filename: (filename || 'report') + '-' + stamp() + '.pdf',
          image: { type: 'jpeg', quality: 0.95 },
          html2canvas: { scale: 2, useCORS: true, windowWidth: wide ? 1400 : 1000 },
          jsPDF: { unit: 'mm', format: 'a4', orientation: wide ? 'landscape' : 'portrait' },
          pagebreak: { mode: ['css', 'legacy'], avoid: 'tr' }
        }).from(el).save();
      });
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

    run: function (format, report, filename) {
      var p;
      try {
        if (format === 'csv') { E.csv(report, filename); p = Promise.resolve(); }
        else if (format === 'xlsx') p = E.xlsx(report, filename);
        else p = E.pdf(report, filename);
      } catch (e) { p = Promise.reject(e); }
      return p.then(function () { App.ui.toast('ส่งออกไฟล์ ' + format.toUpperCase() + ' แล้ว', 'ok'); })
        .catch(function (e) { App.ui.toast(e.message || 'ส่งออกไม่สำเร็จ', 'err', 5000); });
    }
  };
})(window.App);
