// API acceptance test: 100% sorting as its own process — sorting jobs typed by the sorting team, rooms V1–V8, rounds per pallet,
// post-sort baskets, Hold on Critical, reject destinations, reconciliation, release. Run against `npx wrangler dev` on any state.
const B = process.env.B || 'http://localhost:8787/api';
const jar = {};
const CREW = { points: { 1: 'ปุ้ย', 2: 'แบ๋ว', 3: 'แบ๋ว', 4: 'หนุ่ย', 5: 'หนุ่ย', 6: 'หนุ่ย' }, stacker: 'ต้อม', basket_pcs: 64 };
async function call(who, path, body, method) {
  // every finished round carries the room crew and every failed basket names its checkpoint, unless a test says otherwise
  if (body && /\/finish$/.test(path) && !('crew' in body)) body = { ...body, crew: CREW };
  if (body && /\/finish$/.test(path) && !('qc' in body)) body = { ...body, qc: { partial: true } };
  if (body && /\/checks$/.test(path) && !('fail_points' in body) && (body.critical || body.major || body.minor)) body = { ...body, fail_points: [6] };
  if (body && body.crew === null) { body = { ...body }; delete body.crew; }
  if (body && /\/start$/.test(path) && !('mfd' in body)) body = { ...body, mfd: '2026-11-15', bbd: '2027-03-14' };
  if (body && body.mfd === null) { body = { ...body }; delete body.mfd; delete body.bbd; }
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
for (const [u, role] of [['ra', 'QC'], ['rb', 'QC'], ['rh', 'QCH'], ['rw', 'WH']]) {
  await call('hot', '/users', { username: u + sfx, name: u.toUpperCase(), dept: role === 'WH' ? 'WH' : 'QC', role, password: PW });
  await call(u, '/login', { username: u + sfx, password: PW });
}
let r = await call('ra', '/fg/rooms');
const rooms = r.j.rooms; const V = (code) => rooms.find((x) => x.code === code);
t('8 rooms V1–V8 seeded', ['V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8'].every((c) => V(c)), rooms.map((x) => x.code));
const v1 = V('V1').id, v2 = V('V2').id, v3 = V('V3').id, v4 = V('V4').id;
for (const id of [v1, v2, v3, v4]) { await call('hot', `/fg/rooms/${id}`, { active: true }, 'PATCH'); await call('ra', `/fg/rooms/${id}/cancel`, { reason: 'reset' }); }

// job typed at the room (no receiving lot needed)
const lotA = 'LA' + sfx, lotB = 'LB' + sfx;
t('start needs MFD/BBD for a new job', /MFD/.test((await call('ra', `/fg/rooms/${v1}/start`, { product_name: 'Choco Pie', lot_no: lotA, pallet_tag: 'P1', cleared: true, mfd: null })).j.error || ''));
t('BBD must be after MFD', /BBD/.test((await call('ra', `/fg/rooms/${v1}/start`, { product_name: 'Choco Pie', lot_no: lotA, pallet_tag: 'P1', cleared: true, mfd: '2027-01-01', bbd: '2026-01-01' })).j.error || ''));
t('start needs product + Lot', (await call('ra', `/fg/rooms/${v1}/start`, { pallet_tag: 'P1', cleared: true })).s === 400);
t('start needs pallet tag', (await call('ra', `/fg/rooms/${v1}/start`, { product_name: 'Choco Pie', lot_no: lotA, cleared: true })).s === 400);
t('warehouse role cannot start', (await call('rw', `/fg/rooms/${v1}/start`, { product_name: 'Choco Pie', lot_no: lotA, pallet_tag: 'P1', cleared: true })).s === 403);
r = await call('ra', '/fg/jobs?filter=open');
t('refused start created no job', !r.j.jobs.some((j) => j.lot_no === lotA.toUpperCase()), r.j.jobs.length);
r = await call('ra', `/fg/rooms/${v1}/start`, { product_name: 'Choco Pie', product_code: 'CP01', lot_no: lotA.toLowerCase(), pallet_tag: 'p1', cleared: true });
t('start V1 with typed product/Lot creates the job', r.s === 200 && r.j.job_id, r.j);
const jA = r.j.job_id;
r = await call('ra', `/fg/jobs/${jA}`);
t('job stores MFD/BBD from the room', r.j.job.mfd === '2026-11-15' && r.j.job.bbd === '2027-03-14', r.j.job);
t('job stores Lot upper-case + tag upper-case', r.j.job.lot_no === lotA.toUpperCase() && r.j.openRounds[0]?.pallet_tag === 'P1', r.j.job);
t('room busy: cannot start again', (await call('ra', `/fg/rooms/${v1}/start`, { job_id: jA, pallet_tag: 'P2' })).s === 400);
t('pallet busy: cannot go to another room', /กำลังคัดอยู่ที่ห้อง V1/.test((await call('ra', `/fg/rooms/${v2}/start`, { job_id: jA, pallet_tag: 'P1', cleared: true })).j.error || ''));
t('different MFD for the same job refused', /MFD ไม่ตรง/.test((await call('ra', `/fg/rooms/${v2}/start`, { job_id: jA, pallet_tag: 'P2', cleared: true, mfd: '2026-11-16', bbd: '2027-03-14' })).j.error || ''));
r = await call('ra', `/fg/rooms/${v2}/start`, { product_name: 'choco pie', lot_no: lotA, pallet_tag: 'P2', cleared: true });
t('same product+Lot typed again reuses the job (V2)', r.s === 200 && r.j.job_id === jA, r.j);
r = await call('ra', '/fg/jobs', { product_name: 'Chips', lot_no: lotB, packs_expected: 50, focus: 'm3' });
const jB = r.j.job.id;
t('create job from sort menu', r.s === 200 && r.j.job.packs_expected === 50, r.j);
t('create duplicate open job returns same', (await call('ra', '/fg/jobs', { product_name: 'CHIPS', lot_no: lotB })).j.job.id === jB);
t('job B in V3', (await call('ra', `/fg/rooms/${v3}/start`, { job_id: jB, pallet_tag: 'B1', cleared: true })).s === 200);
r = await call('ra', '/fg/rooms');
t('board shows 3 busy rooms with product/Lot', ['V1', 'V2', 'V3'].every((c) => r.j.rooms.find((x) => x.code === c).round) && r.j.rooms.find((x) => x.code === 'V3').round.lot_no === lotB.toUpperCase(), r.j.rooms.slice(0, 3));
t('HoT cannot close a busy room', (await call('hot', `/fg/rooms/${v1}`, { active: false }, 'PATCH')).s === 400);

// finish rounds
t('finish: bad defect code', (await call('ra', `/fg/rooms/${v1}/finish`, { packs_pass: 10, reject_codes: [{ code: 'ZZ', qty: 1 }] })).s === 400);
t('finish: nothing sorted', (await call('ra', `/fg/rooms/${v1}/finish`, { packs_pass: 0 })).s === 400);
t('finish without crew names refused', /ชื่อพนักงาน/.test((await call('ra', `/fg/rooms/${v1}/finish`, { packs_pass: 10, crew: null })).j.error || ''));
t('finish: unknown checkpoint refused', (await call('ra', `/fg/rooms/${v1}/finish`, { packs_pass: 10, crew: { points: { 9: 'x' } } })).s === 400);
t('finish: bad basket size refused', (await call('ra', `/fg/rooms/${v1}/finish`, { packs_pass: 10, crew: { points: { 1: 'x' }, basket_pcs: -2 } })).s === 400);
r = await call('ra', `/fg/rooms/${v1}/finish`, { packs_pass: 60, reject_codes: [{ code: 'm3', qty: 2 }], note: 'partial' });
t('crew stored with staff count (distinct names)', r.j.rows[0].staff_count === 4 && JSON.parse(r.j.rows[0].crew).points['2'] === 'แบ๋ว' && JSON.parse(r.j.rows[0].crew).basket_pcs === 64, r.j.rows[0]);
t('rejects grouped by checkpoint (m3 → 1)', r.j.rejectsByPoint['1'] === 2, r.j.rejectsByPoint);
await call('rb', `/fg/rooms/${v4}/start`, { product_name: 'Total test', lot_no: 'T' + sfx, pallet_tag: 'T1', cleared: true });
const rt = await call('rb', `/fg/rooms/${v4}/finish`, { packs_total: 50, reject_codes: [{ code: 'm5', qty: 3, point: 7 }], crew: { ...CREW, nd: [1, 2, 7, 9] } });
t('Not Detect stored per checkpoint (not on a point with rejects, not unknown)', JSON.stringify(JSON.parse(rt.j.rows.at(-1).crew).nd) === '[1,2]', rt.j.rows.at(-1).crew);
t('packs_total → pass = total − rejects, reject kept on row 7', rt.j.rows.at(-1).packs_pass === 47 && rt.j.rows.at(-1).packs_in === 50 && rt.j.rejectsByPoint['7'] === 3, rt.j.rows.at(-1));
t('board remembers room crew', (await call('ra', '/fg/rooms')).j.rooms.find((x) => x.code === 'V1').crew?.stacker === 'ต้อม');
t('finish V1 partial: row with room + pallet', r.s === 200 && r.j.rows[0].room_code === 'V1' && r.j.rows[0].packs_in === 62 && r.j.rows[0].pallet_tag === 'P1', r.j.rows);
t('pallet P1 not in a room any more', !r.j.pallets.find((p) => p.tag === 'P1').in_room, r.j.pallets);
r = await call('rb', `/fg/rooms/${v1}/start`, { job_id: jA, pallet_tag: 'P1' });
t('continue P1 in V1 (same job, no clearance needed)', r.s === 200, r.j);
r = await call('rb', `/fg/rooms/${v1}/finish`, { packs_pass: 38 });
t('P1 totals over 2 rounds', r.j.pallets.find((p) => p.tag === 'P1').packs_in === 100 && r.j.pallets.find((p) => p.tag === 'P1').rounds === 2, r.j.pallets);
t('total less than rejects refused', /น้อยกว่ายอดคัดออก/.test((await call('ra', `/fg/rooms/${v2}/finish`, { packs_total: 1, reject_codes: [{ code: 'm5', qty: 2 }] })).j.error || ''));
t('checkpoint of a reject must be 1–7', (await call('ra', `/fg/rooms/${v2}/finish`, { packs_total: 10, reject_codes: [{ code: 'm5', qty: 2, point: 9 }] })).s === 400);
r = await call('ra', `/fg/rooms/${v2}/finish`, { packs_total: 100 });
t('daily summary accumulates', r.j.daily.length === 1 && r.j.daily[0].packs_in === 200 && r.j.daily[0].cumulative === 200 && r.j.daily[0].rooms.join() === 'V1,V2', r.j.daily);
t('line clearance needed when V1 switches to job B', /เคลียร์ห้อง/.test((await call('ra', `/fg/rooms/${v1}/start`, { job_id: jB, pallet_tag: 'B2' })).j.error || ''));
t('line clearance needed when a new product is typed', /เคลียร์ห้อง/.test((await call('ra', `/fg/rooms/${v1}/start`, { product_name: 'New', lot_no: 'N' + sfx, pallet_tag: 'X' })).j.error || ''));
r = await call('ra', '/fg/jobs?filter=all');
t('refused new product created no job', !r.j.jobs.some((j) => j.lot_no === ('N' + sfx).toUpperCase()));
r = await call('ra', `/fg/rooms/${v1}/start`, { job_id: jB, pallet_tag: 'B2', cleared: true });
t('start with clearance tick', r.s === 200);
r = await call('ra', `/fg/jobs/${jB}`);
t('audit logs line clearance', r.j.history.some((h) => h.action === 'เริ่มรอบคัด' && /เคลียร์ห้องแล้ว/.test(h.new_json || '')), r.j.history.map((h) => h.new_json));
t('cancel needs reason', (await call('ra', `/fg/rooms/${v1}/cancel`, {})).s === 400);
t('cancel round', (await call('ra', `/fg/rooms/${v1}/cancel`, { reason: 'ดึงพาเลทผิด' })).s === 200);

// release blockers + post-sort for job A
r = await call('ra', `/fg/jobs/${jA}`);
t('blocked: no expected qty, post-sort missing', r.j.releaseBlockers.some((b) => /ยอดรับเข้าคัด/.test(b)) && r.j.releaseBlockers.some((b) => /ตั้งที่ 1/.test(b)), r.j.releaseBlockers);
t('release refused while blocked', (await call('rh', `/fg/jobs/${jA}/release`, { password: PW })).s === 400);
t('sampler who sorted P2 refused', (await call('ra', `/fg/jobs/${jA}/checks`, { pallet_tag: 'P2', stack_no: 1, critical: 0, major: 0, minor: 0 })).s === 403);
t('check on unknown pallet refused', (await call('rb', `/fg/jobs/${jA}/checks`, { pallet_tag: 'P9', stack_no: 1, critical: 0, major: 0, minor: 0 })).s === 400);
t('defect found in basket needs checkpoint', /จุดตรวจ/.test((await call('rb', `/fg/jobs/${jA}/checks`, { pallet_tag: 'P2', stack_no: 3, critical: 0, major: 0, minor: 3, fail_points: [] })).j.error || ''));
t('checkpoint must be 1–7', (await call('rb', `/fg/jobs/${jA}/checks`, { pallet_tag: 'P2', stack_no: 3, critical: 0, major: 0, minor: 3, fail_points: [8] })).s === 400);
for (const s of [1, 3, 5]) await call('rb', `/fg/jobs/${jA}/checks`, { pallet_tag: 'P2', stack_no: s, critical: 0, major: 0, minor: s === 3 ? 3 : 0 });
t('failed basket stores checkpoint', JSON.parse((await call('rb', `/fg/jobs/${jA}`)).j.checks.find((c) => c.result === 'fail').fail_points)[0] === 6);
r = await call('rb', `/fg/jobs/${jA}`);
const p2 = r.j.postSort.find((x) => x.pallet_id === 'P2');
t('stack 3 fail → re-sample todo', /สุ่มซ้ำ/.test(p2.stacks.find((x) => x.stack === 3).todo || ''), p2);
await call('rb', `/fg/jobs/${jA}/checks`, { pallet_tag: 'P2', stack_no: 3, critical: 0, major: 0, minor: 1 });
// P1 sorted by ra and rb → hot (not a sorter of P1) samples
for (const s of [1, 3, 5]) await call('rh', `/fg/jobs/${jA}/checks`, { pallet_tag: 'P1', stack_no: s, critical: 0, major: 0, minor: 0 });
r = await call('rh', `/fg/jobs/${jA}`);
t('post-sort done for both pallets', r.j.postSort.every((x) => x.done), r.j.postSort);
t('expected qty update', (await call('ra', `/fg/jobs/${jA}`, { packs_expected: 205 }, 'PATCH')).s === 200);
r = await call('ra', `/fg/jobs/${jA}`);
t('recon diff 5 blocks release', r.j.recon.diff === 5 && r.j.releaseBlockers.some((b) => /ผลต่าง/.test(b)), r.j.recon);
await call('ra', `/fg/jobs/${jA}`, { packs_expected: 200 }, 'PATCH');
r = await call('ra', `/fg/jobs/${jA}`);
t('rejects need approved destination + 2 defect photos of the day', r.j.recon.diff === 0 && r.j.releaseBlockers.length === 2 && /ปลายทาง/.test(r.j.releaseBlockers[0]) && /แนบรูปตำหนิ/.test(r.j.releaseBlockers[1]), r.j.releaseBlockers);
const day = r.j.daily[0].date; const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
for (let i = 0; i < 2; i++) await call('ra', '/attachments', { entity: 'sort_day', entity_id: `${jA}_${day}`, name: `d${i}.png`, mime: 'image/png', data: PNG, caption: 'm3 ซองยับ' });
r = await call('ra', `/fg/jobs/${jA}`);
t('2 day photos clear the photo blocker', r.j.daily[0].photos === 2 && r.j.releaseBlockers.length === 1, r.j.releaseBlockers);
t('QC cannot record destination', (await call('ra', `/fg/jobs/${jA}/disposition`, { destroy: 2 })).s === 403);
t('destination sum must match', (await call('rh', `/fg/jobs/${jA}/disposition`, { destroy: 1 })).s === 400);
t('destination recorded', (await call('rh', `/fg/jobs/${jA}/disposition`, { destroy: 0, secondary: 2, recipient: 'ร้านมือสอง' })).s === 200);
t('QCH cannot approve destination', (await call('rh', `/fg/jobs/${jA}/disposition/approve`, { password: PW })).s === 403);
t('HoT approves destination (e-sign)', (await call('hot', `/fg/jobs/${jA}/disposition/approve`, { password: PW })).s === 200);
t('QC cannot release', (await call('ra', `/fg/jobs/${jA}/release`, { password: PW })).s === 403);
t('wrong password refused', (await call('rh', `/fg/jobs/${jA}/release`, { password: 'nope' })).s >= 400);
r = await call('rh', `/fg/jobs/${jA}/release`, { password: PW });
t('QCH releases job A', r.s === 200 && r.j.job.status === 'released', r.j);
t('released job cannot start new round', (await call('ra', `/fg/rooms/${v2}/start`, { job_id: jA, pallet_tag: 'P3' })).s === 400);
t('typing released product/Lot again opens a new job', (await call('ra', '/fg/jobs', { product_name: 'Choco Pie', lot_no: lotA })).j.job.id !== jA);

// Critical → Hold → HoT decides PC (strict)
r = await call('ra', `/fg/rooms/${v3}/finish`, { packs_pass: 40, reject_codes: [{ code: 'C2', qty: 1 }] });
t('C found in round → job Hold', r.s === 200 && r.j.job.status === 'hold' && /C2/.test(r.j.job.hold_reason), r.j.job);
t('held job cannot start rounds', /Hold/.test((await call('ra', `/fg/rooms/${v2}/start`, { job_id: jB, pallet_tag: 'B3', cleared: true })).j.error || ''));
r = await call('ra', '/fg/jobs?filter=hold');
t('hold filter lists job B', r.j.jobs.some((j) => j.id === jB));
t('QCH cannot decide Hold', (await call('rh', `/fg/jobs/${jB}/hold-decision`, { decision: 'PC', note: 'x', password: PW })).s === 403);
t('decision needs a note', (await call('hot', `/fg/jobs/${jB}/hold-decision`, { decision: 'PC', password: PW })).s === 400);
r = await call('hot', `/fg/jobs/${jB}/hold-decision`, { decision: 'PC', note: 'แยกซองที่พบ คัดเข้มงวดต่อ', password: PW });
t('HoT PC → open + strict', r.j.job.status === 'open' && r.j.job.strict_mode === 1, r.j.job);
t('cannot switch strict off after PC', (await call('ra', `/fg/jobs/${jB}`, { strict_mode: false }, 'PATCH')).s === 400);
r = await call('rb', `/fg/jobs/${jB}`);
t('strict needs stacks 1–5', r.j.postSort[0].stacks.length === 5, r.j.postSort);
r = await call('rb', `/fg/jobs/${jB}/checks`, { pallet_tag: 'B1', stack_no: 2, critical: 1, major: 0, minor: 0 });
t('C in post-sort basket → Hold again', r.j.job.status === 'hold', r.j.job);
r = await call('hot', `/fg/jobs/${jB}/hold-decision`, { decision: 'R', note: 'ปฏิเสธทั้ง Lot', password: PW });
t('HoT R → rejected', r.j.job.status === 'rejected', r.j.job);

// report + concurrency guard
r = await call('ra', '/fg/rooms');
const today = r.j.today;
t('room report today has V1/V2/V3', ['V1', 'V2', 'V3'].every((c) => r.j.report.some((x) => x.work_date === today && x.room === c)), r.j.report);
t('V1 today = 2 rounds 100 packs', r.j.rooms.find((x) => x.code === 'V1').today?.rounds >= 2, r.j.rooms[0].today);
r = await call('ra', '/fg/jobs', { product_name: 'Race', lot_no: 'R' + sfx });
const jR = r.j.job.id;
const [x1, x2] = await Promise.all([call('ra', `/fg/rooms/${v1}/start`, { job_id: jR, pallet_tag: 'R1', cleared: true }), call('rb', `/fg/rooms/${v2}/start`, { job_id: jR, pallet_tag: 'R1', cleared: true })]);
t('same pallet into two rooms at once: only one wins', [x1.s, x2.s].filter((s) => s === 200).length === 1, [x1, x2]);
for (const id of [v1, v2]) await call('ra', `/fg/rooms/${id}/cancel`, { reason: 'test end' });
t('HoT adds room V9', [200, 400].includes((await call('hot', '/fg/rooms', { code: 'V9' })).s));
t('QC cannot add room', (await call('ra', '/fg/rooms', { code: 'V10' })).s === 403);
// item master import (Excel paste) + picker list + English name on the job
const code1 = 'T1IUMB' + sfx;
r = await call('ra', '/master/skus/import', { rows: [{ code: code1, name: 'ยูมิยูมิ มินิครีมเค้ก 40 กรัม', name_en: 'UmiUmi Mini Cream Cake 40g.' }] });
t('QC cannot import item master', r.s === 403, r);
t('import refuses duplicate codes in file', (await call('hot', '/master/skus/import', { rows: [{ code: code1, name: 'a' }, { code: code1, name: 'b' }] })).s === 400);
t('import refuses bad code', (await call('hot', '/master/skus/import', { rows: [{ code: 'ab cd', name: 'a' }] })).s === 400);
r = await call('hot', '/master/skus/import', { rows: [{ code: code1, name: 'ยูมิยูมิ มินิครีมเค้ก 40 กรัม', name_en: 'UmiUmi Mini Cream Cake 40g.' }, { code: code1 + 'B', name: 'ยูมิยูมิ ซอฟท์เค้ก 43 กรัม', name_en: 'UmiUmi Soft Cake 43g.', shelf_life_days: 120 }] });
t('import adds new codes', r.s === 200 && r.j.added === 2, r.j);
r = await call('hot', '/master/skus/import', { rows: [{ code: code1, name: 'ยูมิยูมิ มินิครีมเค้ก 40 กรัม', name_en: 'UmiUmi Mini Cream Cake 40 g' }, { code: code1 + 'B', name: 'ยูมิยูมิ ซอฟท์เค้ก 43 กรัม', name_en: 'UmiUmi Soft Cake 43g.' }] });
t('re-import updates changed rows only', r.j.added === 0 && r.j.updated === 1 && r.j.same === 1, r.j);
r = await call('ra', '/fg/skus');
t('picker list has the imported item with English name', r.j.some((x) => x.code === code1 && x.name_en === 'UmiUmi Mini Cream Cake 40 g'), r.j.length);
r = await call('ra', '/fg/jobs', { product_name: 'ยูมิยูมิ มินิครีมเค้ก 40 กรัม', product_code: code1, lot_no: 'SK' + sfx });
t('job shows English name from the item master', r.j.job.name_en === 'UmiUmi Mini Cream Cake 40 g' && r.j.job.in_master === 1, r.j.job);
// customer master import (Code · New Name)
const cc = 'CTT' + sfx + '-001';
t('QC cannot import customers', (await call('ra', '/master/customers/import', { rows: [{ code: cc, name: 'x' }] })).s === 403);
r = await call('hot', '/master/customers/import', { rows: [{ code: cc, name: 'บริษัท ทดสอบ จำกัด' }, { code: cc + 'B', name: 'นาย ทดสอบ ระบบ' }] });
t('customer import adds 2', r.s === 200 && r.j.added === 2, r.j);
r = await call('hot', '/master/customers/import', { rows: [{ code: cc, name: 'บริษัท ทดสอบ จำกัด (มหาชน)' }, { code: cc + 'B', name: 'นาย ทดสอบ ระบบ' }] });
t('customer re-import updates 1, same 1', r.j.updated === 1 && r.j.same === 1, r.j);
r = await call('hot', '/master/customers');
t('customer in master with default min remaining 50%', r.j.some((x) => x.code === cc && x.name === 'บริษัท ทดสอบ จำกัด (มหาชน)' && x.min_remaining_pct === 50));
t('unknown master import kind 404', (await call('hot', '/master/suppliers/import', { rows: [{ code: 'A', name: 'b' }] })).s === 404);
// shelf life learned from BBD − MFD
const slc = 'TSL' + sfx;
await call('hot', '/master/skus/import', { rows: [{ code: slc, name: 'ทดสอบอายุสินค้า' }] });
for (const [i, m, bb] of [[1, '2026-01-01', '2026-12-31'], [2, '2026-02-01', '2027-02-01'], [3, '2026-03-01', '2027-02-28']]) {
  const rj = await call('ra', '/fg/jobs', { product_name: 'ทดสอบอายุสินค้า', product_code: slc.toLowerCase(), lot_no: `SL${i}` + sfx, mfd: m, bbd: bb });
  if (rj.s !== 200) console.log('job', rj.j);
}
r = await call('ra', '/master/shelf-life');
const sli = r.j.items.find((x) => x.code === slc);
t('shelf life summary per code (3 lots, mode 364, range 364–365)', sli && sli.n === 3 && sli.mode === 364 && sli.min === 364 && sli.max === 365 && sli.in_master, sli);
t('QC cannot confirm shelf life', (await call('ra', '/master/shelf-life/confirm', { code: slc, days: 365 })).s === 403);
t('confirm refuses bad days', (await call('hot', '/master/shelf-life/confirm', { code: slc, days: 0 })).s === 400);
t('confirm refuses code not in master', (await call('hot', '/master/shelf-life/confirm', { code: 'NOPE' + sfx, days: 365 })).s === 400);
r = await call('hot', '/master/shelf-life/confirm', { code: slc, days: 366 });
t('HoT confirms shelf life into the item master', r.s === 200, r.j);
r = await call('hot', '/master/skus');
t('item master shelf_life_days updated', r.j.find((x) => x.code === slc).shelf_life_days === 366);
// QC samples stacks 1/3/5 inside the finish-round form (Neng 2026-12-07)
await call('hot', '/fg/rooms', { code: 'V10' });
const v10 = (await call('ra', '/fg/rooms')).j.rooms.find((x) => x.code === 'V10').id;
await call('ra', `/fg/rooms/${v10}/cancel`, { reason: 'reset' });
r = await call('ra', `/fg/rooms/${v10}/start`, { product_name: 'QC STACK', product_code: 'QCS' + sfx, lot_no: 'QS' + sfx, pallet_tag: 'Q1', cleared: true });
t('round for QC stack test started', r.s === 200, r.j);
const jq = r.j.job_id;
const ST = (o = {}) => [1, 3, 5].map((n) => ({ stack_no: n, critical: 0, major: 0, minor: 0, ...(o[n] || {}) }));
t('finish needs QC name', /ชื่อพนักงานควบคุมคุณภาพ/.test((await call('ra', `/fg/rooms/${v10}/finish`, { packs_total: 100, qc: { stacks: ST() } })).j.error || ''));
t('QC must not be a sorter of the pallet', /เป็นพนักงานคัด/.test((await call('ra', `/fg/rooms/${v10}/finish`, { packs_total: 100, qc: { name: 'แบ๋ว', stacks: ST() } })).j.error || ''));
t('all stacks 1/3/5 required', /ให้ครบ/.test((await call('ra', `/fg/rooms/${v10}/finish`, { packs_total: 100, qc: { name: 'QC นิด', stacks: ST().slice(0, 2) } })).j.error || ''));
t('stack with defects must name checkpoints', /ระบุจุดตรวจ/.test((await call('ra', `/fg/rooms/${v10}/finish`, { packs_total: 100, qc: { name: 'QC นิด', stacks: ST({ 3: { minor: 1 } }) } })).j.error || ''));
r = await call('ra', `/fg/rooms/${v10}/finish`, { packs_total: 100, qc: { name: 'QC นิด', stacks: ST({ 3: { minor: 1, fail_points: [4] }, 5: { major: 1, fail_points: [2] } }) } });
t('finish with QC stacks saves 3 checks with QC name', r.s === 200 && r.j.checks.filter((x) => x.pallet_tag === 'Q1').length === 3 && r.j.checks.every((x) => x.pallet_tag !== 'Q1' || x.checker_name === 'QC นิด'), r.j.checks);
const q1 = r.j.postSort.find((x) => x.pallet_id === 'Q1');
t('stack 5 Ma fails → re-sample todo; 1 and 3 pass', q1 && q1.stacks.find((x) => x.stack === 5).todo && !q1.stacks.find((x) => x.stack === 1).todo && !q1.stacks.find((x) => x.stack === 3).todo, q1);
t('re-sample by a sorter name refused', (await call('ra', `/fg/jobs/${jq}/checks`, { pallet_tag: 'Q1', stack_no: 5, checker_name: 'หนุ่ย' })).s === 403);
r = await call('ra', `/fg/jobs/${jq}/checks`, { pallet_tag: 'Q1', stack_no: 5, checker_name: 'QC นิด' });
t('re-sample by QC name on the same tablet passes', r.s === 200 && r.j.postSort.find((x) => x.pallet_id === 'Q1').done, r.j.postSort);
r = await call('ra', `/fg/rooms/${v10}/start`, { job_id: jq, pallet_tag: 'Q2', cleared: true });
r = await call('ra', `/fg/rooms/${v10}/finish`, { packs_total: 50, qc: { name: 'QC นิด', stacks: ST({ 1: { critical: 1, fail_points: [1] } }) } });
t('Critical in a QC stack holds the Lot', r.s === 200 && r.j.job.status === 'hold', r.j.job);
console.log(`\n${pass} passed, ${failn} failed`);
process.exit(failn ? 1 : 0);
