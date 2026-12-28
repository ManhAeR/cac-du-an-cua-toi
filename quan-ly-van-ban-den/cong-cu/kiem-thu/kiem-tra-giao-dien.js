// Kiểm tra phần xử lý của giao diện (www/index.html): ngày, đọc / ghi Excel, lọc, sắp xếp, người xử lý, nhập từ Excel, ô Loại văn bản;
// và phần lưu giao diện vào tài khoản của www/assets/theme.js.
// Chạy: node cong-cu/kiem-thu/kiem-tra-giao-dien.js   (cần Microsoft Edge, có sẵn trong Windows; không cần máy chủ)
// Cách làm: lấy nguyên các hàm trong index.html đặt vào một trang tạm, mở bằng Edge không cửa sổ rồi đọc kết quả.
const fs = require('fs'), path = require('path'), os = require('os'), { spawnSync } = require('child_process');
const docWww = (...p) => fs.readFileSync(path.join(__dirname, '..', '..', 'www', ...p), 'utf8').replace(/\r\n/g, '\n');
const chuoiJs = x => JSON.stringify(x).replace(/</g, '\\u003c');   // chuỗi đặt được trong <script>
const html = docWww('index.html');
const ma = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'));

const theme = docWww('assets', 'theme.js');
const maLuu = theme.slice(theme.indexOf('  let hen = 0'), theme.indexOf('  kiemTraMacDinh();\n'));
const maMacDinh = theme.slice(theme.indexOf("  const KEY_MD = "), theme.indexOf('  // Chuyển giá trị Độ rộng cửa sổ')) + theme.match(/^ *window\.addEventListener\('storage', e => \{ if \(\(e\.key.*$/m)[0];

// Trang Hướng dẫn sử dụng (www/huong-dan) và menu Khác (theme.js): hướng dẫn từng vai trò phải khớp menu của vai trò đó
const hd = docWww('huong-dan', 'index.html');
const hdNoiDung = hd.match(/<main>[\s\S]*<\/main>/)[0], hdLoc = hd.match(/^function locVai\([\s\S]*?\n\}/m)[0];
const menuKhac = theme.match(/const MENU_KHAC = (\[[\s\S]*?\n  \]);/)[1], duocThay = theme.match(/const duocThay = (.*);$/m)[1], congCu = theme.match(/const CONG_CU = (\[[\s\S]*?\n  \]);/)[1];

// Trang Liên hệ: hàm tạo liên kết gọi / gửi thư;  theme.js: các ô nhập được hiện đủ chữ khi rê chuột
const maLienHe = docWww('lien-he', 'index.html').match(/^function value\([\s\S]*?\n\}/m)[0];
const oTip = theme.match(/matches\('(input:not[^']*)'\)\) return tipOnhap/)[1];

// Các trang có ô nhập: giữ nguyên phần hiển thị và CSS, bỏ mã chạy, để đo chiều cao ô nhập
const cssChung = docWww('assets', 'theme.css'), maGian = (theme.match(/^  function gianO\([\s\S]*?\n  \}/m) || [''])[0];
const trangO = Object.fromEntries([['Trang chính', 'index.html'], ['Đăng nhập', 'khung/index.html'], ['Liên hệ', 'lien-he/index.html'], ['Mời cà phê', 'moi-ca-phe/index.html']]
  .map(([ten, tep]) => [ten, '<style>' + cssChung + '</style>' + docWww(...tep.split('/')).replace(/<script[\s\S]*?<\/script>|<link[^>]*>/g, '')]));

// Khung ngoài: hàm hỏi trang trong khung trước khi đổi trang / đăng xuất
const maRoiForm = docWww('khung', 'index.html').match(/^ *async function roiForm\(.*$/m)[0];

// Lấy một khai báo cấp ngoài cùng (bắt đầu ở đầu dòng): "function ten(…){…}" hoặc "const ten = …;"
function lay(ten) {
  const m = ma.match(new RegExp('^(?:(?:async )?function ' + ten + '\\(|(?:const|let) ' + ten + ' = )', 'm'));
  if (!m) return `/* không có ${ten} */`;
  const con = ma.slice(m.index), dong = con.slice(0, con.indexOf('\n'));
  if (/^(const|let) /.test(dong) ? /;(\s*\/\/.*)?$/.test(dong) : /\}\s*$/.test(dong)) return dong;
  const het = con.match(/\n[}\])][^\n]*|\n {2}[^\n]*;(?=\n[^\s})\]])/);
  return con.slice(0, het.index + het[0].length);
}
const HAM = ['LOAI_MAC_DINH', 'dsLoaiVb', 'boDau', 'today', 'fmt', 'esc', 'done', 'xe', 'khoaTen', 'soChu', 'MUC', 'hanInfo', 'DL_WARN', 'deadlineInfo', 'deadlineState',
  'year', 'nhoChuTim', 'chuTim', 'soSanh', 'filtered', 'xlList', 'chuaGiao', 'refreshLists', 'tenNguoi', 'DatePick',
  'LABELS', 'giaiNenXlsx', 'docTrangTinh', 'NHAP_NGAY', 'tenCot', 'ngayNhap', 'MAU_VB', 'NHAP_COT', 'kiemCotMau', 'phanTichNhap', 'USERNAME_RULE', 'NHAP_TK_MK', 'MAU_TK', 'MAU_TK_VD', 'MAU_TK_VD_CU', 'NHAP_TK_COT', 'phanTichNhapTk', 'gioVN', 'cnThatBai', 'soBan', 'cnLoiBao', 'cnTrangThai', 'nhapMot', 'daVaoSo', 'doiChieu', 'chayNhap', 'dangDo', 'logDmy', 'chuLichSu', 'openForm', 'frmGoc', 'chupForm', 'formDoDang', 'dangHoiBo', 'dangNhapTep', 'hoiBoForm', 'choRoiTrang', 'chuForm', 'api', 'enter', 'ganYKien', 'tkSo', 'tkKy', 'NHAC', 'laMat', 'laVanThu', 'coLanhDao', 'choYK', 'truongKhoa', 'tachNhac', 'chuNhac', 'chuCanhBaoMat', 'datNhac', 'oNhac', 'thangNhac', 'gomHoSo', 'DUOI_CAM', 'nhanTep', 'loaiTrich', 'SO_DK', 'SO_TD', 'FILTERS', 'inSo',
  'DL_XF', 'BOOK_TITLE', 'BOOK_COLS', 'bookWidths', 'xlWidth', 'crc32', 'zipStore', 'XML_DAU', 'XL_NS', 'goiXlsx', 'buildXlsx'];

const thu = String.raw`
let data = [], names = [], users = [], me = { username: 'vt', fullname: 'Văn Thư', role: 'vanthu' };
let pwBatBuoc = null, pfBatBuoc = null, hoSo = [];
let sortKey = 'soDen', sortDir = 1, timTep = new Map(), timTepQ = '';
const $ = s => document.querySelector(s);
const kq = []; const kt = (ten, dung, them) => kq.push([!!dung, ten + (dung ? '' : ' -> ' + JSON.stringify(them))]);
const nem = async f => { try { await f(); return ''; } catch (e) { return e.message; } };
const vb = (soDen, them) => ({ id: soDen, soDen, nam: 2026, ngayDen: '2026-05-01', soKyHieu: 'A' + soDen, coQuan: 'X', trichYeu: 't', trangThai: 'Chờ xử lý', loai: '', doKhan: '', doMat: '', nguoiXL: '', ...them });
const loc = (k, v) => { ['q','fYear','fLoai','fTT','fKhan','fFrom','fTo'].forEach(i => $('#' + i).value = ''); $('#fMine').checked = false; if (k) $(k).value = v; };
const xlsx = async (tep) => docTrangTinh(new Map(Object.entries(tep)));
const SO = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const bang = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function chay(){
  const apiThat = api;
  // --- Thông báo cập nhật ---
  const tt = t => cnTrangThai({ phienBan: '1.0.2', moi: null, loiKiem: null, lucKiem: null, ...t }).join('|');
  kt('Trạng thái cạnh "Bản đang dùng": chưa kiểm tra / mới nhất / có bản mới / không kiểm tra được',
    bang([tt({}), tt({ lucKiem: 'x' }), tt({ lucKiem: 'x', moi: { phienBan: '1.0.3' } }), tt({ lucKiem: 'x', loiKiem: 'mất mạng' }), tt({ lucKiem: 'x', loiKiem: 'mất mạng', moi: { phienBan: '1.0.3' } })],
      ['|', 'Đang dùng bản mới nhất|bk-ok', 'Có phiên bản mới 1.0.3|bk-warn', 'Không kiểm tra được|bk-bad', 'Có phiên bản mới 1.0.3|bk-warn']), tt({ lucKiem: 'x' }));
  const cn = (phienBan, den, moi, them) => cnLoiBao({ phienBan, moi: moi ? { phienBan: moi } : null, ketQua: den ? { ok: false, den, tu: '1.0.1', loi: 'x', luc: '2026-01-05 10:00:00' } : null, ...them }).slice(0, 12);
  kt('Báo cập nhật lỗi: có bản mới hơn bản lỗi, hoặc đã chép tay bản mới thì thôi báo',
    bang([cn('1.0.1', '1.0.2', '1.0.2'), cn('1.0.1', '1.0.2'), cn('1.0.1', '1.0.2', '1.0.3'), cn('1.0.2', '1.0.2'), cn('1.1.0', '1.0.2'), cn('1.0.1'), cn('1.0.1', '', '1.0.2', { loiCai: 'mất mạng' })],
      ['Cập nhật lên', 'Cập nhật lên', '', '', '', '', 'Chưa cập nhậ']), cn('1.0.1', '1.0.2', '1.0.3'));
  // --- Ngày ---
  kt('Ngày từ Excel: số ngày, chữ dd/mm/yyyy, kèm giờ', bang([ngayNhap(46000.75), ngayNhap('5/1/2026'), ngayNhap('05-01-2026 14:30'), ngayNhap('2026-01-05'), ngayNhap(''), ngayNhap('31/02/2026')],
    ['2025-12-09', '2026-01-05', '2026-01-05', '2026-01-05', '', null]), [ngayNhap(46000.75)]);
  kt('Ngày từ Excel: năm ngoài 1900–2099 báo sai ngay ở bảng kiểm tra (như máy chủ)', bang([ngayNhap('01/01/2100'), ngayNhap('01/01/0026'), ngayNhap('1899-12-31')], [null, null, null]),
    [ngayNhap('01/01/2100'), ngayNhap('01/01/0026'), ngayNhap('1899-12-31')]);
  const o = $('#oNgay').closest('.dp').querySelector('.dp-text');
  const go = v => { o.value = v; o.dispatchEvent(new Event('input')); return o.checkValidity(); };
  kt('Ô ngày: nhận 31/12/2099, không nhận 01/01/2100', go('31/12/2099') === true && go('01/01/2100') === false, [go('31/12/2099'), go('01/01/2100')]);

  // --- Lọc, sắp xếp ---
  data = [vb(1, { doKhan: '' }), vb(2, { doKhan: 'Thường' }), vb(3, { doKhan: 'Khẩn' })];
  loc('#fKhan', 'Thường');
  kt('Lọc Độ khẩn "Thường" gồm cả văn bản để trống (bảng hiện là Thường)', bang(filtered().map(r => r.id), [1, 2]), filtered().map(r => r.id));
  data = [vb(12345678, { nam: 2025 }), vb(1), vb(2)]; loc(); sortKey = 'soDen';
  kt('Sắp xếp STT: số đến rất lớn của năm trước vẫn đứng trước năm sau', bang(filtered().map(r => r.nam), [2025, 2026, 2026]), filtered().map(r => r.nam + '/' + r.soDen));
  data = [vb(1, { coQuan: 'Yên Bái' }), vb(2, { coQuan: 'Đà Nẵng' }), vb(3, { coQuan: 'Công an' }), vb(4, { coQuan: 'Ủy ban' })]; sortKey = 'coQuan';
  kt('Sắp xếp Cơ quan theo thứ tự chữ cái tiếng Việt', bang(filtered().map(r => r.id), [3, 2, 4, 1]), filtered().map(r => r.coQuan));
  data = [vb(1, { soKyHieu: '10/CV' }), vb(2, { soKyHieu: '2/CV' })]; sortKey = 'soKyHieu';
  kt('Sắp xếp Số, ký hiệu: 2/CV đứng trước 10/CV', bang(filtered().map(r => r.id), [2, 1]), filtered().map(r => r.soKyHieu));
  data = [vb(1, { doKhan: 'Hỏa tốc' }), vb(2, { doKhan: '' }), vb(3, { doKhan: 'Thượng khẩn' }), vb(4, { doKhan: 'Khẩn' })]; sortKey = 'doKhan';
  kt('Sắp xếp Độ khẩn theo mức', bang(filtered().map(r => r.id), [2, 4, 3, 1]), filtered().map(r => r.doKhan));
  sortKey = 'soDen';
  data = [vb(1, { coQuan: 'UBND  Phường' })]; loc('#q', 'ubnd phuong');
  kt('Tìm kiếm: dữ liệu có khoảng trắng kép vẫn tìm ra', filtered().length === 1);
  data = [vb(1, { loai: 'Công  văn "A"' })]; loc(); refreshLists();
  $('#fLoai').selectedIndex = 1;
  kt('Lọc Loại văn bản có khoảng trắng kép', filtered().length === 1, $('#fLoai').value);
  data = [vb(1, { nam: 2024 })]; loc(); refreshLists(); $('#fYear').value = '2024';
  data = [vb(1)]; refreshLists();
  kt('Năm đang lọc không còn trong sổ: ô Năm về "Theo năm", không để trống', $('#fYear').selectedIndex === 0, $('#fYear').selectedIndex);

  // --- Người xử lý gõ tay ---
  names = [{ fullname: 'Nguyễn Văn An', username: 'mnt_an_1' }, { fullname: 'Trần Bình', username: 'mnt_binh_2' }, { fullname: 'Trần Bính', username: 'mnt_binh_3' }];
  const tn = v => typeof tenNguoi === 'function' ? tenNguoi(v) : null;
  kt('Người xử lý: gõ không dấu / tên đăng nhập ra đúng cán bộ', bang([tn('nguyen van an'), tn('MNT_AN_1')], [['Nguyễn Văn An'], ['Nguyễn Văn An']]), [tn('nguyen van an'), tn('MNT_AN_1')]);
  kt('Người xử lý: gõ không dấu trùng 2 người thì giữ chữ đã gõ, gõ đúng dấu thì ra đúng người', bang([tn('tran binh'), tn('trần bính')], [['tran binh'], ['Trần Bính']]), [tn('tran binh'), tn('trần bính')]);
  kt('Người xử lý: dán "A, B" thành 2 người', bang(tn(' Trần Bình ,  Phòng   Tổ chức,'), ['Trần Bình', 'Phòng Tổ chức']), tn(' Trần Bình ,  Phòng   Tổ chức,'));

  // --- Ô Loại văn bản: chọn bằng phím mũi tên ---
  data = []; document.body.insertAdjacentHTML('beforeend', '<input id="oLoai"><span id="loaiList" hidden></span>');
  const oL = $('#oLoai'); oL.scrollIntoView(); new Function('frm', MA_LOAI + '; return loaiCombo')({ elements: { loai: oL } });
  const phimL = k => { oL.dispatchEvent(new KeyboardEvent('keydown', { key: k, cancelable: true })); return [$('#loaiList').childElementCount, $('#loaiList .on')?.textContent]; };
  const tatCaL = dsLoaiVb(), iL = tatCaL.indexOf('Công văn');
  oL.value = 'Công văn'; oL.dispatchEvent(new Event('focus')); const xuong = phimL('ArrowDown'); phimL('ArrowUp'); const len = phimL('ArrowUp');
  kt('Loại văn bản: đang có sẵn giá trị, bấm ↓ / ↑ sang được loại khác', bang([xuong, len], [[tatCaL.length, tatCaL[iL + 1]], [tatCaL.length, tatCaL[iL - 1]]]), [xuong, len]);
  oL.value = 'quyet'; oL.dispatchEvent(new Event('input')); const soKhop = $('#loaiList').childElementCount;
  kt('Loại văn bản: đang gõ để lọc, bấm ↓ vẫn giữ danh sách đã lọc', soKhop > 0 && soKhop < tatCaL.length && phimL('ArrowDown')[0] === soKhop, soKhop);

  // --- Đăng xuất lúc giao diện vừa chọn đang gửi: phải chờ gửi xong, không thì máy chủ từ chối vì đã hết phiên ---
  let soGui = 0, soXong = 0; const choMs = ms => new Promise(r => setTimeout(r, ms));
  const luuGd = new Function('fetch', 'cur', 'md', 'dn', 'thongBao', MA_LUU + '; return { guiLen, guiNgay }')(async () => { soGui++; await choMs(300); soXong++; return { ok: true }; }, {}, {}, true, () => {});
  luuGd.guiLen({}); await choMs(700); await luuGd.guiNgay();
  kt('Đăng xuất chờ giao diện đang gửi dở', soGui === 1 && soXong === 1, [soGui, soXong]);

  // --- Đọc tệp Excel ---
  const h1 = await xlsx({ 'xl/worksheets/sheet1.xml': '<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1"><x:v>5</x:v></x:c></x:row></x:sheetData></x:worksheet>',
    'xl/sharedStrings.xml': '<x:sst xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:si><x:t>Chào</x:t></x:si></x:sst>' });
  kt('Đọc Excel do phần mềm khác tạo (thẻ có tiền tố x:)', bang([...h1], [['Chào', 5]]), [...h1]);
  const h2 = await xlsx({ 'xl/worksheets/sheet1.xml': '<worksheet ' + SO + '><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>dòng 1_x000D_\ndòng 2</t></is></c><c r="B1" t="d"><v>2026-05-01T00:00:00</v></c></row></sheetData></worksheet>' });
  kt('Đọc Excel: bỏ mã _x000D_, ô kiểu ngày ISO', bang([...h2], [['dòng 1\ndòng 2', '2026-05-01T00:00:00']]), [...h2]);
  const h3 = await xlsx({ 'xl/workbook.xml': '<workbook ' + SO + '><workbookPr date1904="1"/><sheets/></workbook>',
    'xl/worksheets/sheet1.xml': '<worksheet ' + SO + '><sheetData><row r="1">' + MAU_VB.map(([t], i) => '<c r="' + String.fromCharCode(65 + i) + '1" t="inlineStr"><is><t>' + t + '</t></is></c>').join('')
      + '</row><row r="2"><c r="B2"><v>44538</v></c><c r="C2" t="inlineStr"><is><t>1/cv</t></is></c><c r="E2" t="inlineStr"><is><t>X</t></is></c><c r="G2" t="inlineStr"><is><t>Y</t></is></c></row></sheetData></worksheet>' });
  data = [];
  const p3 = phanTichNhap(h3)[0];
  kt('Đọc Excel lưu trên máy Mac (hệ ngày 1904)', p3 && p3.v.ngayDen === '2025-12-09', p3 && p3.v.ngayDen);

  // --- Xuất rồi đọc lại ---
  const dai = 'x'.repeat(40000);
  data = [vb(1, { trichYeu: 'A\uFFFF & <b>"\u0001\n' + 'Ấ', coQuan: dai, hanXL: '2026-06-01' })]; loc();
  let doc = null; const loiDoc = await nem(async () => { doc = docTrangTinh(await giaiNenXlsx(await buildXlsx(filtered()).arrayBuffer())); });
  kt('Xuất Excel: ký tự hỏng không làm hỏng tệp, đọc lại đúng nội dung', doc && doc[2] && doc[2][7] === 'A & <b>"\nẤ' && doc[2][0] === 1 && doc[2][10] === '01/06/2026', loiDoc || (doc && doc[2] && doc[2][7]));
  kt('Xuất Excel: ô không quá 32.767 ký tự (Excel báo tệp hỏng)', doc && doc[2] && doc[2][5].length === 32767, doc && doc[2] && doc[2][5].length);

  // --- Nhập từ Excel ---
  const dau = MAU_VB.map(([t]) => t), dong = (skh, cq, ty, ngay) => dau.map(t => t === 'Ngày nhận' ? '05/05/2026' : t === 'Số, ký hiệu' ? skh : t === 'Cơ quan ban hành' ? cq : t === 'Trích yếu' ? ty : t === 'Ngày ban hành' ? ngay || '' : '');
  data = [vb(7, { soKyHieu: '12/QĐ-UBND', coQuan: 'UBND Tỉnh', ngayVB: '2026-05-01' })];
  const ds = phanTichNhap([dau, dong('12/qđ-ubnd', 'ubnd  tỉnh', 'a', '01/05/2026'), dong('13/CV', 'Sở Y tế', 'b'), dong('13/cv', 'Sở Y tế', 'c'), dong('12/QĐ-UBND', 'UBND Tỉnh', 'd', '01/05/2025')]);
  kt('Nhập Excel: báo dòng có thể đã vào sổ (vẫn cho nhập)', ds[0].loi.length === 0 && /số đến 7\/2026/.test(ds[0].trung || ''), ds[0]);
  kt('Nhập Excel: báo dòng lặp trong tệp; khác ngày ban hành thì không báo', !ds[1].trung && /dòng 3/.test(ds[2].trung || '') && !ds[3].trung, ds.map(d => d.trung));
  kt('Nhập Excel: tự đánh số tiếp theo trong sổ', bang(ds.map(d => d.v.soDen), [8, 9, 10, 11]), ds.map(d => d.v.soDen));
  const chuSo = dong('99/CV', 'Sở A', 'x'); chuSo[dau.indexOf('STT')] = '15/2026'; chuSo[dau.indexOf('Ngày nhận')] = '';
  const dsChu = phanTichNhap([dau, chuSo, []]);
  kt('Nhập Excel: dòng có nội dung mà STT là chữ, thiếu ngày nhận thì báo lỗi, không lặng lẽ bỏ qua', dsChu.length === 1 && dsChu[0].loi.length === 2, dsChu.map(d => d.loi));
  kt('Nhập Excel: mọi cột của tệp mẫu đều được đọc', dau.every(t => NHAP_COT[tenCot(t)]), dau.filter(t => !NHAP_COT[tenCot(t)]));
  kt('Mức độ mật, độ khẩn, trạng thái khi nhập Excel giống ô chọn của biểu mẫu', Object.keys(MUC).every(f => bang(MUC[f], [...$('#frm select[name=' + f + ']').options].map(o => o.value))), MUC);
  // số 8 đang ở Thùng rác (không có trong data): máy chủ từ chối -> hỏi số tiếp theo rồi gửi lại
  const goi = []; const daCo = new Set([8]);
  window.api = async (m, u, b) => { goi.push(m + ' ' + u);
    if (m === 'GET') return { soDen: Math.max(...daCo) + 1 };
    if (daCo.has(b.soDen)) throw Object.assign(new Error('Số đến 8 năm 2026 đã có'), { status: 409 });
    daCo.add(b.soDen); return { soDen: b.soDen, nam: 2026 }; };
  const nm = async d => typeof nhapMot === 'function' ? nhapMot(d) : api('POST', '/api/docs', d.v);
  let r1 = null; const e1 = await nem(async () => { r1 = await nm(ds[0]); });
  kt('Nhập Excel: số tự đánh vừa bị người khác dùng thì lấy số kế tiếp', r1 && r1.soDen === 9, e1);
  const e2 = await nem(() => nm({ v: { soDen: 8, ngayDen: '2026-05-05' } }));
  kt('Nhập Excel: số do người dùng ghi trong tệp thì không tự đổi', /đã có/.test(e2), e2);

  const dauTk = MAU_TK.map(([t]) => t);
  const dsTk = await (async () => phanTichNhapTk([dauTk, ['abc_phanmemqlvb_123', 'Nguyễn Văn A'], ['mnt_manh_123', 'Nguyễn Mạnh'], ['abc_an_1', 'Trần An']]))().catch(e => [e.message]);
  kt('Nhập tài khoản từ Excel: bỏ qua dòng ví dụ của tệp mẫu mới và mẫu cũ', bang(dsTk.map(d => d.v && d.v.username), ['abc_an_1']), dsTk);

  // --- Chiều cao ô nhập: bằng nút, theo cỡ chữ đang chọn ---
  const NHAP = 'input:not([type=checkbox],[type=radio],[type=color],[type=file],[type=hidden],.picker-input,.flt-dt *),select,textarea,.isel-btn,.picker-box,.flt-chk';
  for (const [ten, ma] of Object.entries(TRANG_O)) {
    const fr = document.createElement('iframe'); fr.style.cssText = 'width:1000px;height:800px'; fr.srcdoc = ma;
    await new Promise(r => { fr.onload = r; document.body.append(fr); });
    const d = fr.contentDocument, le = [];
    d.querySelectorAll('[hidden]').forEach(e => { e.hidden = false; });
    d.querySelectorAll('input[type=date]').forEach(o => { o.outerHTML = '<span class="dp"><input class="dp-text" name="' + (o.name || o.id) + '"></span>'; });   // như DatePick ở trang thật
    const NUT = '<button class="nutMau" style="align-self:center"><svg class="ico"></svg>Lưu</button>'; d.querySelectorAll('.filters').forEach(f => f.insertAdjacentHTML('beforeend', NUT));
    d.body.insertAdjacentHTML('beforeend', NUT + '<span class="isel"><button class="isel-btn">Thường</button></span>');
    for (const co of [13, 15, 19]) {
      d.documentElement.style.setProperty('--fs', co + 'px');
      const hop = [...d.querySelectorAll('dialog')]; if (!hop.length) hop.push(d.body);
      for (const h of [d.body, ...hop]) {
        if (h !== d.body) h.setAttribute('open', '');
        for (const o of h.querySelectorAll(NHAP)) { const r = o.getBoundingClientRect(), nut = (o.closest('.filters')?.querySelector('.nutMau') || d.querySelector('body > .nutMau')).getBoundingClientRect().height; if (r.height && Math.abs(r.height - nut) > 1) le.push((o.id || o.name || o.className) + ' ' + co + 'px: ' + r.height + '/' + nut); }
        if (h !== d.body) h.removeAttribute('open');
      }
    }
    kt('Ô nhập cao bằng nút ở cỡ chữ nhỏ, vừa, lớn: ' + ten, !le.length, [...new Set(le)].slice(0, 30));
    if (ten === 'Trang chính') {
      const o = d.querySelector('[name=trichYeu]'), gian = new Function(MA_GIAN + ';return gianO')(), cao = () => { gian(o); return o.getBoundingClientRect().height; };
      d.documentElement.style.setProperty('--fs', '15px'); d.querySelector('#dlgForm').setAttribute('open', '');
      const c0 = cao(); o.value = 'Báo cáo '.repeat(80); const c1 = cao(), du = o.scrollHeight <= o.clientHeight; o.value = 'ngắn'; const c2 = cao();
      kt('Ô Trích yếu: gõ dài thì giãn đủ chữ, xóa bớt thì co về một dòng', c1 > c0 + 40 && du && c2 === c0 && c0 < 40, [c0, c1, c2, du]);
    }
    fr.remove();
  }

  // --- Cập nhật phần mềm: tự kiểm tra lúc quản trị viên đăng nhập, mở từ khay ---
  const kiem = async (role, tt) => { let gui = 0; await new Function('me', 'api', 'baoBanMoi', MA_KIEM + ';return kiemBanMoi')({ role }, async m => { if (m === 'POST') gui++; return tt; }, async () => {})(); return gui; };
  const gio = lui => { const d = new Date(Date.now() - lui * 60000 - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 19).replace('T', ' '); };
  const lanKiem = [await kiem('admin', { tuKiem: true, lucKiem: null }), await kiem('admin', { tuKiem: true, lucKiem: gio(61) }), await kiem('admin', { tuKiem: true, lucKiem: gio(30) }),
    await kiem('admin', { tuKiem: false, lucKiem: null }), await kiem('vanthu', { tuKiem: true, lucKiem: null }), await kiem('lanhdao', { tuKiem: true, lucKiem: null }), await kiem('canbo', { tuKiem: true, lucKiem: null })];
  kt('Đăng nhập: chỉ quản trị viên tự kiểm tra bản mới; vừa kiểm tra trong 1 giờ hoặc đã tắt tự kiểm tra thì thôi', bang(lanKiem, [1, 1, 0, 0, 0, 0, 0]), lanKiem);
  const moKhay = async role => { const ra = []; await new Function('location', 'history', 'VbdTheme', 'me', 'toast', 'chayMenu', '$', 'openView', 'openForm', MA_MO + ';return moTheoDiaChi')(
    { search: '?mo=capnhat', pathname: '/' }, { replaceState(){} }, { menuKhac: MENU_KHAC, duocThay: DUOC_THAY }, { role }, t => ra.push(t), async m => ra.push('mở ' + m), () => ({ open: true, click: () => ra.push('kiểm tra') }))(); return ra.join('|'); };
  const khay = []; for (const v of ['admin', 'lanhdao', 'vanthu', 'canbo']) khay.push(await moKhay(v));
  const cam = 'Chỉ quản trị viên được cập nhật phần mềm.';
  kt('Khay > Cập nhật phần mềm: quản trị viên thì mở và kiểm tra ngay, vai trò khác chỉ được báo', bang(khay, ['mở capnhat|kiểm tra', cam, cam, cam]), khay);

  // --- Biểu mẫu vào sổ ---
  let nguoi = null;
  Object.assign(window, { VbdTheme: { gianO(){} }, frm: $('#frm'), loadNames: async () => {}, loadHoSo: async () => {}, dam: s => s.replace(/\*\*/g, ''), picker: { set: v => { nguoi = v || ''; }, disable(){} }, loaiCombo: { close(){} }, iconHtml: () => '', toast: m => kq.push([false, 'openForm: ' + m]),
    syncBaoCao(){}, syncNgayXong(){}, syncMinNgayVB(){}, renderFileList(){},
    api: async (m, u) => /next/.test(u) ? { soDen: 5 } : vb(4, { nguoiXL: 'Cán Bộ A' }) });
  await openForm(4); $('#dlgForm').close(); const cu = nguoi; $('#frm').elements.nguoiXL.value = nguoi;
  await openForm(); $('#dlgForm').close();
  kt('Vào sổ văn bản mới: ô người xử lý trống, không giữ người của văn bản vừa mở trước', cu === 'Cán Bộ A' && nguoi === '', [cu, nguoi]);

  // --- Rời form đang nhập dở ---
  const F = $('#frm').elements; let hoi = 0, traLoi = false;
  window.hoiXacNhan = async () => { hoi++; return traLoi; };
  await openForm(4); await openForm(); const h0 = hoi;
  kt('Form chưa sửa gì: mở văn bản khác không hỏi', h0 === 0 && $('#dlgForm').open, h0);
  F.doKhan.value = 'Khẩn'; await openForm(4);
  kt('Form đang nhập dở: có hỏi, chọn ở lại thì giữ nguyên nội dung', hoi === 1 && $('#dlgForm').open && F.doKhan.value === 'Khẩn' && editing === null, [hoi, F.doKhan.value]);
  traLoi = true; await openForm(4);
  kt('Form đang nhập dở: đồng ý bỏ thì mở văn bản kia', hoi === 2 && editing && editing.id === 4, [hoi, editing]);
  newFiles = [{ name: 'a.pdf', size: 1 }]; traLoi = false; await openForm();
  kt('Form chỉ mới chọn thêm tệp: cũng hỏi', hoi === 3 && newFiles.length === 1, [hoi, newFiles.length]);
  newFiles = []; $('#dlgForm').close();
  // Hết phiên (401) khi đang nhập dở
  Object.assign(window, { xoaLoc(){}, showView(){}, toast(){}, fetch: async () => ({ ok: false, status: 401, json: async () => ({ error: 'hết phiên' }) }) });
  const vtTruoc = me, hetPhien = async () => { me = vtTruoc; await openForm(); F.doKhan.value = 'Khẩn'; $('#dlgKhac').showModal(); return nem(() => apiThat('GET', '/api/docs')); };
  const eh = await hetPhien();
  kt('Hết phiên khi đang nhập dở: form và nội dung vẫn còn, hộp thoại khác đóng', eh === 'hết phiên' && me === null && $('#dlgForm').open && F.doKhan.value === 'Khẩn' && !$('#dlgKhac').open, [eh, $('#dlgForm').open, $('#dlgKhac').open]);
  await nem(() => enter({ ...vtTruoc }));
  kt('Đăng nhập lại đúng tài khoản đó: nhập tiếp được', $('#dlgForm').open && F.doKhan.value === 'Khẩn');
  if ($('#dlgForm').open) $('#dlgForm').close();
  await hetPhien(); await nem(() => enter({ ...vtTruoc, username: 'nguoi_khac' }));
  kt('Đăng nhập bằng tài khoản khác: không thấy form của người trước', !$('#dlgForm').open);
  pwBatBuoc = pfBatBuoc = () => {}; $('#dlgPw').classList.add('bat-buoc'); await nem(() => enter({ ...vtTruoc }));
  kt('Hết phiên lúc đang bắt đổi mật khẩu: người đăng nhập sau không bị bắt đổi theo', !pwBatBuoc && !pfBatBuoc && !$('#dlgPw').classList.contains('bat-buoc'));
  me = vtTruoc; await openForm(); await nem(() => apiThat('GET', '/api/docs'));
  kt('Hết phiên khi form chưa nhập gì: đóng form', !$('#dlgForm').open);
  me = vtTruoc;

  // --- Ý kiến đang gõ ---
  const gui = [], moVb = id => { $('#oYk').innerHTML = '<div id="ykList"></div><textarea id="ykText"></textarea><button id="ykGui"></button><details id="lsBox"><div id="lsList"></div></details>'; ganYKien(id); };
  window.veYKien = () => {}; window.api = async (m, u, b) => { if (m === 'POST') gui.push([u, b.noiDung]); return []; };
  const goYk = v => { $('#ykText').value = v; $('#ykText').dispatchEvent(new Event('input')); };
  moVb(1); goYk('đang gõ dở'); moVb(2); const o2 = $('#ykText').value; moVb(1);
  kt('Ý kiến đang gõ: mở văn bản khác rồi quay lại vẫn còn, không lẫn sang văn bản khác', o2 === '' && $('#ykText').value === 'đang gõ dở', [o2, $('#ykText').value]);
  const vt = me; me = { ...me, username: 'nguoi_khac' }; moVb(1);
  kt('Ý kiến đang gõ: tài khoản khác không thấy', $('#ykText').value === '', $('#ykText').value);
  me = vt; moVb(1); await $('#ykGui').onclick(); moVb(1);
  kt('Ý kiến đang gõ: gửi xong thì xóa bản nháp', bang(gui, [['/api/docs/1/y-kien', 'đang gõ dở']]) && $('#ykText').value === '', [gui, $('#ykText').value]);

  // --- Thống kê ---
  const X = { trangThai: 'Đã xử lý' }, tk = tkSo([vb(1, { ...X, hanXL: '2026-05-10', ngayXong: '2026-05-10' }), vb(2, { ...X, hanXL: '2026-05-10', ngayXong: '2026-05-11' }), vb(3, { ...X, hanXL: '2026-05-10', ngayXong: '' }), vb(4, { ...X, ngayXong: '' })]);
  kt('Thống kê: đã xử lý, có hạn nhưng thiếu ngày hoàn thành thì không tính đúng hạn cũng không tính trễ', tk.xong === 4 && tk.dung === 2 && tk.tre === 1 && tk.thieuNgay === 1, tk);
  const N = [vb(1, { ngayDen: '2026-01-31' }), vb(2, { ngayDen: '2026-04-01' }), vb(3, { ngayDen: '2026-06-30' }), vb(4, { ngayDen: '2026-07-01' }), vb(5, { ngayDen: '2025-06-01', nam: 2025 })];
  const ky = (...a) => { const k = tkKy(...a); return [k.ten, N.filter(k.loc).map(r => r.id).join()]; };
  const kqKy = [ky('2026', ''), ky('2026', 't6'), ky('2026', 'q2'), ky('2026', 'n1'), ky('2026', 'n2'), ky('', ''), ky('2026', 'khoang', '2025-06-01', '2026-04-01'), ky('', 'khoang', '', '')];
  kt('Thống kê theo tháng, quý, 6 tháng, khoảng ngày: đúng văn bản, đúng tên kỳ', bang(kqKy, [['Năm 2026', '1,2,3,4'], ['Tháng 6 năm 2026', '3'], ['Quý II năm 2026', '2,3'], ['6 tháng đầu năm 2026', '1,2,3'], ['6 tháng cuối năm 2026', '4'],
    ['Tất cả các năm', '1,2,3,4,5'], ['Từ ngày 01/06/2025 đến ngày 01/04/2026', '1,2,5'], ['Tất cả các năm', '1,2,3,4,5']]), kqKy);

  // --- Lãnh đạo ---
  const vaiTruoc = me, NLD = [{ fullname: 'LĐ', username: 'ld', role: 'lanhdao' }];
  const dt = vb(1, { trinhLuc: '2026-05-01 08:00:00', ykLuc: null }), dy = { ...dt, ykLuc: '2026-05-01 09:00:00' }, cuVb = vb(2, { trinhLuc: null });
  const khoa = (role, ld, r) => { me = { ...vaiTruoc, role }; names = ld ? NLD : []; return ['trichYeu', 'nguoiXL', 'hanXL', 'yKien', 'trangThai'].filter(k => truongKhoa(r).includes(k)).join(); };
  const kqKhoa = ['vanthu', 'admin'].flatMap(v => [khoa(v, 0, null), khoa(v, 0, dt), khoa(v, 1, null), khoa(v, 1, dt), khoa(v, 1, dy), khoa(v, 1, cuVb)]).concat(khoa('canbo', 0, dy), khoa('canbo', 1, dy), khoa('lanhdao', 1, dt));
  const kVt = ['', '', 'nguoiXL,yKien,trangThai', 'nguoiXL,yKien,trangThai', 'yKien', ''];
  kt('Form: khóa đúng ô theo vai trò; không có lãnh đạo thì như cũ', bang(kqKhoa, [...kVt, ...kVt, 'nguoiXL', 'nguoiXL,hanXL,yKien', 'trichYeu']), kqKhoa);
  names = NLD; me = { ...vaiTruoc, role: 'lanhdao' }; data = [dt, dy, cuVb, { ...dt, id: 3, trangThai: 'Đã xử lý' }]; loc('#fTT', '');
  $('#fTT').innerHTML += '<option value="__choYK"></option><option value="__baoCao"></option>'; $('#fTT').value = '__choYK';
  kt('Lọc "Chờ cho ý kiến": đã trình, chưa có ý kiến, chưa xử lý xong', bang(filtered().map(r => r.id), [1]), filtered().map(r => r.id));
  names = []; kt('Không còn lãnh đạo: không văn bản nào tính là chờ ý kiến', filtered().length === 0);
  data = [vb(1, { baoCao: [{ loai: 'bcThang', han: '2026-05-01', tre: true }] }), vb(2)]; $('#fTT').value = '__baoCao';
  kt('Lọc "Cần nộp báo cáo"', bang(filtered().map(r => r.id), [1])); me = vaiTruoc;

  hoSo = [{ id: 1, so: '10/HS', tieuDe: 'A' }, { id: 2, so: '2/HS', tieuDe: 'B' }]; data = [vb(1, { hoSo: '2/hs ' }), vb(2, { hoSo: '2/HS' }), vb(3, { hoSo: '5/HS' }), vb(4)];
  const hs = gomHoSo().map(h => [h.so, h.id || 0, h.vb.length]);
  kt('Danh mục hồ sơ: đếm văn bản không phân biệt hoa thường, thêm số hồ sơ chưa có trong danh mục', bang(hs, [['2/HS', 2, 2], ['5/HS', 0, 1], ['10/HS', 1, 0]]), hs);
  // --- Nhập Excel mất mạng giữa chừng; lịch sử ---
  const dongN = [1, 2, 3, 4, 5].map(n => ({ v: { soDen: n, ngayDen: '2026-05-01', soKyHieu: 'N' + n + '/CV', coQuan: 'X' }, loi: [], kq: '' })), nut = document.createElement('button');
  const daGoi = []; const guiN = async d => { daGoi.push(d.v.soDen); if (d.v.soDen === 1) throw Object.assign(new Error('trùng số'), { status: 409 }); if (d.v.soDen === 3) throw new Error('mất mạng'); return 'xong'; };
  const lan1 = await chayNhap(dongN, nut, 'Đang nhập', guiN);
  kt('Nhập Excel mất mạng: dòng sai bị loại, dừng ở dòng mất mạng, các dòng còn lại vẫn nhập tiếp được', lan1 === 1 && bang(daGoi, [1, 2, 3]) && bang(dongN.map(d => d.loi.length ? 'loi' : d.xong ? 'xong' : 'con'), ['loi', 'xong', 'con', 'con', 'con']), [lan1, daGoi, dongN]);
  data = [vb(3, { soKyHieu: 'n3/cv' }), vb(4, { soKyHieu: 'KHÁC' })];
  doiChieu(dongN, daVaoSo);
  kt('Nhập lại sau mất mạng: dòng thật ra đã vào sổ thì không nhập lần nữa', dongN[2].xong === true && !dongN[3].xong && !dongN[4].xong, dongN);
  const dongP = [1, 2, 3].map(n => ({ v: { soDen: n }, loi: [], kq: '' })), chuaNhap = dangDo(dongP); let soGoi = 0;
  const lanP = await chayNhap(dongP, nut, 'Đang nhập', async d => { soGoi++; if (d.v.soDen > 1) throw Object.assign(new Error('hết phiên'), { status: 401 }); return 'xong'; });
  kt('Nhập Excel hết phiên đăng nhập: dừng ngay, không loại các dòng còn lại, mở lại vẫn còn bảng', lanP === 1 && soGoi === 2 && dongP.every(d => !d.loi.length) && !dongP[1].chuaRo && !chuaNhap && dangDo(dongP) && !dangDo(dongP.slice(0, 1)), [lanP, soGoi, dongP]);
  kt('Lịch sử: dấu ngoặc kép, & trong nội dung không làm ngắt dòng sai', chuLichSu('Trích yếu: "A" năm & B; Hạn xử lý: 2026-01-02') === 'Trích yếu: ' + esc('"A" năm & B') + '<br>Hạn xử lý: 02/01/2026', chuLichSu('Trích yếu: "A" năm & B; Hạn'));
  // --- Nhắc báo cáo, tệp mật ---
  kt('Ngày nhắc báo cáo: đọc, viết thành chữ', bang([tachNhac('15/3'), tachNhac('7'), tachNhac(''), chuNhac('bcThang', '25'), chuNhac('bcQuy', '15/3'), chuNhac('bc6Thang', '10/1'), chuNhac('bcNam', '15/12'), chuNhac('bcNam', '')],
    [['15', '3'], ['7', ''], ['', ''], 'ngày 25 hằng tháng', 'ngày 15 tháng 3, 6, 9, 12', 'ngày 10 tháng 1, 7', 'ngày 15 tháng 12', '']), [tachNhac('15/3'), chuNhac('bcQuy', '15/3')]);
  const cb = (t, may) => chuCanhBaoMat('Mật', ['a.pdf'], t, may), c1 = cb({ mayChu: 'co', tren: false }, 'khong'), c2 = cb({ mayChu: 'khong', tren: true }, 'co'), c3 = cb(null, null);
  kt('Cảnh báo tệp mật: nêu tệp, tình trạng Internet từng máy; không kiểm tra được thì không nói là an toàn', c1.includes('a.pdf') && /Máy chủ.*ĐANG KẾT NỐI INTERNET/.test(c1) && /Máy bạn đang dùng.*Không phát hiện/.test(c1)
    && !/Máy bạn đang dùng/.test(c2) && (c3.match(/Không xác định được/g) || []).length === 2 && [c1, c2, c3].every(c => /Bí mật nhà nước/i.test(c)), [c1, c2, c3]);
  // --- Chọn tệp đính kèm, in sổ ---
  newFiles = []; toast = m => baoTep.push(m); const baoTep = [];
  nhanTep([{ name: 'rong.pdf', size: 0 }, { name: 'co-chu.txt', size: 5 }, { name: 'x.exe', size: 5 }]);
  kt('Chọn tệp đính kèm: tệp rỗng, tệp chương trình bị bỏ qua có báo, tệp khác vẫn nhận', bang(newFiles.map(f => f.name), ['co-chu.txt']) && baoTep.length === 2 && baoTep[0].includes('rong.pdf'), [newFiles, baoTep]);
  let banIn = ''; inHtml = (t, n) => banIn = n; tenCoQuan = async () => ''; loc();
  data = [vb(900, { nam: 2025 }), vb(5)]; await inSo(); const soDk = banIn; await inSo('Sổ theo dõi', SO_TD); const soTd = banIn;
  data = [vb(4), vb(5)]; await inSo('Sổ theo dõi', SO_TD);
  kt('In sổ nhiều năm: số đến kèm năm; một năm thì chỉ ghi số', [soDk, soTd].every(s => s.includes('Từ số 900/2025 đến số 5/2026')) && soTd.includes('>900/2025</td>') && banIn.includes('Từ số 4 đến số 5 ·') && banIn.includes('>4</td>'),
    [soDk, soTd, banIn].map(s => (s.match(/Từ số[^·]*/) || [''])[0]));
  // --- Ô mật khẩu, số điện thoại liên hệ ---
  const oNhap = kieu => Object.assign(document.createElement('input'), { type: kieu }).matches(O_TIP);
  kt('Rê chuột vào ô mật khẩu không hiện mật khẩu', !oNhap('password') && oNhap('text'), O_TIP);
  const goiSo = v => (LIEN_HE('dienThoai', v).match(/tel:([^"]*)/) || [])[1];
  const soDt = ['024.3826.0000 - 0912.345.678', '0912 345 678/0987 654 321', '+84 912 345 678', '024-3826-0000'].map(goiSo);
  kt('Liên hệ: ô có hai số điện thoại thì gọi số đầu', bang(soDt, ['02438260000', '0912345678', '+84912345678', '02438260000']), soDt);
  // --- Rời trang khi đang nhập Excel ---
  const roiTrang = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
  const roi = [];
  await chayNhap([vb(1)], document.createElement('button'), 'Đang nhập', async () => { roi.push(await ROI_FORM(), roiTrang()); return 'xong'; });
  roi.push(await ROI_FORM(), roiTrang());
  await chayNhap([vb(1)], document.createElement('button'), 'Đang nhập', async () => { throw new Error('mất mạng'); });
  roi.push(await ROI_FORM(), roiTrang());
  kt('Đang nhập Excel: không cho rời trang, đóng cửa sổ thì hỏi; nhập xong hoặc mất mạng thì rời được', bang(roi, [false, true, true, false, true, false]), roi);
  const formLucNhap = [];
  await chayNhap([vb(1)], document.createElement('button'), 'Đang nhập', async () => { $('#dlgForm').show(); frmGoc = chupForm(); newFiles = []; formLucNhap.push(await hoiBoForm(), $('#dlgForm').open); return 'xong'; });
  kt('Đang nhập Excel: vẫn mở, đóng được biểu mẫu văn bản', bang(formLucNhap, [true, false]), formLucNhap);
  let xongDai; const luotDai = chayNhap([vb(1)], document.createElement('button'), 'Đang nhập', () => new Promise(r => { xongDai = r; })), haiLuot = [];
  await chayNhap([vb(2)], document.createElement('button'), 'Đang tạo', async () => 'xong');
  haiLuot.push(await ROI_FORM(), roiTrang()); xongDai('xong'); await luotDai; haiLuot.push(await ROI_FORM(), roiTrang());
  kt('Hai lượt nhập Excel cùng lúc: một lượt xong thì vẫn chặn rời trang tới khi lượt kia xong', bang(haiLuot, [false, true, true, false]), haiLuot);
  // --- Giao diện mặc định vừa đổi ở khung ngoài ---
  let ngheLuu, mauApDung; const khoLuu = { vbd_theme_md: '{"s":{"pri":"cũ"},"t":"1"}' };
  new Function('window', 'localStorage', 'KEY', 'suaMacDinh', 'apply', 'sync', 'let cur; const load = () => md.s.pri;' + MA_MD)(
    { addEventListener: (_, f) => { ngheLuu = f; } }, { getItem: k => khoLuu[k] }, 'vbd_theme', false, m => { mauApDung = m; }, () => {});
  khoLuu.vbd_theme_md = '{"s":{"pri":"mới"},"t":"2"}'; ngheLuu({ key: 'vbd_theme_md', newValue: khoLuu.vbd_theme_md });
  kt('Giao diện mặc định đổi ở trang khác cùng máy: trang này dùng ngay bản mới', mauApDung === 'mới', mauApDung);
  // --- Danh mục hồ sơ ---
  document.body.insertAdjacentHTML('beforeend', '<dialog id="dlgHS"><b id="hsDem"></b><table><tbody id="hsRows"></tbody></table><div id="hsVb"></div></dialog>');
  const taoHs = new Function('$', 'esc', 'fmt', 'soChu', 'khoaTen', 'iconHtml', 'laVanThu', 'loadNames', 'render', 'toast', 'api',
    'let data = [], hoSo = [], hsXem = "hs-a", inTu; const inMucLuc = h => { inTu = h.vb.length; };' + MA_HS + ';return { reload, soDong: () => document.querySelectorAll("#hsVb tbody tr").length, soIn: () => { $("#hsMucLuc").click(); return inTu; } }');
  let so2 = 'HS-A';
  const bangHs = taoHs($, esc, fmt, soChu, khoaTen, () => '', () => true, async () => {}, () => {}, () => {}, async () => [vb(1, { hoSo: 'HS-A' }), vb(2, { hoSo: so2 })]);
  $('#dlgHS').showModal(); await bangHs.reload();
  const hsTruoc = [bangHs.soDong(), bangHs.soDong() && bangHs.soIn()]; so2 = 'HS-B'; await bangHs.reload(); $('#dlgHS').close();
  const hsSau = [bangHs.soDong(), bangHs.soDong() && bangHs.soIn()];
  kt('Danh mục hồ sơ đang mở: đổi hồ sơ của văn bản thì danh sách và bản in mục lục đổi theo', bang([hsTruoc, hsSau], [[2, 2], [1, 1]]), [hsTruoc, hsSau]);
  // --- Hướng dẫn sử dụng theo vai trò ---
  const chuHd = vai => { const d = new DOMParser().parseFromString(HD, 'text/html'); locVai(d, vai); d.querySelectorAll('[hidden]').forEach(e => e.remove()); return d.body.textContent.replace(/\s+/g, ' '); };
  for (const vai of ['admin', 'lanhdao', 'vanthu', 'canbo']) {
    const chu = chuHd(vai), muc = MENU_KHAC.filter(m => m[0] !== '#' && m[0] !== 'huongdan');
    const thieu = muc.filter(m => DUOC_THAY(m, vai) && !chu.includes(m[1])).map(m => m[1]), thua = muc.filter(m => !DUOC_THAY(m, vai) && chu.includes(m[1])).map(m => m[1]);
    const ccThieu = CONG_CU.filter(m => m[0] !== '#' && !chu.includes(m[1])).map(m => m[1]); kt('Hướng dẫn sử dụng (' + vai + '): nhắc đủ Công cụ hỗ trợ', !ccThieu.length, ccThieu);
    kt('Hướng dẫn sử dụng (' + vai + '): nhắc đủ mục menu Khác của vai trò này, không nhắc mục không được dùng', MENU_KHAC.some(m => m[0] === 'huongdan') && !thieu.length && !thua.length, { thieu, thua });
  }
  const vaiLa = [...new DOMParser().parseFromString(HD, 'text/html').querySelectorAll('[data-vai]')].flatMap(e => e.dataset.vai.split(' ')).filter(v => !['admin', 'lanhdao', 'vanthu', 'canbo'].includes(v));
  kt('Hướng dẫn sử dụng: chỉ dùng tên vai trò có thật; chưa đăng nhập thì chỉ còn phần đăng nhập', !vaiLa.length && /Đăng nhập/.test(chuHd('')) && !/Quản lý tài khoản|Danh mục hồ sơ/.test(chuHd('')), vaiLa);
}
chay().catch(e => kq.push([false, 'LỖI CHẠY: ' + e.stack])).then(() => { const p = document.createElement('pre'); p.id = 'kq'; p.textContent = JSON.stringify(kq); document.body.append(p); });
`;
const trang = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<input id="q"><select id="fYear"></select><select id="fLoai"></select><select id="fTT"><option value=""></option></select><datalist id="dsCoQuan"></datalist>
<select id="fKhan"><option value=""></option><option>Thường</option><option>Khẩn</option><option>Thượng khẩn</option><option>Hỏa tốc</option></select>
<div id="oYk"></div><input id="fFrom"><input id="fTo"><input type="checkbox" id="fMine"><input type="date" id="oNgay">
<form id="frm">${(html.match(/<select name="(?:hinhThuc|doMat|doKhan|trangThai)">.*?<\/select>/g) || []).join('')}<input type="hidden" name="nguoiXL"></form><dialog id="dlgForm"><button id="frmSave"></button><b id="frmTitle"></b><b id="frmNhap"></b><b id="frmNote"></b><b id="matNote"></b></dialog><datalist id="dsHoSo"></datalist><dialog id="dlgKhac"></dialog><dialog id="dlgPw"></dialog><table id="docTable"><thead></thead></table>
<script>const HD = ${chuoiJs(hdNoiDung)}, MENU_KHAC = ${menuKhac}, CONG_CU = ${congCu}, DUOC_THAY = ${duocThay};
${hdLoc}
const ROI_FORM = new Function('cuaSoCon', ${chuoiJs(maRoiForm)} + ';return roiForm')(() => window);
const O_TIP = ${chuoiJs(oTip)}, LIEN_HE = new Function('esc', ${chuoiJs(maLienHe)} + ';return value')(s => s);
const MA_MD = ${chuoiJs(maMacDinh)}, MA_LUU = ${chuoiJs(maLuu)}, MA_LOAI = ${chuoiJs(lay('loaiCombo'))}, MA_HS = ${chuoiJs(['reload', 'gomHoSo', 'veHoSo'].map(lay).join('\n'))},
  TRANG_O = ${chuoiJs(trangO)}, MA_GIAN = ${chuoiJs(maGian)}, MA_KIEM = ${chuoiJs(lay('kiemBanMoi'))}, MA_MO = ${chuoiJs(lay('moTheoDiaChi'))};${thu.replace('async function chay(){', () => [...new Set(HAM)].map(lay).join('\n') + '\n' + ma.match(/^window\.addEventListener\('beforeunload'.*$/m)[0] + '\nasync function chay(){')}</script></body></html>`;

const tam = fs.mkdtempSync(path.join(os.tmpdir(), 'vbd-giao-dien-')), tep = path.join(tam, 'thu.html');
let loi = 0;
try {
  fs.writeFileSync(tep, trang);
  const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].map(p => path.join(p || '', 'Microsoft/Edge/Application/msedge.exe')).find(p => fs.existsSync(p));
  if (!edge) throw new Error('Không tìm thấy Microsoft Edge');
  const r = spawnSync(edge, ['--headless=new', '--disable-gpu', '--no-first-run', '--enable-logging=stderr', '--user-data-dir=' + path.join(tam, 'ho-so'), '--virtual-time-budget=8000', '--dump-dom', 'file:///' + tep.replace(/\\/g, '/')],
    { encoding: 'utf8', timeout: 60000, maxBuffer: 1 << 28 });
  const m = (r.stdout || '').match(/<pre id="kq">([\s\S]*?)<\/pre>/);
  if (!m) throw new Error('Trang thử không chạy được (lỗi cú pháp hoặc thiếu hàm):\n' + (r.stderr || '').split('\n').filter(l => /CONSOLE/.test(l)).join('\n'));
  const kq = JSON.parse(m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, '\u00a0').replace(/&amp;/g, '&'));
  // Danh sách tệp cấm ở giao diện phải giống máy chủ
  const duoi = (nguon, mau) => (fs.readFileSync(path.join(__dirname, '..', '..', nguon), 'utf8').match(mau) || ['', ''])[1].match(/[a-z0-9]+/g).sort().join(' ');
  const dGd = duoi('www/index.html', /DUOI_CAM = \/\\\.\(([^)]*)\)/), dMc = duoi('src/Server.cs', /DUOI_CAM = \{([^}]*)\}/);
  kq.push([dGd === dMc && dGd.includes('exe'), 'Danh sách tệp cấm ở giao diện giống máy chủ' + (dGd === dMc ? '' : ' -> ' + dGd + ' | ' + dMc)]);
  for (const [dung, ten] of kq) { console.log((dung ? '  ĐẠT  ' : '  SAI  ') + ten.slice(0, 400)); if (!dung) loi++; }
  console.log(loi ? `\nCÓ ${loi} MỤC SAI` : `\nTẤT CẢ ĐẠT (${kq.length} mục)`);
} catch (e) { console.log('  SAI  ' + e.message); loi = 1; }
finally { try { fs.rmSync(tam, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {} }
process.exit(loi ? 1 : 0);
