# Generates migrations/0002_phase2.sql and src/seed/phase2.js (schema + seed for Phase 2)
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
q = lambda s: 'NULL' if s is None else "'" + str(s).replace("'", "''") + "'"
out = []
out.append("""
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
""")

PF = 'pf'
def it(item, standard, typ=PF, **kw): return dict(item=item, standard=standard, type=typ, **kw)
templates = [
 ('FO-VPR-QA-20','บันทึกตรวจสุขลักษณะพนักงานประจำวัน','SOP-VPR-QA-07','PRP','รายวัน',1,'Q19,Q20/1 ห้องคัด,Q20','ชื่อพนักงาน/กลุ่ม',[
   it('สุขภาพก่อนเริ่มงาน','ไม่มีอาการท้องเสีย ไข้ อาเจียน แผลติดเชื้อ (มีอาการ = งดเข้าพื้นที่สินค้าเปิด)'),
   it('การแต่งกาย','หมวกคลุมผม ชุด/ผ้ากันเปื้อนสะอาด รองเท้าปิด'),
   it('เครื่องประดับ/เล็บ','ไม่มีเครื่องประดับ นาฬิกา ขนตาปลอม เล็บยาว/ทาเล็บ'),
   it('การล้างมือ','ล้างมือด้วยสบู่ ≥ 20 วินาที ก่อนเริ่มงาน/หลังเข้าห้องน้ำ'),
   it('แผล','แผลปิดด้วยพลาสเตอร์สีฟ้าและสวมถุงมือ'),
   it('สิ่งของต้องห้าม','ไม่นำอาหาร เครื่องดื่ม ยา โทรศัพท์ส่วนตัวเข้าพื้นที่สินค้าเปิด')]),
 ('FO-VPR-QA-21','แบบคัดกรองสุขภาพผู้มาติดต่อ/ผู้รับเหมา','SOP-VPR-QA-07','PRP','ทุกครั้ง',0,'Q19,Q20/1 ห้องคัด,Q20,สำนักงาน','ชื่อผู้มาติดต่อ / บริษัท',[
   it('คัดกรองสุขภาพ','ไม่มีอาการท้องเสีย ไข้ อาเจียน แผลติดเชื้อ ภายใน 48 ชม.'),
   it('รับทราบกฎพื้นที่','อธิบายกฎสุขลักษณะ สารก่อภูมิแพ้ Food Defense แล้ว'),
   it('แต่งกาย','สวมหมวกคลุมผม/เสื้อคลุมตามข้อกำหนด'),
   it('ผู้นำพา','มีพนักงานนำพาตลอดเวลา'),
   it('เวลาเข้า-ออก','บันทึกเวลาเข้าและออก','text')]),
 ('FO-VPR-QA-24','บันทึกการทำความสะอาดและตรวจผล','SOP-VPR-QA-08','PRP','รายวัน',1,'Q19,Q20/1 ห้องคัด,Q20','พื้นที่/อุปกรณ์',[
   it('โต๊ะคัดและถาด','เช็ดแอลกอฮอล์ 70% ทุกเปลี่ยนรายการสินค้า สะอาด ไม่มีเศษขนม/ฝุ่น'),
   it('พื้นห้องคัด','ทำความสะอาดทุกสิ้นกะ ไม่มีเศษขนม'),
   it('ตะกร้าคัด','สะอาด แห้ง (ล้างเมื่อสกปรกหรือรายสัปดาห์)'),
   it('ชั้นวาง/พาเลท','ไม่มีฝุ่นสะสม ใยแมงมุม ตามแผน Master Cleaning Schedule'),
   it('สารเคมีที่ใช้','เฉพาะสารเคมีที่อนุมัติ ความเข้มข้นตามแผน ติดฉลาก'),
   it('หัวหน้าตรวจผลด้วยสายตา','สะอาดตามเกณฑ์ก่อนเริ่มงาน')]),
 ('FO-VPR-QA-27','บันทึกตรวจกับดักและการพบสัตว์พาหะ','SOP-VPR-QA-09','PRP','รายสัปดาห์',7,'Q19,Q20/1 ห้องคัด,Q20,นอกอาคาร','รหัสจุด/ช่วงจุดที่ตรวจ',[
   it('จำนวนจุดที่ตรวจ','ตรวจครบทุกจุดตามแผนผัง','num'),
   it('จำนวนจุดที่พบสัตว์/ร่องรอย','0 จุดในอาคาร','num',max=0),
   it('สภาพกับดัก/เหยื่อ','อยู่ตำแหน่งเดิม ไม่ชำรุด มีหมายเลข'),
   it('ป้องกันทางกายภาพ','ประตูปิดสนิท ม่าน/ตาข่ายไม่ชำรุด ไม่มีรูเปิด'),
   it('ระยะห่างสินค้ากับผนัง','≥ 45 ซม.'),
   it('ชนิดสัตว์ที่พบ (ถ้ามี)','ระบุ หนู แมลงสาบ มด นก แมลงบิน','text')]),
 ('FO-VPR-QA-30','Checklist ตรวจสภาพคลังรายสัปดาห์','SOP-VPR-QA-10','PRP','รายสัปดาห์',7,'Q19,Q20','—',[
   it('ความสะอาดคลัง','พื้นและชั้นสะอาด ไม่มีขยะ เศษสินค้า'),
   it('สัตว์พาหะ','ไม่พบสัตว์หรือร่องรอย'),
   it('หลังคา/ผนัง','ไม่รั่ว ไม่มีคราบน้ำ ไม่มีรา'),
   it('การวางสินค้า','บนพาเลท ห่างผนัง ≥ 45 ซม. ซ้อนไม่เกินที่ผู้ผลิตกำหนด'),
   it('พาเลท','ไม่แตก ไม่ชื้น ไม่มีตะปูโผล่'),
   it('พื้นที่ Hold/คัดออก','แยกชัดเจน มีเส้นและป้าย'),
   it('FEFO / ใกล้หมดอายุ','สินค้าเหลือ < 1/3 ของอายุ แจ้งขาย/ตัดสินแล้ว'),
   it('สภาพสินค้า (สุ่ม)','ลังไม่บุบ ไม่ชื้น ซองไม่บวม')]),
 ('FO-VPR-QA-31','บันทึกตรวจรถขนส่งขาออก','SOP-VPR-QA-10','PRP','ทุกเที่ยว',0,'Q20','ทะเบียนรถ / ใบจ่าย',[
   it('ความสะอาดกระบะ/ตู้','สะอาด ไม่มีเศษ คราบ'),
   it('กลิ่น','ไม่มีกลิ่นผิดปกติ (สารเคมี น้ำมัน)'),
   it('ความชื้น','แห้ง ไม่มีน้ำขัง หลังคาไม่รั่ว'),
   it('สัตว์พาหะ','ไม่พบร่องรอย'),
   it('สินค้าร่วม','ไม่ขนร่วมสารเคมี/สินค้าที่มีกลิ่นแรง'),
   it('การปิดล็อก/ซีลรถ','ปิดล็อกหรือซีลแล้ว บันทึกเลขซีล'),
   it('เลขซีลรถ','บันทึกเลข','text')]),
 ('FO-VPR-QA-33','บันทึกทวนสอบเครื่องชั่งประจำวัน','SOP-VPR-QA-11','PRP','รายวัน',1,'Q19,Q20/1 ห้องคัด','รหัสเครื่องชั่ง',[
   it('น้ำหนักตุ้มมาตรฐาน (ก.)','ค่าอ้างอิงของตุ้ม','num'),
   it('ค่าที่อ่านได้ (ก.)','ต่างจากตุ้มมาตรฐาน ≤ ± 1 ก.','num', tolerance_of=0),
   it('สติกเกอร์สอบเทียบ','อยู่ในอายุ (ไม่เกินรอบสอบเทียบ)')]),
 ('FO-VPR-QA-35','บันทึกการทำลายสินค้า','SOP-VPR-QA-12','PRP','ทุกครั้ง',0,'Q19,Q20','NCR / SKU / Lot / จำนวน',[
   it('มีใบตัดสิน (NCR) อนุมัติ','ตัดสินให้ทำลายโดย Head of Technical'),
   it('ทำให้ใช้ไม่ได้','บด/ตัดซองก่อนส่งทำลาย'),
   it('ผู้รับทำลาย','อยู่ในทะเบียนผู้รับทำลาย','text'),
   it('พยาน QC','มี QC เป็นพยาน (ระบุชื่อ)','text'),
   it('ใบรับรองการทำลาย','เก็บคู่กับ NCR'),
   it('จำนวนที่ทำลาย','ตรงกับ NCR','num')]),
 ('FO-VPR-QA-37','บันทึกการจัดการซองแตกและหกรั่ว','SOP-VPR-QA-13','PRP','ทุกครั้ง',0,'Q19,Q20/1 ห้องคัด,Q20','SKU / Lot',[
   it('กั้นพื้นที่และหยุดงาน','กั้นทันที แยกสินค้าที่อาจปนเปื้อน'),
   it('สารก่อภูมิแพ้','ระบุสารก่อภูมิแพ้ในสินค้าที่หก','text'),
   it('ทำความสะอาด','ทำความสะอาดตามวิธีสำหรับสารก่อภูมิแพ้ ก่อนเปลี่ยนรายการ'),
   it('ตรวจปล่อยพื้นที่','หัวหน้าตรวจด้วยสายตา/Allergen test ผ่านก่อนใช้งาน'),
   it('สินค้าที่อาจปนเปื้อน','Hold / ทำลาย ตามการตัดสิน')]),
 ('FO-VPR-QA-39','บันทึกตรวจแก้ว พลาสติกแข็ง และใบมีด','SOP-VPR-QA-14','PRP','รายสัปดาห์',7,'Q19,Q20/1 ห้องคัด,Q20','ช่วงรายการในทะเบียน',[
   it('หลอดไฟ/ฝาครอบ','ไม่แตก ไม่ร้าว มีฝาครอบกันแตก'),
   it('หน้าปัดเครื่องมือ/จอ','ไม่แตก ไม่ร้าว'),
   it('พลาสติกแข็ง (ตะกร้า ถาด ป้าย)','ไม่แตก ไม่บิ่น'),
   it('ใบมีด/คัตเตอร์','ใช้ใบมีดหักไม่ได้หรือซ่อนใบ นับครบเมื่อเลิกงาน'),
   it('ไม่มีแก้วในพื้นที่สินค้าเปิด','ไม่พบแก้ว คลิปหนีบกระดาษ ลวดเย็บ')]),
 ('FO-VPR-QA-40','บันทึกเหตุแตกหักและการปล่อยพื้นที่','SOP-VPR-QA-14','PRP','ทุกครั้ง',0,'Q19,Q20/1 ห้องคัด,Q20','วัสดุที่แตก / ตำแหน่ง',[
   it('หยุดงานรัศมี 3 เมตร','หยุดงานและกั้นพื้นที่ทันที'),
   it('Hold สินค้าที่อาจสัมผัส','Hold และเปิด NCR'),
   it('เก็บเศษครบ','เทียบชิ้นเดิมแล้วครบ'),
   it('ทำความสะอาด','ทำความสะอาดและเปลี่ยนอุปกรณ์ทำความสะอาด'),
   it('ตรวจปล่อยพื้นที่','หัวหน้า QC ตรวจและอนุญาตเริ่มงาน')]),
 ('FO-VPR-QA-66','สมุดผู้มาติดต่อ ทะเบียนกุญแจ และซีล','SOP-VPR-QA-25','FOOD_DEFENSE','รายวัน',1,'Q19,Q20,สำนักงาน','—',[
   it('ผู้มาติดต่อลงชื่อครบ','ลงชื่อ เวลาเข้า-ออก มีผู้นำพา'),
   it('กุญแจคลัง','เบิก-คืนครบตามทะเบียน'),
   it('ซีลตู้ขาเข้า','ตรวจและถ่ายรูปซีลทุกตู้'),
   it('ซีลรถขาออก','บันทึกเลขซีลทุกเที่ยว'),
   it('CCTV','ทำงานปกติทุกกล้อง'),
   it('เหตุผิดปกติ','ไม่พบ (ซองถูกเปิด ซีลซ้อน บุคคลแปลกหน้า)')]),
 ('FO-VPR-QC-03','บันทึกสุ่มตรวจสินค้าคงคลังและตรวจก่อนจ่าย','SOP-VPR-QC-02','QC','รายสัปดาห์',7,'Q19,Q20','SKU / Lot / พาเลท',[
   it('จำนวนตัวอย่าง','1 ลัง 10 ซอง','num'),
   it('Critical (ซอง)','0','num',max=0),
   it('Major (ซอง)','≤ 1','num',max=1),
   it('อายุคงเหลือ','ตามเกณฑ์ลูกค้า'),
   it('สภาพลัง/พาเลท','ไม่บุบ ไม่ชื้น'),
   it('สถานะสินค้า','ปล่อยแล้ว (Released)')]),
 ('FO-VPR-QC-04','ทะเบียนตัวอย่างอ้างอิง (ตรวจรายเดือน)','SOP-VPR-QC-02','QC','รายเดือน',30,'ตู้ตัวอย่างอ้างอิง','SKU / Lot',[
   it('มีตัวอย่าง 2 ซอง','ครบ ติดป้าย SKU Lot วันรับ'),
   it('รา','ไม่พบรา'),
   it('ซองบวม/รั่ว','ไม่พบ'),
   it('กลิ่น/สี','ปกติ'),
   it('สภาพเก็บ','เก็บสภาพเดียวกับคลัง')]),
]
for code,name,sop,cat,freq,days,areas,ref,items in templates:
    for i,x in enumerate(items): x['no']=i+1
    out.append(f"INSERT OR IGNORE INTO form_templates (code,name,sop,category,frequency,freq_days,areas,ref_label,items) VALUES ({q(code)},{q(name)},{q(sop)},{q(cat)},{q(freq)},{days},{q(areas)},{q(ref)},{q(json.dumps(items,ensure_ascii=False))});")

courses = [
 ('TR-01','ปฐมนิเทศ: นโยบาย สุขลักษณะส่วนบุคคล สารก่อภูมิแพ้ Food Defense กฎพื้นที่','SOP-VPR-QA-03','ALL',12),
 ('TR-02','สุขลักษณะส่วนบุคคล (GHPs)','SOP-VPR-QA-07','QC,QCH,WH,STAFF',12),
 ('TR-03','เกณฑ์ข้อบกพร่อง SD-VPR-QC-01 และการตรวจรับรายพาเลท (OPRP-1/2)','SOP-VPR-QC-01','QC,QCH',12),
 ('TR-04','การคัด 100% และการสุ่มหลังคัด (WI-VPR-QC-02)','WI-VPR-QC-02','QC,QCH',12),
 ('TR-05','FEFO ป้ายสถานะ พื้นที่ Hold และการบล็อกสินค้า','SOP-VPR-QA-18','WH,QC,QCH',12),
 ('TR-06','การจัดการสารก่อภูมิแพ้และฉลากภาษาไทย','SOP-VPR-QA-13','QC,QCH,RA,NPD,HOT',12),
 ('TR-07','HACCP Codex 2022 และ ISO 22000:2018 (Food Safety Team)','SOP-VPR-QA-15','HOT,RA,NPD,QCH',24),
 ('TR-08','Internal Auditor ISO 22000 / GHPs-HACCP','SOP-VPR-QA-22','AUDITOR,HOT',36),
 ('TR-09','ระบบสอบกลับและการเรียกคืน (ทีมเรียกคืน)','SOP-VPR-QA-19','HOT,RA,WH,QCH,SALES,PU',12),
 ('TR-10','การควบคุมเอกสารและบันทึก','SOP-VPR-QA-01','DCC,QCH,HOT',24),
]
for c in courses:
    out.append(f"INSERT OR IGNORE INTO courses (code,name,sop,roles,validity_months) VALUES ({','.join(q(x) for x in c[:4])},{c[4]});")

info = [
 ('product_description','รายละเอียดสินค้า (Product Description)','FO-VPR-QA-41','กลุ่มสินค้า: ขนมและเบเกอรี่สำเร็จรูปบรรจุซองปิด (บิสกิต เวเฟอร์ ขนมปังกรอบ เค้กบรรจุซอง ช็อกโกแลต)\nลักษณะ: อาหารแห้ง/กึ่งแห้ง aw ต่ำ บรรจุซองปิดสนิทจากผู้ผลิตต่างประเทศ\nส่วนประกอบหลัก: แป้งสาลี น้ำตาล ไขมัน นม ไข่ โกโก้ ถั่ว (ตาม Spec ราย SKU)\nสารก่อภูมิแพ้: ตาม Allergen Matrix (FO-VPR-QA-36)\nบรรจุภัณฑ์: ซองพลาสติก/ฟอยล์ปิดผนึก ในกล่องกระดาษลูกฟูก บนพาเลท\nอายุสินค้า: 6–12 เดือน ตามผู้ผลิต\nการเก็บรักษา: อุณหภูมิห้อง ≤ 30 °C RH ≤ 75% หลีกเลี่ยงแสงแดด\nการกระจาย: รถขนส่งปิดทึบ สู่ศูนย์กระจายสินค้าลูกค้า (7-Eleven และรายอื่น)\nฉลาก: ฉลากภาษาไทยตามประกาศ สธ. 367/2557 พร้อมข้อความสารก่อภูมิแพ้'),
 ('intended_use','การใช้ที่ตั้งใจและกลุ่มผู้บริโภค','FO-VPR-QA-41','บริโภคได้ทันทีโดยไม่ต้องปรุง ผู้บริโภคทั่วไป\nกลุ่มเปราะบาง: ผู้แพ้อาหาร (ต้องอาศัยฉลากที่ถูกต้อง) เด็ก\nการใช้ผิดที่คาดได้: บริโภคหลังวันหมดอายุ เก็บในที่ร้อน/ชื้นหลังเปิดซอง'),
 ('flow_diagram','แผนภูมิกระบวนการ (Flow diagram)','FO-VPR-QA-42','1. รับตู้และตรวจซีล/เอกสาร (Q19)\n2. ตรวจรับรายพาเลท — OPRP-1 ฉลาก/สารก่อภูมิแพ้, OPRP-2 อายุคงเหลือ\n3. พักรอคัด (Quarantine)\n4. คัด 100% ห้องคัด Q20/1 → สินค้าผ่าน / สินค้าคัดออก (ทำลาย เคลม ตลาดรอง)\n5. สุ่มหลังคัด และปล่อยเข้าคลัง Q20\n6. จัดเก็บ (FEFO, ≤ 30 °C, RH ≤ 75%)\n7. ตรวจก่อนจ่าย และตรวจรถขาออก\n8. จ่ายสินค้าให้ลูกค้า\nทางแยก: สินค้า Hold/NCR → ตัดสิน → คัดซ้ำ / ทำลาย / คืนผู้ผลิต · สินค้ารับคืน → Hold เสมอ'),
 ('flow_verification','การยืนยันแผนภูมิกระบวนการหน้างาน','FO-VPR-QA-42','วันที่ยืนยัน: \nผู้ร่วมยืนยัน (FST): \nผลการยืนยัน / สิ่งที่แก้ไข: '),
 ('no_ccp_rationale','เหตุผลที่ไม่มี CCP','FO-VPR-QA-44','บริษัทไม่มีขั้นตอนการผลิตหรือขั้นตอนที่ใช้ขจัด/ลดอันตรายให้อยู่ในระดับยอมรับได้ด้วยค่าวิกฤตที่วัดได้แบบทันเวลา อันตรายที่มีนัยสำคัญ (สารก่อภูมิแพ้ไม่แสดงบนฉลาก, สินค้าอายุไม่พอ) ควบคุมด้วยการตรวจแบบสังเกต/ตรวจนับตามเกณฑ์การปฏิบัติ จึงจัดเป็น OPRP-1 และ OPRP-2 ตาม ISO 22000 ข้อ 8.5.2.4 หากมีการผลิตหรือแบ่งบรรจุในอนาคต ต้องทบทวนผ่าน Change Request'),
]
for k,t,f,v in info:
    out.append(f"INSERT OR IGNORE INTO haccp_info (key,title,form_code,value) VALUES ({q(k)},{q(t)},{q(f)},{q(v)});")

# hazards: step_no, step, type, hazard, source, L, S, control, q1..q5, class, justification, plan
H = [
 (1,'รับตู้และตรวจซีล/เอกสาร','PHYS','สิ่งแปลกปลอม/การปนเปื้อนจากตู้สกปรก ชำรุด','สภาพตู้ระหว่างขนส่ง',2,2,'ตรวจซีลและสภาพตู้ทุกตู้ (SOP-VPR-QC-01)',None,None,None,None,None,'PRP','ไม่มีนัยสำคัญ ควบคุมด้วย PRP การรับสินค้า',None),
 (1,'รับตู้และตรวจซีล/เอกสาร','CHEM','สินค้าถูกเปิด/ปลอมปนโดยเจตนาระหว่างขนส่ง','ซีลถูกเปิด',1,5,'ตรวจและถ่ายรูปซีล (SOP-VPR-QA-25)',None,None,None,None,None,'PRP','ควบคุมด้วย Food Defense (TACCP)',None),
 (2,'ตรวจรับรายพาเลท','ALLERGEN','สารก่อภูมิแพ้ไม่แสดงบนฉลากไทย/ข้อความไม่ตรง','ผู้ผลิตใช้ฉลากผิด Rev / สูตรเปลี่ยน',2,5,'ตรวจซองจริงเทียบฉลากที่อนุมัติและ Allergen Matrix ทุก Lot/พาเลท',1,0,1,0,0,'OPRP','อันตรายมีนัยสำคัญ ตาม Decision tree เข้าข่าย CCP แต่ไม่มีค่าวิกฤตที่วัดได้แบบทันเวลา (ตรวจแบบสังเกต) จึงจัดเป็น OPRP','OPRP-1'),
 (2,'ตรวจรับรายพาเลท','BIO','เชื้อราเจริญในสินค้าอายุเกิน/ใกล้หมดอายุ','อายุคงเหลือไม่พอ ขนส่งนาน',2,4,'ตรวจวันหมดอายุและคำนวณอายุคงเหลือเทียบเกณฑ์ทุก Lot',1,0,1,0,0,'OPRP','อันตรายมีนัยสำคัญ ควบคุมด้วยเกณฑ์การปฏิบัติ (อายุคงเหลือ) จึงจัดเป็น OPRP','OPRP-2'),
 (2,'ตรวจรับรายพาเลท','PHYS','สิ่งแปลกปลอมในซอง (โลหะ พลาสติก)','กระบวนการผลิตของผู้ผลิต',1,4,'ผู้ผลิตมีระบบ GMP/HACCP + สุ่มตรวจ (SOP-VPR-QA-05)',None,None,None,None,None,'PRP','โอกาสต่ำ ควบคุมที่ผู้ผลิตผ่าน Supplier approval',None),
 (4,'คัด 100% ห้องคัด','ALLERGEN','สารก่อภูมิแพ้ปนข้ามจากซองแตก','ซองแตก/หกรั่วบนโต๊ะคัด',2,3,'คัดทีละรายการ ทำความสะอาดเมื่อเปลี่ยนรายการ (SOP-VPR-QA-13, 08)',None,None,None,None,None,'PRP','สินค้าบรรจุปิด ความเสี่ยงต่ำ ควบคุมด้วย PRP',None),
 (4,'คัด 100% ห้องคัด','PHYS','แก้ว พลาสติกแข็ง ใบมีด ตกลงในสินค้า','อุปกรณ์ในห้องคัด',1,4,'ควบคุมแก้ว/พลาสติกแข็ง/ใบมีด (SOP-VPR-QA-14)',None,None,None,None,None,'PRP','ควบคุมด้วย PRP',None),
 (6,'จัดเก็บ','BIO','เชื้อรา/สินค้าชื้นจากอุณหภูมิความชื้นสูง','สภาพอากาศร้อนชื้น',2,3,'ควบคุม ≤ 30 °C RH ≤ 75% บันทึกวันละ 2 ครั้ง (SOP-VPR-QA-10)',None,None,None,None,None,'PRP','ควบคุมด้วย PRP สภาพคลัง',None),
 (6,'จัดเก็บ','PHYS','สัตว์พาหะกัดแทะซอง','สัตว์พาหะในคลัง',2,3,'ควบคุมสัตว์พาหะ (SOP-VPR-QA-09)',None,None,None,None,None,'PRP','ควบคุมด้วย PRP',None),
 (6,'จัดเก็บ','CHEM','ปนเปื้อนสารเคมีทำความสะอาด','สารเคมีวางใกล้สินค้า',1,3,'เก็บสารเคมีแยกมีกุญแจ ใช้เฉพาะที่อนุมัติ (SOP-VPR-QA-08)',None,None,None,None,None,'PRP','ควบคุมด้วย PRP',None),
 (8,'จ่ายและขนส่ง','CHEM','ปนเปื้อนจากรถขนส่ง/ขนร่วมสารเคมี','รถไม่สะอาด',1,3,'ตรวจรถขาออกทุกเที่ยว (SOP-VPR-QA-10)',None,None,None,None,None,'PRP','ควบคุมด้วย PRP การขนส่ง',None),
]
for h in H:
    sn,st,ty,hz,src,L,S,cm,q1,q2,q3,q4,q5,cl,jus,plan = h
    sc=L*S; sig = 1 if sc>=8 else 0
    out.append(f"INSERT INTO hazards (step_no,step,hazard_type,hazard,source,likelihood,severity,score,significant,control_measure,q1,q2,q3,q4,q5,classification,justification,plan_code) SELECT {sn},{q(st)},{q(ty)},{q(hz)},{q(src)},{L},{S},{sc},{sig},{q(cm)},{q(q1)},{q(q2)},{q(q3)},{q(q4)},{q(q5)},{q(cl)},{q(jus)},{q(plan)} WHERE NOT EXISTS (SELECT 1 FROM hazards WHERE step_no={sn} AND hazard={q(hz)});".replace("'None'","NULL"))

plans = [
 ('OPRP-1','OPRP','2. ตรวจรับรายพาเลท','สารก่อภูมิแพ้ไม่แสดง/แสดงไม่ถูกต้องบนฉลากภาษาไทย','ตรวจซองจริงเทียบฉลากที่อนุมัติ (RA) และ Allergen Matrix',
  'ฉลากไทยและข้อความสารก่อภูมิแพ้ตรงกับฉลากที่อนุมัติ 100% ของตัวอย่าง (ไม่ตรง 1 ซอง = ไม่ผ่าน)',
  'ฉลากไทย ข้อความสารก่อภูมิแพ้','สุ่มซองจากพาเลทเทียบภาพฉลากอ้างอิงในระบบ','ทุกพาเลท/ทุก Lot','พนักงาน QC',
  'Hold พาเลทและ Lot เดียวกันทันที เปิด NCR (Critical) แจ้ง Head of Technical','วิเคราะห์สาเหตุ ออก SCAR ภายใน 2 วันทำการ คัด 100%/ติดฉลากแก้ไขโดยได้รับอนุมัติ RA หรือคืนผู้ผลิต',
  'หัวหน้า QC ทวนสอบบันทึกทุกวัน · ทดสอบความตรงกันของผู้ตรวจรายไตรมาส ≥ 90% · Audit ภายใน','FO-VPR-QC-01, FO-VPR-QA-49','ทดสอบความตรงกันของผู้ตรวจ (FO-VPR-QA-46)'),
 ('OPRP-2','OPRP','2. ตรวจรับรายพาเลท','สินค้าอายุไม่พอ เสื่อมสภาพ/เชื้อราก่อนถึงผู้บริโภค','ตรวจวันผลิต/หมดอายุ คำนวณอายุคงเหลือเทียบเกณฑ์',
  'อายุคงเหลือตอนรับ ≥ เกณฑ์ในระบบ (ค่าตั้ง receiving_min_remaining_pct) และตอนจ่าย ≥ ข้อกำหนดลูกค้า',
  'วันหมดอายุ อายุคงเหลือ (%)','ระบบคำนวณอัตโนมัติจากวันหมดอายุและอายุสินค้า','ทุกพาเลท/ทุก Lot และทุกการจ่าย','พนักงาน QC / คลัง',
  'Hold และเปิด NCR อัตโนมัติ ห้ามจ่ายให้ลูกค้าที่เกณฑ์ไม่ผ่าน','เจรจาผู้ผลิตลดเวลาขนส่ง ปรับรอบสั่งซื้อ SCAR กรณีซ้ำ',
  'หัวหน้า QC ทวนสอบบันทึกทุกวัน · ทบทวนข้อร้องเรียนอายุสินค้ารายเดือน','FO-VPR-QC-01, FO-VPR-QC-03','ระบบบล็อกการจ่ายที่ต่ำกว่าเกณฑ์ (ทดสอบ UAT)'),
]
for p in plans:
    out.append(f"INSERT OR IGNORE INTO control_plans (code,ctype,step,hazard,control_measure,criteria,mon_what,mon_how,mon_frequency,mon_who,correction,corrective_action,verification,records,validation) VALUES ({','.join(q(x) for x in p)});")

T = [
 ('TACCP','ตู้สินค้าระหว่างขนส่ง','การเปิดตู้และปนเปื้อนโดยเจตนา',2,5,'ซีลตู้ ตรวจและถ่ายรูปซีลทุกตู้','ตรวจซีลซ้อน/ร่องรอยงัด แจ้งผู้ขนส่ง','หัวหน้า QC'),
 ('TACCP','ห้องคัด Q20/1 (สินค้าคัดขณะลังเปิด)','พนักงาน/บุคคลภายนอกปนเปื้อนสินค้าโดยเจตนา',1,5,'จำกัดสิทธิ์เข้า ห้องคัดมีผู้ควบคุม','CCTV ครอบคลุมโต๊ะคัด สุ่มตรวจหลังคัด','หัวหน้า QC'),
 ('TACCP','คลังสินค้า Q19/Q20','บุคคลภายนอกเข้าพื้นที่โดยไม่ได้รับอนุญาต',2,4,'สมุดผู้มาติดต่อ ผู้นำพา กุญแจมีทะเบียน','CCTV ที่ประตู ตรวจทะเบียนกุญแจรายวัน','ผู้จัดการคลังสินค้า'),
 ('TACCP','พนักงานไม่พอใจ','การกระทำโดยเจตนาจากภายใน',1,4,'คัดกรองพนักงาน ช่องทางร้องเรียน','สังเกตพฤติกรรม ทบทวนสิทธิ์เข้าออกเมื่อพ้นสภาพ','HR'),
 ('VACCP','ช็อกโกแลต/สินค้าแบรนด์ดังราคาสูง','สินค้าปลอม/สินค้าเลียนแบบผ่านตัวแทนหลายทอด',2,4,'ซื้อตรงจากผู้ผลิตใน ASL มีหนังสือแต่งตั้ง','เทียบบรรจุภัณฑ์กับตัวอย่างอนุมัติทุก Lot ตรวจราคาที่ต่ำผิดปกติ','จัดซื้อ'),
 ('VACCP','วันหมดอายุบนซอง','การพิมพ์ทับ/แก้ไขวันหมดอายุ',2,4,'ตรวจวันที่ตอนรับ (OPRP-2)','ตรวจร่องรอยพิมพ์ทับ ฉลากซ้อน','หัวหน้า QC'),
 ('VACCP','ผลิตภัณฑ์ที่มีถั่ว/นม','การทดแทนวัตถุดิบโดยผู้ผลิตโดยไม่แจ้ง (สารก่อภูมิแพ้แฝง)',1,5,'Spec และ Allergen declaration จากผู้ผลิต','ขอผลวิเคราะห์สารก่อภูมิแพ้ปีละครั้งสำหรับผู้ผลิตความเสี่ยงสูง','Head of Technical'),
]
for t in T:
    a,tg,th,L,I,ex,mi,ow = t; sc=L*I; lv='HIGH' if sc>=12 else 'MEDIUM' if sc>=6 else 'LOW'
    out.append(f"INSERT INTO threat_assessments (atype,target,threat,likelihood,impact,score,level,existing_controls,mitigation,owner) SELECT {q(a)},{q(tg)},{q(th)},{L},{I},{sc},{q(lv)},{q(ex)},{q(mi)},{q(ow)} WHERE NOT EXISTS (SELECT 1 FROM threat_assessments WHERE target={q(tg)} AND threat={q(th)});")

sql = "\n".join(out) + "\n"
parts = []
for x in out:
    chunks = x.strip().split(";\n") if x.lstrip().startswith("CREATE") else [x.strip()]
    for y in chunks:
        y = y.strip().rstrip(";").strip()
        if y: parts.append(y)
open(os.path.join(ROOT,'migrations','0002_phase2.sql'),'w',encoding='utf-8').write("-- Phase 2: attachments, PRP form engine, training, supplier, HACCP plan, TACCP/VACCP\n" + sql)
open(os.path.join(ROOT,'src','seed','phase2.js'),'w',encoding='utf-8').write("// generated by tools/gen_phase2.py\nexport default " + json.dumps(parts, ensure_ascii=False, indent=0) + ";\n")
print('ok', len(sql))
