import { moPdf, veTrang, thanhAnh } from '/cong-cu/pdf-xem.js';
let t = null, xem = null, ds = [];   // ds: [{ goc: trang thứ mấy trong tệp gốc, xoay: độ xoay thêm }]
let hinh = [];                       // hình thu nhỏ theo trang gốc (địa chỉ blob)

function ve() {
  $('#ds').innerHTML = ds.map((x, i) => `<li data-i="${i}" draggable="true"><div class="cc-hinh">${hinh[x.goc] ? `<img src="${hinh[x.goc]}" alt="Trang ${x.goc + 1}" style="transform:rotate(${x.xoay}deg)" draggable="false">` : ''}</div>`
    + `<b>Trang ${x.goc + 1}</b><span class="nut">${nutDong(-1, 'chevron-left', 'Đưa lên trước', !i)}${nutDong('xoay', 'refresh', 'Xoay sang phải')}${nutDong(0, 'trash-2', 'Xóa trang')}${nutDong(1, 'chevron-right', 'Đưa ra sau', i === ds.length - 1)}</span></li>`).join('');
  $('#conLai').textContent = ds.length;
  $('#lam').disabled = !ds.length; $('#lamLai').disabled = !t;
}
// Vẽ hình thu nhỏ lần lượt từng trang; chọn tệp khác thì thôi vẽ tệp cũ
async function veHinh(pdf) {
  for (let i = 0; i < pdf.numPages && xem === pdf; i++) {
    let c; try { c = await veTrang(pdf, i, v => 220 / Math.max(v.width, v.height)); } catch (e) { console.warn(e); continue; }
    const u = URL.createObjectURL(await thanhAnh(c, 'image/jpeg', .8));
    if (xem !== pdf) break;
    hinh[i] = u;
    document.querySelectorAll('#ds li').forEach((li, k) => { const x = ds[k]; if (x.goc === i) li.querySelector('.cc-hinh').innerHTML = `<img src="${u}" alt="Trang ${i + 1}" style="transform:rotate(${x.xoay}deg)" draggable="false">`; });
  }
  pdf.destroy();
}
const tuDau = () => { ds = t ? Array.from({ length: t.trang }, (_, goc) => ({ goc, xoay: 0 })) : []; ve(); };

danhSach($('#ds'), () => ds, ve, (v, i) => { ds[i].xoay = (ds[i].xoay + 90) % 360; ve(); $('#ds').children[i].querySelector('[data-v=xoay]').focus(); });
$('#lamLai').onclick = tuDau;
$('#lam').onclick = () => dangLam($('#lam'), 'Đang lưu…', async () => {
  const d = await PDFLib.PDFDocument.create(), trang = await d.copyPages(t.doc, ds.map(x => x.goc));
  trang.forEach((p, i) => { p.setRotation(PDFLib.degrees((p.getRotation().angle + ds[i].xoay) % 360)); d.addPage(p); });
  await luuPdf(d, boDuoi(t.ten) + ' - đã sắp xếp.pdf');
});
motPdf(x => {
  hinh.forEach(u => URL.revokeObjectURL(u)); hinh = []; t = x; xem = x && x.xem; tuDau();
  if (xem) veHinh(xem);
}, async f => { const x = await docPdf(f); x.xem = await moPdf(f); return x; });
