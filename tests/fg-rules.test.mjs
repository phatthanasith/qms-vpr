// Unit tests for the FG receiving / sampling / sorting rules — section 9 test cases 1-8.
// Run: node --test tests/fg-rules.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../public/fg-rules.js';

const fixed = (v) => () => v;
const lotOf = (totalCartons, packsPerCarton, cartonsPerPallet, extra = {}) => ({
  id: 1, total_cartons: totalCartons, packs_per_carton: packsPerCarton, cartons_per_pallet: cartonsPerPallet,
  status: 'receiving', lot_result: null, strict_mode: 0, hold_decision: null, ...extra,
});
const palletsOf = (plan) => plan.pallets.map((p, i) => ({ ...p, id: i + 1, state: 'planned', findings: '[]', tasted_ok: null }));
const inspect = (pallets, no, findings = [], by = 10) => pallets.map((p) => (p.pallet_no === no
  ? { ...p, state: 'inspected', findings: JSON.stringify(findings), inspected_by: by } : p));
const inspectAll = (pallets) => pallets.map((p) => (p.state === 'inspected' ? p : { ...p, state: 'inspected', findings: '[]' }));
const groupNames = (pallets) => pallets.map((p) => p.sample_group);

test('1. Lot 9,600 packs: plan 5 pallets, C1 once at pallet 1 counts Major 1 < Re 3 → P', () => {
  const plan = R.buildPlan({ totalCartons: 200, packsPerCarton: 48, cartonsPerPallet: 40 }, fixed(0.5));
  assert.equal(plan.size, 9600);
  assert.equal(plan.palletCount, 5);
  assert.equal(plan.nUnopened, 80);
  assert.equal(plan.nOpened, 13);
  assert.deepEqual(plan.pallets.map((p) => p.plan_unopened), [16, 16, 16, 16, 16]);
  assert.deepEqual(plan.pallets.map((p) => p.plan_opened), [3, 3, 3, 2, 2]);
  assert.deepEqual(groupNames(plan.pallets), [1, 1, 2, 3, 3]);
  assert.equal(plan.re.uMa, 3);
  assert.deepEqual(plan.pallets.map((p) => p.plan_taste), [1, 0, 1, 1, 0]);
  const lot = lotOf(200, 48, 40);
  let pallets = inspect(palletsOf(plan), 1, [{ code: 'C1', qty: 1, mode: 'unopened' }]);
  pallets = inspectAll(pallets);
  const ev = R.evaluateLot(lot, pallets);
  assert.equal(ev.counts.uMa, 1);
  assert.equal(ev.triggers.length, 0);
  assert.equal(ev.result, 'P');
  assert.match(ev.warnings[0], /C1 พบในกลุ่มแรก จาก 3 กลุ่ม/);
});

test('2. Lot 20,016 packs: 11 pallets, last 17 cartons, groups 4-3-4; C1 in all 3 groups → H at once', () => {
  const plan = R.buildPlan({ totalCartons: 417, packsPerCarton: 48, cartonsPerPallet: 40 }, fixed(0.1));
  assert.equal(plan.size, 20016);
  assert.equal(plan.palletCount, 11);
  assert.equal(plan.lastCartons, 17);
  assert.equal(plan.pallets[10].cartons, 17);
  assert.deepEqual(plan.pallets.map((p) => p.plan_unopened), [12, 12, 12, 12, 11, 11, 11, 11, 11, 11, 11]);
  assert.deepEqual(plan.pallets.map((p) => p.plan_opened), [2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
  const g = groupNames(plan.pallets);
  assert.deepEqual([1, 2, 3].map((x) => g.filter((y) => y === x).length), [4, 3, 4]);
  const lot = lotOf(417, 48, 40);
  let pallets = palletsOf(plan);
  pallets = inspect(pallets, 1, [{ code: 'C1', qty: 1, mode: 'unopened' }]);
  pallets = inspect(pallets, 5, [{ code: 'C1', qty: 1, mode: 'unopened' }]);
  const mid = R.lotAfterPalletSave(lot, pallets, inspect(pallets, 11, [{ code: 'C1', qty: 1, mode: 'opened' }]));
  assert.equal(mid.ev.complete, false, 'Hold does not wait for every pallet');
  assert.equal(mid.patch.status, 'hold');
  assert.equal(mid.patch.lot_result, 'H');
  assert.match(mid.patch.hold_reason, /C1/);
});

test('3. Lot 10,000 packs over 25 pallets: opened n 13 < 25 → systematic, 13 pallets × 1 = 13 exactly', () => {
  for (const r of [0, 0.25, 0.5, 0.999999]) {
    const plan = R.buildPlan({ totalCartons: 1000, packsPerCarton: 10, cartonsPerPallet: 40 }, fixed(r));
    assert.equal(plan.palletCount, 25);
    const opened = plan.pallets.map((p) => p.plan_opened);
    assert.equal(opened.reduce((a, b) => a + b, 0), 13);
    assert.equal(opened.filter((x) => x === 1).length, 13);
    assert.ok(opened.every((x) => x <= 1));
    assert.equal(plan.pallets.reduce((a, p) => a + p.plan_unopened, 0), 80);
  }
});

test('4. C3 in a single pack → H at once', () => {
  const plan = R.buildPlan({ totalCartons: 200, packsPerCarton: 48, cartonsPerPallet: 40 }, fixed(0.3));
  const pallets = palletsOf(plan);
  const { patch, ev } = R.lotAfterPalletSave(lotOf(200, 48, 40), pallets, inspect(pallets, 2, [{ code: 'C3', qty: 1, mode: 'unopened' }]));
  assert.equal(ev.result, 'H');
  assert.equal(patch.status, 'hold');
  assert.equal(R.tastingAllowed({ plan_taste: 1 }, [], ev.hasCritical), false, 'no tasting once a Critical is found');
});

test('5. Lot 3,840 packs: opened m3 in 2 packs → PC; no sorting until the QC lead signs; QC cannot sign', () => {
  const plan = R.buildPlan({ totalCartons: 80, packsPerCarton: 48, cartonsPerPallet: 40 }, fixed(0.5));
  assert.equal(plan.size, 3840);
  let pallets = palletsOf(plan);
  pallets = inspect(pallets, 1, [{ code: 'm3', qty: 2, mode: 'opened' }]);
  const lot = lotOf(80, 48, 40);
  const { patch } = R.lotAfterPalletSave(lot, pallets, inspectAll(pallets));
  assert.equal(patch.lot_result, 'PC');
  assert.equal(patch.strict_mode, undefined, 'PC from Minor only → normal sorting (SOP-VPR-WH-01 ข้อ 4)');
  const ma = R.lotAfterPalletSave(lot, pallets, inspectAll(inspect(pallets, 2, [{ code: 'M1', qty: 1, mode: 'opened' }])));
  assert.equal(ma.patch.strict_mode, 1, 'PC from Major → strict sorting');
  const pcLot = { ...lot, ...patch, result_signed_by: null };
  assert.ok(R.sortStartBlockers(pcLot, inspectAll(pallets)).some((x) => /ลงนาม/.test(x)));
  assert.equal(R.canSign('QC'), false, 'QC signing PC → 403');
  assert.equal(R.canSign('QCH'), true);
  assert.deepEqual(R.sortStartBlockers({ ...pcLot, result_signed_by: 7 }, inspectAll(pallets)), []);
});

test('6. A sorter may not do the post-sort check of the pallet they sorted', () => {
  const rows = [{ pallet_id: 1, sorted_by: 21, packs_in: 100, packs_pass: 100, packs_reject: 0 }];
  assert.equal(R.postSortCheckError(21, rows, 1).status, 403);
  assert.equal(R.postSortCheckError(22, rows, 1), null);
  assert.equal(R.postSortCheckError(21, rows, 2), null, 'may check a pallet sorted by someone else');
  assert.ok(R.releaseBlockers({ status: 'sorting', total_cartons: 1, packs_per_carton: 100, lot_result: 'P' }, [{ id: 1, pallet_no: 1, state: 'inspected', plan_opened: 0 }], rows,
    [1, 3, 5].map((s, i) => ({ id: i + 1, pallet_id: 1, stack_no: s, result: 'pass', checked_by: 21 })))
    .includes('ผู้สุ่มหลังคัดเป็นคนเดียวกับผู้คัดพาเลทนั้น'));
});

test('7. Example lot 1 sorted in full: pass + reject + 13 = 9,600 → diff 0 → QC lead may release, QC may not', () => {
  const plan = R.buildPlan({ totalCartons: 200, packsPerCarton: 48, cartonsPerPallet: 40 }, fixed(0.5));
  const pallets = inspectAll(palletsOf(plan));
  const lot = { ...lotOf(200, 48, 40), status: 'sorting', lot_result: 'P' };
  const rows = pallets.map((p) => {
    const left = R.sortableLeft(lot, p, []);
    return { pallet_id: p.id, packs_in: left, packs_pass: left - 2, packs_reject: 2, sorted_by: 21 };
  });
  const rec = R.reconcile(lot, pallets, rows);
  assert.equal(rec.sample, 13);
  assert.equal(rec.pass + rec.reject + rec.sample, 9600);
  assert.equal(rec.diff, 0);
  const ok = R.postSortCheckPass({ critical: 0, major: 0, minor: 2 }, false) ? 'pass' : 'fail';
  const checks = pallets.flatMap((p, j) => [1, 3, 5].map((s, i) => ({ id: j * 10 + i + 1, pallet_id: p.id, stack_no: s, result: ok, checked_by: 22 })));
  assert.ok(R.releaseBlockers(lot, pallets, rows, checks.slice(3)).some((x) => /พาเลท 1 ตั้งที่ 1/.test(x)), 'every pallet needs stacks 1/3/5');
  assert.deepEqual(R.releaseBlockers(lot, pallets, rows, checks), []);
  assert.equal(R.canSign('QCH'), true);
  assert.equal(R.canSign('QC'), false);
  // a short count is caught
  assert.ok(R.releaseBlockers(lot, pallets, rows.slice(1), checks).some((x) => /ผลต่าง/.test(x)));
});

test('8. Saving the same pallet again is refused, citing WI 5.7.3', () => {
  const lot = lotOf(200, 48, 40);
  const err = R.palletSaveError(lot, { state: 'inspected' });
  assert.equal(err.status, 409);
  assert.match(err.message, /5\.7\.3/);
  assert.equal(R.palletSaveError(lot, { state: 'planned' }), null);
  assert.equal(R.palletSaveError({ ...lot, status: 'hold' }, { state: 'planned' }), null, 'may record while on Hold');
  assert.ok(R.palletSaveError({ ...lot, status: 'rejected' }, { state: 'planned' }));
});

test('extra: Head of Technical PC ruling goes back to Hold only on a new Critical', () => {
  const plan = R.buildPlan({ totalCartons: 200, packsPerCarton: 48, cartonsPerPallet: 40 }, fixed(0.5));
  let pallets = inspect(palletsOf(plan), 1, [{ code: 'C3', qty: 1, mode: 'unopened' }]);
  const lot = { ...lotOf(200, 48, 40), status: 'receiving', lot_result: 'PC', hold_decision: 'PC', result_signed_by: 1 };
  const same = R.lotAfterPalletSave(lot, pallets, inspect(pallets, 2, []));
  assert.equal(same.patch.status, undefined);
  const fresh = R.lotAfterPalletSave(lot, pallets, inspect(pallets, 2, [{ code: 'C6', qty: 1, mode: 'opened' }]));
  assert.equal(fresh.patch.status, 'hold');
});

test('extra: findings validated against the plan and the defect card; post-sort limits', () => {
  assert.throws(() => R.validateFindings({ plan_unopened: 2, plan_opened: 1 }, [{ code: 'X9', qty: 1, mode: 'unopened' }]), /บัตรรหัส/);
  assert.throws(() => R.validateFindings({ plan_unopened: 2, plan_opened: 1 }, [{ code: 'M1', qty: 3, mode: 'unopened' }]), /เกิน/);
  assert.equal(R.postSortCheckPass({ critical: 0, major: 0, minor: 2 }, true), false);
  assert.equal(R.postSortCheckPass({ critical: 0, major: 0, minor: 1 }, true), true);
});

test('Rev.00: WI-VPR-WH-02 3.2 re-sample / re-sort per pallet', () => {
  const st = (list) => R.palletStackStatus(false, list.map(([stack_no, result], i) => ({ id: i + 1, stack_no, result })));
  assert.deepEqual(st([]).stacks.map((x) => x.stack), [1, 3, 5]);
  assert.deepEqual(R.palletStackStatus(true, []).stacks.map((x) => x.stack), [1, 2, 3, 4, 5]);
  assert.match(st([[3, 'fail']]).stacks.find((x) => x.stack === 3).todo, /สุ่มซ้ำ/);
  const twice = st([[1, 'pass'], [3, 'fail'], [3, 'fail'], [5, 'pass']]);
  assert.deepEqual(twice.stacks.map((x) => x.stack), [1, 2, 3, 5], 'stack 3 failed twice → re-sort 2 and 3');
  assert.equal(twice.done, false);
  assert.equal(st([[1, 'pass'], [3, 'fail'], [3, 'fail'], [2, 'pass'], [3, 'pass'], [5, 'pass']]).done, true);
  const whole = st([[5, 'fail'], [5, 'fail'], [4, 'fail']]);
  assert.equal(whole.whole, true); assert.deepEqual(whole.stacks.map((x) => x.stack), [1, 2, 3, 4, 5]);
});

test('Rev.00: FO-VPR-WH-01 part A outcome, remaining life 2/3 and reject destinations', () => {
  const ok = Object.fromEntries(R.CONTAINER_CHECKS.map((c) => [c.key, true]));
  assert.deepEqual(R.containerOutcome(ok, true), { hold: false, strict: false, reason: null, strictReason: null });
  assert.equal(R.containerOutcome({ ...ok, coa: 'na' }, true).hold, false, 'COA may be not required');
  assert.equal(R.containerOutcome({ ...ok, dry: false }, true).strict, true);
  assert.match(R.containerOutcome({ ...ok, docs: false }, true).reason, /รอเอกสาร/);
  assert.equal(R.containerOutcome({ ...ok, allergen: false }, true).hold, true);
  assert.throws(() => R.containerOutcome({ ...ok, tamper: undefined }, true), /ครบทุกข้อ/);
  // paper example: 4-month shelf life, 77 days left < 2/3 (82 days) → Hold; 6-month item with 153 days → pass
  const a = R.remainingLife('2026-10-23', '2027-02-23', '2026-12-08');
  assert.equal(a.leftDays, 77); assert.equal(a.minDays, 82); assert.equal(a.ok, false);
  assert.match(R.containerOutcome(ok, a).reason, /77 วัน/);
  assert.equal(R.remainingLife('2026-11-10', '2027-05-10', '2026-12-08').ok, true);
  const rows = [{ packs_reject: 10, reject_codes: JSON.stringify([{ code: 'M1', qty: 6 }, { code: 'm3', qty: 4 }]) }];
  assert.equal(R.dispositionError(rows, { destroy: 6, claim: 0, secondary: 4, donate: 0, recipient: 'ร้าน ABC' }), null);
  assert.match(R.dispositionError(rows, { destroy: 6, claim: 0, secondary: 0, donate: 0 }), /ผลต่าง/);
  assert.match(R.dispositionError(rows, { destroy: 4, claim: 0, secondary: 6, donate: 0, recipient: 'x' }), /Minor/);
  assert.match(R.dispositionError(rows, { destroy: 6, claim: 0, secondary: 4, donate: 0 }), /ผู้รับ/);
});
