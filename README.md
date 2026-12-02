# BSKO Inventory — Multi-Company Inventory Management System

ระบบบริหารคลังสินค้า 4 บริษัท (BSI · KSI · SPK · OBI) — Google Sheets เป็นฐานข้อมูล, Google Apps Script เป็น Backend, Frontend บน GitHub Pages

**Live:** https://saharatqateam.github.io/Order-BSKO/

## ความสามารถหลัก

- **Dashboard** — การ์ดสรุป, ภาพรวมรายบริษัท, กราฟรับเข้า/ตัดออก 7 วัน, แนวโน้ม 30 วัน, สัดส่วนตามบริษัทและประเภท
- **Inventory** — ค้นหาแบบ Instant (รหัส/ชื่อ/Barcode), กรอง, เรียง, Export CSV/Excel, ประวัติรายสินค้า
- **Stock In / Stock Out** — 3 ขั้นตอน, ยืนยันก่อนบันทึก, PIN ตรวจที่ Backend, ห้ามตัดเกินยอด, กันบันทึกซ้ำ
- **Barcode Scanner** — กล้องมือถือผ่านเบราว์เซอร์ (iPhone/Android), Code 128 · EAN-13 · EAN-8 · QR, ลงทะเบียน Barcode
- **Transactions** — Append-only, กลับรายการแบบอ้างอิงรายการเดิม
- **Reports** — 6 รายงาน × Excel / CSV / PDF แยกบริษัท
- **Roles** — Viewer · Authorized Staff (PIN) · Admin (รองรับบัญชีรายบุคคลในอนาคต)

## โครงสร้าง

```
index.html, manifest.webmanifest   Frontend (GitHub Pages root)
assets/css/app.css                 Design system
assets/js/core/                    api, store, ui, exporter, icons, util
assets/js/pages/                   dashboard, inventory, product, movement, scanner, transactions, reports, settings
assets/js/config.js                ← ใส่ Web App URL ที่นี่
backend/*.gs, appsscript.json      Google Apps Script (คัดลอกไปวางในโปรเจกต์ Apps Script)
docs/                              คู่มือ
tests/                             Local test harness (รัน backend จริงบน Sheets จำลอง)
tools/serve.ps1                    Static server สำหรับทดสอบในเครื่อง
```

## เริ่มต้น

1. [docs/INSTALL.md](docs/INSTALL.md) — ติดตั้ง Backend, Deploy Web App, เปิด GitHub Pages
2. [docs/IMPORT.md](docs/IMPORT.md) — นำเข้าสินค้าชุดแรกจาก Master1
3. [docs/USER_GUIDE.md](docs/USER_GUIDE.md) — คู่มือ Viewer และ Authorized Staff
4. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — สถาปัตยกรรม, API, โครงสร้างชีต, ความปลอดภัย

## การทดสอบ

- **ใน Apps Script**: รัน `runAcceptanceTests()` (ทำบนไฟล์สำเนา ไม่กระทบข้อมูลจริง)
- **ในเครื่อง**: `powershell -ExecutionPolicy Bypass -File tools\serve.ps1` แล้วเปิด `http://localhost:8765/tests/run-tests.html`
