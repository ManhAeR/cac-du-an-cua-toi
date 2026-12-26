using System;
using System.Globalization;
using System.Net;
using System.Net.Cache;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading;

// Hỏi giờ UTC từ máy chủ NTP; mạng chặn NTP thì lấy từ trang HTTPS. Không đọc đồng hồ của máy.
static class GioMang
{
    static readonly string[] MayChu = { "time.google.com", "time.cloudflare.com" };
    static readonly string[] Trang = { "https://www.google.com/generate_204", "https://www.microsoft.com/" };

    public static byte[] TaoGoiHoi()
    {
        var goi = new byte[48];
        goi[0] = 0x23; // version 4, client
        // Số ngẫu nhiên để nhận ra gói trả lời thật sự dành cho gói hỏi này.
        var ngauNhien = new byte[8];
        using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(ngauNhien);
        Array.Copy(ngauNhien, 0, goi, 40, 8);
        return goi;
    }

    public static DateTime DocGoiTra(byte[] hoi, byte[] tra)
    {
        if (tra.Length < 48) throw new FormatException("Gói NTP quá ngắn.");
        if ((tra[0] & 7) != 4 || tra[0] >> 6 == 3 || tra[1] == 0 || tra[1] > 15)
            throw new FormatException("Máy chủ giờ chưa sẵn sàng.");
        for (int i = 0; i < 8; i++)
            if (tra[24 + i] != hoi[40 + i]) throw new FormatException("Gói NTP không khớp gói hỏi.");

        long giay = DocUInt32(tra, 40);
        if (giay < 0x80000000L) giay += 0x100000000L; // bộ đếm NTP quay về 0 vào năm 2036
        double le = DocUInt32(tra, 44) / 4294967296.0;
        return new DateTime(1900, 1, 1).AddSeconds(giay).AddMilliseconds(le * 1000);
    }

    static uint DocUInt32(byte[] b, int i)
    {
        return (uint)(b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]);
    }

    public static DateTime DocNgayHttp(string date)
    {
        if (date == null) throw new FormatException("Trang không gửi kèm giờ.");
        return DateTime.ParseExact(date, "r", CultureInfo.InvariantCulture);
    }

    public static HttpWebRequest YeuCau(string url)
    {
        ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12; // máy cũ không bật sẵn
        var rq = (HttpWebRequest)WebRequest.Create(url);
        rq.UserAgent = "NhacHetGio";
        rq.Timeout = rq.ReadWriteTimeout = 20000;
        rq.CachePolicy = new RequestCachePolicy(RequestCacheLevel.NoCacheNoStore);
        if (rq.Proxy != null) rq.Proxy.Credentials = CredentialCache.DefaultCredentials;
        return rq;
    }

    // Trả về false khi không nguồn nào trả lời hợp lệ.
    public static bool Hoi(out DateTime utc, out ulong tick, out string nguon)
    {
        foreach (string may in MayChu)
        {
            try
            {
                using (var udp = new UdpClient(may, 123))
                {
                    udp.Client.ReceiveTimeout = 3000;
                    byte[] hoi = TaoGoiHoi();
                    ulong gui = DongHo.Tick();
                    udp.Send(hoi, hoi.Length);
                    IPEndPoint tu = null;
                    byte[] tra = udp.Receive(ref tu);
                    tick = DongHo.Tick();
                    utc = DocGoiTra(hoi, tra).AddMilliseconds((tick - gui) / 2.0);
                    nguon = may;
                    return true;
                }
            }
            catch (SocketException) { }
            catch (FormatException) { }
        }
        foreach (string url in Trang)
        {
            try
            {
                HttpWebRequest rq = YeuCau(url);
                rq.Method = "HEAD";
                rq.AllowAutoRedirect = false;
                using (WebResponse tra = rq.GetResponse())
                {
                    tick = DongHo.Tick();
                    if (tra.Headers["Age"] != null) continue; // bản lưu tạm, giờ đã cũ
                    // Tiêu đề Date chỉ tới giây nên cộng nửa giây cho sai số nhỏ nhất.
                    utc = DocNgayHttp(tra.Headers["Date"]).AddMilliseconds(500);
                    nguon = rq.RequestUri.Host + " (HTTPS)";
                    return true;
                }
            }
            catch (WebException) { }
            catch (FormatException) { }
        }
        utc = DateTime.MinValue;
        tick = 0;
        nguon = null;
        return false;
    }
}

// Đồng hồ GMT+7: giờ mạng cộng với thời gian đã trôi qua.
class DongHo
{
    const ulong MoiGio = 3600 * 1000, ThuLai = 15 * 1000, VuaThucDay = 10 * 1000;

    // Đếm cả lúc máy ngủ và không đổi khi người dùng chỉnh giờ Windows.
    [DllImport("kernel32.dll")]
    static extern ulong GetTickCount64();
    public static ulong Tick() { return GetTickCount64(); }

    readonly object khoa = new object();
    bool daCoGio, dangHoi, lanCuoiTot, daThu;
    DateTime mocUtc;
    string nguon;
    ulong mocTick, lanThuCuoi, nhipTruoc;

    // null khi chưa đồng bộ được lần nào.
    public DateTime? GioVN
    {
        get
        {
            lock (khoa)
            {
                if (!daCoGio) return null;
                return mocUtc.AddMilliseconds((double)Tick() - mocTick).AddHours(7);
            }
        }
    }

    public string MoTaDongBo
    {
        get
        {
            lock (khoa) return daCoGio ? nguon + ", lúc " + mocUtc.AddHours(7).ToString("HH:mm:ss dd/MM/yyyy") : "chưa đồng bộ được";
        }
    }

    public bool HoiThatBai { get { lock (khoa) return daThu && !dangHoi && !lanCuoiTot; } }

    // Gọi đều đặn từ giao diện; tự quyết định lúc nào cần hỏi lại giờ mạng.
    public void Nhip()
    {
        ulong t = Tick();
        lock (khoa)
        {
            bool vuaThuc = t - nhipTruoc > VuaThucDay;
            nhipTruoc = t;
            if (dangHoi) return;
            if (daThu && !vuaThuc && t - lanThuCuoi < (lanCuoiTot ? MoiGio : ThuLai)) return;
            dangHoi = true;
            lanThuCuoi = t;
        }
        ThreadPool.QueueUserWorkItem(delegate
        {
            DateTime utc;
            ulong tick;
            string tu;
            bool tot = GioMang.Hoi(out utc, out tick, out tu);
            lock (khoa)
            {
                if (tot) { mocUtc = utc; mocTick = tick; nguon = tu; daCoGio = true; }
                lanCuoiTot = tot;
                daThu = true;
                dangHoi = false;
            }
        });
    }
}
