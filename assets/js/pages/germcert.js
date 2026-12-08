/* ใบรับรองคุณภาพเมล็ดพันธุ์ (Seed Analysis Certificate) — ภาษาไทย / อังกฤษ
   - เปิดจากหน้ารายละเอียดผลความงอก → เลือกบริษัท · ภาษา · แก้ไขข้อมูลได้ทุกช่อง (ไม่แก้ข้อมูลต้นทางใน Germ App)
   - ตัวอย่าง A4 แบบสด · บันทึก PDF (ไฟล์ A4 เต็มหน้า) · พิมพ์ได้ 1 หน้าพอดี
   - มือถือ / iPad: ปุ่มพิมพ์จะเปิดไฟล์ PDF ก่อน → พิมพ์เต็มขอบกระดาษ ไม่มีลิงก์/หัวกระดาษของเบราว์เซอร์
   - เลขที่ใบรับรอง: บริษัท-SA-ปีเดือนวันที่ทดสอบ-ลำดับการทดสอบในวันนั้น (เช่น BSI-SA-261126-03) */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon, S = App.store;
  var CERT_COS = ['BSI', 'KSI', 'SPK', 'OBI'];          // บริษัทที่ออกใบรับรองได้ (มีนิติบุคคล + โลโก้)
  var STORE_KEY = 'gcCompany';
  var VENDOR = ['assets/vendor/html2canvas.min.js', 'assets/vendor/jspdf.umd.min.js'];   // ไลบรารีสร้าง PDF (เก็บในเว็บเอง ไม่พึ่ง CDN)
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
  /** ชื่อวิทยาศาสตร์ตั้งต้นตามชนิดพืช (แก้ไขได้ในฟอร์ม) */
  var SCI = {
    'Sweet Corn': 'Zea mays L.', 'Waxy Corn': 'Zea mays L.', 'Baby Corn': 'Zea mays L.',
    'Hot Pepper': 'Capsicum annuum L.', 'Jalapeño': 'Capsicum annuum L.', 'Yard Long Bean': 'Vigna unguiculata subsp. sesquipedalis (L.) Verdc.',
    'Chinese Kale': 'Brassica oleracea var. alboglabra (L.H.Bailey) Musil', 'Watermelon': 'Citrullus lanatus (Thunb.) Matsum. & Nakai',
    'Melon': 'Cucumis melo L.', 'Cucumber': 'Cucumis sativus L.', 'Marigold': 'Tagetes erecta L.', 'Shallot': 'Allium cepa var. aggregatum G.Don',
    'Okra': 'Abelmoschus esculentus (L.) Moench', 'Tomato': 'Solanum lycopersicum L.', 'Pumpkin': 'Cucurbita moschata Duchesne',
    'Radish': 'Raphanus sativus L.', 'Cauliflower': 'Brassica oleracea var. botrytis L.', 'Celery': 'Apium graveolens L.',
    'Coriander': 'Coriandrum sativum L.', 'Kangkong': 'Ipomoea aquatica Forssk.', 'Lettuce': 'Lactuca sativa L.',
    'Celosia': 'Celosia argentea L.', 'Eggplant': 'Solanum melongena L.', 'Bitter Gourd': 'Momordica charantia L.'
  };
  var TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  var EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  var T = {
    en: {
      title: 'SEED ANALYSIS CERTIFICATE', subtitle: 'Certificate of Seed Quality',
      certNo: 'Certificate No.', issued: 'Date of Issue', sample: 'Sample Particulars', results: 'Analysis Results',
      sci: 'Scientific Name', crop: 'Crop / Kind', variety: 'Variety', lot: 'Lot No.', qty: 'Certified Quantity', seeds: 'Seeds Tested',
      testDate: 'Date of Testing', days: 'Test Duration', method: 'Germination Method', temp: 'Temperature', daysU: 'days',
      phys: 'Physical Purity', gen: 'Genetic Purity', germ: 'Germination', germBreak: 'Germination Analysis (%)',
      normal: 'Normal Seedlings', abnormal: 'Abnormal Seedlings', fresh: 'Fresh Ungerminated', hard: 'Hard Seeds', dead: 'Dead Seeds', total: 'Total',
      photos: 'Test Photographs', remarks: 'Remarks', testedBy: 'Tested by', approvedBy: 'Approved by', date: 'Date',
      foot: 'The results in this certificate relate only to the sample tested. This certificate shall not be reproduced except in full without written approval of the issuing company.',
      page: 'Page 1 of 1', method0: 'Between Paper (BP)'
    },
    th: {
      title: 'ใบรับรองคุณภาพเมล็ดพันธุ์', subtitle: 'Seed Analysis Certificate',
      certNo: 'เลขที่ใบรับรอง', issued: 'วันที่ออก', sample: 'ข้อมูลตัวอย่าง', results: 'ผลการวิเคราะห์',
      sci: 'ชื่อวิทยาศาสตร์', crop: 'ชนิดพืช', variety: 'พันธุ์', lot: 'Lot No.', qty: 'ปริมาณเมล็ดพันธุ์ที่รับรอง', seeds: 'จำนวนเมล็ดที่ทดสอบ',
      testDate: 'วันที่ทดสอบ', days: 'ระยะเวลาทดสอบ', method: 'วิธีทดสอบความงอก', temp: 'อุณหภูมิ', daysU: 'วัน',
      phys: 'ความบริสุทธิ์ทางกายภาพ', gen: 'ความบริสุทธิ์ทางพันธุกรรม', germ: 'ความงอก', germBreak: 'รายละเอียดการทดสอบความงอก (%)',
      normal: 'ต้นกล้าปกติ', abnormal: 'ต้นกล้าผิดปกติ', fresh: 'เมล็ดสดไม่งอก', hard: 'เมล็ดแข็ง', dead: 'เมล็ดตาย', total: 'รวม',
      photos: 'ภาพประกอบผลการทดสอบ', remarks: 'หมายเหตุ', testedBy: 'ผู้ทดสอบ', approvedBy: 'ผู้อนุมัติ', date: 'วันที่',
      foot: 'ผลการวิเคราะห์ในใบรับรองนี้ใช้เฉพาะกับตัวอย่างที่ทำการทดสอบเท่านั้น ห้ามคัดลอกหรือทำซ้ำบางส่วนโดยไม่ได้รับอนุญาตเป็นลายลักษณ์อักษรจากบริษัทผู้ออกใบรับรอง',
      page: 'หน้า 1 / 1', method0: 'เพาะบนกระดาษ (Between Paper)'
    }
  };

  function esc(s) { return U.esc(s == null ? '' : String(s)); }
  function fmtDate(iso, lang) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); if (!m) return iso || '–';
    var y = +m[1], mo = +m[2] - 1, d = +m[3];
    return lang === 'th' ? d + ' ' + TH_MONTHS[mo] + ' ' + (y + 543) : d + ' ' + EN_MONTHS[mo] + ' ' + y;
  }
  function num(v) { var n = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isNaN(n) ? null : n; }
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
  /** รูปจาก Google Drive ผ่าน lh3 (อนุญาต CORS → นำไปสร้าง PDF ได้) */
  function photo(id, w) { return 'https://lh3.googleusercontent.com/d/' + encodeURIComponent(id) + '=w' + (w || 1600); }
  /** ดาวน์โหลดรูปครั้งเดียวต่อรูป → blob URL ในเครื่อง ใช้ซ้ำทั้งตัวอย่าง / PDF / พิมพ์
      (ลดคำขอไป Google จนไม่โดนจำกัด 429 · blob เป็น same-origin → html2canvas ใส่รูปใน PDF ได้เสมอ) */
  var PHOTOS = {};
  function loadPhoto(id) {
    var c = PHOTOS[id];
    if (c && (c.url || c.p)) return c.p || Promise.resolve(c.url);
    c = PHOTOS[id] = { url: '', failed: false, p: null };
    var attempt = function (n) {
      return fetch(photo(id, 1600), { mode: 'cors', credentials: 'omit' }).then(function (r) {
        if (!r.ok) { var e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
        return r.blob();
      }).catch(function (e) {
        if (n >= 4) throw e;
        return new Promise(function (r) { setTimeout(r, 1200 * Math.pow(2, n)); }).then(function () { return attempt(n + 1); });
      });
    };
    c.p = attempt(0).then(function (b) { c.url = URL.createObjectURL(b); c.p = null; return c.url; },
      function (e) { c.failed = true; c.p = null; delete PHOTOS[id].p; throw e; });
    return c.p;
  }
  function thumb(id, w) { return 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(id) + '&sz=w' + (w || 240); }
  function loadCo() { try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function saveCo(all) { try { localStorage.setItem(STORE_KEY, JSON.stringify(all)); } catch (e) {} }
  /** html2canvas วาดตัวอักษรบน canvas ของหน้าหลัก → ต้องโหลดฟอนต์ Sarabun ในหน้าหลักด้วย
      (ไม่งั้น canvas ใช้ฟอนต์สำรองที่กว้างกว่า → คำชนกัน/ช่องว่างหาย) */
  var FONT_URL = 'https://fonts.googleapis.com/css2?family=Sarabun:ital,wght@0,400;0,600;0,700;0,800;1,600&display=swap';
  var fontsP = null;
  function topFonts() {
    if (fontsP) return fontsP;
    if (!document.getElementById('gcFonts')) {
      var l = document.createElement('link'); l.id = 'gcFonts'; l.rel = 'stylesheet'; l.href = FONT_URL; document.head.appendChild(l);
    }
    var sample = 'กขคงabcABC0123';
    var linkReady = new Promise(function (r) {
      var l = document.getElementById('gcFonts');
      if (l.sheet) return r();
      l.addEventListener('load', r, { once: true }); l.addEventListener('error', r, { once: true }); setTimeout(r, 6000);
    });
    fontsP = linkReady.then(function () {
      if (!document.fonts || !document.fonts.load) return;
      return Promise.race([
        Promise.all(['400', '600', '700', '800'].map(function (w) { return document.fonts.load(w + ' 16px Sarabun', sample); })
          .concat([document.fonts.load('italic 600 16px Sarabun', sample)])),
        new Promise(function (r) { setTimeout(r, 8000); })
      ]);
    }).catch(function () {});
    return fontsP;
  }
  function isTouchDevice() {
    var ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod|Android/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  }

  /** เอกสาร A4 (HTML ทั้งหน้า) จากข้อมูลในฟอร์ม */
  function docHtml(v) {
    var L = T[v.lang], color = U.coColor(v.co), logo = U.coLogoSrc(v.co), th = v.lang === 'th';
    var ink = '#14213d', mute = '#5b6576', line = '#d5dbe3', soft = '#f4f6f9';
    var parts = [num(v.germ), num(v.abnormal), num(v.fresh), num(v.hard), num(v.dead)];
    var anyPart = parts.slice(1).some(function (x) { return x != null; });
    var total = Math.round(parts.reduce(function (a, x) { return a + (x || 0); }, 0) * 10) / 10;
    var pics = v.pics.slice(0, 3);

    // ข้อมูลตัวอย่าง: คู่ (ป้าย, ค่า) แสดงเฉพาะที่กรอก · เรียง 2 คู่ต่อแถว
    var info = [
      [L.sci, v.sci ? '<i>' + esc(v.sci) + '</i>' : ''], [L.crop, esc(v.crop)],
      [L.variety, esc(v.variety)], [L.lot, v.lot ? '<b class="mono">' + esc(v.lot) + '</b>' : ''],
      [L.qty, esc(qtyTxt(v.qty, v.qtyUnit, v.lang))], [L.seeds, esc(v.seeds)],
      [L.testDate, v.testDate ? esc(fmtDate(v.testDate, v.lang)) : ''], [L.days, v.days ? esc(v.days) + ' ' + L.daysU : ''],
      [L.method, esc(v.method)], [L.temp, esc(tempTxt(v.temp))]
    ].filter(function (p) { return p[1]; });
    var infoRows = '';
    for (var i = 0; i < info.length; i += 2) {
      var a = info[i], b = info[i + 1];
      infoRows += '<tr><th>' + a[0] + '</th><td' + (b ? '' : ' colspan="3"') + '>' + a[1] + '</td>' + (b ? '<th>' + b[0] + '</th><td>' + b[1] + '</td>' : '') + '</tr>';
    }
    // ผลการวิเคราะห์หลัก
    var kpis = [[L.phys, v.purity], [L.gen, v.genPurity], [L.germ, v.germ]].filter(function (k) { return num(k[1]) != null; });
    var kpiHtml = kpis.length ? '<div class="kpi" style="grid-template-columns:repeat(' + kpis.length + ',1fr)">' + kpis.map(function (k) {
      return '<div><span>' + k[0] + '</span><b>' + pctTxt(k[1]) + '</b></div>';
    }).join('') + '</div>' : '';
    var gb = [[L.normal, v.germ], [L.abnormal, v.abnormal], [L.fresh, v.fresh], [L.hard, v.hard], [L.dead, v.dead]];
    var germTbl = '<table class="gt"><caption>' + L.germBreak + '</caption><tr>' + gb.map(function (g) { return '<th>' + g[0] + '</th>'; }).join('') +
      (anyPart ? '<th class="tot">' + L.total + '</th>' : '') + '</tr><tr>' + gb.map(function (g, k) { return '<td' + (k ? '' : ' class="main"') + '>' + pctTxt(g[1]) + '</td>'; }).join('') +
      (anyPart ? '<td class="tot">' + total + '%</td>' : '') + '</tr></table>';
    // ผู้ลงนาม (เลือกแสดงได้)
    var sig = function (lbl, name, pos) {
      return '<div class="sig"><div class="sig-sp"></div><div class="sig-line"></div>' +
        '<div class="sig-name">' + (name ? '(' + esc(name) + ')' : '(' + '&nbsp;'.repeat(44) + ')') + '</div>' +
        (pos ? '<div class="sig-pos">' + esc(pos) + '</div>' : '') +
        '<div class="sig-lbl">' + lbl + ' · ' + L.date + ' ' + esc(fmtDate(v.issueDate, v.lang)) + '</div></div>';
    };
    var sigs = [];
    if (v.sig1on) sigs.push(sig(L.testedBy, v.sig1n, v.sig1p));
    if (v.sig2on) sigs.push(sig(L.approvedBy, v.sig2n, v.sig2p));
    var photos = pics.length ? '<div class="ph"><h2>' + L.photos + '</h2><div class="ph-g n' + pics.length + '">' + pics.map(function (id, k) {
      var src = PHOTOS[id] && PHOTOS[id].url;   // รูปที่ดาวน์โหลดไว้แล้ว (blob ในเครื่อง) — ไม่โหลดซ้ำทุกครั้งที่แก้ไข
      return '<div class="cell' + (k ? '' : ' m') + '"><div class="fit">' +
        (src ? '<img src="' + esc(src) + '" alt="">' : '<div class="ph-wait">' + (PHOTOS[id] && PHOTOS[id].failed ? (th ? 'โหลดรูปไม่สำเร็จ' : 'Photo unavailable') : (th ? 'กำลังโหลดรูป…' : 'Loading photo…')) + '</div>') +
        '</div></div>';
    }).join('') + '</div></div>' : '<div class="grow"></div>';

    var css =
      '@page{size:A4;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff}' +
      'body{font-family:"Sarabun","Noto Sans Thai",sans-serif;color:' + ink + ';-webkit-print-color-adjust:exact;print-color-adjust:exact;-webkit-font-smoothing:antialiased}' +
      '.page{width:210mm;height:297mm;margin:0 auto;background:#fff;padding:12mm 15mm 9mm;display:flex;flex-direction:column;position:relative;overflow:hidden}' +
      '.page>*{flex:none}.grow{flex:1 1 0}' +
      '.band{position:absolute;left:0;right:0;top:0;height:3mm;background:' + color + '}.band:after{content:"";position:absolute;left:0;right:0;top:3mm;height:.8mm;background:' + ink + '}' +
      '.hd{display:flex;align-items:center;gap:4.5mm;padding:2mm 0 3.5mm}' +
      '.hd img{width:19mm;height:19mm;object-fit:contain;flex:none}.co{flex:1 1 auto;min-width:0}' +
      '.co-n{font-size:15pt;font-weight:800;line-height:1.15;color:' + ink + ';white-space:nowrap;letter-spacing:' + (th ? '0' : '.01em') + '}' +
      '.co-a{font-size:8.2pt;color:' + mute + ';margin-top:1mm;white-space:pre-line;line-height:1.38}' +
      '.meta{flex:none;border:.3mm solid ' + line + ';border-left:1.2mm solid ' + color + ';padding:2mm 3.5mm;font-size:8.4pt;min-width:50mm}' +
      '.meta div{display:flex;justify-content:space-between;gap:4mm;padding:.5mm 0}.meta span{color:' + mute + '}.meta b{font-weight:700;color:' + ink + '}' +
      '.ti{text-align:center;padding:3.2mm 0 2.8mm;border-top:.35mm solid ' + ink + ';border-bottom:.35mm solid ' + ink + ';margin-bottom:4.5mm}' +
      '.ti h1{margin:0;font-size:' + (th ? '17pt' : '16pt') + ';letter-spacing:' + (th ? '.02em' : '.16em') + ';font-weight:800;color:' + ink + '}' +
      '.ti p{margin:.6mm 0 0;font-size:8.8pt;color:' + mute + ';letter-spacing:.12em;text-transform:uppercase}' +
      'h2{font-size:9.6pt;margin:0 0 1.8mm;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:' + ink + ';display:flex;align-items:center;gap:2mm}' +
      'h2:before{content:"";width:2.4mm;height:2.4mm;background:' + color + ';display:inline-block}' +
      'table{width:100%;border-collapse:collapse}' +
      '.info{font-size:9pt;border:.3mm solid ' + line + '}.info th{background:' + soft + ';text-align:left;font-weight:600;color:' + mute + ';width:21%;padding:1.5mm 2.5mm;border:.2mm solid ' + line + ';vertical-align:top}' +
      '.info td{padding:1.5mm 2.5mm;border:.2mm solid ' + line + ';font-weight:600;width:29%}.info i{font-weight:600}.mono{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:9.4pt}' +
      '.sec{margin-top:4.5mm}' +
      '.kpi{display:grid;gap:0;border:.3mm solid ' + line + ';margin-bottom:2.5mm}.kpi div{padding:2.4mm 4mm;border-right:.3mm solid ' + line + ';border-top:1mm solid ' + color + '}.kpi div:last-child{border-right:0}' +
      '.kpi span{display:block;font-size:8.2pt;color:' + mute + ';font-weight:600;letter-spacing:.02em}.kpi b{display:block;font-size:19pt;font-weight:800;line-height:1.15;color:' + ink + '}' +
      '.gt{font-size:8.6pt;border:.3mm solid ' + line + ';table-layout:fixed}.gt caption{text-align:left;font-size:8.2pt;color:' + mute + ';font-weight:600;padding-bottom:1mm}' +
      '.gt th{background:' + soft + ';font-weight:600;color:' + mute + ';padding:1.4mm 1.5mm;border:.2mm solid ' + line + ';text-align:center;line-height:1.25}' +
      '.gt td{padding:1.6mm 1.5mm;border:.2mm solid ' + line + ';text-align:center;font-weight:700;font-size:10pt}.gt td.main{color:' + ink + ';background:#fbfcfd}.gt .tot{background:' + soft + '}' +
      '.ph{flex:1 1 0;min-height:0;display:flex;flex-direction:column;margin-top:4.5mm;overflow:hidden}' +
      '.ph-g{flex:1 1 0;min-height:0;display:grid;gap:3mm}' +
      '.ph-g.n1{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr)}' +
      '.ph-g.n2{grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-rows:minmax(0,1fr)}' +
      '.ph-g.n3{grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);grid-template-rows:minmax(0,1fr) minmax(0,1fr)}.ph-g.n3 .m{grid-row:1 / span 2}' +
      '.ph-wait{width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:' + soft + ';color:' + mute + ';font-size:9pt;border:.25mm dashed ' + line + ';border-radius:1mm}' +
      '.cell{position:relative;min-height:0;min-width:0}.fit{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}' +
      '.fit img{max-width:100%;max-height:100%;width:auto;height:auto;display:block;border:.25mm solid ' + line + ';border-radius:1mm}' +
      '.rm{margin-top:3.5mm;font-size:8.8pt;line-height:1.45;white-space:pre-line;border-left:.8mm solid ' + line + ';padding:.5mm 0 .5mm 3mm}.rm b{font-weight:700}' +
      '.sigs{display:flex;justify-content:' + (sigs.length > 1 ? 'space-between' : 'flex-end') + ';gap:14mm;margin-top:4.5mm;text-align:center;font-size:8.8pt}' +
      '.sig{width:72mm}.sig-sp{height:12mm}.sig-line{border-top:.25mm solid #6b7486;margin:0 4mm}' +
      '.sig-name{margin-top:1.4mm;font-weight:700}.sig-pos{color:' + mute + '}.sig-lbl{color:' + mute + ';font-size:8pt;margin-top:.4mm}' +
      '.ft{margin-top:4mm;padding-top:2mm;border-top:.25mm solid ' + line + ';font-size:6.9pt;color:#717b8b;display:flex;justify-content:space-between;gap:6mm;line-height:1.4}' +
      '.ft .r{white-space:nowrap;text-align:right}' +
      '@media print{.page{margin:0}}';
    // ชื่อบริษัทต้องอยู่บรรทัดเดียวเสมอ → ย่อขนาดตัวอักษรจนพอดีความกว้าง
    var fitJs = 'function fitName(){var n=document.querySelector(".co-n");if(!n)return;var s=15;n.style.fontSize=s+"pt";while(n.scrollWidth>n.clientWidth+1&&s>9){s-=.25;n.style.fontSize=s+"pt";}}' +
      'fitName();if(document.fonts&&document.fonts.ready)document.fonts.ready.then(fitName);window.addEventListener("load",fitName);';
    return '<!DOCTYPE html><html lang="' + v.lang + '"><head><meta charset="utf-8"><title>' + esc(v.certNo) + '</title>' +
      '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' +
      '<link href="https://fonts.googleapis.com/css2?family=Sarabun:ital,wght@0,400;0,600;0,700;0,800;1,600&display=swap" rel="stylesheet">' +
      '<style>' + css + '</style></head><body><div class="page"><div class="band"></div>' +
      '<div class="hd">' + (logo ? '<img src="' + esc(abs(logo)) + '" alt="">' : '') +
      '<div class="co"><div class="co-n">' + esc(v.coName) + '</div>' + (v.coAddr ? '<div class="co-a">' + esc(v.coAddr) + '</div>' : '') + '</div>' +
      '<div class="meta"><div><span>' + L.certNo + '</span><b>' + esc(v.certNo) + '</b></div><div><span>' + L.issued + '</span><b>' + esc(fmtDate(v.issueDate, v.lang)) + '</b></div></div></div>' +
      '<div class="ti"><h1>' + L.title + '</h1><p>' + L.subtitle + '</p></div>' +
      '<h2>' + L.sample + '</h2><table class="info">' + infoRows + '</table>' +
      '<div class="sec"><h2>' + L.results + '</h2>' + kpiHtml + germTbl + '</div>' +
      photos +
      (v.remarks ? '<div class="rm"><b>' + L.remarks + ':</b> ' + esc(v.remarks) + '</div>' : '') +
      (sigs.length ? '<div class="sigs">' + sigs.join('') + '</div>' : '') +
      '<div class="ft"><div>' + L.foot + '</div><div class="r">' + esc(v.certNo) + '<br>' + L.page + '</div></div>' +
      '</div><script>' + fitJs + '<\/script></body></html>';
  }

  /** เปิดหน้าต่างออกใบรับรอง — x = แถวผลความงอก, o = { species, th, seq } */
  function open(x, o) {
    o = o || {};
    var cos = S.companies().filter(function (c) { return CERT_COS.indexOf(c.code) >= 0 && c.status === 'ACTIVE'; });
    if (!cos.length) return App.ui.toast('ไม่พบบริษัทที่ออกใบรับรองได้', 'warn');
    var saved = loadCo();
    var co0 = (S.company && CERT_COS.indexOf(S.company) >= 0) ? S.company : (localStorage.getItem('gcLastCo') || cos[0].code);
    if (!cos.some(function (c) { return c.code === co0; })) co0 = cos[0].code;
    var sp = o.species || '', crop = String(x.crop || '');
    var variety = crop.replace(/^f1\s+/i, '').replace(new RegExp('^' + sp.replace(/[^\w ]/g, '') + '\\s*', 'i'), '').trim() || crop;
    var today = U.ymd(), seq = Math.max(1, +o.seq || 1);
    var v = {
      lang: localStorage.getItem('gcLastLang') === 'en' ? 'en' : 'th', co: co0, sci: SCI[sp] || '',
      lot: x.lot || '', variety: variety, testDate: x.date || '', days: x.days == null ? '' : String(x.days),
      germ: x.germ == null ? '' : String(Math.round(x.germ * 10) / 10), abnormal: x.abnormal == null ? '' : String(x.abnormal),
      fresh: x.fresh == null ? '' : String(x.fresh), hard: x.hard == null ? '' : String(x.hard), dead: x.dead == null ? '' : String(x.dead),
      purity: '', genPurity: '', seeds: '', temp: '', qty: '', qtyUnit: 'kg', issueDate: today,
      certNo: '', pics: (x.pics || []).slice(0, 1), allPics: x.pics || [],
      byLang: { th: { crop: o.th || sp, method: T.th.method0, remarks: x.note || '' }, en: { crop: sp, method: T.en.method0, remarks: x.note || '' } }
    };
    function coInfo(code, lang) {
      var c = cos.filter(function (k) { return k.code === code; })[0] || {}, s = (saved[code] || {})[lang] || {};
      var p = (CO_INFO[code] || {})[lang] || {};
      return { name: p.name || (lang === 'th' ? (c.thaiName || c.name) : c.name) || code, addr: p.addr || '', p1: s.p1 || '', p2: s.p2 || '' };
    }
    function coSig(code) { var s = (saved[code] || {}).sig || {}; return { n1: s.n1 || '', n2: s.n2 || '', on1: s.on1 !== false, on2: s.on2 !== false }; }
    /** บริษัท-SA-ปีเดือนวัน(วันที่ทดสอบ)-ลำดับการทดสอบในวันนั้น */
    function autoCertNo() { return v.co + '-SA-' + String(v.testDate || today).replace(/-/g, '').slice(2, 8) + '-' + ('0' + seq).slice(-2); }
    v.certNo = autoCertNo();
    function applyCo() {
      var a = coInfo(v.co, v.lang), s = coSig(v.co);
      v.coName = a.name; v.coAddr = a.addr; v.sig1p = a.p1; v.sig2p = a.p2; v.sig1n = s.n1; v.sig2n = s.n2; v.sig1on = s.on1; v.sig2on = s.on2;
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
    var chk = function (id, label, on) {
      return '<label class="gc-chk"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '><span>' + label + '</span></label>';
    };
    function formHtml() {
      var f = fields(), lg = v.lang === 'th' ? 'ไทย' : 'อังกฤษ';
      return '<div class="gc-sec">ภาษาและบริษัทผู้ออกใบรับรอง</div>' +
        '<div class="gc-lang" id="gcLang"><button type="button" data-l="th" class="' + (v.lang === 'th' ? 'on' : '') + '">ไทย</button><button type="button" data-l="en" class="' + (v.lang === 'en' ? 'on' : '') + '">English</button></div>' +
        '<div class="co-pick" id="gcCo">' + cos.map(function (c) {
          return '<button type="button" data-co="' + c.code + '" class="' + (v.co === c.code ? 'on' : '') + '" style="--co:' + U.coColor(c.code) + '">' + U.coLogo(c.code, 22) + '<span>' + c.code + '</span></button>';
        }).join('') + '</div>' +
        '<div class="form-grid">' +
        inp('gcCoName', 'ชื่อบริษัท (' + lg + ') — เติมตามบริษัทที่เลือก', f.coName, ' maxlength="150"', 'full') +
        '<div class="field full"><label for="gcCoAddr">ที่อยู่ / โทร / เลขผู้เสียภาษี — เติมตามบริษัทที่เลือก</label><textarea class="input" id="gcCoAddr" rows="3" maxlength="300">' + esc(f.coAddr) + '</textarea></div>' +
        inp('gcCertNo', 'เลขที่ใบรับรอง (รันตามวันที่ทดสอบ + ลำดับ)', f.certNo, ' maxlength="40"') + inp('gcIssue', 'วันที่ออก', f.issueDate, ' type="date"') +
        '</div>' +
        '<div class="gc-sec">ข้อมูลตัวอย่าง</div><div class="form-grid">' +
        inp('gcSci', 'ชื่อวิทยาศาสตร์', f.sci, ' maxlength="120" placeholder="เช่น Cucumis sativus L."', 'full') +
        inp('gcCrop', 'ชนิดพืช (' + lg + ')', f.crop, ' maxlength="80"') + inp('gcVariety', 'พันธุ์', f.variety, ' maxlength="120"') +
        inp('gcLot', 'Lot No.', f.lot, ' maxlength="40"') + inp('gcTest', 'วันที่ทดสอบ', f.testDate, ' type="date"') +
        '<div class="field full"><label for="gcQty">ปริมาณที่รับรอง (น้ำหนัก หรือ จำนวนเมล็ด)</label><div class="gc-qty"><input class="input" id="gcQty" value="' + esc(f.qty) + '" inputmode="decimal" maxlength="14" placeholder="เช่น 1250 · เว้นว่าง = ไม่แสดง"><div class="gc-seg" id="gcQtyU">' +
        Object.keys(QTY_UNITS).map(function (k) { return '<button type="button" data-u="' + k + '" class="' + (v.qtyUnit === k ? 'on' : '') + '">' + QTY_UNITS[k].th + '</button>'; }).join('') + '</div></div></div>' +
        inp('gcDays', 'ระยะเวลาทดสอบ (วัน)', f.days, ' inputmode="numeric" maxlength="4"') + inp('gcMethod', 'วิธีทดสอบความงอก (' + lg + ')', f.method, ' maxlength="80"') +
        inp('gcSeeds', 'จำนวนเมล็ดที่ทดสอบ', f.seeds, ' maxlength="40" placeholder="เช่น 400 (4 × 100)"') +
        '<div class="field"><label for="gcTemp">อุณหภูมิ (°C)</label><div class="gc-unit"><input class="input" id="gcTemp" value="' + esc(f.temp) + '" inputmode="decimal" maxlength="12" placeholder="เช่น 25 หรือ 20-30"><span>°C</span></div></div>' +
        '</div>' +
        '<div class="gc-sec">ผลการวิเคราะห์ (%) · ช่องที่เว้นว่างจะไม่แสดง</div><div class="form-grid c3">' +
        inp('gcPurity', 'Physical Purity', f.purity, ' inputmode="decimal" maxlength="6"') + inp('gcGenPur', 'Genetic Purity', f.genPurity, ' inputmode="decimal" maxlength="6"') +
        inp('gcGerm', 'ความงอก', f.germ, ' inputmode="decimal" maxlength="6"') +
        inp('gcAbn', 'ต้นกล้าผิดปกติ', f.abnormal, ' inputmode="decimal" maxlength="6"') + inp('gcFresh', 'เมล็ดสดไม่งอก', f.fresh, ' inputmode="decimal" maxlength="6"') +
        inp('gcHard', 'เมล็ดแข็ง', f.hard, ' inputmode="decimal" maxlength="6"') + inp('gcDead', 'เมล็ดตาย', f.dead, ' inputmode="decimal" maxlength="6"') +
        '</div>' +
        '<div class="gc-sec">รูปภาพประกอบ</div>' + picsHtml() +
        '<div class="gc-sec">หมายเหตุ</div>' +
        '<div class="field"><label for="gcRemarks" class="sr-only">หมายเหตุ</label><textarea class="input" id="gcRemarks" rows="2" maxlength="400" placeholder="หมายเหตุ (' + lg + ') · ถ้ามี">' + esc(f.remarks) + '</textarea></div>' +
        '<div class="gc-sec">ผู้ลงนาม · เลือกแสดงได้</div>' +
        '<div class="gc-signer">' + chk('gcS1on', 'แสดงช่องผู้ทดสอบ', v.sig1on) +
        '<div class="form-grid' + (v.sig1on ? '' : ' gc-off') + '" id="gcS1box">' + inp('gcS1n', 'ชื่อผู้ทดสอบ', f.sig1n, ' maxlength="80"') + inp('gcS1p', 'ตำแหน่ง', f.sig1p, ' maxlength="80"') + '</div></div>' +
        '<div class="gc-signer">' + chk('gcS2on', 'แสดงช่องผู้อนุมัติ', v.sig2on) +
        '<div class="form-grid' + (v.sig2on ? '' : ' gc-off') + '" id="gcS2box">' + inp('gcS2n', 'ชื่อผู้อนุมัติ', f.sig2n, ' maxlength="80"') + inp('gcS2p', 'ตำแหน่ง', f.sig2p, ' maxlength="80"') + '</div></div>' +
        '<div class="hint" style="margin-top:8px">' + I('info') + ' แก้ไขเฉพาะในใบรับรอง — ไม่เปลี่ยนข้อมูลผลทดสอบต้นทาง · ผู้ลงนามและการเลือกแสดงจะจำไว้สำหรับครั้งถัดไป</div>';
    }

    var MAP = { gcCoName: 'coName', gcCoAddr: 'coAddr', gcCertNo: 'certNo', gcIssue: 'issueDate', gcSci: 'sci', gcVariety: 'variety', gcLot: 'lot', gcTest: 'testDate', gcDays: 'days',
      gcSeeds: 'seeds', gcTemp: 'temp', gcGerm: 'germ', gcAbn: 'abnormal', gcFresh: 'fresh', gcHard: 'hard', gcDead: 'dead', gcPurity: 'purity', gcGenPur: 'genPurity', gcQty: 'qty',
      gcS1n: 'sig1n', gcS1p: 'sig1p', gcS2n: 'sig2n', gcS2p: 'sig2p' };
    var LANGF = { gcCrop: 'crop', gcMethod: 'method', gcRemarks: 'remarks' };
    var m, frame, ro, timer = 0, certEdited = false, busy = false;

    function remember() {
      var all = loadCo(), c = all[v.co] = all[v.co] || {};
      c[v.lang] = { p1: v.sig1p, p2: v.sig2p };   // ชื่อ/ที่อยู่บริษัทมาจาก CO_INFO เสมอ — จำเฉพาะผู้ลงนาม
      c.sig = { n1: v.sig1n, n2: v.sig2n, on1: !!v.sig1on, on2: !!v.sig2on };
      saveCo(all); saved = all;
      try { localStorage.setItem('gcLastCo', v.co); localStorage.setItem('gcLastLang', v.lang); } catch (e) {}
    }
    function preview() {
      clearTimeout(timer);
      timer = setTimeout(function () { timer = 0; if (frame) frame.srcdoc = docHtml(fields()); }, 180);
    }
    /** โหลดรูปที่เลือกครั้งเดียว (เก็บเป็น blob) แล้ววาดตัวอย่างใหม่ */
    function wantPhotos() {
      v.pics.forEach(function (id) {
        var had = PHOTOS[id] && PHOTOS[id].url;
        if (!had) loadPhoto(id).then(preview, preview);
      });
    }
    /** รอรูปที่เลือกทั้งหมด (สูงสุด 15 วินาที) — ถ้ามีรูปที่เพิ่งโหลดเสร็จ วาดตัวอย่างใหม่ทันที */
    function waitPhotos() {
      var before = v.pics.filter(function (id) { return PHOTOS[id] && PHOTOS[id].url; }).length;
      var hadFail = v.pics.some(function (id) { return PHOTOS[id] && PHOTOS[id].failed; });
      return Promise.race([
        Promise.all(v.pics.map(function (id) { return loadPhoto(id).catch(function () {}); })),
        new Promise(function (r) { setTimeout(r, hadFail ? 5000 : 15000); })
      ]).then(function () {
        var after = v.pics.filter(function (id) { return PHOTOS[id] && PHOTOS[id].url; }).length;
        if (after !== before && frame) { clearTimeout(timer); timer = -1; }   // บังคับให้ ready() วาดใหม่ด้วย blob URL
      });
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
          if (id === 'gcTest' && !certEdited) { v.certNo = autoCertNo(); U.$('#gcCertNo', root).value = v.certNo; }
          preview();
        });
      });
      Object.keys(LANGF).forEach(function (id) {
        var el = U.$('#' + id, root); if (!el) return;
        el.addEventListener('input', function () { v.byLang[v.lang][LANGF[id]] = el.value; preview(); });
      });
      [['gcS1on', 'sig1on', 'gcS1box'], ['gcS2on', 'sig2on', 'gcS2box']].forEach(function (k) {
        var cb = U.$('#' + k[0], root); if (!cb) return;
        cb.onchange = function () { v[k[1]] = cb.checked; U.$('#' + k[2], root).classList.toggle('gc-off', !cb.checked); preview(); };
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
          if (cb.checked) wantPhotos();
          preview();
        };
      });
    }
    function redrawForm() {
      var root = U.$('.gc-form', m.el), top = root.scrollTop;
      root.innerHTML = formHtml(); root.scrollTop = top;
      bindForm(); preview();
    }
    function validate() {
      var bad = [['gcCoName', v.coName, 'กรุณาระบุชื่อบริษัท'], ['gcLot', v.lot, 'กรุณาระบุ Lot No.'], ['gcCertNo', v.certNo, 'กรุณาระบุเลขที่ใบรับรอง']].filter(function (k) { return !String(k[1] || '').trim(); })[0];
      if (!bad) return true;
      var el = U.$('#' + bad[0], m.el);
      if (el) {
        if (U.$('.gc-wrap', m.el).getAttribute('data-view') !== 'form') setView('form');
        el.classList.add('invalid'); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.focus({ preventScroll: true });
        el.addEventListener('input', function () { el.classList.remove('invalid'); }, { once: true });
      }
      App.ui.toast(bad[2], 'warn'); return false;
    }
    /** รอให้ตัวอย่างล่าสุด + รูป + ฟอนต์ ในเอกสารโหลดเสร็จ */
    function ready() {
      var onLoad = function () { return new Promise(function (r) { frame.addEventListener('load', r, { once: true }); }); };
      var loaded;
      if (timer) {   // ยังมีการแก้ไขที่ยังไม่ได้วาด → วาดใหม่แล้วรอโหลดเสร็จ
        clearTimeout(timer); timer = 0;
        loaded = onLoad(); frame.srcdoc = docHtml(fields());
      } else {
        var d0 = frame.contentDocument;
        loaded = d0 && d0.readyState === 'complete' && d0.querySelector('.page') ? Promise.resolve() : onLoad();
      }
      return loaded.then(function () {
        var d = frame.contentDocument, imgs = Array.prototype.slice.call(d.images);
        var wait = imgs.map(function (im) { return im.complete ? null : new Promise(function (r) { im.onload = im.onerror = r; }); }).filter(Boolean);
        var fonts = d.fonts && d.fonts.ready ? d.fonts.ready : Promise.resolve();
        return Promise.race([Promise.all(wait.concat([fonts])), new Promise(function (r) { setTimeout(r, 8000); })]).then(function () {
          try { frame.contentWindow.fitName && frame.contentWindow.fitName(); } catch (e) {}
          return d;
        });
      });
    }
    /** สร้างไฟล์ PDF A4 (เต็มหน้า) จากเอกสารตัวอย่าง */
    /** สำเนาเอกสารขนาดจริง (ไม่ถูกย่อ) นอกจอ — Safari (iPad/iPhone) วัดตำแหน่งตัวอักษรผิดถ้าวาดจากตัวอย่างที่ถูก scale */
    function captureFrame() {
      var f = document.createElement('iframe');
      f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
      f.style.cssText = 'position:fixed;left:-20000px;top:0;width:794px;height:1123px;border:0;opacity:0;pointer-events:none;transform:none;zoom:1';
      var fv = fields(), okPics = fv.pics.filter(function (id) { return PHOTOS[id] && PHOTOS[id].url; });
      if (okPics.length < fv.pics.length) App.ui.toast('โหลดรูปไม่สำเร็จ ' + (fv.pics.length - okPics.length) + ' รูป — ไฟล์นี้จะไม่มีรูปนั้น ลองใหม่อีกครั้งภายหลัง', 'warn');
      fv.pics = okPics;
      var html = docHtml(fv).replace('</style>', 'body,.page{font-kerning:none;font-variant-ligatures:none;text-rendering:optimizeSpeed;-webkit-text-size-adjust:none;text-size-adjust:none}</style>');
      return new Promise(function (resolve) {
        f.addEventListener('load', function () { resolve(f); }, { once: true });
        f.srcdoc = html; document.body.appendChild(f);
      }).then(function (fr) {
        var d = fr.contentDocument, imgs = Array.prototype.slice.call(d.images);
        var wait = imgs.map(function (im) { return im.complete && im.naturalWidth ? null : new Promise(function (r) { im.addEventListener('load', r); setTimeout(r, 6000); }); }).filter(Boolean);
        var fonts = d.fonts && d.fonts.ready ? d.fonts.ready : Promise.resolve();
        return Promise.race([Promise.all(wait.concat([fonts])), new Promise(function (r) { setTimeout(r, 9000); })]).then(function () {
          try { fr.contentWindow.fitName && fr.contentWindow.fitName(); } catch (e) {}
          return new Promise(function (r) { setTimeout(function () { r(fr); }, 120); });   // ให้ฟอนต์จัดหน้าเสร็จ
        });
      });
    }
    /** สร้างไฟล์ PDF A4 เต็มหน้า — step(n) แจ้งความคืบหน้า 0 เตรียม · 1 จัดหน้า · 2 สร้างภาพ · 3 รวมเป็น PDF */
    function makePdf(step) {
      var fr = null, say = function (n) { try { step && step(n); } catch (e) {} };
      say(0);
      return Promise.all([U.loadScript(VENDOR[0]), U.loadScript(VENDOR[1]), topFonts(), waitPhotos()]).then(function () { say(1); return captureFrame(); }).then(function (f) {
        fr = f; say(2);
        var page = f.contentDocument.querySelector('.page');
        return Promise.race([
          window.html2canvas(page, { scale: 2.5, useCORS: true, backgroundColor: '#ffffff', logging: false, windowWidth: 794, windowHeight: 1123, scrollX: 0, scrollY: 0 }),
          new Promise(function (_, j) { setTimeout(function () { j(new Error('ใช้เวลานานเกินไป กรุณาลองใหม่')); }, 45000); })
        ]);
      }).then(function (canvas) {
        if (fr) { fr.remove(); fr = null; }
        say(3);
        var J = window.jspdf && window.jspdf.jsPDF;
        if (!J) throw new Error('โหลดตัวสร้าง PDF ไม่สำเร็จ');
        var pdf = new J({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
        pdf.setProperties({ title: v.certNo, subject: T[v.lang].title, creator: 'BSKO Warehouse' });
        var img = canvas.toDataURL('image/jpeg', 0.93);
        pdf.addImage(img, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
        // ภาพย่อสำหรับแสดงในหน้าต่าง "พร้อมแล้ว"
        var t = document.createElement('canvas'); t.width = 300; t.height = Math.round(300 * canvas.height / canvas.width);
        t.getContext('2d').drawImage(canvas, 0, 0, t.width, t.height);
        canvas.width = canvas.height = 0;   // คืนหน่วยความจำ (สำคัญบน iPhone)
        return { pdf: pdf, thumb: t.toDataURL('image/jpeg', 0.85) };
      }).catch(function (e) { if (fr) { fr.remove(); fr = null; } throw e; });
    }
    function fileName() { return String(v.certNo || 'certificate').replace(/[^\w.\-]+/g, '_') + '.pdf'; }
    function setBusy(btn, on, text) { busy = on; App.ui.btnBusy(btn, on, text); }

    /* ---------- มือถือ / iPad: หน้าต่าง "ไฟล์พร้อมแล้ว" ในแอป (ไม่เปิดแท็บใหม่ — Safari บล็อกการส่งไฟล์เข้าแท็บที่เปิดไว้ก่อน) ---------- */
    var out = null, sheet = null, runId = 0;
    var STEPS = ['เตรียมฟอนต์และรูปภาพ', 'จัดหน้า A4', 'สร้างภาพความละเอียดสูง', 'รวมเป็นไฟล์ PDF'];
    function docKey() {
      return JSON.stringify(fields()) + '|' + v.pics.map(function (id) { return PHOTOS[id] && PHOTOS[id].url ? 1 : 0; }).join('');
    }
    function dropOut() { if (out && out.url) URL.revokeObjectURL(out.url); out = null; }
    function closeSheet() {
      if (!sheet) return;
      runId++; var s = sheet; sheet = null; busy = false;
      s.classList.add('out'); setTimeout(function () { s.remove(); }, 200);
      var b = U.$('#gcPrint', m.el); if (b) b.focus();
    }
    function sheetEl() {
      if (sheet) return sheet;
      sheet = U.h('<div class="gc-sheet" role="dialog" aria-modal="true" aria-live="polite"><div class="gc-sheet-card"></div></div>');
      sheet.addEventListener('click', function (e) {
        if (e.target === sheet && !busy) closeSheet();
        if (e.target.closest('[data-sheet-close]')) closeSheet();
      });
      m.el.appendChild(sheet);
      return sheet;
    }
    function paintWorking(n) {
      var c = U.$('.gc-sheet-card', sheetEl());
      c.innerHTML = '<div class="gc-sh-spin" aria-hidden="true"></div>' +
        '<h3>กำลังสร้างไฟล์ PDF</h3><p class="gc-sh-sub">' + esc(fileName()) + ' · A4 เต็มหน้า</p>' +
        '<ol class="gc-steps">' + STEPS.map(function (s, i) {
          return '<li class="' + (i < n ? 'done' : i === n ? 'now' : '') + '"><span>' + (i < n ? I('check') : i + 1) + '</span>' + s + '</li>';
        }).join('') + '</ol>' +
        '<div class="gc-bar"><i style="width:' + Math.round((n + 0.5) / STEPS.length * 100) + '%"></i></div>' +
        '<button type="button" class="btn ghost gc-sh-cancel" data-sheet-close>ยกเลิก</button>';
    }
    function canShareFile(file) {
      try { return !!(navigator.share && navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) { return false; }
    }
    function paintReady() {
      var c = U.$('.gc-sheet-card', sheetEl()), share = canShareFile(out.file);
      c.innerHTML = '<div class="gc-sh-thumb"><img src="' + out.thumb + '" alt="ตัวอย่างไฟล์ PDF"><span class="gc-sh-ok">' + I('check') + '</span></div>' +
        '<h3>ไฟล์ PDF พร้อมแล้ว</h3><p class="gc-sh-sub"><b>' + esc(fileName()) + '</b> · ' + Math.max(1, Math.round(out.blob.size / 1024)) + ' KB · A4 1 หน้า</p>' +
        '<div class="gc-sh-actions">' +
        (share ? '<button type="button" class="btn primary lg" id="gcShShare">' + I('print') + ' พิมพ์ หรือ แชร์</button>' : '') +
        '<a class="btn ' + (share ? '' : 'primary ') + 'lg" id="gcShOpen" href="' + out.url + '" target="_blank" rel="noopener">' + I('external') + ' เปิดไฟล์ PDF</a>' +
        '<a class="btn lg" id="gcShSave" href="' + out.url + '" download="' + esc(fileName()) + '">' + I('download') + ' บันทึกลงเครื่อง</a>' +
        '</div>' +
        '<p class="gc-sh-tip">' + I('info') + '<span>' + (share
          ? ' แตะ <b>พิมพ์ หรือ แชร์</b> → เลือก <b>พิมพ์</b> (ขนาด A4) · หรือส่งต่อทาง LINE / อีเมล / บันทึกลงไฟล์'
          : ' เปิดไฟล์แล้วแตะปุ่มแชร์ของเบราว์เซอร์ → <b>พิมพ์</b> (ขนาด A4)') + '</span></p>' +
        '<button type="button" class="btn ghost gc-sh-cancel" data-sheet-close>เสร็จสิ้น</button>';
      var sh = U.$('#gcShShare', c);
      if (sh) sh.onclick = function () {
        navigator.share({ files: [out.file], title: v.certNo }).catch(function (e) {
          if (e && e.name !== 'AbortError') App.ui.toast('แชร์ไม่สำเร็จ — ลองแตะ "เปิดไฟล์ PDF" แทน', 'warn');
        });
      };
      var first = U.$('#gcShShare, #gcShOpen', c); if (first) setTimeout(function () { first.focus(); }, 60);
    }
    function paintError(msg) {
      var c = U.$('.gc-sheet-card', sheetEl());
      c.innerHTML = '<div class="gc-sh-err">' + I('alert') + '</div><h3>สร้างไฟล์ไม่สำเร็จ</h3><p class="gc-sh-sub">' + esc(msg) + '</p>' +
        '<div class="gc-sh-actions"><button type="button" class="btn primary lg" id="gcShRetry">' + I('refresh') + ' ลองอีกครั้ง</button></div>' +
        '<button type="button" class="btn ghost gc-sh-cancel" data-sheet-close>ปิด</button>';
      U.$('#gcShRetry', c).onclick = function () { busy = false; runSheet(); };
    }
    function runSheet() {
      if (busy || !validate()) return;
      remember();
      var key = docKey();
      if (out && out.key === key) { paintReady(); return; }   // ยังไม่ได้แก้ไขอะไร → ใช้ไฟล์เดิม ไม่ต้องสร้างใหม่
      busy = true; var id = ++runId;
      paintWorking(0);
      makePdf(function (n) { if (id === runId) paintWorking(n); }).then(function (r) {
        if (id !== runId) return;   // ผู้ใช้กดยกเลิกระหว่างสร้าง
        dropOut();
        var blob = r.pdf.output('blob'), file = null;
        try { file = new File([blob], fileName(), { type: 'application/pdf' }); } catch (e) { file = blob; }
        out = { key: docKey(), blob: blob, file: file, url: URL.createObjectURL(blob), thumb: r.thumb };
        busy = false; paintReady();
      }).catch(function (e) {
        if (id !== runId) return;
        busy = false; paintError(e && e.message || 'ไม่ทราบสาเหตุ');
      });
    }

    function doPdf() {
      if (isTouchDevice()) return runSheet();
      if (busy || !validate()) return;
      remember();
      var btn = U.$('#gcPdf', m.el); setBusy(btn, true, 'กำลังสร้าง PDF…');
      makePdf().then(function (r) { r.pdf.save(fileName()); App.ui.toast('บันทึก ' + fileName() + ' แล้ว', 'ok'); })
        .catch(function (e) { App.ui.toast('สร้าง PDF ไม่สำเร็จ: ' + e.message, 'err'); })
        .then(function () { setBusy(btn, false); });
    }
    function doPrint() {
      // มือถือ / iPad: พิมพ์จากไฟล์ PDF ผ่านเมนูแชร์ของระบบ → เต็มขอบกระดาษ ไม่มีลิงก์/หัวกระดาษของเบราว์เซอร์
      if (isTouchDevice()) return runSheet();
      if (busy || !validate()) return;
      remember();
      var btn = U.$('#gcPrint', m.el);
      setBusy(btn, true, 'กำลังเตรียม…');
      waitPhotos().then(ready).then(function () {
        setBusy(btn, false);
        try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (e) { App.ui.toast('พิมพ์ไม่สำเร็จ: ' + e.message, 'err'); }
      });
    }
    function setView(vw) {
      var w = U.$('.gc-wrap', m.el); if (!w) return;
      w.setAttribute('data-view', vw);
      U.$$('#gcTabs button', m.el).forEach(function (b) { var on = b.getAttribute('data-v') === vw; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
      U.$('.modal-body', m.el).scrollTop = 0;
      if (vw === 'prev') { scale(); requestAnimationFrame(scale); }
    }

    App.ui.modal({
      title: 'ออกใบรับรองคุณภาพเมล็ดพันธุ์', subtitle: 'Seed Analysis Certificate · Lot <span class="mono">' + esc(x.lot || '–') + '</span> · ' + esc(x.crop || ''),
      cls: 'gc-modal', sticky: true,
      body: '<div class="gc-tabs" id="gcTabs" role="tablist"><button type="button" role="tab" data-v="form" class="on" aria-selected="true">' + I('edit') + ' แก้ไขข้อมูล</button>' +
        '<button type="button" role="tab" data-v="prev" aria-selected="false">' + I('eye') + ' ดูตัวอย่าง A4</button></div>' +
        '<div class="gc-wrap" data-view="form"><div class="gc-form"></div><div class="gc-prev"><div class="gc-prev-in"><iframe class="gc-frame" title="ตัวอย่างใบรับรอง A4"></iframe></div></div></div>',
      foot: '<span class="muted small gc-foot-note">' + I('file') + ' A4 · 1 หน้า เต็มขอบกระดาษ</span><button class="btn gc-close" data-close>ปิด</button>' +
        '<button class="btn" id="gcPrint">' + I('print') + ' พิมพ์</button><button class="btn primary" id="gcPdf">' + I('download') + ' บันทึก PDF</button>',
      onOpen: function (mm) {
        m = mm; frame = U.$('.gc-frame', m.el);
        U.$('.gc-form', m.el).innerHTML = formHtml();
        bindForm();
        frame.srcdoc = docHtml(fields());
        wantPhotos();
        U.$('#gcPrint', m.el).onclick = doPrint;
        U.$('#gcPdf', m.el).onclick = doPdf;
        U.$$('#gcTabs button', m.el).forEach(function (b) { b.onclick = function () { setView(b.getAttribute('data-v')); }; });
        scale(); requestAnimationFrame(scale);
        if (window.ResizeObserver) { ro = new ResizeObserver(scale); ro.observe(U.$('.gc-prev', m.el)); } else window.addEventListener('resize', scale);
        // โหลดไลบรารี PDF ล่วงหน้าเบื้องหลัง
        setTimeout(function () { U.loadScript(VENDOR[0]).catch(function () {}); U.loadScript(VENDOR[1]).catch(function () {}); topFonts(); }, 600);
      },
      onClose: function () { runId++; clearTimeout(timer); if (ro) ro.disconnect(); window.removeEventListener('resize', scale); remember(); setTimeout(dropOut, 60000); }
    });
  }

  App.germCert = { open: open, _docHtml: docHtml };
})(window.App);
