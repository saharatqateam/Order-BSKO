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
  COMPANY_COLORS: { BSI: '#2E3192', KSI: '#E9781E', SPK: '#0B5A3A', OBI: '#0596CF' },
  COMPANY_LOGOS: { BSI: 'assets/img/logos/bsi.png', KSI: 'assets/img/logos/ksi.png', SPK: 'assets/img/logos/spk.png', OBI: 'assets/img/logos/obi.png' },
  // ประเภทสินค้าที่ต้องระบุ ชนิด / สายพันธุ์ / Lot No. เมื่อรับเข้า (ต้องตรงกับ Backend)
  LOT_CATEGORIES: ['SEED', 'BIO'],
  STOCK_OUT_PURPOSES: ['เบิกขาย / ส่งลูกค้า', 'เบิกใช้ภายใน', 'ส่งตัวอย่าง', 'แปลงทดลอง / R&D', 'สินค้าเสียหาย / หมดอายุ', 'โอนย้ายคลัง', 'อื่น ๆ']
};
