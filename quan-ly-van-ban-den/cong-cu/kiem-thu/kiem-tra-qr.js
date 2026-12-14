// Kiểm tra bộ tạo mã QR / VietQR (www/assets/qr.js). Chạy: node cong-cu/kiem-thu/kiem-tra-qr.js
// Đối chiếu với các bộ số chuẩn đã công bố (Reed-Solomon, mã định dạng, mã phiên bản, CRC) và đọc ngược
// toàn bộ ma trận để chắc dữ liệu đặt đúng chỗ, đúng thứ tự.
const path = require('path');
require(path.join(__dirname, '..', '..', 'www', 'assets', 'qr.js'));
const { rsChia, rsDu, crc16 } = globalThis._qrNoiBo;
let loi = 0;
const kt = (ten, dung) => { console.log((dung ? '  ĐẠT  ' : '  SAI  ') + ten); if (!dung) loi++; };
const bang = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 1. CRC-16/CCITT-FALSE: giá trị kiểm tra chuẩn của "123456789" là 29B1
kt('CRC16 "123456789" = 29B1', crc16('123456789') === '29B1');

// 2. Reed-Solomon: ví dụ "HELLO WORLD" mức 1-M (bảng mã sửa lỗi trong tài liệu hướng dẫn chuẩn QR)
kt('Reed-Solomon HELLO WORLD 1-M', bang(rsDu([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], rsChia(10)),
  [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]));

// 3. Đọc ngược ma trận: mã định dạng, mã phiên bản, dữ liệu
const DINH_DANG_M = ['101010000010010', '101000100100101', '101111001111100', '101101101001011',
  '100010111111001', '100000011001110', '100111110010111', '100101010100000'];
const MN = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, x => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => x * y % 2 + x * y % 3 === 0,
  (x, y) => (x * y % 2 + x * y % 3) % 2 === 0, (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0];

function docNguoc(q) {
  const n = q.size, o = q.o;
  // Mã định dạng bản 1 (quanh ô định vị trên trái), bit 14 -> 0
  const vi = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];   // [x, y] của bit 0..14
  const dd = vi.map(([x, y]) => o[y][x] ? 1 : 0).reverse().join('');   // vi[i] là bit i -> đảo để in bit 14 trước
  // Bản 2 (dưới trái + trên phải)
  const vi2 = []; for (let i = 0; i < 8; i++) vi2.push([n - 1 - i, 8]); for (let i = 8; i < 15; i++) vi2.push([8, n - 15 + i]);
  const dd2 = vi2.map(([x, y]) => o[y][x] ? 1 : 0).reverse().join('');
  // Dữ liệu: bỏ mặt nạ, đọc zigzag, tách xen kẽ, lấy phần dữ liệu
  const bit = [];
  for (let phai = n - 1; phai >= 1; phai -= 2) {
    if (phai === 6) phai = 5;
    for (let v = 0; v < n; v++) for (let j = 0; j < 2; j++) {
      const x = phai - j, y = ((phai + 1) & 2) === 0 ? n - 1 - v : v;
      if (!q.cn[y][x]) bit.push((o[y][x] !== MN[q.mask](x, y)) ? 1 : 0);
    }
  }
  const ma = []; for (let i = 0; i + 8 <= bit.length; i += 8) ma.push(parseInt(bit.slice(i, i + 8).join(''), 2));
  const [ec, ...nhom] = q.khoi, dai = []; nhom.forEach(([c, d]) => { for (let i = 0; i < c; i++) dai.push(d); });
  const khoi = dai.map(() => []); let k = 0;
  for (let i = 0; i < Math.max(...dai); i++) dai.forEach((d, b) => { if (i < d) khoi[b].push(ma[k++]); });
  const ecKhoi = dai.map(() => []); for (let i = 0; i < ec; i++) dai.forEach((d, b) => ecKhoi[b].push(ma[k++]));
  const ecDung = khoi.every((d, b) => bang(rsDu(d, rsChia(ec)), ecKhoi[b]));
  const dl = [].concat(...khoi), bs = dl.map(b => b.toString(2).padStart(8, '0')).join('');
  const len = parseInt(bs.slice(4, 4 + (q.ver < 10 ? 8 : 16)), 2), bd = 4 + (q.ver < 10 ? 8 : 16);
  const bytes = []; for (let i = 0; i < len; i++) bytes.push(parseInt(bs.slice(bd + i * 8, bd + i * 8 + 8), 2));
  return { dd, dd2, che: bs.slice(0, 4), chu: Buffer.from(bytes).toString('utf8'), ecDung };
}

const MAU = [
  'HELLO WORLD',
  'Văn bản đến số 123/QĐ-MNT',
  vietQR({ bin: '970422', stk: '0973032890', tien: 25000, noiDung: 'CAFE AN DANH 25K' }),
  vietQR({ bin: '970422', stk: '0973032890', tien: 2500000, noiDung: 'CAFE NGUYEN VAN AN 2500K' }),
  'x'.repeat(200),   // phiên bản 10 (độ dài 16 bit)
];
for (const s of MAU) {
  const q = taoQR(s), r = docNguoc(q);
  const ten = `"${s.length > 30 ? s.slice(0, 30) + '…' : s}" (v${q.ver}, mặt nạ ${q.mask})`;
  kt('mã định dạng (2 bản) ' + ten, r.dd === DINH_DANG_M[q.mask] && r.dd2 === DINH_DANG_M[q.mask]);
  kt('đọc ngược ra đúng nội dung + mã sửa lỗi ' + ten, r.che === '0100' && r.chu === s && r.ecDung);
  if (q.ver >= 7) {   // mã phiên bản: 6 hàng x 3 cột phía trên ô định vị dưới trái
    let b = ''; for (let i = 17; i >= 0; i--) b += q.o[q.size - 11 + i % 3][Math.floor(i / 3)] ? 1 : 0;
    const CHUAN = { 7: '000111110010010100', 8: '001000010110111100', 9: '001001101010011001', 10: '001010010011010011' };
    kt(`mã phiên bản v${q.ver}`, b === CHUAN[q.ver]);
  }
}

// 4. Chuỗi VietQR: cấu trúc trường và CRC
const v = vietQR({ bin: '970422', stk: '0973032890', tien: 25000, noiDung: 'CAFE AN DANH 25K' });
kt('VietQR MB Bank 0973032890, 25.000đ', v.startsWith('000201010212') && v.includes('0010A000000727') && v.includes('0006970422011009730328900208QRIBFTTA')
  && v.includes('5303704') && v.includes('540525000') && v.includes('5802VN') && v.includes('62200816CAFE AN DANH 25K') && v.slice(-8, -4) === '6304'
  && crc16(v.slice(0, -4)) === v.slice(-4));
console.log('Chuỗi mẫu:', v);

console.log(loi ? `\nCÓ ${loi} MỤC SAI` : '\nTẤT CẢ ĐẠT');
process.exit(loi ? 1 : 0);
