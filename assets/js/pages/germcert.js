/* ใบรับรองผลการทดสอบความงอก (Germination Test Certificate) — ภาษาไทย / อังกฤษ
   - เปิดจากหน้ารายละเอียดผลความงอก → เลือกบริษัท · ภาษา · แก้ไขข้อมูลได้ทุกช่อง (ไม่แก้ข้อมูลต้นทางใน Germ App)
   - ตัวอย่าง A4 แบบสด · พิมพ์ / บันทึก PDF ได้ 1 หน้าพอดี (รูปย่อขนาดอัตโนมัติให้อยู่ในหน้าเดียว)
   - จำข้อมูลบริษัท (ชื่อ ที่อยู่ ผู้ลงนาม) แยกตามบริษัท/ภาษาไว้ในเครื่อง ไม่ต้องกรอกซ้ำ */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon, S = App.store;
  var CERT_COS = ['BSI', 'KSI', 'SPK', 'OBI'];          // บริษัทที่ออกใบรับรองได้ (มีนิติบุคคล + โลโก้)
  var STORE_KEY = 'gcCompany';
  /** ชื่อนิติบุคคล + ที่อยู่ + เลขผู้เสียภาษี ของบริษัทผู้ออกใบรับรอง (เลือกบริษัท → เติมให้อัตโนมัติ) */
  var CO_INFO = {
    BSI: {
      th: { name: 'บริษัท พัลซาร์ อินเตอร์เนชั่นแนล จำกัด', addr: 'เลขที่ 17/227 หมู่ที่ 9 ต.ลาดสวาย อ.ลำลูกกา จ.ปทุมธานี 12150\nโทร. 0958340069 · เลขประจำตัวผู้เสียภาษี 0105553060485' },
      en: { name: 'BHALSAR INTERNATIONAL CO., LTD.', addr: '17/227 Moo 9, Lat Sawai, Lam Luk Ka, Pathum Thani 12150, Thailand\nTel. +662 0347006 · Tax ID 0105553060485' }
    },
    KSI: {
      th: { name: 'บริษัท เค็งโคโซได อินเตอร์เนชั่นแนล จำกัด', addr: '80/11 หมู่ 8 ต.ลาดสวาย อ.ลำลูกกา จ.ปทุมธานี 12150\nโทร. (02) 0347006 · เลขประจำตัวผู้เสียภาษี 0105559036403' },
      en: { name: 'KENGKOSODAI INTERNATIONAL CO., LTD.', addr: '80/11 Moo 8, Lat Sawai, Lam Luk Ka, Pathum Thani 12150, Thailand\nTel. (Office) +662 102 3182 · Tax ID 0105559036403' }
    },
    SPK: {
      th: { name: 'บริษัท สุวรรณ์พิงคาร จำกัด', addr: '80/11 หมู่ที่ 8 ต.ลาดสวาย อ.ลำลูกกา จ.ปทุมธานี 12150\nโทร. +669 5834 0069 · เลขประจำตัวผู้เสียภาษี 0135556023327' },
      en: { name: 'SUWANPHINGKARN CO., LTD.', addr: '80/11 Moo 8, Lat Sawai, Lam Luk Ka, Pathum Thani 12150, Thailand\nTel. +669 5834 0069 · Tax ID 0135556023327' }
    },
    OBI: {
      th: { name: 'บริษัท ออร์บิ ไบโอไซเอนซ์ จำกัด', addr: '46/111 ซ.คู้บอน 41 แขวงสามวาตะวันตก เขตคลองสามวา กรุงเทพมหานคร 10510\nโทร. (02) 0347006 · เลขประจำตัวผู้เสียภาษี 0105566033813' },
      en: { name: 'ORBI BIOSCIENCE CO., LTD.', addr: '46/111 Kubon 41, Samwa Tawan Tok, Khlong Sam Wa, Bangkok 10510, Thailand\nTel. +668117008383 · Tax ID 0105566033813' }
    }
  };
  var TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  var EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  var T = {
    en: {
      title: 'SEED GERMINATION TEST CERTIFICATE', subtitle: 'Certificate of Seed Quality Analysis',
      certNo: 'Certificate No.', issued: 'Date of Issue', sample: 'Sample Information', results: 'Test Results',
      crop: 'Crop / Kind', variety: 'Variety', lot: 'Lot No.', testDate: 'Date of Testing', days: 'Test Duration',
      method: 'Test Method', seeds: 'Seeds Tested', qty: 'Certified Quantity', temp: 'Temperature', daysU: 'days',
      param: 'Parameter', result: 'Result', normal: 'Normal Seedlings (Germination)', abnormal: 'Abnormal Seedlings',
      fresh: 'Fresh Ungerminated Seeds', hard: 'Hard Seeds', dead: 'Dead Seeds', total: 'Total',
      germ: 'Germination', purity: 'Physical Purity', photos: 'Test Photographs',
      photo1: 'Germination test result', photoN: 'Supplementary photo', remarks: 'Remarks',
      testedBy: 'Tested by', approvedBy: 'Approved by', date: 'Date',
      foot: 'The results in this certificate relate only to the sample tested. This certificate shall not be reproduced except in full without written approval of the issuing company.',
      method0: 'Between Paper (BP)'
    },
    th: {
      title: 'ใบรับรองผลการทดสอบความงอกของเมล็ดพันธุ์', subtitle: 'Seed Germination Test Certificate',
      certNo: 'เลขที่ใบรับรอง', issued: 'วันที่ออก', sample: 'ข้อมูลตัวอย่าง', results: 'ผลการทดสอบ',
      crop: 'ชนิดพืช', variety: 'พันธุ์', lot: 'Lot No.', testDate: 'วันที่ทดสอบ', days: 'ระยะเวลาทดสอบ',
      method: 'วิธีการทดสอบ', seeds: 'จำนวนเมล็ดที่ทดสอบ', qty: 'ปริมาณเมล็ดพันธุ์ที่รับรอง', temp: 'อุณหภูมิ', daysU: 'วัน',
      param: 'รายการ', result: 'ผล', normal: 'ต้นกล้าปกติ (ความงอก)', abnormal: 'ต้นกล้าผิดปกติ',
      fresh: 'เมล็ดสดไม่งอก', hard: 'เมล็ดแข็ง', dead: 'เมล็ดตาย', total: 'รวม',
      germ: 'ความงอก', purity: 'ความบริสุทธิ์ทางกายภาพ', photos: 'ภาพประกอบผลการทดสอบ',
      photo1: 'ผลการทดสอบความงอก', photoN: 'ภาพประกอบเพิ่มเติม', remarks: 'หมายเหตุ',
      testedBy: 'ผู้ทดสอบ', approvedBy: 'ผู้อนุมัติ', date: 'วันที่',
      foot: 'ผลการทดสอบในใบรับรองนี้ใช้เฉพาะกับตัวอย่างที่ทำการทดสอบเท่านั้น ห้ามคัดลอกหรือทำซ้ำบางส่วนโดยไม่ได้รับอนุญาตเป็นลายลักษณ์อักษรจากบริษัทผู้ออกใบรับรอง',
      method0: 'เพาะบนกระดาษ (Between Paper)'
    }
  };

  function esc(s) { return U.esc(s == null ? '' : String(s)); }
  function fmtDate(iso, lang) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); if (!m) return iso || '–';
    var y = +m[1], mo = +m[2] - 1, d = +m[3];
    return lang === 'th' ? d + ' ' + TH_MONTHS[mo] + ' ' + (y + 543) : d + ' ' + EN_MONTHS[mo] + ' ' + y;
  }
  function num(v) { var n = parseFloat(String(v).replace(/,/g, '')); return isNaN(n) ? null : n; }
  function pctTxt(v) { var n = num(v); return n == null ? '–' : (Math.round(n * 10) / 10) + '%'; }
  /** อุณหภูมิเป็น °C เสมอ: "25" → "25 °C", "20-30" → "20–30 °C" (ตัดหน่วยที่ผู้ใช้พิมพ์มาเองออกก่อน) */
  function tempTxt(t) {
    var s = String(t || '').replace(/°|º|องศา(เซลเซียส)?|celsius|\bc\b/gi, '').trim();
    if (!s) return '';
    return s.replace(/\s*[-–~]\s*/g, '–') + ' °C';
  }
  /** ปริมาณที่รับรอง: น้ำหนัก (kg / g) หรือจำนวนเมล็ด */
  var QTY_UNITS = { kg: { th: 'กิโลกรัม', en: 'kg' }, g: { th: 'กรัม', en: 'g' }, seeds: { th: 'เมล็ด', en: 'seeds' } };
  function qtyTxt(q, unit, lang) {
    var n = num(q); if (n == null) return '';
    var u = QTY_UNITS[unit] || QTY_UNITS.kg;
    return n.toLocaleString('en-US', { maximumFractionDigits: unit === 'seeds' ? 0 : 3 }) + ' ' + u[lang];
  }
  function abs(u) { try { return new URL(u, location.href).href; } catch (e) { return u; } }
  function thumb(id, w) { return 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(id) + '&sz=w' + (w || 1600); }
  function loadCo() { try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function saveCo(all) { try { localStorage.setItem(STORE_KEY, JSON.stringify(all)); } catch (e) {} }

  /** เอกสาร A4 (HTML ทั้งหน้า) จากข้อมูลในฟอร์ม */
  function docHtml(v) {
    var L = T[v.lang], color = U.coColor(v.co), logo = U.coLogoSrc(v.co);
    var pur = num(v.purity);
    var parts = [num(v.germ), num(v.abnormal), num(v.fresh), num(v.hard), num(v.dead)];
    var anyPart = parts.some(function (x) { return x != null; });
    var total = parts.reduce(function (a, x) { return a + (x || 0); }, 0);
    var kv = function (k, val) { return val ? '<tr><th>' + k + '</th><td>' + val + '</td></tr>' : ''; };
    var row = function (k, val, cls) { return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + k + '</td><td class="r">' + pctTxt(val) + '</td></tr>'; };
    var pics = v.pics.slice(0, 3);
    var sig = function (lbl, name, pos) {
      return '<div class="sig"><div class="sig-sp"></div><div class="sig-line"></div>' +
        '<div class="sig-name">' + (name ? '(' + esc(name) + ')' : '(' + '&nbsp;'.repeat(40) + ')') + '</div>' +
        '<div class="sig-pos">' + esc(pos || '') + '</div>' +
        '<div class="sig-lbl">' + lbl + ' · ' + L.date + ' ' + esc(fmtDate(v.issueDate, v.lang)) + '</div></div>';
    };
    var css =
      '@page{size:A4;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;background:#e9edf2}' +
      'body{font-family:"Sarabun","Noto Sans Thai",sans-serif;color:#1d2433;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
      '.page{width:210mm;height:297mm;margin:0 auto;background:#fff;padding:13mm 15mm 11mm;display:flex;flex-direction:column;position:relative;overflow:hidden}' +
      '.page:before{content:"";position:absolute;left:0;top:0;right:0;height:4mm;background:' + color + '}' +
      '.hd{display:flex;align-items:center;gap:5mm;padding-bottom:4mm;border-bottom:.4mm solid ' + color + '}' +
      '.hd img{width:20mm;height:20mm;object-fit:contain}.hd .co{flex:1;min-width:0}' +
      '.co-n{font-size:16pt;font-weight:700;line-height:1.15;color:' + color + '}.co-a{font-size:8.6pt;color:#4a5568;margin-top:1mm;white-space:pre-line;line-height:1.35}' +
      '.meta{border:.3mm solid #cfd6e0;border-radius:2mm;padding:2mm 3.5mm;font-size:8.6pt;min-width:52mm}.meta div{display:flex;justify-content:space-between;gap:3mm;padding:.6mm 0}.meta span{color:#5a6577}.meta b{font-weight:600}' +
      '.ti{text-align:center;margin:5mm 0 4mm}.ti h1{margin:0;font-size:' + (v.lang === 'th' ? '17pt' : '15.5pt') + ';letter-spacing:' + (v.lang === 'th' ? '0' : '.08em') + ';font-weight:700}.ti p{margin:1mm 0 0;font-size:9.5pt;color:#5a6577;letter-spacing:.04em}' +
      'h2{font-size:10.5pt;margin:0 0 2mm;padding-left:2.5mm;border-left:1.2mm solid ' + color + ';line-height:1.2}' +
      '.cols{display:grid;grid-template-columns:1fr 1fr;gap:6mm}' +
      'table{width:100%;border-collapse:collapse;font-size:9.6pt}.info th{text-align:left;font-weight:500;color:#5a6577;width:40%;padding:1.3mm 0;border-bottom:.2mm solid #e3e8ef;vertical-align:top}.info td{padding:1.3mm 0;border-bottom:.2mm solid #e3e8ef;font-weight:600}' +
      '.res th{background:#f2f5f9;text-align:left;font-weight:600;padding:1.5mm 2.5mm;font-size:8.8pt;color:#3c4656}.res th.r,.res td.r{text-align:right}.res td{padding:1.4mm 2.5mm;border-bottom:.2mm solid #e3e8ef}' +
      '.res tr.main td{font-weight:700;color:' + color + '}.res tr.tot td{font-weight:600;border-top:.3mm solid #9aa5b5;border-bottom:none}' +
      '.kpi{margin-top:3mm;display:grid;grid-template-columns:repeat(' + (pur != null ? 2 : 1) + ',1fr);gap:3mm}' +
      '.kpi>div{border-radius:2mm;padding:2.3mm 4mm;background:#f5f7fa;border:.3mm solid #dfe5ec;border-top:.9mm solid ' + color + '}' +
      '.kpi .big{font-size:20pt;font-weight:800;line-height:1.05;color:' + color + '}.kpi .lb{font-size:8.6pt;color:#4a5568}' +
      '.page>*{flex:none}.sec{margin-top:5mm}.ph{flex:1 1 0;min-height:0;display:flex;flex-direction:column;margin-top:5mm;overflow:hidden}' +
      '.ph-g{flex:1 1 0;min-height:0;display:grid;gap:3mm;grid-template-columns:' + (pics.length >= 3 ? 'minmax(0,2fr) minmax(0,1fr)' : pics.length === 2 ? 'minmax(0,1.6fr) minmax(0,1fr)' : 'minmax(0,1fr)') + ';grid-template-rows:' + (pics.length >= 3 ? 'minmax(0,1fr) minmax(0,1fr)' : 'minmax(0,1fr)') + '}' +
      '.ph-g figure{margin:0;min-height:0;min-width:0;display:flex;flex-direction:column;border:.2mm solid #dfe5ec;border-radius:1.5mm;overflow:hidden;background:#f7f9fb}' +
      '.ph-g figure.m{' + (pics.length >= 3 ? 'grid-row:1 / span 2' : '') + '}' +
      '.ph-g .im{flex:1 1 0;min-height:0;position:relative;background:#0f1a2e}.ph-g img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block}' +
      '.ph-g figcaption{font-size:7.8pt;color:#5a6577;padding:1mm 2mm;background:#fff;flex:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.rm{margin-top:4mm;font-size:9.2pt;line-height:1.45;white-space:pre-line}.rm b{font-weight:600}' +
      '.sigs{display:grid;grid-template-columns:1fr 1fr;gap:16mm;margin-top:5mm;text-align:center;font-size:9.2pt}.sig-sp{height:11mm}.sig-line{border-top:.25mm dotted #59647a;margin:0 6mm}' +
      '.sig-name{margin-top:1.5mm;font-weight:600}.sig-pos{color:#4a5568;min-height:4mm}.sig-lbl{color:#5a6577;font-size:8.2pt;margin-top:.5mm}' +
      '.ft{margin-top:4mm;padding-top:2mm;border-top:.2mm solid #dfe5ec;font-size:7.2pt;color:#6b7686;display:flex;justify-content:space-between;gap:6mm;line-height:1.4}' +
      '@media screen{body{padding:0}}@media print{html,body{background:#fff}.page{margin:0}}';
    var info = '<table class="info">' +
      kv(L.crop, esc(v.crop)) + kv(L.variety, esc(v.variety)) + kv(L.lot, '<span style="font-family:monospace;font-size:10.5pt">' + esc(v.lot) + '</span>') + kv(L.qty, esc(qtyTxt(v.qty, v.qtyUnit, v.lang))) +
      kv(L.testDate, esc(fmtDate(v.testDate, v.lang))) + kv(L.days, v.days ? esc(v.days) + ' ' + L.daysU : '') +
      kv(L.method, esc(v.method)) + kv(L.seeds, esc(v.seeds)) + kv(L.temp, esc(tempTxt(v.temp))) + '</table>';
    var res = '<table class="res"><tr><th>' + L.param + '</th><th class="r">' + L.result + '</th></tr>' +
      row(L.normal, v.germ, 'main') + row(L.abnormal, v.abnormal) + row(L.fresh, v.fresh) + row(L.hard, v.hard) + row(L.dead, v.dead) +
      (anyPart ? '<tr class="tot"><td>' + L.total + '</td><td class="r">' + (Math.round(total * 10) / 10) + '%</td></tr>' : '') + '</table>' +
      '<div class="kpi">' + (pur != null ? '<div><div class="lb">' + L.purity + '</div><div class="big">' + pctTxt(v.purity) + '</div></div>' : '') +
      '<div><div class="lb">' + L.germ + '</div><div class="big">' + pctTxt(v.germ) + '</div></div></div>';
    var photos = pics.length ? '<div class="ph"><h2>' + L.photos + '</h2><div class="ph-g">' + pics.map(function (id, i) {
      return '<figure class="' + (i ? '' : 'm') + '"><div class="im"><img src="' + esc(thumb(id, i ? 900 : 1600)) + '" alt=""></div><figcaption>' + (i ? L.photoN + ' ' + i : L.photo1) + ' · Lot ' + esc(v.lot) + '</figcaption></figure>';
    }).join('') + '</div></div>' : '<div style="flex:1"></div>';
    return '<!DOCTYPE html><html lang="' + v.lang + '"><head><meta charset="utf-8"><title>' + esc(v.certNo) + '</title>' +
      '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' +
      '<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;500;600;700;800&display=swap" rel="stylesheet">' +
      '<style>' + css + '</style></head><body><div class="page">' +
      '<div class="hd">' + (logo ? '<img src="' + esc(abs(logo)) + '" alt="">' : '') +
      '<div class="co"><div class="co-n">' + esc(v.coName) + '</div>' + (v.coAddr ? '<div class="co-a">' + esc(v.coAddr) + '</div>' : '') + '</div>' +
      '<div class="meta"><div><span>' + L.certNo + '</span><b>' + esc(v.certNo) + '</b></div><div><span>' + L.issued + '</span><b>' + esc(fmtDate(v.issueDate, v.lang)) + '</b></div></div></div>' +
      '<div class="ti"><h1>' + L.title + '</h1><p>' + L.subtitle + '</p></div>' +
      '<div class="cols"><div><h2>' + L.sample + '</h2>' + info + '</div><div><h2>' + L.results + '</h2>' + res + '</div></div>' +
      photos +
      (v.remarks ? '<div class="rm"><b>' + L.remarks + ':</b> ' + esc(v.remarks) + '</div>' : '') +
      '<div class="sigs">' + sig(L.testedBy, v.sig1n, v.sig1p) + sig(L.approvedBy, v.sig2n, v.sig2p) + '</div>' +
      '<div class="ft"><div>' + L.foot + '</div><div style="white-space:nowrap">' + esc(v.certNo) + '</div></div>' +
      '</div></body></html>';
  }

  /** เปิดหน้าต่างออกใบรับรอง — x = แถวผลความงอก, o = { species, th } */
  function open(x, o) {
    o = o || {};
    var cos = S.companies().filter(function (c) { return CERT_COS.indexOf(c.code) >= 0 && c.status === 'ACTIVE'; });
    if (!cos.length) return App.ui.toast('ไม่พบบริษัทที่ออกใบรับรองได้', 'warn');
    var saved = loadCo();
    var co0 = (S.company && CERT_COS.indexOf(S.company) >= 0) ? S.company : (localStorage.getItem('gcLastCo') || cos[0].code);
    if (!cos.some(function (c) { return c.code === co0; })) co0 = cos[0].code;
    var sp = o.species || '', crop = String(x.crop || '');
    var variety = crop.replace(/^f1\s+/i, '').replace(new RegExp('^' + sp.replace(/[^\w ]/g, '') + '\\s*', 'i'), '').trim() || crop;
    var today = U.ymd();
    var v = {
      lang: localStorage.getItem('gcLastLang') === 'en' ? 'en' : 'th', co: co0,
      lot: x.lot || '', variety: variety, testDate: x.date || '', days: x.days == null ? '' : String(x.days),
      germ: x.germ == null ? '' : String(Math.round(x.germ * 10) / 10), abnormal: x.abnormal == null ? '' : String(x.abnormal),
      fresh: x.fresh == null ? '' : String(x.fresh), hard: x.hard == null ? '' : String(x.hard), dead: x.dead == null ? '' : String(x.dead),
      purity: '', seeds: '', temp: '', qty: '', qtyUnit: 'kg', issueDate: today,
      certNo: '', pics: (x.pics || []).slice(0, 1), allPics: x.pics || [],
      byLang: { th: { crop: o.th || sp, method: T.th.method0, remarks: x.note || '' }, en: { crop: sp, method: T.en.method0, remarks: x.note || '' } }
    };
    function coInfo(code, lang) {
      var c = cos.filter(function (k) { return k.code === code; })[0] || {}, s = (saved[code] || {})[lang] || {};
      var p = (CO_INFO[code] || {})[lang] || {};
      return { name: p.name || (lang === 'th' ? (c.thaiName || c.name) : c.name) || code, addr: p.addr || '', p1: s.p1 || '', p2: s.p2 || '' };
    }
    function coSig(code) { var s = (saved[code] || {}).sig || {}; return { n1: s.n1 || '', n2: s.n2 || '' }; }
    function autoCertNo() { return v.co + '-GT-' + today.replace(/-/g, '').slice(2, 6) + '-' + String(v.lot || 'X').replace(/[^A-Za-z0-9]/g, '').slice(0, 12); }
    v.certNo = autoCertNo();
    function applyCo() {
      var a = coInfo(v.co, v.lang), s = coSig(v.co);
      v.coName = a.name; v.coAddr = a.addr; v.sig1p = a.p1; v.sig2p = a.p2; v.sig1n = s.n1; v.sig2n = s.n2;
    }
    applyCo();
    function fields() { var b = v.byLang[v.lang]; return Object.assign({}, v, { crop: b.crop, method: b.method, remarks: b.remarks }); }

    var inp = function (id, label, val, attrs, cls) {
      return '<div class="field' + (cls ? ' ' + cls : '') + '"><label for="' + id + '">' + label + '</label><input class="input" id="' + id + '" value="' + esc(val) + '"' + (attrs || '') + '></div>';
    };
    var picsHtml = function () {
      if (!v.allPics.length) return '<div class="muted small">ไม่มีรูปภาพในผลทดสอบนี้</div>';
      return '<div class="gc-pics">' + v.allPics.map(function (id, i) {
        var on = v.pics.indexOf(id) >= 0;
        return '<label class="gc-pic' + (on ? ' on' : '') + '"><input type="checkbox" value="' + esc(id) + '"' + (on ? ' checked' : '') + '><img src="' + thumb(id, 240) + '" alt="รูปที่ ' + (i + 1) + '"><span>' + (i + 1) + '</span></label>';
      }).join('') + '</div><div class="hint">เลือกได้สูงสุด 3 รูป · รูปแรกที่เลือกแสดงใหญ่สุด · ขนาดรูปปรับให้พอดี 1 หน้า A4</div>';
    };
    function formHtml() {
      var f = fields();
      return '<div class="gc-sec">ภาษาและบริษัทผู้ออกใบรับรอง</div>' +
        '<div class="gc-lang" id="gcLang"><button type="button" data-l="th" class="' + (v.lang === 'th' ? 'on' : '') + '">ไทย</button><button type="button" data-l="en" class="' + (v.lang === 'en' ? 'on' : '') + '">English</button></div>' +
        '<div class="co-pick" id="gcCo">' + cos.map(function (c) {
          return '<button type="button" data-co="' + c.code + '" class="' + (v.co === c.code ? 'on' : '') + '" style="--co:' + U.coColor(c.code) + '">' + U.coLogo(c.code, 22) + '<span>' + c.code + '</span></button>';
        }).join('') + '</div>' +
        '<div class="form-grid">' +
        inp('gcCoName', 'ชื่อบริษัท (' + (v.lang === 'th' ? 'ไทย' : 'อังกฤษ') + ') — เติมตามบริษัทที่เลือก', f.coName, ' maxlength="150"', 'full') +
        '<div class="field full"><label for="gcCoAddr">ที่อยู่ / โทร / เลขผู้เสียภาษี — เติมตามบริษัทที่เลือก</label><textarea class="input" id="gcCoAddr" rows="3" maxlength="300">' + esc(f.coAddr) + '</textarea></div>' +
        inp('gcCertNo', 'เลขที่ใบรับรอง', f.certNo, ' maxlength="40"') + inp('gcIssue', 'วันที่ออก', f.issueDate, ' type="date"') +
        '</div>' +
        '<div class="gc-sec">ข้อมูลตัวอย่าง</div><div class="form-grid">' +
        inp('gcCrop', 'ชนิดพืช', f.crop, ' maxlength="80"') + inp('gcVariety', 'พันธุ์', f.variety, ' maxlength="120"') +
        inp('gcLot', 'Lot No.', f.lot, ' maxlength="40"') + inp('gcTest', 'วันที่ทดสอบ', f.testDate, ' type="date"') +
        '<div class="field full"><label for="gcQty">ปริมาณที่รับรอง (น้ำหนัก หรือ จำนวนเมล็ด)</label><div class="gc-qty"><input class="input" id="gcQty" value="' + esc(f.qty) + '" inputmode="decimal" maxlength="14" placeholder="เช่น 1250 · เว้นว่าง = ไม่แสดง"><div class="gc-seg" id="gcQtyU">' + Object.keys(QTY_UNITS).map(function (k) { return '<button type="button" data-u="' + k + '" class="' + (v.qtyUnit === k ? 'on' : '') + '">' + QTY_UNITS[k].th + '</button>'; }).join('') + '</div></div></div>' +
        inp('gcDays', 'ระยะเวลาทดสอบ (วัน)', f.days, ' inputmode="numeric" maxlength="4"') + inp('gcMethod', 'วิธีการทดสอบ', f.method, ' maxlength="80"') +
        inp('gcSeeds', 'จำนวนเมล็ดที่ทดสอบ', f.seeds, ' maxlength="40" placeholder="เช่น 400 (4 × 100) · เว้นว่าง = ไม่แสดง"') +
        '<div class="field"><label for="gcTemp">อุณหภูมิ (°C)</label><div class="gc-unit"><input class="input" id="gcTemp" value="' + esc(f.temp) + '" inputmode="decimal" maxlength="12" placeholder="เช่น 25 หรือ 20-30"><span>°C</span></div></div>' +
        '</div>' +
        '<div class="gc-sec">ผลการทดสอบ (%)</div><div class="form-grid c3">' +
        inp('gcPurity', 'Physical Purity', f.purity, ' inputmode="decimal" maxlength="6" placeholder="เว้นว่าง = ไม่แสดง"') + inp('gcGerm', 'ความงอก', f.germ, ' inputmode="decimal" maxlength="6"') + inp('gcAbn', 'ต้นกล้าผิดปกติ', f.abnormal, ' inputmode="decimal" maxlength="6"') +
        inp('gcFresh', 'เมล็ดสดไม่งอก', f.fresh, ' inputmode="decimal" maxlength="6"') + inp('gcHard', 'เมล็ดแข็ง', f.hard, ' inputmode="decimal" maxlength="6"') +
        inp('gcDead', 'เมล็ดตาย', f.dead, ' inputmode="decimal" maxlength="6"') +
        '</div>' +
        '<div class="gc-sec">รูปภาพประกอบ</div>' + picsHtml() +
        '<div class="gc-sec">หมายเหตุและผู้ลงนาม</div><div class="form-grid">' +
        '<div class="field full"><label for="gcRemarks">หมายเหตุ (' + (v.lang === 'th' ? 'ไทย' : 'อังกฤษ') + ')</label><textarea class="input" id="gcRemarks" rows="2" maxlength="400" placeholder="ถ้ามี">' + esc(f.remarks) + '</textarea></div>' +
        inp('gcS1n', 'ผู้ทดสอบ — ชื่อ', f.sig1n, ' maxlength="80"') + inp('gcS1p', 'ผู้ทดสอบ — ตำแหน่ง', f.sig1p, ' maxlength="80"') +
        inp('gcS2n', 'ผู้อนุมัติ — ชื่อ', f.sig2n, ' maxlength="80"') + inp('gcS2p', 'ผู้อนุมัติ — ตำแหน่ง', f.sig2p, ' maxlength="80"') +
        '</div><div class="hint" style="margin-top:8px">' + I('info') + ' แก้ไขเฉพาะในใบรับรอง — ไม่เปลี่ยนข้อมูลผลทดสอบต้นทาง · ชื่อและตำแหน่งผู้ลงนามจะจำไว้สำหรับครั้งถัดไป</div>';
    }

    var MAP = { gcCoName: 'coName', gcCoAddr: 'coAddr', gcCertNo: 'certNo', gcIssue: 'issueDate', gcVariety: 'variety', gcLot: 'lot', gcTest: 'testDate', gcDays: 'days',
      gcSeeds: 'seeds', gcTemp: 'temp', gcGerm: 'germ', gcAbn: 'abnormal', gcFresh: 'fresh', gcHard: 'hard', gcDead: 'dead', gcPurity: 'purity', gcQty: 'qty',
      gcS1n: 'sig1n', gcS1p: 'sig1p', gcS2n: 'sig2n', gcS2p: 'sig2p' };
    var LANGF = { gcCrop: 'crop', gcMethod: 'method', gcRemarks: 'remarks' };
    var m, frame, ro, timer = 0, certEdited = false;

    function remember() {
      var all = loadCo(), c = all[v.co] = all[v.co] || {};
      c[v.lang] = { p1: v.sig1p, p2: v.sig2p };   // ชื่อ/ที่อยู่บริษัทมาจาก CO_INFO เสมอ — จำเฉพาะตำแหน่งผู้ลงนาม
      c.sig = { n1: v.sig1n, n2: v.sig2n };
      saveCo(all); saved = all;
      try { localStorage.setItem('gcLastCo', v.co); localStorage.setItem('gcLastLang', v.lang); } catch (e) {}
    }
    function preview() {
      clearTimeout(timer);
      timer = setTimeout(function () { if (frame) frame.srcdoc = docHtml(fields()); }, 180);
    }
    function scale() {
      var box = U.$('.gc-prev', m.el); if (!box || !frame) return;
      var cs = getComputedStyle(box), pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      var s = (box.clientWidth - pad) / 794;
      if (window.innerWidth > 900) s = Math.min(s, (box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / 1123);   // เดสก์ท็อป: เห็นทั้งหน้า
      s = Math.min(1, Math.max(0.2, s));
      frame.style.transform = 'scale(' + s + ')';
      U.$('.gc-prev-in', m.el).style.height = Math.ceil(1123 * s) + 'px';
      U.$('.gc-prev-in', m.el).style.width = Math.ceil(794 * s) + 'px';
    }
    function bindForm() {
      var root = U.$('.gc-form', m.el);
      U.$$('#gcLang button', root).forEach(function (b) {
        b.onclick = function () {
          remember();
          v.lang = b.getAttribute('data-l');
          var a = coInfo(v.co, v.lang); v.coName = a.name; v.coAddr = a.addr; v.sig1p = a.p1; v.sig2p = a.p2;
          redrawForm();
        };
      });
      U.$$('#gcCo button', root).forEach(function (b) {
        b.onclick = function () {
          remember();
          v.co = b.getAttribute('data-co'); applyCo();
          if (!certEdited) v.certNo = autoCertNo();
          redrawForm();
        };
      });
      Object.keys(MAP).forEach(function (id) {
        var el = U.$('#' + id, root); if (!el) return;
        el.addEventListener('input', function () {
          v[MAP[id]] = el.value;
          if (id === 'gcCertNo') certEdited = true;
          if (id === 'gcLot' && !certEdited) { v.certNo = autoCertNo(); U.$('#gcCertNo', root).value = v.certNo; }
          preview();
        });
      });
      Object.keys(LANGF).forEach(function (id) {
        var el = U.$('#' + id, root); if (!el) return;
        el.addEventListener('input', function () { v.byLang[v.lang][LANGF[id]] = el.value; preview(); });
      });
      U.$$('#gcQtyU button', root).forEach(function (b) {
        b.onclick = function () { v.qtyUnit = b.getAttribute('data-u'); U.$$('#gcQtyU button', root).forEach(function (x) { x.classList.toggle('on', x === b); }); preview(); };
      });
      var te = U.$('#gcTemp', root);
      if (te) te.addEventListener('blur', function () { var c = tempTxt(te.value).replace(/ °C$/, ''); if (c !== te.value) { te.value = c; v.temp = c; preview(); } });
      U.$$('.gc-pic input', root).forEach(function (cb) {
        cb.onchange = function () {
          var id = cb.value;
          if (cb.checked) {
            if (v.pics.length >= 3) { cb.checked = false; return App.ui.toast('เลือกรูปได้สูงสุด 3 รูป', 'warn'); }
            v.pics.push(id);
          } else v.pics = v.pics.filter(function (x) { return x !== id; });
          cb.parentNode.classList.toggle('on', cb.checked);
          preview();
        };
      });
    }
    function redrawForm() {
      var root = U.$('.gc-form', m.el), top = root.scrollTop;
      root.innerHTML = formHtml(); root.scrollTop = top;
      bindForm(); preview();
    }
    function doPrint() {
      var bad = [['gcCoName', v.coName, 'กรุณาระบุชื่อบริษัท'], ['gcLot', v.lot, 'กรุณาระบุ Lot No.'], ['gcCertNo', v.certNo, 'กรุณาระบุเลขที่ใบรับรอง']].filter(function (k) { return !String(k[1] || '').trim(); })[0];
      if (bad) { var el = U.$('#' + bad[0], m.el); if (el) { el.focus(); el.classList.add('invalid'); } return App.ui.toast(bad[2], 'warn'); }
      remember();
      var w = frame.contentWindow, d = frame.contentDocument;
      var btn = U.$('#gcPrint', m.el); App.ui.btnBusy(btn, true, 'กำลังเตรียม…');
      var imgs = d ? Array.prototype.slice.call(d.images) : [];
      var wait = imgs.map(function (im) { return im.complete ? null : new Promise(function (r) { im.onload = im.onerror = r; }); }).filter(Boolean);
      var fonts = d && d.fonts && d.fonts.ready ? d.fonts.ready : Promise.resolve();
      Promise.race([Promise.all(wait.concat([fonts])), new Promise(function (r) { setTimeout(r, 6000); })]).then(function () {
        App.ui.btnBusy(btn, false);
        try { w.focus(); w.print(); } catch (e) { App.ui.toast('พิมพ์ไม่สำเร็จ: ' + e.message, 'err'); }
      });
    }

    App.ui.modal({
      title: 'ออกใบรับรองผลความงอก', subtitle: 'Lot <span class="mono">' + esc(x.lot || '–') + '</span> · ' + esc(x.crop || ''),
      cls: 'gc-modal', sticky: true,
      body: '<div class="gc-wrap"><div class="gc-form"></div><div class="gc-prev"><div class="gc-prev-in"><iframe class="gc-frame" title="ตัวอย่างใบรับรอง A4"></iframe></div></div></div>',
      foot: '<span class="muted small gc-foot-note">' + I('file') + ' A4 · 1 หน้า · เลือก "บันทึกเป็น PDF" ในหน้าต่างพิมพ์ได้</span><button class="btn" data-close>ปิด</button><button class="btn primary" id="gcPrint">' + I('download') + ' พิมพ์ / บันทึก PDF</button>',
      onOpen: function (mm) {
        m = mm; frame = U.$('.gc-frame', m.el);
        U.$('.gc-form', m.el).innerHTML = formHtml();
        bindForm();
        frame.srcdoc = docHtml(fields());
        U.$('#gcPrint', m.el).onclick = doPrint;
        scale(); requestAnimationFrame(scale);
        if (window.ResizeObserver) { ro = new ResizeObserver(scale); ro.observe(U.$('.gc-prev', m.el)); } else window.addEventListener('resize', scale);
      },
      onClose: function () { clearTimeout(timer); if (ro) ro.disconnect(); window.removeEventListener('resize', scale); remember(); }
    });
  }

  App.germCert = { open: open, _docHtml: docHtml };
})(window.App);
