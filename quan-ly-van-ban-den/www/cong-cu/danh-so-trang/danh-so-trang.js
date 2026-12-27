let tep = null;
const CO = 13, LE_TREN = 36, LE_DUOI = 28, LE_PHAI = 48;   // cỡ chữ và khoảng cách tới mép giấy (1/72 inch)

$('#lam').onclick = () => dangLam($('#lam'), 'Đang đánh số…', async () => {
  const dau = Math.floor(+$('#batDau').value); if (!(dau >= 1)) throw new Error('Số của trang đầu phải từ 1 trở lên.');
  const { doc } = await docPdf(tep);   // đọc lại từ tệp gốc: bấm nhiều lần không bị số chồng số
  const phong = await doc.embedFont(PDFLib.StandardFonts.TimesRoman), [doDoc, ngang] = $('#viTri').value.split('-'), trang = doc.getPages();
  trang.forEach((p, i) => {
    if (!i && $('#boDau').checked) return;
    const chu = $('#dang').value.replace('{n}', dau + i).replace('{t}', dau + trang.length - 1), dai = phong.widthOfTextAtSize(chu, CO);
    const { x, y, width: w, height: h } = p.getCropBox(), goc = ((p.getRotation().angle % 360) + 360) % 360, nam = goc % 180 !== 0;
    // Vị trí trên trang như người đọc nhìn thấy (gốc ở góc dưới trái), rồi đổi về trục của trang trước khi xoay
    const rong = nam ? h : w, cao = nam ? w : h;
    const a = ngang === 'giua' ? (rong - dai) / 2 : rong - LE_PHAI - dai, b = doDoc === 'tren' ? cao - LE_TREN : LE_DUOI;
    const [u, v] = { 0: [a, b], 90: [w - b, a], 180: [w - a, h - b], 270: [b, h - a] }[goc];
    p.drawText(chu, { x: x + u, y: y + v, size: CO, font: phong, rotate: PDFLib.degrees(goc) });
  });
  await luuPdf(doc, boDuoi(tep.name) + ' - đánh số.pdf');
});
motPdf(t => { tep = t && t.tep; }, async f => ({ ...await docPdf(f), tep: f }));
