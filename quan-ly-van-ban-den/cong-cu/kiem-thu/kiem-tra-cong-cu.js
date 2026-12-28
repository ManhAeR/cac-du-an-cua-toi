// Kiểm tra các trang Công cụ hỗ trợ (www/cong-cu): nạp tệp mẫu, bấm nút như người dùng, rồi mở lại tệp tải về để xem kết quả.
// Chạy: node cong-cu/kiem-thu/kiem-tra-cong-cu.js [tên thư mục công cụ… | menu]   (cần Node 22+ và Microsoft Edge; không cần máy chủ)
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http'), { spawn } = require('child_process');
const WWW = path.join(__dirname, '..', '..', 'www'), TV = path.join(WWW, 'cong-cu', 'thu-vien');
const { PDFDocument, StandardFonts, PDFName, PDFRawStream } = require(path.join(TV, 'pdf-lib.min.js')), JSZip = require(path.join(TV, 'jszip.min.js'));
const TAM = fs.mkdtempSync(path.join(os.tmpdir(), 'qlvb-cong-cu-')), RA = path.join(TAM, 'ra'), MAU = path.join(TAM, 'mau');
fs.mkdirSync(RA); fs.mkdirSync(MAU);
const chi = process.argv.slice(2), ngu = ms => new Promise(r => setTimeout(r, ms));
let sai = 0, dat = 0;
const kt = (ten, dung, them) => { dung ? dat++ : sai++; console.log((dung ? '  ĐẠT  ' : '  SAI  ') + ten + (dung || them === undefined ? '' : ' -> ' + JSON.stringify(them).slice(0, 400))); };
const HEIC = 'AAAAIGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZk1pSEIAAAF5bWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAADhpaW5mAAAAAAACAAAAFWluZmUCAAAAAAEAAGh2YzEAAAAAFWluZmUCAAABAAIAAEV4aWYAAAAALGlsb2MAAAAARAAAAgABAAAAAQAAAeEAAAA4AAIAAAABAAACGQAAAEYAAADAaXBycAAAAKJpcGNvAAAAFGlzcGUAAAAAAAAAgAAAAGAAAAB2aHZjQwEBQAAAALAAAAAAAAPwAPz9+PgBAAsDoAABABhAAQwB//8BQAAAAwCwAAADAAADAAMqAkChAAEAKUIBAQFAAAADALAAAAMAAAMAA6AQIGFypO3Lk3AQ0CBAAAAZAAADABkCogABAAdEAcBxgJsgAAAAEHBpeGkAAAAAAwgICAAAABZpcG1hAAAAAAAAAAEAAQMBggMAAAAaaXJlZgAAAAAAAAAOY2RzYwACAAEAAQAAAEBmcmVlAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACGbWRhdAAAADQoAa8LwBqmP/OJ//6h9l7a/c7DrB4tdvRF7sFgATnf/9aXPvlKn/78s88ADQqAVQUEyWjgAAAAAElJKgAIAAAAAwAaAQUAAQAAADIAAAAbAQUAAQAAADoAAAAoAQMAAQAAAAIAAAAAAAAAYAAAAAEAAABgAAAAAQAAAA==';   // ảnh 128 x 96: nửa trái đỏ, nửa phải xanh

// Phục vụ www như máy chủ thật (cùng kiểu nội dung, nosniff); ghi lại mọi lời gọi /api
const MIME = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon', woff2: 'font/woff2' };
const goiApi = []; let nguoi = null;   // tài khoản đang đăng nhập (chỉ khung ngoài hỏi)
const mc = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x'); let t = path.join(WWW, decodeURIComponent(u.pathname));
  if (u.pathname.startsWith('/api/')) goiApi.push(u.pathname);
  if (u.pathname === '/api/me') { r.writeHead(200, { 'Content-Type': 'application/json' }); return r.end(JSON.stringify({ user: nguoi })); }
  if (t.endsWith(path.sep)) t += 'index.html';
  if (!fs.existsSync(t) || fs.statSync(t).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': (MIME[path.extname(t).slice(1)] || 'application/octet-stream') + '; charset=utf-8', 'X-Content-Type-Options': 'nosniff' }); r.end(fs.readFileSync(t));
});

// --- Tệp mẫu ---
const ghi = (ten, dl) => fs.writeFileSync(path.join(MAU, ten), dl);
async function pdfTrang(ten, n, them = '') {   // trang i rộng 400 + i: nhận ra từng trang sau khi tách, gộp, sắp xếp
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= n; i++) d.addPage([400 + i, 600]).drawText('Noi dung trang ' + i, { x: 50, y: 300, size: 14, font: f });
  ghi(ten, Buffer.concat([Buffer.from(await d.save()), Buffer.from(them)]));
}
const cotXl = i => String.fromCharCode(65 + i);
async function xlsx(ten, sheets, them = {}) {   // sheets: [[tên, hàng, thẻ thêm sau sheetData]]; ô: chữ (sharedStrings), số, { ngay }, { f, v }
  const z = new JSZip(), ss = [], NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml.', x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const o = (v, r) => typeof v === 'string' ? `<c r="${r}" t="s"><v>${(ss.includes(v) || ss.push(v), ss.indexOf(v))}</v></c>` : v && v.ngay ? `<c r="${r}" s="1"><v>${v.ngay}</v></c>` : v && v.f ? `<c r="${r}"><f>${x(v.f)}</f><v>${v.v}</v></c>` : v == null ? '' : `<c r="${r}"><v>${v}</v></c>`;
  sheets.forEach(([, hang, cuoi], k) => z.file(`xl/worksheets/sheet${k + 1}.xml`, `<worksheet ${NS}><cols><col min="1" max="1" width="33" customWidth="1"/></cols><sheetData>${hang.map((h, i) => `<row r="${i + 1}">${h.map((v, j) => o(v, cotXl(j) + (i + 1))).join('')}</row>`).join('')}</sheetData>${cuoi || ''}</worksheet>`));
  z.file('xl/sharedStrings.xml', `<sst ${NS}>${ss.map(s => `<si><t>${x(s)}</t></si>`).join('')}</sst>`);
  z.file('xl/styles.xml', `<styleSheet ${NS}><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf numFmtId="164" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`);
  z.file('xl/workbook.xml', `<workbook ${NS}><sheets>${sheets.map(([t], k) => `<sheet name="${x(t)}" sheetId="${k + 1}" r:id="rId${k + 1}"/>`).join('')}</sheets>${them.wb || ''}</workbook>`);
  z.file('xl/_rels/workbook.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, k) => `<Relationship Id="rId${k + 1}" Type="${R}/worksheet" Target="worksheets/sheet${k + 1}.xml"/>`).join('')}<Relationship Id="rId90" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rId91" Type="${R}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`);
  z.file('_rels/.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  z.file('[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${CT}sheet.main+xml"/>${sheets.map((_, k) => `<Override PartName="/xl/worksheets/sheet${k + 1}.xml" ContentType="${CT}worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="${CT}styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="${CT}sharedStrings+xml"/></Types>`);
  ghi(ten, await z.generateAsync({ type: 'nodebuffer' }));
}
const docx = async (ten, doan) => { const z = new JSZip(); z.file('word/document.xml', `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${doan.map(d => `<w:p><w:r><w:t>${d}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`); ghi(ten, await z.generateAsync({ type: 'nodebuffer' })); };

(async () => {
  await new Promise(r => mc.listen(0, '127.0.0.1', r));
  const GOC = 'http://127.0.0.1:' + mc.address().port;
  const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].map(p => path.join(p || '', 'Microsoft/Edge/Application/msedge.exe')).find(p => fs.existsSync(p));
  if (!edge) throw new Error('Không tìm thấy Microsoft Edge');
  const hoSo = path.join(TAM, 'ho-so'), tp = spawn(edge, ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-sync', '--remote-debugging-port=0', '--user-data-dir=' + hoSo, '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });
  let ws;
  try {
    let cong; for (let i = 0; i < 100 && !cong; i++) { try { cong = fs.readFileSync(path.join(hoSo, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { await ngu(100); } }
    let tr; for (let i = 0; i < 50 && !tr; i++) { tr = (await (await fetch(`http://127.0.0.1:${cong}/json`)).json()).find(x => x.type === 'page'); if (!tr) await ngu(100); }
    ws = new WebSocket(tr.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
    let id = 0; const cho = {}, loiTrang = [], ngoai = [];
    ws.onmessage = m => {
      const j = JSON.parse(m.data); if (j.id) return cho[j.id](j);
      if (j.method === 'Runtime.exceptionThrown') loiTrang.push(j.params.exceptionDetails.exception?.description || j.params.exceptionDetails.text);
      if (j.method === 'Log.entryAdded' && j.params.entry.level === 'error') loiTrang.push(j.params.entry.text + ' ' + (j.params.entry.url || ''));
      if (j.method === 'Network.requestWillBeSent' && !/^(blob:|data:|about:)/.test(j.params.request.url) && !j.params.request.url.startsWith(GOC + '/')) ngoai.push(j.params.request.url);
    };
    const g = (method, params = {}) => new Promise(r => { cho[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
    const js = async b => { const r = await g('Runtime.evaluate', { expression: b, awaitPromise: true, returnByValue: true }); if (!r.result || r.result.exceptionDetails) throw new Error(b.slice(0, 80) + ': ' + (r.result?.exceptionDetails?.exception?.description || JSON.stringify(r.error))); return r.result.result.value; };
    const den = async (b, t = 20000) => { const h = Date.now() + t; while (Date.now() < h) { if (await js(b).catch(() => false)) return true; await ngu(60); } throw new Error('chờ quá lâu: ' + b + ' | trang báo: ' + await js('document.querySelector("#loi")?.textContent').catch(() => '')); };
    const mo = async t => { loiTrang.length = 0; await g('Page.navigate', { url: GOC + '/cong-cu/' + t + '/' }); await den(`location.pathname==='/cong-cu/${t}/' && document.readyState==='complete' && !!document.getElementById('siteFooter')`); };
    const nap = async (o, ...ds) => {   // o: ô thả thứ mấy
      const r = await g('DOM.getDocument'), n = await g('DOM.querySelectorAll', { nodeId: r.result.root.nodeId, selector: '.cc-tha input[type=file]' });
      await g('DOM.setFileInputFiles', { nodeId: n.result.nodeIds[o], files: ds.map(x => path.join(MAU, x)) });
    };
    const tep = async t => { for (let i = 0; i < 150; i++) { const n = path.join(RA, t), nang = () => fs.existsSync(n) ? fs.statSync(n).size : 0, truoc = nang();   // chờ Edge ghi xong: lúc đầu tệp rỗng
      if (truoc && (await ngu(150), nang() === truoc) && !fs.readdirSync(RA).some(x => x.endsWith('.crdownload'))) { const d = fs.readFileSync(path.join(RA, t)); fs.rmSync(path.join(RA, t)); return d; } await ngu(100); } throw new Error('không thấy tệp tải về "' + t + '"; có: ' + fs.readdirSync(RA) + ' | trang báo: ' + await js('document.querySelector("#loi")?.textContent')); };
    const lam = () => js('document.querySelector("#lam").click()'), loi = () => js('document.querySelector("#loi").hidden ? "" : document.querySelector("#loi").textContent.trim()');
    const chon = (ds) => js(Object.entries(ds).map(([k, v]) => `{const e=document.querySelector('#${k}'); ${typeof v === 'boolean' ? `e.checked=${v}` : `e.value=${JSON.stringify(v)}`}; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}))}`).join(';'));
    const rongTrang = async dl => (await PDFDocument.load(dl)).getPages().map(p => Math.round(p.getWidth()) - 400);
    // Kích thước và màu tại vài điểm (tỷ lệ 0–1) của một ảnh tải về, đọc bằng chính trình duyệt
    const xemAnh = (dl, loai, diem = []) => js(`(async()=>{const b=await createImageBitmap(await new Promise(r=>{const s=atob('${dl.toString('base64')}'),u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);r(new Blob([u],{type:'${loai}'}))}));const c=document.createElement('canvas');c.width=b.width;c.height=b.height;const x=c.getContext('2d');x.drawImage(b,0,0);return{w:b.width,h:b.height,mau:${JSON.stringify(diem)}.map(([p,q])=>[...x.getImageData(p*(b.width-1)|0,q*(b.height-1)|0,1,1).data].slice(0,3))}})()`);
    const gan = (a, b, s = 40) => a.every((v, i) => Math.abs(v - b[i]) <= s);
    const chuPdf = async dl => { return js(`(async()=>{const m=await import('/cong-cu/thu-vien/pdf.min.js');m.GlobalWorkerOptions.workerSrc='/cong-cu/thu-vien/pdf.worker.min.js';const s=atob('${dl.toString('base64')}'),u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);const d=await m.getDocument({data:u,isEvalSupported:false}).promise,r=[];for(let i=1;i<=d.numPages;i++){const p=await d.getPage(i),v=p.getViewport({scale:1});r.push((await p.getTextContent()).items.filter(t=>t.str.trim()).map(t=>{const[x,y]=v.convertToViewportPoint(t.transform[4],t.transform[5]);return{chu:t.str,x:x/v.width,y:y/v.height}}))}return r})()`); };

    for (const m of ['Page', 'Runtime', 'Log', 'Network', 'DOM']) await g(m + '.enable');
    await g('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: RA });
    await g('Page.navigate', { url: GOC + '/assets/logo.png' }); await ngu(300);

    // Tệp mẫu dùng chung
    await pdfTrang('A.pdf', 5); await pdfTrang('B.pdf', 2, '\n% /ByteRange [0 1 2 3]\n'); ghi('Hỏng.pdf', 'không phải pdf');
    ghi('ảnh.heic', Buffer.from(HEIC, 'base64'));
    const anh = async (ten, w, h, ve, loai) => ghi(ten, Buffer.from(await js(`(()=>{const c=document.createElement('canvas');c.width=${w};c.height=${h};const g=c.getContext('2d');${ve};return c.toDataURL('image/${loai}',.95).split(',')[1]})()`), 'base64'));
    const NHIEU = "let s=7;const r=n=>(s=(s*16807)%2147483647)%n;for(let i=0;i<1500;i++){g.fillStyle='hsl('+r(360)+' 80% 50%)';g.fillRect(r(c.width),r(c.height),r(200)+20,r(200)+20)}";
    await anh('to.jpg', 2400, 1600, NHIEU, 'jpeg'); await anh('nhỏ.png', 600, 400, "g.fillStyle='#ff0000';g.fillRect(0,0,300,400);g.fillStyle='#0000ff';g.fillRect(300,0,300,400)", 'png');
    const vb = async (ten, doan) => {   // PDF tiếng Việt thật, in từ Edge
      await js(`document.documentElement.innerHTML=${JSON.stringify('<body style="font:14pt/1.4 Times New Roman">' + doan.map(d => `<p style="margin:0 0 8px">${d}</p>`).join(''))}`);
      ghi(ten, Buffer.from((await g('Page.printToPDF', { paperWidth: 8.27, paperHeight: 11.69, marginTop: .8, marginBottom: .8, marginLeft: 1.1, marginRight: .6, displayHeaderFooter: false })).result.data, 'base64'));
    };
    const CAU = 'Căn cứ kế hoạch công tác năm 2026, Phòng Thử nghiệm đề nghị các đơn vị rà soát toàn bộ văn bản đến còn tồn đọng, tổng hợp số liệu và gửi báo cáo về bộ phận văn thư đúng thời hạn quy định.';
    await vb('Bản 1.pdf', ['<b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b>', CAU, '1. Thời hạn gửi trước ngày 30 tháng 12 năm 2026.', 'Đề nghị các đơn vị thực hiện.']);
    await vb('Bản 2.pdf', ['<b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b>', CAU, '1. Thời hạn gửi trước ngày 15 tháng 12 năm 2026.', 'Đề nghị các đơn vị thực hiện.', 'Đoạn thêm mới.']);
    { const d = await PDFDocument.create(); d.addPage([500, 500]); ghi('Bản quét.pdf', await d.save()); }

    const MUC = {
      async 'gop-pdf'() {
        await nap(0, 'A.pdf', 'Hỏng.pdf'); await den('soTep.textContent==="1" && !loi.hidden'); kt('tệp hỏng: báo tên tệp, tệp tốt vẫn nhận', /Hỏng\.pdf/.test(await loi()));
        kt('tệp không có chữ ký số: không cảnh báo', await js('canhKy.hidden'));
        await nap(0, 'B.pdf'); await den('soTep.textContent==="2"'); kt('có chữ ký số: cảnh báo', await js('!canhKy.hidden')); kt('đếm số trang', await js('soTrang.textContent') === '7');
        await js('document.querySelector("#ds li:nth-child(2) [data-v=\\"-1\\"]").click()'); await lam();
        const t = await rongTrang(await tep('B - gộp.pdf')); kt('gộp đủ trang, theo thứ tự đã xếp', t.join() === '1,2,1,2,3,4,5', t);
      },
      async 'tach-pdf'() {
        await nap(0, 'A.pdf'); await den('!lam.disabled'); await chon({ cach: 'trich', trang: '2, 4-5' }); await lam();
        let t = await rongTrang(await tep('A - trích trang.pdf')); kt('trích các trang đã chọn', t.join() === '2,4,5', t);
        await chon({ trang: '7' }); await lam(); await den('!loi.hidden'); kt('trang không có trong tệp: báo lỗi', /5 trang/.test(await loi()), await loi());
        await chon({ trang: 'abc' }); await lam(); await den('/Không hiểu/.test(loi.textContent)'); kt('gõ sai số trang: báo lỗi', true);
        await chon({ cach: 'cum', cum: '2' }); await lam(); const z = await JSZip.loadAsync(await tep('A - đã tách.zip')), ten = Object.keys(z.files);
        kt('tách mỗi 2 trang một tệp', ten.join('|') === 'A - trang 1-2.pdf|A - trang 3-4.pdf|A - trang 5.pdf', ten);
        t = await rongTrang(await z.file(ten[1]).async('nodebuffer')); kt('tệp tách đúng trang', t.join() === '3,4', t);
        await nap(0, 'Hỏng.pdf'); await den('/Hỏng\\.pdf/.test(loi.textContent)'); kt('tệp hỏng: ô thả không còn ghi tên tệp trước', /^Kéo thả/.test(await js('document.querySelector(".cc-tha b").textContent'))); kt('tệp hỏng: báo lỗi, tắt nút', await js('lam.disabled'));
      },
      async 'sap-xep-pdf'() {
        await nap(0, 'A.pdf'); await den('document.querySelectorAll("#ds .cc-hinh img").length===5'); kt('hiện hình thu nhỏ từng trang', true);
        await js('document.querySelector("#ds li:nth-child(5) [data-v=\\"-1\\"]").click(); document.querySelector("#ds li:nth-child(1) [data-v=xoay]").click(); document.querySelector("#ds li:nth-child(2) [data-v=\\"0\\"]").click()'); await lam();
        const p = await tep('A - đã sắp xếp.pdf'), t = await rongTrang(p); kt('đổi chỗ và xóa trang', t.join() === '1,3,5,4', t);
        kt('xoay trang 1 sang phải, trang khác giữ nguyên', (await PDFDocument.load(p)).getPages().map(x => x.getRotation().angle).join() === '90,0,0,0');
      },
      async 'danh-so-trang'() {
        await nap(0, 'A.pdf'); await den('!lam.disabled'); await lam(); let p = await chuPdf(await tep('A - đánh số.pdf'));
        const so = t => t.find(x => !/Noi dung/.test(x.chu));
        kt('mặc định theo thể thức: giữa, phía trên, bỏ trang đầu', !so(p[0]) && p.slice(1).map(t => so(t)?.chu).join() === '2,3,4,5' && Math.abs(so(p[1]).x - .5) < .03 && so(p[1]).y < .12, p.map(so));
        await chon({ viTri: 'duoi-phai', dang: 'Trang {n}/{t}', boDau: false, batDau: '11' }); await lam(); p = await chuPdf(await tep('A - đánh số.pdf'));
        const q = p.map(t => t.filter(x => !/Noi dung/.test(x.chu)).map(x => x.chu).join('')); kt('dạng "Trang n/t", số bắt đầu, góc dưới phải', q[0] === 'Trang 11/15' && q[4] === 'Trang 15/15' && so(p[0]).y > .9 && so(p[0]).x > .6, q);
        const d = await PDFDocument.create(); for (const r of [0, 90, 180, 270]) { const x = d.addPage([400, 600]); x.setRotation({ type: 'degrees', angle: r }); } ghi('xoay.pdf', await d.save());
        await nap(0, 'xoay.pdf'); await den('soTrang.textContent==="4" && !lam.disabled'); await chon({ viTri: 'tren-giua', dang: '{n}', batDau: '1' }); await lam(); p = await chuPdf(await tep('xoay - đánh số.pdf'));
        kt('trang xoay ngang, ngược: số vẫn ở giữa, phía trên', p.every(t => Math.abs(t[0].x - .5) < .04 && t[0].y < .15), p.map(t => t[0]));
      },
      async 'nen-pdf'() {
        const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica), a = await d.embedJpg(fs.readFileSync(path.join(MAU, 'to.jpg'))), tr = d.addPage([595, 842]); tr.drawImage(a, { x: 0, y: 300, width: 595, height: 396 }); tr.drawText('Con chu', { x: 50, y: 100, size: 14, font: f }); ghi('Quét.pdf', await d.save());
        const goc = fs.statSync(path.join(MAU, 'Quét.pdf')).size;
        await nap(0, 'Quét.pdf'); await den('!lam.disabled'); await lam(); let p = await tep('Quét - nén.pdf'); kt('nén ảnh trong tệp: nhẹ hơn hẳn', p.length < goc * .6, [goc, p.length]);
        kt('chữ vẫn là chữ', (await chuPdf(p))[0].some(x => x.chu === 'Con chu'));
        await js('window.lanTai = 0; { const c = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { lanTai++; return c.call(this); }; }');
        await chon({ muc: 'anh' }); await lam(); p = await tep('Quét - nén.pdf'); kt('mức mạnh nhất: mỗi trang một ảnh, khổ giấy giữ nguyên', p.length < goc && !(await chuPdf(p))[0].length && Math.round((await PDFDocument.load(p)).getPage(0).getWidth()) === 595);
        await nap(0, 'A.pdf'); await den('soTrang.textContent==="5" && !lam.disabled'); await chon({ muc: 'vua' }); await lam(); await den('!loi.hidden');
        // đếm lệnh tải của trang, không nhìn thư mục: máy bận thì Edge tạo lại tệp rỗng của lần tải trước sau khi bộ thử đã xóa
        kt('tệp đã gọn: nói rõ, không tải tệp vô ích', /gọn/.test(await loi()) && await js('lanTai') === 1, [await loi(), await js('lanTai')]);   // 1 = lần mức mạnh nhất ở trên
      },
      async 'so-sanh-pdf'() {
        // tệp thứ nhất đọc xong sau tệp thứ hai: vẫn phải có kết quả
        await js('{const doc=Blob.prototype.arrayBuffer; Blob.prototype.arrayBuffer=function(){const f=this; return f.name==="Bản 1.pdf"?new Promise(r=>setTimeout(r,1000)).then(()=>doc.call(f)):doc.call(f)}}');
        await nap(0, 'Bản 1.pdf'); await nap(1, 'Bản 2.pdf'); await den('!!document.querySelector("#kq ins")', 8000);
        const k = await js('({del:[...document.querySelectorAll("#kq del")].map(x=>x.textContent.trim()),ins:[...document.querySelectorAll("#kq ins")].map(x=>x.textContent.trim()),chu:kq.textContent})');
        kt('chỉ ra đúng chỗ khác', k.del.join('|') === '30' && k.ins.join('|') === '15|Đoạn thêm mới.', k);
        await nap(1, 'Bản 1.pdf'); await den('/giống nhau/.test(kq.textContent)'); kt('hai tệp giống nhau: nói rõ', true);
        await nap(1, 'Bản quét.pdf'); await den('!loi.hidden'); kt('bản quét không có chữ: báo rõ, không nói là giống', /không có chữ/.test(await loi()) && !/giống nhau/.test(await js('kq.textContent')), await loi());
      },
      async 'anh-sang-pdf'() {
        await nap(0, 'to.jpg', 'nhỏ.png'); await den('document.querySelectorAll("#ds li").length===2 && !lam.disabled'); await lam(); const p = (await PDFDocument.load(await tep('to.pdf'))).getPages();
        kt('mỗi ảnh một trang A4, ảnh ngang thì trang ngang', p.length === 2 && p.every(x => Math.round(x.getWidth()) === 842 && Math.round(x.getHeight()) === 595), p.map(x => x.getSize()));
        await chon({ kho: 'anh' }); await lam(); const q = (await PDFDocument.load(await tep('to.pdf'))).getPages().map(x => x.getWidth() / x.getHeight()); kt('khổ vừa bằng ảnh', q.every(x => Math.abs(x - 1.5) < .01), q);
      },
      async 'pdf-sang-anh'() {
        await nap(0, 'A.pdf'); await den('!lam.disabled'); await chon({ dpi: '150', trang: '1-2' }); await lam(); const z = await JSZip.loadAsync(await tep('A - ảnh.zip')), t = Object.keys(z.files);
        const a = await xemAnh(await z.file(t[0]).async('nodebuffer'), 'image/jpeg', [[.02, .02]]); kt('đúng trang, đúng độ nét 150 dpi, nền trắng', t.join('|') === 'A - trang 1.jpg|A - trang 2.jpg' && Math.abs(a.w - 401 * 150 / 72) < 2 && gan(a.mau[0], [255, 255, 255]), [t, a]);
        await chon({ trang: '3', dang: 'png' }); await lam(); const b = await xemAnh(await tep('A - trang 3.png'), 'image/png'); kt('một trang thì tải thẳng tệp ảnh', b.h > 1200, b);
      },
      async 'pdf-sang-word'() {
        await nap(0, 'Bản 1.pdf'); await den('!lam.disabled'); await lam(); const x = await (await JSZip.loadAsync(await tep('Bản 1.docx'))).file('word/document.xml').async('string');
        kt('đủ dấu tiếng Việt, câu dài liền một đoạn', x.includes('>' + CAU + '<') && x.includes('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM'), x.slice(300, 900));
        await nap(0, 'Bản quét.pdf'); await den('!loi.hidden'); kt('bản quét: báo không có chữ, tắt nút', /không có chữ/.test(await loi()) && await js('lam.disabled'));
      },
      async 'nen-anh'() {
        await nap(0, 'to.jpg', 'nhỏ.png'); await den('!lam.disabled'); await chon({ cach: 'kb100' }); await lam(); await den('!lam.disabled && !tai.hidden && ds.every(x=>x.ra)'); const k = await js('ds.map(x=>x.ra.size)'); kt('mỗi ảnh dưới 100 KB', k.every(x => x <= 102400), k);
        await js('tai.click()'); const z = await JSZip.loadAsync(await tep('Ảnh đã nén.zip')); kt('tải tất cả thành một tệp zip', Object.keys(z.files).sort().join('|') === 'nhỏ.jpg|to.jpg', Object.keys(z.files));
        await chon({ dang: 'webp', cach: '82', ngang: '1024' }); await lam(); await den('!lam.disabled && ds.every(x=>x.ra)'); kt('đổi sang WebP, thu bề ngang', await js('ds[0].ra.type==="image/webp" && /1024 × 683/.test(ds[0].chu)'), await js('ds.map(x=>x.chu)'));
      },
      async 'heic-sang-jpg'() {
        ghi('giả.heic', 'không phải ảnh'); await nap(0, 'ảnh.heic', 'giả.heic'); await den('!lam.disabled'); await lam(); const a = await xemAnh(await tep('ảnh.jpg'), 'image/jpeg', [[.2, .5], [.8, .5]]);
        kt('đổi đúng kích thước, đúng màu', a.w === 128 && a.h === 96 && gan(a.mau[0], [255, 0, 0]) && gan(a.mau[1], [0, 0, 255]), a); await den('!lam.disabled'); kt('tệp hỏng: báo ở dòng tệp đó', await js('document.querySelectorAll("#ds .sai").length') === 1);
      },
      async 'che-anh'() {
        await nap(0, 'nhỏ.png'); await den('!lam.disabled'); await js('c.scrollIntoView({block:"center"})');
        const r = await js('(()=>{const r=c.getBoundingClientRect();return[r.left,r.top,r.width,r.height]})()'), d = (p, q) => ({ x: r[0] + r[2] * p, y: r[1] + r[3] * q });
        const keo = async (a, b) => { await g('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...a }); await g('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'left', buttons: 1, ...b }); await g('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...b }); };
        await keo(d(.1, .1), d(.3, .4)); await keo(d(.9, .9), d(.7, .6)); await lam(); let a = await xemAnh(await tep('nhỏ - đã che.png'), 'image/png', [[.2, .25], [.8, .75], [.4, .5], [.6, .2]]);
        kt('hai vùng kéo bị tô đen, chỗ khác giữ nguyên', gan(a.mau[0], [0, 0, 0], 5) && gan(a.mau[1], [0, 0, 0], 5) && gan(a.mau[2], [255, 0, 0], 5) && gan(a.mau[3], [0, 0, 255], 5) && a.w === 600, a);
        await js('hoanTac.click()'); await lam(); a = await xemAnh(await tep('nhỏ - đã che.png'), 'image/png', [[.2, .25], [.8, .75]]); kt('hoàn tác bỏ vùng vừa che', gan(a.mau[0], [0, 0, 0], 5) && gan(a.mau[1], [0, 0, 255], 5), a);
      },
      async 'cccd-a4'() {
        await nap(0, 'nhỏ.png'); await den('document.querySelectorAll(".cc-khung canvas").length>=1'); kt('mới có một mặt: chưa cho tạo', await js('lam.disabled')); await nap(1, 'to.jpg'); await den('!lam.disabled'); await lam();
        const p = await tep('CCCD 2 mặt.pdf'), d = await PDFDocument.load(p), anhs = d.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'));
        kt('một trang A4 có 2 ảnh', d.getPageCount() === 1 && Math.round(d.getPage(0).getWidth()) === 595 && Math.round(d.getPage(0).getHeight()) === 842 && anhs.length === 2, anhs.length);
      },
      async 'gop-excel'() {
        await xlsx('Quý 1.xlsx', [['Sổ', [['Tên', 'Ngày', 'Số tiền'], ['Nguyễn An', { ngay: 46000 }, 1500], ['Lê Bình', { ngay: 46001 }, { f: 'C2*2', v: 3000 }]]], ['Trống', []]]);
        ghi('Quý 2.csv', '\ufeffSố tiền;Tên;Điện thoại\r\n250;"Trần; Cường";0987654321\r\n');
        await nap(0, 'Quý 1.xlsx', 'Quý 2.csv'); await den('document.querySelectorAll("#ds li").length===2 && !lam.disabled'); kt('trang tính trống không đưa vào danh sách', true); await chon({ nguon: true }); await lam();
        const doc = async (dl) => { return js(`docBang(new File([Uint8Array.from(atob('${dl.toString('base64')}'),c=>c.charCodeAt(0))],'x.xlsx')).then(d=>d.map(b=>[b.ten,b.hang.map(h=>h.map(o=>o instanceof Object?{ngay:o.ngay}:o))]))`); };
        let b = await doc(await tep('Bảng gộp.xlsx'));
        kt('nối dòng theo tên cột, giữ ngày, số, số 0 đầu', JSON.stringify(b[0][1]) === JSON.stringify([['Tên', 'Ngày', 'Số tiền', 'Điện thoại', 'Nguồn'], ['Nguyễn An', { ngay: 46000 }, 1500, '', 'Quý 1.xlsx'], ['Lê Bình', { ngay: 46001 }, 3000, '', 'Quý 1.xlsx'], ['Trần; Cường', '', 250, '0987654321', 'Quý 2.csv']]), b);
        await chon({ cach: 'rieng' }); await lam(); b = await doc(await tep('Bảng gộp.xlsx')); kt('mỗi bảng một trang tính', b.map(x => x[0]).join('|') === 'Quý 1|Quý 2' && b[1][1].length === 2, b);
        const c = await js('JSON.stringify(docCsv(new TextEncoder().encode("a;b;c;d\\n1.500;1.25;1.10;0912").buffer)[1])'); kt('CSV: "1.500" có thể là 1500, "1.10" là số mục: giữ nguyên chữ', c === '["1.500",1.25,"1.10","0912"]', c);
        const nhieu = await js('try{noiBang([{ten:"x",nguon:"x",hang:[["Tên"],...Array.from({length:200000},(_,i)=>[i])]}],1,false).length}catch(e){e.message}'); kt('bảng 200.000 dòng vẫn gộp được', nhieu === 200001, nhieu);
        ghi('cũ.xls', Buffer.from('d0cf11e0a1b11ae100000000', 'hex')); await nap(0, 'cũ.xls'); await den('!loi.hidden'); kt('tệp .xls cũ: chỉ cách lưu lại', /\.xlsx/.test(await loi()), await loi());
      },
      async 'tach-excel'() {
        await xlsx('Lương.xlsx', [['Phòng A', [['Tên', 'Lương'], ['Nguyễn An', { f: 'SUM(1,2)', v: 3 }]]], ['Phòng B', [['Tên', 'Lương'], ['BÍ MẬT B', { f: "'Phòng A'!B2+1", v: 4 }]], '<dataValidations count="1"><dataValidation type="list" sqref="A2"><formula1>\'Phòng A\'!$A$1:$A$2</formula1></dataValidation></dataValidations>']], { wb: '<definedNames><definedName name="DS">\'Phòng A\'!$A$1</definedName></definedNames>' });
        await nap(0, 'Lương.xlsx'); await den('document.querySelectorAll("#ds li").length===2 && !lam.disabled'); await lam(); const z = await JSZip.loadAsync(await tep('Lương - tách sheet.zip')), t = Object.keys(z.files);
        kt('mỗi trang tính một tệp', t.join('|') === 'Lương - Phòng A.xlsx|Lương - Phòng B.xlsx', t); const mo = async k => { const y = await JSZip.loadAsync(await z.file(t[k]).async('nodebuffer')); let s = ''; for (const f of Object.values(y.files)) if (!f.dir) s += '\n' + f.name + '\n' + await f.async('string'); return s; };
        const a = await mo(0), b = await mo(1); kt('không sót dữ liệu của trang tính khác', !a.includes('BÍ MẬT B') && !a.includes('Phòng B') && !b.includes('Nguyễn An') && !b.includes('Phòng A'), [a.match(/.{40}(BÍ MẬT B|Phòng B).{20}/), b.match(/.{40}(Nguyễn An|Phòng A).{20}/)]);
        kt('giữ định dạng và công thức trong trang; công thức trỏ sang trang khác còn giá trị', a.includes('width="33"') && a.includes('SUM(1,2)') && !/<f[ >]/.test(b) && /<v>4<\/v>/.test(b));
        await xlsx('Chậm.xlsx', [['Một', [['Tên'], ['An']]]]); await js('{const cat=Blob.prototype.slice; Blob.prototype.slice=function(...a){const p=cat.apply(this,a); if(this.name==="Chậm.xlsx"){const d=p.arrayBuffer.bind(p); p.arrayBuffer=()=>new Promise(r=>setTimeout(r,700)).then(d)} return p}}');
        await nap(0, 'Chậm.xlsx'); await nap(0, 'Lương.xlsx'); await ngu(1500); kt('chọn tệp khác khi tệp trước còn đang đọc: giữ tệp chọn sau', await js('document.querySelectorAll("#ds li").length===2 && document.querySelector(".cc-tha b").textContent==="Lương.xlsx"'));
      },
      async 'so-sanh-van-ban'() {
        await js(`a.value='Điều 1. Áp dụng từ ngày 01/01.\\nĐiều 2. Giữ nguyên.'; b.value='Điều 1. Áp dụng từ ngày 15/01.\\nĐiều 2. Giữ nguyên.\\n<img src=x onerror=alert(1)>'; b.dispatchEvent(new Event('input',{bubbles:true}))`); await den('!!document.querySelector("#kq ins")');
        const k = await js('[...document.querySelectorAll("#kq del,#kq ins")].map(x=>x.tagName+":"+x.textContent.trim())'); kt('chỉ ra từ khác và đoạn thêm', k.join('|') === 'DEL:01|INS:15|INS:<img src=x onerror=alert(1)>', k);
        await js('{const d=new DataTransfer(); d.items.add(new File(["x"],"image.png",{type:"image/png"})); d.setData("text/plain","chữ"); window.e1=new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true}); a.dispatchEvent(e1)}'); kt('dán chữ chép từ Excel, Word (kèm hình): vẫn dán được', await js('!e1.defaultPrevented && loi.hidden'));
        ghi('cũ.txt', Buffer.from([0x51, 0x75, 0x79, 0xea, 0xec, 0x74])); await nap(0, 'cũ.txt'); await den('a.value.startsWith("Quy")'); kt('tệp .txt lưu kiểu cũ (Windows tiếng Việt): không lỗi chữ', await js('a.value') === 'Quyết', await js('a.value'));
        await docx('Dự thảo.docx', ['Điều 1. Áp dụng từ ngày 15/01.', 'Điều 2. Giữ nguyên.', '&lt;img src=x onerror=alert(1)>']); await nap(0, 'Dự thảo.docx'); await den('/giống nhau/.test(kq.textContent)'); kt('đọc được tệp Word .docx', true);
      },
    };
    // Mỗi công cụ trong menu phải có trang, có test, và trang phải theo đúng quy định chung
    const menu = await (async () => { await mo('gop-pdf'); return js('VbdTheme.congCu.filter(m=>m[0]!=="#").map(m=>[m[0],m[1],m[2]])'); })();
    const thuMuc = fs.readdirSync(path.join(WWW, 'cong-cu'), { withFileTypes: true }).filter(x => x.isDirectory() && x.name !== 'thu-vien').map(x => x.name).sort();
    kt('menu, trang và bộ thử khớp nhau', [...menu.map(m => m[0])].sort().join() === thuMuc.join() && Object.keys(MUC).sort().join() === thuMuc.join(), { menu: menu.map(m => m[0]), thuMuc });
    const bieuTuong = menu.map(m => m[2]);
    kt('mỗi công cụ một biểu tượng riêng, có tệp', new Set(bieuTuong).size === menu.length && bieuTuong.every(b => fs.existsSync(path.join(WWW, 'assets/icons', b + '.svg'))), bieuTuong);
    const ma = fs.readdirSync(path.join(WWW, 'cong-cu'), { recursive: true }).filter(t => /\.(js|html)$/.test(t) && !/thu-vien/.test(t)).map(t => [t, fs.readFileSync(path.join(WWW, 'cong-cu', t), 'utf8')]);
    kt('không dùng máy ảnh, micrô', !ma.some(([, s]) => /getUserMedia|mediaDevices|\bcapture\b/.test(s)));
    kt('trang nào cũng chặn gọi mạng (CSP connect-src none)', ma.filter(([t]) => t.endsWith('.html')).every(([, s]) => /connect-src 'none'/.test(s) && /default-src 'none'/.test(s) && /form-action 'none'/.test(s)));
    // Cửa sổ công cụ mở riêng (sessionStorage trống): dùng lại kết quả thử hiệu ứng, máy yếu không phải thử lại ở từng cửa sổ
    await js('sessionStorage.clear(); localStorage.removeItem("vbd_hieu_ung")'); await mo('gop-pdf'); kt('thử hiệu ứng xong thì ghi nhớ trên máy', await den('!!localStorage.getItem("vbd_hieu_ung")', 10000).catch(() => false));
    await js('sessionStorage.clear(); localStorage.setItem("vbd_hieu_ung","tat")'); await mo('gop-pdf'); kt('cửa sổ công cụ dùng lại kết quả đã thử', await js('document.documentElement.dataset.hieuUng') === 'tat'); await js('localStorage.removeItem("vbd_hieu_ung")');
    let pbDaNho = false;
    for (const [t, ten, bt] of menu) {
      if ((chi.length && !chi.includes(t)) || !MUC[t]) continue;
      console.log(ten);
      try {
        goiApi.length = 0; await mo(t);
        const k = await js(`({ten:document.title,dau:document.querySelector('.cc-ten').textContent,bt:document.querySelector('.cc-ten .ico').outerHTML.match(/icons.([a-z-]+).svg/)[1],chan:document.querySelector('#siteFooter').innerText.replace(/\\s+/g,' ').trim(),lk:[...document.links].every(a=>/^https:\\/\\/manh\\.info\\.vn\\/$|\\/moi-ca-phe\\/\\?cong-cu$|#top$/.test(a.href)),bento:document.documentElement.hasAttribute('data-bento'),anh:[...document.images].every(a=>a.naturalWidth)})`);
        kt('đầu trang, chân trang rút gọn, kiểu Bento', k.ten === ten + ' – Công cụ hỗ trợ' && k.dau === ten && k.bt === bt && k.lk && k.bento && k.anh && k.chan === 'Mời cà phê Quản lý văn bản' + (pbDaNho ? ' v9.8.7' : '') + ' · © 2026 MạnhNT. manh.info.vn Lên đầu trang', k);
        await js("localStorage.setItem('vbd_phien_ban','9.8.7')"); pbDaNho = true;   // trang đầu chưa có số phiên bản đã nhớ, các trang sau có
        await MUC[t]();
        kt('không có lỗi trong trang', !loiTrang.length, loiTrang); kt('không gọi máy chủ phần mềm, không ra ngoài', !goiApi.length && !ngoai.length, [goiApi, ngoai]);
        await g('Emulation.setDeviceMetricsOverride', { width: 420, height: 800, deviceScaleFactor: 1, mobile: false }); const h = await js('[document.documentElement.scrollWidth, innerWidth]'), bq = await js("document.querySelector('.footer-copy').innerText"); await g('Emulation.clearDeviceMetricsOverride'); kt('cửa sổ hẹp không tràn ngang, dòng bản quyền còn đủ', h[0] <= h[1] && /^Quản lý văn bản( v9\.8\.7)? · © 2026 MạnhNT\.$/.test(bq), [h, bq]);
        if (process.env.QLVB_ANH) fs.writeFileSync(path.join(process.env.QLVB_ANH, t + '.png'), Buffer.from((await g('Page.captureScreenshot')).result.data, 'base64'));
      } catch (e) { kt(e.message.slice(0, 500), false, loiTrang); }
      fs.readdirSync(RA).forEach(x => fs.rmSync(path.join(RA, x), { force: true }));
    }
    // để sau các trang công cụ: khung ngoài gọi /api, câu trả lời về muộn sẽ bị tính nhầm cho trang mở sau nó
    if (!chi.length || chi.includes('menu')) {
      console.log('Menu trên khung ngoài');
      const chuot = (x, y, them = {}) => g('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, ...them }), hien = () => js('!congCuList.hidden');
      const giua = async s => js(`(e=>{const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})(document.querySelector('${s}'))`);
      const bam = async s => { const [x, y] = await giua(s); await chuot(x, y); await g('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }); await g('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }); };
      const vao = async () => { await g('Page.navigate', { url: GOC + '/khung/?p=/gioi-thieu/' }); await den('document.readyState==="complete" && !!document.querySelector("#khungMenu > *")'); await ngu(300); };
      try {
        await js('localStorage.setItem("vbd_phien_ban","9.8.7"); sessionStorage.setItem("vbd_hieu_ung","bat")');   // máy đang bận: phần mềm báo 'máy yếu', hộp báo che mất menu
        await vao(); kt('chưa đăng nhập: không có nút', !(await js('!!document.getElementById("btnCongCu")')));
        const chan = await js('({chu:siteFooter.innerText.replace(/\\s+/g," ").replace(/Hôm nay .*GMT\\+7\\)/,"<giờ>").trim(),dam:[...document.querySelectorAll(".footer-copy b")].map(b=>b.textContent).join("|")})');
        kt('chân trang: Mời cà phê đứng trước, số phiên bản và tên in đậm, không còn dòng lưu ý giờ', chan.chu === 'Mời cà phê Quản lý văn bản v9.8.7 · © 2026 MạnhNT. <giờ> Giới thiệu Liên hệ Giao diện Lên đầu trang' && chan.dam === '9.8.7|MạnhNT', chan);
        await js('var w=khung.contentWindow,tr=w.document.scrollingElement,cuon=async(e,y)=>{e.scrollTo({top:y,behavior:"instant"});return e.scrollTop},veDau=async e=>{for(let i=0;i<40&&e.scrollTop;i++)await new Promise(r=>setTimeout(r,50));return e.scrollTop};0');
        const c1 = await js('(async()=>{const a=await cuon(tr,600);btnLenDau.click();return [a,await veDau(tr)]})()'); kt('Lên đầu trang: cuộn trang đang mở trong khung', c1[0] > 300 && c1[1] === 0, c1);
        const c2 = await js('(async()=>{const n=w.document.createElement("dialog");n.innerHTML="<div class=dlg-b style=height:200px><p style=height:3000px>x</p></div>";w.document.body.append(n);n.showModal();const b=n.firstChild,a=await cuon(b,500);await cuon(tr,600);btnLenDau.click();const s=await veDau(b);const t=tr.scrollTop;n.remove();return [a,s,t]})()'); kt('đang mở hộp thoại: cuộn hộp thoại, trang phía sau giữ nguyên chỗ', c2[0] > 300 && c2[1] === 0 && c2[2] > 300, c2);
        nguoi = { username: 'thu', name: 'Thử', role: 'canbo' }; await vao();
        kt('có nút Công cụ hỗ trợ, danh sách đang đóng', await js('btnCongCu.textContent.trim()==="Công cụ hỗ trợ" && congCuList.hidden'));
        const cum = () => js('[...document.querySelectorAll(".site-nav > *")].map(e=>(e.querySelector("a")||e).textContent.trim()).join("|")'); kt('nút nằm cạnh Giới thiệu, chỉ có một', await cum() === 'Trang chính|Giới thiệu|Công cụ hỗ trợ|Liên hệ', await cum());
        await chuot(...await giua('#btnCongCu')); await den('!congCuList.hidden', 2000); kt('rê chuột: danh sách xổ xuống', true);
        const ds = await js('[...congCuList.querySelectorAll(".mn-g")].map(g=>g.querySelector(".mn-nhom").textContent+":"+g.querySelectorAll("button").length)'); kt('chia nhóm đủ công cụ', ds.join('|') === 'PDF:6|Chuyển đổi:3|Ảnh, giấy tờ:4|Excel, văn bản:3', ds);
        await chuot(...await giua('#congCuList button')); await ngu(500); kt('đưa chuột vào danh sách: vẫn mở', await hien());
        if (process.env.QLVB_ANH) fs.writeFileSync(path.join(process.env.QLVB_ANH, 'menu.png'), Buffer.from((await g('Page.captureScreenshot')).result.data, 'base64'));
        await chuot(300, 700); await den('congCuList.hidden', 2000); kt('đưa chuột ra ngoài: tự đóng', true);
        await bam('#btnCongCu'); await ngu(400); kt('rê rồi bấm nút: vẫn mở', await hien());
        await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))'); kt('Esc: đóng', !(await hien()));
        await chuot(300, 700); await js('btnCongCu.click()'); const mo1 = await hien(); await js('btnCongCu.click()'); kt('bàn phím: Enter mở, Enter lần nữa đóng', mo1 && !(await hien()));
        await js('btnMenu.click()'); await js('btnCongCu.click()'); kt('mở danh sách này thì menu Khác đóng', await js('menuList.hidden && !congCuList.hidden')); await js('btnMenu.click()'); kt('mở menu Khác thì danh sách này đóng', await js('!menuList.hidden && congCuList.hidden'));
        await js('window.open=(...a)=>{window.daMo=a}'); await js('btnCongCu.click(); congCuList.querySelector("[data-m=nen-pdf]").click()');
        const a = await js('daMo'); kt('bấm công cụ: mở cửa sổ mới, phần mềm giữ nguyên trang', a[0] === '/cong-cu/nen-pdf/' && a[1] === '_blank' && /noopener/.test(a[2]) && /width=\d/.test(a[2]) && await js('congCuList.hidden && location.pathname==="/khung/"'), a);
        for (const w of [1280, 930, 850, 781, 780]) {
          await g('Emulation.setDeviceMetricsOverride', { width: w, height: 620, deviceScaleFactor: 1, mobile: false }); await ngu(150);
          const d = await js('(()=>{const y=[...document.querySelectorAll(".site-nav a")].map(a=>{const r=a.getBoundingClientRect();return Math.round(r.top+r.height/2)}),h=document.querySelector(".site-header h1"),t=[h,...h.querySelectorAll("*")];const n=document.querySelector(".site-nav"),c=n.lastElementChild.getBoundingClientRect().right-n.firstElementChild.getBoundingClientRect().left;return {y,du:Math.round(n.getBoundingClientRect().width-c),chu:parseFloat(getComputedStyle(btnCongCu).fontSize)>0,cat:Math.max(...t.map(e=>e.scrollWidth-e.clientWidth))}})()');
          kt('rộng ' + w + ': các nút thẳng hàng, tên phần mềm không bị cắt, nút Công cụ hỗ trợ ' + (w > 780 ? 'còn chữ' : 'chỉ còn biểu tượng'), new Set(d.y).size === 1 && d.cat <= 0 && d.du < 20 && d.chu === (w > 780), d);
        }
        await g('Emulation.setDeviceMetricsOverride', { width: 360, height: 620, deviceScaleFactor: 1, mobile: false }); await js('dongMo=()=>{congCuList.hidden||btnCongCu.click();btnCongCu.click()};dongMo()'); await ngu(300);
        const trai = await js('congCuList.getBoundingClientRect().left'); kt('rộng 360: danh sách không tràn mép trái', trai >= 0, trai);
        await js('btnCongCu.click()'); await g('Emulation.setDeviceMetricsOverride', { width: 420, height: 500, deviceScaleFactor: 1, mobile: false }); await js('btnCongCu.click()'); const r = await js('(r=>[r.left,r.right,r.bottom,innerWidth,innerHeight,congCuList.scrollHeight>=congCuList.clientHeight])(congCuList.getBoundingClientRect())');
        if (process.env.QLVB_ANH) fs.writeFileSync(path.join(process.env.QLVB_ANH, 'menu-hep.png'), Buffer.from((await g('Page.captureScreenshot')).result.data, 'base64'));
        await g('Emulation.clearDeviceMetricsOverride'); kt('cửa sổ nhỏ: danh sách nằm gọn trong cửa sổ', r[0] >= 0 && r[1] <= r[3] && r[2] <= r[4], r);
      } catch (e) { kt(e.message.slice(0, 500), false, loiTrang); }
    }
    await Promise.race([g('Browser.close'), ngu(2000)]);
  } catch (e) { kt('LỖI CHẠY: ' + e.stack, false); }
  finally { tp.kill(); mc.close(); await ngu(300); try { fs.rmSync(TAM, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {} }
  console.log(sai ? `\nCÓ ${sai} MỤC SAI` : `\nTẤT CẢ ĐẠT (${dat} mục)`); process.exit(sai ? 1 : 0);
})();
