"""Test các endpoint của app.py. yt_dlp.YoutubeDL được giả lập nên không gọi mạng thật.

Chạy:  python -m pytest tests
"""
import atexit
import os
import shutil
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace
import io

import pytest

DL_TMP = tempfile.mkdtemp()
SAVE_TMP = Path(tempfile.mkdtemp()) / "Video-Download"  # chưa tồn tại: app phải tự tạo
atexit.register(shutil.rmtree, DL_TMP, True)  # chạy test xong không để lại thư mục tạm
atexit.register(shutil.rmtree, SAVE_TMP.parent, True)
os.environ["DOWNLOAD_DIR"] = DL_TMP
os.environ["SAVE_DIR"] = str(SAVE_TMP)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import app as appmod  # noqa: E402
from yt_dlp.utils import DownloadError  # noqa: E402

TT_URL = "https://www.tiktok.com/@user/video/123"
FB_URL = "https://www.facebook.com/watch/?v=456"

TT_INFO = {
    "id": "123",
    "title": "Video thử",
    "webpage_url": TT_URL,
    "formats": [
        {"format_id": "download", "format_note": "Download video, watermarked",
         "vcodec": "h264", "acodec": "aac", "width": 720, "height": 1280},
        {"format_id": "h264_540p_1-0", "vcodec": "h264", "acodec": "aac", "width": 576, "height": 1024,
         "tbr": 1000, "filesize": 2000},
        {"format_id": "bytevc1_720p_1-0", "vcodec": "h265", "acodec": "aac", "width": 720, "height": 1280,
         "tbr": 900},
    ],
}

FB_INFO = {
    "id": "456",
    "title": "Video FB",
    "webpage_url": FB_URL,
    "formats": [
        {"format_id": "sd", "vcodec": "h264", "acodec": "aac", "width": 640, "height": 360},
        {"format_id": "v1080", "vcodec": "h264", "acodec": "none", "width": 1920, "height": 1080, "tbr": 3000},
        {"format_id": "a1", "vcodec": "none", "acodec": "aac", "abr": 128},
    ],
}


class FakeResp:
    headers = {"Content-Length": "4321"}

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class FakeYDL:
    """Giả lập yt_dlp.YoutubeDL: trả `result` hoặc ném `error`; ghi lại opts đã nhận."""
    result = None
    error = None
    last_opts = None
    on_progress = None  # gọi giữa lúc "đang tải" để test xem tiến trình
    processed = None

    def __init__(self, opts):
        FakeYDL.last_opts = self.opts = opts

    def __enter__(self):
        return self

    def process_ie_result(self, info, download=False):  # tải từ thông tin đã phân tích (mã nguồn trang)
        FakeYDL.processed = info
        FakeYDL.result = info
        return self.extract_info(info.get("webpage_url"), download=download)

    def urlopen(self, req):  # HEAD lấy dung lượng (fill_sizes)
        assert req.method == "HEAD"
        return FakeResp()

    def __exit__(self, *a):
        return False

    def extract_info(self, url, download=False):
        if FakeYDL.error:
            raise FakeYDL.error
        info = dict(FakeYDL.result)
        if download:
            for hook in self.opts.get("progress_hooks", []):  # giả lập đang tải giữa chừng
                hook({"status": "downloading", "filename": "a.mp4", "downloaded_bytes": 50,
                      "total_bytes": 100, "speed": 10})
            if FakeYDL.on_progress:
                FakeYDL.on_progress()
            path = Path(self.opts["outtmpl"]).parent / f"tiktok_{info['id']}.mp4"  # thư mục tạm của lượt tải
            path.write_bytes(b"video")
            info["requested_downloads"] = [{"filepath": str(path)}]
        return info


@pytest.fixture
def client(monkeypatch):
    FakeYDL.result, FakeYDL.error, FakeYDL.last_opts, FakeYDL.on_progress = TT_INFO, None, None, None
    monkeypatch.setattr(appmod.yt_dlp, "YoutubeDL", FakeYDL)
    monkeypatch.setattr(appmod, "FFMPEG", "ffmpeg")
    monkeypatch.setattr(appmod, "LAUNCHER", None)
    REVEALED.clear()
    monkeypatch.setattr(appmod, "reveal", REVEALED.append)  # không mở Explorer thật khi test
    monkeypatch.setattr(appmod, "open_folder", REVEALED.append)
    monkeypatch.setattr(appmod, "LAST_DIR", None)
    monkeypatch.setattr(appmod, "open_in_browser", REVEALED.append)  # không mở trình duyệt thật
    appmod.SOURCES.clear()
    return appmod.app.test_client()


REVEALED: list = []


def test_info_rejects_invalid_url(client):
    r = client.post("/api/info", json={"url": "https://example.com/video"})
    assert r.status_code == 400
    assert r.get_json()["ok"] is False


def test_info_tiktok_excludes_watermarked(client):
    r = client.post("/api/info", json={"url": TT_URL})
    data = r.get_json()
    assert r.status_code == 200 and data["ok"] and data["platform"] == "tiktok"
    formats = [c["format"] for c in data["choices"]]
    assert "download" not in formats
    assert formats == ["bytevc1_720p_1-0", "bytevc1_720p_1-0", "h264_540p_1-0", "mp3"]
    assert data["choices"][0]["label"].startswith("MP4 720p")  # video dọc: lấy cạnh ngắn
    # 720p chỉ có H.265 -> thêm bản chuyển sang H.264
    assert data["choices"][1]["convert"] is True and "H.264" in data["choices"][1]["label"]
    assert not any(c.get("convert") for c in data["choices"][2:])  # 540p đã là H.264


def test_info_tiktok_audio_only_is_not_offered_as_video(client):
    # Trường hợp thật (vt.tiktok.com/ZSsKsqSFj): TikTok chỉ trả luồng âm thanh
    FakeYDL.result = {"id": "9", "title": "x", "webpage_url": TT_URL,
                      "formats": [{"format_id": "audio", "vcodec": "none", "acodec": "aac"}]}
    data = client.post("/api/info", json={"url": TT_URL}).get_json()
    assert [c["format"] for c in data["choices"]] == ["mp3"]
    assert "âm thanh" in data["notice"]


def test_info_tiktok_only_watermarked_offers_nothing_watermarked(client, monkeypatch):
    monkeypatch.setattr(appmod, "FFMPEG", None)
    FakeYDL.result = {"id": "9", "title": "x", "webpage_url": TT_URL, "formats": [TT_INFO["formats"][0]]}
    data = client.post("/api/info", json={"url": TT_URL}).get_json()
    assert data["choices"] == [] and data["notice"]


def test_info_normal_video_has_no_notice(client):
    assert client.post("/api/info", json={"url": TT_URL}).get_json()["notice"] is None


def test_info_facebook_offers_merged_hd(client):
    FakeYDL.result = FB_INFO
    data = client.post("/api/info", json={"url": FB_URL}).get_json()
    assert data["choices"][0]["format"] == "v1080+a1"
    assert any(c["format"] == "sd" for c in data["choices"])


def test_info_facebook_unknown_codecs_still_video(client):
    # Trường hợp thật: Facebook trả sd/hd không ghi codec, không báo dung lượng
    FakeYDL.result = {"id": "7", "title": "x", "webpage_url": FB_URL, "formats": [
        {"format_id": "sd", "ext": "mp4", "url": "https://video.example/sd.mp4"},
        {"format_id": "hd", "ext": "mp4", "url": "https://video.example/hd.mp4"},
        {"format_id": "aud", "ext": "m4a", "url": "https://video.example/a.m4a"},  # không rõ codec, đuôi âm thanh
    ]}
    data = client.post("/api/info", json={"url": FB_URL}).get_json()
    assert [c["format"] for c in data["choices"]] == ["hd", "sd", "mp3"]
    assert data["choices"][0] == {"format": "hd", "label": "MP4 HD", "size": 4321}  # dung lượng từ HEAD
    assert data["notice"] is None


def test_info_download_error_is_vietnamese(client):
    FakeYDL.error = DownloadError("ERROR: [TikTok] 123: Unable to download webpage: timed out")
    r = client.post("/api/info", json={"url": TT_URL})
    assert r.status_code == 422
    msg = r.get_json()["message"]
    assert "kết nối mạng" in msg and "Unable" not in msg


@pytest.mark.parametrize("raw, expected", [
    ("ERROR: Unsupported URL: x", "không được hỗ trợ"),
    ("HTTP Error 403: Forbidden", "403"),
    ("Video unavailable", "không tồn tại"),
    ("something weird happened", "Không xử lý được"),
    ("ERROR: unable to download video data: [SSL: CERTIFICATE_VERIFY_FAILED] certificate verify failed: "
     "self-signed certificate in certificate chain (_ssl.c:1000)", "chứng chỉ SSL"),
])
def test_friendly_error_messages(raw, expected):
    assert expected in appmod.friendly_error(DownloadError(raw), "tiktok")


def test_friendly_error_facebook_login():
    assert "mã nguồn trang" in appmod.friendly_error(DownloadError("login required"), "facebook")


# ---- Video Facebook riêng tư: lấy bằng mã nguồn trang ----
FB_HTML = "<!DOCTYPE html><html><head></head><body>...</body></html>"
FB_PRIVATE_INFO = {"id": "999", "title": "Video riêng tư", "webpage_url": FB_URL,
                   "formats": [{"format_id": "hd", "ext": "mp4", "url": "https://video.example/hd.mp4"}]}


def test_info_facebook_private_suggests_source(client):
    FakeYDL.error = DownloadError("ERROR: [facebook] 456: This video is only available for registered users. "
                                  "Use --cookies to log in")
    r = client.post("/api/info", json={"url": FB_URL})
    data = r.get_json()
    assert r.status_code == 422 and data["private"] is True and "mã nguồn trang" in data["message"]


def test_source_parses_clipboard_and_downloads_with_token(client, monkeypatch):
    got = []
    monkeypatch.setattr(appmod, "read_clipboard", lambda: FB_HTML)
    monkeypatch.setattr(appmod, "info_from_source", lambda ydl, url, html: got.append((url, html)) or dict(FB_PRIVATE_INFO))
    data = client.post("/api/source", json={"url": FB_URL}).get_json()
    assert got == [(FB_URL, FB_HTML)]  # đọc mã nguồn từ clipboard của máy
    assert data["ok"] and data["title"] == "Video riêng tư" and data["token"]
    assert data["choices"][0] == {"format": "hd", "label": "MP4 HD", "size": 4321}

    FakeYDL.result = TT_INFO  # tải bằng token: dùng lại thông tin đã phân tích, không mở lại trang
    r = client.post("/api/download", json={"url": FB_URL, "format": "hd", "token": data["token"]}).get_json()
    assert r["ok"] and FakeYDL.processed["id"] == "999"


def test_info_from_source_rewrites_reel_url():
    class IE:
        def suitable(self, u):
            return "/watch/" in u
    seen = []
    class Y:
        ie = IE()
        def get_info_extractor(self, key):
            return self.ie
        def extract_info(self, url, download, ie_key):
            seen.append((url, self.ie._download_webpage()))
            return {"id": "1"}
    appmod.info_from_source(Y(), "https://www.facebook.com/reel/1668570768419", "<html>")
    assert seen == [("https://www.facebook.com/watch/?v=1668570768419", "<html>")]


def test_source_rejects_bad_input(client, monkeypatch):
    monkeypatch.setattr(appmod, "read_clipboard", lambda: "chỉ là chữ thường")
    r = client.post("/api/source", json={"url": FB_URL})
    assert r.status_code == 400 and "Ctrl+A" in r.get_json()["message"]
    assert client.post("/api/source", json={"url": TT_URL, "source": FB_HTML}).status_code == 400


def test_source_clipboard_holds_link_not_source(client, monkeypatch):
    # Trường hợp thật: bộ nhớ tạm còn link view-source thay vì mã nguồn đã chép
    monkeypatch.setattr(appmod, "read_clipboard", lambda: "view-source:" + FB_URL)
    r = client.post("/api/source", json={"url": FB_URL})
    assert r.status_code == 400 and "đường link" in r.get_json()["message"] and "Ctrl+U" in r.get_json()["message"]


def test_source_pasted_directly(client, monkeypatch):
    monkeypatch.setattr(appmod, "read_clipboard", lambda: "không được đọc clipboard khi đã dán")
    monkeypatch.setattr(appmod, "info_from_source", lambda ydl, url, html: dict(FB_PRIVATE_INFO, html=html))
    data = client.post("/api/source", json={"url": FB_URL, "source": FB_HTML}).get_json()
    assert data["ok"] and appmod.SOURCES[data["token"]]["html"] == FB_HTML


def test_source_extract_error_is_friendly(client, monkeypatch):
    def boom(ydl, url, html):
        raise DownloadError("ERROR: Cannot parse data")
    monkeypatch.setattr(appmod, "info_from_source", boom)
    r = client.post("/api/source", json={"url": FB_URL, "source": FB_HTML})
    assert r.status_code == 422 and "mã nguồn" in r.get_json()["message"]


def test_download_with_expired_token(client):
    r = client.post("/api/download", json={"url": FB_URL, "format": "hd", "token": "abcdef12"})
    assert r.status_code == 400 and "hết hạn" in r.get_json()["message"]


def test_open_video_in_default_browser(client):
    assert client.post("/api/open-video", json={"url": FB_URL}).get_json()["ok"]
    assert REVEALED == [FB_URL]
    assert client.post("/api/open-video", json={"url": TT_URL}).status_code == 400
    assert client.post("/api/open-video", json={"url": FB_URL + '" --evil'}).status_code == 400
    assert client.post("/api/open-video", json={"url": FB_URL.replace("https", "http")}).status_code == 400
    assert REVEALED == [FB_URL]


def test_download_rejects_bad_input(client):
    assert client.post("/api/download", json={"url": "https://x.com/a", "format": "best"}).status_code == 400
    assert client.post("/api/download", json={"url": TT_URL, "format": "a;rm -rf"}).status_code == 400
    r = client.post("/api/download", json={"url": TT_URL, "format": "download"})
    assert r.status_code == 400 and "logo" in r.get_json()["message"]


def test_download_default_saves_to_desktop_folder(client):
    r = client.post("/api/download", json={"url": TT_URL, "format": "h264_540p_1-0"})
    data = r.get_json()
    assert r.status_code == 200 and data["ok"] and data["file"] == "tiktok_123.mp4"
    assert FakeYDL.last_opts["format"] == "h264_540p_1-0"
    saved = Path(data["saved_to"])
    assert saved.parent == SAVE_TMP and saved.read_bytes() == b"video"
    assert not (Path(DL_TMP) / "tiktok_123.mp4").exists()  # đã chuyển khỏi thư mục tạm
    assert REVEALED == [saved]  # lưu xong mở thư mục chứa video

    # Tải lại cùng video: không ghi đè file cũ
    data2 = client.post("/api/download", json={"url": TT_URL, "format": "h264_540p_1-0"}).get_json()
    assert data2["file"] == "tiktok_123 (1).mp4" and saved.exists()


def test_progress_reported_while_downloading_then_cleared(client):
    seen = []
    FakeYDL.on_progress = lambda: seen.append(client.get("/api/progress?job=abc123").get_json())
    r = client.post("/api/download", json={"url": TT_URL, "format": "h264_540p_1-0", "job": "abc123"})
    assert r.get_json()["ok"]
    assert seen == [{"ok": True, "stage": "downloading", "downloaded": 50, "total": 100, "speed": 10}]
    assert "abc123" not in appmod.PROGRESS  # tải xong thì xoá
    assert client.get("/api/progress?job=abc123").get_json() == {"ok": True, "stage": "waiting"}


def test_progress_rejects_bad_job(client):
    assert client.get("/api/progress?job=../x").status_code == 400
    r = client.post("/api/download", json={"url": TT_URL, "format": "h264_540p_1-0", "job": "a b"})
    assert r.status_code == 400


def test_info_estimates_size_from_bitrate(client):
    FakeYDL.result = dict(TT_INFO, duration=10)
    sizes = {c["format"]: c["size"] for c in client.post("/api/info", json={"url": TT_URL}).get_json()["choices"]
             if not c.get("convert")}
    assert sizes["h264_540p_1-0"] == 2000          # nền tảng có báo dung lượng
    assert sizes["bytevc1_720p_1-0"] == 900 * 125 * 10  # ước tính: kbps x thời lượng
    assert sizes["mp3"] == 240000


def fake_ffmpeg(code: int, seen: list):
    """Giả lập ffmpeg -progress: in tiến trình 0s -> 2.5s -> 10s, ghi file kết quả nếu thành công."""
    class FakePopen:
        def __init__(self, cmd, **kw):
            self.cmd = cmd
            seen.append(("cmd", cmd))
            self.stderr = io.BytesIO(b"" if code == 0 else b"boom")
            self.stdout = self.lines()

        def lines(self):
            for us in ("N/A", "2500000", "10000000"):
                yield f"out_time_us={us}\n".encode()
                seen.append(dict(appmod.PROGRESS.get("job1") or {}))  # tiến trình giao diện thấy lúc này

        def wait(self):
            if code == 0:
                Path(self.cmd[-1]).write_bytes(b"h264")
            return code
    return FakePopen


def test_download_convert_to_h264_with_percent(client, monkeypatch):
    seen = []
    FakeYDL.result = dict(TT_INFO, duration=10)
    monkeypatch.setattr(appmod.subprocess, "Popen", fake_ffmpeg(0, seen))
    data = client.post("/api/download", json={"url": TT_URL, "format": "bytevc1_720p_1-0", "convert": True,
                                              "job": "job1"}).get_json()
    assert data["ok"] and data["file"] == "tiktok_123_h264.mp4"
    assert Path(data["saved_to"]).read_bytes() == b"h264"
    assert "libx264" in seen[0][1] and "-progress" in seen[0][1]
    assert [(s["stage"], s["percent"]) for s in seen[1:]] == [("converting", 0), ("converting", 25), ("converting", 99)]
    assert not (Path(DL_TMP) / "tiktok_123.mp4").exists()  # xoá bản H.265 tạm


def test_download_convert_failure_keeps_original(client, monkeypatch):
    monkeypatch.setattr(appmod.subprocess, "Popen", fake_ffmpeg(1, []))
    data = client.post("/api/download", json={"url": TT_URL, "format": "bytevc1_720p_1-0", "convert": True}).get_json()
    assert data["ok"] and data["file"].startswith("tiktok_123") and "bản gốc" in data["note"]
    assert Path(data["saved_to"]).read_bytes() == b"video"


def test_download_convert_ffmpeg_blocked_keeps_original(client, monkeypatch):
    def blocked(*a, **k):
        raise PermissionError("blocked by antivirus")
    monkeypatch.setattr(appmod.subprocess, "Popen", blocked)
    data = client.post("/api/download", json={"url": TT_URL, "format": "bytevc1_720p_1-0", "convert": True}).get_json()
    assert data["ok"] and "bản gốc" in data["note"]


def test_each_download_uses_own_temp_dir_and_cleans_it(client):
    dirs = []
    FakeYDL.on_progress = lambda: dirs.append(Path(FakeYDL.last_opts["outtmpl"]).parent)
    client.post("/api/download", json={"url": TT_URL, "format": "h264_540p"})
    client.post("/api/download", json={"url": TT_URL, "format": "h264_540p"})
    assert len(set(dirs)) == 2 and all(d.parent == Path(DL_TMP) and not d.exists() for d in dirs)


def test_info_reports_folder_picker_availability(client, monkeypatch):
    assert client.post("/api/info", json={"url": TT_URL}).get_json()["can_pick"] is False
    monkeypatch.setattr(appmod, "LAUNCHER", "launcher.exe")
    assert client.post("/api/info", json={"url": TT_URL}).get_json()["can_pick"] is True


def test_download_folder_saves_to_chosen_folder(client, monkeypatch, tmp_path):
    monkeypatch.setattr(appmod, "LAUNCHER", "launcher.exe")
    monkeypatch.setattr(appmod, "pick_folder", lambda: tmp_path / "Chọn")
    data = client.post("/api/download", json={"url": TT_URL, "format": "h264_540p_1-0",
                                              "save": "folder"}).get_json()
    assert data["ok"] and Path(data["saved_to"]) == tmp_path / "Chọn" / "tiktok_123.mp4"
    assert REVEALED == [Path(data["saved_to"])]


def test_download_folder_cancelled_downloads_nothing(client, monkeypatch):
    monkeypatch.setattr(appmod, "LAUNCHER", "launcher.exe")
    monkeypatch.setattr(appmod, "pick_folder", lambda: None)
    r = client.post("/api/download", json={"url": TT_URL, "format": "h264_540p_1-0", "save": "folder"})
    data = r.get_json()
    assert r.status_code == 200 and data["ok"] is False and data["cancelled"] is True
    assert FakeYDL.last_opts is None and REVEALED == []  # chưa tải gì


def test_download_folder_needs_launcher(client):
    r = client.post("/api/download", json={"url": TT_URL, "format": "h264_540p_1-0", "save": "folder"})
    assert r.status_code == 400 and ".exe" in r.get_json()["message"]


def test_pick_folder_reads_launcher_output(monkeypatch):
    class R:
        def __init__(self, code, out):
            self.returncode, self.stdout = code, out.encode("utf-8")
    monkeypatch.setattr(appmod, "LAUNCHER", "launcher.exe")
    monkeypatch.setattr(appmod.subprocess, "run", lambda *a, **k: R(0, "D:\\Video tải\r\n"))
    assert appmod.pick_folder() == Path("D:\\Video tải")
    monkeypatch.setattr(appmod.subprocess, "run", lambda *a, **k: R(1, ""))
    assert appmod.pick_folder() is None


def test_download_mp3_avoids_watermarked_source(client):
    client.post("/api/download", json={"url": TT_URL, "format": "mp3"})
    assert "download" in FakeYDL.last_opts["format"]  # có bộ lọc format_id!^=download
    assert FakeYDL.last_opts["postprocessors"][0]["preferredcodec"] == "mp3"


def test_download_error_returns_422(client):
    FakeYDL.error = DownloadError("Video unavailable")
    r = client.post("/api/download", json={"url": TT_URL, "format": "h264_540p_1-0"})
    assert r.status_code == 422 and r.get_json()["ok"] is False


@pytest.mark.parametrize("clip, expected", [
    ("https://vt.tiktok.com/ZSsKsqSFj/", "https://vt.tiktok.com/ZSsKsqSFj/"),
    ("Xem video này nhé: https://www.facebook.com/watch/?v=456 hay lắm", FB_URL),
    ("(https://www.tiktok.com/@a/video/1).", "https://www.tiktok.com/@a/video/1"),
    ("https://youtu.be/abc123?si=x", "https://youtu.be/abc123?si=x"),
])
def test_clipboard_returns_supported_link(client, monkeypatch, clip, expected):
    monkeypatch.setattr(appmod, "read_clipboard", lambda: clip)
    data = client.post("/api/clipboard", json={}).get_json()
    assert data["ok"] and data["url"] == expected


@pytest.mark.parametrize("clip", ["", "mật khẩu bí mật 123", "https://example.com/abc"])
def test_clipboard_never_leaks_other_content(client, monkeypatch, clip):
    monkeypatch.setattr(appmod, "read_clipboard", lambda: clip)
    r = client.post("/api/clipboard", json={})
    assert r.status_code == 400 and "url" not in r.get_json()


def test_open_folder_default_then_last_used(client, monkeypatch, tmp_path):
    data = client.post("/api/open-folder", json={}).get_json()
    assert data["ok"] and REVEALED == [SAVE_TMP] and SAVE_TMP.is_dir()

    monkeypatch.setattr(appmod, "LAUNCHER", "launcher.exe")
    monkeypatch.setattr(appmod, "pick_folder", lambda: tmp_path)
    client.post("/api/download", json={"url": TT_URL, "format": "h264_540p_1-0", "save": "folder"})
    REVEALED.clear()
    client.post("/api/open-folder", json={})
    assert REVEALED == [tmp_path]  # mở thư mục vừa lưu gần nhất


def test_rejects_foreign_host(client, monkeypatch):
    monkeypatch.setattr(appmod, "read_clipboard", lambda: TT_URL)
    r = client.post("/api/clipboard", json={}, headers={"Host": "evil.example:5000"})
    assert r.status_code == 403
    assert client.post("/api/clipboard", json={}, headers={"Host": "127.0.0.1:5000"}).status_code == 200


# ---- YouTube ----
YT_URL = "https://www.youtube.com/watch?v=yt1"
YT_INFO = {
    "id": "yt1", "title": "Video YouTube", "webpage_url": YT_URL, "duration": 10,
    "formats": [
        {"format_id": "140", "ext": "m4a", "vcodec": "none", "acodec": "mp4a.40.2", "abr": 128, "protocol": "https", "filesize": 100},
        {"format_id": "140-drc", "ext": "m4a", "vcodec": "none", "acodec": "mp4a.40.2", "abr": 129, "protocol": "https", "filesize": 100},
        {"format_id": "251", "ext": "webm", "vcodec": "none", "acodec": "opus", "abr": 160, "protocol": "https", "filesize": 100},
        {"format_id": "137", "ext": "mp4", "vcodec": "avc1.640028", "acodec": "none", "width": 1920, "height": 1080, "tbr": 4000, "protocol": "https", "filesize": 1000},
        {"format_id": "248", "ext": "webm", "vcodec": "vp9", "acodec": "none", "width": 1920, "height": 1080, "tbr": 2500, "protocol": "https", "filesize": 800},
        {"format_id": "270", "ext": "mp4", "vcodec": "avc1.640028", "acodec": "none", "width": 1920, "height": 1080, "tbr": 9000, "protocol": "m3u8_native"},
        {"format_id": "313", "ext": "webm", "vcodec": "vp9", "acodec": "none", "width": 3840, "height": 2160, "tbr": 20000, "protocol": "https", "filesize": 5000},
    ],
}


def test_youtube_choices_prefer_h264_and_m4a(client):
    FakeYDL.result = YT_INFO
    data = client.post("/api/info", json={"url": YT_URL}).get_json()
    assert data["ok"] and data["platform"] == "youtube"
    fmts = [(c["format"], bool(c.get("convert"))) for c in data["choices"]]
    # 4K chỉ có VP9 -> có thêm dòng chuyển H.264; 1080p chọn H.264 qua https (không lấy m3u8); tiếng M4A thường (không -drc)
    assert fmts == [("313+140", False), ("313+140", True), ("137+140", False), ("mp3", False)]
    assert data["choices"][0]["size"] == 5100 and "có máy không mở được" in data["choices"][0]["label"]


def test_youtube_download_merges_to_mp4(client):
    FakeYDL.result = YT_INFO
    r = client.post("/api/download", json={"url": YT_URL, "format": "137+140"})
    assert r.get_json()["ok"]
    assert FakeYDL.last_opts["format"] == "137+140" and FakeYDL.last_opts["merge_output_format"] == "mp4"


def test_youtube_bot_check_is_friendly(client):
    FakeYDL.error = DownloadError("ERROR: [youtube] yt1: Sign in to confirm you’re not a bot")
    r = client.post("/api/info", json={"url": YT_URL})
    assert r.status_code == 422 and "chống bot" in r.get_json()["message"]



# ---- Lỗi tìm thấy khi rà soát ----
@pytest.mark.parametrize("path, body", [
    ("/api/info", {"url": None}), ("/api/info", [1]), ("/api/download", {"url": 5, "format": []}),
    ("/api/source", {"url": FB_URL, "source": 123}), ("/api/open-video", {"url": None}),
])
def test_bad_json_types_return_400_not_500(client, monkeypatch, path, body):
    monkeypatch.setattr(appmod, "read_clipboard", lambda: "")
    assert client.post(path, json=body).status_code == 400


@pytest.mark.parametrize("path", ["/api/open-folder", "/api/clipboard", "/api/download"])
def test_form_post_from_other_site_is_blocked(client, path):
    r = client.post(path, data={"x": "1"})  # form HTML: không cần preflight nên phải chặn ở máy chủ
    assert r.status_code == 415 and not REVEALED


def test_playlist_links_only_take_first_video(client):
    client.post("/api/info", json={"url": "https://www.youtube.com/playlist?list=PL1"})
    assert FakeYDL.last_opts["playlist_items"] == "1"


def test_download_empty_playlist_returns_json_error(client):
    FakeYDL.result = {"id": "pl", "_type": "playlist", "entries": [None]}
    r = client.post("/api/download", json={"url": YT_URL, "format": "18"})
    assert r.status_code == 500 and r.get_json()["ok"] is False and not REVEALED


def test_facebook_login_message_points_to_nav_button():
    assert "Tải video FB riêng tư" in appmod.friendly_error(DownloadError("login required"), "facebook")


def test_youtube_private_video_message(client):
    FakeYDL.error = DownloadError("ERROR: [youtube] x: Private video. Sign in if you've been granted access")
    r = client.post("/api/info", json={"url": YT_URL})
    assert r.status_code == 422 and "riêng tư" in r.get_json()["message"]


def test_clean_temp_removes_leftovers(monkeypatch, tmp_path):
    (tmp_path / "a.mp4.part").write_bytes(b"x")
    (tmp_path / "job").mkdir()
    (tmp_path / "job" / "b.mp4").write_bytes(b"x")
    monkeypatch.setattr(appmod, "DL_DIR", tmp_path)
    appmod.clean_temp()
    assert not list(tmp_path.iterdir())
