let tep = null, goc = null, vung = [];
const c = $('#c');

function ve() {
  c.width = goc.width; c.height = goc.height;
  const g = c.getContext('2d'); g.drawImage(goc, 0, 0); g.fillStyle = '#000';
  // nới ra trọn điểm ảnh: không để lộ mép chữ
  for (const [x, y, w, h] of vung) { const a = Math.floor(x * c.width), b = Math.floor(y * c.height); g.fillRect(a, b, Math.ceil((x + w) * c.width) - a, Math.ceil((y + h) * c.height) - b); }
  $('#hoanTac').disabled = $('#xoaHet').disabled = !vung.length;
}
khoanhVung(c, v => { vung.push(v); ve(); });
$('#hoanTac').onclick = () => { vung.pop(); ve(); };
$('#xoaHet').onclick = () => { vung = []; ve(); };
$('#lam').onclick = () => dangLam($('#lam'), 'Đang tạo ảnh…', async () => {
  const png = /\.(png|gif|bmp|webp|avif)$/i.test(tep.name);
  taiVe(await thanhBlob(c, png ? 'image/png' : 'image/jpeg', .93), boDuoi(tep.name) + ' - đã che.' + (png ? 'png' : 'jpg'));
});
vungTha(DUOI_ANH, async ([f]) => {
  let b; try { b = await docAnh(f); } catch (e) { return baoLoi(e.message); }
  if (b.width * b.height > 60e6) return baoLoi('Ảnh quá lớn (trên 60 triệu điểm ảnh).');
  tep = f; goc = b; vung = []; ve();
  document.body.classList.add('cc-co-tep'); $('#khungAnh').hidden = false; $('#lam').disabled = false;
});
