// QMS-VPR main app · home = one card per module, top bar instead of the side menu.
// Loaded after app.js / photos.js / app2.js. The FG import receiving & sorting module is a separate dock app at /fg/.
'use strict';

// Dashboard & KPI moves from the home page to its own card (app2.js has already added its Phase 2 alerts to it)
PAGES['#/dashboard'] = PAGES['#/'];

// icon + one-line description per module (labels come from NAV, so menu renames flow through)
const MOD = {
  '#/dashboard': ['📊', 'วัตถุประสงค์ KPI การแจ้งเตือน และสินค้าใกล้หมดอายุ'],
  '/fg/': ['🚚', 'ตรวจตู้ สุ่มพาเลท คัด 100% และปล่อย Lot (FO-VPR-WH-01/02) · แอปแยกสำหรับมือถือ'],
  '#/ncr': ['⛔', 'สินค้า Hold, NCR และการตัดสินของ Head of Technical'],
  '#/dispatch': ['📦', 'จ่ายสินค้าแบบ FEFO และตรวจอายุคงเหลือก่อนส่ง'],
  '#/env': ['🌡️', 'บันทึกอุณหภูมิ/ความชื้นคลังรอบเช้า-บ่าย'],
  '#/trace': ['🔎', 'สอบกลับไปข้างหน้า/ย้อนหลัง และซ้อมเรียกคืนสินค้า'],
  '#/complaints': ['📣', 'รับเรื่อง สอบสวน และตอบข้อร้องเรียนลูกค้า'],
  '#/capa': ['🛠️', 'ใบขอให้แก้ไข (CAR) วิเคราะห์สาเหตุ และทวนสอบประสิทธิผล'],
  '#/prp': ['✅', 'Checklist GHPs/PRP ประจำวัน/สัปดาห์ และ Food Defense'],
  '#/haccp': ['🧪', 'แผน HACCP, การวิเคราะห์อันตราย และ OPRP'],
  '#/threats': ['🛡️', 'ประเมินภัยคุกคาม (TACCP) และการปลอมปน (VACCP)'],
  '#/training': ['🎓', 'Training Matrix ประวัติการอบรม และตรวจสุขภาพประจำปี'],
  '#/supplier': ['🏭', 'ประเมินผู้ผลิต/ผู้ขาย และใบ SCAR'],
  '#/docs': ['📁', 'Master List, SOP/WI/แบบฟอร์ม และคำขอ DAR'],
  '#/audit': ['📋', 'แผนตรวจติดตามภายใน และ Gap Assessment'],
  '#/master': ['🗂️', 'SKU ผู้ผลิต และลูกค้า'],
  '#/log': ['🧾', 'บันทึกทุกการแก้ไขและการลงนาม (ALCOA+)'],
  '#/users': ['👤', 'บัญชีผู้ใช้ แผนก ตำแหน่ง และค่าตั้งเกณฑ์'],
};
// legacy receiving/sorting screens (before the FG module) stay reachable from the FG app, not as cards
const LEGACY = ['#/receiving', '#/sorting'];
// hidden for now (Neng 2026-12-07): QC's part ends at 100% sorting + daily summary; dispatch is the warehouse's job outside this app.
// Page, API and data stay, so traceability/mass balance still read old dispatch records and the card can come back by removing it here.
const HIDDEN = ['#/dispatch'];
function moduleGroups() {
  return NAV.map(([g, items]) => {
    let list = items.map(([href, t]) => [href === '#/' ? '#/dashboard' : href, href === '#/' ? 'Dashboard & KPI' : t])
      .filter(([href]) => !LEGACY.includes(href) && !HIDDEN.includes(href) && href !== '#/fg');
    if (g === 'หน้างาน') list = [['/fg/', 'ตรวจรับ & คัด FG นำเข้า'], ...list];
    return [g, list];
  });
}

PAGES['#/'] = async () => {
  const [d, fg] = await Promise.all([api('/dashboard').catch(() => null), api('/fg/lots?filter=open').catch(() => null)]);
  const c = d?.counts || {};
  const s = fg?.summary || {};
  const pill = (n, label, cls = 'amber') => (n ? `<span class="badge b-${cls}">${n} ${label}</span>` : '');
  const extra = {
    '/fg/': pill(s.hold, 'Hold', 'red') + pill(s.pcUnsigned, 'PC รอลงนาม') + pill((s.receiving || 0) + (s.sorting || 0), 'งานค้าง', 'blue'),
    '#/ncr': pill(c.ncrOpen, 'NCR เปิด', 'red') + pill(c.ncrOverdue, 'เกินกำหนด', 'red'),
    '#/capa': pill(c.capaOpen, 'CAR ค้าง') + pill(c.capaOverdue, 'เกินกำหนด', 'red'),
    '#/docs': pill(c.darOpen, 'DAR ค้าง') + pill(c.darOverdue, 'DAR เกินกำหนด', 'red') + pill(d?.unacked?.length, 'รอรับทราบ'),
    '#/dashboard': pill(c.hold, 'พาเลท Hold', 'red'),
  };
  const groups = moduleGroups().filter(([, list]) => list.length);
  return `<h1>สวัสดี ${esc(ME.name)}</h1><div class="sub">เลือกโมดูลที่ต้องการ · ${esc(ME.roleName)}${ME.deptName ? ' · ' + esc(ME.deptName) : ''}</div>
    ${groups.map(([g, list]) => `<h2 class="mod-grp">${esc(g)}</h2><div class="mods">${list.map(([href, t]) => {
      const [icon, desc] = MOD[href] || ['📄', ''];
      const app = href.startsWith('/');
      return `<a class="mod${app ? ' app' : ''}" href="${href}"><span class="ic" aria-hidden="true">${icon}</span>
        <span class="tx"><b>${esc(t)}</b>${app ? ' <span class="badge b-x">แอปแยก ↗</span>' : ''}<small>${esc(desc)}</small>${extra[href] ? `<span class="pills">${extra[href]}</span>` : ''}</span></a>`;
    }).join('')}</div>`).join('')}
    <p class="muted" style="font-size:12px;margin-top:18px">บันทึกตรวจรับแบบเดิม (ก่อนใช้แอปตรวจ FG): <a href="#/receiving">ตรวจรับตู้/พาเลทเดิม</a> · <a href="#/sorting">ใบคัดเดิม</a></p>`;
};

// old links into the FG module (e.g. #/fg/lot?id=…) now open the FG dock app
const toFgApp = async () => { location.replace('/fg/' + location.hash); return '<div class="center muted">กำลังเปิดแอปตรวจรับ FG…</div>'; };
['#/fg', '#/fg/new', '#/fg/lot'].forEach((k) => { PAGES[k] = toFgApp; });

// top bar replaces the side menu; ☰ opens a compact module list for quick switching
shell = function shell(content) {
  const h = (location.hash || '#/').split('?')[0];
  const cur = moduleGroups().flatMap(([, l]) => l).find(([href]) => href === h);
  const quick = moduleGroups().map(([g, list]) => `<div class="grp">${esc(g)}</div>${list.map(([href, t]) => `<a href="${href}" class="${href === h ? 'active' : ''}">${(MOD[href] || ['📄'])[0]} ${esc(t)}</a>`).join('')}`).join('');
  return `<header class="topbar"><a class="brand" href="#/"><img src="/vpr-logo.png" alt=""><span>QMS-VPR<small>FSMS · ISO 22000 · GHPs/HACCP</small></span></a>
      ${h !== '#/' ? `<a class="home-btn" href="#/">← โมดูลทั้งหมด</a>` : ''}<span class="sp"></span>
      <button class="sec" id="menu" type="button" aria-label="เมนูโมดูล">☰<span class="hide-sm"> โมดูล</span></button>
      <span class="who hide-sm">${esc(ME.name)}<br><span class="muted">${esc(ME.roleName)}</span></span><a href="#" id="logout">ออกจากระบบ</a></header>
    <nav class="quick" id="side">${quick}</nav>
    <main class="wide-main">${cur && h !== '#/' ? `<div class="crumb">${(MOD[h] || ['📄'])[0]} ${esc(cur[1])}</div>` : ''}<div id="page">${content}</div></main>`;
};
document.addEventListener('click', (e) => { if (e.target.closest('#side a')) $('#side')?.classList.remove('open'); });

start();
