# Hẹn giờ tắt máy (Claude Code Auto Shutdown)

App Windows nhỏ gọn (một file `.exe`, không cần cài đặt) để hẹn giờ tắt máy, gồm 2 tab:

- **Hẹn giờ tắt máy thông thường**: tắt máy sau X giờ Y phút, hoặc vào một giờ cố định. Dùng được trên mọi máy Windows.
- **Hẹn giờ tắt máy dành cho Claude Code**: tự tắt máy khi mọi phiên [Claude Code](https://claude.com/claude-code) đã xong việc. Tab này chỉ bật khi máy đã cài Claude.

## Yêu cầu

Windows 10/11 (có sẵn .NET Framework 4.x). Không cần cài thêm gì.

## Cách dùng

1. Tải `ClaudeShutdown.exe` (từ mục Releases) hoặc tự biên dịch (xem bên dưới).
2. Chạy `ClaudeShutdown.exe`.
3. Tab Claude Code: bấm **Cài / cập nhật hook** một lần, rồi bấm **Bắt đầu theo dõi**.

Khi đến giờ, Windows đếm ngược 60 giây trước khi tắt. Muốn hủy, bấm nút Hủy trong app hoặc chạy `shutdown /a`.

## Tab Claude Code hoạt động thế nào

App thêm hook vào `%USERPROFILE%\.claude\settings.json` (có sao lưu ở `settings.json.bak-autoshutdown`). Hook chính là `ClaudeShutdown.exe --hook`, ghi trạng thái từng phiên vào `%USERPROFILE%\.claude\shutdown-state\`:

| Sự kiện Claude Code | Trạng thái |
|---|---|
| `UserPromptSubmit`, `PreToolUse` | đang làm |
| `Stop` | đã xong |
| `Notification` (xin quyền) | chờ bạn duyệt |
| `SessionEnd` | xóa phiên |

App chỉ tắt máy khi mọi phiên đã xong đủ số phút bạn đặt (mặc định 2). Trong lúc theo dõi, app giữ máy không ngủ.

- Đang chờ bạn duyệt quyền: mặc định không tắt, có tùy chọn vẫn tắt sau X phút.
- Phiên báo "đang làm" mà quá 60 phút không cập nhật được coi là đã crash.
- Nếu chưa cài hook, app đoán theo nhật ký phiên với ngưỡng 30 phút.

**Lưu ý:**

- Tác vụ Claude chạy nền (background) vẫn chạy sau khi Claude báo xong, nên có thể bị tắt ngang. Nếu hay dùng, hãy tăng số phút chờ.
- Nếu di chuyển file `.exe`, hãy bấm lại **Cài / cập nhật hook**.
- Gỡ: bấm **Gỡ hook** trong app.

## Tham số dòng lệnh

| Lệnh | Tác dụng |
|---|---|
| `ClaudeShutdown.exe` | Mở giao diện |
| `ClaudeShutdown.exe --install` / `--uninstall` | Cài / gỡ hook |
| `ClaudeShutdown.exe --selftest` | Tự kiểm tra logic tắt máy |
| `ClaudeShutdown.exe --hook` | Dùng nội bộ, Claude Code gọi lệnh này |

## Biên dịch

```bat
build.bat
```

`build.bat` dùng trình biên dịch `csc.exe` có sẵn trong .NET Framework 4. Nó nhúng `app.ico` và icon 2 tab (`tab-*.png`) vào exe.

## Kiểm tra

```powershell
.\ClaudeShutdown.exe --selftest | Out-String
powershell -STA -ExecutionPolicy Bypass -File .\test-ui.ps1
```

`test-ui.ps1` điều khiển các nút của app ngay trong tiến trình. Nó có đặt thử một lịch tắt máy thật rồi hủy, và luôn chạy `shutdown /a` khi kết thúc.

## Ghi công

Icon lấy từ [Tabler Icons](https://tabler.io/icons) (giấy phép MIT): `power`, `alarm`, `sparkles`.
