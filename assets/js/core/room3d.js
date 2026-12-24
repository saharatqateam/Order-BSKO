/**
 * ห้องเก็บรักษาเมล็ด 3D (ดัดแปลงจากแบบจำลองห้องของบริษัท) — แสดงกล่องตาม Lot ที่ระบุที่เก็บเป็นรหัสชั้น
 * รหัสชั้น = อักษรช่อง + เลขระดับ เช่น C2
 *   ช่อง: ฝั่งซ้ายทางเดิน A–E (A ติดประตู → E ท้ายห้อง) · ฝั่งขวา F–J (F ท้ายห้อง → J ติดประตู) — วนเป็นรูปตัว U
 *   ระดับ 1–4 นับจากพื้น · ช่อง B–E และ F–I มีชั้นวาง 2 แถว (หน้า/หลัง) ใช้อักษรเดียวกัน
 *   รหัสแบบเดิม (A-02-3-1) ยังพิมพ์ได้ → แปลงเป็นแบบใหม่ให้อัตโนมัติ
 * ใช้ three.js r147 (assets/vendor/three.min.js) โหลดเมื่อเปิดผังครั้งแรกเท่านั้น
 */
(function (App) {
  'use strict';
  var U = App.util;
  var VER = (document.querySelector('script[src*="room3d.js"]') || { src: '' }).src.split('v=')[1] || '';
  var loading = null;

  /* ---------- รหัสชั้น ---------- */
  // แถวชั้นวางภายใน (ใช้วาดเท่านั้น): A ติดผนังซ้าย · B ซ้ายด้านทางเดิน · C ขวาด้านทางเดิน · D ติดผนังขวา
  var ROWS = { A: [1, 2, 3, 4, 5], B: [2, 3, 4, 5], C: [2, 3, 4, 5], D: [1, 2, 3, 4, 5] };
  var LEFT = 'ABCDE', RIGHT = 'JIHGF';            // index = ช่องที่ (นับจากประตู) − 1
  var FIXED = { code: 'C1', row: 'A', name: 'เครื่องลดความชื้น' };   // ชั้นล่างช่อง C ฝั่งติดผนัง = ที่ตั้งเครื่องลดความชื้น (วางของได้แถวด้านทางเดิน)
  function letterOf(right, b) { return (right ? RIGHT : LEFT)[b - 1]; }
  /** แถวภายใน (A–D) + ช่อง → อักษรช่อง */
  function bayLetter(w, b) { return letterOf(w > 'B', b); }
  /** รหัสชั้น → { L อักษร, right ฝั่งขวา, b ช่องนับจากประตู, l ระดับ, rows แถวชั้นวาง, code } · ไม่ใช่รหัสชั้น → null */
  function parse(code) {
    var c = norm(code); if (!c) return null;
    var L = c[0], right = RIGHT.indexOf(L) >= 0, b = (right ? RIGHT : LEFT).indexOf(L) + 1;
    return { L: L, right: right, b: b, l: +c[1], rows: right ? (b === 1 ? ['D'] : ['C', 'D']) : (b === 1 ? ['A'] : ['A', 'B']), code: c };
  }
  /** ปรับที่พิมพ์ให้เป็นรหัสมาตรฐาน (ตรงกับ shelfCode_ ฝั่ง Backend) — "c 2" / "C-2" → C2 · "A-02-3-1" (แบบเดิม) → B3 */
  function norm(s) {
    var t = String(s == null ? '' : s).toUpperCase().replace(/\s+/g, '');
    var m = t.match(/^([A-J])-?([1-4])$/);
    if (m) return m[1] + m[2];
    m = t.match(/^([AB])-?0?([1-5])-?([1-4])-?([12])$/);
    if (m && !(m[2] === '1' && m[4] === '2')) return letterOf(m[1] === 'B', +m[2]) + m[3];
    return '';
  }
  var CODES = [];
  (LEFT + RIGHT).split('').sort().forEach(function (L) { for (var l = 1; l < 5; l++) CODES.push(L + l); });
  function describe(code) {
    var q = parse(code); if (!q) return '';
    return 'ช่อง ' + q.L + ' ' + (q.right ? 'ฝั่งขวา' : 'ฝั่งซ้าย') + 'ทางเดิน · ' + (q.b === 1 ? 'ติดประตู' : q.b === 5 ? 'ท้ายห้อง' : 'ช่องที่ ' + q.b + ' จากประตู') +
      ' · ระดับ ' + q.l + ' จากพื้น' + (q.code === FIXED.code ? ' · มี' + FIXED.name + 'ฝั่งผนัง วางแถวด้านทางเดิน' : '');
  }

  function loadThree() {
    if (window.THREE) return Promise.resolve(window.THREE);
    if (loading) return loading;
    loading = new Promise(function (ok, bad) {
      var s = document.createElement('script');
      s.src = 'assets/vendor/three.min.js' + (VER ? '?v=' + VER : '');
      s.onload = function () { window.THREE ? ok(window.THREE) : bad(new Error('three')); };
      s.onerror = function () { loading = null; bad(new Error('โหลดไลบรารี 3D ไม่ได้')); };
      document.head.appendChild(s);
    });
    return loading;
  }

  /**
   * แสดงห้อง 3D ใน host
   * opts.items: [{loc, company, code, name, lot, balance, unit, ...}] · opts.onPick(item|null) · opts.color(company) → สี
   * คืน { setItems, focus(item|code), view(name), destroy }
   */
  function mount(host, opts) {
    opts = opts || {};
    var T = window.THREE, alive = true;
    host.innerHTML =
      '<div class="r3-view" tabindex="0" role="application" aria-label="ห้องเก็บรักษาเมล็ด 3 มิติ ลากเพื่อหมุนมุมมอง แตะกล่องเพื่อดูสินค้า"></div>' +
      '<div class="r3-tags"></div>' +
      '<div class="r3-pad" aria-label="ปุ่มเดิน">' +
      '<button type="button" data-k="f" aria-label="เดินหน้า"><svg viewBox="0 0 24 24"><path d="M12 20V4M5 11l7-7 7 7"/></svg></button>' +
      '<button type="button" data-k="l" aria-label="หันซ้าย"><svg viewBox="0 0 24 24"><path d="M20 18v-4a5 5 0 0 0-5-5H4M9 4L4 9l5 5"/></svg></button>' +
      '<button type="button" data-k="b" aria-label="ถอยหลัง"><svg viewBox="0 0 24 24"><path d="M12 4v16M5 13l7 7 7-7"/></svg></button>' +
      '<button type="button" data-k="r" aria-label="หันขวา"><svg viewBox="0 0 24 24"><path d="M4 18v-4a5 5 0 0 1 5-5h11M15 4l5 5-5 5"/></svg></button></div>' +
      '<nav class="r3-nav" aria-label="มุมมอง"><button type="button" data-v="over">ภาพรวม</button><button type="button" data-v="plan">ผังห้อง</button>' +
      '<button type="button" data-v="door">หน้าประตู</button><button type="button" data-v="aisle">ทางเดิน</button><button type="button" data-v="end">ท้ายห้อง</button></nav>';
    var view = host.querySelector('.r3-view'), tagsEl = host.querySelector('.r3-tags'), pad = host.querySelector('.r3-pad'), nav = host.querySelector('.r3-nav');

    var P = { bay: 1.5, dep: .8, aisle: 1.15, rh: 2.05, ceil: 2.85 };
    var BAYS = 4, GAP = .75, BACK = .12, WALL = .05;
    var mode = 'over', R, scene, cam, root, need = true, tween = null, raf = 0;
    var keys = {}, me = { x: 0, z: -1, yaw: 0, pitch: 0 }, orb = { th: .6, ph: .85, r: 11, x: 0, y: .6, z: -4 };
    var calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
    var items = opts.items || [], boxes = [], sel = null, tags = [];
    function D() { var start = GAP + P.bay, len = GAP + P.bay * (BAYS + 1) + BACK, half = P.aisle / 2 + P.dep * 2 + WALL; return { start: start, len: len, half: half }; }
    function canvasTex(w, h, f, rx, ry) { var c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d')); var t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rx || 1, ry || 1); t.encoding = T.sRGBEncoding; t.anisotropy = 8; return t; }
    function std(color, rough, metal, x) { return new T.MeshStandardMaterial(Object.assign({ color: color, roughness: rough == null ? .5 : rough, metalness: metal || 0 }, x || {})); }

    T.ColorManagement.legacyMode = false;
    R = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    R.setPixelRatio(Math.min(devicePixelRatio, 2)); R.outputEncoding = T.sRGBEncoding; R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.12;
    R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap; R.shadowMap.autoUpdate = false;
    view.appendChild(R.domElement);
    scene = new T.Scene(); scene.background = new T.Color('#c3cccc'); cam = new T.PerspectiveCamera(62, 1, .04, 80);
    (function () {
      var env = new T.Scene(); env.add(new T.Mesh(new T.BoxGeometry(6, 4, 12), new T.MeshBasicMaterial({ color: '#8d9694', side: T.BackSide })));
      [-1.6, 0, 1.6].forEach(function (x) { var m = new T.Mesh(new T.BoxGeometry(.3, .05, 10), new T.MeshBasicMaterial({ color: new T.Color(3.6, 3.6, 3.8) })); m.position.set(x, 1.9, 0); env.add(m); });
      var pm = new T.PMREMGenerator(R); scene.environment = pm.fromScene(env, .03).texture; pm.dispose();
    })();
    scene.add(new T.HemisphereLight('#f4f8ff', '#50685c', .75));

    var M = {};
    function materials() {
      M.blue = std('#0a49bd', .36, .12); M.deck = std('#0a47bd', .42, .12); M.dark = std('#07338c', .5, .1);
      M.up = std('#ffffff', .38, .12, { map: canvasTex(64, 128, function (g) { g.fillStyle = '#0a49bd'; g.fillRect(0, 0, 64, 128); g.fillStyle = '#083c9f'; g.fillRect(28, 0, 8, 128); g.fillStyle = '#04143a'; [14, 50].forEach(function (x) { [18, 82].forEach(function (y) { g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); g.fillRect(x - 3, y + 22, 6, 13); }); }); }, 1, P.rh / .1) });
      M.wall = std('#ffffff', .55, 0, { map: canvasTex(256, 8, function (g) { g.fillStyle = '#e6ebec'; g.fillRect(0, 0, 256, 8); g.fillStyle = '#dde3e4'; for (var i = 0; i < 256; i += 32) g.fillRect(i, 0, 2, 8); g.fillStyle = '#aeb7b9'; g.fillRect(0, 0, 3, 8); }, 1 / 1.2, 1) });
      M.ceil = std('#dfe3e3', .6);
      M.floor = std('#ffffff', .42, 0, { envMapIntensity: .45, map: canvasTex(512, 512, function (g) { g.fillStyle = '#1d4434'; g.fillRect(0, 0, 512, 512); for (var i = 0; i < 1500; i++) { g.fillStyle = i % 2 ? '#ffffff09' : '#0000000b'; g.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 3, 1 + Math.random() * 3); } }, .5, .5) });
      M.white = std('#f5f6f6', .4); M.alu = std('#c9cecf', .35, .6); M.steel = std('#d5d8da', .2, .9); M.black = std('#17191b', .6);
      M.lamp = new T.MeshBasicMaterial({ color: '#ffffff' }); M.out = std('#9da5a3', .9);
      M.box = std('#c79a5b', .78, 0, { map: canvasTex(128, 128, function (g) { g.fillStyle = '#c99c5d'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#b5874a'; g.fillRect(0, 58, 128, 12); g.fillStyle = '#00000010'; for (var i = 0; i < 400; i++) g.fillRect(Math.random() * 128, Math.random() * 128, 2, 1); }) });
      // กระสอบพลาสติกสาน วางนอน: ลายสานสีขาว · หน้าบนมีแถบพิมพ์สีน้ำเงินและวงกลมบอกน้ำหนัก (ไม่มีชื่อแบรนด์)
      var weave = function (g, w, h) { g.fillStyle = '#f3f3ef'; g.fillRect(0, 0, w, h); g.fillStyle = '#0000000d'; for (var i = 0; i < Math.max(w, h); i += 3) { g.fillRect(i, 0, 1, h); g.fillRect(0, i, w, 1); } };
      M.sack = std('#ffffff', .88, 0, { map: canvasTex(64, 64, function (g) { weave(g, 64, 64); }) });
      M.sackTop = std('#ffffff', .85, 0, { map: canvasTex(128, 256, function (g) {
        weave(g, 128, 256);
        g.fillStyle = '#1d4fa8'; g.fillRect(30, 110, 68, 10); g.fillRect(22, 128, 84, 16); g.fillRect(36, 152, 56, 6);
        g.beginPath(); g.arc(94, 44, 20, 0, 7); g.fill();
        g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.font = 'bold 15px sans-serif'; g.fillText('50', 94, 46); g.font = 'bold 7px sans-serif'; g.fillText('KG.', 94, 56);
      }) });
    }

    function build() {
      materials(); root = new T.Group(); scene.add(root);
      var d = D(), start = d.start, len = d.len, half = d.half, batches = {}, dummy = new T.Object3D(), H = P.ceil;
      function box(m, x, y, z, w, h, dd, rx, rz) { dummy.position.set(x, y, z); dummy.rotation.set(rx || 0, 0, rz || 0); dummy.scale.set(w, h, dd); dummy.updateMatrix(); (batches[m] = batches[m] || []).push(dummy.matrix.clone()); }
      function add(g, m, x, y, z, shadow, parent) { var o = new T.Mesh(g, M[m]); o.position.set(x, y, z); o.castShadow = shadow !== false; o.receiveShadow = true; (parent || root).add(o); return o; }
      function plane(w, h, m, x, y, z, rx, ry) { var g = new T.PlaneGeometry(w, h), uv = g.attributes.uv; for (var i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * h); var o = add(g, m, x, y, z, false); o.rotation.set(rx, ry, 0); return o; }
      plane(half * 2, len, 'floor', 0, 0, -len / 2, -Math.PI / 2, 0);
      plane(half * 2, len, 'ceil', 0, H, -len / 2, Math.PI / 2, 0);
      plane(half * 2, H, 'wall', 0, H / 2, -len, 0, 0);
      plane(len, H, 'wall', -half, H / 2, -len / 2, 0, Math.PI / 2);
      plane(len, H, 'wall', half, H / 2, -len / 2, 0, -Math.PI / 2);
      var dw = .92, dh = 2.05, s = new T.Shape();
      s.moveTo(-half, 0); s.lineTo(-dw / 2, 0); s.lineTo(-dw / 2, dh); s.lineTo(dw / 2, dh); s.lineTo(dw / 2, 0); s.lineTo(half, 0); s.lineTo(half, H); s.lineTo(-half, H);
      add(new T.ShapeGeometry(s), 'wall', 0, 0, 0, false).rotation.y = Math.PI;
      var o = plane(3, 2.4, 'out', 0, -.004, 1.2, -Math.PI / 2, 0); o.receiveShadow = false;
      var t = .08; box('white', -half - t / 2, H, -len / 2, t, .02, len + 2 * t); box('white', half + t / 2, H, -len / 2, t, .02, len + 2 * t); box('white', 0, H, -len - t / 2, half * 2, .02, t); box('white', 0, H, t / 2, half * 2, .02, t);
      [-half + .012, half - .012].forEach(function (x) { box('white', x, .03, -len / 2, .024, .06, len); }); box('white', 0, .03, -len + .012, half * 2, .06, .024);
      [-1, 1].forEach(function (x) { box('alu', x * (dw / 2 + .02), dh / 2, .03, .05, dh, .14); }); box('alu', 0, dh + .025, .03, dw + .09, .05, .14);
      var door = new T.Group(); door.position.set(dw / 2, 0, .1); door.rotation.y = 1.35; root.add(door);
      add(new T.BoxGeometry(dw, dh - .02, .045), 'alu', -dw / 2, dh / 2, 0, false, door);
      [.05, dh - .06].forEach(function (y) { add(new T.BoxGeometry(dw, .08, .052), 'white', -dw / 2, y, 0, false, door); });
      [-.04, -dw + .04].forEach(function (x) { add(new T.BoxGeometry(.07, dh - .02, .052), 'white', x, dh / 2, 0, false, door); });

      var LV = levels(), bh = .1, uw = .06, ups = [];
      function rack(back, dir, z0, n) {
        var f = back + dir * P.dep, xf = f - dir * uw / 2, xb = back + dir * uw / 2, xm = (f + back) / 2, i;
        for (i = 0; i <= n; i++) {
          var z = -(z0 + i * P.bay) + (i === 0 ? -uw / 2 : i === n ? uw / 2 : 0);
          ups.push([xf, z], [xb, z]);
          [xf, xb].forEach(function (x) { box('dark', x, .006, z, .1, .012, .09); });
          var w = P.dep - uw * 2;
          [.2, P.rh * .3, P.rh * .41 - .12, P.rh * .76 - .12, P.rh - .05].forEach(function (y) { box('blue', xm, y, z, w, .035, .025); });
          [[.22, P.rh * .41 - .14], [P.rh * .41 + .03, P.rh * .76 - .14]].forEach(function (ab, j) { var a = ab[0], b = ab[1], h = b - a, l = Math.hypot(w, h), q = Math.atan2(w, h) * (j ? 1 : -1) * dir; box('blue', xm, (a + b) / 2, z, .035, l, .022, 0, q); });
        }
        for (i = 0; i < n; i++) {
          var zc = -(z0 + (i + .5) * P.bay), L = P.bay - uw;
          LV.forEach(function (y, k) {
            [[xf, dir], [xb, -dir]].forEach(function (xd) { var x = xd[0], dd = xd[1]; box('blue', x, y, zc, .04, bh, L); box('blue', x + dd * .024, y + .03, zc, .012, .026, L); box('blue', x + dd * .024, y - .03, zc, .012, .026, L); });
            var np = 5, pw = L / np;
            for (var j = 0; j < np; j++) box('deck', xm, y + bh / 2 - .012, zc - L / 2 + pw * (j + .5), P.dep - .05, .022, pw - .006);
            if (k) for (j = 1; j < np; j++) box('dark', xm, y + .005, zc - L / 2 + pw * j, P.dep - .1, .045, .03);
            else box('black', f - dir * .02, .02, zc, .02, .04, L);
          });
        }
      }
      [-1, 1].forEach(function (dd) { var w = dd * (half - WALL); rack(w, -dd, GAP, BAYS + 1); rack(w - dd * P.dep, -dd, start, BAYS); });
      var ui = new T.InstancedMesh(new T.BoxGeometry(uw, P.rh, uw), M.up, ups.length);
      ups.forEach(function (xz, i) { ui.setMatrixAt(i, new T.Matrix4().makeTranslation(xz[0], P.rh / 2, xz[1])); }); ui.castShadow = ui.receiveShadow = true; ui.frustumCulled = false; root.add(ui);

      var ty = Math.min(2.2, H - .6), ay = (ty + H) / 2 + .06;
      box('white', 0, ty, -len + .035, half * 2, .1, .07);
      var acS = new T.Shape(); acS.moveTo(0, -.15); acS.lineTo(.13, -.15); acS.quadraticCurveTo(.2, -.12, .215, -.03); acS.lineTo(.215, .12); acS.quadraticCurveTo(.215, .15, .18, .15); acS.lineTo(0, .15);
      var acG = new T.ExtrudeGeometry(acS, { depth: .88, bevelEnabled: false, curveSegments: 8 });
      [-.62, .5].forEach(function (x) { var a = add(acG, 'white', x + .44, ay, -len); a.rotation.y = -Math.PI / 2; box('black', x, ay - .125, -len + .172, .74, .03, .05, -.5); });

      var nl = 5, lz = function (i) { return -(len * (i + .5) / nl); };
      function lamp(x, z) { box('white', x, H - .02, z, .07, .04, 1.24); var c = add(new T.CylinderGeometry(.016, .016, 1.18, 10), 'lamp', x, H - .055, z, false); c.rotation.x = Math.PI / 2; }
      for (var i = 0; i < nl; i++) lamp(0, lz(i));
      [0, 2, 4].forEach(function (i) { var l = new T.SpotLight('#fbfdff', .42, 0, 1.45, .7, 0); l.position.set(0, H - .08, lz(i)); l.target.position.set(0, 0, lz(i)); l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.camera.near = .1; l.shadow.camera.far = 12; l.shadow.bias = -.0006; l.shadow.normalBias = .015; l.shadow.radius = 5; root.add(l, l.target); });

      var ub = new T.BoxGeometry(1, 1, 1);
      Object.keys(batches).forEach(function (m) { var a = batches[m], im = new T.InstancedMesh(ub, M[m], a.length); a.forEach(function (x, k) { im.setMatrixAt(k, x); }); im.castShadow = m !== 'white'; im.receiveShadow = true; im.frustumCulled = false; root.add(im); });
      labels(); dehumidifier();
      var hl = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial({ color: '#ffc814', transparent: true, opacity: .38, depthWrite: false, toneMapped: false }));
      hl.name = 'hl'; hl.renderOrder = 4; hl.visible = false; root.add(hl);
      placeBoxes();
    }
    function levels() { return [.09, P.rh * .41, P.rh * .76, P.rh - .09]; }
    function bayAt(w, b) { var half = D().half, d = w < 'C' ? -1 : 1, wall = w === 'A' || w === 'D'; return { d: -d, x: d * (half - WALL - P.dep * (wall ? .5 : 1.5)), z: -(GAP + (b - .5) * P.bay) }; }

    /** จุดกึ่งกลางของช่อง (รวมแถวหน้า/หลัง) ที่อักษร L */
    function bayCenter(L) { var q = parse(L + '1'), a = bayAt(q.rows[0], q.b), z = q.rows.length > 1 ? bayAt(q.rows[1], q.b) : a; return { x: (a.x + z.x) / 2, z: a.z, n: q.rows.length, rows: q.rows, b: q.b }; }

    /* ป้ายรหัสชั้น (หน้าคานแต่ละระดับ เช่น C2) และป้ายอักษรช่องบนหลังคาชั้น (แสดงจำนวน Lot ในช่องนั้น) — วาดรวมในแผ่นเดียว */
    var lab = null;
    function labels() {
      var ALL = [], BAYS = (LEFT + RIGHT).split('');
      Object.keys(ROWS).forEach(function (w) { ROWS[w].forEach(function (b) { for (var l = 1; l < 5; l++) ALL.push([w, b, l]); }); });
      var CW = 256, CH = 128, AH = 13 * CH, c = document.createElement('canvas'); c.width = 2048; c.height = AH;
      var g = c.getContext('2d'); g.textAlign = 'center'; g.textBaseline = 'middle';
      function card(x, y, h, fill) { g.fillStyle = fill || '#ffc814'; g.fillRect(x, y, CW, h); g.fillStyle = '#fff'; g.fillRect(x + 9, y + 9, CW - 18, h - 18); g.fillStyle = '#111'; }
      function bayCell(i) { return [i % 8 * CW, 9 * CH + (i >> 3) * CW, CW, CW]; }
      ALL.forEach(function (t, i) { var x = i % 8 * CW, y = (i >> 3) * CH; card(x, y, CH); g.font = '700 78px Arial,sans-serif'; g.fillText(bayLetter(t[0], t[1]) + t[2], x + CW / 2, y + CH / 2 + 5, CW - 30); });
      var map = new T.CanvasTexture(c); map.encoding = T.sRGBEncoding; map.anisotropy = 8;
      lab = {
        // ป้ายบนหลังคา: อักษรใหญ่ · ช่องที่มีเมล็ด = กรอบเขียว + "n Lot" + ระดับที่มีของ
        tops: function (info) {
          BAYS.forEach(function (L, i) {
            var r = bayCell(i), x = r[0], y = r[1], f = info[L];
            g.clearRect(x, y, CW, CW); card(x, y, CW, f ? '#16a34a' : '#ffc814');
            if (f) { g.fillStyle = '#e8f7ee'; g.fillRect(x + 9, y + 9, CW - 18, CW - 18); g.fillStyle = '#0b3d1f'; }
            g.font = '700 ' + (f ? 150 : 190) + 'px Arial,sans-serif'; g.fillText(L, x + CW / 2, y + (f ? 100 : 136));
            if (f) { g.font = '700 50px "IBM Plex Sans Thai","Noto Sans Thai",Thonburi,Arial,sans-serif'; g.fillText(f.n + ' Lot · ชั้น ' + Object.keys(f.lv).sort().join(','), x + CW / 2, y + 206, CW - 26); }
          });
          map.needsUpdate = true; need = true;
        }
      };
      lab.tops({});
      var mat = new T.MeshBasicMaterial({ map: map, color: '#e9e9e9', toneMapped: false }), grp = new T.Group(); grp.name = 'names'; root.add(grp);
      function sheet(name) {
        var pos = [], uv = [], ix = [];
        return {
          quad: function (cc, rt, up, w, h, px) { var n = pos.length / 3; [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (ab) { var a = ab[0], b = ab[1]; for (var i = 0; i < 3; i++) pos.push(cc[i] + rt[i] * a * w / 2 + up[i] * b * h / 2); uv.push((px[0] + (a + 1) / 2 * px[2]) / 2048, 1 - (px[1] + (1 - b) / 2 * px[3]) / AH); }); ix.push(n, n + 1, n + 2, n, n + 2, n + 3); },
          end: function (m0, o) { var q = new T.BufferGeometry(); q.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); q.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); q.setIndex(ix); var m = new T.Mesh(q, m0); m.name = name; m.renderOrder = o; grp.add(m); }
        };
      }
      var face = sheet('tags'), top = sheet('tops'), Y = levels();
      ALL.forEach(function (t, i) { var q = bayAt(t[0], t[1]); face.quad([q.x + q.d * (P.dep / 2 + .012), Y[t[2] - 1], q.z], [0, 0, -q.d], [0, 1, 0], .2, .1, [i % 8 * CW, (i >> 3) * CH, CW, CH]); });
      BAYS.forEach(function (L, i) { var q = bayCenter(L), k = q.n > 1 ? 1.05 : .72; top.quad([q.x, P.rh + .03, q.z], [1, 0, 0], [0, 0, -1], k, k, bayCell(i)); });
      face.end(mat, 0); var over = mat.clone(); over.depthTest = false; over.transparent = true; top.end(over, 6);
    }

    /* ---------- เครื่องลดความชื้น (ตั้งบนชั้นล่างสุดช่อง C ฝั่งติดผนัง) ---------- */
    function dehumidifier() {
      var q = parse(FIXED.code), at = bayAt(FIXED.row, q.b), Y = levels(), g = new T.Group(), d = at.d;
      var W = .44, H = .62, DP = .34, y0 = Y[0] + .05;
      var body = new T.Mesh(new T.BoxGeometry(DP, H, W), std('#eef1f2', .35, .05)); body.position.y = H / 2;
      var top = new T.Mesh(new T.BoxGeometry(DP * .9, .03, W * .9), std('#2b3236', .4)); top.position.y = H + .012;
      var grille = new T.Mesh(new T.PlaneGeometry(W * .78, H * .45), std('#ffffff', .6, 0, { map: canvasTex(64, 64, function (c) { c.fillStyle = '#c9d0d3'; c.fillRect(0, 0, 64, 64); c.fillStyle = '#7d878c'; for (var i = 2; i < 64; i += 6) c.fillRect(0, i, 64, 3); }) }));
      grille.position.set(d * (DP / 2 + .002), H * .62, 0); grille.rotation.y = d * Math.PI / 2;
      var tank = new T.Mesh(new T.PlaneGeometry(W * .78, H * .26), std('#b9c3c7', .45)); tank.position.set(d * (DP / 2 + .002), H * .2, 0); tank.rotation.y = d * Math.PI / 2;
      var led = new T.Mesh(new T.PlaneGeometry(.05, .02), new T.MeshBasicMaterial({ color: '#38bdf8', toneMapped: false })); led.position.set(d * (DP / 2 + .003), H * .92, W * .28); led.rotation.y = d * Math.PI / 2;
      [body, top, grille, tank, led].forEach(function (o) { o.castShadow = o !== led; o.receiveShadow = true; g.add(o); });
      g.position.set(at.x, y0, at.z); g.name = 'dehum'; root.add(g);
    }

    /* ---------- กล่อง / กระสอบสินค้า ---------- */
    var boxGeo = null, sackGeo = null;
    function clearBoxes() { boxes.forEach(function (b) { root.remove(b.mesh); [].concat(b.mesh.material).forEach(function (m) { m.dispose(); }); }); boxes = []; }
    /** กระสอบวางนอน: ก้นแบนติดชั้น หน้าบนพองตรงกลาง ขอบตะเข็บบาง ปลายสองด้านจีบเล็กน้อย (แกนยาว = แนวชั้น แกน z) */
    function makeSackGeo() {
      var s = new T.BoxGeometry(1, 1, 1, 10, 2, 20), p = s.attributes.position;
      for (var i = 0; i < p.count; i++) {
        var x = p.getX(i), y = p.getY(i), z = p.getZ(i), ex = Math.pow(2 * Math.abs(x), 3), ez = Math.pow(2 * Math.abs(z), 4);
        var f = Math.sqrt(Math.max(0, (1 - ex) * (1 - ez)));
        p.setXYZ(i, x * (1 - .1 * ez), y < 0 ? -.5 + (y + .5) * .2 : -.4 + (y + .4) * (.12 + .88 * f), z);
      }
      s.computeVertexNormals(); return s;
    }
    /** กล่อง / กระสอบ ตามที่เลือกไว้ใน Lot (BOX / SACK) · ยังไม่ได้เลือก = กล่อง */
    function isSack(it) { return String(it.pack || '').toUpperCase() === 'SACK'; }
    function tintOf(it, sack) { return opts.color ? new T.Color(opts.color(it.company)).lerp(new T.Color('#ffffff'), sack ? .86 : .55) : null; }
    function matOf(it, sack) {
      var t = tintOf(it, sack), c = function (x) { x = x.clone(); if (t) x.color = t; return x; };
      return sack ? [M.sack, M.sack, M.sackTop, M.sack, M.sack, M.sack].map(c) : c(M.box);
    }
    function placeBoxes() {
      if (!root) return;
      clearBoxes();
      boxGeo = boxGeo || new T.BoxGeometry(1, 1, 1);
      var by = {}, info = {};
      items.forEach(function (it) {
        var q = parse(it.loc); if (!q) return;
        (by[q.code] = by[q.code] || { q: q, list: [] }).list.push(it);
        var f = info[q.L] || (info[q.L] = { n: 0, lv: {} }); f.n++; f.lv[q.l] = 1;
      });
      if (lab) lab.tops(info);
      var Y = levels();
      Object.keys(by).forEach(function (code) {
        // แบ่งลงแถวชั้นวางของช่องนั้น (แถวหน้าก่อน) แล้ววางชิดกันเต็มความยาวและความลึกของชั้น · เกิน 6 ชิ้นต่อแถว → ซ้อนชั้นที่ 2
        var g = by[code], q = g.q, rows = q.rows.slice().reverse(), list = g.list;
        if (code === FIXED.code && rows.length > 1) rows = rows.filter(function (r) { return r !== FIXED.row; });   // ฝั่งผนังมีเครื่องลดความชื้น
        var nr = Math.min(rows.length, list.length), cnt = [];
        for (var r = 0; r < nr; r++) cnt.push(Math.floor(list.length / nr) + (r < list.length % nr ? 1 : 0));   // จำนวนชิ้นของแต่ละแถว
        var y0 = Y[q.l - 1] + .05, room = q.l < 4 ? Y[q.l] - .05 - y0 - .04 : .5, layers = Math.ceil(cnt[0] / 6);
        var h = Math.min(.42, room * .8 / layers), L = P.bay - .1, dep = P.dep - .06;
        list.forEach(function (it, i) {
          var ri = i % nr, per = Math.min(6, cnt[ri]), slot = L / per, w = slot - .012;
          var at = bayAt(rows[ri], q.b), j = Math.floor(i / nr), k = j % per, stack = Math.floor(j / per), sack = isSack(it);
          var m = new T.Mesh(sack ? (sackGeo = sackGeo || makeSackGeo()) : boxGeo, matOf(it, sack));
          // กระสอบวางนอนแบน (หนาราว 15 ซม.) ซ้อนเป็นตั้ง · กล่องสูงตามที่ว่างของชั้น
          var hh = sack ? Math.min(.16, h * .9) : Math.max(.12, h * (.86 + ((i * 37) % 15) / 100)), step = sack ? hh * .9 : h;
          m.scale.set(dep, hh, w + (sack ? .01 : 0));
          m.position.set(at.x, y0 + stack * step + hh / 2, at.z + L / 2 - slot * (k + .5));
          m.castShadow = m.receiveShadow = true; m.userData.item = it;
          root.add(m); boxes.push({ mesh: m, item: it, code: code });
        });
      });
      R.shadowMap.needsUpdate = true; need = true;
    }
    function highlight(code) {
      var hl = root && root.getObjectByName('hl'); if (!hl) return;
      var q = code && parse(code);
      if (!q) { hl.visible = false; need = true; return; }
      var at = bayCenter(q.L), Y = levels(), y0 = Y[q.l - 1] + .06, y1 = q.l < 4 ? Y[q.l] - .06 : y0 + .45;
      hl.position.set(at.x, (y0 + y1) / 2, at.z); hl.scale.set(P.dep * at.n - .02, y1 - y0, P.bay - .08); hl.visible = true;
      boxes.forEach(function (b) { [].concat(b.mesh.material).forEach(function (m) { m.emissive.set(sel && b.item === sel ? '#ff9800' : '#000000'); m.emissiveIntensity = .55; }); });
      need = true;
    }

    /* ---------- กล้อง / มุมมอง ---------- */
    function inside() { return mode !== 'over' && mode !== 'plan'; }
    function clampMe() { var d = D(), b = .2, pocket = me.z > -(d.start - b); var lim = me.z > -.12 ? .25 : pocket ? P.aisle / 2 + P.dep - b : P.aisle / 2 - b; me.z = Math.min(1, Math.max(-d.len + .35, me.z)); me.x = Math.max(-lim, Math.min(lim, me.x)); }
    function setView(v, jump, target) {
      var d = D(), start = d.start, len = d.len, half = d.half; tween = null;
      if (v === 'over' || v === 'plan') {
        var pl = v === 'plan', asp = view.clientWidth / Math.max(1, view.clientHeight), tan = Math.tan(20 * Math.PI / 180);
        var need1 = pl ? Math.max((len + 1.6) / 2 / tan, (half * 2 + 2.6) / 2 / tan / asp) * 1.12 : Math.max(9.5, (len + 2) / 2 / tan / Math.min(asp * 1.25, 1.02));
        var to = { th: pl ? 0 : .62, ph: pl ? .001 : .82, r: need1 + (pl ? 1 : 0), x: 0, y: pl ? 0 : -.1, z: -len / 2 + (pl ? .55 : .5) };
        if (target) Object.assign(to, { th: target.x < 0 ? -.75 : .75, ph: .95, r: 5.2, x: target.x * .55, y: target.y, z: target.z });
        var from = !inside() && !jump && !calm ? Object.assign({}, orb) : null; mode = v; if (from) tween = { o: orb, from: from, to: to, t: performance.now() }; else Object.assign(orb, to);
      } else {
        var tt = { door: { x: 0, z: .55, yaw: 0, pitch: -.03 }, aisle: { x: 0, z: -(start - .35), yaw: 0, pitch: -.05 }, end: { x: 0, z: -len + .45, yaw: Math.PI, pitch: -.05 } }[v];
        var fr = inside() && !jump && !calm ? Object.assign({}, me) : null; mode = v; if (fr) tween = { o: me, from: fr, to: tt, t: performance.now() }; else Object.assign(me, tt);
      }
      ui();
    }
    function ui() { U.$$('button', nav).forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-v') === mode); }); pad.hidden = !inside(); need = true; }
    function ease(k) { return k * k * (3 - 2 * k); }
    function step(now, dt) {
      if (tween) { var k = Math.min(1, (now - tween.t) / 900), e = ease(k); Object.keys(tween.to).forEach(function (i) { tween.o[i] = tween.from[i] + (tween.to[i] - tween.from[i]) * e; }); if (k === 1) tween = null; need = true; }
      if (inside() && (keys.f || keys.b || keys.l || keys.r || keys.sl || keys.sr)) {
        tween = null; if (mode !== 'free') { mode = 'free'; ui(); }
        me.yaw += ((keys.l ? 1 : 0) - (keys.r ? 1 : 0)) * 1.5 * dt; var v = 1.4 * dt, f = ((keys.f ? 1 : 0) - (keys.b ? 1 : 0)) * v, s = ((keys.sr ? 1 : 0) - (keys.sl ? 1 : 0)) * v;
        me.x += -Math.sin(me.yaw) * f + Math.cos(me.yaw) * s; me.z += -Math.cos(me.yaw) * f - Math.sin(me.yaw) * s; clampMe(); need = true;
      }
    }
    function draw() {
      var w = view.clientWidth, h = view.clientHeight, ins = inside(); if (!w || !h) return;
      cam.fov = ins ? (w / h < .8 ? 74 : 62) : 40; cam.aspect = w / h; cam.updateProjectionMatrix();
      if (ins) { cam.position.set(me.x, 1.55, me.z); cam.rotation.set(me.pitch, me.yaw, 0, 'YXZ'); }
      else { var s = Math.sin(orb.ph); cam.position.set(orb.x + orb.r * s * Math.sin(orb.th), orb.y + orb.r * Math.cos(orb.ph), orb.z + orb.r * s * Math.cos(orb.th)); cam.up.set(0, 1, 0); cam.lookAt(orb.x, orb.y, orb.z); }
      var nm = root.getObjectByName('names'); nm.getObjectByName('tops').visible = !ins;
      R.render(scene, cam);
      // ป้ายลอยเฉพาะกล่องที่เลือก (จำนวน Lot ของแต่ละช่องแสดงบนป้ายอักษรบนหลังคาชั้นแล้ว)
      tagsEl.innerHTML = '';
      var b = sel && boxes.filter(function (x) { return x.item === sel; })[0];
      if (b) {
        var pos = b.mesh.position.clone(); if (ins) pos.y += b.mesh.scale.y / 2 + .06; else { var bc = bayCenter(b.code[0]); pos.set(bc.x, P.rh + .03, bc.z - (bc.n > 1 ? .53 : .37)); }
        var p = pos.project(cam);
        if (p.z < 1 && Math.abs(p.x) < 1.05 && Math.abs(p.y) < 1.05) {
          var el = document.createElement('span'); el.textContent = b.code + ' · Lot ' + (sel.lot || sel.code); tagsEl.appendChild(el);
          var gx = el.offsetWidth / 2 + 6; el.style.transform = 'translate(' + Math.max(gx, Math.min(w - gx, (p.x + 1) / 2 * w)) + 'px,' + Math.max(28, (1 - p.y) / 2 * h) + 'px) translate(-50%,-100%)';
        }
      }
    }

    /* ---------- เลือกกล่อง ---------- */
    var ray = new T.Raycaster(), ptr = new T.Vector2();
    function pickAt(cx, cy) {
      var r = view.getBoundingClientRect(); ptr.set((cx - r.left) / r.width * 2 - 1, -(cy - r.top) / r.height * 2 + 1);
      ray.setFromCamera(ptr, cam);
      var hit = ray.intersectObjects(boxes.map(function (b) { return b.mesh; }), false)[0];
      select(hit ? hit.object.userData.item : null, false);
    }
    function select(it, fly) {
      sel = it || null;
      highlight(sel ? norm(sel.loc) : null);
      if (sel && fly) {
        // ยืนกลางทางเดินตรงช่องนั้น หันหน้าเข้าหาชั้น แล้วก้ม/เงยตามระดับ
        var b = boxes.filter(function (x) { return x.item === sel; })[0];
        if (b) {
          var mp = b.mesh.position, d = D(), z = Math.max(-d.len + .5, Math.min(-.3, bayCenter(b.code[0]).z)), x = 0;
          x = mp.x < 0 ? P.aisle / 2 - .22 : -(P.aisle / 2 - .22);   // ยืนชิดชั้นฝั่งตรงข้าม → เห็นทั้งช่อง
          if (z > -(d.start - .2)) x = mp.x < 0 ? .1 : -.1;      // ช่อง A / J อยู่ในซอกข้างประตู
          var dist = Math.abs(mp.x - x), to = { x: x, z: z, yaw: mp.x < 0 ? Math.PI / 2 : -Math.PI / 2, pitch: Math.max(-.9, Math.min(.5, Math.atan2(mp.y - b.mesh.scale.y / 2 - .04 - 1.55, dist))) };
          var from = inside() && !calm ? Object.assign({}, me) : null;
          if (!inside()) Object.assign(me, to, { pitch: to.pitch });
          mode = 'free'; tween = from ? { o: me, from: from, to: to, t: performance.now() } : null; if (!from) Object.assign(me, to);
          ui();
        }
      }
      if (opts.onPick) opts.onPick(sel);
      need = true;
    }

    /* ---------- อินพุต ---------- */
    var pts = new Map(), gap0 = 0, moved = 0, downAt = null;
    function zoom(f) { if (inside()) { me.x += -Math.sin(me.yaw) * (1 - f) * 2; me.z += -Math.cos(me.yaw) * (1 - f) * 2; clampMe(); } else orb.r = Math.max(2.5, Math.min(45, orb.r * f)); tween = null; need = true; }
    view.addEventListener('pointerdown', function (e) { pts.set(e.pointerId, [e.clientX, e.clientY]); gap0 = 0; moved = 0; downAt = [e.clientX, e.clientY]; try { view.setPointerCapture(e.pointerId); } catch (x) {} });
    function up(e) { var was = pts.has(e.pointerId); pts.delete(e.pointerId); gap0 = 0; if (was && downAt && moved < 6 && e.type === 'pointerup') pickAt(e.clientX, e.clientY); downAt = null; }
    view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
    view.addEventListener('pointermove', function (e) {
      var p = pts.get(e.pointerId); if (!p) return; var dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
      if (pts.size === 2) { var v = Array.from(pts.values()), g = Math.hypot(v[0][0] - v[1][0], v[0][1] - v[1][1]); if (gap0) zoom(gap0 / g); gap0 = g; return; }
      if (!dx && !dy) return; tween = null;
      if (inside()) { me.yaw += dx * .0042; me.pitch = Math.max(-1.3, Math.min(1.3, me.pitch + dy * .0042)); }
      else { orb.th -= dx * .006; orb.ph = Math.max(.001, Math.min(1.5, orb.ph - dy * .006)); if (mode === 'plan') { mode = 'over'; ui(); } }
      need = true;
    });
    view.addEventListener('wheel', function (e) { if (!e.ctrlKey && document.activeElement !== view) return; e.preventDefault(); zoom(Math.exp(e.deltaY * .0011)); }, { passive: false });
    var KM = { ArrowUp: 'f', KeyW: 'f', ArrowDown: 'b', KeyS: 'b', ArrowLeft: 'l', ArrowRight: 'r', KeyQ: 'l', KeyE: 'r', KeyA: 'sl', KeyD: 'sr' };
    view.addEventListener('keydown', function (e) { var k = KM[e.code]; if (k && inside()) { keys[k] = 1; e.preventDefault(); } });
    view.addEventListener('keyup', function (e) { var k = KM[e.code]; if (k) keys[k] = 0; });
    view.addEventListener('blur', function () { Object.keys(keys).forEach(function (k) { keys[k] = 0; }); });
    U.$$('button', pad).forEach(function (b) { var k = b.getAttribute('data-k'); b.onpointerdown = function (e) { b.setPointerCapture(e.pointerId); keys[k] = 1; }; b.onpointerup = b.onpointercancel = b.onlostpointercapture = function () { keys[k] = 0; }; b.oncontextmenu = function (e) { e.preventDefault(); }; });
    nav.onclick = function (e) { var b = e.target.closest('button'); if (b) setView(b.getAttribute('data-v')); };

    function size() { R.setSize(view.clientWidth, view.clientHeight); need = true; }
    var ro = new ResizeObserver(function () { size(); if (!inside() && !sel) setView(mode, true); });
    build(); size(); setView(view.clientWidth < view.clientHeight * 1.1 ? 'plan' : 'over', true); ro.observe(view);
    var last = performance.now();
    function loop(n) { if (!alive) return; var dt = Math.min(.05, (n - last) / 1000); last = n; step(n, dt); if (need) { need = false; draw(); } raf = requestAnimationFrame(loop); }
    raf = requestAnimationFrame(loop);
    if (location.hostname === 'localhost') window.__r3 = { me: me, orb: orb, set: function (m) { mode = m; tween = null; ui(); }, redraw: function () { need = true; } };   // ใช้ทดสอบในเครื่องเท่านั้น

    return {
      setItems: function (list) { items = list || []; if (sel && items.indexOf(sel) < 0) sel = null; placeBoxes(); highlight(sel ? norm(sel.loc) : null); },
      focus: function (it) { select(it, true); },
      view: function (v) { setView(v); },
      destroy: function () {
        alive = false; cancelAnimationFrame(raf); ro.disconnect();
        scene.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) { [].concat(o.material).forEach(function (m) { if (m.map) m.map.dispose(); m.dispose(); }); } });
        Object.keys(M).forEach(function (k) { if (M[k].map) M[k].map.dispose(); M[k].dispose(); });
        if (scene.environment) scene.environment.dispose();
        R.dispose(); R.forceContextLoss(); host.innerHTML = '';
      }
    };
  }

  /* ---------- ช่องกรอกที่เก็บ + ปุ่มเลือกชั้นจากผังห้อง (ใช้ในหน้ารับเข้า / แก้ไข Lot) ---------- */
  /** HTML ช่องกรอก: พิมพ์ที่เก็บอื่นได้ตามเดิม · ปุ่ม "เลือกชั้น" เปิดผังห้องเก็บเมล็ด */
  function locInput(id, value, list, placeholder, pack) {
    pack = String(pack || '').toUpperCase();
    return '<div class="r3-locin"><input class="input" id="' + id + '" data-shelf' + (list ? ' list="' + list + '"' : '') + ' maxlength="80" autocomplete="off" placeholder="' +
      U.esc(placeholder || 'รหัสชั้น เช่น C2 หรือพิมพ์ที่เก็บอื่น') + '" value="' + U.esc(value || '') + '">' +
      '<button type="button" class="btn" data-shelfpick="' + id + '" title="เลือกชั้นจากผังห้องเก็บรักษาเมล็ด">' + App.icon('layers') + '<span> เลือกชั้น</span></button></div>' +
      // ลักษณะที่วางบนชั้น (ใช้วาดในห้อง 3D) · ค่าเก็บใน hidden input id + 'Pack'
      '<div class="r3-pack" role="radiogroup" aria-label="ลักษณะที่วางบนชั้น"><span class="muted small">วางเป็น</span>' +
      [['BOX', 'กล่อง'], ['SACK', 'กระสอบ']].map(function (o) {
        return '<button type="button" role="radio" data-pack="' + o[0] + '" data-packfor="' + id + 'Pack" aria-checked="' + (pack === o[0]) + '">' + o[1] + '</button>';
      }).join('') + '<input type="hidden" id="' + id + 'Pack" value="' + (pack === 'BOX' || pack === 'SACK' ? pack : '') + '"></div>' +
      '<div class="r3-lochint muted small" data-shelfhint="' + id + '">' + U.esc(describe(value)) + '</div>';
  }
  /** ตั้งปุ่ม กล่อง / กระสอบ ให้ตรงกับค่าใน hidden input (ใช้หลังเติมค่าฟอร์มคืน) */
  function syncPack(scope) {
    U.$$('[data-packfor]', scope || document).forEach(function (b) {
      var h = document.getElementById(b.getAttribute('data-packfor'));
      b.setAttribute('aria-checked', !!h && h.value === b.getAttribute('data-pack'));
    });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-packfor]'); if (!b) return;
    var h = document.getElementById(b.getAttribute('data-packfor')); if (!h) return;
    h.value = b.getAttribute('aria-checked') === 'true' ? '' : b.getAttribute('data-pack');   // กดซ้ำ = ยกเลิกการเลือก
    syncPack(b.parentNode);
  });
  /** ผังห้อง (มองจากด้านบน ประตูอยู่ล่าง) → เลือกช่อง (อักษร) และระดับ · คืนรหัสชั้น เช่น C2 หรือ null */
  function pickShelf(current) {
    var q = parse(current), L = q ? q.L : 'A', l = q ? q.l : 1;
    return new Promise(function (done) {
      var res = null;
      App.ui.modal({
        title: 'เลือกชั้นในห้องเก็บรักษาเมล็ด',
        subtitle: 'มองจากด้านบน · ประตูอยู่ด้านล่าง · ซ้าย A–E / ขวา F–J',
        body: '<div class="r3-pick"><div class="r3-map">' + [5, 4, 3, 2, 1].map(function (bb) {
            return '<button type="button" data-k="' + LEFT[bb - 1] + '"' + (bb === 1 ? ' class="one"' : '') + '>' + LEFT[bb - 1] + '</button>' +
              '<i>' + (bb === 1 ? 'ประตู' : bb === 5 ? 'ท้ายห้อง' : '') + '</i>' +
              '<button type="button" data-k="' + RIGHT[bb - 1] + '"' + (bb === 1 ? ' class="one"' : '') + '>' + RIGHT[bb - 1] + '</button>';
          }).join('') + '</div>' +
          '<div class="small" style="margin:10px 0 4px">ระดับ (นับจากพื้นขึ้นไป)</div><div class="r3-lv">' + [1, 2, 3, 4].map(function (x) { return '<button type="button" data-l="' + x + '">' + x + '</button>'; }).join('') + '</div>' +
          '<div class="r3-pickout"><b class="mono r3-big" id="r3pCode"></b><div class="muted small" id="r3pWhere"></div></div></div>',
        foot: '<button class="btn" data-close>ยกเลิก</button><button class="btn primary" id="r3pOk">' + App.icon('check') + ' ใช้รหัสนี้</button>',
        onOpen: function (m) {
          var $ = function (s) { return m.el.querySelector(s); };
          function sync() {
            var c = L + l;
            U.$$('.r3-map button', m.el).forEach(function (x) { x.setAttribute('aria-pressed', x.getAttribute('data-k') === L); });
            U.$$('.r3-lv button', m.el).forEach(function (x) { x.setAttribute('aria-pressed', +x.getAttribute('data-l') === l); });
            $('#r3pCode').textContent = c; $('#r3pWhere').textContent = describe(c);
          }
          $('.r3-map').onclick = function (e) { var x = e.target.closest('button'); if (!x) return; L = x.getAttribute('data-k'); sync(); };
          $('.r3-lv').onclick = function (e) { var x = e.target.closest('button'); if (!x) return; l = +x.getAttribute('data-l'); sync(); };
          $('#r3pOk').onclick = function () { res = L + l; m.close(true); };
          sync();
        },
        onClose: function () { done(res); }
      });
    });
  }
  // ทุกหน้า: ปุ่มเลือกชั้น + ปรับรหัสที่พิมพ์ให้เป็นรูปแบบมาตรฐาน + คำอธิบายตำแหน่งใต้ช่อง
  function hint(inp) { var h = document.querySelector('[data-shelfhint="' + inp.id + '"]'); if (h) h.textContent = describe(inp.value); }
  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('[data-shelfpick]'); if (!btn) return;
    var inp = document.getElementById(btn.getAttribute('data-shelfpick')); if (!inp) return;
    pickShelf(inp.value).then(function (c) {
      if (!c) return;
      inp.value = c; hint(inp);
      inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true }));
    });
  });
  document.addEventListener('input', function (e) { if (e.target && e.target.hasAttribute && e.target.hasAttribute('data-shelf')) hint(e.target); });
  document.addEventListener('change', function (e) {
    var t = e.target; if (!t || !t.hasAttribute || !t.hasAttribute('data-shelf')) return;
    var c = norm(t.value); if (c && c !== t.value) { t.value = c; t.dispatchEvent(new Event('input', { bubbles: true })); }
    hint(t);
  });

  App.room3d = { load: loadThree, mount: mount, codes: CODES, norm: norm, describe: describe, locInput: locInput, syncPack: syncPack, pickShelf: pickShelf };
})(window.App);
