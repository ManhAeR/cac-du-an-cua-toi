import { moPdf, veTrang } from '/cong-cu/pdf-xem.js';
let t = null, ds = [];   // ds: [{ goc: trang thứ mấy trong tệp gốc, xoay: độ xoay thêm }]
let hinh = [];                       // hình thu nhỏ theo trang gốc (địa chỉ blob)
const theHinh = x => hinh[x.goc] ? `<img src="${hinh[x.goc]}" alt="Trang ${x.goc + 1}" style="transform:rotate(${x.xoay}deg)" draggable="false">` : '';
const veLaiHinh = k => { $('#ds').children[k].querySelector('.cc-hinh').innerHTML = theHinh(ds[k]); };

function ve() {
  $('#ds').innerHTML = ds.map((x, i) => `<li data-i="${i}" draggable="true"><div class="cc-hinh">${theHinh(x)}</div>`
    + `<b>Trang ${x.goc + 1}</b><span class="nut">${nutDong(-1, 'chevron-left', 'Đưa lên trước', !i)}${nutDong('xoay', 'refresh', 'Xoay sang phải')}${nutDong(0, 'trash-2', 'Xóa trang')}${nutDong(1, 'chevron-right', 'Đưa ra sau', i === ds.length - 1)}</span></li>`).join('');
  $('#conLai').textContent = ds.length;
  $('#lam').disabled = !ds.length; $('#lamLai').disabled = !t;
}
// Vẽ hình thu nhỏ lần lượt từng trang; chọn tệp khác thì thôi vẽ tệp cũ
async function veHinh(pdf) {
  for (let i = 0; i < pdf.numPages && t?.xem === pdf; i++) {
    let c; try { c = await veTrang(pdf, i, v => 220 / Math.max(v.width, v.height)); } catch (e) { console.warn(e); continue; }
    const u = URL.createObjectURL(await thanhBlob(c, 'image/jpeg', .8));
    if (t?.xem !== pdf) break;
    hinh[i] = u;
    const k = ds.findIndex(x => x.goc === i); if (k >= 0) veLaiHinh(k);
  }
  pdf.destroy();
}
const tuDau = () => { ds = t ? Array.from({ length: t.trang }, (_, goc) => ({ goc, xoay: 0 })) : []; ve(); };

danhSach($('#ds'), () => ds, ve, (v, i) => { ds[i].xoay = (ds[i].xoay + 90) % 360; veLaiHinh(i); });
$('#lamLai').onclick = tuDau;
$('#lam').onclick = () => dangLam($('#lam'), 'Đang lưu…', async () => {
  const d = await PDFLib.PDFDocument.create(), trang = await d.copyPages(t.doc, ds.map(x => x.goc));
  trang.forEach((p, i) => { p.setRotation(PDFLib.degrees((p.getRotation().angle + ds[i].xoay) % 360)); d.addPage(p); });
  await luuPdf(d, boDuoi(t.ten) + ' - đã sắp xếp.pdf');
});
motTep(x => {
  hinh.forEach(u => URL.revokeObjectURL(u)); hinh = []; t = x; tuDau();
  if (x) veHinh(x.xem);
}, async f => { const x = await docPdf(f); x.xem = await moPdf(f); return x; });
