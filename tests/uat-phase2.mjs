const B = process.env.B || 'http://localhost:8787/api';
const jar = {};
async function call(who, path, body, method) {
  const r = await fetch(B + path, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', cookie: jar[who] ? `sid=${jar[who]}` : '' }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) { const m = sc.match(/sid=([^;]*)/); if (m) jar[who] = m[1]; }
  const ct = r.headers.get('content-type') || '';
  const j = ct.includes('json') ? await r.json().catch(() => ({})) : { _ct: ct, _len: (await r.arrayBuffer()).byteLength }; return { s: r.status, j };
}
let pass = 0, failn = 0;
const t = (name, cond, info) => { if (cond) { pass++; console.log('PASS', name); } else { failn++; console.log('FAIL', name, String(JSON.stringify(info)).slice(0, 400)); } };
const PW = 'Passw0rd!x';
const st = (await call('x', '/setup-status')).j;
if (st.needsSetup) await call('hot', '/setup', { username: 'hot', name: 'HoT', password: PW });
await call('hot', '/login', { username: 'hot', password: PW });
for (const [u, role] of [['qc2', 'QC'], ['qch2', 'QCH'], ['hr2', 'HR'], ['pu2', 'PU'], ['ext2', 'EXT']]) {
  await call('hot', '/users', { username: u, name: u.toUpperCase(), role, password: PW }); await call(u, '/login', { username: u, password: PW });
}
// templates
const tpl = (await call('qc2', '/form-templates')).j;
t('14 PRP templates seeded', tpl.length === 14, tpl.length);
const hyg = (await call('qc2', '/form-templates/FO-VPR-QA-21')).j;
t('template items', hyg.items.length === 6, hyg);
const allP = hyg.items.map((i) => ({ no: i.no, result: 'P' }));
const r1 = await call('qc2', '/form-records', { form_code: 'FO-VPR-QA-21', area: 'Q20/1 ห้องคัด', shift: 'A', ref: 'กลุ่มคัด A', results: allP });
t('hygiene record PASS', r1.j.overall === 'PASS', r1);
const missing = await call('qc2', '/form-records', { form_code: 'FO-VPR-QA-21', results: allP.slice(1) });
t('missing item refused', missing.s === 400, missing);
const oneF = allP.map((x, i) => (i === 2 ? { ...x, result: 'F', note: 'ใส่แหวน' } : x));
t('fail needs corrective', (await call('qc2', '/form-records', { form_code: 'FO-VPR-QA-21', results: oneF })).s === 400);
const r2 = await call('qc2', '/form-records', { form_code: 'FO-VPR-QA-21', results: oneF, corrective: 'ถอดแหวน อบรมซ้ำ', open_ncr: true });
t('fail record + NCR opened', r2.j.overall === 'FAIL' && r2.j.fail_count === 1 && /^NCR-/.test(r2.j.ncr_no), r2);
// scale tolerance
const sc1 = await call('qc2', '/form-records', { form_code: 'FO-VPR-QA-34', ref: 'SC-01', results: [{ no: 1, value: 500 }, { no: 2, value: 500.8 }, { no: 3, result: 'P' }] });
t('scale within ±1 g PASS', sc1.j.overall === 'PASS', sc1);
const sc2 = await call('qc2', '/form-records', { form_code: 'FO-VPR-QA-34', ref: 'SC-01', results: [{ no: 1, value: 500 }, { no: 2, value: 501.5 }, { no: 3, result: 'P' }], corrective: 'งดใช้ ส่งสอบเทียบ' });
t('scale 1.5 g off FAIL', sc2.j.overall === 'FAIL', sc2);
// inventory sampling: Major <= 1
const tq = (await call('qc2', '/form-templates/FO-VPR-WH-03')).j;
const inv = tq.items.map((i) => (i.type === 'num' ? { no: i.no, value: i.no === 1 ? 10 : i.no === 3 ? 2 : 0 } : { no: i.no, result: 'P' }));
const r3 = await call('qc2', '/form-records', { form_code: 'FO-VPR-WH-03', results: inv, corrective: 'Hold Lot' });
t('QC-03 Major 2 > 1 FAIL', r3.j.overall === 'FAIL', r3);
// verify
t('self verify refused', (await call('qch2', `/form-records/${r1.j.id}/verify`, { password: PW })).s === 200
  && (await call('qch2', `/form-records/${r1.j.id}/verify`, { password: PW })).s === 400);
t('QC cannot verify', (await call('qc2', `/form-records/${r2.j.id}/verify`, { password: PW })).s === 403);
const list = (await call('qc2', '/form-records?form_code=FO-VPR-QA-21')).j;
t('records list', list.length >= 2 && list.some((x) => x.verified_by_name), list.length);
t('due status computed', (await call('qc2', '/form-templates')).j.find((x) => x.code === 'FO-VPR-QA-21').due_state === 'OK');
// attachments
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const a1 = await call('qc2', '/attachments', { entity: 'form_record', entity_id: r2.j.id, name: 'ring.png', mime: 'image/png', data: 'data:image/png;base64,' + png, caption: 'แหวน' });
t('attach photo', a1.s === 200 && a1.j.id, a1);
t('bad entity refused', (await call('qc2', '/attachments', { entity: 'users', entity_id: 1, mime: 'image/png', data: png })).s === 400);
t('bad mime refused', (await call('qc2', '/attachments', { entity: 'ncr', entity_id: 1, mime: 'text/html', data: png })).s === 400);
t('EXT cannot attach', (await call('ext2', '/attachments', { entity: 'ncr', entity_id: 1, mime: 'image/png', data: png })).s === 403);
const al = (await call('qc2', `/attachments?entity=form_record&entity_id=${r2.j.id}`)).j;
t('list attachments', al.length === 1 && !al[0].data, al);
const raw = await call('qc2', `/attachments/${a1.j.id}/raw`);
t('raw image served', raw.s === 200 && raw.j._ct === 'image/png' && raw.j._len > 50, raw);
t('void needs reason', (await call('qc2', `/attachments/${a1.j.id}/void`, {})).s === 400);
t('void ok', (await call('qc2', `/attachments/${a1.j.id}/void`, { reason: 'ถ่ายผิดรูป' })).j.status === 'VOID');
// training
const courses = (await call('hr2', '/courses')).j;
t('10 courses seeded', courses.length === 10, courses.length);
const users = (await call('hot', '/users')).j; const qcU = users.find((u) => u.username === 'qc2');
const tr = await call('hr2', '/training-records', { course_id: courses[0].id, user_id: qcU.id, trained_on: '2026-11-01', trainer: 'HoT', method: 'บรรยาย+ทดสอบ', score: 90 });
t('training record expires +12m', tr.j.expires_on === '2027-11-01', tr);
t('QC cannot add training', (await call('qc2', '/training-records', { course_id: courses[0].id, employee_name: 'x' })).s === 403);
const mx = (await call('hr2', '/training-matrix')).j;
const row = mx.rows.find((r) => r.id === qcU.id);
t('matrix OK for TR-01, MISSING for TR-02', row.cells[0].s === 'OK' && row.cells[1].s === 'MISSING', row.cells.slice(0, 3));
const old = await call('hr2', '/training-records', { course_id: courses[1].id, user_id: qcU.id, trained_on: '2025-10-01' });
t('expired shows EXPIRED', (await call('hr2', '/training-matrix')).j.rows.find((r) => r.id === qcU.id).cells[1].s === 'EXPIRED', old);
const hc = await call('hr2', '/health-checks', { employee_name: 'สมชาย', check_date: '2025-12-20', result: 'FIT' });
t('health check next due +365', hc.j.next_due === '2026-12-20', hc);
const al2 = (await call('hr2', '/alerts')).j;
t('alerts: health due within 30d, training expired', al2.health.some((x) => x.employee_name === 'สมชาย') && al2.training.length >= 1, al2);
// supplier evaluation
const crit = [{ name: 'GMP/HACCP', weight: 30, score: 5 }, { name: 'ประวัติคุณภาพ', weight: 30, score: 3 }, { name: 'เอกสาร/Spec', weight: 20, score: 4 }, { name: 'การสื่อสาร', weight: 20, score: 3 }];
const ev = await call('pu2', '/supplier-evals', { supplier_name: 'NEW FOODS CO', country: 'MY', criteria: crit, cert_ok: '1', certificate: 'FSSC 22000', cert_expiry: '2027-12-31' });
t('eval 76% PASS', ev.j.total_pct === 76 && ev.j.result === 'PASS', ev);
const evF = await call('pu2', '/supplier-evals', { supplier_name: 'NOCERT', criteria: crit, cert_ok: '0' });
t('no cert FAIL', evF.j.result === 'FAIL', evF);
t('PU cannot approve', (await call('pu2', `/supplier-evals/${ev.j.id}/approve`, { password: PW, code: 'SUP-NEW' })).s === 403);
t('cannot approve FAIL', (await call('hot', `/supplier-evals/${evF.j.id}/approve`, { password: PW, code: 'X' })).s === 400);
const ap = await call('hot', `/supplier-evals/${ev.j.id}/approve`, { password: PW, code: 'SUP-NEW' });
t('approve creates ASL supplier', ap.s === 200 && (await call('hot', '/master/suppliers')).j.some((s) => s.code === 'SUP-NEW' && s.asl_status === 'APPROVED'), ap);
// scorecard
const sups = (await call('pu2', '/master/suppliers')).j;
const period = new Date().toISOString().slice(0, 7);
const scg = (await call('pu2', `/supplier-scorecards?period=${period}`)).j;
t('scorecard rows per supplier', scg.length === sups.filter((s) => s.status === 'ACTIVE').length, scg.length);
const scp = await call('pu2', '/supplier-scorecards', { supplier_id: sups[0].id, period, docs_ontime_pct: 50, scar_response_pct: 100 });
t('scorecard saved with auto data', scp.s === 200 && typeof scp.j.score === 'number', scp);
const scp2 = await call('pu2', '/supplier-scorecards', { supplier_id: sups[0].id, period, docs_ontime_pct: 100, scar_response_pct: 100, reason: 'แก้ข้อมูลเอกสาร' });
t('scorecard upsert', scp2.j.id === scp.j.id && scp2.j.score > scp.j.score, scp2);
// SCAR
const ncrs = (await call('hot', '/ncrs')).j;
const withLot = ncrs.find((n) => n.lot_id);
const s1 = await call('pu2', '/scars', withLot ? { ncr_id: withLot.id } : { supplier_id: sups[0].id, issue: 'ฉลากไม่ตรง', severity: 'CRITICAL' });
t('SCAR created due +7d', s1.s === 200 && /^SCAR-/.test(s1.j.no), s1);
t('verify before response refused', (await call('pu2', `/scars/${s1.j.id}/verify`, { verify_lot: 'L9', verify_result: 'PASS', password: PW })).s === 400);
t('response', (await call('pu2', `/scars/${s1.j.id}/response`, { supplier_root_cause: 'ใช้ฉลาก Rev เก่า', supplier_action: 'ทำลายฉลากเก่า เพิ่มจุดตรวจ' })).j.status === 'RESPONDED');
t('verify FAIL reopens', (await call('pu2', `/scars/${s1.j.id}/verify`, { verify_lot: 'L9', verify_result: 'FAIL', password: PW })).j.status === 'OPEN');
await call('pu2', `/scars/${s1.j.id}/response`, { supplier_root_cause: 'x', supplier_action: 'y' });
t('verify PASS closes', (await call('pu2', `/scars/${s1.j.id}/verify`, { verify_lot: 'L10', verify_result: 'PASS', password: PW })).j.status === 'CLOSED');
// HACCP
const hx = (await call('qc2', '/haccp')).j;
t('HACCP seeded: 2 OPRP plans, hazards, info', hx.plans.length === 2 && hx.hazards.length === 11 && hx.info.length === 5, { p: hx.plans.length, h: hx.hazards.length, i: hx.info.length });
t('OPRP hazards classified', hx.hazards.filter((x) => x.classification === 'OPRP').length === 2);
t('QC cannot edit HACCP', (await call('qc2', '/hazards', {})).s === 403);
const hz = await call('hot', '/hazards', { step_no: 7, step: 'ตรวจก่อนจ่าย', hazard_type: 'ALLERGEN', hazard: 'จ่ายสินค้าผิด Lot', likelihood: 2, severity: 5, q1: 1, q2: 0, q3: 1, q4: 0, q5: 0, justification: 'ตรวจแบบสังเกต' });
t('decision tree -> OPRP', hz.j.classification === 'OPRP' && hz.j.significant === 1, hz);
const hz2 = await call('hot', '/hazards', { step_no: 7, step: 'x', hazard_type: 'BIO', hazard: 'y', likelihood: 4, severity: 4, q1: 1, q2: 1, q5: 1, justification: 'วัดได้' });
t('decision tree -> CCP when measurable', hz2.j.classification === 'CCP', hz2);
t('significant needs decision tree', (await call('hot', '/hazards', { step_no: 7, step: 'x', hazard_type: 'BIO', hazard: 'z', likelihood: 4, severity: 4 })).s === 400);
const low = await call('hot', '/hazards', { step_no: 7, step: 'x', hazard_type: 'PHYS', hazard: 'w', likelihood: 1, severity: 2 });
t('low risk -> PRP', low.j.classification === 'PRP', low);
t('hazard obsolete needs reason', (await call('hot', `/hazards/${hz2.j.id}`, { status: 'OBSOLETE' }, 'PUT')).s === 400);
t('hazard obsolete', (await call('hot', `/hazards/${hz2.j.id}`, { status: 'OBSOLETE', reason: 'ทดสอบ' }, 'PUT')).j.status === 'OBSOLETE');
t('info edit needs reason', (await call('hot', '/haccp-info/flow_verification', { value: 'x' }, 'PUT')).s === 400);
t('info edit', (await call('hot', '/haccp-info/flow_verification', { value: 'ยืนยัน 05/12/2569 โดย FST', reason: 'ยืนยันหน้างาน' }, 'PUT')).j.ok);
t('FST add', (await call('hot', '/fst', { name: 'HoT', position: 'Head of Technical', team_role: 'หัวหน้าทีม', haccp_trained: 1 })).s === 200);
const cp = hx.plans[0];
t('plan edit with reason', (await call('hot', `/control-plans/${cp.id}`, { mon_frequency: 'ทุกพาเลท', reason: 'ทบทวน' }, 'PUT')).j.mon_frequency === 'ทุกพาเลท');
// TACCP/VACCP
const th = (await call('qc2', '/threats')).j;
t('7 threats seeded', th.length === 7 && th.some((x) => x.atype === 'VACCP'), th.length);
t('HIGH requires mitigation', (await call('hot', '/threats', { atype: 'TACCP', target: 'x', threat: 'y', likelihood: 4, impact: 4 })).s === 400);
const nt = await call('hot', '/threats', { atype: 'VACCP', target: 'นมผง', threat: 'เจือจาง', likelihood: 4, impact: 4, mitigation: 'ตรวจ COA' });
t('HIGH level + review 90 days', nt.j.level === 'HIGH' && nt.j.review_due, nt);
t('EXT read threats', (await call('ext2', '/threats')).s === 200);
const al3 = (await call('hot', '/alerts')).j;
t('alerts high threats', al3.threats.length >= 1 && Array.isArray(al3.forms), al3);
const me = (await call('qc2', '/me')).j;
t('me has prp perm', me.perms.includes('prp') && !me.perms.includes('haccp'), me.perms);
console.log(`\n${pass} passed, ${failn} failed`);
process.exit(failn ? 1 : 0);
