let ds = [];   // [{ ten, nguon: tên tệp, hang }] – mỗi trang tính có dữ liệu là một dòng

function ve() {
  document.body.classList.toggle('cc-co-tep', ds.length > 0);
  $('#khungDs').hidden = !ds.length; $('#lam').disabled = !ds.length;
  $('#ds').innerHTML = ds.map((x, i) => dongTep(x.ten, `${x.hang.length.toLocaleString('vi-VN')} dòng`, i, nutXep(i, ds.length) + nutBo)).join('');
  $('#ds').querySelectorAll('li').forEach(li => li.draggable = true);
}
// Nối các dòng, khớp cột theo tên (không phân biệt hoa thường, khoảng trắng); cột chỉ có ở một bảng thì bảng khác để trống
function noiBang(ds, hangDau, themNguon) {
  const cot = new Map(), dau = [], ra = [];
  for (const b of ds) {
    if (b.hang.length < hangDau) throw new Error(`${b.ten}: không có hàng thứ ${hangDau} để làm tiêu đề cột.`);
    const lan = {}, rong = b.hang.reduce((r, h, i) => i < hangDau - 1 ? r : Math.max(r, h.length), 0);
    const viTri = Array.from({ length: rong }, (_, i) => {
      const chu = String(b.hang[hangDau - 1][i] ?? '').replace(/\s+/g, ' ').trim() || `Cột ${i + 1}`, goc = chu.toLowerCase().normalize('NFC');
      const khoa = goc + '\n' + (lan[goc] = (lan[goc] || 0) + 1);   // hai cột trùng tên trong một bảng vẫn là hai cột
      if (!cot.has(khoa)) { cot.set(khoa, dau.length); dau.push(chu); }
      return cot.get(khoa);
    });
    for (const h of b.hang.slice(hangDau)) { if (h.every(v => v === '')) continue; const r = []; h.forEach((v, i) => r[viTri[i]] = v); ra.push([r, b.nguon]); }
  }
  return [themNguon ? [...dau, 'Nguồn'] : dau, ...ra.map(([r, nguon]) => { const h = dau.map((_, i) => r[i] ?? ''); if (themNguon) h.push(nguon); return h; })];
}
danhSach($('#ds'), () => ds, ve);
$('#cach').onchange = () => { $('#oNoi').hidden = $('#cach').value !== 'noi'; };
$('#xoaHet').onclick = () => { ds = []; baoLoi(''); ve(); };
$('#lam').onclick = () => dangLam($('#lam'), 'Đang gộp…', async () => {
  const hang = Math.floor(+$('#hang').value); if (!(hang >= 1)) throw new Error('Hàng tiêu đề phải từ 1 trở lên.');
  const bang = $('#cach').value === 'noi' ? [{ ten: 'Bảng gộp', hang: noiBang(ds, hang, $('#nguon').checked) }] : ds;
  if (bang.some(b => b.hang.length > 1048576)) throw new Error('Bảng gộp dài quá 1.048.576 dòng, Excel không mở được. Hãy gộp ít tệp hơn.');
  taiVe(await vietXlsx(bang), 'Bảng gộp.xlsx');
});
vungTha(/\.(xlsx|xlsm|xls|csv)$/i, async tep => {
  const loi = [];
  for (const f of tep) try {
    const b = await docBang(f); if (!b.length) loi.push(f.name + ': không có dữ liệu');
    ds.push(...b.map(x => ({ ten: b.length > 1 ? boDuoi(f.name) + ' - ' + x.ten : boDuoi(f.name), nguon: f.name, hang: x.hang })));
  } catch (e) { loi.push(e.message); }
  if (loi.length) baoLoi(loi.join('\n'));
  ve();
});
