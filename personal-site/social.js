// Danh sách mạng xã hội DÙNG CHUNG cho chân trang và trang Liên hệ.
// Muốn đổi link hay thêm mạng mới: chỉ sửa ở đây (màu nút nằm trong social.css).
var SOCIALS = [
  { id: 'fb', name: 'Facebook', url: 'https://facebook.com/manhpl',
    icon: '<path d="M7 10v4h3v7h4v-7h3l1 -4h-4v-2a1 1 0 0 1 1 -1h3v-4h-3a5 5 0 0 0 -5 5v2h-3"/>' },
  // Ghép số từ nhiều phần để máy quét thư rác không đọc thẳng được số điện thoại trong mã trang
  { id: 'zalo', name: 'Zalo', url: 'https://zalo.me/' + ['0936', '513', '222'].join(''),
    icon: '<path d="M3 20l1.3 -3.9c-2.324 -3.437 -1.426 -7.872 2.1 -10.374c3.526 -2.501 8.59 -2.296 11.845 .48c3.255 2.777 3.695 7.266 1.029 10.501c-2.666 3.235 -7.615 4.215 -11.574 2.293l-4.7 1"/>' },
  { id: 'yt', name: 'YouTube', url: 'https://www.youtube.com/@metlamroivn',
    icon: '<path d="M2 8a4 4 0 0 1 4 -4h12a4 4 0 0 1 4 4v8a4 4 0 0 1 -4 4h-12a4 4 0 0 1 -4 -4v-8"/><path d="M10 9l5 3l-5 3l0 -6"/>' }
];

// Vẽ nút vào mọi khung có data-social: "icon" = chỉ icon (chân trang), "label" = icon + tên (trang Liên hệ)
document.querySelectorAll('[data-social]').forEach(function (box) {
  var withLabel = box.dataset.social === 'label';
  box.insertAdjacentHTML('afterbegin', SOCIALS.map(function (s) {
    return '<a class="' + s.id + '" href="' + s.url + '" target="_blank" rel="noopener"' +
      (withLabel ? '' : ' aria-label="' + s.name + '" title="' + s.name + '"') + '>' +
      '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' + s.icon + '</svg>' +
      (withLabel ? s.name : '') + '</a>';
  }).join(''));
});
