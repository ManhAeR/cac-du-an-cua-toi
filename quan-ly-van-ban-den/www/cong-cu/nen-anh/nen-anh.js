const DUOI = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const TOI_DA = 60e6;   // điểm ảnh; canvas lớn hơn dễ hết bộ nhớ
let ds = [];   // [{ tep, url, ra, chu, loi }]

const veAnh = (anh, w, h, nen) => {
  const c = document.createElement('canvas'), k = Math.min(1, Math.sqrt(TOI_DA / (w * h)));
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext('2d'); if (!g) throw new Error('máy không đủ bộ nhớ cho ảnh này');
  if (nen) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
  g.imageSmoothingQuality = 'high'; g.drawImage(anh, 0, 0, c.width, c.height);
  return c;
};
const xuat = (c, loai, q) => new Promise((ok, hong) => c.toBlob(b => b ? ok(b) : hong(new Error('ảnh quá lớn')), loai, q));

async function nenMot(x, loai, cach, ngang) {
  const anh = new Image(); anh.src = x.url;
  try { await anh.decode(); } catch (e) { throw new Error('trình duyệt không đọc được ảnh này'); }
  let w = anh.naturalWidth, h = anh.naturalHeight;
  if (ngang && w > ngang) { h = Math.round(h * ngang / w); w = ngang; }
  const nho = w < anh.naturalWidth, jpg = loai === 'image/jpeg', gioiHan = /^kb/.test(cach) && loai !== 'image/png' ? cach.slice(2) * 1024 : 0;
  let ra, c;
  if (!gioiHan) { c = veAnh(anh, w, h, jpg); ra = await xuat(c, loai, cach.startsWith('kb') ? undefined : cach / 100); }
  // Dưới N KB: dò mức chất lượng cao nhất còn lọt; mức thấp nhất vẫn quá thì thu nhỏ ảnh rồi dò lại
  else for (let k = 1; !ra; k *= .8) {
    c = veAnh(anh, w * k, h * k, jpg);
    let thap = .35, cao = .95, thu = await xuat(c, loai, thap);
    if (thu.size > gioiHan) { if (Math.max(c.width, c.height) < 200) ra = thu; continue; }
    ra = thu;
    for (let i = 0; i < 6; i++) { const q = (thap + cao) / 2; thu = await xuat(c, loai, q); if (thu.size <= gioiHan) { ra = thu; thap = q; } else cao = q; }
  }
  // Ảnh gốc đã gọn: nén lại chỉ làm nặng thêm thì giữ nguyên
  if (!nho && ra.size >= x.tep.size && x.tep.type === loai) { x.ra = x.tep; x.chu = 'đã gọn sẵn, giữ nguyên ảnh gốc'; return; }
  x.ra = ra; x.chu = `còn ${co(ra.size)} · ${c.width} × ${c.height}`;
}
function ve() {
  const xong = ds.filter(x => x.ra);
  document.body.classList.toggle('cc-co-tep', ds.length > 0);
  $('#khungDs').hidden = !ds.length; $('#lam').disabled = dangBan || !ds.length;
  $('#ds').innerHTML = ds.map((x, i) => dongTep(x.tep.name, [co(x.tep.size), x.loi || x.chu].filter(Boolean).join(' · '), i, (x.ra ? nutDong('tai', 'download', 'Tải ảnh này') : '') + nutBo, `<img class="anh" src="${x.url}" alt="">`, x.loi)).join('');
  $('#truoc').textContent = ds.length ? co(ds.reduce((t, x) => t + x.tep.size, 0)) : '0 KB';
  $('#sau').textContent = xong.length ? co(xong.reduce((t, x) => t + x.ra.size, 0)) : '–';
  $('#tai').hidden = !xong.length;
}
const boKetQua = () => { ds.forEach(x => { x.ra = x.chu = x.loi = null; }); ve(); };
const tenRa = x => tenAnToan(boDuoi(x.tep.name)) + '.' + (DUOI[x.ra.type] || 'png');

danhSach($('#ds'), () => ds, ve, (v, i) => taiVe(ds[i].ra, tenRa(ds[i])));
$('#dang').onchange = () => { $('#oCach').hidden = $('#dang').value === 'png'; boKetQua(); };
$('#cach').onchange = $('#ngang').onchange = boKetQua;
$('#xoaHet').onclick = () => { ds.forEach(x => URL.revokeObjectURL(x.url)); ds = []; baoLoi(''); ve(); };
$('#lam').onclick = () => dangLam($('#lam'), 'Đang nén…', async () => {
  const loai = 'image/' + $('#dang').value, cach = $('#cach').value, ngang = +$('#ngang').value;
  for (const x of [...ds]) { x.ra = x.loi = x.chu = null; try { await nenMot(x, loai, cach, ngang); } catch (e) { console.warn(e); x.loi = e.message; } ve(); }
});
$('#tai').onclick = () => dangLam($('#tai'), 'Đang đóng gói…', () => taiNhieu(ds.filter(x => x.ra).map(x => [tenRa(x), x.ra]), 'Ảnh đã nén.zip'));
vungTha(/\.(jpe?g|jfif|png|webp|gif|bmp|avif)$/i, tep => { ds.push(...tep.map(t => ({ tep: t, url: URL.createObjectURL(t) }))); ve(); });
