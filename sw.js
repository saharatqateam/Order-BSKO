/* BSKO Warehouse — Service Worker สำหรับแจ้งเตือนงานแพ็ก (Web Push) เท่านั้น
   ไม่เก็บไฟล์เว็บไว้ในเครื่อง (ไม่มี fetch handler) — หน้าเว็บจึงได้เวอร์ชันล่าสุดเสมอ
   การแจ้งเตือนมาแบบไม่มีเนื้อหา แล้วมารับข้อความจากระบบกระจายงานด้วยรหัสลับประจำเครื่อง */
'use strict';
var CFG_CACHE = 'bsko-push';
var CFG_KEY = '__push_cfg';

self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

function readCfg() {
  return caches.open(CFG_CACHE)
    .then(function (c) { return c.match(new URL(CFG_KEY, self.registration.scope).href); })
    .then(function (r) { return r ? r.json() : null; })
    .catch(function () { return null; });
}

function peek(cfg) {
  if (!cfg || !cfg.api || !cfg.sid || !cfg.k) return Promise.resolve(null);
  var ctrl = new AbortController();
  var t = setTimeout(function () { ctrl.abort(); }, 15000);
  return fetch(cfg.api, {
    method: 'POST', redirect: 'follow', signal: ctrl.signal,
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'pushPeek', payload: { sid: cfg.sid, k: cfg.k } })
  }).then(function (r) { return r.json(); })
    .then(function (j) { clearTimeout(t); return j && j.ok ? j.data : null; })
    .catch(function () { clearTimeout(t); return null; });
}

self.addEventListener('push', function (e) {
  e.waitUntil(readCfg().then(function (cfg) {
    var direct = null;
    try { direct = e.data ? e.data.json() : null; } catch (x) { direct = null; }
    return (direct ? Promise.resolve(direct) : peek(cfg)).then(function (m) {
      m = m || { title: 'มีการแจ้งเตือนใหม่จากงานแพ็กสินค้า', body: 'แตะเพื่อเปิดดูงาน' };
      var body = m.body || '';
      if (m.more) body += (body ? '\n' : '') + '+ อีก ' + m.more + ' รายการ';
      return self.registration.showNotification(m.title || 'งานแพ็กสินค้า', {
        body: body,
        icon: 'assets/img/brand/icon-192.png',
        badge: 'assets/img/brand/favicon-64.png',
        tag: 'bsko-' + (m.id || Date.now()),
        renotify: true,
        vibrate: [180, 80, 180],
        data: { url: m.url || '#/dispatch-tasks' }
      });
    });
  }));
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var hash = (e.notification.data && e.notification.data.url) || '#/dispatch-tasks';
  var scope = self.registration.scope;
  var target = scope + (hash.charAt(0) === '#' ? hash : '#/dispatch-tasks');
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.url.indexOf(scope) === 0 && 'focus' in c) {
        c.postMessage({ type: 'push-open', url: hash });
        return c.focus();
      }
    }
    return self.clients.openWindow(target);
  }));
});

/* เบราว์เซอร์เปลี่ยนการสมัครเอง (ไม่บ่อย) — ให้หน้าเว็บสมัครใหม่ตอนเปิดครั้งถัดไป */
self.addEventListener('pushsubscriptionchange', function () {
  return caches.open(CFG_CACHE).then(function (c) { return c.delete(new URL(CFG_KEY, self.registration.scope).href); });
});
