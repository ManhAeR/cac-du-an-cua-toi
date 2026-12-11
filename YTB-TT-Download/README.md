# ManhNT Video Downloader

Ứng dụng Windows tải video YouTube (đến 4K), TikTok (bản không logo) và Facebook (SD/HD, cả video riêng tư). Chạy hoàn toàn trên máy: máy chủ Flask chỉ nghe ở `127.0.0.1`, giao diện mở bằng trình duyệt.

## Dùng bản phát hành

1. Tải file ZIP ở mục **Releases**, giải nén ra một thư mục (không chạy thẳng trong ZIP).
2. Bấm đúp `Video-Downloader.exe`. Lần đầu ứng dụng hỏi để tự tải Python, yt-dlp, ffmpeg (~80 MB) vào `%LOCALAPPDATA%\FBTikTokDownloader`.
3. Gỡ cài đặt: chuột phải biểu tượng ở khay hệ thống → **Gỡ cài đặt...**

Yêu cầu: Windows 10/11 64-bit, có Internet.

## Cấu trúc

```
video-downloader/src/
  app.py             máy chủ Flask (yt-dlp + ffmpeg)
  static/index.html  giao diện (HTML/JS thuần)
  launcher/          trình khởi chạy C# (.NET Framework 4.x) + icon
  tests/             pytest
  build.ps1          biên dịch Video-Downloader.exe bằng csc.exe có sẵn trong Windows
  release.ps1        test -> build -> dist/ManhNT-Video-Downloader-v<phiên bản>.zip + .sha256
  run.bat            chạy app.py trực tiếp bằng .venv (khi phát triển)
  release/           README.txt, LICENSES.txt đi kèm file ZIP
```

## Phát triển

```powershell
cd video-downloader\src
.\run.bat                                                  # chạy máy chủ từ mã nguồn
powershell -ExecutionPolicy Bypass -File build.ps1         # build exe
powershell -ExecutionPolicy Bypass -File release.ps1       # test + build + đóng gói
```

Phiên bản lấy từ `AssemblyVersion` trong `launcher/Launcher.cs` và phải khớp dòng "Phiên bản x.y.z" trong `static/index.html`.

## Giấy phép thành phần bên thứ ba

Xem [video-downloader/src/release/LICENSES.txt](video-downloader/src/release/LICENSES.txt).
