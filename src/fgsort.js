// QMS-VPR · 100% sorting at Q20/1 as its own process (FO-VPR-WH-02), not linked to FG receiving yet.
// A sorting job = one product + one Lot typed by the sorting team. Rooms V1–V8 sort one pallet per round.
// Rounds record pass / rejects per pallet tag; post-sort baskets (stacks 1/3/5, strict 1–5), Hold on Critical,
// reject destinations approved by Head of Technical, reconciliation and release are kept per job.
import * as R from '../public/fg-rules.js';

export const FG_V8 = [
  `CREATE TABLE IF NOT EXISTS fg_rooms (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE NOT NULL, name TEXT,
    active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `INSERT OR IGNORE INTO fg_rooms (code, name, sort_order) VALUES ('V${n}', 'ห้องคัด V${n}', ${n})`),
  `CREATE TABLE IF NOT EXISTS fg_sort_jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, product_name TEXT NOT NULL, product_code TEXT, lot_no TEXT NOT NULL,
    strict_mode INTEGER NOT NULL DEFAULT 0, focus TEXT, packs_expected INTEGER, status TEXT NOT NULL DEFAULT 'open', hold_reason TEXT,
    hold_decision TEXT, hold_decided_by INTEGER, hold_decided_at TEXT, hold_decision_note TEXT,
    reject_dispo TEXT, dispo_by INTEGER, dispo_at TEXT, dispo_approved_by INTEGER, dispo_approved_at TEXT,
    released_by INTEGER, released_at TEXT, note TEXT, version INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS fg_job_rows (id INTEGER PRIMARY KEY AUTOINCREMENT, job_id INTEGER NOT NULL REFERENCES fg_sort_jobs(id),
    room_id INTEGER REFERENCES fg_rooms(id), pallet_tag TEXT NOT NULL, packs_in INTEGER NOT NULL, packs_pass INTEGER NOT NULL, packs_reject INTEGER NOT NULL,
    reject_codes TEXT, crew TEXT, staff_count INTEGER, sorted_by INTEGER, started TEXT, finished TEXT, work_date TEXT, note TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS fg_job_checks (id INTEGER PRIMARY KEY AUTOINCREMENT, job_id INTEGER NOT NULL REFERENCES fg_sort_jobs(id),
    pallet_tag TEXT NOT NULL, stack_no INTEGER NOT NULL, critical_count INTEGER NOT NULL, major_count INTEGER NOT NULL, minor_count INTEGER NOT NULL,
    result TEXT NOT NULL, fail_points TEXT, checked_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS fg_room_rounds (id INTEGER PRIMARY KEY AUTOINCREMENT, room_id INTEGER NOT NULL REFERENCES fg_rooms(id),
    job_id INTEGER NOT NULL REFERENCES fg_sort_jobs(id), pallet_tag TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', cleared INTEGER NOT NULL DEFAULT 0,
    started_by INTEGER, started_at TEXT NOT NULL DEFAULT (datetime('now')), ended_by INTEGER, ended_at TEXT, row_id INTEGER, note TEXT)`,
  "CREATE UNIQUE INDEX IF NOT EXISTS ux_fg_round_room_open ON fg_room_rounds(room_id) WHERE status = 'open'",
  "CREATE UNIQUE INDEX IF NOT EXISTS ux_fg_round_pallet_open ON fg_room_rounds(job_id, pallet_tag) WHERE status = 'open'",
  'CREATE INDEX IF NOT EXISTS idx_fg_job_rows ON fg_job_rows(job_id)',
  'CREATE INDEX IF NOT EXISTS idx_fg_job_rows_date ON fg_job_rows(work_date)',
  'CREATE INDEX IF NOT EXISTS idx_fg_job_checks ON fg_job_checks(job_id)',
];

// v9: MFD / BBD of the Lot being sorted (typed when the round starts)
export const FG_V9 = ['ALTER TABLE fg_sort_jobs ADD COLUMN mfd TEXT', 'ALTER TABLE fg_sort_jobs ADD COLUMN bbd TEXT',
  // item master: English name next to the Thai name (company item code list, e.g. 1IUMB06001)
  'ALTER TABLE skus ADD COLUMN name_en TEXT'];
// v10: QC's own name on post-sort checks (the room tablet is shared, so the login is the recorder, not always the QC)
export const FG_V10 = ['ALTER TABLE fg_job_checks ADD COLUMN checker_name TEXT'];
const fpList = (x) => [...new Set((Array.isArray(x) ? x : []).map(Number))];
/** Validate one post-sort stack check { stack_no, critical, major, minor, fail_points }; returns the row or calls fail. */
function stackCheck(x, strict, fail) {
  const stack = Number(x.stack_no); if (!(Number.isInteger(stack) && stack >= 1 && stack <= R.STACKS_PER_PALLET)) fail(400, `หมายเลขตั้งต้องเป็น 1–${R.STACKS_PER_PALLET} (1 พาเลท = 5 ตั้ง)`);
  const cnt = { critical: Number(x.critical ?? 0), major: Number(x.major ?? 0), minor: Number(x.minor ?? 0) };
  if (Object.values(cnt).some((v) => !Number.isInteger(v) || v < 0)) fail(400, `ตั้งที่ ${stack}: จำนวน C / Ma / Mi ต้องเป็นจำนวนเต็ม 0 ขึ้นไป`);
  const fp = fpList(x.fail_points);
  if (fp.some((n) => !R.CHECKPOINTS.some((c) => c.no === n))) fail(400, 'จุดตรวจที่ไม่ผ่านต้องเป็น 1–7');
  if (cnt.critical + cnt.major + cnt.minor > 0 && !fp.length) fail(400, `ตั้งที่ ${stack}: พบตำหนิในตะกร้า ระบุจุดตรวจที่พบด้วย (ใบ FO-VPR-WH-02 ข้อ 2.2)`);
  return { stack, ...cnt, fp, result: R.postSortCheckPass(cnt, strict) ? 'pass' : 'fail' };
}
const nameKey = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(v)) ? String(v) : null);
/** Validated { mfd, bbd } from a body; empty fields stay null. */
export function datesOf(b, fail) {
  const mfd = b.mfd ? isoDate(b.mfd) : null, bbd = b.bbd ? isoDate(b.bbd) : null;
  if (b.mfd && !mfd) fail(400, 'MFD ต้องเป็นวันที่ (ปปปป-ดด-วว)');
  if (b.bbd && !bbd) fail(400, 'BBD ต้องเป็นวันที่ (ปปปป-ดด-วว)');
  if (mfd && bbd && bbd <= mfd) fail(400, 'BBD ต้องหลังวันผลิต (MFD)');
  return { mfd, bbd };
}
/** A day that sorted out defects needs at least 2 defect photos (Neng 2026-12-07). */
export const DAY_PHOTOS_MIN = 2;
export const dayKey = (jobId, date) => `${jobId}_${date}`;

const tagKey = (t) => String(t || '').trim().toUpperCase();

/** Everything the job page needs, computed from rows/checks (pallet tags stand in for planned pallets). */
export function jobView(job, rows, checks, openRounds, photos = {}) {
  const tags = [...new Set(rows.map((r) => r.pallet_tag))];
  const pseudo = { strict_mode: job.strict_mode };
  const pr = rows.map((r) => ({ ...r, pallet_id: r.pallet_tag }));
  const pc = checks.map((c) => ({ ...c, pallet_id: c.pallet_tag }));
  const postSort = R.postSortStatus(pseudo, tags.map((t) => ({ id: t, pallet_no: t })), pr, pc);
  const sum = (list, k) => list.reduce((a, r) => a + r[k], 0);
  const pallets = tags.map((t) => { const rs = rows.filter((r) => r.pallet_tag === t);
    return { tag: t, rounds: rs.length, packs_in: sum(rs, 'packs_in'), pass: sum(rs, 'packs_pass'), reject: sum(rs, 'packs_reject'),
      rooms: [...new Set(rs.map((r) => r.room_code).filter(Boolean))], in_room: openRounds.find((o) => o.pallet_tag === t)?.room_code || null,
      checked: postSort.find((x) => x.pallet_id === t)?.done || false }; });
  const days = {};
  for (const r of rows) {
    const d = r.work_date || R.workDate(r.created_at);
    const x = (days[d] ||= { date: d, packs_in: 0, pass: 0, reject: 0, rows: 0, pallets: new Set(), rooms: new Set() });
    x.packs_in += r.packs_in; x.pass += r.packs_pass; x.reject += r.packs_reject; x.rows += 1; x.pallets.add(r.pallet_tag); if (r.room_code) x.rooms.add(r.room_code);
  }
  let run = 0;
  const daily = Object.values(days).sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((x) => { run += x.packs_in; return { date: x.date, packs_in: x.packs_in, pass: x.pass, reject: x.reject, rows: x.rows, pallets: x.pallets.size, rooms: [...x.rooms], cumulative: run, photos: photos[x.date] || 0 }; });
  const sorted = sum(rows, 'packs_in'), pass = sum(rows, 'packs_pass'), reject = sum(rows, 'packs_reject');
  const expected = job.packs_expected ?? null;
  const recon = { expected, sorted, pass, reject, diff: expected == null ? null : expected - pass - reject,
    pct: expected ? Math.round((sorted / expected) * 1000) / 10 : null };
  const b = [];
  if (job.status === 'released') b.push('งานคัดนี้ปล่อยแล้ว');
  else if (job.status === 'rejected') b.push('ถูกตัดสิน R (ปฏิเสธ)');
  else {
    if (job.status === 'hold') b.push('ยัง Hold อยู่ รอ Head of Technical ตัดสิน');
    if (!rows.length) b.push('ยังไม่มีการคัด');
    if (openRounds.length) b.push(`ยังมีรอบคัดค้างที่ห้อง ${openRounds.map((o) => o.room_code).join(', ')}`);
    for (const p of postSort) for (const x of p.stacks) if (x.todo) b.push(`พาเลท ${p.pallet_no} ตั้งที่ ${x.stack}: ${x.todo}`);
    if (expected == null) b.push('ยังไม่ได้ใส่ยอดรับเข้าคัด (ซอง) สำหรับกระทบยอด');
    else if (recon.diff !== 0) b.push(`ผลต่างกระทบยอด = ${recon.diff} (ยอดรับ − ผ่าน − คัดออก ต้องเท่ากับ 0)`);
    if (reject && !job.dispo_approved_by) b.push('ปลายทางสินค้าคัดออกยังไม่ได้รับอนุมัติจาก Head of Technical');
    for (const d of daily) if (d.reject && d.photos < DAY_PHOTOS_MIN) b.push(`วันที่ ${d.date}: แนบรูปตำหนิที่พบอย่างน้อย ${DAY_PHOTOS_MIN} ภาพ (มี ${d.photos})`);
  }
  const byCode = R.rejectsByCode(rows); const rejectsByPoint = {};
  for (const r of rows) for (const x of JSON.parse(r.reject_codes || '[]')) { const p = x.point || R.checkpointOf(x.code); rejectsByPoint[p] = (rejectsByPoint[p] || 0) + x.qty; }
  return { job, rows, checks, openRounds, pallets, postSort, daily, recon, rejectsByCode: byCode, rejectsByPoint, releaseBlockers: b };
}

export function registerFgSort(app, h) {
  const { CAN, all, one, fail, nowIso, need, esign, intOr, reqStr } = h;
  const json = async (c) => { try { return await c.req.json(); } catch { return {}; } };
  const userLabel = (u) => `${u.name} (${u.role})`;
  const hhmm = (x) => (/^\d{1,2}[:.]\d{2}$/.test(String(x || '').trim()) ? String(x).trim().replace('.', ':') : null);
  const bkkHHMM = (iso) => new Date(Date.parse(String(iso).replace(' ', 'T') + 'Z') + 7 * 3600000).toISOString().slice(11, 16);
  const ip = (c) => c.req.header('cf-connecting-ip') ?? null;
  const audit = (c, jobId, action, detail, reason) => { const u = c.get('user');
    return c.env.DB.prepare(`INSERT INTO audit_log (user_id, user_name, entity, entity_id, action, new_json, reason, ip) VALUES (?,?,?,?,?,?,?,?)`)
      .bind(u.id, userLabel(u), 'fg_job', String(jobId), action, detail ? JSON.stringify(detail) : null, reason ?? null, ip(c)); };
  const patch = (db, id, p) => { const k = Object.keys(p);
    return db.prepare(`UPDATE fg_sort_jobs SET ${k.map((x) => `${x} = ?`).join(', ')} WHERE id = ?`).bind(...k.map((x) => p[x]), id); };
  const holdPatch = (reason) => ({ status: 'hold', hold_reason: reason, hold_decision: null });
  // optimistic lock per job: one atomic batch guarded by the job's version
  async function commit(c, job, stmts) {
    const db = c.env.DB;
    try {
      return await db.batch([
        db.prepare('INSERT INTO fg_guard (x) SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM fg_sort_jobs WHERE id = ? AND version = ?)').bind(job.id, job.version),
        db.prepare('UPDATE fg_sort_jobs SET version = version + 1 WHERE id = ?').bind(job.id), ...stmts]);
    } catch (e) {
      if (/CHECK constraint/i.test(String(e.message))) fail(409, 'มีผู้อื่นบันทึกงานคัดนี้ในเวลาเดียวกัน กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง');
      if (/UNIQUE constraint/i.test(String(e.message))) fail(409, 'ห้องหรือพาเลทนี้เพิ่งถูกเริ่มรอบโดยผู้อื่น กรุณาโหลดหน้าใหม่');
      throw e;
    }
  }
  async function load(db, id) {
    const job = await one(db, `SELECT j.*, (SELECT s.name_en FROM skus s WHERE s.code = j.product_code) name_en,
      (SELECT COUNT(*) FROM skus s WHERE s.code = j.product_code) in_master FROM fg_sort_jobs j WHERE j.id = ?`, id);
    if (!job) fail(404, 'ไม่พบงานคัด');
    const rows = await all(db, 'SELECT r.*, m.code room_code FROM fg_job_rows r LEFT JOIN fg_rooms m ON m.id = r.room_id WHERE r.job_id = ? ORDER BY r.id', id);
    const checks = await all(db, 'SELECT * FROM fg_job_checks WHERE job_id = ? ORDER BY id', id);
    const openRounds = await all(db, `SELECT o.*, m.code room_code FROM fg_room_rounds o JOIN fg_rooms m ON m.id = o.room_id
      WHERE o.job_id = ? AND o.status = 'open' ORDER BY m.sort_order`, id);
    const ph = await all(db, `SELECT entity_id, COUNT(*) n FROM attachments WHERE entity = 'sort_day' AND entity_id LIKE ? AND status = 'ACTIVE' GROUP BY entity_id`, `${id}\_%`);
    // LIKE treats _ as a wildcard: keep only exact "<job>_<date>" keys
    const photos = Object.fromEntries(ph.filter((x) => x.entity_id.startsWith(`${id}_`)).map((x) => [x.entity_id.slice(String(id).length + 1), x.n]));
    return jobView(job, rows, checks, openRounds, photos);
  }
  async function loadRoom(db, id) {
    const room = await one(db, 'SELECT * FROM fg_rooms WHERE id = ?', id);
    if (!room) fail(404, 'ไม่พบห้องคัด');
    return room;
  }
  const isClosed = (job) => ['released', 'rejected'].includes(job.status);

  // ---------- jobs ----------
  const jobListSql = `SELECT j.*, (SELECT COALESCE(SUM(packs_in), 0) FROM fg_job_rows r WHERE r.job_id = j.id) sorted_packs,
    (SELECT COALESCE(SUM(packs_reject), 0) FROM fg_job_rows r WHERE r.job_id = j.id) reject_packs,
    (SELECT COUNT(DISTINCT pallet_tag) FROM fg_job_rows r WHERE r.job_id = j.id) pallet_count,
    (SELECT MAX(work_date) FROM fg_job_rows r WHERE r.job_id = j.id) last_sort_date,
    (SELECT GROUP_CONCAT(m.code) FROM fg_room_rounds o JOIN fg_rooms m ON m.id = o.room_id WHERE o.job_id = j.id AND o.status = 'open') rooms_now
    FROM fg_sort_jobs j`;
  app.get('/api/fg/jobs', async (c) => {
    const f = c.req.query('filter') || 'open';
    const where = { open: "status IN ('open','hold')", hold: "status = 'hold'", released: "status IN ('released','rejected')", all: '1=1' }[f] || '1=1';
    return c.json({ jobs: await all(c.env.DB, `${jobListSql} WHERE ${where} ORDER BY j.id DESC LIMIT 300`) });
  });
  async function createJob(c, b) {
    const db = c.env.DB; const u = c.get('user');
    const product = reqStr(b.product_name, 'ชื่อสินค้า'); const lot = reqStr(b.lot_no, 'เลข Lot').toUpperCase();
    const dup = await one(db, "SELECT id FROM fg_sort_jobs WHERE lot_no = ? AND lower(product_name) = lower(?) AND status IN ('open','hold')", lot, product);
    if (dup) return dup.id;
    const exp = b.packs_expected === '' || b.packs_expected == null ? null : intOr(b.packs_expected, null);
    if (exp !== null && !(Number.isInteger(exp) && exp > 0)) fail(400, 'ยอดรับเข้าคัดต้องเป็นจำนวนเต็มมากกว่า 0');
    const { mfd, bbd } = datesOf(b, fail);
    const r = await db.prepare(`INSERT INTO fg_sort_jobs (product_name, product_code, lot_no, mfd, bbd, strict_mode, focus, packs_expected, note, created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id`).bind(product, b.product_code || null, lot, mfd, bbd, b.strict_mode ? 1 : 0, b.focus || null, exp, b.note || null, u.id).first();
    await audit(c, r.id, 'สร้างงานคัด', { product, product_code: b.product_code || null, lot_no: lot, mfd, bbd, strict: !!b.strict_mode, packs_expected: exp, focus: b.focus || null }).run();
    return r.id;
  }
  app.post('/api/fg/jobs', async (c) => {
    need(c, 'fg_work');
    const id = await createJob(c, await json(c));
    return c.json(await load(c.env.DB, id));
  });
  app.get('/api/fg/jobs/:id', async (c) => {
    const db = c.env.DB; const v = await load(db, intOr(c.req.param('id')));
    const history = await all(db, "SELECT id, ts, user_id, user_name, action, new_json, reason FROM audit_log WHERE entity = 'fg_job' AND entity_id = ? ORDER BY id", String(v.job.id));
    const ids = [...new Set([v.job.created_by, v.job.released_by, v.job.hold_decided_by, v.job.dispo_by, v.job.dispo_approved_by,
      ...v.rows.map((r) => r.sorted_by), ...v.checks.map((x) => x.checked_by), ...v.openRounds.map((o) => o.started_by)].filter(Boolean))];
    const users = ids.length ? await all(db, `SELECT id, name FROM users WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids) : [];
    return c.json({ ...v, history, users: Object.fromEntries(users.map((x) => [x.id, x.name])) });
  });
  // header fields the sorting team may correct before release: expected packs (for reconciliation), strict mode, focus defects
  app.patch('/api/fg/jobs/:id', async (c) => {
    need(c, 'fg_work');
    const b = await json(c); const db = c.env.DB; const v = await load(db, intOr(c.req.param('id')));
    if (isClosed(v.job)) fail(400, 'งานคัดปิดแล้ว');
    const p = {};
    if ('packs_expected' in b) { const e = b.packs_expected === '' || b.packs_expected == null ? null : intOr(b.packs_expected, null);
      if (e !== null && !(Number.isInteger(e) && e > 0)) fail(400, 'ยอดรับเข้าคัดต้องเป็นจำนวนเต็มมากกว่า 0'); p.packs_expected = e; }
    if ('focus' in b) p.focus = b.focus || null;
    if ('mfd' in b || 'bbd' in b) { const d = datesOf({ mfd: 'mfd' in b ? b.mfd : v.job.mfd, bbd: 'bbd' in b ? b.bbd : v.job.bbd }, fail); p.mfd = d.mfd; p.bbd = d.bbd; }
    if ('strict_mode' in b) { if (!b.strict_mode && v.job.strict_mode && v.job.hold_decision === 'PC') fail(400, 'Head of Technical ตัดสินให้คัดเข้มงวด เปลี่ยนกลับไม่ได้'); p.strict_mode = b.strict_mode ? 1 : 0; }
    if (!Object.keys(p).length) fail(400, 'ไม่มีข้อมูลที่จะแก้');
    await commit(c, v.job, [patch(db, v.job.id, p), audit(c, v.job.id, 'แก้ไขข้อมูลงานคัด', p, b.reason)]);
    return c.json(await load(db, v.job.id));
  });

  // item master for pickers (code, Thai / English name, shelf life, FDA no., allergens)
  app.get('/api/fg/skus', async (c) => c.json(await all(c.env.DB,
    "SELECT code, name, name_en, shelf_life_days, fda_no, allergens, may_contain FROM skus WHERE status = 'ACTIVE' ORDER BY code")));

  // ---------- rooms board ----------
  app.get('/api/fg/rooms', async (c) => {
    const db = c.env.DB; const today = R.workDate();
    const rooms = await all(db, 'SELECT * FROM fg_rooms ORDER BY active DESC, sort_order, code');
    const open = await all(db, `SELECT o.*, j.product_name, j.product_code, j.lot_no, j.mfd, j.bbd, j.status job_status, j.strict_mode, u.name started_name
      FROM fg_room_rounds o JOIN fg_sort_jobs j ON j.id = o.job_id LEFT JOIN users u ON u.id = o.started_by WHERE o.status = 'open'`);
    const last = await all(db, `SELECT o.room_id, o.job_id, j.product_name, j.lot_no, o.ended_at FROM fg_room_rounds o JOIN fg_sort_jobs j ON j.id = o.job_id
      WHERE o.id IN (SELECT MAX(id) FROM fg_room_rounds WHERE status = 'closed' GROUP BY room_id)`);
    const crews = await all(db, `SELECT room_id, crew FROM fg_job_rows WHERE id IN (SELECT MAX(id) FROM fg_job_rows WHERE room_id IS NOT NULL AND crew IS NOT NULL AND crew != 'null' GROUP BY room_id)`);
    const day = await all(db, `SELECT room_id, COUNT(*) rounds, SUM(packs_in) packs_in, SUM(packs_pass) pass, SUM(packs_reject) reject
      FROM fg_job_rows WHERE work_date = ? AND room_id IS NOT NULL GROUP BY room_id`, today);
    const report = await all(db, `SELECT r.work_date, m.code room, COUNT(*) rounds, COUNT(DISTINCT r.job_id) jobs, SUM(r.packs_in) packs_in, SUM(r.packs_pass) pass, SUM(r.packs_reject) reject
      FROM fg_job_rows r JOIN fg_rooms m ON m.id = r.room_id WHERE r.work_date >= date(?, '-6 days') GROUP BY r.work_date, m.code ORDER BY r.work_date DESC, m.sort_order`, today);
    return c.json({ today, report, rooms: rooms.map((r) => ({ ...r, round: open.find((o) => o.room_id === r.id) || null,
      last: last.find((x) => x.room_id === r.id) || null, crew: JSON.parse(crews.find((x) => x.room_id === r.id)?.crew || 'null'), today: day.find((x) => x.room_id === r.id) || null })) });
  });
  app.post('/api/fg/rooms', async (c) => {
    need(c, 'fg_hold');
    const b = await json(c); const db = c.env.DB;
    const code = reqStr(b.code, 'รหัสห้อง').toUpperCase();
    if (!/^[A-Z0-9-]{1,8}$/.test(code)) fail(400, 'รหัสห้องใช้ตัวอักษรอังกฤษ/ตัวเลข ไม่เกิน 8 ตัว เช่น V9');
    if (await one(db, 'SELECT id FROM fg_rooms WHERE code = ?', code)) fail(400, `มีห้อง ${code} แล้ว`);
    const max = await one(db, 'SELECT COALESCE(MAX(sort_order), 0) m FROM fg_rooms');
    await db.prepare('INSERT INTO fg_rooms (code, name, sort_order) VALUES (?,?,?)').bind(code, b.name || `ห้องคัด ${code}`, max.m + 1).run();
    return c.json({ ok: true });
  });
  app.patch('/api/fg/rooms/:id', async (c) => {
    need(c, 'fg_hold');
    const b = await json(c); const db = c.env.DB; const room = await loadRoom(db, intOr(c.req.param('id')));
    const active = b.active ? 1 : 0;
    if (!active && await one(db, "SELECT id FROM fg_room_rounds WHERE room_id = ? AND status = 'open'", room.id)) fail(400, `ห้อง ${room.code} กำลังคัดอยู่ ปิดห้องไม่ได้`);
    await db.prepare('UPDATE fg_rooms SET active = ? WHERE id = ?').bind(active, room.id).run();
    return c.json({ ok: true });
  });
  // start a round: one pallet (typed tag) of a job into a free room; a new product/Lot creates the job
  app.post('/api/fg/rooms/:id/start', async (c) => {
    need(c, 'fg_work');
    const b = await json(c); const db = c.env.DB; const room = await loadRoom(db, intOr(c.req.param('id')));
    if (!room.active) fail(400, `ห้อง ${room.code} ปิดใช้งานอยู่`);
    if (await one(db, "SELECT id FROM fg_room_rounds WHERE room_id = ? AND status = 'open'", room.id)) fail(400, `ห้อง ${room.code} กำลังคัดอยู่ จบรอบก่อน`);
    const tag = tagKey(b.pallet_tag);
    if (!tag) fail(400, 'กรอกเลขใบควบคุมพาเลทที่ดึงเข้าห้อง');
    if (tag.length > 30) fail(400, 'เลขใบควบคุมพาเลทยาวเกิน 30 ตัวอักษร');
    // validate before creating a new job so a refused start leaves nothing behind
    const last = await one(db, "SELECT o.job_id, j.product_name, j.lot_no FROM fg_room_rounds o JOIN fg_sort_jobs j ON j.id = o.job_id WHERE o.room_id = ? AND o.status = 'closed' ORDER BY o.id DESC LIMIT 1", room.id);
    let jobId = intOr(b.job_id, null);
    const dates = datesOf(b, fail);
    if (!jobId) {
      reqStr(b.product_name, 'ชื่อสินค้า'); reqStr(b.lot_no, 'เลข Lot');
      const ex = await one(db, "SELECT id FROM fg_sort_jobs WHERE lot_no = ? AND lower(product_name) = lower(?) AND status IN ('open','hold')", String(b.lot_no).trim().toUpperCase(), String(b.product_name).trim());
      if (ex) jobId = ex.id;
    }
    const changeTo = (id) => last && last.job_id !== id;
    if (last && (jobId ? changeTo(jobId) : true) && b.cleared !== true) fail(400, `ห้อง ${room.code} รอบก่อนคัด ${last.product_name} Lot ${last.lot_no} → เคลียร์ห้อง (ไม่มีซอง ฉลาก ลัง ของรอบก่อนค้าง) แล้วติ๊กยืนยันก่อนเริ่ม`);
    if (jobId) { const j = await one(db, 'SELECT mfd, bbd FROM fg_sort_jobs WHERE id = ?', jobId);
      if (j && j.mfd && dates.mfd && j.mfd !== dates.mfd) fail(400, `MFD ไม่ตรงกับงานคัดนี้ (${j.mfd}) · ถ้าคนละวันผลิตให้เปิดงานคัดใหม่`);
      if (j && j.bbd && dates.bbd && j.bbd !== dates.bbd) fail(400, `BBD ไม่ตรงกับงานคัดนี้ (${j.bbd}) · ถ้าคนละวันผลิตให้เปิดงานคัดใหม่`);
      if (j && !(j.mfd || dates.mfd) || j && !(j.bbd || dates.bbd)) fail(400, 'กรอก MFD และ BBD ของสินค้าที่ดึงเข้าห้อง'); }
    else if (!dates.mfd || !dates.bbd) fail(400, 'กรอก MFD และ BBD ของสินค้าที่ดึงเข้าห้อง');
    if (!jobId) jobId = await createJob(c, b);
    const v = await load(db, jobId);
    if (v.job.status === 'hold') fail(400, `งานคัด ${v.job.product_name} Lot ${v.job.lot_no} ถูก Hold รอ Head of Technical ตัดสิน`);
    if (isClosed(v.job)) fail(400, 'งานคัดนี้ปิดแล้ว');
    const busy = await one(db, "SELECT m.code FROM fg_room_rounds o JOIN fg_rooms m ON m.id = o.room_id WHERE o.job_id = ? AND o.pallet_tag = ? AND o.status = 'open'", jobId, tag);
    if (busy) fail(400, `พาเลท ${tag} กำลังคัดอยู่ที่ห้อง ${busy.code}`);
    const change = changeTo(jobId); const u = c.get('user');
    const fill = {}; if (!v.job.mfd && dates.mfd) fill.mfd = dates.mfd; if (!v.job.bbd && dates.bbd) fill.bbd = dates.bbd;
    await commit(c, v.job, [...(Object.keys(fill).length ? [patch(db, jobId, fill)] : []),
      db.prepare('INSERT INTO fg_room_rounds (room_id, job_id, pallet_tag, cleared, started_by) VALUES (?,?,?,?,?)').bind(room.id, jobId, tag, change ? 1 : 0, u.id),
      audit(c, jobId, 'เริ่มรอบคัด', { room: room.code, pallet: tag, line_clearance: change ? `เคลียร์ห้องแล้ว (รอบก่อน ${last.product_name} Lot ${last.lot_no})` : null }),
    ]);
    return c.json({ ok: true, job_id: jobId });
  });
  // finish a round: record what was sorted from that pallet (all or part) and free the room
  app.post('/api/fg/rooms/:id/finish', async (c) => {
    need(c, 'fg_work');
    const b = await json(c); const db = c.env.DB; const room = await loadRoom(db, intOr(c.req.param('id')));
    const round = await one(db, "SELECT * FROM fg_room_rounds WHERE room_id = ? AND status = 'open'", room.id);
    if (!round) fail(400, `ห้อง ${room.code} ไม่มีรอบที่กำลังคัด`);
    const v = await load(db, round.job_id);
    if (v.job.status !== 'open') fail(400, `งานคัดอยู่ในสถานะ ${v.job.status} บันทึกยอดไม่ได้ ให้ปิดรอบโดยไม่บันทึกยอด`);
    const codes = (Array.isArray(b.reject_codes) ? b.reject_codes : []).map((x) => ({ code: String(x.code), qty: Number(x.qty), point: x.point == null ? R.checkpointOf(String(x.code)) : Number(x.point) }));
    for (const x of codes) {
      if (!R.DEFECT[x.code]) fail(400, `รหัสตำหนิ ${x.code} ไม่อยู่ในบัตรรหัส SD-VPR-WH-01`);
      if (!R.CHECKPOINTS.some((c) => c.no === x.point)) fail(400, `จุดตรวจของ ${x.code} ต้องเป็น 1–7`);
      if (!Number.isInteger(x.qty) || x.qty < 1) fail(400, `จำนวนของ ${x.code} ต้องเป็นจำนวนเต็มมากกว่า 0`);
    }
    const reject = codes.reduce((a, x) => a + x.qty, 0);
    // the room records all packs sorted this round (paper FO-VPR-WH-02); pass = total − rejects. packs_pass is still accepted.
    let pass;
    if (b.packs_total != null && b.packs_total !== '') {
      const tot = Number(b.packs_total);
      if (!Number.isInteger(tot) || tot < 1) fail(400, 'จำนวนซองทั้งหมดที่คัดต้องเป็นจำนวนเต็มมากกว่า 0');
      if (tot < reject) fail(400, `จำนวนซองทั้งหมด (${tot}) น้อยกว่ายอดคัดออก (${reject})`);
      pass = tot - reject;
    } else {
      pass = Number(b.packs_pass);
      if (!Number.isInteger(pass) || pass < 0) fail(400, 'จำนวนซองที่ผ่านต้องเป็นจำนวนเต็ม 0 ขึ้นไป');
    }
    const packsIn = pass + reject;
    const crewIn = b.crew && typeof b.crew === 'object' ? b.crew : null;
    const ce = R.crewError(crewIn); if (ce) fail(400, ce);
    const crew = crewIn ? { points: Object.fromEntries(Object.entries(crewIn.points || {}).map(([k, v]) => [k, String(v || '').trim()]).filter(([, v]) => v)),
      stacker: String(crewIn.stacker || '').trim() || null, basket_pcs: crewIn.basket_pcs ? Number(crewIn.basket_pcs) : null,
      nd: [...new Set((Array.isArray(crewIn.nd) ? crewIn.nd : []).map(Number))].filter((n) => R.CHECKPOINTS.some((c) => c.no === n) && !codes.some((x) => x.point === n)) } : null;
    const names = R.crewNames(crew);
    if (!names.length) fail(400, 'กรอกชื่อพนักงานคัดอย่างน้อย 1 จุดตรวจ (ใบ FO-VPR-WH-02 ข้อ 2.1)');
    if (packsIn < 1) fail(400, 'ยังไม่มีจำนวนที่คัด');
    // QC samples stacks 1 / 3 / 5 (strict: 1–5) of the pallet before the round is finished, unless the pallet is not finished yet
    const strict = !!v.job.strict_mode; const reqStacks = strict ? [1, 2, 3, 4, 5] : [1, 3, 5];
    const qc = b.qc && typeof b.qc === 'object' ? b.qc : {};
    const partial = !!qc.partial; let qcChecks = []; const qcName = String(qc.name || '').trim().slice(0, 40);
    if (!partial) {
      if (!qcName) fail(400, `กรอกชื่อพนักงานควบคุมคุณภาพที่สุ่มตรวจตั้ง ${reqStacks.join(', ')} ก่อนจบรอบ`);
      const sortedBy = new Set(v.rows.filter((r) => r.pallet_tag === round.pallet_tag).flatMap((r) => R.crewNames(JSON.parse(r.crew || 'null'))).concat(names).map(nameKey));
      if (sortedBy.has(nameKey(qcName))) fail(400, `ผู้สุ่มตรวจ (${qcName}) เป็นพนักงานคัดพาเลทนี้ ต้องเป็น QC ที่ไม่ได้คัด (WI-VPR-WH-02)`);
      qcChecks = (Array.isArray(qc.stacks) ? qc.stacks : []).map((x) => stackCheck(x, strict, fail));
      const got = qcChecks.map((x) => x.stack).sort();
      if (got.length !== reqStacks.length || reqStacks.some((n, i) => got[i] !== n)) fail(400, `บันทึกผลสุ่มตั้งที่ ${reqStacks.join(', ')} ให้ครบ ตั้งละ 1 ครั้ง${strict ? ' (คัดเข้มงวด)' : ''}`);
    }
    const u = c.get('user');
    const stmts = [db.prepare(`INSERT INTO fg_job_rows (job_id, room_id, pallet_tag, packs_in, packs_pass, packs_reject, reject_codes, crew, staff_count, sorted_by, started, finished, work_date, note)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(v.job.id, room.id, round.pallet_tag, packsIn, pass, reject, JSON.stringify(codes), JSON.stringify(crew), names.length, u.id,
      hhmm(b.started) || bkkHHMM(round.started_at), hhmm(b.finished), R.workDate(), b.note || null),
    db.prepare(`UPDATE fg_room_rounds SET status = 'closed', ended_by = ?, ended_at = datetime('now'), note = ?,
      row_id = (SELECT MAX(id) FROM fg_job_rows WHERE job_id = ? AND pallet_tag = ?) WHERE id = ? AND status = 'open'`).bind(u.id, b.note || null, v.job.id, round.pallet_tag, round.id),
    audit(c, v.job.id, 'บันทึกการคัด', { room: room.code, pallet: round.pallet_tag, packs_in: packsIn, pass, reject, codes, crew, qc: partial ? 'พาเลทยังคัดไม่จบ สุ่มเมื่อคัดครบ' : qcName })];
    for (const x of qcChecks) stmts.push(db.prepare(`INSERT INTO fg_job_checks (job_id, pallet_tag, stack_no, critical_count, major_count, minor_count, result, fail_points, checked_by, checker_name) VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .bind(v.job.id, round.pallet_tag, x.stack, x.critical, x.major, x.minor, x.result, x.fp.length ? JSON.stringify(x.fp) : null, u.id, qcName),
      audit(c, v.job.id, 'สุ่มตรวจหลังคัด', { pallet: round.pallet_tag, stack_no: x.stack, critical: x.critical, major: x.major, minor: x.minor, result: x.result, fail_points: x.fp, qc: qcName }));
    const crit = codes.filter((x) => ['CRIT', 'STAR'].includes(R.DEFECT[x.code].sev));
    const critStacks = qcChecks.filter((x) => x.critical > 0);
    if (crit.length || critStacks.length) {
      const hp = holdPatch(`พบ ${[...crit.map((x) => `${x.code} (${R.DEFECT[x.code].name}) ${x.qty} ซอง ระหว่างคัด`), ...critStacks.map((x) => `Critical ${x.critical} ชิ้นในตะกร้าสุ่มตั้งที่ ${x.stack}`)].join(', ')} พาเลท ${round.pallet_tag} ห้อง ${room.code} → หยุดคัด Hold ทั้ง Lot แจ้ง Head of Technical ภายใน 1 ชม. (WI-VPR-WH-02 3.2)`);
      stmts.push(patch(db, v.job.id, hp), audit(c, v.job.id, 'Hold ทั้ง Lot', hp, hp.hold_reason));
    }
    await commit(c, v.job, stmts);
    return c.json(await load(db, v.job.id));
  });
  // cancel / close a round without recording packs (wrong pallet, or the job went on Hold)
  app.post('/api/fg/rooms/:id/cancel', async (c) => {
    need(c, 'fg_work');
    const b = await json(c); const db = c.env.DB; const room = await loadRoom(db, intOr(c.req.param('id')));
    const round = await one(db, "SELECT * FROM fg_room_rounds WHERE room_id = ? AND status = 'open'", room.id);
    if (!round) fail(400, `ห้อง ${room.code} ไม่มีรอบที่กำลังคัด`);
    const reason = reqStr(b.reason, 'เหตุผลที่ยกเลิก/ปิดรอบ');
    const v = await load(db, round.job_id); const u = c.get('user');
    await commit(c, v.job, [
      db.prepare("UPDATE fg_room_rounds SET status = 'cancelled', ended_by = ?, ended_at = datetime('now'), note = ? WHERE id = ?").bind(u.id, reason, round.id),
      audit(c, v.job.id, 'ยกเลิกรอบคัด', { room: room.code, pallet: round.pallet_tag }, reason),
    ]);
    return c.json({ ok: true });
  });

  // ---------- post-sort baskets, Hold decision, reject destinations, release ----------
  app.post('/api/fg/jobs/:id/checks', async (c) => {
    need(c, 'fg_work');
    const b = await json(c); const db = c.env.DB; const v = await load(db, intOr(c.req.param('id')));
    if (v.job.status !== 'open') fail(400, `งานคัดอยู่ในสถานะ ${v.job.status}`);
    const tag = tagKey(b.pallet_tag); const u = c.get('user');
    if (!v.rows.some((r) => r.pallet_tag === tag)) fail(400, `พาเลท ${tag || '-'} ยังไม่ได้คัดในงานนี้`);
    const checker = String(b.checker_name || '').trim().slice(0, 40);
    if (checker) { // shared room tablet: the QC types their name, which must not be one of the pallet's sorters
      const sorters = new Set(v.rows.filter((r) => r.pallet_tag === tag).flatMap((r) => R.crewNames(JSON.parse(r.crew || 'null'))).map(nameKey));
      if (sorters.has(nameKey(checker))) fail(403, `ผู้สุ่มตรวจ (${checker}) เป็นพนักงานคัดพาเลทนี้ ต้องเป็น QC ที่ไม่ได้คัด (WI-VPR-WH-02)`);
    } else { const err = R.postSortCheckError(u.id, v.rows.map((r) => ({ ...r, pallet_id: r.pallet_tag })), tag); if (err) fail(err.status, err.message); }
    const stack = intOr(b.stack_no); if (!(stack >= 1 && stack <= R.STACKS_PER_PALLET)) fail(400, `หมายเลขตั้งต้องเป็น 1–${R.STACKS_PER_PALLET} (1 พาเลท = 5 ตั้ง)`);
    const cnt = { critical: intOr(b.critical), major: intOr(b.major), minor: intOr(b.minor) };
    if (Object.values(cnt).some((x) => !Number.isInteger(x) || x < 0)) fail(400, 'จำนวน C / Ma / Mi ต้องเป็นจำนวนเต็ม 0 ขึ้นไป');
    const result = R.postSortCheckPass(cnt, !!v.job.strict_mode) ? 'pass' : 'fail';
    const fp = [...new Set((Array.isArray(b.fail_points) ? b.fail_points : []).map(Number))];
    if (fp.some((n) => !R.CHECKPOINTS.some((c) => c.no === n))) fail(400, 'จุดตรวจที่ไม่ผ่านต้องเป็น 1–7');
    if (cnt.critical + cnt.major + cnt.minor > 0 && !fp.length) fail(400, 'พบตำหนิในตะกร้า ระบุจุดตรวจที่พบด้วย (ใบ FO-VPR-WH-02 ข้อ 2.2)');
    const stmts = [db.prepare(`INSERT INTO fg_job_checks (job_id, pallet_tag, stack_no, critical_count, major_count, minor_count, result, fail_points, checked_by, checker_name) VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .bind(v.job.id, tag, stack, cnt.critical, cnt.major, cnt.minor, result, fp.length ? JSON.stringify(fp) : null, u.id, checker || null), audit(c, v.job.id, 'สุ่มตรวจหลังคัด', { pallet: tag, stack_no: stack, ...cnt, result, fail_points: fp, qc: checker || null })];
    if (cnt.critical > 0) {
      const hp = holdPatch(`พบ Critical ${cnt.critical} ชิ้นในตะกร้าสุ่มหลังคัด พาเลท ${tag} ตั้งที่ ${stack} → หยุดคัด Hold ทั้ง Lot แจ้ง Head of Technical ภายใน 1 ชม. (WI-VPR-WH-02 3.2)`);
      stmts.push(patch(db, v.job.id, hp), audit(c, v.job.id, 'Hold ทั้ง Lot', hp, hp.hold_reason));
    }
    await commit(c, v.job, stmts);
    return c.json(await load(db, v.job.id));
  });
  app.post('/api/fg/jobs/:id/hold-decision', async (c) => {
    need(c, 'fg_hold');
    const b = await json(c); const db = c.env.DB; const v = await load(db, intOr(c.req.param('id')));
    if (v.job.status !== 'hold') fail(400, 'งานคัดนี้ไม่ได้อยู่ในสถานะ Hold');
    if (!['PC', 'R'].includes(b.decision)) fail(400, 'เลือกการตัดสิน PC หรือ R');
    const note = reqStr(b.note, 'เหตุผลการตัดสิน');
    await esign(c, b, `ตัดสิน Hold งานคัด ${v.job.product_name} Lot ${v.job.lot_no} = ${b.decision}`);
    const u = c.get('user'); const at = nowIso();
    const p = b.decision === 'PC' ? { status: 'open', strict_mode: 1, hold_decision: 'PC', hold_decided_by: u.id, hold_decided_at: at, hold_decision_note: note }
      : { status: 'rejected', hold_decision: 'R', hold_decided_by: u.id, hold_decided_at: at, hold_decision_note: note };
    await commit(c, v.job, [patch(db, v.job.id, p), audit(c, v.job.id, `ตัดสิน Hold = ${b.decision}`, p, note)]);
    return c.json(await load(db, v.job.id));
  });
  app.post('/api/fg/jobs/:id/disposition', async (c) => {
    need(c, 'fg_sign');
    const b = await json(c); const db = c.env.DB; const v = await load(db, intOr(c.req.param('id')));
    if (!v.rows.length) fail(400, 'ยังไม่มีการคัด');
    if (v.job.dispo_approved_by) fail(400, 'Head of Technical อนุมัติปลายทางแล้ว แก้ไขไม่ได้');
    const e = R.dispositionError(v.rows, b); if (e) fail(400, e);
    const dispo = Object.fromEntries([...R.DISPO.map(([k]) => [k, Number(b[k] || 0)]), ['recipient', b.recipient || null]]);
    const p = { reject_dispo: JSON.stringify(dispo), dispo_by: c.get('user').id, dispo_at: nowIso() };
    await commit(c, v.job, [patch(db, v.job.id, p), audit(c, v.job.id, 'บันทึกปลายทางสินค้าคัดออก', dispo, b.reason)]);
    return c.json(await load(db, v.job.id));
  });
  app.post('/api/fg/jobs/:id/disposition/approve', async (c) => {
    need(c, 'fg_hold');
    const b = await json(c); const db = c.env.DB; const v = await load(db, intOr(c.req.param('id')));
    if (!v.job.reject_dispo) fail(400, 'ยังไม่ได้บันทึกปลายทางสินค้าคัดออก');
    if (v.job.dispo_approved_by) fail(400, 'อนุมัติแล้ว');
    const e = R.dispositionError(v.rows, JSON.parse(v.job.reject_dispo)); if (e) fail(400, `ยอดปลายทางไม่ตรงกับยอดคัดออกปัจจุบัน: ${e}`);
    await esign(c, b, `อนุมัติปลายทางสินค้าคัดออก ${v.job.product_name} Lot ${v.job.lot_no}`);
    const p = { dispo_approved_by: c.get('user').id, dispo_approved_at: nowIso() };
    await commit(c, v.job, [patch(db, v.job.id, p), audit(c, v.job.id, 'อนุมัติปลายทางสินค้าคัดออก', p, b.note)]);
    return c.json(await load(db, v.job.id));
  });
  app.post('/api/fg/jobs/:id/release', async (c) => {
    need(c, 'fg_sign');
    const b = await json(c); const db = c.env.DB; const v = await load(db, intOr(c.req.param('id')));
    if (v.releaseBlockers.length) fail(400, 'ยังปล่อยไม่ได้: ' + v.releaseBlockers.join(' · '));
    await esign(c, b, `ลงนามปล่อย ${v.job.product_name} Lot ${v.job.lot_no} เข้า Q20 (${v.recon.pass} ซอง)`);
    const p = { status: 'released', released_by: c.get('user').id, released_at: nowIso() };
    await commit(c, v.job, [patch(db, v.job.id, p), audit(c, v.job.id, 'ลงนามปล่อยเข้า Q20', { ...p, pass: v.recon.pass, reject: v.recon.reject }, b.note)]);
    return c.json(await load(db, v.job.id));
  });
}
