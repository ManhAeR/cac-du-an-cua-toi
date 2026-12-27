let ds = [];   // [{ tep, loi }]

function ve() {
  document.body.classList.toggle('cc-co-tep', ds.length > 0);
  $('#khungDs').hidden = !ds.length; $('#lam').disabled = dangBan || !ds.length;
  $('#ds').innerHTML = ds.map((x, i) => dongTep(x.tep.name, co(x.tep.size) + (x.loi ? ' · ' + x.loi : ''), i, nutBo, undefined, x.loi)).join('');
}
danhSach($('#ds'), () => ds, ve);
$('#xoaHet').onclick = () => { ds = []; baoLoi(''); ve(); };
$('#lam').onclick = () => dangLam($('#lam'), 'Đang đổi…', async chu => {
  const ra = [], lam = [...ds];
  for (const [i, x] of lam.entries()) {
    chu(`Đang đổi ảnh ${i + 1}/${lam.length}…`); x.loi = null;
    try { const b = await heic2any({ blob: x.tep, toType: 'image/jpeg', quality: .92 }); ra.push([boDuoi(x.tep.name) + '.jpg', [].concat(b)[0]]); }
    catch (e) { console.warn(e); x.loi = 'không đọc được ảnh này'; }
  }
  ve();
  if (!ra.length) throw new Error('Không đổi được ảnh nào.');
  await taiNhieu(ra, 'Ảnh JPG.zip');
});
vungTha(/\.hei[cf]$/i, tep => { ds.push(...tep.map(t => ({ tep: t }))); ve(); });
