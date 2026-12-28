## Project-Specific Guidelines

Phần mềm quản lý văn bản đến, chạy trong mạng nội bộ (không cần Internet, không gửi dữ liệu ra ngoài). Kết nối ra ngoài duy nhất: máy chủ tải phiên bản mới từ GitHub Releases (`src/CapNhat.cs`).

### Cấu trúc
- `src/Server.cs` — toàn bộ máy chủ trong một file C# (.NET Framework 4.5+): HTTP server tự viết, SQLite qua P/Invoke `winsqlite3.dll` (lớp `Db`), khay hệ thống (WinForms), launcher.
- `src/build.bat` — biên dịch `Quản lý văn bản đến.exe` bằng `csc.exe` có sẵn trong Windows. Tắt máy chủ trước khi build.
- `src/CapNhat.cs` — tự cập nhật: kiểm tra, xác thực chữ ký, khóa thao tác, tiến trình phụ thay tệp và quay lui, máy trạm tự thay exe. `src/KhoaCapNhat.cs` — nguồn tải, khóa công khai, thời gian chờ (bộ thử thay tệp này; không thêm cách đổi nguồn/khóa lúc chạy).
- Phát hành: `cong-cu/phat-hanh.ps1 -LoiNhan … -GhiChu …` (thay cho commit + push tay; `-Thu` để chạy thử). Khóa ký bí mật ở `%USERPROFILE%\.qlvb-khoa\khoa-ky.xml`: **không in ra, không chép vào kho mã**. Script chép `phien-ban.json` (đã ký, không commit) vào thư mục gốc: trang Giới thiệu và máy trạm đọc tệp này. Bản mới phải đọc được CSDL và thư mục `data\cap-nhat` của bản trước.
- `src/PhienBan.cs` — số phiên bản, mỗi lần commit tăng một số (1.0.9 → 1.1.0, 1.9.9 → 2.0.0). Trước khi dựng exe để commit: `sh cong-cu/tang-phien-ban.sh`. Quên thì hook `pre-commit` tự tăng, khi đó phải dựng lại exe. Máy mới tải kho mã: chép `cong-cu/pre-commit` vào `.git/hooks/`. Test: `sh cong-cu/kiem-thu/kiem-tra-phien-ban.sh`.
- `www/` — giao diện tĩnh (HTML/CSS/JS thuần, không có bước build). `www/index.html` là ứng dụng chính. `www/khung/index.html` là khung ngoài (thanh tiêu đề, chân trang, cửa sổ đăng nhập, menu Khác): mọi trang khác chạy trong `<iframe>` của nó (`theme.js` tự chuyển trang mở trực tiếp về `/khung/?p=...`).
- `www/cong-cu/` — 16 trang Công cụ hỗ trợ, mỗi trang mở cửa sổ riêng, chạy hoàn toàn trên trình duyệt: CSP `connect-src 'none'`, không gọi `/api`, không máy ảnh. Danh sách: `CONG_CU` trong `theme.js` (`TRANG_CONG_CU` = đang ở các trang này). Thư viện có sẵn và giấy phép: `www/cong-cu/thu-vien/` (không dùng SheetJS: bản npm có lỗ hổng chưa vá). Test: `node cong-cu/kiem-thu/kiem-tra-cong-cu.js [tên thư mục…]`.
- `data/` — dữ liệu thật của người dùng (`vanban.db`, tệp đính kèm, sao lưu). **Không sửa/xóa, không commit.**
- `HUONG-DAN.txt` — hướng dẫn sử dụng đầy đủ; `www/huong-dan/index.html` — hướng dẫn ngắn theo vai trò (menu Khác, lọc bằng `data-vai`). Cập nhật cả hai khi thay đổi tính năng người dùng thấy được; test giao diện đối chiếu trang này với menu Khác của từng vai trò và danh sách Công cụ hỗ trợ.

### Quy tắc
- Chỉ dùng API có trong .NET Framework 4.x + các assembly đang tham chiếu trong `build.bat` (System.Web.Extensions, System.Windows.Forms, System.Drawing). Không NuGet, không thư viện ngoài.
- Không dùng thư viện JS/CSS từ CDN — phải chạy được khi không có Internet.
- Mọi endpoint API (`/api/*` trong `App.Route`) phải có test. Bộ test: `cong-cu/kiem-thu/chay-kiem-thu.ps1` (PowerShell gọi API trên máy chủ tạm với dữ liệu trống, không chạy trên `data/` thật; `-Exe <đường dẫn>` để thử một bản exe khác); thêm mục mới vào đó, nhớ gửi header `X-VBD: 1` cho yêu cầu khác GET.
- Tự cập nhật có bộ thử riêng: `cong-cu/kiem-thu/kiem-tra-cap-nhat.ps1` (khóa thử, máy chủ tải giả, bản mới hỏng, mất điện; khoảng 3 phút). Sửa `CapNhat.cs`, `App.VaoXuLy` hay các API `cap-nhat`, `may-tram`, `trang-thai` thì phải chạy.
- Logic trong `www/index.html` (ngày, lọc, sắp xếp, Excel), chiều cao ô nhập trên mọi trang (`--cao-o` trong `theme.css`, `gianO` trong `theme.js`) có test: `node cong-cu/kiem-thu/kiem-tra-giao-dien.js` (lấy hàm cấp ngoài cùng theo tên, chạy trong Edge không cửa sổ). Mã QR: `node cong-cu/kiem-thu/kiem-tra-qr.js`. Hộp thoại và menu khay: `cong-cu/kiem-thu/kiem-tra-cua-so.ps1` và cửa sổ cài đặt máy trạm (có cửa sổ nhỏ hiện lên khoảng 1 phút; đọc / gõ vào cửa sổ đen qua `cua-so-den.ps1`).
- Xử lý lỗi theo mẫu sẵn có trong `Server.cs`:
  - Lỗi phía người dùng: `throw new HttpError(status, "<thông báo tiếng Việt>")` (400 dữ liệu sai, 401 chưa đăng nhập, 403 không có quyền, 404, 413). Vòng xử lý yêu cầu tự chuyển thành `Err(status, msg)` → JSON `{"error": "..."}`.
  - Lỗi SQLite đi qua `DbError`; lỗi khác được bắt chung và trả 500 — không nuốt lỗi im lặng trong handler.
  - Lỗi nền (sao lưu, mở thư mục…) ghi nhật ký bằng `App.Log(...)` / `Console.WriteLine("[" + LogNow() + "] ...")`.
- Danh sách văn bản (`DocSo`) đọc một lần rồi mọi yêu cầu dùng chung trong bộ nhớ: không sửa các dòng trả về; dữ liệu mới gắn thêm phải làm đổi `KhoaSo` (ghi bằng `db.Exec`, không `ExecPhu`). Trừ cán bộ, mọi người nhận chung một bản đã nén (`nenSo`): không gắn dữ liệu riêng của từng người vào danh sách này.
- SQL luôn dùng tham số `?` qua `db.Exec/Query/Scalar`, không nối chuỗi giá trị vào câu lệnh.
- Thao tác thay đổi dữ liệu phải ghi nhật ký người dùng bằng `Log(u, "<hành động>", docId, "<chi tiết>")`.
- Kiểm tra quyền bằng hàm kiểm tra vai trò sẵn có trước khi thực hiện thao tác quản trị.
- Vai trò Lãnh đạo: chỉ khi có tài khoản lanhdao đang hoạt động (`CoLanhDao()` / `coLanhDao()`) thì văn bản mới phải trình; không có thì chạy như không có tính năng này. Quyền từng ô: `KiemTraKhoa` ở máy chủ, `truongKhoa` ở `www/index.html` – sửa thì sửa cả hai.
- Thay đổi lược đồ CSDL: thêm bước nâng cấp tự động (kiểu `PRAGMA table_info` + `ALTER TABLE`) để CSDL cũ vẫn chạy.
- Giao diện và thông báo viết bằng tiếng Việt.
