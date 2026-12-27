// Đọc chữ và vẽ trang PDF thành ảnh (pdf.js)
import * as pdfjs from '/cong-cu/thu-vien/pdf.min.js';
pdfjs.GlobalWorkerOptions.workerSrc = '/cong-cu/thu-vien/pdf.worker.min.js';

export async function moPdf(f) {
  try { return await pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false }).promise; }
  catch (e) { throw new Error(f.name + (e.name === 'PasswordException' ? ': tệp có mật khẩu bảo vệ' : ': tệp hỏng hoặc không phải PDF')); }
}
// Vẽ trang thứ i (từ 0) ra canvas nền trắng; tyLe(khung): số điểm ảnh cho mỗi đơn vị PDF (1/72 inch)
export async function veTrang(pdf, i, tyLe) {
  const p = await pdf.getPage(i + 1), goc = p.getViewport({ scale: 1 });
  // canvas quá 60 triệu điểm dễ hết bộ nhớ (bản vẽ khổ lớn)
  const v = p.getViewport({ scale: Math.min(tyLe(goc), Math.sqrt(60e6 / (goc.width * goc.height))) });
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(v.width)); c.height = Math.max(1, Math.round(v.height));
  // 'print': không chờ requestAnimationFrame, cửa sổ bị che vẫn chạy tiếp
  await p.render({ canvasContext: c.getContext('2d'), viewport: v, intent: 'print' }).promise;
  p.cleanup();
  return c;
}
export const thanhAnh = (c, loai = 'image/jpeg', q = .9) => new Promise((ok, hong) => c.toBlob(b => b ? ok(b) : hong(new Error('Máy không đủ bộ nhớ để tạo ảnh này')), loai, q));

// Chữ của từng trang: mỗi trang một danh sách đoạn { chu, co, giua }
export async function docChu(pdf) {
  const ra = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const p = await pdf.getPage(i), dong = thanhDong((await p.getTextContent()).items);
    ra.push(dong.length ? thanhDoan(dong, p.getViewport({ scale: 1 }).width) : []);
    p.cleanup();
  }
  return ra;
}

// Mảnh chữ của pdf.js -> dòng (cùng độ cao), trái sang phải; khoảng trống lớn giữa hai mảnh (hai cột đầu văn bản) thành dấu Tab
function thanhDong(items) {
  const nhom = [];
  for (const t of items) {
    if (!t.str || !t.str.trim()) continue;
    const cao = Math.hypot(t.transform[0], t.transform[1]) || 11, x = t.transform[4], y = t.transform[5];
    let d = nhom.find(g => Math.abs(g.y - y) <= Math.max(3, cao * .4));
    if (!d) nhom.push(d = { y, cao, m: [] });
    d.m.push({ x, den: x + (t.width || 0), chu: t.str, cao }); d.cao = Math.max(d.cao, cao);
  }
  return nhom.sort((a, b) => b.y - a.y).map(d => {
    d.m.sort((a, b) => a.x - b.x);
    let chu = '', den = null, tab = false;
    for (const m of d.m) {
      const ho = den === null ? 0 : m.x - den;
      if (ho > d.cao * 2.5) { chu += '\t'; tab = true; } else if (ho > m.cao * .18 && !/\s$/.test(chu)) chu += ' ';
      chu += m.chu; den = Math.max(den ?? 0, m.den);
    }
    return { y: d.y, co: d.cao, tu: d.m[0].x, den, tab, chu: chu.replace(/ +/g, ' ').replace(/ ?\t ?/g, '\t').trim() };
  });
}
// Dòng -> đoạn: dòng trước chạy tới gần lề phải và dòng này không thụt đầu dòng thì là cùng một đoạn
function thanhDoan(dong, rong) {
  const trai = Math.min(...dong.map(d => d.tu)), phai = Math.max(...dong.map(d => d.den)), doan = [];
  let truoc = null;
  for (const d of dong) {
    const giua = !d.tab && d.tu - trai > d.co * 1.5 && [rong / 2, (trai + phai) / 2].some(g => Math.abs((d.tu + d.den) / 2 - g) < rong * .02);
    const noi = truoc && !truoc.tab && !d.tab && !truoc.giua && !giua && truoc.den > phai - truoc.co * 4 && d.tu - trai < d.co * .8
      && truoc.y - d.y < d.co * 2.2 && Math.abs(truoc.co - d.co) < 1.5 && !/^([-–+•]|\d+[.)]|[a-zđ][.)])\s/i.test(d.chu);
    if (noi) doan[doan.length - 1].chu += ' ' + d.chu; else doan.push({ chu: d.chu, co: d.co, giua });
    truoc = { ...d, giua };
  }
  return doan;
}
