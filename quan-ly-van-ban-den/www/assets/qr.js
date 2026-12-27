/* Tạo mã QR (ISO/IEC 18004) ngay trong trình duyệt, không cần Internet / thư viện ngoài.
   Chỉ hỗ trợ đúng việc phần mềm cần: chế độ byte (UTF-8), mức sửa lỗi M, phiên bản 1–10 (tối đa 213 byte).
   Dùng: const q = taoQR('chuỗi'); q.size (số ô mỗi cạnh), q.o[y][x] = true là ô đen.
   Kiểm tra: node cong-cu/kiem-thu/kiem-tra-qr.js

   Phần tạo mã QR viết lại, rút gọn từ QR Code generator library của Project Nayuki. Giữ nguyên thông báo dưới đây (điều kiện của giấy phép MIT):

   Copyright (c) Project Nayuki. (MIT License)
   https://www.nayuki.io/page/qr-code-generator-library

   Permission is hereby granted, free of charge, to any person obtaining a copy of
   this software and associated documentation files (the "Software"), to deal in
   the Software without restriction, including without limitation the rights to
   use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
   the Software, and to permit persons to whom the Software is furnished to do so,
   subject to the following conditions:
   - The above copyright notice and this permission notice shall be included in
     all copies or substantial portions of the Software.
   - The Software is provided "as is", without warranty of any kind, express or
     implied, including but not limited to the warranties of merchantability,
     fitness for a particular purpose and noninfringement. In no event shall the
     authors or copyright holders be liable for any claim, damages or other
     liability, whether in an action of contract, tort or otherwise, arising from,
     out of or in connection with the Software or the use or other dealings in the
     Software. */
(function (goc) {
  // Mức M, theo phiên bản: [số mã sửa lỗi mỗi khối, [số khối, số mã dữ liệu mỗi khối], ...]
  const KHOI_M = [null, [10, [1, 16]], [16, [1, 28]], [26, [1, 44]], [18, [2, 32]], [24, [2, 43]],
    [16, [4, 27]], [18, [4, 31]], [22, [2, 38], [2, 39]], [22, [3, 36], [2, 37]], [26, [4, 43], [1, 44]]];
  const CAN_CHINH = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

  // Số học GF(256), đa thức 0x11D
  const nhan = (a, b) => { let r = 0; for (let i = 7; i >= 0; i--) { r = (r << 1) ^ ((r >>> 7) * 0x11D); r ^= ((b >>> i) & 1) * a; } return r & 0xFF; };
  function rsChia(bac) {
    const r = new Array(bac).fill(0); r[bac - 1] = 1; let goc = 1;
    for (let i = 0; i < bac; i++) {
      for (let j = 0; j < bac; j++) { r[j] = nhan(r[j], goc); if (j + 1 < bac) r[j] ^= r[j + 1]; }
      goc = nhan(goc, 2);
    }
    return r;
  }
  function rsDu(du_lieu, uoc) {
    const r = new Array(uoc.length).fill(0);
    for (const b of du_lieu) { const k = b ^ r.shift(); r.push(0); uoc.forEach((c, i) => { r[i] ^= nhan(c, k); }); }
    return r;
  }

  function taoQR(chu) {
    const bytes = Array.from(new TextEncoder().encode(chu));
    let ver = 1;
    const soMaDL = v => KHOI_M[v].slice(1).reduce((s, [n, d]) => s + n * d, 0);
    while (ver <= 10 && 4 + (ver < 10 ? 8 : 16) + bytes.length * 8 > soMaDL(ver) * 8) ver++;
    if (ver > 10) throw new Error('Nội dung quá dài để tạo mã QR');
    // Dòng bit: chế độ byte 0100, độ dài, dữ liệu, kết thúc, bù tới đủ byte, byte đệm EC 11
    const bit = [], ghi = (v, n) => { for (let i = n - 1; i >= 0; i--) bit.push((v >>> i) & 1); };
    ghi(4, 4); ghi(bytes.length, ver < 10 ? 8 : 16); bytes.forEach(b => ghi(b, 8));
    const tong = soMaDL(ver) * 8;
    ghi(0, Math.min(4, tong - bit.length)); ghi(0, (8 - bit.length % 8) % 8);
    for (let p = 0xEC; bit.length < tong; p ^= 0xEC ^ 0x11) ghi(p, 8);
    const dl = []; for (let i = 0; i < bit.length; i += 8) dl.push(parseInt(bit.slice(i, i + 8).join(''), 2));
    // Chia khối, tính mã sửa lỗi, xen kẽ các khối
    const [ec, ...nhom] = KHOI_M[ver], uoc = rsChia(ec), khoi = [];
    let vt = 0; nhom.forEach(([n, d]) => { for (let i = 0; i < n; i++) { const k = dl.slice(vt, vt += d); khoi.push([k, rsDu(k, uoc)]); } });
    const ma = [], dMax = Math.max(...khoi.map(k => k[0].length));
    for (let i = 0; i < dMax; i++) khoi.forEach(([k]) => { if (i < k.length) ma.push(k[i]); });
    for (let i = 0; i < ec; i++) khoi.forEach(([, e]) => ma.push(e[i]));

    const n = ver * 4 + 17, o = [...Array(n)].map(() => Array(n).fill(false)), cn = [...Array(n)].map(() => Array(n).fill(false));
    const dat = (x, y, den) => { o[y][x] = den; cn[y][x] = true; };   // ô chức năng (không đặt dữ liệu)
    for (let i = 0; i < n; i++) { dat(6, i, i % 2 === 0); dat(i, 6, i % 2 === 0); }
    for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]])   // ô định vị + viền trắng
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < n && y >= 0 && y < n) dat(x, y, d !== 2 && d !== 4);
      }
    const cc = CAN_CHINH[ver], m = cc.length;
    for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === m - 1) || (i === m - 1 && j === 0)) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) dat(cc[i] + dx, cc[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
    const veDinhDang = mask => {
      const d = mask;   // mức M = 00
      let r = d; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      const b = ((d << 10) | r) ^ 0x5412, bi = i => ((b >>> i) & 1) === 1;
      for (let i = 0; i <= 5; i++) dat(8, i, bi(i));
      dat(8, 7, bi(6)); dat(8, 8, bi(7)); dat(7, 8, bi(8));
      for (let i = 9; i < 15; i++) dat(14 - i, 8, bi(i));
      for (let i = 0; i < 8; i++) dat(n - 1 - i, 8, bi(i));
      for (let i = 8; i < 15; i++) dat(8, n - 15 + i, bi(i));
      dat(8, n - 8, true);
    };
    veDinhDang(0);
    if (ver >= 7) {
      let r = ver; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1F25);
      const b = (ver << 12) | r;
      for (let i = 0; i < 18; i++) { const den = ((b >>> i) & 1) === 1, a = n - 11 + i % 3, c = Math.floor(i / 3); dat(a, c, den); dat(c, a, den); }
    }
    // Đặt dữ liệu theo đường zigzag hai cột từ góc dưới phải
    let k = 0;
    for (let phai = n - 1; phai >= 1; phai -= 2) {
      if (phai === 6) phai = 5;
      for (let v = 0; v < n; v++) for (let j = 0; j < 2; j++) {
        const x = phai - j, y = ((phai + 1) & 2) === 0 ? n - 1 - v : v;
        if (!cn[y][x] && k < ma.length * 8) { o[y][x] = ((ma[k >>> 3] >>> (7 - (k & 7))) & 1) === 1; k++; }
      }
    }
    // Thử 8 mặt nạ, chọn mặt nạ có điểm phạt thấp nhất
    const MN = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, x => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
      (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => x * y % 2 + x * y % 3 === 0,
      (x, y) => (x * y % 2 + x * y % 3) % 2 === 0, (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0];
    const apMask = f => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!cn[y][x] && f(x, y)) o[y][x] = !o[y][x]; };
    let tot = 0, diemTot = Infinity;
    for (let i = 0; i < 8; i++) {
      apMask(MN[i]); veDinhDang(i);
      const d = diemPhat(o, n); if (d < diemTot) { diemTot = d; tot = i; }
      apMask(MN[i]);
    }
    apMask(MN[tot]); veDinhDang(tot);
    return { size: n, o, ver, mask: tot, cn, khoi: KHOI_M[ver] };   // cn, khoi: cho tệp kiểm tra đọc ngược
  }

  function diemPhat(o, n) {
    let d = 0, den = 0;
    const MAU = ['10111010000', '00001011101'];
    for (let truc = 0; truc < 2; truc++) for (let a = 0; a < n; a++) {
      let chuoi = '', run = 1;
      for (let b = 0; b < n; b++) {
        const v = truc ? o[b][a] : o[a][b]; chuoi += v ? '1' : '0';
        if (!truc && v) den++;
        if (b > 0) { const t = truc ? o[b - 1][a] : o[a][b - 1]; if (t === v) { run++; if (run === 5) d += 3; else if (run > 5) d++; } else run = 1; }
      }
      for (const m of MAU) for (let i = chuoi.indexOf(m); i >= 0; i = chuoi.indexOf(m, i + 1)) d += 40;
    }
    for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) { const c = o[y][x]; if (c === o[y][x + 1] && c === o[y + 1][x] && c === o[y + 1][x + 1]) d += 3; }
    return d + Math.floor(Math.abs(den * 20 - n * n * 10) / (n * n)) * 10;
  }

  // Vẽ mã QR lên <canvas>: le = số ô trắng viền quanh (chuẩn: 4), o = số điểm ảnh mỗi ô
  function veQR(canvas, q, o = 8, le = 4) {
    const c = canvas.getContext('2d'), s = (q.size + le * 2) * o;
    canvas.width = canvas.height = s;
    c.fillStyle = '#fff'; c.fillRect(0, 0, s, s); c.fillStyle = '#000';
    for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.o[y][x]) c.fillRect((x + le) * o, (y + le) * o, o, o);
  }

  // CRC-16/CCITT-FALSE (đa thức 0x1021, khởi tạo 0xFFFF) – trường 63 của chuẩn EMVCo
  function crc16(s) {
    let c = 0xFFFF;
    for (const b of new TextEncoder().encode(s)) { c ^= b << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xFFFF; }
    return c.toString(16).toUpperCase().padStart(4, '0');
  }
  // Chuỗi VietQR (chuẩn NAPAS 247, EMVCo) chuyển khoản vào tài khoản: bin = mã ngân hàng (MB Bank 970422),
  // stk = số tài khoản, tien = số tiền VNĐ (0: người chuyển tự nhập), noiDung = nội dung chuyển khoản (chữ không dấu, tối đa 25 ký tự)
  function vietQR({ bin, stk, tien, noiDung }) {
    const t = (id, v) => id + String(v.length).padStart(2, '0') + v;
    const s = t('00', '01') + t('01', tien ? '12' : '11')
      + t('38', t('00', 'A000000727') + t('01', t('00', bin) + t('01', stk)) + t('02', 'QRIBFTTA'))
      + t('53', '704') + (tien ? t('54', String(tien)) : '') + t('58', 'VN')
      + (noiDung ? t('62', t('08', noiDung)) : '') + '6304';
    return s + crc16(s);
  }

  goc.taoQR = taoQR; goc.veQR = veQR; goc.vietQR = vietQR;
  goc._qrNoiBo = { nhan, rsChia, rsDu, crc16 };   // cho tệp kiểm tra
})(typeof window !== 'undefined' ? window : globalThis);
