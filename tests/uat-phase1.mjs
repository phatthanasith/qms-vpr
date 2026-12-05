// End-to-end UAT against local dev server. Note: cookie 'secure' — local http still works with wrangler? we pass cookie header manually.
const B = 'http://localhost:8787/api';
const jar = {};
async function call(who, path, body, method) {
  const r = await fetch(B + path, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', cookie: jar[who] ? `sid=${jar[who]}` : '' }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) { const m = sc.match(/sid=([^;]*)/); if (m) jar[who] = m[1]; }
  const j = await r.json().catch(() => ({})); return { s: r.status, j };
}
let pass = 0, failn = 0;
const t = (name, cond, info) => { if (cond) { pass++; console.log('PASS', name); } else { failn++; console.log('FAIL', name, String(JSON.stringify(info)).slice(0, 300)); } };
const PW = 'Passw0rd!x';
t('setup', (await call('hot', '/setup', { username: 'hot', name: 'HoT', password: PW })).s === 200);
t('login', (await call('hot', '/login', { username: 'hot', password: PW })).s === 200);
for (const [u, role] of [['qc', 'QC'], ['qch', 'QCH'], ['wh', 'WH'], ['sales', 'SALES'], ['aud', 'AUDITOR'], ['dcc', 'DCC'], ['ext', 'EXT']]) {
  await call('hot', '/users', { username: u, name: u.toUpperCase(), role, password: PW }); await call(u, '/login', { username: u, password: PW });
}
const sup = (await call('hot', '/master/suppliers')).j; const skus = (await call('hot', '/master/skus')).j; const cus = (await call('hot', '/master/customers')).j;
// container
const cont = await call('qc', '/containers', { container_no: 'MSKU1234567', seal_no: 'S1', supplier_id: sup[0].id, seal_intact: '1', condition_ok: '1', docs_ok: '1' });
t('container pass', cont.j.result === 'PASS', cont);
const cfail = await call('qc', '/containers', { container_no: 'X', seal_no: 'S2', supplier_id: sup[0].id, seal_intact: '0', condition_ok: '1', docs_ok: '1' });
t('container fail requires corrective', cfail.s === 400, cfail);
const exp = new Date(Date.now() + 300 * 864e5).toISOString().slice(0, 10);
const pals = (await call('qc', '/pallets', { container_id: cont.j.id, sku_id: skus[0].id, lot_no: 'L001', exp_date: exp, qty: 1000, count: 3 })).j;
t('3 pallets created', pals.length === 3, pals);
// UAT1 OPRP-1 allergen fail -> hold + ncr
const i1 = await call('qc', `/pallets/${pals[0].id}/inspect`, { oprp1_label_ok: '1', oprp1_allergen_ok: '0', critical: 0, corrective: 'กักและแจ้ง HoT' });
t('UAT1 OPRP fail -> NCR CRITICAL', i1.j.ncr && i1.j.ncr.severity === 'CRITICAL', i1);
const i2 = await call('qc', `/pallets/${pals[1].id}/inspect`, { oprp1_label_ok: '1', oprp1_allergen_ok: '1', critical: 0 });
t('inspection pass', i2.j.inspection?.result === 'PASS', i2);
// sort pallet 0 on hold -> refused
t('sorting hold pallet refused', (await call('qc', '/sortings', { pallet_id: pals[0].id, qty_pulled: 1000, qty_passed: 1000, qty_rejected: 0 })).s === 400);
t('sorting uninspected refused', (await call('qc', '/sortings', { pallet_id: pals[2].id, qty_pulled: 1000, qty_passed: 1000, qty_rejected: 0 })).s === 400);
// UAT3 imbalance
const imb = await call('qc', '/sortings', { pallet_id: pals[1].id, qty_pulled: 1000, qty_passed: 950, qty_rejected: 40 });
t('UAT3 imbalance refused', imb.s === 400 && /ผลต่าง 10/.test(imb.j.error), imb);
const so = await call('qc', '/sortings', { pallet_id: pals[1].id, qty_pulled: 1000, qty_passed: 980, qty_rejected: 20, reject_reason: 'ซองรั่ว', reject_disposition: 'DESTROY', post_sort_sample: 10, post_sort_defects: 0 });
t('sorting ok', so.s === 200, so);
t('QC cannot release', (await call('qc', `/sortings/${so.j.id}/release`, { password: PW })).s === 403);
t('release wrong password', (await call('qch', `/sortings/${so.j.id}/release`, { password: 'bad' })).s === 401);
const rel = await call('qch', `/sortings/${so.j.id}/release`, { password: PW });
t('release ok', rel.j.status === 'RELEASED' && rel.j.qty_available === 980, rel);
// UAT2 dispatch hold pallet refused
const dh = await call('wh', '/dispatches', { pallet_id: pals[0].id, qty: 10, customer_id: cus[0].id, truck_no: '1กข', truck_check_ok: '1' });
t('UAT2 dispatch HOLD refused', dh.s === 400, dh);
// NCR decide: only HoT, cannot release critical
const ncrs = (await call('hot', '/ncrs')).j;
t('QC cannot decide', (await call('qch', `/ncrs/${ncrs[0].id}/decide`, { decision: 'DESTROY', decision_reason: 'x', password: PW })).s === 403);
t('critical cannot RELEASE', (await call('hot', `/ncrs/${ncrs[0].id}/decide`, { decision: 'RELEASE', decision_reason: 'x', password: PW })).s === 400);
const dec = await call('hot', `/ncrs/${ncrs[0].id}/decide`, { decision: 'SORT_100', decision_reason: 'คัด 100% ตรวจสติกเกอร์', password: PW });
t('decide SORT_100', dec.j.status === 'DECIDED', dec);
t('ncr pallet can be sorted after decision', (await call('qc', '/sortings', { pallet_id: pals[0].id, qty_pulled: 1000, qty_passed: 900, qty_rejected: 100, reject_reason: 'ฉลากผิด', reject_disposition: 'CLAIM', post_sort_sample: 10, post_sort_defects: 0 })).s === 200);
// dispatch: truck fail, remaining, FEFO
t('truck fail refused', (await call('wh', '/dispatches', { pallet_id: pals[1].id, qty: 10, customer_id: cus[0].id, truck_no: '1กข', truck_check_ok: '0' })).s === 400);
const d1 = await call('wh', '/dispatches', { pallet_id: pals[1].id, qty: 300, customer_id: cus[0].id, branch: 'สาขา 0001', truck_no: '1กข-1234', truck_check_ok: '1' });
t('dispatch ok', d1.s === 200, d1);
t('over-qty refused', (await call('wh', '/dispatches', { pallet_id: pals[1].id, qty: 99999, customer_id: cus[0].id, truck_no: 'x', truck_check_ok: '1' })).s === 400);
// short shelf-life lot -> OPRP-2 fail at receiving
const shortExp = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
const sp = (await call('qc', '/pallets', { container_id: cont.j.id, sku_id: skus[1].id, lot_no: 'L-SHORT', exp_date: shortExp, qty: 500 })).j;
const i3 = await call('qc', `/pallets/${sp[0].id}/inspect`, { oprp1_label_ok: '1', oprp1_allergen_ok: '1', critical: 0, corrective: 'Hold' });
t('OPRP-2 short shelf life -> NCR', i3.j.ncr && /OPRP-2/.test(i3.j.ncr.description), i3);
// UAT4 trace
const lots = (await call('hot', '/lots?q=L001')).j;
const tr = await call('hot', `/trace/${lots[0].id}`);
t('UAT4 trace mass balance 100%', tr.j.balance.pct === 100 && tr.j.balance.dispatched === 300, tr.j.balance);
const tt = await call('hot', '/trace-tests', { lot_id: lots[0].id, test_type: 'MOCK_RECALL', started_at: new Date(Date.now() - 20 * 60000).toISOString().replace('T', ' ').slice(0, 19) });
t('mock recall PASS', tt.j.result === 'PASS', tt);
// UAT5 env
t('UAT5 env out of spec requires corrective', (await call('wh', '/env', { area: 'Q20', round: 'AM', temp: 32, rh: 70 })).s === 400);
const e1 = await call('wh', '/env', { area: 'Q20', round: 'AM', temp: 32, rh: 70, corrective: 'เปิดพัดลม ประเมินช็อกโกแลต' });
t('env saved out of spec', e1.j.in_spec === 0, e1);
t('UAT7 self-verify refused', (await call('hot', `/env/${e1.j.id}/verify`, {})).s === 200 && (await call('wh', `/env/${e1.j.id}/verify`, {})).s === 403);
// UAT6 audit trail on update
await call('hot', `/master/skus/${skus[0].id}`, { shelf_life_days: 360, reason: 'อัปเดต Spec' }, 'PUT');
const log = (await call('hot', '/audit-log?entity=skus&id=' + skus[0].id)).j;
t('UAT6 audit trail old/new', log.some((l) => l.reason === 'อัปเดต Spec' && /365/.test(l.old_json)), log);
// UAT8 DAR workflow (SOP-VPR-QA-01: requester -> dept head -> DCC -> HoT -> publish); full cases in tests/uat-docs.mjs
t('QC cannot raise DAR for a WH document', (await call('qc', '/dars', { req_type: 'REVISE', doc_code: 'SOP-VPR-WH-01', reason: 'x', change_desc: 'y' })).s === 403);
const dar = await call('dcc', '/dars', { req_type: 'REVISE', doc_code: 'SOP-VPR-WH-01', reason: 'ปรับแผนสุ่ม', change_desc: 'ข้อ 3 เดิม → ใหม่' });
t('DAR created', dar.s === 200, dar);
t('requester cannot review own', [400,403].includes((await call('dcc', `/dars/${dar.j.id}/review`, { password: PW })).s));
t('QC head cannot review WH document', (await call('qch', `/dars/${dar.j.id}/review`, { password: PW })).s === 403);
t('review by WH head', (await call('wh', `/dars/${dar.j.id}/review`, { password: PW })).s === 200);
t('DCC check needs consistency', (await call('hot', `/dars/${dar.j.id}/check`, { password: PW })).s === 400);
t('check', (await call('hot', `/dars/${dar.j.id}/check`, { password: PW, consistency_ok: true })).s === 200);
t('approve requires impact', (await call('hot', `/dars/${dar.j.id}/approve`, { password: PW })).s === 400);
t('approve', (await call('hot', `/dars/${dar.j.id}/approve`, { password: PW, impact_food_safety: 'ไม่กระทบ' })).s === 200);
t('publish', (await call('dcc', `/dars/${dar.j.id}/publish`, { password: PW })).s === 200);
const docs = (await call('hot', '/documents')).j.filter((d) => d.code === 'SOP-VPR-WH-01');
t('UAT8 doc effective rev 00 from draft', docs.length === 1 && docs[0].status === 'EFFECTIVE', docs);
const dar2 = (await call('dcc', '/dars', { req_type: 'REVISE', doc_code: 'SOP-VPR-WH-01', reason: 'rev01', change_desc: 'x' })).j;
await call('wh', `/dars/${dar2.id}/review`, { password: PW }); await call('hot', `/dars/${dar2.id}/check`, { password: PW, consistency_ok: true });
await call('hot', `/dars/${dar2.id}/approve`, { password: PW, impact_food_safety: 'x' }); await call('dcc', `/dars/${dar2.id}/publish`, { password: PW });
const docs2 = (await call('hot', '/documents')).j.filter((d) => d.code === 'SOP-VPR-WH-01');
t('rev01 effective, rev00 obsolete', docs2.some((d) => d.rev === '01' && d.status === 'EFFECTIVE') && docs2.some((d) => d.rev === '00' && d.status === 'OBSOLETE'), docs2);
// UAT9 complaint safety
const cmp = await call('sales', '/complaints', { customer_id: cus[0].id, sku_id: skus[0].id, lot_no: 'L001', category: 'SAFETY', description: 'พบเศษพลาสติก' });
t('UAT9 safety complaint ack due today', cmp.j.ack_due === new Date().toISOString().slice(0, 10), cmp);
t('complaint wrong lot refused', (await call('sales', '/complaints', { customer_id: cus[0].id, sku_id: skus[0].id, lot_no: 'NOPE', description: 'x' })).s === 400);
// UAT10 gap audit
const au = await call('aud', '/audits', { title: 'Gap', auditor: 'AUD' });
const ad = (await call('aud', `/audits/${au.j.id}`)).j;
t('51 items', ad.items.length === 51, ad.items.length);
for (const [i, it] of ad.items.entries()) {
  const sc = i < 40 ? 'C' : i < 48 ? 'P' : 'N';
  await call('aud', `/audit-items/${it.id}`, { score: sc, finding: sc === 'C' ? null : 'พบช่องว่าง' }, 'PUT');
}
const rep = await call('aud', `/audits/${au.j.id}/report`, { password: PW, summary: 'test' });
t('UAT10 score 86.3% and 11 CARs', rep.j.score?.pct === 86.3 && rep.j.cars === 11, rep);
// CAPA close needs root cause
const capas = (await call('hot', '/capas')).j;
t('capa close without root cause refused', (await call('hot', `/capas/${capas[0].id}/close`, { password: PW, effectiveness: 'ok' })).s === 400);
await call('aud', `/capas/${capas[0].id}`, { root_cause: 'ไม่มีขั้นตอน', action_plan: 'ปรับ SOP', status: 'VERIFYING' }, 'PUT');
t('capa close', (await call('hot', `/capas/${capas[0].id}/close`, { password: PW, effectiveness: 'ไม่เกิดซ้ำ 2 เดือน' })).j.status === 'CLOSED');
// UAT11 ext read-only
t('UAT11 EXT read-only', (await call('ext', '/ncrs', { pallet_id: pals[2].id, description: 'x' })).s === 403);
t('hold-all lot', (await call('hot', `/lots/${lots[0].id}/hold-all`, { password: PW, reason: 'Mock' })).j.held >= 1);
const dash = await call('hot', '/dashboard');
t('dashboard', dash.s === 200 && dash.j.kpis.length === 11, dash);
console.log(`\n${pass} passed, ${failn} failed`);
