/* Settings — connection, roles & permissions, system info */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon, S = App.store;

  var MATRIX = [
    ['ดู Dashboard / สินค้าคงเหลือ / ค้นหา', 1, 1, 1],
    ['สแกน Barcode', 1, 1, 1],
    ['ดูความเคลื่อนไหวสต๊อก / Export รายงาน', 1, 1, 1],
    ['รับสินค้าเข้า (Stock In)', 0, 1, 1],
    ['ตัดสต๊อก (Stock Out)', 0, 1, 1],
    ['ลงทะเบียน Barcode / กลับรายการ', 0, 1, 1],
    ['แก้ไขรายละเอียดสินค้า (ชนิด รหัส หน่วย Lot No. Minimum Stock)', 0, 1, 1],
    ['เพิ่ม / แก้ไขกิจกรรมในปฏิทิน', 0, 1, 1],
    ['ดูลิงก์ Google Sheets (กรอก PIN ทุกครั้ง)', 0, 1, 1],
    ['เปลี่ยน PIN / ตั้งค่าระบบ', 0, 0, 1]
  ];

  App.pages.settings = {
    title: 'Settings',
    render: function (view) {
      var snap = S.snapshot || {}, url = App.api.url();
      var ck = function (v) { return v ? '<span style="color:var(--success)">' + I('check') + '</span>' : '<span class="muted">–</span>'; };
      view.innerHTML =
        '<div class="page-head"><div><h1>ตั้งค่า</h1><div class="sub">การเชื่อมต่อ สิทธิ์ผู้ใช้งาน และข้อมูลระบบ</div></div></div>' +
        '<div class="grid g-2">' +

        '<div class="card card-pad"><h3 class="card-title">' + I('link') + ' การเชื่อมต่อ Backend</h3>' +
        '<div class="muted small" style="margin:6px 0 14px">URL ของ Google Apps Script Web App (ลงท้ายด้วย /exec) — Browser ไม่เข้าถึง Google Sheets โดยตรง</div>' +
        '<div class="field"><input class="input mono" id="stUrl" value="' + U.esc(url) + '" placeholder="https://script.google.com/macros/s/…/exec"></div>' +
        '<div class="actions" style="margin-top:12px"><button class="btn primary" id="stSave">บันทึกและทดสอบ</button><button class="btn" id="stTest">ทดสอบการเชื่อมต่อ</button>' +
        (APP_CONFIG.API_URL && U.storage.get('apiUrl', '') ? '<button class="btn ghost" id="stReset">ใช้ค่าเริ่มต้น</button>' : '') + '</div>' +
        '<div id="stConn" style="margin-top:12px"></div></div>' +

        '<div class="card card-pad"><h3 class="card-title">' + I('shield') + ' สถานะผู้ใช้งาน</h3>' +
        '<div style="display:flex;align-items:center;gap:14px;margin:16px 0">' +
        '<div class="stat-ic ' + (S.isStaff() ? 'green' : '') + '" style="width:48px;height:48px;border-radius:14px">' + I(S.isStaff() ? 'unlock' : 'user') + '</div>' +
        '<div><div style="font-weight:700;font-size:17px">' + (S.isStaff() ? (S.role() === 'ADMIN' ? 'Admin' : 'Authorized Staff') : 'Viewer') + '</div>' +
        '<div class="muted small">' + (S.isStaff() ? 'Session หมดอายุ ' + U.time(new Date(S.session.expiresAt).toISOString()) + ' น.' : 'ดูข้อมูลได้ทั้งหมด · ทำรายการต้องกรอก PIN') + '</div></div>' +
        '<div style="margin-left:auto">' + (S.isStaff() ? '<button class="btn" id="stLogout">' + I('logout') + ' ออกจากโหมดทำรายการ</button>' : '<button class="btn primary" id="stLogin">' + I('unlock') + ' กรอก PIN</button>') + '</div></div>' +
        '<div class="field" style="margin-top:4px"><label for="stOp">ชื่อผู้ดำเนินการเริ่มต้นบนเครื่องนี้</label><input class="input" id="stOp" value="' + U.esc(S.operator()) + '" placeholder="ชื่อ-นามสกุล" maxlength="100"></div></div>' +
        '</div>' +

        '<div class="section-title">User Roles & Permissions</div>' +
        '<div class="card"><div class="table-wrap"><table class="t"><thead><tr><th>สิทธิ์การใช้งาน</th><th style="text-align:center">VIEWER</th><th style="text-align:center">AUTHORIZED STAFF<div class="muted small" style="font-weight:500">PIN ร่วม</div></th><th style="text-align:center">ADMIN<div class="muted small" style="font-weight:500">Admin PIN</div></th></tr></thead><tbody>' +
        MATRIX.map(function (r) { return '<tr><td>' + r[0] + '</td><td style="text-align:center">' + ck(r[1]) + '</td><td style="text-align:center">' + ck(r[2]) + '</td><td style="text-align:center">' + ck(r[3]) + '</td></tr>'; }).join('') +
        '</tbody></table></div><div class="t-foot">PIN ตรวจสอบที่ Backend เท่านั้น · กรอกผิดเกิน 5 ครั้ง ล็อก 15 นาที · โครงสร้างรองรับบัญชีผู้ใช้รายบุคคลในชีต Users ในอนาคต</div></div>' +

        (S.can('settings.edit') ? '<div class="section-title">เปลี่ยน PIN ร่วมของพนักงาน (Admin)</div><div class="card card-pad"><div class="form-grid"><div class="field"><label>PIN ใหม่ (4–12 หลัก)</label><input class="input" id="stPin1" type="password" inputmode="numeric" maxlength="12" autocomplete="new-password"></div>' +
          '<div class="field"><label>ยืนยัน PIN ใหม่</label><input class="input" id="stPin2" type="password" inputmode="numeric" maxlength="12" autocomplete="new-password"></div></div>' +
          '<button class="btn primary" id="stPinSave" style="margin-top:14px">เปลี่ยน PIN</button></div>' : '') +

        '<div class="section-title">ลิงก์ Google Sheets (ข้อมูลหลังบ้าน)</div>' +
        '<div class="card card-pad" id="stSheets"></div>' +

        '<div class="section-title">ข้อมูลระบบ</div>' +
        '<div class="grid g-4">' +
        info('สินค้าทั้งหมด', U.int((snap.products || []).length) + ' รายการ') +
        info('รายการรับเข้า-ตัดออกทั้งหมด', U.int(snap.txnTotal || 0) + ' รายการ') +
        info('ปัญหาจากการนำเข้า', U.int(snap.importIssues || 0) + ' รายการ', snap.importIssues ? 'ดูชีต Import_Issues ใน Google Sheets' : 'ไม่มี') +
        info('เวอร์ชัน', (snap.settings && snap.settings.appVersion || '-') + (App.api.isLocal() ? ' · LOCAL TEST' : ''), 'ข้อมูล ณ ' + U.dateTime(snap.generatedAt)) +
        '</div>' +
        '<div class="card card-pad" style="margin-top:16px"><h3 class="card-title">ประเภทสินค้า</h3><div class="actions" style="margin-top:12px">' +
        S.categories().map(function (c) { return '<span class="pill neutral nodot">' + U.esc(c.code + ' · ' + c.thaiName) + '</span>'; }).join('') +
        '</div><div class="muted small" style="margin-top:10px">เพิ่มประเภทใหม่ได้ที่ชีต Categories แล้วกด “รีเฟรชข้อมูล”</div>' +
        '<div class="actions" style="margin-top:16px"><button class="btn" id="stRefresh">' + I('refresh') + ' รีเฟรชข้อมูลจาก Google Sheets</button></div></div>';

      function info(k, v, sub) { return '<div class="card stat"><div class="stat-top">' + k + '</div><div style="font-size:20px;font-weight:700">' + U.esc(v) + '</div><div class="stat-foot">' + U.esc(sub || '') + '</div></div>'; }

      function test(u) {
        var box = U.$('#stConn', view);
        box.innerHTML = '<div class="alert info"><span class="spinner"></span><div>กำลังทดสอบ…</div></div>';
        return App.api.call('ping', {}).then(function (r) {
          box.innerHTML = '<div class="alert ok">' + I('check') + '<div>เชื่อมต่อสำเร็จ · ' + U.esc(r.app + ' v' + r.version) + '</div></div>';
          return true;
        }).catch(function (e) { box.innerHTML = '<div class="alert err">' + I('alert') + '<div>' + U.esc(e.message) + '</div></div>'; return false; });
      }

      U.$('#stSave', view).onclick = function () {
        var v = U.$('#stUrl', view).value.trim();
        if (v && v !== 'local' && !/^https:\/\/script\.google(usercontent)?\.com\/.+\/exec$/.test(v)) { App.ui.toast('URL ต้องขึ้นต้นด้วย https://script.google.com/ และลงท้ายด้วย /exec', 'err', 5000); return; }
        U.storage.set('apiUrl', v);
        S.clearSession();
        test().then(function (ok) { if (ok) S.load(true).then(function () { App.ui.toast('บันทึกการเชื่อมต่อแล้ว', 'ok'); }); });
      };
      U.$('#stTest', view).onclick = function () { test(); };
      var rs = U.$('#stReset', view); if (rs) rs.onclick = function () { U.storage.del('apiUrl'); location.reload(); };
      var lo = U.$('#stLogout', view); if (lo) lo.onclick = function () { App.logout(); };
      var li = U.$('#stLogin', view); if (li) li.onclick = function () { App.ui.pin(); };
      U.$('#stOp', view).onchange = function () { S.operator(this.value.trim()); App.ui.toast('บันทึกชื่อผู้ดำเนินการแล้ว', 'ok'); };
      U.$('#stRefresh', view).onclick = function () {
        var b = this; App.ui.btnBusy(b, true, 'กำลังโหลด…');
        S.load(true).then(function () { App.ui.toast('รีเฟรชข้อมูลแล้ว', 'ok'); }).catch(function (e) { App.ui.toast(e.message, 'err'); App.ui.btnBusy(b, false); });
      };
      var ps = U.$('#stPinSave', view);
      if (ps) ps.onclick = function () {
        var a = U.$('#stPin1', view).value, b = U.$('#stPin2', view).value;
        if (!/^\d{4,12}$/.test(a)) return App.ui.toast('PIN ต้องเป็นตัวเลข 4–12 หลัก', 'warn');
        if (a !== b) return App.ui.toast('PIN ทั้งสองช่องไม่ตรงกัน', 'warn');
        App.ui.btnBusy(ps, true);
        App.api.call('changePin', { token: S.token(), newPin: a }).then(function () {
          U.$('#stPin1', view).value = ''; U.$('#stPin2', view).value = '';
          App.ui.toast('เปลี่ยน PIN เรียบร้อย — แจ้งพนักงานผู้มีสิทธิ์', 'ok');
        }).catch(function (e) { App.ui.toast(e.message, 'err'); }).finally(function () { App.ui.btnBusy(ps, false); });
      };
      /* ลิงก์ชีต: กรอก PIN ทุกครั้ง (ตรวจที่ Backend · นับครั้งผิด) · แสดงเฉพาะในหน้านี้ ไม่เก็บลงเครื่อง · ออกจากหน้า = ซ่อน */
      var shBox = U.$('#stSheets', view);
      function sheetsLocked() {
        shBox.innerHTML = '<div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><div class="grow" style="min-width:220px">' +
          '<b>' + I('lock') + ' ลิงก์ชีตทุกไฟล์ที่ระบบดึงข้อมูลมาใช้</b><div class="muted small" style="margin-top:4px">สำหรับ Staff — ต้องกรอก PIN ทุกครั้งจึงจะแสดงลิงก์ · การเปิดไฟล์ยังต้องมีสิทธิ์ในบัญชี Google ของผู้ใช้ · บันทึกผู้ขอและเวลาใน Audit Log</div></div>' +
          '<button class="btn primary" id="stShOpen">' + I('lock') + ' กรอก PIN เพื่อแสดงลิงก์</button></div>';
        U.$('#stShOpen', shBox).onclick = function () {
          App.ui.pin('แสดงลิงก์ Google Sheets', {
            title: 'กรอก PIN เพื่อดูลิงก์ชีต',
            submit: function (pin) { return App.api.call('sheetLinks', { pin: pin, clientId: S.getClientId(), operator: S.operator() }); }
          }).then(function (r) { if (r && r.links && view.isConnected) sheetsShow(r.links); });
        };
      }
      function sheetsShow(links) {
        shBox.innerHTML = '<div class="sh-links">' + links.map(function (l) {
          return '<a class="sh-link" href="' + U.esc(l.url) + '" target="_blank" rel="noopener noreferrer">' + I('external') +
            '<div class="grow"><b>' + U.esc(l.name) + '</b><div class="muted small">' + U.esc(l.desc || '') + '</div></div></a>';
        }).join('') + '</div><div class="actions" style="margin-top:12px"><button class="btn sm" id="stShHide">' + I('lock') + ' ซ่อนลิงก์</button></div>';
        U.$('#stShHide', shBox).onclick = sheetsLocked;
      }
      sheetsLocked();

      return S.on('session', function () { App.refreshView(); });
    }
  };
})(window.App);
