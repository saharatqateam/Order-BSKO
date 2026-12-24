/**
 * Authentication & authorisation
 * - PIN ถูกเก็บเป็น SHA-256 + salt ใน Script Properties (ไม่อยู่ในชีต, ไม่ถูกส่งกลับไปที่ Browser)
 * - ตรวจสอบ PIN ฝั่ง Backend เท่านั้น
 * - จำกัดจำนวนครั้งที่กรอกผิด (ต่อเครื่อง และรวมทั้งระบบ)
 * - เมื่อผ่าน ระบบออก session token อายุจำกัด (เก็บใน CacheService)
 */

function sha256Hex_(text) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  var out = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = (bytes[i] + 256) % 256;
    out += (b < 16 ? '0' : '') + b.toString(16);
  }
  return out;
}

function safeEqual_(a, b) {
  a = String(a); b = String(b);
  var diff = a.length ^ b.length;
  for (var i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function newSalt_() { return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''); }

/** บันทึก PIN แบบ hash ลง Script Properties. role = 'STAFF' | 'ADMIN' */
function storePin_(role, pin) {
  pin = String(pin == null ? '' : pin).trim();
  if (!/^\d{4,12}$/.test(pin)) throw appError_('INVALID_PIN_FORMAT', 'PIN ต้องเป็นตัวเลข 4–12 หลัก');
  var salt = newSalt_();
  props_().setProperties({
    ['PIN_SALT_' + role]: salt,
    ['PIN_HASH_' + role]: sha256Hex_(salt + ':' + pin)
  });
}

function pinMatches_(role, pin) {
  var p = props_();
  var salt = p.getProperty('PIN_SALT_' + role), hash = p.getProperty('PIN_HASH_' + role);
  if (!salt || !hash) return false;
  return safeEqual_(sha256Hex_(salt + ':' + pin), hash);
}

function clientId_(p) {
  var c = str_(p.clientId).replace(/[^A-Za-z0-9\-]/g, '');
  return c ? c.substr(0, 64) : 'anonymous';
}

/**
 * ตรวจ PIN หนึ่งครั้ง (นับครั้งที่ผิด + ล็อก ตามนโยบายเดียวกับการเข้าสู่ระบบ) → คืน role ที่ตรง หรือ throw
 * roles: role ที่ยอมรับ ตามลำดับ (ค่าเริ่มต้น ADMIN, STAFF) · ['CERT'] = รหัสออกใบรับรองเท่านั้น
 * PIN ไม่ถูกบันทึกลง Log ใด ๆ
 */
function checkPinAttempt_(p, roles) {
  roles = roles || ['ADMIN', 'STAFF'];
  var client = clientId_(p);
  var cache = cache_();
  var maxAttempts = settingNum_('PIN_MAX_ATTEMPTS', CONFIG.PIN_MAX_ATTEMPTS);
  var lockMin = settingNum_('PIN_LOCK_MINUTES', CONFIG.PIN_LOCK_MINUTES);
  var globalMax = settingNum_('PIN_GLOBAL_MAX', CONFIG.PIN_GLOBAL_MAX);

  var lockedUntil = Number(cache.get('pinlock_' + client) || cache.get('pinlock_global') || 0);
  if (lockedUntil > Date.now()) {
    throw appError_('PIN_LOCKED', 'กรอก PIN ผิดเกินจำนวนที่กำหนด กรุณารอ ' +
      Math.ceil((lockedUntil - Date.now()) / 60000) + ' นาที', { lockedUntil: lockedUntil });
  }

  var pin = String(p.pin == null ? '' : p.pin).trim();
  var role = null;
  if (/^\d{4,12}$/.test(pin)) {
    for (var i = 0; i < roles.length && !role; i++) if (pinMatches_(roles[i], pin)) role = roles[i];
  }

  if (!role) {
    var fails = Number(cache.get('pinfail_' + client) || 0) + 1;
    var gfails = Number(cache.get('pinfail_global') || 0) + 1;
    cache.put('pinfail_' + client, String(fails), lockMin * 60);
    cache.put('pinfail_global', String(gfails), 15 * 60);
    var remaining = Math.max(0, maxAttempts - fails);
    if (fails >= maxAttempts) cache.put('pinlock_' + client, String(Date.now() + lockMin * 60000), lockMin * 60);
    if (gfails >= globalMax) cache.put('pinlock_global', String(Date.now() + lockMin * 60000), lockMin * 60);
    audit_('PIN_FAILED', '', client, 'attempt ' + fails + '/' + maxAttempts);
    if (remaining === 0) throw appError_('PIN_LOCKED', 'กรอก PIN ผิดครบ ' + maxAttempts + ' ครั้ง ระบบล็อก ' + lockMin + ' นาที');
    throw appError_('PIN_INVALID', 'PIN ไม่ถูกต้อง (เหลือ ' + remaining + ' ครั้ง)', { remaining: remaining });
  }

  cache.remove('pinfail_' + client);
  return role;
}

/** action: verifyPin {pin, clientId} -> {token, role, expiresAt} */
function apiVerifyPin_(p) {
  var client = clientId_(p), cache = cache_();
  var role = checkPinAttempt_(p);
  var minutes = role === 'STAFF' ? settingNum_('STAFF_SESSION_MINUTES', CONFIG.STAFF_SESSION_MINUTES) : settingNum_('SESSION_MINUTES', CONFIG.SESSION_MINUTES);
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var expiresAt = Date.now() + minutes * 60000;
  cache.put('sess_' + token, JSON.stringify({ role: role, client: client, expiresAt: expiresAt }), Math.min(21600, minutes * 60));
  audit_('LOGIN', role, client, 'session started');
  return { token: token, role: role, expiresAt: expiresAt, permissions: PERMISSIONS[role] };
}

/** คืน session หรือ null */
function getSession_(token) {
  token = str_(token);
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  var raw = cache_().get('sess_' + token);
  if (!raw) return null;
  var s = JSON.parse(raw);
  if (s.expiresAt < Date.now()) return null;
  s.token = token;
  return s;
}

/** ตรวจสิทธิ์ ถ้าไม่ผ่านจะ throw */
function requirePermission_(p, permission) {
  var s = getSession_(p.token);
  if (!s) throw appError_('AUTH_REQUIRED', 'กรุณายืนยัน PIN ก่อนทำรายการ (Session หมดอายุหรือไม่ถูกต้อง)');
  var perms = PERMISSIONS[s.role] || [];
  if (perms.indexOf(permission) < 0) throw appError_('FORBIDDEN', 'สิทธิ์ ' + s.role + ' ไม่สามารถทำรายการนี้ได้');
  return s;
}

function apiCheckSession_(p) {
  var s = getSession_(p.token);
  if (!s) return { valid: false, role: 'VIEWER', permissions: PERMISSIONS.VIEWER };
  return { valid: true, role: s.role, expiresAt: s.expiresAt, permissions: PERMISSIONS[s.role] };
}

function apiLogout_(p) {
  var s = getSession_(p.token);
  if (s) {
    cache_().remove('sess_' + s.token);
    audit_('LOGOUT', s.role, s.client, 'session ended');
  }
  return { loggedOut: true };
}

/** เปลี่ยน PIN ร่วมของ STAFF (ต้องเป็น ADMIN) */
function apiChangePin_(p) {
  var s = requirePermission_(p, 'settings.edit');
  storePin_('STAFF', p.newPin);
  audit_('PIN_CHANGED', s.role, s.client, 'STAFF PIN changed');
  return { changed: true };
}

/**
 * ออกใบรับรองผลความงอก: {pin, clientId, ref} -> {expiresAt}
 * ตรวจรหัสออกใบรับรอง (PIN_HASH_CERT) ที่ Backend · นับครั้งผิด + ล็อกเหมือน PIN อื่น · ไม่บันทึกรหัสลง Log
 * บันทึกเครื่องที่ทำและเวลาลง Audit Log ทุกครั้ง
 */
var CERT_UNLOCK_MIN_ = 10;
function apiCertUnlock_(p) {
  if (!props_().getProperty('PIN_HASH_CERT')) throw appError_('CERT_PIN_NOT_SET', 'ยังไม่ได้ตั้งรหัสออกใบรับรอง — กรุณาติดต่อผู้ดูแลระบบ');
  var role = checkPinAttempt_(p, ['CERT']);
  audit_('CERT_UNLOCK', role, clientId_(p), 'germination certificate ' + str_(p.ref).substr(0, 80));
  return { expiresAt: Date.now() + CERT_UNLOCK_MIN_ * 60000, minutes: CERT_UNLOCK_MIN_ };
}

/* ======== ฟังก์ชันสำหรับรันจาก Apps Script Editor ======== */

/** ตั้ง / เปลี่ยนรหัสออกใบรับรอง: ใส่เลขใน CERT_PIN แล้วกด Run จากนั้นลบออก (อย่า commit รหัสจริงขึ้น GitHub) */
function setCertPin() {
  var CERT_PIN = '';  // <-- ใส่รหัส 4–12 หลัก แล้วรัน จากนั้นลบออก
  if (!CERT_PIN) throw new Error('กรุณาใส่ค่า CERT_PIN ในฟังก์ชัน setCertPin ก่อนรัน');
  storePin_('CERT', CERT_PIN);
  Logger.log('ตั้งรหัสออกใบรับรองเรียบร้อย — อย่าลืมลบรหัสออกจากโค้ด');
}

/** ตั้ง / เปลี่ยน PIN ร่วมของพนักงาน: ใส่เลขใหม่ใน NEW_PIN แล้วกด Run (เว้นว่าง = กลับเป็นค่าเริ่มต้น 1175) */
function setStaffPin() {
  var NEW_PIN = '';  // <-- ใส่ PIN ใหม่ แล้วรัน จากนั้นลบออก (อย่า commit PIN จริงขึ้น GitHub)
  storePin_('STAFF', NEW_PIN || CONFIG.DEFAULT_PIN);
  Logger.log('ตั้ง STAFF PIN เรียบร้อย');
}

/** ตั้ง Admin PIN: แก้เลขในบรรทัดนี้ก่อนรัน (อย่า commit PIN จริงขึ้น GitHub) */
function setAdminPin() {
  var ADMIN_PIN = '';  // <-- ใส่ PIN ของผู้ดูแลระบบ 6–12 หลัก แล้วรัน จากนั้นลบออก
  if (!ADMIN_PIN) throw new Error('กรุณาใส่ค่า ADMIN_PIN ในฟังก์ชัน setAdminPin ก่อนรัน');
  storePin_('ADMIN', ADMIN_PIN);
  Logger.log('ตั้ง ADMIN PIN เรียบร้อย — อย่าลืมลบ PIN ออกจากโค้ด');
}

/** ปลดล็อกการกรอก PIN ผิดทั้งระบบ */
function resetPinLockouts() {
  cache_().removeAll(['pinlock_global', 'pinfail_global']);
  Logger.log('ปลดล็อก global แล้ว (ล็อกรายเครื่องจะหมดอายุเองภายใน ' + CONFIG.PIN_LOCK_MINUTES + ' นาที)');
}
