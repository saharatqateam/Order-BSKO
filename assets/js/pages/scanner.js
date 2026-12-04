/* Mobile Barcode Scanner — เครื่องอ่านเร็ว/ระยะไกล
   - ใช้ BarcodeDetector ในตัวเครื่อง (Android Chrome) ถ้ามี · ไม่มีก็ใช้ zxing-cpp (WebAssembly) — เร็วและแม่นกว่า html5-qrcode มาก โดยเฉพาะ Barcode แบบแท่ง (1D)
   - กล้องความละเอียด Full HD + โฟกัสต่อเนื่อง
   - อ่านเฉพาะบริเวณกรอบเล็งด้วยพิกเซลเต็มความละเอียด (สลับกับอ่านทั้งภาพ) → จับ Barcode เล็ก/ไกลได้ดีขึ้น
   - ซูม (ฮาร์ดแวร์ถ้ามี ไม่งั้นซูมดิจิทัล) และไฟฉาย */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon, S = App.store;

  /* ---------------- Detector (shared, preloaded) ---------------- */
  var FORMATS = ['code_128', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'qr_code', 'code_39', 'itf', 'code_93', 'data_matrix'];
  var STRONG = { code_128: 1, ean_13: 1, ean_8: 1, upc_a: 1, upc_e: 1, qr_code: 1, data_matrix: 1 };   // มี checksum → อ่านครั้งเดียวพอ
  var NativeBD = window.BarcodeDetector || null;   // จับไว้ก่อนโหลด polyfill
  var detectorP = null;

  function getDetector() {
    if (detectorP) return detectorP;
    var tryNative = NativeBD && NativeBD.getSupportedFormats
      ? NativeBD.getSupportedFormats().then(function (fs) {
          var ok = FORMATS.filter(function (f) { return fs.indexOf(f) >= 0; });
          return ok.indexOf('code_128') >= 0 && ok.indexOf('ean_13') >= 0 ? { det: new NativeBD({ formats: ok }), kind: 'native' } : null;
        }).catch(function () { return null; })
      : Promise.resolve(null);
    detectorP = tryNative.then(function (n) {
      if (n) return n;
      return U.loadScript(APP_CONFIG.LIBS.scanner).then(function () {
        var api = window.BarcodeDetectionAPI;
        if (!api || !api.BarcodeDetector) throw new Error('โหลดตัวอ่าน Barcode ไม่สำเร็จ — ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่');
        return Promise.resolve(api.prepareZXingModule ? api.prepareZXingModule({ fireImmediately: true }) : null).then(function () {
          return { det: new api.BarcodeDetector({ formats: FORMATS }), kind: 'wasm' };
        });
      });
    });
    detectorP.catch(function () { detectorP = null; });
    return detectorP;
  }

  /**
   * Barcode เอียง / ตั้ง / กลับหัว: ตัวอ่านแบบแท่ง (1D) ใน WebAssembly อ่านได้เฉพาะแนวใกล้แนวนอน จึงหมุนภาพให้ตัวอ่านหลายมุม
   * สลับรอบ: เฟรมคู่ = กรอบเล็ง 0° (เร็วที่สุดสำหรับกรณีปกติ) · เฟรมคี่ = วนมุมพิเศษด้านล่าง
   */
  // ทดสอบแล้ว: ตัวอ่านรับมุม 0/90/180/270° (± ~20°) ได้เอง (รวมกลับหัว) — เติมแค่ 45° และ ±22° ก็ครอบคลุมทุกมุม 0–360°
  var PASSES = [{ full: true, a: 0 }, { a: 45 }, { a: 22 }, { a: -22 }];

  /** วาดพื้นที่ r ของภาพ src (ขนาด vw×vh) ลง canvas โดยหมุน pass.a องศา */
  function drawPass(ctx, canvas, src, vw, vh, r, pass) {
    if (pass.a && pass.a !== 180) {
      // หมุนแล้วภาพกว้างขึ้น → ใช้พื้นที่จัตุรัสรอบกรอบเล็ง เพื่อให้ Barcode ที่เอียงอยู่ในภาพครบ
      var side = Math.min(Math.max(r.w, r.h), vw, vh), cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      r = { x: Math.max(0, Math.min(vw - side, cx - side / 2)), y: Math.max(0, Math.min(vh - side, cy - side / 2)), w: side, h: side };
    }
    var rad = pass.a * Math.PI / 180, cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
    var bw = r.w * cos + r.h * sin, bh = r.w * sin + r.h * cos;            // ขนาดภาพหลังหมุน
    var maxW = pass.full ? 1280 : (pass.a ? 1400 : 1920);
    var s = Math.min(1, maxW / Math.max(bw, bh));
    var cw = Math.round(bw * s), ch = Math.round(bh * s);
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
    if (pass.a) {
      ctx.save();
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, ch);
      ctx.translate(cw / 2, ch / 2); ctx.rotate(rad);
      ctx.drawImage(src, r.x, r.y, r.w, r.h, -r.w * s / 2, -r.h * s / 2, r.w * s, r.h * s);
      ctx.restore();
    } else {
      ctx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, cw, ch);
    }
  }

  /* ---------------- Camera engine ---------------- */
  var CAM_KEY = 'scanCamId';                       // กล้องหลังที่ผู้ใช้เลือกไว้ (จำต่อในเครื่องนี้)
  var FRONT_RE = /front|facetime|หน้า/i;
  /**
   * ค่า zoom ที่เท่ากับเลนส์หลัก 1x
   *  - iPhone รุ่นกล้องหลายเลนส์ (Triple / Dual Wide): zoom 1.0 = อัลตร้าไวด์ (0.5x ในแอปกล้อง) → เลนส์หลักคือ 2.0
   *  - Android แบบ logical camera: ต่ำกว่า 1 คืออัลตร้าไวด์อยู่แล้ว → เลนส์หลักคือ 1.0
   */
  function lensBase(label, z) {
    var s = String(label || '').toLowerCase(), min = z.min || 1;
    if (min < 0.95) return 1;
    if (/triple|dual wide|สามตัว|สามเลนส์|คู่.*กว้าง|กว้าง.*คู่/.test(s)) return Math.min(2, z.max || 2);
    return 1;
  }
  function Engine(elId, onCode) {
    var host = null, video = null, stream = null, track = null, det = null;
    var running = false, paused = false, busy = false, frame = 0, loopId = 0;
    var cams = [], camIdx = -1, last = { code: '', at: 0 }, cand = { code: '', at: 0 };
    var canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
    // zoom = ค่าที่ตั้งกับกล้องจริง · base = ค่าที่เท่ากับเลนส์หลัก 1x (iPhone กล้องหลายเลนส์: 1.0 คือเลนส์อัลตร้าไวด์ 0.5x → base = 2)
    var caps = {}, zoom = 1, base = 1, digital = false, torch = false;

    function stopTracks() { if (stream) stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} }); stream = null; track = null; }

    function openCamera() {
      var v = { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } };
      var saved = camIdx < 0 ? U.storage.get(CAM_KEY, '') : '';
      if (camIdx >= 0 && cams[camIdx]) v.deviceId = { exact: cams[camIdx].deviceId };
      else if (saved) v.deviceId = { exact: saved };   // กล้องที่ผู้ใช้เลือกไว้ครั้งก่อน
      else v.facingMode = { ideal: 'environment' };
      return navigator.mediaDevices.getUserMedia({ audio: false, video: v }).catch(function (e) {
        if (v.deviceId || /Overconstrained|Constraint/i.test(e && e.name)) {
          if (saved) U.storage.del(CAM_KEY);
          return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } });
        }
        throw e;
      });
    }

    function setZoomHw(z) {
      // Safari (iOS 17+) รับแบบ constraint ตรง · Chrome (Android) รับได้ทั้งสองแบบ
      return track.applyConstraints({ zoom: z }).catch(function () { return track.applyConstraints({ advanced: [{ zoom: z }] }); })
        .then(function () { try { var s = track.getSettings().zoom; if (s) zoom = s; else zoom = z; } catch (e) { zoom = z; } });
    }

    function tune() {
      caps = {}; zoom = 1; base = 1; digital = false; torch = false;
      if (video) video.style.transform = '';
      try { caps = (track.getCapabilities && track.getCapabilities()) || {}; } catch (e) {}
      var adv = [];
      if (caps.focusMode && caps.focusMode.indexOf('continuous') >= 0) adv.push({ focusMode: 'continuous' });
      if (caps.exposureMode && caps.exposureMode.indexOf('continuous') >= 0) adv.push({ exposureMode: 'continuous' });
      if (adv.length) track.applyConstraints({ advanced: adv }).catch(function () {});
      if (!hwZoom()) return Promise.resolve();
      try { zoom = (track.getSettings().zoom) || caps.zoom.min || 1; } catch (e) {}
      base = lensBase(track.label || '', caps.zoom);
      // เริ่มที่เลนส์หลัก 1x เสมอ (ไม่ใช่อัลตร้าไวด์ที่โฟกัสใกล้ไม่ได้และภาพเบลอ)
      if (Math.abs(zoom - base) > 0.01) return setZoomHw(base).catch(function () {});
      return Promise.resolve();
    }
    function hwZoom() { return !!(caps.zoom && caps.zoom.max > (caps.zoom.min || 1)); }
    /** ระดับซูมที่ผู้ใช้เห็น (เทียบเลนส์หลัก 1x เหมือนแอปกล้อง) */
    function shown() { return (Math.round(zoom / base * 10) / 10) + 'x'; }

    /** พื้นที่ที่จะอ่าน (พิกัดในวิดีโอ) — ใช้กรอบเล็ง ขยายขอบเผื่อเล็กน้อย; คำนึงถึง object-fit: cover และซูมดิจิทัล */
    function roi() {
      var vw = video.videoWidth, vh = video.videoHeight;
      var fr = host.parentNode && host.parentNode.querySelector('.scan-frame');
      var vr = video.getBoundingClientRect();
      if (!fr || !vr.width) return { x: 0, y: 0, w: vw, h: vh };
      var f = fr.getBoundingClientRect();
      var sc = Math.max(vr.width / vw, vr.height / vh);
      var ox = vr.left + (vr.width - vw * sc) / 2, oy = vr.top + (vr.height - vh * sc) / 2;
      var padX = f.width * 0.06, padY = f.height * 0.35;
      var x = Math.max(0, (f.left - padX - ox) / sc), y = Math.max(0, (f.top - padY - oy) / sc);
      var x2 = Math.min(vw, (f.right + padX - ox) / sc), y2 = Math.min(vh, (f.bottom + padY - oy) / sc);
      if (x2 - x < 40 || y2 - y < 40) return { x: 0, y: 0, w: vw, h: vh };
      return { x: x, y: y, w: x2 - x, h: y2 - y };
    }

    /**
     * Barcode เอียง / ตั้ง / กลับหัว: ตัวอ่านแบบแท่ง (1D) อ่านได้เฉพาะแนวนอน จึงหมุนภาพให้ตัวอ่านหลายมุม
     * สลับรอบ: เฟรมคู่ = กรอบเล็ง 0° (เร็วที่สุดสำหรับกรณีปกติ) · เฟรมคี่ = วนมุมพิเศษด้านล่าง
     * (ตัวอ่านอ่านกลับด้านซ้าย-ขวาได้อยู่แล้ว มุม 180° ช่วยกรณีภาพกลับหัวที่อ่านยาก)
     */
    function detectOnce() {
      var vw = video.videoWidth, vh = video.videoHeight;
      if (!vw || !vh) return Promise.resolve([]);
      frame++;
      var pass = frame % 2 === 0 ? { a: 0 } : PASSES[(frame >> 1) % PASSES.length];
      var r = pass.full && !digital ? { x: 0, y: 0, w: vw, h: vh } : roi();
      drawPass(ctx, canvas, video, vw, vh, r, pass);
      return det.det.detect(canvas);
    }

    function accept(list) {
      var b = (list || []).filter(function (x) { return x && x.rawValue; })[0];
      if (!b) return;
      var code = String(b.rawValue).trim(), now = Date.now();
      if (!code) return;
      if (!STRONG[b.format]) {   // Code 39 / ITF / Code 93: ต้องอ่านได้ตรงกัน 2 ครั้ง กันอ่านผิด
        if (cand.code !== code || now - cand.at > 1500) { cand = { code: code, at: now }; return; }
      }
      cand = { code: '', at: 0 };
      if (code === last.code && now - last.at < 3000) return;
      last = { code: code, at: now };
      onCode(code, b.format);
    }

    function loop(id) {
      if (!running || id !== loopId) return;
      var next = function () {
        if (!running || id !== loopId) return;
        // รอเฟรมใหม่ แต่มีตัวจับเวลาสำรอง กันลูปค้างเมื่อกล้องไม่ส่งเฟรม / แท็บอยู่เบื้องหลัง
        var fired = false, go = function () { if (fired) return; fired = true; loop(id); };
        if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(go);
        else requestAnimationFrame(go);
        setTimeout(go, 120);
      };
      if (paused || busy || video.readyState < 2) return next();
      busy = true;
      detectOnce().then(accept, function () {}).then(function () { busy = false; next(); });
    }

    var api = {
      running: function () { return running; },
      start: function () {
        if (!window.isSecureContext) return Promise.reject(new Error('กล้องใช้งานได้เฉพาะเว็บไซต์ HTTPS เท่านั้น — กรุณาเปิดผ่านลิงก์ https://'));
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.reject(new Error('เบราว์เซอร์นี้ไม่รองรับการใช้กล้อง กรุณาใช้ Safari (iPhone) หรือ Chrome (Android) เวอร์ชันล่าสุด'));
        host = document.getElementById(elId);
        // เปิดกล้องพร้อมกับโหลดตัวอ่าน (ไม่ต้องรอกัน)
        return Promise.all([getDetector(), openCamera()]).then(function (r) {
          det = r[0]; stream = r[1]; track = stream.getVideoTracks()[0];
          if (!video) {
            video = document.createElement('video');
            video.setAttribute('playsinline', ''); video.setAttribute('muted', ''); video.muted = true; video.autoplay = true;
          }
          video.style.transform = '';
          host.innerHTML = ''; host.appendChild(video);
          video.srcObject = stream;
          return video.play().catch(function () {});
        }).then(function () {
          return tune();
        }).then(function () {
          running = true; paused = false; busy = false; frame = 0;
          loop(++loopId);
        }).catch(function (e) { running = false; stopTracks(); throw friendly(e); });
      },
      stop: function () {
        running = false; loopId++;
        stopTracks();
        if (video) { try { video.pause(); } catch (e) {} video.srcObject = null; }
        if (host) host.innerHTML = '';
        return Promise.resolve();
      },
      pause: function () { paused = true; try { video && video.pause(); } catch (e) {} },
      /** keep = true: ไม่ล้างรหัสล่าสุด (สแกนต่อเนื่อง — ชิ้นเดิมที่ยังอยู่ในกรอบจะไม่ถูกนับซ้ำทันที) */
      resume: function (keep) { if (!keep) last = { code: '', at: 0 }; cand = { code: '', at: 0 }; paused = false; if (video) video.play().catch(function () {}); },
      /** สลับกล้อง: วนเฉพาะกล้องหลัง (ถ้ามีหลายตัว) และจำกล้องที่เลือกไว้ใช้ครั้งต่อไป · คืนชื่อกล้อง */
      switchCamera: function () {
        return navigator.mediaDevices.enumerateDevices().then(function (list) {
          var all = (list || []).filter(function (d) { return d.kind === 'videoinput'; });
          var back = all.filter(function (d) { return !FRONT_RE.test(d.label || ''); });
          cams = back.length >= 2 ? back : all;
          if (cams.length < 2) throw new Error('อุปกรณ์นี้มีกล้องหลังตัวเดียว');
          var cur = ''; try { cur = track.getSettings().deviceId || ''; } catch (e) {}
          var i = -1; cams.forEach(function (d, k) { if (d.deviceId === cur) i = k; });
          camIdx = (i + 1) % cams.length;
          U.storage.set(CAM_KEY, cams[camIdx].deviceId);
          var label = cams[camIdx].label || ('กล้อง ' + (camIdx + 1));
          return api.stop().then(api.start).then(function () { return label; });
        });
      },
      engine: function () { return det ? det.kind : ''; },
      hasTorch: function () { return !!caps.torch; },
      /** ระดับซูมที่แสดง (เทียบเลนส์หลัก เหมือนแอปกล้อง) เช่น "1x" "2x" "0.5x" */
      zoomLabel: function () { return shown(); },
      zoomed: function () { return Math.abs(zoom / base - 1) > 0.05; },
      /** ระดับซูมถัดไป: 1x → 2x → 3x (→ 0.5x ถ้ามีเลนส์มุมกว้างพิเศษ) → 1x · ใช้ซูมของกล้องจริงถ้ามี ไม่งั้นซูมดิจิทัล · คืนข้อความระดับซูมจริง */
      cycleZoom: function () {
        var steps;
        if (hwZoom()) {
          var lo = caps.zoom.min || 1, hi = Math.min(caps.zoom.max, base * 5);
          steps = [1, 2, 3].map(function (f) { return base * f; }).filter(function (z) { return z <= hi + 1e-6; });
          if (lo < base - 0.01) steps.push(Math.max(lo, base * 0.5));
          if (steps.length < 2) steps = [base, hi];
        } else steps = [1, 2, 3];
        var i = 0, best = Infinity;
        steps.forEach(function (z, k) { var d = Math.abs(z - zoom); if (d < best) { best = d; i = k; } });
        var next = steps[(i + 1) % steps.length];
        if (hwZoom()) {
          digital = false; video.style.transform = '';
          return setZoomHw(next).then(shown, shown);
        }
        zoom = next; digital = next > 1;
        video.style.transform = next > 1 ? 'scale(' + next + ')' : '';
        return Promise.resolve(shown());
      },
      toggleTorch: function () {
        if (!caps.torch || !track) return Promise.reject(new Error('อุปกรณ์นี้ไม่รองรับไฟฉายผ่านเบราว์เซอร์'));
        torch = !torch;
        return track.applyConstraints({ advanced: [{ torch: torch }] }).then(function () { return torch; });
      }
    };
    return api;
  }

  function friendly(e) {
    var s = String((e && (e.name || '')) + ' ' + (e && e.message || e));
    if (/NotAllowed|Permission|denied/i.test(s)) return new Error('ไม่ได้รับอนุญาตให้ใช้กล้อง — iPhone: ตั้งค่า › Safari › กล้อง › อนุญาต · Android: แตะไอคอนแม่กุญแจที่แถบที่อยู่ › สิทธิ์ › กล้อง › อนุญาต แล้วลองใหม่');
    if (/NotFound|no camera|Requested device not found/i.test(s)) return new Error('ไม่พบกล้องบนอุปกรณ์นี้');
    if (/NotReadable|in use|Could not start/i.test(s)) return new Error('กล้องถูกใช้งานโดยแอปอื่นอยู่ ปิดแอปนั้นแล้วลองใหม่');
    return e instanceof Error ? e : new Error(s);
  }

  function lookup(code) { return S.findExact(code, 'ALL'); }

  /* ---------------- Page ---------------- */
  App.pages.scanner = {
    title: 'Barcode Scanner',
    render: function (view) {
      var engine = null, alive = true, paused = false;
      /* หน้าเดียวจบ: กล้อง (บน) → ช่องพิมพ์รหัส → ผลการสแกน (ล่าง) ไม่ต้องเลื่อนหน้าจอ */
      view.innerHTML =
        '<div class="scan-page">' +
        '<div class="scan-cam"><div class="scan-stage" id="stage"><div id="reader"></div>' +
        '<div class="scan-idle" id="idle"><div><div class="ei">' + I('camera') + '</div>' +
        '<div class="scan-idle-t">พร้อมสแกน Barcode</div><div class="scan-idle-s">Code 128 · EAN-13 · EAN-8 · QR Code</div>' +
        '<button class="btn primary lg" id="camStart">' + I('camera') + ' เปิดกล้อง</button></div></div>' +
        '<div class="scan-frame hidden" id="frame"><i></i><div class="scan-line"></div></div>' +
        '<div class="scan-flash" id="flash"></div>' +
        '<div class="scan-status hidden" id="scanStatus">เล็ง Barcode ให้อยู่ในกรอบ · เอียงหรือกลับหัวก็อ่านได้</div>' +
        '<button class="scan-again hidden" id="scanNext">' + I('scan') + '<span>แตะเพื่อสแกนต่อ</span></button>' +
        '<div class="scan-ctrls hidden" id="ctrls">' +
        '<button class="glass-btn zoom" id="camZoom" aria-label="ซูม" title="ซูม (สแกนระยะไกล)">1x</button>' +
        '<button class="glass-btn hidden" id="camTorch" aria-label="ไฟฉาย" title="ไฟฉาย">' + I('torch') + '</button>' +
        '<button class="glass-btn" id="camFlip" aria-label="สลับกล้อง" title="สลับกล้อง">' + I('flip') + '</button>' +
        '<button class="glass-btn" id="camStop" aria-label="ปิดกล้อง" title="ปิดกล้อง">' + I('cameraOff') + '</button></div></div>' +
        '<div class="alert warn hidden" id="camErr"></div></div>' +
        '<div class="scan-side">' +
        '<div class="scan-manual prod-pick">' + I('keyboard') +
        '<input class="input" id="manual" placeholder="หรือพิมพ์ Product Code / Barcode" autocomplete="off" enterkeyhint="search" inputmode="search">' +
        '<div class="dropdown hidden" id="manualDrop"></div></div>' +
        '<div class="scan-out" id="result">' + hint() + '</div></div></div>';

      function hint() {
        return '<div class="scan-hint">' + I('barcode') + '<div><b>ยังไม่มีผลการสแกน</b><div>ผลลัพธ์จะแสดงตรงนี้ พร้อมปุ่มรับเข้า / ตัดสต๊อก</div></div></div>';
      }

      var stage = U.$('#stage', view);
      engine = Engine('reader', onCode);

      function setRunning(on) {
        U.$('#idle', view).classList.toggle('hidden', on);
        U.$('#frame', view).classList.toggle('hidden', !on);
        U.$('#ctrls', view).classList.toggle('hidden', !on);
        U.$('#scanStatus', view).classList.toggle('hidden', !on);
        setPaused(false);
        if (on) {
          U.$('#camZoom', view).textContent = engine.zoomLabel(); U.$('#camZoom', view).classList.toggle('on', engine.zoomed());
          U.$('#camTorch', view).classList.toggle('hidden', !engine.hasTorch());
          U.$('#camTorch', view).classList.remove('on');
        }
      }
      function setPaused(on) {
        paused = on;
        stage.classList.toggle('hit', on);
        U.$('#scanNext', view).classList.toggle('hidden', !on);
      }
      function status(t) { U.$('#scanStatus', view).textContent = t; }

      var starting = false;
      function start() {
        if (starting || engine.running()) return;
        starting = true;
        U.unlockAudio();   // ต้องเรียกจากการแตะ เพื่อให้มีเสียงตอนสแกนติด (iOS)
        var b = U.$('#camStart', view);
        App.ui.btnBusy(b, true, 'กำลังเปิดกล้อง…');
        U.$('#camErr', view).classList.add('hidden');
        engine.start().then(function () {
          starting = false;
          if (!alive) return engine.stop();
          setRunning(true);
          status('เล็ง Barcode ให้อยู่ในกรอบ · เอียงหรือกลับหัวก็อ่านได้');
        }).catch(function (e) {
          starting = false;
          App.ui.btnBusy(b, false);
          var box = U.$('#camErr', view);
          box.innerHTML = I('alert') + '<div>' + U.esc(e.message) + '</div>';
          box.classList.remove('hidden');
        });
      }

      function onCode(code) {
        if (paused) return;
        engine.pause();
        U.beep(); U.vibrate(80);
        var fl = U.$('#flash', view); fl.classList.add('on'); setTimeout(function () { fl.classList.remove('on'); }, 60);
        setPaused(true);
        status('สแกนสำเร็จ · ' + code);
        showResult(code, true);
      }

      function resume() {
        setPaused(false);
        U.$('#result', view).innerHTML = hint();
        status('เล็ง Barcode ให้อยู่ในกรอบ · เอียงหรือกลับหัวก็อ่านได้');
        engine.resume();
      }

      function showResult(code, fromCamera) {
        var matches = lookup(code);
        var box = U.$('#result', view);
        if (!matches.length) {
          box.innerHTML = '<div class="card scan-hit miss"><div class="alert err">' + I('alert') + '<div><b>ไม่พบสินค้าในระบบ</b><div class="mono">' + U.esc(code) + '</div></div></div>' +
            '<div class="muted small" style="margin:8px 0">ถ้าเป็นสินค้าที่มีอยู่แล้วแต่ยังไม่มี Barcode ลงทะเบียนได้ (รหัสสินค้าเดิมไม่เปลี่ยน)</div>' +
            '<button class="btn primary block" id="regBc">' + I('barcode') + ' ลงทะเบียน Barcode นี้</button></div>';
          U.$('#regBc', view).onclick = function () { App.pages.scanner.registerFlow(null, code, function () { showResult(code, fromCamera); }); };
          return;
        }
        box.innerHTML = (matches.length > 1 ? '<div class="scan-multi">' + I('info') + ' พบ ' + matches.length + ' รายการ (ต่างบริษัท) — เลือกให้ถูกบริษัท</div>' : '') +
          matches.map(function (p, i) {
            var q = 'company=' + p.company + '&code=' + encodeURIComponent(p.code);
            return '<div class="card scan-hit">' +
              '<div class="sh-top">' + U.coBadge(p.company) + '<span class="sh-co">' + U.esc(S.companyInfo(p.company).name) + '</span>' + U.pill(p.stockStatus) + '</div>' +
              '<div class="sh-mid"><div class="sh-info"><div class="sh-name">' + U.esc(p.name) + '</div>' +
              '<div class="sh-meta"><span class="mono">' + U.esc(p.code) + '</span>' + (p.category ? ' · ' + U.esc(p.category) : '') + '</div></div>' +
              '<div class="sh-bal"><span class="num" id="bal' + i + '">' + U.num(p.balance) + '</span><small>' + U.esc(p.unit) + '</small></div></div>' +
              '<div class="sh-acts">' +
              '<a class="btn success" href="#/stock-in?' + q + '">' + I('in') + ' รับเข้า</a>' +
              '<a class="btn danger" href="#/stock-out?' + q + '">' + I('out') + ' ตัดสต๊อก</a>' +
              '<a class="btn icon" href="#/product/' + p.company + '/' + encodeURIComponent(p.code) + '" aria-label="ดูรายละเอียด" title="รายละเอียดและประวัติ">' + I('chevronRight') + '</a></div></div>';
          }).join('');
        // refresh live balance from backend
        matches.forEach(function (p, i) {
          App.api.call('getProduct', { company: p.company, code: p.code }).then(function (d) {
            var el = U.$('#bal' + i, view); if (el) el.textContent = U.num(d.product.balance);
          }).catch(function () {});
        });
        box.scrollTop = 0;
      }

      U.$('#camStart', view).onclick = start;
      U.$('#scanNext', view).onclick = resume;
      U.$('#camStop', view).onclick = function () { engine.stop().then(function () { setRunning(false); App.ui.btnBusy(U.$('#camStart', view), false); }); };
      U.$('#camFlip', view).onclick = function () { engine.switchCamera().then(function (name) { setRunning(true); App.ui.toast('ใช้กล้อง: ' + name, 'info'); }).catch(function (e) { App.ui.toast(e.message, 'warn'); }); };
      U.$('#camZoom', view).onclick = function () { var b = this; engine.cycleZoom().then(function (t) { b.textContent = t; b.classList.toggle('on', engine.zoomed()); }); };
      U.$('#camTorch', view).onclick = function () { var b = this; engine.toggleTorch().then(function (on) { b.classList.toggle('on', on); }).catch(function (e) { App.ui.toast(e.message, 'warn'); }); };
      getDetector().catch(function () {});   // โหลดตัวอ่านล่วงหน้า → กดเปิดกล้องแล้วพร้อมสแกนทันที

      var manual = U.$('#manual', view);
      App.ui.productSearch(manual, U.$('#manualDrop', view), {
        company: function () { return 'ALL'; }, limit: 8,
        onPick: function (p) { manual.value = p.code; showResult(p.barcode || p.code, false); },
        onEnter: function (v) { if (v) showResult(v, false); }
      });

      // กดปุ่ม/ไอคอนสแกน → เปิดกล้องทันที (ไม่ต้องกด "เปิดกล้อง" อีกครั้ง)
      start();
      // อยู่หน้าสแกนแล้วกดไอคอนสแกนซ้ำ (กล้องปิดอยู่) → เปิดกล้อง
      var reTap = function (e) {
        var a = e.target.closest && e.target.closest('a[href="#/scanner"]');
        if (!a || engine.running()) return;
        e.preventDefault();
        if (!U.$('#idle', view).classList.contains('hidden')) start();
      };
      document.addEventListener('click', reTap, true);

      return function () { alive = false; document.removeEventListener('click', reTap, true); engine.stop(); };
    },

    /** เปิดกล้องในหน้าต่าง modal แล้วคืนค่า code ที่สแกนได้ (ใช้ในหน้า Stock In/Out) */
    quickScan: function () {
      return new Promise(function (resolve) {
        var engine, result = null;
        App.ui.modal({
          title: 'สแกน Barcode', subtitle: 'เล็ง Barcode ให้อยู่ในกรอบ',
          body: '<div class="scan-stage" style="aspect-ratio:4/3"><div id="qreader"></div><div class="scan-frame"><i></i><div class="scan-line"></div></div>' +
            '<div class="scan-ctrls hidden" id="qctrls"><button class="glass-btn zoom" id="qZoom" aria-label="ซูม">1x</button>' +
            '<button class="glass-btn hidden" id="qTorch" aria-label="ไฟฉาย">' + I('torch') + '</button></div>' +
            '<div class="scan-idle" id="qidle"><div><span class="spinner" style="display:inline-block;width:28px;height:28px"></span><div style="margin-top:10px">กำลังเปิดกล้อง…</div></div></div></div>' +
            '<div class="alert warn hidden" id="qerr" style="margin-top:12px"></div>' +
            '<div class="field" style="margin-top:14px"><label for="qmanual">หรือพิมพ์รหัส</label><div style="display:flex;gap:8px"><input class="input" id="qmanual" autocomplete="off" enterkeyhint="done"><button class="btn primary" id="qok" style="height:44px">ตกลง</button></div></div>',
          onOpen: function (m) {
            U.unlockAudio();
            engine = Engine('qreader', function (code) { U.beep(); U.vibrate(80); result = code; m.close(code); });
            U.$('#qZoom', m.el).onclick = function () { var b = this; engine.cycleZoom().then(function (t) { b.textContent = t; b.classList.toggle('on', engine.zoomed()); }); };
            U.$('#qTorch', m.el).onclick = function () { var b = this; engine.toggleTorch().then(function (on) { b.classList.toggle('on', on); }).catch(function (e) { App.ui.toast(e.message, 'warn'); }); };
            engine.start().then(function () {
              var i = U.$('#qidle', m.el); if (i) i.remove();
              U.$('#qctrls', m.el).classList.remove('hidden');
              U.$('#qTorch', m.el).classList.toggle('hidden', !engine.hasTorch()); U.$('#qZoom', m.el).textContent = engine.zoomLabel();
            }).catch(function (e) {
              var i = U.$('#qidle', m.el); if (i) i.remove();
              var b = U.$('#qerr', m.el); b.innerHTML = I('alert') + '<div>' + U.esc(e.message) + '</div>'; b.classList.remove('hidden');
            });
            var go = function () { var v = U.$('#qmanual', m.el).value.trim(); if (v) { result = v; m.close(v); } };
            U.$('#qok', m.el).onclick = go;
            U.$('#qmanual', m.el).onkeydown = function (e) { if (e.key === 'Enter') go(); };
          },
          onClose: function () { if (engine) engine.stop(); resolve(result); }
        });
      });
    },

    /** ตัวอ่านกล้อง (ใช้ซ้ำในหน้าอื่น เช่น บันทึกการใช้สินค้า แบบสแกนต่อเนื่อง) */
    Engine: Engine,
    preload: function () { return getDetector().catch(function () {}); },
    /** ลงทะเบียน Barcode: product หรือ barcode อาจเป็น null (จะถามเพิ่ม) */
    _test: { PASSES: PASSES, drawPass: drawPass, getDetector: getDetector },   // ใช้ทดสอบการอ่านมุมเอียง
    registerFlow: function (product, barcode, done) {
      App.ui.requirePermission('barcode.register', 'กรอก PIN เพื่อลงทะเบียน Barcode').then(function (ok) {
        if (!ok) return null;
        var pP = product ? Promise.resolve(product) : App.ui.pickProduct('เลือกสินค้าที่จะผูกกับ Barcode ' + barcode);
        return pP.then(function (p) {
          if (!p) return null;
          if (p.barcode) { App.ui.toast('สินค้านี้มี Barcode แล้ว (' + p.barcode + ')', 'warn'); return null; }
          var pB = barcode ? Promise.resolve(barcode) : App.pages.scanner.quickScan();
          return pB.then(function (bc) {
            if (!bc) return null;
            return App.ui.confirm({
              title: 'ยืนยันลงทะเบียน Barcode', okText: 'ลงทะเบียน',
              body: '<div class="kv"><div class="k">บริษัท</div><div class="v">' + U.esc(p.company) + '</div><div class="k">สินค้า</div><div class="v">' + U.esc(p.name) + '</div>' +
                '<div class="k">Product Code</div><div class="v mono">' + U.esc(p.code) + ' (ไม่เปลี่ยนแปลง)</div><div class="k">Barcode ใหม่</div><div class="v mono">' + U.esc(bc) + '</div></div>'
            }).then(function (yes) {
              if (!yes) return null;
              return App.api.call('registerBarcode', { token: S.token(), company: p.company, code: p.code, barcode: bc, operator: S.operator() }).then(function () {
                S.patchProduct(p.company, p.code, { barcode: bc });
                App.ui.toast('ลงทะเบียน Barcode สำเร็จ', 'ok');
                S.load(false).catch(function () {});
                done && done();
              });
            });
          });
        });
      }).catch(function (e) { App.ui.toast(e.message, 'err', 5000); });
    }
  };
})(window.App);
