// Phần dùng chung của các trang Công cụ hỗ trợ. Mọi việc chạy trên máy người dùng: trang đặt CSP connect-src 'none',
// không gọi được máy chủ phần mềm và Internet.
const $ = s => document.querySelector(s);
const thoat = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const co = n => n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1024 / 1024).toFixed(1).replace('.', ',') + ' MB';
const boDuoi = t => t.replace(/\.[^.]+$/, '');
const tenAnToan = t => t.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/[. ]+$/, '').trim() || 'tai-lieu';

// Chữ trong tệp .txt, .csv: tự nhận UTF-8, UTF-16 hoặc bảng mã Windows tiếng Việt cũ
function giaiMa(buf) {
  const b = new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return new TextDecoder('windows-1258').decode(b).normalize('NFC'); }
}
// XML trong tệp Word, Excel
const XML_DAU = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const xml = s => new DOMParser().parseFromString(s, 'application/xml');
const the = (el, ten) => [...el.getElementsByTagNameNS('*', ten)];   // nhiều phần mềm ghi thẻ có tiền tố: <x:row>
const chuXml = s => thoat(s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, ''));   // bỏ ký tự XML không cho phép
const thanhBlob = (c, loai = 'image/jpeg', q = .9) => new Promise((ok, hong) => c.toBlob(b => b ? ok(b) : hong(new Error('Máy không đủ bộ nhớ cho ảnh này')), loai, q));
function taiVe(blob, ten) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = ten; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
// ds: [[tên, blob]]. Một tệp thì tải thẳng, nhiều tệp thì gói thành .zip (trùng tên thì thêm số); cần jszip.min.js
async function taiNhieu(ds, tenZip) {
  if (ds.length === 1) return taiVe(ds[0][1], ds[0][0]);
  const z = new JSZip(), da = new Set();
  for (const [ten, blob] of ds) {
    let t = ten, n = 2;
    while (da.has(t.toLowerCase())) t = ten.replace(/(\.\w+)$/, ` (${n++})$1`);
    da.add(t.toLowerCase()); z.file(t, blob);
  }
  taiVe(await z.generateAsync({ type: 'blob' }), tenZip);
}
function baoLoi(chu) { const o = $('#loi'); o.hidden = !chu; o.firstElementChild.textContent = chu || ''; }

// Vùng thả tệp: bấm để chọn, kéo thả vào bất kỳ đâu trên trang, hoặc Ctrl+V. duoi: mẫu đuôi tệp nhận được.
// nhan(tệp, ô): ô thả thứ mấy; thả ngoài các ô hoặc dán: vào ô còn trống (trang có hai ô: daCo(ô) = ô đó đã có tệp)
function vungTha(duoi, nhan, daCo) {
  const os = [...document.querySelectorAll('.cc-tha')], nhieu = os[0].querySelector('input').multiple;
  const vao = (ds, i) => {
    if (dangBan) return;
    if (i < 0) i = daCo && daCo(0) && !daCo(1) ? 1 : 0;
    const tep = [...ds], duoc = tep.filter(f => duoi.test(f.name)), bo = tep.filter(f => !duoi.test(f.name));
    baoLoi(bo.length ? 'Không dùng được tệp: ' + bo.map(f => f.name).join(', ') : '');
    if (duoc.length) nhan(nhieu ? duoc : duoc.slice(0, os.length), i);
  };
  const laTep = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  const sang = e => os.forEach(o => o.classList.toggle('tren', !!e && (os.length === 1 || o.contains(e.target))));
  os.forEach((o, i) => { const chon = o.querySelector('input'); chon.onchange = () => { vao(chon.files, i); chon.value = ''; }; });
  addEventListener('dragover', e => { if (laTep(e)) { e.preventDefault(); sang(e); } });
  addEventListener('dragleave', e => { if (!e.relatedTarget) sang(); });
  addEventListener('drop', e => { if (laTep(e)) { e.preventDefault(); sang(); vao(e.dataTransfer.files, os.findIndex(o => o.contains(e.target))); } });
  // chép từ Excel, Word có cả chữ lẫn hình: để ô nhập tự nhận chữ
  addEventListener('paste', e => { if (e.clipboardData.files.length && !e.clipboardData.types.includes('text/plain')) { e.preventDefault(); vao(e.clipboardData.files, -1); } });
}

// Chạy một việc lâu: khóa cả trang (đổi danh sách giữa chừng là sai kết quả), đổi chữ trên nút (viec nhận hàm đổi chữ), lỗi thì báo trên trang
let dangBan = false;
async function dangLam(nut, chu, viec) {
  const cu = nut.innerHTML, trang = $('main'); dangBan = trang.inert = true;
  nut.disabled = true; nut.textContent = chu; baoLoi('');
  try { await viec(c => nut.textContent = c); }
  catch (e) { console.warn(e); baoLoi(e && e.message || String(e)); }
  finally { dangBan = trang.inert = false; nut.innerHTML = cu; nut.disabled = false; }
}

// Danh sách đổi được thứ tự: kéo dòng, nút lên / xuống (data-v -1, 1), nút bỏ (data-v 0).
// lay() trả về mảng, ve() vẽ lại, khac(giá trị data-v, số dòng) xử lý nút riêng của trang
function danhSach(ul, lay, ve, khac) {
  let keo = null;
  const chuyen = (tu, den) => { const ds = lay(); ds.splice(den, 0, ds.splice(tu, 1)[0]); ve(); };
  const bo = () => ul.querySelectorAll('.keo,.dich').forEach(x => x.classList.remove('keo', 'dich'));
  ul.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const i = +b.closest('li').dataset.i, v = b.dataset.v;
    if (v === '0') { lay().splice(i, 1); ve(); } else if (v === '1' || v === '-1') { chuyen(i, i + +v); ul.children[i + +v].querySelector(`[data-v="${v}"]`).focus(); } else khac(v, i);
  };
  ul.ondragstart = e => { keo = e.target.closest('li'); keo.classList.add('keo'); e.dataTransfer.setData('text/plain', ''); };
  ul.ondragover = e => { const li = e.target.closest('li'); if (!keo || !li) return; e.preventDefault(); ul.querySelectorAll('.dich').forEach(x => x.classList.remove('dich')); li.classList.add('dich'); };
  ul.ondrop = e => { const li = e.target.closest('li'); if (!keo || !li) return; e.preventDefault(); chuyen(+keo.dataset.i, +li.dataset.i); };
  ul.ondragend = () => { keo = null; bo(); };
}
const nutDong = (v, icon, ten, tat) => `<button type="button" data-v="${v}" title="${ten}" aria-label="${ten}"${tat ? ' disabled' : ''}>${iconHtml(icon)}</button>`;
const nutXep = (i, n) => nutDong(-1, 'chevron-up', 'Đưa lên', !i) + nutDong(1, 'chevron-down', 'Đưa xuống', i === n - 1);
const nutBo = nutDong(0, 'close', 'Bỏ khỏi danh sách');
const dongTep = (ten, phu, i, nut, dau = `<span class="stt">${i + 1}</span>`, sai) => `<li data-i="${i}">${dau}<span class="ten"><b title="${thoat(ten)}">${thoat(ten)}</b><small${sai ? ' class="sai"' : ''}>${thoat(phu)}</small></span><span class="nut">${nut}</span></li>`;
// Vẽ lại danh sách tệp ở #ds; keo: kéo dòng để đổi thứ tự
function veDs(ds, dong, keo) {
  document.body.classList.toggle('cc-co-tep', ds.length > 0);
  $('#khungDs').hidden = !ds.length; $('#lam').disabled = dangBan || !ds.length;
  $('#ds').innerHTML = ds.map(dong).join('');
  if (keo) $('#ds').querySelectorAll('li').forEach(li => li.draggable = true);
}

// ---- PDF (cần pdf-lib.min.js) ----
// Mở tệp PDF để sửa: { tep, ten, co, trang, ky, doc }
async function docPdf(f) {
  const b = new Uint8Array(await f.arrayBuffer()); let doc;
  try { doc = await PDFLib.PDFDocument.load(b, { ignoreEncryption: true, updateMetadata: false, parseSpeed: PDFLib.ParseSpeeds.Fast }); if (!doc.isEncrypted) doc.getPageCount(); }
  catch (e) { throw new Error(f.name + ': tệp hỏng hoặc không phải PDF'); }
  if (doc.isEncrypted) throw new Error(f.name + ': tệp bị khóa (có mật khẩu hoặc chặn chỉnh sửa)');
  return { tep: f, ten: f.name, co: f.size, trang: doc.getPageCount(), ky: coChuKy(b), doc };
}
// Chữ ký số luôn ghi /ByteRange dạng chữ thường trong tệp (không nằm trong phần nén)
function coChuKy(b) {
  const m = [...'/ByteRange'].map(c => c.charCodeAt(0));
  for (let i = b.indexOf(m[0]); i >= 0; i = b.indexOf(m[0], i + 1)) if (m.every((c, k) => b[i + k] === c)) return true;
  return false;
}
function baoKy(ky) {
  $('#canhKy').hidden = !ky;
  $('#canhKy p').textContent = 'Tệp có chữ ký số. Tệp mới tạo chỉ còn hình chữ ký, không còn giá trị xác thực. Hãy giữ lại tệp gốc.';
}
// mặc định pdf-lib nghỉ sau mỗi 50 mục: tệp vài trăm trang chậm gấp nhiều lần
const blobPdf = async doc => new Blob([await doc.save({ objectsPerTick: 1500 })], { type: 'application/pdf' });
const luuPdf = async (doc, ten) => taiVe(await blobPdf(doc), ten);
const nhungJpg = async (doc, c, q) => doc.embedJpg(await (await thanhBlob(c, 'image/jpeg', q)).arrayBuffer());
// Trang chỉ làm việc với một tệp: đọc tệp, ghi tên và số trang, bật nút #lam. xong(tệp) chạy sau khi đọc được, tệp null = không đọc được
function motTep(xong, doc = docPdf, duoi = /\.pdf$/i) {
  const chu = $('.cc-tha b'), cu = chu.textContent; let luot = 0;
  vungTha(duoi, async ([f]) => {
    const l = ++luot; let t = null;
    $('#lam').disabled = true; chu.textContent = 'Đang đọc ' + f.name + '…';
    try { t = await doc(f); } catch (e) { console.warn(e); if (l === luot) baoLoi(e.message); }
    if (l !== luot) return;
    chu.textContent = t ? f.name : cu;
    document.body.classList.toggle('cc-co-tep', !!t);
    if ($('#soTrang')) $('#soTrang').textContent = t ? t.trang : 0;
    if ($('#canhKy')) baoKy(t && t.ky);
    $('#lam').disabled = !t;
    xong(t);
  });
}
// "1-3, 5, 8-" -> [0, 1, 2, 4, 7, …]; trống = mọi trang
function dsTrang(chu, n) {
  if (!chu.trim()) return Array.from({ length: n }, (_, i) => i);
  const ra = [];
  for (const p of chu.split(/[,;]/)) {
    if (!p.trim()) continue;
    const m = p.trim().match(/^(\d+)\s*(?:([-–])\s*(\d*))?$/);
    if (!m) throw new Error(`Không hiểu "${p.trim()}". Ghi số trang như ví dụ: 1-3, 5, 8-10.`);
    const a = +m[1], b = m[2] ? +(m[3] || n) : a;
    if (a < 1 || b < a || b > n) throw new Error(`"${p.trim()}" không đúng: tệp chỉ có ${n} trang.`);
    for (let i = a; i <= b; i++) ra.push(i - 1);
  }
  return ra;
}
