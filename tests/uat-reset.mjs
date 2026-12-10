// UAT: clear test data (users & settings page). DESTRUCTIVE: run last, after the other suites have filled the database.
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
await call('hot', '/setup', { username: 'hot', name: 'HoT', password: PW });
await call('hot', '/login', { username: 'hot', password: PW });
await call('hot', '/users', { username: 'qcr', name: 'QCR', role: 'QC', dept: 'QC', password: PW });
await call('qcr', '/login', { username: 'qcr', password: PW });
const usersBefore = (await call('hot', '/users')).j.length;
let r = await call('hot', '/admin/test-data');
const before = Object.values(r.j.counts).reduce((a, n) => a + (n || 0), 0);
t('summary lists records to delete', r.s === 200 && before > 0 && r.j.phrase, r.j);
t('QC cannot clear data', (await call('qcr', '/admin/reset-test-data', { confirm: r.j.phrase, password: PW })).s === 403);
t('wrong phrase refused', (await call('hot', '/admin/reset-test-data', { confirm: 'x', password: PW })).s === 400);
t('wrong password refused', (await call('hot', '/admin/reset-test-data', { confirm: r.j.phrase, password: 'nope' })).s === 401);
r = await call('hot', '/admin/reset-test-data', { confirm: r.j.phrase, password: PW, demo_master: true });
t('HoT clears test data', r.s === 200 && r.j.ok, r.j);
r = await call('hot', '/admin/test-data');
t('all record tables empty', Object.values(r.j.counts).every((n) => !n), r.j.counts);
t('DEMO master rows removed', r.j.demo.skus === 0 && r.j.demo.customers === 0 && r.j.demo.suppliers === 0, r.j.demo);
t('audit trail kept, with a RESET row', (await call('hot', '/audit-log')).j.some((x) => x.action === 'RESET'));
t('users kept', (await call('hot', '/users')).j.length === usersBefore);
t('document master list kept', (await call('hot', '/documents')).j.length > 50);
t('sorting rooms kept, all free', (await call('hot', '/fg/rooms')).j.rooms.filter((x) => /^V[1-8]$/.test(x.code)).every((x) => !x.round));
t('numbering restarts at 0001', /-0001$/.test((await call('hot', '/ncrs', { source: 'OTHER', description: 'ทดสอบหลังล้าง', severity: 'MINOR' })).j.no || ''), 'ncr');
r = await call('hot', '/fg/jobs', { product_name: 'หลังล้าง', lot_no: 'AFTER1' });
t('app works after reset (new sorting job)', r.s === 200, r.j);
console.log(`\n${pass} passed, ${failn} failed`);
process.exit(failn ? 1 : 0);
