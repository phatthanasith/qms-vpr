// API acceptance test: sorting rooms board (V1–V8). Run against `npx wrangler dev` (after tests/uat-fg.mjs or on a fresh state).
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
for (const [u, role] of [['ra', 'QC'], ['rb', 'QC'], ['rh', 'QCH']]) {
  await call('hot', '/users', { username: u + sfx, name: u.toUpperCase(), dept: 'QC', role, password: PW });
  await call(u, '/login', { username: u + sfx, password: PW });
}
const okC = { seal: true, tamper: true, clean: true, dry: true, odor: true, pest: true, chem: true, docs: true };
const okI = { permit: true, label: true, fda: true, allergen: true, coa: 'na' };
const cont = (await call('ra', '/fg/containers', { container_no: `rmsu${sfx}`, seal_no: 'S1', supplier: 'X', received_on: '2026-12-07', checks: okC,
  info: { photos: { front: true, seal: true }, count_ok: true } })).j.container;
const mk = async (lot) => {
  const r = (await call('ra', `/fg/containers/${cont.id}/lots`, { product_name: 'P-' + lot, lot_no: lot + sfx, bbf: '2027-10-30', shelf_ok: true, checks: okI,
    packs_per_carton: 10, total_cartons: 20, cartons_per_pallet: 10 })).j;
  for (const p of r.pallets) await call('ra', `/fg/lots/${r.lot.id}/pallets/${p.id}/inspect`, { findings: [], tasted_ok: p.plan_taste ? true : null });
  return (await call('ra', `/fg/lots/${r.lot.id}`)).j;
};
const A = await mk('RA'), Bl = await mk('RB');
t('lots ready to sort', A.lot.lot_result === 'P' && !A.sortBlockers.length, A.lot);
let r = await call('ra', '/fg/rooms');
const rooms = r.j.rooms; const V = (code) => rooms.find((x) => x.code === code);
t('8 rooms V1–V8 seeded', ['V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8'].every((c) => V(c)), rooms.map((x) => x.code));
const v1 = V('V1').id, v2 = V('V2').id, v3 = V('V3').id;
for (const id of [v1, v2, v3]) { await call('hot', `/fg/rooms/${id}`, { active: true }, 'PATCH'); await call('ra', `/fg/rooms/${id}/cancel`, { reason: 'reset' }); }
const [a1, a2] = A.pallets; const [b1] = Bl.pallets;
t('start A pallet 1 in V1', (await call('ra', `/fg/rooms/${v1}/start`, { lot_id: A.lot.id, pallet_id: a1.id, cleared: true })).s === 200);
t('room busy: cannot start again', (await call('ra', `/fg/rooms/${v1}/start`, { lot_id: Bl.lot.id, pallet_id: b1.id })).s === 400);
t('pallet busy: cannot go to another room', /กำลังคัดอยู่ที่ห้อง V1/.test((await call('ra', `/fg/rooms/${v2}/start`, { lot_id: A.lot.id, pallet_id: a1.id })).j.error || ''));
t('same lot other pallet in V2', (await call('ra', `/fg/rooms/${v2}/start`, { lot_id: A.lot.id, pallet_id: a2.id, cleared: true })).s === 200);
t('other lot in V3', (await call('rb', `/fg/rooms/${v3}/start`, { lot_id: Bl.lot.id, pallet_id: b1.id, cleared: true })).s === 200);
t('direct sort row refused for pallet in a room', (await call('ra', `/fg/lots/${A.lot.id}/sort-rows`, { pallet_id: a1.id, packs_pass: 5 })).s === 400);
r = await call('ra', '/fg/rooms');
t('board shows product, lot and pallet per room', r.j.rooms.find((x) => x.id === v3).round?.lot_no === `RB${sfx}` && r.j.rooms.find((x) => x.id === v1).round?.pallet_no === 1, r.j.rooms.slice(0, 3));
r = await call('ra', `/fg/lots/${A.lot.id}`);
t('lot shows open rounds and release is blocked', r.j.openRounds.length === 2 && r.j.releaseBlockers.some((x) => /รอบคัดค้าง/.test(x)), r.j.openRounds);
// finish V1 partly, then full
r = await call('ra', `/fg/rooms/${v1}/finish`, { packs_pass: 40, reject_codes: [{ code: 'M1', qty: 2 }] });
t('finish V1 records sort row with room', r.s === 200 && r.j.sortRows.at(-1).room_code === 'V1' && r.j.sortRows.at(-1).packs_in === 42 && r.j.sortRows.at(-1).started, r.j.sortRows);
t('V1 free after finish', !(await call('ra', '/fg/rooms')).j.rooms.find((x) => x.id === v1).round);
t('same lot again in V1 needs no clearance', (await call('ra', `/fg/rooms/${v1}/start`, { lot_id: A.lot.id, pallet_id: a1.id })).s === 200);
const left = r.j.progress.pallets.find((p) => p.pallet_id === a1.id).left;
r = await call('ra', `/fg/rooms/${v1}/finish`, { packs_pass: left + 1 });
t('cannot record more than left in the pallet', r.s === 400, r.j);
r = await call('ra', `/fg/rooms/${v1}/finish`, { packs_pass: left });
t('pallet 1 fully sorted over 2 rounds', r.j.progress.pallets.find((p) => p.pallet_id === a1.id).state === 'done', r.j.progress);
// line clearance when V1 switches to lot B
await call('rb', `/fg/rooms/${v3}/finish`, { packs_pass: 10 });
const b2 = Bl.pallets[1];
r = await call('ra', `/fg/rooms/${v1}/start`, { lot_id: Bl.lot.id, pallet_id: b2.id });
t('product/lot change needs line clearance', r.s === 400 && /เคลียร์ห้อง/.test(r.j.error), r.j);
r = await call('ra', `/fg/rooms/${v1}/start`, { lot_id: Bl.lot.id, pallet_id: b2.id, cleared: true });
t('start after clearance tick', r.s === 200, r.j);
r = await call('ra', `/fg/lots/${Bl.lot.id}`);
t('clearance is in the lot audit trail', r.j.history.some((h) => h.action === 'เริ่มรอบคัด' && /เคลียร์ห้องแล้ว/.test(h.new_json)), r.j.history.map((h) => h.action));
t('cancel round', (await call('ra', `/fg/rooms/${v1}/cancel`, { reason: 'ดึงพาเลทผิด' })).s === 200);
// critical in a room holds the lot; other room of same lot must cancel
r = await call('ra', `/fg/rooms/${v2}/finish`, { packs_pass: 10, reject_codes: [{ code: 'C3', qty: 1 }] });
t('critical found in room holds the lot', r.j.lot.status === 'hold' && /ห้อง V2/.test(r.j.lot.hold_reason), r.j.lot);
t('cannot start a held lot', (await call('ra', `/fg/rooms/${v2}/start`, { lot_id: A.lot.id, pallet_id: a2.id })).s === 400);
// report + admin
r = await call('ra', '/fg/rooms');
t('today per room totals', r.j.rooms.find((x) => x.id === v1).today?.packs_in >= 90 && r.j.report.some((x) => x.room === 'V3'), r.j.report);
t('QC cannot add rooms', (await call('ra', '/fg/rooms', { code: 'V9' })).s === 403);
t('HoT adds a room', (await call('hot', '/fg/rooms', { code: `X${sfx % 10000}` })).s === 200);
{ const x = (await call('hot', '/fg/rooms')).j.rooms.find((r) => r.code === `X${sfx % 10000}`); if (x) await call('hot', `/fg/rooms/${x.id}`, { active: false }, 'PATCH'); }
t('HoT disables a room', (await call('hot', `/fg/rooms/${v3}`, { active: false }, 'PATCH')).s === 200);
t('disabled room cannot start', (await call('ra', `/fg/rooms/${v3}/start`, { lot_id: Bl.lot.id, pallet_id: Bl.pallets[0].id })).s === 400);
await call('hot', `/fg/rooms/${v3}`, { active: true }, 'PATCH');
console.log(`\n${pass} passed, ${failn} failed`);
process.exit(failn ? 1 : 0);
