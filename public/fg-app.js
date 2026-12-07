// QMS-VPR · FG dock app shell (/fg/): mobile-first screen for FG import receiving, sampling, 100% sorting and release.
// Same Worker, D1 database and login session as the main QMS app; only the FG pages (public/fg.js) are reachable here.
// Shared helpers (api, modal, sign, printDoc, login …) come from app.js; photos from photos.js.
'use strict';

const MAIN_APP = '/';
// any non-FG page (Hold/NCR list, trace, legacy receiving …) opens in the main QMS app
const toMain = async () => { location.href = MAIN_APP + (location.hash || ''); return '<div class="center muted">กำลังเปิดระบบ QMS หลัก…</div>'; };

// top bar + bottom tab bar instead of the QMS side menu (#menu / #side / #logout are wired by route() in app.js)
shell = function shell(content) {
  const h = (location.hash || '#/fg').split('?')[0];
  const f = sessionStorage.fgFilter || 'open';
  const worker = ['QC', 'QCH', 'HOT'].includes(ME?.role);
  const home = h === '#/fg' || h.startsWith('#/fg/container') || h === '#/fg/lot';
  const tab = (href, icon, label, on, attrs = '') => `<a href="${href}" class="${on ? 'on' : ''}" ${attrs}><span aria-hidden="true">${icon}</span>${label}</a>`;
  return `<header class="fg-top"><a class="brand" href="#/fg"><img src="/vpr-logo.png" alt=""><span>ตรวจรับ & คัด FG<small>FO-VPR-WH-01/02</small></span></a>
      <span class="sp"></span><span class="who">${esc(ME.name)}<small>${esc(ME.roleName)}</small></span>
      <button type="button" id="menu" aria-label="เมนู">☰</button></header>
    <nav class="fg-sheet" id="side"><a href="${MAIN_APP}">🏠 กลับระบบ QMS หลัก (โมดูลทั้งหมด)</a><a href="${MAIN_APP}#/ncr">⛔ Hold / NCR ทั้งระบบ</a>
      <a href="${MAIN_APP}#/trace">🔎 สอบกลับ / Mock recall</a><a href="#" id="logout">ออกจากระบบ</a></nav>
    <main class="fg-main"><div id="page">${content}</div></main>
    <nav class="fg-tabs">${tab('#/fg', '📋', 'ตู้ / งานค้าง', home && f !== 'hold' && f !== 'released', 'data-fgtab="open"')}
      ${worker ? tab('#/fg/new', '➕', 'ตรวจรับตู้ใหม่', h === '#/fg/new') : ''}
      ${tab('#/fg/sort', '✂', 'คัด 100%', h.startsWith('#/fg/sort') || h.startsWith('#/fg/room') || h.startsWith('#/fg/job'))}
      ${tab('#/fg', '⛔', 'Hold', h === '#/fg' && f === 'hold', 'data-fgtab="hold"')}
      ${tab('#/fg', '✅', 'ปล่อยแล้ว', h === '#/fg' && f === 'released', 'data-fgtab="released"')}</nav>`;
};
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-fgtab]');
  if (t) { e.preventDefault(); sessionStorage.fgFilter = t.dataset.fgtab; if (location.hash.split('?')[0] === '#/fg') route(); else location.hash = '#/fg'; }
  if (e.target.closest('#side a')) $('#side')?.classList.remove('open');
});

// login screen titled for this app
const mainLogin = loginScreen;
loginScreen = async function loginScreen() {
  await mainLogin();
  const h = $('.login h1'); if (h && h.textContent === 'QMS-VPR') { h.textContent = 'ตรวจรับ & คัด FG นำเข้า'; h.insertAdjacentHTML('afterend', '<p class="muted" style="margin:0">ใช้ชื่อผู้ใช้และรหัสผ่านเดียวกับระบบ QMS-VPR</p>'); }
};

// called once fg.js (ES module) has registered the FG pages
function fgAppStart() {
  for (const k of Object.keys(PAGES)) if (!k.startsWith('#/fg')) PAGES[k] = toMain;
  PAGES['#/'] = PAGES['#/fg'];
  if (!location.hash || location.hash === '#/') history.replaceState(null, '', '#/fg');
  start();
}
