/**
 * BSKO Inventory — Configuration
 * ------------------------------------------------------------------
 * แก้ไขค่าในไฟล์นี้เพียงไฟล์เดียวเมื่อย้ายฐานข้อมูลหรือปรับนโยบายระบบ
 */
var CONFIG = {
  APP_NAME: 'BSKO Inventory',
  APP_VERSION: '1.16.2',

  // ประเภทสินค้าที่ต้องระบุ ชนิด / สายพันธุ์ / Lot No. ทุกครั้งที่รับเข้า
  LOT_REQUIRED_CATEGORIES: ['SEED', 'BIO'],

  // Google Sheets ที่ใช้เป็นฐานข้อมูล (ชีต Master1 อยู่ในไฟล์นี้)
  SPREADSHEET_ID: '1nkotoSZ7Vtsy8rAvM2youKiHqYabGNK2Os2Osga5L2Q',
  SOURCE_SHEET: 'Master1',
  // Germination test — Google Sheet ของ Germ App (อ่านอย่างเดียว ชีตแยกตามเดือน)
  GERM_SPREADSHEET_ID: '1dEH9y0MJruaF_Kkl_2V7d_VST3tt7Ghk865wLfIw_ag',
  // ฐานข้อมูลลูกค้า / ผู้จำหน่าย (อ่านอย่างเดียว — ชีตแบบบล็อก: รหัส | ชื่อ | หัวข้อ | ค่า)
  PARTNER_SPREADSHEET_ID: '1l5qMppMhd2rgIoq9_-NfnKSWboRxskHDYMRIBsaQH1g',
  PARTNER_SHEETS: { CUSTOMER: 'รายละเอียดลูกค้า', SUPPLIER: 'รายละเอียดผู้จำหน่าย' },
  // ใบรับเข้าเมล็ดพันธุ์ (Seed Receiving Form) — ใช้ชีตเดียวกับระบบ SEED-RECEIVING เดิม (แท็บ Receiving / Receiving_Items)
  RECEIVING_SPREADSHEET_ID: '1pi7cjZ7tYREWi7DcF3SsptTXVyHn2dPYw3wP_eT3V2Q',
  // ชื่อบริษัทในชีตต้องตรงกับระบบเดิม (เก็บเป็นชื่อเต็ม) — code = รหัสบริษัทของระบบนี้
  RECEIVING_COMPANIES: [
    { code: 'BSI', short: 'พัลซาร์', name: 'บริษัท พัลซาร์ อินเตอร์เนชั่นแนล จำกัด' },
    { code: 'SPK', short: 'สุวรรณ์พิงคาร', name: 'บริษัท สุวรรณ์พิงคาร จำกัด' },
    { code: 'OBI', short: 'ออร์บิ', name: 'บริษัท ออร์บิ ไบโอไซเอนซ์ จำกัด' },
    { code: 'KSI', short: 'เค็งโคโซได', name: 'บริษัท เค็งโคโซได อินเตอร์เนชั่นแนล จำกัด' }
  ],
  RECEIVING_UNITS: ['กิโลกรัม', 'กรัม', 'เมล็ด', 'ซอง'],
  TIMEZONE: 'Asia/Bangkok',

  // PIN เริ่มต้น ใช้ครั้งแรกตอน setupDatabase() เท่านั้น แล้วเก็บเป็น hash ใน Script Properties
  DEFAULT_PIN: '1175',

  // Security policy (ค่าเริ่มต้น — แก้ได้ในชีต Settings)
  PIN_MAX_ATTEMPTS: 5,        // ผิดเกินกี่ครั้งต่อเครื่องจึงล็อก
  PIN_LOCK_MINUTES: 15,       // ล็อกนานกี่นาที
  PIN_GLOBAL_MAX: 30,         // ผิดรวมทุกเครื่องเกินกี่ครั้งใน 15 นาที จึงล็อกทั้งระบบ
  SESSION_MINUTES: 30,        // อายุ session หลังกรอก PIN ถูก
  STAFF_SESSION_MINUTES: 60,  // อายุ session ของ Staff (ทำงานต่อเนื่องในคลังได้นานขึ้น)

  CACHE_SECONDS: 900,         // snapshot cache (ผูกกับ DATA_VERSION — ทุกการทำรายการล้าง cache ทันที)
  LOCK_WAIT_MS: 25000,
  MAX_QTY: 1000000000,
  // รายชื่อพนักงานฝ่ายขาย (เลือกได้ในหน้าตัดสต๊อก · ใช้แยกรายงานตามบุคคล) — ชื่อเดิมที่บันทึกแล้วไม่ถูกแก้ย้อนหลัง
  SALES_PEOPLE: ['คุณอิศระพงษ์', 'คุณเฉลิมชัย', 'คุณผกามาศ', 'คุณอัครเดช', 'คุณศิริชัย', 'คุณชาติประชา', 'คุณเพ็ญวิภา'],
  MAX_ORDER_LINES: 60,        // จำนวนรายการสูงสุดต่อ 1 ออเดอร์ (รับเข้า/ตัดออกหลายรายการ)

  // ประเภทเอกสาร (วัตถุประสงค์) → รหัสเอกสาร = ตัวย่อ + เลขที่ผู้ทำรายการระบุเอง เช่น IV6812001
  // dirs = ใช้ได้กับ OUT (ตัดสต๊อก) / IN (รับเข้า) · partner = ประเภทคู่ค้าที่ใช้กับเอกสารนี้
  // PD + PI ใช้คู่กันในหน้า "แปลงสินค้า (PD-PI)": ตัดสินค้าต้นทาง (PD) แล้วรับเข้าเป็นสินค้าใหม่ (PI)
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
  ],

  SHEETS: {
    COMPANIES: 'Companies',
    PRODUCTS: 'Products',
    TRANSACTIONS: 'Transactions',
    SETTINGS: 'Settings',
    USERS: 'Users',
    CATEGORIES: 'Categories',
    AUDIT: 'Audit_Log',
    ISSUES: 'Import_Issues',
    LOTS: 'Lots',
    ATTACHMENTS: 'Attachments',
    CALENDAR: 'Calendar',
    RENAMES: 'Code_Changes',
    PARTNER_ADDED: 'Partner_Added'
  },

  // ไฟล์แนบ (รูป / เอกสาร) ของออเดอร์รับเข้า–ตัดออก — เก็บใน Google Drive ของเจ้าของสคริปต์ (ไม่แชร์สาธารณะ)
  MAX_ATTACH_BYTES: 10 * 1024 * 1024,
  MAX_ORDER_FILES: 10,
  ATTACH_FOLDER_NAME: 'BSKO Inventory — ไฟล์แนบรับเข้า-ตัดออก',

  HEADERS: {
    Companies: ['Company Code', 'Company Name', 'Thai Name', 'Status'],
    Products: ['Company Code', 'Product Code', 'Product Name', 'Category', 'Unit', 'Opening Stock',
      'Barcode', 'Minimum Stock', 'Location', 'Status', 'Created At', 'Updated At',
      'Crop / Type', 'Variety', 'Parent Role'],   // ข้อมูลพ่อแม่พันธุ์ (บังคับสำหรับบริษัท PAR) · Parent Role = MALE | FEMALE
    Transactions: ['Transaction ID', 'Timestamp', 'Company Code', 'Product Code', 'Transaction Type',
      'Quantity', 'Balance Before', 'Balance After', 'Reference No.', 'Operator', 'Remark',
      'Product Name', 'Unit', 'Request ID', 'Related Txn ID', 'Role', 'Session',
      'Lot No.', 'Crop / Type', 'Variety', 'Received Date', 'Lot Balance After',
      'Doc Type', 'Partner Code', 'Partner Name', 'Sales Person'],
    Settings: ['Key', 'Value', 'Description'],
    Users: ['User ID', 'Name', 'Role', 'Status'],
    Categories: ['Category Code', 'Category Name', 'Thai Name', 'Status'],
    Audit_Log: ['Timestamp', 'Event', 'Role', 'Client', 'Detail'],
    // ปฏิทินกิจกรรม / ตารางทำความสะอาดคลัง (ไม่ลบแถว — ยกเลิกด้วย Status) · Done Dates = วันที่ทำเสร็จแล้ว (คั่นด้วย ,)
    Calendar: ['Event ID', 'Date', 'Title', 'Type', 'Company', 'Repeat', 'Until', 'Note', 'Status',
      'Created At', 'Created By', 'Updated At', 'Updated By', 'Done Dates', 'Color'],
    // ประวัติการเปลี่ยนรหัสสินค้า / Lot No. — ไม่แก้แถวประวัติเดิม ระบบอ่านรหัสเดิมเป็นรหัสใหม่ตามตารางนี้
    // Kind = CODE (Old/New = รหัสสินค้า) | LOT (Product Code = รหัสขณะเปลี่ยน · Old/New = Lot No.)
    Code_Changes: ['Changed At', 'Company Code', 'Kind', 'Product Code', 'Old Value', 'New Value', 'Changed By', 'Role', 'Reason'],
    Import_Issues: ['Row In Master1', 'Company Code', 'Product Code', 'Product Name', 'Unit', 'Quantity', 'Issue', 'Logged At'],
    // ทะเบียน Lot (ข้อมูลประจำ Lot — ไม่ใช่ยอดสต๊อก ยอดคำนวณจาก Transactions เสมอ)
    Lots: ['Company Code', 'Product Code', 'Lot No.', 'Crop / Type', 'Variety', 'Received Date', 'Expiry / Retest Date',
      'Germination %', 'Purity %', 'Moisture %', 'Supplier / Source', 'Storage Location', 'Note', 'Created At', 'Updated At', 'Updated By',
      'Production Date', 'Production Place',   // วันที่ผลิต / สถานที่ผลิต (บังคับเมื่อรับเข้าพ่อแม่พันธุ์ PAR)
      // ค่าที่ Staff แก้ไข (ทับค่าจากประวัติรับเข้าตอนแสดงผล · ประวัติเดิมไม่ถูกแก้) — ว่าง = ใช้ค่าจากประวัติ
      'Edited Crop', 'Edited Variety', 'Edited Received Date',
      'Storage Packaging'],   // ลักษณะที่วางบนชั้น: BOX = กล่อง / SACK = กระสอบ (ใช้วาดในห้องเก็บ 3D)
    // ไฟล์แนบของออเดอร์ (1 แถว = 1 ไฟล์ ผูกกับทุกธุรกรรมในออเดอร์) — ตัวไฟล์อยู่ใน Google Drive
    Attachments: ['File ID', 'Order Request ID', 'Txn IDs', 'Company Code', 'Reference No.', 'Type',
      'File Name', 'Mime Type', 'Size (bytes)', 'Thumbnail', 'Attached At', 'Operator', 'Role'],
    // ลูกค้า / ผู้จำหน่ายที่กรอกใหม่จากหน้ารับเข้า ตัดสต๊อก ใบรับเข้า และออเดอร์งานแพ็ก (Append-only · ไม่แตะชีตรายชื่อเดิม)
    // บันทึกเมื่อชื่อยังไม่มีในชีตรายชื่อ หรือกรอกที่อยู่ที่ต่างจากเดิม · Kind = CUSTOMER | SUPPLIER
    Partner_Added: ['Recorded At', 'Kind', 'Partner Code', 'Partner Name', 'Address', 'Phone', 'Source', 'Company Code', 'Reference', 'Recorded By', 'Role']
  },

  COMPANIES: [
    ['BSI', 'Bhalsar International', 'พัลซาร์ อินเตอร์เนชั่นแนล', 'ACTIVE'],
    ['KSI', 'Kengkosodai International', 'เค็งโคโซได อินเตอร์เนชั่นแนล', 'ACTIVE'],
    ['SPK', 'Suwanphingkarn', 'สุวรรณ์พิงคาร', 'ACTIVE'],
    ['OBI', 'Orbi Bioscience', 'ออร์บิ ไบโอไซเอนซ์', 'ACTIVE'],
    // สต๊อกพิเศษนอกเหนือ 4 บริษัท (เพิ่มลงชีต Companies ให้อัตโนมัติถ้ายังไม่มี)
    ['SMP', 'Sample Stock', 'สต๊อก Sample (เมล็ดพันธุ์ + Bio)', 'ACTIVE'],
    ['PAR', 'Parent Seed Stock', 'สต๊อกเมล็ดพ่อแม่พันธุ์', 'ACTIVE']
  ],

  CATEGORIES: [
    ['SEED', 'Seed', 'เมล็ดพันธุ์', 'ACTIVE'],
    ['BIO', 'Bio Product', 'ผลิตภัณฑ์ชีวภาพ', 'ACTIVE'],
    ['MATERIAL', 'Material', 'วัสดุและอุปกรณ์', 'ACTIVE']
  ]
};

/**
 * สิทธิ์การใช้งาน (Role-based). เพิ่ม role / permission ใหม่ได้ที่นี่
 * VIEWER = ไม่ต้องใช้ PIN, STAFF = PIN ร่วม (1175), ADMIN = Admin PIN (ตั้งด้วย setAdminPin)
 */
var PERMISSIONS = {
  VIEWER: ['read'],
  STAFF: ['read', 'stock.in', 'stock.out', 'barcode.register', 'txn.reverse', 'product.create', 'lot.edit', 'product.edit', 'product.delete', 'calendar.edit'],
  ADMIN: ['read', 'stock.in', 'stock.out', 'barcode.register', 'txn.reverse', 'product.create', 'lot.edit', 'product.edit', 'settings.edit', 'product.delete', 'calendar.edit']
};
