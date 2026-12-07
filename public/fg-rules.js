// FG import receiving, sampling and sorting rules (SOP-VPR-WH-01, WI-VPR-WH-01/02, SD-VPR-WH-01 Rev.00).
// Defect names follow the defect card SD-VPR-WH-01 printed with FO-VPR-WH-01/02.
// Shared by the Worker (server-side enforcement) and the browser (live preview). Pure functions, no I/O.
// Sampling plan: TIS 465 part 1-2554 / ISO 2859-1. Unopened = General Level I, AQL Major 1.0 / Minor 2.5;
// opened = Special S-2.

// Table 2-3: [max lot size (packs), n unopened, n opened, Re unopened Major, Re unopened Minor, Re opened Major, Re opened Minor]
export const SAMPLING_TABLE = [
  [280, 20, 13, 1, 2, 1, 2],
  [500, 20, 13, 1, 2, 1, 2],
  [1200, 50, 13, 2, 3, 1, 2],
  [3200, 50, 13, 2, 4, 1, 2],
  [10000, 80, 13, 3, 6, 1, 2],
  [35000, 125, 13, 4, 8, 1, 2],
  [150000, 200, 20, 6, 11, 1, 2],
  [500000, 315, 20, 8, 15, 1, 2],
  [Infinity, 500, 20, 11, 22, 1, 2],
];

// SD-VPR-WH-01 defect card. sev: STAR = *Critical/Major, CRIT = Critical, MAJOR, MINOR
export const DEFECTS = [
  ['C1', 'STAR', 'เชื้อรา (ทุกขนาด)'], ['C2', 'STAR', 'สิ่งแปลกปลอม / เส้นผม'], ['C3', 'CRIT', 'แมลง ซากสัตว์ ร่องรอยกัดแทะ'],
  ['C4', 'STAR', 'กลิ่นบูด เปรี้ยว หืน สารเคมี'], ['C5', 'CRIT', 'เมือก / Rope'], ['C6', 'CRIT', 'ซองบวม พองแข็ง'],
  ['C7', 'CRIT', 'ซองดูดความชื้นฉีก ผงรั่วปนขนม'], ['C8', 'STAR', 'หมดอายุ / วันที่ผิด'],
  ['C9', 'CRIT', 'ไม่มีวันที่ / อ่านไม่ได้'], ['C10', 'CRIT', 'ฉลากไทย/อย./สารก่อภูมิแพ้ ไม่มี-ไม่ตรง'],
  ['C11', 'CRIT', 'ผิดรายการ / ปะปน'],
  ['M1', 'MAJOR', 'ซีลรั่ว ไม่สนิท'], ['M2', 'MAJOR', 'ซองฉีก มีรู'], ['M3', 'MAJOR', 'ไม่มีซองดูดความชื้น/แผ่นเอทานอล'],
  ['M4', 'MAJOR', 'วันที่ไม่ตรงลัง/เอกสาร'], ['M5', 'MAJOR', 'อายุคงเหลือต่ำกว่าเกณฑ์ (ระดับ Lot)'], ['M6', 'MAJOR', 'บาร์โค้ดสแกนไม่ได้'],
  ['M7', 'MAJOR', 'แตกหัก ยุบ ผิดรูปชัดเจน'], ['M8', 'MAJOR', 'น้ำหนักขาด / จำนวนชิ้นไม่ตรง'], ['M9', 'MAJOR', 'ไส้ ไม่มี น้อย ทะลัก เปลี่ยนสี'],
  ['M10', 'MAJOR', 'เนื้อสัมผัสผิด ไหม้ ดิบ ซีด'], ['M11', 'MAJOR', 'กลิ่น/รสอับเล็กน้อย'], ['M12', 'MAJOR', 'จุดดำบนซองดูดความชื้น'],
  ['m1', 'MINOR', 'วันที่จาง เอียง (อ่านได้)'], ['m2', 'MINOR', 'ฉลากซีด เลอะ (อ่านได้)'], ['m3', 'MINOR', 'ซองยับ รอยกด ขีดข่วน'],
  ['m4', 'MINOR', 'ลังบุบ เปื้อน'], ['m5', 'MINOR', 'แตกเล็กน้อย รูปทรง/สีไม่สม่ำเสมอ'], ['m6', 'MINOR', 'เศษขนมร่วงในซอง'],
].map(([code, sev, name]) => ({ code, sev, name }));
export const DEFECT = Object.fromEntries(DEFECTS.map((d) => [d.code, d]));
export const NO_TASTE_CODES = ['C1', 'C4', 'C5', 'C6'];

// FO-VPR-WH-01 part A (paper form Rev.00), SOP-VPR-WH-01 7.2-7.4.
// fail: HOLD = Hold the lot at once (Head of Technical decides) · DOCS = Hold awaiting documents · STRICT = strict sorting.
// na: the item may be marked "not required" (COA / Health Certificate only when the Spec or customer asks for it).
export const CONTAINER_SECTIONS = [
  { no: 1, title: 'ข้อมูลตู้คอนเทนเนอร์' },
  { no: 2, title: 'ตรวจเอกสารนำเข้าและฉลากภาษาไทย (OPRP-1)' },
];
export const CONTAINER_CHECKS = [
  { key: 'seal', sec: 1, label: 'สภาพซีลสมบูรณ์ เลขซีลตรงเอกสาร', ref: 'Food Defense', fail: 'HOLD' },
  { key: 'tamper', sec: 1, label: 'ไม่มีร่องรอยงัดแงะ', ref: 'Food Defense', fail: 'HOLD' },
  { key: 'clean', sec: 1, label: 'ภายในตู้สะอาด', ref: 'SOP 7.2', fail: 'STRICT' },
  { key: 'dry', sec: 1, label: 'ไม่มีคราบน้ำ / ความชื้น', ref: 'SOP 7.2', fail: 'STRICT' },
  { key: 'odor', sec: 1, label: 'ไม่มีกลิ่นผิดปกติ', ref: 'SOP 7.2', fail: 'STRICT' },
  { key: 'pest', sec: 1, label: 'ไม่มีแมลง / ร่องรอยสัตว์', ref: 'SOP 7.2', fail: 'HOLD' },
  { key: 'chem', sec: 1, label: 'ไม่มีสารเคมี / สินค้าอื่นปน', ref: 'SOP 7.2', fail: 'HOLD' },
  { key: 'docs', sec: 2, label: 'CI/PI, Packing List และ PO ตรงกัน (รายการ Lot MFD BBF จำนวนลัง)', ref: 'ข้อ 1', fail: 'DOCS' },
  { key: 'permit', sec: 2, label: 'ใบอนุญาตนำเข้าและทะเบียน อย. ของทุกรายการยังไม่หมดอายุ', ref: 'ข้อ 2', fail: 'HOLD' },
  { key: 'label', sec: 2, label: 'ฉลากภาษาไทยครบและตรงกับฉลากที่อนุมัติ (ชื่อ ผู้นำเข้า ปริมาณสุทธิ วันที่)', ref: 'ข้อ 3', fail: 'HOLD' },
  { key: 'fda', sec: 2, label: 'เลข อย. บนฉลากตรงกับทะเบียน', ref: 'ข้อ 4', fail: 'HOLD' },
  { key: 'allergen', sec: 2, label: 'ข้อความ "ข้อมูลสำหรับผู้แพ้อาหาร" ตรงกับ Spec ผู้ผลิต', ref: 'ข้อ 5', fail: 'HOLD' },
  { key: 'coa', sec: 2, label: 'COA / Health Certificate (เฉพาะรายการที่ Spec หรือลูกค้ากำหนด)', ref: 'ข้อ 6', fail: 'DOCS', na: true },
];
// Lots recorded before the Rev.00 paper form (8 items) keep their own labels for display and printing.
// Container-level checks are made once per container (part A header); item checks once per FG item / lot line.
export const ITEM_CHECK_KEYS = ['permit', 'label', 'fda', 'allergen', 'coa'];
export const isItemCheck = (key) => ITEM_CHECK_KEYS.includes(key);
export const CONTAINER_ONLY_CHECKS = CONTAINER_CHECKS.filter((c) => !isItemCheck(c.key));
export const ITEM_CHECKS = CONTAINER_CHECKS.filter((c) => isItemCheck(c.key));

/** Outcome of the container-level part only (no item checks, no shelf life). Same shape as containerOutcome. */
export function containerOnlyOutcome(checks) {
  const holds = [], docs = [], stricts = [];
  for (const c of CONTAINER_ONLY_CHECKS) {
    const v = checks?.[c.key];
    if (v !== true && v !== false) throw new Error(`กรุณาตรวจให้ครบทุกข้อ: ${c.label}`);
    if (!v) (c.fail === 'HOLD' ? holds : c.fail === 'DOCS' ? docs : stricts).push(c);
  }
  const reasons = [];
  if (holds.length) reasons.push('ใบตรวจตู้ไม่ผ่าน: ' + holds.map((c) => `${c.label} (${c.ref})`).join(', '));
  if (docs.length) reasons.push('Hold รอเอกสาร: ' + docs.map((c) => c.label).join(', '));
  return { hold: reasons.length > 0, strict: stricts.length > 0, reason: reasons.join(' · ') || null,
    strictReason: stricts.length ? 'สภาพภายในตู้ไม่ปกติ → ตรวจแบบเข้มงวด: ' + stricts.map((c) => c.label).join(', ') : null };
}

/** Bangkok calendar date (YYYY-MM-DD) of an ISO / SQLite UTC timestamp, for daily sorting records. */
export function workDate(ts) {
  const d = ts ? new Date(String(ts).replace(' ', 'T') + (/[zZ+]/.test(String(ts).slice(10)) ? '' : 'Z')) : new Date();
  return new Date(d.getTime() + 7 * 3600000).toISOString().slice(0, 10);
}

/** Sorting progress for one lot: per-pallet packs to sort / sorted / left, per-day totals, running totals. */
export function sortProgress(lot, pallets, sortRows) {
  const per = pallets.map((p) => {
    const rows = sortRows.filter((r) => r.pallet_id === p.id);
    const toSort = p.cartons * lot.packs_per_carton - p.plan_opened;
    const sorted = rows.reduce((a, r) => a + r.packs_in, 0);
    return { pallet_id: p.id, pallet_no: p.pallet_no, toSort, sorted, left: toSort - sorted,
      pass: rows.reduce((a, r) => a + r.packs_pass, 0), reject: rows.reduce((a, r) => a + r.packs_reject, 0),
      state: sorted === 0 ? 'wait' : sorted < toSort ? 'doing' : 'done' };
  });
  const days = {};
  for (const r of sortRows) {
    const d = r.work_date || workDate(r.created_at);
    const x = (days[d] ||= { date: d, packs_in: 0, pass: 0, reject: 0, rows: 0, pallets: new Set() });
    x.packs_in += r.packs_in; x.pass += r.packs_pass; x.reject += r.packs_reject; x.rows += 1; x.pallets.add(r.pallet_id);
  }
  let run = 0;
  const daily = Object.values(days).sort((a, b) => (a.date < b.date ? -1 : 1)).map((x) => {
    run += x.packs_in; return { date: x.date, packs_in: x.packs_in, pass: x.pass, reject: x.reject, rows: x.rows, pallets: x.pallets.size, cumulative: run };
  });
  const total = per.reduce((a, p) => a + p.toSort, 0), sorted = per.reduce((a, p) => a + p.sorted, 0);
  return { pallets: per, daily, total, sorted, left: total - sorted, pct: total ? Math.round((sorted / total) * 1000) / 10 : 0,
    palletsDone: per.filter((p) => p.state === 'done').length };
}

export const LEGACY_CONTAINER_LABELS = {
  seal: 'เลขซีลตรงเอกสาร ไม่มีรอยตัด งัด หรือซีลซ้อน', clean: 'ภายในตู้แห้ง สะอาด ไม่มีคราบน้ำ ราดำ', pest: 'ไม่มีแมลง มูลสัตว์ หรือร่องรอยสัตว์',
  odor: 'ไม่มีกลิ่นผิดปกติหรือกลิ่นสารเคมี', docs: 'CI/PI, Packing List ตรงกับสินค้า (Lot, MFD, BBF, จำนวน)', label: 'ฉลากไทย เลข อย. สารก่อภูมิแพ้ ตรงกับฉลากที่อนุมัติ',
  shelf: 'อายุคงเหลือ ณ วันรับ ไม่ต่ำกว่าเกณฑ์', cartons: 'ลังไม่เปียก ฉีก บุบ',
};
export const CONTAINER_TYPES = ['20 ft', '40 ft', '40 ft HC', 'อื่น ๆ'];
export const STACKS_PER_PALLET = 5;
// Minimum remaining shelf life at receipt: 2/3 of total shelf life (WI-VPR-WH-01 step 4, proposed value pending 7-Eleven).
export const DEFAULT_MIN_REMAINING_PCT = 66.7;

const DAY = 86400000;
const dayNo = (d) => Math.floor(Date.parse(String(d).slice(0, 10) + 'T00:00:00Z') / DAY);
/** Remaining shelf life on the receiving day (FO-VPR-WH-01 part A section 3). null when MFD or BBF is missing. */
export function remainingLife(mfd, bbf, receivedOn, minPct = DEFAULT_MIN_REMAINING_PCT) {
  if (!mfd || !bbf || !receivedOn) return null;
  const total = dayNo(bbf) - dayNo(mfd), left = dayNo(bbf) - dayNo(receivedOn);
  if (!(total > 0)) return { error: 'BBF ต้องหลัง MFD' };
  const pct = Math.round((left / total) * 1000) / 10;
  const minDays = Math.round((total * minPct) / 100);
  return { totalDays: total, months: Math.round((total / 30.44) * 10) / 10, leftDays: left, pct, minDays, ok: left >= minDays };
}

export const CARTONS_PER_PALLET_PRESETS = [40, 60, 90, 104];
export const GROUP_NAME = { 1: 'กลุ่มแรก', 2: 'กลุ่มกลาง', 3: 'กลุ่มท้าย' };
export const LAYERS = ['ล่าง', 'กลาง', 'บน'];
export const SORT_CHECKPOINTS = ['ซองนอก', 'วันที่', 'ฉลาก', 'รา', 'ซองดูดความชื้น', 'สินค้าด้านใน', 'ตำหนิที่แจ้งเพิ่ม'];
/** FO-VPR-WH-02 section 2.1: the 7 checkpoints, the paper's "not accepted" criteria, and which defect codes each one catches. */
export const CHECKPOINTS = [
  { no: 1, name: 'บรรจุภัณฑ์ภายนอก', fail: 'ฉีก รั่ว ไม่ปิดผนึก ซองบวม ยุบ ผิดรูปผิดปกติ', codes: ['C6', 'M1', 'M2', 'm3', 'm4'] },
  { no: 2, name: 'วันที่ผลิต / ควรบริโภคก่อน', fail: 'พิมพ์ซ้ำ เลือน ไม่ตรง LOT', codes: ['C8', 'C9', 'M4', 'M5', 'm1'] },
  { no: 3, name: 'ฉลาก', fail: 'หลุด ไม่ตรง ฉลากอ่านไม่ได้ ผิดรายการ', codes: ['C10', 'C11', 'M6', 'm2'] },
  { no: 4, name: 'การขึ้นรา', fail: 'มีเชื้อรา สปอร์ จุดรา ที่มองเห็นผ่านซอง', codes: ['C1'] },
  { no: 5, name: 'ซองดูดความชื้น / แผ่นเอทานอล', fail: 'ไม่มี ฉีก ผงรั่ว จุดดำ', codes: ['C7', 'M3', 'M12'] },
  { no: 6, name: 'ลักษณะสินค้าด้านใน', fail: 'แตกหัก ยุบ สี รูปทรง กลิ่น สิ่งแปลกปลอม', codes: ['C2', 'C3', 'C4', 'C5', 'M7', 'M8', 'M9', 'M10', 'M11', 'm5', 'm6'] },
  { no: 7, name: 'ตำหนิที่แจ้งเพิ่ม / อื่น ๆ', fail: 'ตามที่หัวหน้าแจ้ง', codes: [] },
];
export const checkpointOf = (code) => CHECKPOINTS.find((c) => c.codes.includes(code))?.no || 7;
/** Crew of one sorting round: a name per checkpoint (one person may cover several), the stacker, pieces per basket. */
export function crewError(crew) {
  if (!crew) return null;
  const pts = crew.points || {};
  for (const k of Object.keys(pts)) if (!CHECKPOINTS.some((c) => String(c.no) === k)) return `จุดตรวจ ${k} ไม่มีในแบบฟอร์ม`;
  if (Object.values(pts).some((v) => String(v || '').length > 40) || String(crew.stacker || '').length > 40) return 'ชื่อพนักงานยาวเกิน 40 ตัวอักษร';
  if (crew.basket_pcs != null && crew.basket_pcs !== '' && !(Number.isInteger(Number(crew.basket_pcs)) && Number(crew.basket_pcs) > 0)) return 'จำนวนชิ้นต่อตะกร้าต้องเป็นจำนวนเต็มมากกว่า 0';
  return null;
}
export function crewNames(crew) {
  if (!crew) return [];
  return [...new Set([...Object.values(crew.points || {}), crew.stacker].map((v) => String(v || '').trim()).filter(Boolean))];
}
export const WI_NO_RESAVE = 'บันทึกผลพาเลทนี้แล้ว ห้ามบันทึกซ้ำหรือแก้ไขเพื่อเปลี่ยนผล (WI-VPR-WH-01 ข้อ 5.7.3)';

// Role mapping onto the QMS-VPR role system: qc = QC, qc_lead = QCH, head_tech = HOT
export const FG_ROLE = { QC: 'qc', QCH: 'qc_lead', HOT: 'head_tech' };
export const fgRole = (appRole) => FG_ROLE[appRole] || null;
export const canWork = (appRole) => ['qc', 'qc_lead', 'head_tech'].includes(fgRole(appRole));
export const canSign = (appRole) => ['qc_lead', 'head_tech'].includes(fgRole(appRole));
export const canDecideHold = (appRole) => fgRole(appRole) === 'head_tech';

const posInt = (v) => Number.isInteger(v) && v > 0;

export function lotSize(totalCartons, packsPerCarton) { return totalCartons * packsPerCarton; }

export function samplingRow(size) {
  const r = SAMPLING_TABLE.find((x) => size <= x[0]);
  return {
    nUnopened: Math.min(r[1], size), nOpened: Math.min(r[2], size),
    re: { uMa: r[3], uMi: r[4], oMa: r[5], oMi: r[6] },
  };
}

// Split n samples over P pallets. Sum is exactly n, never rounded up.
export function distribute(n, P, rand = Math.random) {
  const out = new Array(P).fill(0);
  if (n <= 0 || P <= 0) return out;
  if (P <= n) {
    const base = Math.floor(n / P), rem = n % P;
    for (let i = 0; i < P; i++) out[i] = base + (i < rem ? 1 : 0);
  } else {
    const k = P / n;
    const s = rand() * k;
    for (let j = 0; j < n; j++) out[Math.min(P - 1, Math.floor(s + j * k))] += 1;
  }
  return out;
}

export function palletGroup(i, P) {
  const g = Math.round(((i + 0.5) * 3) / P - 0.5);
  return Math.min(2, Math.max(0, g)) + 1;
}

/**
 * Build the stratified per-pallet sampling plan.
 * rand: () => [0,1) — the server passes a crypto-based generator.
 */
export function buildPlan({ totalCartons, packsPerCarton, cartonsPerPallet }, rand = Math.random) {
  if (!posInt(totalCartons) || !posInt(packsPerCarton) || !posInt(cartonsPerPallet)) {
    throw new Error('จำนวนลัง ซองต่อลัง และลังต่อพาเลท ต้องเป็นจำนวนเต็มมากกว่า 0');
  }
  const size = lotSize(totalCartons, packsPerCarton);
  const row = samplingRow(size);
  const P = Math.ceil(totalCartons / cartonsPerPallet);
  const lastCartons = totalCartons - (P - 1) * cartonsPerPallet;
  const unopened = distribute(row.nUnopened, P, rand);
  const opened = distribute(row.nOpened, P, rand);
  const layerStart = Math.floor(rand() * 3);
  const pallets = [];
  for (let i = 0; i < P; i++) {
    pallets.push({
      pallet_no: i + 1,
      cartons: i === P - 1 ? lastCartons : cartonsPerPallet,
      sample_group: palletGroup(i, P),
      layer: LAYERS[(layerStart + i) % 3],
      plan_unopened: unopened[i],
      plan_opened: opened[i],
      plan_taste: 0,
      cartons_to_pull: Math.max(1, Math.ceil(unopened[i] / packsPerCarton)),
    });
  }
  // tasting: at least one pack per group, at the first pallet of each group that has opened packs
  for (const g of [1, 2, 3]) {
    const p = pallets.find((x) => x.sample_group === g && x.plan_opened > 0);
    if (p) p.plan_taste = 1;
  }
  const ranges = pallets.length ? {
    unopened: [Math.min(...unopened), Math.max(...unopened)], opened: [Math.min(...opened), Math.max(...opened)],
  } : null;
  return { size, nUnopened: row.nUnopened, nOpened: row.nOpened, re: row.re, palletCount: P, lastCartons, pallets, ranges };
}

const parseFindings = (f) => (Array.isArray(f) ? f : f ? JSON.parse(f) : []);

/** Validate the findings of one pallet before saving. Returns the cleaned list or throws. */
export function validateFindings(pallet, findings) {
  const list = parseFindings(findings).map((x) => ({ code: String(x.code), qty: Number(x.qty), mode: x.mode }));
  const sum = { unopened: 0, opened: 0 };
  for (const f of list) {
    if (!DEFECT[f.code]) throw new Error(`รหัสตำหนิ ${f.code} ไม่อยู่ในบัตรรหัส SD-VPR-WH-01`);
    if (!['unopened', 'opened'].includes(f.mode)) throw new Error('ระบุโหมด ไม่เปิดซอง/เปิดซอง');
    if (!Number.isInteger(f.qty) || f.qty < 1) throw new Error(`จำนวนซองของ ${f.code} ต้องเป็นจำนวนเต็มมากกว่า 0`);
    sum[f.mode] += f.qty;
  }
  if (sum.unopened > pallet.plan_unopened) throw new Error(`ไม่เปิดซอง: พบตำหนิ ${sum.unopened} ซอง เกินจำนวนตามแผน ${pallet.plan_unopened} ซอง`);
  if (sum.opened > pallet.plan_opened) throw new Error(`เปิดซอง: พบตำหนิ ${sum.opened} ซอง เกินจำนวนตามแผน ${pallet.plan_opened} ซอง`);
  return list.filter((f) => f.qty > 0);
}

/** May this pallet be tasted? Never if the lot already has a Critical or this pallet has C1/C4/C5/C6. */
export function tastingAllowed(pallet, findings, lotHasCritical) {
  if (!pallet.plan_taste) return false;
  if (lotHasCritical) return false;
  return !parseFindings(findings).some((f) => NO_TASTE_CODES.includes(f.code));
}

/**
 * Evaluate the whole lot from its pallets (Table 3). Called after every pallet save.
 * Returns hold triggers, counts vs Re, completeness, result and live warnings.
 */
export function evaluateLot(lot, pallets) {
  const re = samplingRow(lotSize(lot.total_cartons, lot.packs_per_carton)).re;
  const groupsInLot = [...new Set(pallets.map((p) => p.sample_group))].sort();
  const inspected = pallets.filter((p) => p.state === 'inspected');
  const counts = { uMa: 0, uMi: 0, oMa: 0, oMi: 0 };
  const triggers = [];
  const starGroups = {}; // code -> Set(groups)
  const starPacks = {};  // code -> {unopened, opened}
  for (const p of inspected) {
    for (const f of parseFindings(p.findings)) {
      const d = DEFECT[f.code]; if (!d) continue;
      const m = f.mode === 'opened' ? 'o' : 'u';
      if (d.sev === 'CRIT') triggers.push({ key: `CRIT:${f.code}:P${p.pallet_no}`, text: `พบ ${f.code} (${d.name}) ${f.qty} ซอง ที่พาเลท ${p.pallet_no} — Critical` });
      else if (d.sev === 'STAR') {
        (starGroups[f.code] ||= new Set()).add(p.sample_group);
        (starPacks[f.code] ||= { u: 0, o: 0 })[m] += f.qty;
      } else if (d.sev === 'MAJOR') counts[m + 'Ma'] += f.qty;
      else counts[m + 'Mi'] += f.qty;
    }
  }
  const warnings = [];
  for (const p of inspected) if (p.tasted_ok === 0) warnings.push(`ชิมพาเลท ${p.pallet_no} ผิดปกติ — บันทึกรหัสตำหนิที่พบ (เช่น M11, C4) ในส่วนเปิดซอง`);
  for (const code of Object.keys(starGroups)) {
    const found = starGroups[code];
    const allGroups = groupsInLot.every((g) => found.has(g));
    if (allGroups) {
      triggers.push({ key: `STAR:${code}`, text: `พบ ${code} (${DEFECT[code].name}) ครบทุกกลุ่มพาเลท (${groupsInLot.length} กลุ่ม) — Critical` });
    } else {
      counts.uMa += starPacks[code].u; counts.oMa += starPacks[code].o;
      const names = [...found].sort().map((g) => GROUP_NAME[g]).join(', ');
      warnings.push(`${code} พบใน${names} จาก ${groupsInLot.length} กลุ่ม → ตอนนี้นับเป็น Major ถ้าพบครบทุกกลุ่ม = Critical`);
    }
  }
  const over = Object.keys(counts).filter((k) => counts[k] >= re[k]);
  const complete = pallets.length > 0 && inspected.length === pallets.length;
  let result = null;
  if (triggers.length) result = 'H';
  else if (complete) result = over.length ? 'PC' : 'P';
  return { re, counts, over, triggers, warnings, complete, inspected: inspected.length, total: pallets.length, result,
    hasCritical: triggers.length > 0 };
}

/** Initial lot state from the container check (part A). shelf = result of remainingLife(), or a manual true/false. */
export function containerOutcome(checks, shelf) {
  const holds = [], docs = [], stricts = [];
  for (const c of CONTAINER_CHECKS) {
    const v = checks?.[c.key];
    if (c.na && v === 'na') continue;
    if (v !== true && v !== false) throw new Error(`กรุณาตรวจให้ครบทุกข้อ: ${c.label}`);
    if (!v) (c.fail === 'HOLD' ? holds : c.fail === 'DOCS' ? docs : stricts).push(c);
  }
  const reasons = [];
  if (holds.length) reasons.push('ใบตรวจตู้ไม่ผ่าน: ' + holds.map((c) => `${c.label} (${c.ref})`).join(', '));
  if (docs.length) reasons.push('Hold รอเอกสาร: ' + docs.map((c) => c.label).join(', '));
  const shelfOk = shelf && typeof shelf === 'object' ? shelf.ok : shelf;
  if (shelfOk !== true && shelfOk !== false) throw new Error('กรุณาตรวจอายุคงเหลือ (ใส่ MFD และ BBF หรือเลือกผลเอง)');
  if (!shelfOk) reasons.push(typeof shelf === 'object' ? `อายุคงเหลือ ${shelf.leftDays} วัน ต่ำกว่าเกณฑ์ ${shelf.minDays} วัน (OPRP-2) รอ Head of Technical ตัดสิน` : 'อายุคงเหลือต่ำกว่าเกณฑ์ (OPRP-2) รอ Head of Technical ตัดสิน');
  return { hold: reasons.length > 0, strict: stricts.length > 0, reason: reasons.join(' · ') || null,
    strictReason: stricts.length ? 'สภาพภายในตู้ไม่ปกติ → ตรวจแบบเข้มงวด: ' + stricts.map((c) => c.label).join(', ') : null };
}

/** Strict (tightened) sorting applies to PC from Major and to PC decided from Hold; PC from Minor only = normal sorting (SOP-VPR-WH-01 ข้อ 4). */
export function pcNeedsStrict(over) { return over.some((k) => k === 'uMa' || k === 'oMa'); }

/**
 * New lot fields after a pallet save. prevPallets = before this save, pallets = after.
 * A lot already ruled PC by Head of Technical goes back to Hold only for a trigger that is new in this save.
 */
export function lotAfterPalletSave(lot, prevPallets, pallets) {
  const ev = evaluateLot(lot, pallets);
  const patch = {};
  if (ev.triggers.length) {
    if (lot.hold_decision === 'PC') {
      const before = new Set(evaluateLot(lot, prevPallets).triggers.map((t) => t.key));
      const fresh = ev.triggers.filter((t) => !before.has(t.key));
      if (fresh.length) Object.assign(patch, { status: 'hold', lot_result: 'H', hold_reason: fresh.map((t) => t.text).join(' · '), hold_decision: null });
    } else if (lot.status !== 'hold') {
      Object.assign(patch, { status: 'hold', lot_result: 'H', hold_reason: ev.triggers.map((t) => t.text).join(' · ') });
    } else {
      const before = new Set(evaluateLot(lot, prevPallets).triggers.map((t) => t.key));
      const fresh = ev.triggers.filter((t) => !before.has(t.key));
      if (fresh.length) patch.hold_reason = [lot.hold_reason, ...fresh.map((t) => t.text)].filter(Boolean).join(' · ');
    }
  } else if (ev.complete && lot.status !== 'hold' && lot.hold_decision !== 'PC') {
    patch.lot_result = ev.result;
    patch.result_reason = ev.result === 'PC'
      ? `ถึงค่า Re: ${ev.over.join(', ')} → ${pcNeedsStrict(ev.over) ? 'คัดแบบเข้มงวด (Major)' : 'คัดแบบปกติ เน้นตำหนิที่พบ (Minor)'}` : 'ทุกช่องต่ำกว่าค่า Re';
    if (ev.result === 'PC' && pcNeedsStrict(ev.over)) patch.strict_mode = 1;
  }
  return { patch, ev };
}

export function postSortCheckPass(counts, strict) {
  const C = Number(counts.critical) || 0, Ma = Number(counts.major) || 0, Mi = Number(counts.minor) || 0;
  return C === 0 && Ma === 0 && Mi <= (strict ? 1 : 2);
}

/**
 * Post-sort checks for one pallet (WI-VPR-WH-02 3.1-3.2). 1 pallet = 5 stacks, 1 basket per stack.
 * Normal: stacks 1, 3, 5 · strict: 1-5. First fail → re-sample the same stack. Second fail → re-sort
 * (stack 1 → 1, stack 3 → 2 and 3, stack 5 → 4 and 5) and check each re-sorted stack. A fail after re-sorting →
 * re-sort the whole pallet and check all 5 stacks. Each required stack's latest check must pass.
 */
const RESORT = { 1: [1], 2: [2], 3: [2, 3], 4: [4], 5: [4, 5] };
export function palletStackStatus(strict, checks) {
  const list = [...checks].sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  const required = new Set(strict ? [1, 2, 3, 4, 5] : [1, 3, 5]);
  const fails = {}; const notes = []; let whole = false;
  for (const c of list) {
    if (c.result === 'pass') continue;
    const n = (fails[c.stack_no] = (fails[c.stack_no] || 0) + 1);
    const resorted = Object.entries(fails).some(([s, k]) => k >= 2 && RESORT[s].includes(c.stack_no) && Number(s) !== c.stack_no);
    if (n === 2) RESORT[c.stack_no].forEach((s) => required.add(s));
    if (n >= 3 || resorted) whole = true;
  }
  if (whole) [1, 2, 3, 4, 5].forEach((s) => required.add(s));
  const latest = latestPerStack(list);
  const stacks = [...required].sort((a, b) => a - b).map((s) => {
    const c = latest.get(s); const f = fails[s] || 0;
    let todo = null;
    if (!c) todo = 'ยังไม่ได้สุ่ม';
    else if (c.result !== 'pass') todo = whole ? 'คัดใหม่ทั้งพาเลท แล้วสุ่มทุกตั้ง' : f === 1 ? 'สุ่มซ้ำตั้งเดิม 1 ตะกร้า' : `คัดใหม่ตั้ง ${RESORT[s].join(' และ ')} แล้วสุ่มตั้งละ 1 ตะกร้า`;
    return { stack: s, last: c || null, fails: f, todo };
  });
  if (whole) notes.push('คัดใหม่แล้วยังไม่ผ่าน → คัดใหม่ทั้งพาเลท หัวหน้า QC สอบสวนสาเหตุ (พนักงาน แสง ความเร็ว) และอบรมซ้ำ');
  return { stacks, whole, notes, done: stacks.every((x) => !x.todo) };
}
/** Latest result per stack replaces older ones (within one pallet). */
export function latestPerStack(checks) {
  const m = new Map();
  for (const c of [...checks].sort((a, b) => (a.id ?? 0) - (b.id ?? 0))) m.set(c.stack_no, c);
  return m;
}
/** Post-sort status per sorted pallet. Checks recorded before per-pallet sampling (no pallet_id) are history only. */
export function postSortStatus(lot, pallets, sortRows, checks) {
  const strict = !!lot.strict_mode;
  return pallets.filter((p) => sortRows.some((r) => r.pallet_id === p.id)).map((p) => ({
    pallet_id: p.id, pallet_no: p.pallet_no, ...palletStackStatus(strict, checks.filter((c) => c.pallet_id === p.id)),
  }));
}

/** Rejected-pack destinations (FO-VPR-WH-02). Secondary market / donation only for Minor (appearance) defects. */
export const DISPO = [['destroy', 'ทำลาย'], ['claim', 'คืน/เคลม'], ['secondary', 'ตลาดรอง'], ['donate', 'บริจาค']];
export function rejectsByCode(sortRows) {
  const m = {};
  for (const r of sortRows) for (const x of parseFindings(r.reject_codes)) m[x.code] = (m[x.code] || 0) + x.qty;
  return m;
}
export function dispositionError(sortRows, d) {
  const total = sortRows.reduce((a, r) => a + r.packs_reject, 0);
  const q = {}; for (const [k] of DISPO) { q[k] = Number(d?.[k] ?? 0); if (!Number.isInteger(q[k]) || q[k] < 0) return `จำนวน${DISPO.find((x) => x[0] === k)[1]}ต้องเป็นจำนวนเต็ม 0 ขึ้นไป`; }
  const sum = DISPO.reduce((a, [k]) => a + q[k], 0);
  if (sum !== total) return `รวมปลายทาง ${sum} ไม่เท่ากับยอดคัดออก ${total} (ผลต่างต้อง = 0)`;
  const minor = Object.entries(rejectsByCode(sortRows)).filter(([c]) => DEFECT[c]?.sev === 'MINOR').reduce((a, [, n]) => a + n, 0);
  if (q.secondary + q.donate > minor) return `ตลาดรอง/บริจาค ได้เฉพาะตำหนิ Minor ด้านรูปลักษณ์ (มี ${minor} ชิ้น)`;
  if (q.secondary + q.donate > 0 && !String(d?.recipient || '').trim()) return 'ระบุผู้รับ (ตลาด/บริจาค)';
  return null;
}

export function reconcile(lot, pallets, sortRows) {
  const received = lot.total_cartons * lot.packs_per_carton;
  const sample = pallets.reduce((a, p) => a + p.plan_opened, 0);
  const pass = sortRows.reduce((a, r) => a + r.packs_pass, 0);
  const reject = sortRows.reduce((a, r) => a + r.packs_reject, 0);
  return { received, sample, pass, reject, diff: received - (pass + reject + sample) };
}

/** Packs still available to sort on one pallet. */
export function sortableLeft(lot, pallet, sortRows) {
  const done = sortRows.filter((r) => r.pallet_id === pallet.id).reduce((a, r) => a + r.packs_in, 0);
  return pallet.cartons * lot.packs_per_carton - pallet.plan_opened - done;
}

export function sortStartBlockers(lot, pallets) {
  const b = [];
  if (['hold', 'rejected', 'released'].includes(lot.status)) b.push(`Lot อยู่ในสถานะ ${lot.status}`);
  if (pallets.some((p) => p.state !== 'inspected')) b.push('ยังสุ่มไม่ครบทุกพาเลท');
  if (lot.lot_result === 'PC' && !lot.result_signed_by) b.push('ผล PC ยังไม่ได้รับการลงนามจากหัวหน้า QC');
  if (!['P', 'PC'].includes(lot.lot_result)) b.push('ยังไม่มีผลตัดสิน P หรือ PC');
  return b;
}

/** Everything that blocks the QC lead's release signature. Empty list = may release. */
export function releaseBlockers(lot, pallets, sortRows, checks) {
  const b = [];
  if (lot.status === 'released') return ['Lot ปล่อยแล้ว'];
  if (lot.status === 'rejected') return ['Lot ถูกตัดสิน R (ปฏิเสธ)'];
  if (pallets.some((p) => p.state !== 'inspected')) b.push('ยังสุ่มไม่ครบทุกพาเลท');
  if (lot.status === 'hold') b.push('ยัง Hold อยู่ รอ Head of Technical ตัดสิน');
  if (lot.lot_result === 'PC' && !lot.result_signed_by) b.push('PC ยังไม่ลงนาม');
  if (!sortRows.length) b.push('ยังไม่มีการคัด');
  for (const p of postSortStatus(lot, pallets, sortRows, checks)) {
    for (const x of p.stacks) if (x.todo) b.push(`พาเลท ${p.pallet_no} ตั้งที่ ${x.stack}: ${x.todo}`);
  }
  for (const c of checks.filter((x) => x.pallet_id)) {
    if (sortRows.some((r) => r.pallet_id === c.pallet_id && r.sorted_by === c.checked_by)) { b.push('ผู้สุ่มหลังคัดเป็นคนเดียวกับผู้คัดพาเลทนั้น'); break; }
  }
  const r = reconcile(lot, pallets, sortRows);
  if (r.diff !== 0) b.push(`ผลต่างกระทบยอด = ${r.diff} (ต้องเท่ากับ 0)`);
  return b;
}

/** Server-side guard before saving a pallet inspection. Returns an error {status, message} or null. */
export function palletSaveError(lot, pallet) {
  if (!pallet) return { status: 404, message: 'ไม่พบพาเลท' };
  if (['rejected', 'released'].includes(lot.status)) return { status: 400, message: `Lot อยู่ในสถานะ ${lot.status === 'rejected' ? 'R (ปฏิเสธ)' : 'ปล่อยแล้ว'} บันทึกผลสุ่มไม่ได้` };
  if (pallet.state === 'inspected') return { status: 409, message: WI_NO_RESAVE };
  return null;
}

/** The post-sort sampler must not be anyone who sorted that pallet (WI-VPR-WH-02 3.1). */
export function postSortCheckError(userId, sortRows, palletId) {
  if (sortRows.some((r) => r.sorted_by === userId && (palletId == null || r.pallet_id === palletId))) {
    return { status: 403, message: 'ผู้สุ่มตรวจหลังคัดต้องเป็น QC ที่ไม่ได้คัดพาเลทนั้น (WI-VPR-WH-02)' };
  }
  return null;
}
