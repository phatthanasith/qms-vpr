// API acceptance test for the FG import receiving module (run against `npx wrangler dev`).
const B = process.env.B || 'http://localhost:8787/api';
const jar = {};
async function call(who, path, body, method) {
  const r = await fetch(B + path, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', cookie: jar[who] ? `sid=${jar[who]}` : '' }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) { const m = sc.match(/sid=([^;]*)/); if (m) jar[who] = m[1]; }
  return { s: r.status, j: await r.json().catch(() => ({})) };
}
let pass = 0, failn = 0;
const t = (name, cond, info) => { if (cond) { pass++; console.log('PASS', name); } else { failn++; console.log('FAIL', name, String(JSON.stringify(info)).slice(0, 500)); } };
const PW = 'Passw0rd!x';
if ((await call('x', '/setup-status')).j.needsSetup) await call('hot', '/setup', { username: 'hot', name: 'HoT', password: PW });
await call('hot', '/login', { username: 'hot', password: PW });
const sfx = Date.now() % 100000;
for (const [u, role] of [['fqa', 'QC'], ['fqb', 'QC'], ['fqh', 'QCH']]) {
  await call('hot', '/users', { username: u + sfx, name: u.toUpperCase(), role, password: PW });
  await call(u, '/login', { username: u + sfx, password: PW });
}
// username login, admin creates users with department + position
const nu = await call('hot', '/users', { username: `wh${sfx}`, name: 'WH User', dept: 'WH', role: 'WH', password: PW });
t('create user with dept', nu.s === 200 && nu.j.dept === 'WH', nu);
t('bad dept refused', (await call('hot', '/users', { username: `x${sfx}`, name: 'X', dept: 'ZZ', role: 'QC', password: PW })).s === 400);
t('QC lead cannot create users', (await call('fqh', '/users', { username: `y${sfx}`, name: 'Y', dept: 'QC', role: 'QC', password: PW })).s === 403);
t('login by username', (await call('wh', '/login', { username: `wh${sfx}`, password: PW })).s === 200);
t('me has dept', (await call('wh', '/me')).j.deptName === 'ฝ่ายคลังสินค้า (WH)');
t('change dept + role', (await call('hot', `/users/${nu.j.id}`, { dept: 'QC', role: 'QC', reason: 'ย้ายแผนก' }, 'PUT')).s === 200);
t('suspended cannot log in', (await call('hot', `/users/${nu.j.id}`, { active: 0 }, 'PUT')).s === 200 && (await call('wh', '/login', { username: `wh${sfx}`, password: PW })).s === 403);
const ownerId = (await call('hot', '/users')).j[0].id;
await call('hot', '/users', { username: `top${sfx}`, name: 'TOP', dept: 'ADM', role: 'TOP', password: PW }); await call('top', '/login', { username: `top${sfx}`, password: PW });
t('owner cannot be demoted', (await call('top', `/users/${ownerId}`, { role: 'QC' }, 'PUT')).s === 400);
t('owner cannot be suspended', (await call('top', `/users/${ownerId}`, { active: 0 }, 'PUT')).s === 400);
t('register endpoint removed', (await call('n', '/register', { username: 'a', password: PW })).s === 401);

const okChecks = { seal: true, tamper: true, clean: true, dry: true, odor: true, pest: true, chem: true, docs: true, permit: true, label: true, fda: true, allergen: true, coa: 'na' };
const info = { container_type: '40 ft', ci_no: 'CI-1', po_no: 'PO-1', photos: { front: true, seal: true, inside: true }, count_ok: true, damaged_cartons: 0 };
const base = { container_no: 'tcnu1234567', seal_no: 'S1', supplier: 'Fujian Snack', product_name: 'เค้กไส้ครีม', product_code: 'SKU-DEMO', bbf: '2027-06-30', shelf_ok: true, checks: okChecks, info };
const mk = (who, x) => call(who, '/fg/lots', { ...base, ...x });
t('photos of front and seal required', (await mk('fqa', { lot_no: 'X', packs_per_carton: 48, total_cartons: 200, cartons_per_pallet: 40, info: { ...info, photos: {} } })).s === 400);
t('remaining life needed (MFD/BBF or manual)', (await mk('fqa', { lot_no: 'X', packs_per_carton: 48, total_cartons: 200, cartons_per_pallet: 40, shelf_ok: undefined })).s === 400);
t('missing check refused', (await mk('fqa', { lot_no: 'X', packs_per_carton: 48, total_cartons: 200, cartons_per_pallet: 40, checks: { ...okChecks, docs: undefined } })).s === 400);

// case 1 + 7: 9,600 packs → P → sort → post-sort by another QC → release by QC lead only
const L1 = await mk('fqa', { lot_no: `L1-${sfx}`, packs_per_carton: 48, total_cartons: 200, cartons_per_pallet: 40 });
t('lot 1 created with 5 pallets', L1.s === 200 && L1.j.pallets.length === 5 && L1.j.lot.n_unopened === 80, L1);
t('plan stored 16×5 / 3,3,3,2,2', L1.j.pallets.map((p) => p.plan_unopened).join() === '16,16,16,16,16' && L1.j.pallets.map((p) => p.plan_opened).join() === '3,3,3,2,2');
t('audit: container check + plan', L1.j.lot && (await call('fqa', `/fg/lots/${L1.j.lot.id}`)).j.history.map((h) => h.action).join() === 'ตรวจตู้,เพิ่มรายการในตู้,สร้างแผนการสุ่ม');
const id1 = L1.j.lot.id;
const insp = (who, lotId, p, findings = [], extra = {}) => call(who, `/fg/lots/${lotId}/pallets/${p.id}/inspect`, { findings, tasted_ok: p.plan_taste ? true : undefined, ...extra });
let r = await insp('fqa', id1, L1.j.pallets[0], [{ code: 'C1', qty: 1, mode: 'unopened' }]);
t('C1 once → warning, counts Major', r.j.ev.counts.uMa === 1 && /C1 พบในกลุ่มแรก/.test(r.j.ev.warnings[0]), r.j.ev);
t('case 8: re-save refused 5.7.3', (await insp('fqa', id1, L1.j.pallets[0])).s === 409);
t('over plan refused', (await insp('fqa', id1, L1.j.pallets[1], [{ code: 'M1', qty: 17, mode: 'unopened' }])).s === 400);
t('unknown code refused', (await insp('fqa', id1, L1.j.pallets[1], [{ code: 'Z1', qty: 1, mode: 'unopened' }])).s === 400);
t('taste required on taste pallet', (await call('fqa', `/fg/lots/${id1}/pallets/${L1.j.pallets[2].id}/inspect`, { findings: [] })).s === 400);
t('sorting blocked before all pallets', (await call('fqa', `/fg/lots/${id1}/sort-rows`, { pallet_id: L1.j.pallets[0].id, packs_pass: 10 })).s === 400);
for (const p of L1.j.pallets.slice(1)) r = await insp('fqa', id1, p);
const ck = (who, lotId, p, stack, minor = 0, extra = {}) => call(who, `/fg/lots/${lotId}/sort-checks`, { pallet_id: p.id, stack_no: stack, critical: 0, major: 0, minor, ...extra });
t('case 1: result P', r.j.lot.lot_result === 'P' && r.j.lot.status === 'receiving', r.j.lot);
const sortAll = async (who, lotId, pallets, rej = 0) => {
  let last;
  for (const p of pallets) {
    const left = p.cartons * 48 - p.plan_opened;
    last = await call(who, `/fg/lots/${lotId}/sort-rows`, { pallet_id: p.id, packs_pass: left - rej, reject_codes: rej ? [{ code: 'm3', qty: rej }] : [] });
  }
  return last;
};
r = await call('fqa', `/fg/lots/${id1}/sort-rows`, { pallet_id: L1.j.pallets[0].id, packs_pass: 2000 });
t('sorting more than pallet refused', r.s === 400, r);
r = await sortAll('fqa', id1, L1.j.pallets, 2);
t('sorting → status sorting, diff 0', r.j.lot.status === 'sorting' && r.j.recon.diff === 0 && r.j.recon.sample === 13, r.j.recon);
const P1 = L1.j.pallets;
t('case 6: sorter post-sort check refused', (await ck('fqa', id1, P1[0], 1)).s === 403);
t('post-sort check needs a pallet', (await call('fqb', `/fg/lots/${id1}/sort-checks`, { stack_no: 1, critical: 0, major: 0, minor: 0 })).s === 400);
t('stack 6 refused (1 pallet = 5 stacks)', (await ck('fqb', id1, P1[0], 6)).s === 400);
r = await ck('fqb', id1, P1[0], 3, 3);
t('first fail → re-sample same stack', r.j.releaseBlockers.some((x) => /พาเลท 1 ตั้งที่ 3: สุ่มซ้ำ/.test(x)), r.j.releaseBlockers);
r = await ck('fqb', id1, P1[0], 3, 3);
t('second fail → re-sort stacks 2 and 3', r.j.releaseBlockers.some((x) => /พาเลท 1 ตั้งที่ 2/.test(x)) && r.j.releaseBlockers.some((x) => /คัดใหม่ตั้ง 2 และ 3/.test(x)), r.j.releaseBlockers);
for (const st of [1, 2, 3, 5]) r = await ck('fqb', id1, P1[0], st, 2);
t('pallet 1 done, other pallets still blocking', !r.j.releaseBlockers.some((x) => /พาเลท 1 /.test(x)) && r.j.releaseBlockers.some((x) => /พาเลท 5 ตั้งที่ 5/.test(x)), r.j.releaseBlockers);
for (const p of P1.slice(1)) for (const st of [1, 3, 5]) r = await ck('fqb', id1, p, st);
t('no release blockers', r.j.releaseBlockers.length === 0, r.j.releaseBlockers);
t('disposition must balance', (await call('fqh', `/fg/lots/${id1}/disposition`, { destroy: 1, claim: 0, secondary: 0, donate: 0 })).s === 400);
t('secondary market only for Minor + recipient', (await call('fqh', `/fg/lots/${id1}/disposition`, { destroy: 0, claim: 0, secondary: 10, donate: 0 })).s === 400);
r = await call('fqh', `/fg/lots/${id1}/disposition`, { destroy: 4, claim: 0, secondary: 6, donate: 0, recipient: 'ร้านค้าส่ง ABC' });
t('QC lead records destinations', r.s === 200 && JSON.parse(r.j.lot.reject_dispo).secondary === 6, r);
t('QC lead cannot approve destinations', (await call('fqh', `/fg/lots/${id1}/disposition/approve`, { password: PW })).s === 403);
t('HoT approves destinations', (await call('hot', `/fg/lots/${id1}/disposition/approve`, { password: PW })).j.lot?.dispo_approved_by > 0);
t('case 7: QC cannot release (403)', (await call('fqa', `/fg/lots/${id1}/release`, { password: PW })).s === 403);
r = await call('fqh', `/fg/lots/${id1}/release`, { password: PW });
t('case 7: QC lead releases', r.s === 200 && r.j.lot.status === 'released' && r.j.lot.released_by, r);
t('released lot: pallet save refused', (await insp('fqa', id1, L1.j.pallets[0])).s >= 400);

// case 4: C3 → H at once; HoT only decides; R → rejected
const L4 = await mk('fqa', { lot_no: `L4-${sfx}`, packs_per_carton: 48, total_cartons: 200, cartons_per_pallet: 40 });
r = await insp('fqa', L4.j.lot.id, L4.j.pallets[1], [{ code: 'C3', qty: 1, mode: 'unopened' }], { tasted_ok: undefined });
t('case 4: C3 → hold', r.j.lot.status === 'hold' && r.j.lot.lot_result === 'H', r.j.lot);
t('recording continues on hold', (await insp('fqa', L4.j.lot.id, L4.j.pallets[3])).s === 200);
t('QC lead cannot decide hold', (await call('fqh', `/fg/lots/${L4.j.lot.id}/hold-decision`, { decision: 'R', note: 'x', password: PW })).s === 403);
t('hold decision needs reason', (await call('hot', `/fg/lots/${L4.j.lot.id}/hold-decision`, { decision: 'R', password: PW })).s === 400);
r = await call('hot', `/fg/lots/${L4.j.lot.id}/hold-decision`, { decision: 'R', note: 'แมลงในซอง ส่งคืนผู้ผลิต', password: PW });
t('HoT rejects → rejected', r.j.lot.status === 'rejected', r.j.lot);

// case 5: 3,840 packs, opened m3 × 2 → PC; no sorting before sign; QC cannot sign
const L5 = await mk('fqa', { lot_no: `L5-${sfx}`, packs_per_carton: 48, total_cartons: 80, cartons_per_pallet: 40 });
r = await insp('fqa', L5.j.lot.id, L5.j.pallets[0], [{ code: 'm3', qty: 2, mode: 'opened' }]);
r = await insp('fqa', L5.j.lot.id, L5.j.pallets[1]);
t('case 5: PC from Minor → normal sorting', r.j.lot.lot_result === 'PC' && r.j.lot.strict_mode === 0, r.j.lot);
t('case 5: sorting blocked until signed', (await call('fqa', `/fg/lots/${L5.j.lot.id}/sort-rows`, { pallet_id: L5.j.pallets[0].id, packs_pass: 5 })).s === 400);
t('case 5: QC sign → 403', (await call('fqa', `/fg/lots/${L5.j.lot.id}/sign-pc`, { password: PW })).s === 403);
t('QC lead signs PC', (await call('fqh', `/fg/lots/${L5.j.lot.id}/sign-pc`, { password: PW })).s === 200);
t('sorting allowed after sign', (await call('fqa', `/fg/lots/${L5.j.lot.id}/sort-rows`, { pallet_id: L5.j.pallets[0].id, packs_pass: 5 })).s === 200);
r = await call('fqa', `/fg/lots/${L5.j.lot.id}/sort-rows`, { pallet_id: L5.j.pallets[0].id, packs_pass: 5, reject_codes: [{ code: 'C1', qty: 1 }], started: '08.30', finished: '09:40' });
t('Critical found while sorting → Hold whole lot', r.j.lot.status === 'hold' && /ระหว่างคัด/.test(r.j.lot.hold_reason) && r.j.sortRows.at(-1).started === '08:30', r.j.lot);

// container check fail → Hold; strict items → strict mode
const LH = await mk('fqa', { lot_no: `LH-${sfx}`, packs_per_carton: 10, total_cartons: 30, cartons_per_pallet: 40, checks: { ...okChecks, seal: false } });
t('seal fail → hold at creation', LH.j.lot.status === 'hold' && /ซีล/.test(LH.j.lot.hold_reason), LH.j.lot);
const LD = await mk('fqa', { lot_no: `LD-${sfx}`, packs_per_carton: 10, total_cartons: 30, cartons_per_pallet: 40, checks: { ...okChecks, docs: false } });
t('documents mismatch → Hold awaiting documents', LD.j.lot.status === 'hold' && /รอเอกสาร/.test(LD.j.lot.hold_reason), LD.j.lot);
const LR = await mk('fqa', { lot_no: `LR-${sfx}`, packs_per_carton: 10, total_cartons: 30, cartons_per_pallet: 40, mfd: '2026-10-23', bbf: '2027-02-23', received_on: '2026-12-08', shelf_ok: undefined });
t('remaining life < 2/3 → Hold (77 < 82 days)', LR.j.lot.status === 'hold' && /77 วัน/.test(LR.j.lot.hold_reason) && JSON.parse(LR.j.lot.shelf_check).minDays === 82, LR.j.lot);
const cl = (await call('fqa', '/fg/lots?container=TCNU1234567')).j.lots;
t('lots of one container listed for part A', cl.length >= 5 && cl.every((l) => l.container_no === 'TCNU1234567'), cl.length);
const LS = await mk('fqa', { lot_no: `LS-${sfx}`, packs_per_carton: 10, total_cartons: 30, cartons_per_pallet: 40, checks: { ...okChecks, odor: false } });
t('odor fail → strict', LS.j.lot.status === 'receiving' && LS.j.lot.strict_mode === 1, LS.j.lot);
const list = (await call('fqa', '/fg/lots?filter=all')).j;
t('list + summary + top defects', list.lots.length >= 5 && list.summary.hold >= 1 && list.topDefects.some((x) => x.code === 'C1'), list.summary);
t('audit log for lot', (await call('fqa', `/fg/lots/${id1}`)).j.history.length >= 15);
console.log(`\n${pass} passed, ${failn} failed`);
process.exit(failn ? 1 : 0);
