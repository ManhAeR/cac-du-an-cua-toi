// Nhập lại bảng Excel đã sửa: thay "Ví dụ hiện tại" bằng "Ví dụ mới" đúng tệp, đúng dòng.
// Chạy: node ap_dung.js <tệp .xlsx> <thư mục dự án> [--that]   (không có --that: chỉ xem trước, không ghi gì)
const fs = require('fs'), path = require('path');
const { xlsxRead } = require('./xlsx_mini');
const DS_TEP = path.join(__dirname, 'vd_list.json');
const [tepXlsx, goc, cờ] = process.argv.slice(2), that = cờ === '--that';

// Ví dụ mới được chèn vào thuộc tính HTML, chuỗi JS và chuỗi C#: không nhận ký tự có thể làm vỡ code
function kiemTraMoi(s) {
  if (!s.trim()) return 'để trống';
  if (/["'`<>\\]|\$\{|\r|\n/.test(s)) return 'có ký tự không dùng được ( " \' ` < > \\ ${ hoặc xuống dòng )';
  if (s.length > 120) return 'dài quá 120 ký tự';
  return null;
}

function apDung() {
  const ds = JSON.parse(fs.readFileSync(DS_TEP, 'utf8')), theoMa = new Map(ds.map(r => [r.ma, r]));
  const trang = xlsxRead(fs.readFileSync(tepXlsx))['Ví dụ'];
  if (!trang) throw new Error('Không thấy trang "Ví dụ" trong tệp Excel');
  const dau = trang[0].map(s => String(s).trim()), cot = t => dau.indexOf(t);
  const cMa = cot('Mã'), cCu = cot('Ví dụ hiện tại'), cMoi = cot('Ví dụ mới (điền vào đây)');
  if (cMa < 0 || cCu < 0 || cMoi < 0) throw new Error('Thiếu cột Mã / Ví dụ hiện tại / Ví dụ mới (điền vào đây)');

  const doi = [], boQua = [], loi = [], tepDoi = {};
  const doc = tep => tepDoi[tep] ??= fs.readFileSync(path.join(goc, tep), 'utf8').split('\n');
  for (const r of trang.slice(1)) {
    const ma = String(r[cMa] ?? '').trim(), moi = String(r[cMoi] ?? '').trim();
    if (!ma) continue;
    const g = theoMa.get(ma);
    if (!g) { loi.push(`${ma}: mã không có trong danh sách`); continue; }
    if (!moi || moi === g.cu) { boQua.push(ma); continue; }
    if (String(r[cCu]).trim() !== g.cu) { loi.push(`${ma}: cột "Ví dụ hiện tại" đã bị sửa (phải giữ "${g.cu}")`); continue; }
    const sai = kiemTraMoi(moi);
    if (sai) { loi.push(`${ma}: ví dụ mới "${moi}" ${sai}`); continue; }
    const dong = doc(g.tep), l = dong[g.dong - 1] ?? '', n = l.split(g.cu).length - 1;
    if (n !== 1) { loi.push(`${ma}: không còn thấy "${g.cu}" ở ${g.tep}:${g.dong} (code đã đổi?)`); continue; }
    dong[g.dong - 1] = l.replace(g.cu, () => moi);
    doi.push({ ma, tep: g.tep, dong: g.dong, cu: g.cu, moi, server: g.tep.endsWith('.cs') });
    g.cu = moi;   // lần xuất bảng sau lấy ví dụ mới làm "hiện tại"
  }

  const ghi = that && doi.length && !loi.length;
  console.log(`${ghi ? 'ĐÃ CẬP NHẬT' : that ? 'KHÔNG CẬP NHẬT' : 'XEM TRƯỚC (chưa ghi)'}: ${doi.length} thay đổi, ${boQua.length} giữ nguyên, ${loi.length} lỗi`);
  for (const d of doi) console.log(`  ${d.ma}  ${d.tep}:${d.dong}  "${d.cu}"  ->  "${d.moi}"`);
  for (const e of loi) console.log('  LỖI ' + e);
  if (ghi) {
    // Sao lưu bản cũ của các tệp sắp sửa (và vd_list.json) vào sao-luu\<ngày giờ>\ để hoàn tác được
    const tg = new Date(), p2 = n => String(n).padStart(2, '0');
    const sl = path.join(__dirname, 'sao-luu', `${tg.getFullYear()}-${p2(tg.getMonth() + 1)}-${p2(tg.getDate())}_${p2(tg.getHours())}-${p2(tg.getMinutes())}-${p2(tg.getSeconds())}`);
    for (const tep of [...Object.keys(tepDoi)]) { fs.mkdirSync(path.dirname(path.join(sl, tep)), { recursive: true }); fs.copyFileSync(path.join(goc, tep), path.join(sl, tep)); }
    fs.copyFileSync(DS_TEP, path.join(sl, 'vd_list.json'));
    for (const [tep, dong] of Object.entries(tepDoi)) fs.writeFileSync(path.join(goc, tep), dong.join('\n'));
    fs.writeFileSync(DS_TEP, JSON.stringify(ds, null, 1));
    console.log('  Bản cũ đã sao lưu tại: ' + sl);
    if (doi.some(d => d.server)) console.log('  -> Có thay đổi trong src/Server.cs: phải build lại VanBanDen.exe.');
  } else if (that && loi.length) console.log('  Có lỗi: không ghi gì. Sửa các dòng lỗi rồi nhập lại.');
  return { doi, loi };
}
module.exports = { kiemTraMoi };
if (require.main === module) { try { process.exitCode = apDung().loi.length ? 2 : 0; } catch (e) { console.error('LỖI: ' + e.message); process.exitCode = 1; } }
