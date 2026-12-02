/**
 * LocalBackend — runs the real Apps Script backend (backend/*.gs) in the browser on top of gas-shim.js.
 * Used by tests/run-tests.html and by the frontend when API_URL is set to "local".
 * Requires: gas-shim.js and all backend/*.gs files loaded before this script.
 */
(function (global) {
  'use strict';

  function parseCsv(text) {
    var rows = [], row = [], cur = '', q = false;
    text = text.replace(/^﻿/, '');
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cur); rows.push(row); row = []; cur = '';
      } else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return c !== ''; }); });
  }

  var ready = null;

  function init(csvUrl) {
    if (ready) return ready;
    ready = fetch(csvUrl, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('โหลด Master1 fixture ไม่ได้ (' + r.status + ')');
      return r.text();
    }).then(function (text) {
      var rows = parseCsv(text);
      var book = SpreadsheetApp._createWithId(CONFIG.SPREADSHEET_ID, 'Local DB');
      var sh = book.insertSheet(CONFIG.SOURCE_SHEET);
      sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows);  // shim parses numbers like Sheets does
      setupDatabase();
      var imp = importFromMaster1();
      return { rows: rows.length - 1, import: imp, masterData: sh.getDataRange().getValues() };
    });
    return ready;
  }

  /** Same contract as the HTTP API: resolves to {ok, data} | {ok:false, error} after a JSON round-trip */
  function call(action, payload) {
    return ready.then(function () {
      return new Promise(function (resolve) {
        setTimeout(function () {
          var res = handleRequest_(action, JSON.parse(JSON.stringify(payload || {})));
          resolve(JSON.parse(JSON.stringify(res)));
        }, 120 + Math.random() * 180); // simulate network latency
      });
    });
  }

  global.LocalBackend = { init: init, call: call, parseCsv: parseCsv };
})(window);
