import { moPdf, docChu } from '/cong-cu/pdf-xem.js';
let trang = [];   // mỗi trang một danh sách đoạn { chu, co, giua }

motPdf(t => {
  trang = t ? t.chu : [];
  const chu = trang.map(t => t.map(d => d.chu).join('\n')).join('\n\n— Hết trang —\n\n');
  $('#khungXem').hidden = !t; $('#xem').textContent = chu;
  $('#soTu').textContent = trang.flat().reduce((s, d) => s + d.chu.split(/\s+/).length, 0).toLocaleString('vi-VN');
  $('#ten').placeholder = t ? t.ten : 'Tự đặt theo tệp PDF';
}, async f => {
  const pdf = await moPdf(f);
  try {
    const chu = await docChu(pdf);
    if (!chu.some(t => t.length)) throw new Error('Tệp này không có chữ, có thể là bản quét (scan). Công cụ chưa nhận dạng được chữ trong ảnh.');
    return { ten: boDuoi(f.name), trang: pdf.numPages, chu };
  } finally { pdf.destroy(); }
});
// Tệp .docx tối thiểu: khổ A4, Times New Roman, giữ cỡ chữ và dòng căn giữa
function docx(cacTrang) {
  const x = s => thoat(s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, ''));
  const doan = (d, ngat) => `<w:p><w:pPr>${ngat ? '<w:pageBreakBefore/>' : ''}<w:spacing w:after="80"/>${d.giua ? '<w:jc w:val="center"/>' : ''}</w:pPr><w:r><w:rPr><w:sz w:val="${Math.round(d.co * 2)}"/></w:rPr>`
    + d.chu.split('\t').map(c => `<w:t xml:space="preserve">${x(c)}</w:t>`).join('<w:tab/>') + '</w:r></w:p>';
  const than = cacTrang.map((t, i) => (t.length ? t : [{ chu: '', co: 13 }]).map((d, k) => doan(d, i && !k)).join('')).join('');
  const z = new JSZip(), dau = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  z.file('[Content_Types].xml', dau + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
  z.file('_rels/.rels', dau + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/_rels/document.xml.rels', dau + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
  z.file('word/styles.xml', dau + '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="26"/><w:lang w:val="vi-VN"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>');
  z.file('word/document.xml', dau + `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${than}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="851" w:bottom="1134" w:left="1701" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  return z.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', compression: 'DEFLATE' });
}
$('#lam').onclick = () => dangLam($('#lam'), 'Đang tạo tệp Word…', async () =>
  taiVe(await docx(trang), tenAnToan(($('#ten').value.trim() || $('#ten').placeholder).replace(/\.docx?$/i, '')) + '.docx'));
