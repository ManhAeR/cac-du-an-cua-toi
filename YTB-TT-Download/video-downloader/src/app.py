"""
App tải video YouTube, Facebook & TikTok — chạy cục bộ.

Nguyên lý:
  - Dùng yt-dlp để phân tích trang / API của nền tảng và lấy danh sách luồng (format).
  - TikTok: bỏ các format có watermark (format "download"/ghi chú "watermarked"),
    chỉ giữ luồng play_addr (không logo).
  - Facebook: bản SD/HD thường là luồng gộp sẵn; bản chất lượng cao là DASH
    (hình và tiếng tách rời) -> ghép bằng ffmpeg.
  - YouTube: hình và tiếng luôn tách rời -> ghép hình H.264 (hoặc VP9/AV1 trên 1080p) với tiếng M4A.

Chạy:  python app.py   rồi mở http://127.0.0.1:5000
"""
import copy
import os
import re
import secrets
import shutil
import subprocess
import threading
import time
from html import unescape
from pathlib import Path
from typing import Optional

from flask import Flask, jsonify, request
import yt_dlp
from yt_dlp.networking import Request
from yt_dlp.utils import DownloadError

BASE = Path(__file__).resolve().parent
DL_DIR = Path(os.environ.get("DOWNLOAD_DIR") or BASE / "downloads")  # thư mục tạm khi đang tải
DL_DIR.mkdir(parents=True, exist_ok=True)
# Nơi lưu khi người dùng không chọn thư mục (launcher truyền đường dẫn Desktop thật qua SAVE_DIR)
SAVE_DIR = Path(os.environ.get("SAVE_DIR") or Path.home() / "Desktop" / "Video-Download")
PORT = int(os.environ.get("PORT") or 5000)
LAST_DIR: Optional[Path] = None  # thư mục vừa lưu video gần nhất (cho nút "Mở thư mục video")
LAUNCHER = os.environ.get("LAUNCHER_EXE")  # file .exe của launcher, dùng để mở hộp chọn thư mục
COOKIES = BASE / "cookies.txt"  # tuỳ chọn: cookie FB (định dạng Netscape) cho video cần đăng nhập

FB_RE = re.compile(r"^https?://([a-z0-9-]+\.)*(facebook\.com|fb\.watch|fb\.com)/\S+", re.I)
TT_RE = re.compile(r"^https?://([a-z0-9-]+\.)*tiktok\.com/\S+", re.I)
YT_RE = re.compile(r"^https?://([a-z0-9-]+\.)*(youtube\.com|youtu\.be)/\S+", re.I)
FORMAT_RE = re.compile(r"^[\w.\-]+(\+[\w.\-]+)?$")
JOB_RE = re.compile(r"^[A-Za-z0-9]{1,32}$")  # mã tiến trình do giao diện tạo
FB_SAFE_RE = re.compile(r"^https://[^\s\"<>]+$")  # link đưa cho Windows mở trình duyệt: chỉ https, không ký tự lạ
FB_ID_RE = re.compile(r"/(?:reel|videos)/(\d+)")
VIDEO_ID_RE = re.compile(r'"video_id":"(\d+)"')
CANONICAL_RE = re.compile(r'<link[^>]+rel="canonical"[^>]+href="([^"]+)"', re.I)
SOURCES: dict = {}  # token -> thông tin video lấy từ mã nguồn trang (chỉ trong bộ nhớ, giữ vài video gần nhất)
PROGRESS: dict = {}  # job -> {stage, downloaded, total, speed} của các lượt tải đang chạy

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")


def find_ffmpeg():
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:  # gói imageio-ffmpeg kèm sẵn file ffmpeg, khỏi cài riêng
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


FFMPEG = find_ffmpeg()
app = Flask(__name__, static_folder="static", static_url_path="")


def platform_of(url: str):
    if FB_RE.match(url):
        return "facebook"
    if TT_RE.match(url):
        return "tiktok"
    if YT_RE.match(url):
        return "youtube"
    return None


def base_opts():
    opts = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "playlist_items": "1",  # link playlist/kênh YouTube: chỉ lấy 1 video, không tải cả danh sách
        "socket_timeout": 30,
        "http_headers": {"User-Agent": UA},
    }
    if COOKIES.exists():
        opts["cookiefile"] = str(COOKIES)
    if FFMPEG:
        opts["ffmpeg_location"] = FFMPEG
    return opts


# yt-dlp: codec "none" = không có luồng đó; None = không rõ (Facebook sd/hd thường vậy) -> coi là có
AUDIO_EXTS = {"mp3", "m4a", "aac", "opus", "ogg", "wav", "weba"}


def has_video(f) -> bool:
    v = f.get("vcodec")
    return v != "none" and (v is not None or f.get("ext") not in AUDIO_EXTS)


def has_audio(f) -> bool:
    return f.get("acodec") != "none"


def is_watermarked(f):
    note = (f.get("format_note") or "").lower()
    fid = (f.get("format_id") or "").lower()
    return "watermark" in note or fid.startswith("download")


def size_of(f, duration=None) -> Optional[int]:
    """Dung lượng (byte); nền tảng không báo thì ước tính từ bitrate (kbps) x thời lượng."""
    size = f.get("filesize") or f.get("filesize_approx")
    if not size and f.get("tbr") and duration:
        size = int(f["tbr"] * 125 * duration)
    return size


def res_of(f):
    """Độ phân giải kiểu 720p/1080p: lấy cạnh ngắn (video dọc có height > width)."""
    w, h = f.get("width"), f.get("height")
    if w and h:
        return min(w, h)
    return h or 0


def codec_name(f) -> str:
    v = (f.get("vcodec") or "").lower()
    if v.startswith(("avc", "h264")):
        return "H.264"
    if v.startswith(("vp9", "vp09")):
        return "VP9"
    if v.startswith("av01"):
        return "AV1"
    return v.split(".")[0].upper()


def youtube_choices(formats: list, dur) -> list:
    """YouTube: hình và tiếng để riêng -> mỗi độ phân giải ghép 1 luồng hình (ưu tiên H.264) với tiếng M4A (AAC)."""
    https = [f for f in formats if (f.get("protocol") or "").startswith("http")]  # bỏ m3u8: không báo dung lượng
    audio = [f for f in https if has_audio(f) and not has_video(f) and f.get("ext") == "m4a"
             and "drc" not in (f.get("format_id") or "")]
    video = [f for f in https if has_video(f) and not has_audio(f)]
    if not (audio and video and FFMPEG):
        return []
    a = max(audio, key=lambda f: f.get("abr") or f.get("tbr") or 0)
    best: dict = {}
    for f in video:
        h = res_of(f)
        key = (codec_name(f) == "H.264", f.get("tbr") or 0)
        if h and (h not in best or key > best[h][0]):
            best[h] = (key, f)
    choices = []
    for h in sorted(best, reverse=True):
        (is_h264, _), v = best[h]
        size = (size_of(v, dur) or 0) + (size_of(a, dur) or 0) or None
        fmt = f"{v['format_id']}+{a['format_id']}"
        choices.append({"format": fmt, "size": size,
                        "label": f"MP4 {h}p ({codec_name(v)})" + ("" if is_h264 else " – có máy không mở được")})
        # Trên 1080p YouTube chỉ có VP9/AV1 -> cho chuyển sang H.264 như TikTok
        if not is_h264:
            choices.append({"format": fmt, "convert": True, "size": None,
                            "label": f"MP4 {h}p (chuyển sang H.264, mở được mọi máy)"})
    return choices


def build_choices(platform, info):
    """Trả về danh sách lựa chọn chất lượng cho giao diện."""
    formats = info.get("formats") or []
    dur = info.get("duration")
    choices = []

    if platform == "tiktok":
        clean = [f for f in formats if has_video(f) and not is_watermarked(f)]
        # Mỗi độ phân giải giữ 1 bản, ưu tiên H.264 (mở được trên mọi máy) rồi bitrate cao
        best = {}
        for f in clean:
            h = res_of(f)
            key = (1 if (f.get("vcodec") or "").startswith(("h264", "avc")) else 0, f.get("tbr") or 0)
            if h not in best or key > best[h][0]:
                best[h] = (key, f)
        for h in sorted(best, reverse=True):
            f = best[h][1]
            codec = "H.264" if best[h][0][0] else (f.get("vcodec") or "").split(".")[0].upper()
            choices.append({
                "format": f["format_id"],
                "label": (f"MP4 {h}p không logo ({codec})" if h else "MP4 không logo")
                         + ("" if best[h][0][0] else " – có máy không mở được"),
                "size": size_of(f, dur),
            })
            # TikTok thường chỉ có 1080p ở dạng H.265 (Windows chưa cài HEVC không mở được) -> cho chuyển sang H.264
            if not best[h][0][0] and FFMPEG:
                choices.append({"format": f["format_id"], "convert": True, "size": None,
                                "label": f"MP4 {h}p không logo (chuyển sang H.264, mở được mọi máy)"})

    elif platform == "youtube" and (yt := youtube_choices(formats, dur)):
        choices = yt

    else:  # facebook (và YouTube khi thiếu ffmpeg: chỉ còn bản có sẵn hình + tiếng)
        progressive = [f for f in formats if has_video(f) and has_audio(f)]
        # Không rõ độ phân giải (sd/hd) thì xếp HD lên trước
        for f in sorted(progressive, key=lambda f: (res_of(f), f.get("tbr") or 0, f.get("format_id") == "hd"),
                        reverse=True):
            h = res_of(f)
            name = (f.get("format_id") or "").upper()
            label = f"MP4 {h}p" if h else f"MP4 {name}"
            choices.append({"format": f["format_id"], "label": label, "size": size_of(f, dur)})

        if FFMPEG:
            video_only = [f for f in formats if has_video(f) and not has_audio(f)]
            audio_only = [f for f in formats if has_audio(f) and not has_video(f)]
            if video_only and audio_only:
                a = max(audio_only, key=lambda f: f.get("abr") or f.get("tbr") or 0)
                top_prog = max([c for c in (res_of(f) for f in progressive) if c] or [0])
                seen = set()
                for v in sorted(video_only, key=lambda f: (res_of(f), f.get("tbr") or 0), reverse=True):
                    h = res_of(v)
                    if h <= top_prog or h in seen:
                        continue
                    seen.add(h)
                    size = (size_of(v, dur) or 0) + (size_of(a, dur) or 0) or None
                    choices.insert(0, {
                        "format": f"{v['format_id']}+{a['format_id']}",
                        "label": f"MP4 {h}p (ghép hình + tiếng)",
                        "size": size,
                    })
                choices.sort(key=lambda c: int(re.search(r"(\d+)p", c["label"]).group(1))
                             if re.search(r"(\d+)p", c["label"]) else 0, reverse=True)

    if FFMPEG:
        # MP3 192 kbps = 24 000 byte/giây
        choices.append({"format": "mp3", "label": "Chỉ âm thanh (MP3)",
                        "size": int(dur * 24000) if dur else None})
    return choices


def fill_sizes(ydl, info: dict, choices: list) -> None:
    """Nền tảng không báo dung lượng (Facebook sd/hd) thì hỏi máy chủ video bằng HEAD, không tải nội dung."""
    by_id = {f.get("format_id"): f for f in info.get("formats") or []}
    for c in choices:
        if c["size"] or c["format"] == "mp3" or c.get("convert"):  # bản chuyển đổi: chưa biết trước dung lượng
            continue
        total = 0
        for fid in c["format"].split("+"):
            f = by_id.get(fid) or {}
            try:
                with ydl.urlopen(Request(f["url"], headers=f.get("http_headers") or {}, method="HEAD")) as r:
                    total += int(r.headers.get("Content-Length") or 0)
            except Exception as e:  # chỉ để hiển thị: lỗi thì để "Chưa rõ dung lượng"
                print("Không lấy được dung lượng", fid, e, flush=True)
                total = 0
                break
        c["size"] = total or None


def needs_login(e: Exception) -> bool:
    """Lỗi kiểu "cần đăng nhập / riêng tư" của Facebook -> gợi ý lấy video bằng mã nguồn trang."""
    low = str(e).lower()
    return any(k in low for k in ("login", "log in", "cookie", "private", "not available"))


def friendly_error(e: Exception, platform: Optional[str], from_source: bool = False) -> str:
    msg = re.sub(r"\x1b\[[0-9;]*m", "", str(e))
    low = msg.lower()
    print("yt-dlp:", msg, flush=True)  # lỗi gốc (tiếng Anh) chỉ ghi vào log, không hiện cho người dùng
    if from_source:
        return ("Không tìm thấy video trong mã nguồn đã sao chép. Hãy mở đúng trang video bằng tài khoản "
                "Facebook xem được video, bấm Ctrl+A rồi Ctrl+C ở trang mã nguồn và thử lại.")
    if platform == "facebook" and needs_login(e):
        return ("Video ở chế độ riêng tư hoặc cần đăng nhập Facebook. Hãy dùng mục "
                "\"Tải video FB riêng tư\" ở phía trên để lấy video bằng mã nguồn trang.")
    if platform == "youtube" and "not a bot" in low:
        return ("YouTube đang yêu cầu xác minh chống bot nên tạm chặn tải. "
                "Hãy thử lại sau ít phút hoặc đổi mạng khác.")
    if platform == "youtube" and "private video" in low:
        return "Video YouTube ở chế độ riêng tư nên app không tải được."
    if platform == "youtube" and ("confirm your age" in low or "age-restricted" in low):
        return "Video YouTube giới hạn độ tuổi (cần đăng nhập) nên app chưa tải được."
    if "unsupported url" in low:
        return "Link không được hỗ trợ."
    if "certificate_verify_failed" in low or "ssl:" in low:
        return ("Kết nối bảo mật tới máy chủ video bị chặn (chứng chỉ SSL không hợp lệ). "
                "Thường do phần mềm diệt virus, tường lửa hoặc proxy đang kiểm tra HTTPS. "
                "Hãy tạm tắt tính năng quét HTTPS/web của phần mềm đó hoặc đổi mạng khác rồi thử lại.")
    if "403" in low:
        return ("Nền tảng đang chặn yêu cầu tải (lỗi 403). Hãy thử lại sau ít phút; "
                "bộ tải sẽ tự cập nhật ở lần mở app tiếp theo.")
    if any(k in low for k in ("unavailable", "not available", "removed", "404", "does not exist")):
        return "Video không tồn tại, đã bị xoá hoặc bị giới hạn người xem."
    if any(k in low for k in ("timed out", "getaddrinfo", "connection", "unable to download webpage", "network")):
        return "Lỗi kết nối mạng. Hãy kiểm tra Internet rồi thử lại."
    if "ffmpeg" in low:
        return "Không ghép được hình và tiếng (lỗi ffmpeg). Hãy chọn chất lượng khác."
    return "Không xử lý được link này. Hãy kiểm tra lại link hoặc thử lại sau."


def json_body() -> dict:
    """Thân JSON của yêu cầu; sai kiểu (mảng, chuỗi...) thì coi như rỗng để trả 400 thay vì lỗi 500."""
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def text_field(data: dict, key: str) -> str:
    v = data.get(key)
    return v.strip() if isinstance(v, str) else ""


@app.before_request
def only_local_host():
    # Chặn DNS rebinding: trang web lạ trỏ tên miền về 127.0.0.1 để đọc clipboard / gọi API của app
    if request.host.rsplit(":", 1)[0] not in ("127.0.0.1", "localhost"):
        return jsonify(ok=False, message="Không được phép."), 403
    # Form HTML của trang web lạ gửi tới 127.0.0.1 không cần trình duyệt hỏi trước; yêu cầu JSON thì cần -> bị chặn
    if request.method == "POST" and not request.is_json:
        return jsonify(ok=False, message="Yêu cầu không hợp lệ."), 415


@app.get("/")
def index():
    return app.send_static_file("index.html")


URL_RE = re.compile(r"https?://\S+", re.I)


@app.post("/api/clipboard")
def api_clipboard():
    """Đọc link vừa sao chép ngay trên máy (không cần trình duyệt xin quyền clipboard).
    Chỉ trả về link YouTube/Facebook/TikTok, không trả nội dung clipboard khác."""
    for url in URL_RE.findall(read_clipboard()):
        url = url.rstrip(").,;'\"]>")
        if platform_of(url):
            return jsonify(ok=True, url=url)
    return jsonify(ok=False, message="Chưa có link YouTube, Facebook hoặc TikTok nào được sao chép."), 400


@app.post("/api/open-folder")
def api_open_folder():
    """Mở thư mục video đã tải gần nhất (mặc định: Desktop\\Video-Download)."""
    folder = LAST_DIR or SAVE_DIR
    try:
        folder.mkdir(parents=True, exist_ok=True)
        open_folder(folder)
    except OSError as e:
        print("Lỗi mở thư mục:", e, flush=True)
        return jsonify(ok=False, message=f"Không mở được thư mục {folder}."), 500
    return jsonify(ok=True, folder=str(folder))


@app.post("/api/info")
def api_info():
    url = text_field(json_body(), "url")
    platform = platform_of(url)
    if not platform:
        return jsonify(ok=False, message="Vui lòng nhập link YouTube, Facebook hoặc TikTok hợp lệ."), 400
    try:
        with yt_dlp.YoutubeDL(base_opts()) as ydl:
            info = ydl.extract_info(url, download=False)
            if info.get("_type") == "playlist":
                entries = [e for e in (info.get("entries") or []) if e]
                if not entries:
                    return jsonify(ok=False, message="Không tìm thấy video trong link này."), 422
                info = entries[0]
            choices = build_choices(platform, info)
            fill_sizes(ydl, info, choices)
    except DownloadError as e:
        return jsonify(ok=False, message=friendly_error(e, platform),
                       private=platform == "facebook" and needs_login(e)), 422
    return jsonify(info_response(platform, url, info, choices))


@app.post("/api/open-video")
def api_open_video():
    """Mở trang video Facebook bằng trình duyệt mặc định (hồ sơ người dùng đang đăng nhập Facebook)
    để họ bấm Ctrl+U xem mã nguồn. Trình duyệt chặn mở thẳng view-source: từ bên ngoài nên không làm vậy."""
    url = text_field(json_body(), "url")
    if platform_of(url) != "facebook" or not FB_SAFE_RE.match(url):
        return jsonify(ok=False, message="Vui lòng nhập link video Facebook hợp lệ (bắt đầu bằng https://)."), 400
    try:
        open_in_browser(url)
    except OSError as e:
        print("Lỗi mở trình duyệt:", e, flush=True)
        return jsonify(ok=False, message="Không mở được trình duyệt mặc định. Hãy tự mở link video trong trình duyệt."), 500
    return jsonify(ok=True)


@app.post("/api/source")
def api_source():
    """Lấy video Facebook (kể cả riêng tư) từ mã nguồn trang người dùng đã sao chép.

    Mã nguồn chứa thông tin phiên đăng nhập của người dùng nên chỉ xử lý trong bộ nhớ:
    không ghi ra đĩa, không ghi nhật ký, không gửi đi đâu.
    """
    data = json_body()
    url = text_field(data, "url")
    if platform_of(url) != "facebook":
        return jsonify(ok=False, message="Vui lòng nhập link video Facebook ở ô phía trên."), 400
    html = (data.get("source") if isinstance(data.get("source"), str) else "") or read_clipboard()
    if len(html) > 50_000_000 or "<html" not in html[:20000].lower():
        where = "Nội dung vừa dán" if data.get("source") else "Bộ nhớ tạm"
        if URL_RE.match(html.strip().removeprefix("view-source:")):
            what = f"{where} đang là một đường link, chưa phải mã nguồn trang."
        else:
            what = f"{where} chưa phải mã nguồn trang."
        return jsonify(ok=False, message=what + " Ở trang video trong trình duyệt, bấm Ctrl+U để mở trang mã nguồn; "
                                                "ở trang đó bấm Ctrl+A rồi Ctrl+C, sau đó quay lại đây thử lại."), 400
    try:
        with yt_dlp.YoutubeDL(base_opts()) as ydl:
            info = info_from_source(ydl, url, html)
            choices = build_choices("facebook", info)
            fill_sizes(ydl, info, choices)
    except DownloadError as e:
        return jsonify(ok=False, message=friendly_error(e, "facebook", from_source=True)), 422
    token = secrets.token_hex(8)
    SOURCES[token] = info
    while len(SOURCES) > 5:  # chỉ giữ vài video gần nhất
        SOURCES.pop(next(iter(SOURCES)))
    return jsonify(dict(info_response("facebook", url, info, choices), token=token))


def info_from_source(ydl, url: str, html: str) -> dict:
    """Cho bộ trích xuất Facebook của yt-dlp đọc mã nguồn trang có sẵn thay vì tự tải trang (không cần đăng nhập)."""
    ie = ydl.get_info_extractor("Facebook")
    if not ie.suitable(url):  # link chia sẻ (/share/...): lấy link thật của video trong mã nguồn
        m = CANONICAL_RE.search(html)
        if m and ie.suitable(unescape(m.group(1))):
            url = unescape(m.group(1))
    if not ie.suitable(url):  # link reel (/reel/<id>): bộ trích xuất Facebook chỉ nhận dạng /watch/?v=<id>
        m = FB_ID_RE.search(url) or VIDEO_ID_RE.search(html)
        if m:
            url = f"https://www.facebook.com/watch/?v={m.group(1)}"
    ie._download_webpage = lambda *a, **k: html
    info = ydl.extract_info(url, download=False, ie_key="Facebook")
    if info.get("_type") == "playlist":
        entries = [e for e in (info.get("entries") or []) if e]
        if not entries:
            raise DownloadError("no video in source")
        info = entries[0]
    return info


def info_response(platform: str, url: str, info: dict, choices: list) -> dict:
    """Dữ liệu trả cho giao diện sau khi phân tích video (dùng chung cho /api/info và /api/source)."""
    notice = None
    if not any(c["format"] != "mp3" for c in choices):
        # TikTok đôi khi chỉ trả luồng âm thanh (hoặc chỉ bản có logo) -> không giả làm MP4
        notice = ("Nền tảng không trả về bản video"
                  + (" không logo" if platform == "tiktok" else "") + " cho link này nên chưa tải được video. "
                  + ("Bạn vẫn có thể tải phần âm thanh (MP3)." if choices else "Hãy thử lại sau ít phút."))
    return dict(
        ok=True,
        platform=platform,
        url=info.get("webpage_url") or url,
        title=info.get("title") or info.get("description") or "Video",
        uploader=info.get("uploader") or info.get("channel"),
        thumbnail=info.get("thumbnail"),
        duration=info.get("duration"),
        choices=choices,
        notice=notice,
        ffmpeg=bool(FFMPEG),
        can_pick=bool(LAUNCHER),
    )


@app.get("/api/progress")
def api_progress():
    job = request.args.get("job") or ""
    if not JOB_RE.match(job):
        return jsonify(ok=False, message="Mã tiến trình không hợp lệ."), 400
    return jsonify(ok=True, **(PROGRESS.get(job) or {"stage": "waiting"}))


@app.post("/api/download")
def api_download():
    data = json_body()
    job = str(data.get("job") or "")
    if job and not JOB_RE.match(job):
        return jsonify(ok=False, message="Mã tiến trình không hợp lệ."), 400
    state = {"stage": "waiting", "downloaded": 0, "total": 0, "speed": None}
    if job:
        PROGRESS[job] = state
    try:
        return download_video(data, state)
    finally:
        PROGRESS.pop(job, None)


def progress_hooks(state: dict) -> tuple:
    """Hook cho yt-dlp: cộng dồn byte đã tải của mọi luồng (DASH có 2 file hình + tiếng)."""
    files: dict = {}

    def on_download(d: dict) -> None:
        if d.get("status") not in ("downloading", "finished"):
            return
        total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
        done = d.get("downloaded_bytes") or (total if d["status"] == "finished" else 0)
        files[d.get("filename") or ""] = (done, total)
        state.update(stage="downloading", speed=d.get("speed"),
                     downloaded=sum(f[0] for f in files.values()),
                     total=sum(f[1] for f in files.values()))

    def on_postprocess(d: dict) -> None:
        if d.get("status") == "started":
            state["stage"] = "processing"  # ghép hình + tiếng / tách MP3

    return on_download, on_postprocess


def download_video(data: dict, state: dict):
    url = text_field(data, "url")
    fmt = text_field(data, "format")
    platform = platform_of(url)
    if not platform:
        return jsonify(ok=False, message="Link không hợp lệ."), 400
    if fmt != "mp3" and not FORMAT_RE.match(fmt):
        return jsonify(ok=False, message="Định dạng không hợp lệ."), 400

    opts = base_opts()
    opts["outtmpl"] = str(DL_DIR / f"{platform}_%(id)s_%(format_id)s.%(ext)s")
    opts["restrictfilenames"] = True
    if fmt == "mp3":
        if not FFMPEG:
            return jsonify(ok=False, message="Cần ffmpeg để tách MP3."), 400
        # TikTok: chỉ lấy luồng không logo làm nguồn tách tiếng
        opts["format"] = "bestaudio/best[format_id!^=download]/best"
        opts["postprocessors"] = [{"key": "FFmpegExtractAudio", "preferredcodec": "mp3",
                                   "preferredquality": "192"}]
    else:
        if platform == "tiktok" and fmt.lower().startswith("download"):
            return jsonify(ok=False, message="Định dạng này có logo."), 400
        opts["format"] = fmt
        if "+" in fmt:
            opts["merge_output_format"] = "mp4"
    convert = bool(data.get("convert")) and fmt != "mp3"
    if convert and not FFMPEG:
        return jsonify(ok=False, message="Cần ffmpeg để chuyển video sang H.264."), 400
    # Video lấy từ mã nguồn trang (riêng tư): tải bằng thông tin đã phân tích, không mở lại trang
    token = str(data.get("token") or "")
    source_info = None
    if token:
        source_info = SOURCES.get(token) if JOB_RE.match(token) else None
        if source_info is None:
            return jsonify(ok=False, message="Phiên mã nguồn đã hết hạn. Hãy lấy lại mã nguồn trang rồi thử lại."), 400

    # Chọn thư mục trước khi tải để người dùng không phải chờ
    target = SAVE_DIR
    if data.get("save") == "folder":
        if not LAUNCHER:
            return jsonify(ok=False, message="Chức năng chọn thư mục chỉ có khi mở app bằng file .exe."), 400
        target = pick_folder()
        if target is None:
            return jsonify(ok=False, cancelled=True, message="Đã hủy chọn thư mục, video chưa được lưu.")

    # Mỗi lượt tải một thư mục tạm riêng: 2 lượt tải cùng video + cùng chất lượng không ghi đè file của nhau
    work = DL_DIR / secrets.token_hex(6)
    work.mkdir(parents=True)
    try:
        return fetch_and_save(opts, work, url, platform, source_info, convert, target, state)
    finally:
        shutil.rmtree(work, ignore_errors=True)


def fetch_and_save(opts: dict, work: Path, url: str, platform: str, source_info: Optional[dict],
                   convert: bool, target: Path, state: dict):
    opts["outtmpl"] = str(work / Path(opts["outtmpl"]).name)
    on_download, on_postprocess = progress_hooks(state)
    opts["progress_hooks"] = [on_download]
    opts["postprocessor_hooks"] = [on_postprocess]
    state["stage"] = "downloading"
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            if source_info:
                info = ydl.process_ie_result(copy.deepcopy(source_info), download=True)
            else:
                info = ydl.extract_info(url, download=True)
    except DownloadError as e:
        return jsonify(ok=False, message=friendly_error(e, platform)), 422

    if info.get("_type") == "playlist":
        info = next((e for e in info.get("entries") or [] if e), {})  # rỗng -> báo "không tìm thấy file" thay vì lỗi 500
    downloads = info.get("requested_downloads") or []
    path = Path(downloads[0]["filepath"]) if downloads else None
    if not path or not path.exists():
        return jsonify(ok=False, message="Tải xong nhưng không tìm thấy file."), 500
    note = None
    if convert:
        state.update(stage="converting", percent=0)
        h264 = to_h264(path, info.get("duration"), state)
        if h264:
            path = h264
        else:  # giữ bản gốc vừa tải thay vì bắt người dùng tải lại
            note = "Không chuyển được sang H.264 nên đã lưu bản gốc (một số máy có thể không mở được)."
    size = path.stat().st_size

    try:
        dest = move_to_dir(path, target)
    except OSError as e:
        print("Lỗi lưu file:", e, flush=True)
        return jsonify(ok=False, message=f"Không lưu được video vào thư mục {target}."), 500
    global LAST_DIR
    LAST_DIR = dest.parent
    reveal(dest)
    return jsonify(ok=True, file=dest.name, size=size, saved_to=str(dest), note=note)


def to_h264(path: Path, duration: Optional[float] = None, state: Optional[dict] = None) -> Optional[Path]:
    """Chuyển video sang H.264 (giữ nguyên tiếng) để mở được trên mọi máy; lỗi thì trả None và giữ file gốc.

    ffmpeg -progress ghi "out_time_us=..." (đã xử lý tới giây thứ mấy) -> chia thời lượng ra phần trăm.
    """
    out = path.with_name(path.stem + "_h264.mp4")
    try:
        p = subprocess.Popen([FFMPEG, "-y", "-loglevel", "error", "-nostats", "-progress", "pipe:1",
                              "-i", str(path), "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
                              "-pix_fmt", "yuv420p", "-c:a", "copy", "-movflags", "+faststart", str(out)],
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    except OSError as e:  # ffmpeg bị xoá / bị phần mềm diệt virus chặn
        print("Không chạy được ffmpeg:", e, flush=True)
        return None
    for raw in p.stdout:
        key, _, val = raw.decode("ascii", "replace").strip().partition("=")
        if key == "out_time_us" and val.isdigit() and duration and state is not None:
            state["percent"] = min(99, int(int(val) / 1e6 / duration * 100))
    err = p.stderr.read()  # -loglevel error nên rất ít, đọc sau không lo nghẽn ống
    code = p.wait()
    if code != 0 or not out.exists():
        print("Lỗi chuyển H.264:", err.decode("utf-8", "replace")[-500:], flush=True)
        out.unlink(missing_ok=True)
        return None
    path.unlink(missing_ok=True)
    return out


def move_to_dir(path: Path, folder: Path) -> Path:
    """Chuyển file vào folder (tự tạo thư mục); trùng tên thì thêm (1), (2)... để không ghi đè."""
    folder.mkdir(parents=True, exist_ok=True)
    dest = folder / path.name
    n = 1
    while dest.exists():
        dest = folder / f"{path.stem} ({n}){path.suffix}"
        n += 1
    shutil.move(str(path), str(dest))
    return dest


def pick_folder() -> Optional[Path]:
    """Mở hộp chọn thư mục của Windows (qua launcher). Trả None nếu người dùng bấm Hủy."""
    r = subprocess.run([LAUNCHER, "--pick-folder", str(SAVE_DIR.parent)], capture_output=True)
    chosen = r.stdout.decode("utf-8", "replace").strip()
    return Path(chosen) if r.returncode == 0 and chosen else None


def open_in_browser(url: str) -> None:
    """Mở link bằng trình duyệt mặc định của Windows (hồ sơ thường, không phải cửa sổ app)."""
    if os.name == "nt":
        os.startfile(url)


def reveal(path: Path) -> None:
    """Mở File Explorer tại thư mục chứa file và chọn sẵn file đó."""
    if os.name == "nt":
        before = {h for h, _ in explorer_windows()}
        subprocess.Popen(f'explorer /select,"{path}"')
        threading.Thread(target=bring_explorer_front, args=(before, path.parent.name), daemon=True).start()


def explorer_windows() -> list:
    """Các cửa sổ File Explorer đang hiển thị: [(hwnd, tiêu đề)]."""
    import ctypes
    from ctypes import wintypes
    user32 = ctypes.windll.user32
    found = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def each(hwnd, _):
        cls = ctypes.create_unicode_buffer(64)
        user32.GetClassNameW(hwnd, cls, 64)
        if cls.value == "CabinetWClass" and user32.IsWindowVisible(hwnd):
            title = ctypes.create_unicode_buffer(512)
            user32.GetWindowTextW(hwnd, title, 512)
            found.append((hwnd, title.value))
        return True

    user32.EnumWindows(each, 0)
    return found


def bring_explorer_front(before: set, folder_name: str) -> None:
    """Chờ cửa sổ Explorer vừa mở (tối đa 5 giây) rồi đưa lên trên mọi cửa sổ khác."""
    import ctypes
    user32 = ctypes.windll.user32
    hwnd = None
    for i in range(25):
        time.sleep(0.2)
        wins = explorer_windows()
        new = [w for w in wins if w[0] not in before]
        same = [w for w in wins if w[1] == folder_name]  # Explorer dùng lại cửa sổ đang mở thư mục đó
        if new or (same and i >= 5):
            hwnd = (new or same)[0][0]
            break
    if hwnd:
        show_on_top(hwnd)


def show_on_top(hwnd: int) -> None:
    """Đưa cửa sổ lên trên cùng và kích hoạt nó, kể cả khi máy chủ đang chạy ẩn.

    Windows chỉ cho tiến trình đang ở phía trước kích hoạt cửa sổ khác; máy chủ chạy nền nên
    phải gắn tạm vào luồng của cửa sổ đang ở trước (app) thì SetForegroundWindow mới có tác dụng.
    """
    import ctypes
    from ctypes import wintypes
    user32, kernel32 = ctypes.windll.user32, ctypes.windll.kernel32
    user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int,
                                    ctypes.c_int, ctypes.c_int, ctypes.c_uint]
    user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.c_void_p]
    for name in ("SetForegroundWindow", "BringWindowToTop", "IsIconic", "ShowWindow"):
        getattr(user32, name).argtypes = [wintypes.HWND] + ([ctypes.c_int] if name == "ShowWindow" else [])
    user32.GetForegroundWindow.restype = wintypes.HWND

    me = kernel32.GetCurrentThreadId()
    fg_thread = user32.GetWindowThreadProcessId(user32.GetForegroundWindow(), None)
    attached = bool(fg_thread and fg_thread != me and user32.AttachThreadInput(me, fg_thread, True))
    try:
        if user32.IsIconic(hwnd):
            user32.ShowWindow(hwnd, 9)  # SW_RESTORE
        flags = 0x0001 | 0x0002 | 0x0040  # SWP_NOSIZE | SWP_NOMOVE | SWP_SHOWWINDOW
        # Đặt "luôn trên cùng" rồi bỏ ngay: nhảy lên trên app mà không bị ghim vĩnh viễn
        user32.SetWindowPos(hwnd, wintypes.HWND(-1), 0, 0, 0, 0, flags)  # HWND_TOPMOST
        user32.SetWindowPos(hwnd, wintypes.HWND(-2), 0, 0, 0, 0, flags)  # HWND_NOTOPMOST
        user32.BringWindowToTop(hwnd)
        user32.SetForegroundWindow(hwnd)
    finally:
        if attached:
            user32.AttachThreadInput(me, fg_thread, False)
    print("Đưa thư mục lên trên cùng:", "được" if user32.GetForegroundWindow() == hwnd else "không được",
          flush=True)


def open_folder(folder: Path) -> None:
    """Mở thư mục bằng File Explorer và đưa lên trên cùng."""
    if os.name == "nt":
        before = {h for h, _ in explorer_windows()}
        os.startfile(folder)
        threading.Thread(target=bring_explorer_front, args=(before, folder.name), daemon=True).start()


def read_clipboard() -> str:
    """Đọc chữ trong clipboard của Windows (Win32 API qua ctypes, không cần thư viện thêm)."""
    if os.name != "nt":
        return ""
    import ctypes
    from ctypes import wintypes
    user32 = ctypes.WinDLL("user32")
    kernel32 = ctypes.WinDLL("kernel32")
    user32.OpenClipboard.argtypes = [wintypes.HWND]
    user32.GetClipboardData.argtypes = [wintypes.UINT]
    user32.GetClipboardData.restype = wintypes.HANDLE
    kernel32.GlobalLock.argtypes = [wintypes.HGLOBAL]
    kernel32.GlobalLock.restype = ctypes.c_void_p
    kernel32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
    for _ in range(10):  # ứng dụng khác có thể đang giữ clipboard trong chốc lát
        if user32.OpenClipboard(None):
            break
        time.sleep(0.05)
    else:
        return ""
    try:
        handle = user32.GetClipboardData(13)  # CF_UNICODETEXT
        if not handle:
            return ""
        ptr = kernel32.GlobalLock(handle)
        try:
            return ctypes.wstring_at(ptr) if ptr else ""
        finally:
            kernel32.GlobalUnlock(handle)
    finally:
        user32.CloseClipboard()


def clean_temp() -> None:
    """Xoá file/thư mục tải dở còn sót trong thư mục tạm (chỉ gọi lúc khởi động, khi chưa có lượt tải nào)."""
    for f in DL_DIR.iterdir():
        if f.is_dir():
            shutil.rmtree(f, ignore_errors=True)
        else:
            try:
                f.unlink()
            except OSError:
                pass


if __name__ == "__main__":
    clean_temp()
    print(f"ffmpeg: {FFMPEG or 'KHÔNG CÓ (sẽ không ghép được HD Facebook / MP3)'}")
    print(f"Mở trình duyệt: http://127.0.0.1:{PORT}")
    app.run(host="127.0.0.1", port=PORT, debug=False)
