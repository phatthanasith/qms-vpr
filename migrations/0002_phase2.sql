-- Phase 2: attachments, PRP form engine, training, supplier, HACCP plan, TACCP/VACCP

CREATE TABLE IF NOT EXISTS attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, entity_id TEXT NOT NULL,
  name TEXT, mime TEXT NOT NULL, size INTEGER NOT NULL, caption TEXT, data TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);
CREATE INDEX IF NOT EXISTS idx_att_entity ON attachments(entity, entity_id);

CREATE TABLE IF NOT EXISTS form_templates (
  code TEXT PRIMARY KEY, name TEXT NOT NULL, sop TEXT, category TEXT NOT NULL,
  frequency TEXT NOT NULL, freq_days REAL NOT NULL DEFAULT 0, areas TEXT, ref_label TEXT,
  items TEXT NOT NULL, requires_verify INTEGER NOT NULL DEFAULT 1, rev TEXT NOT NULL DEFAULT '00', active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS form_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT, no TEXT UNIQUE NOT NULL, form_code TEXT NOT NULL, form_rev TEXT,
  record_date TEXT NOT NULL, shift TEXT, area TEXT, ref TEXT, results TEXT NOT NULL,
  overall TEXT NOT NULL, fail_count INTEGER NOT NULL DEFAULT 0, corrective TEXT, remarks TEXT,
  ncr_id INTEGER, verified_by INTEGER, verified_at TEXT, status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);
CREATE INDEX IF NOT EXISTS idx_fr_code ON form_records(form_code, record_date);

CREATE TABLE IF NOT EXISTS courses (
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, sop TEXT,
  roles TEXT, validity_months INTEGER NOT NULL DEFAULT 12, gate_perm TEXT, status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);
CREATE TABLE IF NOT EXISTS training_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT, no TEXT UNIQUE NOT NULL, course_id INTEGER NOT NULL REFERENCES courses(id),
  user_id INTEGER REFERENCES users(id), employee_name TEXT NOT NULL, position TEXT,
  trained_on TEXT NOT NULL, trainer TEXT, method TEXT, score REAL, result TEXT NOT NULL,
  expires_on TEXT, effectiveness TEXT, status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);
CREATE TABLE IF NOT EXISTS health_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, employee_name TEXT NOT NULL, user_id INTEGER, position TEXT,
  check_date TEXT NOT NULL, next_due TEXT NOT NULL, result TEXT NOT NULL, note TEXT, status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);

CREATE TABLE IF NOT EXISTS supplier_evaluations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, no TEXT UNIQUE NOT NULL, supplier_id INTEGER REFERENCES suppliers(id),
  supplier_name TEXT NOT NULL, country TEXT, criteria TEXT NOT NULL, total_pct REAL NOT NULL, cert_ok INTEGER NOT NULL,
  certificate TEXT, cert_expiry TEXT, result TEXT NOT NULL, risk_level TEXT, remarks TEXT,
  approved_by INTEGER, approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);
CREATE TABLE IF NOT EXISTS supplier_scorecards (
  id INTEGER PRIMARY KEY AUTOINCREMENT, supplier_id INTEGER NOT NULL REFERENCES suppliers(id), period TEXT NOT NULL,
  lots_total INTEGER, lots_failed INTEGER, criticals INTEGER, complaints INTEGER,
  docs_ontime_pct REAL, scar_response_pct REAL, score REAL NOT NULL, result TEXT NOT NULL, remarks TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER, UNIQUE(supplier_id, period)
);
CREATE TABLE IF NOT EXISTS scars (
  id INTEGER PRIMARY KEY AUTOINCREMENT, no TEXT UNIQUE NOT NULL, supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  ncr_id INTEGER, lot_id INTEGER, issue TEXT NOT NULL, severity TEXT NOT NULL,
  response_due TEXT NOT NULL, supplier_root_cause TEXT, supplier_action TEXT, responded_at TEXT,
  verify_lot TEXT, verify_result TEXT, status TEXT NOT NULL DEFAULT 'OPEN',
  closed_by INTEGER, closed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);

CREATE TABLE IF NOT EXISTS fst_members (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, position TEXT, team_role TEXT,
  expertise TEXT, haccp_trained INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);
CREATE TABLE IF NOT EXISTS haccp_info (key TEXT PRIMARY KEY, title TEXT NOT NULL, form_code TEXT, value TEXT, updated_at TEXT, updated_by INTEGER);
CREATE TABLE IF NOT EXISTS hazards (
  id INTEGER PRIMARY KEY AUTOINCREMENT, step_no INTEGER NOT NULL, step TEXT NOT NULL,
  hazard_type TEXT NOT NULL, hazard TEXT NOT NULL, source TEXT,
  likelihood INTEGER NOT NULL, severity INTEGER NOT NULL, score INTEGER NOT NULL, significant INTEGER NOT NULL,
  control_measure TEXT, q1 INTEGER, q2 INTEGER, q3 INTEGER, q4 INTEGER, q5 INTEGER,
  classification TEXT NOT NULL, justification TEXT, plan_code TEXT, status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);
CREATE TABLE IF NOT EXISTS control_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE NOT NULL, ctype TEXT NOT NULL, step TEXT NOT NULL,
  hazard TEXT NOT NULL, control_measure TEXT NOT NULL, criteria TEXT NOT NULL,
  mon_what TEXT, mon_how TEXT, mon_frequency TEXT, mon_who TEXT,
  correction TEXT, corrective_action TEXT, verification TEXT, records TEXT, validation TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);
CREATE TABLE IF NOT EXISTS threat_assessments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, atype TEXT NOT NULL, target TEXT NOT NULL, threat TEXT NOT NULL,
  likelihood INTEGER NOT NULL, impact INTEGER NOT NULL, score INTEGER NOT NULL, level TEXT NOT NULL,
  existing_controls TEXT, mitigation TEXT, owner TEXT, review_due TEXT, status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER
);
INSERT OR IGNORE INTO settings VALUES ('hazard_significant_score','8','วิเคราะห์อันตราย: โอกาส (1–5) × ความรุนแรง (1–5) ≥ ค่านี้ = อันตรายที่มีนัยสำคัญ');
INSERT OR IGNORE INTO settings VALUES ('threat_high_score','12','TACCP/VACCP: คะแนน ≥ ค่านี้ = ระดับสูง (≥ 6 = กลาง)');
INSERT OR IGNORE INTO settings VALUES ('scale_tolerance_g','1','ทวนสอบเครื่องชั่งประจำวัน: ยอมรับ ± กรัม');

INSERT OR IGNORE INTO form_templates (code,name,sop,category,frequency,freq_days,areas,ref_label,items) VALUES ('FO-VPR-QA-20','บันทึกตรวจสุขลักษณะพนักงานประจำวัน','SOP-VPR-QA-07','PRP','รายวัน',1,'Q19,Q20/1 ห้องคัด,Q20','ชื่อพนักงาน/กลุ่ม','[{"item": "สุขภาพก่อนเริ่มงาน", "standard": "ไม่มีอาการท้องเสีย ไข้ อาเจียน แผลติดเชื้อ (มีอาการ = งดเข้าพื้นที่สินค้าเปิด)", "type": "pf", "no": 1}, {"item": "การแต่งกาย", "standard": "หมวกคลุมผม ชุด/ผ้ากันเปื้อนสะอาด รองเท้าปิด", "type": "pf", "no": 2}, {"item": "เครื่องประดับ/เล็บ", "standard": "ไม่มีเครื่องประดับ นาฬิกา ขนตาปลอม เล็บยาว/ทาเล็บ", "type": "pf", "no": 3}, {"item": "การล้างมือ", "standard": "ล้างมือด้วยสบู่ ≥ 20 วินาที ก่อนเริ่มงาน/หลังเข้าห้องน้ำ", "type": "pf", "no": 4}, {"item": "แผล", "standard": "แผลปิดด้วยพลาสเตอร์สีฟ้าและสวมถุงมือ", "type": "pf", "no": 5}, {"item": "สิ่งของต้องห้าม", "standard": "ไม่นำอาหาร เครื่องดื่ม ยา โทรศัพท์ส่วนตัวเข้าพื้นที่สินค้าเปิด", "type": "pf", "no": 6}]');
INSERT OR IGNORE INTO form_templates (code,name,sop,category,frequency,freq_days,areas,ref_label,items) VALUES ('FO-VPR-QA-21','แบบคัดกรองสุขภาพผู้มาติดต่อ/ผู้รับเหมา','SOP-VPR-QA-07','PRP','ทุกครั้ง',0,'Q19,Q20/1 ห้องคัด,Q20,สำนักงาน','ชื่อผู้มาติดต่อ / บริษัท','[{"item": "คัดกรองสุขภาพ", "standard": "ไม่มีอาการท้องเสีย ไข้ อาเจียน แผลติดเชื้อ ภายใน 48 ชม.", "type": "pf", "no": 1}, {"item": "รับทราบกฎพื้นที่", "standard": "อธิบายกฎสุขลักษณะ สารก่อภูมิแพ้ Food Defense แล้ว", "type": "pf", "no": 2}, {"item": "แต่งกาย", "standard": "สวมหมวกคลุมผม/เสื้อคลุมตามข้อกำหนด", "type": "pf", "no": 3}, {"item": "ผู้นำพา", "standard": "มีพนักงานนำพาตลอดเวลา", "type": "pf", "no": 4}, {"item": "เวลาเข้า-ออก", "standard": "บันทึกเวลาเข้าและออก", "type": "text", "no": 5}]');
INSERT OR IGNORE INTO form_templates (code,name,sop,category,frequency,freq_days,areas,ref_label,items) VALUES ('FO-VPR-QA-24','บันทึกการทำความสะอาดและตรวจผล','SOP-VPR-QA-08','PRP','รายวัน',1,'Q19,Q20/1 ห้องคัด,Q20','พื้นที่/อุปกรณ์','[{"item": "โต๊ะคัดและถาด", "standard": "เช็ดแอลกอฮอล์ 70% ทุกเปลี่ยนรายการสินค้า สะอาด ไม่มีเศษขนม/ฝุ่น", "type": "pf", "no": 1}, {"item": "พื้นห้องคัด", "standard": "ทำความสะอาดทุกสิ้นกะ ไม่มีเศษขนม", "type": "pf", "no": 2}, {"item": "ตะกร้าคัด", "standard": "สะอาด แห้ง (ล้างเมื่อสกปรกหรือรายสัปดาห์)", "type": "pf", "no": 3}, {"item": "ชั้นวาง/พาเลท", "standard": "ไม่มีฝุ่นสะสม ใยแมงมุม ตามแผน Master Cleaning Schedule", "type": "pf", "no": 4}, {"item": "สารเคมีที่ใช้", "standard": "เฉพาะสารเคมีที่อนุมัติ ความเข้มข้นตามแผน ติดฉลาก", "type": "pf", "no": 5}, {"item": "หัวหน้าตรวจผลด้วยสายตา", "standard": "สะอาดตามเกณฑ์ก่อนเริ่มงาน", "type": "pf", "no": 6}]');
INSERT OR IGNORE INTO form_templates (code,name,sop,category,frequency,freq_days,areas,ref_label,items) VALUES ('FO-VPR-QA-27','บันทึกตรวจกับดักและการพบสัตว์พาหะ','SOP-VPR-QA-09','PRP','รายสัปดาห์',7,'Q19,Q20/1 ห้องคัด,Q20,นอกอาคาร','รหัสจุด/ช่วงจุดที่ตรวจ','[{"item": "จำนวนจุดที่ตรวจ", "standard": "ตรวจครบทุกจุดตามแผนผัง", "type": "num", "no": 1}, {"item": "จำนวนจุดที่พบสัตว์/ร่องรอย", "standard": "0 จุดในอาคาร", "type": "num", "max": 0, "no": 2}, {"item": "สภาพกับดัก/เหยื่อ", "standard": "อยู่ตำแหน่งเดิม ไม่ชำรุด มีหมายเลข", "type": "pf", "no": 3}, {"item": "ป้องกันทางกายภาพ", "standard": "ประตูปิดสนิท ม่าน/ตาข่ายไม่ชำรุด ไม่มีรูเปิด", "type": "pf", "no": 4}, {"item": "ระยะห่างสินค้ากับผนัง", "standard": "≥ 45 ซม.", "type": "pf", "no": 5}, {"item": "ชนิดสัตว์ที่พบ (ถ้ามี)", "standard": "ระบุ หนู แมลงสาบ มด นก แมลงบิน", "type": "text", "no": 6}]');
INSERT OR IGNORE INTO form_templates (code,name,sop,category,frequency,freq_days,areas,ref_label,items) VALUES ('FO-VPR-QA-30','Checklist ตรวจสภาพคลังรายสัปดาห์','SOP-VPR-QA-10','PRP','รายสัปดาห์',7,'Q19,Q20','—','[{"item": "ความสะอาดคลัง", "standard": "พื้นและชั้นสะอาด ไม่มีขยะ เศษสินค้า", "type": "pf", "no": 1}, {"item": "สัตว์พาหะ", "standard": "ไม่พบสัตว์หรือร่องรอย", "type": "pf", "no": 2}, {"item": "หลังคา/ผนัง", "standard": "ไม่รั่ว ไม่มีคราบน้ำ ไม่มีรา", "type": "pf", "no": 3}, {"item": "การวางสินค้า", "standard": "บนพาเลท ห่างผนัง ≥ 45 ซม. ซ้อนไม่เกินที่ผู้ผลิตกำหนด", "type": "pf", "no": 4}, {"item": "พาเลท", "standard": "ไม่แตก ไม่ชื้น ไม่มีตะปูโผล่", "type": "pf", "no": 5}, {"item": "พื้นที่ Hold/คัดออก", "standard": "แยกชัดเจน มีเส้นและป้าย", "type": "pf", "no": 6}, {"item": "FEFO / ใกล้หมดอายุ", "standard": "สินค้าเหลือ < 1/3 ของอายุ แจ้งขาย/ตัดสินแล้ว", "type": "pf", "no": 7}, {"item": "สภาพสินค้า (สุ่ม)", "standard": "ลังไม่บุบ ไม่ชื้น ซองไม่บวม", "type": "pf", "no": 8}]');
INSERT OR IGNORE INTO form_templates (code,name,sop,category,frequency,freq_days,areas,ref_label,items) VALUES ('FO-VPR-QA-31','บันทึกตรวจรถขนส่งขาออก','SOP-VPR-QA-10','PRP','ทุกเที่ยว',0,'Q20','ทะเบียนรถ / ใบจ่าย','[{"item": "ความสะอาดกระบะ/ตู้", "standard": "สะอาด ไม่มีเศษ คราบ", "type": "pf", "no": 1}, {"item": "กลิ่น", "standard": "ไม่มีกลิ่นผิดปกติ (สารเคมี น้ำมัน)", "type": "pf", "no": 2}, {"item": "ความชื้น", "standard": "แห้ง ไม่มีน้ำขัง หลังคาไม่รั่ว", "type": "pf", "no": 3}, {"item": "สัตว์พาหะ", "standard": "ไม่พบร่องรอย", "type": "pf", "no": 4}, {"item": "สินค้าร่วม", "standard": "ไม่ขนร่วมสารเคมี/สินค้าที่มีกลิ่นแรง", "type": "pf", "no": 5}, {"item": "การปิดล็อก/ซีลรถ", "standard": "ปิดล็อกหรือซีลแล้ว บันทึกเลขซีล", "type": "pf", "no": 6}, {"item": "เลขซีลรถ", "standard": "บันทึกเลข", "type": "text", "no": 7}]');
INSERT OR IGNORE INTO form_templates (code,name,sop,category,frequency,freq_days,areas,ref_label,items) VALUES ('FO-VPR-QA-33','บันทึกทวนสอบเครื่องชั่งประจำวัน','SOP-VPR-QA-11','PRP','รายวัน',1,'Q19,Q20/1 ห้องคัด','รหัสเครื่องชั่ง','[{"item": "น้ำหนักตุ้มมาตรฐาน (ก.)", "standard": "ค่าอ้างอิงของตุ้ม", "type": "num", "no": 1}, {"item": "ค่าที่อ่านได้ (ก.)", "standard": "ต่างจากตุ้มมาตรฐาน ≤ ± 1 ก.", "type": "num", "tolerance_of": 0, "no": 2}, {"item": "สติกเกอร์สอบเทียบ", "standard": "อยู่ในอายุ (ไม่เกินรอบสอบเทียบ)", "type": "pf", "no": 3}]');
INSERT OR IGNORE INTO form_templates (code,name,sop,category,frequency,freq_days,areas,ref_label,items) VALUES ('FO-VPR-QA-35','บันทึกการทำลายสินค้า','SOP-VPR-QA-12','PRP','ทุกครั้ง',0,'Q19,Q20','NCR / SKU / Lot / จำนวน','[{"item": "มีใบตัดสิน (NCR) อนุมัติ", "standard": "ตัดสินให้ทำลายโดย Head of Technical", "type": "pf", "no": 1}, {"item": "ทำให้ใช้ไม่ได้", "standard": "บด/ตัดซองก่อนส่งทำลาย", "type": "pf", "no": 2}, {"item": "ผู้รับทำลาย", "standard": "อยู่ในทะเบียนผู้รับทำลาย", "type": "text", "no": 3}, {"item": "พยาน QC", "standard": "มี QC เป็นพยาน (ระบุชื่อ)", "type": "text", "no": 4}, {"item": "ใบรับรองการทำลาย", "standard": "เก็บคู่กับ NCR", "type": "pf", "no": 5}, {"item": "จำนวนที่ทำลาย", "standard": "ตรงกับ NCR", "type": "num", "no": 6}]');
INSERT OR IGNORE INTO form_templates (code,name,sop,category,frequency,freq_days,areas,ref_label,items) VALUES ('FO-VPR-QA-37','บันทึกการจัดการซองแตกและหกรั่ว','SOP-VPR-QA-13','PRP','ทุกครั้ง',0,'Q19,Q20/1 ห้องคัด,Q20','SKU / Lot','[{"item": "กั้นพื้นที่และหยุดงาน", "standard": "กั้นทันที แยกสินค้าที่อาจปนเปื้อน", "type": "pf", "no": 1}, {"item": "สารก่อภูมิแพ้", "standard": "ระบุสารก่อภูมิแพ้ในสินค้าที่หก", "type": "text", "no": 2}, {"item": "ทำความสะอาด", "standard": "ทำความสะอาดตามวิธีสำหรับสารก่อภูมิแพ้ ก่อนเปลี่ยนรายการ", "type": "pf", "no": 3}, {"item": "ตรวจปล่อยพื้นที่", "standard": "หัวหน้าตรวจด้วยสายตา/Allergen test ผ่านก่อนใช้งาน", "type": "pf", "no": 4}, {"item": "สินค้าที่อาจปนเปื้อน", "standard": "Hold / ทำลาย ตามการตัดสิน", "type": "pf", "no": 5}]');
INSERT OR IGNORE INTO form_templates (code,name,sop,category,frequency,freq_days,areas,ref_label,items) VALUES ('FO-VPR-QA-39','บันทึกตรวจแก้ว พลาสติกแข็ง และใบมีด','SOP-VPR-QA-14','PRP','รายสัปดาห์',7,'Q19,Q20/1 ห้องคัด,Q20','ช่วงรายการในทะเบียน','[{"item": "หลอดไฟ/ฝาครอบ", "standard": "ไม่แตก ไม่ร้าว มีฝาครอบกันแตก", "type": "pf", "no": 1}, {"item": "หน้าปัดเครื่องมือ/จอ", "standard": "ไม่แตก ไม่ร้าว", "type": "pf", "no": 2}, {"item": "พลาสติกแข็ง (ตะกร้า ถาด ป้าย)", "standard": "ไม่แตก ไม่บิ่น", "type": "pf", "no": 3}, {"item": "ใบมีด/คัตเตอร์", "standard": "ใช้ใบมีดหักไม่ได้หรือซ่อนใบ นับครบเมื่อเลิกงาน", "type": "pf", "no": 4}, {"item": "ไม่มีแก้วในพื้นที่สินค้าเปิด", "standard": "ไม่พบแก้ว คลิปหนีบกระดาษ ลวดเย็บ", "type": "pf", "no": 5}]');
INSERT OR IGNORE INTO form_templates (code,name,sop,category,frequency,freq_days,areas,ref_label,items) VALUES ('FO-VPR-QA-40','บันทึกเหตุแตกหักและการปล่อยพื้นที่','SOP-VPR-QA-14','PRP','ทุกครั้ง',0,'Q19,Q20/1 ห้องคัด,Q20','วัสดุที่แตก / ตำแหน่ง','[{"item": "หยุดงานรัศมี 3 เมตร", "standard": "หยุดงานและกั้นพื้นที่ทันที", "type": "pf", "no": 1}, {"item": "Hold สินค้าที่อาจสัมผัส", "standard": "Hold และเปิด NCR", "type": "pf", "no": 2}, {"item": "เก็บเศษครบ", "standard": "เทียบชิ้นเดิมแล้วครบ", "type": "pf", "no": 3}, {"item": "ทำความสะอาด", "standard": "ทำความสะอาดและเปลี่ยนอุปกรณ์ทำความสะอาด", "type": "pf", "no": 4}, {"item": "ตรวจปล่อยพื้นที่", "standard": "หัวหน้า QC ตรวจและอนุญาตเริ่มงาน", "type": "pf", "no": 5}]');
INSERT OR IGNORE INTO form_templates (code,name,sop,category,frequency,freq_days,areas,ref_label,items) VALUES ('FO-VPR-QA-66','สมุดผู้มาติดต่อ ทะเบียนกุญแจ และซีล','SOP-VPR-QA-25','FOOD_DEFENSE','รายวัน',1,'Q19,Q20,สำนักงาน','—','[{"item": "ผู้มาติดต่อลงชื่อครบ", "standard": "ลงชื่อ เวลาเข้า-ออก มีผู้นำพา", "type": "pf", "no": 1}, {"item": "กุญแจคลัง", "standard": "เบิก-คืนครบตามทะเบียน", "type": "pf", "no": 2}, {"item": "ซีลตู้ขาเข้า", "standard": "ตรวจและถ่ายรูปซีลทุกตู้", "type": "pf", "no": 3}, {"item": "ซีลรถขาออก", "standard": "บันทึกเลขซีลทุกเที่ยว", "type": "pf", "no": 4}, {"item": "CCTV", "standard": "ทำงานปกติทุกกล้อง", "type": "pf", "no": 5}, {"item": "เหตุผิดปกติ", "standard": "ไม่พบ (ซองถูกเปิด ซีลซ้อน บุคคลแปลกหน้า)", "type": "pf", "no": 6}]');
INSERT OR IGNORE INTO form_templates (code,name,sop,category,frequency,freq_days,areas,ref_label,items) VALUES ('FO-VPR-QC-03','บันทึกสุ่มตรวจสินค้าคงคลังและตรวจก่อนจ่าย','SOP-VPR-QC-02','QC','รายสัปดาห์',7,'Q19,Q20','SKU / Lot / พาเลท','[{"item": "จำนวนตัวอย่าง", "standard": "1 ลัง 10 ซอง", "type": "num", "no": 1}, {"item": "Critical (ซอง)", "standard": "0", "type": "num", "max": 0, "no": 2}, {"item": "Major (ซอง)", "standard": "≤ 1", "type": "num", "max": 1, "no": 3}, {"item": "อายุคงเหลือ", "standard": "ตามเกณฑ์ลูกค้า", "type": "pf", "no": 4}, {"item": "สภาพลัง/พาเลท", "standard": "ไม่บุบ ไม่ชื้น", "type": "pf", "no": 5}, {"item": "สถานะสินค้า", "standard": "ปล่อยแล้ว (Released)", "type": "pf", "no": 6}]');
INSERT OR IGNORE INTO form_templates (code,name,sop,category,frequency,freq_days,areas,ref_label,items) VALUES ('FO-VPR-QC-04','ทะเบียนตัวอย่างอ้างอิง (ตรวจรายเดือน)','SOP-VPR-QC-02','QC','รายเดือน',30,'ตู้ตัวอย่างอ้างอิง','SKU / Lot','[{"item": "มีตัวอย่าง 2 ซอง", "standard": "ครบ ติดป้าย SKU Lot วันรับ", "type": "pf", "no": 1}, {"item": "รา", "standard": "ไม่พบรา", "type": "pf", "no": 2}, {"item": "ซองบวม/รั่ว", "standard": "ไม่พบ", "type": "pf", "no": 3}, {"item": "กลิ่น/สี", "standard": "ปกติ", "type": "pf", "no": 4}, {"item": "สภาพเก็บ", "standard": "เก็บสภาพเดียวกับคลัง", "type": "pf", "no": 5}]');
INSERT OR IGNORE INTO courses (code,name,sop,roles,validity_months) VALUES ('TR-01','ปฐมนิเทศ: นโยบาย สุขลักษณะส่วนบุคคล สารก่อภูมิแพ้ Food Defense กฎพื้นที่','SOP-VPR-QA-03','ALL',12);
INSERT OR IGNORE INTO courses (code,name,sop,roles,validity_months) VALUES ('TR-02','สุขลักษณะส่วนบุคคล (GHPs)','SOP-VPR-QA-07','QC,QCH,WH,STAFF',12);
INSERT OR IGNORE INTO courses (code,name,sop,roles,validity_months) VALUES ('TR-03','เกณฑ์ข้อบกพร่อง SD-VPR-QC-01 และการตรวจรับรายพาเลท (OPRP-1/2)','SOP-VPR-QC-01','QC,QCH',12);
INSERT OR IGNORE INTO courses (code,name,sop,roles,validity_months) VALUES ('TR-04','การคัด 100% และการสุ่มหลังคัด (WI-VPR-QC-02)','WI-VPR-QC-02','QC,QCH',12);
INSERT OR IGNORE INTO courses (code,name,sop,roles,validity_months) VALUES ('TR-05','FEFO ป้ายสถานะ พื้นที่ Hold และการบล็อกสินค้า','SOP-VPR-QA-18','WH,QC,QCH',12);
INSERT OR IGNORE INTO courses (code,name,sop,roles,validity_months) VALUES ('TR-06','การจัดการสารก่อภูมิแพ้และฉลากภาษาไทย','SOP-VPR-QA-13','QC,QCH,RA,NPD,HOT',12);
INSERT OR IGNORE INTO courses (code,name,sop,roles,validity_months) VALUES ('TR-07','HACCP Codex 2022 และ ISO 22000:2018 (Food Safety Team)','SOP-VPR-QA-15','HOT,RA,NPD,QCH',24);
INSERT OR IGNORE INTO courses (code,name,sop,roles,validity_months) VALUES ('TR-08','Internal Auditor ISO 22000 / GHPs-HACCP','SOP-VPR-QA-22','AUDITOR,HOT',36);
INSERT OR IGNORE INTO courses (code,name,sop,roles,validity_months) VALUES ('TR-09','ระบบสอบกลับและการเรียกคืน (ทีมเรียกคืน)','SOP-VPR-QA-19','HOT,RA,WH,QCH,SALES,PU',12);
INSERT OR IGNORE INTO courses (code,name,sop,roles,validity_months) VALUES ('TR-10','การควบคุมเอกสารและบันทึก','SOP-VPR-QA-01','DCC,QCH,HOT',24);
INSERT OR IGNORE INTO haccp_info (key,title,form_code,value) VALUES ('product_description','รายละเอียดสินค้า (Product Description)','FO-VPR-QA-41','กลุ่มสินค้า: ขนมและเบเกอรี่สำเร็จรูปบรรจุซองปิด (บิสกิต เวเฟอร์ ขนมปังกรอบ เค้กบรรจุซอง ช็อกโกแลต)
ลักษณะ: อาหารแห้ง/กึ่งแห้ง aw ต่ำ บรรจุซองปิดสนิทจากผู้ผลิตต่างประเทศ
ส่วนประกอบหลัก: แป้งสาลี น้ำตาล ไขมัน นม ไข่ โกโก้ ถั่ว (ตาม Spec ราย SKU)
สารก่อภูมิแพ้: ตาม Allergen Matrix (FO-VPR-QA-36)
บรรจุภัณฑ์: ซองพลาสติก/ฟอยล์ปิดผนึก ในกล่องกระดาษลูกฟูก บนพาเลท
อายุสินค้า: 6–12 เดือน ตามผู้ผลิต
การเก็บรักษา: อุณหภูมิห้อง ≤ 30 °C RH ≤ 75% หลีกเลี่ยงแสงแดด
การกระจาย: รถขนส่งปิดทึบ สู่ศูนย์กระจายสินค้าลูกค้า (7-Eleven และรายอื่น)
ฉลาก: ฉลากภาษาไทยตามประกาศ สธ. 367/2557 พร้อมข้อความสารก่อภูมิแพ้');
INSERT OR IGNORE INTO haccp_info (key,title,form_code,value) VALUES ('intended_use','การใช้ที่ตั้งใจและกลุ่มผู้บริโภค','FO-VPR-QA-41','บริโภคได้ทันทีโดยไม่ต้องปรุง ผู้บริโภคทั่วไป
กลุ่มเปราะบาง: ผู้แพ้อาหาร (ต้องอาศัยฉลากที่ถูกต้อง) เด็ก
การใช้ผิดที่คาดได้: บริโภคหลังวันหมดอายุ เก็บในที่ร้อน/ชื้นหลังเปิดซอง');
INSERT OR IGNORE INTO haccp_info (key,title,form_code,value) VALUES ('flow_diagram','แผนภูมิกระบวนการ (Flow diagram)','FO-VPR-QA-42','1. รับตู้และตรวจซีล/เอกสาร (Q19)
2. ตรวจรับรายพาเลท — OPRP-1 ฉลาก/สารก่อภูมิแพ้, OPRP-2 อายุคงเหลือ
3. พักรอคัด (Quarantine)
4. คัด 100% ห้องคัด Q20/1 → สินค้าผ่าน / สินค้าคัดออก (ทำลาย เคลม ตลาดรอง)
5. สุ่มหลังคัด และปล่อยเข้าคลัง Q20
6. จัดเก็บ (FEFO, ≤ 30 °C, RH ≤ 75%)
7. ตรวจก่อนจ่าย และตรวจรถขาออก
8. จ่ายสินค้าให้ลูกค้า
ทางแยก: สินค้า Hold/NCR → ตัดสิน → คัดซ้ำ / ทำลาย / คืนผู้ผลิต · สินค้ารับคืน → Hold เสมอ');
INSERT OR IGNORE INTO haccp_info (key,title,form_code,value) VALUES ('flow_verification','การยืนยันแผนภูมิกระบวนการหน้างาน','FO-VPR-QA-42','วันที่ยืนยัน: 
ผู้ร่วมยืนยัน (FST): 
ผลการยืนยัน / สิ่งที่แก้ไข: ');
INSERT OR IGNORE INTO haccp_info (key,title,form_code,value) VALUES ('no_ccp_rationale','เหตุผลที่ไม่มี CCP','FO-VPR-QA-44','บริษัทไม่มีขั้นตอนการผลิตหรือขั้นตอนที่ใช้ขจัด/ลดอันตรายให้อยู่ในระดับยอมรับได้ด้วยค่าวิกฤตที่วัดได้แบบทันเวลา อันตรายที่มีนัยสำคัญ (สารก่อภูมิแพ้ไม่แสดงบนฉลาก, สินค้าอายุไม่พอ) ควบคุมด้วยการตรวจแบบสังเกต/ตรวจนับตามเกณฑ์การปฏิบัติ จึงจัดเป็น OPRP-1 และ OPRP-2 ตาม ISO 22000 ข้อ 8.5.2.4 หากมีการผลิตหรือแบ่งบรรจุในอนาคต ต้องทบทวนผ่าน Change Request');
INSERT INTO hazards (step_no,step,hazard_type,hazard,source,likelihood,severity,score,significant,control_measure,q1,q2,q3,q4,q5,classification,justification,plan_code) SELECT 1,'รับตู้และตรวจซีล/เอกสาร','PHYS','สิ่งแปลกปลอม/การปนเปื้อนจากตู้สกปรก ชำรุด','สภาพตู้ระหว่างขนส่ง',2,2,4,0,'ตรวจซีลและสภาพตู้ทุกตู้ (SOP-VPR-QC-01)',NULL,NULL,NULL,NULL,NULL,'PRP','ไม่มีนัยสำคัญ ควบคุมด้วย PRP การรับสินค้า',NULL WHERE NOT EXISTS (SELECT 1 FROM hazards WHERE step_no=1 AND hazard='สิ่งแปลกปลอม/การปนเปื้อนจากตู้สกปรก ชำรุด');
INSERT INTO hazards (step_no,step,hazard_type,hazard,source,likelihood,severity,score,significant,control_measure,q1,q2,q3,q4,q5,classification,justification,plan_code) SELECT 1,'รับตู้และตรวจซีล/เอกสาร','CHEM','สินค้าถูกเปิด/ปลอมปนโดยเจตนาระหว่างขนส่ง','ซีลถูกเปิด',1,5,5,0,'ตรวจและถ่ายรูปซีล (SOP-VPR-QA-25)',NULL,NULL,NULL,NULL,NULL,'PRP','ควบคุมด้วย Food Defense (TACCP)',NULL WHERE NOT EXISTS (SELECT 1 FROM hazards WHERE step_no=1 AND hazard='สินค้าถูกเปิด/ปลอมปนโดยเจตนาระหว่างขนส่ง');
INSERT INTO hazards (step_no,step,hazard_type,hazard,source,likelihood,severity,score,significant,control_measure,q1,q2,q3,q4,q5,classification,justification,plan_code) SELECT 2,'ตรวจรับรายพาเลท','ALLERGEN','สารก่อภูมิแพ้ไม่แสดงบนฉลากไทย/ข้อความไม่ตรง','ผู้ผลิตใช้ฉลากผิด Rev / สูตรเปลี่ยน',2,5,10,1,'ตรวจซองจริงเทียบฉลากที่อนุมัติและ Allergen Matrix ทุก Lot/พาเลท','1','0','1','0','0','OPRP','อันตรายมีนัยสำคัญ ตาม Decision tree เข้าข่าย CCP แต่ไม่มีค่าวิกฤตที่วัดได้แบบทันเวลา (ตรวจแบบสังเกต) จึงจัดเป็น OPRP','OPRP-1' WHERE NOT EXISTS (SELECT 1 FROM hazards WHERE step_no=2 AND hazard='สารก่อภูมิแพ้ไม่แสดงบนฉลากไทย/ข้อความไม่ตรง');
INSERT INTO hazards (step_no,step,hazard_type,hazard,source,likelihood,severity,score,significant,control_measure,q1,q2,q3,q4,q5,classification,justification,plan_code) SELECT 2,'ตรวจรับรายพาเลท','BIO','เชื้อราเจริญในสินค้าอายุเกิน/ใกล้หมดอายุ','อายุคงเหลือไม่พอ ขนส่งนาน',2,4,8,1,'ตรวจวันหมดอายุและคำนวณอายุคงเหลือเทียบเกณฑ์ทุก Lot','1','0','1','0','0','OPRP','อันตรายมีนัยสำคัญ ควบคุมด้วยเกณฑ์การปฏิบัติ (อายุคงเหลือ) จึงจัดเป็น OPRP','OPRP-2' WHERE NOT EXISTS (SELECT 1 FROM hazards WHERE step_no=2 AND hazard='เชื้อราเจริญในสินค้าอายุเกิน/ใกล้หมดอายุ');
INSERT INTO hazards (step_no,step,hazard_type,hazard,source,likelihood,severity,score,significant,control_measure,q1,q2,q3,q4,q5,classification,justification,plan_code) SELECT 2,'ตรวจรับรายพาเลท','PHYS','สิ่งแปลกปลอมในซอง (โลหะ พลาสติก)','กระบวนการผลิตของผู้ผลิต',1,4,4,0,'ผู้ผลิตมีระบบ GMP/HACCP + สุ่มตรวจ (SOP-VPR-QA-05)',NULL,NULL,NULL,NULL,NULL,'PRP','โอกาสต่ำ ควบคุมที่ผู้ผลิตผ่าน Supplier approval',NULL WHERE NOT EXISTS (SELECT 1 FROM hazards WHERE step_no=2 AND hazard='สิ่งแปลกปลอมในซอง (โลหะ พลาสติก)');
INSERT INTO hazards (step_no,step,hazard_type,hazard,source,likelihood,severity,score,significant,control_measure,q1,q2,q3,q4,q5,classification,justification,plan_code) SELECT 4,'คัด 100% ห้องคัด','ALLERGEN','สารก่อภูมิแพ้ปนข้ามจากซองแตก','ซองแตก/หกรั่วบนโต๊ะคัด',2,3,6,0,'คัดทีละรายการ ทำความสะอาดเมื่อเปลี่ยนรายการ (SOP-VPR-QA-13, 08)',NULL,NULL,NULL,NULL,NULL,'PRP','สินค้าบรรจุปิด ความเสี่ยงต่ำ ควบคุมด้วย PRP',NULL WHERE NOT EXISTS (SELECT 1 FROM hazards WHERE step_no=4 AND hazard='สารก่อภูมิแพ้ปนข้ามจากซองแตก');
INSERT INTO hazards (step_no,step,hazard_type,hazard,source,likelihood,severity,score,significant,control_measure,q1,q2,q3,q4,q5,classification,justification,plan_code) SELECT 4,'คัด 100% ห้องคัด','PHYS','แก้ว พลาสติกแข็ง ใบมีด ตกลงในสินค้า','อุปกรณ์ในห้องคัด',1,4,4,0,'ควบคุมแก้ว/พลาสติกแข็ง/ใบมีด (SOP-VPR-QA-14)',NULL,NULL,NULL,NULL,NULL,'PRP','ควบคุมด้วย PRP',NULL WHERE NOT EXISTS (SELECT 1 FROM hazards WHERE step_no=4 AND hazard='แก้ว พลาสติกแข็ง ใบมีด ตกลงในสินค้า');
INSERT INTO hazards (step_no,step,hazard_type,hazard,source,likelihood,severity,score,significant,control_measure,q1,q2,q3,q4,q5,classification,justification,plan_code) SELECT 6,'จัดเก็บ','BIO','เชื้อรา/สินค้าชื้นจากอุณหภูมิความชื้นสูง','สภาพอากาศร้อนชื้น',2,3,6,0,'ควบคุม ≤ 30 °C RH ≤ 75% บันทึกวันละ 2 ครั้ง (SOP-VPR-QA-10)',NULL,NULL,NULL,NULL,NULL,'PRP','ควบคุมด้วย PRP สภาพคลัง',NULL WHERE NOT EXISTS (SELECT 1 FROM hazards WHERE step_no=6 AND hazard='เชื้อรา/สินค้าชื้นจากอุณหภูมิความชื้นสูง');
INSERT INTO hazards (step_no,step,hazard_type,hazard,source,likelihood,severity,score,significant,control_measure,q1,q2,q3,q4,q5,classification,justification,plan_code) SELECT 6,'จัดเก็บ','PHYS','สัตว์พาหะกัดแทะซอง','สัตว์พาหะในคลัง',2,3,6,0,'ควบคุมสัตว์พาหะ (SOP-VPR-QA-09)',NULL,NULL,NULL,NULL,NULL,'PRP','ควบคุมด้วย PRP',NULL WHERE NOT EXISTS (SELECT 1 FROM hazards WHERE step_no=6 AND hazard='สัตว์พาหะกัดแทะซอง');
INSERT INTO hazards (step_no,step,hazard_type,hazard,source,likelihood,severity,score,significant,control_measure,q1,q2,q3,q4,q5,classification,justification,plan_code) SELECT 6,'จัดเก็บ','CHEM','ปนเปื้อนสารเคมีทำความสะอาด','สารเคมีวางใกล้สินค้า',1,3,3,0,'เก็บสารเคมีแยกมีกุญแจ ใช้เฉพาะที่อนุมัติ (SOP-VPR-QA-08)',NULL,NULL,NULL,NULL,NULL,'PRP','ควบคุมด้วย PRP',NULL WHERE NOT EXISTS (SELECT 1 FROM hazards WHERE step_no=6 AND hazard='ปนเปื้อนสารเคมีทำความสะอาด');
INSERT INTO hazards (step_no,step,hazard_type,hazard,source,likelihood,severity,score,significant,control_measure,q1,q2,q3,q4,q5,classification,justification,plan_code) SELECT 8,'จ่ายและขนส่ง','CHEM','ปนเปื้อนจากรถขนส่ง/ขนร่วมสารเคมี','รถไม่สะอาด',1,3,3,0,'ตรวจรถขาออกทุกเที่ยว (SOP-VPR-QA-10)',NULL,NULL,NULL,NULL,NULL,'PRP','ควบคุมด้วย PRP การขนส่ง',NULL WHERE NOT EXISTS (SELECT 1 FROM hazards WHERE step_no=8 AND hazard='ปนเปื้อนจากรถขนส่ง/ขนร่วมสารเคมี');
INSERT OR IGNORE INTO control_plans (code,ctype,step,hazard,control_measure,criteria,mon_what,mon_how,mon_frequency,mon_who,correction,corrective_action,verification,records,validation) VALUES ('OPRP-1','OPRP','2. ตรวจรับรายพาเลท','สารก่อภูมิแพ้ไม่แสดง/แสดงไม่ถูกต้องบนฉลากภาษาไทย','ตรวจซองจริงเทียบฉลากที่อนุมัติ (RA) และ Allergen Matrix','ฉลากไทยและข้อความสารก่อภูมิแพ้ตรงกับฉลากที่อนุมัติ 100% ของตัวอย่าง (ไม่ตรง 1 ซอง = ไม่ผ่าน)','ฉลากไทย ข้อความสารก่อภูมิแพ้','สุ่มซองจากพาเลทเทียบภาพฉลากอ้างอิงในระบบ','ทุกพาเลท/ทุก Lot','พนักงาน QC','Hold พาเลทและ Lot เดียวกันทันที เปิด NCR (Critical) แจ้ง Head of Technical','วิเคราะห์สาเหตุ ออก SCAR ภายใน 2 วันทำการ คัด 100%/ติดฉลากแก้ไขโดยได้รับอนุมัติ RA หรือคืนผู้ผลิต','หัวหน้า QC ทวนสอบบันทึกทุกวัน · ทดสอบความตรงกันของผู้ตรวจรายไตรมาส ≥ 90% · Audit ภายใน','FO-VPR-QC-01, FO-VPR-QA-49','ทดสอบความตรงกันของผู้ตรวจ (FO-VPR-QA-46)');
INSERT OR IGNORE INTO control_plans (code,ctype,step,hazard,control_measure,criteria,mon_what,mon_how,mon_frequency,mon_who,correction,corrective_action,verification,records,validation) VALUES ('OPRP-2','OPRP','2. ตรวจรับรายพาเลท','สินค้าอายุไม่พอ เสื่อมสภาพ/เชื้อราก่อนถึงผู้บริโภค','ตรวจวันผลิต/หมดอายุ คำนวณอายุคงเหลือเทียบเกณฑ์','อายุคงเหลือตอนรับ ≥ เกณฑ์ในระบบ (ค่าตั้ง receiving_min_remaining_pct) และตอนจ่าย ≥ ข้อกำหนดลูกค้า','วันหมดอายุ อายุคงเหลือ (%)','ระบบคำนวณอัตโนมัติจากวันหมดอายุและอายุสินค้า','ทุกพาเลท/ทุก Lot และทุกการจ่าย','พนักงาน QC / คลัง','Hold และเปิด NCR อัตโนมัติ ห้ามจ่ายให้ลูกค้าที่เกณฑ์ไม่ผ่าน','เจรจาผู้ผลิตลดเวลาขนส่ง ปรับรอบสั่งซื้อ SCAR กรณีซ้ำ','หัวหน้า QC ทวนสอบบันทึกทุกวัน · ทบทวนข้อร้องเรียนอายุสินค้ารายเดือน','FO-VPR-QC-01, FO-VPR-QC-03','ระบบบล็อกการจ่ายที่ต่ำกว่าเกณฑ์ (ทดสอบ UAT)');
INSERT INTO threat_assessments (atype,target,threat,likelihood,impact,score,level,existing_controls,mitigation,owner) SELECT 'TACCP','ตู้สินค้าระหว่างขนส่ง','การเปิดตู้และปนเปื้อนโดยเจตนา',2,5,10,'MEDIUM','ซีลตู้ ตรวจและถ่ายรูปซีลทุกตู้','ตรวจซีลซ้อน/ร่องรอยงัด แจ้งผู้ขนส่ง','หัวหน้า QC' WHERE NOT EXISTS (SELECT 1 FROM threat_assessments WHERE target='ตู้สินค้าระหว่างขนส่ง' AND threat='การเปิดตู้และปนเปื้อนโดยเจตนา');
INSERT INTO threat_assessments (atype,target,threat,likelihood,impact,score,level,existing_controls,mitigation,owner) SELECT 'TACCP','ห้องคัด Q20/1 (สินค้าคัดขณะลังเปิด)','พนักงาน/บุคคลภายนอกปนเปื้อนสินค้าโดยเจตนา',1,5,5,'LOW','จำกัดสิทธิ์เข้า ห้องคัดมีผู้ควบคุม','CCTV ครอบคลุมโต๊ะคัด สุ่มตรวจหลังคัด','หัวหน้า QC' WHERE NOT EXISTS (SELECT 1 FROM threat_assessments WHERE target='ห้องคัด Q20/1 (สินค้าคัดขณะลังเปิด)' AND threat='พนักงาน/บุคคลภายนอกปนเปื้อนสินค้าโดยเจตนา');
INSERT INTO threat_assessments (atype,target,threat,likelihood,impact,score,level,existing_controls,mitigation,owner) SELECT 'TACCP','คลังสินค้า Q19/Q20','บุคคลภายนอกเข้าพื้นที่โดยไม่ได้รับอนุญาต',2,4,8,'MEDIUM','สมุดผู้มาติดต่อ ผู้นำพา กุญแจมีทะเบียน','CCTV ที่ประตู ตรวจทะเบียนกุญแจรายวัน','ผู้จัดการคลังสินค้า' WHERE NOT EXISTS (SELECT 1 FROM threat_assessments WHERE target='คลังสินค้า Q19/Q20' AND threat='บุคคลภายนอกเข้าพื้นที่โดยไม่ได้รับอนุญาต');
INSERT INTO threat_assessments (atype,target,threat,likelihood,impact,score,level,existing_controls,mitigation,owner) SELECT 'TACCP','พนักงานไม่พอใจ','การกระทำโดยเจตนาจากภายใน',1,4,4,'LOW','คัดกรองพนักงาน ช่องทางร้องเรียน','สังเกตพฤติกรรม ทบทวนสิทธิ์เข้าออกเมื่อพ้นสภาพ','HR' WHERE NOT EXISTS (SELECT 1 FROM threat_assessments WHERE target='พนักงานไม่พอใจ' AND threat='การกระทำโดยเจตนาจากภายใน');
INSERT INTO threat_assessments (atype,target,threat,likelihood,impact,score,level,existing_controls,mitigation,owner) SELECT 'VACCP','ช็อกโกแลต/สินค้าแบรนด์ดังราคาสูง','สินค้าปลอม/สินค้าเลียนแบบผ่านตัวแทนหลายทอด',2,4,8,'MEDIUM','ซื้อตรงจากผู้ผลิตใน ASL มีหนังสือแต่งตั้ง','เทียบบรรจุภัณฑ์กับตัวอย่างอนุมัติทุก Lot ตรวจราคาที่ต่ำผิดปกติ','จัดซื้อ' WHERE NOT EXISTS (SELECT 1 FROM threat_assessments WHERE target='ช็อกโกแลต/สินค้าแบรนด์ดังราคาสูง' AND threat='สินค้าปลอม/สินค้าเลียนแบบผ่านตัวแทนหลายทอด');
INSERT INTO threat_assessments (atype,target,threat,likelihood,impact,score,level,existing_controls,mitigation,owner) SELECT 'VACCP','วันหมดอายุบนซอง','การพิมพ์ทับ/แก้ไขวันหมดอายุ',2,4,8,'MEDIUM','ตรวจวันที่ตอนรับ (OPRP-2)','ตรวจร่องรอยพิมพ์ทับ ฉลากซ้อน','หัวหน้า QC' WHERE NOT EXISTS (SELECT 1 FROM threat_assessments WHERE target='วันหมดอายุบนซอง' AND threat='การพิมพ์ทับ/แก้ไขวันหมดอายุ');
INSERT INTO threat_assessments (atype,target,threat,likelihood,impact,score,level,existing_controls,mitigation,owner) SELECT 'VACCP','ผลิตภัณฑ์ที่มีถั่ว/นม','การทดแทนวัตถุดิบโดยผู้ผลิตโดยไม่แจ้ง (สารก่อภูมิแพ้แฝง)',1,5,5,'LOW','Spec และ Allergen declaration จากผู้ผลิต','ขอผลวิเคราะห์สารก่อภูมิแพ้ปีละครั้งสำหรับผู้ผลิตความเสี่ยงสูง','Head of Technical' WHERE NOT EXISTS (SELECT 1 FROM threat_assessments WHERE target='ผลิตภัณฑ์ที่มีถั่ว/นม' AND threat='การทดแทนวัตถุดิบโดยผู้ผลิตโดยไม่แจ้ง (สารก่อภูมิแพ้แฝง)');
