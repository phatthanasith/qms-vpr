// QMS-VPR front-end: document control & DAR for every department (SOP-VPR-QA-01)
// FO-VPR-QA-03 DAR · FO-VPR-QA-04 Master List · FO-VPR-QA-05 distribution/recall · FO-VPR-QA-06 external documents
'use strict';

const DOC_TYPES = { QM: 'คู่มือ', SOP: 'SOP', WI: 'WI', SD: 'SD', FO: 'แบบฟอร์ม' };
const REQ_TYPES = { NEW: 'จัดทำใหม่', REVISE: 'แก้ไข', CANCEL: 'ยกเลิก' };
const DAR_STEPS = [
  ['SUBMITTED', 'ผู้ขอ', 'requested'], ['REVIEWED', 'หัวหน้าแผนกทบทวน', 'reviewed'], ['CHECKED', 'DCC / QA ตรวจ', 'checked'],
  ['APPROVED', 'Head of Technical อนุมัติ', 'approved'], ['EFFECTIVE', 'ประกาศใช้ & แจกจ่าย', 'published'],
];
const DAR_TH = { SUBMITTED: ['amber', 'รอหัวหน้าแผนกทบทวน'], REVIEWED: ['blue', 'รอ DCC ตรวจ'], CHECKED: ['blue', 'รอ HoT อนุมัติ'],
  APPROVED: ['blue', 'อนุมัติแล้ว รอประกาศใช้'], EFFECTIVE: ['green', 'ประกาศใช้แล้ว'], RETURNED: ['amber', 'ส่งคืนผู้ขอแก้ไข'],
  REJECTED: ['red', 'ไม่อนุมัติ'], CANCELLED: ['x', 'ผู้ขอยกเลิก'] };
const darBadge = (s) => `<span class="badge b-${(DAR_TH[s] || ['x'])[0]}">${esc((DAR_TH[s] || [0, s])[1])}</span>`;
const ACTION_TH = { review: 'ทบทวน (หัวหน้าแผนก)', check: 'ตรวจ (DCC)', approve: 'อนุมัติ', publish: 'ประกาศใช้', resubmit: 'แก้ไขและส่งใหม่' };
const SEE_ALL_ROLES = ['HOT', 'DCC', 'TOP', 'AUDITOR', 'EXT'];
const seesAll = () => SEE_ALL_ROLES.includes(ME.role) || ME.dept === 'QA';
const deptName = (k) => (k === 'ALL' ? 'ทุกแผนก' : ME.depts[k] || k || '-');
const deptsShort = (csv) => (csv === 'ALL' ? 'ทุกแผนก' : String(csv || '').split(',').filter(Boolean).join(', '));
const realDepts = () => Object.keys(ME.depts).filter((k) => k !== 'EXT');
function deptBoxes(name, csv) {
  const sel = new Set(String(csv || '').split(','));
  return `<div class="wide"><div class="muted" style="margin-bottom:4px">แผนกที่ต้องได้รับเอกสาร (แจกจ่าย / ต้องกดรับทราบ)</div><div class="row" style="flex-wrap:wrap;gap:10px">
    <label style="display:inline-flex;gap:4px;align-items:center"><input type="checkbox" name="${name}" value="ALL" style="width:auto" ${sel.has('ALL') ? 'checked' : ''}> ทุกแผนก</label>
    ${realDepts().map((k) => `<label style="display:inline-flex;gap:4px;align-items:center"><input type="checkbox" name="${name}" value="${k}" style="width:auto" ${sel.has(k) || sel.has('ALL') ? 'checked' : ''}> ${k}</label>`).join('')}</div></div>`;
}
const boxesVal = (form, name) => { const v = $$(`input[name="${name}"]:checked`, form).map((x) => x.value); return v.includes('ALL') ? 'ALL' : v.join(','); };
const nl2 = (s) => esc(s || '').replace(/\n/g, '<br>');

// ---------- page ----------
PAGES['#/docs'] = async () => {
  const tab = sessionStorage.docTab2 || 'MY';
  const [docs, dars] = await Promise.all([api('/documents'), api('/dars')]);
  PAGES['#/docs'].docs = docs; PAGES['#/docs'].dars = dars;
  const mine = dars.filter((x) => x.my_action);
  const open = dars.filter((x) => ['SUBMITTED', 'REVIEWED', 'CHECKED', 'APPROVED', 'RETURNED'].includes(x.status));
  const myDocs = docs.filter((d) => d.status === 'EFFECTIVE' && d.mine);
  const unread = myDocs.filter((d) => !d.acked && d.doc_type !== 'FO');
  const tabs = [['MY', `เอกสารของฉัน${unread.length ? ` (ยังไม่อ่าน ${unread.length})` : ''}`], ['REG', 'ทะเบียนเอกสาร (Master List)'],
    ['DAR', `คำขอ DAR${mine.length ? ` · รอฉัน ${mine.length}` : ` (${open.length})`}`], ['DIST', 'แจกจ่าย / เรียกคืน'], ['EXT', 'เอกสารภายนอก'], ['RT', 'อบรมซ้ำจากเอกสารเปลี่ยน']];
  let body = '';
  if (tab === 'MY') body = myDocsView(myDocs, unread);
  else if (tab === 'REG') body = registerView(docs);
  else if (tab === 'DAR') body = darListView(dars, mine);
  else if (tab === 'DIST') body = await distView(docs);
  else if (tab === 'EXT') body = await extView();
  else body = await retrainView();
  return `<h1>ควบคุมเอกสาร & DAR</h1>
    <div class="sub">SOP-VPR-QA-01 · ISO 22000 ข้อ 7.5 · ทุกแผนกขอ DAR ของแผนกตัวเอง → หัวหน้าแผนกทบทวน → DCC/QA ตรวจ → Head of Technical อนุมัติ → DCC ประกาศใช้ แจกจ่ายฉบับใหม่ เรียกคืนฉบับเดิม (Obsolete) · คุณ: ${esc(ME.name)} · ${esc(ME.deptName || 'ไม่ระบุแผนก')}</div>
    ${mine.length && tab !== 'DAR' ? `<div class="alert amber">มี DAR รอคุณดำเนินการ ${mine.length} รายการ — <a href="#" data-gotab="DAR">ไปที่คำขอ DAR</a></div>` : ''}
    <div class="tabs noprint">${tabs.map(([k, t]) => `<button class="${tab === k ? 'on' : ''}" data-dtab="${k}">${esc(t)}</button>`).join('')}</div>${body}`;
};

function docCols(extra = []) {
  return [['รหัส', (r) => `<b>${esc(r.code)}</b>`], ['ชื่อเอกสาร', (r) => `${esc(r.title)}${r.parent_code ? `<br><span class="muted">อ้างอิง ${esc(r.parent_code)}</span>` : ''}`],
    ['Rev', (r) => esc(r.rev)], ...extra,
    ['ไฟล์ / ประวัติ', (r) => `${ph('document', r.id, r.files)} <button class="sm sec" data-hist="${esc(r.code)}">ประวัติ</button>`]];
}
function ackCell(r) {
  if (r.status !== 'EFFECTIVE') return '';
  const me = !r.mine ? '' : r.acked ? '<span class="badge b-green">อ่านแล้ว</span>' : `<button class="sm" data-ack="${r.id}">อ่านและเข้าใจแล้ว</button>`;
  return `${me} <a href="#" class="muted" data-acks="${r.id}">${r.ack_count}/${r.ack_target} คน</a>`;
}
function myDocsView(list, unread) {
  const t = sessionStorage.docType || '';
  const rows = list.filter((d) => !t || d.doc_type === t);
  return `${unread.length ? `<div class="alert amber">มีเอกสารฉบับใหม่ ${unread.length} ฉบับที่คุณต้องอ่านและกด "อ่านและเข้าใจแล้ว" ก่อนปฏิบัติงาน</div>` : ''}
    <div class="row noprint" style="gap:8px;margin-bottom:8px">${[['', 'ทั้งหมด'], ...Object.entries(DOC_TYPES)].map(([k, v]) => `<button class="sm ${t === k ? '' : 'sec'}" data-dtype="${k}">${v}</button>`).join('')}</div>
    <p class="muted">แสดงเฉพาะฉบับที่ใช้งาน (Effective) ที่แจกจ่ายให้แผนก ${esc(ME.deptName || '-')} · ฉบับเก่าถูกเรียกคืนอัตโนมัติ</p>
    ${tbl(docCols([['ประเภท', (r) => esc(DOC_TYPES[r.doc_type] || r.doc_type)], ['มีผล', (r) => fmtDate(r.effective_date)],
      ['สิ่งที่เปลี่ยนล่าสุด', (r) => (r.change_summary ? `<span class="muted">${nl2(String(r.change_summary).slice(0, 160))}</span>` : '')], ['รับทราบ', ackCell]]), rows)}`;
}
function registerView(docs) {
  const f = JSON.parse(sessionStorage.regFilter || '{}');
  const rows = docs.filter((d) => (!f.type || d.doc_type === f.type) && (!f.dept || d.dept === f.dept) && (!f.status || d.status === f.status)
    && (!f.q || `${d.code} ${d.title}`.toLowerCase().includes(f.q.toLowerCase())));
  const depts = [...new Set(docs.map((d) => d.dept))].sort();
  return `<form class="f noprint" id="regf" style="grid-template-columns:repeat(5,1fr)">
      <label>ประเภท<select name="type"><option value="">ทั้งหมด</option>${Object.entries(DOC_TYPES).map(([k, v]) => `<option value="${k}" ${f.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>แผนกเจ้าของ<select name="dept"><option value="">ทั้งหมด</option>${depts.map((k) => `<option value="${k}" ${f.dept === k ? 'selected' : ''}>${esc(deptName(k))}</option>`).join('')}</select></label>
      <label>สถานะ<select name="status"><option value="">ทั้งหมด</option>${['EFFECTIVE', 'DRAFT', 'OBSOLETE'].map((k) => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
      <label>ค้นหา<input name="q" value="${esc(f.q || '')}" placeholder="รหัส / ชื่อ"></label>
      <div class="row" style="align-items:end;gap:6px"><button>กรอง</button><button type="button" class="sec" id="prtml">พิมพ์ FO-VPR-QA-04</button></div></form>
    <p class="muted">${rows.length} รายการ${seesAll() ? '' : ` · แสดงเอกสารของแผนก ${esc(ME.dept || '-')} และที่แจกจ่ายให้แผนก`}</p>
    ${tbl(docCols([['แผนก', (r) => esc(r.dept)], ['สถานะ', (r) => badge(r.status) + (r.open_dar ? `<br><span class="badge b-amber">${esc(r.open_dar)}</span>` : '')],
      ['มีผล / ทบทวน', (r) => (r.effective_date ? `${fmtDate(r.effective_date)}<br><span class="muted">ทบทวน ${fmtDate(r.review_due)}</span>` : '')],
      ['แจกจ่าย', (r) => esc(deptsShort(r.distribute_depts))], ['ระยะเก็บ', (r) => esc(r.retention || '')], ['รับทราบ', ackCell],
      ['', (r) => (r.status !== 'OBSOLETE' && !r.open_dar && canRequest(r.dept) ? `<button class="sm sec" data-newdar="${esc(r.code)}">ขอ DAR</button>` : '')]]), rows)}`;
}
const canRequest = (dept) => ME.role !== 'EXT' && (seesAll() || ME.dept === dept);

function darListView(dars, mine) {
  const f = sessionStorage.darFilter || 'OPEN';
  const rows = dars.filter((x) => (f === 'ALL' ? true : f === 'MINE' ? x.my_action : f === 'REQ' ? x.requested_by === ME.id
    : ['SUBMITTED', 'REVIEWED', 'CHECKED', 'APPROVED', 'RETURNED'].includes(x.status)));
  return `<div class="row noprint" style="gap:8px;margin-bottom:8px">
      ${can('dar_request') ? '<button id="newdar">+ ขอจัดทำ / แก้ไข / ยกเลิกเอกสาร (DAR)</button>' : ''}
      ${[['MINE', `รอฉันดำเนินการ (${mine.length})`], ['OPEN', 'ค้างอยู่'], ['REQ', 'ที่ฉันขอ'], ['ALL', 'ทั้งหมด']].map(([k, t]) => `<button class="sm ${f === k ? '' : 'sec'}" data-darf="${k}">${t}</button>`).join('')}</div>
    <p class="muted">กำหนดเสร็จ 10 วันทำการนับจากวันขอ (KPI ≥ 90%) · ${seesAll() ? 'เห็น DAR ทุกแผนก' : `เห็น DAR ของแผนก ${esc(ME.dept || '-')} และที่คุณขอ`}</p>
    ${tbl([['เลขที่', (r) => `<a href="#" data-dar="${r.id}"><b>${esc(r.no)}</b></a>`], ['เอกสาร', (r) => `${esc(r.doc_code)}<br><span class="muted">${esc(r.doc_title)}</span>`],
      ['คำขอ', (r) => `${esc(REQ_TYPES[r.req_type] || r.req_type)}<br><span class="muted">Rev ${esc(r.cur_rev ?? '-')} → ${esc(r.new_rev ?? (r.req_type === 'CANCEL' ? 'ยกเลิก' : '-'))}</span>`],
      ['แผนก', (r) => esc(r.dept)], ['ผู้ขอ', (r) => `${esc(r.requested_name)}<br><span class="muted">${fmtDate(r.requested_at)}</span>`],
      ['สถานะ', (r) => darBadge(r.status) + (r.status === 'RETURNED' ? `<br><span class="muted">${esc(r.return_reason || '')}</span>` : '')],
      ['กำหนดเสร็จ', (r) => (r.due_date ? `<span class="${r.overdue ? 'badge b-red' : ''}">${fmtDate(r.due_date)}</span>` : '')],
      ['', (r) => (r.my_action ? `<button class="sm" data-dar="${r.id}">${esc(ACTION_TH[r.my_action])}</button>` : `<button class="sm sec" data-dar="${r.id}">ดู</button>`)]], rows)}`;
}

async function distView(docs) {
  const rows = await api('/doc-distribution');
  const f = sessionStorage.distFilter || 'ISSUED';
  const list = rows.filter((r) => f === 'ALL' || r.status === f);
  PAGES['#/docs'].dist = rows;
  return `<div class="row noprint" style="gap:8px;margin-bottom:8px">${[['ISSUED', 'แจกจ่ายอยู่'], ['RECALLED', 'เรียกคืนแล้ว'], ['ALL', 'ทั้งหมด']].map(([k, t]) => `<button class="sm ${f === k ? '' : 'sec'}" data-distf="${k}">${t}</button>`).join('')}
      <button class="sm sec" id="prtdist">พิมพ์ FO-VPR-QA-05</button></div>
    ${can('doc_admin') ? `<div class="card"><h2 style="margin-top:0">บันทึกแจกจ่ายสำเนากระดาษ (ประทับ "ฉบับควบคุม")</h2><form class="f" id="distf">
      <label>เอกสาร<select name="document_id" required><option value="">เลือก</option>${docs.filter((d) => d.status === 'EFFECTIVE').map((d) => `<option value="${d.id}">${esc(d.code)} Rev.${esc(d.rev)} ${esc(d.title)}</option>`).join('')}</select></label>
      <label>แผนกที่รับ<select name="dept" required>${realDepts().map((k) => `<option value="${k}">${esc(deptName(k))}</option>`).join('')}</select></label>
      <label>สำเนาเลขที่<input name="copy_no" placeholder="เช่น 01"></label><label>จุดวาง / ผู้ถือ<input name="location" required placeholder="เช่น บอร์ดห้องคัด Q20/1"></label>
      <input type="hidden" name="copy_type" value="PAPER"><div><button>บันทึกแจกจ่าย</button></div></form></div>` : ''}
    <p class="muted">ประกาศใช้ผ่าน DAR ระบบแจกจ่ายสำเนาอิเล็กทรอนิกส์ให้ทุกแผนกที่กำหนด และเรียกคืนสำเนาฉบับเดิมทั้งหมดอัตโนมัติ สำเนากระดาษต้องเก็บคืนและบันทึกการเรียกคืนที่นี่</p>
    ${tbl([['เอกสาร', (r) => `<b>${esc(r.doc_code)}</b> Rev.${esc(r.rev)}<br><span class="muted">${esc(r.title)}</span>`], ['DAR', (r) => esc(r.dar_no || '')], ['แผนก', (r) => esc(r.dept)],
      ['สำเนา', (r) => `${r.copy_type === 'PAPER' ? 'กระดาษ' : 'อิเล็กทรอนิกส์'}${r.copy_no ? ` #${esc(r.copy_no)}` : ''}<br><span class="muted">${esc(r.location || '')}</span>`],
      ['แจกจ่าย', (r) => `${fmtDT(r.issued_at)}<br><span class="muted">${esc(r.issued_name || '')}</span>`], ['สถานะ', (r) => badge(r.status)],
      ['เรียกคืน', (r) => (r.recalled_at ? `${fmtDT(r.recalled_at)} ${esc(r.recalled_name || '')}<br><span class="muted">${esc(r.recall_note || '')}</span>` : '')],
      ['', (r) => (r.status === 'ISSUED' && r.copy_type === 'PAPER' && can('doc_admin') ? `<button class="sm sec" data-recall="${r.id}">เรียกคืน</button>` : '')]], list)}`;
}

async function extView() {
  const { cats, rows } = await api('/doc-external');
  PAGES['#/docs'].ext = rows; PAGES['#/docs'].extCats = cats;
  return `<div class="row noprint" style="gap:8px;margin-bottom:8px"><button class="sm sec" id="prtext">พิมพ์ FO-VPR-QA-06</button></div>
    ${can('doc_admin') ? `<div class="card"><h2 style="margin-top:0">ขึ้นทะเบียนเอกสารภายนอก</h2><form class="f" id="extf">
      <label>ประเภท<select name="category" required>${Object.entries(cats).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
      <label class="wide">ชื่อเอกสาร<input name="title" required placeholder="เช่น ประกาศกระทรวงสาธารณสุข (ฉบับที่ 367) เรื่อง ฉลากอาหารในภาชนะบรรจุ"></label>
      <label>แหล่งที่มา<input name="source" placeholder="อย. / ราชกิจจานุเบกษา / 7-Eleven / ISO"></label><label>เลขที่อ้างอิง<input name="ref_no"></label>
      <label>ฉบับ / ปี<input name="version"></label><label>วันที่ออก<input type="date" name="issue_date"></label>
      <label>แผนกที่ใช้<select name="dept"><option value="">ทุกแผนก</option>${realDepts().map((k) => `<option value="${k}">${k}</option>`).join('')}</select></label>
      <label>เอกสารภายในที่เกี่ยวข้อง<input name="related_docs" placeholder="SOP-VPR-QA-06, FO-VPR-QA-20"></label><div><button>ขึ้นทะเบียน</button></div></form></div>` : ''}
    <p class="muted">ตรวจการเปลี่ยนแปลงกฎหมายและข้อกำหนดลูกค้าทุกเดือน (SOP-VPR-QA-01 ข้อ 4) · พบการเปลี่ยนแปลง → ประเมินผลกระทบและเปิด DAR / Change Request (FO-VPR-QA-09)</p>
    ${tbl([['เลขที่', (r) => esc(r.no)], ['ประเภท', (r) => esc(cats[r.category] || r.category)], ['ชื่อเอกสาร', (r) => `${esc(r.title)}<br><span class="muted">${esc([r.source, r.ref_no].filter(Boolean).join(' · '))}</span>`],
      ['ฉบับ', (r) => esc(r.version || '')], ['เกี่ยวข้อง', (r) => esc(r.related_docs || '')],
      ['ตรวจล่าสุด', (r) => `${fmtDate(r.last_checked)}<br><span class="muted">${esc(r.check_result || '')}</span>`],
      ['ครั้งถัดไป', (r) => `<span class="${r.check_overdue ? 'badge b-red' : ''}">${fmtDate(r.next_check)}</span>`], ['สถานะ', (r) => badge(r.status)],
      ['', (r) => (can('doc_admin') && r.status === 'ACTIVE' ? `<button class="sm sec" data-extchk="${r.id}">บันทึกการตรวจ</button>` : '')]], rows)}`;
}

async function retrainView() {
  const rows = await api('/doc-retrain');
  return `<p class="muted">เมื่อ DAR ที่อนุมัติระบุ "ต้องอบรมซ้ำ" ระบบผูกกับหลักสูตรที่อ้างอิงเอกสาร (หรือ SOP แม่) และแสดง "อบรมซ้ำ" ใน Training Matrix (FO-VPR-QA-10) จนกว่าจะบันทึกผลอบรมหลังวันที่อนุมัติ — <a href="#/training">ไปที่อบรม & สุขภาพ</a></p>
    ${tbl([['DAR', (r) => esc(r.dar_no || '')], ['เอกสาร', (r) => `${esc(r.doc_code)} Rev.${esc(r.rev || '')}`], ['มีผล', (r) => fmtDate(r.effective_date)],
      ['หลักสูตร', (r) => (r.course_id ? `${esc(r.course_code)} ${esc(r.course_name)}` : '<span class="badge b-amber">ไม่มีหลักสูตรที่อ้างอิงเอกสารนี้ — HR เพิ่มหลักสูตร (ช่อง SOP อ้างอิง) แล้วบันทึกการอบรม</span>')],
      ['ความคืบหน้า', (r) => (r.required == null ? '' : `${r.done}/${r.required} คน ${r.required && r.done >= r.required ? '<span class="badge b-green">ครบ</span>' : '<span class="badge b-amber">ยังไม่ครบ</span>'}`)]], rows)}`;
}

// ---------- DAR modals ----------
function darForm(x = {}, docs = []) {
  const editing = !!x.id;
  const allowed = docs.filter((d) => d.status !== 'OBSOLETE' && canRequest(d.dept));
  return `<form class="f" id="darform">
    ${editing ? `<p class="wide muted">${esc(x.no)} · ${esc(REQ_TYPES[x.req_type])} ${esc(x.doc_code)}</p>` : `
    <label>ประเภทคำขอ<select name="req_type"><option value="REVISE" ${x.req_type === 'REVISE' ? 'selected' : ''}>แก้ไข (เพิ่ม Rev)</option><option value="NEW" ${x.req_type === 'NEW' ? 'selected' : ''}>จัดทำใหม่</option><option value="CANCEL" ${x.req_type === 'CANCEL' ? 'selected' : ''}>ยกเลิกเอกสาร</option></select></label>
    <label>รหัสเอกสาร<input name="doc_code" required list="darcodes" value="${esc(x.doc_code || '')}" placeholder="${esc(`SOP-VPR-${ME.dept && ME.dept !== 'EXT' ? ME.dept : 'QA'}-01`)}"></label>
    <datalist id="darcodes">${allowed.map((d) => `<option value="${esc(d.code)}">${esc(d.title)} (Rev.${esc(d.rev)} ${esc(d.status)})</option>`).join('')}</datalist>`}
    <label class="wide">ชื่อเอกสาร (ใส่เมื่อจัดทำใหม่หรือเปลี่ยนชื่อ)<input name="doc_title" value="${esc(editing ? x.doc_title : '')}"></label>
    <label class="wide">เหตุผลการขอ<textarea name="reason" required placeholder="เช่น ลูกค้า 7-Eleven เปลี่ยนเกณฑ์อายุคงเหลือ / ผล Internal audit / CAPA">${esc(x.reason || '')}</textarea></label>
    <label class="wide">รายละเอียดสิ่งที่เปลี่ยน (เดิม → ใหม่ ระบุข้อ)<textarea name="change_desc" required rows="4">${esc(x.change_desc || '')}</textarea></label>
    <label class="wide">เอกสารที่เกี่ยวข้องที่ต้องแก้ตาม (SOP–WI–SD–FO)<input name="related_docs" value="${esc(x.related_docs || '')}" placeholder="เช่น WI-VPR-WH-01, FO-VPR-WH-01"></label>
    ${deptBoxes('dd', x.distribute_depts || ME.dept)}
    <label class="wide"><span><input type="checkbox" name="training_required" value="1" style="width:auto" ${x.training_required ? 'checked' : ''}> ต้องอบรมผู้ใช้ก่อนวันมีผล (ระบบจะแจ้งใน Training Matrix)</span></label>
    <p class="wide muted">ส่งแล้วแนบไฟล์ร่าง (PDF ≤ 1 MB หรือรูป) ได้ที่ปุ่ม 📷 ในใบ DAR · ไฟล์ที่แนบจะกลายเป็นฉบับควบคุมเมื่อประกาศใช้</p>
    <div class="row wide"><button>${editing ? 'บันทึกและส่งใหม่' : 'ส่งคำขอ'}</button><button type="button" class="sec" id="darx">ยกเลิก</button></div></form>`;
}
function openDarForm(pre = {}) {
  const docs = PAGES['#/docs'].docs || [];
  const box = modal(`<h2>${pre.id ? 'แก้ไข DAR' : 'ขอจัดทำ / แก้ไข / ยกเลิกเอกสาร'} (FO-VPR-QA-03)</h2>${darForm(pre, docs)}`);
  $('#darx', box).onclick = closeModal;
  const code = $('[name=doc_code]', box);
  if (code) code.onchange = () => {
    const d = docs.find((z) => z.code === code.value.trim().toUpperCase());
    if (d && d.distribute_depts) { const sel = new Set(d.distribute_depts.split(',')); $$('input[name=dd]', box).forEach((i) => { i.checked = sel.has(i.value) || sel.has('ALL'); }); }
  };
  $('#darform', box).onsubmit = async (e) => {
    e.preventDefault();
    const body = { ...formData(e.target), distribute_depts: boxesVal(e.target, 'dd'), training_required: !!e.target.training_required.checked };
    delete body.dd;
    try {
      const r = pre.id ? await api(`/dars/${pre.id}`, { method: 'PUT', body }) : await api('/dars', { body });
      closeModal(); toast(pre.id ? 'ส่ง DAR ใหม่แล้ว' : `ส่ง ${r.no} แล้ว รอหัวหน้าแผนกทบทวน · แนบไฟล์ร่างได้ที่ปุ่ม 📷`);
      sessionStorage.docTab2 = 'DAR'; route(); setTimeout(() => darModal(r.id), 300);
    } catch (err) { toast(err.message, true); }
  };
}

function stepper(x) {
  const order = DAR_STEPS.map((s) => s[0]);
  const reached = (k) => {
    if (x.status === 'EFFECTIVE') return true;
    const idx = order.indexOf(x.status);
    return idx >= 0 && order.indexOf(k) <= idx;
  };
  const who = { requested: [x.requested_name, x.requested_at, ''], reviewed: [x.reviewed_name, x.reviewed_at, x.review_comment],
    checked: [x.checked_name, x.checked_at, x.check_comment], approved: [x.approved_name, x.approved_at, x.approve_comment], published: [x.published_name, x.published_at, ''] };
  return `<div class="tbl"><table><thead><tr>${DAR_STEPS.map(([, t]) => `<th>${esc(t)}</th>`).join('')}</tr></thead><tbody><tr>${DAR_STEPS.map(([k, , w]) => {
    const [n, at, cm] = who[w];
    return `<td>${n && reached(k) ? `<span class="badge b-green">✔</span> ${esc(n)}<br><span class="muted">${fmtDT(at)}</span>${cm ? `<br><span class="muted">${esc(cm)}</span>` : ''}` : '<span class="muted">—</span>'}</td>`;
  }).join('')}</tr></tbody></table></div>`;
}

async function darModal(id) {
  const x = await api(`/dars/${id}`);
  const info = [['เลขที่', x.no], ['ประเภทคำขอ', REQ_TYPES[x.req_type]], ['เอกสาร', `${x.doc_code} ${x.doc_title || ''}`], ['แผนกเจ้าของ', deptName(x.dept)],
    ['Rev', `${x.cur_rev ?? '-'} → ${x.new_rev ?? (x.req_type === 'CANCEL' ? 'ยกเลิก (Obsolete)' : '-')}`], ['กำหนดเสร็จ', fmtDate(x.due_date)],
    ['แจกจ่ายให้', deptsShort(x.distribute_depts)], ['ต้องอบรมซ้ำ', x.training_required ? 'ใช่' : 'ไม่'], ['เอกสารเกี่ยวข้อง', x.related_docs || '-']];
  const act = x.my_action;
  const pw = '<label>ยืนยันรหัสผ่าน (ลงนามอิเล็กทรอนิกส์)<input type="password" name="password" required autocomplete="current-password"></label>';
  const backBtns = '<button type="submit" class="sec" name="decision" value="return">ส่งคืนให้ผู้ขอแก้ไข</button><button type="submit" class="sec" name="decision" value="reject">ไม่อนุมัติ (ปิด DAR)</button>';
  let form = '';
  if (act === 'review') form = `<h3>หัวหน้าแผนกทบทวน</h3><form class="f" id="actf"><label class="wide">ความเห็น (จำเป็นเมื่อส่งคืน/ไม่อนุมัติ)<textarea name="comment"></textarea></label>${pw}
    <div class="row wide"><button type="submit" name="decision" value="ok">ผ่านการทบทวน → ส่ง DCC</button>${backBtns}</div></form>`;
  else if (act === 'check') form = `<h3>DCC / QA ตรวจ</h3><form class="f" id="actf">
    <label class="wide"><span><input type="checkbox" name="consistency_ok" value="1" style="width:auto"> ตรวจรหัส รูปแบบ หัวกระดาษ และความสอดคล้อง SOP–WI–SD–FO แล้ว ไม่มีเอกสารขัดแย้งกัน</span></label>
    <label class="wide">เอกสารที่เกี่ยวข้อง (ปรับได้)<input name="related_docs" value="${esc(x.related_docs || '')}"></label>${deptBoxes('dd', x.distribute_depts)}
    <label class="wide">ความเห็น<textarea name="comment"></textarea></label>${pw}
    <div class="row wide"><button type="submit" name="decision" value="ok">ตรวจแล้ว → ส่ง Head of Technical</button>${backBtns}</div></form>`;
  else if (act === 'approve') form = `<h3>Head of Technical อนุมัติ</h3><form class="f" id="actf">
    <label class="wide">ประเมินผลกระทบต่อความปลอดภัยอาหาร กฎหมาย ลูกค้า และเอกสารที่เกี่ยวข้อง<textarea name="impact_food_safety" rows="3" placeholder="เช่น ไม่กระทบ OPRP-1/2 · ต้องแก้ FO-VPR-WH-01 ตาม · แจ้ง 7-Eleven ไม่จำเป็น"></textarea></label>
    <label>วันที่มีผล<input type="date" name="effective_date" value="${new Date().toISOString().slice(0, 10)}"></label>
    <label><span><input type="checkbox" name="training_required" value="1" style="width:auto" ${x.training_required ? 'checked' : ''}> ต้องอบรมซ้ำ</span>
      <span class="muted">${x.courses.length ? `หลักสูตร: ${x.courses.map((k) => esc(k.code)).join(', ')}` : 'ยังไม่มีหลักสูตรที่อ้างอิงเอกสารนี้'}</span></label>
    ${deptBoxes('dd', x.distribute_depts)}<label class="wide">ความเห็น<textarea name="comment"></textarea></label>${pw}
    <div class="row wide"><button type="submit" name="decision" value="ok">อนุมัติ</button>${backBtns}</div></form>`;
  else if (act === 'publish') form = `<h3>ประกาศใช้และแจกจ่าย</h3><div class="alert amber">${x.req_type === 'CANCEL'
    ? `ยกเลิก ${esc(x.doc_code)} Rev.${esc(x.cur_rev)} → Obsolete และเรียกคืนสำเนาทั้งหมด`
    : `${esc(x.doc_code)} Rev.${esc(x.new_rev)} มีผล ${fmtDate(x.effective_date)} · ${x.cur_rev && x.doc?.status === 'EFFECTIVE' ? `Rev.${esc(x.cur_rev)} → Obsolete และเรียกคืนสำเนา · ` : ''}แจกจ่ายให้ ${esc(deptsShort(x.distribute_depts))} · ไฟล์ที่แนบใน DAR เป็นฉบับควบคุม${x.training_required ? ' · แจ้งอบรมซ้ำใน Training Matrix' : ''}`}</div>
    <form class="f" id="actf">${pw}<div class="row wide"><button type="submit" name="decision" value="ok">ประกาศใช้</button></div></form>`;
  const box = modal(`<h2>${esc(x.no)} ${darBadge(x.status)}</h2>
    ${x.status === 'RETURNED' || x.status === 'REJECTED' ? `<div class="alert ${x.status === 'REJECTED' ? 'red' : 'amber'}">${x.status === 'REJECTED' ? 'ไม่อนุมัติ' : 'ส่งคืนแก้ไข'} โดย ${esc(x.returned_name || '')} ${fmtDT(x.returned_at)}: ${esc(x.return_reason || '')}</div>` : ''}
    <div class="tbl"><table>${info.map(([k, v]) => `<tr><th style="text-align:left;width:30%">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}
      <tr><th style="text-align:left">เหตุผล</th><td>${nl2(x.reason)}</td></tr><tr><th style="text-align:left">สิ่งที่เปลี่ยน</th><td>${nl2(x.change_desc)}</td></tr>
      ${x.impact_food_safety ? `<tr><th style="text-align:left">ผลกระทบ (HoT)</th><td>${nl2(x.impact_food_safety)}</td></tr>` : ''}
      ${x.retrain.length ? `<tr><th style="text-align:left">อบรมซ้ำ</th><td>${x.retrain.map((r) => esc(r.course_code ? `${r.course_code} ${r.course_name}` : 'ยังไม่มีหลักสูตร')).join('<br>')}</td></tr>` : ''}</table></div>
    ${stepper(x)}
    <div class="row" style="gap:8px;margin:8px 0">${ph('dar', x.id)} <button class="sm sec" id="darprt">พิมพ์ FO-VPR-QA-03</button>
      ${x.status === 'RETURNED' && x.requested_by === ME.id ? '<button class="sm" id="daredit">แก้ไขและส่งใหม่</button>' : ''}
      ${['SUBMITTED', 'REVIEWED', 'CHECKED', 'RETURNED'].includes(x.status) && x.requested_by === ME.id ? '<button class="sm sec" id="darcancel">ผู้ขอยกเลิกคำขอ</button>' : ''}
      ${x.doc_code ? `<button class="sm sec" data-hist="${esc(x.doc_code)}">ประวัติเอกสาร</button>` : ''}<button class="sm sec" id="darclose">ปิด</button></div>
    ${act && act !== 'resubmit' ? form : ''}`);
  $('#darclose', box).onclick = closeModal;
  $('#darprt', box).onclick = () => printDar(x);
  const ed = $('#daredit', box); if (ed) ed.onclick = () => openDarForm(x);
  const cn = $('#darcancel', box); if (cn) cn.onclick = async () => {
    const reason = prompt('เหตุผลการยกเลิกคำขอ'); if (!reason) return;
    try { await api(`/dars/${x.id}/cancel`, { body: { reason } }); closeModal(); toast('ยกเลิกคำขอแล้ว'); route(); } catch (e) { toast(e.message, true); }
  };
  const f = $('#actf', box);
  if (f) f.onsubmit = async (e) => {
    e.preventDefault();
    const dec = e.submitter?.value || 'ok';
    const d = formData(f); delete d.dd; delete d.decision;
    if ($$('input[name=dd]', f).length) d.distribute_depts = boxesVal(f, 'dd');
    if (f.consistency_ok) d.consistency_ok = f.consistency_ok.checked;
    if (f.training_required) d.training_required = f.training_required.checked;
    if (dec === 'return') d.return = true;
    if (dec === 'reject') { if (!confirm('ไม่อนุมัติและปิด DAR นี้?')) return; d.reject = true; }
    try {
      await api(`/dars/${x.id}/${act}`, { body: d });
      closeModal(); DOC_REG = null;
      toast({ ok: { review: 'ทบทวนแล้ว ส่งต่อ DCC', check: 'ตรวจแล้ว ส่งต่อ Head of Technical', approve: 'อนุมัติแล้ว รอ DCC ประกาศใช้', publish: 'ประกาศใช้และแจกจ่ายแล้ว' }[act], return: 'ส่งคืนผู้ขอแก้ไขแล้ว', reject: 'ไม่อนุมัติ ปิด DAR แล้ว' }[dec]);
      route();
    } catch (err) { toast(err.message, true); }
  };
}

function printDar(x) {
  const rows = [['ประเภทคำขอ', `${REQ_TYPES[x.req_type]}`], ['รหัสเอกสาร / ชื่อ', `${x.doc_code} ${x.doc_title || ''}`], ['ฉบับแก้ไข', `Rev ${x.cur_rev ?? '-'} → ${x.new_rev ?? 'ยกเลิก'}`],
    ['เหตุผลการขอ', x.reason], ['รายละเอียดสิ่งที่เปลี่ยน (เดิม → ใหม่)', x.change_desc], ['เอกสารที่เกี่ยวข้อง', x.related_docs || '-'],
    ['แจกจ่ายให้แผนก', deptsShort(x.distribute_depts)], ['ต้องอบรมก่อนวันมีผล', x.training_required ? '☒ ใช่  ☐ ไม่' : '☐ ใช่  ☒ ไม่'],
    ['ความเห็นหัวหน้าแผนก', x.review_comment || ''], ['DCC ตรวจรหัส/รูปแบบ/ความสอดคล้อง', x.consistency_ok ? `☒ สอดคล้อง ${x.check_comment || ''}` : '☐ สอดคล้อง'],
    ['ประเมินผลกระทบต่อความปลอดภัยอาหาร กฎหมาย ลูกค้า (HoT)', x.impact_food_safety || ''], ['วันที่มีผล', fmtDate(x.effective_date)],
    ['ผลการพิจารณา', x.status === 'REJECTED' ? `ไม่อนุมัติ: ${x.return_reason || ''}` : ['APPROVED', 'EFFECTIVE'].includes(x.status) ? 'อนุมัติ' : DAR_TH[x.status]?.[1] || x.status],
    ['ประกาศใช้ / แจกจ่าย (DCC)', x.published_at ? `${fmtDT(x.published_at)} ${x.published_name || ''}` : '']];
  printDoc({ formCode: 'FO-VPR-QA-03', formName: 'ใบขอจัดทำ/แก้ไข/ยกเลิกเอกสาร (DAR)', subtitle: 'Document Action Request',
    header: { 'เลขที่ DAR': x.no, 'วันที่ขอ': fmtDate(x.requested_at), 'แผนก': x.dept, 'ผู้ขอ': x.requested_name, 'กำหนดเสร็จ': fmtDate(x.due_date), 'สถานะ': DAR_TH[x.status]?.[1] || x.status },
    html: `<table>${rows.map(([k, v]) => `<tr><td style="width:32%;background:#f7f7f7;font-weight:700">${esc(k)}</td><td>${nl2(v)}</td></tr>`).join('')}</table><br>`,
    signers: [{ role: 'ผู้ขอ', name: x.requested_name, at: x.requested_at }, { role: 'หัวหน้าแผนก (ทบทวน)', name: x.reviewed_name, at: x.reviewed_at },
      { role: 'DCC / QA (ตรวจ)', name: x.checked_name, at: x.checked_at }, { role: 'ผู้อนุมัติ (Head of Technical / MD)', name: x.approved_name, at: x.approved_at }] });
}

async function historyModal(code) {
  const h = await api(`/documents/history/${encodeURIComponent(code)}`);
  const cur = h.revs[0];
  const box = modal(`<h2>ประวัติการแก้ไข ${esc(code)}</h2><p class="muted">${esc(cur.title)}</p>
    ${tbl([['Rev', (r) => `<b>${esc(r.rev)}</b>`], ['สถานะ', (r) => badge(r.status)], ['มีผล', (r) => fmtDate(r.effective_date)], ['ยกเลิกใช้', (r) => fmtDate(r.obsolete_date)],
      ['DAR / รายละเอียด', (r) => (r.dar_no ? `<b>${esc(r.dar_no)}</b> ${nl2(r.change_desc || r.dar_reason || '')}` : '<span class="muted">ทะเบียนเริ่มต้น</span>')], ['ผู้อนุมัติ', (r) => esc(r.approved_name || '')],
      ['ไฟล์', (r) => ph('document', r.id)]], h.revs)}
    <h3>DAR ทั้งหมดของเอกสารนี้</h3>${tbl([['เลขที่', (r) => `<a href="#" data-dar="${r.id}">${esc(r.no)}</a>`], ['คำขอ', (r) => esc(REQ_TYPES[r.req_type])], ['Rev', (r) => `${esc(r.cur_rev ?? '-')} → ${esc(r.new_rev ?? '-')}`],
      ['ผู้ขอ', (r) => `${esc(r.requested_name)} ${fmtDate(r.requested_at)}`], ['สถานะ', (r) => darBadge(r.status)]], h.dars)}
    <div class="row" style="gap:8px;margin-top:8px"><button class="sec" id="hprt">พิมพ์ประวัติการแก้ไข</button><button class="sec" id="hclose">ปิด</button></div>`);
  $('#hclose', box).onclick = closeModal;
  $('#hprt', box).onclick = () => printDoc({ formCode: 'FO-VPR-QA-04', formName: 'ประวัติการแก้ไขเอกสาร (Revision History)', subtitle: `${code} ${cur.title}`,
    header: { 'รหัสเอกสาร': code, 'ฉบับปัจจุบัน': `Rev.${cur.rev} (${cur.status})`, 'แผนกเจ้าของ': cur.dept },
    html: tableHtml([['Rev', (r) => esc(r.rev)], ['รายละเอียดการแก้ไข / เหตุผล', (r) => nl2(r.change_desc || r.dar_reason || 'จัดทำครั้งแรก')], ['DAR', (r) => esc(r.dar_no || '-')],
      ['วันที่มีผล', (r) => fmtDate(r.effective_date)], ['ยกเลิกใช้', (r) => fmtDate(r.obsolete_date)], ['ผู้อนุมัติ', (r) => esc(r.approved_name || '')]], h.revs),
    signers: [{ role: 'ผู้ควบคุมเอกสาร (DCC)' }, { role: 'Head of Technical' }] });
}

async function acksModal(id) {
  const rows = await api(`/documents/${id}/acks`);
  const box = modal(`<h2>การรับทราบเอกสาร</h2>${tbl([['ชื่อ', (r) => esc(r.name)], ['แผนก', (r) => esc(r.dept || '')], ['ตำแหน่ง', (r) => esc(ME.roles[r.role] || r.role)],
    ['รับทราบ', (r) => (r.ack_at ? `<span class="badge b-green">อ่านแล้ว</span> ${fmtDT(r.ack_at)}` : '<span class="badge b-red">ยังไม่อ่าน</span>')]], rows)}<button class="sec" id="akc">ปิด</button>`);
  $('#akc', box).onclick = closeModal;
}

PAGES['#/docs'].bind = (root) => {
  const P = PAGES['#/docs'];
  $$('[data-dtab]', root).forEach((b) => (b.onclick = () => { sessionStorage.docTab2 = b.dataset.dtab; route(); }));
  $$('[data-gotab]', root).forEach((b) => (b.onclick = (e) => { e.preventDefault(); sessionStorage.docTab2 = b.dataset.gotab; sessionStorage.darFilter = 'MINE'; route(); }));
  $$('[data-dtype]', root).forEach((b) => (b.onclick = () => { sessionStorage.docType = b.dataset.dtype; route(); }));
  $$('[data-darf]', root).forEach((b) => (b.onclick = () => { sessionStorage.darFilter = b.dataset.darf; route(); }));
  $$('[data-distf]', root).forEach((b) => (b.onclick = () => { sessionStorage.distFilter = b.dataset.distf; route(); }));
  $$('[data-ack]', root).forEach((b) => (b.onclick = () => act(() => api(`/documents/${b.dataset.ack}/ack`, { body: {} }), 'บันทึกการรับทราบแล้ว')));
  $$('[data-acks]', root).forEach((a) => (a.onclick = (e) => { e.preventDefault(); acksModal(a.dataset.acks).catch((er) => toast(er.message, true)); }));
  $$('[data-newdar]', root).forEach((b) => (b.onclick = () => openDarForm({ doc_code: b.dataset.newdar, req_type: 'REVISE', distribute_depts: P.docs.find((d) => d.code === b.dataset.newdar)?.distribute_depts })));
  const nd = $('#newdar', root); if (nd) nd.onclick = () => openDarForm({});
  const rf = $('#regf', root);
  if (rf) rf.onsubmit = (e) => { e.preventDefault(); sessionStorage.regFilter = JSON.stringify(formData(rf)); route(); };
  const pm = $('#prtml', root);
  if (pm) pm.onclick = () => {
    const f = JSON.parse(sessionStorage.regFilter || '{}');
    const rows = P.docs.filter((d) => (!f.type || d.doc_type === f.type) && (!f.dept || d.dept === f.dept) && (!f.status || d.status === f.status));
    printDoc({ formCode: 'FO-VPR-QA-04', formName: 'Document Master List', subtitle: 'ทะเบียนเอกสารควบคุม', landscape: true,
      header: { 'จำนวนเอกสาร': rows.length, 'แผนก': f.dept || 'ทั้งหมด', 'ประเภท': f.type || 'ทั้งหมด', 'สถานะ': f.status || 'ทั้งหมด' },
      html: tableHtml([['รหัส', (r) => esc(r.code)], ['ชื่อเอกสาร', (r) => esc(r.title)], ['Rev', (r) => esc(r.rev)], ['สถานะ', (r) => esc(r.status)], ['แผนก', (r) => esc(r.dept)],
        ['อ้างอิง', (r) => esc(r.parent_code || '')], ['แจกจ่าย', (r) => esc(deptsShort(r.distribute_depts))], ['มีผล', (r) => fmtDate(r.effective_date)], ['ทบทวน', (r) => fmtDate(r.review_due)], ['ระยะเก็บ', (r) => esc(r.retention || '')]], rows),
      signers: [{ role: 'ผู้ควบคุมเอกสาร (DCC)' }, { role: 'Head of Technical' }] });
  };
  const df = $('#distf', root); if (df) df.onsubmit = (e) => { e.preventDefault(); act(() => api('/doc-distribution', { body: formData(df) }), 'บันทึกการแจกจ่ายแล้ว'); };
  $$('[data-recall]', root).forEach((b) => (b.onclick = () => {
    const note = prompt('บันทึกการเรียกคืน (เช่น เก็บคืนและทำลาย / ประทับ OBSOLETE เก็บอ้างอิง)'); if (!note) return;
    act(() => api(`/doc-distribution/${b.dataset.recall}/recall`, { body: { note } }), 'บันทึกการเรียกคืนแล้ว');
  }));
  const pd = $('#prtdist', root);
  if (pd) pd.onclick = () => printDoc({ formCode: 'FO-VPR-QA-05', formName: 'ทะเบียนแจกจ่ายและเรียกคืนเอกสาร', landscape: true, header: { 'จำนวนรายการ': P.dist.length },
    html: tableHtml([['เอกสาร', (r) => `${esc(r.doc_code)} Rev.${esc(r.rev)}`], ['ชื่อ', (r) => esc(r.title)], ['DAR', (r) => esc(r.dar_no || '')], ['แผนก', (r) => esc(r.dept)],
      ['สำเนา', (r) => `${r.copy_type === 'PAPER' ? 'กระดาษ' : 'อิเล็กทรอนิกส์'} ${esc(r.copy_no || '')} ${esc(r.location || '')}`], ['แจกจ่าย', (r) => fmtDT(r.issued_at)], ['ผู้แจก', (r) => esc(r.issued_name || '')],
      ['เรียกคืน', (r) => (r.recalled_at ? `${fmtDT(r.recalled_at)} ${esc(r.recall_note || '')}` : '')], ['ผู้รับ / ลงชื่อ', () => '']], P.dist),
    signers: [{ role: 'ผู้ควบคุมเอกสาร (DCC)' }, { role: 'Head of Technical' }] });
  const ef = $('#extf', root); if (ef) ef.onsubmit = (e) => { e.preventDefault(); act(() => api('/doc-external', { body: formData(ef) }), 'ขึ้นทะเบียนแล้ว'); };
  $$('[data-extchk]', root).forEach((b) => (b.onclick = () => {
    const r = P.ext.find((z) => String(z.id) === b.dataset.extchk);
    const box = modal(`<h2>ตรวจการเปลี่ยนแปลง: ${esc(r.title)}</h2><form class="f" id="ecf">
      <label class="wide">ผลการตรวจ<input name="check_result" required placeholder="เช่น ไม่มีการเปลี่ยนแปลง / มีฉบับใหม่ เปิด DAR-2569-0003"></label>
      <label>ฉบับใหม่ (ถ้ามี)<input name="version" value="${esc(r.version || '')}"></label>
      <label><span><input type="checkbox" name="superseded" value="1" style="width:auto"> ถูกยกเลิก / แทนที่แล้ว</span></label>
      <div class="row wide"><button>บันทึก</button><button type="button" class="sec" id="ecx">ยกเลิก</button></div></form>`);
    $('#ecx', box).onclick = closeModal;
    $('#ecf', box).onsubmit = async (e) => { e.preventDefault(); const d = formData(e.target);
      try { await api(`/doc-external/${r.id}`, { method: 'PUT', body: { check: true, check_result: d.check_result, version: d.version, status: d.superseded ? 'SUPERSEDED' : undefined } }); closeModal(); toast('บันทึกแล้ว'); route(); } catch (err) { toast(err.message, true); } };
  }));
  const pe = $('#prtext', root);
  if (pe) pe.onclick = () => printDoc({ formCode: 'FO-VPR-QA-06', formName: 'ทะเบียนเอกสารภายนอก', landscape: true, header: { 'จำนวน': P.ext.length },
    html: tableHtml([['เลขที่', (r) => esc(r.no)], ['ประเภท', (r) => esc(P.extCats[r.category] || r.category)], ['ชื่อเอกสาร', (r) => esc(r.title)], ['แหล่งที่มา / เลขที่', (r) => esc([r.source, r.ref_no].filter(Boolean).join(' · '))],
      ['ฉบับ', (r) => esc(r.version || '')], ['วันที่ออก', (r) => fmtDate(r.issue_date)], ['เกี่ยวข้อง', (r) => esc(r.related_docs || '')], ['ตรวจล่าสุด / ผล', (r) => `${fmtDate(r.last_checked)} ${esc(r.check_result || '')}`],
      ['สถานะ', (r) => esc(r.status)]], P.ext),
    signers: [{ role: 'ผู้ตรวจ (RA / DCC)' }, { role: 'Head of Technical' }] });
};
// DAR links and history buttons work inside modals and pages alike
document.addEventListener('click', (e) => {
  const d = e.target.closest('[data-dar]');
  if (d) { e.preventDefault(); darModal(d.dataset.dar).catch((er) => toast(er.message, true)); return; }
  const h = e.target.closest('[data-hist]');
  if (h) { e.preventDefault(); historyModal(h.dataset.hist).catch((er) => toast(er.message, true)); }
});

// dashboard: DARs waiting for the signed-in user
const dashDocs = PAGES['#/'];
PAGES['#/'] = async () => {
  const [html, dars] = await Promise.all([dashDocs(), api('/dars').catch(() => [])]);
  const mine = dars.filter((x) => x.my_action);
  if (!mine.length) return html;
  return html.replace('<div class="grid">', `<div class="alert amber">มี DAR รอคุณดำเนินการ ${mine.length} รายการ (${mine.slice(0, 5).map((x) => esc(x.no)).join(', ')}) — <a href="#/docs" onclick="sessionStorage.docTab2='DAR';sessionStorage.darFilter='MINE'">ไปที่คำขอ DAR</a></div><div class="grid">`);
};
