// QMS-VPR · photos / attachments (shared by the main QMS app and the FG dock app). Uses the globals of app.js.
'use strict';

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
