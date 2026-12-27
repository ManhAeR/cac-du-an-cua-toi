let t = null;

$('#cach').onchange = () => { const cum = $('#cach').value === 'cum'; $('#oTrang').hidden = cum; $('#oCum').hidden = !cum; };
$('#lam').onclick = () => dangLam($('#lam'), 'Đang tách…', async chu => {
  const goc = boDuoi(t.ten);
  const tach = async ds => { const d = await PDFLib.PDFDocument.create(); (await d.copyPages(t.doc, ds)).forEach(p => d.addPage(p)); return d; };
  if ($('#cach').value === 'trich') {
    if (!$('#trang').value.trim()) throw new Error('Hãy ghi các trang cần lấy, ví dụ: 1-3, 5, 8-10.');
    return luuPdf(await tach(dsTrang($('#trang').value, t.trang)), goc + ' - trích trang.pdf');
  }
  const cum = Math.floor(+$('#cum').value); if (!(cum >= 1)) throw new Error('Số trang mỗi tệp phải từ 1 trở lên.');
  const ra = [];
  for (let a = 1; a <= t.trang; a += cum) {
    const b = Math.min(a + cum - 1, t.trang); chu(`Đang tách trang ${a}/${t.trang}…`);
    const d = await tach(Array.from({ length: b - a + 1 }, (_, i) => a - 1 + i));
    ra.push([`${goc} - trang ${a === b ? a : a + '-' + b}.pdf`, new Blob([await d.save()], { type: 'application/pdf' })]);
  }
  await taiNhieu(ra, goc + ' - đã tách.zip');
});
motPdf(x => { t = x; });
