let ds = [];   // tệp PDF đã đọc (docPdf)
const chu = $('.cc-tha b'), CHU = chu.textContent;

async function them(tep) {
  const loi = [];
  chu.textContent = 'Đang đọc tệp…';
  for (const f of tep) try { ds.push(await docPdf(f)); } catch (e) { console.warn(e); loi.push(e.message); }
  chu.textContent = CHU;
  if (loi.length) baoLoi('Không thêm được:\n' + loi.join('\n'));
  ve();
}
function ve() {
  document.body.classList.toggle('cc-co-tep', ds.length > 0);
  $('#khungDs').hidden = !ds.length;
  $('#ds').innerHTML = ds.map((x, i) => dongTep(x.ten, `${x.trang} trang · ${co(x.co)}${x.ky ? ' · có chữ ký số' : ''}`, i, nutXep(i, ds.length) + nutBo)).join('');
  $('#ds').querySelectorAll('li').forEach(li => li.draggable = true);
  $('#soTep').textContent = ds.length;
  $('#soTrang').textContent = ds.reduce((t, x) => t + x.trang, 0);
  $('#lam').disabled = ds.length < 2;
  $('#ten').placeholder = ds.length ? boDuoi(ds[0].ten) + ' - gộp' : 'Tự đặt theo tệp đầu tiên';
  baoKy(ds.some(x => x.ky));
}
danhSach($('#ds'), () => ds, ve);
$('#xoaHet').onclick = () => { ds = []; $('#ten').value = ''; baoLoi(''); ve(); };
$('#lam').onclick = () => dangLam($('#lam'), 'Đang gộp…', async () => {
  const ra = await PDFLib.PDFDocument.create();
  for (const x of ds) (await ra.copyPages(x.doc, x.doc.getPageIndices())).forEach(p => ra.addPage(p));
  await luuPdf(ra, tenAnToan(($('#ten').value.trim() || $('#ten').placeholder).replace(/\.pdf$/i, '')) + '.pdf');
});
vungTha(/\.pdf$/i, them);
