# คู่มือการติดตั้งและ Deploy

ใช้เวลาประมาณ 20–30 นาที ไม่ต้องเช่า Hosting

- **ฐานข้อมูล**: Google Sheets ที่มีชีต `Master1` อยู่แล้ว
- **Backend**: Google Apps Script (โปรเจกต์ที่มีอยู่แล้ว)
- **Frontend**: GitHub Pages ของ repo `saharatqateam/Order-BSKO`

---

## ส่วน A — ติดตั้ง Backend (Google Apps Script)

1. เปิดโปรเจกต์ Apps Script ของคุณ (script.google.com)
2. ไปที่ **Project Settings** (ไอคอนเฟือง) → ติ๊ก **Show "appsscript.json" manifest file in editor**
3. กลับไปที่ **Editor** แล้วสร้างไฟล์ Script ตามรายการด้านล่าง (ปุ่ม **+** → **Script**) ตั้งชื่อให้ตรง แล้ว **คัดลอกเนื้อหาจากโฟลเดอร์ `backend/` ไปวางทั้งไฟล์**
   `Config` · `Db` · `Auth` · `Inventory` · `Transactions` · `Reports` · `Setup` · `Main` · `Tests`
   - ถ้ามีไฟล์ `Code.gs` เดิม ให้ลบเนื้อหาเดิมออก (หรือลบไฟล์) เพื่อไม่ให้มีฟังก์ชัน `doGet`/`doPost` ซ้ำ
   - เปิด `appsscript.json` แล้วแทนที่ด้วยเนื้อหาจาก `backend/appsscript.json`
4. ตรวจ `Config.gs` ว่า `SPREADSHEET_ID` ตรงกับ Google Sheets ของคุณ (ค่าเริ่มต้นตั้งไว้ให้แล้ว)
5. เลือกฟังก์ชัน **`setupDatabase`** ในแถบด้านบน → กด **Run** → อนุญาตสิทธิ์ (Review permissions → เลือกบัญชี → Advanced → Go to project → Allow)
   ระบบจะสร้างชีต Companies, Products, Transactions, Settings, Users, Categories, Audit_Log, Import_Issues และตั้ง PIN เริ่มต้น `1175` (เก็บแบบ hash ใน Script Properties)
6. เลือกฟังก์ชัน **`importFromMaster1`** → **Run** — ดูรายละเอียดใน [IMPORT.md](IMPORT.md)
7. (แนะนำ) เลือก **`runAcceptanceTests`** → **Run** → เปิด **Execution log** ควรเห็น `ผ่าน 13/13`
   การทดสอบทำบนไฟล์สำเนาแยก ("BSKO Inventory – Acceptance Test …" ใน Google Drive — ลบทิ้งได้หลังทดสอบ) ข้อมูลจริงไม่ถูกแตะ
8. (แนะนำ) ตั้ง Admin PIN: เปิด `Auth.gs` → ฟังก์ชัน `setAdminPin` ใส่ PIN 6–12 หลักในตัวแปร `ADMIN_PIN` → Run → **ลบเลขออกจากโค้ด**
9. **Deploy**: ปุ่ม **Deploy** → **New deployment** → ⚙ เลือก **Web app**
   - Description: `v1`
   - Execute as: **Me**
   - Who has access: **Anyone**
   - กด **Deploy** → คัดลอก **Web app URL** (ลงท้ายด้วย `/exec`)
10. ทดสอบ: เปิด URL นั้นในเบราว์เซอร์ ควรเห็น `{"ok":true,"data":{"app":"BSKO Inventory",...}}`

> **อัปเดตโค้ด Backend ภายหลัง**: Deploy → **Manage deployments** → ✏️ Edit → Version: **New version** → Deploy (URL เดิมใช้ต่อได้)

---

## ส่วน B — Deploy Frontend บน GitHub Pages

1. แก้ไฟล์ `assets/js/config.js` ใส่ URL จากข้อ A9:
   ```js
   API_URL: 'https://script.google.com/macros/s/XXXXXXXX/exec',
   ```
   (หรือเว้นว่างไว้ แล้วใส่ภายหลังผ่านหน้าจอแรกของเว็บ / หน้า Settings — จะจำไว้ในเครื่องนั้น)
2. อัปโหลดไฟล์ขึ้น repo <https://github.com/saharatqateam/Order-BSKO>
   - **วิธีที่ 1 (เว็บ)**: เปิด repo → **Add file** → **Upload files** → ลากไฟล์/โฟลเดอร์ทั้งหมดในแพ็กเกจ (`index.html`, `manifest.webmanifest`, `.nojekyll`, `assets/`, `backend/`, `docs/`, `tests/`, `tools/`, `README.md`) → **Commit changes**
   - **วิธีที่ 2 (git)**:
     ```powershell
     git clone https://github.com/saharatqateam/Order-BSKO.git
     ```
     คัดลอกไฟล์เข้าโฟลเดอร์ที่ clone แล้ว จากนั้น
     ```powershell
     git add -A; git commit -m "BSKO Inventory v1"; git push
     ```
3. เปิด repo → **Settings** → **Pages** → Source: **Deploy from a branch** → Branch: **main** / **(root)** → **Save**
4. รอ 1–2 นาที เว็บจะอยู่ที่ **https://saharatqateam.github.io/Order-BSKO/**
5. บนมือถือ: เปิดลิงก์ด้วย Safari (iPhone) หรือ Chrome (Android) → เมนูแชร์ → **Add to Home Screen** เพื่อใช้เหมือนแอป

---

## ข้อควรทราบด้านความปลอดภัย

- Web App ตั้งเป็น **Anyone** เพื่อให้ Viewer ดูสต๊อกได้โดยไม่ต้อง login (ตามข้อกำหนด) — ผู้ที่มีลิงก์จะ **ดู** ข้อมูลสต๊อกได้ แต่ **เปลี่ยนแปลงยอดไม่ได้** หากไม่มี PIN
  ถ้าต้องการจำกัดผู้ดู ให้แจ้งเพื่อเพิ่ม "Viewer access key" หรือเปลี่ยนเป็น login ด้วยบัญชี Google ภายในองค์กร
- Repo เป็น **Public** — PIN เริ่มต้น `1175` อยู่ในไฟล์ `backend/Config.gs` ที่ทุกคนเห็นได้ **ควรเปลี่ยน PIN หลังติดตั้ง** (ฟังก์ชัน `setStaffPin` ใส่เลขใหม่ใน `NEW_PIN` → Run → ลบเลขออก หรือ Admin เปลี่ยนจากหน้า Settings) PIN ใหม่จะไม่ปรากฏในโค้ดหรือชีต
- ไฟล์ `tests/fixtures/master1.csv` (ข้อมูลสินค้าจริง) ถูกตั้งค่าใน `.gitignore` ไม่ให้ขึ้น GitHub — ถ้าอัปโหลดผ่านเว็บ อย่าลากโฟลเดอร์ `tests/fixtures/` ขึ้นไป

---

## แก้ปัญหาที่พบบ่อย

| อาการ | วิธีแก้ |
|---|---|
| หน้าเว็บขึ้น "ข้อมูลตอบกลับไม่ถูกต้อง" | Deploy ยังไม่ได้ตั้ง Who has access = **Anyone** หรือใช้ URL `/dev` แทน `/exec` |
| "ไม่พบชีต … กรุณารัน setupDatabase()" | ยังไม่ได้รันข้อ A5 หรือ `SPREADSHEET_ID` ไม่ถูกต้อง |
| แก้โค้ดแล้วเว็บยังเหมือนเดิม | ต้อง Deploy **New version** (ข้อ A ท้าย) |
| กล้องไม่เปิด | ต้องเปิดผ่าน **https://** และกดอนุญาตกล้อง — iPhone: ตั้งค่า › Safari › กล้อง › อนุญาต · Android: แตะแม่กุญแจที่แถบที่อยู่ › สิทธิ์ › กล้อง |
| PIN ถูกล็อก | รอ 15 นาที หรือรันฟังก์ชัน `resetPinLockouts` ใน Apps Script |
| แก้ข้อมูลในชีตโดยตรงแล้วเว็บยังไม่อัปเดต | หน้า Settings → **รีเฟรชข้อมูลจาก Google Sheets** (cache 5 นาที) |

---

## ทดสอบในเครื่อง (ไม่ต้องมี Google)

ต้องการ Windows PowerShell เท่านั้น:

```powershell
powershell -ExecutionPolicy Bypass -File tools\serve.ps1
```

- `http://localhost:8765/tests/run-tests.html` — รัน Backend จริง (`backend/*.gs`) บน Google Sheets จำลองในเบราว์เซอร์ พร้อมข้อมูล Master1 → Test 1–10
- `http://localhost:8765/` → หน้าแรกเลือก **ทดลองโหมด Local** — ใช้งานเว็บทั้งระบบกับฐานข้อมูลจำลอง (รีเฟรชหน้า = ข้อมูลรีเซ็ต)
  ต้องมีไฟล์ `tests/fixtures/master1.csv` (Export ชีต Master1 เป็น CSV)
