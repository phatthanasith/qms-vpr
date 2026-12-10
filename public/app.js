// QMS-VPR front-end (vanilla JS, no build step)
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const fmtDate = (d) => { if (!d) return ''; const s = String(d).slice(0, 10).split('-'); return s.length === 3 ? `${s[2]}/${s[1]}/${+s[0] + 543}` : d; };
const fmtDT = (d) => (d ? `${fmtDate(d)} ${String(d).slice(11, 16)}` : '');
const nowLocal = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
let ME = null;
let MASTER = { skus: [], suppliers: [], customers: [] };

async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: opts.body ? { 'content-type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined, credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login' && !opts.body?.password) { ME = null; render(); }
  if (!res.ok) { const e = new Error(data.error || res.statusText); e.status = res.status; throw e; }
  return data;
}
function toast(msg, err) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), err ? 6000 : 3000);
}
const formData = (form) => Object.fromEntries(new FormData(form).entries());
const can = (p) => ME?.perms.includes(p);
function badge(status) {
  const map = {
    PASS: 'green', RELEASED: 'green', EFFECTIVE: 'green', CLOSED: 'green', APPROVED: 'green', C: 'green', REPORTED: 'green', RESPONDED: 'green',
    FAIL: 'red', HOLD: 'red', CRITICAL: 'red', REJECTED: 'red', OPEN: 'amber', MAJOR: 'red', N: 'red', SAFETY: 'red', OBSOLETE: 'red',
    QUARANTINE: 'amber', SUBMITTED: 'amber', REVIEWED: 'blue', CHECKED: 'blue', RETURNED: 'amber', CANCELLED: 'x', ISSUED: 'green', RECALLED: 'x', SUPERSEDED: 'x', ACTIVE: 'green', DECIDED: 'blue', VERIFYING: 'blue', IN_PROGRESS: 'blue', MINOR: 'amber', P: 'amber',
    DISPATCHED: 'blue', DRAFT: 'amber', SUSPENDED: 'red', SUSPEND: 'red', CONDITIONAL: 'amber', INVESTIGATING: 'blue',
  };
  const th = { PASS: 'ผ่าน', FAIL: 'ไม่ผ่าน', HOLD: 'Hold', RELEASED: 'ปล่อยแล้ว', QUARANTINE: 'รอตรวจ/คัด', DISPATCHED: 'จ่ายแล้ว', REJECTED: 'คัดออก/ทำลาย',
    OPEN: 'เปิด', CLOSED: 'ปิด', DECIDED: 'ตัดสินแล้ว', EFFECTIVE: 'ใช้งาน', OBSOLETE: 'Obsolete (ยกเลิกใช้)', DRAFT: 'ร่าง', SUBMITTED: 'รอหัวหน้าแผนกทบทวน', REVIEWED: 'รอ DCC ตรวจ', CHECKED: 'รอ HoT อนุมัติ', RETURNED: 'ส่งคืนแก้ไข', CANCELLED: 'ผู้ขอยกเลิก',
    ISSUED: 'แจกจ่ายอยู่', RECALLED: 'เรียกคืนแล้ว', SUPERSEDED: 'ถูกแทนที่', ACTIVE: 'ใช้งาน',
    APPROVED: 'อนุมัติแล้ว รอประกาศใช้', SAFETY: 'ความปลอดภัย', QUALITY: 'คุณภาพ', VERIFYING: 'ทวนสอบประสิทธิผล', IN_PROGRESS: 'ดำเนินการ',
    RESPONDED: 'ตอบลูกค้าแล้ว', SUSPEND: 'ระงับ', SUSPENDED: 'ระงับ', INVESTIGATING: 'สอบสวน', REPORTED: 'ออกรายงานแล้ว' };
  return `<span class="badge b-${map[status] || 'x'}">${esc(th[status] || status)}</span>`;
}
const yn = (v) => (v ? '<span class="badge b-green">ผ่าน</span>' : '<span class="badge b-red">ไม่ผ่าน</span>');
const opt = (list, val, label, sel) => list.map((x) => `<option value="${esc(x[val])}" ${String(sel) === String(x[val]) ? 'selected' : ''}>${esc(label(x))}</option>`).join('');
const pf = (name, def = 1) => `<div class="pf"><label><input type="radio" name="${name}" value="1" ${def ? 'checked' : ''}><span class="p">✔ ผ่าน</span></label>
  <label><input type="radio" name="${name}" value="0" ${def ? '' : 'checked'}><span class="f">✘ ไม่ผ่าน</span></label></div>`;

// ---------- modal & e-signature ----------
function modal(html) { $('#modal-box').innerHTML = html; $('#modal').classList.remove('hidden'); return $('#modal-box'); }
function closeModal() { $('#modal').classList.add('hidden'); $('#modal-box').innerHTML = ''; }
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
function sign(meaning, fieldsHtml = '') {
  return new Promise((resolve) => {
    const box = modal(`<h2>ลงนามอิเล็กทรอนิกส์</h2>
      <p>${esc(meaning)}</p><p class="muted">ผู้ลงนาม: ${esc(ME.name)} (${esc(ME.roleName)}) · การลงนามมีผลเท่ากับลายมือชื่อและถูกบันทึกใน Audit trail</p>
      <form class="f" id="sigf">${fieldsHtml}<label class="wide">ยืนยันรหัสผ่าน<input type="password" name="password" required autocomplete="current-password"></label>
      <div class="row wide"><button>ลงนาม</button><button type="button" class="sec" id="sigc">ยกเลิก</button></div></form>`);
    $('#sigc', box).onclick = () => { closeModal(); resolve(null); };
    $('#sigf', box).onsubmit = (e) => { e.preventDefault(); const d = formData(e.target); closeModal(); resolve(d); };
    setTimeout(() => $('input', box)?.focus(), 50);
  });
}
async function act(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); route(); return r; } catch (e) { toast(e.message, true); return null; }
}

// ---------- controlled-document print ----------
// A4 controlled-form print: VPR header (logo | form name / sub-title | no. · revision · reference) repeated on every page.
// opts: formCode, formName, subtitle, ref, header {label: value}, html, signers [{role, name, at}], landscape
let DOC_REG = null;
function printDoc(opts) {
  const w = window.open('', '_blank');
  if (!w) { toast('เบราว์เซอร์บล็อกหน้าต่างพิมพ์ กรุณาอนุญาต pop-up', true); return; }
  w.document.write('<p style="font-family:sans-serif">กำลังเตรียมเอกสาร…</p>');
  (DOC_REG ? Promise.resolve(DOC_REG) : api('/documents/register').then((r) => (DOC_REG = r)).catch(() => []))
    .then((reg) => { w.document.open(); w.document.write(a4Html(opts, reg)); w.document.close(); });
}
function a4Html({ formCode, formName, subtitle = '', ref, header = {}, html = '', signers, landscape }, reg = []) {
  const first = String(formCode).split(/[/ ]/)[0];
  const doc = reg.filter((d) => d.code === first && d.status !== 'OBSOLETE').sort((a, b) => (a.rev < b.rev ? 1 : -1))[0];
  const rev = doc?.rev || '00';
  const refCode = ref || doc?.parent_code || '';
  const info = Object.entries(header);
  const infoRows = [];
  for (let k = 0; k < info.length; k += 3) infoRows.push(info.slice(k, k + 3));
  const sig = signers || [{ role: 'ผู้บันทึก' }, { role: 'ผู้ทวนสอบ' }, { role: 'หัวหน้างาน' }];
  const blank = '......................................';
  return `<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><title>${esc(formCode)} ${esc(formName)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Noto+Serif+Thai:wght@400;600;700&family=Noto+Sans+Thai:wght@400;600&display=swap" rel="stylesheet">
  <style>
  @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 10mm 9mm 12mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: 'Noto Serif Thai', 'Sarabun', serif; font-size: 10.5px; color: #000; margin: 0; }
  @media screen { body { background: #e5e5e5; } .sheet { width: ${landscape ? '297mm' : '210mm'}; margin: 10px auto; background: #fff; padding: 10mm 9mm; box-shadow: 0 0 6px rgba(0,0,0,.25); } }
  table { border-collapse: collapse; width: 100%; }
  td, th { border: 0.6pt solid #000; padding: 3px 5px; vertical-align: middle; text-align: left; }
  th { background: #f2f2f2; font-weight: 700; text-align: center; font-size: 10px; }
  .page > thead > tr > td { border: 0; padding: 0 0 6px; }
  .page > tbody > tr > td { border: 0; padding: 0; }
  .hd td { height: 22px; }
  .hd .logo { width: 25%; text-align: center; padding: 2px; } .hd .logo img { max-width: 100%; max-height: 54px; }
  .hd .t1 { text-align: center; font-weight: 700; font-size: 13.5px; }
  .hd .t2 { text-align: center; font-weight: 700; font-size: 10.5px; background: #f2f2f2; }
  .hd .meta { width: 22%; font-size: 9.5px; white-space: nowrap; }
  .sec { background: #dbe5f1; font-weight: 700; margin-top: 8px; }
  .info td.l { background: #f7f7f7; font-weight: 700; width: 13%; white-space: nowrap; }
  .sig { margin-top: 10px; } .sig th { background: #f2f2f2; } .sig td { text-align: center; height: 24px; border-top: 0; border-bottom: 0; }
  .sig tr:last-child td { border-bottom: 0.6pt solid #000; }
  .muted { color: #444; } .small { font-size: 9px; } .c { text-align: center; } .r { text-align: right; }
  .badge { font-weight: 700; } .mono { font-family: 'Noto Sans Thai', monospace; }
  .foot { margin-top: 6px; font-size: 8.5px; color: #333; display: flex; justify-content: space-between; gap: 10px; }
  tr { page-break-inside: avoid; }
  h3 { font-size: 11px; margin: 8px 0 3px; }
  </style></head><body><div class="sheet"><table class="page"><thead><tr><td>
  <table class="hd"><tr><td class="logo" rowspan="3"><img src="${location.origin}/vpr-logo.png" alt="ValuePlus Retail"></td>
    <td class="t1" rowspan="2">${esc(formName)}</td><td class="meta">เลขที่: ${esc(formCode)}</td></tr>
    <tr><td class="meta">แก้ไขครั้งที่: ${esc(rev)}</td></tr>
    <tr><td class="t2">${esc(subtitle || '')}</td><td class="meta">อ้างอิง: ${esc(refCode || '-')}</td></tr></table>
  </td></tr></thead><tbody><tr><td>
  ${infoRows.length ? `<table class="info">${infoRows.map((row) => `<tr>${row.map(([k, v]) => `<td class="l">${esc(k)}</td><td>${esc(v ?? '')}</td>`).join('')}${'<td class="l"></td><td></td>'.repeat(3 - row.length)}</tr>`).join('')}</table><br>` : ''}
  ${html}
  <table class="sig"><tr>${sig.map((x) => `<th>${esc(x.role)}</th>`).join('')}</tr>
    <tr>${sig.map((x) => `<td>ลงชื่อ ${x.name ? `<b>${esc(x.name)}</b>` : blank}</td>`).join('')}</tr>
    <tr>${sig.map((x) => `<td>วันที่ ${x.at ? esc(fmtDT(x.at)) : '......./......./.......  เวลา .........'}</td>`).join('')}</tr></table>
  <div class="foot"><span>อายุการจัดเก็บ: ${esc(doc?.retention && doc.retention !== '-' ? doc.retention : 'ตามทะเบียนเอกสาร (FO-VPR-QA-04)')} · ที่จัดเก็บ: ระบบ QMS-VPR</span>
    <span>พิมพ์จากระบบ ${esc(fmtDT(new Date().toISOString()))} · ฉบับควบคุมอยู่ในระบบ</span></div>
  </td></tr></tbody></table></div>
  <script>document.fonts.ready.then(() => setTimeout(() => print(), 300))<\/script></body></html>`;
}
function tableHtml(cols, rows) {
  return `<table><thead><tr>${cols.map((c) => `<th>${esc(c[0])}</th>`).join('')}</tr></thead><tbody>${
    rows.map((r) => `<tr>${cols.map((c) => `<td>${c[1](r) ?? ''}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length}" class="muted">ไม่มีข้อมูล</td></tr>`}</tbody></table>`;
}
const ph = (entity, id, n) => `<button type="button" class="sm sec" data-photo="${entity}:${id}" title="รูปถ่าย/ไฟล์แนบ">📷${n ? ' ' + n : ''}</button>`;
const tbl = (cols, rows) => `<div class="tbl">${tableHtml(cols, rows)}</div>`;

// ---------- layout ----------
const NAV = [
  ['ภาพรวม', [['#/', 'Dashboard & KPI']]],
  ['หน้างาน', [['#/receiving', 'ตรวจรับตู้/พาเลท'], ['#/sorting', 'คัด 100% & ปล่อย'], ['#/ncr', 'Hold / NCR'], ['#/env', 'อุณหภูมิ/ความชื้นคลัง']]],
  ['สอบกลับ & แก้ไข', [['#/trace', 'สอบกลับ / Mock recall'], ['#/complaints', 'ข้อร้องเรียน'], ['#/capa', 'CAPA']]],
  ['ระบบ', [['#/docs', 'ควบคุมเอกสาร & DAR'], ['#/audit', 'Internal Audit / Gap'], ['#/master', 'ข้อมูลหลัก'], ['#/log', 'Audit trail'], ['#/users', 'ผู้ใช้ & ค่าตั้ง']]],
];
function shell(content) {
  const h = location.hash || '#/';
  return `<div class="layout"><nav class="side" id="side"><div class="logo">QMS-VPR<small>FSMS · ISO 22000 · GHPs/HACCP</small></div>
    ${NAV.map(([g, items]) => `<div class="grp">${g}</div>${items.map(([href, t]) => `<a href="${href}" class="${h === href || (href !== '#/' && h.startsWith(href)) ? 'active' : ''}">${t}</a>`).join('')}`).join('')}
    <div class="me">${esc(ME.name)}<br><span class="muted">${esc(ME.roleName)}</span><br><a href="#" id="logout">ออกจากระบบ</a></div></nav>
    <main><button class="sec menu-btn" id="menu">☰ เมนู</button><div id="page">${content}</div></main></div>`;
}

// ---------- pages ----------
const PAGES = {};

PAGES['#/'] = async () => {
  const d = await api('/dashboard');
  const k = d.kpis.map((x) => {
    const ok = x.value == null || x.target == null ? null : x.op === '>=' ? x.value >= x.target : x.value <= x.target;
    return `<div class="kpi ${ok == null ? 'na' : ok ? 'ok' : 'bad'}"><div class="n">${x.value == null ? '–' : esc(x.value)} <small>${esc(x.unit)}</small></div>
      <div class="l">${esc(x.name)}</div><div class="t">${x.target != null ? `เป้าหมาย ${x.op === '>=' ? '≥' : '≤'} ${x.target} ${esc(x.unit)} · ` : ''}${esc(x.ref)}</div></div>`;
  }).join('');
  const c = d.counts;
  const alerts = [];
  if (c.hold) alerts.push(`<div class="alert red">สินค้า Hold ${c.hold} พาเลท (${c.holdQty} ซอง) — <a href="#/ncr">ไปที่ NCR</a></div>`);
  if (c.ncrOverdue) alerts.push(`<div class="alert red">NCR เกินกำหนดตัดสิน 3 วันทำการ ${c.ncrOverdue} รายการ</div>`);
  if (c.capaOverdue) alerts.push(`<div class="alert amber">CAR เกินกำหนด ${c.capaOverdue} ใบ — <a href="#/capa">ไปที่ CAPA</a></div>`);
  const rounds = new Set(d.envToday.map((e) => e.round));
  if (!rounds.has('AM') || (new Date().getHours() >= 14 && !rounds.has('PM'))) alerts.push(`<div class="alert amber">ยังบันทึกอุณหภูมิ/ความชื้นวันนี้ไม่ครบรอบ (FO-VPR-QA-30) — <a href="#/env">บันทึก</a></div>`);
  d.supCert.forEach((s) => alerts.push(`<div class="alert amber">ใบรับรองผู้ผลิต ${esc(s.code)} ${esc(s.name)} หมดอายุ ${fmtDate(s.cert_expiry)}</div>`));
  if (d.unacked.length) alerts.push(`<div class="alert amber">มีเอกสาร ${d.unacked.length} ฉบับที่คุณยังไม่ได้กด "อ่านและเข้าใจแล้ว" — <a href="#/docs">ไปที่เอกสาร</a></div>`);
  return `<h1>Dashboard & KPI</h1><div class="sub">วัตถุประสงค์ความปลอดภัยอาหารและตัวชี้วัดตาม SOP (คำนวณจากข้อมูลจริงในระบบ)</div>
    ${alerts.join('')}
    <div class="grid">${k}</div>
    <h2>สรุปสถานะ</h2><div class="grid">
      <div class="kpi na"><div class="n">${c.stock}</div><div class="l">พาเลทปล่อยแล้วในคลัง</div></div>
      <div class="kpi na"><div class="n">${c.ncrOpen}</div><div class="l">NCR เปิดอยู่</div></div>
      <div class="kpi na"><div class="n">${c.capaOpen}</div><div class="l">CAR ยังไม่ปิด</div></div>
      <div class="kpi na"><div class="n">${c.darOpen}</div><div class="l">คำขอเอกสาร (DAR) ค้าง</div></div>
      <div class="kpi na"><div class="n">${c.docsEffective} / ${c.docsDraft}</div><div class="l">เอกสารใช้งาน / ร่าง</div></div></div>
    <h2>สินค้าใกล้หมดอายุ (เหลือ &lt; 1/3 ของอายุ) — แจ้งขาย/ตัดสิน</h2>
    ${tbl([['พาเลท', (r) => esc(r.pallet_no)], ['SKU', (r) => esc(r.sku_code)], ['Lot', (r) => esc(r.lot_no)], ['หมดอายุ', (r) => fmtDate(r.exp_date)], ['เหลือ (วัน)', (r) => esc(r.days_left)]], d.near)}`;
};

// ----- documents & DAR: public/docs.js -----

// ----- receiving -----
PAGES['#/receiving'] = async () => {
  const cid = sessionStorage.rcvContainer;
  const [conts] = await Promise.all([api('/containers'), loadMaster()]);
  const sel = conts.find((x) => String(x.id) === cid);
  let detail = '';
  if (sel) {
    const pallets = await api(`/pallets?container_id=${sel.id}`);
    detail = `<div class="card"><div class="row space"><h2 style="margin:0">ตู้ ${esc(sel.container_no)} · ${esc(sel.no)} ${badge(sel.result)}</h2>
      <div class="row noprint">${ph('container', sel.id)} <button class="sec" id="prtc">พิมพ์ FO-VPR-WH-01</button><button class="sec" id="closec">ปิด</button></div></div>
      <p class="muted">ซีล ${esc(sel.seal_no)} · ผู้ผลิต ${esc(sel.supplier_name)} · PO ${esc(sel.po_no || '-')} · ตรวจพาเลทแล้ว ${sel.inspected_count}/${sel.pallet_count}</p>
      ${can('receive') ? `<h2>เพิ่มพาเลท (ออกเลขพาเลทอัตโนมัติ)</h2><form class="f" id="palf"><input type="hidden" name="container_id" value="${sel.id}">
        <label>สินค้า (SKU)<select name="sku_id" required data-q><option value="">— เลือก —</option>${opt(MASTER.skus, 'id', (s) => `${s.name} — ${s.code}`)}</select></label>
        <label>Lot<input name="lot_no" required></label><label>วันผลิต<input type="date" name="mfg_date"></label><label>วันหมดอายุ<input type="date" name="exp_date" required></label>
        <label>จำนวนซองต่อพาเลท<input type="number" name="qty" min="1" required></label><label>จำนวนพาเลท<input type="number" name="count" min="1" max="60" value="1"></label>
        <div><button>เพิ่มพาเลท</button></div></form>` : ''}
      <h2>พาเลท — สุ่มตรวจทุกพาเลท (OPRP-1 ฉลาก/สารก่อภูมิแพ้ · OPRP-2 อายุคงเหลือ)</h2>
      ${tbl([['พาเลท', (r) => `<b>${esc(r.pallet_no)}</b>`], ['สินค้า', (r) => `${esc(r.sku_code)} ${esc(r.sku_name)}`], ['Lot / หมดอายุ', (r) => `${esc(r.lot_no)}<br><span class="muted">${fmtDate(r.exp_date)}</span>`],
        ['จำนวน', (r) => esc(r.qty_received)], ['ผลตรวจ', (r) => (r.insp_result ? badge(r.insp_result) : '<span class="muted">ยังไม่ตรวจ</span>')], ['สถานะ', (r) => badge(r.status)],
        ['', (r) => (r.status === 'QUARANTINE' && !r.insp_result && can('receive') ? `<button class="sm" data-insp="${r.id}">สุ่มตรวจ</button>` : '') + ` <button class="sm sec" data-label="${r.id}">ป้าย</button> ${ph('pallet_inspection', r.id)}`]], pallets)}</div>`;
    PAGES['#/receiving'].pallets = pallets; PAGES['#/receiving'].sel = sel;
  }
  return `<h1>ตรวจรับตู้และพาเลท</h1><div class="sub">SOP-VPR-WH-01 · WI-VPR-WH-01 · FO-VPR-WH-01 (ส่วน ก ใบตรวจตู้ / ส่วน ข ใบสุ่มรายพาเลท) · ไม่ผ่าน OPRP หรือพบ Critical → Hold + NCR อัตโนมัติ</div>
    ${detail}
    ${can('receive') ? `<div class="card"><h2 style="margin-top:0">ส่วน ก: ตรวจตู้และเอกสาร</h2><form class="f" id="contf">
      <label>เลขตู้<input name="container_no" required></label><label>เลขซีล<input name="seal_no" required></label>
      <label>ผู้ผลิต (ASL)<select name="supplier_id" required><option value="">— เลือก —</option>${opt(MASTER.suppliers, 'id', (s) => `${s.code} ${s.name} [${s.asl_status}]`)}</select></label>
      <label>PO<input name="po_no"></label><label>คลังที่รับ<select name="site"><option>Q19</option><option>Q20</option></select></label>
      <div class="wide"></div>
      <label>ซีลสมบูรณ์ ตรงเอกสาร${pf('seal_intact')}</label><label>สภาพตู้ (สะอาด แห้ง ไม่มีกลิ่น/สัตว์พาหะ)${pf('condition_ok')}</label><label>เอกสารนำเข้าครบ (Invoice, PL, CoA, ใบอนุญาต)${pf('docs_ok')}</label>
      <label class="wide">การแก้ไข (บังคับเมื่อไม่ผ่าน)<textarea name="corrective"></textarea></label><label class="wide">หมายเหตุ<input name="remarks"></label>
      <div><button>บันทึกการตรวจตู้</button></div></form></div>` : ''}
    <h2>ตู้ที่รับล่าสุด</h2>
    ${tbl([['เลขที่', (r) => `<a href="#" data-cont="${r.id}">${esc(r.no)}</a>`], ['ตู้ / ซีล', (r) => `${esc(r.container_no)}<br><span class="muted">${esc(r.seal_no)}</span>`],
      ['ผู้ผลิต', (r) => esc(r.supplier_name)], ['ผล', (r) => badge(r.result)], ['พาเลทตรวจแล้ว', (r) => `${r.inspected_count}/${r.pallet_count}`], ['วันที่', (r) => fmtDT(r.created_at)]], conts)}`;
};
PAGES['#/receiving'].bind = (root) => {
  $$('[data-cont]', root).forEach((a) => (a.onclick = (e) => { e.preventDefault(); sessionStorage.rcvContainer = a.dataset.cont; route(); window.scrollTo(0, 0); }));
  const cf = $('#contf', root); if (cf) cf.onsubmit = async (e) => { e.preventDefault(); const r = await act(() => api('/containers', { body: formData(cf) }), 'บันทึกการตรวจตู้แล้ว'); if (r) { sessionStorage.rcvContainer = r.id; route(); } };
  const pfm = $('#palf', root); if (pfm) pfm.onsubmit = (e) => { e.preventDefault(); act(() => api('/pallets', { body: formData(pfm) }), 'เพิ่มพาเลทแล้ว'); };
  const cl = $('#closec', root); if (cl) cl.onclick = () => { delete sessionStorage.rcvContainer; route(); };
  const pr = $('#prtc', root); if (pr) pr.onclick = () => printReceiving(PAGES['#/receiving'].sel);
  $$('[data-insp]', root).forEach((b) => (b.onclick = () => inspectModal(PAGES['#/receiving'].pallets.find((p) => String(p.id) === b.dataset.insp))));
  $$('[data-label]', root).forEach((b) => (b.onclick = () => {
    const p = PAGES['#/receiving'].pallets.find((x) => String(x.id) === b.dataset.label);
    printDoc({ formCode: 'FO-VPR-QA-49', formName: 'ใบควบคุมพาเลท / ป้ายสถานะสินค้า', header: { 'พาเลท': p.pallet_no, 'สถานะ': p.status },
      html: `<div style="font-size:28px;font-weight:700;text-align:center;padding:20px;border:4px solid ${p.status === 'HOLD' ? '#b42318' : '#1f6f4a'}">${esc(p.pallet_no)}<br>
      <span style="font-size:20px">${esc(p.sku_code)} · Lot ${esc(p.lot_no)} · EXP ${fmtDate(p.exp_date)} · ${p.qty_received} ซอง</span><br>
      <span style="font-size:34px;color:${p.status === 'HOLD' ? '#b42318' : '#1f6f4a'}">${esc(p.status)}</span><br><span style="font-size:14px">ตู้ ${esc(p.container_no)}</span></div>` });
  }));
};
function inspectModal(p) {
  const box = modal(`<h2>ส่วน ข: สุ่มตรวจพาเลท ${esc(p.pallet_no)}</h2>
    <p>${esc(p.sku_code)} ${esc(p.sku_name)} · Lot ${esc(p.lot_no)} · หมดอายุ ${fmtDate(p.exp_date)} (อายุสินค้า ${p.shelf_life_days} วัน)</p>
    <div class="alert green"><b>ฉลากที่อนุมัติ:</b> ${esc(p.label_ref || '-')}<br><b>สารก่อภูมิแพ้ (มีในสูตร):</b> ${esc(p.allergens || '-')}<br><b>อาจปนเปื้อน:</b> ${esc(p.may_contain || '-')}</div>
    <form class="f" id="inspf"><label>จำนวนตัวอย่าง (ซอง)<input type="number" name="sample_size" value="10" min="1"></label><div></div>
    <label>OPRP-1 ฉลากภาษาไทยตรงกับฉลากที่อนุมัติ${pf('oprp1_label_ok')}</label><label>OPRP-1 ข้อความสารก่อภูมิแพ้ตรง Allergen Matrix${pf('oprp1_allergen_ok')}</label>
    <label>Critical (ซอง)<input type="number" name="critical" value="0" min="0"></label><label>Major (ซอง)<input type="number" name="major" value="0" min="0"></label><label>Minor (ซอง)<input type="number" name="minor" value="0" min="0"></label>
    <label class="wide">ข้อบกพร่องที่พบ (ตาม SD-VPR-WH-01)<textarea name="defects"></textarea></label>
    <label class="wide">การแก้ไข (บังคับเมื่อไม่ผ่าน)<textarea name="corrective"></textarea></label>
    <p class="wide muted">OPRP-2 อายุคงเหลือคำนวณอัตโนมัติจากวันหมดอายุเทียบเกณฑ์ขั้นต่ำในค่าตั้ง</p>
    <div class="row wide"><button>บันทึกผล</button><button type="button" class="sec" id="cx">ยกเลิก</button></div></form>`);
  $('#cx', box).onclick = closeModal;
  $('#inspf', box).onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api(`/pallets/${p.id}/inspect`, { body: formData(e.target) }); closeModal();
      if (r.ncr) toast(`ไม่ผ่าน: Hold พาเลทและเปิด ${r.ncr.no} แล้ว แจ้ง Head of Technical`, true); else toast(`ผ่าน (อายุคงเหลือ ${r.inspection.remaining_pct}%) ส่งเข้าคัด 100%`);
      route();
    } catch (err) { toast(err.message, true); }
  };
}
async function printReceiving(sel) {
  const pallets = await api(`/pallets?container_id=${sel.id}`);
  printDoc({ formCode: 'FO-VPR-WH-01', formName: 'แบบฟอร์มการตรวจรับสินค้าสำเร็จรูปนำเข้า', header: { 'เลขที่': sel.no, 'ตู้': sel.container_no, 'ซีล': sel.seal_no, 'ผู้ผลิต': sel.supplier_name, 'วันที่': fmtDT(sel.created_at) },
    html: `<b>ส่วน ก ใบตรวจตู้</b>${tableHtml([['No.', () => 1], ['Check item', () => 'ซีล / สภาพตู้ / เอกสาร'], ['Standard', () => 'ซีลสมบูรณ์ ตู้สะอาดแห้ง เอกสารครบ ผู้ผลิตใน ASL'],
      ['Result', (r) => `ซีล ${r.seal_intact ? '✔' : '✘'} ตู้ ${r.condition_ok ? '✔' : '✘'} เอกสาร ${r.docs_ok ? '✔' : '✘'}`], ['Pass/Fail', (r) => r.result], ['Corrective action', (r) => esc(r.corrective || '')]], [sel])}
      <br><b>ส่วน ข ใบสุ่มรายพาเลท</b>${tableHtml([['No.', (r) => esc(r.pallet_no)], ['Check item', (r) => `${esc(r.sku_code)} Lot ${esc(r.lot_no)}`], ['Standard', () => 'OPRP-1 ฉลาก/สารก่อภูมิแพ้ · OPRP-2 อายุคงเหลือ · Critical = 0'],
        ['Result', (r) => `EXP ${fmtDate(r.exp_date)} · ${r.qty_received} ซอง`], ['Pass/Fail', (r) => r.insp_result || 'ยังไม่ตรวจ'], ['สถานะ', (r) => r.status]], pallets)}` });
}

// ----- sorting -----
PAGES['#/sorting'] = async () => {
  const [pallets, sorts] = await Promise.all([api('/pallets?status=QUARANTINE'), api('/sortings')]);
  const ready = pallets.filter((p) => !p.open_sorting_id);
  PAGES['#/sorting'].ready = ready;
  const open = sorts.filter((s) => s.status === 'OPEN');
  return `<h1>คัด 100% และปล่อยเข้าคลัง</h1><div class="sub">WI-VPR-WH-02 · FO-VPR-WH-02 · ยอดดึงงานมา = ผ่าน + คัดออก (ผลต่าง = 0) · สุ่มหลังคัด · หัวหน้า QC ลงนามปล่อยเข้าคลัง Q20</div>
    <h2>พาเลทรอคัด</h2>${tbl([['พาเลท', (r) => `<b>${esc(r.pallet_no)}</b>`], ['สินค้า', (r) => `${esc(r.sku_code)} ${esc(r.sku_name)}`], ['Lot', (r) => esc(r.lot_no)], ['จำนวน', (r) => esc(r.qty_available)],
      ['ผลตรวจรับ', (r) => (r.insp_result ? badge(r.insp_result) : '<span class="muted">ยังไม่ตรวจรับ</span>')],
      ['', (r) => (can('receive') && r.insp_result ? `<button class="sm" data-sort="${r.id}">บันทึกการคัด</button>` : '')]], ready)}
    <h2>ใบคัดรอปล่อย</h2>${tbl([['พาเลท', (r) => esc(r.pallet_no)], ['สินค้า', (r) => `${esc(r.sku_code)} Lot ${esc(r.lot_no)}`], ['ดึงมา', (r) => r.qty_pulled], ['ผ่าน', (r) => r.qty_passed], ['คัดออก', (r) => `${r.qty_rejected} ${esc(r.reject_disposition || '')}`],
      ['สุ่มหลังคัด', (r) => (r.post_sort_sample == null ? '–' : `${r.post_sort_sample} ซอง พบ ${r.post_sort_defects}`)], ['ผู้คัด', (r) => esc(r.created_name)],
      ['', (r) => (can('release_sorting') ? `<button class="sm" data-rel="${r.id}">ลงนามปล่อย</button>` : '')]], open)}
    <h2>ประวัติการคัด</h2>${tbl([['พาเลท', (r) => esc(r.pallet_no)], ['สินค้า', (r) => `${esc(r.sku_code)} Lot ${esc(r.lot_no)}`], ['ดึงมา/ผ่าน/คัดออก', (r) => `${r.qty_pulled} / ${r.qty_passed} / ${r.qty_rejected}`], ['ปลายทางคัดออก', (r) => esc(r.reject_disposition || '')], ['ปล่อยโดย', (r) => `${esc(r.released_name || '')} ${fmtDT(r.released_at)}`], ['สถานะ', (r) => badge(r.status)]], sorts.filter((s) => s.status !== 'OPEN'))}`;
};
PAGES['#/sorting'].bind = (root) => {
  $$('[data-sort]', root).forEach((b) => (b.onclick = () => {
    const p = PAGES['#/sorting'].ready.find((x) => String(x.id) === b.dataset.sort);
    const box = modal(`<h2>ใบคัดรายพาเลท ${esc(p.pallet_no)}</h2><p>${esc(p.sku_code)} Lot ${esc(p.lot_no)} · ยอดในพาเลท ${p.qty_available} ซอง</p>
      <form class="f" id="sf"><input type="hidden" name="pallet_id" value="${p.id}"><label>ดึงงานมา<input type="number" name="qty_pulled" value="${p.qty_available}" required></label>
      <label>ผ่าน<input type="number" name="qty_passed" required></label><label>คัดออก<input type="number" name="qty_rejected" value="0" required></label>
      <div class="wide" id="bal"></div>
      <label>สาเหตุที่คัดออก<input name="reject_reason"></label>
      <label>ปลายทางสินค้าคัดออก<select name="reject_disposition"><option value="">—</option><option value="DESTROY">ทำลาย</option><option value="CLAIM">เคลมผู้ผลิต</option><option value="SECONDARY">ตลาดรอง</option><option value="DONATE">บริจาค</option></select></label>
      <label>สุ่มหลังคัด (ซอง)<input type="number" name="post_sort_sample" value="10"></label><label>พบข้อบกพร่อง (ซอง)<input type="number" name="post_sort_defects" value="0"></label>
      <div class="row wide"><button>บันทึก</button><button type="button" class="sec" id="cx">ยกเลิก</button></div></form>`);
    const f = $('#sf', box);
    const upd = () => { const d = formData(f); const diff = (+d.qty_pulled || 0) - (+d.qty_passed || 0) - (+d.qty_rejected || 0);
      $('#bal', box).innerHTML = `<div class="alert ${diff === 0 ? 'green' : 'red'}">ผลต่าง = ${diff} ${diff === 0 ? '✔ สมดุล' : '— ต้องเป็น 0 จึงบันทึกได้'}</div>`; };
    f.oninput = upd; upd();
    $('#cx', box).onclick = closeModal;
    f.onsubmit = async (e) => { e.preventDefault(); try { await api('/sortings', { body: formData(f) }); closeModal(); toast('บันทึกการคัดแล้ว รอหัวหน้า QC ปล่อย'); route(); } catch (err) { toast(err.message, true); } };
  }));
  $$('[data-rel]', root).forEach((b) => (b.onclick = async () => {
    const s = await sign('ปล่อยพาเลทเข้าคลัง (สถานะ "ปล่อยแล้ว")', `<label>ย้ายไปตำแหน่ง<select name="location"><option>Q20</option><option>Q19</option></select></label><label class="wide">เหตุผล (ถ้าสุ่มหลังคัดพบข้อบกพร่อง)<input name="override_reason"></label>`);
    if (s) act(() => api(`/sortings/${b.dataset.rel}/release`, { body: s }), 'ปล่อยเข้าคลังแล้ว');
  }));
};

// ----- NCR -----
PAGES['#/ncr'] = async () => {
  const [rows, pallets] = await Promise.all([api('/ncrs'), api('/pallets')]);
  PAGES['#/ncr'].rows = rows;
  const dec = { DESTROY: 'ทำลาย', RETURN_CLAIM: 'คืน/เคลม', SORT_100: 'คัด 100% แบบมีเงื่อนไข', RELEASE: 'ปล่อยหลังตรวจเพิ่ม' };
  const today = new Date().toISOString().slice(0, 10);
  return `<h1>Hold / NCR</h1><div class="sub">SOP-VPR-QA-18 · ISO 22000 ข้อ 8.9.4 · Hold ภายใน 1 ชม. · Head of Technical ตัดสินภายใน 3 วันทำการ (ผู้มีอำนาจเพียงผู้เดียว) · สินค้า Hold จ่ายไม่ได้</div>
    ${can('hold') ? `<div class="card"><h2 style="margin-top:0">Hold สินค้าและเปิด NCR</h2><form class="f" id="ncrf">
      <label>พาเลท<select name="pallet_id" required><option value="">— เลือก —</option>${opt(pallets.filter((p) => ['QUARANTINE', 'RELEASED', 'SORTED'].includes(p.status)), 'id', (p) => `${p.pallet_no} · ${p.sku_code} Lot ${p.lot_no} [${p.status}]`)}</select></label>
      <label>แหล่งที่พบ<select name="source"><option value="STORAGE">ระหว่างจัดเก็บ</option><option value="SORTING">ระหว่างคัด</option><option value="RETURN">สินค้ารับคืน</option><option value="ENV">อุณหภูมิ/ความชื้นเกิน</option><option value="COMPLAINT">ข้อร้องเรียน</option><option value="OTHER">อื่น ๆ</option></select></label>
      <label>ระดับ<select name="severity"><option value="MAJOR">Major</option><option value="CRITICAL">Critical (ความปลอดภัย)</option><option value="MINOR">Minor</option></select></label>
      <label class="wide">รายละเอียดปัญหา<textarea name="description" required></textarea></label><div><button class="danger">Hold + เปิด NCR</button></div></form></div>` : ''}
    <div class="row noprint" style="margin-bottom:8px"><button class="sec" id="prtn">พิมพ์ทะเบียน NCR (FO-VPR-QA-50)</button></div>
    ${tbl([['NCR', (r) => `<b>${esc(r.no)}</b><br><span class="muted">${fmtDT(r.created_at)}</span>`], ['พาเลท / Lot', (r) => `${esc(r.pallet_no || '-')}<br>${esc(r.sku_code || '')} ${esc(r.lot_no || '')}`],
      ['ปัญหา', (r) => `${badge(r.severity)} ${esc(r.description)}`], ['กำหนดตัดสิน', (r) => `<span class="${r.status === 'OPEN' && r.due_date < today ? 'badge b-red' : ''}">${fmtDate(r.due_date)}</span>`],
      ['การตัดสิน', (r) => (r.decision ? `<b>${dec[r.decision]}</b><br>${esc(r.decision_reason)}<br><span class="muted">${esc(r.decided_name)} ${fmtDT(r.decided_at)}</span>` : '')],
      ['สถานะ', (r) => `${badge(r.status)}<br>${r.pallet_status ? badge(r.pallet_status) : ''}`],
      ['', (r) => (r.status === 'OPEN' && can('ncr_decide') ? `<button class="sm" data-dec="${r.id}">ตัดสิน</button>` : '') + (r.status === 'DECIDED' && can('ncr_decide') ? `<button class="sm" data-close="${r.id}">ปิด NCR</button>` : '')
        + (!r.capa_id && can('capa') ? ` <button class="sm sec" data-capa="${r.id}">เปิด CAR</button>` : '') + ' ' + ph('ncr', r.id)]], rows)}`;
};
PAGES['#/ncr'].bind = (root) => {
  const f = $('#ncrf', root); if (f) f.onsubmit = (e) => { e.preventDefault(); act(() => api('/ncrs', { body: formData(f) }), 'Hold และเปิด NCR แล้ว'); };
  $('#prtn', root).onclick = () => printDoc({ formCode: 'FO-VPR-QA-50', formName: 'NCR และทะเบียนสินค้า Hold', header: {},
    html: tableHtml([['NCR', (r) => esc(r.no)], ['พาเลท/Lot', (r) => `${esc(r.pallet_no || '')} ${esc(r.lot_no || '')}`], ['ปัญหา', (r) => `${r.severity} ${esc(r.description)}`], ['กำหนด', (r) => fmtDate(r.due_date)], ['การตัดสิน', (r) => `${esc(r.decision || '')} ${esc(r.decision_reason || '')}`], ['สถานะ', (r) => r.status]], PAGES['#/ncr'].rows) });
  $$('[data-dec]', root).forEach((b) => (b.onclick = async () => {
    const n = PAGES['#/ncr'].rows.find((x) => String(x.id) === b.dataset.dec);
    const s = await sign(`ตัดสิน ${n.no} (${n.severity})`, `<label>การตัดสิน<select name="decision" required><option value="">— เลือก —</option><option value="SORT_100">คัด 100% แบบมีเงื่อนไข</option><option value="DESTROY">ทำลาย</option><option value="RETURN_CLAIM">คืน/เคลมผู้ผลิต</option>${n.severity === 'CRITICAL' ? '' : '<option value="RELEASE">ปล่อยหลังตรวจเพิ่ม (มีหลักฐาน)</option>'}</select></label>
      <label class="wide">เหตุผลและหลักฐาน<textarea name="decision_reason" required></textarea></label>${n.severity === 'CRITICAL' ? '<div class="alert red wide">Critical: ห้ามปล่อยโดยไม่มีการคัดออกที่พิสูจน์ได้ หากกระทบสินค้าที่จ่ายแล้วให้พิจารณาเรียกคืน (SOP-VPR-QA-19)</div>' : ''}`);
    if (s) act(() => api(`/ncrs/${n.id}/decide`, { body: s }), 'บันทึกการตัดสินแล้ว');
  }));
  $$('[data-close]', root).forEach((b) => (b.onclick = async () => {
    const s = await sign('ปิด NCR', '<label class="wide">หลักฐานการดำเนินการ (เช่น เลขบันทึกทำลาย FO-VPR-QA-36 / ใบคัด / ใบเคลม)<textarea name="close_evidence" required></textarea></label>');
    if (s) act(() => api(`/ncrs/${b.dataset.close}/close`, { body: s }), 'ปิด NCR แล้ว');
  }));
  $$('[data-capa]', root).forEach((b) => (b.onclick = () => {
    const n = PAGES['#/ncr'].rows.find((x) => String(x.id) === b.dataset.capa);
    capaModal({ source: 'NCR', source_ref: n.no, description: n.description, ncr_id: n.id, severity: n.severity === 'MINOR' ? 'MINOR' : 'MAJOR' });
  }));
};

// ----- dispatch -----
PAGES['#/dispatch'] = async () => {
  const [pallets, rows] = await Promise.all([api('/pallets?status=RELEASED'), api('/dispatches'), loadMaster()]);
  pallets.sort((a, b) => (a.exp_date < b.exp_date ? -1 : 1));
  return `<h1>จ่ายสินค้า</h1><div class="sub">SOP-VPR-QA-10 · SOP-VPR-QC-01 · จ่ายเฉพาะสถานะ "ปล่อยแล้ว" · FEFO · อายุคงเหลือตามข้อกำหนดลูกค้า · ตรวจรถขาออก (FO-VPR-QA-32) · ใบจ่ายระบุ SKU Lot จำนวน ลูกค้า/สาขา ทะเบียนรถ</div>
    ${can('dispatch') ? `<div class="card"><form class="f" id="dof">
      <label class="wide">พาเลท (เรียงตามวันหมดอายุ — FEFO)<select name="pallet_id" required><option value="">— เลือก —</option>${opt(pallets, 'id', (p) => `${p.pallet_no} · ${p.sku_code} Lot ${p.lot_no} · EXP ${fmtDate(p.exp_date)} · คงเหลือ ${p.qty_available}`)}</select></label>
      <label>จำนวน (ซอง)<input type="number" name="qty" min="1" required></label>
      <label>ลูกค้า<select name="customer_id" required data-q><option value="">— เลือก —</option>${opt(MASTER.customers, 'id', (c) => `${c.name} — ${c.code}`)}</select></label>
      <label>สาขา/ปลายทาง<input name="branch"></label><label>ทะเบียนรถ<input name="truck_no" required></label><label>เลขซีลรถ<input name="truck_seal"></label>
      <label>ตรวจรถ: สะอาด ไม่มีกลิ่น/ความชื้น/สัตว์พาหะ ไม่ขนร่วมสารเคมี${pf('truck_check_ok')}</label>
      <label class="wide">เหตุผลกรณีไม่จ่ายตาม FEFO (ถ้ามี)<input name="fefo_override_reason"></label>
      <div><button>บันทึกการจ่าย</button></div></form></div>` : ''}
    ${tbl([['ใบจ่าย', (r) => `<b>${esc(r.no)}</b><br><span class="muted">${fmtDT(r.created_at)}</span>`], ['พาเลท', (r) => esc(r.pallet_no)], ['สินค้า / Lot', (r) => `${esc(r.sku_code)} ${esc(r.sku_name)}<br>Lot ${esc(r.lot_no)} · EXP ${fmtDate(r.exp_date)}`],
      ['จำนวน', (r) => r.qty], ['ลูกค้า / สาขา', (r) => `${esc(r.customer_name)}<br>${esc(r.branch || '')}`], ['รถ / ซีล', (r) => `${esc(r.truck_no)}<br>${esc(r.truck_seal || '')}`], ['อายุคงเหลือ', (r) => `${r.remaining_pct}%`]], rows)}`;
};
PAGES['#/dispatch'].bind = (root) => {
  const f = $('#dof', root); if (f) f.onsubmit = (e) => { e.preventDefault(); act(() => api('/dispatches', { body: formData(f) }), 'บันทึกการจ่ายแล้ว'); };
};

// ----- environment -----
PAGES['#/env'] = async () => {
  const rows = await api('/env?days=31');
  PAGES['#/env'].rows = rows;
  return `<h1>อุณหภูมิและความชื้นคลัง</h1><div class="sub">FO-VPR-QA-30 · SOP-VPR-QA-10 · วันละ 2 ครั้งที่จุดร้อนสุด · เกณฑ์ ≤ 30 °C และ RH ≤ 75% (แก้ได้ในค่าตั้ง) · ผู้ทวนสอบต้องไม่ใช่ผู้บันทึก</div>
    ${can('env') ? `<div class="card"><form class="f" id="envf"><label>พื้นที่<select name="area"><option>Q19</option><option>Q20/1 ห้องคัด</option><option>Q20</option></select></label>
      <label>รอบ<select name="round"><option value="AM">เช้า</option><option value="PM">บ่าย</option></select></label>
      <label>อุณหภูมิ (°C)<input type="number" step="0.1" name="temp" required></label><label>ความชื้น (%RH)<input type="number" step="0.1" name="rh" required></label>
      <label class="wide">การแก้ไขและการประเมินสินค้าเสี่ยง (บังคับเมื่อเกินเกณฑ์)<textarea name="corrective"></textarea></label><div><button>บันทึก</button></div></form></div>` : ''}
    <div class="row noprint" style="margin-bottom:8px"><button class="sec" id="prte">พิมพ์ FO-VPR-QA-30</button></div>
    ${tbl([['วันเวลา', (r) => fmtDT(r.created_at)], ['พื้นที่', (r) => esc(r.area)], ['รอบ', (r) => esc(r.round)], ['°C', (r) => `${r.temp} <span class="muted">/≤${r.max_temp}</span>`], ['%RH', (r) => `${r.rh} <span class="muted">/≤${r.max_rh}</span>`],
      ['ผล', (r) => yn(r.in_spec)], ['การแก้ไข', (r) => esc(r.corrective || '')], ['ผู้บันทึก', (r) => esc(r.recorder)],
      ['ทวนสอบ', (r) => (r.verifier ? `${esc(r.verifier)}<br><span class="muted">${fmtDT(r.verified_at)}</span>` : can('env_verify') ? `<button class="sm sec" data-ver="${r.id}">ทวนสอบ</button>` : '')]], rows)}`;
};
PAGES['#/env'].bind = (root) => {
  const f = $('#envf', root); if (f) f.onsubmit = (e) => { e.preventDefault(); act(() => api('/env', { body: formData(f) }), 'บันทึกแล้ว'); };
  $$('[data-ver]', root).forEach((b) => (b.onclick = () => act(() => api(`/env/${b.dataset.ver}/verify`, { body: {} }), 'ทวนสอบแล้ว')));
  $('#prte', root).onclick = () => printDoc({ formCode: 'FO-VPR-QA-30', formName: 'บันทึกอุณหภูมิและความชื้นคลัง', header: { 'เกณฑ์': '≤ 30 °C · RH ≤ 75%' },
    html: tableHtml([['No.', (r) => r.id], ['วันเวลา', (r) => fmtDT(r.created_at)], ['พื้นที่/รอบ', (r) => `${esc(r.area)} ${r.round}`], ['Result', (r) => `${r.temp} °C / ${r.rh} %RH`], ['Pass/Fail', (r) => (r.in_spec ? 'Pass' : 'Fail')], ['Corrective action', (r) => esc(r.corrective || '')], ['Operator', (r) => esc(r.recorder)], ['Verified', (r) => esc(r.verifier || '')]], PAGES['#/env'].rows) });
};

// ----- traceability -----
PAGES['#/trace'] = async () => {
  const lotId = sessionStorage.traceLot;
  const tests = await api('/trace-tests');
  let out = '';
  if (lotId) {
    const t = await api(`/trace/${lotId}`); PAGES['#/trace'].t = t;
    const b = t.balance;
    out = `<div class="card"><div class="row space"><h2 style="margin:0">Lot ${esc(t.lot.lot_no)} · ${esc(t.lot.sku_code)} ${esc(t.lot.sku_name)}</h2>
      <div class="row noprint">${can('recall') ? `<button id="savett">บันทึกผลทดสอบ</button><button class="danger" id="holdall">Hold ทั้ง Lot</button>` : ''}<button class="sec" id="prtt">พิมพ์</button></div></div>
      <div id="timer" class="muted"></div>
      <h2>ย้อนหลัง (One step back)</h2>
      <p>ผู้ผลิต <b>${esc(t.lot.supplier_name)}</b> (${esc(t.lot.country || '')}) · PO ${esc(t.lot.po_no || '-')} · ตู้ ${esc(t.lot.container_no || '-')} ซีล ${esc(t.lot.seal_no || '-')} · รับ ${fmtDT(t.lot.received_at)} · ผลิต ${fmtDate(t.lot.mfg_date)} · หมดอายุ ${fmtDate(t.lot.exp_date)} · สารก่อภูมิแพ้: ${esc(t.lot.allergens || '-')}</p>
      ${tbl([['พาเลท', (r) => esc(r.pallet_no)], ['รับ', (r) => r.qty_received], ['คงคลัง', (r) => r.qty_available], ['จ่าย', (r) => r.qty_dispatched], ['คัดออก/ทำลาย', (r) => r.qty_rejected], ['ตำแหน่ง', (r) => esc(r.location)], ['สถานะ', (r) => badge(r.status)]], t.pallets)}
      <h2>ไปข้างหน้า (One step forward)</h2>
      ${tbl([['ใบจ่าย', (r) => esc(r.no)], ['วันที่', (r) => fmtDT(r.created_at)], ['พาเลท', (r) => esc(r.pallet_no)], ['ลูกค้า / สาขา', (r) => `${esc(r.customer_name)} ${esc(r.branch || '')}`], ['จำนวน', (r) => r.qty], ['รถ', (r) => esc(r.truck_no)]], t.dispatches)}
      <p>${Object.entries(t.byCustomer).map(([k, v]) => `<span class="badge b-blue">${esc(k)}: ${v}</span>`).join(' ')}</p>
      <h2>Mass balance</h2><div class="alert ${b.pct === 100 ? 'green' : 'red'}">รับ ${b.received} = คงคลัง ${b.inStock} + จ่าย ${b.dispatched} + คัดออก/ทำลาย ${b.rejected} → อธิบายได้ ${b.accounted} (${b.pct}%)</div>
      <h2>บันทึกที่เกี่ยวข้อง</h2><p>ตรวจรับ ${t.inspections.length} · คัด ${t.sortings.length} · NCR ${t.ncrs.map((n) => esc(n.no)).join(', ') || '-'} · ข้อร้องเรียน ${t.complaints.map((n) => esc(n.no)).join(', ') || '-'}</p></div>`;
  }
  return `<h1>สอบกลับ / Mock recall</h1><div class="sub">SOP-VPR-QA-17, 19 · ISO 22000 ข้อ 8.3, 8.9.5 · เกณฑ์: สอบกลับครบ ≤ 2 ชม. ยอดตรง 100% · ทดสอบปีละ 2 ครั้ง (FO-VPR-QA-48/53)</div>
    <div class="card noprint"><form class="f" id="trf"><label class="wide">ค้นหา Lot / SKU<input name="q" id="lotq" placeholder="พิมพ์เลข Lot หรือรหัสสินค้า"></label></form><div id="lotres"></div></div>
    ${out}
    <h2>ประวัติการทดสอบ</h2>${tbl([['เลขที่', (r) => esc(r.no)], ['ประเภท', (r) => esc(r.test_type)], ['Lot', (r) => `${esc(r.sku_code)} ${esc(r.lot_no)}`], ['เวลา (นาที)', (r) => r.minutes], ['ยอดตรง', (r) => `${r.balance_pct}%`], ['ผล', (r) => badge(r.result)], ['หมายเหตุ', (r) => esc(r.remarks || '')]], tests)}`;
};
PAGES['#/trace'].bind = (root) => {
  const q = $('#lotq', root);
  const search = async () => {
    const rows = await api(`/lots?q=${encodeURIComponent(q.value)}`);
    $('#lotres', root).innerHTML = rows.map((r) => `<button class="sm sec" data-lot="${r.id}" style="margin:3px">${esc(r.sku_code)} · Lot ${esc(r.lot_no)} · EXP ${fmtDate(r.exp_date)}</button>`).join('') || '<span class="muted">ไม่พบ</span>';
    $$('[data-lot]', root).forEach((b) => (b.onclick = () => { sessionStorage.traceLot = b.dataset.lot; sessionStorage.traceStart = new Date().toISOString(); route(); }));
  };
  q.oninput = () => { clearTimeout(search.t); search.t = setTimeout(search, 250); };
  $('#trf', root).onsubmit = (e) => { e.preventDefault(); search(); };
  search();
  const t = PAGES['#/trace'].t;
  if (!sessionStorage.traceLot || !t) return;
  const start = new Date(sessionStorage.traceStart || Date.now());
  const tick = () => { const el = $('#timer'); if (!el) return clearInterval(tick.i); const m = (Date.now() - start) / 60000; el.textContent = `จับเวลาตั้งแต่เริ่มค้นหา ${fmtDT(start.toISOString())} · ${m.toFixed(1)} นาที`; };
  tick.i = setInterval(tick, 1000); tick();
  const sv = $('#savett', root);
  if (sv) sv.onclick = async () => {
    const box = modal(`<h2>บันทึกผลทดสอบระบบสอบกลับ</h2><form class="f" id="ttf"><label>ประเภท<select name="test_type"><option value="TRACE_TEST">ทดสอบสอบกลับ (FO-VPR-QA-48)</option><option value="MOCK_RECALL">Mock recall (FO-VPR-QA-53)</option></select></label>
      <label>เวลาเริ่ม<input type="datetime-local" name="started_local" value="${new Date(start.getTime() - start.getTimezoneOffset() * 60000).toISOString().slice(0, 16)}"></label>
      <label class="wide">หมายเหตุ (ทีม การติดต่อนอกเวลา ผลการแจ้งลูกค้า)<textarea name="remarks"></textarea></label><div class="row wide"><button>บันทึก</button><button type="button" class="sec" id="cx">ยกเลิก</button></div></form>`);
    $('#cx', box).onclick = closeModal;
    $('#ttf', box).onsubmit = async (e) => {
      e.preventDefault(); const d = formData(e.target);
      const startedUtc = new Date(d.started_local).toISOString().replace('T', ' ').slice(0, 19);
      try { const r = await api('/trace-tests', { body: { lot_id: t.lot.id, test_type: d.test_type, started_at: startedUtc, remarks: d.remarks } }); closeModal(); toast(`${r.no}: ${r.result} (${r.minutes} นาที, ยอดตรง ${r.balance_pct}%)`, r.result !== 'PASS'); route(); } catch (err) { toast(err.message, true); }
    };
  };
  const ha = $('#holdall', root);
  if (ha) ha.onclick = async () => {
    const s = await sign(`Hold สินค้าคงคลังทั้งหมดของ Lot ${t.lot.lot_no} (ใช้เมื่อเรียกคืน/สงสัยความปลอดภัย)`, '<label class="wide">เหตุผล<textarea name="reason" required></textarea></label>');
    if (s) act(async () => { const r = await api(`/lots/${t.lot.id}/hold-all`, { body: s }); toast(`Hold ${r.held} พาเลท: ${r.ncrs.join(', ')}`); }, null);
  };
  $('#prtt', root).onclick = () => printDoc({ formCode: 'FO-VPR-QA-48', formName: 'บันทึกการทดสอบระบบสอบกลับ', header: { 'Lot': t.lot.lot_no, 'สินค้า': `${t.lot.sku_code} ${t.lot.sku_name}`, 'ผู้ผลิต': t.lot.supplier_name },
    html: tableHtml([['พาเลท', (r) => esc(r.pallet_no)], ['รับ', (r) => r.qty_received], ['คงคลัง', (r) => r.qty_available], ['จ่าย', (r) => r.qty_dispatched], ['คัดออก', (r) => r.qty_rejected], ['สถานะ', (r) => r.status]], t.pallets)
      + '<br>' + tableHtml([['ใบจ่าย', (r) => esc(r.no)], ['ลูกค้า/สาขา', (r) => `${esc(r.customer_name)} ${esc(r.branch || '')}`], ['จำนวน', (r) => r.qty], ['วันที่', (r) => fmtDT(r.created_at)], ['รถ', (r) => esc(r.truck_no)]], t.dispatches)
      + `<p><b>Mass balance:</b> รับ ${t.balance.received} = คงคลัง ${t.balance.inStock} + จ่าย ${t.balance.dispatched} + คัดออก ${t.balance.rejected} (${t.balance.pct}%)</p>` });
};

// ----- complaints -----
PAGES['#/complaints'] = async () => {
  const [rows] = await Promise.all([api('/complaints'), loadMaster()]);
  PAGES['#/complaints'].rows = rows;
  const today = new Date().toISOString().slice(0, 10);
  return `<h1>ข้อร้องเรียนลูกค้า</h1><div class="sub">SOP-VPR-QA-20 · ต้องมี SKU และ Lot · ด้านความปลอดภัย = เร่งด่วน ประเมิน Hold/เรียกคืนภายใน 24 ชม. · ตอบรับ 1 วัน รายงานผล 7 วัน (หรือตามลูกค้า)</div>
    ${can('complaint') ? `<div class="card"><form class="f" id="cmf">
      <label>ลูกค้า<select name="customer_id" required data-q><option value="">— เลือก —</option>${opt(MASTER.customers, 'id', (c) => `${c.name} — ${c.code}`)}</select></label>
      <label>สินค้า (SKU)<select name="sku_id" required data-q><option value="">— เลือก —</option>${opt(MASTER.skus, 'id', (s) => `${s.name} — ${s.code}`)}</select></label>
      <label>Lot<input name="lot_no" required></label><label>จำนวน (ซอง)<input type="number" name="qty"></label>
      <label>ประเภท<select name="category"><option value="QUALITY">คุณภาพ</option><option value="SAFETY">ความปลอดภัย (เร่งด่วน)</option></select></label>
      <label>ลักษณะ<select name="complaint_type"><option value="FOREIGN_MATTER">สิ่งแปลกปลอม</option><option value="ALLERGEN">สารก่อภูมิแพ้/ฉลาก</option><option value="MOULD">ขึ้นรา/ชื้น</option><option value="SHELF_LIFE">อายุสินค้า</option><option value="PACKAGING">บรรจุภัณฑ์</option><option value="OTHER">อื่น ๆ</option></select></label>
      <label class="wide">รายละเอียด<textarea name="description" required></textarea></label><div><button>ลงทะเบียน</button></div></form></div>` : ''}
    ${tbl([['เลขที่', (r) => `<b>${esc(r.no)}</b><br><span class="muted">${fmtDT(r.created_at)}</span>`], ['ลูกค้า', (r) => esc(r.customer_name)], ['สินค้า / Lot', (r) => `${esc(r.sku_code)} ${esc(r.sku_name)}<br>Lot ${esc(r.lot_no)}`],
      ['ประเภท', (r) => `${badge(r.category)}<br>${esc(r.complaint_type || '')}`], ['รายละเอียด', (r) => esc(r.description)],
      ['กำหนด', (r) => `ตอบรับ ${fmtDate(r.ack_due)} ${r.acked_at ? '✔' : ''}<br><span class="${!r.reported_at && r.report_due < today ? 'badge b-red' : ''}">รายงาน ${fmtDate(r.report_due)}</span> ${r.reported_at ? '✔' : ''}`],
      ['สถานะ', (r) => `${badge(r.status)} ${r.capa_no ? `<br>${esc(r.capa_no)}` : ''}`], ['', (r) => (can('complaint') && r.status !== 'CLOSED' ? `<button class="sm" data-cmp="${r.id}">ดำเนินการ</button> ` : '') + ph('complaint', r.id)]], rows)}`;
};
PAGES['#/complaints'].bind = (root) => {
  const f = $('#cmf', root); if (f) f.onsubmit = async (e) => { e.preventDefault(); const r = await act(() => api('/complaints', { body: formData(f) }), 'ลงทะเบียนแล้ว'); if (r?.category === 'SAFETY') toast(`${r.no} ด้านความปลอดภัย: แจ้ง Head of Technical ทันที และประเมิน Hold/เรียกคืนภายใน 24 ชม.`, true); };
  $$('[data-cmp]', root).forEach((b) => (b.onclick = () => {
    const r = PAGES['#/complaints'].rows.find((x) => String(x.id) === b.dataset.cmp);
    const box = modal(`<h2>${esc(r.no)} · ${esc(r.sku_code)} Lot ${esc(r.lot_no)}</h2><p>${esc(r.description)}</p>
      <p><a href="#/trace" id="gotrace">ดูการสอบกลับของ Lot นี้ (บันทึกตรวจรับ/คัด/การจ่าย)</a></p>
      <form class="f" id="cf2"><label class="wide">การสอบสวน (ตัวอย่างคืน ตัวอย่างอ้างอิง บันทึกตรวจรับ/คัด การจัดเก็บ)<textarea name="investigation">${esc(r.investigation || '')}</textarea></label>
      <label class="wide">สาเหตุ<textarea name="root_cause">${esc(r.root_cause || '')}</textarea></label><label class="wide">คำตอบลูกค้า<textarea name="response">${esc(r.response || '')}</textarea></label>
      <label>สถานะ<select name="status">${['OPEN', 'INVESTIGATING', 'RESPONDED', 'CLOSED'].map((s) => `<option ${r.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
      <label><input type="checkbox" name="ack" value="1" style="width:auto" ${r.acked_at ? 'disabled' : ''}> ตอบรับเรื่องลูกค้าแล้ว</label>
      <div class="row wide"><button>บันทึก</button>${r.capa_id ? '' : '<button type="button" class="sec" id="mkcapa">เปิด CAR</button>'}<button type="button" class="sec" id="cx">ปิด</button></div></form>`);
    $('#cx', box).onclick = closeModal;
    $('#gotrace', box).onclick = () => { sessionStorage.traceLot = r.lot_id; sessionStorage.traceStart = new Date().toISOString(); closeModal(); };
    const mk = $('#mkcapa', box); if (mk) mk.onclick = () => { closeModal(); capaModal({ source: 'COMPLAINT', source_ref: r.no, description: r.description, complaint_id: r.id, severity: r.category === 'SAFETY' ? 'MAJOR' : 'MINOR' }); };
    $('#cf2', box).onsubmit = async (e) => { e.preventDefault(); const d = formData(e.target); d.ack = !!d.ack; try { await api(`/complaints/${r.id}`, { method: 'PUT', body: d }); closeModal(); toast('บันทึกแล้ว'); route(); } catch (err) { toast(err.message, true); } };
  }));
};

// ----- CAPA -----
function capaModal(pre = {}) {
  const box = modal(`<h2>เปิดใบขอให้แก้ไขและป้องกัน (CAR) · FO-VPR-QA-55</h2><form class="f" id="capf">
    <label>แหล่งที่มา<select name="source">${['INTERNAL_AUDIT', 'EXTERNAL_AUDIT', 'COMPLAINT', 'OPRP', 'NCR', 'VERIFICATION', 'RECALL', 'SCAR', 'OTHER'].map((s) => `<option ${pre.source === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
    <label>อ้างอิง<input name="source_ref" value="${esc(pre.source_ref || '')}"></label>
    <label>ระดับ<select name="severity"><option value="MAJOR" ${pre.severity === 'MAJOR' ? 'selected' : ''}>Major (30 วัน)</option><option value="MINOR" ${pre.severity === 'MINOR' ? 'selected' : ''}>Minor (60 วัน)</option></select></label>
    <label class="wide">ปัญหา / หลักฐาน<textarea name="description" required>${esc(pre.description || '')}</textarea></label>
    <label class="wide">ข้อกำหนดที่เกี่ยวข้อง<input name="requirement"></label><label class="wide">การแก้ไขเฉพาะหน้า (Correction)<textarea name="correction"></textarea></label>
    <div class="row wide"><button>เปิด CAR</button><button type="button" class="sec" id="cx">ยกเลิก</button></div></form>`);
  $('#cx', box).onclick = closeModal;
  $('#capf', box).onsubmit = async (e) => { e.preventDefault(); try { const r = await api('/capas', { body: { ...formData(e.target), complaint_id: pre.complaint_id, ncr_id: pre.ncr_id } }); closeModal(); toast(`เปิด ${r.no} แล้ว กำหนดเสร็จ ${fmtDate(r.due_date)}`); route(); } catch (err) { toast(err.message, true); } };
}
PAGES['#/capa'] = async () => {
  const rows = await api('/capas'); PAGES['#/capa'].rows = rows;
  const today = new Date().toISOString().slice(0, 10);
  return `<h1>CAPA</h1><div class="sub">SOP-VPR-QA-21 · ISO 22000 ข้อ 8.9.2–8.9.3, 10.1 · ลงทะเบียนภายใน 2 วัน · 5 Why / ก้างปลา (สาเหตุเชิงระบบ ไม่โทษบุคคล) · Major 30 วัน / Minor 60 วัน · ทวนสอบประสิทธิผล 1–3 เดือน</div>
    ${can('capa') ? '<div class="row noprint" style="margin-bottom:10px"><button id="newcapa">เปิด CAR</button></div>' : ''}
    ${tbl([['CAR', (r) => `<b>${esc(r.no)}</b><br><span class="muted">${esc(r.source)} ${esc(r.source_ref || '')}</span>`], ['ปัญหา', (r) => `${badge(r.severity)} ${esc(r.description)}`],
      ['สาเหตุราก / มาตรการ', (r) => `${esc(r.root_cause || '-')}<br><span class="muted">${esc(r.action_plan || '')}</span>`], ['ผู้รับผิดชอบ', (r) => esc(r.owner || '')],
      ['กำหนดเสร็จ', (r) => `<span class="${r.status !== 'CLOSED' && r.due_date < today ? 'badge b-red' : ''}">${fmtDate(r.due_date)}</span>`], ['สถานะ', (r) => badge(r.status)],
      ['', (r) => (r.status !== 'CLOSED' && can('capa') ? `<button class="sm" data-cap="${r.id}">แก้ไข</button>` : '') + (r.status === 'VERIFYING' && can('capa_close') ? ` <button class="sm" data-cclose="${r.id}">ปิด CAR</button>` : '') + ' ' + ph('capa', r.id)]], rows)}`;
};
PAGES['#/capa'].bind = (root) => {
  const n = $('#newcapa', root); if (n) n.onclick = () => capaModal();
  $$('[data-cap]', root).forEach((b) => (b.onclick = () => {
    const r = PAGES['#/capa'].rows.find((x) => String(x.id) === b.dataset.cap);
    const box = modal(`<h2>${esc(r.no)} · ${esc(r.severity)}</h2><p>${esc(r.description)}</p><form class="f" id="cf">
      <label class="wide">การแก้ไขเฉพาะหน้า<textarea name="correction">${esc(r.correction || '')}</textarea></label>
      ${[1, 2, 3, 4, 5].map((i) => `<label class="wide">Why ${i}<input name="why${i}" value="${esc(r['why' + i] || '')}"></label>`).join('')}
      <label class="wide">สาเหตุราก (เชิงระบบ)<textarea name="root_cause">${esc(r.root_cause || '')}</textarea></label>
      <label class="wide">มาตรการแก้ไขและป้องกัน (รวมปรับเอกสาร/อบรม)<textarea name="action_plan">${esc(r.action_plan || '')}</textarea></label>
      <label>ผู้รับผิดชอบ<input name="owner" value="${esc(r.owner || '')}"></label>
      <label>สถานะ<select name="status">${['OPEN', 'IN_PROGRESS', 'VERIFYING'].map((s) => `<option ${r.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
      <div class="row wide"><button>บันทึก</button><button type="button" class="sec" id="cx">ยกเลิก</button></div></form>`);
    $('#cx', box).onclick = closeModal;
    $('#cf', box).onsubmit = async (e) => { e.preventDefault(); try { await api(`/capas/${r.id}`, { method: 'PUT', body: formData(e.target) }); closeModal(); toast('บันทึกแล้ว'); route(); } catch (err) { toast(err.message, true); } };
  }));
  $$('[data-cclose]', root).forEach((b) => (b.onclick = async () => {
    const s = await sign('ปิด CAR หลังทวนสอบประสิทธิผล', '<label class="wide">ผลทวนสอบประสิทธิผล (ไม่เกิดซ้ำในช่วง 1–3 เดือน หลักฐาน)<textarea name="effectiveness" required></textarea></label>');
    if (s) act(() => api(`/capas/${b.dataset.cclose}/close`, { body: { ...s, effective: 1 } }), 'ปิด CAR แล้ว');
  }));
};

// ----- internal audit / gap -----
PAGES['#/audit'] = async () => {
  const id = sessionStorage.auditId;
  if (id) {
    const d = await api(`/audits/${id}`); PAGES['#/audit'].d = d;
    const s = d.score; const open = d.audit.status === 'OPEN' && can('audit');
    const groups = Object.entries(d.byStandard).map(([k, v]) => `<div class="kpi na"><div class="l">${esc(k)}</div><div class="n">${v.pct ?? '–'}<small>%</small></div><div class="score-bar"><div style="width:${v.pct || 0}%"></div></div><div class="t">C ${v.C} · P ${v.P} · N ${v.N} · NA ${v.NA}</div></div>`).join('');
    return `<div class="row space"><h1>${esc(d.audit.no)} ${esc(d.audit.title)}</h1><div class="row noprint"><button class="sec" id="prta">พิมพ์ FO-VPR-QA-58</button><button class="sec" id="back">กลับ</button></div></div>
      <div class="sub">ผู้ตรวจ ${esc(d.audit.auditor)} · ผู้รับการตรวจ ${esc(d.audit.auditee || '-')} · ${fmtDate(d.audit.audit_date)} · ${badge(d.audit.status)} · คะแนน = (C + 0.5 × P) ÷ จำนวนข้อที่ประเมิน × 100</div>
      <div class="grid"><div class="kpi ${s.pct >= 80 ? 'ok' : s.pct == null ? 'na' : 'bad'}"><div class="l">ระดับความสอดคล้องรวม</div><div class="n">${s.pct ?? '–'}<small>%</small></div><div class="t">C ${s.C} · P ${s.P} · N ${s.N} · NA ${s.NA} · ยังไม่ประเมิน ${s.blank || 0}</div></div>${groups}</div>
      ${d.audit.summary ? `<div class="alert green" style="white-space:pre-line">${esc(d.audit.summary)}</div>` : ''}
      ${tbl([['ข้อ', (r) => r.item_no], ['มาตรฐาน / ข้อ', (r) => `${esc(r.standard)}<br><span class="muted">${esc(r.clause)}</span>`], ['ข้อกำหนด', (r) => esc(r.requirement)], ['เอกสาร/หลักฐาน', (r) => esc(r.evidence_ref)],
        ['ผล', (r) => (open ? `<div class="sc row">${['C', 'P', 'N', 'NA'].map((x) => `<button class="${r.score === x ? 'on-' + x : ''}" data-sc="${r.id}" data-v="${x}">${x === 'C' ? 'Comply' : x === 'P' ? 'Partial' : x === 'N' ? 'Not Comply' : 'N/A'}</button>`).join('')}</div>` : badge(r.score || '-'))],
        ['สิ่งที่พบ / หลักฐาน', (r) => (open ? `<textarea data-fd="${r.id}" rows="2">${esc(r.finding || '')}</textarea>` : `${esc(r.finding || '')} ${r.capa_no ? `<br><span class="badge b-amber">${esc(r.capa_no)}</span>` : ''}`)]], d.items)}
      ${open ? '<div class="row" style="margin-top:12px"><button id="report">ออกรายงาน + เปิด CAR ทุกข้อ Partial / Not Comply</button></div>' : ''}`;
  }
  const rows = await api('/audits');
  return `<h1>Internal Audit / Gap Assessment</h1><div class="sub">SOP-VPR-QA-22 · ISO 22000 ข้อ 9.2 · Checklist 51 ข้อ (ISO 22000 · GHPs · HACCP · กฎหมาย · ลูกค้า · Food Defense/Fraud) · รายงานภายใน 5 วันทำการ · ทุก NC เปิด CAR อัตโนมัติ</div>
    ${can('audit') ? `<div class="card"><form class="f" id="auf"><label>หัวข้อ<input name="title" value="Gap Assessment ทั้งระบบ" required></label>
      <label>ประเภท<select name="audit_type"><option value="GAP">Gap assessment</option><option value="INTERNAL">Internal audit</option><option value="EXTERNAL">External audit</option></select></label>
      <label>ขอบเขตมาตรฐาน<select name="standard_filter"><option value="">ทั้ง 51 ข้อ</option><option value="ISO 22000">ISO 22000</option><option value="GHPs">GHPs</option><option value="HACCP">HACCP</option><option value="กฎหมาย">กฎหมาย</option><option value="ลูกค้า">ลูกค้า</option></select></label>
      <label>ผู้ตรวจ (ต้องไม่ตรวจงานตนเอง)<input name="auditor" value="${esc(ME.name)}" required></label><label>ผู้รับการตรวจ / หน่วยงาน<input name="auditee"></label>
      <label>วันที่ตรวจ<input type="date" name="audit_date" value="${new Date().toISOString().slice(0, 10)}"></label><div><button>สร้าง Checklist</button></div></form></div>` : ''}
    ${tbl([['เลขที่', (r) => `<a href="#" data-au="${r.id}">${esc(r.no)}</a>`], ['หัวข้อ', (r) => esc(r.title)], ['ประเภท', (r) => esc(r.audit_type)], ['ผู้ตรวจ', (r) => esc(r.auditor)], ['วันที่', (r) => fmtDate(r.audit_date)],
      ['คะแนน', (r) => (r.score.pct == null ? '–' : `${r.score.pct}%`)], ['สถานะ', (r) => badge(r.status)]], rows)}`;
};
PAGES['#/audit'].bind = (root) => {
  const f = $('#auf', root); if (f) f.onsubmit = async (e) => { e.preventDefault(); const r = await act(() => api('/audits', { body: formData(f) }), 'สร้าง Checklist แล้ว'); if (r) { sessionStorage.auditId = r.id; route(); } };
  $$('[data-au]', root).forEach((a) => (a.onclick = (e) => { e.preventDefault(); sessionStorage.auditId = a.dataset.au; route(); }));
  const bk = $('#back', root); if (bk) bk.onclick = () => { delete sessionStorage.auditId; route(); };
  $$('[data-sc]', root).forEach((b) => (b.onclick = async () => { try { await api(`/audit-items/${b.dataset.sc}`, { method: 'PUT', body: { score: b.dataset.v } }); route(); } catch (err) { toast(err.message, true); } }));
  $$('[data-fd]', root).forEach((t) => (t.onchange = async () => { try { await api(`/audit-items/${t.dataset.fd}`, { method: 'PUT', body: { finding: t.value } }); toast('บันทึกสิ่งที่พบแล้ว'); } catch (err) { toast(err.message, true); } }));
  const rp = $('#report', root); if (rp) rp.onclick = async () => {
    const s = await sign('ออกรายงานผลการตรวจ (FO-VPR-QA-59) และเปิด CAR', '<label class="wide">สรุปผลการตรวจ<textarea name="summary"></textarea></label>');
    if (s) act(async () => { const r = await api(`/audits/${sessionStorage.auditId}/report`, { body: s }); toast(`ออกรายงานแล้ว คะแนน ${r.score.pct}% เปิด CAR ${r.cars} ใบ`); }, null);
  };
  const pa = $('#prta', root); if (pa) pa.onclick = () => { const d = PAGES['#/audit'].d; const s = d.score;
    printDoc({ formCode: 'FO-VPR-QA-58', formName: `Audit Checklist — ${d.audit.title}`, header: { 'เลขที่': d.audit.no, 'ผู้ตรวจ': d.audit.auditor, 'ผู้รับการตรวจ': d.audit.auditee || '-', 'วันที่': fmtDate(d.audit.audit_date) },
      html: tableHtml([['ข้อ', (r) => r.item_no], ['มาตรฐาน', (r) => esc(r.standard)], ['ข้อ', (r) => esc(r.clause)], ['ข้อกำหนด', (r) => esc(r.requirement)], ['เอกสาร/หลักฐาน', (r) => esc(r.evidence_ref)], ['C', (r) => (r.score === 'C' ? '☒' : '☐')], ['P', (r) => (r.score === 'P' ? '☒' : '☐')], ['N', (r) => (r.score === 'N' ? '☒' : '☐')], ['หมายเหตุ', (r) => esc(r.finding || '')]], d.items)
        + `<p><b>สรุป:</b> C ${s.C} · P ${s.P} · N ${s.N} · NA ${s.NA} · ระดับความสอดคล้อง = (C + 0.5P) ÷ ${s.C + s.P + s.N} × 100 = <b>${s.pct ?? '–'}%</b></p>` }); };
};

// ----- master data -----
PAGES['#/master'] = async () => {
  await loadMaster(true);
  const tab = sessionStorage.mTab || 'skus';
  const defs = {
    skus: [['code', 'รหัส'], ['name', 'ชื่อสินค้า (ไทย)'], ['name_en', 'ชื่อสินค้า (อังกฤษ)'], ['supplier_id', 'ผู้ผลิต', 'sup'], ['fda_no', 'เลขทะเบียน อย.'], ['shelf_life_days', 'อายุสินค้า (วัน)', 'number'], ['allergens', 'สารก่อภูมิแพ้ (มีในสูตร)'], ['may_contain', 'อาจปนเปื้อน'], ['label_ref', 'ฉลากไทยที่อนุมัติ (Ref/Rev)'], ['max_temp', 'อุณหภูมิสูงสุด °C', 'number'], ['max_rh', 'RH สูงสุด %', 'number']],
    suppliers: [['code', 'รหัส'], ['name', 'ชื่อผู้ผลิต'], ['country', 'ประเทศ'], ['certificate', 'ใบรับรอง'], ['cert_expiry', 'วันหมดอายุใบรับรอง', 'date'], ['asl_status', 'สถานะ ASL', 'asl'], ['risk_level', 'ระดับความเสี่ยง']],
    customers: [['code', 'รหัส'], ['name', 'ชื่อลูกค้า'], ['min_remaining_pct', 'อายุคงเหลือขั้นต่ำตอนจ่าย (%)', 'number'], ['complaint_ack_days', 'ตอบรับข้อร้องเรียน (วัน)', 'number'], ['complaint_report_days', 'รายงานผล (วัน)', 'number']],
  };
  PAGES['#/master'].defs = defs;
  const field = ([k, l, t], v = '') => t === 'sup' ? `<label>${l}<select name="${k}">${opt(MASTER.suppliers, 'id', (s) => `${s.code} ${s.name}`, v)}</select></label>`
    : t === 'asl' ? `<label>${l}<select name="${k}">${['APPROVED', 'CONDITIONAL', 'SUSPENDED'].map((x) => `<option ${v === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>`
    : `<label>${l}<input name="${k}" type="${t || 'text'}" ${t === 'number' ? 'step="any"' : ''} value="${esc(v ?? '')}"></label>`;
  PAGES['#/master'].field = field;
  const cols = defs[tab].map(([k, l]) => [l, (r) => esc(k === 'supplier_id' ? r.supplier_name : k.endsWith('expiry') ? fmtDate(r[k]) : r[k])]);
  if (can('master')) cols.push(['', (r) => `<button class="sm sec" data-ed="${r.id}">แก้ไข</button>`]);
  return `<h1>ข้อมูลหลัก</h1><div class="sub">สินค้า · ผู้ผลิต (ASL — SOP-VPR-QA-05) · ลูกค้า · การแก้ไขต้องระบุเหตุผลและถูกบันทึกใน Audit trail · รายการที่ขึ้นต้น DEMO เป็นข้อมูลตัวอย่าง</div>
    <div class="tabs">${[['skus', 'สินค้า / Allergen Matrix'], ['suppliers', 'ผู้ผลิต (ASL)'], ['customers', 'ลูกค้า']].map(([k, t]) => `<button class="${tab === k ? 'on' : ''}" data-mt="${k}">${t}</button>`).join('')}</div>
    ${can('master') && tab === 'skus' ? `<details class="card"><summary><b>นำเข้าทะเบียนสินค้าจาก Excel / CSV</b> (Item code · ชื่อไทย · ชื่ออังกฤษ)</summary>
      <p class="muted">คัดลอกคอลัมน์จาก Excel แล้ววางในช่องนี้ (มีแถวหัวตารางหรือไม่ก็ได้) หรือเลือกไฟล์ .csv · ลำดับคอลัมน์: <b>รหัส · ชื่อไทย · ชื่ออังกฤษ</b> · ถ้ามีหัวตาราง ระบบอ่านคอลัมน์ "อายุสินค้า (วัน)", "อย.", "สารก่อภูมิแพ้" ให้ด้วย · รหัสที่มีอยู่แล้วจะอัปเดตชื่อ ไม่สร้างซ้ำ</p>
      <textarea id="skuPaste" rows="6" style="width:100%;font-family:monospace" placeholder="1IUMB06001	ยูมิยูมิ มินิครีมเค้ก 40 กรัม	UmiUmi Mini Cream Cake 40g."></textarea>
      <div class="row"><input type="file" id="skuFile" accept=".csv,.tsv,.txt"><button type="button" id="skuPrev">ตรวจรายการ</button></div><div id="skuOut"></div></details>` : ''}
    ${tab === 'skus' ? `<details class="card" id="slBox"><summary><b>อายุสินค้าจากข้อมูลจริง (BBD − MFD)</b> คำนวณจาก MFD/BBD ที่กรอกในงานคัดและตรวจรับตู้ · QA ตรวจแล้วกดยืนยันลงทะเบียน</summary><div id="slOut" class="muted">กำลังโหลด…</div></details>` : ''}
    ${can('master') && tab === 'customers' ? `<details class="card"><summary><b>นำเข้าทะเบียนลูกค้าจาก Excel / CSV</b> (Customer code · ชื่อลูกค้า)</summary>
      <p class="muted">คัดลอก 2 คอลัมน์ <b>Code · New Name</b> จากไฟล์ VPR Customer-Code แล้ววางในช่องนี้ (มีแถวหัวตารางหรือไม่ก็ได้) หรือเลือกไฟล์ .csv · รหัสที่มีอยู่แล้วจะอัปเดตชื่อ ไม่สร้างซ้ำ · ลูกค้าใหม่ใช้เกณฑ์อายุคงเหลือ 50% ตั้งต้น แก้รายลูกค้าได้ภายหลัง</p>
      <textarea id="skuPaste" rows="6" style="width:100%;font-family:monospace" placeholder="CTTRHR-001	บริษัท เรืองหิรัญการบัญชีและกฎหมาย จำกัด"></textarea>
      <div class="row"><input type="file" id="skuFile" accept=".csv,.tsv,.txt"><button type="button" id="skuPrev">ตรวจรายการ</button></div><div id="skuOut"></div></details>` : ''}
    ${can('master') ? `<div class="card"><h2 style="margin-top:0">เพิ่มใหม่</h2><form class="f" id="mf">${defs[tab].map((d) => field(d)).join('')}<div><button>เพิ่ม</button></div></form></div>` : ''}
    ${tbl(cols, MASTER[tab])}`;
};
PAGES['#/master'].bind = (root) => {
  const tab = sessionStorage.mTab || 'skus';
  $$('[data-mt]', root).forEach((b) => (b.onclick = () => { sessionStorage.mTab = b.dataset.mt; route(); }));
  const f = $('#mf', root); if (f) f.onsubmit = (e) => { e.preventDefault(); act(() => api(`/master/${tab}`, { body: formData(f) }), 'เพิ่มแล้ว'); };
  const slb = $('#slBox', root);
  if (slb) slb.addEventListener('toggle', async () => {
    if (!slb.open || slb.dataset.done) return; slb.dataset.done = 1;
    const out = $('#slOut', root);
    try {
      const r = await api('/master/shelf-life');
      const mo = (d) => `${d} วัน (~${(d / 30.44).toFixed(1)} เดือน)`;
      out.className = '';
      out.innerHTML = (r.items.length ? `<p class="muted">ค่าที่เสนอ = ค่าที่พบบ่อยที่สุด · ต่างกัน 1–3 วันเป็นปกติ (เดือนมี 28–31 วัน) · ถ้าต่างกันมาก ให้ตรวจฉลาก/COA ก่อนยืนยัน${r.uncoded ? ` · มี ${r.uncoded} Lot ที่ไม่มีรหัสสินค้า จึงไม่นับ` : ''}</p>`
        + tbl([['รหัส', (x) => `<span class="mono">${esc(x.code)}</span>`], ['ชื่อสินค้า', (x) => `${esc(x.name)}${x.in_master ? '' : ' <span class="badge">ไม่อยู่ในทะเบียน</span>'}`],
          ['Lot', (x) => x.n], ['ค่าที่พบบ่อย', (x) => mo(x.mode)], ['ต่ำสุด–สูงสุด', (x) => `${x.min}–${x.max}${x.max - x.min > 7 ? ' <span class="badge">ต่างกันมาก</span>' : ''}`],
          ['Lot ที่ใช้คำนวณ', (x) => `<small>${x.lots.map((l) => `${esc(l.lot_no)}: ${fmtDate(l.mfd)}→${fmtDate(l.bbd)} = ${l.days}`).join('<br>')}</small>`],
          ['ในทะเบียนตอนนี้', (x) => (x.in_master ? `${x.shelf_life_days} วัน${x.shelf_life_days === x.mode ? ' ✓' : ''}` : '—')],
          ['', (x) => (can('master') && x.in_master ? `<span class="row"><input type="number" min="1" max="3650" value="${x.mode}" style="width:90px" data-sld="${esc(x.code)}"><button type="button" class="sm" data-slc="${esc(x.code)}">ยืนยัน</button></span>` : '')]], r.items)
        : '<p class="muted">ยังไม่มี Lot ที่กรอกทั้ง MFD และ BBD</p>');
      $$('[data-slc]', out).forEach((b) => (b.onclick = () => {
        const days = +$(`[data-sld="${CSS.escape(b.dataset.slc)}"]`, out).value;
        act(() => api('/master/shelf-life/confirm', { body: { code: b.dataset.slc, days } }), `บันทึกอายุสินค้า ${b.dataset.slc} = ${days} วันแล้ว`);
      }));
    } catch (e) { out.textContent = e.message; }
  });
  const sp = $('#skuPrev', root);
  if (sp) {
    $('#skuFile', root).onchange = async (e) => { const file = e.target.files[0]; if (file) $('#skuPaste', root).value = await file.text(); };
    sp.onclick = () => {
      const sku = tab === 'skus';
      const rows = parseSkuTable($('#skuPaste', root).value).map((r) => (sku ? r : { code: r.code, name: r.name }));
      if (!rows.length) return toast('ไม่พบรายการ (ต้องมีอย่างน้อย รหัส และชื่อ)', true);
      const have = new Set(MASTER[tab].map((s) => s.code.toUpperCase()));
      const out = $('#skuOut', root);
      out.innerHTML = `<p>พบ <b>${rows.length}</b> รายการ · ใหม่ ${rows.filter((r) => !have.has(r.code.toUpperCase())).length} · มีอยู่แล้ว (อัปเดต) ${rows.filter((r) => have.has(r.code.toUpperCase())).length}</p>
        ${tbl(sku ? [['รหัส', (r) => `<span class="mono">${esc(r.code)}</span>`], ['ชื่อไทย', (r) => esc(r.name)], ['ชื่ออังกฤษ', (r) => esc(r.name_en || '')], ['อายุ (วัน)', (r) => esc(r.shelf_life_days ?? '')]]
          : [['รหัสลูกค้า', (r) => `<span class="mono">${esc(r.code)}</span>`], ['ชื่อลูกค้า', (r) => esc(r.name)]], rows.slice(0, 15))}
        ${rows.length > 15 ? `<p class="muted">… และอีก ${rows.length - 15} รายการ</p>` : ''}<button type="button" id="skuGo">นำเข้า ${rows.length} รายการ</button>`;
      $('#skuGo', out).onclick = () => act(() => api(`/master/${tab}/import`, { body: { rows } }).then((r) => { toast(`นำเข้าแล้ว: ใหม่ ${r.added} · อัปเดต ${r.updated} · ไม่เปลี่ยน ${r.same}`); return r; }), null);
    };
  }
  $$('[data-ed]', root).forEach((b) => (b.onclick = () => {
    const r = MASTER[tab].find((x) => String(x.id) === b.dataset.ed);
    const box = modal(`<h2>แก้ไข ${esc(r.code)}</h2><form class="f" id="ef">${PAGES['#/master'].defs[tab].map((d) => PAGES['#/master'].field(d, r[d[0]])).join('')}
      <label class="wide">เหตุผลการแก้ไข<input name="reason" required></label><div class="row wide"><button>บันทึก</button><button type="button" class="sec" id="cx">ยกเลิก</button></div></form>`);
    $('#cx', box).onclick = closeModal;
    $('#ef', box).onsubmit = async (e) => { e.preventDefault(); try { await api(`/master/${tab}/${r.id}`, { method: 'PUT', body: formData(e.target) }); closeModal(); toast('บันทึกแล้ว'); route(); } catch (err) { toast(err.message, true); } };
  }));
};
// <select data-q>: adds a search box above that filters by name or code and picks the first match
function searchSelects(root) {
  $$('select[data-q]', root).forEach((sel) => {
    if (sel.dataset.qDone) return; sel.dataset.qDone = 1;
    const q = document.createElement('input'); q.type = 'search'; q.className = 'qsel'; q.placeholder = 'ค้นหาชื่อ หรือรหัส';
    sel.insertAdjacentElement('beforebegin', q);
    const norm = (x) => String(x || '').toLowerCase().replace(/\s+/g, '');
    q.addEventListener('input', () => {
      const t = norm(q.value); let first = null;
      [...sel.options].forEach((o) => { const hit = !t || (o.value && norm(o.text).includes(t)); o.hidden = !hit; if (hit && o.value && !first) first = o; });
      if (first) sel.value = first.value; else if (t) sel.value = '';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
  });
}
// Excel paste (tab separated) or CSV → [{ code, name, name_en, shelf_life_days, fda_no, allergens }]
function parseSkuTable(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n').filter((l) => l.trim());
  if (!lines.length) return [];
  const sep = lines[0].includes('\t') ? '\t' : ',';
  const split = (l) => { if (sep === '\t') return l.split('\t').map((x) => x.trim());
    const out = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur.trim()); cur = ''; } else cur += ch; } out.push(cur.trim()); return out; };
  let cols = { code: 0, name: 1, name_en: 2 }; let start = 0;
  const head = split(lines[0]).map((h) => h.toLowerCase());
  if (head.some((h) => /code|รหัส|name|ชื่อ/.test(h))) {
    start = 1; cols = {};
    head.forEach((h, i) => {
      if (/code|รหัส/.test(h) && cols.code === undefined) cols.code = i;
      else if (/(eng|อังกฤษ)/.test(h)) cols.name_en = i;
      else if (/(thai|ไทย|name|ชื่อ)/.test(h) && cols.name === undefined) cols.name = i;
      else if (/shelf|อายุ/.test(h)) cols.shelf_life_days = i;
      else if (/fda|อย/.test(h)) cols.fda_no = i;
      else if (/allergen|ภูมิแพ้/.test(h)) cols.allergens = i;
    });
    if (cols.code === undefined) cols.code = 0; if (cols.name === undefined) cols.name = 1;
  }
  return lines.slice(start).map(split).map((c) => Object.fromEntries(Object.entries(cols).map(([k, i]) => [k, c[i] ?? '']).filter(([, v]) => v !== '')))
    .filter((r) => r.code && r.name);
}
async function loadMaster(force) {
  if (!force && MASTER.skus.length) return;
  const [skus, suppliers, customers] = await Promise.all([api('/master/skus'), api('/master/suppliers'), api('/master/customers')]);
  MASTER = { skus, suppliers, customers };
}

// ----- audit trail -----
PAGES['#/log'] = async () => {
  const rows = await api('/audit-log');
  return `<h1>Audit trail</h1><div class="sub">บันทึกทุกการสร้าง แก้ไข ลงนาม และเข้าสู่ระบบ (ค่าเดิม → ค่าใหม่ พร้อมเหตุผล) · ระบบไม่มีการลบบันทึก · แสดง 300 รายการล่าสุด</div>
    ${tbl([['เวลา (UTC)', (r) => esc(r.ts)], ['ผู้ใช้', (r) => esc(r.user_name)], ['การกระทำ', (r) => badge(r.action)], ['ข้อมูล', (r) => `${esc(r.entity)} #${esc(r.entity_id)}`],
      ['ค่าเดิม', (r) => `<code style="font-size:12px">${esc(r.old_json || '')}</code>`], ['ค่าใหม่', (r) => `<code style="font-size:12px">${esc((r.new_json || '').slice(0, 400))}</code>`], ['เหตุผล', (r) => esc(r.reason || '')]], rows)}`;
};

// ----- users & settings -----
PAGES['#/users'] = async () => {
  const [users, settings] = await Promise.all([api('/users'), api('/settings')]);
  return `<h1>ผู้ใช้และค่าตั้ง</h1><div class="sub">สิทธิ์ตามตำแหน่ง (RBAC) ตามโครงสร้างองค์กรใน QM-VPR-QA-01 ข้อ 6</div>
    <div class="card"><h2 style="margin-top:0">เปลี่ยนรหัสผ่านของฉัน</h2><form class="f" id="pwf"><label>รหัสผ่านใหม่ (≥ 8 ตัว)<input type="password" name="new_password" required minlength="8"></label><div><button>เปลี่ยน</button></div></form></div>
    ${can('admin') ? `<div class="card"><h2 style="margin-top:0">เพิ่มผู้ใช้</h2><form class="f" id="uf"><label>ชื่อผู้ใช้<input name="username" required></label><label>ชื่อ-สกุล<input name="name" required></label>
      <label>แผนก<select name="dept" required><option value="">เลือกแผนก</option>${Object.entries(ME.depts).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
      <label>ตำแหน่ง (กำหนดสิทธิ์การใช้งาน)<select name="role">${Object.entries(ME.roles).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
      <label>รหัสผ่านเริ่มต้น (≥ 8 ตัว)<input name="password" type="password" required minlength="8"></label><div><button>เพิ่ม</button></div></form></div>` : ''}
    ${tbl([['ชื่อผู้ใช้', (r) => esc(r.username)], ['ชื่อ', (r) => esc(r.name)], ['แผนก', (r) => esc(ME.depts[r.dept] || '-')], ['ตำแหน่ง', (r) => esc(ME.roles[r.role])], ['สถานะ', (r) => (r.active ? '<span class="badge b-green">ใช้งาน</span>' : '<span class="badge b-red">ระงับ</span>')],
      ['', (r) => (can('admin') && r.id !== ME.id ? `<button class="sm sec" data-ue="${r.id}">แผนก/ตำแหน่ง</button> ${r.id === users[0]?.id ? '<span class="muted">เจ้าของระบบ</span>' : `<button class="sm sec" data-ua="${r.id}" data-on="${r.active}">${r.active ? 'ระงับ' : 'เปิดใช้'}</button>`} <button class="sm sec" data-ur="${r.id}">รีเซ็ตรหัส</button>` : (r.id === ME.id ? '<span class="muted">ลดสิทธิ์/ระงับตัวเองไม่ได้</span>' : ''))]], users)}
    ${(users[0]?.id === ME.id || ['TOP', 'HOT'].includes(ME.role)) && can('admin') ? `<details class="card" id="rstBox" style="border-color:#b42b32"><summary><b style="color:#b42b32">ล้างข้อมูลทดสอบ</b> (ช่วงทดลองใช้แอป · ลบแล้วกู้คืนไม่ได้)</summary><div id="rstOut" class="muted">กำลังโหลด…</div></details>` : ''}
    <h2>ค่าตั้งเกณฑ์</h2>${tbl([['ค่า', (r) => `<b>${esc(r.key)}</b><br><span class="muted">${esc(r.note || '')}</span>`], ['ค่าปัจจุบัน', (r) => esc(r.value)], ['', (r) => (can('admin') ? `<button class="sm sec" data-set="${esc(r.key)}">แก้ไข</button>` : '')]], settings)}`;
};
PAGES['#/users'].bind = (root) => {
  const rb = $('#rstBox', root);
  if (rb) rb.addEventListener('toggle', async () => {
    if (!rb.open || rb.dataset.done) return; rb.dataset.done = 1;
    const out = $('#rstOut', root); const num = (v) => Number(v || 0).toLocaleString('en-US');
    try {
      const r = await api('/admin/test-data'); const total = Object.values(r.counts).reduce((a, n) => a + (n || 0), 0);
      const nz = Object.entries(r.counts).filter(([, n]) => n);
      out.className = '';
      out.innerHTML = `<p>ลบบันทึกทั้งหมดที่เกิดจากการทดสอบ: ตรวจรับ/คัด FG ทั้งหมด, ห้องคัด (รอบ งานคัด), Hold/NCR, ข้อร้องเรียน, CAPA, Internal audit, สอบกลับ, อุณหภูมิ/ความชื้น, Checklist, ประวัติอบรม/ตรวจสุขภาพ, ประเมินผู้ขาย/SCAR, DAR, รูปถ่าย และเลขรันเอกสาร (เริ่ม 0001 ใหม่)</p>
        <p><b>คงไว้:</b> ผู้ใช้และรหัสผ่าน, ค่าตั้งเกณฑ์, ทะเบียนเอกสาร (Master List), แผน HACCP/ภัยคุกคาม, แบบฟอร์ม Checklist, หลักสูตรอบรม, Gap checklist, ห้องคัด V1–V8, ทะเบียนสินค้า/ลูกค้า/ผู้ผลิต</p>
        <p class="muted">จะลบ ${num(total)} รายการ: ${nz.map(([t, n]) => `${esc(t)} ${n}`).join(' · ') || 'ไม่มีข้อมูล'}</p>
        <form class="f" id="rstf">
          <label class="wide" style="display:flex;flex-direction:row;gap:8px;align-items:center"><input type="checkbox" name="demo_master" checked style="width:auto"><span> ลบข้อมูลหลักตัวอย่างที่รหัสขึ้นต้น DEMO ด้วย (สินค้า ${r.demo.skus} · ลูกค้า ${r.demo.customers} · ผู้ผลิต ${r.demo.suppliers})</span></label>
          <label class="wide" style="display:flex;flex-direction:row;gap:8px;align-items:center"><input type="checkbox" name="audit_log" style="width:auto"><span> ล้าง Audit trail ด้วย (${num(r.demo.audit_log)} รายการ) · ถ้าไม่ติ๊ก ประวัติเดิมยังอยู่ และมีบันทึกว่ามีการล้างข้อมูล</span></label>
          <label>พิมพ์ "${esc(r.phrase)}" เพื่อยืนยัน<input name="confirm" required autocomplete="off"></label>
          <label>รหัสผ่านของคุณ<input name="password" type="password" required autocomplete="current-password"></label>
          <div><button style="background:#b42b32">ล้างข้อมูลทดสอบ</button></div></form>`;
      $('#rstf', out).onsubmit = async (e) => { e.preventDefault(); const f = e.target;
        const body = { confirm: f.confirm.value, password: f.password.value, demo_master: f.demo_master.checked, audit_log: f.audit_log.checked };
        try { const x = await api('/admin/reset-test-data', { body }); toast(`ล้างข้อมูลทดสอบแล้ว ${num(Object.values(x.deleted).reduce((a, n) => a + n, 0))} รายการ`); route(); }
        catch (err) { toast(err.message, true); } };
    } catch (e) { out.textContent = e.message; }
  });
  $('#pwf', root).onsubmit = (e) => { e.preventDefault(); act(() => api(`/users/${ME.id}`, { method: 'PUT', body: formData(e.target) }), 'เปลี่ยนรหัสผ่านแล้ว'); };
  const uf = $('#uf', root); if (uf) uf.onsubmit = (e) => { e.preventDefault(); act(() => api('/users', { body: formData(uf) }), 'เพิ่มผู้ใช้แล้ว'); };
  $$('[data-ua]', root).forEach((b) => (b.onclick = () => act(() => api(`/users/${b.dataset.ua}`, { method: 'PUT', body: { active: b.dataset.on === '1' ? 0 : 1 } }), 'บันทึกแล้ว')));
  $$('[data-ue]', root).forEach((b) => (b.onclick = async () => {
    const u = (await api('/users')).find((x) => String(x.id) === b.dataset.ue);
    const box = modal(`<h2>แผนกและตำแหน่ง: ${esc(u.name)}</h2><form class="f" id="ef">
      <label>แผนก<select name="dept" required>${Object.entries(ME.depts).map(([k, v]) => `<option value="${k}" ${u.dept === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <label>ตำแหน่ง (สิทธิ์)<select name="role">${Object.entries(ME.roles).map(([k, v]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <label class="wide">เหตุผล<input name="reason" required></label><div class="row wide"><button>บันทึก</button><button type="button" class="sec" id="cx">ยกเลิก</button></div></form>`);
    $('#cx', box).onclick = closeModal;
    $('#ef', box).onsubmit = async (e) => { e.preventDefault(); try { await api(`/users/${u.id}`, { method: 'PUT', body: formData(e.target) }); closeModal(); toast('บันทึกแล้ว'); route(); } catch (err) { toast(err.message, true); } };
  }));
  $$('[data-ur]', root).forEach((b) => (b.onclick = () => {
    const box = modal(`<h2>รีเซ็ตรหัสผ่าน</h2><form class="f" id="rf"><label>รหัสผ่านใหม่<input type="password" name="new_password" minlength="8" required></label><div class="row wide"><button>บันทึก</button><button type="button" class="sec" id="cx">ยกเลิก</button></div></form>`);
    $('#cx', box).onclick = closeModal;
    $('#rf', box).onsubmit = async (e) => { e.preventDefault(); try { await api(`/users/${b.dataset.ur}`, { method: 'PUT', body: formData(e.target) }); closeModal(); toast('รีเซ็ตแล้ว'); } catch (err) { toast(err.message, true); } };
  }));
  $$('[data-set]', root).forEach((b) => (b.onclick = () => {
    const box = modal(`<h2>แก้ไข ${esc(b.dataset.set)}</h2><form class="f" id="sf"><label>ค่าใหม่<input name="value" required></label><label class="wide">เหตุผล (อ้างอิง Change Request / DAR)<input name="reason" required></label>
      <div class="row wide"><button>บันทึก</button><button type="button" class="sec" id="cx">ยกเลิก</button></div></form>`);
    $('#cx', box).onclick = closeModal;
    $('#sf', box).onsubmit = async (e) => { e.preventDefault(); try { await api(`/settings/${encodeURIComponent(b.dataset.set)}`, { method: 'PUT', body: formData(e.target) }); closeModal(); toast('บันทึกแล้ว'); route(); } catch (err) { toast(err.message, true); } };
  }));
};

// ---------- auth screens & router ----------
async function loginScreen() {
  const st = await api('/setup-status');
  const app = $('#app');
  if (st.needsSetup) {
    app.innerHTML = `<div class="login card"><h1>ตั้งค่าระบบครั้งแรก</h1><p class="muted">สร้างบัญชีผู้ดูแลระบบคนแรก (ตำแหน่ง Head of Technical) จากนั้นเพิ่มผู้ใช้อื่นในเมนู "ผู้ใช้ & ค่าตั้ง"</p>
      <form class="f" id="stf" style="grid-template-columns:1fr"><label>ชื่อผู้ใช้<input name="username" required></label><label>ชื่อ-สกุล<input name="name" required></label>
      <label>รหัสผ่าน (≥ 8 ตัว)<input type="password" name="password" required minlength="8"></label><button>สร้างบัญชี</button></form>${modeLink(st.demo)}</div>`;
    bindModeLink();
    $('#stf').onsubmit = async (e) => { e.preventDefault(); const d = formData(e.target);
      try { await api('/setup', { body: d }); await api('/login', { body: d }); start(); } catch (err) { toast(err.message, true); } };
    return;
  }
  app.innerHTML = `<div class="login card"><h1>QMS-VPR</h1><p class="muted">ระบบการจัดการความปลอดภัยอาหารและคุณภาพ<br>บริษัท แวลู่พลัส รีเทล จำกัด</p>
    <form class="f" id="lf" style="grid-template-columns:1fr"><label>ชื่อผู้ใช้<input name="username" required autocomplete="username"></label>
    <label>รหัสผ่าน<input type="password" name="password" required autocomplete="current-password"></label><button>เข้าสู่ระบบ</button>
    <p class="muted" style="font-size:13px">ยังไม่มีบัญชีหรือลืมรหัสผ่าน: ติดต่อ Head of Technical เพื่อสร้างบัญชี กำหนดแผนก ตำแหน่ง หรือรีเซ็ตรหัสผ่าน</p></form>${modeLink(st.demo)}</div>`;
  bindModeLink();
  $('#lf').onsubmit = async (e) => { e.preventDefault(); try { await api('/login', { body: formData(e.target) }); start(); } catch (err) { toast(err.message, true); } };
}
async function route() {
  if (!ME) return loginScreen();
  const key = (location.hash || '#/').split('?')[0];
  const page = PAGES[key] || PAGES['#/'];
  try {
    const html = await page();
    $('#app').innerHTML = shell(html);
    $('#logout').onclick = async (e) => { e.preventDefault(); await api('/logout', { body: {} }); ME = null; render(); };
    $('#menu').onclick = () => $('#side').classList.toggle('open');
    if (page.bind) page.bind($('#page'));
    searchSelects($('#page'));
  } catch (e) { if (e.status !== 401) { $('#app').innerHTML = shell(`<div class="alert red">${esc(e.message)}</div>`); $('#logout').onclick = async () => { await api('/logout', { body: {} }); ME = null; render(); }; } }
}
const render = route;
async function start() { try { ME = await api('/me'); } catch { ME = null; } route(); }
window.addEventListener('hashchange', route);
// start() is called at the end of app2.js once Phase 2 pages are registered

// training mode (same Worker, database DB_TRAIN): a yellow strip on every page so nobody mistakes it for real records
fetch('/api/setup-status').then((r) => r.json()).then((j) => {
  if (!j.demo || document.getElementById('demoBar')) return;
  const bar = document.createElement('div'); bar.id = 'demoBar';
  bar.innerHTML = 'โหมดฝึก (DEMO) · ข้อมูลในนี้ไม่ใช่บันทึกจริง · <a href="#" id="demoExit" style="color:#3d2e00;text-decoration:underline">ออกจากโหมดฝึก</a>';
  bar.style.cssText = 'background:#ffd43b;color:#3d2e00;text-align:center;font-weight:700;padding:4px 8px;font-size:14px;position:relative;z-index:1000';
  document.body.prepend(bar); document.title = '[DEMO] ' + document.title;
  bar.querySelector('#demoExit').onclick = (e) => { e.preventDefault(); setMode(false); };
}).catch(() => {});
function modeLink(demo) {
  return demo ? '<p style="margin-top:10px;text-align:center"><a href="#" id="modeSw" data-train="0">← กลับไปใช้ระบบจริง</a></p>'
    : '<p style="margin-top:10px;text-align:center;font-size:14px"><a href="#" id="modeSw" data-train="1">เข้าโหมดฝึก (DEMO) · ข้อมูลแยกจากระบบจริง</a></p>';
}
function bindModeLink() { const a = document.getElementById('modeSw'); if (a) a.onclick = (e) => { e.preventDefault(); setMode(a.dataset.train === '1'); }; }
async function setMode(train) {
  const r = await fetch('/api/mode', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ train }) });
  const j = await r.json().catch(() => ({})); if (!r.ok) return toast(j.error || 'เปลี่ยนโหมดไม่สำเร็จ', true);
  location.href = location.pathname.startsWith('/fg') ? '/fg/' : '/';
}
