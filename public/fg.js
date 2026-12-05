// QMS-VPR · FG import receiving, sampling, 100% sorting and release (FO-VPR-QC-01 parts A/B, FO-VPR-QC-02)
// ES module: shares its rules with the Worker through /fg-rules.js. Uses the globals of app.js (api, PAGES, NAV, route ...).
import * as R from '/fg-rules.js';

// ---------- menu: this module replaces the old receiving and sorting screens ----------
const work = NAV.find((g) => g[0] === 'หน้างาน');
if (work) {
  work[1] = work[1].filter(([href]) => !['#/receiving', '#/sorting'].includes(href));
  work[1].unshift(['#/fg', 'ตรวจรับ & คัด FG นำเข้า']);
}
const sys = NAV.find((g) => g[0] === 'ระบบ');
if (sys) sys[1].push(['#/fg-users', 'อนุมัติผู้ใช้ & สิทธิ์']);

const STATUS_TH = { receiving: 'ตรวจรับ', sorting: 'กำลังคัด', released: 'ปล่อยแล้ว', hold: 'Hold', rejected: 'ปฏิเสธ' };
const RESULT_TH = { P: 'ผ่าน', PC: 'ผ่านแบบมีเงื่อนไข', H: 'Hold', R: 'ปฏิเสธ' };
const chip = (code, big) => (code ? `<span class="fg-chip fg-${code}${big ? ' big' : ''}" title="${esc(RESULT_TH[code] || '')}">${esc(code)}</span>` : '');
const stPill = (s) => `<span class="fg-st fg-st-${s}">${esc(STATUS_TH[s] || s)}</span>`;
const mono = (v) => `<span class="mono">${esc(v)}</span>`;
const num = (v) => Number(v || 0).toLocaleString('en-US');
const sevCls = (code) => ({ STAR: 'c', CRIT: 'c', MAJOR: 'M', MINOR: 'm' }[R.DEFECT[code]?.sev] || 'm');
const findingsText = (f) => {
  const list = typeof f === 'string' ? JSON.parse(f || '[]') : f || [];
  return list.length ? list.map((x) => `${mono(x.code)}×${x.qty}${x.mode === 'opened' ? '<small>(เปิด)</small>' : ''}`).join(' ') : '<span class="muted">ไม่พบ</span>';
};
const isWorker = () => R.canWork(ME?.role);
const isSigner = () => R.canSign(ME?.role);
const isHoT = () => R.canDecideHold(ME?.role);
const lotIdFromHash = () => Number(new URLSearchParams((location.hash.split('?')[1] || '')).get('id'));
const stepper = (key, val, min = 0) => `<div class="fg-step"><button type="button" data-dec="${key}" aria-label="ลด">−</button>
  <input inputmode="numeric" data-num="${key}" value="${esc(val)}" data-min="${min}"><button type="button" data-inc="${key}" aria-label="เพิ่ม">+</button></div>`;
function wireSteppers(root, onChange) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-inc],[data-dec]'); if (!b) return;
    const key = b.dataset.inc || b.dataset.dec; const inp = root.querySelector(`[data-num="${CSS.escape(key)}"]`); if (!inp) return;
    const v = Math.max(Number(inp.dataset.min || 0), (parseInt(inp.value, 10) || 0) + (b.dataset.inc ? 1 : -1));
    inp.value = v; onChange(key, v, 'click');
  });
  root.addEventListener('input', (e) => {
    const inp = e.target.closest('[data-num]'); if (!inp) return;
    onChange(inp.dataset.num, Math.max(Number(inp.dataset.min || 0), parseInt(inp.value, 10) || 0), 'input');
  });
}

// ---------- home: all lots ----------
PAGES['#/fg'] = async () => {
  const f = sessionStorage.fgFilter || 'open';
  const d = await api('/fg/lots?filter=' + f);
  const s = d.summary;
  const card = (n, label, cls) => `<div class="fg-card ${cls}"><div class="n mono">${n}</div><div>${label}</div></div>`;
  const maxQ = Math.max(1, ...d.topDefects.map((x) => x.qty));
  const lots = d.lots.map((l) => `<a class="fg-lot" href="#/fg/lot?id=${l.id}">
      <div class="row space"><div class="row">${stPill(l.status)} ${chip(l.lot_result)} ${l.lot_result === 'PC' && !l.result_signed_by ? '<span class="fg-tag warn">รอลงนาม</span>' : ''} ${l.strict_mode ? '<span class="fg-tag strict">เข้มงวด</span>' : ''}</div>
      <span class="muted mono">${fmtDate(l.created_at)}</span></div>
      <div class="t">${esc(l.product_name)} ${l.product_code ? mono(l.product_code) : ''}</div>
      <div class="muted">Lot ${mono(l.lot_no)} · ตู้ ${mono(l.container_no)} · ${esc(l.supplier)}</div>
      <div class="muted">${l.pallet_count} พาเลท · รอสุ่ม <b class="mono">${l.pending_count}</b></div></a>`).join('') || '<div class="card muted">ไม่มี Lot ในรายการนี้</div>';
  return `<div class="fgx"><div class="row space"><div><h1>ตรวจรับและคัดสินค้าสำเร็จรูป (FG) นำเข้า</h1>
      <div class="sub">FO-VPR-QC-01 ส่วน ก/ข · FO-VPR-QC-02 · SOP-VPR-QC-01 · WI-VPR-QC-01/02 · SD-VPR-QC-01 Rev.00</div></div>
      ${isWorker() ? '<a class="fg-btn primary" href="#/fg/new">+ ตรวจรับตู้ใหม่</a>' : ''}</div>
    <div class="fg-cards">${card(s.hold, 'Hold รอตัดสิน', 'h')}${card(s.pcUnsigned, 'PC รอลงนาม', 'pc')}${card(s.receiving, 'กำลังตรวจรับ', 'r')}${card(s.sorting, 'กำลังคัด / รอปล่อย', 's')}</div>
    <div class="fg-filter">${[['open', 'งานค้าง'], ['hold', 'Hold'], ['released', 'ปล่อยแล้ว'], ['all', 'ทั้งหมด']].map(([k, t]) => `<button class="${f === k ? 'on' : ''}" data-ff="${k}">${t}</button>`).join('')}</div>
    <div class="fg-home"><div class="fg-lots">${lots}</div>
      <aside class="card"><h2 style="margin-top:0">ตำหนิที่พบบ่อย 90 วัน</h2>${d.topDefects.map((x) => `<div class="fg-bar"><span class="mono">${esc(x.code)}</span>
        <div class="b"><div class="${sevCls(x.code)}" style="width:${(x.qty / maxQ) * 100}%"></div></div><span class="mono">${x.qty}</span></div>`).join('') || '<div class="muted">ยังไม่มีข้อมูล</div>'}
        <p class="muted" style="font-size:12px">แดง = C (Critical) · เหลือง = M (Major) · เทา = m (Minor)</p></aside></div>
    <p class="muted" style="font-size:12px">บันทึกตรวจรับแบบเดิม (ก่อนใช้โมดูลนี้): <a href="#/receiving">ตรวจรับตู้/พาเลทเดิม</a> · <a href="#/sorting">ใบคัดเดิม</a></p></div>`;
};
PAGES['#/fg'].bind = (root) => {
  $$('[data-ff]', root).forEach((b) => (b.onclick = () => { sessionStorage.fgFilter = b.dataset.ff; route(); }));
};

// ---------- step 1: container check (create lot) ----------
const NEW = { checks: {}, strict: false };
PAGES['#/fg/new'] = async () => {
  if (!isWorker()) return '<div class="alert red">เฉพาะพนักงาน QC หัวหน้า QC และ Head of Technical</div>';
  Object.assign(NEW, { checks: {}, strict: false });
  const f = (name, label, attrs = '') => `<label>${label}<input name="${name}" ${attrs}></label>`;
  return `<div class="fgx"><a href="#/fg" class="muted">← Lot ทั้งหมด</a><h1>① ตรวจรับตู้ใหม่ (FO-VPR-QC-01 ส่วน ก)</h1>
  <form id="fgnew" class="fg-form" autocomplete="off">
    <div class="card"><h2>ข้อมูลตู้และสินค้า</h2><div class="fg-grid">
      ${f('container_no', 'เลขตู้ *', 'required class="mono"')}${f('seal_no', 'เลขซีล *', 'required class="mono"')}${f('lot_no', 'เลข Lot *', 'required class="mono"')}
      ${f('supplier', 'ผู้ผลิต *', 'required')}${f('product_name', 'ชื่อสินค้า *', 'required')}${f('product_code', 'รหัสสินค้า (ตรงกับ SKU ในข้อมูลหลัก)', 'class="mono"')}
      ${f('mfd', 'MFD', 'type="date"')}${f('bbf', 'BBF', 'type="date"')}${f('container_temp_c', 'อุณหภูมิในตู้ °C', 'inputmode="decimal" class="mono"')}</div></div>
    <div class="card"><h2>ขนาด Lot</h2><div class="fg-grid">
      <label>จำนวนซองต่อลัง *${stepper('packs_per_carton', 48, 1)}</label>
      <label>จำนวนลังทั้ง Lot *${stepper('total_cartons', 0, 0)}</label>
      <label>ลังต่อพาเลท *${stepper('cartons_per_pallet', 40, 1)}<div class="row" style="margin-top:6px">${R.CARTONS_PER_PALLET_PRESETS.map((n) => `<button type="button" class="fg-btn sm" data-cpp="${n}">${n}</button>`).join('')}</div></label>
    </div><div id="fgprev" class="fg-prev"></div></div>
    <div class="card"><h2>รายการตรวจ 8 ข้อ (กดให้ครบทุกข้อ)</h2>
      ${R.CONTAINER_CHECKS.map((c) => `<div class="fg-chk" data-ck="${c.key}"><div><b class="mono">${c.key}</b> ${esc(c.label)}<div class="muted" style="font-size:12px">${esc(c.ref)} · ไม่ผ่าน → ${c.fail === 'HOLD' ? '<b style="color:#C8102E">Hold ทั้ง Lot</b>' : 'ตรวจแบบเข้มงวด'}</div></div>
        <div class="fg-pf"><button type="button" data-ckv="1">ผ่าน</button><button type="button" data-ckv="0">ไม่ผ่าน</button></div></div>`).join('')}
      <label class="fg-switch"><input type="checkbox" id="fgstrict"> ตรวจแบบเข้มงวด</label>
      <div id="fgout"></div>
      <label>หมายเหตุ<textarea name="container_note"></textarea></label></div>
    <button class="fg-btn primary wide">บันทึก สร้าง Lot และแผนการสุ่ม</button></form></div>`;
};
function newValues(root) {
  const g = (k) => parseInt($(`[data-num="${k}"]`, root)?.value, 10) || 0;
  return { packs_per_carton: g('packs_per_carton'), total_cartons: g('total_cartons'), cartons_per_pallet: g('cartons_per_pallet') };
}
function renderPreview(root) {
  const v = newValues(root); const el = $('#fgprev', root);
  if (!(v.packs_per_carton > 0 && v.total_cartons > 0 && v.cartons_per_pallet > 0)) { el.innerHTML = '<span class="muted">ใส่จำนวนลังเพื่อดูแผนการสุ่ม</span>'; return; }
  const p = R.buildPlan({ totalCartons: v.total_cartons, packsPerCarton: v.packs_per_carton, cartonsPerPallet: v.cartons_per_pallet });
  const rg = (a) => (a[0] === a[1] ? a[0] : `${a[0]}–${a[1]}`);
  el.innerHTML = `<div class="fg-prevgrid">
    <div><small>ขนาด Lot</small><b class="mono">${num(p.size)}</b> ซอง</div>
    <div><small>จำนวนพาเลท</small><b class="mono">${p.palletCount}</b>${p.palletCount > 1 && p.lastCartons !== v.cartons_per_pallet ? ` <span class="muted">(พาเลทสุดท้าย ${p.lastCartons} ลัง)</span>` : ''}</div>
    <div><small>n ไม่เปิด / เปิด</small><b class="mono">${p.nUnopened} / ${p.nOpened}</b></div>
    <div><small>ซองต่อพาเลท ไม่เปิด / เปิด</small><b class="mono">${rg(p.ranges.unopened)} / ${rg(p.ranges.opened)}</b></div>
    <div><small>Re ไม่เปิด Ma/Mi · เปิด Ma/Mi</small><b class="mono">${p.re.uMa}/${p.re.uMi} · ${p.re.oMa}/${p.re.oMi}</b></div></div>`;
}
function renderOutcome(root) {
  const el = $('#fgout', root); const vals = R.CONTAINER_CHECKS.map((c) => NEW.checks[c.key]);
  if (vals.some((x) => x === undefined)) { el.innerHTML = `<div class="muted">ตรวจแล้ว ${vals.filter((x) => x !== undefined).length}/8 ข้อ</div>`; return; }
  const o = R.containerOutcome(NEW.checks);
  el.innerHTML = o.hold ? `<div class="alert red">${chip('H')} ${esc(o.reason)} → Lot จะถูก Hold ทันที</div>`
    : o.strict ? `<div class="alert amber">${esc(o.strictReason)}</div>` : '<div class="alert green">ผ่านครบ 8 ข้อ</div>';
}
PAGES['#/fg/new'].bind = (root) => {
  const form = $('#fgnew', root); if (!form) return;
  wireSteppers(form, () => renderPreview(root));
  $$('[data-cpp]', root).forEach((b) => (b.onclick = () => { $('[data-num="cartons_per_pallet"]', root).value = b.dataset.cpp; renderPreview(root); }));
  $$('[data-ck]', root).forEach((row) => $$('[data-ckv]', row).forEach((b) => (b.onclick = () => {
    NEW.checks[row.dataset.ck] = b.dataset.ckv === '1';
    $$('[data-ckv]', row).forEach((x) => x.classList.toggle('on', x === b)); row.classList.toggle('bad', b.dataset.ckv === '0');
    renderOutcome(root);
  })));
  $('#fgstrict', root).onchange = (e) => { NEW.strict = e.target.checked; };
  renderPreview(root); renderOutcome(root);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const body = { ...formData(form), ...newValues(root), checks: NEW.checks, strict_mode: NEW.strict };
    try { const r = await api('/fg/lots', { body }); toast(`สร้าง Lot ${r.lot.lot_no} และแผนการสุ่ม ${r.pallets.length} พาเลทแล้ว`); location.hash = `#/fg/lot?id=${r.lot.id}`; }
    catch (err) { toast(err.message, true); }
  };
};

// ---------- lot detail ----------
let CUR = null; // last loaded lot view
const PF = { pid: null, unopened: {}, opened: {}, tasted: null, note: '' };
const userName = (id) => (id ? esc(CUR.users?.[id] || `#${id}`) : '');

PAGES['#/fg/lot'] = async () => {
  const id = lotIdFromHash();
  CUR = await api(`/fg/lots/${id}`);
  const { lot } = CUR;
  if (PF.lot !== id) Object.assign(PF, { lot: id, pid: null, unopened: {}, opened: {}, tasted: null, note: '' });
  const tab = sessionStorage.fgTab || 'recv';
  const banners = [];
  if (lot.status === 'hold') {
    banners.push(`<div class="fg-banner hold"><div>${chip('H', true)}</div><div><b>Lot ถูก Hold</b><div>${esc(lot.hold_reason || '')}</div>
      ${isHoT() ? `<form id="fghd" class="fg-hd"><div class="fg-pf"><button type="button" data-hd="PC">ตัดสิน PC (คัดเข้มงวด)</button><button type="button" data-hd="R">ตัดสิน R (ปฏิเสธ)</button></div>
        <label>เหตุผลการตัดสิน (บังคับ)<textarea name="note" required></textarea></label><button class="fg-btn primary">ลงนามตัดสิน</button></form>`
        : '<div class="muted">รอ Head of Technical ตัดสิน (ผู้มีอำนาจปล่อย Hold เพียงผู้เดียว)</div>'}</div></div>`);
  }
  if (lot.lot_result === 'PC' && !lot.result_signed_by && lot.status !== 'hold') {
    banners.push(`<div class="fg-banner pc"><div>${chip('PC', true)}</div><div><b>ผล PC รอหัวหน้า QC ลงนาม</b><div>${esc(lot.result_reason || '')} · ลงนามแล้วจะตั้งโหมดคัดเข้มงวด</div>
      ${isSigner() ? '<button class="fg-btn primary" id="fgsignpc">ลงนามผล PC</button>' : '<div class="muted">พนักงาน QC ลงนามไม่ได้</div>'}</div></div>`);
  }
  const ev = CUR.ev;
  return `<div class="fgx"><a href="#/fg" class="muted">← Lot ทั้งหมด</a>
    <div class="fg-head card"><div><h1>${esc(lot.product_name)} ${lot.product_code ? mono(lot.product_code) : ''}</h1>
      <div class="fg-meta">Lot ${mono(lot.lot_no)} · ตู้ ${mono(lot.container_no)} · ซีล ${mono(lot.seal_no)} · ${esc(lot.supplier)}<br>
      MFD ${mono(fmtDate(lot.mfd) || '-')} · BBF ${mono(fmtDate(lot.bbf) || '-')} · ${mono(lot.total_cartons)} ลัง × ${mono(lot.packs_per_carton)} ซอง = <b class="mono">${num(lot.total_cartons * lot.packs_per_carton)}</b> ซอง · ${CUR.pallets.length} พาเลท</div></div>
      <div class="fg-result">${lot.lot_result ? chip(lot.lot_result, true) : '<span class="fg-chip big none">–</span>'}<div>${stPill(lot.status)}
        ${lot.strict_mode ? '<span class="fg-tag strict">เข้มงวด</span>' : ''}<div class="muted" style="font-size:12px">สุ่มแล้ว ${ev.inspected}/${ev.total} พาเลท</div>
        ${lot.status === 'released' ? `<div style="font-size:12px">ปล่อยโดย ${userName(lot.released_by)} ${fmtDT(lot.released_at)}</div>` : ''}</div></div></div>
    ${banners.join('')}
    <div class="fg-filter">${[['recv', '① – ④ ตรวจรับ'], ['sort', '⑤ – ⑧ คัดและปล่อย'], ['hist', 'ประวัติ']].map(([k, t]) => `<button class="${tab === k ? 'on' : ''}" data-ft="${k}">${t}</button>`).join('')}</div>
    <div id="fgtab">${tab === 'sort' ? sortTab() : tab === 'hist' ? histTab() : recvTab()}</div></div>`;
};

function summaryPanel() {
  const { counts, re, warnings } = CUR.ev;
  const box = (k, label) => `<div class="fg-sum ${counts[k] >= re[k] ? 'over' : ''}"><small>${label}</small><b class="mono">${counts[k]}</b><span class="mono">/ Re ${re[k]}</span></div>`;
  return `<div class="fg-sums">${box('uMa', 'ไม่เปิด Major')}${box('uMi', 'ไม่เปิด Minor')}${box('oMa', 'เปิด Major')}${box('oMi', 'เปิด Minor')}</div>
    ${warnings.map((w) => `<div class="alert amber">⚠ ${esc(w)}</div>`).join('')}
    ${CUR.ev.triggers.map((t) => `<div class="alert red">${chip('H')} ${esc(t.text)}</div>`).join('')}`;
}
function recvTab() {
  const { lot, pallets } = CUR;
  const checks = JSON.parse(lot.container_checks || '{}');
  const ckHtml = R.CONTAINER_CHECKS.map((c) => `<span class="fg-ck ${checks[c.key] ? 'ok' : 'bad'}" title="${esc(c.label)}">${checks[c.key] ? '✔' : '✘'} ${c.key}</span>`).join('');
  const canRecord = isWorker() && !['rejected', 'released'].includes(lot.status);
  const rows = pallets.map((p) => `<tr class="${p.state === 'planned' && canRecord ? 'pick' : ''} ${PF.pid === p.id ? 'sel' : ''}" data-pal="${p.state === 'planned' ? p.id : ''}">
      <td class="mono">${p.pallet_no}</td><td>${esc(R.GROUP_NAME[p.sample_group])}</td><td class="mono">${p.cartons}</td><td>${esc(p.layer)} <span class="mono">×${p.cartons_to_pull}</span></td>
      <td class="mono">${p.plan_unopened}</td><td class="mono">${p.plan_opened}</td><td>${p.plan_taste ? '✔' : ''}${p.state === 'inspected' && p.plan_taste ? (p.tasted_ok === 1 ? ' ปกติ' : p.tasted_ok === 0 ? ' <b style="color:#C8102E">ผิดปกติ</b>' : ' ห้ามชิม') : ''}</td>
      <td>${p.state === 'inspected' ? findingsText(p.findings) : '<span class="fg-tag">รอสุ่ม</span>'}</td><td>${p.state === 'inspected' ? userName(p.inspected_by) : ''}</td></tr>`).join('');
  return `<div class="card"><h2 style="margin-top:0">ใบตรวจตู้ (ส่วน ก)</h2><div class="row">${ckHtml}</div>
      <div class="muted" style="margin-top:6px">อุณหภูมิ ${lot.container_temp_c ?? '-'} °C · ${esc(lot.container_note || '')} ${lot.strict_reason ? '· ' + esc(lot.strict_reason) : ''} · บันทึกโดย ${userName(lot.created_by)} ${fmtDT(lot.created_at)}</div></div>
    <div class="card"><h2 style="margin-top:0">แผนการสุ่มรายพาเลท (ส่วน ข) · n ไม่เปิด ${mono(lot.n_unopened)} · n เปิด ${mono(lot.n_opened)}</h2>
      <div id="fgsum">${summaryPanel()}</div>
      <div class="tbl"><table class="fg-plan"><thead><tr><th>พาเลท</th><th>กลุ่ม</th><th>ลัง</th><th>ชั้นที่ดึง(×ลัง)</th><th>n ไม่เปิด</th><th>n เปิด</th><th>ชิม</th><th>ตำหนิที่พบ</th><th>ผู้ตรวจ</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${canRecord ? '<p class="muted">แตะแถวพาเลทที่ยังไม่ตรวจเพื่อบันทึกผล</p>' : ''}</div>
    <div id="fgpform">${palletForm()}</div>`;
}
function palletForm() {
  const p = CUR.pallets.find((x) => x.id === PF.pid);
  if (!p) return '';
  const lotCritical = CUR.ev.hasCritical;
  const current = [...Object.entries(PF.unopened).map(([code, qty]) => ({ code, qty, mode: 'unopened' })), ...Object.entries(PF.opened).map(([code, qty]) => ({ code, qty, mode: 'opened' }))];
  const tasteOk = R.tastingAllowed(p, current, lotCritical);
  const section = (mode, title, plan) => {
    const used = Object.values(PF[mode]).reduce((a, b) => a + b, 0);
    const codes = R.DEFECTS.map((d) => `<button type="button" class="fg-code ${sevCls(d.code)}" data-add="${mode}:${d.code}" title="${esc(d.name)}" ${used >= plan ? 'disabled' : ''}>${d.code}</button>`).join('');
    const list = Object.entries(PF[mode]).map(([code, qty]) => `<div class="fg-frow"><span class="fg-code ${sevCls(code)}">${code}</span><span>${esc(R.DEFECT[code].name)}</span>${stepper(`${mode}:${code}`, qty, 0)}</div>`).join('');
    return `<div class="fg-sec"><h3>${title} <span class="mono ${used > plan ? 'err' : ''}">${used} / ${plan}</span> ซองที่พบตำหนิ</h3>
      ${plan ? `<div class="fg-codes">${codes}</div>${list}` : '<div class="muted">พาเลทนี้ไม่มีซองตามแผน</div>'}</div>`;
  };
  return `<form class="card fg-pform" id="fgpf"><div class="fg-pbar"><b>พาเลท ${mono(p.pallet_no)}</b> · ${esc(R.GROUP_NAME[p.sample_group])}
      · ดึงชั้น<b>${esc(p.layer)}</b> ${mono(p.cartons_to_pull)} ลัง · ไม่เปิด ${mono(p.plan_unopened)} · เปิด ${mono(p.plan_opened)} · ชิม ${p.plan_taste ? '✔' : '–'}</div>
    <p class="muted">1 ซองนับ 1 ครั้งตามตำหนิที่รุนแรงที่สุด · บันทึกแล้วแก้ไขไม่ได้ (WI-VPR-QC-01 ข้อ 5.7.3)</p>
    ${section('unopened', 'ส่วนที่ 1 ไม่เปิดซอง', p.plan_unopened)}
    ${section('opened', 'ส่วนที่ 2 เปิดซอง', p.plan_opened)}
    ${p.plan_taste ? `<div class="fg-sec"><h3>ส่วนที่ 3 ชิม</h3>${tasteOk
      ? `<div class="fg-pf"><button type="button" data-taste="1" class="${PF.tasted === true ? 'on' : ''}">ปกติ</button><button type="button" data-taste="0" class="${PF.tasted === false ? 'on' : ''}">ผิดปกติ</button></div>`
      : '<div class="alert red"><b>ห้ามชิม</b> — Lot พบ Critical แล้ว หรือพาเลทนี้พบ C1 / C4 / C5 / C6</div>'}</div>` : ''}
    <label>หมายเหตุ<textarea name="note" id="fgnote">${esc(PF.note)}</textarea></label>
    <div class="row"><button class="fg-btn primary">บันทึกผลพาเลท ${p.pallet_no}</button><button type="button" class="fg-btn" id="fgpcancel">ยกเลิก</button></div></form>`;
}

function sortTab() {
  const { lot, pallets, sortRows, checks, recon } = CUR;
  const open = !['hold', 'rejected', 'released'].includes(lot.status);
  const startB = CUR.sortBlockers;
  const left = (p) => R.sortableLeft(lot, p, sortRows);
  const sortForm = isWorker() && open && !startB.length ? `<form class="card" id="fgsf"><h2 style="margin-top:0">⑤ บันทึกการคัด 100% ที่ Q20/1 (FO-VPR-QC-02)</h2>
      <div class="alert amber">ตรวจ 7 จุด: ${R.SORT_CHECKPOINTS.join(' · ')}</div>
      <label>พาเลทที่ดึงมาคัด<select name="pallet_id" required><option value="">เลือกพาเลท</option>${pallets.map((p) => {
        const warn = JSON.parse(p.findings || '[]').length ? ' ⚠ พบตำหนิตอนสุ่ม' : '';
        return `<option value="${p.id}" ${left(p) <= 0 ? 'disabled' : ''}>พาเลท ${p.pallet_no} · เหลือ ${num(left(p))} ซอง${warn}</option>`; }).join('')}</select></label>
      <div class="fg-sec"><h3>ของคัดออก (รหัส × จำนวน)</h3><div class="row"><select id="fgrc">${R.DEFECTS.map((d) => `<option value="${d.code}">${d.code} ${esc(d.name)}</option>`).join('')}</select>
        <button type="button" class="fg-btn" id="fgrcadd">+ เพิ่มรหัส</button></div><div id="fgrclist"></div></div>
      <label>จำนวนซองที่ผ่าน${stepper('packs_pass', 0, 0)}</label>
      <button class="fg-btn primary">บันทึกการคัด</button></form>`
    : startB.length && open ? `<div class="alert amber"><b>ยังเริ่มคัดไม่ได้:</b> ${startB.map(esc).join(' · ')}</div>` : '';
  const sorters = new Set(sortRows.map((r) => r.sorted_by));
  const latest = R.latestPerStack(checks);
  const checkForm = isWorker() && open && sortRows.length ? (sorters.has(ME.id)
    ? '<div class="alert amber">คุณบันทึกการคัดใน Lot นี้ จึงสุ่มตรวจหลังคัดไม่ได้ ให้ QC คนอื่นสุ่ม</div>'
    : `<form class="card" id="fgcf"><h2 style="margin-top:0">⑥ QC สุ่มตรวจหลังคัด (1 ตะกร้าต่อตั้ง)</h2>
      <p class="muted">ผ่านเมื่อ C 0 · Ma 0 · Mi ≤ ${lot.strict_mode ? 1 : 2}${lot.strict_mode ? ' (เข้มงวด: สุ่มทุกตั้ง)' : ' · สุ่มตั้งที่ 1, 3, 5'}</p>
      <div class="fg-grid"><label>ตั้งที่${stepper('stack_no', 1, 1)}</label><label>C${stepper('critical', 0)}</label><label>Ma${stepper('major', 0)}</label><label>Mi${stepper('minor', 0)}</label></div>
      <button class="fg-btn primary">บันทึกผลสุ่มหลังคัด</button></form>`) : '';
  const stacks = CUR.requiredStacks.map((s) => { const c = latest.get(s); return `<span class="fg-ck ${c ? (c.result === 'pass' ? 'ok' : 'bad') : ''}">ตั้ง ${s}: ${c ? (c.result === 'pass' ? 'ผ่าน' : 'ไม่ผ่าน') : 'ยังไม่สุ่ม'}</span>`; }).join('');
  const blockers = CUR.releaseBlockers;
  return `${sortForm}
    <div class="card"><h2 style="margin-top:0">รายการคัด</h2>${tbl([['เวลา', (r) => fmtDT(r.created_at)], ['พาเลท', (r) => mono(pallets.find((p) => p.id === r.pallet_id)?.pallet_no)],
      ['คัด', (r) => mono(num(r.packs_in))], ['ผ่าน', (r) => mono(num(r.packs_pass))], ['คัดออก', (r) => `${mono(num(r.packs_reject))} ${findingsText(r.reject_codes)}`], ['ผู้คัด', (r) => userName(r.sorted_by)]], sortRows)}</div>
    ${checkForm}
    <div class="card"><h2 style="margin-top:0">ผลสุ่มหลังคัด</h2><div class="row">${stacks}</div>
      ${isWorker() && open ? `<form id="fgstk" class="row" style="margin:8px 0"><label>จำนวนตั้งที่คัดได้ทั้งหมด<input name="total_stacks" inputmode="numeric" class="mono" value="${esc(lot.total_stacks ?? '')}" style="width:120px"></label><button class="fg-btn sm">บันทึก</button></form>` : ''}
      ${tbl([['เวลา', (r) => fmtDT(r.created_at)], ['ตั้ง', (r) => mono(r.stack_no)], ['C/Ma/Mi', (r) => mono(`${r.critical_count}/${r.major_count}/${r.minor_count}`)],
        ['ผล', (r) => (r.result === 'pass' ? '<span class="fg-ck ok">ผ่าน</span>' : '<span class="fg-ck bad">ไม่ผ่าน</span>') + (latest.get(r.stack_no)?.id === r.id ? '' : ' <small class="muted">(ถูกแทนแล้ว)</small>')], ['ผู้สุ่ม', (r) => userName(r.checked_by)]], checks)}</div>
    <div class="card"><h2 style="margin-top:0">⑦ กระทบยอด</h2><div class="fg-recon">
      <div><small>ยอดรับ</small><b class="mono">${num(recon.received)}</b></div><div>− (</div><div><small>ผ่าน</small><b class="mono">${num(recon.pass)}</b></div><div>+</div>
      <div><small>คัดออก</small><b class="mono">${num(recon.reject)}</b></div><div>+</div><div><small>ตัวอย่าง (n เปิด)</small><b class="mono">${num(recon.sample)}</b></div><div>) =</div>
      <div class="${recon.diff === 0 ? 'ok' : 'bad'}"><small>ผลต่าง</small><b class="mono">${num(recon.diff)}</b></div></div></div>
    <div class="card"><h2 style="margin-top:0">⑧ หัวหน้า QC ลงนามปล่อยเข้า Q20</h2>
      ${lot.status === 'released' ? `<div class="alert green">${chip(lot.lot_result)} ปล่อยแล้วโดย ${userName(lot.released_by)} ${fmtDT(lot.released_at)}<br>${esc(lot.wms_note || '')}</div>`
        : `${blockers.length ? `<div class="alert red"><b>สิ่งที่ยังติดอยู่</b><ul>${blockers.map((b) => `<li>${esc(b)}</li>`).join('')}</ul></div>` : '<div class="alert green">ไม่มีข้อติดขัด พร้อมปล่อย</div>'}
          <button class="fg-btn primary" id="fgrel" ${blockers.length || !isSigner() ? 'disabled' : ''}>ลงนามปล่อยเข้า Q20</button>${isSigner() ? '' : ' <span class="muted">เฉพาะหัวหน้า QC ขึ้นไป</span>'}`}</div>`;
}
function histTab() {
  return `<div class="card"><h2 style="margin-top:0">ประวัติ (audit log — แก้ไขหรือลบไม่ได้)</h2>${tbl([['เวลา', (r) => mono(fmtDT(r.ts))], ['ผู้ทำ', (r) => esc(r.user_name)], ['การกระทำ', (r) => `<b>${esc(r.action)}</b>`],
    ['รายละเอียด', (r) => `<code class="fg-json">${esc(r.new_json || '')}</code>${r.reason ? `<div>${esc(r.reason)}</div>` : ''}`]], CUR.history)}</div>`;
}

const SORT = { codes: {} };
PAGES['#/fg/lot'].bind = (root) => {
  $$('[data-ft]', root).forEach((b) => (b.onclick = () => { sessionStorage.fgTab = b.dataset.ft; route(); }));
  const lotId = CUR.lot.id;
  // hold decision
  const hd = $('#fghd', root);
  if (hd) {
    let decision = null;
    $$('[data-hd]', hd).forEach((b) => (b.onclick = () => { decision = b.dataset.hd; $$('[data-hd]', hd).forEach((x) => x.classList.toggle('on', x === b)); }));
    hd.onsubmit = async (e) => {
      e.preventDefault(); if (!decision) return toast('เลือก PC หรือ R', true);
      const s = await sign(`ตัดสิน Hold Lot ${CUR.lot.lot_no} = ${decision}`); if (!s) return;
      act(() => api(`/fg/lots/${lotId}/hold-decision`, { body: { decision, note: formData(hd).note, password: s.password } }), 'บันทึกการตัดสินแล้ว');
    };
  }
  const spc = $('#fgsignpc', root);
  if (spc) spc.onclick = async () => { const s = await sign(`ลงนามผล PC Lot ${CUR.lot.lot_no} (ตั้งโหมดคัดเข้มงวด)`); if (s) act(() => api(`/fg/lots/${lotId}/sign-pc`, { body: s }), 'ลงนามผล PC แล้ว'); };
  // pallet selection and form
  $$('tr[data-pal]', root).forEach((tr) => {
    if (!tr.dataset.pal || !tr.classList.contains('pick')) return;
    tr.onclick = () => { Object.assign(PF, { pid: Number(tr.dataset.pal), unopened: {}, opened: {}, tasted: null, note: '' }); route().then(() => $('#fgpf')?.scrollIntoView({ behavior: 'smooth' })); };
  });
  const pform = $('#fgpform', root);
  if (pform) {
    const rerender = () => { pform.innerHTML = palletForm(); bindPform(); };
    const bindPform = () => {
      const f = $('#fgpf', pform); if (!f) return;
      $('#fgpcancel', f).onclick = () => { PF.pid = null; route(); };
      $('#fgnote', f).oninput = (e) => { PF.note = e.target.value; };
      f.onsubmit = async (e) => {
        e.preventDefault();
        const findings = [...Object.entries(PF.unopened).filter(([, q]) => q > 0).map(([code, qty]) => ({ code, qty, mode: 'unopened' })),
          ...Object.entries(PF.opened).filter(([, q]) => q > 0).map(([code, qty]) => ({ code, qty, mode: 'opened' }))];
        try {
          await api(`/fg/lots/${lotId}/pallets/${PF.pid}/inspect`, { body: { findings, tasted_ok: PF.tasted, note: PF.note } });
          toast('บันทึกผลพาเลทแล้ว'); PF.pid = null; route();
        } catch (err) { toast(err.message, true); }
      };
    };
    pform.addEventListener('click', (e) => {
      const add = e.target.closest('[data-add]');
      if (add) { const [mode, code] = add.dataset.add.split(':'); PF[mode][code] = (PF[mode][code] || 0) + 1; rerender(); return; }
      const t = e.target.closest('[data-taste]');
      if (t) { PF.tasted = t.dataset.taste === '1'; rerender(); }
    });
    wireSteppers(pform, (key, v, src) => {
      const [mode, code] = key.split(':');
      PF[mode][code] = v;
      if (src === 'click') { if (v <= 0) delete PF[mode][code]; rerender(); }
    });
    bindPform();
  }
  // sorting
  const sf = $('#fgsf', root);
  if (sf) {
    SORT.codes = {};
    const list = $('#fgrclist', sf);
    const draw = () => { list.innerHTML = Object.entries(SORT.codes).map(([code, qty]) => `<div class="fg-frow"><span class="fg-code ${sevCls(code)}">${code}</span><span>${esc(R.DEFECT[code].name)}</span>${stepper('rc:' + code, qty, 0)}</div>`).join(''); };
    $('#fgrcadd', sf).onclick = () => { const code = $('#fgrc', sf).value; SORT.codes[code] = (SORT.codes[code] || 0) + 1; draw(); };
    wireSteppers(sf, (key, v, src) => { if (key.startsWith('rc:')) { const code = key.slice(3); SORT.codes[code] = v; if (v <= 0 && src === 'click') { delete SORT.codes[code]; draw(); } } });
    sf.onsubmit = async (e) => {
      e.preventDefault();
      const body = { pallet_id: Number(formData(sf).pallet_id), packs_pass: parseInt($('[data-num="packs_pass"]', sf).value, 10) || 0,
        reject_codes: Object.entries(SORT.codes).filter(([, q]) => q > 0).map(([code, qty]) => ({ code, qty })) };
      act(() => api(`/fg/lots/${lotId}/sort-rows`, { body }), 'บันทึกการคัดแล้ว');
    };
  }
  const cf = $('#fgcf', root);
  if (cf) {
    wireSteppers(cf, () => {});
    cf.onsubmit = (e) => {
      e.preventDefault();
      const g = (k) => parseInt($(`[data-num="${k}"]`, cf).value, 10) || 0;
      act(() => api(`/fg/lots/${lotId}/sort-checks`, { body: { stack_no: g('stack_no'), critical: g('critical'), major: g('major'), minor: g('minor') } }), 'บันทึกผลสุ่มหลังคัดแล้ว');
    };
  }
  const stk = $('#fgstk', root);
  if (stk) stk.onsubmit = (e) => { e.preventDefault(); act(() => api(`/fg/lots/${lotId}/stacks`, { method: 'PUT', body: formData(stk) }), 'บันทึกจำนวนตั้งแล้ว'); };
  const rel = $('#fgrel', root);
  if (rel) rel.onclick = async () => { const s = await sign(`ลงนามปล่อย Lot ${CUR.lot.lot_no} เข้า Q20 และอัปเดตคลัง`); if (s) act(() => api(`/fg/lots/${lotId}/release`, { body: s }), 'ปล่อย Lot เข้า Q20 แล้ว'); };
};

// ---------- users & roles (Head of Technical) ----------
const FG_ROLES = [['QC', 'พนักงาน QC (qc)'], ['QCH', 'หัวหน้า QC (qc_lead)'], ['HOT', 'Head of Technical (head_tech)']];
PAGES['#/fg-users'] = async () => {
  if (!isHoT()) return '<div class="alert red">เฉพาะ Head of Technical</div>';
  const users = await api('/users');
  const roleSel = (u) => `<select data-role="${u.id}" ${u.id === ME.id ? 'disabled' : ''}>${Object.entries(ME.roles).map(([k, v]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
  const pending = users.filter((u) => u.approved === 0);
  return `<div class="fgx"><h1>ผู้ใช้และสิทธิ์</h1><div class="sub">บทบาทในโมดูล FG: ${FG_ROLES.map(([, t]) => t).join(' · ')} · ตรวจสิทธิ์ที่เซิร์ฟเวอร์ทุกครั้ง</div>
    <h2>รออนุมัติ (${pending.length})</h2>${tbl([['อีเมล', (u) => mono(u.email || u.username)], ['ชื่อ', (u) => esc(u.name)], ['ลงทะเบียน', (u) => fmtDT(u.created_at)],
      ['กำหนดบทบาท', (u) => `<select data-ar="${u.id}">${FG_ROLES.map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}${Object.entries(ME.roles).filter(([k]) => !['QC', 'QCH', 'HOT'].includes(k)).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select>`],
      ['', (u) => `<button class="fg-btn sm primary" data-ap="${u.id}">อนุมัติ</button>`]], pending)}
    <h2>ผู้ใช้ทั้งหมด</h2>${tbl([['ชื่อผู้ใช้/อีเมล', (u) => mono(u.email || u.username)], ['ชื่อ', (u) => esc(u.name)], ['บทบาท', roleSel],
      ['สถานะ', (u) => (u.approved === 0 ? '<span class="fg-tag warn">รออนุมัติ</span>' : u.active ? 'ใช้งาน' : '<span class="fg-tag">ระงับ</span>')],
      ['', (u) => (u.id === ME.id || u.approved === 0 ? (u.id === ME.id ? '<span class="muted">ลดสิทธิ์/ระงับตัวเองไม่ได้</span>' : '') : `<button class="fg-btn sm" data-act="${u.id}" data-on="${u.active}">${u.active ? 'ระงับ' : 'เปิดใช้'}</button>`)]],
      users.filter((u) => u.approved !== 0))}</div>`;
};
PAGES['#/fg-users'].bind = (root) => {
  $$('[data-ap]', root).forEach((b) => (b.onclick = () => act(() => api(`/users/${b.dataset.ap}/approve`, { body: { role: $(`[data-ar="${b.dataset.ap}"]`, root).value } }), 'อนุมัติแล้ว')));
  $$('[data-role]', root).forEach((s) => (s.onchange = () => act(() => api(`/users/${s.dataset.role}`, { method: 'PUT', body: { role: s.value, reason: 'เปลี่ยนบทบาท' } }), 'เปลี่ยนบทบาทแล้ว')));
  $$('[data-act]', root).forEach((b) => (b.onclick = () => act(() => api(`/users/${b.dataset.act}`, { method: 'PUT', body: { active: b.dataset.on === '1' ? 0 : 1 } }), 'บันทึกแล้ว')));
};

// ---------- login / register / forgot password ----------
const loginScreenOrig = window.loginScreen;
window.loginScreen = async function fgLoginScreen() {
  const st = await api('/setup-status');
  if (st.needsSetup) return loginScreenOrig();
  const tab = sessionStorage.authTab || 'login';
  const app = $('#app');
  const forms = {
    login: `<form class="f" id="af" style="grid-template-columns:1fr"><label>อีเมลหรือชื่อผู้ใช้<input name="username" required autocomplete="username"></label>
      <label>รหัสผ่าน<input type="password" name="password" required autocomplete="current-password"></label><button class="fg-btn primary">เข้าสู่ระบบ</button>
      <a href="#" id="forgot" class="muted">ลืมรหัสผ่าน</a></form>`,
    register: `<form class="f" id="af" style="grid-template-columns:1fr"><label>อีเมล<input type="email" name="email" required autocomplete="email"></label>
      <label>ชื่อ-สกุล<input name="name" required></label><label>รหัสผ่าน (≥ 8 ตัว)<input type="password" name="password" required minlength="8" autocomplete="new-password"></label>
      <button class="fg-btn primary">ลงทะเบียน</button><p class="muted">บัญชีใหม่อยู่ในสถานะ "รออนุมัติ" จนกว่า Head of Technical จะอนุมัติและกำหนดสิทธิ์</p></form>`,
    forgot: `<form class="f" id="af" style="grid-template-columns:1fr"><label>อีเมล<input type="email" name="email" required></label><button class="fg-btn primary" name="send" value="1">ส่งรหัสยืนยันทางอีเมล</button>
      <label>รหัสยืนยัน 6 หลัก<input name="code" inputmode="numeric" class="mono"></label><label>รหัสผ่านใหม่ (≥ 8 ตัว)<input type="password" name="new_password" autocomplete="new-password"></label>
      <button type="button" class="fg-btn" id="doreset">ตั้งรหัสผ่านใหม่</button></form>`,
  };
  app.innerHTML = `<div class="login card fgx"><h1>QMS-VPR</h1><p class="muted">ระบบการจัดการความปลอดภัยอาหารและคุณภาพ<br>บริษัท แวลู่พลัส รีเทล จำกัด</p>
    <div class="fg-filter">${[['login', 'เข้าสู่ระบบ'], ['register', 'ลงทะเบียน']].map(([k, t]) => `<button class="${tab === k ? 'on' : ''}" data-at="${k}">${t}</button>`).join('')}</div>${forms[tab]}</div>`;
  $$('[data-at]', app).forEach((b) => (b.onclick = () => { sessionStorage.authTab = b.dataset.at; window.loginScreen(); }));
  const f = $('#af', app);
  const fg = $('#forgot', app); if (fg) fg.onclick = (e) => { e.preventDefault(); sessionStorage.authTab = 'forgot'; window.loginScreen(); };
  f.onsubmit = async (e) => {
    e.preventDefault(); const d = formData(f);
    try {
      if (tab === 'login') { await api('/login', { body: d }); sessionStorage.authTab = 'login'; start(); }
      else if (tab === 'register') { const r = await api('/register', { body: d }); toast(r.message); sessionStorage.authTab = 'login'; window.loginScreen(); }
      else { const r = await api('/forgot', { body: { email: d.email } }); toast(r.message, r.ok === false); }
    } catch (err) { toast(err.message, true); }
  };
  const rs = $('#doreset', app);
  if (rs) rs.onclick = async () => { const d = formData(f); try { await api('/reset', { body: d }); toast('ตั้งรหัสผ่านใหม่แล้ว เข้าสู่ระบบได้เลย'); sessionStorage.authTab = 'login'; window.loginScreen(); } catch (err) { toast(err.message, true); } };
};

// app.js/app2.js may already have rendered before this module loaded
if (!ME || location.hash.startsWith('#/fg')) route();
