// QMS-VPR · FG import receiving, sampling, 100% sorting and release (FO-VPR-WH-01 parts A/B, FO-VPR-WH-02)
// ES module: shares its rules with the Worker through /fg-rules.js. Uses the globals of app.js (api, PAGES, NAV, route ...).
import * as R from '/fg-rules.js';

// ---------- menu: this module replaces the old receiving and sorting screens ----------
const work = NAV.find((g) => g[0] === 'หน้างาน');
if (work) {
  work[1] = work[1].filter(([href]) => !['#/receiving', '#/sorting'].includes(href));
  work[1].unshift(['#/fg', 'ตรวจรับ & คัด FG นำเข้า']);
}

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
      <div class="sub">FO-VPR-WH-01 ส่วน ก/ข · FO-VPR-WH-02 · SOP-VPR-WH-01 · WI-VPR-WH-01/02 · SD-VPR-WH-01 Rev.00</div></div>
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

// ---------- step 1: container check (create lot) — FO-VPR-WH-01 part A, sections 1-4 ----------
const NEW = { checks: {}, strict: false, photos: {}, countOk: null, shelfOk: null, minPct: R.DEFAULT_MIN_REMAINING_PCT };
const todayIso = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const ckRow = (c) => `<div class="fg-chk" data-ck="${c.key}"><div>${esc(c.label)}<div class="muted" style="font-size:12px">${esc(c.ref)} · ไม่ผ่าน → ${
  c.fail === 'HOLD' ? '<b style="color:#B42B32">Hold ทั้ง Lot แจ้ง Head of Technical</b>' : c.fail === 'DOCS' ? '<b style="color:#B42B32">Hold รอเอกสาร</b>' : 'ตรวจแบบเข้มงวด'}</div></div>
  <div class="fg-pf"><button type="button" data-ckv="1">ผ่าน</button><button type="button" data-ckv="0">ไม่ผ่าน</button>${c.na ? '<button type="button" data-ckv="na">ไม่กำหนด</button>' : ''}</div></div>`;
PAGES['#/fg/new'] = async () => {
  if (!isWorker()) return '<div class="alert red">เฉพาะพนักงาน QC หัวหน้า QC และ Head of Technical</div>';
  Object.assign(NEW, { checks: {}, strict: false, photos: {}, countOk: null, shelfOk: null });
  try { NEW.minPct = (await api('/fg/config')).minRemainingPct; } catch { /* default */ }
  const f = (name, label, attrs = '') => `<label>${label}<input name="${name}" ${attrs}></label>`;
  const sec = (no) => R.CONTAINER_CHECKS.filter((c) => c.sec === no).map(ckRow).join('');
  return `<div class="fgx"><a href="#/fg" class="muted">← Lot ทั้งหมด</a><h1>① ตรวจรับตู้ใหม่ (FO-VPR-WH-01 ส่วน ก)</h1>
  <p class="muted">1 ใบต่อ 1 ตู้ · ตู้ที่มีหลายรายการ/หลาย Lot ให้บันทึกทีละ Lot โดยใช้เลขตู้เดียวกัน ใบพิมพ์ส่วน ก จะรวมทุก Lot ของตู้นั้น</p>
  <form id="fgnew" class="fg-form" autocomplete="off">
    <div class="card"><h2>1. ข้อมูลตู้คอนเทนเนอร์</h2><div class="fg-grid">
      ${f('received_on', 'วันที่รับสินค้า *', `type="date" required value="${todayIso()}"`)}${f('arrived', 'ตู้ถึง (เวลา)', 'type="time"')}${f('unload_start', 'เริ่มลง', 'type="time"')}${f('unload_end', 'ลงเสร็จ', 'type="time"')}
      ${f('container_no', 'Container No. *', 'required class="mono"')}
      <label>ประเภทตู้<select name="container_type"><option value=""></option>${R.CONTAINER_TYPES.map((t) => `<option>${t}</option>`).join('')}</select></label>
      ${f('ci_no', 'CI / PI No.', 'class="mono"')}${f('po_no', 'เลขที่ PO', 'class="mono"')}${f('seal_no', 'Seal No. *', 'required class="mono"')}
      ${f('container_temp_c', 'อุณหภูมิในตู้ °C', 'inputmode="decimal" class="mono"')}</div>
      <div class="fg-sec"><h3>รูปถ่าย (บังคับหน้าตู้และซีล)</h3><div class="row">${[['front', 'หน้าตู้'], ['seal', 'ซีล'], ['inside', 'ภายในตู้']].map(([k, t]) => `<label class="fg-switch"><input type="checkbox" data-photo="${k}"> ${t}</label>`).join('')}</div></div>
      ${sec(1)}</div>
    <div class="card"><h2>2. ตรวจเอกสารนำเข้าและฉลากภาษาไทย (OPRP-1)</h2>${sec(2)}
      <p class="muted" style="font-size:12px">ไม่ผ่านข้อ 2–5 → ติดป้าย Hold ทั้ง Lot และแจ้ง Head of Technical ทันที · ไม่ผ่านข้อ 1 หรือ 6 → Hold รอเอกสาร</p></div>
    <div class="card"><h2>3. รายการ Lot อายุคงเหลือ และเลขใบควบคุมพาเลท (OPRP-2)</h2><div class="fg-grid">
      ${f('product_name', 'รายการสินค้า *', 'required')}${f('product_code', 'รหัสสินค้า (ตรงกับ SKU ในข้อมูลหลัก)', 'class="mono"')}${f('lot_no', 'เลข Lot *', 'required class="mono"')}
      ${f('supplier', 'ผู้ผลิต *', 'required')}${f('mfd', 'MFD', 'type="date"')}${f('bbf', 'BBF', 'type="date"')}
      ${f('pallet_tags', 'เลขใบควบคุมพาเลท (ตั้งแต่–ถึง)', 'class="mono" placeholder="P001–P040"')}</div>
      <div id="fgshelf"></div></div>
    <div class="card"><h2>ขนาด Lot (สำหรับแผนการสุ่ม ส่วน ข)</h2><div class="fg-grid">
      <label>จำนวนซองต่อลัง *${stepper('packs_per_carton', 48, 1)}</label>
      <label>จำนวนลังทั้ง Lot *${stepper('total_cartons', 0, 0)}</label>
      <label>ลังต่อพาเลท *${stepper('cartons_per_pallet', 40, 1)}<div class="row" style="margin-top:6px">${R.CARTONS_PER_PALLET_PRESETS.map((n) => `<button type="button" class="fg-btn sm" data-cpp="${n}">${n}</button>`).join('')}</div></label>
    </div><div id="fgprev" class="fg-prev"></div></div>
    <div class="card"><h2>4. ตรวจนับและสภาพลัง</h2>
      <div class="fg-chk" id="fgcount"><div>จำนวนลังรวมเทียบ Packing List<div class="muted" style="font-size:12px">ไม่ตรง → แจ้งจัดซื้อ บันทึกส่วนต่าง</div></div>
        <div class="fg-pf"><button type="button" data-cnt="1">ตรง</button><button type="button" data-cnt="0">ไม่ตรง</button></div></div>
      <div class="fg-grid"><label>ส่วนต่าง (ลัง)<input name="count_diff" inputmode="numeric" class="mono"></label>
        <label>ลังเปียก / ฉีก / บุบ (ลัง)<input name="damaged_cartons" inputmode="numeric" class="mono" value="0"></label></div>
      <p class="muted" style="font-size:12px">ลังเสียหาย → แยกออก ติดป้าย Hold ตรวจทุกซองในลังนั้น (SOP-VPR-WH-01 ข้อ 7.4)</p>
      <label class="fg-switch"><input type="checkbox" id="fgstrict"> ตรวจแบบเข้มงวด</label>
      <div id="fgout"></div>
      <label>ความเห็น / ปัญหา<textarea name="container_note"></textarea></label></div>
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
function shelfNow(root) {
  const fd = formData($('#fgnew', root));
  return R.remainingLife(fd.mfd, fd.bbf, fd.received_on, NEW.minPct);
}
function renderShelf(root) {
  const el = $('#fgshelf', root); const sh = shelfNow(root);
  if (sh?.error) { el.innerHTML = `<div class="alert red">${esc(sh.error)}</div>`; return; }
  if (sh) {
    el.innerHTML = `<div class="alert ${sh.ok ? 'green' : 'red'}">Shelf life ${sh.months} เดือน (${sh.totalDays} วัน) · คงเหลือ <b>${sh.leftDays}</b> วัน (${sh.pct}%) · เกณฑ์ ≥ ${NEW.minPct}% = ${sh.minDays} วัน →
      <b>${sh.ok ? 'ผ่าน' : 'ไม่ถึงเกณฑ์ → Hold รอ Head of Technical ตัดสิน'}</b></div>`;
    return;
  }
  el.innerHTML = `<div class="fg-chk"><div>คงเหลือ ≥ ${NEW.minPct}% ของ Shelf life (ไม่มี MFD/BBF ให้ตรวจเอง)<div class="muted" style="font-size:12px">คงเหลือ (วัน) = BBF − วันรับ · ไม่ถึงเกณฑ์ → Hold</div></div>
    <div class="fg-pf"><button type="button" data-shelf="1" class="${NEW.shelfOk === true ? 'on' : ''}">ใช่</button><button type="button" data-shelf="0" class="${NEW.shelfOk === false ? 'on' : ''}">ไม่</button></div></div>`;
}
function renderOutcome(root) {
  const el = $('#fgout', root); const vals = R.CONTAINER_CHECKS.map((c) => NEW.checks[c.key]);
  const done = vals.filter((x) => x !== undefined).length;
  const sh = shelfNow(root) || (NEW.shelfOk === null ? null : NEW.shelfOk);
  if (done < vals.length || sh === null || sh?.error) { el.innerHTML = `<div class="muted">ตรวจแล้ว ${done}/${vals.length} ข้อ${sh === null ? ' · ยังไม่ได้ตรวจอายุคงเหลือ' : ''}</div>`; return; }
  let o; try { o = R.containerOutcome(NEW.checks, sh); } catch (e) { el.innerHTML = `<div class="muted">${esc(e.message)}</div>`; return; }
  el.innerHTML = o.hold ? `<div class="alert red">${chip('H')} ${esc(o.reason)} → Lot จะถูก Hold ทันที</div>`
    : o.strict ? `<div class="alert amber">${esc(o.strictReason)}</div>` : '<div class="alert green">สรุป: ผ่าน ลงสินค้าเข้า Q19 และสุ่มรายพาเลท (ส่วน ข)</div>';
}
PAGES['#/fg/new'].bind = (root) => {
  const form = $('#fgnew', root); if (!form) return;
  const refresh = () => { renderShelf(root); renderOutcome(root); };
  wireSteppers(form, () => renderPreview(root));
  $$('[data-cpp]', root).forEach((b) => (b.onclick = () => { $('[data-num="cartons_per_pallet"]', root).value = b.dataset.cpp; renderPreview(root); }));
  $$('[data-ck]', root).forEach((row) => $$('[data-ckv]', row).forEach((b) => (b.onclick = () => {
    NEW.checks[row.dataset.ck] = b.dataset.ckv === 'na' ? 'na' : b.dataset.ckv === '1';
    $$('[data-ckv]', row).forEach((x) => x.classList.toggle('on', x === b)); row.classList.toggle('bad', b.dataset.ckv === '0');
    renderOutcome(root);
  })));
  $$('[data-photo]', root).forEach((x) => (x.onchange = () => { NEW.photos[x.dataset.photo] = x.checked; }));
  $$('[data-cnt]', root).forEach((b) => (b.onclick = () => { NEW.countOk = b.dataset.cnt === '1'; $$('[data-cnt]', root).forEach((x) => x.classList.toggle('on', x === b)); }));
  $('#fgshelf', root).addEventListener('click', (e) => { const b = e.target.closest('[data-shelf]'); if (b) { NEW.shelfOk = b.dataset.shelf === '1'; refresh(); } });
  ['mfd', 'bbf', 'received_on'].forEach((n) => { form.elements[n].oninput = refresh; form.elements[n].onchange = refresh; });
  $('#fgstrict', root).onchange = (e) => { NEW.strict = e.target.checked; };
  renderPreview(root); refresh();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = formData(form);
    const info = { container_type: fd.container_type, arrived: fd.arrived, unload_start: fd.unload_start, unload_end: fd.unload_end, ci_no: fd.ci_no, po_no: fd.po_no,
      photos: NEW.photos, count_ok: NEW.countOk, count_diff: fd.count_diff, damaged_cartons: fd.damaged_cartons, pallet_tags: fd.pallet_tags };
    const body = { ...fd, ...newValues(root), checks: NEW.checks, strict_mode: NEW.strict, info, shelf_ok: NEW.shelfOk };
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
  try { CUR.containerLots = (await api(`/fg/lots?container=${encodeURIComponent(lot.container_no)}`)).lots; } catch { CUR.containerLots = [lot]; }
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
    banners.push(`<div class="fg-banner pc"><div>${chip('PC', true)}</div><div><b>ผล PC รอหัวหน้า QC ลงนาม</b><div>${esc(lot.result_reason || '')} · PC จาก Major = คัดเข้มงวด (สุ่มหลังคัดทุกตั้ง) · PC จาก Minor = คัดปกติ เน้นตำหนิที่พบ</div>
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
    <div class="row noprint" style="margin-bottom:10px"><span class="muted">พิมพ์ A4:</span>
      <button class="fg-btn sm" data-prt="a">FO-VPR-WH-01 ส่วน ก</button><button class="fg-btn sm" data-prt="b">FO-VPR-WH-01 ส่วน ข</button>
      <button class="fg-btn sm" data-prt="c">FO-VPR-WH-02</button></div>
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
function containerItems(checks) {
  const isNew = R.CONTAINER_CHECKS.some((c) => c.key in checks && !(c.key in R.LEGACY_CONTAINER_LABELS)) || 'tamper' in checks;
  return isNew ? R.CONTAINER_CHECKS.map((c) => ({ ...c, v: checks[c.key] }))
    : Object.entries(R.LEGACY_CONTAINER_LABELS).map(([key, label]) => ({ key, label, ref: '', v: checks[key] }));
}
function recvTab() {
  const { lot, pallets } = CUR;
  const checks = JSON.parse(lot.container_checks || '{}');
  const info = JSON.parse(lot.container_info || '{}'); const shelf = JSON.parse(lot.shelf_check || 'null');
  const ckHtml = containerItems(checks).map((c) => `<span class="fg-ck ${c.v === true || c.v === 'na' ? 'ok' : 'bad'}" title="${esc(c.label)}">${c.v === 'na' ? '–' : c.v ? '✔' : '✘'} ${esc(c.label)}</span>`).join('');
  const shelfTxt = shelf ? (shelf.manual ? `อายุคงเหลือ (ตรวจเอง): ${shelf.ok ? 'ผ่าน' : 'ไม่ถึงเกณฑ์'}` : `อายุคงเหลือ ${shelf.leftDays} วัน (${shelf.pct}%) เกณฑ์ ${shelf.minDays} วัน: ${shelf.ok ? 'ผ่าน' : 'ไม่ถึงเกณฑ์'}`) : '';
  const infoTxt = [info.container_type && `ตู้ ${info.container_type}`, info.ci_no && `CI/PI ${info.ci_no}`, info.po_no && `PO ${info.po_no}`,
    info.count_ok === false ? `จำนวนลังไม่ตรง Packing List ${info.count_diff ?? ''} ลัง` : info.count_ok ? 'จำนวนลังตรง Packing List' : '',
    info.damaged_cartons ? `ลังเสียหาย ${info.damaged_cartons} ลัง (แยก Hold ตรวจทุกซอง)` : '', shelfTxt].filter(Boolean).map(esc).join(' · ');
  const canRecord = isWorker() && !['rejected', 'released'].includes(lot.status);
  const rows = pallets.map((p) => `<tr class="${p.state === 'planned' && canRecord ? 'pick' : ''} ${PF.pid === p.id ? 'sel' : ''}" data-pal="${p.state === 'planned' ? p.id : ''}">
      <td class="mono">${p.pallet_no}</td><td>${esc(R.GROUP_NAME[p.sample_group])}</td><td class="mono">${p.cartons}</td><td>${esc(p.layer)} <span class="mono">×${p.cartons_to_pull}</span></td>
      <td class="mono">${p.plan_unopened}</td><td class="mono">${p.plan_opened}</td><td>${p.plan_taste ? '✔' : ''}${p.state === 'inspected' && p.plan_taste ? (p.tasted_ok === 1 ? ' ปกติ' : p.tasted_ok === 0 ? ' <b style="color:#B42B32">ผิดปกติ</b>' : ' ห้ามชิม') : ''}</td>
      <td>${p.state === 'inspected' ? findingsText(p.findings) : '<span class="fg-tag">รอสุ่ม</span>'}</td><td>${p.state === 'inspected' ? userName(p.inspected_by) : ''}</td></tr>`).join('');
  return `<div class="card"><h2 style="margin-top:0">ใบตรวจตู้ (ส่วน ก)</h2><div class="row">${ckHtml}</div>${infoTxt ? `<div style="margin-top:6px">${infoTxt}</div>` : ''}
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
    <p class="muted">1 ซองนับ 1 ครั้งตามตำหนิที่รุนแรงที่สุด · บันทึกแล้วแก้ไขไม่ได้ (WI-VPR-WH-01 ข้อ 5.7.3)</p>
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
  const sortForm = isWorker() && open && !startB.length ? `<form class="card" id="fgsf"><h2 style="margin-top:0">⑤ บันทึกการคัด 100% ที่ Q20/1 (FO-VPR-WH-02)</h2>
      <div class="alert amber">ตรวจ 7 จุด: ${R.SORT_CHECKPOINTS.join(' · ')}</div>
      <label>พาเลทที่ดึงมาคัด<select name="pallet_id" required><option value="">เลือกพาเลท</option>${pallets.map((p) => {
        const warn = JSON.parse(p.findings || '[]').length ? ' ⚠ พบตำหนิตอนสุ่ม' : '';
        return `<option value="${p.id}" ${left(p) <= 0 ? 'disabled' : ''}>พาเลท ${p.pallet_no} · เหลือ ${num(left(p))} ซอง${warn}</option>`; }).join('')}</select></label>
      <div class="fg-sec"><h3>ของคัดออก (รหัส × จำนวน)</h3><div class="row"><select id="fgrc">${R.DEFECTS.map((d) => `<option value="${d.code}">${d.code} ${esc(d.name)}</option>`).join('')}</select>
        <button type="button" class="fg-btn" id="fgrcadd">+ เพิ่มรหัส</button></div><div id="fgrclist"></div></div>
      <div class="fg-grid"><label>จำนวนซองที่ผ่าน${stepper('packs_pass', 0, 0)}</label><label>เริ่ม<input type="time" name="started"></label><label>เสร็จ<input type="time" name="finished"></label></div>
      <div class="muted" style="font-size:12px">พบ C (เชื้อรา สิ่งแปลกปลอม แมลง ซองบวม ผงรั่ว วันที่ผิด ฉลากไม่มี ผิดรายการ) → บันทึกแล้วระบบ Hold ทั้ง Lot ทันที หยุดคัด แจ้ง Head of Technical</div>
      <button class="fg-btn primary">บันทึกการคัด</button></form>`
    : startB.length && open ? `<div class="alert amber"><b>ยังเริ่มคัดไม่ได้:</b> ${startB.map(esc).join(' · ')}</div>` : '';
  const ps = CUR.postSort;
  const mineSorted = (pid) => sortRows.some((r) => r.pallet_id === pid && r.sorted_by === ME.id);
  const checkForm = isWorker() && open && ps.length ? `<form class="card" id="fgcf"><h2 style="margin-top:0">⑥ QC สุ่มตรวจหลังคัด (1 ตะกร้าต่อตั้ง · 1 พาเลท = 5 ตั้ง)</h2>
      <p class="muted">ผ่านเมื่อ C 0 · Ma 0 · Mi ≤ ${lot.strict_mode ? 1 : 2}${lot.strict_mode ? ' (เข้มงวด: สุ่มทุกตั้ง 1–5)' : ' · สุ่มตั้งที่ 1, 3, 5 ของทุกพาเลท'} · ผู้สุ่มต้องไม่ใช่ผู้คัดพาเลทนั้น · หยิบตะกร้าแบบไม่กำหนดตำแหน่งล่วงหน้า ตรวจทุกชิ้นแบบไม่เปิดซอง</p>
      <div class="fg-grid"><label>พาเลท<select name="pallet_id" required><option value="">เลือกพาเลท</option>${ps.map((x) => `<option value="${x.pallet_id}" ${mineSorted(x.pallet_id) ? 'disabled' : ''}>พาเลท ${x.pallet_no}${mineSorted(x.pallet_id) ? ' (คุณคัดเอง)' : x.done ? ' ✓ ครบ' : ''}</option>`).join('')}</select></label>
        <label>ตั้งที่${stepper('stack_no', 1, 1)}</label><label>C${stepper('critical', 0)}</label><label>Ma${stepper('major', 0)}</label><label>Mi${stepper('minor', 0)}</label></div>
      <button class="fg-btn primary">บันทึกผลสุ่มหลังคัด</button></form>` : '';
  const stackCell = (x) => `<span class="fg-ck ${x.todo ? (x.last ? 'bad' : '') : 'ok'}" title="${esc(x.todo || 'ผ่าน')}">ตั้ง ${x.stack}: ${x.todo ? esc(x.todo) : 'ผ่าน'}</span>`;
  const stacks = ps.map((x) => `<div class="fg-frow"><b class="mono">พาเลท ${x.pallet_no}</b> ${x.stacks.map(stackCell).join('')}${x.notes.map((n) => `<div class="alert amber">${esc(n)}</div>`).join('')}</div>`).join('') || '<div class="muted">ยังไม่มีพาเลทที่คัด</div>';
  const pno = (id) => pallets.find((p) => p.id === id)?.pallet_no;
  const latestOf = new Map(); for (const c of checks) latestOf.set(`${c.pallet_id}:${c.stack_no}`, c.id);
  const dispo = dispoCard();
  const blockers = CUR.releaseBlockers;
  return `${sortForm}
    <div class="card"><h2 style="margin-top:0">รายการคัด</h2>${tbl([['เวลา', (r) => fmtDT(r.created_at)], ['พาเลท', (r) => mono(pallets.find((p) => p.id === r.pallet_id)?.pallet_no)],
      ['คัด', (r) => mono(num(r.packs_in))], ['ผ่าน', (r) => mono(num(r.packs_pass))], ['คัดออก', (r) => `${mono(num(r.packs_reject))} ${findingsText(r.reject_codes)}`], ['ผู้คัด', (r) => userName(r.sorted_by)],
      ['เริ่ม–เสร็จ', (r) => mono([r.started, r.finished].filter(Boolean).join('–'))]], sortRows)}</div>
    ${checkForm}
    <div class="card"><h2 style="margin-top:0">ผลสุ่มหลังคัดรายพาเลท (WI-VPR-WH-02 ตาราง 3.1–3.2)</h2>${stacks}
      ${tbl([['เวลา', (r) => fmtDT(r.created_at)], ['พาเลท', (r) => (r.pallet_id ? mono(pno(r.pallet_id)) : '<small class="muted">ก่อนแยกรายพาเลท</small>')], ['ตั้ง', (r) => mono(r.stack_no)], ['C/Ma/Mi', (r) => mono(`${r.critical_count}/${r.major_count}/${r.minor_count}`)],
        ['ผล', (r) => (r.result === 'pass' ? '<span class="fg-ck ok">ผ่าน</span>' : '<span class="fg-ck bad">ไม่ผ่าน</span>') + (latestOf.get(`${r.pallet_id}:${r.stack_no}`) === r.id ? '' : ' <small class="muted">(ถูกแทนแล้ว)</small>')], ['ผู้สุ่ม', (r) => userName(r.checked_by)]], checks)}</div>
    ${dispo}
    <div class="card"><h2 style="margin-top:0">⑦ กระทบยอด</h2><div class="fg-recon">
      <div><small>ยอดรับ</small><b class="mono">${num(recon.received)}</b></div><div>− (</div><div><small>ผ่าน</small><b class="mono">${num(recon.pass)}</b></div><div>+</div>
      <div><small>คัดออก</small><b class="mono">${num(recon.reject)}</b></div><div>+</div><div><small>ตัวอย่าง (n เปิด)</small><b class="mono">${num(recon.sample)}</b></div><div>) =</div>
      <div class="${recon.diff === 0 ? 'ok' : 'bad'}"><small>ผลต่าง</small><b class="mono">${num(recon.diff)}</b></div></div></div>
    <div class="card"><h2 style="margin-top:0">⑧ หัวหน้า QC ลงนามปล่อยเข้า Q20</h2>
      ${lot.status === 'released' ? `<div class="alert green">${chip(lot.lot_result)} ปล่อยแล้วโดย ${userName(lot.released_by)} ${fmtDT(lot.released_at)}<br>${esc(lot.wms_note || '')}</div>`
        : `${blockers.length ? `<div class="alert red"><b>สิ่งที่ยังติดอยู่</b><ul>${blockers.map((b) => `<li>${esc(b)}</li>`).join('')}</ul></div>` : '<div class="alert green">ไม่มีข้อติดขัด พร้อมปล่อย</div>'}
          <button class="fg-btn primary" id="fgrel" ${blockers.length || !isSigner() ? 'disabled' : ''}>ลงนามปล่อยเข้า Q20</button>${isSigner() ? '' : ' <span class="muted">เฉพาะหัวหน้า QC ขึ้นไป</span>'}`}</div>`;
}
function dispoCard() {
  const { lot, recon, sortRows } = CUR;
  if (!sortRows.length || !recon.reject) return '';
  const d = lot.reject_dispo ? JSON.parse(lot.reject_dispo) : null;
  const byCode = Object.entries(CUR.rejectsByCode).map(([c, n]) => `${c}:${n}`).join(', ');
  const minor = Object.entries(CUR.rejectsByCode).filter(([c]) => R.DEFECT[c]?.sev === 'MINOR').reduce((a, [, n]) => a + n, 0);
  const show = d ? `<div class="fg-recon">${R.DISPO.map(([k, t]) => `<div><small>${t}</small><b class="mono">${num(d[k])}</b></div>`).join('')}<div><small>ผู้รับ</small><b>${esc(d.recipient || '-')}</b></div></div>
    <div class="muted">บันทึกโดย ${userName(lot.dispo_by)} ${fmtDT(lot.dispo_at)}${lot.dispo_approved_by ? ` · <b style="color:#1E7B3A">Head of Technical อนุมัติ</b> ${userName(lot.dispo_approved_by)} ${fmtDT(lot.dispo_approved_at)}` : ' · <b>รอ Head of Technical อนุมัติ</b>'}</div>` : '';
  const form = isSigner() && !lot.dispo_approved_by ? `<form id="fgdispo" class="fg-grid" style="margin-top:8px">${R.DISPO.map(([k, t]) => `<label>${t}<input name="${k}" inputmode="numeric" class="mono" value="${esc(d?.[k] ?? (k === 'destroy' ? recon.reject : 0))}"></label>`).join('')}
      <label>ผู้รับ (ตลาด/บริจาค)<input name="recipient" value="${esc(d?.recipient || '')}"></label><div><button class="fg-btn">${d ? 'แก้ไข' : 'บันทึก'}ปลายทาง</button></div></form>` : '';
  const appr = isHoT() && d && !lot.dispo_approved_by ? '<button class="fg-btn primary" id="fgdispoap">อนุมัติปลายทาง (Head of Technical)</button>' : '';
  return `<div class="card"><h2 style="margin-top:0">ปลายทางสินค้าคัดออก (ชิ้น)</h2>
    <p class="muted">คัดออกรวม <b class="mono">${num(recon.reject)}</b> · ${esc(byCode)} · ทำลาย/เคลมเป็นค่าเริ่มต้น · ตลาดรอง/บริจาค ได้เฉพาะ Minor ด้านรูปลักษณ์ (มี ${num(minor)} ชิ้น) ต้องมีฉลากไทยและวันที่ครบ และ Head of Technical อนุมัติ (SOP-VPR-WH-01 ข้อ 7.10)</p>
    ${show}${form}${appr}</div>`;
}
function histTab() {
  return `<div class="card"><h2 style="margin-top:0">ประวัติ (audit log — แก้ไขหรือลบไม่ได้)</h2>${tbl([['เวลา', (r) => mono(fmtDT(r.ts))], ['ผู้ทำ', (r) => esc(r.user_name)], ['การกระทำ', (r) => `<b>${esc(r.action)}</b>`],
    ['รายละเอียด', (r) => `<code class="fg-json">${esc(r.new_json || '')}</code>${r.reason ? `<div>${esc(r.reason)}</div>` : ''}`]], CUR.history)}</div>`;
}

const SORT = { codes: {} };
PAGES['#/fg/lot'].bind = (root) => {
  $$('[data-ft]', root).forEach((b) => (b.onclick = () => { sessionStorage.fgTab = b.dataset.ft; route(); }));
  $$('[data-prt]', root).forEach((b) => (b.onclick = () => printFg(b.dataset.prt)));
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
  if (spc) spc.onclick = async () => { const s = await sign(`ลงนามผล PC Lot ${CUR.lot.lot_no}`); if (s) act(() => api(`/fg/lots/${lotId}/sign-pc`, { body: s }), 'ลงนามผล PC แล้ว'); };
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
      const body = { pallet_id: Number(formData(sf).pallet_id), packs_pass: parseInt($('[data-num="packs_pass"]', sf).value, 10) || 0, started: formData(sf).started, finished: formData(sf).finished,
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
      act(() => api(`/fg/lots/${lotId}/sort-checks`, { body: { pallet_id: Number(formData(cf).pallet_id), stack_no: g('stack_no'), critical: g('critical'), major: g('major'), minor: g('minor') } }), 'บันทึกผลสุ่มหลังคัดแล้ว');
    };
  }
  const dp = $('#fgdispo', root);
  if (dp) dp.onsubmit = (e) => { e.preventDefault(); act(() => api(`/fg/lots/${lotId}/disposition`, { body: formData(dp) }), 'บันทึกปลายทางสินค้าคัดออกแล้ว'); };
  const dpa = $('#fgdispoap', root);
  if (dpa) dpa.onclick = async () => { const s = await sign(`อนุมัติปลายทางสินค้าคัดออก Lot ${CUR.lot.lot_no}`); if (s) act(() => api(`/fg/lots/${lotId}/disposition/approve`, { body: s }), 'อนุมัติปลายทางแล้ว'); };
  const rel = $('#fgrel', root);
  if (rel) rel.onclick = async () => { const s = await sign(`ลงนามปล่อย Lot ${CUR.lot.lot_no} เข้า Q20 และอัปเดตคลัง`); if (s) act(() => api(`/fg/lots/${lotId}/release`, { body: s }), 'ปล่อย Lot เข้า Q20 แล้ว'); };
};

// ---------- A4 prints: FO-VPR-WH-01 parts A/B, FO-VPR-WH-02 ----------
const WH01 = 'แบบฟอร์มการตรวจรับสินค้าสำเร็จรูปนำเข้า';
const WH02 = 'แบบฟอร์มบันทึกการคัดและตรวจสอบคุณภาพสินค้า';
const box = (on) => (on ? '☑' : '☐');
const nm = (id) => (id ? CUR.users?.[id] || `#${id}` : '');
const pfind = (f) => { const list = typeof f === 'string' ? JSON.parse(f || '[]') : f || []; return list.map((x) => `${x.code}×${x.qty}${x.mode === 'opened' ? ' เปิด' : ''}`).join(', '); };
function palletCounts(p) {
  const c = { uMa: 0, uMi: 0, oMa: 0, oMi: 0 }; const crit = [];
  for (const f of JSON.parse(p.findings || '[]')) {
    const sev = R.DEFECT[f.code]?.sev; const m = f.mode === 'opened' ? 'o' : 'u';
    if (sev === 'MAJOR') c[m + 'Ma'] += f.qty; else if (sev === 'MINOR') c[m + 'Mi'] += f.qty;
    else crit.push(`${sev === 'STAR' ? '*' : ''}${f.code}×${f.qty} ${f.mode === 'opened' ? 'เปิด' : 'ไม่เปิด'}`);
  }
  return { c, crit };
}
function printFg(part) {
  const { lot, pallets, ev, recon } = CUR;
  const checks = JSON.parse(lot.container_checks || '{}');
  const holdBy = lot.hold_decided_by ? [{ role: 'Head of Technical (กรณี Hold)', name: nm(lot.hold_decided_by), at: lot.hold_decided_at }] : [{ role: 'Head of Technical (กรณี Hold)' }];
  if (part === 'a') {
    // 1 sheet per container: section 3 lists every lot recorded with this container number
    const info = JSON.parse(lot.container_info || '{}');
    const items = containerItems(checks);
    const cell = (c) => `<td class="c">${box(c.v === true)}</td><td class="c">${box(c.v === false)}</td>`;
    const sec1 = items.filter((c) => c.sec === 1 || !c.sec);
    const sec2 = items.filter((c) => c.sec === 2);
    const lots = CUR.containerLots?.length ? CUR.containerLots : [lot];
    const lotRows = lots.map((l, i) => { const sh = JSON.parse(l.shelf_check || 'null'); const inf = JSON.parse(l.container_info || '{}');
      return `<tr><td class="c">${i + 1}</td><td>${esc(l.product_name)}<br><span class="small">Lot ${esc(l.lot_no)}</span></td><td class="c">${fmtDate(l.mfd)}</td><td class="c">${fmtDate(l.bbf)}</td>
        <td class="c">${sh && !sh.manual ? sh.months : ''}</td><td class="c">${sh && !sh.manual ? sh.leftDays : ''}</td><td class="c">${sh ? `${box(sh.ok)}ใช่ ${box(!sh.ok)}ไม่` : '☐ใช่ ☐ไม่'}</td>
        <td class="c">${num(l.total_cartons)}</td><td class="c">${l.packs_per_carton}</td><td class="c">${Math.ceil(l.total_cartons / l.cartons_per_pallet)}</td><td class="c">${esc(inf.pallet_tags || '')}</td></tr>`; }).join('');
    const holdAll = lots.length > 1 && lots.every((l) => l.status === 'hold' || l.hold_decision);
    const heldLots = lots.map((l, i) => (l.status === 'hold' || l.hold_decision ? i + 1 : null)).filter(Boolean);
    const ph = info.photos || {};
    const html = `<table><tr><td class="sec" colspan="6">1. ข้อมูลตู้คอนเทนเนอร์</td></tr>
      <tr><th>วันที่รับสินค้า</th><td>${fmtDate(info.received_on || lot.created_at)}</td><th>ตู้ถึง / เริ่มลง / ลงเสร็จ</th><td>${esc([info.arrived, info.unload_start, info.unload_end].map((x) => x || '…').join(' / '))}</td><th>ประเภทตู้</th><td>${R.CONTAINER_TYPES.map((t) => `${box(info.container_type === t)} ${t}`).join(' ')}</td></tr>
      <tr><th>Container No.</th><td>${esc(lot.container_no)}</td><th>CI / PI No.</th><td>${esc(info.ci_no || '')}</td><th>เลขที่ PO</th><td>${esc(info.po_no || '')}</td></tr>
      <tr><th>Seal No.</th><td>${esc(lot.seal_no)}</td><th>รูปถ่าย</th><td>${box(ph.front)} หน้าตู้ ${box(ph.seal)} ซีล ${box(ph.inside)} ภายในตู้</td><th>อุณหภูมิในตู้</th><td>${lot.container_temp_c != null ? lot.container_temp_c + ' °C' : '…… °C'}</td></tr></table>
      <table style="margin-top:4px"><tr><th style="width:5%">ที่</th><th>สภาพซีลและภายในตู้</th><th style="width:8%">ผ่าน</th><th style="width:8%">ไม่ผ่าน</th><th style="width:22%">ไม่ผ่าน →</th></tr>
      ${sec1.map((c, i) => `<tr><td class="c">${i + 1}</td><td>${esc(c.label)}</td>${cell(c)}<td>${c.fail === 'HOLD' ? 'Hold ทั้งตู้ แจ้ง Head of Technical' : c.fail ? 'ตรวจแบบเข้มงวด' : ''}</td></tr>`).join('')}</table>
      ${sec2.length ? `<table style="margin-top:8px"><tr><td class="sec" colspan="5">2. ตรวจเอกสารนำเข้าและฉลากภาษาไทย (OPRP-1)</td></tr>
      <tr><th style="width:5%">ที่</th><th>รายการตรวจ</th><th style="width:8%">ผ่าน</th><th style="width:8%">ไม่ผ่าน</th><th style="width:22%">รายการที่ไม่ผ่าน / หมายเหตุ</th></tr>
      ${sec2.map((c, i) => `<tr><td class="c">${i + 1}</td><td>${esc(c.label)}</td>${cell(c)}<td>${c.v === 'na' ? 'ไม่กำหนด' : ''}</td></tr>`).join('')}
      <tr><td colspan="5" class="small">ไม่ผ่านข้อ 2–5 → ติดป้าย Hold ทั้ง Lot และแจ้ง Head of Technical ทันที · ไม่ผ่านข้อ 1 หรือ 6 → Hold รอเอกสาร</td></tr></table>` : ''}
      <table style="margin-top:8px"><tr><td class="sec" colspan="11">3. รายการ Lot ในตู้ อายุคงเหลือ และเลขใบควบคุมพาเลท (OPRP-2)</td></tr>
      <tr><th>ที่</th><th>รายการสินค้า</th><th>MFD</th><th>BBF</th><th>Shelf life (เดือน)</th><th>คงเหลือ (วัน)</th><th>คงเหลือ ≥ 2/3</th><th>จำนวนลัง</th><th>ซอง/ลัง</th><th>จำนวนพาเลท</th><th>เลขใบควบคุมพาเลท</th></tr>
      ${lotRows}<tr><td colspan="11" class="small">คงเหลือ (วัน) = BBF − วันรับ · เกณฑ์ ≥ 2/3 ของ Shelf life (ค่าเสนอ รอยืนยันกับ 7-Eleven) · ไม่ถึงเกณฑ์ → Hold รอ Head of Technical ตัดสิน</td></tr></table>
      <table style="margin-top:8px"><tr><td class="sec" colspan="2">4. ตรวจนับและสภาพลัง</td></tr>
      <tr><td style="width:28%"><b>จำนวนลังรวมเทียบ Packing List</b></td><td>${box(info.count_ok === true)} ตรง &nbsp; ${box(info.count_ok === false)} ไม่ตรง ส่วนต่าง ${info.count_diff ?? '……'} ลัง (แจ้งจัดซื้อ)</td></tr>
      <tr><td><b>ลังเปียก / ฉีก / บุบ</b></td><td>${box(!info.damaged_cartons)} ไม่มี &nbsp; ${box(info.damaged_cartons > 0)} มี ${info.damaged_cartons || '……'} ลัง → แยกออก ติดป้าย Hold ตรวจทุกซองในลังนั้น</td></tr>
      <tr><td><b>สรุปผลการตรวจตู้</b></td><td>${box(!heldLots.length)} ผ่าน ลงสินค้าเข้า Q19 และสุ่มรายพาเลท (ส่วน ข) &nbsp; ${box(holdAll || (lots.length === 1 && heldLots.length))} Hold ทั้งตู้ &nbsp; ${box(lots.length > 1 && heldLots.length && !holdAll)} Hold เฉพาะ Lot ที่ ${lots.length > 1 && !holdAll ? heldLots.join(', ') : '……'}</td></tr>
      <tr><td><b>ความเห็น / ปัญหา</b></td><td style="height:36px">${esc(lots.map((l) => [l.hold_reason, l.strict_reason, l.container_note].filter(Boolean).join(' · ')).filter(Boolean).join(' | '))}</td></tr></table>`;
    return printDoc({ formCode: 'FO-VPR-WH-01', formName: WH01, subtitle: 'ส่วน ก – ใบตรวจตู้คอนเทนเนอร์และเอกสารนำเข้า (1 ใบ / 1 ตู้)', ref: 'WI-VPR-WH-01',
      html, signers: [{ role: 'พนักงาน QC (ผู้ตรวจ)', name: nm(lot.created_by), at: lot.created_at }, { role: 'หัวหน้า QC (ทบทวน)' }, ...holdBy] });
  }
  if (part === 'b') {
    const rows = pallets.map((p) => { const { c, crit } = palletCounts(p); const done = p.state === 'inspected';
      return `<tr><td class="c">${p.pallet_no}</td><td class="c">${esc(R.GROUP_NAME[p.sample_group].replace('กลุ่ม', ''))}</td><td class="c">${p.cartons}</td><td class="c">${esc(p.layer)} ×${p.cartons_to_pull}</td>
        <td class="c">${p.plan_unopened}</td><td class="c">${p.plan_opened}</td><td class="c">${p.plan_taste ? (done ? (p.tasted_ok === 1 ? '✓ ปกติ' : p.tasted_ok === 0 ? '✗ ผิดปกติ' : 'ห้ามชิม') : '✓') : ''}</td>
        ${['uMa', 'uMi', 'oMa', 'oMi'].map((k) => `<td class="c">${done ? c[k] : ''}</td>`).join('')}<td>${esc(crit.join(', '))}</td><td class="small">${done ? esc(nm(p.inspected_by)) : ''}</td></tr>`; }).join('');
    const tot = (k) => pallets.reduce((a, p) => a + (p.state === 'inspected' ? palletCounts(p).c[k] : 0), 0);
    const stars = ['C1', 'C2', 'C4', 'C8'].map((code) => { const gs = new Set(pallets.filter((p) => p.state === 'inspected' && JSON.parse(p.findings || '[]').some((f) => f.code === code)).map((p) => p.sample_group));
      return `<tr><td class="c"><b>${code}</b></td>${[1, 2, 3].map((g) => `<td class="c">${box(gs.has(g))}</td>`).join('')}<td class="c">${gs.size && [...new Set(pallets.map((p) => p.sample_group))].every((g) => gs.has(g)) ? '☑ Critical → Hold' : '☐ Critical'}</td></tr>`; }).join('');
    const html = `<table><tr><th>พาเลท</th><th>กลุ่ม</th><th>ลัง</th><th>ชั้นที่ดึง (ลัง)</th><th>n ไม่เปิด</th><th>n เปิด</th><th>ชิม</th><th>ไม่เปิด Ma</th><th>ไม่เปิด Mi</th><th>เปิด Ma</th><th>เปิด Mi</th><th>รหัส C / *C ที่พบ</th><th>QC</th></tr>
      ${rows}<tr><th colspan="4">รวมทั้ง Lot</th><th>${pallets.reduce((a, p) => a + p.plan_unopened, 0)}</th><th>${pallets.reduce((a, p) => a + p.plan_opened, 0)}</th><th>${pallets.filter((p) => p.plan_taste).length}</th>
      <th>${tot('uMa')}</th><th>${tot('uMi')}</th><th>${tot('oMa')}</th><th>${tot('oMi')}</th><th colspan="2"></th></tr></table>
      <h3>ติดตาม *Critical (C1 C2 C4 C8): ครบทุกกลุ่มที่มี = Critical → Hold</h3>
      <table style="width:70%"><tr><th>รหัส</th><th>กลุ่มแรก</th><th>กลุ่มกลาง</th><th>กลุ่มท้าย</th><th>ผล</th></tr>${stars}</table>
      <h3>ผลตัดสินทั้ง Lot (ตารางที่ 3)</h3>
      <table><tr><th></th><th>ไม่เปิด Ma</th><th>ไม่เปิด Mi</th><th>เปิด Ma</th><th>เปิด Mi</th><th>ผล</th></tr>
      <tr><td><b>พบ (รวม *C ที่นับเป็น Major)</b></td>${['uMa', 'uMi', 'oMa', 'oMi'].map((k) => `<td class="c">${ev.counts[k]}</td>`).join('')}<td rowspan="2" class="c" style="font-size:14px"><b>${esc(lot.lot_result || '–')}</b></td></tr>
      <tr><td><b>Re</b></td>${['uMa', 'uMi', 'oMa', 'oMi'].map((k) => `<td class="c">${ev.re[k]}</td>`).join('')}</tr>
      <tr><td colspan="6">${box(lot.lot_result === 'P')} P ผ่าน &nbsp; ${box(lot.lot_result === 'PC')} PC ผ่านแบบมีเงื่อนไข (คัดเข้มงวด) &nbsp; ${box(lot.lot_result === 'H')} H Hold &nbsp; ${box(lot.lot_result === 'R')} R ปฏิเสธ
        · ${esc(lot.hold_reason || lot.result_reason || '')}${lot.hold_decision_note ? ' · คำตัดสิน Head of Technical: ' + esc(lot.hold_decision_note) : ''}</td></tr>
      <tr><td><b>พาเลทที่ให้ทีมคัดเฝ้าระวัง</b></td><td colspan="5">${esc(pallets.filter((p) => JSON.parse(p.findings || '[]').length).map((p) => `P${p.pallet_no} (${pfind(p.findings)})`).join(' · ') || '-')}</td></tr></table>`;
    return printDoc({ formCode: 'FO-VPR-WH-01', formName: WH01, subtitle: 'ส่วน ข – แผนการสุ่มและผลรายพาเลท (1 แผ่น / Lot)', ref: 'WI-VPR-WH-01 ตารางที่ 2–3',
      header: { 'สินค้า / Lot': `${lot.product_name} / ${lot.lot_no}`, 'ตู้ / วันที่': `${lot.container_no} / ${fmtDate(lot.created_at)}`, 'จำนวนลัง': lot.total_cartons,
        'ซอง/ลัง': lot.packs_per_carton, 'ลัง/พาเลท': lot.cartons_per_pallet, 'ขนาด Lot': num(lot.total_cartons * lot.packs_per_carton),
        'พาเลท': pallets.length, 'n ไม่เปิด / เปิด': `${lot.n_unopened} / ${lot.n_opened}`, 'Re ไม่เปิด Ma/Mi · เปิด Ma/Mi': `${ev.re.uMa}/${ev.re.uMi} · ${ev.re.oMa}/${ev.re.oMi}` },
      html, signers: [{ role: 'พนักงาน QC (ผู้สุ่ม)', name: [...new Set(pallets.map((p) => nm(p.inspected_by)).filter(Boolean))].join(', ') },
        { role: 'หัวหน้า QC (ลงนามผล PC)', name: lot.result_signed_by && lot.hold_decision !== 'PC' ? nm(lot.result_signed_by) : '', at: lot.hold_decision !== 'PC' ? lot.result_signed_at : null }, ...holdBy] });
  }
  const ps = new Map(CUR.postSort.map((x) => [x.pallet_id, x]));
  const marks = (pid) => CUR.checks.filter((c) => c.pallet_id === pid).map((c) => (c.result === 'pass' ? '✓' : '✗')).join('');
  const redo = (pid) => { const x = ps.get(pid); if (!x) return ''; const f = x.stacks.filter((k) => k.fails); return f.map((k) => `${k.stack}${k.fails >= 2 ? ' → คัดใหม่' : ' สุ่มซ้ำ'}`).join(', ') + (x.whole ? ' · คัดใหม่ทั้งพาเลท' : ''); };
  const checkers = (pid) => [...new Set(CUR.checks.filter((c) => c.pallet_id === pid).map((c) => nm(c.checked_by)))].join(', ');
  const byPallet = pallets.map((p) => ({ p, rows: CUR.sortRows.filter((r) => r.pallet_id === p.id) })).filter((x) => x.rows.length);
  const rowsS = byPallet.map(({ p, rows }, i) => { const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
    const codes = {}; rows.forEach((r) => JSON.parse(r.reject_codes || '[]').forEach((x) => { codes[x.code] = (codes[x.code] || 0) + x.qty; }));
    return `<tr><td class="c">${i + 1}</td><td class="c">${p.pallet_no}</td><td class="r">${num(sum('packs_in'))}</td><td class="r">${num(sum('packs_pass'))}</td><td class="r">${num(sum('packs_reject'))}</td>
      <td class="c">${sum('packs_in') - sum('packs_pass') - sum('packs_reject')}</td><td>${esc(Object.entries(codes).map(([c, n]) => `${c}:${n}`).join(', '))}</td><td class="c">${marks(p.id)}</td><td class="small">${esc(redo(p.id))}</td>
      <td class="small">${esc([...new Set(rows.map((r) => nm(r.sorted_by)))].join(', '))}</td><td class="small">${esc(checkers(p.id))}</td><td class="small">${esc(rows[0].started || '')}</td><td class="small">${esc(rows[rows.length - 1].finished || '')}</td></tr>`; }).join('');
  const dsp = lot.reject_dispo ? JSON.parse(lot.reject_dispo) : null;
  const dSum = dsp ? R.DISPO.reduce((a, [k]) => a + (dsp[k] || 0), 0) : null;
  const focus = [...new Set(pallets.flatMap((p) => JSON.parse(p.findings || '[]').map((f) => f.code)))].join(', ');
  const html = `<table><tr><td class="sec" style="background:#fde2e2">พบ C (เชื้อรา สิ่งแปลกปลอม แมลง ซองบวม ผงรั่ว วันที่ผิด ฉลากไม่มี ผิดรายการ) → หยุดคัด ติด Hold ทั้ง Lot แจ้ง Head of Technical · ตรวจ 7 จุด: ${R.SORT_CHECKPOINTS.join(' · ')}</td></tr></table><br>
    <table><tr><th>ที่</th><th>เลขที่ใบควบคุมพาเลท</th><th>ดึงงานมา (ชิ้น)</th><th>ผ่าน (ชิ้น)</th><th>คัดออก (ชิ้น)</th><th>ผลต่าง (= 0)</th><th>รหัสตำหนิที่คัดออก</th><th>QC สุ่ม ตั้ง ${lot.strict_mode ? '1–5' : '1/3/5'} (✓/✗)</th><th>สุ่มซ้ำ/คัดใหม่ (ตั้งที่)</th><th>ผู้คัด</th><th>QC ผู้สุ่ม*</th><th>เริ่ม</th><th>เสร็จ</th></tr>
    ${rowsS || '<tr><td colspan="13" class="c muted">ยังไม่มีการคัด</td></tr>'}
    <tr><th colspan="2">รวม</th><th>${num(CUR.sortRows.reduce((a, r) => a + r.packs_in, 0))}</th><th>${num(recon.pass)}</th><th>${num(recon.reject)}</th><th>0</th><th colspan="7" class="small">* QC ผู้สุ่มต้องไม่ใช่ผู้คัดพาเลทนั้น · เกณฑ์ตะกร้า: C 0 · Ma 0 · Mi ≤ 2 (เข้มงวด ≤ 1, สุ่มทุกตั้ง)</th></tr></table>
    <table style="margin-top:8px"><tr><td class="sec" colspan="6">ปลายทางสินค้าคัดออก (ชิ้น) — ตลาดรอง/บริจาค ได้เฉพาะ Minor ด้านรูปลักษณ์</td></tr>
    <tr>${R.DISPO.map(([k, t]) => `<th>${t}</th><td class="c">${dsp ? num(dsp[k]) : ''}</td>`).join('')}</tr>
    <tr><th>รวมปลายทาง</th><td class="c">${dsp ? num(dSum) : ''}</td><th>ผลต่างกับคัดออก (= 0)</th><td class="c">${dsp ? num(recon.reject - dSum) : ''}</td><th>ผู้รับ (ตลาด/บริจาค)</th><td>${esc(dsp?.recipient || '')}</td></tr></table>
    <h3>กระทบยอด</h3>
    <table><tr><th>ยอดรับ (ลัง × ซอง/ลัง)</th><th>ผ่าน</th><th>คัดออก</th><th>ตัวอย่าง (n เปิด)</th><th>ผลต่าง (= 0)</th></tr>
    <tr><td class="c">${num(recon.received)}</td><td class="c">${num(recon.pass)}</td><td class="c">${num(recon.reject)}</td><td class="c">${num(recon.sample)}</td><td class="c"><b>${num(recon.diff)}</b></td></tr></table>
    <table style="margin-top:8px"><tr><td class="sec" colspan="2">ปล่อยสินค้า</td></tr>
    <tr><td colspan="2">${box(lot.status === 'released')} ปล่อยเข้าคลัง Q20 จำนวน <b>${lot.status === 'released' ? num(recon.pass) : '..................'}</b> ซอง (= รวมผ่าน) &nbsp;&nbsp; ${box(lot.status === 'hold')} Hold (เหตุผล) ${esc(lot.status === 'hold' ? lot.hold_reason || '' : '')}
      ${lot.wms_note ? `<br><span class="small">${esc(lot.wms_note)}</span>` : ''}</td></tr></table>`;
  printDoc({ landscape: true, formCode: 'FO-VPR-WH-02', formName: WH02, subtitle: 'ใบคัดและปล่อยสินค้า (1 แผ่น / 1 Lot · 1 บรรทัด / 1 พาเลท)', ref: 'WI-VPR-WH-02',
    header: { 'วันที่คัด': CUR.sortRows[0] ? fmtDate(CUR.sortRows[0].created_at) : '', 'ชื่อสินค้า': lot.product_name, 'Lot': lot.lot_no, 'Container': lot.container_no,
      'ประเภทงานคัด': lot.strict_mode ? '☐ ปกติ (P / PC จาก Mi)  ☑ เข้มงวด (PC จาก Ma / จาก H)' : '☑ ปกติ (P / PC จาก Mi)  ☐ เข้มงวด (PC จาก Ma / จาก H)', 'ตำหนิที่เน้น (จากส่วน ข)': focus || '-' },
    html, signers: [{ role: 'หัวหน้า QC (ลงนามปล่อย)', name: nm(lot.released_by), at: lot.released_at }, { role: 'คลัง (รับเข้า Q20 / WMS)' },
      { role: 'Head of Technical (อนุมัติปลายทาง)', name: nm(lot.dispo_approved_by), at: lot.dispo_approved_at }] });
}

// app.js/app2.js may already have rendered before this module loaded
if (ME && location.hash.startsWith('#/fg')) route();
