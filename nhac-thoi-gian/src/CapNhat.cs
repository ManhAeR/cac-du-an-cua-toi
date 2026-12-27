using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

class BanMoi { public string PhienBan, GhiChu, Sha256; }

// Kiểm tra, tải và thay file .exe. Bản mới phải có chữ ký đúng khóa và mã SHA-256 khớp mới được cài.
static class CapNhat
{
    const string TenPhanMem = "nhac-het-gio";
    const int ToiDa = 20 * 1024 * 1024;

    public static string Exe { get { return Assembly.GetExecutingAssembly().Location; } }
    static string ExeMoi { get { return Exe + ".moi"; } }
    public static string PhienBan { get { return Assembly.GetExecutingAssembly().GetName().Version.ToString(3); } }

    public static bool MoiHon(string a, string b) { return new Version(a) > new Version(b); }

    public static BanMoi DocThongTin(string json, string khoaCong)
    {
        var js = new JavaScriptSerializer();
        try
        {
            var goi = js.Deserialize<Dictionary<string, string>>(json);
            byte[] noiDung = Convert.FromBase64String(goi["noiDung"]);
            using (var rsa = new RSACryptoServiceProvider { PersistKeyInCsp = false })
            {
                rsa.FromXmlString(khoaCong);
                if (!rsa.VerifyData(noiDung, "SHA256", Convert.FromBase64String(goi["chuKy"])))
                    throw new FormatException("Chữ ký của bản cập nhật không đúng.");
            }
            var o = js.Deserialize<Dictionary<string, string>>(Encoding.UTF8.GetString(noiDung));
            var b = new BanMoi { PhienBan = o["phienBan"], GhiChu = o["ghiChu"], Sha256 = o["sha256"] };
            if (o["phanMem"] != TenPhanMem || !Regex.IsMatch(b.PhienBan, @"^\d{1,4}\.\d{1,4}\.\d{1,4}\z") || !Regex.IsMatch(b.Sha256, @"^[0-9a-fA-F]{64}\z"))
                throw new FormatException("Bản cập nhật không phải của phần mềm này.");
            return b;
        }
        catch (Exception e)
        {
            if (e is FormatException) throw;
            throw new FormatException("Thông tin bản cập nhật không đọc được.", e);
        }
    }

    // Trả về null nếu đang dùng bản mới nhất. Ném WebException, IOException hoặc FormatException khi không kiểm tra được.
    public static BanMoi KiemTra()
    {
        BanMoi b = DocThongTin(Encoding.UTF8.GetString(Tai(KhoaCapNhat.GOC + "phien-ban.json")), KhoaCapNhat.KHOA);
        return MoiHon(b.PhienBan, PhienBan) ? b : null;
    }

    // Tải bản mới về cạnh file đang chạy, chưa thay gì.
    public static void TaiBanMoi(BanMoi b)
    {
        byte[] exe = Tai(KhoaCapNhat.GOC + "NhacHetGio-" + b.PhienBan + ".exe");
        string bam;
        using (var h = SHA256.Create()) bam = BitConverter.ToString(h.ComputeHash(exe)).Replace("-", "");
        if (!bam.Equals(b.Sha256, StringComparison.OrdinalIgnoreCase)) throw new FormatException("File tải về bị hỏng hoặc bị sửa.");
        File.WriteAllBytes(ExeMoi, exe);
        KiemFile(ExeMoi, b.PhienBan);
    }

    // File mang số khác số đã đăng mà vẫn cài thì lần nào kiểm tra cũng thấy có bản mới, cập nhật lặp mãi.
    public static void KiemFile(string file, string phienBan)
    {
        if (AssemblyName.GetAssemblyName(file).Version.ToString(3) != phienBan) throw new FormatException("File tải về không phải bản " + phienBan + ".");
    }

    static byte[] Tai(string url)
    {
        using (WebResponse tra = GioMang.YeuCau(url).GetResponse())
        using (Stream vao = tra.GetResponseStream())
        using (var ra = new MemoryStream())
        {
            var bo = new byte[65536];
            int n;
            while ((n = vao.Read(bo, 0, bo.Length)) > 0)
            {
                if (ra.Length + n > ToiDa) throw new FormatException("Dữ liệu cập nhật quá lớn.");
                ra.Write(bo, 0, n);
            }
            return ra.ToArray();
        }
    }

    // Tên để cất bản cũ. File .cu của lần trước có thể còn đang chạy, không xóa được, khi đó dùng .cu1, .cu2...
    public static string ChonTenCu(string exe)
    {
        for (int i = 0; ; i++)
        {
            string ten = exe + ".cu" + (i == 0 ? "" : i.ToString());
            try { File.Delete(ten); return ten; }
            catch (IOException) { if (i == 9) throw; }
            catch (UnauthorizedAccessException) { if (i == 9) throw; }
        }
    }

    [DllImport("kernel32.dll")]
    static extern uint SetErrorMode(uint cheDo);

    // Đổi file rồi chạy bản mới. Trả về false nếu bản mới không chạy được; khi đó bản cũ đã được đặt lại.
    public static bool ThayVaChay(string exe, string thamSo)
    {
        string cu = ChonTenCu(exe);
        File.Move(exe, cu); // Windows cho đổi tên file .exe đang chạy
        // Bản mới thừa hưởng chế độ này nên bị sập là thoát ngay. Không có thì Windows giữ nó lại vài giây để báo lỗi, tưởng nhầm là đang chạy tốt.
        uint cheDoCu = SetErrorMode(0x8003);
        try
        {
            File.Move(exe + ".moi", exe);
            using (Process p = Process.Start(new ProcessStartInfo(exe, thamSo) { UseShellExecute = false }))
                if (!p.WaitForExit(4000)) return true;
        }
        catch (System.ComponentModel.Win32Exception) { }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        finally { SetErrorMode(cheDoCu); }
        File.Delete(exe);
        File.Move(cu, exe);
        return false;
    }

    public static void DonBanCu()
    {
        foreach (string f in Directory.GetFiles(Path.GetDirectoryName(Exe), Path.GetFileName(Exe) + ".*"))
        {
            if (f != ExeMoi && !f.StartsWith(Exe + ".cu", StringComparison.OrdinalIgnoreCase)) continue;
            try { File.Delete(f); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }
}
