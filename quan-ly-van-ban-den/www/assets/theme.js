/* =====================================================================
   CÀI ĐẶT GIAO DIỆN DÙNG CHUNG CHO MỌI TRANG
   - Áp dụng màu sắc / bố cục đã lưu ngay khi trang tải (đặt trong <head>).
   - Vẽ menu điều hướng vào <nav data-nav> và chân trang vào <footer id="siteFooter">.
   - Bấm phần tử có thuộc tính data-theme-open để mở bảng cài đặt.
   Giao diện mặc định do Quản trị viên đặt và giao diện cá nhân của từng tài khoản đều lưu trên máy chủ (/api/theme);
   localStorage chỉ là bản lưu tạm để áp dụng ngay khi trang tải (xóa cookie / dữ liệu trình duyệt không mất giao diện).
   ===================================================================== */
// Giao diện "cửa sổ trong cửa sổ": mọi trang chạy trong khung giữa của /khung/ (thanh tiêu đề + chân trang đứng yên).
// - Trang nằm trong khung: đánh dấu ngay từ <head> để tiêu đề, nút và chân trang riêng không hiện lên lúc tải.
// - Trang mở trực tiếp (gõ địa chỉ, mở app): chuyển sang /khung/ và mở đúng trang đó trong khung giữa.
// - Trang Công cụ hỗ trợ (/cong-cu/...) và trang Mời cà phê mở từ đó: cửa sổ riêng, đầu và chân trang rút gọn, luôn là kiểu Bento, không gọi máy chủ.
const TRANG_CONG_CU = window.self === window.top && (location.pathname.startsWith('/cong-cu/') || location.pathname + location.search === '/moi-ca-phe/?cong-cu');
if (window.self !== window.top) document.documentElement.classList.add('trong-khung');
else if (!TRANG_CONG_CU && !location.pathname.startsWith('/khung/')) {
  // ?mang=: tình trạng Internet của máy này lúc mở phần mềm ("Quản lý văn bản đến.exe" gửi kèm), dùng khi cảnh báo đính kèm tệp mật
  const ts = new URLSearchParams(location.search), mang = ts.get('mang');
  if (mang) { try { sessionStorage.setItem('vbd_mang', mang); } catch (e) {} ts.delete('mang'); history.replaceState(null, '', location.pathname + (String(ts) && '?' + ts)); }
  const dich = location.pathname + location.search + location.hash;
  location.replace('/khung/' + (dich === '/' ? '' : '?p=' + encodeURIComponent(dich)));
}
(function () {
  const KEY = 'vbd_theme';

  // Hiệu ứng làm mờ / kính (theme.css: data-hieu-ung=tat thì tắt). Mỗi lần mở app, khung ngoài thử nhanh (thuHieuUng, cuối tệp);
  // kết quả giữ trong sessionStorage của cửa sổ đó để trang trong khung và các lần chuyển trang dùng chung, không thử lại.
  // Cửa sổ công cụ có sessionStorage riêng, trống: dùng kết quả gần nhất trong localStorage.
  const HU_KEY = 'vbd_hieu_ung';
  let huDaThu = null; try { huDaThu = sessionStorage.getItem(HU_KEY) || (TRANG_CONG_CU && localStorage.getItem(HU_KEY)); } catch (e) {}
  document.documentElement.dataset.hieuUng = huDaThu || 'bat';
  window.addEventListener('storage', e => { if (e.key === HU_KEY && e.newValue) document.documentElement.dataset.hieuUng = e.newValue; });

  // Màn hình nhỏ (độ phân giải 1366 × 768 trở xuống): thu toàn bộ trang về 90% như thu phóng của trình duyệt;
  // đổi sang độ phân giải cao hơn thì về lại 100% (gọi lại khi đổi độ phân giải, xem doiDoPhanGiai)
  // Trang trong khung giữa không tự thu phóng: khung ngoài đã thu cả khung giữa (thu 2 lần sẽ còn 81%)
  const trongKhung = document.documentElement.classList.contains('trong-khung');
  // Bề ngang vùng trang khi cửa sổ ở "Hẹp" (cùng công thức beNgangMin bên dưới, trừ viền cửa sổ, tính theo thu phóng 90%):
  // độ rộng các cửa sổ nổi (Sửa giao diện, Nhập Excel, Thông tin cá nhân, Đổi mật khẩu, Thông tin liên hệ, Sao lưu)
  const rongHep = () => {
    let t = window; try { t.top.document; t = t.top; } catch (e) {}
    const z = parseFloat(t.document.documentElement.style.zoom) || 1, d = t.outerWidth - t.innerWidth;
    const vien = d >= 0 && d <= 60 ? d : 16;   // không đo được viền (tab trình duyệt thường, cửa sổ ẩn): lấy viền Windows 16px
    return Math.max(620, Math.round((Math.min(Math.max(screen.width * 5 / 6, 1280), screen.availWidth) / 2 - vien) / z));
  };
  const thuPhong = () => { document.documentElement.style.zoom = !trongKhung && (screen.width <= 1366 || screen.height <= 768) ? '0.9' : ''; };
  thuPhong();

  // ---- Khóa chuột phải (không hiện menu "Kiểm tra"/"Xem nguồn trang") và các phím mở công cụ nhà phát triển ----
  // Trong ô nhập chữ vẫn cho chuột phải để Dán/Sao chép. Lưu ý: chỉ ngăn người dùng thông thường,
  // không phải biện pháp bảo mật (dữ liệu được bảo vệ bằng đăng nhập và phân quyền trên máy chủ).
  const laONhap = el => !!(el && el.closest && el.closest('input, textarea, [contenteditable="true"]'));
  document.addEventListener('contextmenu', e => { if (!laONhap(e.target)) e.preventDefault(); });
  document.addEventListener('keydown', e => {
    const k = (e.key || '').toUpperCase();
    const chan = k === 'F12'
      || (e.ctrlKey && e.shiftKey && (k === 'I' || k === 'J' || k === 'C' || k === 'K'))   // công cụ nhà phát triển
      || (e.ctrlKey && !e.shiftKey && !e.altKey && k === 'U');                              // xem nguồn trang
    if (chan) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  // ---- Menu điều hướng & chân trang: sửa ở đây là đổi cho mọi trang ----
  const NAV = [   // [đường dẫn, chữ, icon trong assets/icons]
    ['/', 'Trang chính', 'home'],
    ['/gioi-thieu/', 'Giới thiệu', 'info-circle'],
    ['/lien-he/', 'Liên hệ', 'phone-call'],
  ];
  // Số phiên bản: khung ngoài hỏi máy chủ rồi ghi nhớ trên máy (khung/index.html); trang Công cụ hỗ trợ không gọi máy chủ nên dùng số đã nhớ
  let pbNho = ''; try { pbNho = localStorage.getItem('vbd_phien_ban') || ''; } catch (e) {}
  // Nhóm trái chân trang: nút Mời cà phê (moi = các thuộc tính của liên kết; trống = không có nút) rồi dòng tên, phiên bản, bản quyền
  const chanTrai = moi => `<div class="footer-trai">${moi && `<a class="footer-cf" ${moi}>${iconHtml('coffee', 'currentColor')}Mời cà phê</a>`}`
    + `<span class="footer-copy">Quản lý văn bản<span data-phien-ban>${/^[\d.]+$/.test(pbNho) ? ` v<b>${pbNho}</b>` : ''}</span> &middot; &copy; 2026 <b>MạnhNT</b>.</span></div>`;
  const FOOTER = () => `
    <div class="footer-inner">
      ${chanTrai('href="/moi-ca-phe/"')}
      <div class="footer-clock">
        <div class="clock-now" data-clock>Bây giờ là: …</div>
      </div>
      <div class="footer-links">
        <a href="/gioi-thieu/"><img class="ico" src="/assets/icons/info-circle.svg" alt="">Giới thiệu</a>
        <a href="/lien-he/"><img class="ico" src="/assets/icons/phone-call.svg" alt="">Liên hệ</a>
        <button type="button" data-theme-open><img class="ico" src="/assets/icons/palette.svg" alt="">Giao diện</button>
        <button type="button" id="btnLenDau"><img class="ico" src="/assets/icons/chevron-up.svg" alt="">Lên đầu trang</button>
      </div>
    </div>`;

  // Đầu và chân trang của trang Công cụ hỗ trợ: không có đường về phần mềm
  function khungCongCu() {
    const m = CONG_CU.find(m => m[0] === location.pathname.split('/')[2]), [, ten, bieuTuong, mau] = m || ['', 'Mời cà phê', 'coffee'];
    document.body.insertAdjacentHTML('afterbegin', `<header class="site-header" id="top"><h1 class="brand"><span class="cc-ten">${iconHtml(bieuTuong, mau)}${ten}</span></h1>`
      + (m ? `<span class="cc-nhac">${iconHtml('shield-check')}Tệp không rời khỏi máy này</span>` : '') + '</header>');
    document.body.insertAdjacentHTML('beforeend', `<footer id="siteFooter" class="site-footer"><div class="footer-inner cc-chan">${chanTrai(m ? 'href="/moi-ca-phe/?cong-cu" target="_blank" rel="noopener"' : '')}<div class="footer-links">`
      + `<a href="https://manh.info.vn" target="_blank" rel="noopener">${iconHtml('app-window')}manh.info.vn</a>`
      + `<a href="#top">${iconHtml('chevron-up')}Lên đầu trang</a></div></div></footer>`);
    measureFooter();
  }

  // ---- Thông báo kiểm tra ô nhập bằng tiếng Việt ----
  // Thông báo mặc định của trình duyệt theo ngôn ngữ Windows (có máy ra tiếng Anh: "Please fill out this field"...)
  function viMsg(el) {
    const v = el.validity, len = (el.value || '').length;
    if (v.valueMissing) return el.type === 'checkbox' ? 'Vui lòng đánh dấu vào ô này.'
      : el.type === 'file' ? 'Vui lòng chọn tệp.' : el.tagName === 'SELECT' ? 'Vui lòng chọn một mục trong danh sách.' : 'Vui lòng điền vào ô này.';
    if (v.typeMismatch) return el.type === 'email' ? 'Địa chỉ thư điện tử chưa đúng (Ví dụ: tendonvi@donvi.gov.vn).'
      : el.type === 'url' ? 'Vui lòng nhập một địa chỉ web hợp lệ.' : 'Giá trị chưa đúng định dạng.';
    if (v.badInput) return el.type === 'number' ? 'Vui lòng nhập một số.' : 'Giá trị không hợp lệ.';
    if (v.patternMismatch) return el.title ? 'Chưa đúng định dạng yêu cầu: ' + el.title : 'Chưa đúng định dạng yêu cầu.';
    if (v.tooShort) return `Vui lòng nhập ít nhất ${el.minLength} ký tự (hiện có ${len} ký tự).`;
    if (v.tooLong) return `Vui lòng nhập tối đa ${el.maxLength} ký tự (hiện có ${len} ký tự).`;
    if (v.rangeUnderflow) return `Giá trị phải lớn hơn hoặc bằng ${el.min}.`;
    if (v.rangeOverflow) return `Giá trị phải nhỏ hơn hoặc bằng ${el.max}.`;
    if (v.stepMismatch) return el.type === 'number' ? 'Vui lòng nhập số nguyên.' : 'Giá trị không hợp lệ.';
    return '';
  }
  document.addEventListener('invalid', e => {
    const el = e.target;
    if (!el.setCustomValidity || (el.validity.customError && !el.dataset.viMsg)) return;   // thông báo riêng của trang (vd. ô ngày) giữ nguyên
    el.setCustomValidity(''); const m = viMsg(el);
    if (m) { el.setCustomValidity(m); el.dataset.viMsg = '1'; }
  }, true);
  const clearVi = e => { const el = e.target; if (el && el.dataset && el.dataset.viMsg) { el.setCustomValidity(''); delete el.dataset.viMsg; } };
  document.addEventListener('input', clearVi, true);
  document.addEventListener('change', clearVi, true);

  // ---- Icon Material Symbols (assets/icons) thay cho emoji trong câu thông báo / hướng dẫn ----
  // iconHoa(chuỗi thường): thoát ký tự HTML rồi đổi các emoji quen thuộc thành <img class="ico"> (an toàn để gán innerHTML)
  const ICON_EMOJI = { '☰': 'menu', '📂': 'folder-open', '⚠️': 'alert-triangle', '⚠': 'alert-triangle', '✔': 'check-circle',
    '✓': 'check-circle', '✗': 'x-circle', '⏰': 'alarm-clock', '🎨': 'palette', '✏️': 'pencil', '✏': 'pencil', '📅': 'calendar-days',
    '🆕': 'file-plus', '💾': 'save', '🔑': 'key-round', '🗑': 'trash-2', '📎': 'paperclip', '👤': 'user', '👥': 'users' };
  const ICON_RE = new RegExp('(' + Object.keys(ICON_EMOJI).sort((a, b) => b.length - a.length).join('|') + ') ?', 'gu');
  window.iconHtml = (n, c) => c ? `<span class="ico" style="--i:url(/assets/icons/${n}.svg);--c:${c}" aria-hidden="true"></span>` : `<img class="ico" src="/assets/icons/${n}.svg" alt="">`;
  window.iconHoa = s => String(s ?? '')
    .replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
    .replace(ICON_RE, (m, e) => iconHtml(ICON_EMOJI[e]))
    .replace(/\u0002(.*?)\u0003/g, '<b>$1</b>');   // chữ đã đánh dấu bằng dam() -> in đậm (đã thoát HTML ở trên nên an toàn)
  // dam('Có **3** văn bản'): **chữ** -> in đậm trong hoiXacNhan / thongBao / toast. Chỉ bọc chuỗi do phần mềm viết,
  // để dữ liệu người dùng có "**" vẫn hiện nguyên văn
  window.dam = s => String(s ?? '').replace(/\*\*(.+?)\*\*/g, '\u0002$1\u0003');

  // ---- Icon cho các nút chỉ có chữ: tự gắn theo đúng chữ trên nút, kể cả nút tạo sau / đổi chữ sau ----
  // Có / Đồng ý (tích xanh), Không / Hủy (✕ đỏ), Đóng (✕ xanh)… Nút riêng có thể ghi data-ico="tên icon".
  const NUT_ICO = { 'Có': 'check-circle', 'Đồng ý': 'check-circle', 'Không': 'x-circle', 'Hủy': 'x-circle', 'Đóng': 'close',
    'Xong': 'check-circle', 'Lưu': 'save', 'Lưu thông tin': 'save', 'Lưu mật khẩu': 'save', 'Sửa': 'pencil', 'Xóa': 'trash-2',
    'Xem': 'eye', 'Xem chi tiết': 'eye', 'Xem thêm': 'chevron-down', 'Thu gọn': 'chevron-up',
    'Đăng nhập': 'log-in', 'Tạo tài khoản và vào hệ thống': 'user-plus', 'Vào sổ văn bản': 'file-plus',
    'Thêm tài khoản': 'user-plus', 'Xuất Excel': 'file-spreadsheet', 'Xóa lọc': 'filter-x', 'Tải lại': 'refresh',
    'Chép đường dẫn': 'copy', 'Khôi phục mặc định': 'rotate-ccw',
    'Về Trang chính': 'home' };
  const NUT_ICO_DAU = [['Hôm nay', 'calendar-check']];      // nút có chữ thay đổi: so phần đầu
  const NUT_CHI_ICON = { '⟳': 'refresh', '‹': 'chevron-left', '›': 'chevron-right',   // nút ký hiệu: thay hẳn bằng icon
    '«': 'chevrons-left', '»': 'chevrons-right' };
  function ganIconNut(root) {
    if (!root || !root.querySelectorAll) return;
    const list = root.matches && root.matches('button, a.btn') ? [root] : [];
    list.push(...root.querySelectorAll('button, a.btn'));
    for (const b of list) {
      if (b.querySelector('img') || b.children.length) continue;
      const t = b.textContent.trim();
      if (NUT_CHI_ICON[t]) { if (!b.getAttribute('aria-label')) b.setAttribute('aria-label', b.title || t); b.innerHTML = iconHtml(NUT_CHI_ICON[t]).replace('class="ico"', 'class="ico solo"'); continue; }
      const dau = NUT_ICO_DAU.find(([p]) => t.startsWith(p));
      const n = b.dataset.ico || NUT_ICO[t] || (dau && dau[1]);
      if (n) b.insertAdjacentHTML('afterbegin', iconHtml(n));
    }
  }
  new MutationObserver(ms => { for (const m of ms) {
    if (m.type === 'characterData') ganIconNut(m.target.parentElement);
    else { if (m.target.nodeName === 'BUTTON') ganIconNut(m.target); m.addedNodes.forEach(ganIconNut); }
  } }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  document.addEventListener('DOMContentLoaded', () => ganIconNut(document.body));

  // ---- Hộp xác nhận tiếng Việt (thay confirm() của trình duyệt: nút "OK/Cancel" theo ngôn ngữ Windows) ----
  // Dùng: if (!await hoiXacNhan('Xóa ...?')) return;
  window.hoiXacNhan = (msg, ok = 'Đồng ý', no = 'Hủy') => new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'small confirm-dlg';
    d.innerHTML = `<div class="dlg-h"><span>${iconHtml('alert-triangle')}Xác nhận</span></div>
      <div class="dlg-b" style="white-space:pre-line"></div>
      <div class="dlg-f"><button type="button" data-no>Hủy</button><button type="button" class="pri" data-yes></button></div>`;
    d.querySelector('.dlg-b').innerHTML = iconHoa(msg);
    d.querySelector('[data-yes]').textContent = ok;
    d.querySelector('[data-no]').textContent = no;
    let done = false;
    const finish = res => { if (done) return; done = true; if (d.open) d.close(); d.remove(); resolve(res); };
    d.addEventListener('click', e => { if (e.target.closest('[data-yes]')) finish(true); else if (e.target.closest('[data-no]')) finish(false); });
    d.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); finish(false); } });   // Esc = Hủy
    d.addEventListener('close', () => finish(false));
    document.body.appendChild(d); d.showModal(); d.querySelector('[data-no]').focus();
  });

  // ---- Bảng thông báo (một nút "Đóng"): loai = 'ok' (thành công) hoặc 'loi' (không lưu được) ----
  // Dùng: await thongBao('Đã lưu thành công.', 'ok');
  // ico: biểu tượng lớn bên trái nội dung (mặc định: dấu tích / tam giác cảnh báo theo loai)
  window.thongBao = (msg, loai = 'ok', tieuDe, ico) => new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'small notice-dlg ' + (loai === 'ok' ? 'is-ok' : 'is-err');
    d.innerHTML = `<div class="dlg-h"><span></span></div>
      <div class="dlg-b"><div class="nt-ico"></div><div class="nt-msg" style="white-space:pre-line"></div></div>
      <div class="dlg-f"><button type="button" class="pri" data-ok>Đóng</button></div>`;
    d.querySelector('.dlg-h span').innerHTML = iconHtml(loai === 'ok' ? 'info-circle' : 'alert-triangle') +
      iconHoa(tieuDe || (loai === 'ok' ? 'Thông báo' : 'Không thể lưu thông tin'));
    d.querySelector('.nt-ico').innerHTML = `<img src="/assets/icons/${ico || (loai === 'ok' ? 'check-circle' : 'alert-triangle')}.svg" alt="">`;
    d.querySelector('.nt-msg').innerHTML = iconHoa(msg);
    let done = false;
    const finish = () => { if (done) return; done = true; if (d.open) d.close(); d.remove(); resolve(); };
    d.querySelector('[data-ok]').addEventListener('click', finish);
    d.addEventListener('close', finish);
    document.body.appendChild(d); d.showModal(); d.querySelector('[data-ok]').focus();
  });

  // ---- Đồng hồ ở giữa chân trang (giờ theo máy của người dùng) ----
  // Dạng: "Hôm nay là Chủ Nhật, ngày 06/12/2026 - Bây giờ là: 00:24:10 (GMT+7)"  (cập nhật mỗi giây)
  const THU = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  const p2 = n => String(n).padStart(2, '0');
  function gmt(d) {
    const off = -d.getTimezoneOffset(), a = Math.abs(off), h = Math.floor(a / 60), m = a % 60;
    return 'GMT' + (off < 0 ? '−' : '+') + h + (m ? ':' + p2(m) : '');
  }
  function clockText(d) {
    return `Hôm nay là ${THU[d.getDay()]}, ngày ${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}` +
      ` - Bây giờ là: ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())} (${gmt(d)})`;
  }
  function tick() {
    const t = clockText(new Date());
    document.querySelectorAll('[data-clock]').forEach(el => { if (el.textContent !== t) el.textContent = t; });
  }

  // ---- Tiêu đề cửa sổ (thanh tiêu đề / thanh tác vụ) theo tài khoản đang đăng nhập ----
  // Đã đăng nhập: "Phần mềm Quản lý văn bản. Phiên bản <số> - Bạn đang đăng nhập với tên: <Họ tên> thuộc <Tổ công tác> - <Cơ quan/đơn vị>
  //                với vai trò là <Vai trò>"  (lấy từ Thông tin cá nhân; tự cập nhật khi thông tin thay đổi)
  // Chưa đăng nhập: "Phần mềm Quản lý văn bản được tạo bởi MạnhNT - SĐT: 0973.032.890"
  const TITLE_GUEST = 'Phần mềm Quản lý văn bản được tạo bởi MạnhNT - SĐT: 0973.032.890';
  const ROLE_TEN = { admin: 'Quản trị viên', lanhdao: 'Lãnh đạo', vanthu: 'Văn thư', canbo: 'Cán bộ xử lý' };
  function titleFor(p) {
    if (!p || !p.fullname) return TITLE_GUEST;
    let t = 'Phần mềm Quản lý văn bản' + (p.phienBan ? '. Phiên bản ' + p.phienBan : '') + ' - Bạn đang đăng nhập với tên: ' + p.fullname;
    const to = (p.toCongTac || '').trim(), cq = (p.coQuan || '').trim();
    if (to) t += ' thuộc ' + to;
    if (cq) t += ' - ' + cq;
    return t + ' với vai trò là ' + (ROLE_TEN[p.role] || p.role || '');
  }
  let titleBusy = false;
  // Gọi lại sau khi đăng nhập / đăng xuất / sửa thông tin: window.capNhatTieuDe()
  window.capNhatTieuDe = async () => {
    if (titleBusy) return; titleBusy = true;
    try {
      const r = await fetch('/api/profile', { cache: 'no-store', credentials: 'same-origin' });
      document.title = titleFor(r.ok ? await r.json() : null);
    } catch (e) { /* mất kết nối: giữ tiêu đề cũ */ }
    finally { titleBusy = false; }
  };
  if (!TRANG_CONG_CU) document.title = TITLE_GUEST;
  // Khung ngoài chép tiêu đề của trang trong khung (khung/index.html) nên không tự hỏi máy chủ: tránh gọi /api/profile hai lần
  if (!TRANG_CONG_CU && !location.pathname.startsWith('/khung/')) {
    window.capNhatTieuDe();
    // đồng bộ khi quay lại cửa sổ và định kỳ mỗi phút (quản trị viên sửa thông tin của mình từ máy khác...)
    window.addEventListener('focus', () => window.capNhatTieuDe());
    setInterval(() => { if (!document.hidden) window.capNhatTieuDe(); }, 60000);
  }

  // ---- Các lựa chọn cài đặt ----
  // Phiên bản giao diện gốc: tăng số này khi đổi màu / kiểu mặc định để mọi máy chuyển sang mặc định mới
  // (4: kiểu mặc định đổi từ Hiện đại sang Bento kính)
  const PALETTE_VERSION = 4;
  const DEFAULTS = { pri: '#15803d', style: 'bento', mode: 'auto', fs: '14', width: 'none', density: 'normal',
                     radius: '6', header: 'light', sticky: 'off', footer: 'fixed' };
  const PRESETS = [['Xanh lá (mặc định)', '#15803d'], ['Đỏ Công an', '#ba0c2f'], ['Đỏ thẫm', '#8b0a1f'], ['Xanh dương', '#1d4ed8'],
                   ['Xanh ngọc', '#0f766e'], ['Cam', '#c2410c'], ['Tím', '#6d28d9'], ['Xám than', '#374151']];
  const OPTIONS = {
    // Kiểu Hiện đại: thanh tiêu đề dạng viên nổi chuyển màu, khung bo tròn có bóng, nền có vầng màu (theme.css cuối tệp)
    // Kiểu Bento kính: dựa trên Hiện đại + lưới ô kính mờ, nền tối sâu có lưới kỹ thuật và dải sáng (theme.css, phần "Bento kính")
    style:   ['Kiểu giao diện',    [['classic', 'Cổ điển'], ['modern', 'Hiện đại'], ['bento', 'Bento kính']]],
    mode:    ['Chế độ màu',        [['light', '<img class="ico" src="/assets/icons/sun.svg" alt="">Sáng'], ['dark', '<img class="ico" src="/assets/icons/moon.svg" alt="">Tối'], ['auto', 'Theo máy tính']]],
    fs:      ['Cỡ chữ',            [['13', 'Nhỏ'], ['14', 'Vừa'], ['16', 'Lớn'], ['18', 'Rất lớn']]],
    // Độ rộng cửa sổ: Vừa màn hình (mặc định) / Hẹp = cửa sổ app thu còn 50%; nội dung luôn giãn theo cửa sổ
    width:   ['Độ rộng cửa sổ',    [['half', 'Hẹp'], ['none', 'Vừa màn hình']]],
    density: ['Mật độ bảng',       [['compact', 'Gọn'], ['normal', 'Vừa'], ['relaxed', 'Thoáng']]],
    radius:  ['Bo góc',            [['0', 'Vuông'], ['6', 'Vừa'], ['14', 'Tròn']]],
    // Nền của thanh tiêu đề VÀ chân trang (cùng đổi): màu chủ đạo hoặc nền sáng
    header:  ['Nền tiêu đề và chân trang', [['color', 'Nền màu chủ đạo'], ['light', 'Nền sáng']]],
  };

  // ---- Giao diện mặc định do Quản trị viên đặt (máy chủ: /api/theme) ----
  // Lưu tạm trên máy (KEY_MD) để áp dụng ngay khi trang tải, không bị nháy màu. Mỗi lần quản trị viên sửa, mã "t" đổi:
  // giao diện tự chỉnh của từng máy (ghi kèm md = mã mặc định lúc chỉnh) bị bỏ, mọi máy chuyển sang mặc định mới.
  const KEY_MD = 'vbd_theme_md';
  let md = { s: {}, t: '' };
  const docMd = () => { try { const x = JSON.parse(localStorage.getItem(KEY_MD)); if (x && x.s) md = { s: x.s, t: x.t || '' }; } catch (e) {} };
  docMd();
  // Chuyển giá trị Độ rộng cửa sổ của bản cũ (1100 = Hẹp; 1500 "Vừa" đã bỏ → Vừa màn hình)
  const chuan = s => { s.width = s.width === '1100' || s.width === 'half' ? 'half' : 'none'; return s; };
  const macDinh = () => chuan(Object.assign({}, DEFAULTS, md.s));

  const darkMq = window.matchMedia('(prefers-color-scheme: dark)');
  const docTam = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  function load() {
    try {
      const saved = docTam();
      if ((saved.md || '') !== md.t) return macDinh();     // quản trị viên đã đổi giao diện mặc định
      if (saved.v !== PALETTE_VERSION) { delete saved.pri; delete saved.style; }   // giao diện gốc đã đổi -> dùng màu, kiểu mới
      delete saved.v; delete saved.md; delete saved.u;
      return chuan(Object.assign(macDinh(), saved));
    }
    catch (e) { return macDinh(); }
  }
  // u = mã tài khoản của bản lưu tạm (0: chưa đăng nhập)
  function save() { try { localStorage.setItem(KEY, JSON.stringify(Object.assign({ v: PALETTE_VERSION, md: md.t, u: uid }, cur))); } catch (e) {} }
  function rgb(h) {
    h = String(h).replace('#', '');
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    const n = parseInt(h, 16) || 0;
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
  }
  function mix(a, b, t) {
    const x = rgb(a), y = rgb(b);
    return '#' + x.map((v, i) => Math.round(v * (1 - t) + y[i] * t).toString(16).padStart(2, '0')).join('');
  }
  const isDark = s => s.mode === 'dark' || (s.mode === 'auto' && darkMq.matches);

  function apply(s) {
    if (TRANG_CONG_CU) s = Object.assign({}, s, { style: 'bento', width: 'none' });
    const root = document.documentElement, st = root.style, dark = isDark(s);
    root.dataset.mode = dark ? 'dark' : 'light';
    const bento = s.style === 'bento';
    root.dataset.header = bento ? 'light' : s.header;   // Bento: thanh tiêu đề / chân trang luôn là kính (không theo lựa chọn Nền)
    root.dataset.style = s.style === 'modern' || bento ? 'modern' : 'classic';
    root.toggleAttribute('data-bento', bento);
    root.dataset.footer = 'fixed';   // chân trang luôn ở dưới cùng (bỏ lựa chọn Chân trang; giá trị đã lưu của bản cũ bỏ qua)
    root.dataset.width = s.width;
    st.setProperty('--pri', s.pri);
    st.setProperty('--pri2', mix(s.pri, '#000000', 0.18));
    st.setProperty('--pri-soft', dark ? mix(s.pri, '#0f172a', 0.78) : mix(s.pri, '#ffffff', 0.9));
    st.setProperty('--pri-line', dark ? mix(s.pri, '#0f172a', 0.45) : mix(s.pri, '#ffffff', 0.7));
    st.setProperty('--pri-ink',  dark ? mix(s.pri, '#ffffff', 0.55) : mix(s.pri, '#000000', 0.3));
    // bản sáng của 2 màu trên: thanh tiêu đề / chân trang "Nền sáng" vẫn nền trắng khi bật chế độ tối
    st.setProperty('--pri-soft-l', mix(s.pri, '#ffffff', 0.9));
    st.setProperty('--pri-ink-l',  mix(s.pri, '#000000', 0.3));
    // Cỡ chữ thực tế lớn hơn giá trị lưu 1px (Nhỏ 14, Vừa 15, Lớn 17, Rất lớn 19): tăng cỡ chữ toàn phần mềm mà không đổi
    // giá trị đã lưu của từng máy / tài khoản và giá trị máy chủ kiểm tra (13/14/16/18)
    st.setProperty('--fs', (+s.fs + 1) + 'px');
    st.setProperty('--maxw', 'none');   // nội dung luôn giãn theo bề ngang cửa sổ; "Hẹp" là thu hẹp chính cửa sổ (doiCuaSo)
    st.setProperty('--pad', { compact: '4px', normal: '8px', relaxed: '12px' }[s.density] || '8px');
    st.setProperty('--radius', s.radius + 'px');
    st.setProperty('--radius-lg', (+s.radius ? +s.radius + 4 : 0) + 'px');
    st.setProperty('--rong-hep', rongHep() + 'px');
    measureFooter();
    // Độ rộng cửa sổ đổi (bấm Hẹp / Vừa màn hình, Khôi phục mặc định, hủy sửa mặc định...): đổi cỡ cửa sổ app theo.
    // Lần áp dụng đầu lúc mở trang thì không (cửa sổ đã mở đúng cỡ); trang trong khung giữa không tự đổi cỡ cửa sổ.
    if (daRong !== null && daRong !== s.width && window.top === window) doiCuaSo(s.width);
    daRong = s.width;
  }
  let daRong = null;

  // Tài khoản đang đăng nhập (máy chủ cho biết qua /api/theme); trước khi có trả lời thì tạm theo bản lưu trên máy
  // dn = null: chưa biết -> vẫn gửi lên (chưa đăng nhập thì máy chủ trả 401, bỏ qua)
  let dn = null, uid = docTam().u || 0;
  let cur = load();
  apply(cur);
  darkMq.addEventListener && darkMq.addEventListener('change', () => { if (cur.mode === 'auto') apply(cur); });
  // Trang khác cùng máy (khung ngoài / trang trong khung, tab khác) vừa đổi giao diện: áp dụng ngay, không chờ lần hỏi máy chủ
  window.addEventListener('storage', e => { if ((e.key === KEY || e.key === KEY_MD) && !suaMacDinh) { docMd(); cur = load(); apply(cur); sync(); } });

  // suaMacDinh = true: bảng cài đặt đang mở ở chế độ "Sửa giao diện mặc định" (quản trị viên), chỉnh trên bản nháp `nhap`
  let suaMacDinh = false, nhap = null;

  // Lấy giao diện mặc định + giao diện cá nhân mới nhất từ máy chủ (khi tải trang, đăng nhập/đăng xuất, quay lại cửa sổ và mỗi phút)
  function nhanMacDinh(x) {
    const t = (x && x.t) || '', s = (x && x.s) || {};
    if (t !== md.t) {
      md = { s, t };
      try { localStorage.setItem(KEY_MD, JSON.stringify(md)); } catch (e) {}
    }
    if (!x || !('dn' in x)) { if (!suaMacDinh) { cur = load(); apply(cur); sync(); } return; }   // trả lời của lệnh lưu mặc định
    if (suaMacDinh || hen || dangGui) return;   // đang sửa mặc định / thay đổi cá nhân chưa gửi xong: không ghi đè
    dn = !!x.dn;
    if (dn) {
      const tam = docTam(), me = x.me;
      uid = x.uid;
      if (me && me.s && (me.md || '') === md.t) cur = chuan(Object.assign(macDinh(), me.s));
      else if (!me && !('u' in tam) && (tam.md || '') === md.t && tam.v === PALETTE_VERSION) {
        cur = load(); guiLen();                 // giao diện chỉnh trên máy từ bản cũ (chưa gắn tài khoản): chuyển vào tài khoản
      }
      else cur = macDinh();
    } else {
      const tam = docTam();
      uid = 0;
      cur = tam.u ? macDinh() : load();         // trang đăng nhập không dùng giao diện của tài khoản vừa thoát
    }
    save(); apply(cur); sync();
  }
  async function kiemTraMacDinh() {
    if (TRANG_CONG_CU) return;
    try { const r = await fetch('/api/theme', { cache: 'no-store', credentials: 'same-origin' }); if (r.ok) nhanMacDinh(await r.json()); }
    catch (e) { /* mất kết nối: giữ giao diện hiện tại */ }
  }
  // Gửi giao diện cá nhân lên máy chủ (gom các lần bấm liên tiếp); s = null: về giao diện mặc định
  let hen = 0, dangGui = 0, choGui = null, lanGui;
  function guiLen(s) {
    if (dn === false) return;
    choGui = s === null ? null : Object.assign({}, cur);
    clearTimeout(hen); hen = setTimeout(guiNgay, 600);
  }
  // Không còn gì chờ gửi thì trả về lần đang gửi dở: đăng xuất phải đợi nó xong
  function guiNgay() { return hen ? (lanGui = gui()) : lanGui; }
  async function gui() {
    clearTimeout(hen); hen = 0; dangGui++;
    try {
      const r = await fetch('/api/theme/me', { method: 'PUT', credentials: 'same-origin', headers: { 'X-VBD': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ s: choGui, md: md.t }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Lỗi ' + r.status);
    } catch (e) { thongBao('Giao diện vừa chọn chưa lưu được vào tài khoản.\n' + e.message, 'loi', 'Giao diện'); }
    finally { dangGui--; }
  }
  kiemTraMacDinh();
  window.addEventListener('focus', kiemTraMacDinh);
  setInterval(() => { if (!document.hidden) kiemTraMacDinh(); }, 60000);

  function measureFooter() {
    const f = document.getElementById('siteFooter');
    if (f && f.offsetHeight) document.documentElement.style.setProperty('--footer-h', f.offsetHeight + 'px');
  }

  // ---- Bảng cài đặt ----
  function buildDialog() {
    const d = document.createElement('dialog');
    d.className = 'theme-dlg';
    d.id = 'themeDlg';
    d.innerHTML = `
      <div class="dlg-h"><span><img class="ico" src="/assets/icons/palette.svg" alt=""><span data-theme-title>Cài đặt giao diện</span></span><button type="button" data-theme-close title="Đóng" aria-label="Đóng"><img class="ico solo" src="/assets/icons/close.svg" alt=""></button></div>
      <div class="dlg-b">
        <div class="theme-row">
          <div class="theme-label">Màu chủ đạo</div>
          <div class="swatches">
            ${PRESETS.map(([n, c]) => `<button type="button" class="swatch" title="${n}" data-color="${c}" style="background:${c}"></button>`).join('')}
            <label class="swatch-custom" title="Chọn màu bất kỳ">Màu khác <input type="color" data-color-custom></label>
          </div>
        </div>
        ${Object.entries(OPTIONS).map(([k, [label, items]]) => `
          <div class="theme-row">
            <div class="theme-label">${label}</div>
            <div class="seg" data-opt="${k}">${items.map(([v, t]) => `<button type="button" data-v="${v}">${t}</button>`).join('')}</div>
          </div>`).join('')}
        <p class="muted" data-theme-note style="margin:12px 0 0;font-size:.9em"></p>
      </div>
      <div class="dlg-f">
        <button type="button" data-theme-reset data-ico="rotate-ccw"></button>
        <button type="button" data-theme-close data-theme-cancel data-ico="x-circle" hidden>Hủy</button>
        <button type="button" class="pri" data-theme-savedef data-ico="save" hidden>Lưu làm giao diện mặc định</button>
        <button type="button" class="pri" data-theme-close data-theme-done>Xong</button>
      </div>`;
    document.body.appendChild(d);

    d.addEventListener('click', e => {
      const t = e.target.closest('button, input');
      if (!t) return;
      if (t.dataset.color) set('pri', t.dataset.color);
      else if (t.dataset.v) set(t.parentElement.dataset.opt, t.dataset.v);
      else if (t.hasAttribute('data-theme-reset')) {
        if (suaMacDinh) { nhap = Object.assign({}, DEFAULTS); apply(nhap); }   // giao diện gốc của phần mềm
        else { cur = macDinh(); save(); apply(cur); guiLen(null); }            // giao diện mặc định do quản trị viên đặt
        sync();
      }
      else if (t.hasAttribute('data-theme-savedef')) luuMacDinh(d, t);
      else if (t.hasAttribute('data-theme-close')) d.close();
    });
    d.querySelector('[data-color-custom]').addEventListener('input', e => set('pri', e.target.value));
    // Đóng bảng khi đang sửa mặc định mà chưa lưu (Hủy / ✕ / Esc): trả lại giao diện đang dùng
    d.addEventListener('close', () => { if (suaMacDinh) { suaMacDinh = false; nhap = null; cur = load(); apply(cur); } });
    return d;
  }
  // Hiện chữ của bảng theo chế độ: tự chỉnh trên máy này / quản trị viên sửa giao diện mặc định
  function cheDo(d) {
    d.querySelector('[data-theme-title]').textContent = suaMacDinh ? 'Sửa giao diện mặc định' : 'Cài đặt giao diện';
    d.querySelector('[data-theme-note]').textContent = suaMacDinh
      ? 'Giao diện mặc định áp dụng cho toàn bộ phần mềm: sau khi lưu, mọi máy và mọi tài khoản chuyển sang giao diện này. ' +
        'Lãnh đạo, Văn thư và Cán bộ xử lý vẫn tự chỉnh lại được cho tài khoản của mình tại mục Giao diện ở chân trang.'
      : (dn ? 'Thay đổi được áp dụng ngay cho mọi trang và lưu vào tài khoản của bạn: giữ nguyên khi đăng xuất, đăng nhập lại, ' +
              'xóa cookie hoặc dùng máy khác. '
            : 'Bạn chưa đăng nhập: thay đổi chỉ lưu trên trình duyệt của máy này. ') +
        '"Khôi phục mặc định" đưa về giao diện mặc định do Quản trị viên đặt.';
    const reset = d.querySelector('[data-theme-reset]');
    reset.querySelector('img')?.remove();
    reset.textContent = suaMacDinh ? 'Giao diện gốc của phần mềm' : 'Khôi phục mặc định';
    reset.insertAdjacentHTML('afterbegin', iconHtml('rotate-ccw'));
    d.querySelector('[data-theme-cancel]').hidden = d.querySelector('[data-theme-savedef]').hidden = !suaMacDinh;
    d.querySelector('[data-theme-done]').hidden = suaMacDinh;
  }
  async function luuMacDinh(d, btn) {
    btn.disabled = true;
    try {
      const r = await fetch('/api/theme', { method: 'PUT', headers: { 'X-VBD': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ s: nhap }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Lỗi ' + r.status);
      suaMacDinh = false; nhap = null;
      nhanMacDinh(j);   // máy này cũng chuyển ngay sang giao diện mặc định mới
      d.close();
      await thongBao('Đã lưu giao diện mặc định.\nToàn bộ phần mềm trên mọi máy sẽ chuyển sang giao diện này (máy đang mở phần mềm tự cập nhật trong khoảng 1 phút).', 'ok');
    } catch (e) { await thongBao('Không lưu được giao diện mặc định.\n' + e.message, 'loi'); }
    finally { btn.disabled = false; }
  }
  function set(k, v) {
    if (suaMacDinh) { nhap[k] = v; apply(nhap); sync(); return; }
    cur[k] = v; save(); apply(cur); sync(); guiLen();
  }
  function sync() {
    const d = document.getElementById('themeDlg');
    if (!d) return;
    const s = suaMacDinh ? nhap : cur;
    d.querySelectorAll('.swatch').forEach(b => b.classList.toggle('on', b.dataset.color.toLowerCase() === s.pri.toLowerCase()));
    d.querySelector('[data-color-custom]').value = s.pri;
    d.querySelector('[data-opt=header]').parentElement.hidden = s.style === 'bento';   // Bento: tiêu đề, chân trang luôn là kính
    d.querySelectorAll('.seg').forEach(seg => seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === s[seg.dataset.opt])));
  }

  // ---- Gắn vào trang ----
  function activeHref(path) {
    let best = '/';
    NAV.forEach(([h]) => { const base = h.replace(/\/$/, ''); if (base && (path === base || path.startsWith(base + '/'))) best = h; });
    return best;
  }
  document.addEventListener('DOMContentLoaded', () => {
    if (TRANG_CONG_CU) { khungCongCu(); window.addEventListener('resize', measureFooter); return; }
    const act = activeHref(location.pathname);
    document.querySelectorAll('nav[data-nav]').forEach(n => {
      n.classList.add('site-nav');
      n.innerHTML = NAV.map(([h, t, ic]) => `<a href="${h}" title="${t}"${h === act ? ' class="active" aria-current="page"' : ''}>${ic ? iconHtml(ic) : ''}${t}</a>`).join('');
    });
    const f = document.getElementById('siteFooter');
    if (f) { f.classList.add('site-footer'); f.innerHTML = FOOTER(); tick(); setInterval(tick, 1000); }
    buildDialog();
    measureFooter();
    window.addEventListener('resize', measureFooter);
    if (!trongKhung) {   // đổi cỡ / căn giữa cửa sổ app chỉ làm ở khung ngoài
      window.addEventListener('resize', giuBeNgang);
      giuBeNgang();
      canGiuaLucMo();
      setInterval(doiDoPhanGiai, 1000);
    }
    ganNutVaoSo();
  });

  // ---- Menu "Khác" (dựng ở khung ngoài /khung/, xem VbdTheme.menuKhac) ----
  // [mục, chữ, icon, màu, chỉ quản trị viên]; Trang chính cũng dùng để biết mục nào tài khoản được mở
  // Xếp theo nhóm: ['#', tên nhóm] mở đầu một nhóm (cột Nhóm bên trái menu, chỉ là nhãn, không bấm được; tên rỗng = không có ô nhóm)
  const MENU_KHAC = [
    ['#', 'Văn bản'],
    ['nhap', 'Nhập văn bản từ Excel', 'upload-file', '#0891b2', 2],
    ['excel', 'Xuất danh sách Excel', 'file-spreadsheet', '#15803d', 0],
    ['inso', 'In sổ văn bản đến', 'printer', '#2563eb', 0],
    ['intheodoi', 'In sổ theo dõi giải quyết', 'printer', '#0d9488', 0],
    ['hoso', 'Danh mục hồ sơ', 'archive', '#b45309', 0],
    ['thongke', 'Thống kê', 'bar-chart', '#7c3aed', 0],
    ['#', 'Cá nhân'],
    ['profile', 'Sửa thông tin cá nhân', 'user-pen', '#7c3aed', 0],
    ['pw', 'Đổi mật khẩu', 'key-round', '#ca8a04', 0],
    ['#', 'Quản trị'],
    ['users', 'Quản lý tài khoản', 'users', '#2563eb', 1],
    ['contact', 'Sửa thông tin liên hệ', 'address-book', '#0d9488', 1],
    ['theme', 'Sửa giao diện mặc định', 'palette', '#db2777', 1],
    ['backup', 'Sao lưu và Khôi phục', 'database-backup', '#ea580c', 1],
    ['thungrac', 'Thùng rác', 'trash-2', '#64748b', 1],
    ['log', 'Nhật ký hệ thống', 'logs', '#16a34a', 1],
    ['capnhat', 'Cập nhật phần mềm', 'refresh', '#0284c7', 1],
    ['#', ''],   // nhóm không tên: các mục nằm chung một hàng, chiếm cả bề ngang (gộp ô)
    ['huongdan', 'Hướng dẫn sử dụng', 'book-open-text', '#0891b2', 0],   // nội dung theo vai trò: www/huong-dan
    ['logout', 'Đăng xuất', 'log-out', '#dc2626', 0],
  ];
  // Menu "Công cụ hỗ trợ": [thư mục trong /cong-cu, tên, biểu tượng, màu]; '#' mở một nhóm.
  const CONG_CU = [
    ['#', 'PDF'],
    ['gop-pdf', 'Gộp PDF', 'gop', '#ea580c'],
    ['tach-pdf', 'Tách và trích trang', 'tach', '#dc2626'],
    ['sap-xep-pdf', 'Sắp xếp, xoay, xóa trang', 'sap-xep', '#7c3aed'],
    ['danh-so-trang', 'Đánh số trang', 'danh-so', '#2563eb'],
    ['nen-pdf', 'Nén PDF', 'nen', '#0891b2'],
    ['so-sanh-pdf', 'So sánh 2 tệp PDF', 'so-sanh', '#0d9488'],
    ['#', 'Chuyển đổi'],
    ['anh-sang-pdf', 'Ảnh sang PDF', 'anh-pdf', '#db2777'],
    ['pdf-sang-anh', 'PDF sang ảnh', 'image', '#0891b2'],
    ['pdf-sang-word', 'PDF sang Word', 'word', '#2563eb'],
    ['#', 'Ảnh, giấy tờ'],
    ['nen-anh', 'Nén và đổi định dạng ảnh', 'nen-anh', '#ca8a04'],
    ['heic-sang-jpg', 'HEIC sang JPG', 'doi-anh', '#64748b'],
    ['che-anh', 'Che thông tin trên ảnh', 'che', '#dc2626'],
    ['cccd-a4', 'Ghép 2 mặt CCCD ra A4', 'hai-the', '#2563eb'],
    ['#', 'Excel, văn bản'],
    ['gop-excel', 'Gộp Excel, CSV', 'gop-bang', '#15803d'],
    ['tach-excel', 'Tách sheet Excel', 'tach-bang', '#16a34a'],
    ['so-sanh-van-ban', 'So sánh 2 văn bản', 'so-sanh-chu', '#7c3aed'],
  ];
  // Vai trò được thấy một mục: 0 mọi tài khoản, 1 quản trị viên, 2 quản trị viên và văn thư
  const duocThay = (m, vai) => !m[4] || vai === 'admin' || (m[4] === 2 && vai === 'vanthu');
  // Trang Giới thiệu, Liên hệ (<body data-vao-so>): nút "Vào sổ văn bản" ở góc dưới bên phải giống Trang chính
  async function ganNutVaoSo() {
    if (!document.body.hasAttribute('data-vao-so')) return;
    let u = null;
    try { u = (await (await fetch('/api/me')).json()).user; } catch (e) {}
    if (!u || (u.role !== 'admin' && u.role !== 'vanthu')) return;   // chưa đăng nhập / cán bộ, lãnh đạo không vào sổ văn bản (giống Trang chính)
    const fab = document.createElement('div');
    fab.className = 'fab-btns';
    fab.innerHTML = `<a class="btn light" href="/?mo=them">${iconHtml('file-plus')}Vào sổ văn bản</a>`;
    document.body.append(fab);
  }


  // Mở app: đưa cửa sổ vào giữa vùng làm việc của màn hình (trên-dưới, trái-phải). Trình duyệt có thể không theo
  // --window-position (nhớ chỗ cũ, tỷ lệ hiển thị 125%/150%...), nên trang tự căn lại. Chỉ làm một lần cho mỗi
  // cửa sổ (sessionStorage), chuyển trang sau đó không kéo cửa sổ về giữa nữa. Tab trình duyệt thường bỏ qua moveTo.
  function canGiuaLucMo() {
    try {
      if (sessionStorage.getItem('vbd_can_giua')) return;
      sessionStorage.setItem('vbd_can_giua', '1');
      canGiua(window.outerWidth, window.outerHeight);
    } catch (e) {}
  }
  // Đưa cửa sổ kích thước w x h vào giữa vùng làm việc của màn hình (trừ thanh tác vụ)
  function canGiua(w, h) {
    const x = (screen.availLeft || 0) + Math.round((screen.availWidth - w) / 2);
    const y = (screen.availTop || 0) + Math.round((screen.availHeight - h) / 2);
    try { window.moveTo(Math.max(screen.availLeft || 0, x), Math.max(screen.availTop || 0, y)); } catch (e) {}
  }
  // Cửa sổ app không được hẹp hơn độ rộng cửa sổ "Hẹp" = 50% bề ngang cửa sổ mặc định
  // (cửa sổ mặc định giống AppArgs trong Server.cs: 5/6 màn hình, tối thiểu 1280, không quá vùng làm việc).
  // Chỉ cửa sổ chế độ ứng dụng (--app) mới cho trang tự đổi kích thước; tab trình duyệt thường bỏ qua resizeTo.
  // Tính lại theo màn hình hiện tại (độ phân giải có thể đổi khi đang mở app)
  const beNgangMD = () => Math.min(Math.max(screen.width * 5 / 6, 1280), screen.availWidth);
  const beCaoMD = () => Math.min(Math.max(screen.height * 5 / 6, 720), screen.availHeight);
  const beNgangMin = () => Math.round(beNgangMD() / 2);
  // Chọn "Hẹp": cửa sổ app thu về beNgangMin(); "Vừa màn hình": về bề ngang mặc định. Rồi căn giữa màn hình (trên-dưới, trái-phải).
  // Sau đó người dùng kéo cửa sổ rộng/hẹp tùy ý (không nhỏ hơn beNgangMin()), nội dung giãn theo.
  function doiCuaSo(v, h = window.outerHeight) {
    const w = Math.round(v === 'half' ? beNgangMin() : beNgangMD()), cu = window.outerWidth;
    if (!cu) return;   // không đo được cửa sổ
    try { if (cu !== w || h !== window.outerHeight) window.resizeTo(w, h); } catch (e) {}
    canGiua(w, h);
  }
  // Đổi độ phân giải màn hình khi đang mở app (VD 1366 x 768 -> 1920 x 1080): đặt lại thu phóng 90% / 100%,
  // cửa sổ về kích thước mặc định của màn hình mới (theo Độ rộng cửa sổ đang chọn) rồi căn giữa trên-dưới, trái-phải.
  // So độ phân giải mỗi giây vì đổi độ phân giải không phải lúc nào cũng phát sự kiện resize.
  let doPhanGiai = screen.width + 'x' + screen.height;
  function doiDoPhanGiai() {
    const moi = screen.width + 'x' + screen.height;
    if (moi === doPhanGiai) return;
    doPhanGiai = moi;
    thuPhong();
    doiCuaSo((suaMacDinh ? nhap : cur).width, Math.round(beCaoMD()));
  }
  let henNgang = 0;
  function giuBeNgang() {
    clearTimeout(henNgang);
    henNgang = setTimeout(() => {   // chờ người dùng kéo xong rồi mới nới ra, tránh giật
      const min = beNgangMin();
      if (window.outerWidth && window.outerWidth < min) { try { window.resizeTo(min, window.outerHeight); } catch (e) {} }
    }, 150);
  }
  document.addEventListener('click', e => {
    if (!e.target.closest('[data-theme-open]')) return;
    const d = document.getElementById('themeDlg');
    if (d && !d.open) { suaMacDinh = false; cheDo(d); sync(); d.showModal(); }
  });

  // Quản trị viên: ☰ Khác → Sửa giao diện mặc định (máy chủ kiểm tra lại quyền khi lưu)
  async function moSuaMacDinh() {
    await kiemTraMacDinh();
    const d = document.getElementById('themeDlg');
    if (!d || d.open) return;
    suaMacDinh = true; nhap = macDinh();
    cheDo(d); apply(nhap); sync(); d.showModal();
  }

  // Không hiện đường dẫn ở góc dưới trình duyệt khi rê chuột hoặc Tab tới liên kết: tạm cất href lúc rê vào / Tab tới
  // (giữ tabindex + role để vẫn Tab được, trình đọc màn hình vẫn đọc là liên kết). Đang giữ chuột trái/phải vẫn ẩn;
  // trả lại đúng lúc bấm / mở menu chuột phải / nhấn Enter (trình duyệt đọc href sau khi các sự kiện này chạy xong,
  // nên liên kết vẫn chạy như cũ), lúc nhấn chuột giữa (mở tab mới) và khi rời chuột / rời tiêu điểm.
  const lienKet = (e, sel) => e.target instanceof Element ? e.target.closest(sel) : null;
  const catHref = a => {
    if (!a.hasAttribute('tabindex')) { a.tabIndex = 0; a.dataset.lkTab = '1'; }   // đặt trước khi bỏ href để không mất tiêu điểm
    a.setAttribute('role', 'link'); a.dataset.lk = a.getAttribute('href'); a.removeAttribute('href');
  };
  const traHref = a => { if (a && !a.hasAttribute('href')) a.setAttribute('href', a.dataset.lk); };
  const dangDung = a => a.matches(':hover') || a === document.activeElement;
  // Hết rê chuột và hết tiêu điểm: trả liên kết về nguyên dạng
  const nguyenDang = a => {
    if (!a.isConnected || a.dataset.lk === undefined || dangDung(a)) return;
    traHref(a); a.removeAttribute('role'); delete a.dataset.lk;
    if (a.dataset.lkTab) { a.removeAttribute('tabindex'); delete a.dataset.lkTab; }
  };
  const roi = e => { const a = lienKet(e, 'a[data-lk]'); if (a && !a.contains(e.relatedTarget)) setTimeout(() => nguyenDang(a)); };
  ['mouseover', 'focusin'].forEach(t => document.addEventListener(t, e => { const a = lienKet(e, 'a[href]'); if (a) catHref(a); }, true));
  ['mouseout', 'focusout'].forEach(t => document.addEventListener(t, roi, true));
  const traRoiCatLai = (a, bam) => {
    traHref(a);
    // bấm xong mà liên kết vẫn đang được rê / chọn (mở tab mới, liên kết chạy bằng script) thì cất lại
    if (bam) setTimeout(() => { if (a.isConnected && dangDung(a) && a.hasAttribute('href')) catHref(a); });
  };
  ['mousedown', 'click', 'auxclick', 'contextmenu'].forEach(t => document.addEventListener(t, e => {
    if (t === 'mousedown' && e.button !== 1) return;   // chỉ chuột giữa cần href ngay lúc nhấn
    const a = lienKet(e, 'a[data-lk]'); if (a) traRoiCatLai(a, t === 'click' || t === 'auxclick');
  }, true));
  document.addEventListener('keydown', e => {
    const a = e.key === 'Enter' || e.key === 'ContextMenu' ? lienKet(e, 'a[data-lk]') : null; if (a) traRoiCatLai(a, false);
  }, true);
  // Chữ bị thu gọn "…" vì chỗ hẹp (VD cửa sổ "Hẹp"): rê chuột vào thì hiện đầy đủ nội dung.
  // Chỉ gán title lúc chữ đang bị cắt; ô có chú thích riêng thì ghép "nội dung – chú thích". Bảng văn bản có cách hiện riêng (ganTipTran).
  // Ô nhập: nội dung (hoặc chữ gợi ý khi còn trống) dài hơn ô thì rê chuột hiện đầy đủ.
  const doChu = document.createElement('canvas').getContext('2d');
  const tipOnhap = el => {
    if (el.title && !el.dataset.tuTip) return;
    const t = el.value || el.placeholder || '', cs = getComputedStyle(el);
    doChu.font = cs.font;
    const cat = t && (el.tagName === 'TEXTAREA' ? el.scrollHeight > el.clientHeight + 1
      : doChu.measureText(t).width > el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + 1);
    if (cat) { el.title = t; el.dataset.tuTip = '1'; } else if (el.dataset.tuTip) { el.removeAttribute('title'); delete el.dataset.tuTip; }
  };
  document.addEventListener('mouseover', e => {
    if (e.target.matches && e.target.matches('input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]):not([type=password]), textarea')) return tipOnhap(e.target);
    for (let el = e.target; el && el.nodeType === 1 && el !== document.body; el = el.parentElement) {
      if (el.id === 'docTable') return;
      if (getComputedStyle(el).textOverflow !== 'ellipsis') continue;
      const cat = el.scrollWidth > el.clientWidth + 1;
      if (cat) {
        if (el.title && !el.dataset.tuTip) el.dataset.tipGoc = el.title;
        el.title = el.innerText.trim() + (el.dataset.tipGoc ? ' – ' + el.dataset.tipGoc : ''); el.dataset.tuTip = '1';
      } else if (el.dataset.tuTip) {
        if (el.dataset.tipGoc) el.title = el.dataset.tipGoc; else el.removeAttribute('title');
        delete el.dataset.tuTip;
      }
    }
  });

  // ---- Thử nhanh hiệu ứng khi mở app (chỉ khung ngoài, mỗi lần mở cửa sổ app một lần) ----
  // Phủ một lớp làm mờ toàn màn hình (gần như trong suốt nên người dùng không thấy) và cho một khối màu chạy bên dưới
  // khoảng 45 khung hình. Máy vẽ chậm (trung vị > 34 ms/khung ≈ dưới 30 hình/giây, hoặc 10% khung chậm nhất > 60 ms)
  // hoặc trình duyệt không có hiệu ứng làm mờ -> tắt hiệu ứng và báo cho người dùng. Trả về null nếu cửa sổ bị ẩn giữa chừng.
  function thuHieuUng() {
    if (!(window.CSS && CSS.supports && (CSS.supports('backdrop-filter', 'blur(2px)') || CSS.supports('-webkit-backdrop-filter', 'blur(2px)'))))
      return Promise.resolve(false);
    return new Promise(res => {
      const lop = document.createElement('div'), vat = document.createElement('div');
      vat.style.cssText = 'position:fixed;left:0;top:0;width:40vw;height:40vh;z-index:2147483645;pointer-events:none;opacity:.02;background:linear-gradient(120deg,#0c4a6e,#15803d)';
      lop.style.cssText = 'position:fixed;inset:0;z-index:2147483646;pointer-events:none;opacity:.01;backdrop-filter:blur(14px) saturate(1.3);background:rgba(255,255,255,.3)';
      vat.setAttribute('aria-hidden', 'true'); lop.setAttribute('aria-hidden', 'true');
      document.body.append(vat, lop);
      const t = []; let truoc = 0, n = 0;
      const buoc = ts => {
        if (truoc) t.push(ts - truoc);
        truoc = ts; n++;
        vat.style.transform = `translate(${(n % 60) * 8}px,${(n % 30) * 6}px)`;
        if (t.length < 45 && !document.hidden) return requestAnimationFrame(buoc);
        lop.remove(); vat.remove();
        if (document.hidden) return res(null);
        const s = t.slice(5).sort((a, b) => a - b);
        res(s[Math.floor(s.length / 2)] <= 34 && s[Math.floor(s.length * 0.9)] <= 60);
      };
      requestAnimationFrame(buoc);
    });
  }
  async function chayThuHieuUng() {
    if (document.hidden) return document.addEventListener('visibilitychange', chayThuHieuUng, { once: true });
    const ok = await thuHieuUng();
    if (ok === null) return chayThuHieuUng();   // bị ẩn giữa chừng (thu nhỏ cửa sổ...): thử lại khi hiện
    const v = ok ? 'bat' : 'tat';
    try { sessionStorage.setItem(HU_KEY, v); localStorage.setItem(HU_KEY, v); } catch (e) {}
    document.documentElement.dataset.hieuUng = v;
    document.querySelectorAll('iframe').forEach(f => { try { f.contentDocument.documentElement.dataset.hieuUng = v; } catch (e) {} });
    if (!ok && !TRANG_CONG_CU) thongBao('Rất tiếc, máy tính bạn đang sử dụng chưa hỗ trợ các hiệu ứng đẹp mắt trên phần mềm này. Đừng lo nhé, các tính năng khác của phần mềm bạn vẫn dùng bình thường!',
      'ok', 'Hiệu ứng giao diện', 'info-circle');
  }
  if (!trongKhung && !huDaThu) {
    const batDau = () => setTimeout(chayThuHieuUng, 800);   // chờ trang tải xong cho đỡ nặng, kết quả đo chính xác hơn
    if (document.readyState === 'complete') batDau(); else window.addEventListener('load', batDau, { once: true });
  }

  // ---- Kiểu Bento kính: quầng sáng theo con trỏ trên các ô, ô thống kê nghiêng nhẹ 3D, thanh tiến trình cuộn ở mép trên ----
  const O_BENTO = '.hero,.card,.tablewrap,.stat,.filters,.tk-card,.yk-box,.ls-box,.ubox,.auth form,details.faq,.steps li,.detail .vf';
  const benTo = () => document.documentElement.hasAttribute('data-bento');
  const itChuyenDong = window.matchMedia('(prefers-reduced-motion: reduce)');
  let oSang = null;
  document.addEventListener('pointermove', e => {
    if (!benTo() || e.pointerType === 'touch') return;
    const o = e.target.closest && e.target.closest(O_BENTO);
    if (oSang && oSang !== o) { oSang.style.removeProperty('--mx'); oSang.style.removeProperty('--my'); oSang.style.removeProperty('transform'); }
    oSang = o;
    if (!o) return;
    const r = o.getBoundingClientRect();
    o.style.setProperty('--mx', (e.clientX - r.left) + 'px'); o.style.setProperty('--my', (e.clientY - r.top) + 'px');
    if (o.classList.contains('stat') && !itChuyenDong.matches)
      o.style.transform = `perspective(700px) rotateX(${((r.height / 2 - (e.clientY - r.top)) / r.height * 8).toFixed(2)}deg) rotateY(${(((e.clientX - r.left) - r.width / 2) / r.width * 8).toFixed(2)}deg) translateY(-2px)`;
  }, { passive: true });
  document.addEventListener('pointerleave', () => { if (oSang) { oSang.style.removeProperty('--mx'); oSang.style.removeProperty('--my'); oSang.style.removeProperty('transform'); oSang = null; } });
  const thanhCuon = document.createElement('div');
  thanhCuon.className = 'bento-cuon'; thanhCuon.setAttribute('aria-hidden', 'true');
  const veCuon = () => {
    const d = document.documentElement, max = d.scrollHeight - d.clientHeight;
    thanhCuon.style.transform = `scaleX(${max > 0 ? Math.min(1, d.scrollTop / max) : 0})`;
  };
  const ganCuon = () => { document.body.append(thanhCuon); veCuon(); };
  if (document.body) ganCuon(); else document.addEventListener('DOMContentLoaded', ganCuon, { once: true });
  window.addEventListener('scroll', veCuon, { passive: true });
  window.addEventListener('resize', veCuon, { passive: true });

  // taiLai(): gọi sau khi đăng nhập / đăng xuất; luuNgay(): gọi trước khi đăng xuất (gửi nốt thay đổi chưa lưu)
  // Ô nhiều dòng (Trích yếu, Ý kiến chỉ đạo, Kết quả xử lý, ý kiến trao đổi…): cao bằng ô một dòng, giãn theo nội dung, xóa bớt thì co lại.
  // Gán chữ bằng mã (mở form, xóa trắng sau khi gửi) không có sự kiện input: nơi gán tự gọi gianO, lúc ô đã hiện mới đo được
  function gianO(t) {
    t.style.height = 'auto';
    const cs = getComputedStyle(t);
    t.style.height = (t.scrollHeight + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth)) + 'px';
  }
  document.addEventListener('input', e => { if (e.target.tagName === 'TEXTAREA') gianO(e.target); });
  addEventListener('resize', () => document.querySelectorAll('textarea').forEach(gianO));   // cửa sổ hẹp lại: chữ xuống thêm dòng

  window.VbdTheme = { menuKhac: MENU_KHAC, congCu: CONG_CU, gianO, duocThay, suaMacDinh: moSuaMacDinh,
    taiLai: kiemTraMacDinh, luuNgay: guiNgay };
})();
