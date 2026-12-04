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

## Deploy (Cloudflare Pages)
ฐานข้อมูล D1 `qms-vpr-db` (APAC) สร้างและลง schema ไว้แล้ว — binding อยู่ใน `wrangler.toml`
โครงสร้าง: `public/` หน้าเว็บ · `functions/api/[[path]].js` API (Pages Functions) · `src/` ตรรกะระบบ · `migrations/` schema

Pages project ที่เชื่อม GitHub repo นี้ จะ deploy เองทุกครั้งที่ push ขึ้น `main`
ตั้งค่า Build: Framework preset = None · Build command = (เว้นว่าง) · Build output directory = `public`

เปิดเว็บครั้งแรก → สร้างบัญชีผู้ดูแล (Head of Technical) → ระบบโหลดทะเบียนเอกสาร Gap Checklist และข้อมูลตัวอย่าง (DEMO) ให้อัตโนมัติ

## พัฒนาในเครื่อง
```
npm install && npm run db:local && npm run dev
```
