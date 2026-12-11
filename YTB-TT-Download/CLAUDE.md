## Project-Specific Guidelines

Ứng dụng tải video YouTube/Facebook/TikTok chạy cục bộ. Mã nguồn nằm trong `video-downloader/src/`; `video-downloader/` chỉ chứa `Video-Downloader.exe` (bản chạy, tự chứa mọi file cần), `src/` và `dist/` (file ZIP phát hành do `release.ps1` tạo).

### Cấu trúc (trong `video-downloader/src/`)
- `app.py` — máy chủ Flask (Python 3.9+), dùng yt-dlp + ffmpeg (imageio-ffmpeg). Chỉ chạy trên `127.0.0.1`.
- `static/index.html` — giao diện (HTML/JS thuần, không có bước build).
- `launcher/Launcher.cs` — trình khởi chạy C# (.NET Framework 4.x), nhúng `app.py`, `requirements.txt`, `index.html`, `app.ico` làm resource. Chạy ẩn dưới khay hệ thống, mở app bằng trình duyệt mặc định; `--pick-folder <thư mục>` mở hộp chọn thư mục của Windows và in đường dẫn ra stdout (máy chủ gọi qua biến `LAUNCHER_EXE`).
- `build.ps1` — biên dịch `Video-Downloader.exe` (ra `video-downloader/`, cạnh `src/`) bằng `csc.exe` có sẵn trong Windows. Thêm file mới mà app cần lúc chạy thì phải thêm `/resource:` tương ứng vào đây.
- `run.bat` — tạo `.venv`, cài `requirements.txt`, chạy `app.py`.
- `release.ps1` — chạy test → build → `dist/ManhNT-Video-Downloader-v<phiên bản>.zip` (+ `.sha256`), kèm `release/README.txt`, `release/LICENSES.txt` (`{VERSION}` được thay tự động). Phiên bản lấy từ `AssemblyVersion` trong `Launcher.cs` và phải khớp dòng "Phiên bản x.y.z" trong `index.html`.

### Quy tắc
- Python: thêm type hint cho hàm mới; giữ phụ thuộc tối thiểu (chỉ những gì có trong `requirements.txt`).
- Launcher C#: chỉ dùng API có trong .NET Framework 4.x (không dùng .NET Core/NuGet), vì phải biên dịch được bằng `csc.exe` của Windows.
- Mọi endpoint API (`/api/*`) phải có test (pytest + `app.test_client()`, mock `yt_dlp.YoutubeDL` để không gọi mạng thật). Test đặt trong `video-downloader/src/tests/`.
- Xử lý lỗi theo mẫu sẵn có trong `app.py`:
  - API trả JSON dạng `{"ok": false, "message": "<tiếng Việt, thân thiện>"}` kèm mã HTTP: 400 cho đầu vào sai, 422 cho lỗi từ yt-dlp/nền tảng, 500 cho lỗi máy chủ.
  - Bắt `DownloadError` và chuyển qua `friendly_error()`; thêm trường hợp lỗi mới vào hàm này thay vì viết thông báo rời rạc.
  - Luôn kiểm tra đầu vào bằng regex (`FB_RE`, `TT_RE`, `YT_RE`, `FORMAT_RE`) trước khi đưa cho yt-dlp; nếu thêm route trả file thì phải chặn path traversal.
- Test không được mở cửa sổ thật: giả lập `reveal`/`open_folder` (mở Explorer), `pick_folder` (hộp chọn thư mục) và `open_in_browser` (mở trình duyệt).
- Video Facebook riêng tư lấy bằng mã nguồn trang (`/api/source`): mã nguồn chứa phiên đăng nhập của người dùng nên chỉ xử lý trong bộ nhớ, không ghi ra đĩa/nhật ký, không gửi đi đâu.
- TikTok: không bao giờ trả về/tải format có watermark (`is_watermarked`).
- Thông báo hiển thị cho người dùng viết bằng tiếng Việt.
