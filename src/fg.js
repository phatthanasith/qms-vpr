// FG import receiving, stratified sampling, 100% sorting and release (FO-VPR-QC-01 parts A/B, FO-VPR-QC-02).
// Rules live in public/fg-rules.js and are shared with the browser. Every rule is re-checked here.
import * as R from '../public/fg-rules.js';

export const FG_MIGRATION = [
  `CREATE TABLE IF NOT EXISTS fg_lots (
    id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT UNIQUE NOT NULL, version INTEGER NOT NULL DEFAULT 0,
    lot_no TEXT NOT NULL, container_no TEXT NOT NULL, seal_no TEXT NOT NULL, product_name TEXT NOT NULL, product_code TEXT,
    supplier TEXT NOT NULL, mfd TEXT, bbf TEXT,
    packs_per_carton INTEGER NOT NULL, total_cartons INTEGER NOT NULL, cartons_per_pallet INTEGER NOT NULL,
    n_unopened INTEGER NOT NULL, n_opened INTEGER NOT NULL, strict_mode INTEGER NOT NULL DEFAULT 0, strict_reason TEXT,
    container_checks TEXT NOT NULL, container_temp_c REAL, container_note TEXT,
    status TEXT NOT NULL DEFAULT 'receiving', lot_result TEXT, result_reason TEXT, result_signed_by INTEGER, result_signed_at TEXT,
    hold_reason TEXT, hold_decision TEXT, hold_decided_by INTEGER, hold_decided_at TEXT, hold_decision_note TEXT,
    total_stacks INTEGER, released_by INTEGER, released_at TEXT, sample_packs INTEGER, wms_note TEXT,
    created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS fg_pallets (
    id INTEGER PRIMARY KEY AUTOINCREMENT, lot_id INTEGER NOT NULL REFERENCES fg_lots(id), pallet_no INTEGER NOT NULL,
    cartons INTEGER NOT NULL, sample_group INTEGER NOT NULL, layer TEXT NOT NULL,
    plan_unopened INTEGER NOT NULL, plan_opened INTEGER NOT NULL, plan_taste INTEGER NOT NULL DEFAULT 0, cartons_to_pull INTEGER NOT NULL,
    state TEXT NOT NULL DEFAULT 'planned', findings TEXT NOT NULL DEFAULT '[]', tasted_ok INTEGER, note TEXT,
    inspected_by INTEGER, inspected_at TEXT, UNIQUE(lot_id, pallet_no))`,
  `CREATE TABLE IF NOT EXISTS fg_sort_rows (
    id INTEGER PRIMARY KEY AUTOINCREMENT, lot_id INTEGER NOT NULL REFERENCES fg_lots(id), pallet_id INTEGER NOT NULL REFERENCES fg_pallets(id),
    packs_in INTEGER NOT NULL, packs_pass INTEGER NOT NULL, packs_reject INTEGER NOT NULL, reject_codes TEXT NOT NULL DEFAULT '[]',
    sorted_by INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS fg_sort_checks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, lot_id INTEGER NOT NULL REFERENCES fg_lots(id), stack_no INTEGER NOT NULL,
    critical_count INTEGER NOT NULL, major_count INTEGER NOT NULL, minor_count INTEGER NOT NULL, result TEXT NOT NULL,
    checked_by INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  // optimistic row lock: inserting 1 violates the CHECK and rolls the whole batch back
  'CREATE TABLE IF NOT EXISTS fg_guard (x INTEGER CHECK (x = 0))',
  'CREATE INDEX IF NOT EXISTS idx_fg_pallets_lot ON fg_pallets(lot_id)',
  'CREATE INDEX IF NOT EXISTS idx_fg_sort_rows_lot ON fg_sort_rows(lot_id)',
  'CREATE INDEX IF NOT EXISTS idx_fg_sort_checks_lot ON fg_sort_checks(lot_id)',
  'ALTER TABLE users ADD COLUMN email TEXT',
  'ALTER TABLE users ADD COLUMN approved INTEGER NOT NULL DEFAULT 1',
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email)',
  `CREATE TABLE IF NOT EXISTS password_resets (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, code_hash TEXT NOT NULL, salt TEXT NOT NULL,
    expires_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0)`,
  "INSERT OR IGNORE INTO settings (key, value, note) VALUES ('owner_email', 'phatthanasith.th@gmail.com', 'บัญชีเจ้าของระบบ (Head of Technical) — ลดสิทธิ์หรือระงับไม่ได้')",
];

export function registerFg(app, h) {
  const { CAN, ROLES, all, one, run, fail, nowIso, audit, need, esign, intOr, reqStr, hashPassword, nextNo } = h;
  CAN.fg_work = ['QC', 'QCH', 'HOT'];
  CAN.fg_sign = ['QCH', 'HOT'];
  CAN.fg_hold = ['HOT'];
  const json = async (c) => { try { return await c.req.json(); } catch { return {}; } };
  const rand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
  const userLabel = (u) => `${u.name} (${u.role})`;

  async function load(db, id) {
    const lot = await one(db, 'SELECT * FROM fg_lots WHERE id = ?', id);
    if (!lot) fail(404, 'ไม่พบ Lot');
    const pallets = await all(db, 'SELECT * FROM fg_pallets WHERE lot_id = ? ORDER BY pallet_no', id);
    const sortRows = await all(db, 'SELECT * FROM fg_sort_rows WHERE lot_id = ? ORDER BY id', id);
    const checks = await all(db, 'SELECT * FROM fg_sort_checks WHERE lot_id = ? ORDER BY id', id);
    return { lot, pallets, sortRows, checks };
  }
  const auditStmt = (c, lotId, action, detail, reason) => {
    const u = c.get('user');
    return c.env.DB.prepare(`INSERT INTO audit_log (user_id, user_name, entity, entity_id, action, new_json, reason, ip)
      VALUES (?,?,?,?,?,?,?,?)`).bind(u.id, userLabel(u), 'fg_lot', String(lotId), action,
      detail ? JSON.stringify(detail) : null, reason ?? null, c.req.header('cf-connecting-ip') ?? null);
  };
  const patchStmt = (db, table, id, patch) => {
    const keys = Object.keys(patch);
    return db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...keys.map((k) => patch[k]), id);
  };
  // All writes for one lot go through here: one atomic batch guarded by the lot's version (row lock).
  async function commit(c, lot, stmts) {
    const db = c.env.DB;
    try {
      return await db.batch([
        db.prepare('INSERT INTO fg_guard (x) SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM fg_lots WHERE id = ? AND version = ?)').bind(lot.id, lot.version),
        db.prepare('UPDATE fg_lots SET version = version + 1 WHERE id = ?').bind(lot.id),
        ...stmts,
      ]);
    } catch (e) {
      if (/CHECK constraint/i.test(String(e.message))) fail(409, 'มีผู้อื่นบันทึก Lot นี้ในเวลาเดียวกัน กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง');
      throw e;
    }
  }
  const view = (d) => {
    const ev = R.evaluateLot(d.lot, d.pallets);
    return {
      ...d, ev, recon: R.reconcile(d.lot, d.pallets, d.sortRows),
      sortBlockers: R.sortStartBlockers(d.lot, d.pallets),
      releaseBlockers: R.releaseBlockers(d.lot, d.pallets, d.sortRows, d.checks),
      requiredStacks: R.requiredStacks(!!d.lot.strict_mode, d.checks, d.lot.total_stacks),
    };
  };

  // ---------- list & dashboard ----------
  app.get('/api/fg/lots', async (c) => {
    const f = c.req.query('filter') || 'open';
    const where = { open: "status NOT IN ('released','rejected')", hold: "status = 'hold'", released: "status = 'released'", all: '1=1' }[f] || '1=1';
    const lots = await all(c.env.DB, `SELECT l.*, (SELECT COUNT(*) FROM fg_pallets p WHERE p.lot_id = l.id) pallet_count,
      (SELECT COUNT(*) FROM fg_pallets p WHERE p.lot_id = l.id AND p.state = 'planned') pending_count
      FROM fg_lots l WHERE ${where} ORDER BY l.id DESC LIMIT 300`);
    const s = await one(c.env.DB, `SELECT SUM(status = 'hold') hold, SUM(lot_result = 'PC' AND result_signed_by IS NULL AND status != 'hold') pc_unsigned,
      SUM(status = 'receiving') receiving, SUM(status = 'sorting') sorting FROM fg_lots`);
    const rows = await all(c.env.DB, "SELECT findings FROM fg_pallets WHERE state = 'inspected' AND inspected_at >= datetime('now', '-90 days')");
    const top = {};
    for (const r of rows) for (const x of JSON.parse(r.findings || '[]')) top[x.code] = (top[x.code] || 0) + x.qty;
    const topDefects = Object.entries(top).map(([code, qty]) => ({ code, qty, sev: R.DEFECT[code]?.sev })).sort((a, b) => b.qty - a.qty).slice(0, 12);
    return c.json({ lots, summary: { hold: s.hold || 0, pcUnsigned: s.pc_unsigned || 0, receiving: s.receiving || 0, sorting: s.sorting || 0 }, topDefects });
  });

  // ---------- step 1: container check, create lot and sampling plan ----------
  app.post('/api/fg/lots', async (c) => {
    need(c, 'fg_work');
    const b = await json(c);
    const req = { container_no: 'เลขตู้', seal_no: 'เลขซีล', lot_no: 'เลข Lot', supplier: 'ผู้ผลิต', product_name: 'ชื่อสินค้า' };
    const v = {}; for (const k of Object.keys(req)) v[k] = reqStr(b[k], req[k]);
    const ppc = intOr(b.packs_per_carton), tc = intOr(b.total_cartons), cpp = intOr(b.cartons_per_pallet);
    let plan; try { plan = R.buildPlan({ totalCartons: tc, packsPerCarton: ppc, cartonsPerPallet: cpp }, rand); } catch (e) { fail(400, e.message); }
    if (plan.palletCount > 500) fail(400, 'จำนวนพาเลทเกิน 500 ตรวจสอบจำนวนลังอีกครั้ง');
    const checks = {}; for (const k of R.CONTAINER_CHECKS) checks[k.key] = b.checks?.[k.key] === true ? true : b.checks?.[k.key] === false ? false : undefined;
    let out; try { out = R.containerOutcome(checks); } catch (e) { fail(400, e.message); }
    const strict = b.strict_mode || out.strict ? 1 : 0;
    const temp = b.container_temp_c === '' || b.container_temp_c == null ? null : Number(b.container_temp_c);
    if (temp !== null && !Number.isFinite(temp)) fail(400, 'อุณหภูมิไม่ถูกต้อง');
    const uid = crypto.randomUUID(); const u = c.get('user'); const db = c.env.DB;
    const lotSel = '(SELECT id FROM fg_lots WHERE uid = ?)';
    const stmts = [db.prepare(`INSERT INTO fg_lots (uid, lot_no, container_no, seal_no, product_name, product_code, supplier, mfd, bbf,
      packs_per_carton, total_cartons, cartons_per_pallet, n_unopened, n_opened, strict_mode, strict_reason, container_checks, container_temp_c,
      container_note, status, lot_result, hold_reason, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(
      uid, v.lot_no.toUpperCase(), v.container_no.toUpperCase(), v.seal_no, v.product_name, b.product_code || null, v.supplier,
      b.mfd || null, b.bbf || null, ppc, tc, cpp, plan.nUnopened, plan.nOpened, strict,
      out.strictReason || (b.strict_mode ? 'เลือกตรวจแบบเข้มงวด' : null), JSON.stringify(checks), temp, b.container_note || null,
      out.hold ? 'hold' : 'receiving', out.hold ? 'H' : null, out.reason, u.id)];
    for (const p of plan.pallets) {
      stmts.push(db.prepare(`INSERT INTO fg_pallets (lot_id, pallet_no, cartons, sample_group, layer, plan_unopened, plan_opened, plan_taste, cartons_to_pull)
        VALUES (${lotSel},?,?,?,?,?,?,?,?)`).bind(uid, p.pallet_no, p.cartons, p.sample_group, p.layer, p.plan_unopened, p.plan_opened, p.plan_taste, p.cartons_to_pull));
    }
    const aud = (action, detail, reason) => db.prepare(`INSERT INTO audit_log (user_id, user_name, entity, entity_id, action, new_json, reason, ip)
      VALUES (?,?,'fg_lot',CAST(${lotSel} AS TEXT),?,?,?,?)`).bind(u.id, userLabel(u), uid, action, JSON.stringify(detail), reason ?? null, c.req.header('cf-connecting-ip') ?? null);
    stmts.push(aud('ตรวจตู้', { container_no: v.container_no, seal_no: v.seal_no, checks, temp, strict: !!strict }, out.reason || out.strictReason));
    stmts.push(aud('สร้างแผนการสุ่ม', { size: plan.size, pallets: plan.palletCount, last_cartons: plan.lastCartons, n_unopened: plan.nUnopened, n_opened: plan.nOpened, re: plan.re }));
    await db.batch(stmts);
    const lot = await one(db, 'SELECT * FROM fg_lots WHERE uid = ?', uid);
    return c.json(view(await load(db, lot.id)));
  });

  app.get('/api/fg/lots/:id', async (c) => {
    const d = await load(c.env.DB, intOr(c.req.param('id')));
    const history = await all(c.env.DB, "SELECT id, ts, user_id, user_name, action, new_json, reason FROM audit_log WHERE entity = 'fg_lot' AND entity_id = ? ORDER BY id", String(d.lot.id));
    const ids = new Set([d.lot.created_by, d.lot.result_signed_by, d.lot.hold_decided_by, d.lot.released_by,
      ...d.pallets.map((p) => p.inspected_by), ...d.sortRows.map((r) => r.sorted_by), ...d.checks.map((x) => x.checked_by)].filter(Boolean));
    const users = ids.size ? await all(c.env.DB, `SELECT id, name, role FROM users WHERE id IN (${[...ids].map(() => '?').join(',')})`, ...ids) : [];
    return c.json({ ...view(d), history, users: Object.fromEntries(users.map((x) => [x.id, x.name])) });
  });

  // ---------- steps 2-4: per-pallet sampling ----------
  app.post('/api/fg/lots/:id/pallets/:pid/inspect', async (c) => {
    need(c, 'fg_work');
    const b = await json(c); const db = c.env.DB;
    const d = await load(db, intOr(c.req.param('id')));
    const pallet = d.pallets.find((p) => p.id === intOr(c.req.param('pid')));
    const err = R.palletSaveError(d.lot, pallet); if (err) fail(err.status, err.message);
    let findings; try { findings = R.validateFindings(pallet, b.findings || []); } catch (e) { fail(400, e.message); }
    const before = R.evaluateLot(d.lot, d.pallets);
    let tasted = null;
    if (R.tastingAllowed(pallet, findings, before.hasCritical)) {
      if (b.tasted_ok !== true && b.tasted_ok !== false && b.tasted_ok !== 1 && b.tasted_ok !== 0) fail(400, 'พาเลทนี้อยู่ในแผนชิม กรุณาเลือกผลชิม ปกติ หรือ ผิดปกติ');
      tasted = b.tasted_ok === true || b.tasted_ok === 1 ? 1 : 0;
    }
    const u = c.get('user'); const at = nowIso();
    const saved = { ...pallet, state: 'inspected', findings: JSON.stringify(findings), tasted_ok: tasted, note: b.note || null, inspected_by: u.id, inspected_at: at };
    const after = d.pallets.map((p) => (p.id === pallet.id ? saved : p));
    const { patch, ev } = R.lotAfterPalletSave(d.lot, d.pallets, after);
    const stmts = [
      db.prepare(`UPDATE fg_pallets SET state = 'inspected', findings = ?, tasted_ok = ?, note = ?, inspected_by = ?, inspected_at = ?
        WHERE id = ? AND state = 'planned'`).bind(saved.findings, tasted, saved.note, u.id, at, pallet.id),
      auditStmt(c, d.lot.id, 'สุ่มตรวจพาเลท', { pallet_no: pallet.pallet_no, findings, tasted_ok: tasted, note: saved.note }),
    ];
    if (Object.keys(patch).length) {
      stmts.push(patchStmt(db, 'fg_lots', d.lot.id, patch));
      const action = patch.status === 'hold' ? 'Hold ทั้ง Lot' : patch.lot_result ? `ตัดสินทั้ง Lot = ${patch.lot_result}` : 'ปรับเหตุผล Hold';
      stmts.push(auditStmt(c, d.lot.id, action, { ...patch, counts: ev.counts, re: ev.re }, patch.hold_reason || patch.result_reason));
    }
    const res = await commit(c, d.lot, stmts);
    if (!res[2].meta.changes) fail(409, R.WI_NO_RESAVE);
    return c.json(view(await load(db, d.lot.id)));
  });

  // ---------- PC signature (QC lead) ----------
  app.post('/api/fg/lots/:id/sign-pc', async (c) => {
    need(c, 'fg_sign');
    const b = await json(c); const d = await load(c.env.DB, intOr(c.req.param('id')));
    if (d.lot.lot_result !== 'PC' || d.lot.result_signed_by) fail(400, 'Lot นี้ไม่มีผล PC ที่รอลงนาม');
    if (d.lot.status === 'hold') fail(400, 'Lot ถูก Hold อยู่');
    await esign(c, b, `ลงนามผล PC Lot ${d.lot.lot_no}`);
    const patch = { result_signed_by: c.get('user').id, result_signed_at: nowIso(), strict_mode: 1 };
    await commit(c, d.lot, [patchStmt(c.env.DB, 'fg_lots', d.lot.id, patch), auditStmt(c, d.lot.id, 'ลงนามผล PC', patch, b.note)]);
    return c.json(view(await load(c.env.DB, d.lot.id)));
  });

  // ---------- Hold decision (Head of Technical only) ----------
  app.post('/api/fg/lots/:id/hold-decision', async (c) => {
    need(c, 'fg_hold');
    const b = await json(c); const d = await load(c.env.DB, intOr(c.req.param('id')));
    if (d.lot.status !== 'hold') fail(400, 'Lot นี้ไม่ได้อยู่ในสถานะ Hold');
    if (!['PC', 'R'].includes(b.decision)) fail(400, 'เลือกการตัดสิน PC หรือ R');
    const note = reqStr(b.note, 'เหตุผลการตัดสิน');
    await esign(c, b, `ตัดสิน Hold Lot ${d.lot.lot_no} = ${b.decision}`);
    const u = c.get('user'); const at = nowIso();
    const patch = b.decision === 'PC'
      ? { status: d.sortRows.length ? 'sorting' : 'receiving', lot_result: 'PC', result_signed_by: u.id, result_signed_at: at, strict_mode: 1,
        hold_decision: 'PC', hold_decided_by: u.id, hold_decided_at: at, hold_decision_note: note, result_reason: 'Head of Technical ตัดสิน PC จาก Hold' }
      : { status: 'rejected', lot_result: 'R', hold_decision: 'R', hold_decided_by: u.id, hold_decided_at: at, hold_decision_note: note };
    await commit(c, d.lot, [patchStmt(c.env.DB, 'fg_lots', d.lot.id, patch), auditStmt(c, d.lot.id, `ตัดสิน Hold = ${b.decision}`, patch, note)]);
    return c.json(view(await load(c.env.DB, d.lot.id)));
  });

  // ---------- steps 5-6: 100% sorting and post-sort checks ----------
  app.post('/api/fg/lots/:id/sort-rows', async (c) => {
    need(c, 'fg_work');
    const b = await json(c); const db = c.env.DB; const d = await load(db, intOr(c.req.param('id')));
    const blockers = R.sortStartBlockers(d.lot, d.pallets);
    if (blockers.length) fail(400, 'ยังเริ่มคัดไม่ได้: ' + blockers.join(' · '));
    const pallet = d.pallets.find((p) => p.id === intOr(b.pallet_id));
    if (!pallet) fail(400, 'เลือกพาเลทที่ดึงมาคัด');
    const codes = (Array.isArray(b.reject_codes) ? b.reject_codes : []).map((x) => ({ code: String(x.code), qty: Number(x.qty) }));
    for (const x of codes) {
      if (!R.DEFECT[x.code]) fail(400, `รหัสตำหนิ ${x.code} ไม่อยู่ในบัตรรหัส SD-VPR-QC-01`);
      if (!Number.isInteger(x.qty) || x.qty < 1) fail(400, `จำนวนของ ${x.code} ต้องเป็นจำนวนเต็มมากกว่า 0`);
    }
    const pass = Number(b.packs_pass);
    if (!Number.isInteger(pass) || pass < 0) fail(400, 'จำนวนซองที่ผ่านต้องเป็นจำนวนเต็ม 0 ขึ้นไป');
    const reject = codes.reduce((a, x) => a + x.qty, 0); const packsIn = pass + reject;
    if (packsIn < 1) fail(400, 'ยังไม่มีจำนวนที่คัด');
    const left = R.sortableLeft(d.lot, pallet, d.sortRows);
    if (packsIn > left) fail(400, `พาเลท ${pallet.pallet_no} คัดได้อีก ${left} ซอง (บันทึก ${packsIn} ซอง เกิน)`);
    const u = c.get('user');
    const stmts = [db.prepare(`INSERT INTO fg_sort_rows (lot_id, pallet_id, packs_in, packs_pass, packs_reject, reject_codes, sorted_by)
      VALUES (?,?,?,?,?,?,?)`).bind(d.lot.id, pallet.id, packsIn, pass, reject, JSON.stringify(codes), u.id),
      auditStmt(c, d.lot.id, 'บันทึกการคัด', { pallet_no: pallet.pallet_no, packs_in: packsIn, pass, reject, codes })];
    if (d.lot.status === 'receiving') stmts.push(patchStmt(db, 'fg_lots', d.lot.id, { status: 'sorting' }), auditStmt(c, d.lot.id, 'เริ่มคัด 100%', { status: 'sorting' }));
    await commit(c, d.lot, stmts);
    return c.json(view(await load(db, d.lot.id)));
  });
  app.put('/api/fg/lots/:id/stacks', async (c) => {
    need(c, 'fg_work');
    const b = await json(c); const d = await load(c.env.DB, intOr(c.req.param('id')));
    if (['released', 'rejected'].includes(d.lot.status)) fail(400, 'Lot ปิดแล้ว');
    const n = intOr(b.total_stacks); if (!(n >= 1 && n <= 500)) fail(400, 'จำนวนตั้งต้องเป็น 1–500');
    await commit(c, d.lot, [patchStmt(c.env.DB, 'fg_lots', d.lot.id, { total_stacks: n }), auditStmt(c, d.lot.id, 'ระบุจำนวนตั้งที่คัดแล้ว', { total_stacks: n })]);
    return c.json(view(await load(c.env.DB, d.lot.id)));
  });
  app.post('/api/fg/lots/:id/sort-checks', async (c) => {
    need(c, 'fg_work');
    const b = await json(c); const db = c.env.DB; const d = await load(db, intOr(c.req.param('id')));
    if (['hold', 'rejected', 'released'].includes(d.lot.status)) fail(400, `Lot อยู่ในสถานะ ${d.lot.status}`);
    if (!d.sortRows.length) fail(400, 'ยังไม่มีการคัด');
    const u = c.get('user');
    const err = R.postSortCheckError(u.id, d.sortRows); if (err) fail(err.status, err.message);
    const stack = intOr(b.stack_no); if (!(stack >= 1 && stack <= 500)) fail(400, 'หมายเลขตั้งไม่ถูกต้อง');
    const cnt = { critical: intOr(b.critical), major: intOr(b.major), minor: intOr(b.minor) };
    if (Object.values(cnt).some((x) => !Number.isInteger(x) || x < 0)) fail(400, 'จำนวน C / Ma / Mi ต้องเป็นจำนวนเต็ม 0 ขึ้นไป');
    const result = R.postSortCheckPass(cnt, !!d.lot.strict_mode) ? 'pass' : 'fail';
    await commit(c, d.lot, [db.prepare(`INSERT INTO fg_sort_checks (lot_id, stack_no, critical_count, major_count, minor_count, result, checked_by)
      VALUES (?,?,?,?,?,?,?)`).bind(d.lot.id, stack, cnt.critical, cnt.major, cnt.minor, result, u.id),
      auditStmt(c, d.lot.id, 'สุ่มตรวจหลังคัด', { stack_no: stack, ...cnt, result })]);
    return c.json(view(await load(db, d.lot.id)));
  });

  // ---------- steps 7-8: reconcile and release to Q20 (QC lead and above) ----------
  app.post('/api/fg/lots/:id/release', async (c) => {
    need(c, 'fg_sign');
    const b = await json(c); const db = c.env.DB; const d = await load(db, intOr(c.req.param('id')));
    const blockers = R.releaseBlockers(d.lot, d.pallets, d.sortRows, d.checks);
    if (blockers.length) fail(400, 'ยังปล่อยไม่ได้: ' + blockers.join(' · '));
    await esign(c, b, `ลงนามปล่อย Lot ${d.lot.lot_no} เข้า Q20`);
    const u = c.get('user'); const rec = R.reconcile(d.lot, d.pallets, d.sortRows);
    const stmts = [];
    // hand the released stock to the warehouse register (dispatch, FEFO, traceability) when the SKU and BBF are known
    let wms = 'ไม่ได้ส่งเข้าทะเบียนคลัง: ไม่พบรหัสสินค้าในข้อมูลหลัก SKU หรือไม่มี BBF';
    const sku = d.lot.product_code && await one(db, 'SELECT id FROM skus WHERE code = ?', d.lot.product_code);
    if (sku && d.lot.bbf) {
      stmts.push(db.prepare('INSERT OR IGNORE INTO lots (sku_id, lot_no, mfg_date, exp_date, created_by) VALUES (?,?,?,?,?)')
        .bind(sku.id, d.lot.lot_no, d.lot.mfd, d.lot.bbf, u.id));
      const nos = [];
      for (const p of d.pallets) {
        const rows = d.sortRows.filter((r) => r.pallet_id === p.id);
        const pass = rows.reduce((a, r) => a + r.packs_pass, 0), rej = rows.reduce((a, r) => a + r.packs_reject, 0);
        if (!pass && !rej) continue;
        const no = await nextNo(db, 'PL'); nos.push(no);
        stmts.push(db.prepare(`INSERT INTO pallets (pallet_no, lot_id, qty_received, qty_available, qty_rejected, location, status, created_by)
          VALUES (?, (SELECT id FROM lots WHERE sku_id = ? AND lot_no = ?), ?, ?, ?, 'Q20', ?, ?)`)
          .bind(no, sku.id, d.lot.lot_no, pass + rej, pass, rej, pass ? 'RELEASED' : 'REJECTED', u.id));
      }
      wms = `ส่งเข้าทะเบียนคลัง Q20 แล้ว ${nos.length} พาเลท (${nos[0] || ''}${nos.length > 1 ? ' – ' + nos[nos.length - 1] : ''})`;
    }
    const patch = { status: 'released', released_by: u.id, released_at: nowIso(), sample_packs: rec.sample, wms_note: wms };
    stmts.unshift(patchStmt(db, 'fg_lots', d.lot.id, patch));
    stmts.push(auditStmt(c, d.lot.id, 'ลงนามปล่อยเข้า Q20', { ...patch, recon: rec }, b.note));
    await commit(c, d.lot, stmts);
    return c.json(view(await load(db, d.lot.id)));
  });

  // ---------- self-registration, approval and password reset ----------
  const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
  app.post('/api/register', async (c) => {
    const b = await json(c);
    const email = reqStr(b.email, 'อีเมล').toLowerCase();
    if (!emailOk(email)) fail(400, 'อีเมลไม่ถูกต้อง');
    if (!b.password || b.password.length < 8) fail(400, 'รหัสผ่านอย่างน้อย 8 ตัวอักษร');
    const exists = await one(c.env.DB, 'SELECT id FROM users WHERE username = ? OR email = ?', email, email);
    if (exists) fail(400, 'อีเมลนี้ลงทะเบียนแล้ว');
    const { hash, salt } = await hashPassword(b.password);
    const row = await one(c.env.DB, `INSERT INTO users (username, email, name, role, pw_hash, salt, active, approved)
      VALUES (?,?,?,'STAFF',?,?,0,0) RETURNING id, username, name`, email, email, reqStr(b.name, 'ชื่อ-สกุล'), hash, salt);
    await run(c.env.DB, `INSERT INTO audit_log (user_id, user_name, entity, entity_id, action, new_json) VALUES (?,?,?,?,?,?)`,
      row.id, `${row.name} (STAFF)`, 'users', String(row.id), 'REGISTER', JSON.stringify({ email, approved: 0 }));
    return c.json({ ok: true, message: 'ลงทะเบียนแล้ว บัญชีอยู่ในสถานะ "รออนุมัติ" จนกว่า Head of Technical จะอนุมัติและกำหนดสิทธิ์' });
  });
  app.post('/api/users/:id/approve', async (c) => {
    need(c, 'fg_hold');
    const b = await json(c); const id = intOr(c.req.param('id'));
    if (id === c.get('user').id) fail(400, 'อนุมัติหรือเปลี่ยนสิทธิ์ของตัวเองไม่ได้');
    if (!ROLES[b.role]) fail(400, 'เลือกตำแหน่ง');
    const target = await one(c.env.DB, 'SELECT * FROM users WHERE id = ?', id); if (!target) fail(404, 'ไม่พบผู้ใช้');
    await run(c.env.DB, 'UPDATE users SET approved = 1, active = 1, role = ? WHERE id = ?', b.role, id);
    await audit(c, 'users', id, 'APPROVE', { role: target.role, approved: target.approved }, { role: b.role, approved: 1 }, b.reason);
    return c.json({ ok: true });
  });

  const RESET_MINUTES = 15;
  app.post('/api/forgot', async (c) => {
    const b = await json(c); const email = String(b.email || '').trim().toLowerCase();
    const generic = { ok: true, message: 'ถ้าอีเมลนี้มีในระบบ จะได้รับรหัสยืนยัน 6 หลักทางอีเมลภายในไม่กี่นาที (ใช้ได้ 15 นาที)' };
    if (!c.env.RESEND_API_KEY || !c.env.MAIL_FROM) {
      return c.json({ ok: false, message: 'ระบบยังไม่ได้ตั้งค่าการส่งอีเมล กรุณาติดต่อ Head of Technical เพื่อรีเซ็ตรหัสผ่าน' });
    }
    const u = emailOk(email) && await one(c.env.DB, 'SELECT * FROM users WHERE (email = ? OR username = ?) AND active = 1', email, email);
    if (!u) return c.json(generic);
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
    const { hash, salt } = await hashPassword(code);
    const exp = new Date(Date.now() + RESET_MINUTES * 60000).toISOString();
    await run(c.env.DB, 'UPDATE password_resets SET used = 1 WHERE user_id = ?', u.id);
    await run(c.env.DB, 'INSERT INTO password_resets (user_id, code_hash, salt, expires_at) VALUES (?,?,?,?)', u.id, hash, salt, exp);
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { authorization: `Bearer ${c.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: c.env.MAIL_FROM, to: [u.email || email], subject: 'QMS-VPR รหัสยืนยันการตั้งรหัสผ่านใหม่',
        text: `รหัสยืนยันของคุณคือ ${code}\nใช้ได้ภายใน ${RESET_MINUTES} นาที หากคุณไม่ได้ขอ ให้เพิกเฉยอีเมลนี้` }),
    });
    if (!r.ok) console.error('reset mail failed', r.status, await r.text());
    return c.json(generic);
  });
  app.post('/api/reset', async (c) => {
    const b = await json(c); const email = String(b.email || '').trim().toLowerCase();
    if (!b.new_password || b.new_password.length < 8) fail(400, 'รหัสผ่านอย่างน้อย 8 ตัวอักษร');
    const bad = () => fail(400, 'รหัสยืนยันไม่ถูกต้องหรือหมดอายุ');
    const u = await one(c.env.DB, 'SELECT * FROM users WHERE (email = ? OR username = ?) AND active = 1', email, email); if (!u) bad();
    const r = await one(c.env.DB, 'SELECT * FROM password_resets WHERE user_id = ? AND used = 0 AND expires_at > ? ORDER BY id DESC', u.id, new Date().toISOString());
    if (!r || r.attempts >= 5) bad();
    const { hash } = await hashPassword(String(b.code || ''), r.salt);
    if (hash !== r.code_hash) { await run(c.env.DB, 'UPDATE password_resets SET attempts = attempts + 1 WHERE id = ?', r.id); bad(); }
    const np = await hashPassword(b.new_password);
    await run(c.env.DB, 'UPDATE password_resets SET used = 1 WHERE id = ?', r.id);
    await run(c.env.DB, 'UPDATE users SET pw_hash = ?, salt = ? WHERE id = ?', np.hash, np.salt, u.id);
    await run(c.env.DB, 'DELETE FROM sessions WHERE user_id = ?', u.id);
    await run(c.env.DB, `INSERT INTO audit_log (user_id, user_name, entity, entity_id, action, new_json) VALUES (?,?,?,?,?,?)`,
      u.id, `${u.name} (${u.role})`, 'users', String(u.id), 'PASSWORD_RESET', JSON.stringify({ via: 'email code' }));
    return c.json({ ok: true });
  });
}
