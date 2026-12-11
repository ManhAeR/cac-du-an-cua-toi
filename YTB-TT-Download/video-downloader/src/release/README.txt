ManhNT Video Downloader {VERSION}
Phần mềm hỗ trợ tải video YouTube (đến 4K), TikTok (bản không logo), Facebook (SD/HD, cả video riêng tư).
Chạy hoàn toàn trên máy của bạn.

========================================================================
1. CÀI ĐẶT VÀ CHẠY
========================================================================
- Yêu cầu: Windows 10 hoặc 11 (64-bit), có kết nối Internet.
- Giải nén file ZIP vào một thư mục bất kỳ (ví dụ D:\Ung dung\Video-Downloader).
  Không chạy thẳng bên trong file ZIP.
- Bấm đúp vào Video-Downloader.exe.
- Lần chạy đầu tiên, ứng dụng hỏi có đồng ý tải các phần mềm hỗ trợ không
  (Python, yt-dlp, ffmpeg - khoảng 80 MB, mất 1-2 phút). Chọn "Có".
  Cài xong, cửa sổ ứng dụng tự mở và ngoài Desktop có shortcut "ManhNT Video Downloader".
- Ứng dụng chạy ẩn dưới khay hệ thống (góc phải thanh Taskbar). Đóng cửa sổ ứng dụng là tắt.

Nếu Windows hiện cảnh báo "Windows protected your PC" (SmartScreen):
  bấm "More info" (Thông tin thêm) -> "Run anyway" (Vẫn chạy).
  Cảnh báo này hiện vì file .exe chưa có chữ ký số, không phải do virus.

Nếu phần mềm diệt virus chặn: thêm Video-Downloader.exe và thư mục
  %LOCALAPPDATA%\FBTikTokDownloader vào danh sách cho phép (exclusions).

========================================================================
2. CÁCH DÙNG
========================================================================
1. Sao chép link video (YouTube, Facebook hoặc TikTok).
2. Trong ứng dụng, bấm "Dán" rồi "Lấy video".
3. Chọn chất lượng, bấm "Tải xuống", chọn nơi lưu.
   Mặc định video được lưu vào thư mục Video-Download ngoài Desktop.

Video Facebook riêng tư: dùng nút "Tải video FB riêng tư" và làm theo hướng dẫn trong ứng dụng.
Nếu máy không mở được video (TikTok 1080p, YouTube 2K/4K): chọn dòng "chuyển sang H.264".

Chỉ tải nội dung của bạn hoặc nội dung bạn được phép tải.

========================================================================
3. LỖI THƯỜNG GẶP
========================================================================
- "Lỗi kết nối mạng": kiểm tra Internet rồi thử lại.
- "Nền tảng đang chặn yêu cầu tải (lỗi 403)" hoặc "chống bot": thử lại sau ít phút
  hoặc đổi mạng khác. Bộ tải yt-dlp tự cập nhật mỗi ngày khi mở ứng dụng.
- "Chứng chỉ SSL không hợp lệ": phần mềm diệt virus/tường lửa đang quét HTTPS,
  hãy tạm tắt tính năng đó.
- Ứng dụng không mở được hoặc báo lỗi khi cài: chuột phải biểu tượng ở khay ->
  "Xem nhật ký" để xem chi tiết. Có thể gỡ cài đặt (mục 4) rồi chạy lại để cài mới.

========================================================================
4. GỠ CÀI ĐẶT
========================================================================
Chuột phải biểu tượng ứng dụng ở khay hệ thống -> "Gỡ cài đặt..." -> "Gỡ cài đặt".
Ứng dụng xoá shortcut ngoài Desktop và thư mục dữ liệu %LOCALAPPDATA%\FBTikTokDownloader.
Video đã tải vẫn được giữ nguyên. Sau đó xoá thư mục chứa Video-Downloader.exe là xong.

========================================================================
5. LIÊN HỆ
========================================================================
Phát triển bởi MạnhNT. Thông tin liên hệ: xem mục "Liên hệ" trong ứng dụng.
Giấy phép các thành phần sử dụng: xem file LICENSES.txt.
