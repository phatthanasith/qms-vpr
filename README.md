# QMS-VPR · ระบบความปลอดภัยอาหารและคุณภาพ (Cloudflare Workers + D1)

Web application สำหรับ บริษัท แวลู่พลัส รีเทล จำกัด แปลงระบบ FSMS (QMS-VPR Rev.00) เป็นดิจิทัล
ตาม Codex CXC 1-1969 (GHPs & HACCP 2022) · ISO 22000:2018 · กฎหมายอาหารไทย · ข้อกำหนด QA 7-Eleven

## โมดูลใน MVP (Rev.00)
| โมดูล | เอกสารอ้างอิง | กฎสำคัญที่ระบบบังคับ |
|---|---|---|
| Dashboard & KPI | SOP-VPR-QA-23 | KPI คำนวณจากข้อมูลจริง, แจ้งเตือน Hold/NCR/CAR/อุณหภูมิ/ใบรับรอง |
| ควบคุมเอกสาร | SOP-VPR-QA-01 | DAR ลงนาม 3 ระดับ, Rev อัตโนมัติ, ฉบับเก่า Obsolete, กดรับทราบ, ทะเบียนเอกสาร 103 ฉบับ (QM, SOP 27, WI/SD, FO 71) |
| ตรวจรับตู้/พาเลท | SOP-VPR-QC-01, FO-VPR-QC-01 | สุ่มทุกพาเลท, OPRP-1/OPRP-2 ไม่ผ่าน หรือ Critical → Hold + NCR อัตโนมัติ |
| คัด 100% & ปล่อย | WI-VPR-QC-02, FO-VPR-QC-02 | ผลต่างยอดต้อง = 0, สุ่มหลังคัด, หัวหน้า QC ลงนามปล่อย |
| Hold / NCR | SOP-VPR-QA-18 | Head of Technical ตัดสินเท่านั้น, 3 วันทำการ, ห้ามปล่อย Critical |
| จ่ายสินค้า | SOP-VPR-QA-10, SOP-VPR-QC-02 | จ่ายเฉพาะ Released, FEFO, อายุคงเหลือตามลูกค้า, ตรวจรถ |
| อุณหภูมิ/ความชื้น | FO-VPR-QA-29 | ≤ 30 °C RH ≤ 75%, เกินเกณฑ์ต้องบันทึกการแก้ไข, ผู้ทวนสอบ ≠ ผู้บันทึก |
| สอบกลับ / Mock recall | SOP-VPR-QA-17, 19 | One step back/forward, Mass balance, จับเวลา ≤ 2 ชม., Hold ทั้ง Lot |
| ข้อร้องเรียน | SOP-VPR-QA-20 | ต้องมี SKU+Lot, ด้านความปลอดภัยเร่งด่วน, กำหนดตอบรับ/รายงาน |
| CAPA | SOP-VPR-QA-21 | 5 Why, Major 30 / Minor 60 วัน, ปิดโดย Head of Technical |
| Internal Audit / Gap | SOP-VPR-QA-22 | Gap Checklist 51 ข้อ, คะแนน (C+0.5P)/N×100, NC → CAR อัตโนมัติ |
| Audit trail / E-signature | ISO 22000 7.5.3 | บันทึกทุกการเปลี่ยนแปลง ไม่มีการลบ, ลงนามด้วยรหัสผ่าน |

## Deploy (Cloudflare Workers Builds)
โปรเจกต์ใน Cloudflare ที่เชื่อม repo นี้ใช้ Deploy command `npx wrangler deploy` และจะ deploy เองทุกครั้งที่ push ขึ้น `main`
- ฐานข้อมูล D1 ชื่อ `qms-vpr-db` ถูกสร้างอัตโนมัติในบัญชี Cloudflare ตอน deploy ครั้งแรก (wrangler automatic provisioning)
- ตารางทั้งหมดถูกสร้างอัตโนมัติเมื่อเปิดเว็บครั้งแรก (schema ใน `migrations/0001_schema.sql`)
- URL: `https://qms-vpr.<subdomain>.workers.dev`

เปิดเว็บครั้งแรก → สร้างบัญชีผู้ดูแล (Head of Technical) → ระบบโหลดทะเบียนเอกสาร Gap Checklist และข้อมูลตัวอย่าง (DEMO) ให้อัตโนมัติ

## พัฒนาในเครื่อง
```
npm install && npm run dev
```

## Phase 2 (เพิ่มเติม)

| โมดูล | เมนู | อ้างอิง |
|---|---|---|
| รูปถ่าย/ไฟล์แนบ (ย่อรูปอัตโนมัติ ≤ 1600 px เก็บใน D1, ลบไม่ได้ ยกเลิกได้พร้อมเหตุผล) | ปุ่ม 📷 ในตรวจรับตู้/พาเลท, NCR, ข้อร้องเรียน, CAPA, PRP, อบรม, SCAR | ALCOA+ |
| PRP ประจำวัน/สัปดาห์ 14 แบบฟอร์ม: FO-VPR-QA-20, 21, 24, 27, 30, 31, 33, 35, 37, 39, 40, 66, FO-VPR-QC-03, 04 — เตือนครบกำหนด, ไม่ผ่านต้องมีการแก้ไข, เปิด NCR ได้, ทวนสอบด้วยลายเซ็นอิเล็กทรอนิกส์ (ผู้ทวนสอบ ≠ ผู้บันทึก), พิมพ์แบบฟอร์มเปล่า/บันทึก/ทะเบียน | PRP ประจำวัน/สัปดาห์ | SOP-VPR-QA-07..14, 25, QC-02 |
| อบรม: หลักสูตร 10 หลักสูตร, Training Matrix ตามตำแหน่ง, ประวัติ, ประเมินประสิทธิผล, ตรวจสุขภาพประจำปี (เตือน 30 วัน) | อบรม & สุขภาพ | SOP-VPR-QA-03, 07 |
| ผู้ผลิต: ประเมินผู้ผลิตใหม่ FO-14 (≥ 70% + ใบรับรอง → HoT อนุมัติเข้า ASL), Scorecard FO-16 (ดึงข้อมูล Lot/Critical/ข้อร้องเรียนอัตโนมัติ, ผ่าน ≥ 80), SCAR FO-17 (ตอบ 7 วัน ทวนสอบ Lot ถัดไปก่อนปิด) | ผู้ผลิต / SCAR | SOP-VPR-QA-05 |
| HACCP: ทีม FST, รายละเอียดสินค้า/Flow (FO-41/42), วิเคราะห์อันตราย FO-43 + Decision tree, แผน OPRP-1/OPRP-2 FO-44, เหตุผลที่ไม่มี CCP | HACCP / OPRP Plan | SOP-VPR-QA-15 |
| TACCP FO-65 / VACCP FO-67 พร้อม Risk matrix | TACCP / VACCP | SOP-VPR-QA-25, 26 |

ฐานข้อมูลอัปเกรดเองอัตโนมัติ (ตาราง `app_migrations`): v1 = Phase 1, v2 = Phase 2 — ข้อมูลเดิมไม่ถูกแตะ
ข้อมูลตั้งต้น Phase 2 สร้างจาก `tools/gen_phase2.py` → `migrations/0002_phase2.sql` และ `src/seed/phase2.js`
ทดสอบ: `npx wrangler dev` แล้ว `node tests/uat-phase1.mjs && node tests/uat-phase2.mjs`

## โมดูลตรวจรับและคัด FG นำเข้า (แทนหน้าตรวจรับ/คัดเดิม)

เมนู **หน้างาน → ตรวจรับ & คัด FG นำเข้า** แทนแบบฟอร์มกระดาษ FO-VPR-QC-01 ส่วน ก/ข และ FO-VPR-QC-02 ตาม SOP-VPR-QC-01, WI-VPR-QC-01/02, SD-VPR-QC-01 Rev.00

| ขั้น | สิ่งที่ระบบบังคับ |
|---|---|
| ① ตรวจตู้ | 8 ข้อครบทุกข้อ · seal/pest/docs/label/shelf ไม่ผ่าน → Hold ทั้ง Lot · clean/odor/cartons → เข้มงวด · พรีวิวแผนสด |
| ②–④ สุ่มรายพาเลท | แผน Stratified (มอก. 465 / ISO 2859-1) เก็บใน DB ตอนสร้าง Lot · ผลรวม n ตรงพอดี · ห้ามบันทึกซ้ำ (WI 5.7.3) · Critical 1 ซอง หรือ *C ครบทุกกลุ่ม → Hold ทันที · ครบทุกพาเลท → P / PC |
| Hold | Head of Technical ตัดสิน PC/R เท่านั้น (ต้องมีเหตุผล + ลงนามด้วยรหัสผ่าน) · PC แล้วพบ Critical ใหม่ → Hold อีกครั้ง |
| ⑤–⑥ คัด 100% | เริ่มได้เมื่อสุ่มครบ + P หรือ PC ที่ลงนามแล้ว · คัดเกินยอดพาเลทไม่ได้ · ผู้สุ่มหลังคัดต้องไม่ใช่ผู้คัด · ปกติตั้ง 1/3/5 เข้มงวดทุกตั้ง |
| ⑦–⑧ กระทบยอดและปล่อย | ผลต่าง = 0 · หัวหน้า QC ขึ้นไปลงนาม · ส่งยอดผ่านเข้าทะเบียนคลัง Q20 (ใช้กับจ่ายสินค้า/FEFO/สอบกลับ) เมื่อรหัสสินค้าตรงกับ SKU ในข้อมูลหลักและมี BBF |

- บทบาท: `qc` = พนักงาน QC, `qc_lead` = หัวหน้า QC, `head_tech` = Head of Technical (ตำแหน่งเดิมในระบบ)
- ตรวจสิทธิ์และข้อมูลซ้ำที่เซิร์ฟเวอร์ทุกครั้ง · ทุกการบันทึกของ Lot อยู่ใน batch เดียว (atomic) พร้อมล็อกแบบ version ต่อ Lot
- audit log ทุกการกระทำ (ตาราง `audit_log`, entity `fg_lot`) แก้หรือลบไม่ได้ · แท็บ "ประวัติ" ในหน้า Lot
- กฎทั้งหมดอยู่ที่ `public/fg-rules.js` ใช้ร่วมกันทั้งหน้าบ้านและหลังบ้าน · API ที่ `src/fg.js` · หน้าจอที่ `public/fg.js`
- ลงทะเบียนเอง → "รออนุมัติ" → Head of Technical อนุมัติและกำหนดบทบาทที่ **ระบบ → อนุมัติผู้ใช้ & สิทธิ์** · เข้าระบบด้วยอีเมลหรือชื่อผู้ใช้
- ลืมรหัสผ่าน: ส่งรหัสยืนยัน 6 หลักทางอีเมลผ่าน Resend เมื่อตั้งค่า secret `RESEND_API_KEY` และตัวแปร `MAIL_FROM` (อีเมลผู้ส่งจากโดเมนที่ยืนยันแล้ว) ใน Cloudflare · ถ้ายังไม่ตั้ง ระบบจะแจ้งให้ติดต่อ Head of Technical รีเซ็ตให้
- ฐานข้อมูล migration v3 (ตาราง `fg_*`, คอลัมน์ `users.email/approved`) ข้อมูลเดิมไม่ถูกแตะ

ทดสอบ: `npm test` (unit test กรณีทดสอบข้อ 9 ทั้ง 8 กรณี) และ `node tests/uat-fg.mjs` ขณะรัน `npx wrangler dev`
