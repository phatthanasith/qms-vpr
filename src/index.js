// QMS-VPR — Food Safety & Quality Management System (Cloudflare Workers + D1)
// Business rules follow QMS-VPR Rev.00: SOP-VPR-QA-01, 17, 18, 20, 21, 22, SOP-VPR-WH-01, SOP-VPR-QC-01.
import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import SEED_DOCUMENTS from './seed/documents.js';
import SEED_DEMO from './seed/demo_master.js';
import SCHEMA from './seed/schema.js';
import PHASE2 from './seed/phase2.js';
import { registerPhase2 } from './phase2.js';
import { registerFg, FG_MIGRATION, FG_V5, FG_V7 } from './fg.js';
import { registerFgSort, FG_V8, FG_V9, FG_V10 } from './fgsort.js';
import { migrateV4, applyMasterList } from './docmap.js';
import { migrateV5 } from './rev00.js';
import { registerDocControl, DC_V6, FILL_DIST } from './doccontrol.js';

const app = new Hono();

// ---------- roles ----------
export const ROLES = {
  TOP: 'ผู้บริหารสูงสุด', HOT: 'Head of Technical', RA: 'RA Supervisor', NPD: 'NPD',
  QCH: 'หัวหน้า QC', QC: 'พนักงานควบคุมคุณภาพ', WH: 'ผู้จัดการคลังสินค้า', PU: 'จัดซื้อ/นำเข้า', HR: 'HR',
  SALES: 'ฝ่ายขาย', MGR: 'หัวหน้าแผนก (แผนกอื่น)', DCC: 'ผู้ควบคุมเอกสาร (DCC)', AUDITOR: 'ผู้ตรวจติดตามภายใน', STAFF: 'พนักงานทั่วไป',
  EXT: 'ผู้ตรวจภายนอก (อ่านอย่างเดียว)',
};
const ROLE_DEPT = { TOP: 'ADM', HOT: 'QA', DCC: 'QA', AUDITOR: 'QA', QCH: 'QC', QC: 'QC', RA: 'QA', NPD: 'RD', WH: 'WH', PU: 'PUR', HR: 'HR', SALES: 'MK', EXT: 'EXT', STAFF: 'WH' };
// departments per the Document Master List (sheet Department) + external accounts
export const DEPTS = {
  HR: 'ฝ่ายทรัพยากรบุคคล (HR)', ADM: 'ฝ่ายธุรการ (ADM)', ACC: 'ฝ่ายบัญชี (ACC)', PUR: 'ฝ่ายจัดซื้อ (PUR)', MK: 'ฝ่ายการตลาด (MK)',
  WH: 'ฝ่ายคลังสินค้า (WH)', PD: 'ฝ่ายวางแผน (PD)', QC: 'ฝ่ายเทคนิคและคุณภาพ (QC)', QA: 'ฝ่ายเทคนิคและคุณภาพ (QA)', RD: 'ฝ่ายวิจัยและพัฒนาผลิตภัณฑ์ (RD)',
  EXT: 'บุคคลภายนอก',
};
const CAN = {
  admin: ['TOP', 'HOT'],
  master: ['HOT', 'RA', 'NPD', 'PU', 'QCH'],
  dar_request: Object.keys(ROLES).filter((r) => r !== 'EXT'),
  // department-head review is checked per department in src/doccontrol.js (HEAD_ROLES + users.dept)
  dar_check: ['DCC', 'HOT'],
  dar_approve: ['HOT', 'TOP'],
  dar_publish: ['DCC', 'HOT'],
  doc_admin: ['DCC', 'HOT', 'RA'],
  receive: ['QC', 'QCH', 'HOT'],
  release_sorting: ['QCH', 'HOT'],
  hold: ['QC', 'QCH', 'WH', 'HOT'],
  ncr_decide: ['HOT'],
  dispatch: ['WH', 'QCH', 'HOT'],
  env: ['WH', 'QC', 'QCH', 'HOT'],
  env_verify: ['QCH', 'HOT'],
  complaint: ['SALES', 'HOT', 'QCH', 'RA'],
  capa: ['HOT', 'QCH', 'RA', 'NPD', 'WH', 'PU', 'HR', 'AUDITOR', 'TOP'],
  capa_close: ['HOT'],
  audit: ['AUDITOR', 'HOT'],
  recall: ['HOT', 'TOP'],
  trace: ['HOT', 'QCH', 'QC', 'WH', 'RA', 'TOP', 'AUDITOR', 'EXT'],
  attach: Object.keys(ROLES).filter((r) => r !== 'EXT'),
  prp: ['QC', 'QCH', 'WH', 'HOT', 'STAFF', 'HR'],
  prp_verify: ['QCH', 'HOT'],
  training: ['HR', 'HOT', 'QCH'],
  supplier: ['PU', 'HOT', 'QCH'],
  supplier_approve: ['HOT'],
  haccp: ['HOT', 'RA', 'NPD', 'QCH'],
  threat: ['HOT', 'QCH', 'WH', 'PU', 'HR'],
};

// ---------- helpers ----------
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function hashPassword(password, saltHex) {
  const salt = saltHex || hex(crypto.getRandomValues(new Uint8Array(16)));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 100000 }, key, 256);
  return { hash: hex(bits), salt };
}
async function checkPassword(user, password) {
  if (!password) return false;
  const { hash } = await hashPassword(password, user.salt);
  return hash === user.pw_hash;
}
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };
const today = () => new Date().toISOString().slice(0, 10);
const nowIso = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const beYear = () => new Date().getUTCFullYear() + 543;
function addDays(date, n) { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function addWorkingDays(date, n) {
  const d = new Date(date + 'T00:00:00Z'); let added = 0;
  while (added < n) { d.setUTCDate(d.getUTCDate() + 1); const w = d.getUTCDay(); if (w !== 0 && w !== 6) added++; }
  return d.toISOString().slice(0, 10);
}
const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
function remainingPct(expDate, shelfLifeDays, onDate = today()) {
  return Math.round((daysBetween(onDate, expDate) / shelfLifeDays) * 1000) / 10;
}

const all = async (db, sql, ...p) => (await db.prepare(sql).bind(...p).all()).results;
const one = (db, sql, ...p) => db.prepare(sql).bind(...p).first();
const run = (db, sql, ...p) => db.prepare(sql).bind(...p).run();
async function runSql(db, sql) {
  const stmts = sql.split(/;\s*\n/).map((x) => x.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean);
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50).map((x) => db.prepare(x)));
}
async function setting(db, key, fallback) {
  const r = await one(db, 'SELECT value FROM settings WHERE key = ?', key); return r ? r.value : fallback;
}
async function nextNo(db, prefix) {
  const name = `${prefix}-${beYear()}`;
  const r = await one(db, `INSERT INTO counters (name, value) VALUES (?, 1)
    ON CONFLICT(name) DO UPDATE SET value = value + 1 RETURNING value`, name);
  return `${name}-${String(r.value).padStart(4, '0')}`;
}
async function audit(c, entity, id, action, oldObj, newObj, reason) {
  const u = c.get('user');
  await run(c.env.DB, `INSERT INTO audit_log (user_id, user_name, entity, entity_id, action, old_json, new_json, reason, ip)
    VALUES (?,?,?,?,?,?,?,?,?)`, u?.id ?? null, u ? `${u.name} (${u.role})` : null, entity, String(id ?? ''), action,
    oldObj ? JSON.stringify(oldObj) : null, newObj ? JSON.stringify(newObj) : null, reason ?? null,
    c.req.header('cf-connecting-ip') ?? null);
}
async function insert(c, table, obj) {
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined);
  const sql = `INSERT INTO ${table} (${keys.join(',')}, created_by) VALUES (${keys.map(() => '?').join(',')}, ?) RETURNING *`;
  const row = await one(c.env.DB, sql, ...keys.map((k) => obj[k]), c.get('user').id);
  await audit(c, table, row.id, 'CREATE', null, row);
  return row;
}
async function update(c, table, id, obj, reason) {
  const old = await one(c.env.DB, `SELECT * FROM ${table} WHERE id = ?`, id);
  if (!old) fail(404, 'ไม่พบข้อมูล');
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined);
  if (!keys.length) return old;
  const row = await one(c.env.DB, `UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ? RETURNING *`,
    ...keys.map((k) => obj[k]), id);
  const changedOld = {}, changedNew = {};
  for (const k of keys) if (old[k] !== row[k]) { changedOld[k] = old[k]; changedNew[k] = row[k]; }
  await audit(c, table, id, 'UPDATE', changedOld, changedNew, reason);
  return row;
}
function need(c, perm) {
  const u = c.get('user');
  if (!CAN[perm].includes(u.role)) fail(403, `ตำแหน่ง ${ROLES[u.role]} ไม่มีสิทธิ์ทำรายการนี้`);
}
async function esign(c, body, meaning) {
  const u = c.get('user');
  if (!(await checkPassword(u, body.password))) fail(401, 'ลงนามอิเล็กทรอนิกส์ไม่สำเร็จ: รหัสผ่านไม่ถูกต้อง');
  await audit(c, 'esign', u.id, 'SIGN', null, { meaning }, null);
}
const intOr = (v, d = 0) => (v === '' || v === null || v === undefined ? d : parseInt(v, 10));
const bool = (v) => (v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0);
const reqStr = (v, label) => { if (!v || !String(v).trim()) fail(400, `กรุณากรอก ${label}`); return String(v).trim(); };

// ---------- error handling ----------
app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status);
  console.error(err);
  return c.json({ error: 'เกิดข้อผิดพลาดในระบบ: ' + err.message }, 500);
});

// ---------- self-initialising, versioned database (D1 is auto-provisioned by `wrangler deploy`) ----------
// v1 = Phase 1 schema, v2 = Phase 2 (attachments, PRP forms, training, supplier, HACCP, TACCP/VACCP).
const MIGRATIONS = [
  { v: 1, apply: (db) => runSql(db, SCHEMA) },
  { v: 2, apply: async (db) => { for (let i = 0; i < PHASE2.length; i += 50) await db.batch(PHASE2.slice(i, i + 50).map((x) => db.prepare(x))); } },
  // v3 = FG import receiving / sampling / sorting (fg_* tables), user e-mail, self-registration, password reset
  { v: 3, apply: async (db) => {
    for (const sql of FG_MIGRATION) {
      try { await db.prepare(sql).run(); } catch (e) { if (!/duplicate column/i.test(String(e.message))) throw e; }
    }
  } },
  // v4 = document codes per the revised Document Master List (receiving/sorting -> WH, QA forms renumbered)
  { v: 4, apply: migrateV4 },
  // v5 = forms aligned with the Rev.00 controlled SOP/WI set (FG part A, per-pallet post-sort checks, reject destinations, PRP items)
  { v: 5, apply: migrateV5 },
  // v6 = document control & DAR for every department (4-step workflow, distribution/recall, external docs, retraining)
  { v: 6, apply: async (db) => {
    for (const sql of DC_V6) {
      try { await db.prepare(sql).run(); } catch (e) { if (!/duplicate column/i.test(String(e.message))) throw e; }
    }
  } },
  // v7 = FG: one container check for many items/lots (fg_containers), 100% sorting recorded per working day
  { v: 7, apply: async (db) => {
    for (const sql of FG_V7) {
      try { await db.prepare(sql).run(); } catch (e) { if (!/duplicate column/i.test(String(e.message))) throw e; }
    }
  } },
  // v8 = 100% sorting as its own process: sorting jobs typed by the sorting team (product + Lot), rooms V1–V8, rounds per pallet
  { v: 8, apply: async (db) => { for (const sql of FG_V8) await db.prepare(sql).run(); } },
  // v9 = MFD / BBD on sorting jobs (typed when a round starts)
  { v: 9, apply: async (db) => {
    for (const sql of FG_V9) { try { await db.prepare(sql).run(); } catch (e) { if (!/duplicate column/i.test(String(e.message))) throw e; } }
  } },
  // v10 = QC name on post-sort stack checks (QC samples stacks 1/3/5 inside the finish-round form)
  { v: 10, apply: async (db) => {
    for (const sql of FG_V10) { try { await db.prepare(sql).run(); } catch (e) { if (!/duplicate column/i.test(String(e.message))) throw e; } }
  } },
];
const schemaReady = new Set(); // per database: main / train
async function migrate(db) {
  await db.prepare('CREATE TABLE IF NOT EXISTS app_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)').run();
  const done = new Set((await db.prepare('SELECT version FROM app_migrations').all()).results.map((r) => r.version));
  const ctx = { fresh: false }; // fresh = brand-new database, so seeds already carry current codes
  if (!done.has(1)) {
    // databases created before migration tracking already hold the v1 schema
    const t = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'").first();
    if (!t) { await MIGRATIONS[0].apply(db); ctx.fresh = true; }
    await db.prepare("INSERT OR IGNORE INTO app_migrations VALUES (1, datetime('now'))").run();
    done.add(1);
  }
  for (const m of MIGRATIONS) {
    if (done.has(m.v)) continue;
    await m.apply(db, ctx);
    await db.prepare("INSERT OR IGNORE INTO app_migrations VALUES (?, datetime('now'))").bind(m.v).run();
  }
}
app.use('/api/*', async (c, next) => {
  const k = c.env.DEMO === '1' ? 'train' : 'main';
  if (!schemaReady.has(k)) { await migrate(c.env.DB); schemaReady.add(k); }
  return next();
});

// ---------- auth ----------
app.get('/api/setup-status', async (c) => {
  const r = await one(c.env.DB, 'SELECT COUNT(*) n FROM users');
  return c.json({ needsSetup: r.n === 0, demo: c.env.DEMO === '1' });
});
app.post('/api/setup', async (c) => {
  const r = await one(c.env.DB, 'SELECT COUNT(*) n FROM users');
  if (r.n > 0) fail(400, 'ตั้งค่าระบบแล้ว');
  const b = await c.req.json();
  if (!b.password || b.password.length < 8) fail(400, 'รหัสผ่านอย่างน้อย 8 ตัวอักษร');
  const { hash, salt } = await hashPassword(b.password);
  await run(c.env.DB, "INSERT INTO users (username, name, role, pw_hash, salt, dept) VALUES (?,?,?,?,?,'QA')",
    reqStr(b.username, 'ชื่อผู้ใช้').toLowerCase(), reqStr(b.name, 'ชื่อ-สกุล'), 'HOT', hash, salt);
  // first run: load document register (QM, SOP, WI, SD, 71 forms), gap checklist and demo master data
  const docs = await one(c.env.DB, 'SELECT COUNT(*) n FROM documents');
  if (docs.n === 0) { await runSql(c.env.DB, SEED_DOCUMENTS); await applyMasterList(c.env.DB); await run(c.env.DB, FILL_DIST); }
  const skus = await one(c.env.DB, 'SELECT COUNT(*) n FROM skus');
  if (skus.n === 0 && b.demo !== false) await runSql(c.env.DB, SEED_DEMO);
  return c.json({ ok: true });
});
app.post('/api/login', async (c) => {
  const b = await c.req.json();
  const u = await one(c.env.DB, 'SELECT * FROM users WHERE username = ?', String(b.username || '').trim().toLowerCase());
  if (!u || !(await checkPassword(u, b.password))) fail(401, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  if (!u.active) fail(403, 'บัญชีถูกระงับ ติดต่อ Head of Technical');
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const exp = new Date(Date.now() + 12 * 3600 * 1000).toISOString();
  await run(c.env.DB, 'INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)', token, u.id, exp);
  await run(c.env.DB, `INSERT INTO audit_log (user_id, user_name, entity, entity_id, action) VALUES (?,?,?,?,?)`,
    u.id, `${u.name} (${u.role})`, 'users', String(u.id), 'LOGIN');
  setCookie(c, 'sid', token, { httpOnly: true, secure: true, sameSite: 'Strict', path: '/', maxAge: 12 * 3600 });
  return c.json({ ok: true });
});
app.use('/api/*', async (c, next) => {
  const open = ['/api/setup-status', '/api/setup', '/api/login'];
  if (open.includes(c.req.path)) return next();
  const token = getCookie(c, 'sid');
  const u = token && await one(c.env.DB, `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > ? AND u.active = 1`, token, new Date().toISOString());
  if (!u) return c.json({ error: 'กรุณาเข้าสู่ระบบ' }, 401);
  c.set('user', u);
  if (u.role === 'EXT' && c.req.method !== 'GET' && c.req.path !== '/api/logout') return c.json({ error: 'บัญชีอ่านอย่างเดียว' }, 403);
  return next();
});
app.post('/api/logout', async (c) => {
  await run(c.env.DB, 'DELETE FROM sessions WHERE token = ?', getCookie(c, 'sid'));
  deleteCookie(c, 'sid', { path: '/' });
  return c.json({ ok: true });
});
// ---------- clear test data (demo period, Neng 2026-12-10) ----------
// Records made while testing are deleted; users, settings, document master list, HACCP study, form templates, courses,
// gap checklist, sorting rooms and the item / customer / supplier master stay. Only the system owner or Top / Head of Technical,
// with password + typed confirmation. Recorded as one RESET row in the audit trail.
// children before parents (D1 enforces foreign keys)
export const RESET_TABLES = ['attachments', 'audit_items', 'audits', 'capas', 'complaints', 'dars', 'dispatches', 'doc_acks', 'doc_retrain', 'env_logs',
  'fg_guard', 'fg_job_checks', 'fg_job_rows', 'fg_room_rounds', 'fg_sort_jobs', 'fg_sort_checks', 'fg_sort_rows', 'fg_pallets', 'fg_lots', 'fg_containers',
  'form_records', 'health_checks', 'trace_tests', 'ncrs', 'pallet_inspections', 'sortings', 'pallets', 'lots', 'containers', 'scars', 'supplier_evaluations',
  'supplier_scorecards', 'training_records', 'counters'];
const RESET_PHRASE = 'ล้างข้อมูลทดสอบ';
app.get('/api/admin/test-data', async (c) => {
  need(c, 'admin');
  const counts = {};
  for (const t of RESET_TABLES) { try { counts[t] = (await one(c.env.DB, `SELECT COUNT(*) n FROM ${t}`)).n; } catch { counts[t] = null; } }
  const demo = {};
  for (const t of ['skus', 'customers', 'suppliers']) demo[t] = (await one(c.env.DB, `SELECT COUNT(*) n FROM ${t} WHERE code LIKE 'DEMO%'`)).n;
  demo.audit_log = (await one(c.env.DB, 'SELECT COUNT(*) n FROM audit_log')).n;
  return c.json({ counts, demo, phrase: RESET_PHRASE });
});
app.post('/api/admin/reset-test-data', async (c) => {
  const u = c.get('user'); const db = c.env.DB;
  const owner = await one(db, 'SELECT MIN(id) id FROM users');
  if (!(owner?.id === u.id || ['TOP', 'HOT'].includes(u.role))) fail(403, 'เฉพาะเจ้าของระบบ ผู้บริหารสูงสุด หรือ Head of Technical');
  const b = await c.req.json();
  if (String(b.confirm || '').trim() !== RESET_PHRASE) fail(400, `พิมพ์ "${RESET_PHRASE}" เพื่อยืนยัน`);
  if (!(await checkPassword(u, b.password))) fail(401, 'รหัสผ่านไม่ถูกต้อง');
  const deleted = {}; const stmts = [];
  for (const t of RESET_TABLES) {
    try { deleted[t] = (await one(db, `SELECT COUNT(*) n FROM ${t}`)).n; stmts.push(db.prepare(`DELETE FROM ${t}`)); } catch { /* table not created on this database */ }
  }
  if (b.demo_master) {
    stmts.push(db.prepare("UPDATE skus SET supplier_id = NULL WHERE supplier_id IN (SELECT id FROM suppliers WHERE code LIKE 'DEMO%')"),
      db.prepare("DELETE FROM skus WHERE code LIKE 'DEMO%'"), db.prepare("DELETE FROM customers WHERE code LIKE 'DEMO%'"), db.prepare("DELETE FROM suppliers WHERE code LIKE 'DEMO%'"));
  }
  if (b.audit_log) stmts.push(db.prepare('DELETE FROM audit_log'));
  // sqlite_sequence keeps ids growing; reset it for the cleared tables so new records start from 1
  stmts.push(db.prepare(`DELETE FROM sqlite_sequence WHERE name IN (${Object.keys(deleted).map(() => '?').join(',')})`).bind(...Object.keys(deleted)));
  // one statement may fail where a column/table is missing (e.g. fg_rooms.crew on an old database): run each alone after the batch fails
  try { await db.batch(stmts); } catch { for (const s of stmts) { try { await s.run(); } catch { /* skip */ } } }
  await audit(c, 'system', 'reset', 'RESET', null, { deleted, demo_master: !!b.demo_master, audit_log: !!b.audit_log }, b.reason || 'ล้างข้อมูลทดสอบ (ช่วงทดลองใช้แอป)');
  return c.json({ ok: true, deleted });
});
app.get('/api/me', (c) => {
  const u = c.get('user');
  const perms = Object.keys(CAN).filter((k) => CAN[k].includes(u.role));
  return c.json({ demo: c.env.DEMO === '1', id: u.id, username: u.username, name: u.name, role: u.role, roleName: ROLES[u.role], dept: u.dept, deptName: DEPTS[u.dept] || '', perms, roles: ROLES, depts: DEPTS });
});

// ---------- users ----------
app.get('/api/users', async (c) => c.json(await all(c.env.DB, 'SELECT id, username, name, dept, role, active, created_at FROM users ORDER BY id')));
app.post('/api/users', async (c) => {
  need(c, 'admin');
  const b = await c.req.json();
  if (!ROLES[b.role]) fail(400, 'ตำแหน่งไม่ถูกต้อง');
  if (!b.dept) b.dept = ROLE_DEPT[b.role];
  if (!DEPTS[b.dept]) fail(400, 'กรุณาเลือกแผนก');
  if (!b.password || b.password.length < 8) fail(400, 'รหัสผ่านอย่างน้อย 8 ตัวอักษร');
  const { hash, salt } = await hashPassword(b.password);
  const exists = await one(c.env.DB, 'SELECT id FROM users WHERE username = ?', String(b.username).toLowerCase());
  if (exists) fail(400, 'ชื่อผู้ใช้นี้มีแล้ว');
  const row = await one(c.env.DB, 'INSERT INTO users (username, name, dept, role, pw_hash, salt) VALUES (?,?,?,?,?,?) RETURNING id, username, name, dept, role',
    reqStr(b.username, 'ชื่อผู้ใช้').toLowerCase(), reqStr(b.name, 'ชื่อ-สกุล'), b.dept, b.role, hash, salt);
  await audit(c, 'users', row.id, 'CREATE', null, row);
  return c.json(row);
});
app.put('/api/users/:id', async (c) => {
  const b = await c.req.json();
  const id = intOr(c.req.param('id'));
  const self = c.get('user').id === id;
  if (!self) need(c, 'admin');
  const patch = {};
  if (!self && b.role !== undefined) { if (!ROLES[b.role]) fail(400, 'ตำแหน่งไม่ถูกต้อง'); patch.role = b.role; }
  if (!self && b.active !== undefined) patch.active = bool(b.active);
  if (!self && (patch.role !== undefined || patch.active !== undefined)) {
    // the setup account (lowest id) is the system owner, Head of Technical: it cannot be demoted or suspended
    const owner = await one(c.env.DB, 'SELECT MIN(id) id FROM users');
    if (owner && owner.id === id && (patch.active === 0 || (patch.role && patch.role !== 'HOT')))
      fail(400, 'บัญชีเจ้าของระบบ (Head of Technical) ลดสิทธิ์หรือระงับไม่ได้');
  }
  if (b.name) patch.name = b.name;
  if (!self && b.dept !== undefined) { if (!DEPTS[b.dept]) fail(400, 'แผนกไม่ถูกต้อง'); patch.dept = b.dept; }
  if (b.new_password) {
    if (b.new_password.length < 8) fail(400, 'รหัสผ่านอย่างน้อย 8 ตัวอักษร');
    const { hash, salt } = await hashPassword(b.new_password); patch.pw_hash = hash; patch.salt = salt;
  }
  const keys = Object.keys(patch);
  if (keys.length) {
    await run(c.env.DB, `UPDATE users SET ${keys.map((k) => k + ' = ?').join(', ')} WHERE id = ?`, ...keys.map((k) => patch[k]), id);
    const logged = { ...patch }; delete logged.pw_hash; delete logged.salt; if (b.new_password) logged.password = 'changed';
    await audit(c, 'users', id, 'UPDATE', null, logged, b.reason);
  }
  return c.json({ ok: true });
});

// ---------- settings ----------
app.get('/api/settings', async (c) => c.json(await all(c.env.DB, 'SELECT * FROM settings ORDER BY key')));
app.put('/api/settings/:key', async (c) => {
  need(c, 'admin');
  const b = await c.req.json();
  const old = await one(c.env.DB, 'SELECT * FROM settings WHERE key = ?', c.req.param('key'));
  if (!old) fail(404, 'ไม่พบค่าตั้ง');
  await run(c.env.DB, 'UPDATE settings SET value = ? WHERE key = ?', String(b.value), old.key);
  await audit(c, 'settings', old.key, 'UPDATE', { value: old.value }, { value: String(b.value) }, reqStr(b.reason, 'เหตุผลการแก้ไข'));
  return c.json({ ok: true });
});

// ---------- master data ----------
const MASTER = {
  suppliers: ['code', 'name', 'country', 'certificate', 'cert_expiry', 'asl_status', 'risk_level', 'status'],
  customers: ['code', 'name', 'min_remaining_pct', 'complaint_ack_days', 'complaint_report_days', 'status'],
  skus: ['code', 'name', 'name_en', 'supplier_id', 'fda_no', 'fda_expiry', 'shelf_life_days', 'allergens', 'may_contain', 'label_ref', 'max_temp', 'max_rh', 'status'],
};
// item master import: rows pasted from Excel / CSV, matched by code (new code = insert, existing = update the given fields)
const IMPORT_COLS = { skus: ['name', 'name_en', 'shelf_life_days', 'fda_no', 'allergens', 'may_contain'], customers: ['name'] };
app.post('/api/master/:kind/import', async (c) => {
  need(c, 'master');
  const kind = c.req.param('kind'); if (!IMPORT_COLS[kind]) fail(404, 'ไม่พบ');
  const label = kind === 'skus' ? 'ทะเบียนสินค้า' : 'ทะเบียนลูกค้า';
  const b = await c.req.json(); const db = c.env.DB; const u = c.get('user');
  const rows = Array.isArray(b.rows) ? b.rows : [];
  if (!rows.length) fail(400, 'ไม่มีรายการที่จะนำเข้า');
  if (rows.length > 3000) fail(400, 'นำเข้าได้ครั้งละไม่เกิน 3,000 รายการ');
  const seen = new Set(); const clean = [];
  rows.forEach((r, i) => {
    const code = String(r.code || '').trim(); const name = String(r.name || '').trim();
    if (!code || !name) fail(400, `แถวที่ ${i + 1}: ต้องมีรหัสและชื่อ`);
    if (code.length > 40 || !/^[A-Za-z0-9._\-\/]+$/.test(code)) fail(400, `แถวที่ ${i + 1}: รหัส "${code}" ใช้ได้เฉพาะตัวอักษรอังกฤษ ตัวเลข . _ - /`);
    if (seen.has(code.toUpperCase())) fail(400, `แถวที่ ${i + 1}: รหัส ${code} ซ้ำในไฟล์`);
    seen.add(code.toUpperCase());
    const x = { code, name: name.slice(0, 200) };
    if (kind !== 'skus') { clean.push(x); return; }
    if (r.name_en) x.name_en = String(r.name_en).trim().slice(0, 200);
    if (r.shelf_life_days !== undefined && r.shelf_life_days !== '') { const d = Number(r.shelf_life_days); if (!Number.isInteger(d) || d < 1 || d > 3650) fail(400, `แถวที่ ${i + 1}: อายุสินค้า (วัน) ไม่ถูกต้อง`); x.shelf_life_days = d; }
    for (const k of ['fda_no', 'allergens', 'may_contain']) if (r[k]) x[k] = String(r[k]).trim().slice(0, 200);
    clean.push(x);
  });
  const existing = new Map((await all(db, `SELECT * FROM ${kind}`)).map((s) => [s.code.toUpperCase(), s]));
  const stmts = []; let added = 0, updated = 0, same = 0;
  for (const x of clean) {
    const e = existing.get(x.code.toUpperCase());
    if (!e) {
      const k = Object.keys(x); added++;
      stmts.push(db.prepare(`INSERT INTO ${kind} (${k.join(', ')}, created_by) VALUES (${k.map(() => '?').join(', ')}, ?)`).bind(...k.map((q) => x[q]), u.id));
    } else {
      const ch = IMPORT_COLS[kind].filter((q) => x[q] !== undefined && String(x[q]) !== String(e[q] ?? ''));
      if (!ch.length) { same++; continue; }
      updated++;
      stmts.push(db.prepare(`UPDATE ${kind} SET ${ch.map((q) => `${q} = ?`).join(', ')} WHERE id = ?`).bind(...ch.map((q) => x[q]), e.id));
      stmts.push(db.prepare('INSERT INTO audit_log (user_id, user_name, entity, entity_id, action, old_json, new_json, reason) VALUES (?,?,?,?,?,?,?,?)')
        .bind(u.id, `${u.name} (${u.role})`, kind, String(e.id), 'UPDATE', JSON.stringify(Object.fromEntries(ch.map((q) => [q, e[q]]))), JSON.stringify(Object.fromEntries(ch.map((q) => [q, x[q]]))), b.reason || `นำเข้า${label}`));
    }
  }
  stmts.push(db.prepare('INSERT INTO audit_log (user_id, user_name, entity, entity_id, action, new_json, reason) VALUES (?,?,?,?,?,?,?)')
    .bind(u.id, `${u.name} (${u.role})`, kind, 'import', 'IMPORT', JSON.stringify({ rows: clean.length, added, updated, same }), b.reason || `นำเข้า${label}`));
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  return c.json({ rows: clean.length, added, updated, same });
});
// shelf life learned from real dates: BBD − MFD of every sorting job and container lot, per item code.
// QA reviews and confirms the value into skus.shelf_life_days (audited); nothing is written automatically.
app.get('/api/master/shelf-life', async (c) => {
  const db = c.env.DB;
  const rows = await all(db, `SELECT 'sort' src, product_code code, product_name name, lot_no, mfd, bbd,
      CAST(julianday(bbd) - julianday(mfd) AS INTEGER) days FROM fg_sort_jobs WHERE mfd IS NOT NULL AND bbd IS NOT NULL
    UNION ALL SELECT 'container', product_code, product_name, lot_no, mfd, bbf,
      CAST(julianday(bbf) - julianday(mfd) AS INTEGER) FROM fg_lots WHERE mfd IS NOT NULL AND bbf IS NOT NULL`);
  const skus = new Map((await all(db, 'SELECT id, code, name, shelf_life_days FROM skus')).map((s) => [s.code.toUpperCase(), s]));
  const by = new Map(); let uncoded = 0;
  for (const r of rows) {
    if (!r.code || !(r.days > 0)) { if (!r.code && r.days > 0) uncoded++; continue; }
    const k = r.code.trim().toUpperCase();
    if (!by.has(k)) by.set(k, { code: r.code.trim(), name: r.name, lots: new Map() });
    by.get(k).lots.set(`${r.lot_no}|${r.mfd}|${r.bbd}`, { lot_no: r.lot_no, mfd: r.mfd, bbd: r.bbd, days: r.days, src: r.src });
  }
  const items = [...by.values()].map((g) => {
    const lots = [...g.lots.values()]; const days = lots.map((l) => l.days);
    const freq = {}; days.forEach((d) => (freq[d] = (freq[d] || 0) + 1));
    const mode = +Object.entries(freq).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
    const s = skus.get(g.code.toUpperCase());
    return { code: s ? s.code : g.code, name: s ? s.name : g.name, in_master: !!s, shelf_life_days: s ? s.shelf_life_days : null,
      n: lots.length, mode, min: Math.min(...days), max: Math.max(...days), lots: lots.slice(0, 20) };
  }).sort((a, b) => a.code.localeCompare(b.code));
  return c.json({ items, uncoded });
});
app.post('/api/master/shelf-life/confirm', async (c) => {
  need(c, 'master');
  const b = await c.req.json();
  const s = await one(c.env.DB, 'SELECT * FROM skus WHERE UPPER(code) = UPPER(?)', String(b.code || '').trim());
  if (!s) fail(400, 'รหัสนี้ยังไม่อยู่ในทะเบียนสินค้า เพิ่มหรือนำเข้าก่อน');
  const d = Number(b.days); if (!Number.isInteger(d) || d < 1 || d > 3650) fail(400, 'อายุสินค้า (วัน) ไม่ถูกต้อง');
  return c.json(await update(c, 'skus', s.id, { shelf_life_days: d }, String(b.reason || '').trim() || 'ยืนยันอายุสินค้าจาก BBD − MFD ของ Lot จริง'));
});
app.get('/api/master/:kind', async (c) => {
  const kind = c.req.param('kind'); if (!MASTER[kind]) fail(404, 'ไม่พบ');
  const sql = kind === 'skus'
    ? 'SELECT s.*, p.name supplier_name, p.asl_status FROM skus s LEFT JOIN suppliers p ON p.id = s.supplier_id ORDER BY s.code'
    : `SELECT * FROM ${kind} ORDER BY code`;
  return c.json(await all(c.env.DB, sql));
});
app.post('/api/master/:kind', async (c) => {
  need(c, 'master');
  const kind = c.req.param('kind'); if (!MASTER[kind]) fail(404, 'ไม่พบ');
  const b = await c.req.json(); const obj = {};
  for (const k of MASTER[kind]) if (b[k] !== undefined && b[k] !== '') obj[k] = b[k];
  reqStr(obj.code, 'รหัส'); reqStr(obj.name, 'ชื่อ');
  return c.json(await insert(c, kind, obj));
});
app.put('/api/master/:kind/:id', async (c) => {
  need(c, 'master');
  const kind = c.req.param('kind'); if (!MASTER[kind]) fail(404, 'ไม่พบ');
  const b = await c.req.json(); const obj = {};
  for (const k of MASTER[kind]) if (b[k] !== undefined) obj[k] = b[k] === '' ? null : b[k];
  return c.json(await update(c, kind, intOr(c.req.param('id')), obj, reqStr(b.reason, 'เหตุผลการแก้ไข')));
});

// ---------- document control & DAR: src/doccontrol.js (SOP-VPR-QA-01) ----------

// ---------- receiving (SOP-VPR-WH-01 / FO-VPR-WH-01) ----------
async function openNcr(c, { pallet_id, lot_id, source, description, severity }) {
  const days = intOr(await setting(c.env.DB, 'ncr_decision_working_days', '3'), 3);
  const no = await nextNo(c.env.DB, 'NCR');
  const row = await insert(c, 'ncrs', { no, pallet_id, lot_id, source, description, severity, due_date: addWorkingDays(today(), days) });
  if (pallet_id) {
    const p = await one(c.env.DB, 'SELECT * FROM pallets WHERE id = ?', pallet_id);
    if (p && !['DISPATCHED', 'REJECTED'].includes(p.status)) await update(c, 'pallets', pallet_id, { status: 'HOLD' }, `Hold โดย ${no}`);
  }
  return row;
}
app.get('/api/containers', async (c) => c.json(await all(c.env.DB, `SELECT k.*, s.name supplier_name, s.asl_status,
  (SELECT COUNT(*) FROM pallets p WHERE p.container_id = k.id) pallet_count,
  (SELECT COUNT(*) FROM pallets p WHERE p.container_id = k.id AND EXISTS (SELECT 1 FROM pallet_inspections i WHERE i.pallet_id = p.id)) inspected_count
  FROM containers k LEFT JOIN suppliers s ON s.id = k.supplier_id ORDER BY k.id DESC LIMIT 200`)));
app.post('/api/containers', async (c) => {
  need(c, 'receive');
  const b = await c.req.json();
  const sup = await one(c.env.DB, 'SELECT * FROM suppliers WHERE id = ?', intOr(b.supplier_id));
  if (!sup) fail(400, 'กรุณาเลือกผู้ผลิต');
  const checks = { seal_intact: bool(b.seal_intact), condition_ok: bool(b.condition_ok), docs_ok: bool(b.docs_ok) };
  const aslOk = sup.asl_status === 'APPROVED' || sup.asl_status === 'CONDITIONAL';
  const pass = checks.seal_intact && checks.condition_ok && checks.docs_ok && aslOk;
  if (!pass) reqStr(b.corrective, 'การแก้ไข (Corrective action) เมื่อผลไม่ผ่าน');
  const row = await insert(c, 'containers', {
    no: await nextNo(c.env.DB, 'RCV'), container_no: reqStr(b.container_no, 'เลขตู้').toUpperCase(), seal_no: reqStr(b.seal_no, 'เลขซีล'),
    ...checks, supplier_id: sup.id, po_no: b.po_no, site: b.site || 'Q19', result: pass ? 'PASS' : 'FAIL',
    remarks: (aslOk ? '' : 'ผู้ผลิตไม่อยู่ใน ASL · ') + (b.remarks || ''), corrective: b.corrective,
  });
  return c.json(row);
});
app.get('/api/pallets', async (c) => {
  const st = c.req.query('status'); const cid = c.req.query('container_id');
  const where = []; const p = [];
  if (st) { where.push('p.status = ?'); p.push(st); }
  if (cid) { where.push('p.container_id = ?'); p.push(intOr(cid)); }
  return c.json(await all(c.env.DB, `SELECT p.*, l.lot_no, l.exp_date, l.mfg_date, s.code sku_code, s.name sku_name, s.shelf_life_days,
    s.allergens, s.may_contain, s.label_ref, k.container_no,
    (SELECT result FROM pallet_inspections i WHERE i.pallet_id = p.id ORDER BY i.id DESC LIMIT 1) insp_result,
    (SELECT id FROM sortings t WHERE t.pallet_id = p.id AND t.status = 'OPEN' LIMIT 1) open_sorting_id
    FROM pallets p JOIN lots l ON l.id = p.lot_id JOIN skus s ON s.id = l.sku_id LEFT JOIN containers k ON k.id = p.container_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.id DESC LIMIT 500`, ...p));
});
app.post('/api/pallets', async (c) => {
  need(c, 'receive');
  const b = await c.req.json();
  const k = await one(c.env.DB, 'SELECT * FROM containers WHERE id = ?', intOr(b.container_id));
  if (!k) fail(400, 'กรุณาเลือกตู้');
  const sku = await one(c.env.DB, 'SELECT * FROM skus WHERE id = ?', intOr(b.sku_id));
  if (!sku) fail(400, 'กรุณาเลือกสินค้า');
  const lotNo = reqStr(b.lot_no, 'Lot').toUpperCase(); const exp = reqStr(b.exp_date, 'วันหมดอายุ');
  let lot = await one(c.env.DB, 'SELECT * FROM lots WHERE sku_id = ? AND lot_no = ?', sku.id, lotNo);
  if (lot && lot.exp_date !== exp) fail(400, `Lot ${lotNo} มีวันหมดอายุในระบบ ${lot.exp_date} ไม่ตรงกับที่กรอก — ตรวจสอบหรือเปิด NCR`);
  if (!lot) lot = await insert(c, 'lots', { sku_id: sku.id, lot_no: lotNo, mfg_date: b.mfg_date || null, exp_date: exp, container_id: k.id });
  const n = Math.max(1, Math.min(60, intOr(b.count, 1)));
  const qty = intOr(b.qty); if (qty <= 0) fail(400, 'จำนวนต่อพาเลทต้องมากกว่า 0');
  const created = [];
  for (let i = 0; i < n; i++) {
    created.push(await insert(c, 'pallets', {
      pallet_no: (await nextNo(c.env.DB, 'PL')), lot_id: lot.id, container_id: k.id, qty_received: qty, qty_available: qty, location: k.site,
    }));
  }
  return c.json(created);
});
app.post('/api/pallets/:id/inspect', async (c) => {
  need(c, 'receive');
  const b = await c.req.json(); const id = intOr(c.req.param('id'));
  const p = await one(c.env.DB, `SELECT p.*, l.exp_date, l.lot_no, s.shelf_life_days, s.code sku_code FROM pallets p JOIN lots l ON l.id = p.lot_id
    JOIN skus s ON s.id = l.sku_id WHERE p.id = ?`, id);
  if (!p) fail(404, 'ไม่พบพาเลท');
  if (p.status !== 'QUARANTINE') fail(400, `พาเลทสถานะ ${p.status} ตรวจรับไม่ได้`);
  const minPct = parseFloat(await setting(c.env.DB, 'receiving_min_remaining_pct', '50'));
  const rem = remainingPct(p.exp_date, p.shelf_life_days);
  const label = bool(b.oprp1_label_ok), allergen = bool(b.oprp1_allergen_ok), oprp2 = rem >= minPct ? 1 : 0;
  const critical = intOr(b.critical), major = intOr(b.major), minor = intOr(b.minor);
  const pass = label && allergen && oprp2 && critical === 0;
  if (!pass) reqStr(b.corrective, 'การแก้ไข (Correction) เมื่อผลไม่ผ่าน');
  const row = await insert(c, 'pallet_inspections', {
    pallet_id: id, sample_size: intOr(b.sample_size, 10), oprp1_label_ok: label, oprp1_allergen_ok: allergen,
    remaining_pct: rem, oprp2_ok: oprp2, critical, major, minor, defects: b.defects || null,
    result: pass ? 'PASS' : 'FAIL', corrective: b.corrective || null,
  });
  let ncr = null;
  if (!pass) {
    const reasons = [];
    if (!label) reasons.push('OPRP-1 ฉลากภาษาไทยไม่ตรงกับฉลากที่อนุมัติ');
    if (!allergen) reasons.push('OPRP-1 ข้อความสารก่อภูมิแพ้ไม่ตรงกับ Allergen Matrix');
    if (!oprp2) reasons.push(`OPRP-2 อายุคงเหลือ ${rem}% ต่ำกว่าเกณฑ์ ${minPct}%`);
    if (critical) reasons.push(`พบข้อบกพร่อง Critical ${critical} ซอง`);
    ncr = await openNcr(c, {
      pallet_id: id, lot_id: p.lot_id, source: 'RECEIVING',
      description: `${p.pallet_no} / ${p.sku_code} Lot ${p.lot_no}: ${reasons.join(' · ')}${b.defects ? ' · ' + b.defects : ''}`,
      severity: (!allergen || critical) ? 'CRITICAL' : 'MAJOR',
    });
  }
  return c.json({ inspection: row, ncr });
});
app.post('/api/inspections/:id/verify', async (c) => {
  need(c, 'release_sorting');
  const id = intOr(c.req.param('id'));
  const r = await one(c.env.DB, 'SELECT * FROM pallet_inspections WHERE id = ?', id);
  if (!r) fail(404, 'ไม่พบ');
  if (r.created_by === c.get('user').id) fail(400, 'ผู้ทวนสอบต้องไม่ใช่ผู้บันทึก');
  return c.json(await update(c, 'pallet_inspections', id, { verified_by: c.get('user').id, verified_at: nowIso() }, 'ทวนสอบบันทึก'));
});

// ---------- sorting (WI-VPR-WH-02 / FO-VPR-WH-02) ----------
app.get('/api/sortings', async (c) => c.json(await all(c.env.DB, `SELECT t.*, p.pallet_no, p.status pallet_status, l.lot_no, s.code sku_code, s.name sku_name,
  cu.name created_name, ru.name released_name
  FROM sortings t JOIN pallets p ON p.id = t.pallet_id JOIN lots l ON l.id = p.lot_id JOIN skus s ON s.id = l.sku_id
  LEFT JOIN users cu ON cu.id = t.created_by LEFT JOIN users ru ON ru.id = t.released_by ORDER BY t.id DESC LIMIT 300`)));
app.post('/api/sortings', async (c) => {
  need(c, 'receive');
  const b = await c.req.json();
  const p = await one(c.env.DB, 'SELECT * FROM pallets WHERE id = ?', intOr(b.pallet_id));
  if (!p) fail(404, 'ไม่พบพาเลท');
  if (p.status === 'HOLD') fail(400, 'พาเลทอยู่ระหว่าง Hold — ต้องให้ Head of Technical ตัดสินใน NCR ก่อน');
  if (p.status !== 'QUARANTINE') fail(400, `พาเลทสถานะ ${p.status} คัดไม่ได้`);
  const insp = await one(c.env.DB, 'SELECT * FROM pallet_inspections WHERE pallet_id = ? ORDER BY id DESC', p.id);
  const ncrSort = await one(c.env.DB, "SELECT id FROM ncrs WHERE pallet_id = ? AND decision = 'SORT_100'", p.id);
  if (!insp && !ncrSort) fail(400, 'ต้องสุ่มตรวจรับพาเลทนี้ก่อน (สุ่มตรวจทุกพาเลท)');
  const open = await one(c.env.DB, "SELECT id FROM sortings WHERE pallet_id = ? AND status = 'OPEN'", p.id);
  if (open) fail(400, 'พาเลทนี้มีใบคัดที่ยังไม่ปิด');
  const pulled = intOr(b.qty_pulled), passed = intOr(b.qty_passed), rejected = intOr(b.qty_rejected);
  if (pulled !== passed + rejected) fail(400, `ยอดไม่สมดุล: ดึงมา ${pulled} ≠ ผ่าน ${passed} + คัดออก ${rejected} (ผลต่าง ${pulled - passed - rejected}) — ต้องผลต่าง = 0`);
  if (pulled !== p.qty_available) fail(400, `ยอดดึงมา ${pulled} ไม่ตรงกับยอดในพาเลท ${p.qty_available}`);
  if (rejected > 0) { reqStr(b.reject_reason, 'สาเหตุที่คัดออก'); reqStr(b.reject_disposition, 'ปลายทางสินค้าคัดออก'); }
  return c.json(await insert(c, 'sortings', {
    pallet_id: p.id, qty_pulled: pulled, qty_passed: passed, qty_rejected: rejected, reject_reason: b.reject_reason,
    reject_disposition: b.reject_disposition, post_sort_sample: intOr(b.post_sort_sample, null), post_sort_defects: intOr(b.post_sort_defects, null),
  }));
});
app.post('/api/sortings/:id/release', async (c) => {
  need(c, 'release_sorting');
  const b = await c.req.json(); const id = intOr(c.req.param('id'));
  const t = await one(c.env.DB, 'SELECT * FROM sortings WHERE id = ?', id);
  if (!t || t.status !== 'OPEN') fail(400, 'ใบคัดนี้ปิดแล้ว');
  const p = await one(c.env.DB, 'SELECT * FROM pallets WHERE id = ?', t.pallet_id);
  if (p.status === 'HOLD') fail(400, 'พาเลทถูก Hold — ปล่อยไม่ได้');
  if (t.post_sort_sample == null) fail(400, 'ต้องบันทึกผลสุ่มตรวจหลังคัดก่อนปล่อย');
  if (t.post_sort_defects > 0 && !b.override_reason) fail(400, 'สุ่มหลังคัดพบข้อบกพร่อง — ต้องคัดซ้ำหรือระบุเหตุผลการปล่อย');
  await esign(c, b, `ปล่อยพาเลท ${p.pallet_no} เข้าคลัง`);
  await update(c, 'sortings', id, { status: 'CLOSED', released_by: c.get('user').id, released_at: nowIso() }, b.override_reason || 'หัวหน้า QC ปล่อยเข้าคลัง');
  return c.json(await update(c, 'pallets', p.id, {
    status: 'RELEASED', qty_available: t.qty_passed, qty_rejected: p.qty_rejected + t.qty_rejected, location: b.location || 'Q20',
  }, 'Released หลังคัด 100%'));
});

// ---------- Hold / NCR (SOP-VPR-QA-18) ----------
app.get('/api/ncrs', async (c) => c.json(await all(c.env.DB, `SELECT n.*, p.pallet_no, p.status pallet_status, l.lot_no, s.code sku_code, s.name sku_name,
  du.name decided_name, cu.name created_name
  FROM ncrs n LEFT JOIN pallets p ON p.id = n.pallet_id LEFT JOIN lots l ON l.id = n.lot_id LEFT JOIN skus s ON s.id = l.sku_id
  LEFT JOIN users du ON du.id = n.decided_by LEFT JOIN users cu ON cu.id = n.created_by ORDER BY n.id DESC LIMIT 300`)));
app.post('/api/ncrs', async (c) => {
  need(c, 'hold');
  const b = await c.req.json();
  const p = b.pallet_id ? await one(c.env.DB, 'SELECT * FROM pallets WHERE id = ?', intOr(b.pallet_id)) : null;
  if (b.pallet_id && !p) fail(404, 'ไม่พบพาเลท');
  if (p && ['DISPATCHED', 'REJECTED'].includes(p.status)) fail(400, 'พาเลทนี้ออกจากคลังแล้ว — ใช้ข้อร้องเรียน/การเรียกคืน');
  return c.json(await openNcr(c, {
    pallet_id: p?.id ?? null, lot_id: p?.lot_id ?? (intOr(b.lot_id, null)), source: b.source || 'STORAGE',
    description: reqStr(b.description, 'รายละเอียดปัญหา'), severity: ['CRITICAL', 'MAJOR', 'MINOR'].includes(b.severity) ? b.severity : 'MAJOR',
  }));
});
app.post('/api/ncrs/:id/decide', async (c) => {
  need(c, 'ncr_decide');
  const b = await c.req.json(); const id = intOr(c.req.param('id'));
  const n = await one(c.env.DB, 'SELECT * FROM ncrs WHERE id = ?', id);
  if (!n || n.status !== 'OPEN') fail(400, 'NCR นี้ตัดสินแล้ว');
  if (!['DESTROY', 'RETURN_CLAIM', 'SORT_100', 'RELEASE'].includes(b.decision)) fail(400, 'กรุณาเลือกการตัดสิน');
  const reason = reqStr(b.decision_reason, 'เหตุผลและหลักฐานการตัดสิน');
  if (b.decision === 'RELEASE' && n.severity === 'CRITICAL')
    fail(400, 'ห้ามปล่อยสินค้า Critical ด้านความปลอดภัยโดยไม่มีการคัดออกที่พิสูจน์ได้ — เลือก "คัด 100% แบบมีเงื่อนไข" ทำลาย หรือคืน/เคลม');
  await esign(c, b, `ตัดสิน ${n.no}: ${b.decision}`);
  if (n.pallet_id) {
    const p = await one(c.env.DB, 'SELECT * FROM pallets WHERE id = ?', n.pallet_id);
    const sorted = await one(c.env.DB, "SELECT id FROM sortings WHERE pallet_id = ? AND status = 'CLOSED'", p.id);
    let patch;
    if (b.decision === 'DESTROY' || b.decision === 'RETURN_CLAIM') patch = { status: 'REJECTED', qty_rejected: p.qty_rejected + p.qty_available, qty_available: 0 };
    else if (b.decision === 'SORT_100') patch = { status: 'QUARANTINE' };
    else patch = { status: sorted ? 'RELEASED' : 'QUARANTINE' };
    const otherOpen = await one(c.env.DB, "SELECT id FROM ncrs WHERE pallet_id = ? AND status = 'OPEN' AND id != ?", p.id, id);
    if (otherOpen && patch.status !== 'REJECTED') patch = {};
    if (Object.keys(patch).length) await update(c, 'pallets', p.id, patch, `ตัดสินโดย ${n.no}`);
  }
  return c.json(await update(c, 'ncrs', id, { status: 'DECIDED', decision: b.decision, decision_reason: reason, decided_by: c.get('user').id, decided_at: nowIso() }, reason));
});
app.post('/api/ncrs/:id/close', async (c) => {
  need(c, 'ncr_decide');
  const b = await c.req.json(); const id = intOr(c.req.param('id'));
  const n = await one(c.env.DB, 'SELECT * FROM ncrs WHERE id = ?', id);
  if (!n || n.status !== 'DECIDED') fail(400, 'ต้องตัดสินก่อนปิด NCR');
  await esign(c, b, `ปิด ${n.no}`);
  return c.json(await update(c, 'ncrs', id, { status: 'CLOSED', closed_by: c.get('user').id, closed_at: nowIso(), close_evidence: reqStr(b.close_evidence, 'หลักฐานการดำเนินการ') }));
});
app.post('/api/lots/:id/hold-all', async (c) => {
  need(c, 'recall');
  const b = await c.req.json(); const id = intOr(c.req.param('id'));
  const reason = reqStr(b.reason, 'เหตุผล (เช่น เรียกคืน/ข้อร้องเรียน)');
  await esign(c, b, `Hold ทั้ง Lot ${id}`);
  const pallets = await all(c.env.DB, "SELECT * FROM pallets WHERE lot_id = ? AND status IN ('QUARANTINE','SORTED','RELEASED')", id);
  const out = [];
  for (const p of pallets) out.push(await openNcr(c, { pallet_id: p.id, lot_id: id, source: b.source || 'RECALL', description: `Hold ทั้ง Lot: ${reason}`, severity: b.severity || 'CRITICAL' }));
  return c.json({ held: out.length, ncrs: out.map((n) => n.no) });
});

// ---------- dispatch (SOP-VPR-QA-10, SOP-VPR-QC-01) ----------
app.get('/api/dispatches', async (c) => c.json(await all(c.env.DB, `SELECT d.*, p.pallet_no, l.lot_no, l.exp_date, s.code sku_code, s.name sku_name, cu.name customer_name
  FROM dispatches d JOIN pallets p ON p.id = d.pallet_id JOIN lots l ON l.id = d.lot_id JOIN skus s ON s.id = l.sku_id JOIN customers cu ON cu.id = d.customer_id
  ORDER BY d.id DESC LIMIT 300`)));
app.post('/api/dispatches', async (c) => {
  need(c, 'dispatch');
  const b = await c.req.json();
  const p = await one(c.env.DB, `SELECT p.*, l.exp_date, l.sku_id, l.lot_no, s.shelf_life_days FROM pallets p JOIN lots l ON l.id = p.lot_id
    JOIN skus s ON s.id = l.sku_id WHERE p.id = ?`, intOr(b.pallet_id));
  if (!p) fail(404, 'ไม่พบพาเลท');
  if (p.status !== 'RELEASED') fail(400, `ห้ามจ่าย: พาเลท ${p.pallet_no} สถานะ ${p.status} (จ่ายได้เฉพาะสถานะ "ปล่อยแล้ว")`);
  const openNcrRow = await one(c.env.DB, "SELECT no FROM ncrs WHERE pallet_id = ? AND status = 'OPEN'", p.id);
  if (openNcrRow) fail(400, `ห้ามจ่าย: มี NCR เปิดอยู่ ${openNcrRow.no}`);
  const cu = await one(c.env.DB, 'SELECT * FROM customers WHERE id = ?', intOr(b.customer_id));
  if (!cu) fail(400, 'กรุณาเลือกลูกค้า');
  const qty = intOr(b.qty); if (qty <= 0 || qty > p.qty_available) fail(400, `จำนวนต้องอยู่ระหว่าง 1–${p.qty_available}`);
  const rem = remainingPct(p.exp_date, p.shelf_life_days);
  if (rem < cu.min_remaining_pct) fail(400, `ห้ามจ่าย: อายุคงเหลือ ${rem}% ต่ำกว่าข้อกำหนดของ ${cu.name} (${cu.min_remaining_pct}%)`);
  if (!bool(b.truck_check_ok)) fail(400, 'ห้ามจ่าย: รถขนส่งไม่ผ่านการตรวจ (FO-VPR-QA-32)');
  const earlier = await one(c.env.DB, `SELECT p2.pallet_no, l2.exp_date FROM pallets p2 JOIN lots l2 ON l2.id = p2.lot_id
    WHERE l2.sku_id = ? AND p2.status = 'RELEASED' AND p2.qty_available > 0 AND l2.exp_date < ? ORDER BY l2.exp_date LIMIT 1`, p.sku_id, p.exp_date);
  if (earlier && !b.fefo_override_reason) fail(409, `FEFO: มีพาเลท ${earlier.pallet_no} หมดอายุก่อน (${earlier.exp_date}) — จ่ายพาเลทนั้นก่อน หรือระบุเหตุผล`);
  const row = await insert(c, 'dispatches', {
    no: await nextNo(c.env.DB, 'DO'), pallet_id: p.id, lot_id: p.lot_id, qty, customer_id: cu.id, branch: b.branch,
    truck_no: reqStr(b.truck_no, 'ทะเบียนรถ'), truck_seal: b.truck_seal, truck_check_ok: 1, remaining_pct: rem,
  });
  if (earlier) await audit(c, 'dispatches', row.id, 'FEFO_OVERRIDE', null, { earlier: earlier.pallet_no }, b.fefo_override_reason);
  const left = p.qty_available - qty;
  await update(c, 'pallets', p.id, { qty_available: left, qty_dispatched: p.qty_dispatched + qty, status: left === 0 ? 'DISPATCHED' : 'RELEASED' }, row.no);
  return c.json(row);
});

// ---------- traceability (SOP-VPR-QA-17) ----------
async function traceLot(db, lotId) {
  const lot = await one(db, `SELECT l.*, s.code sku_code, s.name sku_name, s.shelf_life_days, s.allergens, s.supplier_id, sp.name supplier_name, sp.country,
    k.no rcv_no, k.container_no, k.seal_no, k.po_no, k.created_at received_at
    FROM lots l JOIN skus s ON s.id = l.sku_id LEFT JOIN suppliers sp ON sp.id = s.supplier_id LEFT JOIN containers k ON k.id = l.container_id WHERE l.id = ?`, lotId);
  if (!lot) return null;
  const pallets = await all(db, 'SELECT * FROM pallets WHERE lot_id = ? ORDER BY pallet_no', lotId);
  const inspections = await all(db, 'SELECT i.*, p.pallet_no FROM pallet_inspections i JOIN pallets p ON p.id = i.pallet_id WHERE p.lot_id = ?', lotId);
  const sortings = await all(db, 'SELECT t.*, p.pallet_no FROM sortings t JOIN pallets p ON p.id = t.pallet_id WHERE p.lot_id = ?', lotId);
  const ncrs = await all(db, 'SELECT * FROM ncrs WHERE lot_id = ?', lotId);
  const dispatches = await all(db, `SELECT d.*, p.pallet_no, cu.name customer_name FROM dispatches d JOIN pallets p ON p.id = d.pallet_id
    JOIN customers cu ON cu.id = d.customer_id WHERE d.lot_id = ? ORDER BY d.created_at`, lotId);
  const complaints = await all(db, 'SELECT no, category, description, status, created_at FROM complaints WHERE lot_id = ?', lotId);
  const sum = (arr, k) => arr.reduce((a, r) => a + (r[k] || 0), 0);
  const received = sum(pallets, 'qty_received'), inStock = sum(pallets, 'qty_available'),
    dispatched = sum(dispatches, 'qty'), rejected = sum(pallets, 'qty_rejected');
  const byCustomer = {};
  for (const d of dispatches) {
    const key = `${d.customer_name}${d.branch ? ' / ' + d.branch : ''}`; byCustomer[key] = (byCustomer[key] || 0) + d.qty;
  }
  return {
    lot, pallets, inspections, sortings, ncrs, dispatches, complaints, byCustomer,
    balance: { received, inStock, dispatched, rejected, accounted: inStock + dispatched + rejected,
      pct: received ? Math.round(((inStock + dispatched + rejected) / received) * 1000) / 10 : 0 },
  };
}
app.get('/api/lots', async (c) => {
  const q = `%${c.req.query('q') || ''}%`;
  return c.json(await all(c.env.DB, `SELECT l.id, l.lot_no, l.exp_date, s.code sku_code, s.name sku_name FROM lots l JOIN skus s ON s.id = l.sku_id
    WHERE l.lot_no LIKE ? OR s.code LIKE ? OR s.name LIKE ? ORDER BY l.id DESC LIMIT 50`, q, q, q));
});
app.get('/api/trace/:lotId', async (c) => {
  need(c, 'trace');
  const t = await traceLot(c.env.DB, intOr(c.req.param('lotId')));
  if (!t) fail(404, 'ไม่พบ Lot');
  return c.json(t);
});
app.get('/api/trace-tests', async (c) => c.json(await all(c.env.DB, `SELECT t.*, l.lot_no, s.code sku_code FROM trace_tests t JOIN lots l ON l.id = t.lot_id
  JOIN skus s ON s.id = l.sku_id ORDER BY t.id DESC`)));
app.post('/api/trace-tests', async (c) => {
  need(c, 'recall');
  const b = await c.req.json();
  const t = await traceLot(c.env.DB, intOr(b.lot_id));
  if (!t) fail(404, 'ไม่พบ Lot');
  const started = reqStr(b.started_at, 'เวลาเริ่ม');
  const finished = nowIso();
  const minutes = Math.round((new Date(finished.replace(' ', 'T') + 'Z') - new Date(started.replace(' ', 'T') + 'Z')) / 600) / 100;
  const ok = minutes <= 120 && t.balance.pct === 100;
  return c.json(await insert(c, 'trace_tests', {
    no: await nextNo(c.env.DB, b.test_type === 'MOCK_RECALL' ? 'MR' : 'TT'), test_type: b.test_type || 'TRACE_TEST', lot_id: t.lot.id,
    started_at: started, finished_at: finished, minutes, qty_received: t.balance.received, qty_in_stock: t.balance.inStock,
    qty_dispatched: t.balance.dispatched, qty_rejected: t.balance.rejected, balance_pct: t.balance.pct,
    result: ok ? 'PASS' : 'FAIL', remarks: b.remarks,
  }));
});

// ---------- environment (FO-VPR-QA-30) ----------
app.get('/api/env', async (c) => c.json(await all(c.env.DB, `SELECT e.*, u.name recorder, v.name verifier FROM env_logs e
  LEFT JOIN users u ON u.id = e.created_by LEFT JOIN users v ON v.id = e.verified_by
  WHERE e.created_at >= datetime('now', ?) ORDER BY e.id DESC`, `-${intOr(c.req.query('days'), 31)} days`)));
app.post('/api/env', async (c) => {
  need(c, 'env');
  const b = await c.req.json();
  const maxT = parseFloat(await setting(c.env.DB, 'max_temp', '30')), maxR = parseFloat(await setting(c.env.DB, 'max_rh', '75'));
  const temp = parseFloat(b.temp), rh = parseFloat(b.rh);
  if (Number.isNaN(temp) || Number.isNaN(rh)) fail(400, 'กรุณากรอกอุณหภูมิและความชื้น');
  const ok = temp <= maxT && rh <= maxR ? 1 : 0;
  if (!ok) reqStr(b.corrective, 'การแก้ไขและการประเมินสินค้าเสี่ยง (ค่าเกินเกณฑ์)');
  return c.json(await insert(c, 'env_logs', { area: reqStr(b.area, 'พื้นที่'), round: b.round || 'AM', temp, rh, max_temp: maxT, max_rh: maxR, in_spec: ok, corrective: b.corrective }));
});
app.post('/api/env/:id/verify', async (c) => {
  need(c, 'env_verify');
  const id = intOr(c.req.param('id'));
  const r = await one(c.env.DB, 'SELECT * FROM env_logs WHERE id = ?', id);
  if (!r) fail(404, 'ไม่พบ');
  if (r.created_by === c.get('user').id) fail(400, 'ผู้ทวนสอบต้องไม่ใช่ผู้บันทึก');
  return c.json(await update(c, 'env_logs', id, { verified_by: c.get('user').id, verified_at: nowIso() }, 'ทวนสอบ'));
});

// ---------- complaints (SOP-VPR-QA-20) ----------
app.get('/api/complaints', async (c) => c.json(await all(c.env.DB, `SELECT x.*, cu.name customer_name, s.code sku_code, s.name sku_name, l.lot_no, k.no capa_no
  FROM complaints x LEFT JOIN customers cu ON cu.id = x.customer_id LEFT JOIN skus s ON s.id = x.sku_id LEFT JOIN lots l ON l.id = x.lot_id
  LEFT JOIN capas k ON k.id = x.capa_id ORDER BY x.id DESC LIMIT 300`)));
app.post('/api/complaints', async (c) => {
  need(c, 'complaint');
  const b = await c.req.json();
  const cu = await one(c.env.DB, 'SELECT * FROM customers WHERE id = ?', intOr(b.customer_id));
  if (!cu) fail(400, 'กรุณาเลือกลูกค้า');
  const sku = await one(c.env.DB, 'SELECT * FROM skus WHERE id = ?', intOr(b.sku_id));
  if (!sku) fail(400, 'ต้องระบุ SKU');
  const lot = await one(c.env.DB, 'SELECT * FROM lots WHERE sku_id = ? AND lot_no = ?', sku.id, reqStr(b.lot_no, 'Lot').toUpperCase());
  if (!lot) fail(400, 'ไม่พบ Lot นี้ของสินค้านี้ในระบบ — ตรวจสอบเลข Lot');
  const cat = b.category === 'SAFETY' ? 'SAFETY' : 'QUALITY';
  return c.json(await insert(c, 'complaints', {
    no: await nextNo(c.env.DB, 'CMP'), customer_id: cu.id, sku_id: sku.id, lot_id: lot.id, category: cat, complaint_type: b.complaint_type,
    description: reqStr(b.description, 'รายละเอียด'), qty: intOr(b.qty, null),
    ack_due: cat === 'SAFETY' ? today() : addDays(today(), cu.complaint_ack_days), report_due: addDays(today(), cu.complaint_report_days),
  }));
});
app.put('/api/complaints/:id', async (c) => {
  need(c, 'complaint');
  const b = await c.req.json(); const id = intOr(c.req.param('id'));
  const patch = {};
  for (const k of ['investigation', 'root_cause', 'response', 'status']) if (b[k] !== undefined) patch[k] = b[k];
  if (b.ack) patch.acked_at = nowIso();
  if (b.status === 'RESPONDED') { reqStr(b.response, 'คำตอบลูกค้า'); patch.reported_at = nowIso(); }
  if (b.status === 'CLOSED') { const x = await one(c.env.DB, 'SELECT * FROM complaints WHERE id = ?', id); if (!x.response && !b.response) fail(400, 'ต้องตอบลูกค้าก่อนปิด'); }
  return c.json(await update(c, 'complaints', id, patch, b.reason));
});

// ---------- CAPA (SOP-VPR-QA-21) ----------
async function createCapa(c, { source, source_ref, description, severity, requirement, correction }) {
  const days = intOr(await setting(c.env.DB, severity === 'MAJOR' ? 'capa_major_days' : 'capa_minor_days', severity === 'MAJOR' ? '30' : '60'));
  return insert(c, 'capas', { no: await nextNo(c.env.DB, 'CAR'), source, source_ref, description, severity, requirement, correction, due_date: addDays(today(), days) });
}
app.get('/api/capas', async (c) => c.json(await all(c.env.DB, `SELECT k.*, u.name created_name, cu.name closed_name FROM capas k
  LEFT JOIN users u ON u.id = k.created_by LEFT JOIN users cu ON cu.id = k.closed_by ORDER BY k.id DESC LIMIT 300`)));
app.post('/api/capas', async (c) => {
  need(c, 'capa');
  const b = await c.req.json();
  const row = await createCapa(c, { source: b.source || 'OTHER', source_ref: b.source_ref, description: reqStr(b.description, 'ปัญหา'),
    severity: b.severity === 'MAJOR' ? 'MAJOR' : 'MINOR', requirement: b.requirement, correction: b.correction });
  if (b.complaint_id) await update(c, 'complaints', intOr(b.complaint_id), { capa_id: row.id }, `เปิด ${row.no}`);
  if (b.ncr_id) await update(c, 'ncrs', intOr(b.ncr_id), { capa_id: row.id }, `เปิด ${row.no}`);
  return c.json(row);
});
app.put('/api/capas/:id', async (c) => {
  need(c, 'capa');
  const b = await c.req.json(); const id = intOr(c.req.param('id'));
  const k = await one(c.env.DB, 'SELECT * FROM capas WHERE id = ?', id);
  if (!k || k.status === 'CLOSED') fail(400, 'CAR นี้ปิดแล้ว');
  const patch = {};
  for (const f of ['correction', 'why1', 'why2', 'why3', 'why4', 'why5', 'root_cause', 'action_plan', 'owner', 'status', 'effectiveness']) if (b[f] !== undefined) patch[f] = b[f];
  if (patch.status === 'VERIFYING' && !(patch.root_cause || k.root_cause)) fail(400, 'ต้องระบุสาเหตุราก (เชิงระบบ) ก่อนส่งทวนสอบ');
  if (patch.status === 'CLOSED') fail(400, 'ใช้ปุ่มปิด CAR (ต้องลงนามโดย Head of Technical)');
  return c.json(await update(c, 'capas', id, patch, b.reason));
});
app.post('/api/capas/:id/close', async (c) => {
  need(c, 'capa_close');
  const b = await c.req.json(); const id = intOr(c.req.param('id'));
  const k = await one(c.env.DB, 'SELECT * FROM capas WHERE id = ?', id);
  if (!k || k.status === 'CLOSED') fail(400, 'CAR นี้ปิดแล้ว');
  if (!k.root_cause || !k.action_plan) fail(400, 'ต้องมีสาเหตุรากและมาตรการก่อนปิด');
  reqStr(b.effectiveness, 'ผลทวนสอบประสิทธิผล (ไม่เกิดซ้ำ 1–3 เดือน)');
  await esign(c, b, `ปิด ${k.no}`);
  return c.json(await update(c, 'capas', id, { status: 'CLOSED', effectiveness: b.effectiveness, effective: bool(b.effective ?? 1), closed_by: c.get('user').id, closed_at: nowIso() }));
});

// ---------- internal audit & gap (SOP-VPR-QA-22) ----------
function scoreItems(items) {
  const n = { C: 0, P: 0, N: 0, NA: 0, blank: 0 };
  for (const i of items) n[i.score || 'blank'] = (n[i.score || 'blank'] || 0) + 1;
  const base = n.C + n.P + n.N;
  return { ...n, pct: base ? Math.round(((n.C + 0.5 * n.P) / base) * 1000) / 10 : null };
}
app.get('/api/gap-template', async (c) => c.json(await all(c.env.DB, 'SELECT * FROM gap_template ORDER BY item_no')));
app.get('/api/audits', async (c) => {
  const rows = await all(c.env.DB, 'SELECT * FROM audits ORDER BY id DESC');
  for (const r of rows) r.score = scoreItems(await all(c.env.DB, 'SELECT score FROM audit_items WHERE audit_id = ?', r.id));
  return c.json(rows);
});
app.post('/api/audits', async (c) => {
  need(c, 'audit');
  const b = await c.req.json();
  const a = await insert(c, 'audits', {
    no: await nextNo(c.env.DB, 'IA'), title: reqStr(b.title, 'หัวข้อ'), audit_type: b.audit_type || 'GAP', scope: b.scope,
    auditor: reqStr(b.auditor, 'ผู้ตรวจ'), auditee: b.auditee, audit_date: b.audit_date || today(),
  });
  const std = b.standard_filter;
  await run(c.env.DB, `INSERT INTO audit_items (audit_id, item_no, standard, clause, requirement, evidence_ref)
    SELECT ?, item_no, standard, clause, requirement, evidence FROM gap_template ${std ? 'WHERE standard LIKE ?' : ''} ORDER BY item_no`, a.id, ...(std ? [`%${std}%`] : []));
  return c.json(a);
});
app.get('/api/audits/:id', async (c) => {
  const id = intOr(c.req.param('id'));
  const a = await one(c.env.DB, 'SELECT * FROM audits WHERE id = ?', id);
  if (!a) fail(404, 'ไม่พบ');
  const items = await all(c.env.DB, 'SELECT i.*, k.no capa_no FROM audit_items i LEFT JOIN capas k ON k.id = i.capa_id WHERE audit_id = ? ORDER BY item_no', id);
  const groups = {};
  for (const i of items) (groups[i.standard] ||= []).push(i);
  const byStandard = Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, scoreItems(v)]));
  return c.json({ audit: a, items, score: scoreItems(items), byStandard });
});
app.put('/api/audit-items/:id', async (c) => {
  need(c, 'audit');
  const b = await c.req.json(); const id = intOr(c.req.param('id'));
  const it = await one(c.env.DB, 'SELECT i.*, a.status FROM audit_items i JOIN audits a ON a.id = i.audit_id WHERE i.id = ?', id);
  if (!it) fail(404, 'ไม่พบ');
  if (it.status !== 'OPEN') fail(400, 'ออกรายงานแล้ว แก้ไขไม่ได้');
  if (b.score && !['C', 'P', 'N', 'NA'].includes(b.score)) fail(400, 'คะแนนไม่ถูกต้อง');
  const patch = { score: b.score, finding: b.finding, nc_grade: b.nc_grade };
  const keys = Object.keys(patch).filter((k) => patch[k] !== undefined);
  await run(c.env.DB, `UPDATE audit_items SET ${keys.map((k) => k + ' = ?').join(', ')} WHERE id = ?`, ...keys.map((k) => patch[k]), id);
  await audit(c, 'audit_items', id, 'UPDATE', { score: it.score, finding: it.finding }, patch);
  return c.json({ ok: true });
});
app.post('/api/audits/:id/report', async (c) => {
  need(c, 'audit');
  const b = await c.req.json(); const id = intOr(c.req.param('id'));
  const a = await one(c.env.DB, 'SELECT * FROM audits WHERE id = ?', id);
  if (!a || a.status !== 'OPEN') fail(400, 'ออกรายงานแล้ว');
  const items = await all(c.env.DB, 'SELECT * FROM audit_items WHERE audit_id = ?', id);
  const blank = items.filter((i) => !i.score).length;
  if (blank) fail(400, `ยังไม่ได้ให้คะแนน ${blank} ข้อ`);
  const missing = items.filter((i) => (i.score === 'N' || i.score === 'P') && !i.finding);
  if (missing.length) fail(400, `ข้อ ${missing.map((i) => i.item_no).join(', ')} ต้องบันทึกสิ่งที่พบ (หลักฐาน)`);
  let cars = 0;
  for (const i of items.filter((x) => x.score === 'N' || x.score === 'P')) {
    const sev = i.score === 'N' && i.nc_grade !== 'MINOR' ? 'MAJOR' : 'MINOR';
    const k = await createCapa(c, { source: 'INTERNAL_AUDIT', source_ref: `${a.no} ข้อ ${i.item_no}`, description: i.finding, severity: sev, requirement: `${i.standard} ${i.clause}: ${i.requirement}` });
    await run(c.env.DB, 'UPDATE audit_items SET capa_id = ?, nc_grade = ? WHERE id = ?', k.id, sev, i.id); cars++;
  }
  const s = scoreItems(items);
  await update(c, 'audits', id, { status: 'REPORTED', summary: `${b.summary || ''}\nคะแนนความสอดคล้อง ${s.pct}% (C ${s.C} / P ${s.P} / N ${s.N} / NA ${s.NA}) · เปิด CAR ${cars} ใบ`.trim() });
  return c.json({ ok: true, cars, score: s });
});

// ---------- audit trail ----------
app.get('/api/audit-log', async (c) => {
  const e = c.req.query('entity'), id = c.req.query('id');
  const where = []; const p = [];
  if (e) { where.push('entity = ?'); p.push(e); }
  if (id) { where.push('entity_id = ?'); p.push(id); }
  return c.json(await all(c.env.DB, `SELECT * FROM audit_log ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT 300`, ...p));
});

// ---------- dashboard / KPI ----------
app.get('/api/dashboard', async (c) => {
  const db = c.env.DB; const u = c.get('user');
  const m = "date('now','start of month')";
  const v = async (sql, ...p) => (await one(db, sql, ...p)) || {};
  const pal = await v(`SELECT COUNT(*) total, SUM(EXISTS(SELECT 1 FROM pallet_inspections i WHERE i.pallet_id = p.id)) inspected FROM pallets p WHERE p.created_at >= ${m}`);
  const ncrT = await v(`SELECT COUNT(*) total, SUM(decided_at IS NOT NULL AND date(decided_at) <= due_date) on_time,
    SUM(status = 'OPEN') open, SUM(status = 'OPEN' AND due_date < date('now')) overdue FROM ncrs WHERE created_at >= date('now','-90 days')`);
  const envT = await v(`SELECT COUNT(*) total, SUM(in_spec) ok FROM env_logs WHERE created_at >= ${m}`);
  const capaT = await v(`SELECT COUNT(*) total, SUM(status = 'CLOSED' AND date(closed_at) <= due_date) on_time, SUM(status != 'CLOSED') open,
    SUM(status != 'CLOSED' AND due_date < date('now')) overdue, SUM(severity='MAJOR' AND status != 'CLOSED' AND due_date < date('now')) major_overdue FROM capas`);
  const cmpT = await v(`SELECT COUNT(*) month, SUM(category='SAFETY') safety, SUM(status NOT IN ('RESPONDED','CLOSED') AND report_due < date('now')) late FROM complaints WHERE created_at >= ${m}`);
  const cmpQ = await v(`SELECT COUNT(*) q FROM complaints WHERE created_at >= date('now','-3 months')`);
  const docT = await v(`SELECT SUM(status='EFFECTIVE') effective, SUM(status='DRAFT') draft, SUM(status='EFFECTIVE' AND review_due < date('now')) review_overdue FROM documents`);
  const darT = await v(`SELECT SUM(status IN ('SUBMITTED','REVIEWED','CHECKED','APPROVED','RETURNED')) open,
    SUM(status IN ('SUBMITTED','REVIEWED','CHECKED','APPROVED','RETURNED') AND due_date < date('now')) overdue FROM dars`);
  const darQ = await v(`SELECT COUNT(*) done, SUM(date(published_at) <= due_date) on_time FROM dars WHERE status = 'EFFECTIVE' AND published_at >= date('now','-3 months')`);
  const hold = await v(`SELECT COUNT(*) n, SUM(qty_available) qty FROM pallets WHERE status = 'HOLD'`);
  const stock = await v(`SELECT COUNT(*) n FROM pallets WHERE status = 'RELEASED'`);
  const near = await all(db, `SELECT p.pallet_no, s.code sku_code, l.lot_no, l.exp_date,
    ROUND(julianday(l.exp_date) - julianday('now')) days_left, s.shelf_life_days FROM pallets p JOIN lots l ON l.id = p.lot_id JOIN skus s ON s.id = l.sku_id
    WHERE p.status IN ('RELEASED','QUARANTINE') AND (julianday(l.exp_date) - julianday('now')) < s.shelf_life_days / 3.0 ORDER BY l.exp_date LIMIT 20`);
  const lastAudit = await one(db, "SELECT id, no, title FROM audits WHERE status = 'REPORTED' ORDER BY id DESC");
  const auditScore = lastAudit ? scoreItems(await all(db, 'SELECT score FROM audit_items WHERE audit_id = ?', lastAudit.id)) : null;
  const tt = await one(db, 'SELECT * FROM trace_tests ORDER BY id DESC');
  const supCert = await all(db, `SELECT code, name, cert_expiry FROM suppliers WHERE cert_expiry IS NOT NULL AND cert_expiry < date('now','+90 days') ORDER BY cert_expiry`);
  const envToday = await all(db, "SELECT area, round FROM env_logs WHERE date(created_at) = date('now')");
  // effective SOP/WI/SD/QM distributed to the user's department that the user has not yet read
  const unacked = await all(db, `SELECT d.code, d.title, d.rev FROM documents d WHERE d.status = 'EFFECTIVE' AND d.doc_type != 'FO'
    AND (d.distribute_depts = 'ALL' OR (',' || IFNULL(d.distribute_depts, d.dept) || ',') LIKE ?)
    AND NOT EXISTS (SELECT 1 FROM doc_acks a WHERE a.document_id = d.id AND a.user_id = ?) LIMIT 20`, `%,${u.dept || '-'},%`, u.id);
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
  const kpis = [
    { name: 'พาเลทที่สุ่มตรวจรับ (เดือนนี้)', value: pct(pal.inspected || 0, pal.total), unit: '%', target: 100, op: '>=', ref: 'SOP-VPR-WH-01 / 7-Eleven' },
    { name: 'NCR ตัดสินภายใน 3 วันทำการ (90 วัน)', value: pct(ncrT.on_time || 0, (ncrT.total || 0) - (ncrT.open || 0) + (ncrT.overdue || 0)), unit: '%', target: 100, op: '>=', ref: 'SOP-VPR-QA-18' },
    { name: 'สินค้า Hold ถูกจ่ายโดยไม่อนุมัติ', value: 0, unit: 'ครั้ง', target: 0, op: '<=', ref: 'SOP-VPR-QA-18 (ระบบบล็อก)' },
    { name: 'อุณหภูมิ/ความชื้นคลังในเกณฑ์ (เดือนนี้)', value: pct(envT.ok || 0, envT.total), unit: '%', target: 95, op: '>=', ref: 'SOP-VPR-QA-10' },
    { name: 'CAR ปิดตามกำหนด', value: pct(capaT.on_time || 0, (capaT.total || 0) - (capaT.open || 0) + (capaT.overdue || 0)), unit: '%', target: 90, op: '>=', ref: 'SOP-VPR-QA-21' },
    { name: 'ข้อร้องเรียนตอบเกินกำหนด (เดือนนี้)', value: cmpT.late || 0, unit: 'เรื่อง', target: 0, op: '<=', ref: 'SOP-VPR-QA-20' },
    { name: 'ข้อร้องเรียน (เดือนนี้)', value: cmpT.month || 0, unit: 'เรื่อง', target: null, ref: `ด้านความปลอดภัย ${cmpT.safety || 0} · 3 เดือน ${cmpQ.q || 0}` },
    { name: 'เวลาสอบกลับ/Mock recall ล่าสุด', value: tt ? tt.minutes : null, unit: 'นาที', target: 120, op: '<=', ref: tt ? `${tt.no} ยอดตรง ${tt.balance_pct}%` : 'ยังไม่เคยทดสอบ' },
    { name: 'คะแนน Gap/Internal audit ล่าสุด', value: auditScore?.pct ?? null, unit: '%', target: 80, op: '>=', ref: lastAudit ? lastAudit.no : 'ยังไม่มี' },
    { name: 'DAR เสร็จภายใน 10 วันทำการ (3 เดือน)', value: pct(darQ.on_time || 0, darQ.done), unit: '%', target: 90, op: '>=', ref: `SOP-VPR-QA-01 · ค้าง ${darT.open || 0} เกินกำหนด ${darT.overdue || 0}` },
    { name: 'เอกสารเกินรอบทบทวน', value: docT.review_overdue || 0, unit: 'ฉบับ', target: 0, op: '<=', ref: 'SOP-VPR-QA-01' },
  ];
  return c.json({
    kpis, counts: { hold: hold.n || 0, holdQty: hold.qty || 0, stock: stock.n || 0, ncrOpen: ncrT.open || 0, ncrOverdue: ncrT.overdue || 0,
      capaOpen: capaT.open || 0, capaOverdue: capaT.overdue || 0, darOpen: darT.open || 0, darOverdue: darT.overdue || 0, docsEffective: docT.effective || 0, docsDraft: docT.draft || 0 },
    near, supCert, envToday, unacked,
  });
});

registerDocControl(app, { CAN, DEPTS, all, one, run, fail, today, nowIso, addDays, addWorkingDays, nextNo, audit, insert, update, need, esign, intOr, bool, reqStr });
registerPhase2(app, { CAN, ROLES, all, one, run, fail, today, nowIso, addDays, addWorkingDays, daysBetween, setting, nextNo, audit, insert, update, need, esign, intOr, bool, reqStr, openNcr });
registerFg(app, { CAN, all, one, fail, nowIso, need, esign, intOr, reqStr, nextNo });
registerFgSort(app, { CAN, all, one, fail, nowIso, need, esign, intOr, reqStr });

app.all('/api/*', (c) => c.json({ error: 'ไม่พบ API' }, 404));

// Training mode (Neng 2026-12-10: no second Worker). Cookie mode=train → this request runs on DB_TRAIN with DEMO=1,
// so training records never touch the real database. POST /api/mode { train } switches and signs the browser out.
const MODE_COOKIE = (on) => `mode=${on ? 'train' : 'main'}; Path=/; Max-Age=${on ? 30 * 86400 : 0}; HttpOnly; Secure; SameSite=Strict`;
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname === '/api/mode' && req.method === 'POST') {
      let on = false; try { on = !!(await req.json()).train; } catch { /* default main */ }
      if (on && !env.DB_TRAIN) return Response.json({ error: 'ยังไม่มีฐานข้อมูลโหมดฝึก' }, { status: 400 });
      const h = new Headers({ 'content-type': 'application/json' });
      h.append('set-cookie', MODE_COOKIE(on)); h.append('set-cookie', 'sid=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict');
      return new Response(JSON.stringify({ ok: true, train: on }), { headers: h });
    }
    const train = env.DB_TRAIN && /(?:^|;\s*)mode=train(?:;|$)/.test(req.headers.get('cookie') || '');
    return app.fetch(req, train ? { ...env, DB: env.DB_TRAIN, DEMO: '1' } : env, ctx);
  },
};
