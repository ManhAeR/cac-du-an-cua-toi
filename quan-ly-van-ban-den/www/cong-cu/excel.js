// Đọc và ghi tệp Excel .xlsx, đọc CSV (cần jszip.min.js)
const XML_DAU = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', XL_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const LOAI_LK = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', LK_NS = 'http://schemas.openxmlformats.org/package/2006/relationships', XL_CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
const xml = s => new DOMParser().parseFromString(s, 'application/xml');
const the = (el, ten) => [...el.getElementsByTagNameNS('*', ten)];   // nhiều phần mềm ghi thẻ có tiền tố: <x:row>
const vietXml = d => { const s = new XMLSerializer().serializeToString(d); return s.startsWith('<?xml') ? s : XML_DAU + s; };

async function moXlsx(f) {
  const dau = new Uint8Array(await f.slice(0, 4).arrayBuffer());
  if (dau[0] === 0xd0 && dau[1] === 0xcf) throw new Error(f.name + ': tệp .xls kiểu cũ hoặc tệp có mật khẩu. Hãy mở bằng Excel, bỏ mật khẩu rồi "Lưu thành" .xlsx.');
  try { const z = await JSZip.loadAsync(f); await moSo(z); return z; } catch (e) { console.warn(e); throw new Error(f.name + ': tệp hỏng hoặc không phải Excel .xlsx'); }
}
// Các liên kết của một phần trong tệp: [{ id, loai: phần cuối của kiểu, dich: đường dẫn trong tệp, ngoai }]
const tepLk = p => p.replace(/([^/]*)$/, '_rels/$1.rels');
async function lienKet(z, phan) {
  const t = z.file(tepLk(phan)); if (!t) return [];
  return the(xml(await t.async('string')), 'Relationship').map(r => {
    const d = r.getAttribute('Target'), ngoai = r.getAttribute('TargetMode') === 'External';
    return { id: r.getAttribute('Id'), loai: r.getAttribute('Type').split('/').pop(), ngoai, dich: ngoai ? d : decodeURI(new URL(d, 'http://x/' + phan).pathname.slice(1)) };
  });
}
// Sổ tính: { duong, d: workbook.xml, lk, trang: [{ ten, duong, an, the }] } (chỉ trang tính, không kể trang biểu đồ)
async function moSo(z) {
  const duong = (await lienKet(z, '')).find(l => l.loai === 'officeDocument').dich, d = xml(await z.file(duong).async('string')), lk = await lienKet(z, duong);
  const trang = the(d, 'sheet').map(s => { const l = lk.find(l => l.id === [...s.attributes].find(a => a.localName === 'id').value); return { ten: s.getAttribute('name'), an: /hidden/i.test(s.getAttribute('state') || ''), the: s, loai: l && l.loai, duong: l && l.dich }; }).filter(t => t.loai === 'worksheet');
  return { duong, d, lk, trang };
}
// Mọi bảng có dữ liệu trong tệp: [{ ten, hang }]; ô là chữ, số, hoặc { ngay: số ngày kiểu Excel, kieu: 1 ngày | 2 ngày giờ | 3 giờ }
async function docBang(f) {
  if (/\.csv$/i.test(f.name)) { const hang = docCsv(await f.arrayBuffer()); return hang.length ? [{ ten: boDuoi(f.name), hang }] : []; }
  const z = await moXlsx(f), so = await moSo(z), phan = async loai => { const l = so.lk.find(l => l.loai === loai), t = l && z.file(l.dich); return t ? xml(await t.async('string')) : null; };
  const chu = el => the(el, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('').replace(/_x([0-9a-f]{4})_/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\r/g, '');
  const ss = await phan('sharedStrings'), dsChu = ss ? the(ss, 'si').map(chu) : [], st = await phan('styles');
  const ma = {}; if (st) the(st, 'numFmt').forEach(n => ma[n.getAttribute('numFmtId')] = n.getAttribute('formatCode').replace(/"[^"]*"|\\.|\[[^\]]*\]|_./g, ''));
  const kieu = id => { const c = ma[id] ?? (id >= 14 && id <= 17 ? 'd' : id >= 18 && id <= 21 || id >= 45 && id <= 47 ? 'h' : +id === 22 ? 'dh' : ''); return !/[dmyhs]/i.test(c) ? 0 : !/[dy]/i.test(c) ? (/[hs]/i.test(c) ? 3 : 1) : /h/i.test(c) ? 2 : 1; };
  const cx = st && the(st, 'cellXfs')[0], kieuO = cx ? the(cx, 'xf').map(x => kieu(x.getAttribute('numFmtId'))) : [];
  const lech = /^(1|true)$/.test(the(so.d, 'workbookPr')[0]?.getAttribute('date1904')) ? 1462 : 0;   // tệp lưu trên máy Mac đời cũ
  const cot = r => { let n = 0; for (const c of r.replace(/\d+$/, '')) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };
  const ra = [];
  for (const t of so.trang) {
    const hang = [];
    for (const row of the(xml(await z.file(t.duong).async('string')), 'row')) {
      const a = [];
      the(row, 'c').forEach((c, i) => {
        const k = c.getAttribute('t'), v = the(c, 'v')[0]?.textContent, kn = kieuO[+c.getAttribute('s')];
        a[c.getAttribute('r') ? cot(c.getAttribute('r')) : i] = k === 's' ? dsChu[+v] ?? '' : k === 'inlineStr' ? chu(c) : k === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : k === 'str' || k === 'e' || k === 'd' ? v ?? ''
          : v == null || v === '' ? '' : kn ? { ngay: +v + (kn < 3 ? lech : 0), kieu: kn } : +v;
      });
      hang[row.getAttribute('r') ? row.getAttribute('r') - 1 : hang.length] = Array.from(a, v => v ?? '');
    }
    const day = Array.from(hang, h => h || []);
    while (day.length && day[day.length - 1].every(v => v === '')) day.pop();
    if (day.length) ra.push({ ten: t.ten, hang: day });
  }
  return ra;
}
// CSV: tự nhận dấu ngăn cột (; , tab). Giữ là chữ: số có số 0 đứng đầu (điện thoại, mã), 1.500 (có thể là 1500), 1.10 (số mục)
function docCsv(buf) {
  const s = giaiMa(buf), dong1 = s.slice(0, s.search(/[\r\n]|$/)).replace(/"[^"]*"/g, ''), ngan = [';', ',', '\t'].map(c => [dong1.split(c).length, c]).sort((x, y) => y[0] - x[0])[0][1];
  const hang = []; let h = [], o = '', trong = false;
  const so = v => /^-?(0|[1-9]\d{0,14})(\.(?!\d{3}$)\d*[1-9])?$/.test(v) ? +v : v, xongDong = () => { h.push(so(o)); o = ''; if (h.some(v => v !== '')) hang.push(h); h = []; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (trong) { if (c !== '"') o += c; else if (s[i + 1] === '"') { o += '"'; i++; } else trong = false; }
    else if (c === '"' && !o) trong = true;
    else if (c === ngan) { h.push(so(o)); o = ''; }
    else if (c === '\n') xongDong();
    else if (c !== '\r') o += c;
  }
  if (o || h.length) xongDong();
  return hang;
}
// Tên trang tính hợp lệ (tối đa 31 ký tự, không trùng)
function tenTrang(ten, da) {
  const g = ten.replace(/[\\/?*[\]:]/g, ' ').replace(/^'+|'+$/g, '').trim() || 'Trang'; let t = g.slice(0, 31), n = 2;
  while (da.has(t.toLowerCase())) { const d = ` (${n++})`; t = g.slice(0, 31 - d.length) + d; }
  da.add(t.toLowerCase()); return t;
}
// Ghi các bảng [{ ten, hang }] thành tệp .xlsx: hàng đầu in đậm và đứng yên khi cuộn
async function vietXlsx(bang) {
  const z = new JSZip(), da = new Set(), ten = bang.map(b => tenTrang(b.ten, da));
  const x = s => thoat(String(s).slice(0, 32767).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')), chuCot = i => (i > 25 ? chuCot(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + i % 26);
  const o = (v, r, dau) => v === '' || v == null ? '' : typeof v === 'number' && isFinite(v) ? `<c r="${r}"${dau ? ' s="1"' : ''}><v>${v}</v></c>` : v.ngay != null ? `<c r="${r}" s="${v.kieu + 1}"><v>${v.ngay}</v></c>` : `<c r="${r}"${dau ? ' s="1"' : ''} t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
  bang.forEach((b, k) => {
    const rong = []; b.hang.slice(0, 300).forEach(h => h.forEach((v, i) => rong[i] = Math.max(rong[i] || 8, Math.min(50, v.ngay != null ? 12 : String(v).length + 2))));
    z.file(`xl/worksheets/sheet${k + 1}.xml`, `${XML_DAU}<worksheet xmlns="${XL_NS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      + `<cols>${Array.from(rong, (w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w || 8}" customWidth="1"/>`).join('')}</cols><sheetData>${b.hang.map((h, i) => `<row r="${i + 1}">${h.map((v, j) => o(v, chuCot(j) + (i + 1), !i)).join('')}</row>`).join('')}</sheetData></worksheet>`);
  });
  const xf = (id, phong = 0) => `<xf numFmtId="${id}" fontId="${phong}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>`, phong = dam => `<font>${dam}<sz val="11"/><name val="Calibri"/></font>`;
  z.file('xl/styles.xml', `${XML_DAU}<styleSheet xmlns="${XL_NS}"><numFmts count="3"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy\\ hh:mm"/><numFmt numFmtId="166" formatCode="hh:mm"/></numFmts><fonts count="2">${phong('')}${phong('<b/>')}</fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5">${xf(0) + xf(0, 1) + xf(164) + xf(165) + xf(166)}</cellXfs></styleSheet>`);
  z.file('xl/workbook.xml', `${XML_DAU}<workbook xmlns="${XL_NS}" xmlns:r="${LOAI_LK}"><sheets>${ten.map((t, k) => `<sheet name="${x(t)}" sheetId="${k + 1}" r:id="rId${k + 1}"/>`).join('')}</sheets></workbook>`);
  z.file('xl/_rels/workbook.xml.rels', `${XML_DAU}<Relationships xmlns="${LK_NS}">${ten.map((_, k) => `<Relationship Id="rId${k + 1}" Type="${LOAI_LK}/worksheet" Target="worksheets/sheet${k + 1}.xml"/>`).join('')}<Relationship Id="rId${ten.length + 1}" Type="${LOAI_LK}/styles" Target="styles.xml"/></Relationships>`);
  z.file('_rels/.rels', `${XML_DAU}<Relationships xmlns="${LK_NS}"><Relationship Id="rId1" Type="${LOAI_LK}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  z.file('[Content_Types].xml', `${XML_DAU}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${XL_CT}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${XL_CT}styles+xml"/>${ten.map((_, k) => `<Override PartName="/xl/worksheets/sheet${k + 1}.xml" ContentType="${XL_CT}worksheet+xml"/>`).join('')}</Types>`);
  return luuXlsx(z);
}
const luuXlsx = z => z.generateAsync({ type: 'blob', mimeType: XL_CT + 'sheet', compression: 'DEFLATE' });
