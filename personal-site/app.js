// Toàn bộ hành vi của trang: đo thanh nổi, sáng/tối, song ngữ, menu theo cuộn, hiện dần,
// chữ tự gõ, sao chép, danh bạ, mã QR, form gửi tin, vệt sáng theo chuột, cài như ứng dụng.
var root = document.documentElement;
var $ = function (s) { return document.querySelector(s); };

// ----- Chữ thay đổi theo ngôn ngữ (chữ cố định trong trang dùng thuộc tính data-en) -----
var T = {
  vi: { title: 'MạnhNT – Trang cá nhân', dark: 'Bật chế độ tối', light: 'Bật chế độ sáng',
        lang: 'EN', langLabel: 'Switch to English', copied: 'Đã sao chép', copyFail: 'Không sao chép được',
        words: ['Coder', 'Người yêu công nghệ', 'Người học mỗi ngày'],
        sending: 'Đang gửi…', sent: 'Cảm ơn bạn! Tin nhắn đã được gửi.',
        sendFail: 'Chưa gửi được. Bạn thử lại sau hoặc nhắn qua Zalo nhé.', notSetUp: 'Form chưa được cài đặt. Bạn nhắn qua Zalo hoặc email giúp mình nhé.', vcard: 'Đã tải danh bạ' },
  en: { title: 'MạnhNT – Personal page', dark: 'Switch to dark mode', light: 'Switch to light mode',
        lang: 'VI', langLabel: 'Chuyển sang tiếng Việt', copied: 'Copied', copyFail: 'Could not copy',
        words: ['Coder', 'Tech lover', 'Lifelong learner'],
        sending: 'Sending…', sent: 'Thank you! Your message has been sent.',
        sendFail: 'Could not send. Please try again later or message me on Zalo.', notSetUp: 'The form is not set up yet. Please reach me via Zalo or email.', vcard: 'Contact downloaded' }
};
var lang = 'vi';
try { lang = localStorage.getItem('lang') === 'en' ? 'en' : 'vi'; } catch (e) {}
var t = function (k) { return T[lang][k]; };

var translated = false;   // trang gốc đã là tiếng Việt: chỉ thay chữ khi đã từng chuyển sang tiếng Anh
function applyLang() {
  var en = lang === 'en';
  root.lang = lang;
  document.title = t('title');
  if (en || translated) translateAll(en);
  translated = translated || en;
  var lb = $('.lang-toggle');
  lb.textContent = t('lang');
  lb.setAttribute('aria-label', t('langLabel'));
  showTheme();
  typeRestart();
}
function translateAll(en) {
  document.querySelectorAll('[data-en]').forEach(function (el) {
    if (el.dataset.vi === undefined) el.dataset.vi = el.innerHTML;
    el.innerHTML = en ? el.dataset.en : el.dataset.vi;
  });
  document.querySelectorAll('[data-en-label]').forEach(function (el) {
    if (el.dataset.viLabel === undefined) el.dataset.viLabel = el.getAttribute('aria-label') || '';
    var v = en ? el.dataset.enLabel : el.dataset.viLabel;
    el.setAttribute('aria-label', v);
    if (el.hasAttribute('title')) el.title = v;
  });
  document.querySelectorAll('[data-en-ph]').forEach(function (el) {
    if (el.dataset.viPh === undefined) el.dataset.viPh = el.placeholder;
    el.placeholder = en ? el.dataset.enPh : el.dataset.viPh;
  });
  document.querySelectorAll('[data-en-alt]').forEach(function (el) {
    if (el.dataset.viAlt === undefined) el.dataset.viAlt = el.alt;
    el.alt = en ? el.dataset.enAlt : el.dataset.viAlt;
  });
}

// ----- Đo chiều cao thanh tiêu đề/chân trang nổi để nội dung không bị che -----
var bars = { '--hh': $('body > header'), '--fh': $('body > footer') };
var measure = function () { Object.keys(bars).forEach(function (v) { root.style.setProperty(v, bars[v].offsetHeight + 'px'); }); };
measure();
var barWatch = new ResizeObserver(measure);
Object.keys(bars).forEach(function (v) { barWatch.observe(bars[v]); });

// ----- Chế độ sáng/tối -----
var toggle = $('.theme-toggle');
function showTheme() {
  var dark = root.dataset.theme === 'dark';
  toggle.setAttribute('aria-label', dark ? t('light') : t('dark'));
  $('meta[name="theme-color"]').content = dark ? '#082f49' : '#064e3b';
}
toggle.addEventListener('click', function () {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('theme', root.dataset.theme); } catch (e) {}
  showTheme();
});
$('.lang-toggle').addEventListener('click', function () {
  lang = lang === 'en' ? 'vi' : 'en';
  try { localStorage.setItem('lang', lang); } catch (e) {}
  applyLang();
});

// ----- Chữ tự gõ dần dưới tên -----
var typedEl = $('.typed'), typeTimer = 0;
var calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
function typeRestart() {
  clearTimeout(typeTimer);
  var words = t('words'), w = 0, n = 0, back = false;
  if (calm) { typedEl.textContent = words.join(' · '); return; }
  (function step() {
    var word = words[w];
    n += back ? -1 : 1;
    typedEl.textContent = word.slice(0, n);
    var wait = back ? 40 : 90;
    if (!back && n === word.length) { back = true; wait = 1600; }
    else if (back && n === 0) { back = false; w = (w + 1) % words.length; wait = 300; }
    typeTimer = setTimeout(step, wait);
  })();
}

// ----- Tô sáng mục menu theo phần đang xem, thanh tiến trình, nút lên đầu -----
var navLinks = Array.from(document.querySelectorAll('header nav a'));
var setActive = function (id) {
  navLinks.forEach(function (a) {
    var on = a.hash === '#' + id;
    a.classList.toggle('active', on);
    on ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current');
  });
};
var spy = new IntersectionObserver(function (entries) {
  entries.forEach(function (e) { if (e.isIntersecting) setActive(e.target.id); });
}, { rootMargin: '-45% 0px -50% 0px' });
document.querySelectorAll('main section').forEach(function (s) { spy.observe(s); });
var toTop = $('.to-top'), progress = $('.progress');
function onScroll() {
  var max = root.scrollHeight - innerHeight;
  if (scrollY >= max - 4) setActive('lien-he');   // mục cuối có thể không chạm vùng giữa màn hình
  if (scrollY < 40) setActive('trang-chinh');
  toTop.classList.toggle('show', scrollY > 300);
  progress.style.transform = 'scaleX(' + (max > 0 ? Math.min(1, scrollY / max) : 0) + ')';
}
addEventListener('scroll', onScroll, { passive: true });
onScroll();
toTop.addEventListener('click', function () {
  scrollTo({ top: 0 });
  history.replaceState(null, '', location.pathname);
});

// ----- Thẻ hiện dần khi cuộn tới -----
var appear = new IntersectionObserver(function (entries) {
  entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('shown'); appear.unobserve(e.target); } });
}, { threshold: 0.1 });
document.querySelectorAll('.card, .item, .project, .section-head').forEach(function (el) { appear.observe(el); });

// ----- Vệt sáng chạy theo chuột trên các thẻ (chỉ máy có chuột) -----
if (matchMedia('(hover: hover)').matches) {
  document.querySelectorAll('.item, .project').forEach(function (el) {
    el.addEventListener('pointermove', function (e) {
      var r = el.getBoundingClientRect();
      el.style.setProperty('--mx', e.clientX - r.left + 'px');
      el.style.setProperty('--my', e.clientY - r.top + 'px');
    });
    el.addEventListener('pointerleave', function () { el.style.removeProperty('--mx'); el.style.removeProperty('--my'); });
  });
}

// ----- Email và số điện thoại chỉ ghép lại khi cần (chống máy quét thư rác) -----
var contact = function (kind) {
  var b = $('.reveal[data-kind="' + kind + '"]') || $('[data-contact="' + kind + '"]');
  return b.dataset.a + (kind === 'email' ? '@' : '') + b.dataset.b;
};
document.querySelectorAll('.reveal').forEach(function (btn) {
  btn.addEventListener('click', function () {
    var email = btn.dataset.kind === 'email', value = contact(btn.dataset.kind);
    var a = document.createElement('a');
    a.href = (email ? 'mailto:' : 'tel:') + value;
    a.textContent = email ? value : value.replace(/(\d{4})(\d{3})(\d{3})/, '$1.$2.$3');
    // giữ lại 2 phần để nút Sao chép và Lưu danh bạ vẫn lấy được sau khi nút bị thay
    a.dataset.contact = btn.dataset.kind; a.dataset.a = btn.dataset.a; a.dataset.b = btn.dataset.b;
    btn.replaceWith(a);
    a.focus();
  });
});

var toast = $('.toast'), toastTimer = 0;
function say(msg) {
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { toast.classList.remove('show'); }, 2000);
}

// ----- Nút Sao chép -----
document.querySelectorAll('.copy').forEach(function (btn) {
  btn.addEventListener('click', function () {
    var value = contact(btn.dataset.copy);
    var oldWay = function () {   // cách cũ, cho trình duyệt chặn navigator.clipboard
      var ta = document.createElement('textarea');
      ta.value = value; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.append(ta); ta.select();
      var ok = document.execCommand('copy'); ta.remove();
      if (!ok) throw new Error('copy');
    };
    (navigator.clipboard ? navigator.clipboard.writeText(value) : Promise.reject())
      .catch(oldWay)
      .then(function () { say(t('copied') + ': ' + value); }, function () { say(t('copyFail')); });
  });
});

// ----- Lưu vào danh bạ (tệp .vcf tạo ngay trên máy người xem) -----
$('#vcard').addEventListener('click', function () {
  var vcf = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:MạnhNT', 'N:;MạnhNT;;;',
    'TEL;TYPE=CELL:' + contact('tel'), 'EMAIL:' + contact('email'),
    'URL:' + location.origin + location.pathname, 'ADR;TYPE=HOME:;;Phường Chí Linh;Hải Phòng;;;Việt Nam',
    'END:VCARD'].join('\r\n');
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([vcf], { type: 'text/vcard;charset=utf-8' }));
  a.download = 'ManhNT.vcf';
  document.body.append(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  say(t('vcard'));
});

// ----- Mã QR của trang -----
var qrDialog = $('.qr-dialog');
$('#show-qr').addEventListener('click', function () {
  var url = location.origin + location.pathname;
  $('.qr-box').innerHTML = qrSvg(url);
  $('.qr-url').textContent = url;
  qrDialog.showModal();
});
// bấm ra ngoài khung (vùng nền mờ) để đóng; bấm vào phần đệm bên trong khung thì không đóng
qrDialog.addEventListener('click', function (e) {
  var r = qrDialog.getBoundingClientRect();
  if (e.target === qrDialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) qrDialog.close();
});

// ----- Form gửi tin nhắn (Formspree; địa chỉ gửi nằm ở thuộc tính action của form) -----
var form = $('form.form'), formStatus = $('.form-status');
form.addEventListener('submit', function (e) {
  e.preventDefault();
  var btn = form.querySelector('[type="submit"]');
  if (form.action.indexOf('MA-FORM') > -1) {   // chủ trang chưa dán mã form Formspree
    formStatus.className = 'form-status err';
    formStatus.textContent = t('notSetUp');
    return;
  }
  btn.disabled = true;
  formStatus.className = 'form-status';
  formStatus.textContent = t('sending');
  fetch(form.action, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } }).then(function (r) {
    if (!r.ok) throw new Error(r.status);
    form.reset();
    formStatus.className = 'form-status ok';
    formStatus.textContent = t('sent');
  }).catch(function () {
    formStatus.className = 'form-status err';
    formStatus.textContent = t('sendFail');
  }).then(function () { btn.disabled = false; });
});

// ----- Cài như ứng dụng + xem được khi mất mạng -----
if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) navigator.serviceWorker.register('sw.js').catch(function () {});   // trình duyệt chặn thì trang vẫn chạy bình thường

applyLang();
