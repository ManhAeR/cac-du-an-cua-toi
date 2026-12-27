const mat = [null, null];   // [{ b: ảnh, xoay, vung }] mặt trước, mặt sau

function ve(i) {
  const o = document.querySelectorAll('.cc-the')[i], m = mat[i], khung = o.querySelector('.cc-khung');
  const c = raCanvas(m.b, 2400, m.xoay); m.c = c;
  c.setAttribute('aria-label', 'Ảnh ' + (i ? 'mặt sau' : 'mặt trước'));
  khung.replaceChildren(c);
  const vien = document.createElement('div'); vien.className = 'cc-vung giu'; khung.append(vien);
  const dat = () => ['left', 'top', 'width', 'height'].forEach((k, j) => vien.style[k] = m.vung[j] * 100 + '%');
  dat(); khoanhVung(c, v => { m.vung = v; dat(); });
  o.querySelector('.cc-hang').hidden = false; o.classList.add('co-anh'); o.querySelector('.cc-tha b').textContent = 'Chọn ảnh khác';
  $('#lam').disabled = !mat.every(Boolean);
}
document.querySelectorAll('.cc-the').forEach((o, i) => {
  o.querySelector('.xoay').onclick = () => { mat[i].xoay = (mat[i].xoay + 90) % 360; mat[i].vung = [0, 0, 1, 1]; ve(i); };
  o.querySelector('.tron').onclick = () => { mat[i].vung = [0, 0, 1, 1]; ve(i); };
});
$('#lam').onclick = () => dangLam($('#lam'), 'Đang tạo PDF…', async () => {
  const d = await PDFLib.PDFDocument.create(), MM = 72 / 25.4, p = d.addPage([210 * MM, 297 * MM]), k = +$('#co').value, W = 85.6 * MM * k, H = 54 * MM * k, HO = 12 * MM;
  for (const [i, { c, vung: [x, y, w, h] }] of mat.entries()) {
    const t = document.createElement('canvas'); t.width = Math.max(1, Math.round(w * c.width)); t.height = Math.max(1, Math.round(h * c.height));
    t.getContext('2d').drawImage(c, x * c.width, y * c.height, w * c.width, h * c.height, 0, 0, t.width, t.height);
    const a = await d.embedJpg(await (await thanhBlob(t, 'image/jpeg', .93)).arrayBuffer()), n = Math.min(W / t.width, H / t.height), aw = t.width * n, ah = t.height * n;   // giữ tỷ lệ, không kéo méo
    p.drawImage(a, { x: (p.getWidth() - aw) / 2, y: p.getHeight() - 25 * MM - H - i * (H + HO) + (H - ah) / 2, width: aw, height: ah });
  }
  await luuPdf(d, 'CCCD 2 mặt.pdf');
});
vungTha(DUOI_ANH, async (tep, o) => {
  if (o < 0) o = mat[0] && !mat[1] ? 1 : 0;   // thả ngoài hai ô: vào ô còn trống
  for (const [j, f] of tep.entries()) {
    const i = (o + j) % 2;
    try { mat[i] = { b: await docAnh(f), xoay: 0, vung: [0, 0, 1, 1] }; ve(i); } catch (e) { baoLoi(e.message); }
  }
});
