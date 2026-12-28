// Tự cập nhật phần mềm. Bản phát hành (cong-cu/dong-goi.ps1) có phien-ban.json: danh sách SHA-256 của mọi tệp, ký bằng khóa riêng.
// Máy chủ: kiểm tra bản mới -> tải, xác thực -> khóa thao tác -> sao lưu -> tiến trình phụ thay tệp, chạy bản mới, lỗi thì quay lui.
// Máy trạm: lấy tệp exe từ máy chủ qua mạng nội bộ, tự xác thực cùng chữ ký.
//
// data\cap-nhat\  moi\            bản mới đã giải nén và kiểm tra
//                 cu\             exe + www của bản trước (giữ tới lần cập nhật sau)
//                 dang-thay.json  có tệp này = đang cập nhật dở. Mọi bước thay tệp chạy lại được, nên mất điện lúc nào
//                                 thì lần khởi động sau tiến trình phụ làm tiếp từ đó.
//                 ket-qua.json    kết quả lần cập nhật gần nhất
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

class BanMoi
{
    public string PhienBan, Ngay, GhiChu;
    public Dictionary<string, string> Tep = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
}

static class CapNhat
{
    const string TEN_TT = "phien-ban.json", TEN_EXE = "Quản lý văn bản đến.exe", TEN_HD = "HUONG-DAN.txt";
    const long MAX_GOI = 150L * 1024 * 1024, MAX_BUNG = 400L * 1024 * 1024;
    const string CHU_CHO = "Máy chủ đang cập nhật, vui lòng chờ ít phút";

    static string Exe { get { return System.Reflection.Assembly.GetExecutingAssembly().Location; } }
    static string Root { get { return Path.GetDirectoryName(Exe); } }
    static string Dir { get { return Path.Combine(Root, "data", "cap-nhat"); } }
    static string TepDo { get { return Path.Combine(Dir, "dang-thay.json"); } }
    static string TepKq { get { return Path.Combine(Dir, "ket-qua.json"); } }

    // ===================== Xác thực =====================
    public static bool MoiHon(string a, string b) { return new Version(a) > new Version(b); }

    // Đọc phien-ban.json; chữ ký hoặc nội dung không đúng thì báo lỗi
    public static BanMoi DocThongTin(string json)
    {
        byte[] nd, ck;
        try
        {
            var d = (Dictionary<string, object>)App.Json.DeserializeObject(json);
            nd = Convert.FromBase64String((string)d["noiDung"]); ck = Convert.FromBase64String((string)d["chuKy"]);
        }
        catch (Exception) { throw new Exception("Thông tin phiên bản không đọc được"); }
        using (var rsa = new RSACryptoServiceProvider())
        {
            rsa.PersistKeyInCsp = false;
            rsa.FromXmlString(KhoaCapNhat.KHOA);
            if (!rsa.VerifyData(nd, "SHA256", ck)) throw new Exception("Chữ ký của bản cập nhật không đúng, không cài");
        }
        var o = (Dictionary<string, object>)App.Json.DeserializeObject(Encoding.UTF8.GetString(nd));
        var b = new BanMoi { PhienBan = (string)o["phienBan"], Ngay = (string)o["ngay"], GhiChu = (string)o["ghiChu"] };
        if ((string)o["phanMem"] != "quan-ly-van-ban-den" || !Regex.IsMatch(b.PhienBan, @"^\d{1,4}\.\d\.\d$")) throw new Exception("Bản cập nhật không phải của phần mềm này");
        foreach (var kv in (Dictionary<string, object>)o["tep"])
        {
            // chỉ tệp chương trình, hướng dẫn và www: gói không bao giờ ghi được vào data hay ra ngoài thư mục phần mềm
            if (kv.Key != TEN_EXE && kv.Key != TEN_HD && !(kv.Key.StartsWith("www/") && kv.Key.IndexOfAny(new[] { '\\', ':' }) < 0
                && kv.Key.Split('/').All(x => x.Length > 0 && !x.EndsWith(".") && !x.EndsWith(" "))))
                throw new Exception("Bản cập nhật có tệp không hợp lệ: " + kv.Key);
            b.Tep.Add(kv.Key, (string)kv.Value);
        }
        if (!b.Tep.ContainsKey(TEN_EXE) || !b.Tep.ContainsKey("www/index.html")) throw new Exception("Bản cập nhật thiếu tệp");
        return b;
    }

    static string Bam(Stream s) { using (var h = SHA256.Create()) return BitConverter.ToString(h.ComputeHash(s)).Replace("-", ""); }
    public static string Bam(string tep) { using (var s = File.OpenRead(tep)) return Bam(s); }

    // Giải nén gói vào thư mục dich, kiểm tra từng tệp theo danh sách đã ký
    public static BanMoi GiaiNen(string goi, string dich)
    {
        XoaThuMuc(dich); Directory.CreateDirectory(dich);
        ZipArchive z;
        try { z = ZipFile.OpenRead(goi); } catch (InvalidDataException) { throw new Exception("Tệp không phải gói cập nhật hoặc bị hỏng"); }
        using (z)
        {
            var e0 = z.GetEntry(TEN_TT);
            if (e0 == null) throw new Exception("Tệp không phải gói cập nhật của phần mềm này");
            string tt; using (var s = e0.Open()) tt = DocChu(s);
            var b = DocThongTin(tt);
            if (!MoiHon(b.PhienBan, App.PhienBan)) throw new Exception("Bản " + b.PhienBan + " không mới hơn bản đang dùng (" + App.PhienBan + ")");
            long tong = 0; var con = new HashSet<string>(b.Tep.Keys, StringComparer.OrdinalIgnoreCase);
            foreach (var e in z.Entries)
            {
                if (e.FullName == TEN_TT) continue;
                if (!con.Remove(e.FullName)) throw new Exception("Gói cập nhật có tệp lạ: " + e.FullName);
                string f = Path.Combine(dich, e.FullName.Replace('/', '\\'));
                Directory.CreateDirectory(Path.GetDirectoryName(f));
                using (var vao = e.Open()) using (var ra = File.Create(f)) { tong += Chep(vao, ra, MAX_BUNG - tong); ra.Flush(true); }
                if (!string.Equals(Bam(f), b.Tep[e.FullName], StringComparison.OrdinalIgnoreCase)) throw new Exception("Tệp " + e.FullName + " trong gói cập nhật bị hỏng hoặc bị sửa");
            }
            if (con.Count > 0) throw new Exception("Gói cập nhật thiếu tệp " + con.First());
            File.WriteAllText(Path.Combine(dich, TEN_TT), tt);
            return b;
        }
    }

    // Giới hạn tính trên số byte thật: kích thước ghi trong zip hay Content-Length có thể khai sai
    static long Chep(Stream vao, Stream ra, long max)
    {
        var bo = new byte[65536]; int n; long tong = 0;
        while ((n = vao.Read(bo, 0, bo.Length)) > 0) { if ((tong += n) > max) throw new Exception("Dữ liệu cập nhật quá lớn"); ra.Write(bo, 0, n); }
        return tong;
    }
    static string DocChu(Stream s) { using (var ms = new MemoryStream()) { Chep(s, ms, 4 * 1024 * 1024); return Encoding.UTF8.GetString(ms.ToArray()); } }

    static void XoaThuMuc(string d) { if (Directory.Exists(d)) Directory.Delete(d, true); }

    // ===================== Tải =====================
    static HttpWebRequest YeuCau(string url)
    {
        ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072;   // TLS 1.2: máy cũ không bật sẵn, GitHub bắt buộc
        var rq = (HttpWebRequest)WebRequest.Create(url);
        rq.UserAgent = "QLVB"; rq.Timeout = 20000; rq.ReadWriteTimeout = 30000;
        if (rq.Proxy != null) rq.Proxy.Credentials = CredentialCache.DefaultCredentials;
        return rq;
    }
    static void Tai(HttpWebRequest rq, Stream ra, long max)
    {
        using (var rs = rq.GetResponse()) using (var s = rs.GetResponseStream())
        {
            long tong = Chep(s, ra, max);
            if (rs.ContentLength >= 0 && tong != rs.ContentLength) throw new Exception("Kết nối bị ngắt khi đang tải");
        }
    }
    static string TaiChu(HttpWebRequest rq) { using (var ms = new MemoryStream()) { Tai(rq, ms, 4 * 1024 * 1024); return Encoding.UTF8.GetString(ms.ToArray()); } }

    // ===================== Máy chủ: kiểm tra bản mới =====================
    static readonly object khoaKiem = new object();
    static volatile BanMoi moi; static volatile string loiKiem; static DateTime lucKiem;
    static int dangCai; static volatile string buoc, loiCai;

    static bool TuKiem { get { return App.CaiDat("capNhatTuKiem") != "0"; } }
    static bool TuCai { get { return App.CaiDat("capNhatTuCai") == "1"; } }

    public static void KiemTra()
    {
        lock (khoaKiem)
        {
            lucKiem = DateTime.Now;
            try
            {
                var b = DocThongTin(TaiChu(YeuCau(KhoaCapNhat.GOC + "qlvb-moi-nhat/" + TEN_TT)));
                moi = MoiHon(b.PhienBan, App.PhienBan) ? b : null; loiKiem = null;
                if (moi != null) App.Log("Có bản cập nhật " + b.PhienBan);
            }
            catch (Exception e)   // giữ bản mới đã thấy ở lần trước: mất mạng tạm thời không làm mất thông báo
            {
                loiKiem = (e is WebException ? "Không kết nối được tới nơi tải bản cập nhật: " : "") + e.Message;
                App.Log("Kiểm tra bản mới: " + loiKiem);
            }
        }
    }

    // Luồng nền: kiểm tra định kỳ; bật "Tự cài" thì cài từ 0 đến 5 giờ sáng (mỗi ngày thử một lần, bản đã lỗi thì không tự cài lại)
    public static void VongKiemTra()
    {
        Thread.Sleep(KhoaCapNhat.CHO_DAU * 1000);
        string daThu = null;
        while (true)
        {
            try
            {
                if (TuKiem && (DateTime.Now - lucKiem).TotalSeconds >= KhoaCapNhat.CHU_KY) KiemTra();
                var b = moi; var kq = KetQua(); string nay = DateTime.Now.ToString("yyyyMMdd");
                bool daLoi = b != null && kq != null && !(bool)kq["ok"] && (string)kq["den"] == b.PhienBan;
                if (b != null && TuCai && (DateTime.Now.Hour < 5 || KhoaCapNhat.THU) && daThu != nay && !daLoi && Giu()) { daThu = nay; BatDau(null, b, false); }
            }
            catch (Exception e) { App.Log("Lỗi tự kiểm tra bản mới: " + e.Message); }
            Thread.Sleep(KhoaCapNhat.THU ? 1000 : 60000);
        }
    }

    static Dictionary<string, object> KetQua()
    {
        try { return File.Exists(TepKq) ? (Dictionary<string, object>)App.Json.DeserializeObject(File.ReadAllText(TepKq)) : null; }
        catch (Exception) { return null; }
    }

    // Trang Giới thiệu (ai cũng xem được): phiên bản đang chạy, ngày và nội dung lần cập nhật gần nhất. Giải nén cài mới: ngày phát hành;
    // không cài từ gói phát hành (chạy từ thư mục mã nguồn): không có ngày, ghi chú
    public static Dictionary<string, object> GanNhat()
    {
        string tt = ThongTinChoTram();
        var b = tt == null ? null : DocThongTin(tt); var k = KetQua();
        if (k != null && !((bool)k["ok"] && (string)k["den"] == App.PhienBan)) k = null;   // lần cập nhật hỏng, hoặc sau đó đã chép tay bản khác
        return new Dictionary<string, object> { { "phienBan", App.PhienBan }, { "ngay", k != null ? ((string)k["luc"]).Substring(0, 10) : b == null ? null : b.Ngay },
            { "tu", k == null ? null : k["tu"] }, { "ghiChu", b == null ? null : b.GhiChu } };
    }

    public static Dictionary<string, object> TinhTrang()
    {
        var b = moi;
        return new Dictionary<string, object> { { "phienBan", App.PhienBan }, { "tuKiem", TuKiem }, { "tuCai", TuCai },
            { "moi", b == null ? null : new Dictionary<string, object> { { "phienBan", b.PhienBan }, { "ngay", b.Ngay }, { "ghiChu", b.GhiChu } } },
            { "lucKiem", lucKiem == default(DateTime) ? null : lucKiem.ToString("yyyy-MM-dd HH:mm:ss") }, { "loiKiem", loiKiem },
            { "dangCai", dangCai != 0 }, { "buoc", buoc }, { "loiCai", loiCai }, { "dangDung", App.SoNguoiDangDung() }, { "ketQua", KetQua() } };
    }

    // ===================== Máy chủ: cài =====================
    static bool Giu() { return Interlocked.CompareExchange(ref dangCai, 1, 0) == 0; }

    public static void CaiBanMoi(Dictionary<string, object> u)
    {
        var b = moi;
        if (b == null) throw new HttpError(400, "Chưa có bản mới để cài");
        if (!Giu()) throw new HttpError(409, "Đang cập nhật rồi");
        BatDau(u, b, false);
    }
    // Quản trị viên chọn gói .zip (máy chủ không có Internet): xác thực ngay để báo lỗi tại chỗ
    public static string CaiTuTep(Dictionary<string, object> u, byte[] goi)
    {
        if (!Giu()) throw new HttpError(409, "Đang cập nhật rồi");
        BanMoi b;
        try
        {
            Directory.CreateDirectory(Dir);
            string f = Path.Combine(Dir, "goi.zip"); File.WriteAllBytes(f, goi);
            try { b = GiaiNen(f, Path.Combine(Dir, "moi")); } finally { File.Delete(f); }
        }
        catch (Exception e) { dangCai = 0; throw new HttpError(400, App.LoiRo(e) ?? e.Message); }
        BatDau(u, b, true);
        return b.PhienBan;
    }

    static void BatDau(Dictionary<string, object> u, BanMoi b, bool daGiaiNen)
    {
        loiCai = null; buoc = "Đang tải bản " + b.PhienBan;
        var t = new Thread(() =>
        {
            try { Cai(u, b, daGiaiNen); }
            catch (Exception e)
            {
                try { File.Delete(TepDo); } catch (Exception) { }
                loiCai = App.LoiRo(e) ?? e.Message; buoc = null; App.dangKhoa = false; dangCai = 0;
                App.Log("Cập nhật lên " + b.PhienBan + " không thực hiện được: " + e);
            }
        });
        t.IsBackground = true; t.Start();
    }

    static void Cai(Dictionary<string, object> u, BanMoi b, bool daGiaiNen)
    {
        Directory.CreateDirectory(Dir);
        string moiDir = Path.Combine(Dir, "moi");
        if (!daGiaiNen)
        {
            string goi = Path.Combine(Dir, "goi.zip");
            try
            {
                using (var f = File.Create(goi)) Tai(YeuCau(KhoaCapNhat.GOC + "qlvb-v" + b.PhienBan + "/quan-ly-van-ban-den-" + b.PhienBan + ".zip"), f, MAX_GOI);
                buoc = "Đang kiểm tra gói cập nhật";
                if (GiaiNen(goi, moiDir).PhienBan != b.PhienBan) throw new Exception("Gói tải về không đúng phiên bản");
            }
            finally { File.Delete(goi); }
        }
        // Từ đây mọi yêu cầu mới bị từ chối; việc đang làm dở (đang tải tệp lên…) được làm nốt
        buoc = "Đang chờ các thao tác dở"; App.dangKhoa = true; Thread.MemoryBarrier();   // đặt khóa xong mới đếm (xem App.VaoXuLy)
        var dau = DateTime.UtcNow;
        while (App.dangXuLy > 0)
        {
            if ((DateTime.UtcNow - dau).TotalSeconds > KhoaCapNhat.CHO_XONG) throw new Exception("Có thao tác chưa xong sau " + KhoaCapNhat.CHO_XONG + " giây, đã hủy cập nhật");
            Thread.Sleep(100);
        }
        buoc = "Đang sao lưu dữ liệu";
        App.Log(u, "Cập nhật phần mềm", null, "Từ " + App.PhienBan + " lên " + b.PhienBan + (u == null ? " (tự động)" : ""));
        string ban = App.SaoLuuCsdl();   // chỉ CSDL: chép tệp đính kèm sang USB có thể mất nhiều phút mà mọi người đang bị khóa; máy chủ mở lại sẽ chép ngay
        // để mọi máy trạm kịp hỏi trạng thái và hiện hộp chờ trước khi máy chủ tắt
        var con = TimeSpan.FromSeconds(KhoaCapNhat.CHO_TRAM) - (DateTime.UtcNow - dau);
        if (con > TimeSpan.Zero) Thread.Sleep(con);
        buoc = "Đang cài đặt";
        XoaThuMuc(Path.Combine(Dir, "cu")); XoaThuMuc(Path.Combine(Dir, "hong"));
        GhiDo(new Dictionary<string, object> { { "buoc", "thay" }, { "tu", App.PhienBan }, { "den", b.PhienBan }, { "banSaoLuu", ban },
            { "cong", App.congDangMo }, { "thamSo", App.thamSo.Where(x => x != "--sau-cap-nhat").ToArray() } });
        ChayTienTrinhPhu(Process.GetCurrentProcess().Id);
        App.Log("Đang cập nhật lên " + b.PhienBan + ": máy chủ tạm tắt.");
        Environment.Exit(0);
    }

    // Ghi hẳn xuống đĩa rồi mới đổi tên: mất điện không để lại tệp dở (dang-thay.json hỏng thì máy chủ không mở được nữa)
    static void GhiAn(string f, object o)
    {
        byte[] b = Encoding.UTF8.GetBytes(App.Json.Serialize(o));
        using (var s = File.Create(f + ".tam")) { s.Write(b, 0, b.Length); s.Flush(true); }
        if (File.Exists(f)) File.Replace(f + ".tam", f, null); else File.Move(f + ".tam", f);
    }
    static void GhiDo(object o) { GhiAn(TepDo, o); }

    // Tiến trình phụ chạy từ CHÍNH đường dẫn exe (đổi tên được khi đang chạy): quy tắc tường lửa theo chương trình vẫn đúng
    // UseShellExecute = true: tiến trình con không thừa kế cổng mạng đang mở, nếu không máy chủ tắt rồi cổng vẫn bị giữ
    static void ChayTienTrinhPhu(int pid)
    {
        using (Process.Start(new ProcessStartInfo(Exe, "cap-nhat-phu " + pid) { UseShellExecute = true, WorkingDirectory = Root })) { }
    }

    static string TenKhoa { get { using (var h = SHA256.Create()) return "Global\\QLVB-CN-" + BitConverter.ToString(h.ComputeHash(Encoding.UTF8.GetBytes(Root.ToLowerInvariant()))).Replace("-", ""); } }
    static bool PhuDangChay()
    {
        using (var m = new Mutex(false, TenKhoa))
        {
            try { if (!m.WaitOne(0)) return true; } catch (AbandonedMutexException) { }
            m.ReleaseMutex(); return false;
        }
    }

    // Gọi đầu tiên khi máy chủ khởi động. false = không chạy tiếp (đang cập nhật, hoặc vừa giao cho tiến trình phụ làm nốt lần dở)
    public static bool KhiKhoiDong(bool sauCapNhat, bool imLang)
    {
        if (sauCapNhat)
        {
            App.dangKhoa = true;   // chỉ mở cho người dùng khi tiến trình phụ xác nhận bản mới chạy tốt (xóa dang-thay.json)
            var t = new Thread(() =>
            {
                while (File.Exists(TepDo) && PhuDangChay()) Thread.Sleep(200);
                // Tiến trình phụ bị tắt ngang: tự chốt trước khi mở cho người dùng, nếu không lần khởi động sau
                // có thể quay lui về bản sao lưu và mất dữ liệu nhập từ lúc này
                try { if (File.Exists(TepDo)) HoanTat(DocDo()); }
                catch (Exception e) { App.Log("Không chốt được lần cập nhật: " + e.Message); return; }
                App.dangKhoa = false;
            });
            t.IsBackground = true; t.Start();
            return true;
        }
        if (!File.Exists(TepDo)) return true;
        if (!PhuDangChay()) ChayTienTrinhPhu(-1);   // lần trước mất điện / bị tắt giữa chừng; -1: không có máy chủ nào phải chờ tắt
        if (!imLang) System.Windows.Forms.MessageBox.Show(CHU_CHO + ".", "Quản lý văn bản", System.Windows.Forms.MessageBoxButtons.OK, System.Windows.Forms.MessageBoxIcon.Information);
        return false;
    }

    // ===================== Tiến trình phụ =====================
    static void NhatKy(string s)
    {
        try { File.AppendAllText(Path.Combine(Root, "data", "nhat-ky-may-chu.txt"), "[" + DateTime.Now.ToString("dd/MM/yyyy HH:mm:ss") + "] [Cập nhật] " + s + "\r\n"); }
        catch (Exception) { }   // máy chủ đang giữ tệp nhật ký: kết quả vẫn có trong ket-qua.json
    }

    public static void ChayPhu(int pid)
    {
        using (var m = new Mutex(false, TenKhoa))
        {
            try { if (!m.WaitOne(0)) return; } catch (AbandonedMutexException) { }
            try { ChayPhu2(pid); }
            catch (Exception e) { NhatKy("Lỗi: " + e); }
            finally { m.ReleaseMutex(); }
        }
    }

    static void ChayPhu2(int pid)
    {
        if (!File.Exists(TepDo)) return;
        var j = DocDo();
        string den = (string)j["den"], tu = (string)j["tu"]; int cong = (int)j["cong"];
        var thamSo = ((object[])j["thamSo"]).Select(x => (string)x).ToList();
        // so tên: máy chủ tắt rồi, Windows có thể đã cấp số này cho chương trình khác
        try { using (var p = Process.GetProcessById(pid)) using (var toi = Process.GetCurrentProcess()) if (p.ProcessName == toi.ProcessName && !p.WaitForExit(30000)) { p.Kill(); p.WaitForExit(10000); } }
        catch (ArgumentException) { } catch (InvalidOperationException) { }   // đã tắt

        string loi = null;
        var tam = new TraLoiTam(cong, thamSo.Contains("local"));
        try
        {
            if ((string)j["buoc"] == "thay")
            {
                try { ThayMoi(); }
                catch (Exception e) { loi = "Không thay được tệp chương trình: " + e.Message; }
                if (loi == null)
                {
                    tam.Dung();
                    Process p = null;
                    try { p = Chay(thamSo, true); loi = ChoKhoe(p, cong, den); }
                    catch (Exception e) { loi = "Không chạy được bản mới: " + e.Message; }
                    if (loi == null)
                    {
                        HoanTat(j);
                        return;
                    }
                    if (p != null) { try { p.Kill(); } catch (Exception) { } p.WaitForExit(10000); }
                    tam = new TraLoiTam(cong, thamSo.Contains("local"));
                }
                NhatKy("Cập nhật lên " + den + " lỗi, quay về " + tu + ". " + loi);
                j["buoc"] = "quay-lui"; j["loi"] = loi; GhiDo(j);
            }
            else loi = j.ContainsKey("loi") ? (string)j["loi"] : "";
            // Tệp có thể đang bị giữ (phần mềm diệt virus quét): thử lại trong 1 phút
            for (int i = 0; ; i++)
                try { QuayLui((string)j["banSaoLuu"]); break; }
                catch (Exception e) { if (i >= 60) { NhatKy("Không quay lui được: " + e); throw; } Thread.Sleep(1000); }
            GhiKq(false, tu, den, loi);
            File.Delete(TepDo);
        }
        finally { tam.Dung(); }
        Chay(thamSo, false);
        NhatKy("Đã chạy lại bản " + tu);
    }

    static Dictionary<string, object> DocDo() { return (Dictionary<string, object>)App.Json.DeserializeObject(File.ReadAllText(TepDo)); }

    static void HoanTat(Dictionary<string, object> j)
    {
        foreach (var f in new[] { TEN_HD, TEN_TT })
            try { File.Copy(Path.Combine(Dir, "moi", f), Path.Combine(Root, f), true); } catch (Exception e) { NhatKy("Không chép được " + f + ": " + e.Message); }
        GhiKq(true, (string)j["tu"], (string)j["den"], null);
        File.Delete(TepDo);
        NhatKy("Đã cập nhật từ " + j["tu"] + " lên " + j["den"]);
    }

    static void GhiKq(bool ok, string tu, string den, string loi)
    {
        GhiAn(TepKq, new Dictionary<string, object> { { "ok", ok }, { "tu", tu }, { "den", den }, { "loi", loi }, { "luc", DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") } });
    }

    static Process Chay(List<string> thamSo, bool choXacNhan)
    {
        var a = thamSo.Where(x => x != "--khong-mo-app").Concat(new[] { "--khong-mo-app" });   // cửa sổ phần mềm của người dùng vẫn đang mở
        if (choXacNhan) a = a.Concat(new[] { "--sau-cap-nhat" });
        return Process.Start(new ProcessStartInfo(Exe, string.Join(" ", a.Select(x => "\"" + (x.EndsWith("\\") ? x + "\\" : x) + "\""))) { UseShellExecute = true, WorkingDirectory = Root });
    }

    // Thay tệp: www trước, exe sau cùng. Chạy lại từ bất kỳ chỗ nào cũng được
    // shortcut: File.Replace là hai lần đổi tên; mất điện đúng giữa hai lần thì thiếu exe, phải chép lại từ data\cap-nhat\cu
    static void ThayMoi()
    {
        string cu = Path.Combine(Dir, "cu"), moiDir = Path.Combine(Dir, "moi"), www = Path.Combine(Root, "www");
        Directory.CreateDirectory(cu);
        if (Directory.Exists(Path.Combine(moiDir, "www")))
        {
            if (!Directory.Exists(Path.Combine(cu, "www"))) DoiCho(www, Path.Combine(cu, "www"));
            DoiCho(Path.Combine(moiDir, "www"), www);
        }
        string e = Path.Combine(moiDir, TEN_EXE);
        if (File.Exists(e)) ThuLai(() => File.Replace(e, Exe, Path.Combine(cu, "chuong-trinh.exe"), true));
    }

    static void QuayLui(string banSaoLuu)
    {
        string cu = Path.Combine(Dir, "cu"), hong = Path.Combine(Dir, "hong"), www = Path.Combine(Root, "www");
        // Bản mới có thể đã đổi cấu trúc CSDL. Từ lúc sao lưu chưa ai ghi thêm được gì (máy chủ khóa) nên lấy lại bản sao lưu là đủ
        string db = Path.Combine(Root, "data", "vanban.db");
        File.Copy(Path.Combine(Root, "data", "backup", banSaoLuu), db + ".quay-lui", true);
        using (var s = new FileStream(db + ".quay-lui", FileMode.Open, FileAccess.Write)) s.Flush(true);
        File.Delete(db + "-wal"); File.Delete(db + "-shm");
        if (File.Exists(db)) File.Replace(db + ".quay-lui", db, null); else File.Move(db + ".quay-lui", db);
        Directory.CreateDirectory(hong);
        if (Directory.Exists(Path.Combine(cu, "www")))
        {
            if (Directory.Exists(www)) { XoaThuMuc(Path.Combine(hong, "www")); DoiCho(www, Path.Combine(hong, "www")); }
            DoiCho(Path.Combine(cu, "www"), www);
        }
        string e = Path.Combine(cu, "chuong-trinh.exe"), h = Path.Combine(hong, "chuong-trinh.exe");
        if (File.Exists(e))   // không dùng File.Replace: tiến trình này có thể đang chạy từ chính tệp e, chỉ đổi tên được
        {
            if (File.Exists(Exe)) { File.Delete(h); File.Move(Exe, h); }
            File.Move(e, Exe);
        }
    }

    static void DoiCho(string tu, string den) { ThuLai(() => Directory.Move(tu, den)); }
    static void ThuLai(Action f)
    {
        for (int i = 0; ; i++)
            try { f(); return; }
            catch (Exception e) { if (i >= 20 || !(e is IOException || e is UnauthorizedAccessException)) throw; Thread.Sleep(500); }
    }

    // Bản mới phải trả lời đúng số phiên bản 3 lần liên tiếp; null = tốt
    static string ChoKhoe(Process p, int cong, string den)
    {
        var han = DateTime.UtcNow.AddSeconds(KhoaCapNhat.CHO_KHOE); int dat = 0; string cuoi = "";
        while (DateTime.UtcNow < han)
        {
            if (p.HasExited) return "Bản mới tự tắt ngay sau khi chạy (mã " + p.ExitCode + ")";
            try
            {
                var rq = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + cong + "/api/trang-thai");
                rq.Proxy = null; rq.Timeout = 5000; rq.ReadWriteTimeout = 5000;
                var o = (Dictionary<string, object>)App.Json.DeserializeObject(TaiChu(rq));
                if ((string)o["phienBan"] == den) { if (++dat == 3) return null; }
                else { dat = 0; cuoi = "bản đang chạy là " + o["phienBan"]; }
            }
            catch (Exception e) { dat = 0; cuoi = e.Message; }
            Thread.Sleep(500);
        }
        return "Bản mới không trả lời sau " + KhoaCapNhat.CHO_KHOE + " giây (" + cuoi + ")";
    }

    // Trả lời thay máy chủ trong lúc máy chủ tắt: máy trạm giữ hộp chờ, ai vừa mở phần mềm cũng thấy thông báo
    class TraLoiTam
    {
        TcpListener l;
        public TraLoiTam(int cong, bool local)
        {
            for (int i = 0; i < 10 && l == null; i++)
                try { var x = new TcpListener(local ? IPAddress.Loopback : IPAddress.Any, cong); x.Start(); l = x; }
                catch (SocketException) { Thread.Sleep(200); }
            var t = l; if (t == null) return;
            var th = new Thread(() => { try { while (true) { var c = t.AcceptTcpClient(); ThreadPool.QueueUserWorkItem(_ => TraLoi(c)); } } catch (Exception) { } });   // Dung() đóng cổng
            th.IsBackground = true; th.Start();
        }
        public void Dung() { if (l != null) l.Stop(); l = null; }
        static void TraLoi(TcpClient c)
        {
            try
            {
                using (c)
                {
                    c.ReceiveTimeout = c.SendTimeout = 5000;
                    var s = c.GetStream(); var bo = new byte[8192]; int n = s.Read(bo, 0, bo.Length);
                    string dau = Encoding.ASCII.GetString(bo, 0, n), path = dau.Split(' ').ElementAtOrDefault(1) ?? "";
                    bool tt = path.StartsWith("/api/trang-thai"), api = path.StartsWith("/api/");
                    string than = tt ? "{\"dangCapNhat\":true}" : api ? "{\"error\":\"" + CHU_CHO + "\"}"
                        : "<!DOCTYPE html><html lang=vi><meta charset=utf-8><meta http-equiv=refresh content=5><title>Quản lý văn bản</title>"
                          + "<body style=\"font:18px 'Segoe UI',sans-serif;display:flex;align-items:center;justify-content:center;height:90vh\"><p>" + CHU_CHO + "</p>";
                    byte[] b = Encoding.UTF8.GetBytes(than);
                    byte[] h = Encoding.ASCII.GetBytes("HTTP/1.1 " + (tt ? "200 OK" : "503 Service Unavailable") + "\r\nContent-Type: " + (api ? "application/json" : "text/html")
                        + "; charset=utf-8\r\nContent-Length: " + b.Length + "\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n");
                    s.Write(h, 0, h.Length); s.Write(b, 0, b.Length); s.Flush();
                    c.Client.Shutdown(SocketShutdown.Send);
                    while (s.Read(bo, 0, bo.Length) > 0) { }   // nhận nốt dữ liệu đang gửi, nếu không trình duyệt thấy kết nối bị ngắt
                }
            }
            catch (Exception) { }   // máy khách ngắt kết nối
        }
    }

    // ===================== Máy trạm =====================
    // Máy chủ đưa cho máy trạm: phien-ban.json của đúng bản đang chạy (null = bản này không cài từ gói phát hành)
    public static string ThongTinChoTram()
    {
        string f = Path.Combine(Root, TEN_TT);
        if (!File.Exists(f)) return null;
        string s = File.ReadAllText(f);
        try { return DocThongTin(s).PhienBan == App.PhienBan ? s : null; } catch (Exception) { return null; }
    }
    public static Stream TepExe() { return new FileStream(Exe, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete); }

    // Máy trạm mở phần mềm: máy chủ có bản mới hơn thì tải exe, xác thực rồi thay tệp của mình; lần mở sau dùng bản mới.
    // Lỗi gì cũng bỏ qua, lần mở sau thử lại: cập nhật không được làm người dùng mất cửa sổ đang dùng
    public static void MayTram(string url)
    {
        if (Directory.Exists(Path.Combine(Root, "www")) && CheDoMay.DaLuu() != CheDoMay.TRAM) return;   // thư mục của máy chủ: có đường cập nhật riêng (máy trạm giải nén cả gói cũng có www)
        string moiExe = Exe + ".moi", cuExe = Exe + ".cu";
        try
        {
            using (var m = new Mutex(false, TenKhoa))
            {
                try { if (!m.WaitOne(0)) return; } catch (AbandonedMutexException) { }
                try
                {
                    try { File.Delete(cuExe); } catch (Exception) { }   // cửa sổ mở từ bản cũ còn chạy: lần sau xóa
                    var rq = YeuCau(url.TrimEnd('/') + "/api/may-tram/phien-ban"); rq.Proxy = null; rq.Timeout = 5000;
                    var b = DocThongTin(TaiChu(rq));
                    if (!MoiHon(b.PhienBan, FileVersionInfo.GetVersionInfo(Exe).FileVersion)) return;   // theo tệp trên đĩa: cửa sổ khác có thể vừa thay xong
                    rq = YeuCau(url.TrimEnd('/') + "/api/may-tram/exe"); rq.Proxy = null;
                    using (var f = File.Create(moiExe)) Tai(rq, f, MAX_GOI);
                    if (!string.Equals(Bam(moiExe), b.Tep[TEN_EXE], StringComparison.OrdinalIgnoreCase)) throw new Exception("Tệp tải về không khớp");
                    if (File.Exists(cuExe)) return;
                    File.Replace(moiExe, Exe, cuExe, true);
                }
                finally { try { File.Delete(moiExe); } catch (Exception) { } m.ReleaseMutex(); }
            }
        }
        catch (Exception) { }
    }
}
