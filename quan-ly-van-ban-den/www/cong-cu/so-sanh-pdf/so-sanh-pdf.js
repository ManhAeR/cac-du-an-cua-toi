import { moPdf, docChu } from '/cong-cu/pdf-xem.js';
const ban = [null, null], nhan = [...document.querySelectorAll('.cc-tha b')], CHU = nhan.map(b => b.textContent);   // đoạn văn của bản cũ, bản mới
const luot = [0, 0];   // chọn lại tệp cho một ô khi tệp trước còn đang đọc: chỉ nhận tệp chọn sau

vungTha(/\.pdf$/i, async (tep, o) => {
  if (o < 0) o = ban[0] && !ban[1] ? 1 : 0;   // thả ngoài hai ô: vào ô còn trống
  const loi = []; boKetQua();
  for (const [j, f] of tep.entries()) {
    const i = (o + j) % 2, l = ++luot[i]; ban[i] = null; nhan[i].textContent = 'Đang đọc ' + f.name + '…';
    try {
      const pdf = await moPdf(f); let t; try { t = (await docChu(pdf)).flat().map(d => d.chu); } finally { pdf.destroy(); }
      if (!t.length) throw new Error(f.name + ': không có chữ, có thể là bản quét (scan).');
      if (l !== luot[i]) continue;
      ban[i] = t; nhan[i].textContent = f.name;
    } catch (e) { console.warn(e); loi.push(e.message); if (l === luot[i]) nhan[i].textContent = CHU[i]; }
  }
  if (loi.length) baoLoi(loi.join('\n'));
  if (ban.every(Boolean)) try { soSanh(...ban); } catch (e) { baoLoi(e.message); }
});
