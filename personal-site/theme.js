// Chế độ sáng/tối. Đặt trong <head> để áp màu trước khi trang hiện, tránh nháy trắng.
// Thứ tự: lựa chọn đã lưu -> cài đặt sáng/tối của máy.
(function () {
  var saved = null;
  try { saved = localStorage.getItem('theme'); } catch (e) {}
  document.documentElement.dataset.theme = saved || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
})();
