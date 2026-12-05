// Document control & DAR for every department (SOP-VPR-QA-01, ISO 22000 cl. 7.5, CXC 1-1969 cl. 3.4).
// Forms: FO-VPR-QA-03 DAR, FO-VPR-QA-04 Document Master List, FO-VPR-QA-05 distribution & recall register,
// FO-VPR-QA-06 external documents register. Changed documents flag retraining in the Training Matrix (FO-VPR-QA-10).
//
// DAR workflow (status):
//   SUBMITTED  requester (own department's documents) -> waiting for the department head
//   REVIEWED   department head reviewed               -> waiting for DCC / QA check (code, format, SOP-WI-SD-FO consistency)
//   CHECKED    DCC checked                            -> waiting for Head of Technical / MD approval with impact assessment
//   APPROVED   approved                               -> waiting for DCC to publish (new rev, Master List, distribution)
//   EFFECTIVE  published: new rev effective, previous rev OBSOLETE and recalled
//   RETURNED   sent back to the requester for correction (resubmit) · REJECTED (final) · CANCELLED (withdrawn by requester)

export const FILL_DIST = "UPDATE documents SET distribute_depts = CASE WHEN doc_type = 'QM' THEN 'ALL' ELSE dept END WHERE distribute_depts IS NULL";
export const DC_V6 = [
  'ALTER TABLE dars ADD COLUMN dept TEXT',
  'ALTER TABLE dars ADD COLUMN created_by INTEGER',
  'ALTER TABLE dars ADD COLUMN doc_type TEXT',
  'ALTER TABLE dars ADD COLUMN cur_rev TEXT',
  'ALTER TABLE dars ADD COLUMN new_rev TEXT',
  'ALTER TABLE dars ADD COLUMN related_docs TEXT',
  'ALTER TABLE dars ADD COLUMN training_required INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE dars ADD COLUMN distribute_depts TEXT',
  'ALTER TABLE dars ADD COLUMN due_date TEXT',
  'ALTER TABLE dars ADD COLUMN review_comment TEXT',
  'ALTER TABLE dars ADD COLUMN checked_by INTEGER',
  'ALTER TABLE dars ADD COLUMN checked_at TEXT',
  'ALTER TABLE dars ADD COLUMN check_comment TEXT',
  'ALTER TABLE dars ADD COLUMN consistency_ok INTEGER',
  'ALTER TABLE dars ADD COLUMN approve_comment TEXT',
  'ALTER TABLE dars ADD COLUMN returned_by INTEGER',
  'ALTER TABLE dars ADD COLUMN returned_at TEXT',
  'ALTER TABLE dars ADD COLUMN return_step TEXT',
  'ALTER TABLE dars ADD COLUMN return_reason TEXT',
  'ALTER TABLE dars ADD COLUMN resubmits INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE dars ADD COLUMN published_by INTEGER',
  'ALTER TABLE dars ADD COLUMN published_at TEXT',
  'ALTER TABLE dars ADD COLUMN document_id INTEGER',
  'ALTER TABLE documents ADD COLUMN dar_id INTEGER',
  'ALTER TABLE documents ADD COLUMN change_summary TEXT',
  'ALTER TABLE documents ADD COLUMN obsolete_date TEXT',
  'ALTER TABLE documents ADD COLUMN training_required INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE documents ADD COLUMN distribute_depts TEXT',
  `CREATE TABLE IF NOT EXISTS doc_distribution (
    id INTEGER PRIMARY KEY AUTOINCREMENT, document_id INTEGER NOT NULL, doc_code TEXT NOT NULL, rev TEXT NOT NULL,
    dar_no TEXT, dept TEXT NOT NULL, copy_type TEXT NOT NULL DEFAULT 'ELECTRONIC', copy_no TEXT, location TEXT,
    status TEXT NOT NULL DEFAULT 'ISSUED', issued_at TEXT NOT NULL DEFAULT (datetime('now')),
    recalled_at TEXT, recalled_by INTEGER, recall_note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER)`,
  'CREATE INDEX IF NOT EXISTS idx_dist_doc ON doc_distribution(document_id)',
  `CREATE TABLE IF NOT EXISTS doc_external (
    id INTEGER PRIMARY KEY AUTOINCREMENT, no TEXT UNIQUE NOT NULL, title TEXT NOT NULL, category TEXT NOT NULL,
    source TEXT, ref_no TEXT, version TEXT, issue_date TEXT, dept TEXT, related_docs TEXT,
    last_checked TEXT, next_check TEXT, check_result TEXT, status TEXT NOT NULL DEFAULT 'ACTIVE', remarks TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER)`,
  `CREATE TABLE IF NOT EXISTS doc_retrain (
    id INTEGER PRIMARY KEY AUTOINCREMENT, dar_id INTEGER NOT NULL, document_id INTEGER, doc_code TEXT NOT NULL, rev TEXT,
    course_id INTEGER, effective_date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'OPEN',
    created_at TEXT NOT NULL DEFAULT (datetime('now')), created_by INTEGER)`,
  // existing documents are distributed to their own department; the quality manual to everyone
  FILL_DIST,
  `UPDATE dars SET dept = substr(doc_code, instr(doc_code, '-VPR-') + 5, length(doc_code) - instr(doc_code, '-VPR-') - 7),
    doc_type = substr(doc_code, 1, instr(doc_code, '-') - 1) WHERE dept IS NULL`,
  "UPDATE dars SET due_date = date(requested_at, '+14 days') WHERE due_date IS NULL",
];

export const DAR_OPEN = ['SUBMITTED', 'REVIEWED', 'CHECKED', 'APPROVED', 'RETURNED'];
// department-head positions; HOT and TOP may also review for a department that has no head in the system
export const HEAD_ROLES = ['TOP', 'HOT', 'QCH', 'WH', 'PU', 'HR', 'RA', 'NPD', 'SALES', 'MGR'];
const SEE_ALL = ['HOT', 'DCC', 'TOP', 'AUDITOR', 'EXT'];
const CODE_RE = /^(QM|SOP|WI|SD|FO)-VPR-(HR|ADM|ACC|PUR|MK|WH|PD|QC|QA|RD)-\d{2}$/;

export function registerDocControl(app, h) {
  const { CAN, DEPTS, all, one, run, fail, today, nowIso, addDays, addWorkingDays, nextNo, audit, insert, update, need, esign, intOr, bool, reqStr } = h;
  const json = async (c) => { try { return await c.req.json(); } catch { return {}; } };
  const seeAll = (u) => SEE_ALL.includes(u.role) || u.dept === 'QA';
  const isHead = (u) => HEAD_ROLES.includes(u.role);
  const canReviewDept = (u, dept) => isHead(u) && (u.dept === dept || ['HOT', 'TOP'].includes(u.role));
  const canRequestFor = (u, dept) => u.role !== 'EXT' && (seeAll(u) || u.dept === dept);
  const deptList = (v) => {
    const list = (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim().toUpperCase()).filter(Boolean);
    if (list.includes('ALL')) return 'ALL';
    const bad = list.filter((x) => !DEPTS[x] || x === 'EXT');
    if (bad.length) fail(400, `แผนกไม่ถูกต้อง: ${bad.join(', ')}`);
    return [...new Set(list)].join(',');
  };
  const current = (db, code) => one(db, "SELECT * FROM documents WHERE code = ? AND status != 'OBSOLETE' ORDER BY rev DESC, id DESC", code);
  const nextRev = (rev) => String((parseInt(rev, 10) || 0) + 1).padStart(2, '0');

  // documents a user may read: QA / DCC / HoT / MD / auditors see everything; everyone else sees the effective
  // documents of their own department or distributed to it (department heads also see their department's drafts)
  function docScope(u) {
    if (seeAll(u)) return { sql: '1 = 1', p: [] };
    const dept = u.dept || '-';
    return {
      sql: `((d.status = 'EFFECTIVE' AND (d.dept = ? OR d.distribute_depts = 'ALL' OR (',' || IFNULL(d.distribute_depts, d.dept) || ',') LIKE ?))
        OR (d.status = 'DRAFT' AND d.dept = ? AND ?))`,
      p: [dept, `%,${dept},%`, dept, isHead(u) ? 1 : 0],
    };
  }
  async function canSeeDoc(c, doc) {
    const u = c.get('user'); const s = docScope(u);
    return !!(await one(c.env.DB, `SELECT 1 x FROM documents d WHERE d.id = ? AND ${s.sql}`, doc.id, ...s.p));
  }
  // users who must read a document = active users of the distributed departments
  const targetSql = `(u.active = 1 AND u.role != 'EXT' AND (d.distribute_depts = 'ALL' OR (',' || IFNULL(d.distribute_depts, d.dept) || ',') LIKE '%,' || u.dept || ',%'))`;

  // ---------- documents ----------
  app.get('/api/documents', async (c) => {
    const u = c.get('user'); const type = c.req.query('type'); const s = docScope(u);
    const rows = await all(c.env.DB, `SELECT d.*,
      (SELECT COUNT(*) FROM doc_acks a WHERE a.document_id = d.id) ack_count,
      (SELECT COUNT(*) FROM users u WHERE ${targetSql}) ack_target,
      (SELECT 1 FROM doc_acks a WHERE a.document_id = d.id AND a.user_id = ?) acked,
      (SELECT COUNT(*) FROM attachments t WHERE t.entity = 'document' AND t.entity_id = CAST(d.id AS TEXT) AND t.status = 'ACTIVE') files,
      (SELECT x.no FROM dars x WHERE x.doc_code = d.code AND x.status IN ('SUBMITTED','REVIEWED','CHECKED','APPROVED','RETURNED') ORDER BY x.id DESC LIMIT 1) open_dar,
      ((',' || IFNULL(d.distribute_depts, d.dept) || ',') LIKE ? OR d.distribute_depts = 'ALL') mine
      FROM documents d WHERE ${s.sql} ${type ? 'AND d.doc_type = ?' : ''} ORDER BY d.code, d.rev`,
    u.id, `%,${u.dept || '-'},%`, ...s.p, ...(type ? [type] : []));
    return c.json(rows);
  });
  // register metadata (code, rev, parent, retention) for every controlled form header; no document content
  app.get('/api/documents/register', async (c) => c.json(await all(c.env.DB,
    "SELECT id, code, title, doc_type, dept, rev, status, parent_code, retention FROM documents WHERE status != 'OBSOLETE' ORDER BY code")));
  app.get('/api/documents/history/:code', async (c) => {
    const code = c.req.param('code').toUpperCase();
    const revs = await all(c.env.DB, `SELECT d.*, x.no dar_no, x.reason dar_reason, x.change_desc, au.name approved_name, x.approved_at
      FROM documents d LEFT JOIN dars x ON x.id = d.dar_id LEFT JOIN users au ON au.id = x.approved_by WHERE d.code = ? ORDER BY d.rev DESC, d.id DESC`, code);
    if (!revs.length) fail(404, 'ไม่พบเอกสาร');
    const u = c.get('user');
    if (!seeAll(u) && !(await canSeeDoc(c, revs[0])) && !canRequestFor(u, revs[0].dept)) fail(403, 'ไม่มีสิทธิ์ดูเอกสารนี้');
    const dars = await all(c.env.DB, `SELECT x.id, x.no, x.req_type, x.status, x.reason, x.cur_rev, x.new_rev, x.requested_at, x.published_at, ru.name requested_name
      FROM dars x LEFT JOIN users ru ON ru.id = x.requested_by WHERE x.doc_code = ? ORDER BY x.id DESC`, code);
    const dist = await all(c.env.DB, 'SELECT * FROM doc_distribution WHERE doc_code = ? ORDER BY id DESC', code);
    return c.json({ revs, dars, dist });
  });
  app.post('/api/documents/:id/ack', async (c) => {
    const id = intOr(c.req.param('id'));
    const d = await one(c.env.DB, 'SELECT * FROM documents WHERE id = ?', id);
    if (!d || d.status !== 'EFFECTIVE') fail(400, 'รับทราบได้เฉพาะเอกสารฉบับที่ใช้งาน');
    if (!(await canSeeDoc(c, d))) fail(403, 'เอกสารนี้ไม่ได้แจกจ่ายให้แผนกของคุณ');
    await run(c.env.DB, 'INSERT OR IGNORE INTO doc_acks (document_id, user_id) VALUES (?,?)', id, c.get('user').id);
    await audit(c, 'documents', id, 'ACKNOWLEDGE', null, { code: d.code, rev: d.rev, read_and_understood: true });
    return c.json({ ok: true });
  });
  app.get('/api/documents/:id/acks', async (c) => {
    const id = intOr(c.req.param('id'));
    const d = await one(c.env.DB, 'SELECT * FROM documents WHERE id = ?', id);
    if (!d) fail(404, 'ไม่พบเอกสาร');
    return c.json(await all(c.env.DB, `SELECT u.id, u.name, u.dept, u.role, a.ack_at FROM users u
      JOIN documents d ON d.id = ? LEFT JOIN doc_acks a ON a.document_id = d.id AND a.user_id = u.id
      WHERE ${targetSql} OR a.id IS NOT NULL ORDER BY a.ack_at IS NULL DESC, u.dept, u.name`, id));
  });

  // ---------- DAR (FO-VPR-QA-03) ----------
  const darSelect = `SELECT x.*, ru.name requested_name, ru.dept requested_dept, vu.name reviewed_name, ku.name checked_name, au.name approved_name,
    pu.name published_name, tu.name returned_name FROM dars x
    LEFT JOIN users ru ON ru.id = x.requested_by LEFT JOIN users vu ON vu.id = x.reviewed_by LEFT JOIN users ku ON ku.id = x.checked_by
    LEFT JOIN users au ON au.id = x.approved_by LEFT JOIN users pu ON pu.id = x.published_by LEFT JOIN users tu ON tu.id = x.returned_by`;
  function myAction(u, x) {
    if (x.status === 'SUBMITTED' && u.id !== x.requested_by && canReviewDept(u, x.dept)) return 'review';
    if (x.status === 'REVIEWED' && u.id !== x.requested_by && CAN.dar_check.includes(u.role)) return 'check';
    if (x.status === 'CHECKED' && ![x.requested_by, x.reviewed_by].includes(u.id) && CAN.dar_approve.includes(u.role)) return 'approve';
    if (x.status === 'APPROVED' && CAN.dar_publish.includes(u.role)) return 'publish';
    if (x.status === 'RETURNED' && u.id === x.requested_by) return 'resubmit';
    return null;
  }
  const withAction = (u, rows) => rows.map((x) => ({ ...x, my_action: myAction(u, x), overdue: DAR_OPEN.includes(x.status) && x.due_date && x.due_date < today() ? 1 : 0 }));
  async function getDar(c, id) {
    const x = await one(c.env.DB, `${darSelect} WHERE x.id = ?`, id);
    if (!x) fail(404, 'ไม่พบ DAR');
    const u = c.get('user');
    if (!seeAll(u) && x.dept !== u.dept && x.requested_by !== u.id) fail(403, 'ไม่มีสิทธิ์ดู DAR ของแผนกอื่น');
    return x;
  }
  app.get('/api/dars', async (c) => {
    const u = c.get('user');
    const rows = seeAll(u) ? await all(c.env.DB, `${darSelect} ORDER BY x.id DESC`)
      : await all(c.env.DB, `${darSelect} WHERE x.dept = ? OR x.requested_by = ? ORDER BY x.id DESC`, u.dept || '-', u.id);
    return c.json(withAction(u, rows));
  });
  app.get('/api/dars/:id', async (c) => {
    const x = await getDar(c, intOr(c.req.param('id')));
    const doc = await current(c.env.DB, x.doc_code);
    const courses = await all(c.env.DB, "SELECT id, code, name, roles FROM courses WHERE status = 'ACTIVE' AND (sop = ? OR sop = ?)", x.doc_code, doc?.parent_code || '-');
    const retrain = await all(c.env.DB, `SELECT r.*, k.code course_code, k.name course_name FROM doc_retrain r LEFT JOIN courses k ON k.id = r.course_id WHERE r.dar_id = ?`, x.id);
    return c.json({ ...withAction(c.get('user'), [x])[0], doc, courses, retrain });
  });
  function darFields(b, u) {
    return {
      reason: reqStr(b.reason, 'เหตุผลการขอ'),
      change_desc: reqStr(b.change_desc, 'รายละเอียดสิ่งที่เปลี่ยน (เดิม → ใหม่)'),
      related_docs: b.related_docs ? String(b.related_docs).trim() : null,
      training_required: bool(b.training_required),
      distribute_depts: deptList(b.distribute_depts || u.dept),
    };
  }
  app.post('/api/dars', async (c) => {
    need(c, 'dar_request');
    const b = await json(c); const u = c.get('user');
    if (!['NEW', 'REVISE', 'CANCEL'].includes(b.req_type)) fail(400, 'ประเภทคำขอไม่ถูกต้อง');
    const code = reqStr(b.doc_code, 'รหัสเอกสาร').toUpperCase();
    if (!CODE_RE.test(code)) fail(400, 'รหัสเอกสารต้องเป็นรูปแบบ ประเภท-VPR-หน่วยงาน-ลำดับ เช่น SOP-VPR-QA-01');
    const [type, , dept] = code.split('-');
    if (!canRequestFor(u, dept)) fail(403, `ขอได้เฉพาะเอกสารของแผนกตัวเอง (${u.dept || 'ไม่ระบุแผนก'}) · เอกสารแผนกอื่นให้แจ้งหัวหน้าแผนกเจ้าของเอกสาร หรือ DCC`);
    const existing = await current(c.env.DB, code);
    if (b.req_type === 'NEW' && existing) fail(400, 'มีเอกสารรหัสนี้ในทะเบียนแล้ว ให้ใช้คำขอแก้ไข');
    if (b.req_type !== 'NEW' && !existing) fail(400, 'ไม่พบเอกสารรหัสนี้ในทะเบียน');
    const open = await one(c.env.DB, `SELECT no FROM dars WHERE doc_code = ? AND status IN ('SUBMITTED','REVIEWED','CHECKED','APPROVED','RETURNED')`, code);
    if (open) fail(400, `เอกสารนี้มี DAR ค้างอยู่ (${open.no}) ให้ดำเนินการให้เสร็จหรือยกเลิกก่อน`);
    const f = darFields({ ...b, distribute_depts: b.distribute_depts || existing?.distribute_depts || dept }, u);
    const title = b.req_type === 'NEW' ? reqStr(b.doc_title, 'ชื่อเอกสาร') : (b.doc_title || existing.title);
    const curRev = existing ? existing.rev : null;
    const newRev = b.req_type === 'CANCEL' ? null : !existing || existing.status === 'DRAFT' ? (curRev || '00') : nextRev(curRev);
    const row = await insert(c, 'dars', {
      no: await nextNo(c.env.DB, 'DAR'), doc_code: code, doc_title: title, doc_type: type, dept, req_type: b.req_type,
      ...f, cur_rev: curRev, new_rev: newRev, requested_by: u.id, due_date: addWorkingDays(today(), 10),
    });
    return c.json(row);
  });
  // requester edits a returned DAR and sends it again
  app.put('/api/dars/:id', async (c) => {
    const x = await getDar(c, intOr(c.req.param('id'))); const u = c.get('user'); const b = await json(c);
    if (x.requested_by !== u.id) fail(403, 'แก้ไขได้เฉพาะผู้ขอ');
    if (!['RETURNED', 'SUBMITTED'].includes(x.status)) fail(400, 'แก้ไขได้เฉพาะ DAR ที่ถูกส่งคืนหรือยังไม่ได้ทบทวน');
    const f = darFields(b, u);
    if (b.doc_title) f.doc_title = String(b.doc_title).trim();
    if (x.status === 'RETURNED') Object.assign(f, { status: 'SUBMITTED', resubmits: (x.resubmits || 0) + 1 });
    return c.json(await update(c, 'dars', x.id, f, x.status === 'RETURNED' ? 'แก้ไขตามที่ถูกส่งคืนและส่งใหม่' : 'ผู้ขอแก้ไขคำขอ'));
  });
  app.post('/api/dars/:id/cancel', async (c) => {
    const x = await getDar(c, intOr(c.req.param('id'))); const b = await json(c);
    if (x.requested_by !== c.get('user').id) fail(403, 'ยกเลิกได้เฉพาะผู้ขอ');
    if (!['SUBMITTED', 'REVIEWED', 'CHECKED', 'RETURNED'].includes(x.status)) fail(400, 'DAR ที่อนุมัติแล้วยกเลิกไม่ได้');
    return c.json(await update(c, 'dars', x.id, { status: 'CANCELLED' }, reqStr(b.reason, 'เหตุผลการยกเลิก')));
  });
  // return to requester (fixable) or reject (final) at any review step
  async function sendBack(c, x, b, step) {
    const u = c.get('user');
    const reason = reqStr(b.comment, b.reject ? 'เหตุผลที่ไม่อนุมัติ' : 'สิ่งที่ต้องแก้ไข');
    await esign(c, b, `${b.reject ? 'ไม่อนุมัติ' : 'ส่งคืนแก้ไข'} ${x.no}`);
    return update(c, 'dars', x.id, { status: b.reject ? 'REJECTED' : 'RETURNED', returned_by: u.id, returned_at: nowIso(), return_step: step, return_reason: reason }, reason);
  }
  app.post('/api/dars/:id/review', async (c) => {
    const x = await getDar(c, intOr(c.req.param('id'))); const u = c.get('user'); const b = await json(c);
    if (x.status !== 'SUBMITTED') fail(400, 'DAR นี้ไม่อยู่ในขั้นรอหัวหน้าแผนกทบทวน');
    if (x.requested_by === u.id) fail(400, 'ผู้ทบทวนต้องไม่ใช่ผู้ขอ');
    if (!canReviewDept(u, x.dept)) fail(403, `ต้องเป็นหัวหน้าแผนก ${x.dept} (หรือ Head of Technical / ผู้บริหาร) จึงทบทวนได้`);
    if (b.reject || b.return) return c.json(await sendBack(c, x, b, 'REVIEW'));
    await esign(c, b, `หัวหน้าแผนกทบทวน ${x.no}`);
    return c.json(await update(c, 'dars', x.id, { status: 'REVIEWED', reviewed_by: u.id, reviewed_at: nowIso(), review_comment: b.comment || null }, b.comment));
  });
  app.post('/api/dars/:id/check', async (c) => {
    need(c, 'dar_check');
    const x = await getDar(c, intOr(c.req.param('id'))); const u = c.get('user'); const b = await json(c);
    if (x.status !== 'REVIEWED') fail(400, 'DAR นี้ไม่อยู่ในขั้นรอ DCC ตรวจ');
    if (x.requested_by === u.id) fail(400, 'ผู้ตรวจ (DCC) ต้องไม่ใช่ผู้ขอ');
    if (b.reject || b.return) return c.json(await sendBack(c, x, b, 'CHECK'));
    if (!bool(b.consistency_ok)) fail(400, 'ต้องยืนยันว่าตรวจรหัส รูปแบบ และความสอดคล้อง SOP–WI–SD–FO แล้ว (ถ้าไม่สอดคล้องให้ส่งคืนแก้ไข)');
    await esign(c, b, `DCC ตรวจ ${x.no}`);
    const patch = { status: 'CHECKED', checked_by: u.id, checked_at: nowIso(), check_comment: b.comment || null, consistency_ok: 1 };
    if (b.related_docs !== undefined) patch.related_docs = String(b.related_docs).trim() || null;
    if (b.distribute_depts) patch.distribute_depts = deptList(b.distribute_depts);
    return c.json(await update(c, 'dars', x.id, patch, b.comment));
  });
  app.post('/api/dars/:id/approve', async (c) => {
    need(c, 'dar_approve');
    const x = await getDar(c, intOr(c.req.param('id'))); const u = c.get('user'); const b = await json(c);
    if (x.status !== 'CHECKED') fail(400, 'DAR ต้องผ่านหัวหน้าแผนกและ DCC ก่อนอนุมัติ');
    if ([x.requested_by, x.reviewed_by].includes(u.id)) fail(400, 'ผู้อนุมัติต้องไม่ใช่ผู้ขอหรือผู้ทบทวน (ลงนามครบ 3 ระดับ)');
    if (b.reject || b.return) return c.json(await sendBack(c, x, b, 'APPROVE'));
    const impact = reqStr(b.impact_food_safety, 'การประเมินผลกระทบต่อความปลอดภัยอาหาร กฎหมาย ลูกค้า และเอกสารที่เกี่ยวข้อง');
    const eff = b.effective_date || today();
    if (eff < today()) fail(400, 'วันที่มีผลต้องไม่ย้อนหลัง');
    await esign(c, b, `อนุมัติ ${x.no}`);
    return c.json(await update(c, 'dars', x.id, {
      status: 'APPROVED', impact_food_safety: impact, approve_comment: b.comment || null, approved_by: u.id, approved_at: nowIso(), effective_date: eff,
      training_required: b.training_required !== undefined ? bool(b.training_required) : x.training_required,
      distribute_depts: b.distribute_depts ? deptList(b.distribute_depts) : x.distribute_depts,
    }, b.comment));
  });
  app.post('/api/dars/:id/publish', async (c) => {
    need(c, 'dar_publish');
    const db = c.env.DB; const u = c.get('user'); const b = await json(c);
    const x = await getDar(c, intOr(c.req.param('id')));
    if (x.status !== 'APPROVED') fail(400, 'DAR นี้ยังไม่ได้รับอนุมัติ');
    await esign(c, b, `ประกาศใช้ ${x.no}`);
    const eff = x.effective_date || today();
    const cur = await current(db, x.doc_code);
    const meta = { dar_id: x.id, change_summary: x.change_desc, training_required: x.training_required, distribute_depts: x.distribute_depts || x.dept };
    let doc = null;
    if (x.req_type === 'CANCEL') {
      if (cur) await update(c, 'documents', cur.id, { status: 'OBSOLETE', obsolete_date: eff }, `${x.no}: ยกเลิกเอกสาร`);
    } else if (cur && cur.status === 'DRAFT') {
      // first issue of a draft in the register: the draft becomes the effective revision
      doc = await update(c, 'documents', cur.id, { ...meta, status: 'EFFECTIVE', title: x.doc_title || cur.title, effective_date: eff, review_due: addDays(eff, 365) }, `${x.no}: ประกาศใช้ครั้งแรก`);
    } else {
      if (cur) await update(c, 'documents', cur.id, { status: 'OBSOLETE', obsolete_date: eff }, `${x.no}: แทนที่ด้วยฉบับใหม่`);
      doc = await insert(c, 'documents', {
        code: x.doc_code, title: x.doc_title || cur?.title, doc_type: x.doc_type || x.doc_code.split('-')[0], dept: x.dept, rev: cur ? nextRev(cur.rev) : '00',
        status: 'EFFECTIVE', owner: cur?.owner, parent_code: cur?.parent_code, frequency: cur?.frequency, retention: cur?.retention,
        effective_date: eff, review_due: addDays(eff, 365), ...meta,
      });
    }
    // FO-VPR-QA-05: recall every copy of the replaced revision, issue the new one to each distributed department
    if (cur && (!doc || doc.id !== cur.id)) {
      await run(db, `UPDATE doc_distribution SET status = 'RECALLED', recalled_at = ?, recalled_by = ?, recall_note = ? WHERE document_id = ? AND status = 'ISSUED'`,
        nowIso(), u.id, `${x.no}: ${x.req_type === 'CANCEL' ? 'ยกเลิกเอกสาร' : `แทนที่ด้วย Rev.${doc?.rev}`}`, cur.id);
    }
    if (doc) {
      const depts = doc.distribute_depts === 'ALL' ? Object.keys(DEPTS).filter((k) => k !== 'EXT') : String(doc.distribute_depts || doc.dept).split(',');
      await db.batch(depts.map((d) => db.prepare(`INSERT INTO doc_distribution (document_id, doc_code, rev, dar_no, dept, copy_type, location, issued_at, created_by)
        VALUES (?,?,?,?,?,'ELECTRONIC','ระบบ QMS-VPR',?,?)`).bind(doc.id, doc.code, doc.rev, x.no, d, nowIso(), u.id)));
      // the approved file attached to the DAR becomes the controlled copy of the new revision
      await run(db, `INSERT INTO attachments (entity, entity_id, name, mime, size, caption, data, created_by)
        SELECT 'document', ?, name, mime, size, COALESCE(caption, '') || ' (${x.no})', data, ? FROM attachments WHERE entity = 'dar' AND entity_id = ? AND status = 'ACTIVE'`,
      String(doc.id), u.id, String(x.id));
      // in-app checklist forms carry the new revision in their header
      await run(db, 'UPDATE form_templates SET rev = ? WHERE code = ?', doc.rev, doc.code);
      if (x.training_required) {
        const courses = await all(db, "SELECT id FROM courses WHERE status = 'ACTIVE' AND (sop = ? OR sop = ?)", doc.code, doc.parent_code || '-');
        const ids = courses.length ? courses.map((k) => k.id) : [null];
        await db.batch(ids.map((k) => db.prepare(`INSERT INTO doc_retrain (dar_id, document_id, doc_code, rev, course_id, effective_date, created_by) VALUES (?,?,?,?,?,?,?)`)
          .bind(x.id, doc.id, doc.code, doc.rev, k, eff, u.id)));
      }
    } else {
      await run(db, 'UPDATE form_templates SET active = 0 WHERE code = ?', x.doc_code);
    }
    return c.json(await update(c, 'dars', x.id, { status: 'EFFECTIVE', published_by: u.id, published_at: nowIso(), document_id: doc?.id ?? null }, 'ประกาศใช้และแจกจ่าย'));
  });

  // ---------- distribution & recall register (FO-VPR-QA-05) ----------
  app.get('/api/doc-distribution', async (c) => {
    const u = c.get('user');
    const rows = await all(c.env.DB, `SELECT r.*, d.title, iu.name issued_name, cu.name recalled_name FROM doc_distribution r JOIN documents d ON d.id = r.document_id
      LEFT JOIN users iu ON iu.id = r.created_by LEFT JOIN users cu ON cu.id = r.recalled_by
      ${seeAll(u) ? '' : 'WHERE r.dept = ?'} ORDER BY r.id DESC LIMIT 1000`, ...(seeAll(u) ? [] : [u.dept || '-']));
    return c.json(rows);
  });
  app.post('/api/doc-distribution', async (c) => {
    need(c, 'doc_admin');
    const b = await json(c);
    const d = await one(c.env.DB, 'SELECT * FROM documents WHERE id = ?', intOr(b.document_id));
    if (!d || d.status !== 'EFFECTIVE') fail(400, 'แจกจ่ายได้เฉพาะเอกสารฉบับที่ใช้งาน');
    const dept = reqStr(b.dept, 'แผนกที่รับ').toUpperCase(); if (!DEPTS[dept]) fail(400, 'แผนกไม่ถูกต้อง');
    return c.json(await insert(c, 'doc_distribution', { document_id: d.id, doc_code: d.code, rev: d.rev, dar_no: b.dar_no || null, dept,
      copy_type: b.copy_type === 'PAPER' ? 'PAPER' : 'ELECTRONIC', copy_no: b.copy_no || null, location: reqStr(b.location, 'จุดวาง/ผู้ถือเอกสาร'), issued_at: nowIso() }));
  });
  app.post('/api/doc-distribution/:id/recall', async (c) => {
    need(c, 'doc_admin');
    const b = await json(c);
    const r = await one(c.env.DB, 'SELECT * FROM doc_distribution WHERE id = ?', intOr(c.req.param('id')));
    if (!r || r.status !== 'ISSUED') fail(400, 'สำเนานี้เรียกคืนแล้ว');
    return c.json(await update(c, 'doc_distribution', r.id, { status: 'RECALLED', recalled_at: nowIso(), recalled_by: c.get('user').id, recall_note: reqStr(b.note, 'บันทึกการเรียกคืน (เช่น ทำลาย/ประทับ OBSOLETE)') }, b.note));
  });

  // ---------- external documents register (FO-VPR-QA-06) ----------
  const EXT_CATS = { LAW: 'กฎหมาย/ประกาศ อย.', STANDARD: 'มาตรฐาน (ISO/Codex/GHPs)', CUSTOMER: 'ข้อกำหนดลูกค้า', SUPPLIER: 'Spec / เอกสารผู้ผลิต', OTHER: 'อื่น ๆ' };
  app.get('/api/doc-external', async (c) => c.json({ cats: EXT_CATS, rows: await all(c.env.DB, `SELECT e.*, (e.next_check IS NOT NULL AND e.next_check < date('now') AND e.status = 'ACTIVE') check_overdue
    FROM doc_external e ORDER BY e.status, e.category, e.no`) }));
  const extFields = (b) => ({
    title: reqStr(b.title, 'ชื่อเอกสาร'), category: EXT_CATS[b.category] ? b.category : fail(400, 'กรุณาเลือกประเภท'),
    source: b.source || null, ref_no: b.ref_no || null, version: b.version || null, issue_date: b.issue_date || null,
    dept: b.dept || null, related_docs: b.related_docs || null, remarks: b.remarks || null,
  });
  app.post('/api/doc-external', async (c) => {
    need(c, 'doc_admin');
    const b = await json(c);
    return c.json(await insert(c, 'doc_external', { no: await nextNo(c.env.DB, 'EXT'), ...extFields(b), last_checked: today(), next_check: addDays(today(), 30), check_result: 'ขึ้นทะเบียน' }));
  });
  app.put('/api/doc-external/:id', async (c) => {
    need(c, 'doc_admin');
    const b = await json(c); const id = intOr(c.req.param('id'));
    if (b.check) {
      // monthly check for changes in law / customer requirements (SOP-VPR-QA-01 step 4)
      const patch = { last_checked: today(), next_check: addDays(today(), 30), check_result: reqStr(b.check_result, 'ผลการตรวจการเปลี่ยนแปลง') };
      if (b.version) patch.version = b.version;
      if (b.status === 'SUPERSEDED') patch.status = 'SUPERSEDED';
      return c.json(await update(c, 'doc_external', id, patch, patch.check_result));
    }
    return c.json(await update(c, 'doc_external', id, extFields(b), reqStr(b.reason, 'เหตุผลการแก้ไข')));
  });

  // ---------- retraining raised by document changes (feeds FO-VPR-QA-10) ----------
  app.get('/api/doc-retrain', async (c) => {
    const db = c.env.DB;
    const rows = await all(db, `SELECT r.*, k.code course_code, k.name course_name, k.roles, x.no dar_no, x.approved_at, IFNULL(d.distribute_depts, d.dept) depts FROM doc_retrain r
      LEFT JOIN courses k ON k.id = r.course_id LEFT JOIN dars x ON x.id = r.dar_id LEFT JOIN documents d ON d.id = r.document_id ORDER BY r.id DESC LIMIT 200`);
    const users = await all(db, "SELECT id, role, dept FROM users WHERE active = 1 AND role != 'EXT'");
    for (const r of rows) {
      if (!r.course_id) { r.required = null; r.done = null; continue; }
      const roles = (r.roles || 'ALL').split(',').map((s) => s.trim());
      const depts = String(r.depts || '').split(',');
      // people who must retrain: course roles x departments the document is distributed to
      const req = users.filter((u) => (roles.includes('ALL') || roles.includes(u.role)) && (depts.includes('ALL') || depts.includes(u.dept)));
      const done = await one(db, `SELECT COUNT(DISTINCT user_id) n FROM training_records WHERE course_id = ? AND status = 'ACTIVE' AND result = 'PASS' AND trained_on >= ?
        AND user_id IN (${req.map(() => '?').join(',') || 'NULL'})`, r.course_id, (r.approved_at || r.created_at).slice(0, 10), ...req.map((u) => u.id));
      r.required = req.length; r.done = done?.n || 0;
    }
    return c.json(rows);
  });
}
