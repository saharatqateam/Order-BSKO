# สถาปัตยกรรมระบบ และโครงสร้างฐานข้อมูล

## 1. ภาพรวม

```
 ┌──────────────────────────┐   HTTPS POST (text/plain JSON)   ┌───────────────────────────┐   SpreadsheetApp   ┌──────────────────┐
 │ Frontend (GitHub Pages)  │ ───────────────────────────────▶ │ Google Apps Script Web App│ ─────────────────▶ │  Google Sheets   │
 │ HTML/CSS/JS, PWA-ready   │ ◀─────────────────────────────── │  (Backend API)            │ ◀───────────────── │  (Database)      │
 │ Chart.js · html5-qrcode  │        { ok, data | error }      │  LockService · Cache ·    │                    │  Companies …     │
 │ SheetJS · html2pdf       │                                  │  Script Properties (PIN)  │                    │  Transactions    │
 └──────────────────────────┘                                  └───────────────────────────┘                    └──────────────────┘
```

**ทำไมแยก Frontend ไปไว้ที่ GitHub Pages?**
หน้าเว็บที่ Apps Script เสิร์ฟเอง (HtmlService) ถูกครอบด้วย iframe ของ Google ซึ่งไม่อนุญาตให้ใช้กล้อง → สแกน Barcode บนมือถือไม่ได้
GitHub Pages ให้ HTTPS + ใช้กล้องได้เต็มที่ ส่วน Apps Script ทำหน้าที่ API อย่างเดียว (Browser ไม่เคยเข้าถึง Google Sheets โดยตรง)

## 2. Backend modules (`backend/`)

| ไฟล์ | หน้าที่ |
|---|---|
| `Config.gs` | ค่าคงที่ทั้งหมด: Spreadsheet ID, ชื่อชีต, หัวคอลัมน์, บริษัท, ประเภทสินค้า, นโยบาย PIN, ตารางสิทธิ์ (PERMISSIONS) |
| `Db.gs` | ตัวช่วยอ่าน/เขียนชีต, cache แบบแบ่งก้อน, ป้องกัน formula injection, Settings, Audit log |
| `Auth.gs` | ตรวจ PIN (SHA-256 + salt), จำกัดการกรอกผิด, session token, ตรวจสิทธิ์ตาม role |
| `Inventory.gs` | Read model: คำนวณยอดคงเหลือจากธุรกรรม, สถานะสต๊อก, Dashboard, ค้นหาสินค้า, ประวัติ |
| `Transactions.gs` | Write model: Stock In / Out / Reversal / ลงทะเบียน Barcode / แก้ไขข้อมูลสินค้า — ทั้งหมดอยู่ใต้ `LockService` |
| `Reports.gs` | รายงาน 6 ประเภท (แยกบริษัทชัดเจน) |
| `Setup.gs` | `setupDatabase()`, `importFromMaster1()`, `verifyOpeningBalances()` |
| `Main.gs` | `doGet` / `doPost` router — ตอบ JSON รูปแบบเดียวกันทุกคำสั่ง |
| `Tests.gs` | `runAcceptanceTests()` — Test 1–10 บนไฟล์ทดสอบแยก (ไม่กระทบข้อมูลจริง) |

### API (POST body = `{ "action": "...", ...payload }`)

| action | สิทธิ์ | คำอธิบาย |
|---|---|---|
| `ping`, `bootstrap`, `refresh` | Viewer | สถานะระบบ / snapshot ทั้งหมด (สินค้า+ยอด, dashboard, ธุรกรรมล่าสุด) |
| `getProduct`, `findProduct` | Viewer | รายละเอียด+ประวัติ / ค้นหาตรงตัวด้วย Barcode หรือรหัส |
| `getTransactions`, `getTransaction`, `getReport` | Viewer | ประวัติธุรกรรม (filter) / รายงาน |
| `verifyPin`, `checkSession`, `logout` | – | ยืนยัน PIN → token อายุ 30 นาที |
| `stockIn`, `stockOut` | Staff | บันทึกการเคลื่อนไหว (ต้องมี `token`, `requestId`) |
| `reverseTransaction`, `registerBarcode` | Staff | กลับรายการ / ผูก Barcode กับสินค้าที่ยังไม่มี |
| `createProduct` | Staff (`product.create`) | เพิ่มสินค้าใหม่ — รหัสที่ผู้ใช้กรอกเอง (ไม่สร้างอัตโนมัติ) ตรวจซ้ำกับรหัส/Barcode ในบริษัทเดียวกันภายใต้ Lock · Opening Stock = 0 |
| `updateLot` | Staff (`lot.edit`) | แก้ข้อมูลประจำ Lot ในชีต Lots (ไม่กระทบยอด/ประวัติ) · บันทึก Audit `LOT_UPDATED` |
| `updateProduct`, `changePin` | Admin | แก้ Category/Min/Location/Status, เปลี่ยน PIN ร่วม |

## 3. Google Sheets Database

| ชีต | คอลัมน์ | หมายเหตุ |
|---|---|---|
| **Companies** | Company Code · Company Name · Thai Name · Status | BSI, KSI, SPK, OBI |
| **Products** | Company Code · Product Code · Product Name · Category · Unit · Opening Stock · Barcode · Minimum Stock · Location · Status · Created At · Updated At | **Unique key = Company Code + Product Code** · Opening Stock = ยอดตั้งต้น (ไม่ถูกเขียนทับ) · ช่องว่างได้: Category, Barcode, Minimum Stock, Location |
| **Transactions** | Transaction ID · Timestamp · Company Code · Product Code · Transaction Type (IN/OUT) · Quantity · Balance Before · Balance After · Reference No. · Operator · Remark · Product Name · Unit · Request ID · Related Txn ID · Role · Session · Lot No. · Crop / Type · Variety · Received Date · Lot Balance After | **Append-only** — แก้ไขด้วยรายการย้อนกลับที่อ้างอิง Related Txn ID (รายการย้อนกลับใช้ Lot เดิม) · คอลัมน์ Lot เก็บเป็นข้อความ |
| **Lots** | Company Code · Product Code · Lot No. · Crop / Type · Variety · Received Date · Expiry / Retest Date · Germination % · Purity % · Moisture % · Supplier / Source · Storage Location · Note · Created At · Updated At · Updated By | ทะเบียนข้อมูลประจำ Lot (เมล็ดพันธุ์ / ไบโอ) — **เก็บเฉพาะ metadata** ยอดคงเหลือคำนวณจาก Transactions เสมอ · สร้างอัตโนมัติเมื่อรับเข้า Lot ใหม่ (Lot เดิมเติมเฉพาะช่องว่าง) |
| **Settings** | Key · Value · Description | DEFAULT_MIN_STOCK, SESSION_MINUTES, PIN_MAX_ATTEMPTS, PIN_LOCK_MINUTES … |
| **Users** | User ID · Name · Role · Status | เตรียมไว้สำหรับบัญชีรายบุคคลในอนาคต |
| **Categories** | Category Code · Category Name · Thai Name · Status | SEED, BIO, MATERIAL — เพิ่มได้ |
| **Audit_Log** | Timestamp · Event · Role · Client · Detail | PIN ผิด, เข้า/ออก, ลงทะเบียน Barcode, กลับรายการ (ไม่มีการบันทึก PIN) |
| **Import_Issues** | Row In Master1 · Company · Code · Name · Unit · Quantity · Issue · Logged At | ผลตรวจข้อมูลตอนนำเข้า |
| **Master1** | (ของเดิม) บริษัท · รหัส · ชื่อสินค้า · หน่วย · ปริมาณ | แหล่งข้อมูลตั้งต้น — ระบบไม่แก้ไขชีตนี้ |

### หลักการคำนวณยอดคงเหลือ

```
Balance(company, code) = Opening Stock + Σ Quantity(IN) − Σ Quantity(OUT)
```

ทุกครั้งที่บันทึก ระบบทำภายใน `LockService.getScriptLock()`:

1. ตรวจ `Request ID` ซ้ำ (cache + 1,000 แถวล่าสุด) → ถ้าซ้ำคืนผลเดิม ไม่บันทึกใหม่
2. อ่านยอดสดจากชีต Transactions (ไม่ใช้ cache)
3. OUT: ถ้าจำนวน > ยอดคงเหลือ → ปฏิเสธ (`INSUFFICIENT_STOCK`) — ยอดไม่มีทางติดลบจากระบบ
4. Lot (สินค้า SEED / BIO ต้องมี): IN — Lot เดิมต้องชนิด/สายพันธุ์ตรงกัน (`LOT_MISMATCH`) · OUT — จำนวน > ยอดใน Lot → ปฏิเสธ (`INSUFFICIENT_LOT`)
5. เขียน 1 แถว (บันทึก Balance Before / After และ Lot Balance After) → `flush()` → ล้าง cache

### ยอดคงเหลือแยก Lot

```
LotBalance(company, code, lot) = Σ IN(lot) − Σ OUT(lot)      (lot ว่าง = ยอดยกมา: + Opening Stock)
```

เรียงแบบ FIFO: ยอดยกมาก่อน แล้วตามวันที่รับเข้า — ใช้ในหน้าสินค้า หน้า Stock Out และรายงาน Stock by Lot

## 4. ความปลอดภัย

- PIN ตรวจที่ Backend เท่านั้น เก็บเป็น SHA-256 + salt ใน **Script Properties** (ไม่อยู่ในชีต ไม่ถูกส่งไปหน้าเว็บ ไม่ถูก log)
- กรอกผิด 5 ครั้ง/เครื่อง → ล็อก 15 นาที · ผิดรวม 30 ครั้ง/15 นาทีทุกเครื่อง → ล็อกทั้งระบบ
- Session token สุ่ม 64 hex อายุ 30 นาที เก็บใน `sessionStorage` (ปิดแท็บ = หมดสิทธิ์)
- ข้อความที่ขึ้นต้นด้วย `= + - @` ถูกบันทึกเป็นข้อความ (กัน formula/CSV injection)
- ปุ่มยืนยันถูกปิดระหว่างบันทึก + Request ID ป้องกันการกดซ้ำ/ส่งซ้ำเมื่อเน็ตหลุด

## 5. ขยายในอนาคต

- **บัญชีผู้ใช้รายบุคคล**: เพิ่มคอลัมน์ PIN hash ในชีต Users แล้วให้ `apiVerifyPin_` ค้นหาตาม User ID → role ของคนนั้น (โครง `PERMISSIONS` / `requirePermission_` รองรับแล้ว)
- **ข้อมูลจำนวนมาก (>100,000 ธุรกรรม)**: เพิ่มชีต `Balances` เป็น materialized view ที่อัปเดตภายใน lock เดียวกัน แล้วอ่านยอดจากชีตนั้นแทนการรวมทั้งชีต
- **เพิ่มบริษัท / ประเภทสินค้า**: เพิ่มแถวในชีต Companies / Categories ได้ทันที
