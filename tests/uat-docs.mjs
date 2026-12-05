// UAT: document control & DAR for every department (SOP-VPR-QA-01). Run against `npx wrangler dev` on a fresh state.
const B = process.env.B || 'http://localhost:8787/api';
const jar = {};
async function call(who, path, body, method) {
  const r = await fetch(B + path, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', cookie: jar[who] ? `sid=${jar[who]}` : '' }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) { const m = sc.match(/sid=([^;]*)/); if (m) jar[who] = m[1]; }
  const j = await r.json().catch(() => ({})); return { s: r.status, j };
}
let pass = 0, failn = 0;
const t = (name, cond, info) => { if (cond) { pass++; console.log('PASS', name); } else { failn++; console.log('FAIL', name, String(JSON.stringify(info)).slice(0, 400)); } };
const PW = 'Passw0rd!x';
const setup = await call('hot', '/setup', { username: 'hot', name: 'HoT', password: PW });
if (setup.s === 200) await call('hot', '/login', { username: 'hot', password: PW });
else await call('hot', '/login', { username: 'hot', password: PW });
const users = [['dcc', 'DCC', 'QA'], ['top', 'TOP', 'ADM'], ['accm', 'MGR', 'ACC'], ['accs', 'STAFF', 'ACC'], ['hrh', 'HR', 'HR'], ['whm', 'WH', 'WH'], ['whs', 'STAFF', 'WH'], ['qch2', 'QCH', 'QC']];
for (const [u, role, dept] of users) { await call('hot', '/users', { username: u, name: u.toUpperCase(), role, dept, password: PW }); await call(u, '/login', { username: u, password: PW }); }
const sign = { password: PW };

// 1. department scope for requests
t('ACC staff cannot raise DAR for a QA document', (await call('accs', '/dars', { req_type: 'REVISE', doc_code: 'SOP-VPR-QA-01', reason: 'x', change_desc: 'y' })).s === 403);
t('NEW needs a title', (await call('accs', '/dars', { req_type: 'NEW', doc_code: 'SOP-VPR-ACC-01', reason: 'x', change_desc: 'y' })).s === 400);
t('bad code format refused', (await call('accs', '/dars', { req_type: 'NEW', doc_code: 'SOP-ACC-1', doc_title: 'x', reason: 'x', change_desc: 'y' })).s === 400);
let r = await call('accs', '/dars', { req_type: 'NEW', doc_code: 'SOP-VPR-ACC-01', doc_title: 'การรับชำระและออกใบกำกับภาษี', reason: 'เอกสารใหม่ของแผนกบัญชี', change_desc: 'จัดทำครั้งแรก', distribute_depts: 'ACC,HR' });
t('ACC staff raises NEW for own department', r.s === 200 && r.j.dept === 'ACC' && r.j.new_rev === '00' && r.j.due_date, r);
const d1 = r.j;
t('duplicate open DAR refused', (await call('accm', '/dars', { req_type: 'NEW', doc_code: 'SOP-VPR-ACC-01', doc_title: 'x', reason: 'x', change_desc: 'y' })).s === 400);
t('WH staff cannot see ACC DAR', !(await call('whs', '/dars')).j.some((x) => x.id === d1.id) && (await call('whs', `/dars/${d1.id}`)).s === 403);
t('ACC manager sees it with action review', (await call('accm', '/dars')).j.find((x) => x.id === d1.id)?.my_action === 'review');
t('HR head cannot review ACC DAR', (await call('hrh', `/dars/${d1.id}/review`, sign)).s === 403);
t('wrong password refused', (await call('accm', `/dars/${d1.id}/review`, { password: 'nope' })).s === 401);
t('review', (await call('accm', `/dars/${d1.id}/review`, { ...sign, comment: 'เห็นด้วย' })).j.status === 'REVIEWED');
// 2. DCC returns, requester fixes and resubmits
t('return needs a reason', (await call('dcc', `/dars/${d1.id}/check`, { ...sign, return: true })).s === 400);
r = await call('dcc', `/dars/${d1.id}/check`, { ...sign, return: true, comment: 'ระบุ FO ที่ใช้คู่กัน' });
t('DCC returns to requester', r.j.status === 'RETURNED' && r.j.return_step === 'CHECK', r);
t('requester sees resubmit action', (await call('accs', `/dars/${d1.id}`)).j.my_action === 'resubmit');
r = await call('accs', `/dars/${d1.id}`, { reason: 'เอกสารใหม่ของแผนกบัญชี', change_desc: 'จัดทำครั้งแรก', related_docs: 'FO-VPR-ACC-01', distribute_depts: 'ACC,HR' }, 'PUT');
t('resubmitted', r.j.status === 'SUBMITTED' && r.j.resubmits === 1, r);
await call('accm', `/dars/${d1.id}/review`, sign);
t('check', (await call('dcc', `/dars/${d1.id}/check`, { ...sign, consistency_ok: true })).j.status === 'CHECKED');
t('requester cannot approve', (await call('accs', `/dars/${d1.id}/approve`, { ...sign, impact_food_safety: 'x' })).s === 403);
t('back-dated effective date refused', (await call('hot', `/dars/${d1.id}/approve`, { ...sign, impact_food_safety: 'ไม่เกี่ยวกับความปลอดภัยอาหาร', effective_date: '2020-01-01' })).s === 400);
t('approve', (await call('hot', `/dars/${d1.id}/approve`, { ...sign, impact_food_safety: 'ไม่เกี่ยวกับความปลอดภัยอาหาร' })).j.status === 'APPROVED');
const att = await call('accs', '/attachments', { entity: 'dar', entity_id: d1.id, name: 'draft.pdf', mime: 'application/pdf', data: Buffer.from('%PDF-1.4 test').toString('base64') });
t('requester attaches draft to DAR', att.s === 200, att);
t('ACC manager cannot publish', (await call('accm', `/dars/${d1.id}/publish`, sign)).s === 403);
r = await call('dcc', `/dars/${d1.id}/publish`, sign);
t('DCC publishes', r.j.status === 'EFFECTIVE' && r.j.document_id, r);
let docs = (await call('accs', '/documents')).j;
const acc1 = docs.find((d) => d.code === 'SOP-VPR-ACC-01');
t('new document effective Rev 00 visible to ACC', acc1 && acc1.status === 'EFFECTIVE' && acc1.rev === '00' && acc1.mine && acc1.files === 1, acc1);
t('distributed HR sees it, WH does not', (await call('hrh', '/documents')).j.some((d) => d.code === 'SOP-VPR-ACC-01') && !(await call('whs', '/documents')).j.some((d) => d.code === 'SOP-VPR-ACC-01'));
t('ack target = ACC + HR users (3)', acc1.ack_target === 3, acc1);
t('WH user cannot acknowledge ACC doc', (await call('whs', `/documents/${acc1.id}/ack`, {})).s === 403);
t('ACC staff acknowledges', (await call('accs', `/documents/${acc1.id}/ack`, {})).s === 200);
const dist = (await call('dcc', '/doc-distribution')).j.filter((x) => x.doc_code === 'SOP-VPR-ACC-01');
t('electronic copies issued to ACC and HR', dist.length === 2 && dist.every((x) => x.status === 'ISSUED'), dist);
t('WH staff sees only ACC-free distribution', (await call('whs', '/doc-distribution')).j.every((x) => x.dept === 'WH'));
t('register endpoint gives every code for print headers', (await call('whs', '/documents/register')).j.some((d) => d.code === 'SOP-VPR-ACC-01'));
const pap = await call('dcc', '/doc-distribution', { document_id: acc1.id, dept: 'ACC', copy_type: 'PAPER', copy_no: '01', location: 'ห้องบัญชี' });
t('paper copy issued', pap.s === 200, pap);
// 3. revise with retraining; course linked to the SOP
const course = (await call('hot', '/courses', { code: 'TR-ACC', name: 'ขั้นตอนรับชำระ', sop: 'SOP-VPR-ACC-01', roles: 'MGR,STAFF' })).j;
const accsId = (await call('hot', '/users')).j.find((u) => u.username === 'accs').id;
await call('hot', '/training-records', { course_id: course.id, user_id: accsId, trained_on: '2026-01-10', result: 'PASS' });
const d2 = (await call('accm', '/dars', { req_type: 'REVISE', doc_code: 'SOP-VPR-ACC-01', reason: 'เปลี่ยนวงเงินอนุมัติ', change_desc: 'ข้อ 7.2 วงเงิน 10,000 → 20,000', training_required: true })).j;
t('revise DAR rev 00 -> 01, distribution copied', d2.cur_rev === '00' && d2.new_rev === '01' && d2.distribute_depts === 'ACC,HR', d2);
t('manager cannot review own DAR', (await call('accm', `/dars/${d2.id}/review`, sign)).s === 400);
t('HoT reviews when the department head is the requester', (await call('hot', `/dars/${d2.id}/review`, sign)).j.status === 'REVIEWED');
await call('dcc', `/dars/${d2.id}/check`, { ...sign, consistency_ok: true });
t('reviewer cannot approve (separation)', (await call('hot', `/dars/${d2.id}/approve`, { ...sign, impact_food_safety: 'x' })).s === 400);
const det = (await call('top', `/dars/${d2.id}`)).j;
t('linked course suggested at approval', det.courses.some((k) => k.code === 'TR-ACC'), det.courses);
t('MD approves', (await call('top', `/dars/${d2.id}/approve`, { ...sign, impact_food_safety: 'ไม่กระทบ', training_required: true })).j.status === 'APPROVED');
await call('dcc', `/dars/${d2.id}/publish`, sign);
const h = (await call('accs', '/documents/history/SOP-VPR-ACC-01')).j;
t('history: Rev 01 effective, Rev 00 obsolete with DAR refs', h.revs[0].rev === '01' && h.revs[0].status === 'EFFECTIVE' && h.revs[1].status === 'OBSOLETE' && h.revs[0].dar_no === d2.no && h.dars.length === 2, h.revs);
const dist2 = (await call('dcc', '/doc-distribution')).j.filter((x) => x.doc_code === 'SOP-VPR-ACC-01');
t('old copies recalled (incl. paper), new rev issued', dist2.filter((x) => x.rev === '00').every((x) => x.status === 'RECALLED') && dist2.filter((x) => x.rev === '01' && x.status === 'ISSUED').length === 2, dist2);
docs = (await call('accs', '/documents')).j;
t('user sees only current revision, must re-acknowledge', docs.filter((d) => d.code === 'SOP-VPR-ACC-01').length === 1 && !docs.find((d) => d.code === 'SOP-VPR-ACC-01').acked);
let m = (await call('hot', '/training-matrix')).j;
const ci = m.courses.findIndex((k) => k.code === 'TR-ACC');
const row = m.rows.find((x) => x.id === accsId);
t('Training Matrix flags retraining (FO-VPR-QA-10)', row.cells[ci].s === 'RETRAIN', row.cells[ci]);
let rt = (await call('hot', '/doc-retrain')).j.find((x) => x.doc_code === 'SOP-VPR-ACC-01');
t('retrain progress 0/2 (ACC + HR only, not WH staff)', rt && rt.required === 2 && rt.done === 0, rt);
await call('hot', '/training-records', { course_id: course.id, user_id: accsId, result: 'PASS' });
m = (await call('hot', '/training-matrix')).j;
t('training after approval clears the flag', m.rows.find((x) => x.id === accsId).cells[ci].s === 'OK');
// 4. in-app form revision follows the DAR
const d3 = (await call('dcc', '/dars', { req_type: 'REVISE', doc_code: 'FO-VPR-WH-03', reason: 'เพิ่มช่อง', change_desc: 'เพิ่มช่องอุณหภูมิ' })).j;
await call('whm', `/dars/${d3.id}/review`, sign); await call('hot', `/dars/${d3.id}/check`, { ...sign, consistency_ok: true });
await call('hot', `/dars/${d3.id}/approve`, { ...sign, impact_food_safety: 'ไม่กระทบ' }); await call('dcc', `/dars/${d3.id}/publish`, sign);
const ft = (await call('hot', '/form-templates/FO-VPR-WH-03')).j;
t('in-app form header revision updated to 01', (ft.template || ft).rev === '01', ft.template ? ft.template.rev : ft.rev);
// 5. cancel a document
const d4 = (await call('accs', '/dars', { req_type: 'CANCEL', doc_code: 'SOP-VPR-ACC-01', reason: 'รวมกับ SOP อื่น', change_desc: 'ยกเลิกทั้งฉบับ' })).j;
t('requester withdraws', (await call('accs', `/dars/${d4.id}/cancel`, { reason: 'ยังไม่พร้อม' })).j.status === 'CANCELLED');
const d5 = (await call('accs', '/dars', { req_type: 'CANCEL', doc_code: 'SOP-VPR-ACC-01', reason: 'รวมกับ SOP อื่น', change_desc: 'ยกเลิกทั้งฉบับ' })).j;
await call('accm', `/dars/${d5.id}/review`, sign); await call('dcc', `/dars/${d5.id}/check`, { ...sign, consistency_ok: true });
await call('hot', `/dars/${d5.id}/approve`, { ...sign, impact_food_safety: 'ไม่กระทบ' }); await call('dcc', `/dars/${d5.id}/publish`, sign);
t('cancelled document obsolete, hidden from users', !(await call('accs', '/documents')).j.some((d) => d.code === 'SOP-VPR-ACC-01'));
t('reject is final', await (async () => {
  const x = (await call('whs', '/dars', { req_type: 'REVISE', doc_code: 'FO-VPR-WH-01', reason: 'x', change_desc: 'y' })).j;
  const rj = await call('whm', `/dars/${x.id}/review`, { ...sign, reject: true, comment: 'ไม่จำเป็น' });
  return rj.j.status === 'REJECTED' && (await call('whm', `/dars/${x.id}/review`, sign)).s === 400;
})());
// 6. external documents
const ex = await call('dcc', '/doc-external', { category: 'LAW', title: 'ประกาศ สธ. ฉบับที่ 367', source: 'อย.', ref_no: '367', related_docs: 'SOP-VPR-QA-06' });
t('external doc registered with monthly check', ex.s === 200 && ex.j.next_check, ex);
t('staff cannot register external docs', (await call('whs', '/doc-external', { category: 'LAW', title: 'x' })).s === 403);
t('monthly check recorded', (await call('dcc', `/doc-external/${ex.j.id}`, { check: true, check_result: 'ไม่มีการเปลี่ยนแปลง' }, 'PUT')).j.check_result === 'ไม่มีการเปลี่ยนแปลง');
const dash = (await call('hot', '/dashboard')).j;
t('dashboard DAR KPI', dash.kpis.some((k) => /DAR/.test(k.name)), dash.kpis.map((k) => k.name));
t('audit trail has DAR sign-offs', (await call('hot', '/audit-log')).j.some((l) => l.action === 'SIGN' && /DAR/.test(l.new_json || '')));
console.log(`\n${pass} passed, ${failn} failed`);
process.exit(failn ? 1 : 0);
