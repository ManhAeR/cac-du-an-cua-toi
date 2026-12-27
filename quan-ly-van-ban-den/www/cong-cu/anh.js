// Phần dùng chung của các công cụ ảnh
const DUOI_ANH = /\.(jpe?g|jfif|png|webp|gif|bmp|avif)$/i;
// Đọc ảnh, đã xoay đúng chiều chụp
async function docAnh(f) {
  try { return await createImageBitmap(f); } catch (e) { console.warn(e); throw new Error(f.name + ': không đọc được ảnh này'); }
}
// Vẽ ảnh ra canvas nền trắng, cạnh dài không quá canh điểm; xoay: 0, 90, 180, 270
function raCanvas(b, canh = 3508, xoay = 0) {
  const k = Math.min(1, canh / Math.max(b.width, b.height)), w = Math.max(1, Math.round(b.width * k)), h = Math.max(1, Math.round(b.height * k)), nam = xoay % 180 !== 0;
  const c = document.createElement('canvas'); c.width = nam ? h : w; c.height = nam ? w : h;
  const g = c.getContext('2d'); if (!g) throw new Error('Máy không đủ bộ nhớ cho ảnh này');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high';
  g.translate(c.width / 2, c.height / 2); g.rotate(xoay * Math.PI / 180); g.drawImage(b, -w / 2, -h / 2, w, h);
  return c;
}
const thanhBlob = (c, loai = 'image/jpeg', q = .9) => new Promise((ok, hong) => c.toBlob(b => b ? ok(b) : hong(new Error('Máy không đủ bộ nhớ cho ảnh này')), loai, q));
// Kéo chuột (hoặc ngón tay) trên canvas để khoanh một vùng: xong([x, y, rộng, cao]) theo tỷ lệ 0–1 của ảnh. Canvas nằm trong .cc-khung
function khoanhVung(c, xong) {
  const o = document.createElement('div'); o.className = 'cc-vung'; o.hidden = true; c.parentNode.append(o);
  let dau = null, vung;
  const diem = e => { const r = c.getBoundingClientRect(), g = v => Math.min(1, Math.max(0, v)); return [g((e.clientX - r.left) / r.width), g((e.clientY - r.top) / r.height)]; };
  c.onpointerdown = e => { if (e.button) return; dau = diem(e); vung = null; c.setPointerCapture(e.pointerId); };
  c.onpointermove = e => {
    if (!dau) return;
    const [x, y] = diem(e); vung = [Math.min(x, dau[0]), Math.min(y, dau[1]), Math.abs(x - dau[0]), Math.abs(y - dau[1])];
    o.hidden = false; ['left', 'top', 'width', 'height'].forEach((k, i) => o.style[k] = vung[i] * 100 + '%');
  };
  c.onpointerup = () => { dau = null; o.hidden = true; if (vung && vung[2] > .005 && vung[3] > .005) xong(vung); };
  c.onpointercancel = () => { dau = null; o.hidden = true; };
}
