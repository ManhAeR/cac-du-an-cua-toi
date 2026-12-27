import { moPdf, veTrang } from '/cong-cu/pdf-xem.js';
const { PDFDocument, PDFName, PDFRawStream, PDFArray, PDFNumber } = PDFLib, N = PDFName.of;
const MUC = { vua: { canh: 2000, q: .7 }, manh: { canh: 1300, q: .5 } };   // cạnh dài nhất của ảnh, chất lượng JPG
let tep = null;

// Ảnh JPG nằm trong tệp, chắc chắn đọc được đúng màu: bỏ qua ảnh mặt nạ, ảnh CMYK, ảnh có bảng đổi màu riêng
function laAnhJpg(o) {
  if (!(o instanceof PDFRawStream)) return false;
  const d = o.dict, lay = k => d.lookup(N(k));
  let loc = lay('Filter'); if (loc instanceof PDFArray) loc = loc.size() === 1 ? loc.lookup(0) : null;
  if (lay('Subtype') !== N('Image') || loc !== N('DCTDecode') || d.has(N('Decode')) || d.has(N('ImageMask')) || lay('Mask') instanceof PDFArray) return false;
  let mau = lay('ColorSpace');
  if (mau instanceof PDFArray && mau.lookup(0) === N('ICCBased')) { const n = mau.lookup(1).dict.lookup(N('N')).asNumber(); mau = n === 3 ? N('DeviceRGB') : n === 1 ? N('DeviceGray') : null; }
  return mau === N('DeviceRGB') || mau === N('DeviceGray');
}
async function nenAnhTrong(muc, chu) {
  const { doc } = await docPdf(tep), ds = doc.context.enumerateIndirectObjects().filter(([, o]) => laAnhJpg(o));
  for (let i = 0; i < ds.length; i++) {
    const [ref, o] = ds[i]; chu(`Đang nén ảnh ${i + 1}/${ds.length}…`);
    let b; try { b = await createImageBitmap(new Blob([o.contents], { type: 'image/jpeg' }), { imageOrientation: 'none' }); } catch (e) { console.warn(e); continue; }   // ảnh lạ: giữ nguyên
    const c = raCanvas(b, muc.canh); b.close();
    const moi = new Uint8Array(await (await thanhBlob(c, 'image/jpeg', muc.q)).arrayBuffer());
    if (moi.length > o.contents.length * .9) continue;
    const d = o.dict.clone(doc.context);
    d.set(N('Width'), PDFNumber.of(c.width)); d.set(N('Height'), PDFNumber.of(c.height)); d.set(N('BitsPerComponent'), PDFNumber.of(8));
    d.set(N('ColorSpace'), N('DeviceRGB')); d.set(N('Filter'), N('DCTDecode')); d.delete(N('DecodeParms'));
    doc.context.assign(ref, PDFRawStream.of(d, moi));
  }
  return blobPdf(doc);
}
async function thanhTrangAnh(chu) {
  const pdf = await moPdf(tep), d = await PDFDocument.create();
  try {
    for (let i = 0; i < pdf.numPages; i++) {
      chu(`Đang chuyển trang ${i + 1}/${pdf.numPages}…`);
      const v = (await pdf.getPage(i + 1)).getViewport({ scale: 1 }), a = await nhungJpg(d, await veTrang(pdf, i, () => 130 / 72), .6);
      d.addPage([v.width, v.height]).drawImage(a, { x: 0, y: 0, width: v.width, height: v.height });
    }
  } finally { pdf.destroy(); }
  return blobPdf(d);
}
$('#muc').onchange = () => { $('#canhAnh').hidden = $('#muc').value !== 'anh'; $('#sau').textContent = '–'; };
$('#lam').onclick = () => dangLam($('#lam'), 'Đang nén…', async chu => {
  const m = $('#muc').value, ra = m === 'anh' ? await thanhTrangAnh(chu) : await nenAnhTrong(MUC[m], chu);
  if (ra.size > tep.size * .95) { $('#sau').textContent = '–'; throw new Error(m === 'anh' ? 'Tệp đã gọn sẵn, chuyển thành ảnh không nhẹ hơn. Hãy dùng tệp gốc.' : 'Tệp đã gọn sẵn, không nén thêm được ở mức này. Nếu là bản quét, thử mức "Mạnh nhất".'); }
  $('#sau').textContent = co(ra.size);
  taiVe(ra, boDuoi(tep.name) + ' - nén.pdf');
});
motTep(t => { tep = t && t.tep; $('#truoc').textContent = t ? co(t.co) : '–'; $('#sau').textContent = '–'; });
