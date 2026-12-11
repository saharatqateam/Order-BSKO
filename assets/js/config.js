/**
 * Frontend configuration
 * API_URL = URL ของ Google Apps Script Web App (ลงท้ายด้วย /exec)
 *   - ใส่ค่าที่นี่ก่อน push ขึ้น GitHub หรือ
 *   - ตั้งค่าภายหลังได้จากหน้า Settings (เก็บใน browser เครื่องนั้น)
 *   - "local" = โหมดทดสอบในเครื่อง (รัน backend จริงบนฐานข้อมูลจำลองใน browser)
 */
window.APP_CONFIG = {
  API_URL: 'https://script.google.com/macros/s/AKfycbw02C96oA7Mzt7Czi1_5ZfrPdWItzzGEEq9DM6Qu6IjVXKa9xT-JRGyVQ3JbpKwlAgp5g/exec',
  // ระบบกระจายงานแพ็กสินค้า (Apps Script แยก — ชีตงาน/พนักงาน/รูปหลักฐานของตัวเอง)
  DISPATCH_API_URL: 'https://script.google.com/macros/s/AKfycbxrDC4zEuhnSfuuXTq3t4gWaR-Grzug4KAEeu6CNmuu9PLmCxaMESdBPxnRKTciuGrz/exec',
  APP_NAME: 'BSKO Warehouse',
  TIMEZONE: 'Asia/Bangkok',
  REQUEST_TIMEOUT_MS: 45000,
  AUTO_REFRESH_SECONDS: 120,
  LIBS: {
    // BarcodeDetector polyfill (zxing-cpp WebAssembly) — ใช้เมื่อเบราว์เซอร์ไม่มี BarcodeDetector ในตัว (เช่น iPhone Safari)
    scanner: 'https://cdn.jsdelivr.net/npm/barcode-detector@3.2.4/dist/iife/index.js',
    xlsx: 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',
    html2pdf: 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js'
  },
  // สีหลักจากโลโก้แต่ละบริษัท
  COMPANY_COLORS: { BSI: '#6CBF3F', KSI: '#E9781E', SPK: '#0B5A3A', OBI: '#0596CF', SMP: '#9333EA', PAR: '#B45309' },
  COMPANY_LOGOS: { BSI: 'assets/img/logos/bsi.png', KSI: 'assets/img/logos/ksi.png', SPK: 'assets/img/logos/spk.png', OBI: 'assets/img/logos/obi.png' },
  // ประเภทสินค้าที่ต้องระบุ ชนิด / สายพันธุ์ / Lot No. เมื่อรับเข้า (ต้องตรงกับ Backend)
  LOT_CATEGORIES: ['SEED', 'BIO'],
  // พนักงานฝ่ายขาย (ค่าสำรอง — ใช้ค่าจาก Backend เป็นหลัก ต้องตรงกับ CONFIG.SALES_PEOPLE)
  SALES_PEOPLE: ['คุณอิศระพงษ์', 'คุณเฉลิมชัย', 'คุณผกามาศ', 'คุณอัครเดช', 'คุณศิริชัย', 'คุณชาติประชา', 'คุณเพ็ญวิภา'],
  // ประเภทเอกสาร / วัตถุประสงค์ (ค่าสำรอง — ใช้ค่าจาก Backend เป็นหลัก ต้องตรงกับ CONFIG.DOC_TYPES)
  DOC_TYPES: [
    { code: 'HP', name: 'ซื้อเงินสด', dirs: ['IN', 'OUT'], partner: 'SUPPLIER' },
    { code: 'RR', name: 'ซื้อเชื่อในไทย', dirs: ['IN', 'OUT'], partner: 'SUPPLIER' },
    { code: 'RI', name: 'ซื้อเชื่อต่างประเทศ', dirs: ['IN', 'OUT'], partner: 'SUPPLIER' },
    { code: 'HS', name: 'ขายเงินสด', dirs: ['OUT'], partner: 'CUSTOMER' },
    { code: 'IV', name: 'ขายเงินเชื่อ', dirs: ['OUT'], partner: 'CUSTOMER' },
    { code: 'IN', name: 'ขายเชื่อต่างประเทศ', dirs: ['OUT'], partner: 'CUSTOMER' },
    { code: 'PD', name: 'เบิกเพื่อผลิต', dirs: ['OUT'], partner: '' },
    { code: 'PI', name: 'เบิกเพื่อขาย', dirs: ['OUT'], partner: '' },
    { code: 'OU', name: 'เบิกใช้ภายใน / กรมศุล', dirs: ['OUT'], partner: '' },
    { code: 'XS', name: 'เบิกตัวอย่างให้ลูกค้า', dirs: ['OUT'], partner: 'CUSTOMER' },
    { code: 'ZZ', name: 'ตัดสินค้าออก reject', dirs: ['OUT'], partner: '' }
  ]
};
