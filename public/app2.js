// QMS-VPR front-end, Phase 2: photos, PRP checklists, training, supplier, HACCP plan, TACCP/VACCP
'use strict';

NAV.splice(NAV.length - 1, 0,
  ['PRP & HACCP', [['#/prp', 'PRP ประจำวัน/สัปดาห์'], ['#/haccp', 'HACCP / OPRP Plan'], ['#/threats', 'TACCP / VACCP']]],
  ['บุคลากร & ผู้ผลิต', [['#/training', 'อบรม & สุขภาพ'], ['#/supplier', 'ผู้ผลิต / SCAR']]]);

const tabBar = (key, list, def) => {
  const cur = sessionStorage[key] || def;
  return { cur, html: `<div class="tabs noprint">${list.map(([k, t]) => `<button class="${cur === k ? 'on' : ''}" data-tabk="${key}" data-tabv="${k}">${esc(t)}</button>`).join('')}</div>` };
};
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-tabk]');
  if (t) { sessionStorage[t.dataset.tabk] = t.dataset.tabv; route(); }
});
const lvl = (l) => `<span class="badge b-${l === 'HIGH' ? 'red' : l === 'MEDIUM' ? 'amber' : 'green'}">${{ HIGH: 'สูง', MEDIUM: 'กลาง', LOW: 'ต่ำ' }[l] || esc(l)}</span>`;
const clsBadge = (c) => `<span class="badge b-${c === 'CCP' ? 'red' : c === 'OPRP' ? 'amber' : 'green'}">${esc(c)}</span>`;
const HT = { BIO: 'ชีวภาพ (B)', CHEM: 'เคมี (C)', PHYS: 'กายภาพ (P)', ALLERGEN: 'สารก่อภูมิแพ้ (A)' };
const nl = (s) => esc(s || '').replace(/\n/g, '<br>');
const askReason = (title, fields = '') => new Promise((resolve) => {
  const box = modal(`<h2>${esc(title)}</h2><form class="f" id="rsf">${fields}<label class="wide">เหตุผลการแก้ไข (บันทึกใน Audit trail)<input name="reason" required></label>
    <div class="row wide"><button>บันทึก</button><button type="button" class="sec" id="rsc">ยกเลิก</button></div></form>`);
  $('#rsc', box).onclick = () => { closeModal(); resolve(null); };
  $('#rsf', box).onsubmit = (e) => { e.preventDefault(); const d = formData(e.target); closeModal(); resolve(d); };
});

// ---------- photos / attachments ----------
function resizeImage(file, max = 1600, q = 0.8) {
  return new Promise((resolve, reject) => {
    if (file.type === 'application/pdf') {
      const fr = new FileReader(); fr.onload = () => resolve({ mime: 'application/pdf', data: fr.result }); fr.onerror = reject; fr.readAsDataURL(file); return;
    }
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
      resolve({ mime: 'image/jpeg', data: cv.toDataURL('image/jpeg', q) });
    };
    img.onerror = () => reject(new Error('อ่านไฟล์รูปไม่ได้'));
    img.src = url;
  });
}
async function photoModal(entity, id) {
  const list = await api(`/attachments?entity=${entity}&entity_id=${id}`);
  const box = modal(`<h2>รูปถ่าย / ไฟล์แนบ</h2><p class="muted">ไฟล์แนบเป็นส่วนหนึ่งของบันทึก (ALCOA+) ลบไม่ได้ ยกเลิกได้โดยระบุเหตุผล · รูปถูกย่อเหลือ ≤ 1600 px อัตโนมัติ</p>
    <div class="thumbs">${list.map((a) => `<div class="thumb">${a.mime.startsWith('image/') ? `<a href="/api/attachments/${a.id}/raw" target="_blank"><img src="/api/attachments/${a.id}/raw" alt=""></a>` : `<a href="/api/attachments/${a.id}/raw" target="_blank">📄 ${esc(a.name)}</a>`}
      <div class="muted">${esc(a.caption || '')}<br>${esc(a.created_by_name || '')} ${fmtDT(a.created_at)}</div>${can('attach') ? `<button class="sm sec" data-void="${a.id}">ยกเลิก</button>` : ''}</div>`).join('') || '<p class="muted">ยังไม่มีไฟล์แนบ</p>'}</div>
    ${can('attach') ? `<form class="f" id="upf"><label class="wide">เลือก/ถ่ายรูป (เลือกได้หลายไฟล์)<input type="file" name="f" accept="image/*,application/pdf" capture="environment" multiple required></label>
      <label class="wide">คำอธิบาย<input name="caption" placeholder="เช่น ซีลตู้ / ฉลากไม่ตรง / จุดที่พบ"></label><div class="row wide"><button>อัปโหลด</button><button type="button" class="sec" id="upc">ปิด</button></div></form>`
    : '<button class="sec" id="upc">ปิด</button>'}`);
  $('#upc', box).onclick = closeModal;
  $$('[data-void]', box).forEach((b) => (b.onclick = async () => {
    const reason = prompt('เหตุผลการยกเลิกไฟล์แนบ'); if (!reason) return;
    try { await api(`/attachments/${b.dataset.void}/void`, { body: { reason } }); toast('ยกเลิกแล้ว'); photoModal(entity, id); } catch (e) { toast(e.message, true); }
  }));
  const f = $('#upf', box);
  if (f) f.onsubmit = async (e) => {
    e.preventDefault();
    const files = [...f.f.files]; const btn = $('button', f); btn.disabled = true; btn.textContent = 'กำลังอัปโหลด…';
    try {
      for (const file of files) {
        const r = await resizeImage(file);
        await api('/attachments', { body: { entity, entity_id: id, name: file.name, mime: r.mime, data: r.data, caption: f.caption.value } });
      }
      toast(`อัปโหลด ${files.length} ไฟล์แล้ว`); photoModal(entity, id);
    } catch (err) { toast(err.message, true); btn.disabled = false; btn.textContent = 'อัปโหลด'; }
  };
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-photo]');
  if (b) { e.preventDefault(); const [en, id] = b.dataset.photo.split(':'); photoModal(en, id).catch((er) => toast(er.message, true)); }
});

// ---------- dashboard: Phase 2 alerts ----------
const dash1 = PAGES['#/'];
PAGES['#/'] = async () => {
  const [html, a] = await Promise.all([dash1(), api('/alerts').catch(() => null)]);
  if (!a) return html;
  const x = [];
  const fl = (st) => a.forms.filter((f) => f.state === st).map((f) => `<a href="#/prp" data-prp="${esc(f.code)}" title="${esc(f.name)}">${esc(f.code.replace('FO-VPR-', ''))}</a>`).join(', ');
  if (a.forms.some((f) => f.state === 'OVERDUE')) x.push(`<div class="alert red">แบบฟอร์ม PRP เกินกำหนดบันทึก: ${fl('OVERDUE')}</div>`);
  if (a.forms.some((f) => f.state === 'DUE')) x.push(`<div class="alert amber">แบบฟอร์ม PRP ถึงกำหนดบันทึกวันนี้: ${fl('DUE')}</div>`);
  if (a.unverified) x.push(`<div class="alert amber">บันทึก PRP รอทวนสอบ ${a.unverified} รายการ — <a href="#/prp">ไปที่ PRP</a></div>`);
  a.training.forEach((t) => x.push(`<div class="alert amber">การอบรม ${esc(t.code)} ของ ${esc(t.employee_name)} ${t.exp < new Date().toISOString().slice(0, 10) ? 'หมดอายุแล้ว' : 'จะหมดอายุ'} ${fmtDate(t.exp)} — <a href="#/training">ไปที่อบรม</a></div>`));
  a.health.forEach((h) => x.push(`<div class="alert amber">ตรวจสุขภาพประจำปี ${esc(h.employee_name)} ครบกำหนด ${fmtDate(h.next_due)}</div>`));
  a.scars.forEach((s) => x.push(`<div class="alert red">${esc(s.no)} ${esc(s.supplier_name)} ผู้ผลิตยังไม่ตอบ (กำหนด ${fmtDate(s.response_due)}) — <a href="#/supplier">ไปที่ SCAR</a></div>`));
  if (a.threats.length) x.push(`<div class="alert red">TACCP/VACCP ความเสี่ยงสูง ${a.threats.length} รายการ — <a href="#/threats">ทบทวนมาตรการ</a></div>`);
  if (a.threatReviewOverdue) x.push(`<div class="alert amber">TACCP/VACCP เกินรอบทบทวน ${a.threatReviewOverdue} รายการ</div>`);
  return html.replace('<div class="grid">', `${x.join('')}<div class="grid">`);
};
document.addEventListener('click', (e) => { const a = e.target.closest('[data-prp]'); if (a) sessionStorage.prpCode = a.dataset.prp; });

// ---------- PRP checklists ----------
const DUE = { OVERDUE: ['red', 'เกินกำหนด'], DUE: ['amber', 'ถึงกำหนดวันนี้'], OK: ['green', 'เรียบร้อย'], EVENT: ['x', 'บันทึกเมื่อเกิดเหตุ'] };
const CAT = { PRP: 'GHPs/PRP', FOOD_DEFENSE: 'Food Defense', QC: 'QC' };
PAGES['#/prp'] = async () => {
  const tpls = await api('/form-templates');
  const code = sessionStorage.prpCode;
  let detail = '';
  if (code && tpls.some((t) => t.code === code)) {
    const [t, recs] = await Promise.all([api(`/form-templates/${code}`), api(`/form-records?form_code=${code}`)]);
    PAGES['#/prp'].t = t; PAGES['#/prp'].recs = recs;
    const field = (it) => {
      const n = `r_${it.no}`;
      const input = it.type === 'num' ? `<input type="number" step="any" name="${n}" required>`
        : it.type === 'text' ? `<input name="${n}">`
          : `<div class="pf"><label><input type="radio" name="${n}" value="P" required><span class="p">✔ ผ่าน</span></label><label><input type="radio" name="${n}" value="F"><span class="f">✘ ไม่ผ่าน</span></label><label><input type="radio" name="${n}" value="NA"><span>N/A</span></label></div>`;
      return `<tr><td>${it.no}</td><td><b>${esc(it.item)}</b></td><td class="muted">${esc(it.standard)}</td><td style="min-width:220px">${input}</td><td><input name="n_${it.no}" placeholder="หมายเหตุ/สิ่งที่พบ"></td></tr>`;
    };
    detail = `<div class="card"><div class="row space"><h2 style="margin:0">${esc(t.code)} Rev.${esc(t.rev)} · ${esc(t.name)}</h2>
      <div class="row noprint"><button class="sec" id="prtblank">พิมพ์แบบฟอร์มเปล่า</button><button class="sec" id="prtlist">พิมพ์ทะเบียน</button><button class="sec" id="closeprp">ปิด</button></div></div>
      <p class="muted">${esc(t.sop)} · ความถี่: ${esc(t.frequency)} · ผู้ทวนสอบต้องไม่ใช่ผู้บันทึก (หัวหน้า QC / Head of Technical)</p>
      ${can('prp') ? `<form id="prpf"><div class="f" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px 14px">
        <label>วันที่<input type="date" name="record_date" value="${new Date().toISOString().slice(0, 10)}" max="${new Date().toISOString().slice(0, 10)}"></label>
        <label>กะ<select name="shift"><option value="A">A / เช้า</option><option value="B">B / บ่าย</option><option value="C">C / ดึก</option></select></label>
        <label>พื้นที่<select name="area">${(t.areas || '').split(',').map((a) => `<option>${esc(a)}</option>`).join('')}</select></label>
        <label>${esc(t.ref_label || 'อ้างอิง')}<input name="ref"></label></div>
        <div class="tbl" style="margin:10px 0"><table><thead><tr><th>No.</th><th>รายการตรวจ</th><th>มาตรฐาน</th><th>ผล</th><th>หมายเหตุ</th></tr></thead><tbody>${t.items.map(field).join('')}</tbody></table></div>
        <div class="f" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px 14px">
        <label class="wide">การแก้ไข / Corrective action (บังคับเมื่อมีรายการไม่ผ่าน)<textarea name="corrective"></textarea></label>
        <label class="wide">หมายเหตุ<input name="remarks"></label>
        <label><span><input type="checkbox" name="open_ncr" value="1"> เปิด NCR อัตโนมัติเมื่อไม่ผ่าน</span></label>
        <label>ระดับ NCR<select name="ncr_severity"><option value="MAJOR">Major</option><option value="CRITICAL">Critical</option></select></label>
        <div><button>บันทึก</button></div></div></form>` : ''}</div>
      <h2>บันทึกล่าสุด</h2>
      ${tbl([['เลขที่', (r) => `<b>${esc(r.no)}</b>`], ['วันที่/กะ', (r) => `${fmtDate(r.record_date)} ${esc(r.shift || '')}`], ['พื้นที่ / อ้างอิง', (r) => `${esc(r.area || '')}<br><span class="muted">${esc(r.ref || '')}</span>`],
        ['ผล', (r) => `${badge(r.overall)}${r.fail_count ? ` ${r.fail_count} รายการ` : ''}${r.ncr_no ? `<br>${esc(r.ncr_no)}` : ''}`], ['การแก้ไข', (r) => esc(r.corrective || '')],
        ['ผู้บันทึก', (r) => `${esc(r.created_by_name)}<br><span class="muted">${fmtDT(r.created_at)}</span>`],
        ['ทวนสอบ', (r) => (r.verified_by_name ? `${esc(r.verified_by_name)}<br><span class="muted">${fmtDT(r.verified_at)}</span>` : can('prp_verify') ? `<button class="sm" data-pver="${r.id}">ทวนสอบ</button>` : '<span class="muted">รอทวนสอบ</span>')],
        ['', (r) => `<button class="sm sec" data-pprt="${r.id}">พิมพ์</button> ${ph('form_record', r.id, r.photos || '')}`]], recs)}`;
  }
  return `<h1>PRP ประจำวัน / สัปดาห์</h1><div class="sub">แบบฟอร์ม GHPs / PRP / Food Defense / QC ตาม SOP · ไม่ผ่านต้องระบุการแก้ไข · เปิด NCR ได้ทันที · แนบรูปหลักฐานได้ · ระบบเตือนเมื่อถึงกำหนด</div>
    ${detail}
    ${tbl([['แบบฟอร์ม', (r) => `<a href="#" data-pcode="${esc(r.code)}"><b>${esc(r.code)}</b></a><br>${esc(r.name)}`], ['หมวด', (r) => esc(CAT[r.category] || r.category)], ['SOP', (r) => esc(r.sop)],
      ['ความถี่', (r) => esc(r.frequency)], ['ล่าสุด', (r) => fmtDate(r.last_date) || '<span class="muted">ยังไม่มี</span>'],
      ['ครบกำหนด', (r) => `<span class="badge b-${DUE[r.due_state][0]}">${DUE[r.due_state][1]}</span>${r.next_due ? `<br><span class="muted">${fmtDate(r.next_due)}</span>` : ''}`],
      ['ไม่ผ่าน 30 วัน', (r) => (r.fails_30d ? `<span class="badge b-red">${r.fails_30d}</span>` : '0')], ['รอทวนสอบ', (r) => r.unverified || 0]], tpls)}`;
};
function printFormRecord(t, r) {
  printDoc({ formCode: t.code, formName: t.name,
    header: { 'วันที่': fmtDate(r.record_date), 'กะ': r.shift || '-', 'พื้นที่ / Line': r.area || '-', [t.ref_label || 'อ้างอิง']: r.ref || '-', 'เลขที่บันทึก': r.no },
    html: tableHtml([['No.', (x) => x.no], ['Check item', (x) => esc(x.item)], ['Standard', (x) => esc(x.standard)], ['Result', (x) => esc(x.value ?? '') + (x.note ? ` ${esc(x.note)}` : '')],
      ['Status', (x) => ({ P: 'Pass', F: 'Fail', NA: 'N/A' }[x.result] || '')], ['Corrective action', (x) => (x.result === 'F' ? esc(r.corrective || '') : '')], ['Operator', () => esc(r.created_by_name || '')]], r.results)
      + `<p><b>ผลรวม:</b> ${r.overall === 'PASS' ? 'ผ่าน' : 'ไม่ผ่าน'} ${r.ncr_no ? `· ${esc(r.ncr_no)}` : ''} · <b>ทวนสอบ:</b> ${esc(r.verified_by_name || '-')} ${fmtDT(r.verified_at)} · <b>หมายเหตุ:</b> ${esc(r.remarks || '-')}</p>` });
}
PAGES['#/prp'].bind = (root) => {
  $$('[data-pcode]', root).forEach((a) => (a.onclick = (e) => { e.preventDefault(); sessionStorage.prpCode = a.dataset.pcode; route(); }));
  const t = PAGES['#/prp'].t;
  const cl = $('#closeprp', root); if (cl) cl.onclick = () => { delete sessionStorage.prpCode; route(); };
  const f = $('#prpf', root);
  if (f) f.onsubmit = async (e) => {
    e.preventDefault();
    const d = formData(f);
    const results = t.items.map((it) => (it.type === 'pf' ? { no: it.no, result: d[`r_${it.no}`], note: d[`n_${it.no}`] } : { no: it.no, value: d[`r_${it.no}`], note: d[`n_${it.no}`] }));
    const r = await act(() => api('/form-records', { body: { form_code: t.code, record_date: d.record_date, shift: d.shift, area: d.area, ref: d.ref, results,
      corrective: d.corrective, remarks: d.remarks, open_ncr: !!d.open_ncr, ncr_severity: d.ncr_severity } }), 'บันทึกแล้ว');
    if (r) { toast(`บันทึก ${r.no} ${r.overall === 'PASS' ? 'ผ่าน' : 'ไม่ผ่าน'}${r.ncr_no ? ' · เปิด ' + r.ncr_no : ''}`, r.overall !== 'PASS'); if (r.overall !== 'PASS') photoModal('form_record', r.id); }
  };
  $$('[data-pver]', root).forEach((b) => (b.onclick = async () => {
    const s = await sign('ทวนสอบบันทึก PRP: ยืนยันว่าได้ตรวจบันทึกและการแก้ไขแล้ว', '<label class="wide">หมายเหตุการทวนสอบ<input name="remark"></label>');
    if (s) act(() => api(`/form-records/${b.dataset.pver}/verify`, { body: s }), 'ทวนสอบแล้ว');
  }));
  $$('[data-pprt]', root).forEach((b) => (b.onclick = async () => printFormRecord(t, await api(`/form-records/${b.dataset.pprt}`))));
  const pb = $('#prtblank', root); if (pb) pb.onclick = () => printDoc({ formCode: t.code, formName: t.name, header: { 'วันที่': '', 'กะ': '', 'พื้นที่ / Line': '', [t.ref_label || 'อ้างอิง']: '', 'Batch/Lot': '' },
    html: tableHtml([['No.', (x) => x.no], ['Check item', (x) => esc(x.item)], ['Standard', (x) => esc(x.standard)], ['Result', () => ''], ['Status (Pass/Fail)', () => '☐ P ☐ F'], ['Corrective action', () => ''], ['Operator sign', () => '']], t.items) });
  const pl = $('#prtlist', root); if (pl) pl.onclick = () => printDoc({ formCode: t.code, formName: `ทะเบียน ${t.name}`, header: { SOP: t.sop, 'ความถี่': t.frequency },
    html: tableHtml([['เลขที่', (r) => esc(r.no)], ['วันที่', (r) => fmtDate(r.record_date)], ['พื้นที่/อ้างอิง', (r) => `${esc(r.area || '')} ${esc(r.ref || '')}`], ['ผล', (r) => r.overall], ['การแก้ไข', (r) => esc(r.corrective || '')], ['ผู้บันทึก', (r) => esc(r.created_by_name)], ['ทวนสอบ', (r) => esc(r.verified_by_name || '')]], PAGES['#/prp'].recs) });
};

// ---------- training & health ----------
const TS = { OK: ['green', '✔'], EXPIRING: ['amber', 'ใกล้หมด'], EXPIRED: ['red', 'หมดอายุ'], MISSING: ['red', 'ยังไม่อบรม'], RETRAIN: ['amber', 'อบรมซ้ำ (เอกสารเปลี่ยน)'] };
PAGES['#/training'] = async () => {
  const tb = tabBar('trTab', [['MATRIX', 'Training Matrix'], ['REC', 'ประวัติการอบรม'], ['COURSE', 'หลักสูตร'], ['HEALTH', 'ตรวจสุขภาพประจำปี']], 'MATRIX');
  const [courses, users] = await Promise.all([api('/courses'), can('training') || can('admin') ? api('/users').catch(() => []) : []]);
  PAGES['#/training'].courses = courses;
  let body = '';
  if (tb.cur === 'MATRIX') {
    const m = await api('/training-matrix'); PAGES['#/training'].m = m;
    body = `<p>ความครอบคลุมการอบรมตาม Matrix: <b>${m.pct ?? '–'}%</b> (${m.ok}/${m.required}) · เป้าหมาย 100% · สิทธิ์ตามตำแหน่งกำหนดในหลักสูตร</p>
      <div class="row noprint" style="margin-bottom:8px"><button class="sec" id="prtmx">พิมพ์ Training Matrix</button></div>
      <div class="tbl"><table><thead><tr><th>ชื่อ</th><th>ตำแหน่ง</th>${m.courses.map((k) => `<th title="${esc(k.name)}">${esc(k.code)}</th>`).join('')}</tr></thead><tbody>
      ${m.rows.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(ME.roles[r.role] || r.role)}</td>${r.cells.map((x) => `<td>${x.s === '-' ? '<span class="muted">–</span>' : `<span class="badge b-${TS[x.s][0]}" title="${x.docs ? 'เอกสารเปลี่ยน: ' + esc(x.docs) + ' · ' : ''}${x.exp ? 'หมดอายุ ' + fmtDate(x.exp) : ''}">${TS[x.s][1]}</span>`}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div><p class="muted">${m.courses.map((k) => `${esc(k.code)} = ${esc(k.name)}`).join(' · ')}</p>`;
  } else if (tb.cur === 'REC') {
    const recs = await api('/training-records');
    body = `${can('training') ? `<div class="card"><h2 style="margin-top:0">บันทึกผลการอบรม (FO-VPR-QA-12/13)</h2><form class="f" id="trf">
      <label>หลักสูตร<select name="course_id" required>${opt(courses.filter((k) => k.status === 'ACTIVE'), 'id', (k) => `${k.code} ${k.name}`)}</select></label>
      <label>ผู้ใช้ในระบบ<select name="user_id"><option value="">— พนักงานที่ไม่มีบัญชี —</option>${opt(users.filter((u) => u.active), 'id', (u) => `${u.name} (${u.role})`)}</select></label>
      <label>ชื่อพนักงาน (ถ้าไม่มีบัญชี)<input name="employee_name"></label><label>ตำแหน่ง<input name="position"></label>
      <label>วันที่อบรม<input type="date" name="trained_on" value="${new Date().toISOString().slice(0, 10)}"></label><label>วิทยากร<input name="trainer"></label>
      <label>วิธีการ<select name="method"><option>บรรยาย + ทดสอบ</option><option>On-the-job</option><option>ประเมินความตรงกัน (≥ 90%)</option><option>ภายนอก</option></select></label>
      <label>คะแนน (%)<input type="number" name="score" min="0" max="100"></label>
      <label>ผล<select name="result"><option value="PASS">ผ่าน</option><option value="FAIL">ไม่ผ่าน (อบรมซ้ำ)</option></select></label><div><button>บันทึก</button></div></form></div>` : ''}
      ${tbl([['เลขที่', (r) => esc(r.no)], ['พนักงาน', (r) => `${esc(r.employee_name)}<br><span class="muted">${esc(r.position || '')}</span>`], ['หลักสูตร', (r) => `${esc(r.course_code)} ${esc(r.course_name)}`],
        ['วันที่ / วิทยากร', (r) => `${fmtDate(r.trained_on)}<br><span class="muted">${esc(r.trainer || '')} ${esc(r.method || '')}</span>`], ['คะแนน/ผล', (r) => `${r.score ?? '-'} ${badge(r.result)}`],
        ['หมดอายุ', (r) => fmtDate(r.expires_on)], ['ประเมินประสิทธิผล (1–3 เดือน)', (r) => esc(r.effectiveness || '') || (can('training') ? `<button class="sm sec" data-eff="${r.id}">บันทึก</button>` : '')],
        ['', (r) => ph('training_record', r.id)]], recs)}`;
  } else if (tb.cur === 'COURSE') {
    body = `${can('training') ? `<div class="card"><form class="f" id="cof"><label>รหัส<input name="code" required placeholder="TR-11"></label><label class="wide">ชื่อหลักสูตร<input name="name" required></label>
      <label>SOP อ้างอิง<input name="sop"></label><label>ตำแหน่งที่ต้องอบรม (คั่นด้วย , หรือ ALL)<input name="roles" value="ALL"></label><label>อายุผลอบรม (เดือน)<input type="number" name="validity_months" value="12"></label><div><button>เพิ่มหลักสูตร</button></div></form></div>` : ''}
      ${tbl([['รหัส', (r) => esc(r.code)], ['หลักสูตร', (r) => esc(r.name)], ['SOP', (r) => esc(r.sop || '')], ['ตำแหน่งที่ต้องอบรม', (r) => esc(r.roles)], ['อายุ (เดือน)', (r) => r.validity_months], ['สถานะ', (r) => esc(r.status)],
        ['', (r) => (can('training') ? `<button class="sm sec" data-co="${r.id}">แก้ไข</button>` : '')]], courses)}`;
  } else {
    const hc = await api('/health-checks');
    body = `${can('training') ? `<div class="card"><h2 style="margin-top:0">ทะเบียนตรวจสุขภาพประจำปี (SOP-VPR-QA-07)</h2><form class="f" id="hcf">
      <label>ชื่อพนักงาน<input name="employee_name" required></label><label>ตำแหน่ง<input name="position"></label><label>วันที่ตรวจ<input type="date" name="check_date" value="${new Date().toISOString().slice(0, 10)}"></label>
      <label>ผล<select name="result"><option value="FIT">ปกติ ปฏิบัติงานได้</option><option value="FIT_COND">ปฏิบัติงานได้แบบมีเงื่อนไข</option><option value="UNFIT">งดสัมผัสสินค้าเปิด</option></select></label>
      <label class="wide">หมายเหตุ (ไม่ต้องระบุรายละเอียดทางการแพทย์)<input name="note"></label><div><button>บันทึก</button></div></form></div>` : ''}
      ${tbl([['พนักงาน', (r) => `${esc(r.employee_name)}<br><span class="muted">${esc(r.position || '')}</span>`], ['ตรวจล่าสุด', (r) => fmtDate(r.check_date)],
        ['ผล', (r) => `<span class="badge b-${r.result === 'FIT' ? 'green' : r.result === 'UNFIT' ? 'red' : 'amber'}">${{ FIT: 'ปกติ', FIT_COND: 'มีเงื่อนไข', UNFIT: 'งดสัมผัสสินค้าเปิด' }[r.result]}</span>`],
        ['ครบกำหนดครั้งถัดไป', (r) => `<span class="${r.overdue ? 'badge b-red' : r.due_soon ? 'badge b-amber' : ''}">${fmtDate(r.next_due)}</span>`], ['หมายเหตุ', (r) => esc(r.note || '')]], hc)}`;
  }
  return `<h1>อบรม & สุขภาพพนักงาน</h1><div class="sub">SOP-VPR-QA-03 (ความสามารถและการอบรม) · SOP-VPR-QA-07 (สุขลักษณะส่วนบุคคล) · ISO 22000 ข้อ 7.2 · ประเมินประสิทธิผล 1–3 เดือนหลังอบรม</div>${tb.html}${body}`;
};
PAGES['#/training'].bind = (root) => {
  const f = $('#trf', root); if (f) f.onsubmit = (e) => { e.preventDefault(); act(() => api('/training-records', { body: formData(f) }), 'บันทึกแล้ว'); };
  const g = $('#cof', root); if (g) g.onsubmit = (e) => { e.preventDefault(); act(() => api('/courses', { body: formData(g) }), 'เพิ่มหลักสูตรแล้ว'); };
  const hc = $('#hcf', root); if (hc) hc.onsubmit = (e) => { e.preventDefault(); act(() => api('/health-checks', { body: formData(hc) }), 'บันทึกแล้ว'); };
  $$('[data-eff]', root).forEach((b) => (b.onclick = async () => {
    const d = await askReason('ประเมินประสิทธิผลการอบรม', '<label class="wide">ผลการประเมิน (เช่น สังเกตการปฏิบัติงาน 1 เดือน ทำถูกต้อง)<textarea name="effectiveness" required></textarea></label>');
    if (d) act(() => api(`/training-records/${b.dataset.eff}`, { method: 'PUT', body: d }), 'บันทึกแล้ว');
  }));
  $$('[data-co]', root).forEach((b) => (b.onclick = async () => {
    const k = PAGES['#/training'].courses.find((x) => String(x.id) === b.dataset.co);
    const d = await askReason(`แก้ไข ${k.code}`, `<label class="wide">ชื่อ<input name="name" value="${esc(k.name)}"></label><label>SOP<input name="sop" value="${esc(k.sop || '')}"></label>
      <label>ตำแหน่ง<input name="roles" value="${esc(k.roles)}"></label><label>อายุ (เดือน)<input type="number" name="validity_months" value="${k.validity_months}"></label>
      <label>สถานะ<select name="status"><option ${k.status === 'ACTIVE' ? 'selected' : ''}>ACTIVE</option><option ${k.status === 'INACTIVE' ? 'selected' : ''}>INACTIVE</option></select></label>`);
    if (d) act(() => api(`/courses/${k.id}`, { method: 'PUT', body: d }), 'บันทึกแล้ว');
  }));
  const pm = $('#prtmx', root); if (pm) pm.onclick = () => { const m = PAGES['#/training'].m; printDoc({ formCode: 'FO-VPR-QA-10', formName: 'Training Matrix', header: { 'ความครอบคลุม': `${m.pct}%` },
    html: tableHtml([['ชื่อ', (r) => esc(r.name)], ['ตำแหน่ง', (r) => esc(r.role)], ...m.courses.map((k, i) => [k.code, (r) => (r.cells[i].s === '-' ? '–' : `${TS[r.cells[i].s][1]} ${r.cells[i].exp ? fmtDate(r.cells[i].exp) : ''}`)])], m.rows) }); };
};

// ---------- supplier: FO-01 evaluation, FO-17 scorecard, FO-18 SCAR ----------
const EVAL_CRIT = [['ระบบความปลอดภัยอาหาร (GMP/HACCP/FSSC/BRC)', 30], ['ประวัติคุณภาพ/ผลตรวจตัวอย่าง', 25], ['เอกสาร Spec, CoA, Allergen declaration', 20], ['ความสามารถสอบกลับ/เรียกคืน', 15], ['การสื่อสารและการตอบสนอง', 10]];
PAGES['#/supplier'] = async () => {
  const tb = tabBar('supTab', [['EVAL', 'ประเมินผู้ผลิตใหม่ (FO-01)'], ['SCORE', 'Scorecard รายเดือน (FO-17)'], ['SCAR', 'SCAR (FO-18)']], 'SCAR');
  await loadMaster();
  let body = '';
  if (tb.cur === 'EVAL') {
    const ev = await api('/supplier-evals'); PAGES['#/supplier'].ev = ev;
    body = `${can('supplier') ? `<div class="card"><h2 style="margin-top:0">ประเมินผู้ผลิตก่อนอนุมัติเข้า ASL · ผ่านเมื่อ ≥ 70% และมีใบรับรอง GMP/HACCP</h2><form class="f" id="evf">
      <label>ผู้ผลิตในทะเบียน (ประเมินซ้ำ)<select name="supplier_id"><option value="">— ผู้ผลิตใหม่ —</option>${opt(MASTER.suppliers, 'id', (s) => `${s.code} ${s.name}`)}</select></label>
      <label>ชื่อผู้ผลิตใหม่<input name="supplier_name"></label><label>ประเทศ<input name="country"></label>
      ${EVAL_CRIT.map(([n, w], i) => `<label>${esc(n)} <span class="muted">(น้ำหนัก ${w})</span><select name="c${i}">${[5, 4, 3, 2, 1, 0].map((v) => `<option value="${v}" ${v === 3 ? 'selected' : ''}>${v} ${['ไม่มี', 'ต่ำมาก', 'ต่ำ', 'พอใช้', 'ดี', 'ดีมาก'][v]}</option>`).join('')}</select></label>`).join('')}
      <label>มีใบรับรอง GMP/HACCP ที่ยังไม่หมดอายุ${pf('cert_ok', 0)}</label><label>ใบรับรอง<input name="certificate" placeholder="FSSC 22000 / BRCGS / GMP+HACCP"></label><label>หมดอายุ<input type="date" name="cert_expiry"></label>
      <label class="wide">หมายเหตุ<input name="remarks"></label><div><button>บันทึกผลประเมิน</button></div></form></div>` : ''}
      ${tbl([['เลขที่', (r) => esc(r.no)], ['ผู้ผลิต', (r) => `${esc(r.supplier_name)}<br><span class="muted">${esc(r.country || '')}</span>`], ['คะแนน', (r) => `<b>${r.total_pct}%</b>`],
        ['ใบรับรอง', (r) => `${yn(r.cert_ok)} ${esc(r.certificate || '')}<br><span class="muted">${fmtDate(r.cert_expiry)}</span>`], ['ผล', (r) => `${badge(r.result)} ${lvl(r.risk_level)}`],
        ['อนุมัติ', (r) => (r.approved_by_name ? `${esc(r.approved_by_name)}<br><span class="muted">${fmtDT(r.approved_at)}</span>` : r.result === 'PASS' && can('supplier_approve') ? `<button class="sm" data-evap="${r.id}">อนุมัติเข้า ASL</button>` : '')],
        ['', (r) => ph('supplier_eval', r.id)]], ev)}`;
  } else if (tb.cur === 'SCORE') {
    const period = sessionStorage.scPeriod || new Date().toISOString().slice(0, 7);
    const sc = await api(`/supplier-scorecards?period=${period}`); PAGES['#/supplier'].sc = sc;
    body = `<div class="row noprint" style="margin-bottom:8px"><label>งวด <input type="month" id="scp" value="${period}"></label><button class="sec" id="prtsc">พิมพ์ FO-VPR-QA-17</button></div>
      <p class="muted">คะแนน = รับ Lot ผ่าน 40 + ไม่มี Critical 20 (−10/ครั้ง) + ข้อร้องเรียน 10 (−5/เรื่อง) + ส่งเอกสารตรงเวลา 15 + ตอบ SCAR ตรงเวลา 15 · ผ่าน ≥ 80 · ข้อมูล Lot/Critical/ข้อร้องเรียนดึงจากระบบอัตโนมัติ</p>
      ${tbl([['ผู้ผลิต', (r) => `${esc(r.code)} ${esc(r.name)}<br>${badge(r.asl_status)}`], ['Lot รับ / ไม่ผ่าน', (r) => `${r.lots_total} / ${r.lots_failed}`], ['Critical', (r) => r.criticals], ['ข้อร้องเรียน', (r) => r.complaints],
        ['เอกสารตรงเวลา %', (r) => (r.saved ? r.saved.docs_ontime_pct : '-')], ['ตอบ SCAR %', (r) => (r.saved ? r.saved.scar_response_pct : '-')],
        ['คะแนน', (r) => (r.saved ? `<b>${r.saved.score}</b> ${badge(r.saved.result)}` : `<span class="muted">ประมาณ ${r.preview}</span>`)],
        ['', (r) => (can('supplier') ? `<button class="sm" data-sc="${r.id}">${r.saved ? 'ปรับปรุง' : 'บันทึก'}</button>` : '')]], sc)}`;
  } else {
    const [sc, ncrs] = await Promise.all([api('/scars'), api('/ncrs')]); PAGES['#/supplier'].scars = sc;
    body = `${can('supplier') ? `<div class="card"><h2 style="margin-top:0">ออก SCAR ภายใน 2 วันทำการเมื่อพบ Critical/Major · ผู้ผลิตตอบภายใน 7 วัน · ทวนสอบ Lot ถัดไปก่อนปิด</h2><form class="f" id="scf">
      <label>จาก NCR<select name="ncr_id"><option value="">— ไม่อ้างอิง NCR —</option>${opt(ncrs.filter((n) => n.lot_id), 'id', (n) => `${n.no} ${n.severity} ${n.sku_code || ''} ${n.lot_no || ''}`)}</select></label>
      <label>ผู้ผลิต (ถ้าไม่อ้าง NCR)<select name="supplier_id"><option value="">—</option>${opt(MASTER.suppliers, 'id', (s) => `${s.code} ${s.name}`)}</select></label>
      <label>ระดับ<select name="severity"><option value="">ตาม NCR</option><option value="CRITICAL">Critical</option><option value="MAJOR">Major</option><option value="MINOR">Minor</option></select></label>
      <label class="wide">รายละเอียดปัญหา (ว่าง = ใช้รายละเอียด NCR)<textarea name="issue"></textarea></label><div><button>ออก SCAR</button></div></form></div>` : ''}
      <div class="row noprint" style="margin-bottom:8px"><button class="sec" id="prtscar">พิมพ์ทะเบียน SCAR</button></div>
      ${tbl([['SCAR', (r) => `<b>${esc(r.no)}</b><br><span class="muted">${fmtDT(r.created_at)}</span>`], ['ผู้ผลิต', (r) => `${esc(r.supplier_code)} ${esc(r.supplier_name)}`], ['ปัญหา', (r) => `${badge(r.severity)} ${esc(r.issue)}${r.ncr_no ? `<br><span class="muted">${esc(r.ncr_no)}</span>` : ''}`],
        ['กำหนดตอบ', (r) => `<span class="${r.overdue ? 'badge b-red' : ''}">${fmtDate(r.response_due)}</span>`], ['คำตอบผู้ผลิต', (r) => (r.supplier_action ? `${esc(r.supplier_root_cause)}<br><span class="muted">${esc(r.supplier_action)}</span>` : '')],
        ['ทวนสอบ', (r) => (r.verify_lot ? `Lot ${esc(r.verify_lot)} ${badge(r.verify_result)}` : '')], ['สถานะ', (r) => badge(r.status)],
        ['', (r) => (can('supplier') && r.status === 'OPEN' ? `<button class="sm" data-scr="${r.id}">บันทึกคำตอบ</button>` : '') + (can('supplier') && r.status === 'RESPONDED' ? `<button class="sm" data-scv="${r.id}">ทวนสอบ</button>` : '') + ' ' + ph('scar', r.id)]], sc)}`;
  }
  return `<h1>ผู้ผลิต / SCAR</h1><div class="sub">SOP-VPR-QA-05 การคัดเลือกและประเมินผู้ผลิต · ISO 22000 ข้อ 7.1.6 · ซื้อตรงจากผู้ผลิตหรือตัวแทนที่ได้รับแต่งตั้ง (Food Fraud)</div>${tb.html}${body}`;
};
PAGES['#/supplier'].bind = (root) => {
  const ef = $('#evf', root);
  if (ef) ef.onsubmit = (e) => { e.preventDefault(); const d = formData(ef); d.criteria = EVAL_CRIT.map(([name, weight], i) => ({ name, weight, score: Number(d[`c${i}`]) })); act(() => api('/supplier-evals', { body: d }), 'บันทึกผลประเมินแล้ว'); };
  $$('[data-evap]', root).forEach((b) => (b.onclick = async () => {
    const ev = PAGES['#/supplier'].ev.find((x) => String(x.id) === b.dataset.evap);
    const s = await sign(`อนุมัติ ${ev.supplier_name} เข้าทะเบียนผู้ผลิตที่ได้รับอนุมัติ (ASL)`, ev.supplier_id ? '' : '<label class="wide">รหัสผู้ผลิตใหม่<input name="code" required placeholder="SUP-0xx"></label>');
    if (s) act(() => api(`/supplier-evals/${ev.id}/approve`, { body: s }), 'อนุมัติแล้ว');
  }));
  const sp = $('#scp', root); if (sp) sp.onchange = () => { sessionStorage.scPeriod = sp.value; route(); };
  $$('[data-sc]', root).forEach((b) => (b.onclick = async () => {
    const r = PAGES['#/supplier'].sc.find((x) => String(x.id) === b.dataset.sc);
    const d = await askReason(`Scorecard ${r.code} งวด ${r.period}`, `<label>ส่งเอกสารตรงเวลา (%)<input type="number" name="docs_ontime_pct" min="0" max="100" value="${r.saved?.docs_ontime_pct ?? 100}"></label>
      <label>ตอบ SCAR ตรงเวลา (%)<input type="number" name="scar_response_pct" min="0" max="100" value="${r.saved?.scar_response_pct ?? 100}"></label><label class="wide">หมายเหตุ<input name="remarks" value="${esc(r.saved?.remarks || '')}"></label>`);
    if (d) act(() => api('/supplier-scorecards', { body: { ...d, supplier_id: r.id, period: r.period } }), 'บันทึกแล้ว');
  }));
  const ps = $('#prtsc', root); if (ps) ps.onclick = () => printDoc({ formCode: 'FO-VPR-QA-17', formName: 'Supplier scorecard รายเดือน', header: { 'งวด': PAGES['#/supplier'].sc[0]?.period || '' },
    html: tableHtml([['ผู้ผลิต', (r) => `${esc(r.code)} ${esc(r.name)}`], ['Lot/ไม่ผ่าน', (r) => `${r.lots_total}/${r.lots_failed}`], ['Critical', (r) => r.criticals], ['ร้องเรียน', (r) => r.complaints], ['คะแนน', (r) => (r.saved ? r.saved.score : '')], ['ผล', (r) => (r.saved ? r.saved.result : '')]], PAGES['#/supplier'].sc) });
  const sf = $('#scf', root); if (sf) sf.onsubmit = (e) => { e.preventDefault(); act(() => api('/scars', { body: formData(sf) }), 'ออก SCAR แล้ว'); };
  $$('[data-scr]', root).forEach((b) => (b.onclick = async () => {
    const box = modal(`<h2>คำตอบจากผู้ผลิต</h2><form class="f" id="srf"><label class="wide">สาเหตุ (Root cause)<textarea name="supplier_root_cause" required></textarea></label>
      <label class="wide">การแก้ไขและป้องกัน<textarea name="supplier_action" required></textarea></label><label>วันที่ได้รับคำตอบ<input type="date" name="responded_at" value="${new Date().toISOString().slice(0, 10)}"></label>
      <div class="row wide"><button>บันทึก</button><button type="button" class="sec" onclick="closeModal()">ยกเลิก</button></div></form>`);
    $('#srf', box).onsubmit = (e) => { e.preventDefault(); const d = formData(e.target); closeModal(); act(() => api(`/scars/${b.dataset.scr}/response`, { body: d }), 'บันทึกแล้ว'); };
  }));
  $$('[data-scv]', root).forEach((b) => (b.onclick = async () => {
    const s = await sign('ทวนสอบประสิทธิผลการแก้ไขของผู้ผลิตจาก Lot ถัดไป', `<label>Lot ที่ทวนสอบ<input name="verify_lot" required></label>
      <label>ผล<select name="verify_result"><option value="PASS">ผ่าน — ปิด SCAR</option><option value="FAIL">ไม่ผ่าน — ส่งกลับผู้ผลิต</option></select></label>`);
    if (s) act(() => api(`/scars/${b.dataset.scv}/verify`, { body: s }), 'บันทึกแล้ว');
  }));
  const pr = $('#prtscar', root); if (pr) pr.onclick = () => printDoc({ formCode: 'FO-VPR-QA-18', formName: 'ทะเบียน SCAR', header: {},
    html: tableHtml([['SCAR', (r) => esc(r.no)], ['ผู้ผลิต', (r) => esc(r.supplier_name)], ['ปัญหา', (r) => `${r.severity} ${esc(r.issue)}`], ['กำหนดตอบ', (r) => fmtDate(r.response_due)], ['คำตอบ', (r) => esc(r.supplier_action || '')], ['ทวนสอบ', (r) => `${esc(r.verify_lot || '')} ${r.verify_result || ''}`], ['สถานะ', (r) => r.status]], PAGES['#/supplier'].scars) });
};

// ---------- HACCP / OPRP plan ----------
const yesNo = (v) => (v === 1 ? 'ใช่' : v === 0 ? 'ไม่' : '–');
PAGES['#/haccp'] = async () => {
  const tb = tabBar('hcTab', [['HA', 'วิเคราะห์อันตราย (FO-44)'], ['PLAN', 'OPRP / HACCP Plan (FO-45)'], ['INFO', 'สินค้า & Flow (FO-42/43)'], ['FST', 'ทีมความปลอดภัยอาหาร']], 'PLAN');
  const d = await api('/haccp'); PAGES['#/haccp'].d = d;
  const edit = can('haccp');
  let body = '';
  if (tb.cur === 'HA') {
    body = `<p class="muted">คะแนน = โอกาส (1–5) × ความรุนแรง (1–5) · ≥ ${d.significant} = มีนัยสำคัญ → Decision tree (Codex 2022): Q1 มีมาตรการควบคุม? Q2 ขั้นตอนนี้ออกแบบมาเพื่อขจัด/ลดอันตราย? Q3 อันตรายเพิ่มถึงระดับยอมรับไม่ได้? Q4 ขั้นตอนถัดไปขจัดได้? Q5 มีค่าวิกฤตที่วัดได้และเฝ้าระวังทันเวลา? (ไม่ใช่ → OPRP ตาม ISO 22000 ข้อ 8.5.2.4)</p>
      <div class="row noprint" style="margin-bottom:8px">${edit ? '<button id="newhz">เพิ่มอันตราย</button>' : ''}<button class="sec" id="prtha">พิมพ์ FO-VPR-QA-44</button></div>
      ${tbl([['ขั้นตอน', (r) => `${r.step_no}. ${esc(r.step)}`], ['ประเภท', (r) => esc(HT[r.hazard_type])], ['อันตราย / แหล่งที่มา', (r) => `${esc(r.hazard)}<br><span class="muted">${esc(r.source || '')}</span>`],
        ['L×S', (r) => `${r.likelihood}×${r.severity} = <b>${r.score}</b>${r.significant ? ' <span class="badge b-red">มีนัยสำคัญ</span>' : ''}`], ['มาตรการควบคุม', (r) => esc(r.control_measure || '')],
        ['Q1–Q5', (r) => (r.significant ? [r.q1, r.q2, r.q3, r.q4, r.q5].map(yesNo).join(' / ') : '–')], ['ผล', (r) => `${clsBadge(r.classification)} ${esc(r.plan_code || '')}`], ['เหตุผล', (r) => esc(r.justification || '')],
        ['', (r) => (edit ? `<button class="sm sec" data-hz="${r.id}">แก้ไข</button>` : '')]], d.hazards)}`;
  } else if (tb.cur === 'PLAN') {
    const nc = d.info.find((x) => x.key === 'no_ccp_rationale');
    body = `<div class="alert amber"><b>CCP:</b> ไม่มี (${d.hazards.filter((h) => h.classification === 'CCP').length} รายการ) — ${nl(nc?.value)}</div>
      <div class="row noprint" style="margin-bottom:8px">${edit ? '<button id="newplan">เพิ่ม OPRP/CCP</button>' : ''}<button class="sec" id="prtplan">พิมพ์ FO-VPR-QA-45</button></div>
      ${d.plans.map((p) => `<div class="card"><div class="row space"><h2 style="margin:0">${clsBadge(p.ctype)} ${esc(p.code)} · ${esc(p.step)}</h2>${edit ? `<button class="sm sec" data-plan="${p.id}">แก้ไข</button>` : ''}</div>
        <div class="tbl" style="margin-top:8px"><table><tbody>
        <tr><th style="width:220px">อันตรายที่มีนัยสำคัญ</th><td>${esc(p.hazard)}</td></tr><tr><th>มาตรการควบคุม</th><td>${esc(p.control_measure)}</td></tr>
        <tr><th>${p.ctype === 'CCP' ? 'ค่าวิกฤต (Critical limit)' : 'เกณฑ์การปฏิบัติ (Action criteria)'}</th><td><b>${esc(p.criteria)}</b></td></tr>
        <tr><th>เฝ้าระวัง: อะไร / อย่างไร</th><td>${esc(p.mon_what || '')} · ${esc(p.mon_how || '')}</td></tr><tr><th>ความถี่ / ใคร</th><td>${esc(p.mon_frequency || '')} · ${esc(p.mon_who || '')}</td></tr>
        <tr><th>การแก้ไข (Correction)</th><td>${esc(p.correction || '')}</td></tr><tr><th>การปฏิบัติการแก้ไข (Corrective action)</th><td>${esc(p.corrective_action || '')}</td></tr>
        <tr><th>การทวนสอบ (Verification)</th><td>${esc(p.verification || '')}</td></tr><tr><th>การยืนยันความใช้ได้ (Validation)</th><td>${esc(p.validation || '')}</td></tr><tr><th>บันทึก</th><td>${esc(p.records || '')}</td></tr>
        </tbody></table></div></div>`).join('')}`;
  } else if (tb.cur === 'INFO') {
    body = `<div class="row noprint" style="margin-bottom:8px"><button class="sec" id="prtinfo">พิมพ์ FO-VPR-QA-42/43</button></div>` + d.info.map((x) => `<div class="card"><div class="row space"><h2 style="margin:0">${esc(x.title)} <span class="muted">${esc(x.form_code || '')}</span></h2>
      ${edit ? `<button class="sm sec" data-info="${esc(x.key)}">แก้ไข</button>` : ''}</div><p>${nl(x.value)}</p>${x.updated_at ? `<p class="muted">แก้ไขล่าสุด ${esc(x.updated_by_name || '')} ${fmtDT(x.updated_at)}</p>` : ''}</div>`).join('');
  } else {
    body = `${edit ? `<div class="card"><form class="f" id="fstf"><label>ชื่อ-สกุล<input name="name" required></label><label>ตำแหน่ง<input name="position"></label>
      <label>บทบาทในทีม<select name="team_role"><option>หัวหน้าทีม (FST Leader)</option><option>สมาชิก</option><option>เลขานุการ</option><option>ผู้เชี่ยวชาญภายนอก</option></select></label>
      <label>ความเชี่ยวชาญ<input name="expertise" placeholder="QC / ฉลาก / คลัง / จัดซื้อ"></label><label><span><input type="checkbox" name="haccp_trained" value="1"> ผ่านการอบรม HACCP/ISO 22000</span></label><div><button>เพิ่มสมาชิก</button></div></form></div>` : ''}
      ${tbl([['ชื่อ', (r) => esc(r.name)], ['ตำแหน่ง', (r) => esc(r.position || '')], ['บทบาท', (r) => esc(r.team_role || '')], ['ความเชี่ยวชาญ', (r) => esc(r.expertise || '')], ['อบรม HACCP', (r) => yn(r.haccp_trained)],
        ['', (r) => (edit ? `<button class="sm sec" data-fstx="${r.id}">ถอดออก</button>` : '')]], d.fst)}`;
  }
  return `<h1>HACCP / OPRP Plan</h1><div class="sub">SOP-VPR-QA-15 · Codex CXC 1-1969 (Rev. 2022) · ISO 22000:2018 ข้อ 8.5 · แก้ไขทุกครั้งต้องระบุเหตุผล (Audit trail) · ทบทวนอย่างน้อยปีละครั้งหรือเมื่อมีการเปลี่ยนแปลง</div>${tb.html}${body}`;
};
function hazardForm(h = {}) {
  const q = (k, label) => `<label>${label}<select name="${k}"><option value="">–</option><option value="1" ${h[k] === 1 ? 'selected' : ''}>ใช่</option><option value="0" ${h[k] === 0 ? 'selected' : ''}>ไม่</option></select></label>`;
  return `<label>ลำดับขั้นตอน<input type="number" name="step_no" value="${h.step_no ?? 1}" min="1"></label><label>ขั้นตอน<input name="step" value="${esc(h.step || '')}" required></label>
    <label>ประเภท<select name="hazard_type">${Object.entries(HT).map(([k, v]) => `<option value="${k}" ${h.hazard_type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <label class="wide">อันตราย<input name="hazard" value="${esc(h.hazard || '')}" required></label><label class="wide">แหล่งที่มา/สาเหตุ<input name="source" value="${esc(h.source || '')}"></label>
    <label>โอกาส (1–5)<input type="number" name="likelihood" min="1" max="5" value="${h.likelihood ?? 1}" required></label><label>ความรุนแรง (1–5)<input type="number" name="severity" min="1" max="5" value="${h.severity ?? 1}" required></label>
    <label class="wide">มาตรการควบคุม<input name="control_measure" value="${esc(h.control_measure || '')}"></label>
    ${q('q1', 'Q1 มีมาตรการควบคุม?')}${q('q2', 'Q2 ขั้นตอนนี้ขจัด/ลดอันตราย?')}${q('q3', 'Q3 อาจเพิ่มถึงระดับยอมรับไม่ได้?')}${q('q4', 'Q4 ขั้นตอนถัดไปขจัดได้?')}${q('q5', 'Q5 มีค่าวิกฤตวัดได้ทันเวลา?')}
    <label>รหัสแผน (ถ้ามี)<input name="plan_code" value="${esc(h.plan_code || '')}" placeholder="OPRP-1"></label>
    <label class="wide">เหตุผลการจัดกลุ่ม (บังคับเมื่อมีนัยสำคัญ)<input name="justification" value="${esc(h.justification || '')}"></label>`;
}
function planForm(p = {}) {
  const f = (k, label, wide = true) => `<label class="${wide ? 'wide' : ''}">${label}<textarea name="${k}" rows="2">${esc(p[k] || '')}</textarea></label>`;
  return `${p.id ? '' : `<label>รหัส<input name="code" required placeholder="OPRP-3"></label><label>ประเภท<select name="ctype"><option>OPRP</option><option>CCP</option></select></label>`}
    ${f('step', 'ขั้นตอน', false)}${f('hazard', 'อันตราย')}${f('control_measure', 'มาตรการควบคุม')}${f('criteria', 'เกณฑ์การปฏิบัติ / ค่าวิกฤต')}${f('mon_what', 'เฝ้าระวังอะไร', false)}${f('mon_how', 'อย่างไร', false)}
    ${f('mon_frequency', 'ความถี่', false)}${f('mon_who', 'ผู้รับผิดชอบ', false)}${f('correction', 'Correction')}${f('corrective_action', 'Corrective action')}${f('verification', 'Verification')}${f('validation', 'Validation')}${f('records', 'บันทึก', false)}`;
}
PAGES['#/haccp'].bind = (root) => {
  const d = PAGES['#/haccp'].d;
  const hzModal = (h) => {
    const box = modal(`<h2>${h ? 'แก้ไขอันตราย' : 'เพิ่มอันตราย'} (FO-VPR-QA-44)</h2><form class="f" id="hzf">${hazardForm(h)}${h ? '<label class="wide">เหตุผลการแก้ไข<input name="reason" required></label>' : ''}
      <div class="row wide"><button>บันทึก</button>${h ? '<button type="button" class="danger" id="hzdel">ยกเลิกรายการ</button>' : ''}<button type="button" class="sec" onclick="closeModal()">ปิด</button></div></form>`);
    $('#hzf', box).onsubmit = (e) => { e.preventDefault(); const b = formData(e.target); closeModal(); act(() => api(h ? `/hazards/${h.id}` : '/hazards', { method: h ? 'PUT' : 'POST', body: b }), 'บันทึกแล้ว'); };
    const del = $('#hzdel', box); if (del) del.onclick = () => { const reason = $('[name=reason]', box).value; if (!reason) return toast('กรุณาระบุเหตุผล', true); closeModal(); act(() => api(`/hazards/${h.id}`, { method: 'PUT', body: { status: 'OBSOLETE', reason } }), 'ยกเลิกแล้ว'); };
  };
  const nh = $('#newhz', root); if (nh) nh.onclick = () => hzModal(null);
  $$('[data-hz]', root).forEach((b) => (b.onclick = () => hzModal(d.hazards.find((x) => String(x.id) === b.dataset.hz))));
  const plModal = (p) => {
    const box = modal(`<h2>${p ? `แก้ไข ${esc(p.code)}` : 'เพิ่ม OPRP/CCP'} (FO-VPR-QA-45)</h2><form class="f" id="plf">${planForm(p || {})}${p ? '<label class="wide">เหตุผลการแก้ไข<input name="reason" required></label>' : ''}
      <div class="row wide"><button>บันทึก</button><button type="button" class="sec" onclick="closeModal()">ปิด</button></div></form>`);
    $('#plf', box).onsubmit = (e) => { e.preventDefault(); const b = formData(e.target); closeModal(); act(() => api(p ? `/control-plans/${p.id}` : '/control-plans', { method: p ? 'PUT' : 'POST', body: b }), 'บันทึกแล้ว'); };
  };
  const np = $('#newplan', root); if (np) np.onclick = () => plModal(null);
  $$('[data-plan]', root).forEach((b) => (b.onclick = () => plModal(d.plans.find((x) => String(x.id) === b.dataset.plan))));
  $$('[data-info]', root).forEach((b) => (b.onclick = async () => {
    const x = d.info.find((i) => i.key === b.dataset.info);
    const r = await askReason(x.title, `<label class="wide">เนื้อหา<textarea name="value" rows="12">${esc(x.value || '')}</textarea></label>`);
    if (r) act(() => api(`/haccp-info/${x.key}`, { method: 'PUT', body: r }), 'บันทึกแล้ว');
  }));
  const ff = $('#fstf', root); if (ff) ff.onsubmit = (e) => { e.preventDefault(); act(() => api('/fst', { body: formData(ff) }), 'เพิ่มแล้ว'); };
  $$('[data-fstx]', root).forEach((b) => (b.onclick = async () => { const r = await askReason('ถอดสมาชิกออกจากทีม'); if (r) act(() => api(`/fst/${b.dataset.fstx}`, { method: 'PUT', body: { ...r, status: 'INACTIVE' } }), 'บันทึกแล้ว'); }));
  const ph1 = $('#prtha', root); if (ph1) ph1.onclick = () => printDoc({ formCode: 'FO-VPR-QA-44', formName: 'การวิเคราะห์อันตรายและการจัดกลุ่มมาตรการควบคุม', header: { 'เกณฑ์นัยสำคัญ': `L×S ≥ ${d.significant}` },
    html: tableHtml([['ขั้นตอน', (r) => `${r.step_no}. ${esc(r.step)}`], ['ประเภท', (r) => esc(HT[r.hazard_type])], ['อันตราย', (r) => esc(r.hazard)], ['L', (r) => r.likelihood], ['S', (r) => r.severity], ['คะแนน', (r) => r.score], ['มาตรการควบคุม', (r) => esc(r.control_measure || '')], ['Q1–Q5', (r) => (r.significant ? [r.q1, r.q2, r.q3, r.q4, r.q5].map(yesNo).join('/') : '–')], ['ผล', (r) => `${r.classification} ${esc(r.plan_code || '')}`], ['เหตุผล', (r) => esc(r.justification || '')]], d.hazards) });
  const pp = $('#prtplan', root); if (pp) pp.onclick = () => printDoc({ formCode: 'FO-VPR-QA-45', formName: 'แผน OPRP / HACCP Plan', header: { CCP: 'ไม่มี (ดูเหตุผล)' },
    html: tableHtml([['รหัส', (r) => `${r.ctype} ${esc(r.code)}`], ['ขั้นตอน/อันตราย', (r) => `${esc(r.step)}<br>${esc(r.hazard)}`], ['มาตรการ', (r) => esc(r.control_measure)], ['เกณฑ์', (r) => esc(r.criteria)], ['เฝ้าระวัง', (r) => `${esc(r.mon_what || '')} / ${esc(r.mon_how || '')} / ${esc(r.mon_frequency || '')} / ${esc(r.mon_who || '')}`], ['Correction / CA', (r) => `${esc(r.correction || '')}<br>${esc(r.corrective_action || '')}`], ['Verification', (r) => esc(r.verification || '')], ['บันทึก', (r) => esc(r.records || '')]], d.plans)
      + `<p><b>เหตุผลที่ไม่มี CCP:</b> ${nl(d.info.find((x) => x.key === 'no_ccp_rationale')?.value)}</p>` });
  const pi = $('#prtinfo', root); if (pi) pi.onclick = () => printDoc({ formCode: 'FO-VPR-QA-42/43', formName: 'รายละเอียดสินค้า การใช้ที่ตั้งใจ และแผนภูมิกระบวนการ', header: {},
    html: tableHtml([['หัวข้อ', (x) => `<b>${esc(x.title)}</b>`], ['รายละเอียด', (x) => nl(x.value)]], d.info) });
};

// ---------- TACCP / VACCP ----------
PAGES['#/threats'] = async () => {
  const rows = await api('/threats'); PAGES['#/threats'].rows = rows;
  const tb = tabBar('thTab', [['TACCP', 'TACCP — Food Defense (FO-65)'], ['VACCP', 'VACCP — Food Fraud (FO-67)']], 'TACCP');
  const list = rows.filter((r) => r.atype === tb.cur);
  const cell = (L, I) => { const n = list.filter((r) => r.likelihood === L && r.impact === I).length; const s = L * I;
    return `<td style="text-align:center;background:${s >= 12 ? 'var(--red-bg)' : s >= 6 ? 'var(--amber-bg)' : 'var(--green-bg)'}">${n || ''}</td>`; };
  return `<h1>TACCP / VACCP</h1><div class="sub">SOP-VPR-QA-25 Food Defense · SOP-VPR-QA-26 Food Fraud · คะแนน = โอกาส × ผลกระทบ (1–5) · ≥ 12 สูง (ต้องมีมาตรการ ทบทวนทุก 90 วัน) · 6–11 กลาง · ทบทวนอย่างน้อยปีละครั้ง</div>${tb.html}
    <div class="row" style="align-items:flex-start;gap:20px"><div class="tbl" style="max-width:340px"><table><thead><tr><th>โอกาส \\ ผลกระทบ</th>${[1, 2, 3, 4, 5].map((i) => `<th>${i}</th>`).join('')}</tr></thead>
      <tbody>${[5, 4, 3, 2, 1].map((L) => `<tr><th>${L}</th>${[1, 2, 3, 4, 5].map((I) => cell(L, I)).join('')}</tr>`).join('')}</tbody></table></div>
      <div class="row noprint">${can('threat') ? '<button id="newth">เพิ่มการประเมิน</button>' : ''}<button class="sec" id="prtth">พิมพ์ ${tb.cur === 'TACCP' ? 'FO-VPR-QA-65' : 'FO-VPR-QA-67'}</button></div></div>
    ${tbl([['จุด/สินค้า', (r) => `<b>${esc(r.target)}</b>`], [tb.cur === 'TACCP' ? 'ภัยคุกคาม' : 'ช่องโหว่การปลอมปน', (r) => esc(r.threat)], ['L×I', (r) => `${r.likelihood}×${r.impact} = <b>${r.score}</b>`], ['ระดับ', (r) => lvl(r.level)],
      ['มาตรการที่มี', (r) => esc(r.existing_controls || '')], ['มาตรการเพิ่มเติม', (r) => esc(r.mitigation || '')], ['ผู้รับผิดชอบ', (r) => esc(r.owner || '')],
      ['ทบทวน', (r) => `<span class="${r.review_overdue ? 'badge b-red' : ''}">${fmtDate(r.review_due)}</span>`], ['', (r) => (can('threat') ? `<button class="sm sec" data-th="${r.id}">แก้ไข</button>` : '')]], list)}`;
};
PAGES['#/threats'].bind = (root) => {
  const cur = sessionStorage.thTab || 'TACCP';
  const thModal = (r) => {
    const v = (k) => esc(r?.[k] ?? '');
    const box = modal(`<h2>${r ? 'แก้ไข' : 'เพิ่ม'} ${cur}</h2><form class="f" id="thf"><input type="hidden" name="atype" value="${r?.atype || cur}">
      <label class="wide">จุด/สินค้าที่ประเมิน<input name="target" value="${v('target')}" required></label><label class="wide">${cur === 'TACCP' ? 'ภัยคุกคาม' : 'ช่องโหว่การปลอมปน'}<input name="threat" value="${v('threat')}" required></label>
      <label>โอกาส (1–5)<input type="number" name="likelihood" min="1" max="5" value="${r?.likelihood ?? 1}"></label><label>ผลกระทบ (1–5)<input type="number" name="impact" min="1" max="5" value="${r?.impact ?? 1}"></label>
      <label class="wide">มาตรการที่มีอยู่<input name="existing_controls" value="${v('existing_controls')}"></label><label class="wide">มาตรการเพิ่มเติม (บังคับเมื่อระดับสูง)<input name="mitigation" value="${v('mitigation')}"></label>
      <label>ผู้รับผิดชอบ<input name="owner" value="${v('owner')}"></label><label>วันทบทวน (ว่าง = อัตโนมัติ)<input type="date" name="review_due" value="${v('review_due')}"></label>
      ${r ? '<label class="wide">เหตุผลการแก้ไข<input name="reason" required></label>' : ''}
      <div class="row wide"><button>บันทึก</button>${r ? '<button type="button" class="danger" id="thdel">ยกเลิกรายการ</button>' : ''}<button type="button" class="sec" onclick="closeModal()">ปิด</button></div></form>`);
    $('#thf', box).onsubmit = (e) => { e.preventDefault(); const b = formData(e.target); closeModal(); act(() => api(r ? `/threats/${r.id}` : '/threats', { method: r ? 'PUT' : 'POST', body: b }), 'บันทึกแล้ว'); };
    const del = $('#thdel', box); if (del) del.onclick = () => { const reason = $('[name=reason]', box).value; if (!reason) return toast('กรุณาระบุเหตุผล', true); closeModal(); act(() => api(`/threats/${r.id}`, { method: 'PUT', body: { status: 'OBSOLETE', reason } }), 'ยกเลิกแล้ว'); };
  };
  const n = $('#newth', root); if (n) n.onclick = () => thModal(null);
  $$('[data-th]', root).forEach((b) => (b.onclick = () => thModal(PAGES['#/threats'].rows.find((x) => String(x.id) === b.dataset.th))));
  $('#prtth', root).onclick = () => printDoc({ formCode: cur === 'TACCP' ? 'FO-VPR-QA-65' : 'FO-VPR-QA-67', formName: cur === 'TACCP' ? 'การประเมินภัยคุกคาม (TACCP)' : 'การประเมินช่องโหว่การปลอมปนอาหาร (VACCP)', header: { 'เกณฑ์': '≥12 สูง · 6–11 กลาง · <6 ต่ำ' },
    html: tableHtml([['จุด/สินค้า', (r) => esc(r.target)], ['ภัย/ช่องโหว่', (r) => esc(r.threat)], ['L', (r) => r.likelihood], ['I', (r) => r.impact], ['คะแนน', (r) => r.score], ['ระดับ', (r) => r.level], ['มาตรการที่มี', (r) => esc(r.existing_controls || '')], ['มาตรการเพิ่มเติม', (r) => esc(r.mitigation || '')], ['ผู้รับผิดชอบ', (r) => esc(r.owner || '')], ['ทบทวน', (r) => fmtDate(r.review_due)]], PAGES['#/threats'].rows.filter((r) => r.atype === cur)) });
};

start();
