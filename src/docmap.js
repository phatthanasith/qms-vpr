// Migration v4: document codes from the revised Document Master List (Dec 2026).
// Rewrites every stored document/form code to the new code in one pass, then applies the master list
// (titles, owners, retention, Active forms) to the register. The audit log is never rewritten.
import { remapCodes, MASTER_LIST } from './seed/code_map.js';

const SKIP_TABLES = new Set(['audit_log', 'sessions', 'app_migrations', 'sqlite_sequence', 'fg_guard', 'password_resets', 'd1_migrations']);
const SKIP_COLS = { attachments: new Set(['data']) };
const USER_DEPT = { MGMT: 'ADM', RA: 'QA', NPD: 'RD', PU: 'PUR', SALES: 'MK' };

export async function remapStoredCodes(db) {
  const tables = (await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf%' ESCAPE '\\'").all()).results
    .map((r) => r.name).filter((n) => !SKIP_TABLES.has(n));
  let changed = 0;
  for (const t of tables) {
    const info = (await db.prepare(`PRAGMA table_info("${t}")`).all()).results;
    const cols = info.filter((c) => !SKIP_COLS[t]?.has(c.name) && (/TEXT|CHAR|CLOB/i.test(c.type) || c.type === '')).map((c) => c.name);
    if (!cols.length) continue;
    const keyCols = new Set(info.filter((c) => c.pk > 0).map((c) => c.name));
    const rows = (await db.prepare(`SELECT rowid AS __r, ${cols.map((c) => `"${c}"`).join(', ')} FROM "${t}"
      WHERE ${cols.map((c) => `"${c}" LIKE '%-VPR-%'`).join(' OR ')}`).all()).results;
    const stmts = []; const tmpKeys = [];
    for (const r of rows) {
      const patch = {};
      for (const c of cols) { const v = remapCodes(r[c]); if (v !== r[c]) patch[c] = keyCols.has(c) ? '#MIG#' + v : v; }
      const keys = Object.keys(patch); if (!keys.length) continue;
      keys.filter((k) => keyCols.has(k)).forEach((k) => tmpKeys.push(k));
      stmts.push(db.prepare(`UPDATE "${t}" SET ${keys.map((k) => `"${k}" = ?`).join(', ')} WHERE rowid = ?`).bind(...keys.map((k) => patch[k]), r.__r));
    }
    for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
    // primary-key columns were written with a prefix first so that renumbering never collides
    for (const k of new Set(tmpKeys)) await db.prepare(`UPDATE "${t}" SET "${k}" = substr("${k}", 6) WHERE "${k}" LIKE '#MIG#%'`).run();
    changed += stmts.length;
  }
  return changed;
}

export async function applyMasterList(db) {
  const stmts = [];
  for (const [code, title, owner, retention, status, eff, ref] of MASTER_LIST) {
    const dept = code.split('-')[2];
    stmts.push(db.prepare(`UPDATE documents SET title = ?, owner = COALESCE(NULLIF(?, ''), owner), retention = COALESCE(NULLIF(?, '-'), retention), dept = ?,
      parent_code = COALESCE(?, parent_code) WHERE code = ? AND status != 'OBSOLETE'`).bind(title, owner, retention, dept, ref ?? null, code));
    if (status === 'EFFECTIVE') {
      stmts.push(db.prepare(`UPDATE documents SET status = 'EFFECTIVE', effective_date = ?, review_due = date(?, '+365 days')
        WHERE code = ? AND status = 'DRAFT'`).bind(eff, eff, code));
    }
  }
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
}

export async function migrateV4(db, ctx = {}) {
  if (ctx.fresh) return; // new database: seeds and setup already use the new codes and master list
  const n = await remapStoredCodes(db);
  await applyMasterList(db);
  for (const [from, to] of Object.entries(USER_DEPT)) await db.prepare('UPDATE users SET dept = ? WHERE dept = ?').bind(to, from).run();
  await db.prepare(`INSERT INTO audit_log (user_name, entity, entity_id, action, new_json, reason) VALUES ('system', 'documents', '', 'RECODE', ?, ?)`)
    .bind(JSON.stringify({ rows_updated: n }), 'ปรับรหัสเอกสารตาม Document Master List ฉบับปรับรหัส (ธ.ค. 2569)').run();
}
