// Tạo mã QR ngay trong trình duyệt, không cần thư viện ngoài.
// Chế độ byte, mức sửa lỗi M; làm theo thuật toán của Project Nayuki (MIT).
// shortcut: chỉ phiên bản 1–10 (tối đa 213 byte) và bỏ luật phạt thứ 3 khi chọn mặt nạ; đủ cho địa chỉ web, cần dài hơn thì thêm bảng phiên bản.
var QR_ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];   // số mã sửa lỗi mỗi khối (mức M)
var QR_BLK = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];             // số khối

function qrMul(x, y) {   // nhân trong trường GF(256)
  var z = 0;
  for (var i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; }
  return z;
}

// Mã sửa lỗi Reed–Solomon cho một khối dữ liệu
function qrEcc(data, deg) {
  var div = new Array(deg).fill(0), root = 1;
  div[deg - 1] = 1;
  for (var i = 0; i < deg; i++) {
    for (var j = 0; j < deg; j++) { div[j] = qrMul(div[j], root); if (j + 1 < deg) div[j] ^= div[j + 1]; }
    root = qrMul(root, 2);
  }
  var r = new Array(deg).fill(0);
  data.forEach(function (b) {
    var f = b ^ r.shift(); r.push(0);
    div.forEach(function (c, k) { r[k] ^= qrMul(c, f); });
  });
  return r;
}

// Trả về ma trận true/false (true = ô đen)
function makeQR(text) {
  var data = Array.from(new TextEncoder().encode(text));
  var rawModules = function (v) {
    var r = (16 * v + 128) * v + 64;
    if (v >= 2) { var n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; }
    return r;
  };
  var cap = function (v) { return Math.floor(rawModules(v) / 8) - QR_ECC[v] * QR_BLK[v]; };
  var ver = 1;
  while (4 + (ver < 10 ? 8 : 16) + data.length * 8 > cap(ver) * 8) if (++ver > 10) throw new Error('QR: nội dung quá dài');

  // Chuỗi bit: kiểu byte, độ dài, dữ liệu, kết thúc, đệm
  var bits = [], capBits = cap(ver) * 8;
  var put = function (val, len) { for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4); put(data.length, ver < 10 ? 8 : 16);
  data.forEach(function (b) { put(b, 8); });
  put(0, Math.min(4, capBits - bits.length));
  put(0, (8 - bits.length % 8) % 8);
  for (var pad = 0xEC; bits.length < capBits; pad ^= 0xEC ^ 0x11) put(pad, 8);
  var words = [];
  for (var i = 0; i < bits.length; i += 8) words.push(parseInt(bits.slice(i, i + 8).join(''), 2));

  // Chia khối, thêm mã sửa lỗi, đan xen
  var deg = QR_ECC[ver], nb = QR_BLK[ver], raw = Math.floor(rawModules(ver) / 8);
  var nShort = nb - raw % nb, shortLen = Math.floor(raw / nb), blocks = [];
  for (var b = 0, k = 0; b < nb; b++) {
    var dat = words.slice(k, k + shortLen - deg + (b < nShort ? 0 : 1)); k += dat.length;
    var ecc = qrEcc(dat, deg);
    if (b < nShort) dat.push(0);
    blocks.push(dat.concat(ecc));
  }
  var all = [];
  for (i = 0; i < blocks[0].length; i++) blocks.forEach(function (bl, j) { if (i !== shortLen - deg || j >= nShort) all.push(bl[i]); });

  // Ma trận và các mẫu cố định
  var size = ver * 4 + 17, m = [], fn = [];
  for (i = 0; i < size; i++) { m.push(new Array(size).fill(false)); fn.push(new Array(size).fill(false)); }
  var set = function (x, y, dark) { m[y][x] = dark; fn[y][x] = true; };
  for (i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  [[3, 3], [size - 4, 3], [3, size - 4]].forEach(function (c) {
    for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
      var d = Math.max(Math.abs(dx), Math.abs(dy)), xx = c[0] + dx, yy = c[1] + dy;
      if (xx >= 0 && xx < size && yy >= 0 && yy < size) set(xx, yy, d !== 2 && d !== 4);
    }
  });
  if (ver > 1) {
    var n = Math.floor(ver / 7) + 2, step = Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2, pos = [6];
    for (var p = size - 7; pos.length < n; p -= step) pos.splice(1, 0, p);
    pos.forEach(function (x, a) {
      pos.forEach(function (y, c) {
        if ((a === 0 && c === 0) || (a === 0 && c === n - 1) || (a === n - 1 && c === 0)) return;
        for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      });
    });
  }
  var drawFormat = function (mask) {   // mức M có mã 0 nên dữ liệu định dạng = mask
    var r = mask;
    for (var t = 0; t < 10; t++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    var f = ((mask << 10) | r) ^ 0x5412, bit = function (t) { return ((f >>> t) & 1) === 1; };
    for (t = 0; t <= 5; t++) set(8, t, bit(t));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (t = 9; t < 15; t++) set(14 - t, 8, bit(t));
    for (t = 0; t < 8; t++) set(size - 1 - t, 8, bit(t));
    for (t = 8; t < 15; t++) set(8, size - 15 + t, bit(t));
    set(8, size - 8, true);
  };
  drawFormat(0);
  if (ver >= 7) {
    var r = ver;
    for (i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1F25);
    var vb = (ver << 12) | r;
    for (i = 0; i < 18; i++) {
      var dark = ((vb >>> i) & 1) === 1, a = size - 11 + i % 3, c = Math.floor(i / 3);
      set(a, c, dark); set(c, a, dark);
    }
  }

  // Đặt dữ liệu theo đường zic-zac
  for (var right = size - 1, bi = 0; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (var v = 0; v < size; v++) for (var j = 0; j < 2; j++) {
      var x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
      if (!fn[y][x] && bi < all.length * 8) { m[y][x] = ((all[bi >>> 3] >>> (7 - (bi & 7))) & 1) === 1; bi++; }
    }
  }

  // Thử 8 mặt nạ, chọn cái có điểm phạt thấp nhất
  var MASKS = [
    function (x, y) { return (x + y) % 2; }, function (x, y) { return y % 2; },
    function (x) { return x % 3; }, function (x, y) { return (x + y) % 3; },
    function (x, y) { return (Math.floor(x / 3) + Math.floor(y / 2)) % 2; }, function (x, y) { return x * y % 2 + x * y % 3; },
    function (x, y) { return (x * y % 2 + x * y % 3) % 2; }, function (x, y) { return ((x + y) % 2 + x * y % 3) % 2; }
  ];
  var applyMask = function (k) {
    for (var y = 0; y < size; y++) for (var x = 0; x < size; x++) if (!fn[y][x] && MASKS[k](x, y) === 0) m[y][x] = !m[y][x];
  };
  var penalty = function () {
    var pts = 0, darkCount = 0;
    for (var a = 0; a < size; a++) {
      [m[a], m.map(function (row) { return row[a]; })].forEach(function (line) {
        for (var run = 1, q = 1; q <= size; q++) {
          if (q < size && line[q] === line[q - 1]) run++;
          else { if (run >= 5) pts += run - 2; run = 1; }
        }
      });
    }
    for (var y = 0; y < size - 1; y++) for (var x = 0; x < size - 1; x++) {
      var cc = m[y][x];
      if (cc === m[y][x + 1] && cc === m[y + 1][x] && cc === m[y + 1][x + 1]) pts += 3;
    }
    m.forEach(function (row) { row.forEach(function (cell) { darkCount += cell; }); });
    return pts + Math.floor(Math.abs(darkCount * 20 - size * size * 10) / (size * size)) * 10;
  };
  var best = 0, bestScore = Infinity;
  for (var mk = 0; mk < 8; mk++) {
    applyMask(mk); drawFormat(mk);
    var s = penalty();
    if (s < bestScore) { bestScore = s; best = mk; }
    applyMask(mk);   // bỏ mặt nạ (đảo lần nữa)
  }
  applyMask(best); drawFormat(best);
  return m;
}

// Vẽ mã QR thành SVG, có viền trắng 4 ô
function qrSvg(text) {
  var m = makeQR(text), n = m.length + 8, d = '';
  m.forEach(function (row, y) { row.forEach(function (cell, x) { if (cell) d += 'M' + (x + 4) + ' ' + (y + 4) + 'h1v1h-1z'; }); });
  return '<svg viewBox="0 0 ' + n + ' ' + n + '" shape-rendering="crispEdges" aria-hidden="true">' +
    '<rect width="' + n + '" height="' + n + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
}

