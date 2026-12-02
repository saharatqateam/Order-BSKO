/* Mobile Barcode Scanner — camera via html5-qrcode (uses native BarcodeDetector when available) */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon, S = App.store;

  /* ---------------- Camera engine ---------------- */
  function Engine(elId, onCode) {
    var inst = null, running = false, cams = [], camIdx = -1, last = { code: '', at: 0 };
    var api = {
      running: function () { return running; },
      start: function () {
        if (!window.isSecureContext) return Promise.reject(new Error('กล้องใช้งานได้เฉพาะเว็บไซต์ HTTPS เท่านั้น — กรุณาเปิดผ่านลิงก์ https://'));
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.reject(new Error('เบราว์เซอร์นี้ไม่รองรับการใช้กล้อง กรุณาใช้ Safari (iPhone) หรือ Chrome (Android) เวอร์ชันล่าสุด'));
        return U.loadScript(APP_CONFIG.LIBS.scanner).then(function () {
          var F = window.Html5QrcodeSupportedFormats;
          inst = inst || new Html5Qrcode(elId, {
            verbose: false,
            formatsToSupport: [F.CODE_128, F.EAN_13, F.EAN_8, F.QR_CODE, F.CODE_39, F.UPC_A, F.UPC_E, F.ITF, F.CODE_93],
            experimentalFeatures: { useBarCodeDetectorIfSupported: true }
          });
          var source = camIdx >= 0 && cams[camIdx] ? { deviceId: { exact: cams[camIdx].id } } : { facingMode: 'environment' };
          return inst.start(source, { fps: 12, disableFlip: false }, function (text) {
            var now = Date.now();
            if (text === last.code && now - last.at < 3000) return;   // ignore accidental repeat
            last = { code: text, at: now };
            onCode(String(text).trim());
          }, function () {});
        }).then(function () { running = true; }).catch(function (e) { running = false; throw friendly(e); });
      },
      stop: function () {
        if (!inst || !running) return Promise.resolve();
        running = false;
        return inst.stop().then(function () { try { inst.clear(); } catch (e) {} }).catch(function () {});
      },
      pause: function () { try { if (inst && running) inst.pause(true); } catch (e) {} },
      resume: function () { last = { code: '', at: 0 }; try { if (inst && running) inst.resume(); } catch (e) {} },
      switchCamera: function () {
        return (cams.length ? Promise.resolve(cams) : Html5Qrcode.getCameras()).then(function (list) {
          cams = list || [];
          if (cams.length < 2) throw new Error('อุปกรณ์นี้มีกล้องเดียว');
          camIdx = (camIdx + 1) % cams.length;
          return api.stop().then(api.start);
        });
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
      var engine = null, alive = true, lastCode = '';
      view.innerHTML =
        '<div class="scan-page"><div class="page-head"><div><h1>Barcode Scanner</h1><div class="sub">สแกนด้วยกล้องมือถือ รองรับ Code 128, EAN-13, EAN-8, QR Code</div></div></div>' +
        '<div class="scan-layout">' +
        '<div><div class="scan-stage" id="stage"><div id="reader"></div>' +
        '<div class="scan-idle" id="idle"><div><div class="ei">' + I('camera') + '</div><div style="font-weight:650;font-size:17px">พร้อมสแกน</div><div style="opacity:.7;margin:6px 0 18px">เล็ง Barcode ให้อยู่ในกรอบ ระบบจะค้นหาสินค้าอัตโนมัติ</div>' +
        '<button class="btn primary lg" id="camStart">' + I('camera') + ' เปิดกล้อง</button></div></div>' +
        '<div class="scan-frame hidden" id="frame"><i></i><div class="scan-line"></div></div>' +
        '<div class="scan-flash" id="flash"></div>' +
        '<div class="scan-status hidden" id="scanStatus">กำลังค้นหา Barcode…</div>' +
        '<div class="scan-controls hidden" id="ctrls"><button class="btn" id="camFlip" aria-label="สลับกล้อง">' + I('flip') + '</button>' +
        '<button class="btn primary" id="camStop">' + I('cameraOff') + ' ปิดกล้อง</button></div></div>' +
        '<div class="alert warn hidden" id="camErr" style="margin-top:12px"></div></div>' +
        '<div><div class="card card-pad"><div class="field"><label for="manual">' + I('keyboard') + ' หรือพิมพ์ Product Code / Barcode</label>' +
        '<div class="prod-pick"><input class="input" id="manual" placeholder="เช่น 1101011020" autocomplete="off" enterkeyhint="search"><div class="dropdown hidden" id="manualDrop"></div></div></div></div>' +
        '<div id="result" style="margin-top:16px">' + hint() + '</div></div></div></div>';

      function hint() {
        return '<div class="card">' + App.ui.empty('ยังไม่มีผลการสแกน', 'ผลลัพธ์จะแสดงที่นี่ พร้อมปุ่มรับเข้า / ตัดสต๊อกทันที', 'barcode') + '</div>';
      }

      var stage = U.$('#stage', view);
      engine = Engine('reader', onCode);

      function setRunning(on) {
        U.$('#idle', view).classList.toggle('hidden', on);
        U.$('#frame', view).classList.toggle('hidden', !on);
        U.$('#ctrls', view).classList.toggle('hidden', !on);
        U.$('#scanStatus', view).classList.toggle('hidden', !on);
        stage.classList.toggle('fullscreen', false);
      }

      function start() {
        var b = U.$('#camStart', view);
        App.ui.btnBusy(b, true, 'กำลังเปิดกล้อง…');
        U.$('#camErr', view).classList.add('hidden');
        engine.start().then(function () {
          if (!alive) return engine.stop();
          setRunning(true);
          U.$('#scanStatus', view).textContent = 'กำลังค้นหา Barcode…';
        }).catch(function (e) {
          App.ui.btnBusy(b, false);
          var box = U.$('#camErr', view);
          box.innerHTML = I('alert') + '<div>' + U.esc(e.message) + '</div>';
          box.classList.remove('hidden');
        });
      }

      function onCode(code) {
        lastCode = code;
        engine.pause();
        U.beep(); U.vibrate(80);
        var fl = U.$('#flash', view); fl.classList.add('on'); setTimeout(function () { fl.classList.remove('on'); }, 60);
        U.$('#scanStatus', view).textContent = 'สแกนสำเร็จ: ' + code;
        showResult(code, true);
      }

      function showResult(code, fromCamera) {
        var matches = lookup(code);
        var box = U.$('#result', view);
        var again = fromCamera ? '<button class="btn block lg" id="scanNext" style="margin-top:12px">' + I('scan') + ' สแกนรายการถัดไป</button>' : '';
        if (!matches.length) {
          box.innerHTML = '<div class="card card-pad scan-result"><div class="alert err">' + I('alert') + '<div><b>ไม่พบสินค้าในระบบ</b><div class="mono">' + U.esc(code) + '</div></div></div>' +
            '<div class="muted small" style="margin:14px 0 10px">หากเป็นสินค้าที่มีอยู่แล้วแต่ยังไม่มี Barcode สามารถลงทะเบียน Barcode นี้ให้สินค้าได้ (รหัสสินค้าเดิมจะไม่ถูกเปลี่ยน)</div>' +
            '<button class="btn primary block" id="regBc">' + I('barcode') + ' ลงทะเบียน Barcode นี้ให้สินค้า</button>' + again + '</div>';
          U.$('#regBc', view).onclick = function () { App.pages.scanner.registerFlow(null, code, function () { showResult(code, fromCamera); }); };
        } else {
          box.innerHTML = '<div class="scan-result">' + (matches.length > 1 ? '<div class="alert info" style="margin-bottom:12px">' + I('info') + '<div>พบ ' + matches.length + ' รายการ (ต่างบริษัท) — เลือกให้ถูกบริษัท</div></div>' : '') +
            matches.map(function (p, i) {
              return '<div class="card card-pad" style="margin-bottom:12px"><div style="display:flex;gap:8px;align-items:center;margin-bottom:10px">' + U.coBadge(p.company) +
                '<span class="muted small">' + U.esc(S.companyInfo(p.company).name) + '</span><span style="margin-left:auto">' + U.pill(p.stockStatus) + '</span></div>' +
                '<div style="font-weight:700;font-size:17px;letter-spacing:-.01em">' + U.esc(p.name) + '</div>' +
                '<div class="kv" style="margin-top:12px"><div class="k">Product Code</div><div class="v mono">' + U.esc(p.code) + '</div>' +
                '<div class="k">Barcode</div><div class="v mono">' + U.esc(p.barcode || '–') + '</div>' +
                '<div class="k">Unit</div><div class="v">' + U.esc(p.unit) + '</div>' +
                '<div class="k">Current Stock</div><div class="v"><span class="num" style="font-size:24px;font-weight:750" id="bal' + i + '">' + U.num(p.balance) + '</span> ' + U.esc(p.unit) + '</div></div>' +
                '<div class="grid g-2" style="margin-top:16px;gap:10px">' +
                '<a class="btn success lg" href="#/stock-in?company=' + p.company + '&code=' + encodeURIComponent(p.code) + '">' + I('in') + ' Stock In</a>' +
                '<a class="btn danger lg" href="#/stock-out?company=' + p.company + '&code=' + encodeURIComponent(p.code) + '">' + I('out') + ' Stock Out</a></div>' +
                '<a class="btn ghost block" style="margin-top:8px" href="#/product/' + p.company + '/' + encodeURIComponent(p.code) + '">ดูรายละเอียดและประวัติ ' + I('chevronRight') + '</a></div>';
            }).join('') + again + '</div>';
          // refresh live balance from backend
          matches.forEach(function (p, i) {
            App.api.call('getProduct', { company: p.company, code: p.code }).then(function (d) {
              var el = U.$('#bal' + i, view); if (el) el.textContent = U.num(d.product.balance);
            }).catch(function () {});
          });
        }
        var nx = U.$('#scanNext', view);
        if (nx) nx.onclick = function () { box.innerHTML = hint(); U.$('#scanStatus', view).textContent = 'กำลังค้นหา Barcode…'; engine.resume(); };
        if (window.innerWidth < 1100) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }

      U.$('#camStart', view).onclick = start;
      U.$('#camStop', view).onclick = function () { engine.stop().then(function () { setRunning(false); App.ui.btnBusy(U.$('#camStart', view), false); }); };
      U.$('#camFlip', view).onclick = function () { engine.switchCamera().then(function () { setRunning(true); }).catch(function (e) { App.ui.toast(e.message, 'warn'); }); };

      var manual = U.$('#manual', view);
      App.ui.productSearch(manual, U.$('#manualDrop', view), {
        company: function () { return 'ALL'; }, limit: 8,
        onPick: function (p) { manual.value = p.code; showResult(p.barcode || p.code, false); },
        onEnter: function (v) { if (v) showResult(v, false); }
      });

      return function () { alive = false; engine.stop(); };
    },

    /** เปิดกล้องในหน้าต่าง modal แล้วคืนค่า code ที่สแกนได้ (ใช้ในหน้า Stock In/Out) */
    quickScan: function () {
      return new Promise(function (resolve) {
        var engine, result = null;
        App.ui.modal({
          title: 'สแกน Barcode', subtitle: 'เล็ง Barcode ให้อยู่ในกรอบ',
          body: '<div class="scan-stage" style="aspect-ratio:4/3"><div id="qreader"></div><div class="scan-frame"><i></i><div class="scan-line"></div></div>' +
            '<div class="scan-idle" id="qidle"><div><span class="spinner" style="display:inline-block;width:28px;height:28px"></span><div style="margin-top:10px">กำลังเปิดกล้อง…</div></div></div></div>' +
            '<div class="alert warn hidden" id="qerr" style="margin-top:12px"></div>' +
            '<div class="field" style="margin-top:14px"><label for="qmanual">หรือพิมพ์รหัส</label><div style="display:flex;gap:8px"><input class="input" id="qmanual" autocomplete="off" enterkeyhint="done"><button class="btn primary" id="qok" style="height:44px">ตกลง</button></div></div>',
          onOpen: function (m) {
            engine = Engine('qreader', function (code) { U.beep(); U.vibrate(80); result = code; m.close(code); });
            engine.start().then(function () { var i = U.$('#qidle', m.el); if (i) i.remove(); }).catch(function (e) {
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

    /** ลงทะเบียน Barcode: product หรือ barcode อาจเป็น null (จะถามเพิ่ม) */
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
