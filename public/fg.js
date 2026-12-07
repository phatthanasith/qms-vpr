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

// ---------- home: containers being received + lot lists ----------
const lotCard = (l, href = `#/fg/lot?id=${l.id}`) => `<a class="fg-lot" href="${href}">
      <div class="row space"><div class="row">${stPill(l.status)} ${chip(l.lot_result)} ${l.lot_result === 'PC' && !l.result_signed_by ? '<span class="fg-tag warn">รอลงนาม</span>' : ''} ${l.strict_mode ? '<span class="fg-tag strict">เข้มงวด</span>' : ''}</div>
      <span class="muted mono">${fmtDate(l.created_at)}</span></div>
      <div class="t">${esc(l.product_name)} ${l.product_code ? mono(l.product_code) : ''}</div>
      <div class="muted">Lot ${mono(l.lot_no)} · ตู้ ${mono(l.container_no)} · ${esc(l.supplier)}</div>
      <div class="muted">${l.pallet_count} พาเลท · รอสุ่ม <b class="mono">${l.pending_count}</b>${l.sorted_packs ? ` · คัดแล้ว <b class="mono">${num(l.sorted_packs)}</b> ซอง` : ''}</div></a>`;
// packs to sort in a lot = received − opened samples (list rows carry no pallet detail)
const lotToSort = (l) => l.total_cartons * l.packs_per_carton - l.n_opened;
const pbar = (pct, label = '') => `<div class="fg-prog"><div style="width:${Math.min(100, Math.max(0, pct))}%"></div><span>${label || pct + '%'}</span></div>`;
const contCard = (x) => {
  const st = x.lots.length ? x.lots.map((l) => `<span class="fg-mini">${stPill(l.status)} ${chip(l.lot_result)} <span class="mono">${esc(l.lot_no)}</span></span>`).join('') : '<span class="fg-tag warn">ยังไม่มีรายการ FG/Lot</span>';
  return `<a class="fg-lot" href="#/fg/container?id=${x.id}"><div class="row space"><div class="row"><b class="mono" style="font-size:16px">${esc(x.container_no)}</b>
      ${x.hold_reason ? chip('H') : ''} ${x.strict_mode ? '<span class="fg-tag strict">เข้มงวด</span>' : ''}</div><span class="muted mono">${fmtDate(x.received_on)}</span></div>
    <div class="muted">ซีล ${mono(x.seal_no)} · ${esc(x.supplier)} · ${x.lots.length} รายการ FG/Lot</div><div class="fg-minis">${st}</div></a>`;
};
PAGES['#/fg'] = async () => {
  const f = sessionStorage.fgFilter || 'open';
  const d = await api('/fg/lots?filter=' + (f === 'open' ? 'hold' : f));
  const conts = f === 'open' ? (await api('/fg/containers?filter=open')).containers : null;
  const s = d.summary;
  const card = (n, label, cls, href, attrs = '') => `<a class="fg-card ${cls}" href="${href}" ${attrs}><div class="n mono">${n}</div><div>${label}</div></a>`;
  const maxQ = Math.max(1, ...d.topDefects.map((x) => x.qty));
  const list = conts ? (conts.map(contCard).join('') || '<div class="card muted">ไม่มีตู้ที่ค้างอยู่</div>')
    : d.lots.map((l) => lotCard(l)).join('') || '<div class="card muted">ไม่มี Lot ในรายการนี้</div>';
  return `<div class="fgx"><div class="row space"><div><h1>ตรวจรับและคัดสินค้าสำเร็จรูป (FG) นำเข้า</h1>
      <div class="sub">ตรวจรับตู้ (ครั้งเดียวต่อตู้) → เพิ่ม FG/Lot → สุ่มรายพาเลททีละ Lot → คัด 100% รายวัน → ปล่อยทีละ Lot</div></div>
      ${isWorker() ? '<a class="fg-btn primary" href="#/fg/new">+ ตรวจรับตู้ใหม่</a>' : ''}</div>
    <div class="fg-cards">${card(s.hold, 'Hold รอตัดสิน', 'h', '#/fg', 'data-fgtab="hold"')}${card(s.pcUnsigned, 'PC รอลงนาม', 'pc', '#/fg')}${card(s.receiving, 'กำลังตรวจรับ / สุ่ม', 'r', '#/fg')}${card(s.sortQueue, 'รอคัด / กำลังคัด', 's', '#/fg/sort')}</div>
    <div class="fg-filter">${[['open', 'ตู้ที่ค้าง'], ['hold', 'Lot ที่ Hold'], ['released', 'ปล่อยแล้ว'], ['all', 'Lot ทั้งหมด']].map(([k, t]) => `<button class="${f === k ? 'on' : ''}" data-ff="${k}">${t}</button>`).join('')}</div>
    <div class="fg-home"><div class="fg-lots">${list}</div>
      <aside class="card"><h2 style="margin-top:0">ตำหนิที่พบบ่อย 90 วัน</h2>${d.topDefects.map((x) => `<div class="fg-bar"><span class="mono">${esc(x.code)}</span>
        <div class="b"><div class="${sevCls(x.code)}" style="width:${(x.qty / maxQ) * 100}%"></div></div><span class="mono">${x.qty}</span></div>`).join('') || '<div class="muted">ยังไม่มีข้อมูล</div>'}
        <p class="muted" style="font-size:12px">แดง = C (Critical) · เหลือง = M (Major) · เทา = m (Minor)</p></aside></div>
    <p class="muted" style="font-size:12px">บันทึกตรวจรับแบบเดิม (ก่อนใช้โมดูลนี้): <a href="#/receiving">ตรวจรับตู้/พาเลทเดิม</a> · <a href="#/sorting">ใบคัดเดิม</a></p></div>`;
};
PAGES['#/fg'].bind = (root) => {
  $$('[data-ff]', root).forEach((b) => (b.onclick = () => { sessionStorage.fgFilter = b.dataset.ff; route(); }));
};

// ---------- step 1: container check, once per container — FO-VPR-WH-01 part A sections 1, 2 (docs) and 4 ----------
const NEW = { checks: {}, strict: false, photos: {}, countOk: null };
const todayIso = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const ckRow = (c) => `<div class="fg-chk" data-ck="${c.key}"><div>${esc(c.label)}<div class="muted" style="font-size:12px">${esc(c.ref)} · ไม่ผ่าน → ${
  c.fail === 'HOLD' ? `<b style="color:#B42B32">Hold ${R.isItemCheck(c.key) ? 'Lot นี้' : 'ทุก Lot ในตู้'} แจ้ง Head of Technical</b>` : c.fail === 'DOCS' ? '<b style="color:#B42B32">Hold รอเอกสาร</b>' : 'ตรวจแบบเข้มงวด'}</div></div>
  <div class="fg-pf"><button type="button" data-ckv="1">ผ่าน</button><button type="button" data-ckv="0">ไม่ผ่าน</button>${c.na ? '<button type="button" data-ckv="na">ไม่กำหนด</button>' : ''}</div></div>`;
// pass/fail buttons of a check list held in state.checks
function wireChecks(root, state, after) {
  $$('[data-ck]', root).forEach((row) => $$('[data-ckv]', row).forEach((b) => (b.onclick = () => {
    state.checks[row.dataset.ck] = b.dataset.ckv === 'na' ? 'na' : b.dataset.ckv === '1';
    $$('[data-ckv]', row).forEach((x) => x.classList.toggle('on', x === b)); row.classList.toggle('bad', b.dataset.ckv === '0');
    after();
  })));
}
const fld = (name, label, attrs = '') => `<label>${label}<input name="${name}" ${attrs}></label>`;
PAGES['#/fg/new'] = async () => {
  if (!isWorker()) return '<div class="alert red">เฉพาะพนักงานควบคุมคุณภาพ หัวหน้า QC และ Head of Technical</div>';
  Object.assign(NEW, { checks: {}, strict: false, photos: {}, countOk: null });
  const only = (sec) => R.CONTAINER_ONLY_CHECKS.filter((c) => c.sec === sec).map(ckRow).join('');
  return `<div class="fgx"><a href="#/fg" class="muted">← ตู้ทั้งหมด</a><h1>① ตรวจรับตู้ใหม่ (FO-VPR-WH-01 ส่วน ก)</h1>
  <p class="muted">ตรวจตู้ครั้งเดียวต่อ 1 ตู้ · บันทึกแล้วจึงเพิ่มรายการ FG / Lot การผลิตในตู้ทีละรายการ (ฉลาก อย. สารก่อภูมิแพ้ ตรวจรายสินค้า · อายุคงเหลือตรวจราย Lot)</p>
  <form id="fgnew" class="fg-form" autocomplete="off">
    <div class="card"><h2>1. ข้อมูลตู้คอนเทนเนอร์</h2><div class="fg-grid">
      ${fld('received_on', 'วันที่รับสินค้า *', `type="date" required value="${todayIso()}"`)}${fld('arrived', 'ตู้ถึง (เวลา)', 'type="time"')}${fld('unload_start', 'เริ่มลง', 'type="time"')}${fld('unload_end', 'ลงเสร็จ', 'type="time"')}
      ${fld('container_no', 'Container No. *', 'required class="mono"')}
      <label>ประเภทตู้<select name="container_type"><option value=""></option>${R.CONTAINER_TYPES.map((t) => `<option>${t}</option>`).join('')}</select></label>
      ${fld('ci_no', 'CI / PI No.', 'class="mono"')}${fld('po_no', 'เลขที่ PO', 'class="mono"')}${fld('seal_no', 'Seal No. *', 'required class="mono"')}
      ${fld('supplier', 'ผู้ผลิต / ผู้ส่งออก *', 'required')}${fld('container_temp_c', 'อุณหภูมิในตู้ °C', 'inputmode="decimal" class="mono"')}</div>
      <div class="fg-sec"><h3>รูปถ่าย (บังคับหน้าตู้และซีล)</h3><div class="row">${[['front', 'หน้าตู้'], ['seal', 'ซีล'], ['inside', 'ภายในตู้']].map(([k, t]) => `<label class="fg-switch"><input type="checkbox" data-cphoto="${k}"> ${t}</label>`).join('')}</div></div>
      ${only(1)}</div>
    <div class="card"><h2>2. เอกสารนำเข้าของทั้งตู้</h2>${only(2)}
      <p class="muted" style="font-size:12px">ใบอนุญาต/อย. ฉลากไทย สารก่อภูมิแพ้ และ COA ตรวจตอนเพิ่มรายการ FG/Lot แต่ละรายการ</p></div>
    <div class="card"><h2>4. ตรวจนับและสภาพลัง (ทั้งตู้)</h2>
      <div class="fg-chk" id="fgcount"><div>จำนวนลังรวมเทียบ Packing List<div class="muted" style="font-size:12px">ไม่ตรง → แจ้งจัดซื้อ บันทึกส่วนต่าง</div></div>
        <div class="fg-pf"><button type="button" data-cnt="1">ตรง</button><button type="button" data-cnt="0">ไม่ตรง</button></div></div>
      <div class="fg-grid"><label>ส่วนต่าง (ลัง)<input name="count_diff" inputmode="numeric" class="mono"></label>
        <label>ลังเปียก / ฉีก / บุบ (ลัง)<input name="damaged_cartons" inputmode="numeric" class="mono" value="0"></label></div>
      <p class="muted" style="font-size:12px">ลังเสียหาย → แยกออก ติดป้าย Hold ตรวจทุกซองในลังนั้น (SOP-VPR-WH-01 ข้อ 7.4)</p>
      <label class="fg-switch"><input type="checkbox" id="fgstrict"> ตรวจแบบเข้มงวดทั้งตู้</label>
      <div id="fgout"></div>
      <label>ความเห็น / ปัญหา<textarea name="container_note"></textarea></label></div>
    <button class="fg-btn primary wide">บันทึกใบตรวจตู้ แล้วเพิ่มรายการ FG / Lot</button></form></div>`;
};
PAGES['#/fg/new'].bind = (root) => {
  const form = $('#fgnew', root); if (!form) return;
  const out = () => {
    const el = $('#fgout', root); const n = R.CONTAINER_ONLY_CHECKS.length;
    const done = R.CONTAINER_ONLY_CHECKS.filter((c) => NEW.checks[c.key] !== undefined).length;
    if (done < n) { el.innerHTML = `<div class="muted">ตรวจแล้ว ${done}/${n} ข้อ</div>`; return; }
    const o = R.containerOnlyOutcome(NEW.checks);
    el.innerHTML = o.hold ? `<div class="alert red">${chip('H')} ${esc(o.reason)} → ทุก Lot ในตู้จะถูก Hold</div>`
      : o.strict ? `<div class="alert amber">${esc(o.strictReason)}</div>` : '<div class="alert green">ตู้ผ่าน ลงสินค้าเข้า Q19 แล้วเพิ่มรายการ FG / Lot</div>';
  };
  wireChecks(root, NEW, out);
  $$('[data-cphoto]', root).forEach((x) => (x.onchange = () => { NEW.photos[x.dataset.cphoto] = x.checked; }));
  $$('[data-cnt]', root).forEach((b) => (b.onclick = () => { NEW.countOk = b.dataset.cnt === '1'; $$('[data-cnt]', root).forEach((x) => x.classList.toggle('on', x === b)); }));
  $('#fgstrict', root).onchange = (e) => { NEW.strict = e.target.checked; };
  out();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = formData(form);
    const info = { container_type: fd.container_type, arrived: fd.arrived, unload_start: fd.unload_start, unload_end: fd.unload_end, ci_no: fd.ci_no, po_no: fd.po_no,
      photos: NEW.photos, count_ok: NEW.countOk, count_diff: fd.count_diff, damaged_cartons: fd.damaged_cartons };
    try {
      const r = await api('/fg/containers', { body: { ...fd, checks: NEW.checks, strict_mode: NEW.strict, info } });
      toast(`บันทึกใบตรวจตู้ ${r.container.container_no} แล้ว เพิ่มรายการ FG / Lot ต่อได้เลย`); location.hash = `#/fg/container?id=${r.container.id}`;
    } catch (err) { toast(err.message, true); }
  };
};

// ---------- container page: header + FG/Lot lines + add-lot form (part A sections 2-3, plan of part B) ----------
let CONT = null;
const ADD = { checks: {}, strict: false, shelfOk: null, minPct: R.DEFAULT_MIN_REMAINING_PCT, open: false };
function contHeader(cont, users = {}) {
  const ck = R.CONTAINER_ONLY_CHECKS.map((c) => { const v = cont.checks[c.key]; return `<span class="fg-ck ${v === true ? 'ok' : 'bad'}" title="${esc(c.label)}">${v ? '✔' : '✘'} ${esc(c.label)}</span>`; }).join('');
  const i = cont.info || {};
  const infoTxt = [i.container_type && `ตู้ ${i.container_type}`, i.ci_no && `CI/PI ${i.ci_no}`, i.po_no && `PO ${i.po_no}`,
    i.count_ok === false ? `จำนวนลังไม่ตรง Packing List ${i.count_diff ?? ''} ลัง` : i.count_ok ? 'จำนวนลังตรง Packing List' : '',
    i.damaged_cartons ? `ลังเสียหาย ${i.damaged_cartons} ลัง (แยก Hold ตรวจทุกซอง)` : ''].filter(Boolean).map(esc).join(' · ');
  return `<div class="card"><h2 style="margin-top:0">ใบตรวจตู้ ${mono(cont.container_no)} (ส่วน ก ข้อ 1, 2, 4)</h2>
    <div class="fg-meta">ซีล ${mono(cont.seal_no)} · ${esc(cont.supplier)} · รับ ${mono(fmtDate(cont.received_on))} · อุณหภูมิ ${cont.temp_c ?? '-'} °C</div>
    <div class="row" style="margin-top:6px">${ck}</div>${infoTxt ? `<div style="margin-top:6px">${infoTxt}</div>` : ''}
    ${cont.hold_reason ? `<div class="alert red" style="margin-top:6px">${chip('H')} ${esc(cont.hold_reason)} → ทุก Lot ในตู้ถูก Hold</div>` : ''}
    ${cont.strict_reason ? `<div class="alert amber" style="margin-top:6px">${esc(cont.strict_reason)}</div>` : ''}
    <div class="muted" style="margin-top:6px">${esc(cont.note || '')} บันทึกโดย ${esc(users[cont.created_by] || '')} ${fmtDT(cont.created_at)}</div></div>`;
}
PAGES['#/fg/container'] = async () => {
  await loadSkus();
  const id = lotIdFromHash();
  CONT = await api(`/fg/containers/${id}`);
  if (ADD.cid !== id) Object.assign(ADD, { cid: id, checks: {}, strict: false, shelfOk: null, open: !CONT.lots.length });
  try { ADD.minPct = (await api('/fg/config')).minRemainingPct; } catch { /* default */ }
  const { container: cont, lots } = CONT;
  const canAdd = isWorker();
  const lotsHtml = lots.map((l) => lotCard(l)).join('') || '<div class="card muted">ยังไม่มีรายการ FG / Lot ในตู้นี้</div>';
  const totalCartons = lots.reduce((a, l) => a + l.total_cartons, 0);
  return `<div class="fgx"><a href="#/fg" class="muted">← ตู้ทั้งหมด</a>
    <div class="row space"><h1>ตู้ ${mono(cont.container_no)}</h1><div class="row noprint"><span class="muted">พิมพ์ A4:</span><button class="fg-btn sm" id="fgprta">FO-VPR-WH-01 ส่วน ก (ทั้งตู้)</button></div></div>
    ${contHeader(cont, CONT.users || {})}
    <div class="card"><div class="row space"><h2 style="margin:0">3. รายการ FG / Lot ในตู้ (${lots.length} รายการ · ${num(totalCartons)} ลัง)</h2>
      ${canAdd && !ADD.open ? '<button class="fg-btn primary" id="fgaddopen">+ เพิ่มรายการ FG / Lot</button>' : ''}</div>
      <div class="fg-lots" style="margin-top:10px">${lotsHtml}</div></div>
    ${canAdd && ADD.open ? addLotForm(cont) : ''}</div>`;
};
function addLotForm(cont) {
  return `<form id="fgadd" class="fg-form" autocomplete="off">
    <div class="card"><h2>เพิ่มรายการ FG / Lot การผลิต</h2>
      <p class="muted">1 รายการ = 1 สินค้า × 1 Lot การผลิต · สินค้าเดียวกันหลาย Lot ให้เพิ่มทีละ Lot · แต่ละ Lot มีแผนการสุ่ม (ส่วน ข) ผลตัดสิน และการปล่อยของตัวเอง</p>
      <div class="fg-grid">
      <label class="fg-sugwrap">รายการสินค้า * <small class="muted">พิมพ์ชื่อ หรือรหัส แล้วเลือก</small><input name="product_name" required autocomplete="off" placeholder="เช่น เค้กโรล หรือ 1IUMB06010"></label>
      <label class="fg-sugwrap">รหัสสินค้า (Item code)<input name="product_code" class="mono" autocomplete="off" placeholder="เติมให้เมื่อเลือกชื่อ"></label>${fld('lot_no', 'เลข Lot *', 'required class="mono"')}
      <div class="muted" data-skuinfo style="grid-column:1/-1;font-size:13px"></div>${skuLists()}
      ${fld('supplier', 'ผู้ผลิต', `value="${esc(cont.supplier)}"`)}${fld('mfd', 'MFD', 'type="date"')}${fld('bbf', 'BBF', 'type="date"')}
      ${fld('pallet_tags', 'เลขใบควบคุมพาเลท (ตั้งแต่–ถึง)', 'class="mono" placeholder="P001–P040"')}</div>
      <div id="fgshelf"></div></div>
    <div class="card"><h2>2. ฉลากภาษาไทยและเอกสารของสินค้านี้ (OPRP-1)</h2>${R.ITEM_CHECKS.map(ckRow).join('')}</div>
    <div class="card"><h2>ขนาด Lot (สำหรับแผนการสุ่ม ส่วน ข)</h2><div class="fg-grid">
      <label>จำนวนซองต่อลัง *${stepper('packs_per_carton', 48, 1)}</label>
      <label>จำนวนลังทั้ง Lot *${stepper('total_cartons', 0, 0)}</label>
      <label>ลังต่อพาเลท *${stepper('cartons_per_pallet', 40, 1)}<div class="row" style="margin-top:6px">${R.CARTONS_PER_PALLET_PRESETS.map((n) => `<button type="button" class="fg-btn sm" data-cpp="${n}">${n}</button>`).join('')}</div></label>
    </div><div id="fgprev" class="fg-prev"></div>
      <label class="fg-switch"><input type="checkbox" id="fgstrict" ${cont.strict_mode ? 'checked disabled' : ''}> ตรวจแบบเข้มงวด${cont.strict_mode ? ' (ตามผลตรวจตู้)' : ''}</label>
      <div id="fgout"></div><label>หมายเหตุ<textarea name="lot_note"></textarea></label></div>
    <div class="row"><button class="fg-btn primary">บันทึกรายการ และสร้างแผนการสุ่ม</button>${CONT.lots.length ? '<button type="button" class="fg-btn" id="fgaddcancel">ยกเลิก</button>' : ''}</div></form>`;
}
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
  const fd = formData($('#fgadd', root));
  return R.remainingLife(fd.mfd, fd.bbf, CONT.container.received_on, ADD.minPct);
}
function renderShelf(root) {
  const el = $('#fgshelf', root); const sh = shelfNow(root);
  if (sh?.error) { el.innerHTML = `<div class="alert red">${esc(sh.error)}</div>`; return; }
  if (sh) {
    el.innerHTML = `<div class="alert ${sh.ok ? 'green' : 'red'}">Shelf life ${sh.months} เดือน (${sh.totalDays} วัน) · คงเหลือ ณ วันรับตู้ <b>${sh.leftDays}</b> วัน (${sh.pct}%) · เกณฑ์ ≥ ${ADD.minPct}% = ${sh.minDays} วัน →
      <b>${sh.ok ? 'ผ่าน' : 'ไม่ถึงเกณฑ์ → Hold Lot นี้ รอ Head of Technical ตัดสิน'}</b></div>`;
    return;
  }
  el.innerHTML = `<div class="fg-chk"><div>คงเหลือ ≥ ${ADD.minPct}% ของ Shelf life (ไม่มี MFD/BBF ให้ตรวจเอง)<div class="muted" style="font-size:12px">คงเหลือ (วัน) = BBF − วันรับ · ไม่ถึงเกณฑ์ → Hold</div></div>
    <div class="fg-pf"><button type="button" data-shelf="1" class="${ADD.shelfOk === true ? 'on' : ''}">ใช่</button><button type="button" data-shelf="0" class="${ADD.shelfOk === false ? 'on' : ''}">ไม่</button></div></div>`;
}
function renderOutcome(root) {
  const el = $('#fgout', root); const vals = R.ITEM_CHECKS.map((c) => ADD.checks[c.key]);
  const done = vals.filter((x) => x !== undefined).length;
  const sh = shelfNow(root) || (ADD.shelfOk === null ? null : ADD.shelfOk);
  if (done < vals.length || sh === null || sh?.error) { el.innerHTML = `<div class="muted">ตรวจแล้ว ${done}/${vals.length} ข้อ${sh === null ? ' · ยังไม่ได้ตรวจอายุคงเหลือ' : ''}</div>`; return; }
  let o; try { o = R.containerOutcome({ ...CONT.container.checks, ...ADD.checks }, sh); } catch (e) { el.innerHTML = `<div class="muted">${esc(e.message)}</div>`; return; }
  el.innerHTML = o.hold ? `<div class="alert red">${chip('H')} ${esc(o.reason)} → Lot นี้จะถูก Hold ทันที</div>`
    : o.strict ? `<div class="alert amber">${esc(o.strictReason)}</div>` : '<div class="alert green">สรุป: ผ่าน สุ่มรายพาเลท (ส่วน ข) ได้เลย</div>';
}
PAGES['#/fg/container'].bind = (root) => {
  const addF = $('#fgadd', root); if (addF) wireSkuPicker(addF);
  $('#fgprta', root).onclick = () => printContainerA(CONT.container, CONT.lots, CONT.users || {});
  const op = $('#fgaddopen', root); if (op) op.onclick = () => { ADD.open = true; route().then(() => $('#fgadd')?.scrollIntoView({ behavior: 'smooth' })); };
  const form = $('#fgadd', root); if (!form) return;
  const cancel = $('#fgaddcancel', root); if (cancel) cancel.onclick = () => { ADD.open = false; route(); };
  const refresh = () => { renderShelf(root); renderOutcome(root); };
  wireSteppers(form, () => renderPreview(root));
  $$('[data-cpp]', root).forEach((b) => (b.onclick = () => { $('[data-num="cartons_per_pallet"]', root).value = b.dataset.cpp; renderPreview(root); }));
  wireChecks(form, ADD, () => renderOutcome(root));
  $('#fgshelf', root).addEventListener('click', (e) => { const b = e.target.closest('[data-shelf]'); if (b) { ADD.shelfOk = b.dataset.shelf === '1'; refresh(); } });
  ['mfd', 'bbf'].forEach((n) => { form.elements[n].oninput = refresh; form.elements[n].onchange = refresh; });
  $('#fgstrict', root).onchange = (e) => { ADD.strict = e.target.checked; };
  renderPreview(root); refresh();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = formData(form);
    const body = { ...fd, ...newValues(root), checks: ADD.checks, strict_mode: ADD.strict, shelf_ok: ADD.shelfOk };
    try {
      const r = await api(`/fg/containers/${CONT.container.id}/lots`, { body });
      toast(`เพิ่ม ${r.lot.product_name} Lot ${r.lot.lot_no} และแผนการสุ่ม ${r.pallets.length} พาเลทแล้ว`);
      Object.assign(ADD, { checks: {}, strict: false, shelfOk: null, open: false }); route();
    } catch (err) { toast(err.message, true); }
  };
};

// ---------- lot detail ----------
let CUR = null; // last loaded lot view
const PF = { pid: null, unopened: {}, opened: {}, tasted: null, note: '' };
const userName = (id) => (id ? esc(CUR.users?.[id] || `#${id}`) : '');

async function loadLot() {
  const id = lotIdFromHash();
  CUR = await api(`/fg/lots/${id}`);
  const { lot } = CUR;
  const q = lot.container_id ? `container_id=${lot.container_id}` : `container=${encodeURIComponent(lot.container_no)}`;
  try { CUR.containerLots = (await api(`/fg/lots?${q}`)).lots; } catch { CUR.containerLots = [lot]; }
  if (PF.lot !== id) Object.assign(PF, { lot: id, pid: null, unopened: {}, opened: {}, tasted: null, note: '' });
  return lot;
}
const inSortStage = (lot) => lot.status === 'sorting' || lot.status === 'released' || CUR.sortRows.length > 0
  || (lot.status === 'receiving' && !CUR.sortBlockers.length);
function lotHead(back) {
  const { lot } = CUR;
  const banners = [];
  if (lot.status === 'hold') {
    banners.push(`<div class="fg-banner hold"><div>${chip('H', true)}</div><div><b>Lot ถูก Hold</b><div>${esc(lot.hold_reason || '')}</div>
      ${isHoT() ? `<form id="fghd" class="fg-hd"><div class="fg-pf"><button type="button" data-hd="PC">ตัดสิน PC (คัดเข้มงวด)</button><button type="button" data-hd="R">ตัดสิน R (ปฏิเสธ)</button></div>
        <label>เหตุผลการตัดสิน (บังคับ)<textarea name="note" required></textarea></label><button class="fg-btn primary">ลงนามตัดสิน</button></form>`
        : '<div class="muted">รอ Head of Technical ตัดสิน (ผู้มีอำนาจปล่อย Hold เพียงผู้เดียว)</div>'}</div></div>`);
  }
  if (lot.lot_result === 'PC' && !lot.result_signed_by && lot.status !== 'hold') {
    banners.push(`<div class="fg-banner pc"><div>${chip('PC', true)}</div><div><b>ผล PC รอหัวหน้า QC ลงนาม</b><div>${esc(lot.result_reason || '')} · PC จาก Major = คัดเข้มงวด (สุ่มหลังคัดทุกตั้ง) · PC จาก Minor = คัดปกติ เน้นตำหนิที่พบ</div>
      ${isSigner() ? '<button class="fg-btn primary" id="fgsignpc">ลงนามผล PC</button>' : '<div class="muted">พนักงานควบคุมคุณภาพ ลงนามไม่ได้</div>'}</div></div>`);
  }
  const ev = CUR.ev; const pg = CUR.progress;
  return `${back}
    <div class="fg-head card"><div><h1>${esc(lot.product_name)} ${lot.product_code ? mono(lot.product_code) : ''}</h1>
      <div class="fg-meta">Lot ${mono(lot.lot_no)} · ตู้ ${lot.container_id ? `<a href="#/fg/container?id=${lot.container_id}">${mono(lot.container_no)}</a>` : mono(lot.container_no)} · ซีล ${mono(lot.seal_no)} · ${esc(lot.supplier)}<br>
      MFD ${mono(fmtDate(lot.mfd) || '-')} · BBF ${mono(fmtDate(lot.bbf) || '-')} · ${mono(lot.total_cartons)} ลัง × ${mono(lot.packs_per_carton)} ซอง = <b class="mono">${num(lot.total_cartons * lot.packs_per_carton)}</b> ซอง · ${CUR.pallets.length} พาเลท</div></div>
      <div class="fg-result">${lot.lot_result ? chip(lot.lot_result, true) : '<span class="fg-chip big none">–</span>'}<div>${stPill(lot.status)}
        ${lot.strict_mode ? '<span class="fg-tag strict">เข้มงวด</span>' : ''}<div class="muted" style="font-size:12px">สุ่มแล้ว ${ev.inspected}/${ev.total} พาเลท${pg.sorted ? ` · คัดแล้ว ${pg.pct}%` : ''}</div>
        ${lot.status === 'released' ? `<div style="font-size:12px">ปล่อยโดย ${userName(lot.released_by)} ${fmtDT(lot.released_at)}</div>` : ''}</div></div></div>
    <div class="row noprint" style="margin-bottom:10px"><span class="muted">พิมพ์ A4:</span>
      <button class="fg-btn sm" data-prt="a">FO-VPR-WH-01 ส่วน ก</button><button class="fg-btn sm" data-prt="b">FO-VPR-WH-01 ส่วน ข</button>
      <button class="fg-btn sm" data-prt="c">FO-VPR-WH-02</button></div>
    ${banners.join('')}`;
}
// receiving side of one lot: part B sampling + history
PAGES['#/fg/lot'] = async () => {
  const lot = await loadLot();
  const tab = sessionStorage.fgTab === 'hist' ? 'hist' : 'recv';
  const back = lot.container_id ? `<a href="#/fg/container?id=${lot.container_id}" class="muted">← ตู้ ${esc(lot.container_no)}</a>` : '<a href="#/fg" class="muted">← ตู้ทั้งหมด</a>';
  const toSort = inSortStage(lot) && lot.status !== 'rejected'
    ? `<a class="fg-btn primary" href="#/fg/sort/lot?id=${lot.id}">✂ ${lot.status === 'released' ? 'ดูบันทึกคัดและปล่อย' : 'ไปหน้าคัด 100% / ปล่อย Lot นี้'}</a>` : '';
  return `<div class="fgx">${lotHead(back)}
    <div class="fg-filter">${[['recv', '①–④ ตรวจรับและสุ่ม'], ['hist', 'ประวัติ']].map(([k, t]) => `<button class="${tab === k ? 'on' : ''}" data-ft="${k}">${t}</button>`).join('')}
      <span class="sp"></span>${toSort}</div>
    <div id="fgtab">${tab === 'hist' ? histTab() : recvTab()}</div></div>`;
};

// ---------- 100% sorting module (Q20/1): queue of lots ready to sort, multi-day sessions per lot ----------
function progressCard() {
  const pg = CUR.progress; const today = R.workDate(new Date().toISOString());
  const stTh = { wait: '<span class="fg-tag">รอคัด</span>', doing: '<span class="fg-tag warn">กำลังคัด</span>', done: '<span class="fg-tag ok">คัดครบ</span>' };
  const pal = pg.pallets.map((p) => `<tr><td class="mono">${p.pallet_no}</td><td>${stTh[p.state]}</td><td class="mono">${num(p.sorted)} / ${num(p.toSort)}</td>
    <td class="mono">${num(p.left)}</td><td class="mono">${num(p.pass)}</td><td class="mono">${num(p.reject)}</td></tr>`).join('');
  const days = pg.daily.map((x, i) => `<tr class="${x.date === today ? 'sel' : ''}"><td class="mono">${fmtDate(x.date)}<br><small class="muted">วันที่ ${i + 1}${x.date === today ? ' · วันนี้' : ''}</small></td><td class="mono">${num(x.packs_in)}</td>
    <td class="mono"><b>${num(x.cumulative)}</b><br><small class="muted">${pg.total ? Math.round((x.cumulative / pg.total) * 1000) / 10 : 0}%</small></td><td class="mono">${num(x.pass)}</td><td class="mono">${num(x.reject)}</td><td class="mono">${x.pallets}</td><td class="mono">${x.rows}</td></tr>`).join('');
  return `<div class="card"><h2 style="margin-top:0">ความคืบหน้าการคัด</h2>
    ${pbar(pg.pct, `คัดแล้ว ${num(pg.sorted)} / ${num(pg.total)} ซอง (${pg.pct}%) · เหลือ ${num(pg.left)} · พาเลทครบ ${pg.palletsDone}/${pg.pallets.length}`)}
    <div class="fg-two"><div><h3>รายพาเลท</h3><div class="tbl"><table><thead><tr><th>พาเลท</th><th>สถานะ</th><th>คัดแล้ว / ต้องคัด</th><th>เหลือ</th><th>ผ่าน</th><th>คัดออก</th></tr></thead><tbody>${pal}</tbody></table></div>
      <p class="muted" style="font-size:12px">ต้องคัด = ลัง × ซอง/ลัง − ซองที่เปิดตอนสุ่ม · พาเลทที่ค้างข้ามคืนให้ติดป้ายสถานะ (รอคัด / กำลังคัด / คัดแล้ว) ที่พาเลท</p></div>
    <div><h3>สรุปรายวัน (ยอดสะสม)</h3>${days ? `<div class="tbl"><table><thead><tr><th>วันที่คัด</th><th>คัด</th><th>สะสม</th><th>ผ่าน</th><th>คัดออก</th><th>พาเลท</th><th>รอบ</th></tr></thead><tbody>${days}</tbody></table></div>` : '<div class="muted">ยังไม่เริ่มคัด</div>'}</div></div></div>`;
}
PAGES['#/fg/sort/lot'] = async () => {
  const lot = await loadLot();
  const back = `<div class="row"><a href="#/fg/sort" class="muted">← คิวคัด 100%</a><span class="muted">·</span><a href="#/fg/lot?id=${lot.id}" class="muted">ใบตรวจรับ / สุ่มของ Lot นี้</a></div>`;
  return `<div class="fgx">${lotHead(back)}${progressCard()}<div id="fgtab">${sortTab()}</div></div>`;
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
  const sortForm = isWorker() && open && !startB.length ? `<form class="card" id="fgsf"><h2 style="margin-top:0">⑤ บันทึกการคัด 100% ที่ Q20/1 (FO-VPR-WH-02) · วันที่ ${fmtDate(R.workDate(new Date().toISOString()))}</h2>
      <p class="muted">บันทึก 1 รอบต่อพาเลทที่คัดเสร็จหรือหยุดคัด (คัดบางส่วนได้ พาเลทที่ค้างคัดต่อพรุ่งนี้ได้) · ระบบรวมยอดรายวันและยอดสะสมให้</p>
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
    <div class="card"><h2 style="margin-top:0">รายการคัด (ทุกวัน · ใหม่สุดอยู่บน)</h2>${tbl([['วันที่คัด', (r) => `${mono(fmtDate(r.work_date || R.workDate(r.created_at)))}${(r.work_date || R.workDate(r.created_at)) === R.workDate(new Date().toISOString()) ? ' <span class="fg-tag ok">วันนี้</span>' : ''}`], ['บันทึกเมื่อ', (r) => fmtDT(r.created_at)], ['พาเลท', (r) => mono(pallets.find((p) => p.id === r.pallet_id)?.pallet_no)],
      ['คัด', (r) => mono(num(r.packs_in))], ['ผ่าน', (r) => mono(num(r.packs_pass))], ['คัดออก', (r) => `${mono(num(r.packs_reject))} ${findingsText(r.reject_codes)}`], ['ผู้คัด', (r) => userName(r.sorted_by)],
      ['เริ่ม–เสร็จ', (r) => mono([r.started, r.finished].filter(Boolean).join('–'))]], [...sortRows].reverse())}</div>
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
const lotBind = (root) => {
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

PAGES['#/fg/lot'].bind = lotBind;
PAGES['#/fg/sort/lot'].bind = lotBind;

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
// FO-VPR-WH-01 part A: 1 sheet per container; section 2 item checks and section 3 list every FG/Lot line of the container
function printContainerA(cont, lots, users = {}) {
  const un = (id) => (id ? users[id] || `#${id}` : '');
  const info = cont.info || {};
  const lc = lots.map((l) => JSON.parse(l.container_checks || '{}'));
  const legacy = !R.CONTAINER_CHECKS.some((c) => c.key in cont.checks && !(c.key in R.LEGACY_CONTAINER_LABELS)) && !('tamper' in cont.checks);
  const items = legacy ? containerItems(cont.checks) : R.CONTAINER_CHECKS.map((c) => {
    if (!R.isItemCheck(c.key)) return { ...c, v: cont.checks[c.key] };
    const vals = lc.map((x) => x[c.key]);
    const bad = lots.map((l, i) => (vals[i] === false ? i + 1 : null)).filter(Boolean);
    const v = !vals.length ? undefined : bad.length ? false : vals.every((x) => x === 'na') ? 'na' : true;
    return { ...c, v, bad };
  });
  const cell = (c) => `<td class="c">${box(c.v === true)}</td><td class="c">${box(c.v === false)}</td>`;
  const sec1 = items.filter((c) => c.sec === 1 || !c.sec);
  const sec2 = items.filter((c) => c.sec === 2);
  const lotRows = lots.map((l, i) => { const sh = JSON.parse(l.shelf_check || 'null'); const inf = JSON.parse(l.container_info || '{}');
    return `<tr><td class="c">${i + 1}</td><td>${esc(l.product_name)}<br><span class="small">Lot ${esc(l.lot_no)}</span></td><td class="c">${fmtDate(l.mfd)}</td><td class="c">${fmtDate(l.bbf)}</td>
      <td class="c">${sh && !sh.manual ? sh.months : ''}</td><td class="c">${sh && !sh.manual ? sh.leftDays : ''}</td><td class="c">${sh ? `${box(sh.ok)}ใช่ ${box(!sh.ok)}ไม่` : '☐ใช่ ☐ไม่'}</td>
      <td class="c">${num(l.total_cartons)}</td><td class="c">${l.packs_per_carton}</td><td class="c">${Math.ceil(l.total_cartons / l.cartons_per_pallet)}</td><td class="c">${esc(inf.pallet_tags || '')}</td></tr>`; }).join('')
    || '<tr><td colspan="11" class="c muted">ยังไม่มีรายการ FG / Lot</td></tr>';
  const heldLots = lots.map((l, i) => (l.status === 'hold' || l.hold_decision ? i + 1 : null)).filter(Boolean);
  const holdAll = !!cont.hold_reason || (lots.length > 0 && heldLots.length === lots.length);
  const ph = info.photos || {};
  const decided = lots.find((l) => l.hold_decided_by);
  const html = `<table><tr><td class="sec" colspan="6">1. ข้อมูลตู้คอนเทนเนอร์</td></tr>
    <tr><th>วันที่รับสินค้า</th><td>${fmtDate(cont.received_on || info.received_on || cont.created_at)}</td><th>ตู้ถึง / เริ่มลง / ลงเสร็จ</th><td>${esc([info.arrived, info.unload_start, info.unload_end].map((x) => x || '…').join(' / '))}</td><th>ประเภทตู้</th><td>${R.CONTAINER_TYPES.map((t) => `${box(info.container_type === t)} ${t}`).join(' ')}</td></tr>
    <tr><th>Container No.</th><td>${esc(cont.container_no)}</td><th>CI / PI No.</th><td>${esc(info.ci_no || '')}</td><th>เลขที่ PO</th><td>${esc(info.po_no || '')}</td></tr>
    <tr><th>Seal No.</th><td>${esc(cont.seal_no)}</td><th>รูปถ่าย</th><td>${box(ph.front)} หน้าตู้ ${box(ph.seal)} ซีล ${box(ph.inside)} ภายในตู้</td><th>อุณหภูมิในตู้</th><td>${cont.temp_c != null ? cont.temp_c + ' °C' : '…… °C'}</td></tr></table>
    <table style="margin-top:4px"><tr><th style="width:5%">ที่</th><th>สภาพซีลและภายในตู้</th><th style="width:8%">ผ่าน</th><th style="width:8%">ไม่ผ่าน</th><th style="width:22%">ไม่ผ่าน →</th></tr>
    ${sec1.map((c, i) => `<tr><td class="c">${i + 1}</td><td>${esc(c.label)}</td>${cell(c)}<td>${c.fail === 'HOLD' ? 'Hold ทั้งตู้ แจ้ง Head of Technical' : c.fail ? 'ตรวจแบบเข้มงวด' : ''}</td></tr>`).join('')}</table>
    ${sec2.length ? `<table style="margin-top:8px"><tr><td class="sec" colspan="5">2. ตรวจเอกสารนำเข้าและฉลากภาษาไทย (OPRP-1)</td></tr>
    <tr><th style="width:5%">ที่</th><th>รายการตรวจ</th><th style="width:8%">ผ่าน</th><th style="width:8%">ไม่ผ่าน</th><th style="width:22%">รายการที่ไม่ผ่าน / หมายเหตุ</th></tr>
    ${sec2.map((c, i) => `<tr><td class="c">${i + 1}</td><td>${esc(c.label)}</td>${cell(c)}<td>${c.bad?.length ? 'รายการที่ ' + c.bad.join(', ') : c.v === 'na' ? 'ไม่กำหนด' : ''}</td></tr>`).join('')}
    <tr><td colspan="5" class="small">ข้อ 2–6 ตรวจรายสินค้า (อ้างอิงลำดับในข้อ 3) · ไม่ผ่านข้อ 2–5 → ติดป้าย Hold Lot นั้นและแจ้ง Head of Technical ทันที · ไม่ผ่านข้อ 1 หรือ 6 → Hold รอเอกสาร</td></tr></table>` : ''}
    <table style="margin-top:8px"><tr><td class="sec" colspan="11">3. รายการ Lot ในตู้ อายุคงเหลือ และเลขใบควบคุมพาเลท (OPRP-2)</td></tr>
    <tr><th>ที่</th><th>รายการสินค้า</th><th>MFD</th><th>BBF</th><th>Shelf life (เดือน)</th><th>คงเหลือ (วัน)</th><th>คงเหลือ ≥ 2/3</th><th>จำนวนลัง</th><th>ซอง/ลัง</th><th>จำนวนพาเลท</th><th>เลขใบควบคุมพาเลท</th></tr>
    ${lotRows}<tr><td colspan="11" class="small">คงเหลือ (วัน) = BBF − วันรับ · เกณฑ์ ≥ 2/3 ของ Shelf life (ค่าเสนอ รอยืนยันกับ 7-Eleven) · ไม่ถึงเกณฑ์ → Hold รอ Head of Technical ตัดสิน</td></tr></table>
    <table style="margin-top:8px"><tr><td class="sec" colspan="2">4. ตรวจนับและสภาพลัง</td></tr>
    <tr><td style="width:28%"><b>จำนวนลังรวมเทียบ Packing List</b></td><td>${box(info.count_ok === true)} ตรง &nbsp; ${box(info.count_ok === false)} ไม่ตรง ส่วนต่าง ${info.count_diff ?? '……'} ลัง (แจ้งจัดซื้อ)</td></tr>
    <tr><td><b>ลังเปียก / ฉีก / บุบ</b></td><td>${box(!info.damaged_cartons)} ไม่มี &nbsp; ${box(info.damaged_cartons > 0)} มี ${info.damaged_cartons || '……'} ลัง → แยกออก ติดป้าย Hold ตรวจทุกซองในลังนั้น</td></tr>
    <tr><td><b>สรุปผลการตรวจตู้</b></td><td>${box(!heldLots.length && !cont.hold_reason)} ผ่าน ลงสินค้าเข้า Q19 และสุ่มรายพาเลท (ส่วน ข) &nbsp; ${box(holdAll)} Hold ทั้งตู้ &nbsp; ${box(heldLots.length && !holdAll)} Hold เฉพาะรายการที่ ${!holdAll && heldLots.length ? heldLots.join(', ') : '……'}</td></tr>
    <tr><td><b>ความเห็น / ปัญหา</b></td><td style="height:36px">${esc([cont.hold_reason, cont.strict_reason, cont.note, ...lots.map((l, i) => { const t = [l.status === 'hold' || l.hold_decision ? l.hold_reason : null, l.container_note !== cont.note ? l.container_note : null].filter(Boolean).join(' · '); return t ? `รายการที่ ${i + 1}: ${t}` : null; })].filter(Boolean).join(' | '))}</td></tr></table>`;
  return printDoc({ formCode: 'FO-VPR-WH-01', formName: WH01, subtitle: 'ส่วน ก – ใบตรวจตู้คอนเทนเนอร์และเอกสารนำเข้า (1 ใบ / 1 ตู้)', ref: 'WI-VPR-WH-01',
    html, signers: [{ role: 'พนักงานควบคุมคุณภาพ (ผู้ตรวจ)', name: un(cont.created_by), at: cont.created_at }, { role: 'หัวหน้า QC (ทบทวน)' },
      decided ? { role: 'Head of Technical (กรณี Hold)', name: un(decided.hold_decided_by), at: decided.hold_decided_at } : { role: 'Head of Technical (กรณี Hold)' }] });
}
function printFg(part) {
  const { lot, pallets, ev, recon } = CUR;
  const checks = JSON.parse(lot.container_checks || '{}');
  const holdBy = lot.hold_decided_by ? [{ role: 'Head of Technical (กรณี Hold)', name: nm(lot.hold_decided_by), at: lot.hold_decided_at }] : [{ role: 'Head of Technical (กรณี Hold)' }];
  if (part === 'a') {
    const cont = CUR.container || { container_no: lot.container_no, seal_no: lot.seal_no, supplier: lot.supplier, info: JSON.parse(lot.container_info || '{}'), checks,
      temp_c: lot.container_temp_c, note: lot.container_note, created_by: lot.created_by, created_at: lot.created_at };
    return printContainerA(cont, CUR.containerLots?.length ? CUR.containerLots : [lot], CUR.users || {});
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
      html, signers: [{ role: 'พนักงานควบคุมคุณภาพ (ผู้สุ่ม)', name: [...new Set(pallets.map((p) => nm(p.inspected_by)).filter(Boolean))].join(', ') },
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
    ${CUR.progress.daily.length > 1 ? `<h3>สรุปการคัดรายวัน</h3><table><tr><th>วันที่</th><th>พาเลท</th><th>คัด (ชิ้น)</th><th>ผ่าน</th><th>คัดออก</th><th>ยอดสะสม</th><th>สะสม %</th></tr>
    ${CUR.progress.daily.map((x) => `<tr><td class="c">${fmtDate(x.date)}</td><td class="c">${x.pallets}</td><td class="r">${num(x.packs_in)}</td><td class="r">${num(x.pass)}</td><td class="r">${num(x.reject)}</td><td class="r">${num(x.cumulative)}</td><td class="c">${CUR.progress.total ? Math.round((x.cumulative / CUR.progress.total) * 1000) / 10 : 0}%</td></tr>`).join('')}</table>` : ''}
    <h3>กระทบยอด</h3>
    <table><tr><th>ยอดรับ (ลัง × ซอง/ลัง)</th><th>ผ่าน</th><th>คัดออก</th><th>ตัวอย่าง (n เปิด)</th><th>ผลต่าง (= 0)</th></tr>
    <tr><td class="c">${num(recon.received)}</td><td class="c">${num(recon.pass)}</td><td class="c">${num(recon.reject)}</td><td class="c">${num(recon.sample)}</td><td class="c"><b>${num(recon.diff)}</b></td></tr></table>
    <table style="margin-top:8px"><tr><td class="sec" colspan="2">ปล่อยสินค้า</td></tr>
    <tr><td colspan="2">${box(lot.status === 'released')} ปล่อยเข้าคลัง Q20 จำนวน <b>${lot.status === 'released' ? num(recon.pass) : '..................'}</b> ซอง (= รวมผ่าน) &nbsp;&nbsp; ${box(lot.status === 'hold')} Hold (เหตุผล) ${esc(lot.status === 'hold' ? lot.hold_reason || '' : '')}
      ${lot.wms_note ? `<br><span class="small">${esc(lot.wms_note)}</span>` : ''}</td></tr></table>`;
  printDoc({ landscape: true, formCode: 'FO-VPR-WH-02', formName: WH02, subtitle: 'ใบคัดและปล่อยสินค้า (1 แผ่น / 1 Lot · 1 บรรทัด / 1 พาเลท)', ref: 'WI-VPR-WH-02',
    header: { 'วันที่คัด': CUR.progress.daily.length ? [...new Set([CUR.progress.daily[0].date, CUR.progress.daily.at(-1).date])].map(fmtDate).join(' – ') : '', 'ชื่อสินค้า': lot.product_name, 'Lot': lot.lot_no, 'Container': lot.container_no,
      'ประเภทงานคัด': lot.strict_mode ? '☐ ปกติ (P / PC จาก Mi)  ☑ เข้มงวด (PC จาก Ma / จาก H)' : '☑ ปกติ (P / PC จาก Mi)  ☐ เข้มงวด (PC จาก Ma / จาก H)', 'ตำหนิที่เน้น (จากส่วน ข)': focus || '-' },
    html, signers: [{ role: 'หัวหน้า QC (ลงนามปล่อย)', name: nm(lot.released_by), at: lot.released_at }, { role: 'คลัง (รับเข้า Q20 / WMS)' },
      { role: 'Head of Technical (อนุมัติปลายทาง)', name: nm(lot.dispo_approved_by), at: lot.dispo_approved_at }] });
}

// ---------- 100% sorting at Q20/1 as its own process: sorting jobs (product + Lot typed by the sorting team), rooms V1–V8 ----------
// Not linked to FG receiving yet (Neng 2026-12-07). Older lots sorted from the receiving page keep their own page (#/fg/sort/lot).
let ROOMS = null, JOB = null;
const hhmmNow = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(11, 16);
const bkkTime = (iso) => (iso ? new Date(Date.parse(String(iso).replace(' ', 'T') + 'Z') + 7 * 3600000).toISOString().slice(11, 16) : '');
const JOB_TH = { open: 'กำลังคัด', hold: 'Hold', released: 'ปล่อยแล้ว', rejected: 'ปฏิเสธ (R)' };
const jobPill = (s) => `<span class="fg-st fg-st-${s === 'open' ? 'sorting' : s}">${esc(JOB_TH[s] || s)}</span>`;
const modeTag = (strict) => (strict ? '<span class="fg-tag strict">คัดเข้มงวด</span>' : '<span class="fg-tag">คัดปกติ</span>');
const defectSelect = () => `<select id="fgrc">${R.CHECKPOINTS.map((c) => `<optgroup label="${c.no}. ${esc(c.name)}">${R.DEFECTS.filter((d) => R.checkpointOf(d.code) === c.no).map((d) => `<option value="${d.code}">${d.code} ${esc(d.name)}</option>`).join('')}</optgroup>`).join('')}</select>`;
const crewText = (crew) => R.crewNames(crew).join(', ');
const dmy = (d) => (d ? fmtDate(d) : '-');
const datesLine = (j) => `MFD ${mono(dmy(j.mfd))} · BBD ${mono(dmy(j.bbd))}`;
// item master picker: type an item code or part of the Thai name; picking fills code + Thai name (English shown)
let SKUS = null;
async function loadSkus() { if (!SKUS) SKUS = await api('/fg/skus').catch(() => []); return SKUS; }
const skuLists = () => '';
// search dropdown under an input: matches name / code / English name (works on iOS, unlike datalist)
function skuSuggest(input, onPick) {
  const box = document.createElement('div'); box.className = 'fg-sugg'; box.hidden = true;
  input.insertAdjacentElement('afterend', box);
  const norm = (x) => String(x || '').toLowerCase().replace(/\s+/g, '');
  const render = () => {
    const q = norm(input.value);
    const list = (SKUS || []).filter((s) => !q || norm(s.name).includes(q) || norm(s.code).includes(q) || norm(s.name_en).includes(q)).slice(0, 30);
    if (!list.length || document.activeElement !== input) { box.hidden = true; return; }
    box.innerHTML = list.map((s, i) => `<button type="button" data-i="${i}"><b>${esc(s.name)}</b><span class="mono">${esc(s.code)}</span>${s.name_en ? `<small>${esc(s.name_en)}</small>` : ''}</button>`).join('');
    box.hidden = false;
    box.querySelectorAll('button').forEach((b) => b.addEventListener('mousedown', (e) => { e.preventDefault(); onPick(list[+b.dataset.i]); box.hidden = true; input.blur(); }));
  };
  input.addEventListener('input', render); input.addEventListener('focus', render);
  input.addEventListener('blur', () => setTimeout(() => (box.hidden = true), 150));
}
function wireSkuPicker(root) {
  const code = $('[name="product_code"]', root), name = $('[name="product_name"]', root), info = $('[data-skuinfo]', root);
  if (!code || !name || !SKUS) return;
  const show = () => { const s = SKUS.find((x) => x.code.toUpperCase() === code.value.trim().toUpperCase());
    if (info) info.innerHTML = s ? `<span class="fg-tag ok">ในทะเบียน</span> ${esc(s.name_en || '')}${s.allergens ? ` · สารก่อภูมิแพ้: ${esc(s.allergens)}` : ''}${s.fda_no ? ` · อย. ${esc(s.fda_no)}` : ''}`
      : code.value.trim() ? '<span class="fg-tag warn">ไม่อยู่ในทะเบียนสินค้า</span> แจ้ง QA เพิ่มในข้อมูลหลัก' : ''; };
  const pick = (s) => { code.value = s.code; name.value = s.name; show(); };
  skuSuggest(name, pick); skuSuggest(code, pick);
  code.addEventListener('input', () => { const s = SKUS.find((x) => x.code.toUpperCase() === code.value.trim().toUpperCase()); if (s) { code.value = s.code; name.value = s.name; } show(); });
  name.addEventListener('input', () => { const s = SKUS.find((x) => x.name === name.value.trim()); if (s) code.value = s.code; show(); });
  show();
}
const jobName = (j) => `${esc(j.product_name)}${j.product_code ? ' ' + mono(j.product_code) : ''}`;
function roomCard(r) {
  const o = r.round; const td = r.today;
  const today = td ? `<div class="muted" style="font-size:13px">วันนี้ ${td.rounds} รอบ · คัด <b class="mono">${num(td.packs_in)}</b> · ออก <span class="mono">${num(td.reject)}</span></div>` : '<div class="muted" style="font-size:13px">วันนี้ยังไม่มีรอบ</div>';
  if (!r.active) return `<div class="fg-room off"><div class="row space"><b class="code">${esc(r.code)}</b><span class="fg-tag">ปิดใช้งาน</span></div></div>`;
  if (!o) return `<a class="fg-room free" href="#/fg/room?id=${r.id}"><div class="row space"><b class="code">${esc(r.code)}</b><span class="fg-tag ok">ว่าง</span></div>
    <div class="muted" style="font-size:13px">${r.last ? `รอบก่อน: ${esc(r.last.product_name)} · ${mono(r.last.lot_no)}` : 'ยังไม่เคยใช้'}</div>${today}
    ${isWorker() ? '<span class="fg-btn sm primary">▶ เริ่มรอบ</span>' : ''}</a>`;
  const held = o.job_status === 'hold';
  return `<a class="fg-room busy ${held ? 'held' : ''}" href="#/fg/room?id=${r.id}"><div class="row space"><b class="code">${esc(r.code)}</b>${held ? chip('H') : '<span class="fg-tag warn">กำลังคัด</span>'}</div>
    <div class="t">${esc(o.product_name)}</div><div>Lot ${mono(o.lot_no)} · พาเลท <b class="mono">${esc(o.pallet_tag)}</b>${o.strict_mode ? ' <span class="fg-tag strict">เข้มงวด</span>' : ''}</div>
    <div class="muted" style="font-size:13px">เริ่ม ${bkkTime(o.started_at)} · ${esc(o.started_name || '')}</div>${today}
    ${held ? '<div class="alert red" style="margin:4px 0 0;padding:4px 8px">Lot ถูก Hold หยุดคัด</div>' : isWorker() ? '<span class="fg-btn sm">■ จบรอบ</span>' : ''}</a>`;
}
const jobCard = (j, today) => `<a class="fg-lot" href="#/fg/job?id=${j.id}"><div class="row space"><div class="row">${jobPill(j.status)} ${modeTag(j.strict_mode)}
    ${j.rooms_now ? `<span class="fg-tag ok">ห้อง ${esc(j.rooms_now)}</span>` : j.status === 'open' ? (j.last_sort_date === today ? '<span class="fg-tag ok">คัดวันนี้</span>' : j.sorted_packs ? '<span class="fg-tag warn">ค้างข้ามวัน</span>' : '<span class="fg-tag">รอเริ่มคัด</span>') : ''}</div>
    <span class="muted mono">${j.last_sort_date ? 'คัดล่าสุด ' + fmtDate(j.last_sort_date) : ''}</span></div>
  <div class="t">${jobName(j)}</div>
  <div class="muted">Lot ${mono(j.lot_no)}${j.mfd ? ' · ' + datesLine(j) : ''} · ${j.pallet_count} พาเลท · คัดแล้ว <b class="mono">${num(j.sorted_packs)}</b>${j.packs_expected ? ` / ${num(j.packs_expected)}` : ''} ซอง · ออก ${num(j.reject_packs)}</div>
  ${j.packs_expected ? pbar(Math.round((j.sorted_packs / j.packs_expected) * 1000) / 10) : ''}</a>`;
const jobFields = (j = {}) => `<div class="fg-grid">
    <label class="fg-sugwrap">ชื่อสินค้า * <small class="muted">พิมพ์ชื่อ หรือรหัส แล้วเลือก</small><input name="product_name" required autocomplete="off" placeholder="เช่น เค้กโรล หรือ 1IUMB06010" value="${esc(j.product_name || '')}"></label>
    <label class="fg-sugwrap">รหัสสินค้า (Item code)<input name="product_code" class="mono" autocomplete="off" placeholder="เติมให้เมื่อเลือกชื่อ" value="${esc(j.product_code || '')}"></label>
    <div class="muted" data-skuinfo style="grid-column:1/-1;font-size:13px"></div>${skuLists()}
    <label>Lot *<input name="lot_no" class="mono" required value="${esc(j.lot_no || '')}"></label>
    <label>ยอดรับเข้าคัด (ซอง) <small class="muted">ใส่ทีหลังได้ ใช้กระทบยอดตอนปล่อย</small><input name="packs_expected" inputmode="numeric" class="mono"></label>
    ${j.room ? '' : '<label>MFD<input type="date" name="mfd"></label><label>BBD<input type="date" name="bbd"></label>'}</div>
  <label>ตำหนิที่ให้เฝ้าระวัง<input name="focus" placeholder="เช่น M3 ซองยับ, ฉลากเอียง"></label>
  <label class="fg-switch"><input type="checkbox" name="strict_mode"> คัดเข้มงวด (สุ่มหลังคัดทุกตั้ง 1–5 · Mi ≤ 1)</label>`;

PAGES['#/fg/sort'] = async () => {
  const [rm, open, done] = await Promise.all([api('/fg/rooms'), api('/fg/jobs?filter=open'), api('/fg/jobs?filter=released'), loadSkus()]);
  ROOMS = rm; const today = rm.today;
  const busy = rm.rooms.filter((r) => r.round).length, actv = rm.rooms.filter((r) => r.active).length;
  const held = open.jobs.filter((j) => j.status === 'hold'), going = open.jobs.filter((j) => j.status === 'open');
  const rep = rm.report.length ? `<div class="tbl"><table><thead><tr><th>วันที่</th><th>ห้อง</th><th>คัด</th><th>ผ่าน</th><th>คัดออก</th><th>% ออก</th><th>รอบ</th><th>งาน</th></tr></thead><tbody>
    ${rm.report.map((x) => `<tr class="${x.work_date === today ? 'sel' : ''}"><td class="mono">${fmtDate(x.work_date)}</td><td><b>${esc(x.room)}</b></td><td class="mono">${num(x.packs_in)}</td><td class="mono">${num(x.pass)}</td>
      <td class="mono">${num(x.reject)}</td><td class="mono">${x.packs_in ? Math.round((x.reject / x.packs_in) * 1000) / 10 : 0}%</td><td class="mono">${x.rounds}</td><td class="mono">${x.jobs}</td></tr>`).join('')}</tbody></table></div>` : '<div class="muted">ยังไม่มีการคัดผ่านห้องคัดใน 7 วันนี้</div>';
  const admin = isHoT() ? `<details class="card"><summary><b>จัดการห้องคัด</b> (Head of Technical)</summary>
    <div class="row" style="margin-top:8px">${rm.rooms.map((r) => `<button type="button" class="fg-btn sm ${r.active ? '' : 'primary'}" data-rtog="${r.id}" data-on="${r.active ? 0 : 1}">${r.active ? 'ปิด' : 'เปิด'} ${esc(r.code)}</button>`).join('')}</div>
    <form id="fgradd" class="row" style="margin-top:8px"><input name="code" placeholder="รหัสห้องใหม่ เช่น V9" class="mono" required style="max-width:200px"><button class="fg-btn">+ เพิ่มห้อง</button></form></details>` : '';
  const add = isWorker() ? `<details class="card" id="fgjnew"><summary><b>+ งานคัดใหม่</b> (สินค้า + Lot ที่จะคัด)</summary>
    <form id="fgjform" class="fg-form" style="margin-top:8px">${jobFields()}<button class="fg-btn primary">สร้างงานคัด</button></form>
    <p class="muted" style="font-size:12px">หรือพิมพ์สินค้าและ Lot ตอนเริ่มรอบที่ห้องคัดได้เลย ระบบสร้างงานคัดให้อัตโนมัติ</p></details>` : '';
  return `<div class="fgx"><h1>✂ คัด 100% (FO-VPR-WH-02)</h1>
    <div class="sub">งานคัด 1 งาน = สินค้า 1 รายการ + Lot 1 Lot (พิมพ์เองได้ ไม่ต้องรอฝั่งตรวจรับ) · แตะห้องว่างเพื่อดึงพาเลทเข้าห้อง (1 ห้อง = 1 พาเลทต่อรอบ) · แตะห้องที่กำลังคัดเพื่อบันทึกยอดและจบรอบ · Lot เดียวกันคัดหลายห้องพร้อมกันได้ · ปิดงานและปล่อยเข้า Q20 ที่หน้างานคัด</div>
    <h2>กระดานห้องคัด Q20/1 <span class="muted" style="font-size:15px">กำลังคัด ${busy}/${actv} ห้อง · ${fmtDate(today)}</span></h2>
    <div class="fg-rooms">${rm.rooms.map(roomCard).join('')}</div>
    ${add}
    ${held.length ? `<h2>Hold รอ Head of Technical (${held.length})</h2><div class="fg-lots">${held.map((j) => jobCard(j, today)).join('')}</div>` : ''}
    <h2>งานคัดที่เปิดอยู่ (${going.length})</h2><div class="fg-lots">${going.map((j) => jobCard(j, today)).join('') || '<div class="card muted">ยังไม่มีงานคัด กด "+ งานคัดใหม่" หรือเริ่มรอบที่ห้องว่าง</div>'}</div>
    <h2>สรุปรายห้อง 7 วัน</h2><div class="card">${rep}</div>
    <details class="card"><summary><b>งานคัดที่ปิดแล้ว</b> (${done.jobs.length})</summary><div class="fg-lots" style="margin-top:8px">${done.jobs.slice(0, 50).map((j) => jobCard(j, today)).join('') || '<div class="muted">ยังไม่มี</div>'}</div></details>
    ${admin}</div>`;
};
PAGES['#/fg/sort'].bind = (root) => {
  $$('[data-rtog]', root).forEach((b) => (b.onclick = () => act(() => api(`/fg/rooms/${b.dataset.rtog}`, { method: 'PATCH', body: { active: b.dataset.on === '1' } }), 'บันทึกแล้ว')));
  const f = $('#fgradd', root); if (f) f.onsubmit = (e) => { e.preventDefault(); act(() => api('/fg/rooms', { body: formData(f) }), 'เพิ่มห้องคัดแล้ว'); };
  const jf = $('#fgjform', root);
  if (jf) wireSkuPicker(jf);
  if (jf) jf.onsubmit = async (e) => { e.preventDefault();
    try { const r = await api('/fg/jobs', { body: { ...formData(jf), strict_mode: jf.elements.strict_mode.checked } }); toast('สร้างงานคัดแล้ว'); location.hash = `#/fg/job?id=${r.job.id}`; }
    catch (err) { toast(err.message, true); } };
};

// one room: start a round (pick an open job or type product + Lot, type the pallet tag, line clearance) or finish it
const RM = { room: null, job: null, codes: {} };
PAGES['#/fg/room'] = async () => {
  const id = lotIdFromHash();
  ROOMS = await api('/fg/rooms');
  const room = ROOMS.rooms.find((r) => r.id === id);
  if (!room) return '<div class="alert red">ไม่พบห้องคัด</div>';
  const back = '<a href="#/fg/sort" class="muted">← กระดานห้องคัด</a>';
  const o = room.round;
  if (!o) {
    if (!isWorker()) return `<div class="fgx">${back}<h1>ห้อง ${esc(room.code)} ว่าง</h1></div>`;
    const jobs = (await api('/fg/jobs?filter=open')).jobs.filter((j) => j.status === 'open'); await loadSkus();
    if (RM.room !== id) Object.assign(RM, { room: id, job: room.last && jobs.some((j) => j.id === room.last.job_id) ? room.last.job_id : null, codes: {} });
    if (RM.job !== 'new' && RM.job && !jobs.some((j) => j.id === RM.job)) RM.job = null;
    if (!jobs.length) RM.job = 'new';
    const sel = jobs.find((j) => j.id === RM.job);
    const inUse = sel ? ROOMS.rooms.filter((r) => r.round?.job_id === sel.id).map((r) => `${esc(r.round.pallet_tag)} (ห้อง ${esc(r.code)})`) : [];
    const change = room.last && RM.job && room.last.job_id !== RM.job;
    return `<div class="fgx">${back}<h1>▶ เริ่มรอบ ห้อง ${esc(room.code)}</h1>
      <form id="fgrs" class="fg-form">
      <div class="card"><h2 style="margin-top:0">1. สินค้า / Lot ที่จะคัด</h2><div class="fg-pick">${jobs.map((j) => `<button type="button" data-rjob="${j.id}" class="${RM.job === j.id ? 'on' : ''}">
          <b>${esc(j.product_name)}</b><span>Lot ${mono(j.lot_no)}${j.product_code ? ' · ' + mono(j.product_code) : ''}</span>${j.mfd ? `<span>${datesLine(j)}</span>` : ''}<span>${j.strict_mode ? 'คัดเข้มงวด' : 'คัดปกติ'} · คัดแล้ว ${num(j.sorted_packs)} ซอง · ${j.pallet_count} พาเลท</span></button>`).join('')}
          <button type="button" data-rjob="new" class="${RM.job === 'new' ? 'on' : ''}"><b>+ สินค้า / Lot ใหม่</b><span>พิมพ์ชื่อสินค้าและ Lot เอง</span></button></div>
        ${RM.job === 'new' ? `<div style="margin-top:10px">${jobFields({ room: true })}</div>` : ''}</div>
      ${RM.job ? `<div class="card"><h2 style="margin-top:0">2. พาเลทที่ดึงเข้าห้อง</h2>
        <div class="fg-grid"><label>MFD (วันผลิต) *<input type="date" name="mfd" required value="${esc(sel?.mfd || '')}" ${sel?.mfd ? 'readonly' : ''}></label>
          <label>BBD (ควรบริโภคก่อน) *<input type="date" name="bbd" required value="${esc(sel?.bbd || '')}" ${sel?.bbd ? 'readonly' : ''}></label></div>
        ${sel?.mfd && sel?.bbd ? '<p class="muted" style="font-size:12px">MFD / BBD ของงานคัดนี้บันทึกไว้แล้ว ตรวจกับป้ายพาเลท/ลังให้ตรงก่อนเริ่ม · ถ้าไม่ตรง ให้เปิดงานคัดใหม่ (สินค้า / Lot ใหม่)</p>' : ''}
        <label>เลขใบควบคุมพาเลท / ป้ายพาเลท *<input name="pallet_tag" class="mono" required maxlength="30" placeholder="เช่น P01 หรือเลขป้ายพาเลท" autocomplete="off"></label>
        <p class="muted" style="font-size:12px">ใช้เลขเดิมเมื่อดึงพาเลทที่คัดค้างไว้กลับมาคัดต่อ ระบบรวมยอดของพาเลทเดียวกันให้${inUse.length ? ` · กำลังคัดอยู่: ${inUse.join(', ')}` : ''}</p></div>` : ''}
      ${change || (RM.job === 'new' && room.last) ? `<div class="card"><h2 style="margin-top:0">3. เคลียร์ห้องก่อนเปลี่ยนสินค้า (Line clearance)</h2>
        <div class="alert amber">รอบก่อนห้องนี้คัด <b>${esc(room.last.product_name)}</b> Lot ${mono(room.last.lot_no)} · ตรวจว่าไม่มีซอง ฉลาก ลัง หรือของคัดออกของรอบก่อนค้างในห้องและบนโต๊ะคัด</div>
        <label class="fg-switch"><input type="checkbox" name="cleared" required> เคลียร์ห้องแล้ว ไม่มีสินค้าของรอบก่อนค้าง</label></div>` : ''}
      <div class="alert amber">ตรวจ 7 จุด: ${R.SORT_CHECKPOINTS.join(' · ')}</div>
      <button class="fg-btn primary wide" ${RM.job ? '' : 'disabled'}>▶ เริ่มคัดในห้อง ${esc(room.code)}</button></form></div>`;
  }
  // finish
  const jv = await api(`/fg/jobs/${o.job_id}`);
  if (RM.room !== id || RM.round !== o.id) Object.assign(RM, { room: id, round: o.id, codes: {} });
  const pp = jv.pallets.find((p) => p.tag === o.pallet_tag);
  const held = jv.job.status === 'hold';
  const crew = room.crew || {};
  return `<div class="fgx">${back}<h1>■ จบรอบ ห้อง ${esc(room.code)}</h1>
    <div class="card fg-roomhead"><div class="t">${jobName(o)}</div>
      <div>Lot ${mono(o.lot_no)} · ${datesLine(o)} · <b>พาเลท ${esc(o.pallet_tag)}</b> ${o.strict_mode ? '<span class="fg-tag strict">คัดเข้มงวด</span>' : ''}</div>
      <div class="muted">เริ่ม ${bkkTime(o.started_at)} โดย ${esc(o.started_name || '')}${pp ? ` · พาเลทนี้คัดไปแล้ว ${num(pp.packs_in)} ซอง (${pp.rounds} รอบก่อนหน้า)` : ''}</div>
      <a href="#/fg/job?id=${o.job_id}">ดูหน้างานคัดนี้ →</a></div>
    ${held ? `<div class="alert red">${chip('H')} Lot ถูก Hold: ${esc(jv.job.hold_reason || '')} → หยุดคัด แยกพาเลท ติดป้าย Hold แล้วปิดรอบนี้</div>` : isWorker() ? `<form class="card" id="fgrf"><h2 style="margin-top:0">บันทึกรอบนี้ (FO-VPR-WH-02 ข้อ 2.1)</h2>
      <p class="muted" style="font-size:13px">กรอกตามใบจริง: ชื่อพนักงานแต่ละจุด → ตำหนิที่พบและจำนวนชิ้น → จำนวนซองทั้งหมด → QC สุ่มตั้ง ${qcStacks(o).join(' · ')} แล้วกด "จบรอบ" ระบบสรุปให้ตรวจก่อนบันทึก · ระบบจำชื่อทีมรอบก่อนของห้องนี้ไว้ให้ (1 คนดูได้หลายจุด)</p>
      <datalist id="fgcrewnames">${[...new Set(ROOMS.rooms.flatMap((r) => R.crewNames(r.crew)))].map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      ${R.CHECKPOINTS.map((c) => `<div class="fg-cp" data-cp="${c.no}"><div class="fg-cphead"><b>${c.no}. ${esc(c.name)}</b><small class="muted">ไม่ยอมรับ: ${esc(c.fail)}</small><span class="fg-cpsum mono" data-cpsum="${c.no}"></span></div>
        <label>พนักงานคัด<input name="cp${c.no}" list="fgcrewnames" maxlength="40" value="${esc(crew.points?.[c.no] || '')}" placeholder="ชื่อพนักงาน"></label>
        <div data-cplist="${c.no}"></div>
        <div class="row"><select data-cpsel="${c.no}"><option value="ND">ไม่พบ (Not Detect)</option>${(c.codes.length ? c.codes.map((x) => R.DEFECT[x]) : R.DEFECTS).map((d) => `<option value="${d.code}">${d.code} ${esc(d.name)}</option>`).join('')}</select>
          <button type="button" class="fg-btn sm" data-cpadd="${c.no}">+ บันทึก</button></div></div>`).join('')}
      <div class="fg-grid" style="margin-top:10px"><label>ผู้เรียงลงตะกร้า<input name="stacker" list="fgcrewnames" maxlength="40" value="${esc(crew.stacker || '')}"></label>
        <label>จำนวนชิ้น / ตะกร้า<input name="basket_pcs" inputmode="numeric" class="mono" value="${esc(crew.basket_pcs ?? '')}"></label></div>
      <div class="fg-sec"><h3>จำนวนซองทั้งหมดที่คัดในรอบนี้</h3>${stepper('packs_total', 0, 0)}
        <div class="fg-recon" id="fgrsum" style="margin-top:6px"></div></div>
      <div class="fg-sec fg-qc"><h3>QC สุ่มตรวจหลังคัด ตั้งที่ ${qcStacks(o).join(' · ')} (ข้อ 2.2)</h3>
        <p class="muted" style="font-size:13px">สุ่ม 1 ตะกร้าต่อตั้ง · ผ่านเมื่อ C 0 · Ma 0 · Mi ≤ ${o.strict_mode ? 1 : 2} · ผู้สุ่มต้องเป็น QC ที่ไม่ได้คัดพาเลทนี้ · พบตำหนิให้ติ๊กจุดตรวจที่พบ</p>
        <label class="fg-switch"><input type="checkbox" name="qc_partial"> พาเลทนี้ยังคัดไม่จบ (คัดต่อรอบหน้า) → สุ่มตรวจเมื่อคัดครบพาเลท</label>
        <div id="fgqcbox"><label>ชื่อพนักงานควบคุมคุณภาพ (ผู้สุ่ม) *<input name="qc_name" maxlength="40" value="${esc(RM.qcName || '')}" placeholder="ชื่อ QC"></label>
        ${qcStacks(o).map((s) => `<div class="fg-cp" data-qs="${s}"><div class="fg-cphead"><b>ตั้งที่ ${s}</b><span class="fg-cpsum" data-qsres="${s}"></span></div>
          <div class="fg-grid"><label>C${stepper(`q${s}c`, 0)}</label><label>Ma${stepper(`q${s}ma`, 0)}</label><label>Mi${stepper(`q${s}mi`, 0)}</label></div>
          <div class="fg-pts" data-qsfp="${s}" hidden>${R.CHECKPOINTS.map((c) => `<label class="fg-switch"><input type="checkbox" name="qfp${s}" value="${c.no}"> ${c.no}. ${esc(c.name)}</label>`).join('')}</div></div>`).join('')}</div></div>
      <div class="fg-grid"><label>เริ่ม<input type="time" name="started" value="${bkkTime(o.started_at)}"></label><label>เสร็จ / หยุด<input type="time" name="finished" value="${hhmmNow()}"></label></div>
      <label>หมายเหตุ (เช่น หยุดคัด ค้างพาเลทไว้)<input name="note"></label>
      <div class="muted" style="font-size:12px">คัดไม่จบพาเลท: บันทึกยอดที่คัดได้ แล้วติดป้าย "กำลังคัด" ที่พาเลท รอบหน้าดึงพาเลทเดิม (เลขเดิม) เข้าห้องใดก็ได้ · พบ C → ระบบ Hold ทั้ง Lot ทันที หยุดคัด แจ้ง Head of Technical</div>
      <button class="fg-btn primary wide">■ จบรอบ (ดูสรุปก่อนบันทึก)</button></form>` : ''}
    ${isWorker() ? `<form class="card" id="fgrcancel"><h3 style="margin-top:0">${held ? 'ปิดรอบโดยไม่บันทึกยอด' : 'ยกเลิกรอบ (ดึงพาเลทผิด / ยังไม่ได้คัด)'}</h3>
      <div class="row"><input name="reason" placeholder="เหตุผล" required style="flex:1"><button class="fg-btn">${held ? 'ปิดรอบ' : 'ยกเลิกรอบ'}</button></div></form>` : ''}</div>`;
};
PAGES['#/fg/room'].bind = (root) => {
  const id = lotIdFromHash();
  $$('[data-rjob]', root).forEach((b) => (b.onclick = () => { RM.job = b.dataset.rjob === 'new' ? 'new' : Number(b.dataset.rjob); route(); }));
  const sf = $('#fgrs', root);
  if (sf) wireSkuPicker(sf);
  if (sf) sf.onsubmit = async (e) => {
    e.preventDefault(); const fd = formData(sf);
    const body = { pallet_tag: fd.pallet_tag, cleared: !!sf.elements.cleared?.checked, mfd: fd.mfd, bbd: fd.bbd };
    if (RM.job === 'new') Object.assign(body, { product_name: fd.product_name, product_code: fd.product_code, lot_no: fd.lot_no, packs_expected: fd.packs_expected, focus: fd.focus, strict_mode: !!sf.elements.strict_mode?.checked });
    else body.job_id = RM.job;
    try { await api(`/fg/rooms/${id}/start`, { body }); toast('เริ่มรอบคัดแล้ว'); RM.room = null; location.hash = '#/fg/sort'; }
    catch (err) { toast(err.message, true); }
  };
  const ff = $('#fgrf', root);
  if (ff) {
    // RM.codes: { "<point>:<code>": qty } — rejects recorded on the checkpoint row where the sorter found them
    const entries = () => Object.entries(RM.codes).filter(([, q]) => q > 0).map(([k, qty]) => { const [point, code] = k.split(':'); return { point: Number(point), code, qty }; });
    const total = () => parseInt($('[data-num="packs_total"]', ff).value, 10) || 0;
    const sums = () => { const rej = entries().reduce((a, x) => a + x.qty, 0); const t = total();
      for (const c of R.CHECKPOINTS) { const n = entries().filter((x) => x.point === c.no).reduce((a, x) => a + x.qty, 0); $(`[data-cpsum="${c.no}"]`, ff).textContent = n ? `คัดออก ${num(n)} ชิ้น` : ''; }
      $('#fgrsum', ff).innerHTML = `<div><small>ทั้งหมด</small><b>${num(t)}</b></div><div>−</div><div><small>คัดออก</small><b>${num(rej)}</b></div><div>=</div><div class="${t >= rej ? 'ok' : 'bad'}"><small>ผ่าน</small><b>${num(t - rej)}</b></div>`; };
    RM.nd ||= {};
    const draw = (no) => { $(`[data-cplist="${no}"]`, ff).innerHTML = (RM.nd[no] ? `<div class="row" style="justify-content:space-between;margin:4px 0"><span class="fg-ck ok">✓ ไม่พบ (Not Detect)</span><button type="button" class="fg-btn sm" data-ndx="${no}">ลบ</button></div>` : '') + Object.entries(RM.codes).filter(([k, q]) => k.startsWith(no + ':') && (q > 0 || !RM.nd[no])).map(([k, qty]) => { const code = k.split(':')[1];
      return `<div class="fg-frow"><span class="fg-code ${sevCls(code)}">${code}</span><span>${esc(R.DEFECT[code].name)}</span>${stepper('rc:' + k, qty, 0)}</div>`; }).join(''); sums(); };
    R.CHECKPOINTS.forEach((c) => draw(c.no));
    $$('[data-cpadd]', ff).forEach((b) => (b.onclick = () => { const no = b.dataset.cpadd; const v = $(`[data-cpsel="${no}"]`, ff).value;
      if (v === 'ND') { RM.nd[no] = true; for (const k of Object.keys(RM.codes)) if (k.startsWith(no + ':')) RM.codes[k] = 0; }
      else { RM.nd[no] = false; const k = `${no}:${v}`; RM.codes[k] = (RM.codes[k] || 0) + 1; }
      draw(no); }));
    ff.addEventListener('click', (e) => { const x = e.target.closest('[data-ndx]'); if (x) { RM.nd[x.dataset.ndx] = false; draw(x.dataset.ndx); } });
    wireSteppers(ff, (key, v, src) => { if (key.startsWith('rc:')) { const k = key.slice(3); RM.codes[k] = v; if (v <= 0 && src === 'click') delete RM.codes[k]; if (src === 'click') draw(k.split(':')[0]); else sums(); } else { sums(); if (/^q\d/.test(key)) qcDraw(); } });
    ff.addEventListener('input', (e) => { if (e.target.matches('[data-num="packs_total"]')) sums(); if (e.target.matches('[data-num^="q"]')) qcDraw(); });
    const qo = ROOMS.rooms.find((r) => r.id === id).round; const qStrict = !!qo.strict_mode;
    const qg = (k) => parseInt($(`[data-num="${k}"]`, ff).value, 10) || 0;
    const qcRead = () => qcStacks(qo).map((s) => ({ stack_no: s, critical: qg(`q${s}c`), major: qg(`q${s}ma`), minor: qg(`q${s}mi`), fail_points: $$(`input[name="qfp${s}"]:checked`, ff).map((x) => Number(x.value)) }));
    const qcDraw = () => { for (const x of qcRead()) { const any = x.critical + x.major + x.minor > 0; const ok = R.postSortCheckPass(x, qStrict);
      $(`[data-qsfp="${x.stack_no}"]`, ff).hidden = !any; $(`[data-qsres="${x.stack_no}"]`, ff).innerHTML = ok ? '<span class="fg-ck ok">ผ่าน</span>' : '<span class="fg-ck bad">ไม่ผ่าน</span>'; } };
    const qp = ff.elements.qc_partial; qp.onchange = () => { $('#fgqcbox', ff).hidden = qp.checked; };
    qcDraw();
    ff.onsubmit = (e) => {
      e.preventDefault(); const fd = formData(ff);
      const rej = entries();
      const crew = { points: Object.fromEntries(R.CHECKPOINTS.map((c) => [c.no, (fd['cp' + c.no] || '').trim()])), stacker: (fd.stacker || '').trim(), basket_pcs: fd.basket_pcs || null,
        nd: R.CHECKPOINTS.filter((c) => RM.nd[c.no] && !rej.some((x) => x.point === c.no)).map((c) => c.no) };
      const open = R.CHECKPOINTS.filter((c) => crew.points[c.no] && !crew.nd.includes(c.no) && !rej.some((x) => x.point === c.no)).map((c) => c.no);
      if (open.length) return toast(`จุด ${open.join(', ')} มีชื่อพนักงานแต่ยังไม่ได้บันทึกผล → เลือก "ไม่พบ (Not Detect)" หรือตำหนิที่พบ`, true); const nRej = rej.reduce((a, x) => a + x.qty, 0); const t = total();
      if (!R.crewNames(crew).length) return toast('กรอกชื่อพนักงานอย่างน้อย 1 จุดตรวจ', true);
      if (t < 1) return toast('กรอกจำนวนซองทั้งหมดที่คัดในรอบนี้', true);
      if (t < nRej) return toast(`จำนวนซองทั้งหมด (${t}) น้อยกว่ายอดคัดออก (${nRej})`, true);
      const partial = qp.checked; const qcName = (fd.qc_name || '').trim(); const qs = partial ? [] : qcRead();
      if (!partial) {
        if (!qcName) return toast('กรอกชื่อพนักงานควบคุมคุณภาพที่สุ่มตรวจ (หรือติ๊ก "พาเลทนี้ยังคัดไม่จบ")', true);
        if (R.crewNames(crew).some((n) => n.trim().toLowerCase() === qcName.toLowerCase())) return toast(`ผู้สุ่มตรวจ (${qcName}) เป็นพนักงานคัดในรอบนี้ ต้องเป็น QC ที่ไม่ได้คัด`, true);
        const nofp = qs.filter((x) => x.critical + x.major + x.minor > 0 && !x.fail_points.length).map((x) => x.stack_no);
        if (nofp.length) return toast(`ตั้งที่ ${nofp.join(', ')} พบตำหนิ ติ๊กจุดตรวจที่พบด้วย`, true);
      }
      RM.qcName = qcName;
      const crit = rej.filter((x) => ['CRIT', 'STAR'].includes(R.DEFECT[x.code].sev)).concat(qs.filter((x) => x.critical > 0).map((x) => ({ code: `ตั้ง ${x.stack_no}` })));
      const qFail = qs.filter((x) => !R.postSortCheckPass(x, qStrict));
      const room = ROOMS.rooms.find((r) => r.id === id); const o = room.round;
      const box = modal(`<h2>สรุปรอบคัด ห้อง ${esc(room.code)}</h2>
        <div>${jobName(o)} · Lot ${mono(o.lot_no)} · พาเลท <b class="mono">${esc(o.pallet_tag)}</b> · ${esc(fd.started || '')}–${esc(fd.finished || '')}</div>
        <div class="tbl"><table><thead><tr><th>จุดตรวจ</th><th>พนักงาน</th><th>ตำหนิที่พบ</th><th>คัดออก</th></tr></thead><tbody>
        ${R.CHECKPOINTS.map((c) => { const m = rej.filter((x) => x.point === c.no); return `<tr><td>${c.no}. ${esc(c.name)}</td><td>${esc(crew.points[c.no] || '-')}</td>
          <td>${m.map((x) => `${x.code} ${esc(R.DEFECT[x.code].name)} ×${x.qty}`).join('<br>') || (crew.nd.includes(c.no) ? 'ไม่พบ (ND)' : '-')}</td><td class="mono">${m.length ? num(m.reduce((a, x) => a + x.qty, 0)) : ''}</td></tr>`; }).join('')}</tbody></table></div>
        <div>ผู้เรียงลงตะกร้า: <b>${esc(crew.stacker || '-')}</b> · ${crew.basket_pcs ? num(crew.basket_pcs) + ' ชิ้น/ตะกร้า' : ''} · พนักงาน ${R.crewNames(crew).length} คน</div>
        <div class="fg-recon" style="margin:8px 0"><div><small>ทั้งหมด</small><b>${num(t)}</b></div><div>−</div><div><small>คัดออก</small><b>${num(nRej)}</b></div><div>=</div><div class="ok"><small>ผ่าน</small><b>${num(t - nRej)}</b></div></div>
        ${partial ? '<div class="alert amber">พาเลทนี้ยังคัดไม่จบ · ยังไม่สุ่มตรวจตั้ง → สุ่มในรอบที่คัดครบพาเลท</div>'
          : `<h3>QC สุ่มตรวจหลังคัด · ${esc(qcName)}</h3><div class="row">${qs.map((x) => `<span class="fg-ck ${R.postSortCheckPass(x, qStrict) ? 'ok' : 'bad'}">ตั้ง ${x.stack_no}: ${x.critical}/${x.major}/${x.minor}${x.fail_points.length ? ` · จุด ${x.fail_points.join(',')}` : ''}</span>`).join(' ')}</div>
          ${qFail.length ? `<div class="alert amber">ตั้งที่ ${qFail.map((x) => x.stack_no).join(', ')} ไม่ผ่าน → หลังจบรอบ สุ่มซ้ำ/คัดซ้ำตามที่ระบบแจ้งในหน้างานคัด (ข้อ 2.3)</div>` : ''}`}
        ${crit.length ? `<div class="alert red">พบ ${crit.map((x) => x.code).join(', ')} (Critical) → บันทึกแล้วระบบ Hold ทั้ง Lot ทันที หยุดคัด แจ้ง Head of Technical</div>` : ''}
        <div class="row"><button type="button" class="fg-btn" id="fgrback">← กลับไปแก้</button><button type="button" class="fg-btn primary" id="fgrok">ยืนยันบันทึกและจบรอบ</button></div>`);
      $('#fgrback', box).onclick = closeModal;
      $('#fgrok', box).onclick = async () => {
        const body = { packs_total: t, started: fd.started, finished: fd.finished, note: fd.note, crew, reject_codes: rej, qc: partial ? { partial: true } : { name: qcName, stacks: qs } };
        try { const r = await api(`/fg/rooms/${id}/finish`, { body }); closeModal(); RM.codes = {}; RM.nd = {}; RM.room = null;
          toast(r.job.status === 'hold' ? 'บันทึกแล้ว · พบ C → Lot ถูก Hold' : `จบรอบแล้ว · ผ่าน ${num(t - nRej)} คัดออก ${num(nRej)}`, r.job.status === 'hold'); location.hash = '#/fg/sort'; }
        catch (err) { toast(err.message, true); }
      };
    };
  }
  const cb = $('#fgrcancel', root);
  if (cb) cb.onsubmit = async (e) => { e.preventDefault();
    try { await api(`/fg/rooms/${id}/cancel`, { body: formData(cb) }); toast('ปิดรอบแล้ว'); RM.room = null; location.hash = '#/fg/sort'; } catch (err) { toast(err.message, true); } };
};

const qcStacks = (o) => (o.strict_mode ? [1, 2, 3, 4, 5] : [1, 3, 5]);
// one sorting job: progress per pallet and per day, rounds, post-sort baskets, Hold decision, reject destinations, reconciliation, release
const jUser = (id) => (id ? esc(JOB.users?.[id] || `#${id}`) : '');
PAGES['#/fg/job'] = async () => {
  JOB = await api(`/fg/jobs/${lotIdFromHash()}`);
  const { job, rows, checks, pallets, postSort, daily, recon, openRounds } = JOB;
  const today = R.workDate(new Date().toISOString());
  const open = job.status === 'open';
  const head = `<a href="#/fg/sort" class="muted">← คัด 100%</a>
    <div class="card"><div class="row space"><div class="row">${jobPill(job.status)} ${modeTag(job.strict_mode)}${job.hold_decision === 'PC' ? ' <span class="fg-tag">Head of Technical ตัดสิน PC</span>' : ''}</div>
      <button type="button" class="fg-btn sm" id="fgjprint">🖨 พิมพ์ FO-VPR-WH-02</button></div>
      <h1 style="margin:6px 0 2px">${jobName(job)}</h1>${job.name_en ? `<div class="muted">${esc(job.name_en)}</div>` : job.product_code && !job.in_master ? '<div><span class="fg-tag warn">รหัสนี้ไม่อยู่ในทะเบียนสินค้า</span></div>' : ''}<div>Lot ${mono(job.lot_no)} · ${datesLine(job)} · สร้างโดย ${jUser(job.created_by)} ${fmtDT(job.created_at)}</div>
      ${job.focus ? `<div class="muted">ตำหนิที่เฝ้าระวัง: ${esc(job.focus)}</div>` : ''}
      ${openRounds.length ? `<div style="margin-top:4px">${openRounds.map((o) => `<span class="fg-tag warn">ห้อง ${esc(o.room_code)} · พาเลท ${esc(o.pallet_tag)}</span>`).join(' ')}</div>` : ''}</div>`;
  const hold = job.status === 'hold' ? `<div class="card"><div class="alert red">${chip('H', true)} <b>Hold ทั้ง Lot</b> · ${esc(job.hold_reason || '')}</div>
      ${isHoT() ? `<form id="fgjhd"><h3>Head of Technical ตัดสิน</h3><div class="row"><button type="button" class="fg-btn" data-hd="PC">PC → คัดต่อแบบเข้มงวด</button><button type="button" class="fg-btn" data-hd="R">R → ปฏิเสธทั้ง Lot</button></div>
        <label>เหตุผล / สิ่งที่ต้องทำ *<input name="note" required></label><button class="fg-btn primary">ลงนามตัดสิน</button></form>` : '<div class="muted">รอ Head of Technical ตัดสิน (PC คัดต่อแบบเข้มงวด หรือ R ปฏิเสธ)</div>'}</div>`
    : job.hold_decision ? `<div class="alert ${job.hold_decision === 'R' ? 'red' : 'amber'}">เคย Hold: ${esc(job.hold_reason || '')} → ตัดสิน <b>${job.hold_decision}</b> โดย ${jUser(job.hold_decided_by)} ${fmtDT(job.hold_decided_at)} · ${esc(job.hold_decision_note || '')}</div>` : '';
  const pal = pallets.map((p) => `<tr><td class="mono"><b>${esc(p.tag)}</b></td><td>${p.in_room ? `<span class="fg-tag warn">ห้อง ${esc(p.in_room)}</span>` : p.checked ? '<span class="fg-tag ok">สุ่มหลังคัดครบ</span>' : '<span class="fg-tag">รอสุ่มหลังคัด</span>'}</td>
    <td class="mono">${num(p.packs_in)}</td><td class="mono">${num(p.pass)}</td><td class="mono">${num(p.reject)}</td><td class="mono">${p.rounds}</td><td>${esc(p.rooms.join(', '))}</td></tr>`).join('');
  const days = daily.map((x, i) => `<tr class="${x.date === today ? 'sel' : ''}"><td class="mono">${fmtDate(x.date)}<br><small class="muted">วันที่ ${i + 1}${x.date === today ? ' · วันนี้' : ''}</small></td><td class="mono">${num(x.packs_in)}</td>
    <td class="mono"><b>${num(x.cumulative)}</b>${recon.expected ? `<br><small class="muted">${Math.round((x.cumulative / recon.expected) * 1000) / 10}%</small>` : ''}</td><td class="mono">${num(x.pass)}</td><td class="mono">${num(x.reject)}</td><td class="mono">${x.pallets}</td><td>${esc(x.rooms.join(', '))}</td></tr>`).join('');
  const prog = `<div class="card"><h2 style="margin-top:0">ความคืบหน้าการคัด</h2>
    ${recon.expected ? pbar(recon.pct, `คัดแล้ว ${num(recon.sorted)} / ${num(recon.expected)} ซอง (${recon.pct}%)`) : `<div>คัดแล้ว <b class="mono">${num(recon.sorted)}</b> ซอง · ยังไม่ได้ใส่ยอดรับเข้าคัด</div>`}
    <div class="fg-two"><div><h3>รายพาเลท</h3>${pal ? `<div class="tbl"><table><thead><tr><th>พาเลท</th><th>สถานะ</th><th>คัด</th><th>ผ่าน</th><th>คัดออก</th><th>รอบ</th><th>ห้อง</th></tr></thead><tbody>${pal}</tbody></table></div>` : '<div class="muted">ยังไม่มีพาเลทที่คัด</div>'}</div>
    <div><h3>สรุปรายวัน (ยอดสะสม)</h3>${days ? `<div class="tbl"><table><thead><tr><th>วันที่คัด</th><th>คัด</th><th>สะสม</th><th>ผ่าน</th><th>คัดออก</th><th>พาเลท</th><th>ห้อง</th></tr></thead><tbody>${days}</tbody></table></div>` : '<div class="muted">ยังไม่เริ่มคัด</div>'}</div></div></div>`;
  const rowsCard = `<div class="card"><h2 style="margin-top:0">รอบคัด (ใหม่สุดอยู่บน)</h2>${tbl([['วันที่คัด', (r) => mono(fmtDate(r.work_date))], ['ห้อง', (r) => `<b>${esc(r.room_code || '-')}</b>`], ['พาเลท', (r) => mono(r.pallet_tag)],
    ['คัด', (r) => mono(num(r.packs_in))], ['ผ่าน', (r) => mono(num(r.packs_pass))], ['คัดออก', (r) => `${mono(num(r.packs_reject))} ${findingsText(r.reject_codes)}`], ['ทีมคัด', (r) => { const c = JSON.parse(r.crew || 'null'); return c ? `${r.staff_count} คน · <small>${esc(crewText(c))}</small>` : ''; }], ['ผู้บันทึก', (r) => jUser(r.sorted_by)],
    ['เริ่ม–เสร็จ', (r) => mono([r.started, r.finished].filter(Boolean).join('–'))], ['', (r) => `<button type="button" class="fg-btn sm" data-prow="${r.id}" title="พิมพ์ใบคัดรายพาเลท">🖨</button>`]], [...rows].reverse())}
    ${Object.keys(JOB.rejectsByPoint).length ? `<h3>คัดออกตามจุดตรวจ</h3><div class="row">${R.CHECKPOINTS.filter((c) => JOB.rejectsByPoint[c.no]).map((c) => `<span class="fg-tag">${c.no}. ${esc(c.name)}: <b class="mono">${num(JOB.rejectsByPoint[c.no])}</b></span>`).join(' ')}</div>` : ''}</div>`;
  const mine = (tag) => rows.some((r) => r.pallet_tag === tag && r.sorted_by === ME.id);
  const checkForm = isWorker() && open && postSort.length ? `<form class="card" id="fgjcf"><h2 style="margin-top:0">QC สุ่มตรวจหลังคัด (1 ตะกร้าต่อตั้ง · 1 พาเลท = 5 ตั้ง)</h2>
      <p class="muted">ผ่านเมื่อ C 0 · Ma 0 · Mi ≤ ${job.strict_mode ? 1 : 2}${job.strict_mode ? ' (เข้มงวด: สุ่มทุกตั้ง 1–5)' : ' · สุ่มตั้งที่ 1, 3, 5 ของทุกพาเลท'} · ผู้สุ่มต้องเป็น QC ที่ไม่ได้คัดพาเลทนั้น · หยิบตะกร้าแบบไม่กำหนดตำแหน่งล่วงหน้า</p>
      <div class="fg-grid"><label>พาเลท<select name="pallet_tag" required><option value="">เลือกพาเลท</option>${postSort.map((x) => `<option value="${esc(x.pallet_id)}">พาเลท ${esc(x.pallet_no)}${x.done ? ' ✓ ครบ' : ''}</option>`).join('')}</select></label>
        <label>ชื่อ QC ผู้สุ่ม<input name="checker_name" maxlength="40" required></label>
        <label>ตั้งที่${stepper('stack_no', 1, 1)}</label><label>C${stepper('critical', 0)}</label><label>Ma${stepper('major', 0)}</label><label>Mi${stepper('minor', 0)}</label></div>
      <div class="fg-sec"><h3>จุดตรวจที่พบตำหนิ (ข้อ 2.2 · ติ๊กเมื่อพบ C / Ma / Mi)</h3><div class="fg-pts">${R.CHECKPOINTS.map((c) => `<label class="fg-switch"><input type="checkbox" name="fp" value="${c.no}"> ${c.no}. ${esc(c.name)}</label>`).join('')}</div></div>
      <button class="fg-btn primary">บันทึกผลสุ่มหลังคัด</button></form>` : '';
  const stackCell = (x) => `<span class="fg-ck ${x.todo ? (x.last ? 'bad' : '') : 'ok'}">ตั้ง ${x.stack}: ${x.todo ? esc(x.todo) : 'ผ่าน'}</span>`;
  const latestOf = new Map(); for (const c of checks) latestOf.set(`${c.pallet_tag}:${c.stack_no}`, c.id);
  const stacks = `<div class="card"><h2 style="margin-top:0">ผลสุ่มหลังคัดรายพาเลท (WI-VPR-WH-02 ตาราง 3.1–3.2)</h2>
    ${postSort.map((x) => `<div class="fg-stackrow"><b class="mono">พาเลท ${esc(x.pallet_no)}</b> ${x.stacks.map(stackCell).join('')}${x.notes.map((n) => `<div class="alert amber">${esc(n)}</div>`).join('')}</div>`).join('') || '<div class="muted">ยังไม่มีพาเลทที่คัด</div>'}
    ${checks.length ? tbl([['เวลา', (r) => fmtDT(r.created_at)], ['พาเลท', (r) => mono(r.pallet_tag)], ['ตั้ง', (r) => mono(r.stack_no)], ['C/Ma/Mi', (r) => mono(`${r.critical_count}/${r.major_count}/${r.minor_count}`)], ['จุดที่พบ', (r) => mono(JSON.parse(r.fail_points || '[]').join(', '))],
      ['ผล', (r) => (r.result === 'pass' ? '<span class="fg-ck ok">ผ่าน</span>' : '<span class="fg-ck bad">ไม่ผ่าน</span>') + (latestOf.get(`${r.pallet_tag}:${r.stack_no}`) === r.id ? '' : ' <small class="muted">(ถูกแทนแล้ว)</small>')], ['ผู้สุ่ม', (r) => (r.checker_name ? esc(r.checker_name) : jUser(r.checked_by))]], checks) : ''}</div>`;
  const d = job.reject_dispo ? JSON.parse(job.reject_dispo) : null;
  const minor = Object.entries(JOB.rejectsByCode).filter(([c]) => R.DEFECT[c]?.sev === 'MINOR').reduce((a, [, n]) => a + n, 0);
  const dispo = recon.reject ? `<div class="card"><h2 style="margin-top:0">ปลายทางสินค้าคัดออก (ชิ้น)</h2>
    <p class="muted">คัดออกรวม <b class="mono">${num(recon.reject)}</b> · ${esc(Object.entries(JOB.rejectsByCode).map(([c, n]) => `${c}:${n}`).join(', '))} · ตลาดรอง/บริจาค ได้เฉพาะ Minor ด้านรูปลักษณ์ (มี ${num(minor)} ชิ้น) และ Head of Technical อนุมัติ (SOP-VPR-WH-01 ข้อ 7.10)</p>
    ${d ? `<div class="fg-recon">${R.DISPO.map(([k, t]) => `<div><small>${t}</small><b class="mono">${num(d[k])}</b></div>`).join('')}<div><small>ผู้รับ</small><b>${esc(d.recipient || '-')}</b></div></div>
      <div class="muted">บันทึกโดย ${jUser(job.dispo_by)} ${fmtDT(job.dispo_at)}${job.dispo_approved_by ? ` · <b style="color:#1E7B3A">Head of Technical อนุมัติ</b> ${jUser(job.dispo_approved_by)} ${fmtDT(job.dispo_approved_at)}` : ' · <b>รอ Head of Technical อนุมัติ</b>'}</div>` : ''}
    ${isSigner() && !job.dispo_approved_by && job.status !== 'released' ? `<form id="fgjdispo" class="fg-grid" style="margin-top:8px">${R.DISPO.map(([k, t]) => `<label>${t}<input name="${k}" inputmode="numeric" class="mono" value="${esc(d?.[k] ?? (k === 'destroy' ? recon.reject : 0))}"></label>`).join('')}
      <label>ผู้รับ (ตลาด/บริจาค)<input name="recipient" value="${esc(d?.recipient || '')}"></label><div><button class="fg-btn">${d ? 'แก้ไข' : 'บันทึก'}ปลายทาง</button></div></form>` : ''}
    ${isHoT() && d && !job.dispo_approved_by ? '<button class="fg-btn primary" id="fgjdispoap">อนุมัติปลายทาง (Head of Technical)</button>' : ''}</div>` : '';
  const reconCard = `<div class="card"><h2 style="margin-top:0">กระทบยอด</h2><div class="fg-recon">
      <div><small>ยอดรับเข้าคัด</small><b class="mono">${recon.expected == null ? '-' : num(recon.expected)}</b></div><div>− (</div><div><small>ผ่าน</small><b class="mono">${num(recon.pass)}</b></div><div>+</div>
      <div><small>คัดออก</small><b class="mono">${num(recon.reject)}</b></div><div>) =</div>
      <div class="${recon.diff === 0 ? 'ok' : 'bad'}"><small>ผลต่าง</small><b class="mono">${recon.diff == null ? '-' : num(recon.diff)}</b></div></div>
    ${isWorker() && !['released', 'rejected'].includes(job.status) ? `<form id="fgjexp" class="fg-grid" style="margin-top:8px"><label>ยอดรับเข้าคัด (ซอง)<input name="packs_expected" inputmode="numeric" class="mono" value="${esc(job.packs_expected ?? '')}"></label>
      <label>ตำหนิที่เฝ้าระวัง<input name="focus" value="${esc(job.focus || '')}"></label>
      <label>MFD<input type="date" name="mfd" value="${esc(job.mfd || '')}"></label><label>BBD<input type="date" name="bbd" value="${esc(job.bbd || '')}"></label><div><button class="fg-btn">บันทึก</button></div></form>
      ${!job.strict_mode ? '<button type="button" class="fg-btn sm" id="fgjstrict" style="margin-top:6px">เปลี่ยนเป็นคัดเข้มงวด</button>' : ''}` : ''}</div>`;
  const b = JOB.releaseBlockers;
  const rel = `<div class="card"><h2 style="margin-top:0">หัวหน้า QC ลงนามปล่อยเข้า Q20</h2>
    ${job.status === 'released' ? `<div class="alert green">ปล่อยแล้ว ${num(recon.pass)} ซอง โดย ${jUser(job.released_by)} ${fmtDT(job.released_at)}</div>`
      : job.status === 'rejected' ? '<div class="alert red">ตัดสิน R ปฏิเสธทั้ง Lot</div>'
      : `${b.length ? `<div class="alert red"><b>สิ่งที่ยังติดอยู่</b><ul>${b.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '<div class="alert green">ไม่มีข้อติดขัด พร้อมปล่อย</div>'}
        <button class="fg-btn primary" id="fgjrel" ${b.length || !isSigner() ? 'disabled' : ''}>ลงนามปล่อยเข้า Q20</button>${isSigner() ? '' : ' <span class="muted">เฉพาะหัวหน้า QC ขึ้นไป</span>'}
        <p class="muted" style="font-size:12px">งานคัดยังไม่เชื่อมกับคลัง (WMS) แจ้งคลังรับเข้า Q20 ตามใบ FO-VPR-WH-02</p>`}</div>`;
  const hist = `<details class="card"><summary><b>ประวัติ</b> (audit log — แก้ไขหรือลบไม่ได้)</summary>${tbl([['เวลา', (r) => mono(fmtDT(r.ts))], ['ผู้ทำ', (r) => esc(r.user_name)], ['การกระทำ', (r) => `<b>${esc(r.action)}</b>`],
    ['รายละเอียด', (r) => `<code class="fg-json">${esc(r.new_json || '')}</code>${r.reason ? `<div>${esc(r.reason)}</div>` : ''}`]], JOB.history)}</details>`;
  const dayCard = daily.length ? `<div class="card"><h2 style="margin-top:0">สรุปประจำวัน + รูปตำหนิที่พบ</h2>
    <p class="muted" style="font-size:13px">จบวันของแต่ละสินค้า: ถ่ายรูปตำหนิที่ตรวจเจออย่างน้อย ${2} ภาพต่อวันที่มีของคัดออก แล้วพิมพ์รายงานสรุปประจำวัน (รูปอยู่ในรายงาน)</p>
    ${[...daily].reverse().map((x) => { const need = x.reject > 0 && x.photos < 2;
      return `<div class="fg-dayrow"><div><b class="mono">${fmtDate(x.date)}</b>${x.date === today ? ' <span class="fg-tag ok">วันนี้</span>' : ''}<br><small class="muted">คัด ${num(x.packs_in)} · ผ่าน ${num(x.pass)} · ออก ${num(x.reject)} · ${x.pallets} พาเลท</small></div>
        <span class="fg-ck ${need ? 'bad' : x.photos ? 'ok' : ''}">รูป ${x.photos}${x.reject ? ' / ต้อง ≥ 2' : ''}</span>
        <div class="row"><button type="button" class="fg-btn sm ${need ? 'primary' : ''}" data-dphoto="${x.date}">📷 รูปตำหนิ</button><button type="button" class="fg-btn sm" data-dprint="${x.date}">🖨 รายงานวันนี้</button></div></div>`; }).join('')}</div>` : '';
  return `<div class="fgx">${head}${hold}${prog}${dayCard}${rowsCard}${checkForm}${stacks}${dispo}${reconCard}${rel}${hist}</div>`;
};
PAGES['#/fg/job'].bind = (root) => {
  const id = JOB.job.id; const name = `${JOB.job.product_name} Lot ${JOB.job.lot_no}`;
  $('#fgjprint', root).onclick = printJob;
  const hd = $('#fgjhd', root);
  if (hd) {
    let decision = null;
    $$('[data-hd]', hd).forEach((b) => (b.onclick = () => { decision = b.dataset.hd; $$('[data-hd]', hd).forEach((x) => x.classList.toggle('on', x === b)); }));
    hd.onsubmit = async (e) => { e.preventDefault(); if (!decision) return toast('เลือก PC หรือ R', true);
      const s = await sign(`ตัดสิน Hold ${name} = ${decision}`); if (!s) return;
      act(() => api(`/fg/jobs/${id}/hold-decision`, { body: { decision, note: formData(hd).note, password: s.password } }), 'บันทึกการตัดสินแล้ว'); };
  }
  const cf = $('#fgjcf', root);
  if (cf) { wireSteppers(cf, () => {});
    cf.onsubmit = (e) => { e.preventDefault(); const g = (k) => parseInt($(`[data-num="${k}"]`, cf).value, 10) || 0;
      const fail_points = $$('input[name="fp"]:checked', cf).map((x) => Number(x.value));
      act(() => api(`/fg/jobs/${id}/checks`, { body: { pallet_tag: formData(cf).pallet_tag, checker_name: formData(cf).checker_name, stack_no: g('stack_no'), critical: g('critical'), major: g('major'), minor: g('minor'), fail_points } }), 'บันทึกผลสุ่มหลังคัดแล้ว'); }; }
  $$('[data-prow]', root).forEach((b) => (b.onclick = () => printRound(Number(b.dataset.prow))));
  $$('[data-dprint]', root).forEach((b) => (b.onclick = () => printDay(b.dataset.dprint).catch((e) => toast(e.message, true))));
  $$('[data-dphoto]', root).forEach((b) => (b.onclick = async () => {
    await photoModal('sort_day', `${id}_${b.dataset.dphoto}`).catch((e) => toast(e.message, true));
    // reload the job page once the photo window closes, so the counts and release blockers update
    const m = $('#modal'); const ob = new MutationObserver(() => { if (m.classList.contains('hidden')) { ob.disconnect(); route(); } });
    ob.observe(m, { attributes: true, attributeFilter: ['class'] });
  }));
  const dp = $('#fgjdispo', root);
  if (dp) dp.onsubmit = (e) => { e.preventDefault(); act(() => api(`/fg/jobs/${id}/disposition`, { body: formData(dp) }), 'บันทึกปลายทางสินค้าคัดออกแล้ว'); };
  const dpa = $('#fgjdispoap', root);
  if (dpa) dpa.onclick = async () => { const s = await sign(`อนุมัติปลายทางสินค้าคัดออก ${name}`); if (s) act(() => api(`/fg/jobs/${id}/disposition/approve`, { body: s }), 'อนุมัติปลายทางแล้ว'); };
  const ex = $('#fgjexp', root);
  if (ex) ex.onsubmit = (e) => { e.preventDefault(); act(() => api(`/fg/jobs/${id}`, { method: 'PATCH', body: formData(ex) }), 'บันทึกแล้ว'); };
  const st = $('#fgjstrict', root);
  if (st) st.onclick = () => act(() => api(`/fg/jobs/${id}`, { method: 'PATCH', body: { strict_mode: true } }), 'เปลี่ยนเป็นคัดเข้มงวดแล้ว');
  const rl = $('#fgjrel', root);
  if (rl) rl.onclick = async () => { const s = await sign(`ลงนามปล่อย ${name} เข้า Q20`); if (s) act(() => api(`/fg/jobs/${id}/release`, { body: s }), 'ปล่อยเข้า Q20 แล้ว'); };
};
// one sorting round = the paper FO-VPR-WH-02 (1 sheet / 1 pallet): crew per checkpoint, rejects per checkpoint, QC stacks per checkpoint
function printRound(rowId) {
  const { job, rows, checks, postSort } = JOB;
  const r = rows.find((x) => x.id === rowId); if (!r) return;
  const nmj = (id) => (id ? JOB.users?.[id] || `#${id}` : '');
  const crew = JSON.parse(r.crew || 'null') || {}; const codes = JSON.parse(r.reject_codes || '[]');
  const ps = postSort.find((x) => x.pallet_id === r.pallet_tag);
  const pc = checks.filter((c) => c.pallet_tag === r.pallet_tag);
  const latest = new Map(); for (const c of pc) latest.set(c.stack_no, c);
  const shown = job.strict_mode ? [1, 2, 3, 4, 5] : [1, 3, 5];
  const cell = (s, no) => { const c = latest.get(s); if (!c) return '<td class="c">☐ ผ่าน ☐ ไม่ผ่าน</td>';
    const bad = JSON.parse(c.fail_points || '[]').includes(no); return `<td class="c">${box(!bad)} ผ่าน ${box(bad)} ไม่ผ่าน</td>`; };
  const body = R.CHECKPOINTS.map((c) => { const mine = codes.filter((x) => (x.point || R.checkpointOf(x.code)) === c.no);
    return `<tr><td class="c">${c.no}</td><td>${esc(crew.points?.[c.no] || '')}</td><td><b>${esc(c.name)}</b></td><td class="small">${esc(c.fail)}</td>
      <td class="c">${mine.length ? num(mine.reduce((a, x) => a + x.qty, 0)) : ''}</td><td class="small">${esc(mine.map((x) => `${x.code} ${R.DEFECT[x.code]?.name || ''} ×${x.qty}`).join(', ') || ((crew.nd || []).includes(c.no) ? 'ไม่พบ (ND)' : ''))}</td>${shown.map((s) => cell(s, c.no)).join('')}</tr>`; }).join('');
  const fails = pc.filter((c) => c.result !== 'pass');
  const html = `<table><tr><td class="sec" colspan="${6 + shown.length}">2. เช็กลิสต์จุดคัดคุณภาพ และการสุ่มตรวจของหน้าห้อง QC</td></tr>
    <tr><th>ที่</th><th>พนักงานคัด</th><th>จุดต้องเช็ก</th><th>เกณฑ์ที่ไม่ยอมรับ</th><th>คัดออก (ชิ้น)</th><th>ตำหนิที่คัดออก / จำนวนที่พบ</th>${shown.map((s) => `<th>QC ตั้งที่ ${s}<br><small>สุ่ม 1 ตะกร้า</small></th>`).join('')}</tr>${body}
    <tr><th colspan="2">ผู้เรียงลงตะกร้า</th><td colspan="2">${esc(crew.stacker || '')} · ${crew.basket_pcs ? num(crew.basket_pcs) : '.......'} ชิ้น / ตะกร้า</td><th>รวมคัดออก</th><td class="c"><b>${num(r.packs_reject)}</b> · ผ่าน ${num(r.packs_pass)} · คัด ${num(r.packs_in)}</td>
      <td colspan="${shown.length}">${box(ps?.done)} ผ่านทุกตั้ง → ย้ายไปคลัง Q20 &nbsp; ${box(fails.length)} มีตั้งที่ไม่ผ่าน → ทำข้อ 2.3</td></tr></table>
    <h3>(2.3) กรณีตั้งที่สุ่มตรวจไม่ผ่าน</h3><table><tr><th>ครั้งที่</th><th>ตั้งที่ตรวจ</th><th>จุดที่พบ</th><th>C/Ma/Mi</th><th>สิ่งที่ต้องทำต่อ</th><th>ลงชื่อ QC</th></tr>
    ${(fails.length ? fails : [null, null]).map((c, i) => `<tr><td class="c">${i + 1}</td><td class="c">${c ? c.stack_no : ''}</td><td class="c">${c ? esc(JSON.parse(c.fail_points || '[]').join(', ')) : ''}</td><td class="c">${c ? `${c.critical_count}/${c.major_count}/${c.minor_count}` : ''}</td>
      <td class="small">${c ? esc(ps?.stacks.find((k) => k.stack === c.stack_no)?.todo || 'แก้ไขแล้ว') : ''}</td><td class="small">${c ? esc(c.checker_name || nmj(c.checked_by)) : ''}</td></tr>`).join('')}</table>`;
  printDoc({ landscape: true, formCode: 'FO-VPR-WH-02', formName: WH02, subtitle: 'คัดสินค้า 100% ที่ห้อง Q20/1 (1 แผ่น / 1 พาเลท)', ref: 'WI-VPR-WH-01',
    header: { 'วันที่': fmtDate(r.work_date), 'เวลา': [r.started, r.finished].filter(Boolean).join(' – '), 'ห้องคัด': r.room_code || '', 'จำนวนพนักงานคัด (คน)': r.staff_count || '',
      'ชื่อสินค้า': `${job.product_name}${job.name_en ? ' / ' + job.name_en : ''}`, 'Item code': job.product_code || '-', 'เลข LOT': job.lot_no, 'MFD / BBD': `${dmy(job.mfd)} / ${dmy(job.bbd)}`, 'เลขที่ใบควบคุมพาเลท': r.pallet_tag,
      'ประเภทงานคัด': job.strict_mode ? '☐ ปกติ  ☑ เข้มงวด' : '☑ ปกติ  ☐ เข้มงวด', 'ตำหนิที่เน้น': job.focus || '-' },
    html, signers: [{ role: 'ผู้คัดแยก / ผู้บันทึก', name: nmj(r.sorted_by), at: r.created_at },
      { role: 'พนักงานควบคุมคุณภาพ (ผู้สุ่มตรวจ)', name: [...new Set(pc.map((c) => c.checker_name || nmj(c.checked_by)))].join(', '), at: pc.at(-1)?.created_at }] });
}
// daily summary of one product/Lot: rounds of that day, defects by checkpoint and code, defect photos (≥ 2 when anything was rejected)
async function printDay(date) {
  const { job } = JOB;
  const nmj = (id) => (id ? JOB.users?.[id] || `#${id}` : '');
  const rows = JOB.rows.filter((r) => r.work_date === date);
  const photos = await api(`/attachments?entity=sort_day&entity_id=${job.id}_${date}`);
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  const byKey = {}; for (const r of rows) for (const x of JSON.parse(r.reject_codes || '[]')) { const k = `${x.point || R.checkpointOf(x.code)}|${x.code}`; byKey[k] = (byKey[k] || 0) + x.qty; }
  const defects = Object.entries(byKey).map(([k, n]) => { const [p, code] = k.split('|'); return { p: Number(p), code, n }; }).sort((a, b) => a.p - b.p || b.n - a.n);
  const tot = sum('packs_in'), rej = sum('packs_reject');
  const html = `<h3>รอบคัดของวัน</h3><table><tr><th>ห้อง</th><th>พาเลท</th><th>เวลา</th><th>พนักงาน</th><th>คัด (ซอง)</th><th>ผ่าน</th><th>คัดออก</th><th>ผู้บันทึก</th></tr>
    ${rows.map((r) => `<tr><td class="c">${esc(r.room_code || '')}</td><td class="c">${esc(r.pallet_tag)}</td><td class="c">${esc([r.started, r.finished].filter(Boolean).join('–'))}</td>
      <td class="small">${r.staff_count || ''} คน · ${esc(R.crewNames(JSON.parse(r.crew || 'null')).join(', '))}</td><td class="r">${num(r.packs_in)}</td><td class="r">${num(r.packs_pass)}</td><td class="r">${num(r.packs_reject)}</td><td class="small">${esc(nmj(r.sorted_by))}</td></tr>`).join('')}
    <tr><th colspan="4">รวมทั้งวัน</th><th class="r">${num(tot)}</th><th class="r">${num(sum('packs_pass'))}</th><th class="r">${num(rej)}</th><th class="c">${tot ? Math.round((rej / tot) * 1000) / 10 : 0}%</th></tr></table>
    <h3>ตำหนิที่พบ (ตามจุดตรวจ)</h3><table><tr><th>จุดตรวจ</th><th>รหัส</th><th>ตำหนิ</th><th>ระดับ</th><th>จำนวน (ชิ้น)</th><th>% ของที่คัด</th></tr>
    ${defects.map((d) => `<tr><td>${d.p}. ${esc(R.CHECKPOINTS.find((c) => c.no === d.p)?.name || '')}</td><td class="c">${d.code}</td><td>${esc(R.DEFECT[d.code]?.name || '')}</td><td class="c">${esc(R.DEFECT[d.code]?.sev || '')}</td>
      <td class="r">${num(d.n)}</td><td class="c">${tot ? Math.round((d.n / tot) * 10000) / 100 : 0}%</td></tr>`).join('') || '<tr><td colspan="6" class="c">ไม่พบตำหนิ (Not Detect)</td></tr>'}</table>
    <h3>รูปตำหนิที่พบ (${photos.length} ภาพ${rej && photos.length < 2 ? ' · ยังไม่ครบ 2 ภาพ' : ''})</h3>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px">${photos.map((a) => `<figure style="margin:0;border:1px solid #999;padding:3px;break-inside:avoid">${a.mime.startsWith('image/') ? `<img src="/api/attachments/${a.id}/raw" style="width:100%;height:170px;object-fit:contain">` : `📄 ${esc(a.name)}`}
      <figcaption class="small">${esc(a.caption || '')} · ${esc(a.created_by_name || '')} ${fmtDT(a.created_at)}</figcaption></figure>`).join('') || '<div class="small">ยังไม่มีรูป</div>'}</div>`;
  printDoc({ formCode: 'FO-VPR-WH-02', formName: WH02, subtitle: 'รายงานสรุปการคัดประจำวัน (1 แผ่น / 1 สินค้า / 1 วัน)', ref: 'WI-VPR-WH-01',
    header: { 'วันที่คัด': fmtDate(date), 'ชื่อสินค้า': `${job.product_name}${job.name_en ? ' / ' + job.name_en : ''}`, 'Item code': job.product_code || '-', 'Lot': job.lot_no, 'MFD': dmy(job.mfd), 'BBD': dmy(job.bbd),
      'ประเภทงานคัด': job.strict_mode ? 'เข้มงวด' : 'ปกติ', 'ห้องคัด': [...new Set(rows.map((r) => r.room_code).filter(Boolean))].join(', '), 'พาเลท': new Set(rows.map((r) => r.pallet_tag)).size },
    html, signers: [{ role: 'ผู้จัดทำรายงาน', name: ME.name }, { role: 'หัวหน้า QC (ทบทวน)' }] });
}
function printJob() {
  const { job, rows, checks, postSort, daily, recon } = JOB;
  const nmj = (id) => (id ? JOB.users?.[id] || `#${id}` : '');
  const ps = new Map(postSort.map((x) => [x.pallet_id, x]));
  const tags = [...new Set(rows.map((r) => r.pallet_tag))];
  const body = tags.map((t, i) => { const rs = rows.filter((r) => r.pallet_tag === t); const sum = (k) => rs.reduce((a, r) => a + r[k], 0);
    const codes = {}; rs.forEach((r) => JSON.parse(r.reject_codes || '[]').forEach((x) => { codes[x.code] = (codes[x.code] || 0) + x.qty; }));
    const x = ps.get(t); const cs = checks.filter((c) => c.pallet_tag === t);
    const redo = x ? x.stacks.filter((k) => k.fails).map((k) => `${k.stack}${k.fails >= 2 ? ' → คัดใหม่' : ' สุ่มซ้ำ'}`).join(', ') + (x.whole ? ' · คัดใหม่ทั้งพาเลท' : '') : '';
    return `<tr><td class="c">${i + 1}</td><td class="c">${esc(t)}</td><td class="c">${esc([...new Set(rs.map((r) => r.room_code).filter(Boolean))].join(', '))}</td><td class="r">${num(sum('packs_in'))}</td><td class="r">${num(sum('packs_pass'))}</td><td class="r">${num(sum('packs_reject'))}</td>
      <td>${esc(Object.entries(codes).map(([c, n]) => `${c}:${n}`).join(', '))}</td><td class="c">${cs.map((c) => `${c.stack_no}${c.result === 'pass' ? '✓' : '✗'}`).join(' ')}</td><td class="small">${esc(redo)}</td>
      <td class="small">${esc([...new Set(rs.flatMap((r) => R.crewNames(JSON.parse(r.crew || 'null'))))].join(', ') || [...new Set(rs.map((r) => nmj(r.sorted_by)))].join(', '))}</td><td class="small">${esc([...new Set(cs.map((c) => nmj(c.checked_by)))].join(', '))}</td></tr>`; }).join('');
  const dsp = job.reject_dispo ? JSON.parse(job.reject_dispo) : null;
  const dSum = dsp ? R.DISPO.reduce((a, [k]) => a + Number(dsp[k] || 0), 0) : 0;
  const html = `<table><tr><th>ลำดับ</th><th>พาเลท</th><th>ห้อง</th><th>คัด (ชิ้น)</th><th>ผ่าน</th><th>คัดออก</th><th>รหัสคัดออก</th><th>สุ่มหลังคัด (ตั้ง ✓/✗)</th><th>สุ่มซ้ำ / คัดใหม่</th><th>พนักงานคัด</th><th>QC ผู้สุ่ม</th></tr>${body}
    <tr><th colspan="3">รวม</th><th class="r">${num(recon.sorted)}</th><th class="r">${num(recon.pass)}</th><th class="r">${num(recon.reject)}</th><th colspan="5"></th></tr></table>
    <table style="margin-top:8px"><tr><td class="sec" colspan="6">ปลายทางสินค้าคัดออก (ชิ้น) — ตลาดรอง/บริจาค ได้เฉพาะ Minor ด้านรูปลักษณ์</td></tr>
    <tr>${R.DISPO.map(([k, t]) => `<th>${t}</th><td class="c">${dsp ? num(dsp[k]) : ''}</td>`).join('')}</tr>
    <tr><th>รวมปลายทาง</th><td class="c">${dsp ? num(dSum) : ''}</td><th>ผลต่างกับคัดออก (= 0)</th><td class="c">${dsp ? num(recon.reject - dSum) : ''}</td><th>ผู้รับ (ตลาด/บริจาค)</th><td>${esc(dsp?.recipient || '')}</td></tr></table>
    ${daily.length > 1 ? `<h3>สรุปการคัดรายวัน</h3><table><tr><th>วันที่</th><th>ห้อง</th><th>พาเลท</th><th>คัด (ชิ้น)</th><th>ผ่าน</th><th>คัดออก</th><th>ยอดสะสม</th></tr>
    ${daily.map((x) => `<tr><td class="c">${fmtDate(x.date)}</td><td class="c">${esc(x.rooms.join(', '))}</td><td class="c">${x.pallets}</td><td class="r">${num(x.packs_in)}</td><td class="r">${num(x.pass)}</td><td class="r">${num(x.reject)}</td><td class="r">${num(x.cumulative)}</td></tr>`).join('')}</table>` : ''}
    <h3>กระทบยอด</h3><table><tr><th>ยอดรับเข้าคัด</th><th>ผ่าน</th><th>คัดออก</th><th>ผลต่าง (= 0)</th></tr>
    <tr><td class="c">${recon.expected == null ? '' : num(recon.expected)}</td><td class="c">${num(recon.pass)}</td><td class="c">${num(recon.reject)}</td><td class="c"><b>${recon.diff == null ? '' : num(recon.diff)}</b></td></tr></table>
    <table style="margin-top:8px"><tr><td class="sec">ปล่อยสินค้า</td></tr>
    <tr><td>${box(job.status === 'released')} ปล่อยเข้าคลัง Q20 จำนวน <b>${job.status === 'released' ? num(recon.pass) : '..................'}</b> ซอง (= รวมผ่าน) &nbsp;&nbsp; ${box(job.status === 'hold' || !!job.hold_decision)} Hold (เหตุผล) ${esc(job.hold_reason || '')}${job.hold_decision ? ` → ${job.hold_decision} ${esc(job.hold_decision_note || '')}` : ''}</td></tr></table>`;
  printDoc({ landscape: true, formCode: 'FO-VPR-WH-02', formName: WH02, subtitle: 'ใบคัดและปล่อยสินค้า (1 แผ่น / 1 Lot · 1 บรรทัด / 1 พาเลท)', ref: 'WI-VPR-WH-02',
    header: { 'วันที่คัด': daily.length ? [...new Set([daily[0].date, daily.at(-1).date])].map(fmtDate).join(' – ') : '', 'ชื่อสินค้า': `${job.product_name}${job.name_en ? ' / ' + job.name_en : ''}`, 'Item code': job.product_code || '-', 'Lot': job.lot_no, 'MFD / BBD': `${dmy(job.mfd)} / ${dmy(job.bbd)}`,
      'ประเภทงานคัด': job.strict_mode ? '☐ ปกติ  ☑ เข้มงวด' : '☑ ปกติ  ☐ เข้มงวด', 'ตำหนิที่เน้น': job.focus || '-' },
    html, signers: [{ role: 'หัวหน้า QC (ลงนามปล่อย)', name: nmj(job.released_by), at: job.released_at }, { role: 'คลัง (รับเข้า Q20 / WMS)' },
      { role: 'Head of Technical (อนุมัติปลายทาง)', name: nmj(job.dispo_approved_by), at: job.dispo_approved_at }] });
}

// app.js/app2.js may already have rendered before this module loaded
if (ME && location.hash.startsWith('#/fg')) route();
