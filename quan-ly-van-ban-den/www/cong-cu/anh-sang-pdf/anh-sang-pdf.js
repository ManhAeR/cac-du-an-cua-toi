let ds = [];   // [{ tep, url }]

function ve() {
  document.body.classList.toggle('cc-co-tep', ds.length > 0);
  $('#khungDs').hidden = !ds.length; $('#lam').disabled = !ds.length;
  $('#ds').innerHTML = ds.map((x, i) => dongTep(x.tep.name, co(x.tep.size), i, nutXep(i, ds.length) + nutBo, `<img class="anh" src="${x.url}" alt="" draggable="false">`)).join('');
  $('#ds').querySelectorAll('li').forEach(li => li.draggable = true);
}
danhSach($('#ds'), () => ds, ve);
$('#kho').onchange = () => { $('#oLe').hidden = $('#kho').value === 'anh'; };
$('#xoaHet').onclick = () => { ds.forEach(x => URL.revokeObjectURL(x.url)); ds = []; baoLoi(''); ve(); };
$('#lam').onclick = () => dangLam($('#lam'), 'Đang tạo PDF…', async chu => {
  const d = await PDFLib.PDFDocument.create(), A4 = [595.28, 841.89], le = $('#kho').value === 'a4' ? $('#le').value * 72 / 25.4 : 0;
  for (const [i, x] of ds.entries()) {
    chu(`Đang xử lý ảnh ${i + 1}/${ds.length}…`);
    const c = raCanvas(await docAnh(x.tep)), a = await d.embedJpg(await (await thanhBlob(c)).arrayBuffer()), ngang = c.width > c.height;
    const [W, H] = $('#kho').value === 'a4' ? (ngang ? [A4[1], A4[0]] : A4) : [c.width * 72 / 150, c.height * 72 / 150];   // vừa bằng ảnh: coi như ảnh 150 dpi
    const k = Math.min((W - 2 * le) / c.width, (H - 2 * le) / c.height), w = c.width * k, h = c.height * k;
    d.addPage([W, H]).drawImage(a, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h });
  }
  await luuPdf(d, boDuoi(ds[0].tep.name) + '.pdf');
});
vungTha(DUOI_ANH, tep => { ds.push(...tep.map(t => ({ tep: t, url: URL.createObjectURL(t) }))); ve(); });
