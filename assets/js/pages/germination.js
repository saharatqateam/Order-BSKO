/* ความงอก — ฝัง Germ App (Germination Database, Apps Script Web App แยก) ไว้ในระบบ
   ข้อมูลอ่านจาก Google Sheet ของ Germ App โดยตรง (ระบบนี้ไม่ได้แก้ไขข้อมูลใด ๆ) */
(function (App) {
  'use strict';
  var U = App.util, I = App.icon;

  App.pages.germination = {
    title: 'ความงอก',
    render: function (view) {
      var url = APP_CONFIG.GERM_APP_URL;
      view.innerHTML =
        '<div class="germ-page">' +
        '<div class="germ-head">' +
        '<div class="germ-t">' + I('sprout') + '<div><h1>ความงอก</h1><div class="muted small">ฐานข้อมูลผลตรวจความงอกเมล็ดพันธุ์ · Germ App</div></div></div>' +
        '<div class="germ-acts">' +
        '<button class="btn sm" id="gReload" title="โหลดข้อมูลใหม่">' + I('refresh') + '<span class="hide-s"> รีเฟรช</span></button>' +
        '<a class="btn sm" href="' + U.esc(url) + '" target="_blank" rel="noopener" title="เปิดเต็มหน้าจอในแท็บใหม่">' + I('external') + '<span class="hide-s"> เปิดแท็บใหม่</span></a>' +
        '</div></div>' +
        '<div class="germ-frame card">' +
        '<div class="germ-load" id="gLoad"><span class="spinner"></span><div>กำลังโหลดข้อมูลความงอก…</div></div>' +
        '<iframe id="gFrame" title="Germination Database" src="' + U.esc(url) + '" loading="eager" referrerpolicy="no-referrer-when-downgrade" allow="clipboard-write"></iframe>' +
        '</div></div>';

      var frame = U.$('#gFrame', view), load = U.$('#gLoad', view);
      var slow = setTimeout(function () {
        if (!load.classList.contains('hidden')) load.innerHTML = '<span class="spinner"></span><div>ใช้เวลานานกว่าปกติ… หากไม่แสดง กด <b>เปิดแท็บใหม่</b> (อาจต้องลงชื่อเข้าใช้ Google)</div>';
      }, 15000);
      frame.onload = function () { clearTimeout(slow); load.classList.add('hidden'); };
      U.$('#gReload', view).onclick = function () {
        load.classList.remove('hidden');
        load.innerHTML = '<span class="spinner"></span><div>กำลังโหลดข้อมูลความงอก…</div>';
        frame.src = url + (url.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now();
      };
      return function () { clearTimeout(slow); };
    }
  };
})(window.App);
