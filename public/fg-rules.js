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

// FO-VPR-WH-01 part A container checks. fail: HOLD = Hold whole lot, STRICT = strict (tightened) sorting
export const CONTAINER_CHECKS = [
  { key: 'seal', label: 'เลขซีลตรงเอกสาร ไม่มีรอยตัด งัด หรือซีลซ้อน', ref: 'Food Defense', fail: 'HOLD' },
  { key: 'clean', label: 'ภายในตู้แห้ง สะอาด ไม่มีคราบน้ำ ราดำ', ref: 'OPRP-1', fail: 'STRICT' },
  { key: 'pest', label: 'ไม่มีแมลง มูลสัตว์ หรือร่องรอยสัตว์', ref: 'OPRP-1', fail: 'HOLD' },
  { key: 'odor', label: 'ไม่มีกลิ่นผิดปกติหรือกลิ่นสารเคมี', ref: 'OPRP-1', fail: 'STRICT' },
  { key: 'docs', label: 'CI/PI, Packing List ตรงกับสินค้า (Lot, MFD, BBF, จำนวน)', ref: 'Traceability', fail: 'HOLD' },
  { key: 'label', label: 'ฉลากไทย เลข อย. สารก่อภูมิแพ้ ตรงกับฉลากที่อนุมัติ', ref: 'OPRP-2', fail: 'HOLD' },
  { key: 'shelf', label: 'อายุคงเหลือ ณ วันรับ ไม่ต่ำกว่าเกณฑ์', ref: 'Spec', fail: 'HOLD' },
  { key: 'cartons', label: 'ลังไม่เปียก ฉีก บุบ', ref: 'WI-01', fail: 'STRICT' },
];
export const CARTONS_PER_PALLET_PRESETS = [40, 60, 90, 104];
export const GROUP_NAME = { 1: 'กลุ่มแรก', 2: 'กลุ่มกลาง', 3: 'กลุ่มท้าย' };
export const LAYERS = ['ล่าง', 'กลาง', 'บน'];
export const SORT_CHECKPOINTS = ['ซองนอก', 'วันที่', 'ฉลาก', 'รา', 'ซองดูดความชื้น', 'สินค้าด้านใน', 'ตำหนิที่แจ้งเพิ่ม'];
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

/** Initial lot state from the container check (part A). */
export function containerOutcome(checks) {
  const holds = [], stricts = [];
  for (const c of CONTAINER_CHECKS) {
    const v = checks?.[c.key];
    if (v !== true && v !== false) throw new Error(`กรุณาตรวจให้ครบทุกข้อ: ${c.label}`);
    if (!v) (c.fail === 'HOLD' ? holds : stricts).push(c);
  }
  return { hold: holds.length > 0, strict: stricts.length > 0,
    reason: holds.length ? 'ใบตรวจตู้ไม่ผ่าน: ' + holds.map((c) => `${c.key} (${c.ref})`).join(', ') : null,
    strictReason: stricts.length ? 'ใบตรวจตู้ไม่ผ่าน → ตรวจแบบเข้มงวด: ' + stricts.map((c) => c.key).join(', ') : null };
}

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
    patch.result_reason = ev.result === 'PC' ? `ถึงค่า Re: ${ev.over.join(', ')}` : 'ทุกช่องต่ำกว่าค่า Re';
    if (ev.result === 'PC') patch.strict_mode = 1;
  }
  return { patch, ev };
}

export function postSortCheckPass(counts, strict) {
  const C = Number(counts.critical) || 0, Ma = Number(counts.major) || 0, Mi = Number(counts.minor) || 0;
  return C === 0 && Ma === 0 && Mi <= (strict ? 1 : 2);
}

/** Stacks that must be sampled after sorting. Normal: 1, 3, 5. Strict: every stack 1..highest. */
export function requiredStacks(strict, checks, totalStacks) {
  const maxRecorded = checks.reduce((m, c) => Math.max(m, c.stack_no), 0);
  const top = Math.max(maxRecorded, Number(totalStacks) || 0);
  if (strict) return Array.from({ length: Math.max(top, 1) }, (_, i) => i + 1);
  const base = [1, 3, 5];
  return totalStacks ? base.filter((s) => s <= totalStacks) : base;
}

/** Latest result per stack replaces older ones. */
export function latestPerStack(checks) {
  const m = new Map();
  for (const c of [...checks].sort((a, b) => (a.id ?? 0) - (b.id ?? 0))) m.set(c.stack_no, c);
  return m;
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
  const latest = latestPerStack(checks);
  const strict = !!lot.strict_mode;
  for (const s of requiredStacks(strict, checks, lot.total_stacks)) {
    const c = latest.get(s);
    if (!c) b.push(`ตั้งที่ ${s} ยังไม่ได้สุ่มหลังคัด`);
    else if (c.result !== 'pass') b.push(`ตั้งที่ ${s} สุ่มหลังคัดไม่ผ่าน (ต้องคัดใหม่แล้วสุ่มซ้ำ)`);
  }
  const sorters = new Set(sortRows.map((r) => r.sorted_by));
  if (checks.some((c) => sorters.has(c.checked_by))) b.push('ผู้สุ่มหลังคัดเป็นคนเดียวกับผู้คัด');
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

/** The post-sort sampler must not be anyone who sorted this lot. */
export function postSortCheckError(userId, sortRows) {
  if (sortRows.some((r) => r.sorted_by === userId)) return { status: 403, message: 'ผู้สุ่มตรวจหลังคัดต้องไม่ใช่ผู้คัดใน Lot นี้ (SOP-VPR-WH-01)' };
  return null;
}
