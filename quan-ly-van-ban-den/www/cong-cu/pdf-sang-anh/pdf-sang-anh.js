import { moPdf, veTrang, thanhAnh } from '/cong-cu/pdf-xem.js';
let t = null;

$('#lam').onclick = () => dangLam($('#lam'), 'Đang chuyển…', async chu => {
  const trang = dsTrang($('#trang').value, t.trang), loai = $('#dang').value, ra = [];
  for (const i of trang) {
    chu(`Đang chuyển trang ${ra.length + 1}/${trang.length}…`);
    ra.push([`${t.ten} - trang ${i + 1}.${loai === 'png' ? 'png' : 'jpg'}`, await thanhAnh(await veTrang(t.pdf, i, () => $('#dpi').value / 72), 'image/' + loai)]);
  }
  await taiNhieu(ra, t.ten + ' - ảnh.zip');
});
motPdf(x => { if (t) t.pdf.destroy(); t = x; }, async f => { const pdf = await moPdf(f); return { ten: boDuoi(f.name), trang: pdf.numPages, pdf }; });
