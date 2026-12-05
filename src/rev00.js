// Migration v5: align in-app forms with the Rev.00 controlled SOP/WI set (Neng, Dec 2026).
// FG columns come from FG_V5 in fg.js. PRP checklist items below quote the SOP step they come from.
import { FG_V5 } from './fg.js';

const pf = (item, standard) => ({ item, standard, type: 'pf' });
// [form code, items to add (skipped when an item with the same name exists), item standards to replace]
const ADD = [
  ['FO-VPR-QA-25', [pf('ของเสียและสินค้าคัดออก', 'นำออกจากห้องคัดและ Q19 ทุกสิ้นวัน ไม่ค้างคืน พื้นที่พักขยะนอกอาคารปิดมิดชิด (SOP-VPR-QA-12 ข้อ 2)')],
    { 'ชั้นวาง/พาเลท': 'ชั้นวางและผนังทำความสะอาดรายสัปดาห์ ไม่มีฝุ่นสะสม ใยแมงมุม ตาม Master Cleaning Schedule (SOP-VPR-QA-08 ข้อ 3)' }],
  ['FO-VPR-QA-28', [pf('ไม่มีเหยื่อพิษในอาคาร', 'ในอาคารใช้กับดักกาว/กรงไม่มีพิษเท่านั้น เครื่องดักแมลงไฟฟ้าไม่ติดตั้งเหนือสินค้าเปิด (SOP-VPR-QA-09 ข้อ 2)')],
    { 'จำนวนจุดที่พบสัตว์/ร่องรอย': '0 จุดในอาคาร · พบ → แจ้งหัวหน้า QC ทันที ตรวจ/Hold สินค้ารอบจุด เรียกผู้รับเหมาภายใน 24 ชม. (SOP-VPR-QA-09 ข้อ 4)' }],
  ['FO-VPR-QA-31', [pf('ช่องเปิดอาคาร', 'ประตูปิดสนิท ม่าน/ตาข่ายช่องลมไม่ชำรุด อุดรูท่อ ไม่มีช่องเปิด (ซ่อมภายใน 7 วัน) (SOP-VPR-QA-09 ข้อ 1)'),
    pf('ภาชนะของเสีย', 'แยกประเภทด้วยภาชนะมีฝาปิดสีต่างกัน สินค้ารอทำลายใช้ภาชนะสีแดง ไม่มีของเสียปนพื้นที่สินค้า (SOP-VPR-QA-12 ข้อ 1)')], {}],
  ['FO-VPR-QA-36', [pf('ถ่ายรูปหลักฐาน', 'ถ่ายรูปสินค้าก่อนและระหว่างทำลาย (SOP-VPR-QA-12 ข้อ 3)')], {}],
  ['FO-VPR-WH-03', [], { 'จำนวนตัวอย่าง': 'สุ่ม 1 พาเลทต่อ SKU ต่อสัปดาห์ เปิด 1 ลัง ตรวจ 10 ซองตามรายการไม่เปิดซองของ SD-VPR-WH-01 (SOP-VPR-QC-01 ข้อ 3)' }],
];
// FO-VPR-QA-38 follows SOP-VPR-QA-13 step 4 (bag the broken pack, wipe, check and remove soiled neighbours)
const QA38 = [
  pf('แยกซองแตก', 'ใส่ถุงปิดปากทันที ไม่วางปนกับซองที่ดี'),
  { item: 'สารก่อภูมิแพ้ในสินค้าที่แตก/หก', standard: 'ระบุตาม Allergen Matrix (FO-VPR-QA-37)', type: 'text' },
  pf('เช็ดทำความสะอาดพื้นที่', 'ใช้ชุดจัดการหกรั่วประจำพื้นที่ ไม่มีเศษหรือผงเหลือ'),
  pf('ตรวจซองรอบข้าง', 'ซองที่เปื้อนผงหรือสัมผัสสินค้าที่หก คัดออก'),
  { item: 'จำนวนซองที่คัดออก', standard: 'บันทึกจำนวน', type: 'num' },
  pf('ตรวจปล่อยพื้นที่', 'QC ตรวจด้วยสายตา (Allergen test ถ้ามีชุดตรวจ) ก่อนเริ่มงานหรือเปลี่ยนรายการ'),
];

export async function updateTemplates(db) {
  const rows = (await db.prepare('SELECT code, items FROM form_templates').all()).results;
  const by = Object.fromEntries(rows.map((r) => [r.code, r]));
  const stmts = [];
  for (const [code, add, replace] of ADD) {
    if (!by[code]) continue;
    const items = JSON.parse(by[code].items || '[]');
    for (const it of items) if (replace[it.item]) it.standard = replace[it.item];
    for (const it of add) if (!items.some((x) => x.item === it.item)) items.push(it);
    items.forEach((it, i) => { it.no = i + 1; });
    stmts.push(db.prepare('UPDATE form_templates SET items = ? WHERE code = ?').bind(JSON.stringify(items), code));
  }
  if (by['FO-VPR-QA-38']) {
    stmts.push(db.prepare('UPDATE form_templates SET items = ? WHERE code = ?').bind(JSON.stringify(QA38.map((it, i) => ({ ...it, no: i + 1 }))), 'FO-VPR-QA-38'));
  }
  if (stmts.length) await db.batch(stmts);
}

export async function migrateV5(db) {
  for (const sql of FG_V5) {
    try { await db.prepare(sql).run(); } catch (e) { if (!/duplicate column/i.test(String(e.message))) throw e; }
  }
  await updateTemplates(db);
}
