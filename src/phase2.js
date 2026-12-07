// QMS-VPR Phase 2: photo attachments, PRP checklist engine, training, supplier (FO-01/17/17),
// HACCP / OPRP plan (FO-42..45), TACCP (FO-65) and VACCP (FO-67).
export function registerPhase2(app, h) {
  const { all, one, run, fail, today, addDays, addWorkingDays, daysBetween, setting, nextNo, audit, insert, update,
    need, esign, intOr, bool, reqStr, openNcr } = h;
  const num = (v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
  const addMonths = (date, n) => { const d = new Date(date + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
  const json = async (c) => { try { return await c.req.json(); } catch { return {}; } };

  // ---------- attachments (photos) ----------
  const ENTITIES = ['container', 'pallet_inspection', 'ncr', 'complaint', 'form_record', 'capa', 'scar', 'sorting',
    'audit_item', 'training_record', 'supplier_eval', 'dispatch', 'dar', 'document', 'sort_day'];
  const MAX_B64 = 1_400_000; // ~1 MB image; the browser resizes to 1600 px JPEG before upload
  app.get('/api/attachments', async (c) => {
    const e = c.req.query('entity'), id = c.req.query('entity_id');
    if (!e || !id) fail(400, 'ระบุ entity และ entity_id');
    return c.json(await all(c.env.DB, `SELECT a.id, a.entity, a.entity_id, a.name, a.mime, a.size, a.caption, a.status, a.created_at, u.name created_by_name
      FROM attachments a LEFT JOIN users u ON u.id = a.created_by WHERE a.entity = ? AND a.entity_id = ? AND a.status = 'ACTIVE' ORDER BY a.id`, e, String(id)));
  });
  app.get('/api/attachments/:id/raw', async (c) => {
    const a = await one(c.env.DB, 'SELECT mime, data FROM attachments WHERE id = ?', intOr(c.req.param('id')));
    if (!a) fail(404, 'ไม่พบไฟล์');
    const bin = Uint8Array.from(atob(a.data), (ch) => ch.charCodeAt(0));
    return new Response(bin, { headers: { 'content-type': a.mime, 'cache-control': 'private, max-age=86400' } });
  });
  app.post('/api/attachments', async (c) => {
    need(c, 'attach');
    const b = await json(c);
    if (!ENTITIES.includes(b.entity)) fail(400, 'ประเภทเอกสารแนบไม่ถูกต้อง');
    const entityId = reqStr(String(b.entity_id ?? ''), 'เลขที่อ้างอิง');
    const mime = String(b.mime || '');
    if (!/^image\/(jpeg|png|webp)$|^application\/pdf$/.test(mime)) fail(400, 'รองรับเฉพาะรูปภาพ JPEG/PNG/WebP หรือ PDF');
    const data = String(b.data || '').replace(/^data:[^,]+,/, '');
    if (!data || !/^[A-Za-z0-9+/=]+$/.test(data)) fail(400, 'ข้อมูลไฟล์ไม่ถูกต้อง');
    if (data.length > MAX_B64) fail(400, 'ไฟล์ใหญ่เกิน 1 MB (ระบบย่อรูปอัตโนมัติ — PDF กรุณาลดขนาด)');
    const size = Math.floor((data.length * 3) / 4);
    const row = await one(c.env.DB, `INSERT INTO attachments (entity, entity_id, name, mime, size, caption, data, created_by)
      VALUES (?,?,?,?,?,?,?,?) RETURNING id, entity, entity_id, name, mime, size, caption, created_at`,
      b.entity, entityId, String(b.name || 'photo.jpg').slice(0, 120), mime, size, b.caption ? String(b.caption).slice(0, 300) : null, data, c.get('user').id);
    await audit(c, 'attachments', row.id, 'CREATE', null, row);
    return c.json(row);
  });
  app.post('/api/attachments/:id/void', async (c) => {
    need(c, 'attach');
    const b = await json(c);
    const reason = reqStr(b.reason, 'เหตุผลการยกเลิก');
    const a = await one(c.env.DB, 'SELECT id, created_by FROM attachments WHERE id = ?', intOr(c.req.param('id')));
    if (!a) fail(404, 'ไม่พบไฟล์');
    const u = c.get('user');
    if (a.created_by !== u.id && !['HOT', 'QCH'].includes(u.role)) fail(403, 'ยกเลิกได้เฉพาะผู้แนบ หรือหัวหน้า QC / Head of Technical');
    return c.json(await update(c, 'attachments', a.id, { status: 'VOID' }, reason));
  });

  // ---------- PRP checklist engine (FO-VPR-QA-21..41, 66, FO-VPR-WH-03, FO-VPR-QC-01) ----------
  async function templatesWithStatus(db) {
    const rows = await all(db, `SELECT t.code, t.name, t.sop, t.category, t.frequency, t.freq_days, t.areas, t.ref_label, t.rev,
      (SELECT MAX(record_date) FROM form_records r WHERE r.form_code = t.code AND r.status = 'ACTIVE') last_date,
      (SELECT COUNT(*) FROM form_records r WHERE r.form_code = t.code AND r.status = 'ACTIVE' AND r.overall = 'FAIL' AND r.record_date >= date('now','-30 days')) fails_30d,
      (SELECT COUNT(*) FROM form_records r WHERE r.form_code = t.code AND r.status = 'ACTIVE' AND r.verified_by IS NULL) unverified
      FROM form_templates t WHERE t.active = 1 ORDER BY t.code`);
    const d = today();
    for (const r of rows) {
      r.next_due = r.freq_days > 0 ? (r.last_date ? addDays(r.last_date, Math.round(r.freq_days)) : d) : null;
      r.due_state = r.freq_days > 0 ? (r.next_due < d ? 'OVERDUE' : r.next_due === d ? 'DUE' : 'OK') : 'EVENT';
    }
    return rows;
  }
  app.get('/api/form-templates', async (c) => c.json(await templatesWithStatus(c.env.DB)));
  app.get('/api/form-templates/:code', async (c) => {
    const t = await one(c.env.DB, 'SELECT * FROM form_templates WHERE code = ?', c.req.param('code'));
    if (!t) fail(404, 'ไม่พบแบบฟอร์ม');
    t.items = JSON.parse(t.items);
    return c.json(t);
  });

  function evaluate(items, results, tol) {
    const byNo = Object.fromEntries((results || []).map((r) => [Number(r.no), r]));
    const out = []; let fails = 0;
    for (const it of items) {
      const r = byNo[it.no] || {};
      let res = r.result, value = r.value ?? null;
      if (it.type === 'num') {
        const v = num(value);
        if (v === null) fail(400, `กรุณากรอกค่า: ${it.item}`);
        value = v;
        if (it.max !== undefined) res = v <= it.max ? 'P' : 'F';
        else if (it.tolerance_of !== undefined) {
          const ref = num(byNo[items[it.tolerance_of].no]?.value);
          if (ref === null) fail(400, `กรุณากรอกค่า: ${items[it.tolerance_of].item}`);
          res = Math.abs(v - ref) <= tol ? 'P' : 'F';
        } else res = res || 'NA';
      } else if (it.type === 'text') {
        res = 'NA'; value = value ? String(value).slice(0, 300) : null;
      } else if (!['P', 'F', 'NA'].includes(res)) fail(400, `กรุณาเลือกผล ผ่าน/ไม่ผ่าน: ${it.item}`);
      if (res === 'F') fails++;
      out.push({ no: it.no, item: it.item, standard: it.standard, type: it.type, value, result: res, note: r.note ? String(r.note).slice(0, 300) : null });
    }
    return { out, fails };
  }
  app.get('/api/form-records', async (c) => {
    const code = c.req.query('form_code');
    const p = []; let w = "r.status = 'ACTIVE'";
    if (code) { w += ' AND r.form_code = ?'; p.push(code); }
    return c.json(await all(c.env.DB, `SELECT r.id, r.no, r.form_code, r.form_rev, r.record_date, r.shift, r.area, r.ref, r.overall, r.fail_count,
      r.corrective, r.ncr_id, n.no ncr_no, r.verified_at, v.name verified_by_name, u.name created_by_name, r.created_at, t.name form_name,
      (SELECT COUNT(*) FROM attachments a WHERE a.entity = 'form_record' AND a.entity_id = CAST(r.id AS TEXT) AND a.status = 'ACTIVE') photos
      FROM form_records r JOIN form_templates t ON t.code = r.form_code LEFT JOIN users u ON u.id = r.created_by LEFT JOIN users v ON v.id = r.verified_by
      LEFT JOIN ncrs n ON n.id = r.ncr_id WHERE ${w} ORDER BY r.record_date DESC, r.id DESC LIMIT 300`, ...p));
  });
  app.get('/api/form-records/:id', async (c) => {
    const r = await one(c.env.DB, `SELECT r.*, t.name form_name, t.sop, t.ref_label, u.name created_by_name, v.name verified_by_name, n.no ncr_no
      FROM form_records r JOIN form_templates t ON t.code = r.form_code LEFT JOIN users u ON u.id = r.created_by
      LEFT JOIN users v ON v.id = r.verified_by LEFT JOIN ncrs n ON n.id = r.ncr_id WHERE r.id = ?`, intOr(c.req.param('id')));
    if (!r) fail(404, 'ไม่พบบันทึก');
    r.results = JSON.parse(r.results);
    return c.json(r);
  });
  app.post('/api/form-records', async (c) => {
    need(c, 'prp');
    const b = await json(c);
    const t = await one(c.env.DB, 'SELECT * FROM form_templates WHERE code = ? AND active = 1', b.form_code);
    if (!t) fail(400, 'ไม่พบแบบฟอร์ม');
    const date = b.record_date || today();
    if (date > today()) fail(400, 'วันที่บันทึกต้องไม่เกินวันนี้');
    const tol = Number(await setting(c.env.DB, 'scale_tolerance_g', '1'));
    const { out, fails } = evaluate(JSON.parse(t.items), b.results, tol);
    if (fails) reqStr(b.corrective, 'การแก้ไข (Correction/Corrective action) สำหรับรายการที่ไม่ผ่าน');
    const no = await nextNo(c.env.DB, t.code.replace('FO-VPR-', 'R'));
    let ncr = null;
    if (fails && bool(b.open_ncr)) {
      ncr = await openNcr(c, { pallet_id: null, lot_id: null, source: 'OTHER', severity: b.ncr_severity === 'CRITICAL' ? 'CRITICAL' : 'MAJOR',
        description: `${t.code} ${t.name} (${no}) ไม่ผ่าน ${fails} รายการ: ${out.filter((x) => x.result === 'F').map((x) => x.item).join(', ')}`.slice(0, 500) });
    }
    const row = await insert(c, 'form_records', {
      no, form_code: t.code, form_rev: t.rev, record_date: date, shift: b.shift || null, area: b.area || null, ref: b.ref ? String(b.ref).slice(0, 200) : null,
      results: JSON.stringify(out), overall: fails ? 'FAIL' : 'PASS', fail_count: fails, corrective: b.corrective || null,
      remarks: b.remarks || null, ncr_id: ncr?.id ?? null,
    });
    return c.json({ ...row, ncr_no: ncr?.no ?? null });
  });
  app.post('/api/form-records/:id/verify', async (c) => {
    need(c, 'prp_verify');
    const b = await json(c);
    const r = await one(c.env.DB, 'SELECT * FROM form_records WHERE id = ?', intOr(c.req.param('id')));
    if (!r) fail(404, 'ไม่พบบันทึก');
    if (r.verified_by) fail(400, 'ทวนสอบแล้ว');
    if (r.created_by === c.get('user').id) fail(400, 'ผู้ทวนสอบต้องไม่ใช่ผู้บันทึก');
    await esign(c, b, `ทวนสอบ ${r.no}`);
    return c.json(await update(c, 'form_records', r.id, { verified_by: c.get('user').id, verified_at: h.nowIso() }, b.remark || 'ทวนสอบบันทึก'));
  });

  // ---------- training (SOP-VPR-QA-03) ----------
  app.get('/api/courses', async (c) => c.json(await all(c.env.DB, "SELECT * FROM courses ORDER BY code")));
  app.post('/api/courses', async (c) => {
    need(c, 'training');
    const b = await json(c);
    return c.json(await insert(c, 'courses', { code: reqStr(b.code, 'รหัสหลักสูตร').toUpperCase(), name: reqStr(b.name, 'ชื่อหลักสูตร'),
      sop: b.sop || null, roles: b.roles || 'ALL', validity_months: intOr(b.validity_months, 12) }));
  });
  app.put('/api/courses/:id', async (c) => {
    need(c, 'training');
    const b = await json(c);
    return c.json(await update(c, 'courses', intOr(c.req.param('id')), { name: b.name, sop: b.sop, roles: b.roles,
      validity_months: b.validity_months !== undefined ? intOr(b.validity_months, 12) : undefined, status: b.status }, reqStr(b.reason, 'เหตุผลการแก้ไข')));
  });
  app.get('/api/training-records', async (c) => {
    const uid = c.req.query('user_id');
    return c.json(await all(c.env.DB, `SELECT r.*, k.code course_code, k.name course_name FROM training_records r JOIN courses k ON k.id = r.course_id
      WHERE r.status = 'ACTIVE' ${uid ? 'AND r.user_id = ?' : ''} ORDER BY r.trained_on DESC, r.id DESC LIMIT 500`, ...(uid ? [intOr(uid)] : [])));
  });
  app.post('/api/training-records', async (c) => {
    need(c, 'training');
    const b = await json(c);
    const k = await one(c.env.DB, 'SELECT * FROM courses WHERE id = ?', intOr(b.course_id));
    if (!k) fail(400, 'กรุณาเลือกหลักสูตร');
    let name = b.employee_name, position = b.position;
    if (b.user_id) {
      const u = await one(c.env.DB, 'SELECT * FROM users WHERE id = ?', intOr(b.user_id));
      if (!u) fail(400, 'ไม่พบผู้ใช้');
      name = u.name; position = position || h.ROLES[u.role];
    }
    reqStr(name, 'ชื่อพนักงาน');
    const trained = b.trained_on || today();
    const score = num(b.score);
    const result = b.result === 'FAIL' ? 'FAIL' : 'PASS';
    return c.json(await insert(c, 'training_records', {
      no: await nextNo(c.env.DB, 'TR'), course_id: k.id, user_id: b.user_id ? intOr(b.user_id) : null, employee_name: name, position: position || null,
      trained_on: trained, trainer: b.trainer || null, method: b.method || null, score, result,
      expires_on: result === 'PASS' ? addMonths(trained, k.validity_months) : null,
    }));
  });
  app.put('/api/training-records/:id', async (c) => {
    need(c, 'training');
    const b = await json(c);
    return c.json(await update(c, 'training_records', intOr(c.req.param('id')), { effectiveness: b.effectiveness, status: b.status }, reqStr(b.reason, 'เหตุผล')));
  });
  app.get('/api/training-matrix', async (c) => {
    const db = c.env.DB;
    const users = await all(db, "SELECT id, name, role, dept FROM users WHERE active = 1 AND role != 'EXT' ORDER BY role, name");
    const courses = await all(db, "SELECT id, code, name, roles, validity_months FROM courses WHERE status = 'ACTIVE' ORDER BY code");
    const recs = await all(db, "SELECT user_id, course_id, MAX(expires_on) exp, MAX(trained_on) last FROM training_records WHERE status = 'ACTIVE' AND result = 'PASS' AND user_id IS NOT NULL GROUP BY user_id, course_id");
    const map = Object.fromEntries(recs.map((r) => [`${r.user_id}:${r.course_id}`, r.exp]));
    const lastOn = Object.fromEntries(recs.map((r) => [`${r.user_id}:${r.course_id}`, r.last]));
    // a revised document flagged for retraining (DAR, SOP-VPR-QA-01) needs training on or after its approval date
    const rt = await all(db, `SELECT r.course_id, MAX(date(COALESCE(x.approved_at, r.created_at))) since, GROUP_CONCAT(r.doc_code || ' Rev.' || r.rev, ', ') docs,
      ',' || GROUP_CONCAT(IFNULL(d.distribute_depts, d.dept), ',') || ',' depts
      FROM doc_retrain r LEFT JOIN dars x ON x.id = r.dar_id LEFT JOIN documents d ON d.id = r.document_id WHERE r.status = 'OPEN' AND r.course_id IS NOT NULL GROUP BY r.course_id`).catch(() => []);
    const retrain = Object.fromEntries(rt.map((r) => [r.course_id, r]));
    const d = today(), soon = addDays(d, 30);
    let required = 0, ok = 0;
    const rows = users.map((u) => ({ ...u, cells: courses.map((k) => {
      const roles = (k.roles || 'ALL').split(',').map((x) => x.trim());
      if (!roles.includes('ALL') && !roles.includes(u.role)) return { s: '-' };
      required++;
      const exp = map[`${u.id}:${k.id}`];
      if (!exp) return { s: 'MISSING' };
      if (exp < d) return { s: 'EXPIRED', exp };
      const r = retrain[k.id];
      if (r && (r.depts.includes(',ALL,') || r.depts.includes(`,${u.dept},`)) && (lastOn[`${u.id}:${k.id}`] || '') < r.since) return { s: 'RETRAIN', exp, docs: r.docs };
      ok++;
      return { s: exp <= soon ? 'EXPIRING' : 'OK', exp };
    }) }));
    return c.json({ courses, rows, required, ok, pct: required ? Math.round((ok / required) * 1000) / 10 : null });
  });
  app.get('/api/health-checks', async (c) => c.json(await all(c.env.DB, `SELECT h.*, (h.next_due < date('now')) overdue,
    (h.next_due < date('now','+30 days')) due_soon FROM health_checks h WHERE h.status = 'ACTIVE'
    AND h.id = (SELECT MAX(id) FROM health_checks x WHERE x.employee_name = h.employee_name AND x.status = 'ACTIVE') ORDER BY h.next_due`)));
  app.post('/api/health-checks', async (c) => {
    need(c, 'training');
    const b = await json(c);
    const d = b.check_date || today();
    return c.json(await insert(c, 'health_checks', { employee_name: reqStr(b.employee_name, 'ชื่อพนักงาน'), user_id: b.user_id ? intOr(b.user_id) : null,
      position: b.position || null, check_date: d, next_due: b.next_due || addDays(d, 365),
      result: ['FIT', 'FIT_COND', 'UNFIT'].includes(b.result) ? b.result : fail(400, 'กรุณาเลือกผลตรวจ'), note: b.note || null }));
  });

  // ---------- supplier: evaluation FO-01, scorecard FO-17, SCAR FO-18 (SOP-VPR-QA-05) ----------
  app.get('/api/supplier-evals', async (c) => c.json(await all(c.env.DB, `SELECT e.*, a.name approved_by_name FROM supplier_evaluations e
    LEFT JOIN users a ON a.id = e.approved_by ORDER BY e.id DESC LIMIT 200`)));
  app.post('/api/supplier-evals', async (c) => {
    need(c, 'supplier');
    const b = await json(c);
    const crit = (b.criteria || []).map((x) => ({ name: String(x.name), weight: Number(x.weight) || 0, score: Math.max(0, Math.min(5, Number(x.score) || 0)) }));
    const W = crit.reduce((a, x) => a + x.weight, 0);
    if (!crit.length || !W) fail(400, 'กรุณาให้คะแนนเกณฑ์การประเมิน');
    const total = Math.round((crit.reduce((a, x) => a + (x.score / 5) * x.weight, 0) / W) * 1000) / 10;
    const certOk = bool(b.cert_ok);
    let sup = null;
    if (b.supplier_id) sup = await one(c.env.DB, 'SELECT * FROM suppliers WHERE id = ?', intOr(b.supplier_id));
    const result = total >= 70 && certOk ? 'PASS' : 'FAIL';
    return c.json(await insert(c, 'supplier_evaluations', {
      no: await nextNo(c.env.DB, 'SEV'), supplier_id: sup?.id ?? null, supplier_name: sup?.name || reqStr(b.supplier_name, 'ชื่อผู้ผลิต'),
      country: b.country || sup?.country || null, criteria: JSON.stringify(crit), total_pct: total, cert_ok: certOk,
      certificate: b.certificate || null, cert_expiry: b.cert_expiry || null, result,
      risk_level: total >= 85 ? 'LOW' : total >= 70 ? 'MEDIUM' : 'HIGH', remarks: b.remarks || null,
    }));
  });
  app.post('/api/supplier-evals/:id/approve', async (c) => {
    need(c, 'supplier_approve');
    const b = await json(c);
    const e = await one(c.env.DB, 'SELECT * FROM supplier_evaluations WHERE id = ?', intOr(c.req.param('id')));
    if (!e) fail(404, 'ไม่พบผลประเมิน');
    if (e.approved_by) fail(400, 'อนุมัติแล้ว');
    if (e.result !== 'PASS') fail(400, 'ผลประเมินไม่ผ่าน (ต้อง ≥ 70% และมีใบรับรอง GMP/HACCP) จึงอนุมัติเข้า ASL ไม่ได้');
    let newCode = null;
    if (!e.supplier_id) {
      newCode = reqStr(b.code, 'รหัสผู้ผลิตใหม่').toUpperCase();
      if (await one(c.env.DB, 'SELECT id FROM suppliers WHERE code = ?', newCode)) fail(400, `รหัสผู้ผลิต ${newCode} มีอยู่แล้ว`);
    }
    await esign(c, b, `อนุมัติผู้ผลิต ${e.no}`);
    const row = await update(c, 'supplier_evaluations', e.id, { approved_by: c.get('user').id, approved_at: h.nowIso() }, 'อนุมัติเข้า ASL');
    if (e.supplier_id) {
      await update(c, 'suppliers', e.supplier_id, { asl_status: 'APPROVED', risk_level: e.risk_level,
        certificate: e.certificate || undefined, cert_expiry: e.cert_expiry || undefined }, `อนุมัติจาก ${e.no}`);
    } else {
      const s = await insert(c, 'suppliers', { code: newCode, name: e.supplier_name, country: e.country, certificate: e.certificate,
        cert_expiry: e.cert_expiry, asl_status: 'APPROVED', risk_level: e.risk_level });
      await update(c, 'supplier_evaluations', e.id, { supplier_id: s.id }, 'ผูกกับทะเบียนผู้ผลิต');
    }
    return c.json(row);
  });

  async function autoScore(db, supplierId, period) {
    const from = `${period}-01`, to = addMonths(from, 1);
    const lots = await one(db, `SELECT COUNT(DISTINCT l.id) n FROM lots l JOIN containers k ON k.id = l.container_id
      WHERE k.supplier_id = ? AND l.created_at >= ? AND l.created_at < ?`, supplierId, from, to);
    const bad = await one(db, `SELECT COUNT(DISTINCT p.lot_id) failed, SUM(i.critical) crit FROM pallet_inspections i JOIN pallets p ON p.id = i.pallet_id
      JOIN containers k ON k.id = p.container_id WHERE k.supplier_id = ? AND i.created_at >= ? AND i.created_at < ? AND i.result = 'FAIL'`, supplierId, from, to);
    const cmp = await one(db, `SELECT COUNT(*) n FROM complaints m JOIN skus s ON s.id = m.sku_id WHERE s.supplier_id = ? AND m.created_at >= ? AND m.created_at < ?`, supplierId, from, to);
    // FG module lots (FO-VPR-WH-01/02, SOP-VPR-QA-05 ข้อ 3): matched by supplier code or name; not passed = PC/H/R, Critical = went to Hold
    const fg = await one(db, `SELECT COUNT(*) n, SUM(l.lot_result IN ('PC','H','R')) failed,
      SUM(l.lot_result IN ('H','R') OR l.hold_decision IS NOT NULL) crit FROM fg_lots l JOIN suppliers s ON s.id = ?
      WHERE (UPPER(TRIM(l.supplier)) = UPPER(s.code) OR UPPER(TRIM(l.supplier)) = UPPER(TRIM(s.name))) AND l.lot_result IS NOT NULL
      AND l.created_at >= ? AND l.created_at < ?`, supplierId, from, to).catch(() => null);
    return { lots_total: (lots?.n || 0) + (fg?.n || 0), lots_failed: (bad?.failed || 0) + (fg?.failed || 0),
      criticals: (bad?.crit || 0) + (fg?.crit || 0), complaints: cmp?.n || 0 };
  }
  // weights: lot acceptance 40, critical defects 20, complaints 10, documents on time 15, SCAR response 15 -> pass >= 80
  function scoreOf(a, docs, scar) {
    const acc = a.lots_total ? 1 - a.lots_failed / a.lots_total : 1;
    return Math.round((acc * 40 + Math.max(0, 20 - 10 * a.criticals) + Math.max(0, 10 - 5 * a.complaints) + (docs / 100) * 15 + (scar / 100) * 15) * 10) / 10;
  }
  app.get('/api/supplier-scorecards', async (c) => {
    const period = c.req.query('period') || today().slice(0, 7);
    const db = c.env.DB;
    const sups = await all(db, "SELECT id, code, name, asl_status FROM suppliers WHERE status = 'ACTIVE' ORDER BY code");
    const saved = Object.fromEntries((await all(db, 'SELECT * FROM supplier_scorecards WHERE period = ?', period)).map((r) => [r.supplier_id, r]));
    const rows = [];
    for (const s of sups) {
      const a = await autoScore(db, s.id, period);
      rows.push({ ...s, period, ...a, saved: saved[s.id] || null, preview: scoreOf(a, saved[s.id]?.docs_ontime_pct ?? 100, saved[s.id]?.scar_response_pct ?? 100) });
    }
    return c.json(rows);
  });
  app.post('/api/supplier-scorecards', async (c) => {
    need(c, 'supplier');
    const b = await json(c);
    const period = String(b.period || '');
    if (!/^\d{4}-\d{2}$/.test(period)) fail(400, 'รูปแบบงวดต้องเป็น YYYY-MM');
    const sid = intOr(b.supplier_id);
    if (!(await one(c.env.DB, 'SELECT id FROM suppliers WHERE id = ?', sid))) fail(400, 'ไม่พบผู้ผลิต');
    const docs = Math.max(0, Math.min(100, num(b.docs_ontime_pct) ?? 100)), scar = Math.max(0, Math.min(100, num(b.scar_response_pct) ?? 100));
    const a = await autoScore(c.env.DB, sid, period);
    const score = scoreOf(a, docs, scar);
    const old = await one(c.env.DB, 'SELECT * FROM supplier_scorecards WHERE supplier_id = ? AND period = ?', sid, period);
    // SOP-VPR-QA-05 ข้อ 3: < 80 % = SCAR + strict sampling · < 60 % two months running = suspend
    const prevPeriod = addMonths(`${period}-01`, -1).slice(0, 7);
    const prev = await one(c.env.DB, 'SELECT score FROM supplier_scorecards WHERE supplier_id = ? AND period = ?', sid, prevPeriod);
    const suspend = score < 60 && prev && prev.score < 60;
    const vals = { ...a, docs_ontime_pct: docs, scar_response_pct: scar, score, result: suspend ? 'SUSPEND' : score >= 80 ? 'PASS' : 'FAIL', remarks: b.remarks || null };
    const row = old ? await update(c, 'supplier_scorecards', old.id, vals, b.reason || 'คำนวณคะแนนใหม่')
      : await insert(c, 'supplier_scorecards', { supplier_id: sid, period, ...vals });
    if (suspend) await update(c, 'suppliers', sid, { asl_status: 'SUSPENDED' }, `Scorecard ต่ำกว่า 60% 2 เดือนติด (${prevPeriod} ${prev.score}%, ${period} ${score}%) → ระงับ (SOP-VPR-QA-05)`);
    return c.json(row);
  });

  app.get('/api/scars', async (c) => c.json(await all(c.env.DB, `SELECT x.*, s.code supplier_code, s.name supplier_name, n.no ncr_no,
    (x.status IN ('OPEN') AND x.response_due < date('now')) overdue FROM scars x JOIN suppliers s ON s.id = x.supplier_id
    LEFT JOIN ncrs n ON n.id = x.ncr_id ORDER BY x.id DESC LIMIT 300`)));
  app.post('/api/scars', async (c) => {
    need(c, 'supplier');
    const b = await json(c);
    let supplierId = intOr(b.supplier_id, null), ncr = null, lotId = null, late = '';
    if (b.ncr_id) {
      ncr = await one(c.env.DB, `SELECT n.*, k.supplier_id sup FROM ncrs n LEFT JOIN lots l ON l.id = n.lot_id LEFT JOIN containers k ON k.id = l.container_id WHERE n.id = ?`, intOr(b.ncr_id));
      if (!ncr) fail(400, 'ไม่พบ NCR');
      supplierId = supplierId || ncr.sup; lotId = ncr.lot_id;
      if (addWorkingDays(ncr.created_at.slice(0, 10), 2) < today()) late = ' [ออกเกิน 2 วันทำการหลังพบปัญหา]';
    }
    if (!supplierId) fail(400, 'กรุณาเลือกผู้ผลิต');
    const sev = ['CRITICAL', 'MAJOR', 'MINOR'].includes(b.severity) ? b.severity : (ncr?.severity || 'MAJOR');
    return c.json(await insert(c, 'scars', { no: await nextNo(c.env.DB, 'SCAR'), supplier_id: supplierId, ncr_id: ncr?.id ?? null, lot_id: lotId,
      issue: reqStr(b.issue || ncr?.description, 'รายละเอียดปัญหา') + late, severity: sev, response_due: addDays(today(), 7) }));
  });
  app.post('/api/scars/:id/response', async (c) => {
    need(c, 'supplier');
    const b = await json(c);
    const x = await one(c.env.DB, 'SELECT * FROM scars WHERE id = ?', intOr(c.req.param('id')));
    if (!x || x.status === 'CLOSED') fail(400, 'SCAR ปิดแล้วหรือไม่พบ');
    return c.json(await update(c, 'scars', x.id, { supplier_root_cause: reqStr(b.supplier_root_cause, 'สาเหตุจากผู้ผลิต'),
      supplier_action: reqStr(b.supplier_action, 'การแก้ไขของผู้ผลิต'), responded_at: b.responded_at || today(), status: 'RESPONDED' }, 'บันทึกคำตอบผู้ผลิต'));
  });
  app.post('/api/scars/:id/verify', async (c) => {
    need(c, 'supplier');
    const b = await json(c);
    const x = await one(c.env.DB, 'SELECT * FROM scars WHERE id = ?', intOr(c.req.param('id')));
    if (!x || x.status !== 'RESPONDED') fail(400, 'ทวนสอบได้เมื่อผู้ผลิตตอบกลับแล้ว');
    const pass = b.verify_result === 'PASS';
    await esign(c, b, `ทวนสอบ ${x.no}`);
    return c.json(await update(c, 'scars', x.id, { verify_lot: reqStr(b.verify_lot, 'Lot ถัดไปที่ใช้ทวนสอบ'), verify_result: pass ? 'PASS' : 'FAIL',
      status: pass ? 'CLOSED' : 'OPEN', closed_by: pass ? c.get('user').id : null, closed_at: pass ? h.nowIso() : null,
      response_due: pass ? undefined : addDays(today(), 7) }, pass ? 'ทวนสอบผ่าน ปิด SCAR' : 'ทวนสอบไม่ผ่าน ส่งกลับผู้ผลิต'));
  });

  // ---------- HACCP / OPRP plan (SOP-VPR-QA-15, FO-42..45) ----------
  app.get('/api/haccp', async (c) => {
    const db = c.env.DB;
    return c.json({
      fst: await all(db, "SELECT * FROM fst_members WHERE status = 'ACTIVE' ORDER BY id"),
      info: await all(db, 'SELECT h.*, u.name updated_by_name FROM haccp_info h LEFT JOIN users u ON u.id = h.updated_by ORDER BY h.rowid'),
      hazards: await all(db, "SELECT * FROM hazards WHERE status = 'ACTIVE' ORDER BY step_no, id"),
      plans: await all(db, "SELECT * FROM control_plans WHERE status = 'ACTIVE' ORDER BY code"),
      significant: Number(await setting(db, 'hazard_significant_score', '8')),
    });
  });
  app.post('/api/fst', async (c) => {
    need(c, 'haccp');
    const b = await json(c);
    return c.json(await insert(c, 'fst_members', { name: reqStr(b.name, 'ชื่อ'), position: b.position || null, team_role: b.team_role || null,
      expertise: b.expertise || null, haccp_trained: bool(b.haccp_trained) }));
  });
  app.put('/api/fst/:id', async (c) => {
    need(c, 'haccp');
    const b = await json(c);
    return c.json(await update(c, 'fst_members', intOr(c.req.param('id')), { name: b.name, position: b.position, team_role: b.team_role,
      expertise: b.expertise, haccp_trained: b.haccp_trained !== undefined ? bool(b.haccp_trained) : undefined, status: b.status }, reqStr(b.reason, 'เหตุผล')));
  });
  app.put('/api/haccp-info/:key', async (c) => {
    need(c, 'haccp');
    const b = await json(c);
    const key = c.req.param('key');
    const old = await one(c.env.DB, 'SELECT * FROM haccp_info WHERE key = ?', key);
    if (!old) fail(404, 'ไม่พบหัวข้อ');
    const reason = reqStr(b.reason, 'เหตุผลการแก้ไข');
    await run(c.env.DB, "UPDATE haccp_info SET value = ?, updated_at = datetime('now'), updated_by = ? WHERE key = ?", String(b.value ?? ''), c.get('user').id, key);
    await audit(c, 'haccp_info', key, 'UPDATE', { value: old.value }, { value: b.value }, reason);
    return c.json({ ok: true });
  });
  // Codex 2022 decision tree, then ISO 22000 8.5.2.4: a control without a measurable critical limit is managed as an OPRP
  function classify(sig, q) {
    if (!sig) return 'PRP';
    if (q.q1 === 0) return 'MODIFY';
    const ccpCandidate = q.q2 === 1 || (q.q3 === 1 && q.q4 === 0);
    if (!ccpCandidate) return q.q3 === 1 ? 'PRP' : 'PRP';
    return q.q5 === 1 ? 'CCP' : 'OPRP';
  }
  async function hazardFields(c, b) {
    const L = intOr(b.likelihood), S = intOr(b.severity);
    if (!(L >= 1 && L <= 5 && S >= 1 && S <= 5)) fail(400, 'โอกาสและความรุนแรงต้องเป็น 1–5');
    const thr = Number(await setting(c.env.DB, 'hazard_significant_score', '8'));
    const qv = (v) => (v === '' || v === null || v === undefined ? null : bool(v));
    const q = { q1: qv(b.q1), q2: qv(b.q2), q3: qv(b.q3), q4: qv(b.q4), q5: qv(b.q5) };
    const sig = L * S >= thr ? 1 : 0;
    if (sig && q.q1 === null) fail(400, 'อันตรายมีนัยสำคัญ: กรุณาตอบคำถาม Decision tree');
    const cls = classify(sig, q);
    if (cls === 'MODIFY') fail(400, 'Q1 = ไม่มีมาตรการควบคุม: ต้องกำหนด/ปรับมาตรการควบคุมก่อนบันทึก');
    if (!['BIO', 'CHEM', 'PHYS', 'ALLERGEN'].includes(b.hazard_type)) fail(400, 'กรุณาเลือกประเภทอันตราย');
    return { step_no: intOr(b.step_no, 1), step: reqStr(b.step, 'ขั้นตอน'), hazard_type: b.hazard_type, hazard: reqStr(b.hazard, 'อันตราย'),
      source: b.source || null, likelihood: L, severity: S, score: L * S, significant: sig, control_measure: b.control_measure || null,
      ...q, classification: cls, justification: sig ? reqStr(b.justification, 'เหตุผลการจัดกลุ่ม') : (b.justification || 'ไม่มีนัยสำคัญ ควบคุมด้วย PRP'),
      plan_code: b.plan_code || null };
  }
  app.post('/api/hazards', async (c) => { need(c, 'haccp'); return c.json(await insert(c, 'hazards', await hazardFields(c, await json(c)))); });
  app.put('/api/hazards/:id', async (c) => {
    need(c, 'haccp');
    const b = await json(c);
    const reason = reqStr(b.reason, 'เหตุผลการแก้ไข');
    if (b.status === 'OBSOLETE') return c.json(await update(c, 'hazards', intOr(c.req.param('id')), { status: 'OBSOLETE' }, reason));
    return c.json(await update(c, 'hazards', intOr(c.req.param('id')), await hazardFields(c, b), reason));
  });
  const planKeys = ['step', 'hazard', 'control_measure', 'criteria', 'mon_what', 'mon_how', 'mon_frequency', 'mon_who', 'correction',
    'corrective_action', 'verification', 'records', 'validation'];
  app.post('/api/control-plans', async (c) => {
    need(c, 'haccp');
    const b = await json(c);
    const o = { code: reqStr(b.code, 'รหัส').toUpperCase(), ctype: b.ctype === 'CCP' ? 'CCP' : 'OPRP' };
    for (const k of planKeys) o[k] = b[k] || null;
    for (const k of ['step', 'hazard', 'control_measure', 'criteria']) reqStr(o[k], k);
    return c.json(await insert(c, 'control_plans', o));
  });
  app.put('/api/control-plans/:id', async (c) => {
    need(c, 'haccp');
    const b = await json(c);
    const o = { status: b.status };
    for (const k of planKeys) o[k] = b[k];
    return c.json(await update(c, 'control_plans', intOr(c.req.param('id')), o, reqStr(b.reason, 'เหตุผลการแก้ไข')));
  });

  // ---------- TACCP (FO-65) / VACCP (FO-67) (SOP-VPR-QA-25, 26) ----------
  app.get('/api/threats', async (c) => c.json(await all(c.env.DB, `SELECT t.*, (t.review_due IS NOT NULL AND t.review_due < date('now')) review_overdue
    FROM threat_assessments t WHERE t.status = 'ACTIVE' ORDER BY t.atype, t.score DESC, t.id`)));
  async function threatFields(c, b) {
    const L = intOr(b.likelihood), I = intOr(b.impact);
    if (!(L >= 1 && L <= 5 && I >= 1 && I <= 5)) fail(400, 'โอกาสและผลกระทบต้องเป็น 1–5');
    const hi = Number(await setting(c.env.DB, 'threat_high_score', '12'));
    const sc = L * I, level = sc >= hi ? 'HIGH' : sc >= 6 ? 'MEDIUM' : 'LOW';
    if (level === 'HIGH') reqStr(b.mitigation, 'มาตรการลดความเสี่ยง (จำเป็นสำหรับระดับสูง)');
    return { atype: b.atype === 'VACCP' ? 'VACCP' : 'TACCP', target: reqStr(b.target, 'จุด/สินค้าที่ประเมิน'), threat: reqStr(b.threat, 'ภัยคุกคาม/ช่องโหว่'),
      likelihood: L, impact: I, score: sc, level, existing_controls: b.existing_controls || null, mitigation: b.mitigation || null,
      owner: b.owner || null, review_due: b.review_due || addDays(today(), level === 'HIGH' ? 90 : 365) };
  }
  app.post('/api/threats', async (c) => { need(c, 'threat'); return c.json(await insert(c, 'threat_assessments', await threatFields(c, await json(c)))); });
  app.put('/api/threats/:id', async (c) => {
    need(c, 'threat');
    const b = await json(c);
    const reason = reqStr(b.reason, 'เหตุผลการแก้ไข');
    if (b.status === 'OBSOLETE') return c.json(await update(c, 'threat_assessments', intOr(c.req.param('id')), { status: 'OBSOLETE' }, reason));
    return c.json(await update(c, 'threat_assessments', intOr(c.req.param('id')), await threatFields(c, b), reason));
  });

  // ---------- Phase 2 alerts for the dashboard ----------
  app.get('/api/alerts', async (c) => {
    const db = c.env.DB;
    const forms = (await templatesWithStatus(db)).filter((t) => t.due_state === 'OVERDUE' || t.due_state === 'DUE')
      .map((t) => ({ code: t.code, name: t.name, next_due: t.next_due, state: t.due_state }));
    const unverified = await one(db, "SELECT COUNT(*) n FROM form_records WHERE status = 'ACTIVE' AND verified_by IS NULL AND record_date < date('now')");
    const training = await all(db, `SELECT r.employee_name, k.code, k.name, MAX(r.expires_on) exp FROM training_records r JOIN courses k ON k.id = r.course_id
      WHERE r.status = 'ACTIVE' AND r.result = 'PASS' GROUP BY r.employee_name, k.id HAVING exp < date('now','+30 days') ORDER BY exp LIMIT 30`);
    const health = await all(db, `SELECT employee_name, next_due FROM health_checks h WHERE status = 'ACTIVE' AND next_due < date('now','+30 days')
      AND id = (SELECT MAX(id) FROM health_checks x WHERE x.employee_name = h.employee_name AND x.status = 'ACTIVE') ORDER BY next_due LIMIT 30`);
    const scars = await all(db, `SELECT x.no, s.name supplier_name, x.response_due FROM scars x JOIN suppliers s ON s.id = x.supplier_id
      WHERE x.status = 'OPEN' AND x.response_due < date('now') ORDER BY x.response_due`);
    const threats = await all(db, "SELECT atype, target, threat, score FROM threat_assessments WHERE status = 'ACTIVE' AND level = 'HIGH'");
    const tm = await one(db, "SELECT COUNT(*) n FROM threat_assessments WHERE status = 'ACTIVE' AND review_due < date('now')");
    return c.json({ forms, unverified: unverified?.n || 0, training, health, scars, threats, threatReviewOverdue: tm?.n || 0 });
  });
}
