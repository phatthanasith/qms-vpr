// FG import receiving, stratified sampling, 100% sorting and release (FO-VPR-WH-01 parts A/B, FO-VPR-WH-02).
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
  "ALTER TABLE users ADD COLUMN dept TEXT",
  // existing accounts: department from their position
  `UPDATE users SET dept = CASE role WHEN 'TOP' THEN 'ADM' WHEN 'HOT' THEN 'QA' WHEN 'DCC' THEN 'QA' WHEN 'AUDITOR' THEN 'QA'
    WHEN 'QCH' THEN 'QC' WHEN 'QC' THEN 'QC' WHEN 'RA' THEN 'QA' WHEN 'NPD' THEN 'RD' WHEN 'WH' THEN 'WH' WHEN 'PU' THEN 'PUR'
    WHEN 'HR' THEN 'HR' WHEN 'SALES' THEN 'MK' WHEN 'EXT' THEN 'EXT' ELSE NULL END WHERE dept IS NULL`,
];

// v5: Rev.00 controlled documents (SOP-VPR-WH-01, WI-VPR-WH-01/02, FO-VPR-WH-01/02 paper forms)
export const FG_V5 = [
  'ALTER TABLE fg_lots ADD COLUMN container_info TEXT',
  'ALTER TABLE fg_lots ADD COLUMN shelf_check TEXT',
  'ALTER TABLE fg_lots ADD COLUMN reject_dispo TEXT',
  'ALTER TABLE fg_lots ADD COLUMN dispo_by INTEGER',
  'ALTER TABLE fg_lots ADD COLUMN dispo_at TEXT',
  'ALTER TABLE fg_lots ADD COLUMN dispo_approved_by INTEGER',
  'ALTER TABLE fg_lots ADD COLUMN dispo_approved_at TEXT',
  'ALTER TABLE fg_sort_checks ADD COLUMN pallet_id INTEGER',
  'ALTER TABLE fg_sort_rows ADD COLUMN started TEXT',
  'ALTER TABLE fg_sort_rows ADD COLUMN finished TEXT',
  // WI-VPR-WH-01 step 4: remaining shelf life at receipt >= 2/3 (replaces the assumed 50 %)
  `UPDATE settings SET value = '66.7', note = 'อายุคงเหลือขั้นต่ำตอนตรวจรับ (OPRP-2) % ของอายุสินค้า — WI-VPR-WH-01: ≥ 2/3 (ค่าเสนอ รอยืนยันกับ 7-Eleven)'
    WHERE key = 'receiving_min_remaining_pct' AND value = '50'`,
];

// v7: one container check (part A) for many FG items / lots; 100% sorting recorded per working day
export const FG_V7 = [
  `CREATE TABLE IF NOT EXISTS fg_containers (
    id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT UNIQUE NOT NULL, container_no TEXT NOT NULL, seal_no TEXT NOT NULL, supplier TEXT NOT NULL,
    received_on TEXT, info TEXT, checks TEXT NOT NULL, temp_c REAL, note TEXT, strict_mode INTEGER NOT NULL DEFAULT 0, strict_reason TEXT,
    hold_reason TEXT, created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  'ALTER TABLE fg_lots ADD COLUMN container_id INTEGER REFERENCES fg_containers(id)',
  'ALTER TABLE fg_sort_rows ADD COLUMN work_date TEXT',
  'CREATE INDEX IF NOT EXISTS idx_fg_lots_container ON fg_lots(container_id)',
  // existing lots: one container per container number, header copied from its first lot
  `INSERT INTO fg_containers (uid, container_no, seal_no, supplier, received_on, info, checks, temp_c, note, strict_mode, strict_reason, hold_reason, created_by, created_at)
    SELECT lower(hex(randomblob(16))), l.container_no, l.seal_no, l.supplier, json_extract(l.container_info, '$.received_on'), l.container_info, l.container_checks,
      l.container_temp_c, l.container_note, l.strict_mode, l.strict_reason, NULL, l.created_by, l.created_at
    FROM fg_lots l WHERE l.container_id IS NULL AND l.id IN (SELECT MIN(id) FROM fg_lots WHERE container_id IS NULL GROUP BY container_no)`,
  `UPDATE fg_lots SET container_id = (SELECT MIN(c.id) FROM fg_containers c WHERE c.container_no = fg_lots.container_no) WHERE container_id IS NULL`,
  "UPDATE fg_sort_rows SET work_date = date(created_at, '+7 hours') WHERE work_date IS NULL",
];

// v8: sorting rooms (V1–V8) — 1 room sorts 1 pallet per round; a lot can be sorted in several rooms at once
export const FG_V8 = [
  `CREATE TABLE IF NOT EXISTS fg_rooms (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE NOT NULL, name TEXT,
    active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `INSERT OR IGNORE INTO fg_rooms (code, name, sort_order) VALUES ('V${n}', 'ห้องคัด V${n}', ${n})`),
  `CREATE TABLE IF NOT EXISTS fg_room_rounds (id INTEGER PRIMARY KEY AUTOINCREMENT, room_id INTEGER NOT NULL REFERENCES fg_rooms(id),
    lot_id INTEGER NOT NULL REFERENCES fg_lots(id), pallet_id INTEGER NOT NULL REFERENCES fg_pallets(id), status TEXT NOT NULL DEFAULT 'open',
    cleared INTEGER NOT NULL DEFAULT 0, started_by INTEGER, started_at TEXT NOT NULL DEFAULT (datetime('now')), ended_by INTEGER, ended_at TEXT,
    sort_row_id INTEGER, note TEXT)`,
  "CREATE UNIQUE INDEX IF NOT EXISTS ux_fg_round_room_open ON fg_room_rounds(room_id) WHERE status = 'open'",
  "CREATE UNIQUE INDEX IF NOT EXISTS ux_fg_round_pallet_open ON fg_room_rounds(pallet_id) WHERE status = 'open'",
  'CREATE INDEX IF NOT EXISTS idx_fg_round_lot ON fg_room_rounds(lot_id)',
  'ALTER TABLE fg_sort_rows ADD COLUMN room_id INTEGER REFERENCES fg_rooms(id)',
];

export function registerFg(app, h) {
  const { CAN, all, one, fail, nowIso, need, esign, intOr, reqStr, nextNo } = h;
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
    const sortRows = await all(db, 'SELECT r.*, m.code room_code FROM fg_sort_rows r LEFT JOIN fg_rooms m ON m.id = r.room_id WHERE r.lot_id = ? ORDER BY r.id', id);
    const checks = await all(db, 'SELECT * FROM fg_sort_checks WHERE lot_id = ? ORDER BY id', id);
    const openRounds = await all(db, `SELECT o.id, o.room_id, o.pallet_id, o.started_at, o.started_by, m.code room_code FROM fg_room_rounds o
      JOIN fg_rooms m ON m.id = o.room_id WHERE o.lot_id = ? AND o.status = 'open' ORDER BY m.sort_order`, id);
    return { lot, pallets, sortRows, checks, openRounds };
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
      releaseBlockers: [...R.releaseBlockers(d.lot, d.pallets, d.sortRows, d.checks),
        ...(d.openRounds?.length ? [`ยังมีรอบคัดค้างที่ห้อง ${d.openRounds.map((o) => o.room_code).join(', ')}`] : [])],
      postSort: R.postSortStatus(d.lot, d.pallets, d.sortRows, d.checks),
      rejectsByCode: R.rejectsByCode(d.sortRows),
      progress: R.sortProgress(d.lot, d.pallets, d.sortRows),
    };
  };
  const minRemainingPct = async (db) => {
    const r = await one(db, "SELECT value FROM settings WHERE key = 'receiving_min_remaining_pct'");
    const v = parseFloat(r?.value); return Number.isFinite(v) ? v : R.DEFAULT_MIN_REMAINING_PCT;
  };
  app.get('/api/fg/config', async (c) => c.json({ minRemainingPct: await minRemainingPct(c.env.DB) }));
  // Hold the whole lot for a Critical found while sorting or in a post-sort basket (WI-VPR-WH-02 3.2, SOP 7.7)
  const holdPatch = (reason) => ({ status: 'hold', lot_result: 'H', hold_reason: reason, hold_decision: null });

  const lotListSql = `SELECT l.*, (SELECT COUNT(*) FROM fg_pallets p WHERE p.lot_id = l.id) pallet_count,
    (SELECT COUNT(*) FROM fg_pallets p WHERE p.lot_id = l.id AND p.state = 'planned') pending_count,
    (SELECT COALESCE(SUM(packs_in), 0) FROM fg_sort_rows r WHERE r.lot_id = l.id) sorted_packs,
    (SELECT MAX(work_date) FROM fg_sort_rows r WHERE r.lot_id = l.id) last_sort_date FROM fg_lots l`;
  // ---------- list & dashboard ----------
  app.get('/api/fg/lots', async (c) => {
    const f = c.req.query('filter') || 'open';
    // sort = queue of the sorting module: every pallet sampled, result P or signed PC, not yet released
    const SORTQ = `status IN ('receiving','sorting') AND lot_result IN ('P','PC') AND (lot_result = 'P' OR result_signed_by IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM fg_pallets p WHERE p.lot_id = l.id AND p.state = 'planned')`;
    const where = { open: "status NOT IN ('released','rejected')", hold: "status = 'hold'", released: "status = 'released'", sort: SORTQ, all: '1=1' }[f] || '1=1';
    const cont = (c.req.query('container') || '').trim().toUpperCase();
    const cid = intOr(c.req.query('container_id'), null);
    const lots = await all(c.env.DB, `${lotListSql} WHERE ${cid ? 'container_id = ?' : cont ? 'container_no = ?' : where} ORDER BY l.id ${cid || cont ? 'ASC' : 'DESC'} LIMIT 300`,
      ...(cid ? [cid] : cont ? [cont] : []));
    const s = await one(c.env.DB, `SELECT SUM(status = 'hold') hold, SUM(lot_result = 'PC' AND result_signed_by IS NULL AND status != 'hold') pc_unsigned,
      SUM(status = 'receiving') receiving, SUM(status = 'sorting') sorting,
      SUM(status IN ('receiving','sorting') AND lot_result IN ('P','PC') AND (lot_result = 'P' OR result_signed_by IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM fg_pallets p WHERE p.lot_id = fg_lots.id AND p.state = 'planned')) sort_queue FROM fg_lots`);
    const rows = await all(c.env.DB, "SELECT findings FROM fg_pallets WHERE state = 'inspected' AND inspected_at >= datetime('now', '-90 days')");
    const top = {};
    for (const r of rows) for (const x of JSON.parse(r.findings || '[]')) top[x.code] = (top[x.code] || 0) + x.qty;
    const topDefects = Object.entries(top).map(([code, qty]) => ({ code, qty, sev: R.DEFECT[code]?.sev })).sort((a, b) => b.qty - a.qty).slice(0, 12);
    return c.json({ lots, summary: { hold: s.hold || 0, pcUnsigned: s.pc_unsigned || 0, receiving: s.receiving || 0, sorting: s.sorting || 0, sortQueue: s.sort_queue || 0 }, topDefects });
  });

  // ---------- step 1: container check (part A header, once per container) ----------
  const parseChecks = (src, list) => {
    const out = {};
    for (const k of list) { const x = src?.[k.key]; out[k.key] = x === true ? true : x === false ? false : k.na && x === 'na' ? 'na' : undefined; }
    return out;
  };
  // validated container header + statement; uid lets later statements in the same batch refer to it
  function containerDraft(c, b) {
    const req = { container_no: 'เลขตู้', seal_no: 'เลขซีล', supplier: 'ผู้ผลิต' };
    const v = {}; for (const k of Object.keys(req)) v[k] = reqStr(b[k], req[k]);
    const checks = parseChecks(b.checks, R.CONTAINER_ONLY_CHECKS);
    let out; try { out = R.containerOnlyOutcome(checks); } catch (e) { fail(400, e.message); }
    const received = /^\d{4}-\d{2}-\d{2}$/.test(b.received_on || '') ? b.received_on : nowIso().slice(0, 10);
    const ci = b.info || {};
    const info = { received_on: received, container_type: R.CONTAINER_TYPES.includes(ci.container_type) ? ci.container_type : null, container_type_other: ci.container_type_other || null,
      arrived: ci.arrived || null, unload_start: ci.unload_start || null, unload_end: ci.unload_end || null, ci_no: ci.ci_no || null, po_no: ci.po_no || null,
      photos: { front: !!ci.photos?.front, seal: !!ci.photos?.seal, inside: !!ci.photos?.inside },
      count_ok: ci.count_ok === false ? false : ci.count_ok === true ? true : null, count_diff: intOr(ci.count_diff, null),
      damaged_cartons: Math.max(0, intOr(ci.damaged_cartons, 0) || 0) };
    if (info.count_ok === null) fail(400, 'ตรวจนับจำนวนลังรวมเทียบ Packing List (ตรง / ไม่ตรง)');
    if (!info.photos.front || !info.photos.seal) fail(400, 'ถ่ายรูปหน้าตู้และซีลก่อนบันทึก (SOP-VPR-WH-01 ข้อ 7.2)');
    const temp = b.container_temp_c === '' || b.container_temp_c == null ? null : Number(b.container_temp_c);
    if (temp !== null && !Number.isFinite(temp)) fail(400, 'อุณหภูมิไม่ถูกต้อง');
    const strict = b.strict_mode || out.strict ? 1 : 0;
    const row = { uid: crypto.randomUUID(), container_no: v.container_no.toUpperCase(), seal_no: v.seal_no, supplier: v.supplier, received_on: received,
      info, checks, temp_c: temp, note: b.container_note || null, strict_mode: strict,
      strict_reason: out.strictReason || (b.strict_mode ? 'เลือกตรวจแบบเข้มงวด' : null), hold_reason: out.reason };
    const db = c.env.DB; const u = c.get('user');
    const stmts = [db.prepare(`INSERT INTO fg_containers (uid, container_no, seal_no, supplier, received_on, info, checks, temp_c, note, strict_mode, strict_reason, hold_reason, created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(row.uid, row.container_no, row.seal_no, row.supplier, received, JSON.stringify(info), JSON.stringify(checks),
      temp, row.note, strict, row.strict_reason, row.hold_reason, u.id),
    db.prepare(`INSERT INTO audit_log (user_id, user_name, entity, entity_id, action, new_json, reason, ip)
      VALUES (?,?,'fg_container',CAST((SELECT id FROM fg_containers WHERE uid = ?) AS TEXT),'ตรวจตู้',?,?,?)`).bind(u.id, userLabel(u), row.uid,
      JSON.stringify({ container_no: row.container_no, seal_no: row.seal_no, checks, info, temp, strict: !!strict }), row.hold_reason || row.strict_reason, c.req.header('cf-connecting-ip') ?? null)];
    return { row, stmts };
  }
  const containerRow = (r) => ({ ...r, info: JSON.parse(r.info || '{}'), checks: JSON.parse(r.checks || '{}') });
  // validated FG item / lot line of a container: item checks + shelf life + sampling plan (part A sections 2-4 and part B plan)
  async function lotDraft(c, cont, b) {
    const db = c.env.DB;
    const req = { lot_no: 'เลข Lot', product_name: 'ชื่อสินค้า' };
    const v = {}; for (const k of Object.keys(req)) v[k] = reqStr(b[k], req[k]);
    const ppc = intOr(b.packs_per_carton), tc = intOr(b.total_cartons), cpp = intOr(b.cartons_per_pallet);
    let plan; try { plan = R.buildPlan({ totalCartons: tc, packsPerCarton: ppc, cartonsPerPallet: cpp }, rand); } catch (e) { fail(400, e.message); }
    if (plan.palletCount > 500) fail(400, 'จำนวนพาเลทเกิน 500 ตรวจสอบจำนวนลังอีกครั้ง');
    const itemChecks = parseChecks(b.checks, R.ITEM_CHECKS);
    const checks = { ...Object.fromEntries(R.CONTAINER_ONLY_CHECKS.map((k) => [k.key, cont.checks[k.key]])), ...itemChecks };
    let shelf = R.remainingLife(b.mfd, b.bbf, cont.received_on, await minRemainingPct(db));
    if (shelf?.error) fail(400, shelf.error);
    if (!shelf) { if (b.shelf_ok !== true && b.shelf_ok !== false) fail(400, 'ใส่ MFD และ BBF เพื่อคำนวณอายุคงเหลือ หรือเลือกผลตรวจอายุคงเหลือเอง'); shelf = { manual: true, ok: b.shelf_ok }; }
    let out; try { out = R.containerOutcome(checks, shelf); } catch (e) { fail(400, e.message); }
    const info = { ...cont.info, pallet_tags: b.pallet_tags || null, coa_na: checks.coa === 'na' };
    const strict = cont.strict_mode || b.strict_mode || out.strict ? 1 : 0;
    const uid = crypto.randomUUID(); const u = c.get('user');
    const contSel = cont.id ? '?' : '(SELECT id FROM fg_containers WHERE uid = ?)';
    const lotSel = '(SELECT id FROM fg_lots WHERE uid = ?)';
    const stmts = [db.prepare(`INSERT INTO fg_lots (uid, container_id, lot_no, container_no, seal_no, product_name, product_code, supplier, mfd, bbf,
      packs_per_carton, total_cartons, cartons_per_pallet, n_unopened, n_opened, strict_mode, strict_reason, container_checks, container_temp_c,
      container_note, status, lot_result, hold_reason, created_by, container_info, shelf_check) VALUES (?,${contSel},?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(
      uid, cont.id || cont.uid, v.lot_no.toUpperCase(), cont.container_no, cont.seal_no, v.product_name, b.product_code || null, b.supplier || cont.supplier,
      b.mfd || null, b.bbf || null, ppc, tc, cpp, plan.nUnopened, plan.nOpened, strict,
      out.strictReason || cont.strict_reason || (b.strict_mode ? 'เลือกตรวจแบบเข้มงวด' : null), JSON.stringify(checks), cont.temp_c, b.lot_note || cont.note || null,
      out.hold ? 'hold' : 'receiving', out.hold ? 'H' : null, out.reason, u.id, JSON.stringify(info), JSON.stringify(shelf))];
    for (const p of plan.pallets) {
      stmts.push(db.prepare(`INSERT INTO fg_pallets (lot_id, pallet_no, cartons, sample_group, layer, plan_unopened, plan_opened, plan_taste, cartons_to_pull)
        VALUES (${lotSel},?,?,?,?,?,?,?,?)`).bind(uid, p.pallet_no, p.cartons, p.sample_group, p.layer, p.plan_unopened, p.plan_opened, p.plan_taste, p.cartons_to_pull));
    }
    const aud = (action, detail, reason) => db.prepare(`INSERT INTO audit_log (user_id, user_name, entity, entity_id, action, new_json, reason, ip)
      VALUES (?,?,'fg_lot',CAST(${lotSel} AS TEXT),?,?,?,?)`).bind(u.id, userLabel(u), uid, action, JSON.stringify(detail), reason ?? null, c.req.header('cf-connecting-ip') ?? null);
    stmts.push(aud('เพิ่มรายการในตู้', { container_no: cont.container_no, product: v.product_name, lot_no: v.lot_no, item_checks: itemChecks, shelf, strict: !!strict }, out.reason || out.strictReason));
    stmts.push(aud('สร้างแผนการสุ่ม', { size: plan.size, pallets: plan.palletCount, last_cartons: plan.lastCartons, n_unopened: plan.nUnopened, n_opened: plan.nOpened, re: plan.re }));
    return { uid, stmts };
  }
  async function loadContainer(db, id) {
    const r = await one(db, 'SELECT * FROM fg_containers WHERE id = ?', id);
    if (!r) fail(404, 'ไม่พบตู้');
    return containerRow(r);
  }

  app.get('/api/fg/containers', async (c) => {
    const f = c.req.query('filter') || 'open';
    const lots = await all(c.env.DB, `${lotListSql} WHERE container_id IN (SELECT id FROM fg_containers ORDER BY id DESC LIMIT 200) ORDER BY l.id`);
    const conts = (await all(c.env.DB, 'SELECT * FROM fg_containers ORDER BY id DESC LIMIT 200')).map(containerRow)
      .map((x) => ({ ...x, lots: lots.filter((l) => l.container_id === x.id) }))
      .filter((x) => f === 'all' || !x.lots.length || x.lots.some((l) => !['released', 'rejected'].includes(l.status)));
    return c.json({ containers: conts });
  });
  app.post('/api/fg/containers', async (c) => {
    need(c, 'fg_work');
    const b = await json(c); const db = c.env.DB;
    const { row, stmts } = containerDraft(c, b);
    await db.batch(stmts);
    const cont = await one(db, 'SELECT id FROM fg_containers WHERE uid = ?', row.uid);
    return c.json({ container: await loadContainer(db, cont.id), lots: [] });
  });
  app.get('/api/fg/containers/:id', async (c) => {
    const cont = await loadContainer(c.env.DB, intOr(c.req.param('id')));
    const lots = await all(c.env.DB, `${lotListSql} WHERE container_id = ? ORDER BY l.id`, cont.id);
    const ids = [...new Set([cont.created_by, ...lots.flatMap((l) => [l.created_by, l.hold_decided_by])].filter(Boolean))];
    const users = ids.length ? await all(c.env.DB, `SELECT id, name FROM users WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids) : [];
    return c.json({ container: cont, lots, users: Object.fromEntries(users.map((x) => [x.id, x.name])) });
  });
  // add one FG item / production lot to a container
  app.post('/api/fg/containers/:id/lots', async (c) => {
    need(c, 'fg_work');
    const b = await json(c); const db = c.env.DB;
    const cont = await loadContainer(db, intOr(c.req.param('id')));
    const { uid, stmts } = await lotDraft(c, cont, b);
    await db.batch(stmts);
    const lot = await one(db, 'SELECT id FROM fg_lots WHERE uid = ?', uid);
    return c.json(view(await load(db, lot.id)));
  });
  // one-step entry (container with a single lot): kept for existing clients and tests
  app.post('/api/fg/lots', async (c) => {
    need(c, 'fg_work');
    const b = await json(c); const db = c.env.DB;
    const cd = containerDraft(c, { ...b, checks: b.checks });
    const ld = await lotDraft(c, { ...cd.row, id: null }, { ...b, supplier: b.supplier, lot_note: b.container_note });
    await db.batch([...cd.stmts, ...ld.stmts]);
    const lot = await one(db, 'SELECT id FROM fg_lots WHERE uid = ?', ld.uid);
    return c.json(view(await load(db, lot.id)));
  });

  app.get('/api/fg/lots/:id', async (c) => {
    const d = await load(c.env.DB, intOr(c.req.param('id')));
    const history = await all(c.env.DB, "SELECT id, ts, user_id, user_name, action, new_json, reason FROM audit_log WHERE entity = 'fg_lot' AND entity_id = ? ORDER BY id", String(d.lot.id));
    const ids = new Set([d.lot.created_by, d.lot.container_id ? (await one(c.env.DB, 'SELECT created_by FROM fg_containers WHERE id = ?', d.lot.container_id))?.created_by : null, d.lot.result_signed_by, d.lot.hold_decided_by, d.lot.released_by, d.lot.dispo_by, d.lot.dispo_approved_by,
      ...d.pallets.map((p) => p.inspected_by), ...d.sortRows.map((r) => r.sorted_by), ...d.checks.map((x) => x.checked_by)].filter(Boolean));
    const users = ids.size ? await all(c.env.DB, `SELECT id, name, role FROM users WHERE id IN (${[...ids].map(() => '?').join(',')})`, ...ids) : [];
    const container = d.lot.container_id ? containerRow(await one(c.env.DB, 'SELECT * FROM fg_containers WHERE id = ?', d.lot.container_id)) : null;
    const chist = container ? await all(c.env.DB, "SELECT id, ts, user_id, user_name, action, new_json, reason FROM audit_log WHERE entity = 'fg_container' AND entity_id = ? ORDER BY id", String(container.id)) : [];
    return c.json({ ...view(d), container, history: [...chist, ...history], users: Object.fromEntries(users.map((x) => [x.id, x.name])) });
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
    const ev = R.evaluateLot(d.lot, d.pallets);
    const patch = { result_signed_by: c.get('user').id, result_signed_at: nowIso(), strict_mode: d.lot.strict_mode || R.pcNeedsStrict(ev.over) ? 1 : 0 };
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
  // one sorting record (a round of one pallet), shared by the lot form and the room board
  function sortRowStmts(c, d, b, roomId = null) {
    const db = c.env.DB;
    const blockers = R.sortStartBlockers(d.lot, d.pallets);
    if (blockers.length) fail(400, 'ยังเริ่มคัดไม่ได้: ' + blockers.join(' · '));
    const pallet = d.pallets.find((p) => p.id === intOr(b.pallet_id));
    if (!pallet) fail(400, 'เลือกพาเลทที่ดึงมาคัด');
    const codes = (Array.isArray(b.reject_codes) ? b.reject_codes : []).map((x) => ({ code: String(x.code), qty: Number(x.qty) }));
    for (const x of codes) {
      if (!R.DEFECT[x.code]) fail(400, `รหัสตำหนิ ${x.code} ไม่อยู่ในบัตรรหัส SD-VPR-WH-01`);
      if (!Number.isInteger(x.qty) || x.qty < 1) fail(400, `จำนวนของ ${x.code} ต้องเป็นจำนวนเต็มมากกว่า 0`);
    }
    const pass = Number(b.packs_pass);
    if (!Number.isInteger(pass) || pass < 0) fail(400, 'จำนวนซองที่ผ่านต้องเป็นจำนวนเต็ม 0 ขึ้นไป');
    const reject = codes.reduce((a, x) => a + x.qty, 0); const packsIn = pass + reject;
    if (packsIn < 1) fail(400, 'ยังไม่มีจำนวนที่คัด');
    const left = R.sortableLeft(d.lot, pallet, d.sortRows);
    if (packsIn > left) fail(400, `พาเลท ${pallet.pallet_no} คัดได้อีก ${left} ซอง (บันทึก ${packsIn} ซอง เกิน)`);
    const u = c.get('user');
    const hhmm = (x) => (/^\d{1,2}[:.]\d{2}$/.test(String(x || '').trim()) ? String(x).trim().replace('.', ':') : null);
    const stmts = [db.prepare(`INSERT INTO fg_sort_rows (lot_id, pallet_id, packs_in, packs_pass, packs_reject, reject_codes, sorted_by, started, finished, work_date, room_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).bind(d.lot.id, pallet.id, packsIn, pass, reject, JSON.stringify(codes), u.id, hhmm(b.started), hhmm(b.finished), R.workDate(), roomId),
      auditStmt(c, d.lot.id, 'บันทึกการคัด', { pallet_no: pallet.pallet_no, room: b.room_code || null, packs_in: packsIn, pass, reject, codes })];
    const crit = codes.filter((x) => ['CRIT', 'STAR'].includes(R.DEFECT[x.code].sev));
    if (crit.length) {
      const hp = holdPatch(`พบ ${crit.map((x) => `${x.code} (${R.DEFECT[x.code].name}) ${x.qty} ซอง`).join(', ')} ระหว่างคัด พาเลท ${pallet.pallet_no}${b.room_code ? ' ห้อง ' + b.room_code : ''} → หยุดคัด Hold ทั้ง Lot แจ้ง Head of Technical ภายใน 1 ชม. (WI-VPR-WH-02 3.2)`);
      stmts.push(patchStmt(db, 'fg_lots', d.lot.id, hp), auditStmt(c, d.lot.id, 'Hold ทั้ง Lot', hp, hp.hold_reason));
    } else if (d.lot.status === 'receiving') stmts.push(patchStmt(db, 'fg_lots', d.lot.id, { status: 'sorting' }), auditStmt(c, d.lot.id, 'เริ่มคัด 100%', { status: 'sorting' }));
    return { stmts, pallet };
  }
  app.post('/api/fg/lots/:id/sort-rows', async (c) => {
    need(c, 'fg_work');
    const b = await json(c); const db = c.env.DB; const d = await load(db, intOr(c.req.param('id')));
    const pid = intOr(b.pallet_id);
    if (d.openRounds.some((o) => o.pallet_id === pid)) fail(400, 'พาเลทนี้กำลังคัดอยู่ในห้องคัด ให้จบรอบที่กระดานห้องคัด');
    const { stmts } = sortRowStmts(c, d, b);
    await commit(c, d.lot, stmts);
    return c.json(view(await load(db, d.lot.id)));
  });

  // ---------- sorting rooms board (Q20/1 rooms V1–V8) ----------
  const bkkHHMM = (iso) => new Date(Date.parse(String(iso).replace(' ', 'T') + 'Z') + 7 * 3600000).toISOString().slice(11, 16);
  async function loadRoom(db, id) {
    const room = await one(db, 'SELECT * FROM fg_rooms WHERE id = ?', id);
    if (!room) fail(404, 'ไม่พบห้องคัด');
    return room;
  }
  app.get('/api/fg/rooms', async (c) => {
    const db = c.env.DB; const today = R.workDate();
    const rooms = await all(db, 'SELECT * FROM fg_rooms ORDER BY active DESC, sort_order, code');
    const open = await all(db, `SELECT o.*, l.product_name, l.product_code, l.lot_no, l.container_no, l.status lot_status, l.strict_mode, p.pallet_no, u.name started_name
      FROM fg_room_rounds o JOIN fg_lots l ON l.id = o.lot_id JOIN fg_pallets p ON p.id = o.pallet_id LEFT JOIN users u ON u.id = o.started_by WHERE o.status = 'open'`);
    const last = await all(db, `SELECT o.room_id, o.lot_id, l.product_name, l.lot_no, o.ended_at FROM fg_room_rounds o JOIN fg_lots l ON l.id = o.lot_id
      WHERE o.id IN (SELECT MAX(id) FROM fg_room_rounds WHERE status = 'closed' GROUP BY room_id)`);
    const day = await all(db, `SELECT room_id, COUNT(*) rounds, SUM(packs_in) packs_in, SUM(packs_pass) pass, SUM(packs_reject) reject
      FROM fg_sort_rows WHERE work_date = ? AND room_id IS NOT NULL GROUP BY room_id`, today);
    const report = await all(db, `SELECT r.work_date, m.code room, COUNT(*) rounds, COUNT(DISTINCT r.lot_id) lots, SUM(r.packs_in) packs_in, SUM(r.packs_pass) pass, SUM(r.packs_reject) reject
      FROM fg_sort_rows r JOIN fg_rooms m ON m.id = r.room_id WHERE r.work_date >= date(?, '-6 days') GROUP BY r.work_date, m.code ORDER BY r.work_date DESC, m.sort_order`, today);
    return c.json({ today, report, rooms: rooms.map((r) => ({ ...r, round: open.find((o) => o.room_id === r.id) || null,
      last: last.find((x) => x.room_id === r.id) || null, today: day.find((x) => x.room_id === r.id) || null })) });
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
  // start a round: bring one pallet of a lot into a free room
  app.post('/api/fg/rooms/:id/start', async (c) => {
    need(c, 'fg_work');
    const b = await json(c); const db = c.env.DB; const room = await loadRoom(db, intOr(c.req.param('id')));
    if (!room.active) fail(400, `ห้อง ${room.code} ปิดใช้งานอยู่`);
    if (await one(db, "SELECT id FROM fg_room_rounds WHERE room_id = ? AND status = 'open'", room.id)) fail(400, `ห้อง ${room.code} กำลังคัดอยู่ จบรอบก่อน`);
    const d = await load(db, intOr(b.lot_id));
    const blockers = R.sortStartBlockers(d.lot, d.pallets);
    if (blockers.length) fail(400, 'ยังเริ่มคัดไม่ได้: ' + blockers.join(' · '));
    const pallet = d.pallets.find((p) => p.id === intOr(b.pallet_id));
    if (!pallet) fail(400, 'เลือกพาเลทที่ดึงเข้าห้อง');
    if (R.sortableLeft(d.lot, pallet, d.sortRows) <= 0) fail(400, `พาเลท ${pallet.pallet_no} คัดครบแล้ว`);
    const busy = await one(db, "SELECT m.code FROM fg_room_rounds o JOIN fg_rooms m ON m.id = o.room_id WHERE o.pallet_id = ? AND o.status = 'open'", pallet.id);
    if (busy) fail(400, `พาเลท ${pallet.pallet_no} กำลังคัดอยู่ที่ห้อง ${busy.code}`);
    const last = await one(db, "SELECT o.lot_id, l.product_name, l.lot_no FROM fg_room_rounds o JOIN fg_lots l ON l.id = o.lot_id WHERE o.room_id = ? AND o.status = 'closed' ORDER BY o.id DESC LIMIT 1", room.id);
    const change = last && last.lot_id !== d.lot.id;
    if (change && b.cleared !== true) fail(400, `ห้อง ${room.code} รอบก่อนคัด ${last.product_name} Lot ${last.lot_no} → เคลียร์ห้อง (ไม่มีซอง ฉลาก ลัง ของรอบก่อนค้าง) แล้วติ๊กยืนยันก่อนเริ่ม`);
    const u = c.get('user');
    await commit(c, d.lot, [
      db.prepare('INSERT INTO fg_room_rounds (room_id, lot_id, pallet_id, cleared, started_by) VALUES (?,?,?,?,?)').bind(room.id, d.lot.id, pallet.id, change ? 1 : 0, u.id),
      auditStmt(c, d.lot.id, 'เริ่มรอบคัด', { room: room.code, pallet_no: pallet.pallet_no, line_clearance: change ? `เคลียร์ห้องแล้ว (รอบก่อน ${last.product_name} Lot ${last.lot_no})` : null }),
    ]);
    return c.json({ ok: true });
  });
  // finish a round: record what was sorted (all or part of the pallet) and free the room
  app.post('/api/fg/rooms/:id/finish', async (c) => {
    need(c, 'fg_work');
    const b = await json(c); const db = c.env.DB; const room = await loadRoom(db, intOr(c.req.param('id')));
    const round = await one(db, "SELECT * FROM fg_room_rounds WHERE room_id = ? AND status = 'open'", room.id);
    if (!round) fail(400, `ห้อง ${room.code} ไม่มีรอบที่กำลังคัด`);
    const d = await load(db, round.lot_id); const u = c.get('user');
    const { stmts } = sortRowStmts(c, d, { ...b, pallet_id: round.pallet_id, started: b.started || bkkHHMM(round.started_at), room_code: room.code }, room.id);
    stmts.push(db.prepare(`UPDATE fg_room_rounds SET status = 'closed', ended_by = ?, ended_at = datetime('now'), note = ?,
      sort_row_id = (SELECT MAX(id) FROM fg_sort_rows WHERE lot_id = ? AND pallet_id = ?) WHERE id = ? AND status = 'open'`).bind(u.id, b.note || null, round.lot_id, round.pallet_id, round.id));
    await commit(c, d.lot, stmts);
    return c.json(view(await load(db, d.lot.id)));
  });
  // cancel a round with nothing sorted (wrong pallet, or the lot went on Hold)
  app.post('/api/fg/rooms/:id/cancel', async (c) => {
    need(c, 'fg_work');
    const b = await json(c); const db = c.env.DB; const room = await loadRoom(db, intOr(c.req.param('id')));
    const round = await one(db, "SELECT * FROM fg_room_rounds WHERE room_id = ? AND status = 'open'", room.id);
    if (!round) fail(400, `ห้อง ${room.code} ไม่มีรอบที่กำลังคัด`);
    const d = await load(db, round.lot_id); const u = c.get('user');
    const pallet = d.pallets.find((p) => p.id === round.pallet_id);
    await commit(c, d.lot, [
      db.prepare("UPDATE fg_room_rounds SET status = 'cancelled', ended_by = ?, ended_at = datetime('now'), note = ? WHERE id = ?").bind(u.id, b.reason || null, round.id),
      auditStmt(c, d.lot.id, 'ยกเลิกรอบคัด', { room: room.code, pallet_no: pallet?.pallet_no }, b.reason || null),
    ]);
    return c.json({ ok: true });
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
    const pallet = d.pallets.find((p) => p.id === intOr(b.pallet_id));
    if (!pallet) fail(400, 'เลือกพาเลทที่สุ่มหลังคัด');
    if (!d.sortRows.some((r) => r.pallet_id === pallet.id)) fail(400, `พาเลท ${pallet.pallet_no} ยังไม่ได้คัด`);
    const err = R.postSortCheckError(u.id, d.sortRows, pallet.id); if (err) fail(err.status, err.message);
    const stack = intOr(b.stack_no); if (!(stack >= 1 && stack <= R.STACKS_PER_PALLET)) fail(400, `หมายเลขตั้งต้องเป็น 1–${R.STACKS_PER_PALLET} (1 พาเลท = 5 ตั้ง)`);
    const cnt = { critical: intOr(b.critical), major: intOr(b.major), minor: intOr(b.minor) };
    if (Object.values(cnt).some((x) => !Number.isInteger(x) || x < 0)) fail(400, 'จำนวน C / Ma / Mi ต้องเป็นจำนวนเต็ม 0 ขึ้นไป');
    const result = R.postSortCheckPass(cnt, !!d.lot.strict_mode) ? 'pass' : 'fail';
    const stmts = [db.prepare(`INSERT INTO fg_sort_checks (lot_id, pallet_id, stack_no, critical_count, major_count, minor_count, result, checked_by)
      VALUES (?,?,?,?,?,?,?,?)`).bind(d.lot.id, pallet.id, stack, cnt.critical, cnt.major, cnt.minor, result, u.id),
      auditStmt(c, d.lot.id, 'สุ่มตรวจหลังคัด', { pallet_no: pallet.pallet_no, stack_no: stack, ...cnt, result })];
    if (cnt.critical > 0) {
      const hp = holdPatch(`พบ Critical ${cnt.critical} ชิ้นในตะกร้าสุ่มหลังคัด พาเลท ${pallet.pallet_no} ตั้งที่ ${stack} → หยุดคัด Hold ทั้ง Lot แจ้ง Head of Technical ภายใน 1 ชม. (WI-VPR-WH-02 3.2)`);
      stmts.push(patchStmt(db, 'fg_lots', d.lot.id, hp), auditStmt(c, d.lot.id, 'Hold ทั้ง Lot', hp, hp.hold_reason));
    }
    await commit(c, d.lot, stmts);
    return c.json(view(await load(db, d.lot.id)));
  });

  // ---------- rejected-pack destinations (FO-VPR-WH-02, SOP-VPR-WH-01 7.10) ----------
  app.post('/api/fg/lots/:id/disposition', async (c) => {
    need(c, 'fg_sign');
    const b = await json(c); const db = c.env.DB; const d = await load(db, intOr(c.req.param('id')));
    if (!d.sortRows.length) fail(400, 'ยังไม่มีการคัด');
    if (d.lot.dispo_approved_by) fail(400, 'Head of Technical อนุมัติปลายทางแล้ว แก้ไขไม่ได้');
    const e = R.dispositionError(d.sortRows, b); if (e) fail(400, e);
    const dispo = Object.fromEntries([...R.DISPO.map(([k]) => [k, Number(b[k] || 0)]), ['recipient', b.recipient || null]]);
    const patch = { reject_dispo: JSON.stringify(dispo), dispo_by: c.get('user').id, dispo_at: nowIso() };
    await commit(c, d.lot, [patchStmt(db, 'fg_lots', d.lot.id, patch), auditStmt(c, d.lot.id, 'บันทึกปลายทางสินค้าคัดออก', dispo, b.reason)]);
    return c.json(view(await load(db, d.lot.id)));
  });
  app.post('/api/fg/lots/:id/disposition/approve', async (c) => {
    need(c, 'fg_hold');
    const b = await json(c); const db = c.env.DB; const d = await load(db, intOr(c.req.param('id')));
    if (!d.lot.reject_dispo) fail(400, 'ยังไม่ได้บันทึกปลายทางสินค้าคัดออก');
    if (d.lot.dispo_approved_by) fail(400, 'อนุมัติแล้ว');
    const e = R.dispositionError(d.sortRows, JSON.parse(d.lot.reject_dispo)); if (e) fail(400, `ยอดปลายทางไม่ตรงกับยอดคัดออกปัจจุบัน: ${e}`);
    await esign(c, b, `อนุมัติปลายทางสินค้าคัดออก Lot ${d.lot.lot_no}`);
    const patch = { dispo_approved_by: c.get('user').id, dispo_approved_at: nowIso() };
    await commit(c, d.lot, [patchStmt(db, 'fg_lots', d.lot.id, patch), auditStmt(c, d.lot.id, 'อนุมัติปลายทางสินค้าคัดออก', patch, b.note)]);
    return c.json(view(await load(db, d.lot.id)));
  });

  // ---------- steps 7-8: reconcile and release to Q20 (QC lead and above) ----------
  app.post('/api/fg/lots/:id/release', async (c) => {
    need(c, 'fg_sign');
    const b = await json(c); const db = c.env.DB; const d = await load(db, intOr(c.req.param('id')));
    const blockers = R.releaseBlockers(d.lot, d.pallets, d.sortRows, d.checks);
    if (d.openRounds.length) blockers.push(`ยังมีรอบคัดค้างที่ห้อง ${d.openRounds.map((o) => o.room_code).join(', ')}`);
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
}
