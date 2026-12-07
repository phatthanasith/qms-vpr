// API acceptance test: one container check for many FG items / lots, sorting queue, daily sorting records, release per lot.
// Run against `npx wrangler dev` after tests/uat-fg.mjs (uses its users hot / fqa / fqb / fqh with the same suffix-free login names).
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
for (const [u, role] of [['ca', 'QC'], ['cb', 'QC'], ['ch', 'QCH']]) {
  await call('hot', '/users', { username: u + sfx, name: u.toUpperCase(), dept: 'QC', role, password: PW });
  await call(u, '/login', { username: u + sfx, password: PW });
}
const okCont = { seal: true, tamper: true, clean: true, dry: true, odor: true, pest: true, chem: true, docs: true };
const okItem = { permit: true, label: true, fda: true, allergen: true, coa: 'na' };
const info = { container_type: '40 ft', ci_no: 'CI-9', po_no: 'PO-9', photos: { front: true, seal: true }, count_ok: true };
const cont = (x = {}) => call('ca', '/fg/containers', { container_no: `msku${sfx}`, seal_no: 'S9', supplier: 'Fujian Snack', received_on: '2026-12-07', checks: okCont, info, ...x });

t('container needs photos', (await cont({ info: { ...info, photos: {} } })).s === 400);
t('container needs every container check', (await cont({ checks: { ...okCont, pest: undefined } })).s === 400);
t('only QC roles create containers', (await call('hot', '/users', {})).s !== 500 && (await (async () => { await call('hot', '/users', { username: `wh${sfx}`, name: 'WH', dept: 'WH', role: 'WH', password: PW }); await call('wh', '/login', { username: `wh${sfx}`, password: PW }); return call('wh', '/fg/containers', { container_no: 'X', seal_no: 'S', supplier: 'S', checks: okCont, info }); })()).s === 403);
let r = await cont();
t('container created once', r.s === 200 && r.j.container.id && r.j.lots.length === 0, r);
const cid = r.j.container.id;
const add = (x) => call('ca', `/fg/containers/${cid}/lots`, { product_name: 'เค้กไส้ครีม', product_code: 'SKU-DEMO', bbf: '2027-10-30', shelf_ok: true, checks: okItem,
  packs_per_carton: 48, total_cartons: 80, cartons_per_pallet: 40, ...x });
const A = await add({ lot_no: `A-${sfx}` });
t('lot A added to container', A.s === 200 && A.j.lot.container_id === cid && A.j.lot.status === 'receiving' && A.j.pallets.length === 2, A);
const Bl = await add({ lot_no: `B-${sfx}`, product_name: 'คุกกี้', product_code: null, checks: { ...okItem, label: false } });
t('label fail holds only that item lot', Bl.j.lot.status === 'hold' && /ฉลากภาษาไทย/.test(Bl.j.lot.hold_reason), Bl.j.lot);
t('item checks required', (await add({ lot_no: 'X', checks: { ...okItem, fda: undefined } })).s === 400);
r = await call('cb', `/fg/containers/${cid}`);
t('container shows both lots, header once', r.j.lots.length === 2 && r.j.container.seal_no === 'S9', r.j);
r = await call('ca', `/fg/lots/${A.j.lot.id}`);
t('lot view carries container + history', r.j.container?.id === cid && r.j.history[0].action === 'ตรวจตู้', r.j.history);

const bad = await cont({ container_no: `bad${sfx}`, checks: { ...okCont, seal: false } });
t('seal fail recorded on container', bad.s === 200 && /ซีล/.test(bad.j.container.hold_reason), bad.j);
r = await call('ca', `/fg/containers/${bad.j.container.id}/lots`, { lot_no: `C-${sfx}`, product_name: 'ขนม', bbf: '2027-10-30', shelf_ok: true, checks: okItem, packs_per_carton: 48, total_cartons: 40, cartons_per_pallet: 40 });
t('lot added to failed container is held', r.j.lot.status === 'hold' && /ซีล/.test(r.j.lot.hold_reason), r.j.lot);

// sample lot A → P → appears in the sorting queue
const idA = A.j.lot.id;
for (const p of A.j.pallets) r = await call('ca', `/fg/lots/${idA}/pallets/${p.id}/inspect`, { findings: [], tasted_ok: p.plan_taste ? true : undefined });
t('lot A = P', r.j.lot.lot_result === 'P', r.j.lot);
r = await call('cb', '/fg/lots?filter=sort');
t('sorting queue lists lot A, not held lot B', r.j.lots.some((l) => l.id === idA) && !r.j.lots.some((l) => l.id === Bl.j.lot.id) && r.j.summary.sortQueue >= 1, r.j.summary);
// sort part of pallet 1 (day 1), then the rest
const P = A.j.pallets; const left0 = P[0].cartons * 48 - P[0].plan_opened;
r = await call('cb', `/fg/lots/${idA}/sort-rows`, { pallet_id: P[0].id, packs_pass: 1000 });
t('part sort recorded with work date', r.s === 200 && r.j.sortRows[0].work_date && r.j.progress.daily.length === 1 && r.j.progress.pallets[0].state === 'doing', r.j.progress);
t('progress running totals', r.j.progress.sorted === 1000 && r.j.progress.left === r.j.progress.total - 1000, r.j.progress);
r = await call('cb', `/fg/lots/${idA}/sort-rows`, { pallet_id: P[0].id, packs_pass: left0 - 1000 });
for (const p of P.slice(1)) r = await call('cb', `/fg/lots/${idA}/sort-rows`, { pallet_id: p.id, packs_pass: p.cartons * 48 - p.plan_opened });
t('all pallets sorted, diff 0', r.j.progress.left === 0 && r.j.progress.palletsDone === 2 && r.j.recon.diff === 0, r.j.progress);
for (const p of P) for (const st of [1, 3, 5]) r = await call('ca', `/fg/lots/${idA}/sort-checks`, { pallet_id: p.id, stack_no: st, critical: 0, major: 0, minor: 0 });
t('release blockers clear for lot A', r.j.releaseBlockers.length === 0, r.j.releaseBlockers);
r = await call('ch', `/fg/lots/${idA}/release`, { password: PW });
t('lot A released while lot B still on hold', r.j.lot.status === 'released' && (await call('ca', `/fg/lots/${Bl.j.lot.id}`)).j.lot.status === 'hold', r.j.lot);
r = await call('ca', '/fg/containers?filter=open');
t('container still open while a lot is not closed', r.j.containers.some((x) => x.id === cid));

console.log(`\n${pass} passed, ${failn} failed`);
process.exit(failn ? 1 : 0);
