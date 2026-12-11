// Tạo bảng Excel các ví dụ (VD:) để người dùng sửa. Chạy: node tao_bang.js <thư mục dự án> <tệp .xlsx ra>
const fs = require('fs'), path = require('path');
const { xlsxWrite } = require('./xlsx_mini');
const DS = require('./vd_list.json').map(r => [r.ma, r.nhom, r.manHinh, r.o, r.tep, r.dong, r.cu, r.ghiChu]);
const [goc, ra] = process.argv.slice(2);

// Kiểm tra: mỗi ví dụ nằm đúng 1 lần trên dòng đã ghi
const loi = [];
for (const [ma, , , , tep, dong, cu] of DS) {
  const l = fs.readFileSync(path.join(goc, tep), 'utf8').split(/\r?\n/)[dong - 1] || '';
  const n = l.split(cu).length - 1;
  if (n !== 1) loi.push(`${ma}: "${cu}" xuất hiện ${n} lần ở ${tep}:${dong}`);
}
if (loi.length) { console.error(loi.join('\n')); process.exit(1); }

// Kiểu ô: 1 tiêu đề, 2 thường, 3 ô KHÔNG sửa (xám), 4 ô ĐIỀN (vàng), 5 tiêu đề trang hướng dẫn, 6 chữ đậm
const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="4"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="14"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font></fonts>
<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF15803D"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF2A8"/></patternFill></fill></fills>
<borders count="2"><border/><border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="7"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="49" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="49" fontId="0" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

const TIEU_DE = ['Mã', 'Nhóm', 'Màn hình / nơi hiện', 'Ô / nội dung', 'Ví dụ hiện tại', 'Ví dụ mới (điền vào đây)', 'Ghi chú', 'Tệp', 'Dòng'];
const bang = [TIEU_DE.map(v => ({ v, s: 1 }))].concat(DS.map(([ma, nhom, mh, o, tep, dong, cu, gc]) => [
  { v: ma, s: 3 }, { v: nhom, s: 2 }, { v: mh, s: 2 }, { v: o, s: 2 }, { v: cu, s: 3 }, { v: '', s: 4 }, { v: gc, s: 2 }, { v: tep, s: 3 }, { v: dong, s: 3 },
]));

const t = s => ({ v: s, s: 0 }), d = s => ({ v: s, s: 6 });
const hd = [
  [{ v: 'Bảng ví dụ (VD:) trong phần mềm Quản lý văn bản', s: 5 }],
  [t('Tạo lúc: ' + new Date().toLocaleString('vi-VN') + ' – ' + DS.length + ' ví dụ.')],
  [],
  [d('Cách sửa')],
  [t('1. Mở trang "Ví dụ", chỉ gõ vào cột F "Ví dụ mới (điền vào đây)" (ô nền vàng).')],
  [t('2. Ví dụ nào giữ nguyên thì để trống cột F.')],
  [t('3. Gõ đúng phần muốn thay cho cột E "Ví dụ hiện tại" (gồm cả chữ "VD: " nếu cột E có).')],
  [t('4. Không sửa các ô nền xám (Mã, Ví dụ hiện tại, Tệp, Dòng): phần mềm dùng chúng để tìm đúng chỗ cần thay.')],
  [t('5. Lưu tệp (giữ dạng .xlsx) rồi gửi lại để cập nhật vào phần mềm.')],
  [],
  [d('Mẫu một dòng đã điền')],
  [t('E (hiện tại):  VD: Tổ Tổng hợp        →        F (mới):  VD: Tổ Hành chính – Tổng hợp')],
  [],
  [d('Các nhóm')],
  [t('1. Gợi ý mờ trong ô nhập: chữ xám hiện trong ô, tự mất khi bắt đầu gõ.')],
  [t('2. Thông báo / hướng dẫn trên màn hình: ví dụ nằm trong câu báo lỗi hoặc câu hướng dẫn.')],
  [t('3. Máy chủ (Server.cs): thông báo do máy chủ gửi; sau khi cập nhật phải build lại VanBanDen.exe.')],
  [t('4. Chú thích code: ghi chú cho người lập trình, người dùng không thấy.')],
];

fs.writeFileSync(ra, xlsxWrite([
  { name: 'Ví dụ', rows: bang, widths: [7, 24, 28, 32, 30, 34, 36, 20, 7], freeze: 'A2' },
  { name: 'Hướng dẫn', rows: hd, widths: [110] },
], styles));
console.log('Đã tạo', ra, '–', DS.length, 'dòng');
