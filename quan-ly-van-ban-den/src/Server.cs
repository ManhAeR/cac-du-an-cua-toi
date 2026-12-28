// Máy chủ "Quản lý văn bản" – chạy nội bộ, không cần Internet.
// Dùng SQLite có sẵn của Windows (winsqlite3.dll) và .NET Framework 4 có sẵn.
// Biên dịch: chạy src\build.bat
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

// ===================== SQLite =====================
static class N
{
    const string L = "winsqlite3.dll";
    const CallingConvention C = CallingConvention.StdCall;
    [DllImport(L, CallingConvention = C, CharSet = CharSet.Unicode)] public static extern int sqlite3_open16(string f, out IntPtr db);
    [DllImport(L, CallingConvention = C)] public static extern int sqlite3_busy_timeout(IntPtr db, int ms);
    [DllImport(L, CallingConvention = C, CharSet = CharSet.Unicode)] public static extern int sqlite3_prepare16_v2(IntPtr db, string sql, int n, out IntPtr st, IntPtr tail);
    [DllImport(L, CallingConvention = C, CharSet = CharSet.Unicode)] public static extern int sqlite3_bind_text16(IntPtr st, int i, string v, int n, IntPtr d);
    [DllImport(L, CallingConvention = C)] public static extern int sqlite3_bind_int64(IntPtr st, int i, long v);
    [DllImport(L, CallingConvention = C)] public static extern int sqlite3_bind_double(IntPtr st, int i, double v);
    [DllImport(L, CallingConvention = C)] public static extern int sqlite3_bind_null(IntPtr st, int i);
    [DllImport(L, CallingConvention = C)] public static extern int sqlite3_step(IntPtr st);
    [DllImport(L, CallingConvention = C)] public static extern int sqlite3_finalize(IntPtr st);
    [DllImport(L, CallingConvention = C)] public static extern int sqlite3_column_count(IntPtr st);
    [DllImport(L, CallingConvention = C)] public static extern IntPtr sqlite3_column_name16(IntPtr st, int i);
    [DllImport(L, CallingConvention = C)] public static extern int sqlite3_column_type(IntPtr st, int i);
    [DllImport(L, CallingConvention = C)] public static extern long sqlite3_column_int64(IntPtr st, int i);
    [DllImport(L, CallingConvention = C)] public static extern double sqlite3_column_double(IntPtr st, int i);
    [DllImport(L, CallingConvention = C)] public static extern IntPtr sqlite3_column_text16(IntPtr st, int i);
    [DllImport(L, CallingConvention = C)] public static extern int sqlite3_column_bytes16(IntPtr st, int i);
    [DllImport(L, CallingConvention = C)] public static extern IntPtr sqlite3_errmsg16(IntPtr db);
    [DllImport(L, CallingConvention = C)] public static extern long sqlite3_last_insert_rowid(IntPtr db);
    [DllImport(L, CallingConvention = C)] public static extern int sqlite3_changes(IntPtr db);
    [DllImport(L, CallingConvention = C)] public static extern IntPtr sqlite3_libversion();
    // Mở chỉ đọc (kiểm tra tệp sao lưu) và chép CSDL (khôi phục) bằng Online Backup API của SQLite
    [DllImport(L, CallingConvention = C)] public static extern int sqlite3_open_v2(byte[] fileUtf8, out IntPtr db, int flags, IntPtr vfs);
    [DllImport(L, CallingConvention = C)] public static extern int sqlite3_close(IntPtr db);
    [DllImport(L, CallingConvention = C, CharSet = CharSet.Ansi)] public static extern IntPtr sqlite3_backup_init(IntPtr dest, string destName, IntPtr src, string srcName);
    [DllImport(L, CallingConvention = C)] public static extern int sqlite3_backup_step(IntPtr b, int pages);
    [DllImport(L, CallingConvention = C)] public static extern int sqlite3_backup_finish(IntPtr b);
}

// ===================== Kiểm tra thành phần cần để chạy =====================
// Cần: .NET Framework 4.5 trở lên (Windows 10/11 có sẵn 4.8) và SQLite (winsqlite3.dll, có sẵn trong Windows 10/11).
// Lưu ý: máy KHÔNG có .NET Framework 4 thì "Quản lý văn bản đến.exe" không khởi động được; khi đó Windows tự báo
// cần cài .NET Framework (đường dẫn tải ghi trong HUONG-DAN.txt).
// Biến môi trường QLVB_GIA_LAP_THIEU=net / sqlite / net,sqlite giả lập máy thiếu (dùng để chạy thử).
static class Prereq
{
    public const string NetUrl = "https://dotnet.microsoft.com/download/dotnet-framework/net48";
    public const string SqliteUrl = "https://www.sqlite.org/download.html";
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr LoadLibrary(string f);

    static bool Sim(string what)
    {
        string v = Environment.GetEnvironmentVariable("QLVB_GIA_LAP_THIEU") ?? "";
        return v.ToLowerInvariant().Split(',').Contains(what);
    }

    public static int NetRelease()
    {
        try
        {
            using (var k = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full"))
            {
                object v = k == null ? null : k.GetValue("Release");
                return v is int ? (int)v : 0;
            }
        }
        catch { return 0; }
    }

    public static string NetName()
    {
        int r = Sim("net") ? 0 : NetRelease();   // giả lập: coi như máy chỉ có .NET 4.0
        if (r >= 533320) return "4.8.1"; if (r >= 528040) return "4.8"; if (r >= 461808) return "4.7.2";
        if (r >= 461308) return "4.7.1"; if (r >= 460798) return "4.7"; if (r >= 394802) return "4.6.2";
        if (r >= 394254) return "4.6.1"; if (r >= 393295) return "4.6"; if (r >= 379893) return "4.5.2";
        if (r >= 378675) return "4.5.1"; if (r >= 378389) return "4.5";
        return "4.0";
    }

    public static bool NetOk() { return !Sim("net") && NetRelease() >= 378389; }
    public static bool SqliteOk() { return !Sim("sqlite") && LoadLibrary("winsqlite3.dll") != IntPtr.Zero; }

    public static string SqliteVersion()
    {
        try { return Marshal.PtrToStringAnsi(N.sqlite3_libversion()); } catch { return "?"; }
    }

    // Trả về true nếu đủ thành phần. Thiếu: báo kèm đường dẫn tải, hỏi có mở trang tải không.
    // Chế độ không giao diện: đặt mã thoát 3 (thiếu .NET), 4 (thiếu SQLite), 5 (thiếu cả hai).
    public static bool Check(bool needSqlite, bool quiet)
    {
        bool net = NetOk(), sql = !needSqlite || SqliteOk();
        if (net && sql) return true;
        if (quiet) { Environment.ExitCode = !net && !sql ? 5 : !net ? 3 : 4; return false; }

        var items = new List<string[]>();   // { tiêu đề, hướng dẫn, đường dẫn }
        if (!net)
            items.Add(new[] { "Microsoft .NET Framework 4.8   (máy đang có bản " + NetName() + ")",
                "Mở trang dưới đây, chọn \"Download .NET Framework 4.8 Runtime\", chạy tệp vừa tải.\nCài xong khởi động lại máy rồi chạy lại \"Quản lý văn bản đến.exe\".",
                NetUrl });
        if (!sql)
            items.Add(new[] { "SQLite   (tệp winsqlite3.dll – có sẵn trong Windows 10/11)",
                "Mở trang dưới đây, ở mục \"Precompiled Binaries for Windows\" tải gói sqlite-dll-win-x64.\nGiải nén lấy tệp sqlite3.dll, ĐỔI TÊN thành winsqlite3.dll rồi chép vào cùng thư mục\nvới \"Quản lý văn bản đến.exe\":  " + AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\'),
                SqliteUrl });
        ShowMissing(items);
        return false;
    }

    static void ShowMissing(List<string[]> items)
    {
        var f = new System.Windows.Forms.Form();
        f.Text = "Quản lý văn bản – thiếu thành phần";
        f.FormBorderStyle = System.Windows.Forms.FormBorderStyle.FixedDialog;
        f.MaximizeBox = false; f.MinimizeBox = false;
        f.StartPosition = System.Windows.Forms.FormStartPosition.CenterScreen;
        f.AutoSize = true; f.AutoSizeMode = System.Windows.Forms.AutoSizeMode.GrowAndShrink;
        f.Font = new System.Drawing.Font("Segoe UI", 10f);
        f.BackColor = System.Drawing.Color.White;
        f.Icon = System.Drawing.SystemIcons.Warning;

        var flow = new System.Windows.Forms.FlowLayoutPanel();
        flow.FlowDirection = System.Windows.Forms.FlowDirection.TopDown; flow.WrapContents = false;
        flow.AutoSize = true; flow.Padding = new System.Windows.Forms.Padding(20, 16, 20, 8);
        f.Controls.Add(flow);

        Func<string, bool, System.Drawing.Color, System.Windows.Forms.Label> lab = (txt, bold, color) =>
        {
            var l = new System.Windows.Forms.Label();
            l.Text = txt; l.AutoSize = true; l.ForeColor = color; l.MaximumSize = new System.Drawing.Size(640, 0);
            if (bold) l.Font = new System.Drawing.Font(f.Font, System.Drawing.FontStyle.Bold);
            flow.Controls.Add(l); return l;
        };
        var head = lab("Máy tính này còn thiếu thành phần cần để chạy phần mềm Quản lý văn bản.", true, System.Drawing.Color.FromArgb(180, 83, 9));
        head.Font = new System.Drawing.Font(f.Font.FontFamily, 11.5f, System.Drawing.FontStyle.Bold);
        head.Margin = new System.Windows.Forms.Padding(0, 0, 0, 12);

        int i = 1;
        foreach (var it in items)
        {
            lab(i++ + ".  " + it[0], true, System.Drawing.Color.FromArgb(17, 24, 39));
            var d = lab(it[1], false, System.Drawing.Color.FromArgb(55, 65, 81));
            d.Margin = new System.Windows.Forms.Padding(22, 2, 0, 2);
            // Đường dẫn, bên dưới là hàng nút: [Mở trang]  [Chép đường dẫn]
            string u = it[2];
            var link = new System.Windows.Forms.LinkLabel();
            link.Text = u; link.AutoSize = true; link.Margin = new System.Windows.Forms.Padding(22, 2, 0, 4);
            link.LinkClicked += (s, e) => { try { System.Diagnostics.Process.Start(u); } catch { } };
            flow.Controls.Add(link);
            var row = new System.Windows.Forms.FlowLayoutPanel();
            row.AutoSize = true; row.WrapContents = false; row.FlowDirection = System.Windows.Forms.FlowDirection.LeftToRight;
            row.Margin = new System.Windows.Forms.Padding(22, 0, 0, 14);
            var bO = new System.Windows.Forms.Button();
            bO.Text = "Mở trang"; bO.AutoSize = true; bO.Margin = new System.Windows.Forms.Padding(0, 0, 6, 0);
            bO.Click += (s, e) => { try { System.Diagnostics.Process.Start(u); } catch { } };
            Tray.BtnIco(bO, "app-window"); row.Controls.Add(bO);
            var bC = new System.Windows.Forms.Button();
            bC.Text = "Chép đường dẫn"; bC.AutoSize = true; bC.Margin = new System.Windows.Forms.Padding(0);
            bC.Click += (s, e) => { try { System.Windows.Forms.Clipboard.SetText(u); bC.Text = "Đã chép đường dẫn ✓"; } catch { } };
            Tray.BtnIco(bC, "copy"); row.Controls.Add(bC);
            flow.Controls.Add(row);
        }
        var note = lab("Chú ý: Nếu máy tính này không có Internet. Hãy tải thành phần còn thiếu trên máy tính khác (có internet) rồi chép sang bằng USB và làm theo hướng dẫn.", false, System.Drawing.Color.FromArgb(220, 38, 38));
        note.Font = new System.Drawing.Font(f.Font.FontFamily, 11.5f, System.Drawing.FontStyle.Bold);
        note.Margin = new System.Windows.Forms.Padding(0, 0, 0, 12);

        var btns = new System.Windows.Forms.FlowLayoutPanel();
        btns.AutoSize = true; btns.FlowDirection = System.Windows.Forms.FlowDirection.LeftToRight;
        Func<string, System.Windows.Forms.Button> btn = t =>
        {
            var b = new System.Windows.Forms.Button(); b.Text = t; b.AutoSize = true;
            b.Padding = new System.Windows.Forms.Padding(8, 2, 8, 2); btns.Controls.Add(b); return b;
        };
        var bClose = btn("Đóng");
        bClose.Click += (s, e) => f.Close();
        f.CancelButton = bClose; Tray.BtnIco(bClose, "close");
        flow.Controls.Add(btns);
        System.Windows.Forms.Application.Run(f);
    }
}

// ===================== Chọn máy chủ / máy trạm =====================
// Trước đây exe tự coi là máy trạm khi bên cạnh không có thư mục www -> máy chủ bị chép thiếu www (hoặc chạy nhầm tệp exe
// chép riêng) lặng lẽ trở thành máy trạm. Nay: lần đầu chạy hỏi rõ "Máy chủ" hay "Máy trạm" rồi ghi nhớ vào che-do.txt
// cạnh "Quản lý văn bản đến.exe"; các lần sau dùng đúng lựa chọn đó. Máy chủ thiếu thư mục www thì báo lỗi, không chuyển sang máy trạm.
// Máy đã cài từ bản cũ không bị hỏi: có data\vanban.db = máy chủ; có dia-chi-may-chu.txt (và không có www) = máy trạm.
static class CheDoMay
{
    public const string CHU = "may-chu", TRAM = "may-tram";
    static string Dir { get { return AppDomain.CurrentDomain.BaseDirectory; } }
    static string Tep { get { return Path.Combine(Dir, "che-do.txt"); } }
    static bool CoWww { get { return Directory.Exists(Path.Combine(Dir, "www")); } }

    internal static string DaLuu()
    {
        try
        {
            if (!File.Exists(Tep)) return null;
            string v = File.ReadAllLines(Tep).Select(x => x.Trim().ToLowerInvariant()).FirstOrDefault(x => x.Length > 0 && !x.StartsWith("#"));
            return v == CHU || v == TRAM ? v : null;
        }
        catch { return null; }
    }

    static void Luu(string v)
    {
        try
        {
            File.WriteAllText(Tep, v + "\r\n# Che do cua may nay: may-chu hoac may-tram. Xoa tep nay de phan mem hoi lai khi chay.\r\n");
        }
        catch (Exception e)
        {
            System.Windows.Forms.MessageBox.Show("Không ghi nhớ được lựa chọn (" + e.Message + ").\nLần sau chạy phần mềm sẽ hỏi lại.",
                "Quản lý văn bản", System.Windows.Forms.MessageBoxButtons.OK, System.Windows.Forms.MessageBoxIcon.Warning);
        }
    }

    // Trả về CHU / TRAM, hoặc null nếu không chạy tiếp (bấm Hủy, hoặc máy chủ thiếu www)
    public static string Xac(string[] args)
    {
        string v = DaLuu();
        if (v == null)
        {
            if (File.Exists(Path.Combine(Dir, "data", "vanban.db"))) v = CHU;                       // máy chủ cài từ bản cũ
            else if (args.Contains("--khong-mo-app")) v = CHU;                                       // tự chạy khi bật máy: chỉ máy chủ có
            else if (!CoWww && File.Exists(Path.Combine(Dir, "dia-chi-may-chu.txt"))) v = TRAM;     // máy trạm cài từ bản cũ
            else v = Hoi();
            if (v == null) return null;
            Luu(v);
        }
        if (v == CHU && !CoWww)
        {
            System.Windows.Forms.MessageBox.Show(
                "Máy này đã được chọn làm MÁY CHỦ nhưng bên cạnh tệp \"Quản lý văn bản đến.exe\" không có thư mục \"www\":\n" + Dir.TrimEnd('\\') + "\n\n" +
                "Máy chủ cần đủ thư mục phần mềm (tệp chương trình, www, data). Hãy chép lại đủ thư mục rồi chạy lại.\n\n" +
                "Nếu máy này thật ra là máy trạm: xóa tệp che-do.txt trong thư mục đó rồi chạy lại và chọn \"Máy trạm\".",
                "Quản lý văn bản – thiếu thư mục www", System.Windows.Forms.MessageBoxButtons.OK, System.Windows.Forms.MessageBoxIcon.Error);
            return null;
        }
        return v;
    }

    // Hộp hỏi lần đầu: [Máy chủ] [Máy trạm] [Hủy]
    static string Hoi()
    {
        bool coWww = CoWww;
        string chon = null;
        using (var f = new System.Windows.Forms.Form())
        {
            f.Text = "Quản lý văn bản – chọn vai trò của máy này";
            f.FormBorderStyle = System.Windows.Forms.FormBorderStyle.FixedDialog;
            f.MaximizeBox = false; f.MinimizeBox = false; f.TopMost = true;
            f.StartPosition = System.Windows.Forms.FormStartPosition.CenterScreen;
            f.AutoSize = true; f.AutoSizeMode = System.Windows.Forms.AutoSizeMode.GrowAndShrink;
            f.Font = new System.Drawing.Font("Segoe UI", 10.5f);
            f.BackColor = System.Drawing.Color.White;
            f.Icon = Tray.AppIcon(0);

            var flow = new System.Windows.Forms.FlowLayoutPanel();
            flow.FlowDirection = System.Windows.Forms.FlowDirection.TopDown; flow.WrapContents = false;
            flow.AutoSize = true; flow.Padding = new System.Windows.Forms.Padding(20, 16, 20, 12);
            f.Controls.Add(flow);
            Func<string, bool, System.Drawing.Color, System.Windows.Forms.Label> lab = (t, dam, mau) =>
            {
                var l = new System.Windows.Forms.Label();
                l.Text = t; l.AutoSize = true; l.ForeColor = mau; l.MaximumSize = new System.Drawing.Size(600, 0);
                l.Margin = new System.Windows.Forms.Padding(0, 0, 0, 8);
                if (dam) l.Font = new System.Drawing.Font(f.Font, System.Drawing.FontStyle.Bold);
                flow.Controls.Add(l); return l;
            };
            var xam = System.Drawing.Color.FromArgb(55, 65, 81);
            var h = lab("Máy tính này dùng làm MÁY CHỦ hay MÁY TRẠM?", true, System.Drawing.Color.FromArgb(21, 128, 61));
            h.Font = new System.Drawing.Font(f.Font.FontFamily, 12f, System.Drawing.FontStyle.Bold);
            lab("•  Máy chủ: chỉ MỘT máy trong cơ quan. Lưu toàn bộ dữ liệu (thư mục data), chạy ngầm và cho các máy khác vào dùng.", false, xam);
            lab("•  Máy trạm: các máy còn lại. Chỉ cần tệp \"Quản lý văn bản đến.exe\", nhập địa chỉ máy chủ để mở phần mềm.", false, xam);
            if (!coWww)
                lab("Bên cạnh tệp này không có thư mục \"www\" nên máy này chưa chạy được máy chủ (cần chép đủ thư mục phần mềm).", false,
                    System.Drawing.Color.FromArgb(180, 83, 9));
            lab("Lựa chọn được ghi nhớ cho các lần sau (tệp che-do.txt cùng thư mục; xóa tệp đó để chọn lại).", false,
                System.Drawing.Color.FromArgb(107, 114, 128));

            var hang = new System.Windows.Forms.FlowLayoutPanel();
            hang.AutoSize = true; hang.WrapContents = false; hang.Margin = new System.Windows.Forms.Padding(0, 8, 0, 0);
            Func<string, string, System.Windows.Forms.Button> nut = (t, ico) =>
            {
                var b = new System.Windows.Forms.Button(); b.Text = t; b.AutoSize = true;
                b.Padding = new System.Windows.Forms.Padding(10, 4, 10, 4); b.Margin = new System.Windows.Forms.Padding(0, 0, 8, 0);
                Tray.BtnIco(b, ico); hang.Controls.Add(b); return b;
            };
            var bChu = nut("Máy chủ", "server");
            var bTram = nut("Máy trạm", "app-window");
            var bHuy = nut("Hủy", "x-circle");
            bChu.Enabled = coWww;
            bChu.Click += (s, e) => { chon = CHU; f.Close(); };
            bTram.Click += (s, e) =>
            {
                // Thư mục có đủ phần mềm máy chủ mà lại chọn máy trạm: hỏi lại cho chắc (tránh máy chủ thành máy trạm do bấm nhầm)
                if (coWww && !Tray.AskYesNo("Xác nhận", "Bạn chắc chắn máy này là MÁY TRẠM?",
                        new[] { "Thư mục này có đủ phần mềm của MÁY CHỦ (thư mục www)." }, "Có", "Không")) return;
                chon = TRAM; f.Close();
            };
            bHuy.Click += (s, e) => f.Close();
            f.CancelButton = bHuy;
            flow.Controls.Add(hang);
            f.Shown += (s, e) => { (coWww ? bChu : bTram).Focus(); f.Activate(); };
            System.Windows.Forms.Application.Run(f);
        }
        return chon;
    }
}

class DbError : Exception { public int Code; public DbError(int c, string m) : base(m) { Code = c; } }

class Db
{
    IntPtr h;
    public readonly object Lock = new object();

    public Db(string path)
    {
        if (N.sqlite3_open16(path, out h) != 0) throw new Exception("Không mở được CSDL: " + path);
        N.sqlite3_busy_timeout(h, 5000);
        Query("PRAGMA journal_mode=WAL");
        Exec("PRAGMA foreign_keys=ON");
    }

    Db() { }

    // Mở một tệp CSDL ở chế độ CHỈ ĐỌC (không đổi gì trong tệp) – dùng để kiểm tra bản sao lưu
    public static Db OpenReadOnly(string path)
    {
        var d = new Db();
        byte[] name = Encoding.UTF8.GetBytes(path + "\0");
        if (N.sqlite3_open_v2(name, out d.h, 1 /* SQLITE_OPEN_READONLY */, IntPtr.Zero) != 0)
        {
            if (d.h != IntPtr.Zero) N.sqlite3_close(d.h);
            throw new Exception("Không mở được tệp CSDL");
        }
        N.sqlite3_busy_timeout(d.h, 5000);
        return d;
    }

    public void Close() { lock (Lock) { if (h != IntPtr.Zero) { N.sqlite3_close(h); h = IntPtr.Zero; } } }

    // Chép toàn bộ dữ liệu của src đè lên CSDL này (đang mở, không cần tắt máy chủ)
    public void RestoreFrom(Db src)
    {
        lock (Lock)
        {
            IntPtr b = N.sqlite3_backup_init(h, "main", src.h, "main");
            if (b == IntPtr.Zero) throw new Exception("Không khôi phục được: " + Err());
            int rc = N.sqlite3_backup_step(b, -1);
            int rc2 = N.sqlite3_backup_finish(b);
            if (rc != 101 /* SQLITE_DONE */ || rc2 != 0) throw new Exception("Không khôi phục được (mã lỗi " + rc + "/" + rc2 + "): " + Err());
        }
    }

    string Err() { return Marshal.PtrToStringUni(N.sqlite3_errmsg16(h)); }

    IntPtr Prep(string sql, object[] a)
    {
        IntPtr st;
        int rc = N.sqlite3_prepare16_v2(h, sql, -1, out st, IntPtr.Zero);
        if (rc != 0) throw new DbError(rc, "SQL: " + Err());
        try
        {
            for (int i = 0; i < a.Length; i++)
            {
                object v = a[i]; int k = i + 1;
                if (v == null) rc = N.sqlite3_bind_null(st, k);
                else if (v is string) { string s = (string)v; rc = N.sqlite3_bind_text16(st, k, s, s.Length * 2, new IntPtr(-1)); }
                else if (v is double || v is float || v is decimal) rc = N.sqlite3_bind_double(st, k, Convert.ToDouble(v));
                else if (v is bool) rc = N.sqlite3_bind_int64(st, k, (bool)v ? 1 : 0);
                else rc = N.sqlite3_bind_int64(st, k, Convert.ToInt64(v));
                if (rc != 0) throw new DbError(rc, "SQL: " + Err());
            }
            return st;
        }
        catch { N.sqlite3_finalize(st); throw; }
    }

    public List<Dictionary<string, object>> Query(string sql, params object[] a)
    {
        lock (Lock)
        {
            IntPtr st = Prep(sql, a);
            var res = new List<Dictionary<string, object>>();
            string[] cot = null;   // tên cột: đọc một lần, không đọc lại ở từng dòng
            try
            {
                while (true)
                {
                    int rc = N.sqlite3_step(st);
                    if (rc == 101) break;
                    if (rc != 100) throw new DbError(rc, Err());
                    if (cot == null) cot = Enumerable.Range(0, N.sqlite3_column_count(st)).Select(i => Marshal.PtrToStringUni(N.sqlite3_column_name16(st, i))).ToArray();
                    var row = new Dictionary<string, object>(cot.Length);
                    for (int i = 0; i < cot.Length; i++)
                    {
                        object v = null;
                        switch (N.sqlite3_column_type(st, i))
                        {
                            case 1: v = N.sqlite3_column_int64(st, i); break;
                            case 2: v = N.sqlite3_column_double(st, i); break;
                            case 3:
                                {
                                    IntPtr p = N.sqlite3_column_text16(st, i);
                                    int b = N.sqlite3_column_bytes16(st, i);
                                    v = Marshal.PtrToStringUni(p, b / 2);
                                    break;
                                }
                        }
                        row[cot[i]] = v;
                    }
                    res.Add(row);
                }
            }
            finally { N.sqlite3_finalize(st); }
            return res;
        }
    }

    public int Exec(string sql, params object[] a) { lock (Lock) { Query(sql, a); return N.sqlite3_changes(h); } }
    // Ghi những thứ không có trong danh sách văn bản (đã xem, phiên đăng nhập, nhật ký, giao diện cá nhân, chữ của tệp PDF): không làm đổi DoiSo
    long doiPhu;
    public int ExecPhu(string sql, params object[] a)
    {
        lock (Lock)
        {
            long truoc = (long)Scalar("SELECT total_changes()");
            try { return Exec(sql, a); }
            finally { doiPhu += (long)Scalar("SELECT total_changes()") - truoc; }
        }
    }
    // Số lần ghi có thể làm đổi danh sách văn bản, từ lúc mở CSDL
    public long DoiSo() { lock (Lock) return (long)Scalar("SELECT total_changes()") - doiPhu; }
    public long LastId() { return N.sqlite3_last_insert_rowid(h); }

    // Gộp nhiều lệnh ghi thành một giao dịch: lỗi / mất điện giữa chừng thì không lệnh nào có hiệu lực. Gọi lồng nhau: nhập vào giao dịch ngoài cùng.
    bool trongTran;
    public T Tran<T>(Func<T> f)
    {
        lock (Lock)
        {
            if (trongTran) return f();
            Exec("BEGIN"); trongTran = true;
            try { T kq = f(); Exec("COMMIT"); return kq; }
            catch { try { Exec("ROLLBACK"); } catch (DbError) { } throw; }   // SQLite có thể đã tự hủy giao dịch (ổ đầy)
            finally { trongTran = false; }
        }
    }
    public object Scalar(string sql, params object[] a)
    {
        var r = Query(sql, a);
        if (r.Count == 0) return null;
        foreach (var v in r[0].Values) return v;
        return null;
    }
}

// ===================== HTTP =====================
class HttpError : Exception { public int Status; public HttpError(int s, string m) : base(m) { Status = s; } }

class Req
{
    public string Method, Path, Ip;
    public bool DangDem;   // đang được tính vào App.dangXuLy
    public Dictionary<string, string> Query = new Dictionary<string, string>();
    public Dictionary<string, string> Headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    public byte[] Body = new byte[0];
    public string H(string k) { string v; return Headers.TryGetValue(k, out v) ? v : null; }
    public string Q(string k) { string v; return Query.TryGetValue(k, out v) ? v : ""; }
    public string Cookie(string name)
    {
        string c = H("Cookie"); if (c == null) return null;
        foreach (var part in c.Split(';'))
        {
            int i = part.IndexOf('=');
            if (i > 0 && part.Substring(0, i).Trim() == name) return part.Substring(i + 1).Trim();
        }
        return null;
    }
    public object JsonAny()
    {
        if (Body.Length == 0) return null;
        try { return App.Json.DeserializeObject(Encoding.UTF8.GetString(Body)); }
        catch { throw new HttpError(400, "Dữ liệu gửi lên không hợp lệ"); }
    }
    public Dictionary<string, object> Json()
    {
        var o = JsonAny() as Dictionary<string, object>;
        return o ?? new Dictionary<string, object>();
    }
}

class Resp
{
    public int Status = 200;
    public string Type = "application/json; charset=utf-8";
    public byte[] Body = new byte[0];
    public Stream Luong;   // gửi thẳng từ luồng này thay cho Body (tệp đính kèm lớn: không nạp cả tệp vào bộ nhớ)
    public List<string> Headers = new List<string>();
}

class Fail { public int Count; public DateTime Until, Last; }

static class App
{
    public static readonly string PhienBan = System.Reflection.Assembly.GetExecutingAssembly().GetName().Version.ToString(3);   // src/PhienBan.cs
    public static JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
    static Db db;
    static string root, www, filesDir, backupDir;
    const long MAX_BODY = 150L * 1024 * 1024;   // giới hạn chung của một yêu cầu (lớn hơn MAX_FILE để tải được tệp đính kèm)
    const int MAX_FILE = 100 * 1024 * 1024;     // giới hạn mỗi tệp đính kèm
    const long MAX_JSON = 2L * 1024 * 1024;     // giới hạn yêu cầu không phải tải tệp
    const int SESSION_HOURS = 12;
    static readonly Dictionary<string, Fail> fails = new Dictionary<string, Fail>();
    const int MAX_LOGIN_FAIL = 5;               // sai bấy nhiêu lần liên tiếp (cùng tài khoản, cùng máy) thì khóa đăng nhập 5 phút
    const int MAX_LOGIN_FAIL_MAY = 20;          // một máy sai bấy nhiêu lần, với bất kỳ tên nào (dò tên đăng nhập): khóa máy đó 5 phút

    static readonly string[] FIELDS = { "soDen", "ngayDen", "hinhThuc", "soKyHieu", "ngayVB", "loai", "bcThang", "bcQuy", "bc6Thang", "bcNam",
        "nhacThang", "nhacQuy", "nhac6Thang", "nhacNam", "coQuan", "nguoiKy", "trichYeu", "doMat", "doKhan", "soTo", "nguoiXL", "hanXL", "yKien", "trangThai", "ngayXong", "ketQua", "soTraLoi", "hoSo", "ghiChu" };
    // Cán bộ xử lý sửa được văn bản được giao (trừ Đơn vị/người xử lý: việc giao do văn thư / quản trị)
    static readonly string[] CANBO_FIELDS = FIELDS.Where(f => f != "nguoiXL").ToArray();
    // Lãnh đạo: cho ý kiến, giao việc, theo dõi kết quả; phần đăng ký văn bản do văn thư ghi
    static readonly string[] LANHDAO_FIELDS = { "nguoiXL", "hanXL", "yKien", "trangThai", "ngayXong", "ketQua", "soTraLoi", "hoSo", "ghiChu" };
    // 4 ô hạn báo cáo (chữ tự do): chỉ có khi Loại văn bản là "Báo cáo" (giữ giống BAO_CAO trong www\index.html)
    static readonly string[] BAO_CAO_FIELDS = { "bcThang", "bcQuy", "bc6Thang", "bcNam" };
    // Ngày nhắc của từng hạn báo cáo: "ngày" (hằng tháng) hoặc "ngày/tháng thứ mấy trong kỳ"; mỗi kỳ dài KY_THANG tháng, nhắc trước NHAC_TRUOC ngày
    static readonly string[] NHAC_FIELDS = { "nhacThang", "nhacQuy", "nhac6Thang", "nhacNam" };
    static readonly int[] KY_THANG = { 1, 3, 6, 12 };
    const int NHAC_TRUOC = 5;
    static readonly string[] DATE_FIELDS = { "ngayDen", "ngayVB", "hanXL", "ngayXong" };
    static readonly string[] STATUSES = { "Chờ xử lý", "Đang xử lý", "Đã xử lý", "Lưu hồ sơ" };
    static readonly string[] ROLES = { "admin", "lanhdao", "vanthu", "canbo" };
    // Cấu trúc tên đăng nhập bắt buộc khi quản trị viên tạo tài khoản: đơnvị_tênviếttắt_sốhiệu (Ví dụ: abc_phanmemqlvb_123).
    // Giữ giống USERNAME_RULE trong www\index.html.
    const string USERNAME_RULE = "^[a-z]{1,10}_[a-z]{2,20}_[0-9]{1,6}$";
    const string USERNAME_RULE_MSG = "Tên đăng nhập phải theo cấu trúc: tênđơnvịviếttắt_tênngườidùng_sốhiệu, Ví dụ: abc_phanmemqlvb_123 " +
        "(tên đơn vị viết tắt tối đa 10 chữ cái; tên người dùng 2–20 chữ cái; số hiệu từ 1 đến 6 chữ số; " +
        "chữ thường không dấu, ngăn cách bằng dấu gạch dưới \"_\")";
    // Thông tin cá nhân của tài khoản (ngoài Tên đăng nhập, Họ tên, Vai trò): tên cột -> nhãn dùng trong lỗi / nhật ký
    static readonly Dictionary<string, string> PROFILE = new Dictionary<string, string> {
        {"ngaySinh","Ngày tháng năm sinh"},{"chucDanh","Chức danh"},{"chucVu","Chức vụ"},{"toCongTac","Tổ công tác"},
        {"soDienThoai","Số điện thoại"},{"email","Thư điện tử"},{"noiO","Nơi ở hiện tại"}
    };
    static readonly Dictionary<string, string> LABEL = new Dictionary<string, string> {
        // Tên trường dùng trong thông báo lỗi và nhật ký: giữ giống nhãn trong "Chi tiết văn bản" (www\index.html, LABELS);
        // "Ngày ban hành" trùng tiêu đề cột bảng / Excel
        {"soDen","Số đến"},{"ngayDen","Ngày nhận"},{"hinhThuc","Hình thức nhận"},{"soKyHieu","Số, ký hiệu"},{"ngayVB","Ngày ban hành"},
        {"loai","Loại văn bản"},{"bcThang","Báo cáo tháng"},{"bcQuy","Báo cáo quý"},{"bc6Thang","Báo cáo 6 tháng"},{"bcNam","Báo cáo 1 năm"},
        {"nhacThang","Nhắc báo cáo tháng"},{"nhacQuy","Nhắc báo cáo quý"},{"nhac6Thang","Nhắc báo cáo 6 tháng"},{"nhacNam","Nhắc báo cáo năm"},
        {"coQuan","Cơ quan ban hành"},{"nguoiKy","Người ký"},{"trichYeu","Trích yếu"},{"doMat","Độ mật"},{"doKhan","Độ khẩn"},
        {"soTo","Số tờ/số bản"},{"nguoiXL","Đơn vị/người xử lý"},{"hanXL","Hạn xử lý"},{"yKien","Ý kiến chỉ đạo/phân công"},{"trangThai","Trạng thái"},
        {"ngayXong","Ngày hoàn thành"},{"ketQua","Kết quả xử lý"},{"soTraLoi","Số, ký hiệu văn bản trả lời"},{"hoSo","Lưu hồ sơ số"},{"ghiChu","Ghi chú"} };

    // Máy trạm: giữ cửa sổ cài đặt để người dùng đọc được thông báo.
    public static void PauseExit()
    {
        try
        {
            if (!Console.IsInputRedirected)
            {
                Console.WriteLine();
                Console.WriteLine("  Nhấn phím bất kỳ để đóng cửa sổ...");
                Console.ReadKey(true);
            }
        }
        catch { }
    }

    [DllImport("kernel32.dll")] static extern bool AllocConsole();

    // Tham số:  [cổng] [local] [may-tram] [--khong-mo-app] [--khong-giao-dien] [--khong-bieu-tuong]
    //   --khong-mo-app     : máy chủ chạy ngầm nhưng không tự mở cửa sổ phần mềm (dùng khi tự chạy lúc bật máy)
    //   --khong-giao-dien  : không biểu tượng khay, không mở cửa sổ, không hỏi (dùng để chạy thử)
    // Nội bộ (CapNhat.cs):  cap-nhat-phu <pid> = tiến trình thay tệp;  --sau-cap-nhat = máy chủ bản mới, khóa tới khi được xác nhận chạy tốt
    [STAThread]
    static void Main(string[] args)
    {
        // Mọi biểu thức chính quy đều có hạn giờ: dữ liệu cố ý gây chậm (tệp PDF độc) không treo được luồng xử lý
        AppDomain.CurrentDomain.SetData("REGEX_DEFAULT_MATCH_TIMEOUT", TimeSpan.FromSeconds(5));
        System.Windows.Forms.Application.EnableVisualStyles();
        System.Windows.Forms.Application.SetCompatibleTextRenderingDefault(false);   // vẽ chữ bằng GDI như TextW đo: dòng dài không bị cắt
        bool quiet = args.Contains("--khong-giao-dien");
        // Máy trạm bấm biểu tượng: "Quản lý văn bản đến.exe" mo-app <địa chỉ> mở cửa sổ phần mềm và giữ biểu tượng thanh tác vụ
        // nét tới khi cửa sổ đóng (xem AppWindowIcon).
        if (args.Length >= 2 && args[0] == "mo-app")
        {
            Launcher.Launch(args[1]);
            new Thread(() => CapNhat.MayTram(args[1])).Start();   // luồng thường: đóng cửa sổ sớm vẫn thay xong tệp
            if (Launcher.FindAppBrowser() != null) AppWindowIcon.RunUntilClosed();   // mở bằng trình duyệt mặc định: không có cửa sổ app để giữ
            return;
        }
        if (args.Length == 2 && args[0] == "cap-nhat-phu") { CapNhat.ChayPhu(int.Parse(args[1])); return; }
        bool sauCapNhat = args.Contains("--sau-cap-nhat");
        // trước khi xét chế độ: lần cập nhật dở có thể đang thiếu thư mục www
        if (!args.Contains("may-tram") && !CapNhat.KhiKhoiDong(sauCapNhat, quiet)) return;
        thamSo = args;
        // MÁY CHỦ hay MÁY TRẠM: "Quản lý văn bản đến.exe" may-tram luôn là máy trạm; còn lại theo lựa chọn đã ghi nhớ
        // (che-do.txt cạnh exe) – lần đầu chạy thì hỏi người dùng (xem CheDoMay). Chế độ không giao diện (chạy thử):
        // giữ cách nhận cũ – bên cạnh exe không có thư mục www là máy trạm.
        bool client;
        if (args.Contains("may-tram")) client = true;
        else if (quiet) client = !Directory.Exists(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "www"));
        else
        {
            string cd = CheDoMay.Xac(args);
            if (cd == null) return;   // bấm Hủy / thiếu thư mục www khi đã chọn máy chủ
            client = cd == CheDoMay.TRAM;
        }
        // Kiểm tra .NET Framework (cả hai chế độ) và SQLite (chỉ máy chủ cần)
        if (!Prereq.Check(!client, quiet)) return;
        if (client)
        {
            if (!quiet) AllocConsole();   // exe là ứng dụng cửa sổ: tự mở cửa sổ đen để hỏi địa chỉ
            try { Console.OutputEncoding = Encoding.UTF8; } catch { }
            try { Console.Title = "Cài đặt Quản lý văn bản"; } catch { }
            try { Launcher.Setup(args, quiet); }
            catch (Exception e) { Console.WriteLine("[LỖI] " + e.Message); if (!quiet) PauseExit(); }
            return;
        }

        // Chế độ MÁY CHỦ: chạy ngầm, biểu tượng ở khay hệ thống, đồng thời mở cửa sổ phần mềm.
        var log = new LogWriter();
        Console.SetOut(log);
        // Lỗi nặng làm máy chủ dừng: ghi lại nguyên nhân vào nhật ký (tệp) để tra cứu sau
        AppDomain.CurrentDomain.UnhandledException += (s, e) =>
        { try { Console.WriteLine("[" + LogNow() + "] LỖI NẶNG, máy chủ dừng: " + e.ExceptionObject); } catch { } };
        int port = 8080;
        foreach (var a in args) { int p; if (int.TryParse(a, out p) && p > 0 && p < 65536) { port = p; break; } }
        string url = "http://localhost:" + port;
        bool started;
        try { started = Start(args, port); }
        catch (Exception e)
        {
            Log("Không khởi động được máy chủ: " + e.Message);
            if (!quiet && !sauCapNhat) System.Windows.Forms.MessageBox.Show("Không khởi động được máy chủ:\n\n" + e.Message, "Quản lý văn bản",
                System.Windows.Forms.MessageBoxButtons.OK, System.Windows.Forms.MessageBoxIcon.Error);
            return;
        }
        if (!started)
        {
            if (sauCapNhat) return;   // tiến trình phụ thấy bản mới tắt thì quay lui
            // Cổng đang bận: nếu là chính máy chủ này đang chạy thì chỉ mở cửa sổ phần mềm.
            if (Launcher.TestServer(url)) { if (!quiet && !args.Contains("--khong-mo-app")) Launcher.Launch(url); }
            else if (!quiet) System.Windows.Forms.MessageBox.Show("Không mở được cổng " + port + ": cổng đang bị phần mềm khác dùng.\n\n" +
                "Hãy chạy với cổng khác: tạo shortcut của \"Quản lý văn bản đến.exe\", thêm số cổng vào cuối ô Target (ví dụ: 8090).",
                "Quản lý văn bản", System.Windows.Forms.MessageBoxButtons.OK, System.Windows.Forms.MessageBoxIcon.Warning);
            return;
        }
        if (!quiet || KhoaCapNhat.THU) { var tk = new Thread(CapNhat.VongKiemTra); tk.IsBackground = true; tk.Start(); }
        if (quiet) { Thread.Sleep(Timeout.Infinite); return; }
        Tray.Run(port, Path.Combine(root, "data"), log, !args.Contains("--khong-mo-app"));
    }

    static Mutex khoaDuLieu;   // giữ suốt đời tiến trình
    // Các địa chỉ IPv4 của máy (không đọc được tên máy / mạng thì rỗng, máy chủ vẫn chạy)
    public static List<IPAddress> IpMay()
    {
        try { return Dns.GetHostAddresses(Dns.GetHostName()).Where(x => x.AddressFamily == AddressFamily.InterNetwork).ToList(); }
        catch (SocketException e) { Log("Không đọc được địa chỉ mạng của máy: " + e.Message); return new List<IPAddress>(); }
    }

    // Khởi động máy chủ; trả về false nếu cổng đang bận. Vòng nhận kết nối chạy ở luồng nền.
    static bool Start(string[] args, int port)
    {
        bool localOnly = args.Contains("local");

        // Mỗi kết nối giữ một luồng; trình duyệt hay mở sẵn kết nối rồi để không. Mặc định chỉ có vài luồng, mỗi giây thêm 1–2 -> cả cơ quan phải chờ
        int lu, io; ThreadPool.GetMinThreads(out lu, out io); ThreadPool.SetMinThreads(Math.Max(lu, 300), io);
        root = AppDomain.CurrentDomain.BaseDirectory;
        www = Path.Combine(root, "www") + "\\";
        string dataDir = Path.Combine(root, "data");
        filesDir = Path.Combine(dataDir, "files");
        backupDir = Path.Combine(dataDir, "backup");
        congDangMo = port;
        if (!localOnly && !args.Contains("--khong-giao-dien") && !args.Contains("--sau-cap-nhat")) Tray.KiemTraTuongLua(port);   // trước khi mở cổng: tránh bảng hỏi tường lửa của Windows
        var listener = new TcpListener(localOnly ? IPAddress.Loopback : IPAddress.Any, port);
        try { listener.Start(); }
        catch (SocketException) { return false; }   // cổng bận: chưa đụng gì tới dữ liệu, nhật ký của máy chủ đang chạy
        Directory.CreateDirectory(filesDir);
        Directory.CreateDirectory(backupDir);
        LogWriter.FilePath = Path.Combine(dataDir, "nhat-ky-may-chu.txt");
        // Hai máy chủ (khác cổng) cùng ghi một thư mục data: máy trạm thấy dữ liệu cũ, tệp ghi đè nhau -> chỉ cho một
        bool dauTien;
        khoaDuLieu = new Mutex(true, "Global\\QLVB-" + Sha(Path.GetFullPath(dataDir).ToLowerInvariant()), out dauTien);
        if (!dauTien)
        {
            listener.Stop();
            throw new Exception("Dữ liệu trong thư mục này đang được một máy chủ Quản lý văn bản khác sử dụng (chạy ở cổng khác).\nHãy tắt máy chủ đó trước: chuột phải biểu tượng ở khay hệ thống > Tắt máy chủ.");
        }
        Console.WriteLine("[" + LogNow() + "] ---------- Khởi động máy chủ (cổng " + port + ") ----------");
        try
        {
            db = new Db(Path.Combine(dataDir, "vanban.db"));
            InitSchema();
            MigrateFileLayout();
        }
        catch { listener.Stop(); throw; }

        var t = new Thread(BackupLoop); t.IsBackground = true; t.Start();
        ThreadPool.QueueUserWorkItem(_ => DocChuTep());

        Console.WriteLine("=================================================");
        Console.WriteLine(" MÁY CHỦ QUẢN LÝ VĂN BẢN ĐANG CHẠY");
        Console.WriteLine("=================================================");
        Console.WriteLine(" Trên máy này:    http://localhost:" + port);
        if (!localOnly) Console.WriteLine(" Máy khác trong mạng (theo tên máy, không đổi khi đổi IP): http://" + Dns.GetHostName() + ":" + port);
        if (!localOnly)
            foreach (var ip in IpMay())
                Console.WriteLine(" Máy khác trong mạng: http://" + ip + ":" + port);
        Console.WriteLine(" Dữ liệu lưu tại: " + dataDir);
        Console.WriteLine(" Phiên bản phần mềm: " + PhienBan);
        Console.WriteLine(" Thành phần: .NET Framework " + Prereq.NetName() + ", SQLite " + Prereq.SqliteVersion());
        Console.WriteLine(" Máy chủ chạy ngầm: biểu tượng ở khay hệ thống (góc phải thanh tác vụ).");
        Console.WriteLine(" Tắt máy chủ: chuột phải biểu tượng đó > Tắt máy chủ.");
        Console.WriteLine("=================================================");
        string thuMuc = args.Where(a => a.StartsWith("--thu-muc=")).Select(a => a.Substring(10)).FirstOrDefault();
        if (!args.Contains("--khong-bieu-tuong") && (thuMuc != null || !args.Contains("--khong-giao-dien")))
            Launcher.EnsureServerShortcut(port, dataDir, thuMuc);

        var acc = new Thread(() =>
        {
            while (true)
            {
                try { TcpClient c = listener.AcceptTcpClient(); ThreadPool.QueueUserWorkItem(Handle, c); }
                catch (Exception e) { Console.WriteLine("[" + LogNow() + "] Lỗi nhận kết nối: " + e.Message); Thread.Sleep(200); }
            }
        });
        acc.IsBackground = true; acc.Start();
        return true;
    }

    static void InitSchema()
    {
        string[] sql = {
            "CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, fullname TEXT NOT NULL, role TEXT NOT NULL, pwhash TEXT NOT NULL, salt TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, createdAt TEXT)",
            "CREATE TABLE IF NOT EXISTS sessions(tokenHash TEXT PRIMARY KEY, userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL)",
            "CREATE TABLE IF NOT EXISTS docs(id INTEGER PRIMARY KEY, nam INTEGER NOT NULL, soDen INTEGER NOT NULL, ngayDen TEXT NOT NULL, hinhThuc TEXT, soKyHieu TEXT, ngayVB TEXT, loai TEXT, coQuan TEXT, nguoiKy TEXT, trichYeu TEXT, doMat TEXT, doKhan TEXT, soTo TEXT, nguoiXL TEXT, hanXL TEXT, yKien TEXT, trangThai TEXT, ngayXong TEXT, ketQua TEXT, hoSo TEXT, ghiChu TEXT, taoLuc TEXT, taoBoi TEXT, capNhat TEXT, capNhatBoi TEXT, UNIQUE(nam, soDen))",
            "CREATE TABLE IF NOT EXISTS files(id INTEGER PRIMARY KEY, docId INTEGER NOT NULL REFERENCES docs(id) ON DELETE CASCADE, name TEXT NOT NULL, size INTEGER, uploadedBy TEXT, uploadedAt TEXT)",
            "CREATE TABLE IF NOT EXISTS log(id INTEGER PRIMARY KEY, at TEXT, username TEXT, action TEXT, docId INTEGER, detail TEXT)",
            "CREATE INDEX IF NOT EXISTS ix_files_doc ON files(docId)",
            "CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT)",
            // Ý kiến trao đổi trên từng văn bản (xóa văn bản thì xóa luôn ý kiến)
            "CREATE TABLE IF NOT EXISTS y_kien(id INTEGER PRIMARY KEY, docId INTEGER NOT NULL REFERENCES docs(id) ON DELETE CASCADE, at TEXT, username TEXT, noiDung TEXT NOT NULL)",
            "CREATE INDEX IF NOT EXISTS ix_ykien_doc ON y_kien(docId)",
            "CREATE INDEX IF NOT EXISTS ix_log_doc ON log(docId)",
            // Đã xem: lần đầu mỗi tài khoản mở chi tiết văn bản (xóa văn bản thì xóa theo)
            "CREATE TABLE IF NOT EXISTS doc_xem(docId INTEGER NOT NULL REFERENCES docs(id) ON DELETE CASCADE, username TEXT NOT NULL COLLATE NOCASE, at TEXT, PRIMARY KEY(docId, username))",
            // Gia hạn: mỗi lần đổi Hạn xử lý (đã có hạn) ghi hạn cũ, hạn mới, lý do
            "CREATE TABLE IF NOT EXISTS gia_han(id INTEGER PRIMARY KEY, docId INTEGER NOT NULL REFERENCES docs(id) ON DELETE CASCADE, at TEXT, username TEXT, hanCu TEXT, hanMoi TEXT, lyDo TEXT)",
            "CREATE INDEX IF NOT EXISTS ix_giahan_doc ON gia_han(docId)",
            // Phối hợp: người đứng đầu ô Đơn vị/người xử lý là chủ trì, những người sau là phối hợp; mỗi người phối hợp tự báo xong phần mình
            "CREATE TABLE IF NOT EXISTS phoi_hop(docId INTEGER NOT NULL REFERENCES docs(id) ON DELETE CASCADE, fullname TEXT NOT NULL COLLATE NOCASE, xongLuc TEXT, PRIMARY KEY(docId, fullname))",
            // Cán bộ xin gia hạn (đơn vị có tài khoản Lãnh đạo): lãnh đạo hoặc văn thư duyệt; dongY: 1 đồng ý, 0 không
            "CREATE TABLE IF NOT EXISTS xin_gia_han(id INTEGER PRIMARY KEY, docId INTEGER NOT NULL REFERENCES docs(id) ON DELETE CASCADE, at TEXT, username TEXT, hanMoi TEXT, lyDo TEXT, duyetLuc TEXT, duyetBoi TEXT, dongY INTEGER, lyDoDuyet TEXT)",
            "CREATE INDEX IF NOT EXISTS ix_xingiahan_doc ON xin_gia_han(docId)",
            // Kỳ báo cáo đã nộp (loai: cột hạn báo cáo; han: hạn của kỳ đó)
            "CREATE TABLE IF NOT EXISTS bc_xong(docId INTEGER NOT NULL REFERENCES docs(id) ON DELETE CASCADE, loai TEXT NOT NULL, han TEXT NOT NULL, luc TEXT, username TEXT, PRIMARY KEY(docId, loai, han))",
            // Danh mục hồ sơ: docs.hoSo ghi số, ký hiệu hồ sơ (vẫn gõ tay được số ngoài danh mục)
            "CREATE TABLE IF NOT EXISTS ho_so(id INTEGER PRIMARY KEY, so TEXT NOT NULL, tieuDe TEXT NOT NULL, thoiHan TEXT, nguoiLap TEXT, ghiChu TEXT)"
        };
        foreach (var s in sql) db.Exec(s);
        // Cột path (đường dẫn tương đối của tệp trong data\files) – thêm cho CSDL tạo từ bản cũ
        if (!db.Query("PRAGMA table_info(files)").Any(c => S(c["name"]) == "path"))
            db.Exec("ALTER TABLE files ADD COLUMN path TEXT");
        // Cột Tổ công tác của tài khoản (quản trị viên nhập khi thêm / sửa tài khoản)
        // và các cột Thông tin cá nhân (mỗi người tự sửa tại ☰ Khác → Sửa thông tin cá nhân)
        var ucols = db.Query("PRAGMA table_info(users)").Select(c => S(c["name"])).ToList();
        foreach (var k in PROFILE.Keys)
            if (!ucols.Contains(k)) db.Exec("ALTER TABLE users ADD COLUMN " + k + " TEXT");
        // Giao diện cá nhân của từng tài khoản (JSON {s, md}); NULL = dùng giao diện mặc định
        if (!ucols.Contains("theme")) db.Exec("ALTER TABLE users ADD COLUMN theme TEXT");
        // Phải đổi mật khẩu ở lần đăng nhập tới (1): tài khoản nhập theo danh sách Excel với mật khẩu mặc định
        if (!ucols.Contains("doiMk")) db.Exec("ALTER TABLE users ADD COLUMN doiMk INTEGER NOT NULL DEFAULT 0");
        // 4 hạn báo cáo của văn bản loại "Báo cáo" – thêm cho CSDL tạo từ bản cũ
        var dcols = db.Query("PRAGMA table_info(docs)").Select(c => S(c["name"])).ToList();
        // Thùng rác: văn bản bị xóa giữ lại 30 ngày (xoaLuc = lúc xóa; NULL = đang dùng)
        if (!dcols.Contains("xoaLuc")) db.Exec("ALTER TABLE docs ADD COLUMN xoaLuc TEXT");
        if (!dcols.Contains("xoaBoi")) db.Exec("ALTER TABLE docs ADD COLUMN xoaBoi TEXT");
        // soTraLoi: số văn bản trả lời; nhac…: ngày nhắc báo cáo; trinhLuc / ykLuc / ykBoi: trình lãnh đạo, lúc và người cho ý kiến
        foreach (var k in NHAC_FIELDS.Concat(new[] { "soTraLoi", "trinhLuc", "ykLuc", "ykBoi" }))
            if (!dcols.Contains(k)) db.Exec("ALTER TABLE docs ADD COLUMN " + k + " TEXT");
        foreach (var k in BAO_CAO_FIELDS)
        {
            if (!dcols.Contains(k)) db.Exec("ALTER TABLE docs ADD COLUMN " + k + " TEXT");
            // Bản trước lưu hạn báo cáo dạng ngày yyyy-mm-dd; nay là chữ tự do → đổi thành dd/mm/yyyy cho dễ đọc
            db.Exec("UPDATE docs SET " + k + "=substr(" + k + ",9,2)||'/'||substr(" + k + ",6,2)||'/'||substr(" + k + ",1,4) WHERE " + k +
                " GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'");
        }
        // Bộ đếm số thứ tự tệp đính kèm theo ngày: chỉ tăng, không dùng lại số của tệp đã xóa
        db.Exec("CREATE TABLE IF NOT EXISTS file_seq (day TEXT PRIMARY KEY, n INTEGER NOT NULL)");
        // Lần mở văn bản gần nhất (thông báo ý kiến / gia hạn mới); "at" vẫn là lần mở đầu tiên (mục Đã xem)
        if (!db.Query("PRAGMA table_info(doc_xem)").Any(c => S(c["name"]) == "xemCuoi")) db.Exec("ALTER TABLE doc_xem ADD COLUMN xemCuoi TEXT");
        TaoBangGiaoViec();
        // Chữ đọc được trong tệp PDF đính kèm (tìm theo nội dung tệp); NULL = chưa đọc
        if (!db.Query("PRAGMA table_info(files)").Any(c => S(c["name"]) == "noiDung")) db.Exec("ALTER TABLE files ADD COLUMN noiDung TEXT");
        // Bản trước đọc sót chữ của nhiều tệp PDF (LibreOffice, Ghostscript…): đọc lại một lần (kể cả tệp mới đọc được vài trang)
        if (db.Scalar("SELECT 1 FROM settings WHERE key='docLaiPdf'") == null)
        {
            db.Exec("UPDATE files SET noiDung=NULL");
            db.Exec("INSERT INTO settings(key, value) VALUES('docLaiPdf', '1')");
        }
        // Lúc tài khoản bấm "Đánh dấu đã đọc" ở chuông thông báo
        if (!ucols.Contains("tbDaDoc")) db.Exec("ALTER TABLE users ADD COLUMN tbDaDoc TEXT");
    }

    // Lúc từng người được giao từng văn bản (chuông "Văn bản mới giao" tính riêng mỗi người). CSDL cũ: người đã mở văn bản
    // lấy lúc mở lần đầu (coi như đã biết), người chưa mở lấy lúc sửa gần nhất
    static void TaoBangGiaoViec()
    {
        lock (db.Lock)
        {
            if (db.Scalar("SELECT 1 FROM sqlite_master WHERE type='table' AND name='giao_viec'") != null) return;
            db.Exec("BEGIN");   // tạo bảng và điền dữ liệu cùng lúc: bị ngắt giữa chừng thì lần sau làm lại từ đầu
            try
            {
                db.Exec("CREATE TABLE giao_viec(docId INTEGER NOT NULL REFERENCES docs(id) ON DELETE CASCADE, fullname TEXT NOT NULL COLLATE NOCASE, luc TEXT NOT NULL, PRIMARY KEY(docId, fullname))");
                var daXem = db.Query("SELECT x.docId, x.at, u.fullname FROM doc_xem x JOIN users u ON u.username=x.username COLLATE NOCASE").ToLookup(x => (long)x["docId"]);
                foreach (var d in db.Query("SELECT id, nguoiXL, COALESCE(substr(NULLIF(capNhat,''),1,19), taoLuc, '') AS luc FROM docs WHERE nguoiXL<>''"))
                    foreach (var n in DsXuLy(S(d["nguoiXL"])))
                        GhiGiao((long)d["id"], n, daXem[(long)d["id"]].Where(x => CungTen(S(x["fullname"]), n)).Select(x => S(x["at"])).FirstOrDefault() ?? S(d["luc"]));
                db.Exec("COMMIT");
            }
            catch { db.Exec("ROLLBACK"); throw; }
        }
    }
    static void GhiGiao(long docId, string ten, string luc) { db.Exec("INSERT OR REPLACE INTO giao_viec(docId, fullname, luc) VALUES(?,?,?)", docId, ten, luc); }

    // ---------- Khóa khi cập nhật ----------
    public static volatile bool dangKhoa;   // đang cập nhật: từ chối mọi yêu cầu mới
    public static int dangXuLy;             // số yêu cầu đang làm (tính cả lúc đang nhận tệp tải lên và đang gửi kết quả)
    public static int congDangMo; public static string[] thamSo;
    static readonly System.Collections.Concurrent.ConcurrentDictionary<long, DateTime> lucDung = new System.Collections.Concurrent.ConcurrentDictionary<long, DateTime>();
    // Người có yêu cầu trong 2 phút gần đây (trang đang mở tự hỏi máy chủ mỗi phút)
    public static int SoNguoiDangDung() { return lucDung.Values.Count(t => t > DateTime.UtcNow.AddMinutes(-2)); }
    public static string CaiDat(string key) { return db.Scalar("SELECT value FROM settings WHERE key=?", key) as string; }
    // Vẫn trả lời khi đang khóa: trạng thái, và /api/me (chỉ đọc; exe dùng để biết máy chủ đang chạy)
    static bool KhongKhoa(Req r) { return !r.Path.StartsWith("/api/") || (r.Method == "GET" && (r.Path == "/api/trang-thai" || r.Path == "/api/me")); }
    static void VaoXuLy(Req r)
    {
        if (KhongKhoa(r)) return;
        Interlocked.Increment(ref dangXuLy);   // tăng TRƯỚC khi xem khóa: bên khóa đặt khóa rồi mới đếm nên không lọt yêu cầu nào
        if (dangKhoa) { Interlocked.Decrement(ref dangXuLy); throw new HttpError(503, "Máy chủ đang cập nhật, vui lòng chờ ít phút"); }
        r.DangDem = true;
    }
    static void XongXuLy(Req r) { if (r.DangDem) { r.DangDem = false; Interlocked.Decrement(ref dangXuLy); } }
    // Cửa sổ chọn tệp / thư mục trên máy chủ có thể bị bỏ quên cả đêm: lúc chờ chọn không tính là đang làm dở, nếu không sẽ chặn cập nhật
    static string ChoChon(Req r, Func<string> mo) { XongXuLy(r); string p = mo(); VaoXuLy(r); return p; }

    // ---------- Vòng đời một kết nối ----------
    static void Handle(object o)
    {
        using (var client = (TcpClient)o)
        {
            try
            {
                client.ReceiveTimeout = 10000; client.SendTimeout = 60000;
                NetworkStream s = client.GetStream();
                Resp res; Req req = null;
                try {
                try
                {
                    try { req = Read(s, ((IPEndPoint)client.Client.RemoteEndPoint).Address.ToString()); }
                    catch (IOException) { return; }   // máy khách ngắt kết nối; lỗi đọc / ghi đĩa trong Route thì báo ở dưới
                    if (req == null) return;
                    res = Route(req);
                }
                catch (HttpError e) { res = Err(e.Status, e.Message); }
                catch (DbError e) { Console.WriteLine("[CSDL] " + e.Message); res = Err(500, LoiRo(e) ?? "Lỗi cơ sở dữ liệu: " + e.Message); }
                catch (Exception e) { Console.WriteLine("[LỖI] " + e); res = Err(500, LoiRo(e) ?? "Lỗi máy chủ: " + e.Message); }
                if (req != null && res.Body.Length > 1024 && NhanGzip(req) && !res.Headers.Contains(DA_NEN)
                    && (res.Type.StartsWith("application/json") || res.Type.StartsWith("text/") || res.Type.Contains("javascript")))
                {
                    res.Body = Nen(res.Body);
                    res.Headers.Add(DA_NEN); res.Headers.Add("Vary: Accept-Encoding");
                }
                using (res.Luong) Write(s, res);
                if (req == null)
                {
                    // Từ chối khi máy khách chưa gửi hết (tệp quá lớn): đóng ngay thì Windows ngắt ngang, trình duyệt không đọc được
                    // lý do. Báo đã gửi xong, nhận nốt rồi bỏ (tối đa 30 giây) mới đóng.
                    client.Client.Shutdown(SocketShutdown.Send);
                    var bo = new byte[65536]; var han = DateTime.UtcNow.AddSeconds(30);
                    while (DateTime.UtcNow < han && s.Read(bo, 0, bo.Length) > 0) { }
                }
                } finally { if (req != null) XongXuLy(req); }
            }
            catch { }
        }
    }

    static Req Read(NetworkStream s, string ip)
    {
        var hdr = new MemoryStream();
        int state = 0;
        var han = DateTime.UtcNow.AddSeconds(15);   // tổng thời gian nhận phần đầu: gửi nhỏ giọt không giữ được luồng xử lý
        while (state < 4)
        {
            int b = s.ReadByte();
            if (b < 0) return null;
            if (DateTime.UtcNow > han) throw new IOException("Gửi quá chậm");
            hdr.WriteByte((byte)b);
            if (hdr.Length > 32768) throw new HttpError(400, "Header quá lớn");
            if (b == '\r' && (state == 0 || state == 2)) state++;
            else if (b == '\n' && (state == 1 || state == 3)) state++;
            else state = (b == '\r') ? 1 : 0;
        }
        string[] lines = Encoding.UTF8.GetString(hdr.ToArray()).Split(new[] { "\r\n" }, StringSplitOptions.None);
        string[] first = lines[0].Split(' ');
        if (first.Length < 3) throw new HttpError(400, "Yêu cầu không hợp lệ");
        var r = new Req { Method = first[0].ToUpperInvariant(), Ip = ip };
        string target = first[1];
        int qi = target.IndexOf('?');
        r.Path = Uri.UnescapeDataString(qi >= 0 ? target.Substring(0, qi) : target);
        if (qi >= 0)
            foreach (var kv in target.Substring(qi + 1).Split('&'))
            {
                if (kv.Length == 0) continue;
                int e = kv.IndexOf('=');
                string k = e >= 0 ? kv.Substring(0, e) : kv, v = e >= 0 ? kv.Substring(e + 1) : "";
                r.Query[Uri.UnescapeDataString(k.Replace('+', ' '))] = Uri.UnescapeDataString(v.Replace('+', ' '));
            }
        for (int i = 1; i < lines.Length; i++)
        {
            int c = lines[i].IndexOf(':');
            if (c > 0) r.Headers[lines[i].Substring(0, c).Trim()] = lines[i].Substring(c + 1).Trim();
        }
        // Chưa đăng nhập: nhận xong mới tính là đang làm dở, để máy lạ gửi nhỏ giọt không chặn được việc cập nhật
        if (r.Path.StartsWith("/api/") && r.H("Content-Length") != null && CurrentUser(r) == null) { DocThan(s, r); VaoXuLy(r); return r; }
        VaoXuLy(r);
        try { DocThan(s, r); } catch { XongXuLy(r); throw; }
        return r;
    }

    static void DocThan(NetworkStream s, Req r)
    {
        long len = 0;
        string cl = r.H("Content-Length");
        if (cl != null && !long.TryParse(cl, out len)) throw new HttpError(400, "Content-Length sai");
        // Chỉ yêu cầu tải tệp đính kèm, gói cập nhật (đã đăng nhập) được gửi dữ liệu lớn; yêu cầu khác tối đa 2 MB
        // -> máy lạ không thể bắt máy chủ cấp 150 MB bộ nhớ cho mỗi kết nối trước khi đăng nhập
        bool upload = r.Method == "POST" && Regex.IsMatch(r.Path, @"^/api/(docs/\d+/files|cap-nhat/tep)/?$");
        if (len > (upload ? MAX_BODY : MAX_JSON)) throw new HttpError(413, "Dữ liệu gửi lên quá lớn");
        if (upload && len > MAX_JSON && CurrentUser(r) == null) throw new HttpError(401, "Chưa đăng nhập hoặc phiên làm việc đã hết hạn");
        if (len > 0)
        {
            r.Body = new byte[len];
            var han = DateTime.UtcNow.AddSeconds(60 + len / 20000);   // mạng chậm nhất chấp nhận: 20 KB/giây
            int off = 0;
            while (off < len)
            {
                int n = s.Read(r.Body, off, (int)Math.Min(65536, len - off));
                if (n <= 0 || DateTime.UtcNow > han) throw new IOException("Kết nối bị ngắt");
                off += n;
            }
        }
    }

    static void Write(Stream s, Resp r)
    {
        var sb = new StringBuilder();
        sb.Append("HTTP/1.1 ").Append(r.Status).Append(' ').Append(Reason(r.Status)).Append("\r\n");
        sb.Append("Content-Type: ").Append(r.Type).Append("\r\n");
        sb.Append("Content-Length: ").Append(r.Luong != null ? r.Luong.Length : r.Body.Length).Append("\r\n");
        sb.Append("Connection: close\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: SAMEORIGIN\r\nReferrer-Policy: no-referrer\r\n");
        if (!r.Headers.Any(h => h.StartsWith("Cache-Control:"))) sb.Append("Cache-Control: no-store\r\n");
        foreach (var h in r.Headers) sb.Append(h).Append("\r\n");
        sb.Append("\r\n");
        byte[] hb = Encoding.UTF8.GetBytes(sb.ToString());
        s.Write(hb, 0, hb.Length);
        if (r.Luong != null) r.Luong.CopyTo(s); else s.Write(r.Body, 0, r.Body.Length);
        s.Flush();
    }

    static string Reason(int c)
    {
        switch (c)
        {
            case 200: return "OK"; case 304: return "Not Modified"; case 301: return "Moved Permanently"; case 400: return "Bad Request"; case 401: return "Unauthorized"; case 403: return "Forbidden";
            case 404: return "Not Found"; case 409: return "Conflict"; case 413: return "Payload Too Large"; case 429: return "Too Many Requests"; case 503: return "Service Unavailable";
            default: return "Error";
        }
    }

    // ---------- Tiện ích ----------
    const string DA_NEN = "Content-Encoding: gzip";
    static bool NhanGzip(Req r) { return (r.H("Accept-Encoding") ?? "").Contains("gzip"); }
    static byte[] Nen(byte[] b)
    {
        var ms = new MemoryStream();
        using (var gz = new System.IO.Compression.GZipStream(ms, System.IO.Compression.CompressionLevel.Fastest, true)) gz.Write(b, 0, b.Length);
        return ms.ToArray();
    }
    static Resp J(object o) { var r = new Resp(); r.Body = Encoding.UTF8.GetBytes(Json.Serialize(o)); return r; }
    static Resp Ok() { return J(new Dictionary<string, object> { { "ok", true } }); }
    // Lỗi hay gặp của ổ đĩa, tệp: nói bằng tiếng Việt, không lộ đường dẫn trên máy chủ (chi tiết có trong nhật ký máy chủ); lỗi khác -> null
    public static string LoiRo(Exception e)
    {
        var d = e as DbError;
        int ma = e is IOException ? e.HResult & 0xFFFF : 0;
        if ((d != null && d.Code == 13) || ma == 112 || ma == 39) return "Ổ đĩa đã đầy nên không lưu được. Quản trị viên cần xóa bớt tệp để có chỗ trống rồi làm lại.";
        if (ma == 32 || ma == 33) return "Tệp đang bị phần mềm khác giữ (ví dụ phần mềm diệt virus). Vui lòng thử lại sau ít phút.";
        if (e is UnauthorizedAccessException) return "Máy chủ không có quyền đọc hoặc ghi tệp này. Quản trị viên xem chi tiết trong nhật ký máy chủ.";
        return null;
    }
    static Resp Err(int st, string msg) { var r = J(new Dictionary<string, object> { { "error", msg } }); r.Status = st; return r; }
    static string S(object o) { return o == null ? "" : Convert.ToString(o, System.Globalization.CultureInfo.InvariantCulture); }
    static string S(Dictionary<string, object> d, string k) { object v; return d.TryGetValue(k, out v) ? S(v) : ""; }
    static string Now() { return DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"); }   // dạng lưu trong CSDL
    static string LogNow() { return DateTime.Now.ToString("dd/MM/yyyy HH:mm:ss"); }   // dạng hiển thị trong nhật ký máy chủ
    static string Today() { return DateTime.Now.ToString("yyyy-MM-dd"); }
    static long Unix() { return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalSeconds; }
    static bool IsDate(string s)
    {
        DateTime d;
        return DateTime.TryParseExact(s, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out d);
    }
    static long ParseId(string s) { long v; return long.TryParse(s, out v) ? v : 0; }
    static string Short(string s) { s = s ?? ""; return s.Length > 80 ? s.Substring(0, 80) + "…" : s; }

    static void Require(Dictionary<string, object> u, params string[] roles)
    {
        if (!roles.Contains((string)u["role"])) throw new HttpError(403, "Tài khoản của bạn không có quyền thực hiện thao tác này");
    }

    public static void Log(Dictionary<string, object> u, string action, object docId, string detail)
    {
        db.ExecPhu("INSERT INTO log(at,username,action,docId,detail) VALUES(?,?,?,?,?)",
            Now(), u == null ? "" : (string)u["username"], action, docId, detail);
    }

    // ---------- Mật khẩu & phiên đăng nhập ----------
    static string NewSalt() { var b = new byte[16]; using (var g = RandomNumberGenerator.Create()) g.GetBytes(b); return Convert.ToBase64String(b); }
    // PBKDF2-SHA1 của Windows: kết quả giống hệt Rfc2898DeriveBytes, nhanh hơn khoảng 6 lần (đăng nhập không phải chờ gần 1 giây)
    [DllImport("bcrypt.dll", CharSet = CharSet.Unicode)] static extern int BCryptOpenAlgorithmProvider(out IntPtr h, string alg, string impl, int flags);
    [DllImport("bcrypt.dll")] static extern int BCryptDeriveKeyPBKDF2(IntPtr h, byte[] pw, int nPw, byte[] salt, int nSalt, ulong lap, byte[] ra, int nRa, int flags);
    static readonly IntPtr hmacSha1 = MoHmac();   // mở một lần, dùng chung mọi luồng
    static IntPtr MoHmac()
    {
        IntPtr h; int rc = BCryptOpenAlgorithmProvider(out h, "SHA1", null, 8 /* HMAC */);
        if (rc != 0) throw new CryptographicException("Không mở được hàm băm của Windows (mã " + rc + ")");
        return h;
    }
    static string HashPw(string pw, string salt)
    {
        byte[] p = Encoding.UTF8.GetBytes(pw), s = Convert.FromBase64String(salt), ra = new byte[32];
        int rc = BCryptDeriveKeyPBKDF2(hmacSha1, p, p.Length, s, s.Length, 100000, ra, ra.Length, 0);
        if (rc != 0) throw new CryptographicException("Không băm được mật khẩu (mã " + rc + ")");
        return Convert.ToBase64String(ra);
    }
    static bool VerifyPw(string pw, string salt, string hash)
    {
        byte[] a = Encoding.ASCII.GetBytes(HashPw(pw, salt)), b = Encoding.ASCII.GetBytes(hash);
        if (a.Length != b.Length) return false;
        int diff = 0;
        for (int i = 0; i < a.Length; i++) diff |= a[i] ^ b[i];
        return diff == 0;
    }
    static string Sha(string s)
    {
        using (var h = SHA256.Create())
            return BitConverter.ToString(h.ComputeHash(Encoding.UTF8.GetBytes(s))).Replace("-", "");
    }

    static Dictionary<string, object> CurrentUser(Req r)
    {
        string tok = r.Cookie("vbd");
        if (string.IsNullOrEmpty(tok)) return null;
        string th = Sha(tok);
        var rows = db.Query("SELECT u.id,u.username,u.fullname,u.role,u.doiMk FROM sessions s JOIN users u ON u.id=s.userId WHERE s.tokenHash=? AND s.expires>? AND u.active=1", th, Unix());
        if (rows.Count == 0) return null;
        rows[0]["_tok"] = th;
        return rows[0];
    }

    static Dictionary<string, object> Public(Dictionary<string, object> u)
    {
        return new Dictionary<string, object> { { "id", u["id"] }, { "username", u["username"] }, { "fullname", u["fullname"] }, { "role", u["role"] },
            { "doiMk", PhaiDoiMk(u) } };
    }

    static bool PhaiDoiMk(Dictionary<string, object> u)
    {
        object v;
        return u.TryGetValue("doiMk", out v) && v != null && v != DBNull.Value && Convert.ToInt64(v) != 0;
    }

    static Resp StartSession(Dictionary<string, object> u, string ip)
    {
        var b = new byte[32];
        using (var g = RandomNumberGenerator.Create()) g.GetBytes(b);
        string tok = BitConverter.ToString(b).Replace("-", "").ToLowerInvariant();
        db.ExecPhu("DELETE FROM sessions WHERE expires<?", Unix());
        db.ExecPhu("INSERT INTO sessions(tokenHash,userId,expires) VALUES(?,?,?)", Sha(tok), u["id"], Unix() + SESSION_HOURS * 3600);
        Log(u, "Đăng nhập", null, "Từ máy " + ip);
        var res = J(new Dictionary<string, object> { { "user", Public(u) } });
        res.Headers.Add("Set-Cookie: vbd=" + tok + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + (SESSION_HOURS * 3600));
        return res;
    }

    // ---------- Định tuyến ----------
    static Resp Route(Req r)
    {
        if (!r.Path.StartsWith("/api/")) return Static(r);
        if (r.Method != "GET" && r.H("X-VBD") != "1") throw new HttpError(403, "Yêu cầu không hợp lệ");

        string[] seg = r.Path.Substring(5).Trim('/').Split('/');
        string a = seg[0], m = r.Method;
        long id = seg.Length > 1 ? ParseId(seg[1]) : 0;
        // Mọi trang hỏi định kỳ (kể cả chưa đăng nhập) để hiện / đóng hộp "đang cập nhật"; đọc thử CSDL: bản mới hỏng dữ liệu thì không được coi là chạy tốt
        if (a == "trang-thai" && m == "GET")
        {
            db.Scalar("SELECT 1 FROM users LIMIT 1");
            return J(new Dictionary<string, object> { { "dangCapNhat", dangKhoa }, { "phienBan", PhienBan } });
        }
        // Máy trạm (tệp exe, chưa đăng nhập) lấy bản mới: thông tin có chữ ký, máy trạm tự kiểm tra
        if (a == "may-tram" && seg.Length == 2 && m == "GET")
        {
            string tt = CapNhat.ThongTinChoTram();
            if (tt != null && seg[1] == "phien-ban") return new Resp { Body = Encoding.UTF8.GetBytes(tt) };
            if (tt != null && seg[1] == "exe") return new Resp { Type = "application/octet-stream", Luong = CapNhat.TepExe() };
            throw new HttpError(404, "Không tìm thấy");
        }
        if (a == "phien-ban" && m == "GET") return J(CapNhat.GanNhat());   // trang Giới thiệu: xem được khi chưa đăng nhập
        var u = CurrentUser(r);
        if (u != null) lucDung[(long)u["id"]] = DateTime.UtcNow;

        if (a == "me" && m == "GET")
        {
            if (u != null)
            {
                var me = new Dictionary<string, object> { { "user", Public(u) }, { "mayChu", Dns.GetHostName() }, { "phienBan", PhienBan } };
                if ((string)u["role"] == "admin") me["canhBao"] = CanhBaoSaoLuu();
                return J(me);
            }
            return J(new Dictionary<string, object> { { "user", null }, { "mayChu", Dns.GetHostName() }, { "phienBan", PhienBan }, { "setup", Convert.ToInt64(db.Scalar("SELECT COUNT(*) FROM users")) == 0 } });
        }
        if (a == "contact" && m == "GET") return GetContact();   // trang Liên hệ: ai cũng xem được
        if (a == "theme" && m == "GET") return GetTheme(u);      // giao diện mặc định: mọi trang (kể cả chưa đăng nhập) đều đọc; kèm giao diện cá nhân nếu đã đăng nhập
        if (a == "setup" && m == "POST") return Setup(r);
        if (a == "login" && m == "POST") return Login(r);

        if (u == null) throw new HttpError(401, "Chưa đăng nhập hoặc phiên làm việc đã hết hạn");

        if (a == "logout" && m == "POST")
        {
            db.ExecPhu("DELETE FROM sessions WHERE tokenHash=?", u["_tok"]);
            Log(u, "Đăng xuất", null, "");
            var res = Ok(); res.Headers.Add("Set-Cookie: vbd=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0");
            return res;
        }
        if (a == "password" && m == "POST") return ChangeOwnPassword(r, u);
        // Lần đăng nhập đầu (tài khoản nhập từ Excel): chỉ được xem / tự cập nhật thông tin cá nhân, đổi giao diện và đổi mật khẩu
        if (PhaiDoiMk(u) && !((a == "theme" && (m == "GET" || (seg.Length == 2 && seg[1] == "me"))) || (a == "profile" && (m == "GET" || (m == "PUT" && seg.Length == 1))))) throw new HttpError(403, "Bạn phải đổi mật khẩu mặc định trước khi dùng phần mềm (☰ Khác → Đổi mật khẩu)");
        // Thông tin cá nhân của chính mình: ai cũng xem / tự sửa được (trừ Tên đăng nhập, Vai trò, Cơ quan/đơn vị)
        if (a == "profile" && seg.Length == 1)
        {
            if (m == "GET") { var h = UserRow((long)u["id"]); h["phienBan"] = PhienBan; return J(h); }   // phienBan: tiêu đề cửa sổ
            if (m == "PUT") return db.Tran(() => SaveProfile(r.Json(), u, (long)u["id"], false));
        }
        if (a == "thong-bao" && seg.Length == 1 && m == "GET") return J(ThongBao(u));
        if (a == "thong-bao" && seg.Length == 2 && seg[1] == "da-doc" && m == "POST")
        {
            // luc: lúc lập danh sách mà người bấm đang thấy; thông báo đến sau đó vẫn là mới. Không gửi (trang bản cũ còn mở): tính tới lúc này
            string luc = S(r.Json(), "luc"), nay = Now(); DateTime t;
            if (luc.Length > 0 && !DateTime.TryParseExact(luc, "yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture, DateTimeStyles.None, out t)) throw new HttpError(400, "Mốc thời gian không hợp lệ");
            db.ExecPhu("UPDATE users SET tbDaDoc=MAX(IFNULL(tbDaDoc,''),?) WHERE id=?", luc.Length == 0 || string.CompareOrdinal(luc, nay) > 0 ? nay : luc, u["id"]);
            return Ok();
        }
        if (a == "names" && m == "GET")
            // Danh sách cán bộ đang hoạt động để chọn người xử lý (không kèm thông tin nhạy cảm)
            return J(db.Query("SELECT fullname, username, role FROM users WHERE active=1 ORDER BY CASE role WHEN 'canbo' THEN 0 WHEN 'vanthu' THEN 1 WHEN 'lanhdao' THEN 2 ELSE 3 END, fullname"));
        // Trang hỏi trước khi đính kèm tệp cho văn bản mật (tren: người hỏi đang ngồi tại máy chủ)
        if (a == "kiem-tra-internet" && seg.Length == 1 && m == "GET")
            return J(new Dictionary<string, object> { { "mayChu", MangMay.Internet() }, { "tren", IsLocalRequest(r) } });
        if (a == "ho-so")
        {
            if (seg.Length == 1 && m == "GET") return J(DsHoSo());
            Require(u, "admin", "vanthu");
            if (seg.Length == 1 && m == "POST") return db.Tran(() => LuuHoSo(r, u, 0));
            if (seg.Length == 2 && id > 0 && m == "PUT") return db.Tran(() => LuuHoSo(r, u, id));
            if (seg.Length == 2 && id > 0 && m == "DELETE") return db.Tran(() => XoaHoSo(u, id));
        }

        // Cán bộ xử lý chỉ được truy cập văn bản giao cho mình (kể cả tệp đính kèm của văn bản đó)
        if (a == "docs" && id > 0)
        {
            EnsureDocAccess(u, id);
            // Quản trị viên với văn bản trong Thùng rác: chỉ xem, khôi phục hoặc xóa vĩnh viễn
            if (DaXoa(id) && !(m == "GET" || (seg.Length == 2 && m == "DELETE") || (seg.Length == 3 && seg[2] == "khoi-phuc" && m == "POST")))
                throw new HttpError(400, "Văn bản này đang ở Thùng rác: hãy khôi phục trước khi sửa");
        }
        if (a == "files" && id > 0)
        {
            var fr = db.Query("SELECT docId FROM files WHERE id=?", id);
            if (fr.Count > 0)
            {
                EnsureDocAccess(u, (long)fr[0]["docId"]);
                if (m != "GET" && DaXoa((long)fr[0]["docId"])) throw new HttpError(400, "Văn bản này đang ở Thùng rác: hãy khôi phục trước khi sửa");
            }
        }
        // Thùng rác: danh sách văn bản đã xóa (quản trị viên)
        if (a == "thung-rac" && seg.Length == 1 && m == "GET")
        {
            Require(u, "admin");
            var ds = db.Query("SELECT d.id, d.nam, d.soDen, d.ngayDen, d.soKyHieu, d.coQuan, d.trichYeu, d.xoaLuc, d.xoaBoi, " +
                "(SELECT COUNT(*) FROM files f WHERE f.docId=d.id) AS fileCount FROM docs d WHERE d.xoaLuc IS NOT NULL ORDER BY d.xoaLuc DESC");
            foreach (var x in ds) x["xoaBoiTen"] = FullName(S(x["xoaBoi"]));
            return J(new Dictionary<string, object> { { "ngayGiu", NGAY_GIU_THUNG_RAC }, { "ds", ds } });
        }

        if (a == "docs")
        {
            if (seg.Length == 1 && m == "GET")
            {
                string khoa = KhoaSo(), etag = "\"" + khoa + "-" + u["id"] + "\"";
                if (r.H("If-None-Match") == etag)
                {
                    var nm = new Resp { Status = 304 };
                    nm.Headers.Add("ETag: " + etag); nm.Headers.Add("Cache-Control: private, no-cache");
                    return nm;
                }
                Resp ds; ILookup<long, Dictionary<string, object>> giao;
                if ((string)u["role"] == "canbo")
                    ds = J(DocSo(out giao).Where(d => IsAssigned(S(d["nguoiXL"]), (string)u["fullname"])).ToList());
                else if (!NhanGzip(r)) ds = J(DocSo(out giao));
                else
                {
                    // Cả sổ giống nhau với mọi người: chuyển JSON và nén một lần cho mỗi lần dữ liệu đổi (sổ lớn, nhiều máy cùng tải lại)
                    ds = new Resp();
                    lock (khoaNen)
                    {
                        if (khoa != nenKhoa) { nenSo = Nen(J(DocSo(out giao)).Body); nenKhoa = khoa; }
                        ds.Body = nenSo;
                    }
                    ds.Headers.Add(DA_NEN); ds.Headers.Add("Vary: Accept-Encoding");
                }
                ds.Headers.Add("ETag: " + etag); ds.Headers.Add("Cache-Control: private, no-cache");
                return ds;
            }
            // Tìm theo chữ trong tệp PDF đính kèm
            if (seg.Length == 2 && seg[1] == "tim-tep" && m == "GET") return J(TimTrongTep(u, r.Q("q")));
            if (seg.Length == 3 && seg[2] == "phoi-hop" && id > 0 && m == "POST") return db.Tran(() => BaoPhoiHop(r, u, id));
            if (seg.Length == 3 && seg[2] == "trinh" && id > 0 && m == "POST") { Require(u, "admin", "vanthu"); return db.Tran(() => TrinhLanhDao(u, id)); }
            if (seg.Length == 3 && seg[2] == "xin-gia-han" && id > 0 && m == "POST") return db.Tran(() => XinGiaHan(r, u, id));
            if (seg.Length == 3 && seg[2] == "duyet-gia-han" && id > 0 && m == "POST") { Require(u, "admin", "vanthu", "lanhdao"); return db.Tran(() => DuyetGiaHan(r, u, id)); }
            if (seg.Length == 3 && seg[2] == "bao-cao" && id > 0 && m == "POST") return db.Tran(() => BaoDaNop(r, u, id));
            if (seg.Length == 2 && seg[1] == "next" && m == "GET")
            {
                Require(u, "admin", "vanthu");
                long nam = ParseId(r.Q("nam"));
                long next = Convert.ToInt64(db.Scalar("SELECT IFNULL(MAX(soDen),0)+1 FROM docs WHERE nam=?", nam));
                return J(new Dictionary<string, object> { { "soDen", next } });
            }
            if (seg.Length == 1 && m == "POST") { Require(u, "admin", "vanthu"); return db.Tran(() => SaveDoc(r, u, 0)); }
            // Văn bản có thể trùng (cùng số ký hiệu + cơ quan ban hành, cùng ngày ban hành nếu có): hỏi lại trước khi lưu
            if (seg.Length == 2 && seg[1] == "trung" && m == "GET") { Require(u, "admin", "vanthu"); return J(TimTrung(r)); }
            // Lịch sử thay đổi của một văn bản (lấy từ nhật ký thao tác)
            if (seg.Length == 3 && seg[2] == "lich-su" && id > 0 && m == "GET")
                return J(db.Query("SELECT l.id, l.at, l.username, IFNULL(u.fullname, l.username) AS fullname, l.action, l.detail FROM log l " +
                    // tài khoản tạo sau dòng nhật ký là người khác (dùng lại tên đăng nhập của tài khoản đã xóa)
                    "LEFT JOIN users u ON u.username = l.username COLLATE NOCASE AND IFNULL(u.createdAt,'')<=l.at WHERE l.docId=? ORDER BY l.id DESC LIMIT 500", id));
            // Ý kiến trao đổi
            if (seg.Length == 3 && seg[2] == "y-kien" && id > 0)
            {
                if (db.Scalar("SELECT 1 FROM docs WHERE id=?", id) == null) throw new HttpError(404, "Không tìm thấy văn bản (có thể đã bị xóa)");
                if (m == "GET") return J(DsYKien(id));
                if (m == "POST")
                {
                    string nd = S(r.Json(), "noiDung").Trim();
                    if (nd.Length == 0) throw new HttpError(400, "Chưa nhập nội dung ý kiến");
                    if (nd.Length > 2000) throw new HttpError(400, "Ý kiến dài quá 2000 ký tự");
                    return db.Tran(() =>
                    {
                        db.Exec("INSERT INTO y_kien(id, docId, at, username, noiDung) VALUES(?,?,?,?,?)", MaMoi("y_kien"), id, Now(), u["username"], nd);
                        Log(u, "Thêm ý kiến", id, Short(nd));
                        return J(DsYKien(id));
                    });
                }
            }
            if (seg.Length == 2 && id > 0)
            {
                if (m == "GET")
                {
                    // Đã xem: ghi lần đầu tài khoản này mở văn bản (chỉ thêm, không đổi nội dung văn bản)
                    if (!DaXoa(id))
                    {
                        db.ExecPhu("INSERT OR IGNORE INTO doc_xem(docId, username, at) SELECT id, ?, ? FROM docs WHERE id=?", u["username"], Now(), id);
                        db.ExecPhu("UPDATE doc_xem SET xemCuoi=? WHERE docId=? AND username=?", Now(), id, u["username"]);
                    }
                    return GetDoc(id);
                }
                if (m == "PUT") return db.Tran(() => SaveDoc(r, u, id));
                // Xóa lần 1: chuyển vào Thùng rác; xóa văn bản đang ở Thùng rác: xóa vĩnh viễn
                if (m == "DELETE")
                {
                    Require(u, "admin");
                    if (!DaXoa(id)) return db.Tran(() => TrashDoc(u, id));
                    // Xóa vĩnh viễn chỉ khi đã chọn cách xử lý tệp (hộp xóa của Thùng rác); lệnh xóa thường trên văn bản
                    // vừa bị người khác chuyển vào Thùng rác (màn hình cũ) thì báo, không xóa hẳn.
                    string tep = r.Q("tep");
                    if (tep != "giu" && tep != "xoa") throw new HttpError(409, "Văn bản này đã ở Thùng rác. Muốn xóa vĩnh viễn: vào menu Khác > Thùng rác.");
                    return DeleteDoc(u, id, tep == "xoa");
                }
            }
            if (seg.Length == 3 && seg[2] == "khoi-phuc" && id > 0 && m == "POST") { Require(u, "admin"); return db.Tran(() => UntrashDoc(u, id)); }
            if (seg.Length == 3 && seg[2] == "files" && id > 0 && m == "POST") return Upload(r, u, id);
        }
        // Xóa ý kiến: người viết hoặc quản trị viên
        if (a == "y-kien" && id > 0 && m == "DELETE")
        {
            var yk = db.Query("SELECT docId, username, noiDung FROM y_kien WHERE id=?", id);
            if (yk.Count == 0) throw new HttpError(404, "Không tìm thấy ý kiến (có thể đã bị xóa)");
            long docId = Convert.ToInt64(yk[0]["docId"]);
            EnsureDocAccess(u, docId);
            if (DaXoa(docId)) throw new HttpError(400, "Văn bản này đang ở Thùng rác: hãy khôi phục trước khi sửa");
            if ((string)u["role"] != "admin" && !string.Equals(S(yk[0]["username"]), S(u["username"]), StringComparison.OrdinalIgnoreCase))
                throw new HttpError(403, "Chỉ người viết ý kiến hoặc quản trị viên được xóa ý kiến này");
            return db.Tran(() =>
            {
                db.Exec("DELETE FROM y_kien WHERE id=?", id);
                Log(u, "Xóa ý kiến", docId, Short(S(yk[0]["noiDung"])));
                return J(DsYKien(docId));
            });
        }
        if (a == "files" && id > 0)
        {
            if (seg.Length == 3 && seg[2] == "thu-muc" && m == "POST") return OpenFileFolder(r, id);
            if (m == "GET") return Download(id);
            if (m == "DELETE") return DeleteFile(u, id);
        }
        if (a == "users")
        {
            Require(u, "admin");
            if (seg.Length == 1 && m == "GET")
            {
                // Cơ quan/đơn vị không lưu riêng từng tài khoản mà luôn lấy từ "Tên cơ quan, đơn vị"
                // của Thông tin liên hệ -> sửa thông tin liên hệ là mọi tài khoản đổi theo.
                var list = db.Query("SELECT " + USER_COLS + " FROM users ORDER BY active DESC, username");
                string org = OrgName();
                foreach (var row in list) row["coQuan"] = org;
                return J(list);
            }
            if (seg.Length == 1 && m == "POST") { var b = r.Json(); db.Tran(() => CreateUser(b, S(b, "role"), u)); return Ok(); }
            if (seg.Length == 2 && id > 0 && m == "GET") return J(UserRow(id));
            if (seg.Length == 2 && id > 0 && m == "PUT") return db.Tran(() => SaveProfile(r.Json(), u, id, true));
            if (seg.Length == 2 && id > 0 && m == "DELETE") return db.Tran(() => DeleteUser(u, id));
        }
        if (a == "contact" && m == "PUT") { Require(u, "admin"); return SaveContact(r, u); }
        if (a == "theme" && seg.Length == 2 && seg[1] == "me" && m == "PUT") return SaveMyTheme(r, u);   // mọi tài khoản
        if (a == "theme" && seg.Length == 1 && m == "PUT") { Require(u, "admin"); return SaveTheme(r, u); }
        if (a == "cap-nhat")
        {
            Require(u, "admin");
            string viec = seg.Length == 2 ? seg[1] : seg.Length == 1 ? "" : null;
            if (viec == "" && m == "GET") return J(CapNhat.TinhTrang());
            if (viec == "" && m == "PUT")
            {
                var b = r.Json();
                foreach (var k in new[] { "tuKiem", "tuCai" })
                {
                    object v; if (!b.TryGetValue(k, out v)) continue;
                    if (!(v is bool)) throw new HttpError(400, "Lựa chọn không hợp lệ");
                    db.Exec("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", "capNhatT" + k.Substring(1), (bool)v ? "1" : "0");
                    Log(u, "Đổi cài đặt cập nhật", null, (k == "tuKiem" ? "Tự kiểm tra bản mới: " : "Tự cài ban đêm: ") + ((bool)v ? "bật" : "tắt"));
                }
                return J(CapNhat.TinhTrang());
            }
            if (viec == "kiem-tra" && m == "POST") { CapNhat.KiemTra(); return J(CapNhat.TinhTrang()); }
            if (viec == "cai" && m == "POST") { CapNhat.CaiBanMoi(u); return J(CapNhat.TinhTrang()); }
            if (viec == "tep" && m == "POST") { CapNhat.CaiTuTep(u, r.Body); return J(CapNhat.TinhTrang()); }
        }
        if (a == "log" && m == "GET")
        {
            Require(u, "admin");
            // Lọc theo khoảng ngày (tu, den dạng yyyy-mm-dd) để xem được nhật ký cũ; mỗi lần tối đa 2000 dòng mới nhất trong khoảng
            string tu = r.Q("tu"), den = r.Q("den");
            if ((tu.Length > 0 && !IsDate(tu)) || (den.Length > 0 && !IsDate(den))) throw new HttpError(400, "Ngày lọc nhật ký không hợp lệ");
            return J(db.Query("SELECT * FROM log WHERE (?='' OR at>=?) AND (?='' OR at<?) ORDER BY id DESC LIMIT 2000", tu, tu, den, den + " 24"));   // hết ngày "den"
        }
        // Sao lưu / Khôi phục: chỉ Quản trị viên, và chỉ khi thao tác trên chính máy chủ (máy trạm bị khóa)
        if (a == "backup" && seg.Length == 1 && m == "POST")
        {
            Require(u, "admin"); RequireServerMachine(r);
            string f = Backup();
            Log(u, "Sao lưu", null, f);
            return J(new Dictionary<string, object> { { "file", f }, { "dir", backupDir }, { "kiemTra", KiemTraBanMoiNhat() } });
        }
        // Danh sách bản sao lưu trong data\backup (mới nhất trước)
        if (a == "backups" && m == "GET")
        {
            Require(u, "admin");
            var list = BackupFiles().Select(f => new FileInfo(f)).OrderByDescending(f => f.LastWriteTime)
                .Select(f => (object)new Dictionary<string, object> {
                    { "name", f.Name }, { "size", f.Length }, { "time", f.LastWriteTime.ToString("dd/MM/yyyy HH:mm:ss") } }).ToList();
            return J(new Dictionary<string, object> { { "dir", backupDir }, { "local", IsLocalRequest(r) }, { "files", list },
                { "tep", TinhTrangTep() }, { "them", TinhTrangNoiThem() }, { "kiemTra", KiemTraBanMoiNhat() } });
        }
        // "Chọn file": trên chính máy chủ thì mở cửa sổ chọn tệp của Windows, trỏ sẵn vào thư mục sao lưu
        if (a == "backup" && seg.Length == 2 && seg[1] == "pick" && m == "POST")
        {
            Require(u, "admin"); RequireServerMachine(r);
            string picked = ChoChon(r, PickBackupFile);
            return J(new Dictionary<string, object> { { "local", true }, { "path", picked },
                { "name", picked == null ? null : Path.GetFileName(picked) } });
        }
        // "Mở thư mục" (Sao lưu): mở thư mục sao lưu bằng Explorer trên máy chủ
        if (a == "backup" && seg.Length == 2 && seg[1] == "thu-muc" && m == "POST")
        {
            Require(u, "admin"); RequireServerMachine(r);
            bool opened = false;
            try { Directory.CreateDirectory(backupDir); OpenExplorerOnTop(backupDir, null, true); opened = true; }
            catch (Exception e) { Console.WriteLine("[" + LogNow() + "] Không mở được thư mục sao lưu: " + e.Message); }
            return J(new Dictionary<string, object> { { "dir", backupDir }, { "opened", opened } });
        }
        if (a == "restore" && m == "POST") { Require(u, "admin"); RequireServerMachine(r); return Restore(r, u); }
        // Nơi sao lưu thêm (ổ khác / USB): {path} = đặt thẳng đường dẫn; không có path = mở cửa sổ chọn thư mục trên máy chủ
        if (a == "backup" && seg.Length == 2 && seg[1] == "noi-them" && m == "POST")
        {
            Require(u, "admin"); RequireServerMachine(r);
            string p = S(r.Json(), "path");
            if (p.Length == 0) p = ChoChon(r, PickFolder);
            if (p == null) return J(new Dictionary<string, object> { { "path", null } });   // bấm Hủy
            string dich = DatNoiThem(p);
            Log(u, "Đặt nơi sao lưu thêm", null, dich);
            var t = new Thread(() => { try { DongBoNoiThem(null); } catch (Exception e) { Log("Lỗi sao lưu thêm: " + e.Message); } });
            t.IsBackground = true; t.Start();   // lần đầu có thể chép nhiều tệp: chạy nền, bảng Sao lưu hiện "đang chép"
            return J(new Dictionary<string, object> { { "path", dich } });
        }
        if (a == "backup" && seg.Length == 2 && seg[1] == "noi-them" && m == "DELETE")
        {
            Require(u, "admin"); RequireServerMachine(r);
            string cu = NoiThem();
            try { File.Delete(NoiThemFile()); } catch (Exception e) { throw new HttpError(500, "Không bỏ được nơi sao lưu thêm: " + e.Message); }
            if (cu != null) Log(u, "Bỏ nơi sao lưu thêm", null, cu);
            return J(new Dictionary<string, object> { { "ok", true } });
        }

        throw new HttpError(404, "Không tìm thấy");
    }

    static Resp Static(Req r)
    {
        if (r.Method != "GET") throw new HttpError(404, "Không tìm thấy");
        string p = r.Path.TrimStart('/').Replace('/', '\\');
        if (p.Length == 0 || p.EndsWith("\\")) p += "index.html";   // thư mục -> index.html
        string full;
        try { full = Path.GetFullPath(Path.Combine(www, p)); } catch { return NotFoundPage(); }
        if (!full.StartsWith(www, StringComparison.OrdinalIgnoreCase)) return NotFoundPage();
        if (Directory.Exists(full) && File.Exists(Path.Combine(full, "index.html")))
        {
            // /gioi-thieu  ->  /gioi-thieu/  (để đường dẫn tương đối trong trang hoạt động đúng)
            var red = new Resp { Status = 301, Type = "text/plain; charset=utf-8" };
            red.Headers.Add("Location: /" + r.Path.Trim('/') + "/");   // "//ten" ở đầu sẽ bị trình duyệt hiểu là máy chủ khác
            return red;
        }
        if (!File.Exists(full)) return NotFoundPage();
        // Trang HTML không cho giữ lại (no-store): đăng xuất rồi bấm Lùi không hiện lại nội dung cũ
        if (Path.GetExtension(full).ToLowerInvariant() == ".html") return new Resp { Body = File.ReadAllBytes(full), Type = Mime(full) };
        // no-cache = trình duyệt giữ bản đã tải nhưng luôn hỏi lại: tệp không đổi thì trả 304, sửa tệp trong www\ vẫn thấy ngay khi F5
        var fi = new FileInfo(full);
        string etag = "\"" + fi.LastWriteTimeUtc.Ticks.ToString("x") + "-" + fi.Length.ToString("x") + "\"";
        var res = r.H("If-None-Match") == etag ? new Resp { Status = 304 } : new Resp { Body = File.ReadAllBytes(full), Type = Mime(full) };
        res.Headers.Add("ETag: " + etag); res.Headers.Add("Cache-Control: no-cache");
        return res;
    }

    static Resp NotFoundPage()
    {
        string f = Path.Combine(www, "404.html");
        var res = new Resp { Status = 404, Type = "text/html; charset=utf-8" };
        res.Body = File.Exists(f) ? File.ReadAllBytes(f)
            : Encoding.UTF8.GetBytes("<!DOCTYPE html><meta charset=utf-8><p>Không tìm thấy trang. <a href=\"/\">Về Trang chính</a></p>");
        return res;
    }

    static string Mime(string name)
    {
        switch (Path.GetExtension(name).ToLowerInvariant())
        {
            case ".html": return "text/html; charset=utf-8";
            case ".js": return "text/javascript; charset=utf-8";
            case ".css": return "text/css; charset=utf-8";
            case ".pdf": return "application/pdf";
            case ".png": return "image/png";
            case ".jpg": case ".jpeg": return "image/jpeg";
            case ".gif": return "image/gif";
            case ".bmp": return "image/bmp";
            case ".webp": return "image/webp";
            case ".svg": return "image/svg+xml";
            case ".ico": return "image/x-icon";
            case ".txt": return "text/plain; charset=utf-8";
            case ".ttf": return "font/ttf";
            case ".woff": return "font/woff";
            case ".woff2": return "font/woff2";
            default: return "application/octet-stream";
        }
    }

    // ---------- Tài khoản ----------
    static Resp Setup(Req r)
    {
        // Máy chủ chưa có tài khoản nào (mới cài, chép thiếu data): máy khác trong mạng không được tự nhận quyền quản trị
        if (!IsLocalRequest(r)) throw new HttpError(403, "Chỉ tạo được tài khoản quản trị đầu tiên trên chính máy chủ. Hãy mở phần mềm trên máy chủ rồi tạo.");
        var b = r.Json();
        var u = db.Tran(() =>
        {
            if (Convert.ToInt64(db.Scalar("SELECT COUNT(*) FROM users")) > 0) throw new HttpError(403, "Hệ thống đã có tài khoản quản trị");
            return db.Query("SELECT * FROM users WHERE id=?", CreateUser(b, "admin", null))[0];
        });
        return StartSession(u, r.Ip);
    }

    static bool DangKhoaDn(string khoa, out Fail f) { return fails.TryGetValue(khoa, out f) && f.Until > DateTime.Now; }
    // Thêm một lần thử; hết hạn khóa hoặc 15 phút không sai thì đếm lại từ đầu
    static int DemSai(string khoa, int max)
    {
        Fail f;
        if (!fails.TryGetValue(khoa, out f) || f.Until != DateTime.MinValue || f.Last < DateTime.Now.AddMinutes(-15)) fails[khoa] = f = new Fail();
        f.Last = DateTime.Now;
        if (++f.Count >= max) f.Until = DateTime.Now.AddMinutes(5);
        return f.Count;
    }
    static readonly string muoiGia = NewSalt();

    static Resp Login(Req r)
    {
        var b = r.Json();
        // Khóa theo cặp (tài khoản, máy gửi): máy khác cố ý nhập sai không khóa được người dùng thật ở máy của họ
        string un = Regex.Replace(S(b, "username"), @"[\x00-\x1F]", " ").Trim();   // ghi vào nhật ký: không cho xuống dòng giả dòng nhật ký
        if (un.Length > 100) un = un.Substring(0, 100);
        string pw = S(b, "password"), key = un.ToLowerInvariant() + "|" + r.Ip, may = r.Ip;
        int lan, lanMay;
        // Đếm (và khóa) TRƯỚC khi thử mật khẩu, nhập đúng thì xóa bộ đếm: gửi nhiều mật khẩu cùng lúc cũng chỉ được thử MAX_LOGIN_FAIL lần
        lock (fails)
        {
            Fail f;
            if (DangKhoaDn(key, out f) || DangKhoaDn(may, out f))
                throw new HttpError(429, "Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau " + Math.Ceiling((f.Until - DateTime.Now).TotalMinutes) + " phút.");
            // Dọn các mục cũ (sai lần cuối quá 15 phút, không còn bị khóa) để bộ đếm không phình mãi khi bị dò nhiều tên
            if (fails.Count > 200)
                foreach (var k in fails.Where(x => x.Value.Until <= DateTime.Now && x.Value.Last < DateTime.Now.AddMinutes(-15)).Select(x => x.Key).ToList())
                    fails.Remove(k);
            lan = DemSai(key, MAX_LOGIN_FAIL); lanMay = DemSai(may, MAX_LOGIN_FAIL_MAY);
        }
        var rows = db.Query("SELECT * FROM users WHERE username=? AND active=1", un);
        // Tên không có vẫn băm mật khẩu: thời gian trả lời như nhau, không dò được tên nào có thật
        if (!VerifyPw(pw, rows.Count > 0 ? (string)rows[0]["salt"] : muoiGia, rows.Count > 0 ? (string)rows[0]["pwhash"] : ""))
        {
            Console.WriteLine("[" + LogNow() + "] Đăng nhập sai: " + un + " từ " + r.Ip + " (lần " + lan + ")");
            Log(new Dictionary<string, object> { { "username", Short(un) } }, "Đăng nhập sai", null,
                "Từ máy " + r.Ip + " (lần " + lan + "/" + MAX_LOGIN_FAIL + (lan >= MAX_LOGIN_FAIL ? ", tạm khóa 5 phút" : "") + ")" + (lanMay >= MAX_LOGIN_FAIL_MAY ? "; máy này đã sai " + lanMay + " lần: tạm khóa đăng nhập từ máy này 5 phút" : ""));
            throw new HttpError(401, "Sai tên đăng nhập hoặc mật khẩu (sai lần " + lan + "/" + MAX_LOGIN_FAIL + "). " +
                (lan >= MAX_LOGIN_FAIL ? "Đăng nhập tạm khóa 5 phút."
                    : "Còn " + (MAX_LOGIN_FAIL - lan) + " lần thử, sai " + MAX_LOGIN_FAIL + " lần sẽ tạm khóa đăng nhập 5 phút."));
        }
        lock (fails)
        {
            fails.Remove(key);
            Fail f;   // bộ đếm của máy chỉ bỏ lần này: đăng nhập đúng xen giữa không xóa được các lần dò sai
            if (fails.TryGetValue(may, out f) && --f.Count < MAX_LOGIN_FAIL_MAY) f.Until = DateTime.MinValue;
        }
        return StartSession(rows[0], r.Ip);
    }

    static void CheckPassword(string pw)
    {
        if (pw.Length < 6) throw new HttpError(400, "Mật khẩu phải có ít nhất 6 ký tự");
    }

    // Ô "Đơn vị/người xử lý" ngăn cách các tên bằng dấu phẩy: họ tên có dấu phẩy sẽ bị hiểu là nhiều người (người khác xem được văn bản)
    static void CheckDauPhay(string fn)
    {
        if (fn.Contains(",")) throw new HttpError(400, "Họ tên không được có dấu phẩy");
    }

    static long CreateUser(Dictionary<string, object> b, string role, Dictionary<string, object> by)
    {
        string un = S(b, "username").Trim(), fn = S(b, "fullname").Trim(), pw = S(b, "password"), to = CleanTo(S(b, "toCongTac"));
        if (by == null)   // tài khoản quản trị đầu tiên (màn hình khởi tạo): giữ quy tắc cũ
        {
            if (!Regex.IsMatch(un, "^[A-Za-z0-9._-]{3,32}$")) throw new HttpError(400, "Tên đăng nhập 3–32 ký tự, chỉ gồm chữ không dấu, số, dấu chấm, gạch dưới, gạch ngang");
        }
        else
        {
            // Quản trị viên tạo tài khoản: bắt buộc theo cấu trúc  đơnvị_tênviếttắt_sốhiệu  (Ví dụ: abc_phanmemqlvb_123)
            un = un.ToLowerInvariant();
            if (!Regex.IsMatch(un, USERNAME_RULE)) throw new HttpError(400, USERNAME_RULE_MSG);
        }
        if (fn.Length == 0) throw new HttpError(400, "Chưa nhập họ tên");
        if (fn.Length > 100) throw new HttpError(400, "Họ tên quá dài (tối đa 100 ký tự)");
        fn = Regex.Replace(fn, @"\s+", " ");
        CheckDauPhay(fn);
        if (!ROLES.Contains(role)) throw new HttpError(400, "Vai trò không hợp lệ");
        CheckPassword(pw);
        lock (db.Lock)
        {
            // Chỉ chặn khi trùng cả tên đơn vị viết tắt, tên người dùng viết tắt và số hiệu (tức trùng hẳn tên đăng nhập);
            // trùng một hoặc hai phần vẫn được tạo.
            if (db.Query("SELECT id FROM users WHERE username=?", un).Count > 0)
                throw new HttpError(409, "Tên đăng nhập \"" + un + "\" đã có tài khoản sử dụng (trùng cả tên đơn vị viết tắt, tên người dùng viết tắt và số hiệu). Vui lòng chọn tên khác.");
            CheckDuplicateName(fn, 0);
            string salt = NewSalt();
            // Nhập danh sách từ Excel (mật khẩu mặc định): người dùng phải đổi mật khẩu ở lần đăng nhập đầu
            bool doiMk = by != null && b.ContainsKey("phaiDoiMatKhau") && b["phaiDoiMatKhau"] is bool && (bool)b["phaiDoiMatKhau"];
            if (doiMk && role == "admin") throw new HttpError(400, "Không tạo tài khoản Quản trị viên bằng mật khẩu mặc định: hãy tạo từng tài khoản với mật khẩu riêng");
            db.Exec("INSERT INTO users(username,fullname,toCongTac,role,pwhash,salt,active,createdAt,doiMk) VALUES(?,?,?,?,?,?,1,?,?)", un, fn, to, role, HashPw(pw, salt), salt, Now(), doiMk ? 1 : 0);
            long id = db.LastId();
            Log(by ?? new Dictionary<string, object> { { "username", un } }, "Tạo tài khoản", null, un + " (" + fn + ", " + role + ")" + (doiMk ? "; phải đổi mật khẩu khi đăng nhập lần đầu" : ""));
            return id;
        }
    }

    // Chuẩn hóa cách ghép dấu tiếng Việt. Normalize() báo lỗi khi chuỗi có ký tự hỏng (nửa cặp surrogate, U+FFFE/FFFF – hay gặp
    // khi dán từ PDF): bỏ các ký tự đó
    internal static string Nfc(string s)
    {
        try { return s.Normalize(); }
        catch (ArgumentException)
        {
            s = Regex.Replace(s, @"[\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]", "");
            try { return s.Normalize(); } catch (ArgumentException) { return s; }
        }
    }

    // So khớp họ tên: bỏ khoảng trắng thừa, không phân biệt hoa/thường
    static string NameKey(string s)
    {
        return Nfc(Regex.Replace((s ?? "").Trim(), @"\s+", " ")).ToLowerInvariant();
    }

    // Không cho hai tài khoản trùng họ tên (văn bản được giao theo họ tên). Nếu trùng, yêu cầu thêm ký hiệu
    // phân biệt (A), (B), (C)… và gợi ý ký hiệu còn trống. exceptId: tài khoản đang sửa (0 khi tạo mới).
    static void CheckDuplicateName(string fn, long exceptId)
    {
        var others = db.Query("SELECT username, fullname FROM users WHERE id<>?", exceptId);
        var taken = new HashSet<string>(others.Select(x => NameKey(S(x["fullname"]))));
        if (!taken.Contains(NameKey(fn))) return;
        string dup = others.First(x => NameKey(S(x["fullname"])) == NameKey(fn))["username"] as string;
        string ten = Regex.Replace(fn.Trim(), @"\s+", " ");
        string goc = Regex.Replace(ten, @"\s*\([A-Za-z]\)$", "");     // bỏ ký hiệu (X) cũ nếu có
        string goiY = null;
        for (char c = 'A'; c <= 'Z' && goiY == null; c++)
            if (!taken.Contains(NameKey(goc + " (" + c + ")"))) goiY = goc + " (" + c + ")";
        throw new HttpError(409, "Họ tên \"" + ten + "\" trùng với tài khoản \"" + dup + "\". " +
            "Vui lòng thêm ký hiệu phân biệt (A), (B), (C)… sau họ tên" + (goiY != null ? ", ví dụ: " + goiY : "") + ".");
    }

    static string CleanTo(string s)
    {
        s = (s ?? "").Trim();
        return s.Length > 200 ? s.Substring(0, 200) : s;
    }

    // "Tên cơ quan, đơn vị" trong Thông tin liên hệ (chuỗi rỗng nếu chưa nhập)
    static string OrgName()
    {
        object v = db.Scalar("SELECT value FROM settings WHERE key='contact'");
        if (v == null || v == DBNull.Value) return "";
        try
        {
            var d = Json.DeserializeObject((string)v) as Dictionary<string, object>;
            object cq;
            if (d != null && d.TryGetValue("coQuan", out cq))
            {
                var c = cq as Dictionary<string, object>;
                if (c != null) return S(c, "ten").Trim();
            }
        }
        catch { }
        return "";
    }

    // Các cột trả về cho bảng "Thông tin cá nhân" (không bao giờ kèm mật khẩu)
    static readonly string USER_COLS = "id,username,fullname,role,active,createdAt," + string.Join(",", PROFILE.Keys.ToArray());

    static Dictionary<string, object> UserRow(long id)
    {
        var rows = db.Query("SELECT " + USER_COLS + " FROM users WHERE id=?", id);
        if (rows.Count == 0) throw new HttpError(404, "Không tìm thấy tài khoản");
        rows[0]["coQuan"] = OrgName();   // luôn lấy từ Thông tin liên hệ
        return rows[0];
    }

    // Kiểm tra và chuẩn hóa một trường Thông tin cá nhân
    static string CleanProfile(string k, string v)
    {
        v = CleanTo(v);
        if (v.Length == 0) return v;
        if (k == "ngaySinh" && (!IsDate(v) || string.CompareOrdinal(v, Today()) > 0 || string.CompareOrdinal(v, "1900-01-01") < 0))
            throw new HttpError(400, "Ngày tháng năm sinh không hợp lệ");
        if (k == "email" && !Regex.IsMatch(v, @"^[^@\s]+@[^@\s]+\.[^@\s]+$"))
            throw new HttpError(400, "Thư điện tử không hợp lệ (Ví dụ: tencanhan@donvi.gov.vn)");
        if (k == "soDienThoai" && !Regex.IsMatch(v, @"^[0-9 +().\-]{6,20}$"))
            throw new HttpError(400, "Số điện thoại chỉ gồm chữ số (6–20 ký tự), có thể có dấu cách, +, -, ., ( )");
        return v;
    }

    // Lưu Thông tin cá nhân. asAdmin = quản trị viên sửa trong Quản lý tài khoản (được đổi cả vai trò, khóa/mở, đặt lại mật khẩu);
    // ngược lại là người dùng tự sửa thông tin của mình.
    static Resp SaveProfile(Dictionary<string, object> b, Dictionary<string, object> me, long id, bool asAdmin)
    {
        lock (db.Lock)
        {
            var rows = db.Query("SELECT * FROM users WHERE id=?", id);
            if (rows.Count == 0) throw new HttpError(404, "Không tìm thấy tài khoản");
            var old = rows[0];
            string fn = b.ContainsKey("fullname") ? S(b, "fullname").Trim() : (string)old["fullname"];
            string role = asAdmin && b.ContainsKey("role") ? S(b, "role") : (string)old["role"];
            long active = (long)old["active"];
            if (asAdmin && b.ContainsKey("active"))
            {
                object av = b["active"];
                if (av is bool) active = (bool)av ? 1 : 0;
                else if (av is int || av is long) active = Convert.ToInt64(av) != 0 ? 1 : 0;
                else throw new HttpError(400, "Trạng thái hoạt động của tài khoản không hợp lệ");
            }
            if (fn.Length == 0) throw new HttpError(400, "Chưa nhập họ tên");
            if (fn.Length > 100) throw new HttpError(400, "Họ tên quá dài (tối đa 100 ký tự)");
            if (!ROLES.Contains(role)) throw new HttpError(400, "Vai trò không hợp lệ");
            fn = Regex.Replace(fn, @"\s+", " ");
            if (fn != (string)old["fullname"]) CheckDauPhay(fn);   // tài khoản cũ lỡ có dấu phẩy vẫn sửa được các mục khác
            if (NameKey(fn) != NameKey((string)old["fullname"])) CheckDuplicateName(fn, id);   // chỉ kiểm tra khi đổi họ tên
            // Tự đổi họ tên sang một tên đang ghi ở "Đơn vị/người xử lý" (VD "Phòng Tổng hợp") sẽ xem được văn bản giao cho tên đó -> chặn
            if (!asAdmin && NameKey(fn) != NameKey((string)old["fullname"])
                && db.Query("SELECT nguoiXL FROM docs WHERE nguoiXL IS NOT NULL AND nguoiXL<>''").Any(d => IsAssigned(S(d["nguoiXL"]), fn)))
                throw new HttpError(403, "Họ tên \"" + fn + "\" đang được ghi ở mục Đơn vị/người xử lý của văn bản. Đổi sang họ tên này phải do Quản trị viên thực hiện.");

            // Quản trị viên đổi tên đăng nhập: theo đúng cấu trúc quy định và không trùng tài khoản khác
            string oldUn = (string)old["username"], un = oldUn;
            if (asAdmin && b.ContainsKey("username"))
            {
                un = S(b, "username").Trim().ToLowerInvariant();
                if (un == oldUn.ToLowerInvariant()) un = oldUn;   // không đổi (tên cũ kiểu "quantri" vẫn giữ được)
                else
                {
                    if (!Regex.IsMatch(un, USERNAME_RULE)) throw new HttpError(400, USERNAME_RULE_MSG);
                    if (db.Query("SELECT id FROM users WHERE username=? AND id<>?", un, id).Count > 0)
                        throw new HttpError(409, "Tên đăng nhập \"" + un + "\" đã có tài khoản sử dụng (trùng cả tên đơn vị viết tắt, tên người dùng viết tắt và số hiệu). Vui lòng chọn tên khác.");
                }
            }

            bool wasAdmin = (string)old["role"] == "admin" && (long)old["active"] == 1;
            bool isAdmin = role == "admin" && active == 1;
            if (wasAdmin && !isAdmin && Convert.ToInt64(db.Scalar("SELECT COUNT(*) FROM users WHERE role='admin' AND active=1 AND id<>?", id)) == 0)
                throw new HttpError(400, "Phải còn ít nhất một tài khoản quản trị đang hoạt động");

            var changes = new List<string>();
            var sets = new List<string> { "username=?", "fullname=?", "role=?", "active=?" };
            var args = new List<object> { un, fn, role, active };
            foreach (var p in PROFILE)
            {
                string ov = S(old[p.Key]);
                string nv = b.ContainsKey(p.Key) ? CleanProfile(p.Key, S(b, p.Key)) : ov;
                sets.Add(p.Key + "=?"); args.Add(nv);
                if (nv != ov) changes.Add(p.Value.ToLowerInvariant() + " → " + (nv.Length > 0 ? nv : "(trống)"));
            }
            args.Add(id);
            string pw = asAdmin ? S(b, "password") : "";
            if (pw.Length > 0) CheckPassword(pw);

            // Từ đây chỉ ghi, không kiểm tra nữa: báo lỗi giữa chừng sẽ để lại dữ liệu sửa dở
            if (un != oldUn)
            {
                // văn bản và tệp đính kèm ghi người tạo/sửa theo tên đăng nhập -> chuyển sang tên mới
                db.Exec("UPDATE docs SET taoBoi=? WHERE taoBoi=?", un, oldUn);
                db.Exec("UPDATE docs SET capNhatBoi=? WHERE capNhatBoi=?", un, oldUn);
                db.Exec("UPDATE files SET uploadedBy=? WHERE uploadedBy=?", un, oldUn);
                db.Exec("UPDATE docs SET xoaBoi=? WHERE xoaBoi=?", un, oldUn);
                db.Exec("UPDATE y_kien SET username=? WHERE username=?", un, oldUn);   // vẫn tự xóa được ý kiến của mình
                db.Exec("UPDATE OR IGNORE doc_xem SET username=? WHERE username=?", un, oldUn);   // vẫn tính "Đã xem"
                db.Exec("UPDATE gia_han SET username=? WHERE username=? COLLATE NOCASE", un, oldUn);   // lịch sử gia hạn vẫn hiện họ tên
                foreach (var c in COT_TAI_KHOAN) db.Exec("UPDATE " + c[0] + " SET " + c[1] + "=? WHERE " + c[1] + "=? COLLATE NOCASE", un, oldUn);
                changes.Insert(0, "tên đăng nhập → " + un);
            }
            db.Exec("UPDATE users SET " + string.Join(", ", sets) + " WHERE id=?", args.ToArray());
            if (fn != (string)old["fullname"])
            {
                changes.Insert(0, "họ tên → " + fn);
                int n = RenameAssignee((string)old["fullname"], fn, id, id == (long)me["id"] ? un : S(me["username"]));
                if (n > 0) changes.Insert(1, "đồng bộ tên mới vào " + n + " văn bản đã giao");
            }
            if (role != (string)old["role"]) changes.Add("vai trò → " + role);
            if (active != (long)old["active"]) changes.Add(active == 1 ? "mở khóa" : "khóa");

            if (pw.Length > 0)
            {
                string salt = NewSalt();
                db.Exec("UPDATE users SET pwhash=?, salt=? WHERE id=?", HashPw(pw, salt), salt, id);
                changes.Add("đặt lại mật khẩu");
            }
            if (active == 0 || pw.Length > 0) db.Exec("DELETE FROM sessions WHERE userId=?", id);
            if (changes.Count > 0)
                Log(me, asAdmin ? "Sửa tài khoản" : "Sửa thông tin cá nhân", null, old["username"] + ": " + string.Join(", ", changes));
        }
        return Ok();
    }

    // Các cột khác ghi tên đăng nhập: đổi theo khi đổi tên đăng nhập, xóa tài khoản
    static readonly string[][] COT_TAI_KHOAN = { new[] { "docs", "ykBoi" }, new[] { "xin_gia_han", "username" }, new[] { "xin_gia_han", "duyetBoi" }, new[] { "bc_xong", "username" } };

    // Xóa hẳn tài khoản. Văn bản, tệp, ý kiến ghi "<họ tên> (đã xóa tài khoản)"; nhật ký giữ tên đăng nhập.
    static Resp DeleteUser(Dictionary<string, object> me, long id)
    {
        lock (db.Lock)
        {
            if (id == (long)me["id"]) throw new HttpError(400, "Không thể tự xóa tài khoản đang đăng nhập");
            var rows = db.Query("SELECT * FROM users WHERE id=?", id);
            if (rows.Count == 0) throw new HttpError(404, "Không tìm thấy tài khoản");
            var u = rows[0];
            if ((string)u["role"] == "admin" && (long)u["active"] == 1 &&
                Convert.ToInt64(db.Scalar("SELECT COUNT(*) FROM users WHERE role='admin' AND active=1 AND id<>?", id)) == 0)
                throw new HttpError(400, "Phải còn ít nhất một tài khoản quản trị đang hoạt động");
            db.Exec("DELETE FROM sessions WHERE userId=?", id);
            db.Exec("DELETE FROM users WHERE id=?", id);
            // "Đã xem" gắn theo tên đăng nhập: xóa đi để tài khoản tạo sau trùng tên đăng nhập không được tính là đã xem
            db.Exec("DELETE FROM doc_xem WHERE username=?", u["username"]);
            // Ý kiến của người bị xóa: ghi họ tên kèm "(đã xóa tài khoản)" thay cho tên đăng nhập -> tài khoản tạo sau trùng
            // tên đăng nhập không hiện là người viết và không xóa được (quản trị viên vẫn xóa được)
            db.Exec("UPDATE y_kien SET username=? WHERE username=?", u["fullname"] + " (đã xóa tài khoản)", u["username"]);
            db.Exec("UPDATE gia_han SET username=? WHERE username=? COLLATE NOCASE", u["fullname"] + " (đã xóa tài khoản)", u["username"]);
            db.Exec("UPDATE files SET uploadedBy=? WHERE uploadedBy=?", u["fullname"] + " (đã xóa tài khoản)", u["username"]);
            db.Exec("DELETE FROM xin_gia_han WHERE duyetLuc IS NULL AND username=? COLLATE NOCASE", u["username"]);   // không còn ai chờ trả lời
            foreach (var c in COT_TAI_KHOAN)
                db.Exec("UPDATE " + c[0] + " SET " + c[1] + "=? WHERE " + c[1] + "=? COLLATE NOCASE", u["fullname"] + " (đã xóa tài khoản)", u["username"]);
            foreach (var c in new[] { "taoBoi", "capNhatBoi", "xoaBoi" })
                db.Exec("UPDATE docs SET " + c + "=? WHERE " + c + "=?", u["fullname"] + " (đã xóa tài khoản)", u["username"]);
            // Quyền xem văn bản tính theo họ tên trong "Đơn vị/người xử lý": đổi họ tên của người bị xóa thành
            // "<họ tên> (đã xóa tài khoản)" -> tài khoản tạo sau trùng họ tên không tự thấy văn bản đã giao cho người cũ
            int n = RenameAssignee(S(u["fullname"]), S(u["fullname"]).Trim() + " (đã xóa tài khoản)", id, S(me["username"]));
            Log(me, "Xóa tài khoản", null, u["username"] + " (" + u["fullname"] + ", " + u["role"] + ")" +
                (n > 0 ? "; ghi \"(đã xóa tài khoản)\" vào " + n + " văn bản đã giao" : ""));
        }
        return Ok();
    }

    static Resp ChangeOwnPassword(Req r, Dictionary<string, object> u)
    {
        var b = r.Json();
        var row = db.Query("SELECT * FROM users WHERE id=?", u["id"])[0];
        // Như đăng nhập: máy quên đăng xuất cũng không dò được mật khẩu. Đếm trước khi thử, đúng thì xóa bộ đếm
        string khoa = "mk|" + u["id"];
        lock (fails)
        {
            Fail f;
            if (DangKhoaDn(khoa, out f)) throw new HttpError(429, "Nhập sai mật khẩu hiện tại quá nhiều lần. Vui lòng thử lại sau " + Math.Ceiling((f.Until - DateTime.Now).TotalMinutes) + " phút.");
            DemSai(khoa, MAX_LOGIN_FAIL);
        }
        if (!VerifyPw(S(b, "old"), (string)row["salt"], (string)row["pwhash"])) throw new HttpError(400, "Mật khẩu hiện tại không đúng (sai " + MAX_LOGIN_FAIL + " lần liên tiếp sẽ tạm khóa đổi mật khẩu 5 phút)");
        lock (fails) fails.Remove(khoa);
        string pw = S(b, "new");
        CheckPassword(pw);
        if (PhaiDoiMk(u) && VerifyPw(pw, (string)row["salt"], (string)row["pwhash"]))
            throw new HttpError(400, "Mật khẩu mới phải khác mật khẩu mặc định");
        string salt = NewSalt(), hash = HashPw(pw, salt);
        return db.Tran(() =>
        {
            db.Exec("UPDATE users SET pwhash=?, salt=?, doiMk=0 WHERE id=?", hash, salt, u["id"]);
            db.Exec("DELETE FROM sessions WHERE userId=? AND tokenHash<>?", u["id"], u["_tok"]);
            Log(u, "Đổi mật khẩu", null, "");
            return Ok();
        });
    }

    // ---------- Văn bản ----------
    // Đổi họ tên tài khoản -> thay tên cũ bằng tên mới trong "Đơn vị/người xử lý" của các văn bản đã giao,
    // để văn bản vẫn hiện trong "Việc của tôi". Bỏ qua nếu còn tài khoản khác trùng họ tên cũ
    // (không biết văn bản giao cho người nào). Trả về số văn bản đã cập nhật. Gọi trong lock (db.Lock).
    static int RenameAssignee(string oldName, string newName, long userId, string boi)
    {
        string o = Nfc((oldName ?? "").Trim()), nw = (newName ?? "").Trim();
        if (o.Length == 0 || nw.Length == 0) return 0;
        bool shared = db.Query("SELECT fullname FROM users WHERE id<>?", userId)
            .Any(x => CungTen(S(x["fullname"]), o));
        if (shared) return 0;
        int n = 0;
        foreach (var d in db.Query("SELECT id, nguoiXL FROM docs WHERE nguoiXL IS NOT NULL AND nguoiXL<>''"))
        {
            string cur = S(d["nguoiXL"]);
            if (!IsAssigned(cur, o)) continue;
            var parts = cur.Split(',').Select(x => x.Trim()).Where(x => x.Length > 0)
                .Select(x => CungTen(x, o) ? nw : x)
                .Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
            // đổi cả capNhat: ai đang mở biểu mẫu sửa văn bản này mà bấm Lưu sẽ được báo (409), không ghi tên cũ đè lên
            db.Exec("UPDATE docs SET nguoiXL=?, capNhat=?, capNhatBoi=? WHERE id=?", string.Join(", ", parts), LucSua(), boi, d["id"]);
            foreach (var bang in new[] { "phoi_hop", "giao_viec" })   // so tên ở đây: SQLite không so được hoa/thường của chữ có dấu
                foreach (var g in db.Query("SELECT fullname FROM " + bang + " WHERE docId=?", d["id"]))
                    if (CungTen(S(g["fullname"]), o)) db.Exec("UPDATE OR IGNORE " + bang + " SET fullname=? WHERE docId=? AND fullname=?", nw, d["id"], g["fullname"]);
            n++;
        }
        return n;
    }

    // Ô "Đơn vị/người xử lý" lưu dạng "Phòng A, Nguyễn Văn An, ...": so khớp nguyên tên (không phân biệt hoa thường)
    static bool IsAssigned(string nguoiXL, string fullname)
    {
        string me = Nfc((fullname ?? "").Trim());
        if (me.Length == 0) return false;
        return (nguoiXL ?? "").Split(',').Any(x => string.Equals(Nfc(x.Trim()), me, StringComparison.OrdinalIgnoreCase));
    }

    // Danh sách tên trong ô Đơn vị/người xử lý (người đầu tiên là chủ trì)
    static List<string> DsXuLy(string nguoiXL)
    {
        return (nguoiXL ?? "").Split(',').Select(x => x.Trim()).Where(x => x.Length > 0).ToList();
    }
    static bool CungTen(string a, string b)
    {
        return string.Equals(Nfc((a ?? "").Trim()), Nfc((b ?? "").Trim()), StringComparison.OrdinalIgnoreCase);
    }
    static readonly string[] DA_XONG = { "Đã xử lý", "Lưu hồ sơ" };

    // Người phối hợp báo xong / bỏ báo xong phần việc của mình
    static Resp BaoPhoiHop(Req r, Dictionary<string, object> u, long id)
    {
        lock (db.Lock)
        {
            var d = LayVB(id);
            var ds = DsXuLy(S(d["nguoiXL"]));
            int vt = ds.FindIndex(n => CungTen(n, (string)u["fullname"]));
            if (vt < 1) throw new HttpError(403, "Chỉ người phối hợp xử lý văn bản này mới báo xong phần phối hợp được");
            object xongO; var b = r.Json();
            bool xong = !b.TryGetValue("xong", out xongO) || !(xongO is bool) || (bool)xongO;
            if (xong) db.Exec("INSERT OR REPLACE INTO phoi_hop(docId, fullname, xongLuc) VALUES(?,?,?)", id, ds[vt], Now());
            else db.Exec("DELETE FROM phoi_hop WHERE docId=? AND fullname=?", id, ds[vt]);
            Log(u, xong ? "Báo xong phần phối hợp" : "Bỏ báo xong phần phối hợp", id, MoTaVB(d));
        }
        return GetDoc(id);
    }

    static string KhoaSo() { return db.DoiSo() + "-" + phienKhoiPhuc + "-" + Today(); }   // có ngày: danh sách nhắc báo cáo đổi theo ngày
    static readonly object khoaNen = new object(); static string nenKhoa; static byte[] nenSo;   // GET /api/docs đã nén
    static string soKhoa; static List<Dictionary<string, object>> soDs; static ILookup<long, Dictionary<string, object>> soGiao;
    // Cả sổ (trừ Thùng rác) và các lần giao việc theo văn bản. Đọc một lần cho mỗi lần dữ liệu đổi rồi mọi người dùng chung: KHÔNG được sửa các dòng trả về
    static List<Dictionary<string, object>> DocSo(out ILookup<long, Dictionary<string, object>> giao)
    {
        lock (db.Lock)
        {
            string khoa = KhoaSo();
            if (khoa != soKhoa)
            {
                var rows = db.Query("SELECT d.*, (SELECT COUNT(*) FROM files f WHERE f.docId=d.id) AS fileCount FROM docs d WHERE d.xoaLuc IS NULL ORDER BY d.nam DESC, d.soDen DESC");
                soGiao = ThemNgayChuyen(rows); ThemBaoCao(rows);
                soDs = rows; soKhoa = khoa;
            }
            giao = soGiao; return soDs;
        }
    }

    // Chuông thông báo (30 ngày gần nhất): văn bản mới giao chưa mở; ý kiến, gia hạn, báo xong phối hợp mới của người khác
    // trên văn bản mình được giao hoặc mình vào sổ (cán bộ xử lý: chỉ văn bản được giao, như quyền xem), sau lần mình mở văn bản đó gần nhất / lần bấm "Đánh dấu đã đọc".
    // "cu": các thông báo đã đọc / đã xem trong cùng 30 ngày đó, để xem lại.
    static Dictionary<string, object> ThongBao(Dictionary<string, object> u)
    {
        string ten = (string)u["fullname"], tk = (string)u["username"];
        string lucDs = DateTime.Now.AddSeconds(-1).ToString("yyyy-MM-dd HH:mm:ss"), daDoc = S(db.Scalar("SELECT tbDaDoc FROM users WHERE id=?", u["id"])), tu = DateTime.Now.AddDays(-30).ToString("yyyy-MM-dd HH:mm:ss");
        Func<string, string> moiHon = x => string.CompareOrdinal(x, daDoc) > 0 ? x : daDoc;
        var docs = new Dictionary<long, Dictionary<string, object>>();
        var moc = new Dictionary<long, string>();   // mốc đã biết của từng văn bản
        var ds = new List<Dictionary<string, object>>();
        var cu = new List<Dictionary<string, object>>();
        var giaoIds = new HashSet<long>();   // đã báo "văn bản mới giao" thì không báo thêm ý kiến / gia hạn của văn bản đó
        string vai = (string)u["role"]; bool coLD = CoLanhDao();
        var chuTri = new HashSet<long>();
        var daXem = db.Query("SELECT docId, at, xemCuoi FROM doc_xem WHERE username=?", tk).ToDictionary(x => (long)x["docId"]);
        ILookup<long, Dictionary<string, object>> giaoViec;
        foreach (var d in DocSo(out giaoViec))
        {
            var xl = DsXuLy(S(d["nguoiXL"]));
            bool giao = xl.Any(n => CungTen(n, ten)), cuaToi = vai != "canbo" && string.Equals(S(d[vai == "lanhdao" ? "ykBoi" : "taoBoi"]), tk, StringComparison.OrdinalIgnoreCase);
            bool choToi = vai == "lanhdao" && coLD && ChoYKien(d);
            if (!giao && !cuaToi && !choToi) continue;
            long id = (long)d["id"];
            if (xl.Count > 0 && CungTen(xl[0], ten)) chuTri.Add(id);
            Dictionary<string, object> x; string xemCuoi = "", xemLuc = "";
            if (daXem.TryGetValue(id, out x)) { xemCuoi = S(x["xemCuoi"]); xemLuc = xemCuoi.Length > 0 ? xemCuoi : S(x["at"]); }
            string mocXem = moiHon(xemCuoi);
            docs[id] = d;
            moc[id] = xemCuoi.Length > 0 ? mocXem : moiHon(S(d["taoLuc"]));
            string luc = giaoViec[id].Where(g => CungTen(S(g["fullname"]), ten)).Select(g => S(g["luc"])).DefaultIfEmpty(S(d["taoLuc"])).OrderBy(l => l, StringComparer.Ordinal).Last();
            // chưa mở từ lúc được giao (bị bỏ ra rồi giao lại thì tính lại từ đầu)
            if (giao && string.CompareOrdinal(xemLuc, luc) < 0 && !DA_XONG.Contains(S(d["trangThai"])) && string.CompareOrdinal(luc, daDoc) > 0)
            { ds.Add(TB("giao", d, luc, "", "Văn bản mới giao cho bạn")); giaoIds.Add(id); }
            else if (giao && string.CompareOrdinal(luc, tu) > 0) cu.Add(TB("giao", d, luc, "", "Văn bản giao cho bạn"));
            if (choToi) (string.CompareOrdinal(S(d["trinhLuc"]), mocXem) > 0 ? ds : cu).Add(TB("trinh", d, S(d["trinhLuc"]), "", "Văn bản trình bạn cho ý kiến"));
            if (S(d["ykLuc"]).Length > 0 && string.CompareOrdinal(S(d["ykLuc"]), tu) > 0 && !string.Equals(S(d["ykBoi"]), tk, StringComparison.OrdinalIgnoreCase))
                (!giaoIds.Contains(id) && string.CompareOrdinal(S(d["ykLuc"]), moc[id]) > 0 ? ds : cu).Add(TB("chiDao", d, S(d["ykLuc"]), FullName(S(d["ykBoi"])), S(d["yKien"]).Length > 0 ? Short(S(d["yKien"])) : "Đã cho ý kiến chỉ đạo"));
            // Nhắc lại mỗi ngày cho tới khi báo đã nộp: mở văn bản / đánh dấu đã đọc thì hết báo trong ngày đó
            foreach (var bc in (List<Dictionary<string, object>>)d["baoCao"])
            {
                string at = Today() + " 00:00:00", han = S(bc["han"]);
                if (string.CompareOrdinal(luc, at) > 0) at = luc;   // vừa giao hôm nay
                (string.CompareOrdinal(at, mocXem) > 0 ? ds : cu).Add(TB("baoCao", d, at, "", LABEL[(string)bc["loai"]] + ((bool)bc["tre"] ? " đã quá hạn nộp " : " đến hạn nộp ") + Dmy(han)));
            }
        }
        foreach (var y in db.Query("SELECT docId, at, username, noiDung FROM y_kien WHERE at>? AND username<>? COLLATE NOCASE", tu, tk))
        {
            long id = (long)y["docId"];
            if (docs.ContainsKey(id))
                (!giaoIds.Contains(id) && string.CompareOrdinal(S(y["at"]), moc[id]) > 0 ? ds : cu).Add(TB("yKien", docs[id], S(y["at"]), FullName(S(y["username"])), Short(S(y["noiDung"]))));
        }
        foreach (var g in db.Query("SELECT docId, at, username, hanCu, hanMoi, lyDo FROM gia_han WHERE at>? AND username<>? COLLATE NOCASE", tu, tk))
        {
            long id = (long)g["docId"];
            if (docs.ContainsKey(id))
                (!giaoIds.Contains(id) && string.CompareOrdinal(S(g["at"]), moc[id]) > 0 ? ds : cu).Add(TB("giaHan", docs[id], S(g["at"]), FullName(S(g["username"])), "Hạn xử lý " + Dmy(S(g["hanCu"])) + " → " + Dmy(S(g["hanMoi"])) +
                    (S(g["lyDo"]).Length > 0 ? " (" + Short(S(g["lyDo"])) + ")" : "")));
        }
        // Xin gia hạn: báo mọi lãnh đạo, văn thư vào sổ văn bản đó; duyệt xong thì báo người xin (thay cho báo gia hạn chung)
        foreach (var x in db.Query("SELECT x.*, d.id AS id2, d.nam, d.soDen, d.soKyHieu, d.trichYeu, v.xemCuoi FROM xin_gia_han x JOIN docs d ON d.id=x.docId AND d.xoaLuc IS NULL " +
            "LEFT JOIN doc_xem v ON v.docId=d.id AND v.username=? WHERE x.duyetLuc IS NULL OR x.duyetLuc>?", tk, tu))   // đang chờ duyệt thì báo mãi, dù quá 30 ngày
        {
            long id = (long)x["docId"]; x["id"] = id;
            bool toiXin = string.Equals(S(x["username"]), tk, StringComparison.OrdinalIgnoreCase);
            string mocX = moiHon(S(x["xemCuoi"])), hanMoi = Dmy(S(x["hanMoi"]));
            if (x["duyetLuc"] == null && !toiXin && (vai == "lanhdao" || docs.ContainsKey(id) && vai != "canbo"))
                (string.CompareOrdinal(S(x["at"]), mocX) > 0 ? ds : cu).Add(TB("xinHan", x, S(x["at"]), FullName(S(x["username"])), "Xin gia hạn đến " + hanMoi + " (" + Short(S(x["lyDo"])) + ")"));
            if (x["duyetLuc"] != null && toiXin && (vai != "canbo" || docs.ContainsKey(id)))
            {
                Predicate<Dictionary<string, object>> trung = t => S(t["loai"]) == "giaHan" && (long)t["docId"] == id && S(t["at"]) == S(x["duyetLuc"]);
                ds.RemoveAll(trung); cu.RemoveAll(trung);
                (string.CompareOrdinal(S(x["duyetLuc"]), mocX) > 0 ? ds : cu).Add(TB("kqHan", x, S(x["duyetLuc"]), FullName(S(x["duyetBoi"])), ((long)x["dongY"] == 1 ? "Đồng ý gia hạn đến " + hanMoi : "Không đồng ý gia hạn") +
                    (S(x["lyDoDuyet"]).Length > 0 ? " (" + Short(S(x["lyDoDuyet"])) + ")" : "")));
            }
        }
        foreach (var p in db.Query("SELECT docId, fullname, xongLuc FROM phoi_hop WHERE xongLuc>?", tu))
        {
            long id = (long)p["docId"];
            if (docs.ContainsKey(id) && (chuTri.Contains(id) || vai == "lanhdao" || S(docs[id]["taoBoi"]).Equals(tk, StringComparison.OrdinalIgnoreCase))
                && !CungTen(S(p["fullname"]), ten))
                (string.CompareOrdinal(S(p["xongLuc"]), moc[id]) > 0 ? ds : cu).Add(TB("phoiHop", docs[id], S(p["xongLuc"]), S(p["fullname"]), "Đã xong phần phối hợp"));
        }
        ds = ds.OrderByDescending(x => S(x["at"]), StringComparer.Ordinal).ToList();
        cu = cu.OrderByDescending(x => S(x["at"]), StringComparer.Ordinal).ToList();
        // Giờ lưu tới giây: lùi 1 giây để thông báo đến ngay sau danh sách này, trong cùng giây, không bị tính là đã đọc
        if (ds.Count > 0 && string.CompareOrdinal(S(ds[0]["at"]), lucDs) > 0) lucDs = S(ds[0]["at"]);
        return new Dictionary<string, object> { { "luc", lucDs }, { "soMoi", ds.Count }, { "ds", ds.Take(50).ToList() }, { "cu", cu.Take(50).ToList() } };
    }
    static Dictionary<string, object> TB(string loai, Dictionary<string, object> d, string at, string ai, string noiDung)
    {
        return new Dictionary<string, object> { { "loai", loai }, { "docId", d["id"] }, { "soDen", d["soDen"] }, { "nam", d["nam"] },
            { "soKyHieu", d["soKyHieu"] }, { "trichYeu", Short(S(d["trichYeu"])) }, { "at", at }, { "ai", ai }, { "noiDung", noiDung } };
    }

    // ---- Chữ trong tệp PDF đính kèm ----
    static readonly object khoaDocChu = new object();
    // Dấu "đang đọc" ghi vào noiDung trước khi đọc. Lúc khởi động còn dấu 1 (máy chủ tắt giữa chừng): đọc lại một lần; còn dấu 2: tệp có thể làm sập máy chủ, thôi
    const string DANG_DOC_1 = "\x01", DANG_DOC_2 = "\x02";
    // Đọc chữ của mọi tệp PDF chưa đọc (chạy nền: lúc khởi động, sau khôi phục, sau mỗi lần tải PDF lên)
    static void DocChuTep()
    {
        lock (khoaDocChu)
        {
            try
            {
                foreach (var f in db.Query("SELECT id, noiDung FROM files WHERE (noiDung IS NULL OR noiDung=?) AND lower(name) LIKE '%.pdf'", DANG_DOC_1))
                {
                    long id = (long)f["id"];
                    string chu = "";
                    db.ExecPhu("UPDATE files SET noiDung=? WHERE id=?", f["noiDung"] == null ? DANG_DOC_1 : DANG_DOC_2, id);
                    try
                    {
                        string p = FilePath(id);
                        if (File.Exists(p) && new FileInfo(p).Length <= 50L * 1024 * 1024) chu = PdfText.Extract(File.ReadAllBytes(p));
                    }
                    catch (Exception e) { Log("Không đọc được chữ trong tệp đính kèm #" + id + ": " + e.Message); }
                    db.ExecPhu("UPDATE files SET noiDung=? WHERE id=?", chu, id);
                }
            }
            catch (Exception e) { Log("Lỗi đọc chữ tệp PDF: " + e.Message); }
        }
    }

    static readonly char[] khongDau = new char[65536];   // tính một lần cho mỗi ký tự: tìm trong nhiều tệp nhanh hơn nhiều
    static char KhongDau(char c)
    {
        char b = khongDau[c];
        if (b != 0) return b;
        string d;
        try { d = c.ToString().Normalize(NormalizationForm.FormD); } catch (ArgumentException) { d = c.ToString(); }   // nửa cặp surrogate (biểu tượng cảm xúc), ký tự hỏng
        b = char.ToLowerInvariant(d[0]);
        return khongDau[c] = b == 'đ' ? 'd' : b;
    }

    // Bỏ dấu, chữ thường, bỏ mọi khoảng trắng (chữ trong PDF hay bị tách / dính khoảng trắng); vt: vị trí ký tự gốc của từng ký tự kết quả
    static string Phang(string s, List<int> vt)
    {
        var sb = new StringBuilder(s.Length);
        for (int i = 0; i < s.Length; i++)
        {
            char c = s[i];
            if (char.IsWhiteSpace(c)) continue;
            char b = KhongDau(c);
            if (CharUnicodeInfo.GetUnicodeCategory(b) == UnicodeCategory.NonSpacingMark) continue;
            sb.Append(b); if (vt != null) vt.Add(i);
        }
        return sb.ToString();
    }

    // Lấy chữ từng tệp một: không nạp chữ của mọi tệp vào bộ nhớ, không giữ CSDL suốt lúc tìm.
    // shortcut: quét chữ của mọi tệp mỗi lần tìm (đủ nhanh với vài nghìn tệp); nhiều hơn thì lưu sẵn bản "phẳng" vào CSDL
    static List<Dictionary<string, object>> TimTrongTep(Dictionary<string, object> u, string q)
    {
        var kq = new List<Dictionary<string, object>>();
        string pq = Phang(q ?? "", null);
        if (pq.Length < 2) return kq;
        bool canbo = (string)u["role"] == "canbo";
        foreach (var f in db.Query("SELECT f.id, f.docId, f.name, d.nguoiXL FROM files f JOIN docs d ON d.id=f.docId WHERE d.xoaLuc IS NULL AND IFNULL(f.noiDung,'')<>''"))
        {
            if (canbo && !IsAssigned(S(f["nguoiXL"]), (string)u["fullname"])) continue;
            string chu = S(db.Scalar("SELECT noiDung FROM files WHERE id=?", f["id"]));
            int k = Phang(chu, null).IndexOf(pq, StringComparison.Ordinal);
            if (k < 0) continue;
            var vt = new List<int>(chu.Length); Phang(chu, vt);   // vị trí chỉ cần cho tệp có kết quả
            int dau = Math.Max(0, vt[k] - 40), cuoi = Math.Min(chu.Length, vt[k + pq.Length - 1] + 1 + 60);
            kq.Add(new Dictionary<string, object> { { "docId", f["docId"] }, { "fileId", f["id"] }, { "name", f["name"] },
                { "trich", (dau > 0 ? "…" : "") + chu.Substring(dau, cuoi - dau) + (cuoi < chu.Length ? "…" : "") },
                { "khop", new[] { vt[k] - dau + (dau > 0 ? 1 : 0), vt[k + pq.Length - 1] + 1 - vt[k] } } });
            if (kq.Count >= 300) break;
        }
        return kq;
    }

    static void EnsureDocAccess(Dictionary<string, object> u, long docId)
    {
        var d = db.Query("SELECT nguoiXL, xoaLuc FROM docs WHERE id=?", docId);
        if (d.Count == 0) throw new HttpError(404, "Không tìm thấy văn bản (có thể đã bị xóa)");   // kể cả nhật ký còn lại của văn bản đã xóa vĩnh viễn
        // Văn bản trong Thùng rác: chỉ quản trị viên thấy
        if (d[0]["xoaLuc"] != null && (string)u["role"] != "admin") throw new HttpError(404, "Không tìm thấy văn bản (có thể đã bị xóa)");
        if ((string)u["role"] != "canbo") return;          // quản trị, lãnh đạo, văn thư: xem toàn bộ sổ
        if (!IsAssigned(S(d[0]["nguoiXL"]), (string)u["fullname"]))
            throw new HttpError(403, "Văn bản này không được giao cho bạn");
    }

    static string FullName(string username)
    {
        if (string.IsNullOrEmpty(username)) return username;
        object o = db.Scalar("SELECT fullname FROM users WHERE username=? COLLATE NOCASE", username);
        string n = o == null || o == DBNull.Value ? "" : o.ToString().Trim();
        return n.Length > 0 ? n : username;
    }

    static List<Dictionary<string, object>> DsYKien(long docId)
    {
        return db.Query("SELECT y.id, y.at, y.username, IFNULL(u.fullname, y.username) AS fullname, y.noiDung FROM y_kien y " +
            "LEFT JOIN users u ON u.username = y.username COLLATE NOCASE WHERE y.docId=? ORDER BY y.id", docId);
    }

    static List<Dictionary<string, object>> TimTrung(Req r)
    {
        string skh = NameKey(r.Q("soKyHieu")), cq = NameKey(r.Q("coQuan")), nvb = r.Q("ngayVB").Trim();
        long boQua = ParseId(r.Q("id"));
        if (skh.Length == 0 || cq.Length == 0) return new List<Dictionary<string, object>>();
        // Lọc thô theo số ký hiệu trong SQL, so khớp chuẩn hóa ở đây (SQLite lower() không hạ chữ có dấu)
        return db.Query("SELECT id, nam, soDen, ngayDen, soKyHieu, ngayVB, coQuan, trichYeu FROM docs WHERE id<>? AND trim(soKyHieu)<>'' AND xoaLuc IS NULL", boQua)
            .Where(d => NameKey(S(d["soKyHieu"])) == skh && NameKey(S(d["coQuan"])) == cq
                && (nvb.Length == 0 || S(d["ngayVB"]).Length == 0 || S(d["ngayVB"]) == nvb))
            .Take(5).ToList();
    }

    // Số văn bản chưa xử lý xong có hạn xử lý đã qua (quá hạn) / đúng hôm nay (đến hạn) – dùng cho thông báo ở khay hệ thống
    public static int[] DemHan()
    {
        string nay = Today();
        var rows = db.Query("SELECT hanXL FROM docs WHERE xoaLuc IS NULL AND IFNULL(hanXL,'')<>'' AND IFNULL(trangThai,'') NOT IN ('Đã xử lý','Lưu hồ sơ')");
        int qua = rows.Count(d => string.CompareOrdinal(S(d["hanXL"]), nay) < 0), den = rows.Count(d => S(d["hanXL"]) == nay);
        return new[] { qua, den };
    }

    static Resp GetDoc(long id)
    {
        var d = LayVB(id);
        // Tên hiển thị của người vào sổ / sửa gần nhất (tài khoản đã xóa thì giữ tên đăng nhập)
        d["taoBoiTen"] = FullName(S(d["taoBoi"]));
        d["capNhatBoiTen"] = FullName(S(d["capNhatBoi"]));
        d["ykBoiTen"] = FullName(S(d["ykBoi"]));
        d["xinGiaHan"] = db.Query("SELECT * FROM xin_gia_han WHERE docId=? ORDER BY id", id);
        foreach (var x in (List<Dictionary<string, object>>)d["xinGiaHan"]) { x["fullname"] = FullName(S(x["username"])); x["duyetBoiTen"] = FullName(S(x["duyetBoi"])); }
        ThemBaoCao(new List<Dictionary<string, object>> { d });
        d["files"] = db.Query("SELECT f.id,f.name,f.size,f.uploadedBy,f.uploadedAt,IFNULL(u.fullname,f.uploadedBy) AS uploadedByTen FROM files f LEFT JOIN users u ON u.username=f.uploadedBy WHERE f.docId=? ORDER BY f.id", id);
        // Đơn vị/người xử lý (tài khoản đang hoạt động có tên trong ô người xử lý) và lúc họ mở văn bản lần đầu
        string xl = S(d["nguoiXL"]);
        d["xem"] = db.Query("SELECT u.fullname, x.at FROM users u LEFT JOIN doc_xem x ON x.docId=? AND x.username=u.username COLLATE NOCASE WHERE u.active=1 ORDER BY u.fullname", id)
            .Where(x => IsAssigned(xl, S(x["fullname"]))).ToList();
        d["giaHan"] = db.Query("SELECT g.at, g.username, IFNULL(u.fullname, g.username) AS fullname, g.hanCu, g.hanMoi, g.lyDo FROM gia_han g " +
            "LEFT JOIN users u ON u.username = g.username COLLATE NOCASE WHERE g.docId=? ORDER BY g.id", id);
        var ph = db.Query("SELECT fullname, xongLuc FROM phoi_hop WHERE docId=?", id);
        d["phoiHop"] = DsXuLy(xl).Skip(1).Select(n => new Dictionary<string, object> { { "fullname", n },
            { "xongLuc", ph.Where(x => CungTen(S(x["fullname"]), n)).Select(x => x["xongLuc"]).FirstOrDefault() } }).ToList();
        return J(d);
    }

    // Mã cho dòng mới, không bao giờ dùng lại mã của dòng đã xóa (SQLite tự cấp lại mã lớn nhất vừa xóa: văn bản mới sẽ mang lịch sử
    // của văn bản cũ, màn hình chưa tải lại sẽ xóa nhầm tệp / ý kiến của người khác). Gọi trong lock (db.Lock).
    static long MaMoi(string bang)
    {
        long n = 1 + Convert.ToInt64(db.Scalar("SELECT MAX(IFNULL((SELECT MAX(id) FROM " + bang + "),0), IFNULL((SELECT value+0 FROM settings WHERE key=?),0)" +
            (bang == "docs" ? ", IFNULL((SELECT MAX(docId) FROM log),0)" : "") + ")", "ma_" + bang));
        db.Exec("INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)", "ma_" + bang, n.ToString());
        return n;
    }

    // Kiểm tra & chuẩn hóa một bản ghi (old: bản đang lưu, để giá trị cũ không đổi vẫn lưu được); trả về năm
    static long Normalize(Dictionary<string, object> v, Dictionary<string, object> old)
    {
        long soDen;
        if (!long.TryParse(S(v["soDen"]), out soDen) || soDen <= 0 || (soDen > 999999999 && (old == null || S(old["soDen"]) != S(v["soDen"]))))
            throw new HttpError(400, "Số đến không hợp lệ");
        v["soDen"] = soDen;
        foreach (var f in DATE_FIELDS)
        {
            string d = S(v[f]);
            v[f] = d;
            if (d.Length > 0 && !IsDate(d)) throw new HttpError(400, LABEL[f] + " không hợp lệ");
            // Gõ nhầm năm (0026, 20226): năm của Ngày nhận còn quyết định văn bản vào sổ năm nào
            if (d.Length > 0 && (string.CompareOrdinal(d, "1900") < 0 || string.CompareOrdinal(d, "2100") >= 0) && (old == null || S(old[f]) != d))
                throw new HttpError(400, LABEL[f] + " không hợp lệ: năm " + d.Substring(0, 4) + " (chỉ nhận từ 1900 đến 2099)");
        }
        if (S(v["ngayDen"]).Length == 0) throw new HttpError(400, "Chưa nhập ngày nhận");
        foreach (var f in new[] { "soKyHieu", "coQuan", "trichYeu" })
            if (S(v[f]).Length == 0) throw new HttpError(400, "Chưa nhập " + LABEL[f].ToLower());
        // Hạn báo cáo chỉ dành cho văn bản loại "Báo cáo": đổi sang loại khác thì bỏ các hạn báo cáo
        if (!IsBaoCao(S(v["loai"]))) foreach (var f in BAO_CAO_FIELDS.Concat(NHAC_FIELDS)) v[f] = "";
        for (int i = 0; i < NHAC_FIELDS.Length; i++)
        {
            int ngay, thang;
            if (S(v[NHAC_FIELDS[i]]).Length > 0 && !TachNgayNhac(S(v[NHAC_FIELDS[i]]), KY_THANG[i], out ngay, out thang))
                throw new HttpError(400, LABEL[NHAC_FIELDS[i]] + " không hợp lệ");
        }
        string tt = S(v["trangThai"]);
        if (tt.Length == 0) tt = "Chờ xử lý";
        if (!STATUSES.Contains(tt)) throw new HttpError(400, "Trạng thái không hợp lệ");
        v["trangThai"] = tt;
        // Ngày hoàn thành chỉ có khi Đã xử lý / Lưu hồ sơ: tự điền hôm nay nếu trống; trạng thái khác thì xóa
        if (DA_XONG.Contains(tt)) { if (S(v["ngayXong"]).Length == 0) v["ngayXong"] = Today(); }
        else v["ngayXong"] = "";
        return long.Parse(S(v["ngayDen"]).Substring(0, 4));
    }

    // "Báo cáo" không phân biệt hoa/thường và dấu (giống laBaoCao trong www\index.html: "bao cao" cũng tính)
    static bool IsBaoCao(string loai)
    {
        return string.Compare(Nfc(loai.Trim()), "Báo cáo", CultureInfo.InvariantCulture,
            CompareOptions.IgnoreCase | CompareOptions.IgnoreNonSpace) == 0;
    }

    // "Hạn xử lý" và "Ngày hoàn thành" phải cùng ngày hoặc sau "Ngày ban hành văn bản" (nếu đã nhập ngày ban hành).
    // Khi sửa: chỉ kiểm tra ô vừa đổi (hoặc khi đổi ngày ban hành) để dữ liệu cũ không chặn việc cập nhật các mục khác.
    static void CheckAfterNgayVB(Dictionary<string, object> v, Dictionary<string, object> old)
    {
        string vb = S(v["ngayVB"]);
        if (vb.Length == 0) return;
        bool vbDoi = old == null || S(old["ngayVB"]) != vb;
        foreach (var f in new[] { "hanXL", "ngayXong" })
        {
            string d = S(v[f]);
            if (d.Length == 0 || string.CompareOrdinal(d, vb) >= 0) continue;
            if (!vbDoi && S(old[f]) == d) continue;
            throw new HttpError(400, LABEL[f] + " (" + Dmy(d) + ") không được trước Ngày ban hành văn bản (" + Dmy(vb) +
                "). Vui lòng kiểm tra lại: chọn cùng ngày hoặc sau ngày ban hành.");
        }
    }
    static string Dmy(string iso) { return iso.Length == 10 ? iso.Substring(8, 2) + "/" + iso.Substring(5, 2) + "/" + iso.Substring(0, 4) : iso; }

    // ---------- Trình lãnh đạo (chỉ khi có tài khoản Lãnh đạo đang hoạt động; không có thì mọi văn bản chạy như thường) ----------
    static bool CoLanhDao() { return db.Scalar("SELECT 1 FROM users WHERE role='lanhdao' AND active=1 LIMIT 1") != null; }
    // Đã trình, lãnh đạo chưa cho ý kiến, chưa xử lý xong (giữ giống choYK trong www\index.html)
    static bool ChoYKien(Dictionary<string, object> d) { return S(d["trinhLuc"]).Length > 0 && S(d["ykLuc"]).Length == 0 && !DA_XONG.Contains(S(d["trangThai"])); }
    static void KiemTraKhoa(Dictionary<string, object> b, Dictionary<string, object> old, string role, bool choYK)
    {
        string[] khoa = role == "canbo" ? new[] { "hanXL", "yKien" } : choYK ? new[] { "nguoiXL", "yKien", "trangThai" }
            : S(old["ykLuc"]).Length > 0 ? new[] { "yKien" } : new string[0];
        foreach (var f in khoa)
        {
            if (!b.ContainsKey(f)) continue;
            string moi = S(b[f]).Trim(), cu = old == null ? "" : S(old[f]);
            if (moi == cu || (f == "trangThai" && (moi.Length == 0 || (old == null && moi == "Chờ xử lý")))) continue;
            throw new HttpError(403, role == "canbo" ? (f == "hanXL" ? "Hạn xử lý do lãnh đạo quyết định: hãy bấm \"Xin gia hạn\" trong Chi tiết văn bản" : "Ý kiến chỉ đạo do lãnh đạo ghi")
                : choYK ? (old == null ? "Phải trình lãnh đạo trước" : "Văn bản đang chờ lãnh đạo cho ý kiến") + ": \"" + LABEL[f] + "\" chỉ sửa được sau khi lãnh đạo cho ý kiến" : "Ý kiến chỉ đạo do lãnh đạo ghi. Cần đổi thì bấm \"Trình lại\" trong Chi tiết văn bản");
        }
    }
    static Dictionary<string, object> LayVB(long id)
    {
        var rows = db.Query("SELECT * FROM docs WHERE id=?", id);
        if (rows.Count == 0) throw new HttpError(404, "Không tìm thấy văn bản (có thể đã bị xóa)");
        return rows[0];
    }
    static string LucSua() { return DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff"); }

    static Resp TrinhLanhDao(Dictionary<string, object> u, long id)
    {
        var d = LayVB(id);
        if (!CoLanhDao()) throw new HttpError(400, "Chưa có tài khoản Lãnh đạo nào đang hoạt động");
        if (DA_XONG.Contains(S(d["trangThai"]))) throw new HttpError(400, "Văn bản này đã xử lý xong");
        if (ChoYKien(d)) throw new HttpError(409, "Văn bản này đã trình, đang chờ lãnh đạo cho ý kiến");
        db.Exec("UPDATE docs SET trinhLuc=?, ykLuc=NULL, ykBoi=NULL, capNhat=?, capNhatBoi=? WHERE id=?", Now(), LucSua(), u["username"], id);
        Log(u, "Trình lãnh đạo", id, MoTaVB(d));
        return GetDoc(id);
    }

    static Resp XinGiaHan(Req r, Dictionary<string, object> u, long id)
    {
        var d = LayVB(id); var b = r.Json();
        string han = S(b, "hanMoi").Trim(), lyDo = S(b, "lyDo").Trim();
        if ((string)u["role"] != "canbo") throw new HttpError(403, "Chỉ cán bộ xử lý cần xin gia hạn; vai trò của bạn sửa hạn xử lý trực tiếp");
        if (DA_XONG.Contains(S(d["trangThai"]))) throw new HttpError(400, "Văn bản này đã xử lý xong");
        if (!IsDate(han) || string.CompareOrdinal(han, "2100") >= 0 || string.CompareOrdinal(han, S(d["hanXL"])) <= 0) throw new HttpError(400, "Hạn mới phải sau hạn xử lý hiện tại");
        if (string.CompareOrdinal(han, Today()) < 0) throw new HttpError(400, "Hạn mới không được trước ngày hôm nay");
        if (lyDo.Length == 0) throw new HttpError(400, "Chưa ghi lý do xin gia hạn");
        if (lyDo.Length > 500) throw new HttpError(400, "Lý do gia hạn dài quá 500 ký tự");
        if (db.Scalar("SELECT 1 FROM xin_gia_han WHERE docId=? AND duyetLuc IS NULL", id) != null) throw new HttpError(409, "Văn bản này đang có đề nghị gia hạn chờ duyệt");
        db.Exec("INSERT INTO xin_gia_han(id, docId, at, username, hanMoi, lyDo) VALUES(?,?,?,?,?,?)", MaMoi("xin_gia_han"), id, Now(), u["username"], han, lyDo);
        Log(u, "Xin gia hạn", id, "Hạn xử lý: " + Dmy(S(d["hanXL"])) + " → " + Dmy(han) + "; Lý do: " + Short(lyDo));
        return GetDoc(id);
    }

    // Đề nghị đang chờ mà văn bản đã xong, người xin không còn được giao, hoặc hạn mới đã bằng / dài hơn đề nghị: bỏ đề nghị,
    // nếu không người khác không xin được và lãnh đạo bấm "Đồng ý" sẽ kéo hạn về. Trả về các dòng ghi lịch sử. v: văn bản sau khi sửa
    static IEnumerable<string> DongXinGiaHan(long id, Dictionary<string, object> v)
    {
        foreach (var x in db.Query("SELECT id, username, hanMoi FROM xin_gia_han WHERE docId=? AND duyetLuc IS NULL", id))
        {
            string nguoi = FullName(S(x["username"]));
            string vi = DA_XONG.Contains(S(v["trangThai"])) ? "văn bản đã xử lý xong" : !IsAssigned(S(v["nguoiXL"]), nguoi) ? "không còn được giao văn bản"
                : string.CompareOrdinal(S(v["hanXL"]), S(x["hanMoi"])) >= 0 ? "hạn mới đã đủ" : "";
            if (vi.Length == 0) continue;
            db.Exec("DELETE FROM xin_gia_han WHERE id=?", x["id"]);
            yield return "Đề nghị gia hạn của " + nguoi + " tự đóng: " + vi;
        }
    }

    static Resp DuyetGiaHan(Req r, Dictionary<string, object> u, long id)
    {
        var d = LayVB(id); var b = r.Json();
        object dy; if (!b.TryGetValue("dongY", out dy) || !(dy is bool)) throw new HttpError(400, "Lựa chọn không hợp lệ");
        string lyDo = S(b, "lyDo").Trim();
        if (lyDo.Length > 500) throw new HttpError(400, "Lý do dài quá 500 ký tự");
        var ds = db.Query("SELECT * FROM xin_gia_han WHERE id=? AND docId=? AND duyetLuc IS NULL", ParseId(S(b, "id")), id);
        if (ds.Count == 0) throw new HttpError(409, "Đề nghị gia hạn này đã được duyệt hoặc đã tự đóng");
        var x = ds[0]; bool dongY = (bool)dy; string luc = Now(), han = S(x["hanMoi"]), nguoi = FullName(S(x["username"]));
        db.Exec("UPDATE xin_gia_han SET duyetLuc=?, duyetBoi=?, dongY=?, lyDoDuyet=? WHERE id=?", luc, u["username"], dongY ? 1 : 0, lyDo, x["id"]);
        if (dongY && han != S(d["hanXL"]))
        {
            if (S(d["hanXL"]).Length > 0) db.Exec("INSERT INTO gia_han(docId, at, username, hanCu, hanMoi, lyDo) VALUES(?,?,?,?,?,?)", id, luc, u["username"], d["hanXL"], han, S(x["lyDo"]) + " (đề nghị của " + nguoi + ")");
            db.Exec("UPDATE docs SET hanXL=?, capNhat=?, capNhatBoi=? WHERE id=?", han, LucSua(), u["username"], id);
        }
        Log(u, dongY ? "Đồng ý gia hạn" : "Không đồng ý gia hạn", id, "Đề nghị của " + nguoi + ": hạn xử lý " + Dmy(S(d["hanXL"])) + " → " + Dmy(han) + (lyDo.Length > 0 ? "; " + Short(lyDo) : ""));
        return GetDoc(id);
    }

    // ---------- Ngày chuyển (cột 8 của Sổ đăng ký văn bản đến): lần giao đầu tiên cho những người đang giữ văn bản ----------
    static ILookup<long, Dictionary<string, object>> ThemNgayChuyen(List<Dictionary<string, object>> rows)
    {
        var giao = db.Query("SELECT docId, fullname, luc FROM giao_viec").ToLookup(g => (long)g["docId"]);
        foreach (var d in rows)
            d["ngayChuyen"] = giao[(long)d["id"]].Where(g => IsAssigned(S(d["nguoiXL"]), S(g["fullname"]))).Select(g => S(g["luc"])).OrderBy(x => x, StringComparer.Ordinal).FirstOrDefault() ?? "";
        return giao;
    }

    // ---------- Nhắc báo cáo định kỳ ----------
    static bool TachNgayNhac(string v, int ky, out int ngay, out int thang)
    {
        var m = Regex.Match(v, ky == 1 ? "^([0-9]{1,2})$" : "^([0-9]{1,2})/([0-9]{1,2})$");
        ngay = m.Success ? int.Parse(m.Groups[1].Value) : 0; thang = m.Success && ky > 1 ? int.Parse(m.Groups[2].Value) : 1;
        return ngay >= 1 && ngay <= 31 && thang >= 1 && thang <= ky;
    }
    // Hạn gần nhất trước hôm nay và hạn tới (kể cả hôm nay). Tháng thiếu ngày (31, 30, 29) thì lấy ngày cuối tháng
    static DateTime[] HanBaoCao(string loai, string v, DateTime nay)
    {
        int ky = KY_THANG[Array.IndexOf(BAO_CAO_FIELDS, loai)], ngay, thang;
        TachNgayNhac(v, ky, out ngay, out thang);
        var dau = new DateTime(nay.Year, nay.Month - (nay.Month - 1) % ky, 1);
        var han = new[] { -ky, 0, ky }.Select(k => dau.AddMonths(k + thang - 1)).Select(t => t.AddDays(Math.Min(ngay, DateTime.DaysInMonth(t.Year, t.Month)) - 1)).ToList();
        int i = han.FindIndex(h => h >= nay.Date);
        return new[] { han[i - 1], han[i] };   // han[0] thuộc kỳ trước nên i luôn từ 1
    }
    static HashSet<string> KyDaNop() { return new HashSet<string>(db.Query("SELECT docId, loai, han FROM bc_xong").Select(x => x["docId"] + "|" + x["loai"] + "|" + x["han"])); }
    // Các kỳ cần nhắc: hạn tới trong NHAC_TRUOC ngày, và hạn vừa qua chưa báo nộp (không tính kỳ trước khi nhận văn bản).
    // Không xét trạng thái: văn bản đã xử lý vẫn phải báo cáo các kỳ sau; muốn thôi nhắc thì xóa ngày nhắc
    static List<Dictionary<string, object>> DsBaoCao(Dictionary<string, object> d, HashSet<string> daNop, DateTime nay)
    {
        var ds = new List<Dictionary<string, object>>();
        for (int i = 0; i < NHAC_FIELDS.Length; i++)
        {
            string v = S(d[NHAC_FIELDS[i]]), loai = BAO_CAO_FIELDS[i];
            if (v.Length == 0) continue;
            foreach (var h in HanBaoCao(loai, v, nay))
            {
                string han = h.ToString("yyyy-MM-dd");
                if (string.CompareOrdinal(han, S(d["ngayDen"])) < 0 || (h - nay).TotalDays > NHAC_TRUOC || daNop.Contains(d["id"] + "|" + loai + "|" + han)) continue;
                ds.Add(new Dictionary<string, object> { { "loai", loai }, { "han", han }, { "tre", h < nay } });
            }
        }
        return ds;
    }
    static void ThemBaoCao(List<Dictionary<string, object>> rows) { var daNop = KyDaNop(); foreach (var d in rows) d["baoCao"] = DsBaoCao(d, daNop, DateTime.Today); }
    static Resp BaoDaNop(Req r, Dictionary<string, object> u, long id)
    {
        var d = LayVB(id); var b = r.Json(); string loai = S(b, "loai"), han = S(b, "han");
        if (!DsBaoCao(d, KyDaNop(), DateTime.Today).Any(x => S(x["loai"]) == loai && S(x["han"]) == han)) throw new HttpError(400, "Không có kỳ báo cáo này cần nộp (có thể người khác vừa báo đã nộp)");
        db.Exec("INSERT INTO bc_xong(docId, loai, han, luc, username) VALUES(?,?,?,?,?)", id, loai, han, Now(), u["username"]);
        Log(u, "Đã nộp báo cáo", id, LABEL[loai] + ", hạn " + Dmy(han));
        return GetDoc(id);
    }

    // ---------- Danh mục hồ sơ ----------
    static readonly Dictionary<string, string> HO_SO = new Dictionary<string, string> { {"so","Số, ký hiệu hồ sơ"},{"tieuDe","Tiêu đề hồ sơ"},{"thoiHan","Thời hạn bảo quản"},{"nguoiLap","Người lập hồ sơ"},{"ghiChu","Ghi chú"} };
    static List<Dictionary<string, object>> DsHoSo() { return db.Query("SELECT * FROM ho_so ORDER BY so"); }
    static Resp LuuHoSo(Req r, Dictionary<string, object> u, long id)
    {
        var b = r.Json(); var cu = db.Query("SELECT * FROM ho_so WHERE id=?", id);
        if (id > 0 && cu.Count == 0) throw new HttpError(404, "Không tìm thấy hồ sơ (có thể đã bị xóa)");
        var v = new Dictionary<string, string>();
        foreach (var f in HO_SO)
        {
            v[f.Key] = Regex.Replace(S(b, f.Key).Trim(), @"\s+", " ");
            int dai = f.Key == "tieuDe" || f.Key == "ghiChu" ? 500 : 100;
            if (v[f.Key].Length > dai) throw new HttpError(400, f.Value + " dài quá " + dai + " ký tự");
        }
        foreach (var k in new[] { "so", "tieuDe" }) if (v[k].Length == 0) throw new HttpError(400, "Chưa nhập " + HO_SO[k].ToLower());
        if (DsHoSo().Any(x => (long)x["id"] != id && NameKey(S(x["so"])) == NameKey(v["so"]))) throw new HttpError(409, "Số, ký hiệu hồ sơ \"" + v["so"] + "\" đã có trong danh mục");
        int n = 0;
        if (id == 0) db.Exec("INSERT INTO ho_so(id, so, tieuDe, thoiHan, nguoiLap, ghiChu) VALUES(?,?,?,?,?,?)", MaMoi("ho_so"), v["so"], v["tieuDe"], v["thoiHan"], v["nguoiLap"], v["ghiChu"]);
        else
        {
            db.Exec("UPDATE ho_so SET so=?, tieuDe=?, thoiHan=?, nguoiLap=?, ghiChu=? WHERE id=?", v["so"], v["tieuDe"], v["thoiHan"], v["nguoiLap"], v["ghiChu"], id);
            if (S(cu[0]["so"]) != v["so"])
                foreach (var d in db.Query("SELECT id, hoSo FROM docs WHERE IFNULL(hoSo,'')<>''"))
                    if (NameKey(S(d["hoSo"])) == NameKey(S(cu[0]["so"]))) { db.Exec("UPDATE docs SET hoSo=?, capNhat=?, capNhatBoi=? WHERE id=?", v["so"], LucSua(), u["username"], d["id"]); n++; }
        }
        Log(u, id == 0 ? "Thêm hồ sơ" : "Sửa hồ sơ", null, (id > 0 && S(cu[0]["so"]) != v["so"] ? cu[0]["so"] + " → " : "") + v["so"] + " – " + Short(v["tieuDe"]) + (n > 0 ? "; đổi số hồ sơ trong " + n + " văn bản" : ""));
        return J(DsHoSo());
    }
    static Resp XoaHoSo(Dictionary<string, object> u, long id)
    {
        var cu = db.Query("SELECT * FROM ho_so WHERE id=?", id);
        if (cu.Count == 0) throw new HttpError(404, "Không tìm thấy hồ sơ (có thể đã bị xóa)");
        db.Exec("DELETE FROM ho_so WHERE id=?", id);
        Log(u, "Xóa hồ sơ", null, cu[0]["so"] + " – " + Short(S(cu[0]["tieuDe"])));
        return J(DsHoSo());
    }

    // ---------- Tệp của văn bản mật: chỉ cảnh báo, người đính kèm quyết định ----------
    static readonly string[] MAT_THUONG = { "", "Thường" };
    static string CanhBaoMat(string doMat) { return "Văn bản có độ \"" + doMat + "\": cần xác nhận cảnh báo về bí mật nhà nước trước khi đính kèm tệp. Hãy tải lại trang (F5) rồi làm lại."; }

    static Resp SaveDoc(Req r, Dictionary<string, object> u, long id)
    {
        string role = (string)u["role"];
        var b = r.Json();
        lock (db.Lock)
        {
            Dictionary<string, object> old = null;
            if (id > 0)
            {
                old = LayVB(id);
                // Người dùng gửi kèm "capNhat" của bản đang mở: khác bản hiện tại = đã có người sửa sau khi mở -> không ghi đè
                if (b.ContainsKey("_capNhat") && S(b["_capNhat"]) != S(old["capNhat"]))
                {
                    string luc = S(old["capNhat"]);
                    throw new HttpError(409, "Văn bản này vừa được " + FullName(S(old["capNhatBoi"])) +
                        (luc.Length >= 16 ? " sửa lúc " + luc.Substring(11, 5) + " " + Dmy(luc.Substring(0, 10)) : " sửa") +
                        " (sau khi bạn mở). Để không ghi đè thay đổi của họ, hãy đóng biểu mẫu, mở lại văn bản rồi sửa lại.");
                }
            }
            string[] allowed = role == "canbo" ? CANBO_FIELDS : role == "lanhdao" ? LANHDAO_FIELDS : FIELDS;
            bool coLD = CoLanhDao(), choYK = coLD && (old == null || ChoYKien(old));
            if (coLD && role != "lanhdao") KiemTraKhoa(b, old, role, choYK);
            var v = new Dictionary<string, object>();
            foreach (var f in FIELDS) v[f] = old != null ? old[f] : null;
            foreach (var f in allowed) if (b.ContainsKey(f)) v[f] = S(b[f]).Trim();
            // Đơn vị/người xử lý: bỏ tên để trống, tên lặp lại (một người vừa chủ trì vừa phối hợp), khoảng trắng thừa
            if (old == null || S(old["nguoiXL"]) != S(v["nguoiXL"]))
                v["nguoiXL"] = string.Join(", ", DsXuLy(S(v["nguoiXL"])).GroupBy(NameKey).Select(g => Regex.Replace(g.First(), @"\s+", " ")));
            long nam = Normalize(v, old);
            CheckAfterNgayVB(v, old);

            // Lãnh đạo lưu văn bản đang trình, hoặc đổi ý kiến / người xử lý: tính là cho ý kiến lúc này
            bool chiDao = role == "lanhdao" && (choYK || S(old["yKien"]) != S(v["yKien"]) || S(old["nguoiXL"]) != S(v["nguoiXL"]));
            if (chiDao && S(v["yKien"]).Length == 0 && S(v["nguoiXL"]).Length == 0) throw new HttpError(400, "Chưa ghi ý kiến chỉ đạo và chưa chọn đơn vị/người xử lý");
            if (old != null && !MAT_THUONG.Contains(S(v["doMat"])) && MAT_THUONG.Contains(S(old["doMat"])) && S(b, "_xacNhanMat") != "True"
                && db.Scalar("SELECT 1 FROM files WHERE docId=? LIMIT 1", id) != null) throw new HttpError(409, CanhBaoMat(S(v["doMat"])));

            var dup = db.Query("SELECT soKyHieu, xoaLuc FROM docs WHERE nam=? AND soDen=? AND id<>?", nam, v["soDen"], id);
            if (dup.Count > 0) throw new HttpError(409, "Số đến " + v["soDen"] + " năm " + nam + " đã có (văn bản " + dup[0]["soKyHieu"] + ")" +
                (dup[0]["xoaLuc"] != null ? ". Văn bản đó đang ở Thùng rác: khôi phục, hoặc xóa vĩnh viễn để dùng lại số này." : ""));

            var args = new List<object> { nam };
            foreach (var f in FIELDS) args.Add(v[f]);
            if (id == 0)
            {
                args.Add(Now()); args.Add(u["username"]);
                id = MaMoi("docs"); args.Add(id); args.Add(coLD ? Now() : null);   // có lãnh đạo: vào sổ xong là trình
                db.Exec("INSERT INTO docs(nam," + string.Join(",", FIELDS) + ",taoLuc,taoBoi,id,trinhLuc) VALUES(" + string.Join(",", Enumerable.Repeat("?", FIELDS.Length + 5)) + ")", args.ToArray());
                foreach (var n in DsXuLy(S(v["nguoiXL"]))) GhiGiao(id, n, Now());
                Log(u, "Vào sổ", id, "Số đến " + v["soDen"] + "/" + nam + " – " + v["soKyHieu"] + " – " + Short(S(v["trichYeu"])) + (coLD ? " (trình lãnh đạo)" : ""));
            }
            else
            {
                var changes = new List<string>();
                foreach (var f in FIELDS)
                    if (S(old[f]) != S(v[f])) changes.Add(LABEL[f] + ": " + Short(S(old[f])) + " → " + Short(S(v[f])));
                if (changes.Count == 0 && !chiDao) return GetDoc(id);
                // Gia hạn: đổi Hạn xử lý đã có -> ghi hạn cũ, hạn mới và lý do (nếu có) để không mất hạn ban đầu
                string lyDo = S(b, "lyDoGiaHan").Trim();
                if (lyDo.Length > 500) throw new HttpError(400, "Lý do gia hạn dài quá 500 ký tự");
                if (S(old["hanXL"]).Length > 0 && S(v["hanXL"]).Length > 0 && S(old["hanXL"]) != S(v["hanXL"]))
                {
                    db.Exec("INSERT INTO gia_han(docId, at, username, hanCu, hanMoi, lyDo) VALUES(?,?,?,?,?,?)", id, Now(), u["username"], old["hanXL"], v["hanXL"], lyDo);
                    if (lyDo.Length > 0) changes.Add("Lý do đổi hạn: " + Short(lyDo));
                }
                var phMoi = DsXuLy(S(v["nguoiXL"])).Skip(1).ToList();
                foreach (var p in db.Query("SELECT fullname FROM phoi_hop WHERE docId=?", id))
                    if (!phMoi.Any(n => CungTen(n, S(p["fullname"])))) db.Exec("DELETE FROM phoi_hop WHERE docId=? AND fullname=?", id, p["fullname"]);
                args.Add(LucSua()); args.Add(u["username"]); args.Add(id);   // có phần nghìn giây: hai lần lưu trong cùng 1 giây vẫn phân biệt được (chống ghi đè)
                db.Exec("UPDATE docs SET nam=?," + string.Join(",", FIELDS.Select(f => f + "=?")) + ",capNhat=?,capNhatBoi=? WHERE id=?", args.ToArray());
                foreach (var n in DsXuLy(S(v["nguoiXL"]))) if (!IsAssigned(S(old["nguoiXL"]), n)) GhiGiao(id, n, Now());   // chỉ người mới thêm; người cũ giữ mốc của mình
                if (chiDao) db.Exec("UPDATE docs SET ykLuc=?, ykBoi=? WHERE id=?", Now(), u["username"], id);
                // Đang trình mà không còn lãnh đạo, văn bản đã được giao / xử lý trực tiếp: thôi trình, để có lãnh đạo trở lại không bị khóa ngược
                else if (!coLD && ChoYKien(old) && new[] { "nguoiXL", "yKien", "trangThai" }.Any(f => S(old[f]) != S(v[f]))) db.Exec("UPDATE docs SET trinhLuc=NULL WHERE id=?", id);
                changes.AddRange(DongXinGiaHan(id, v));
                Log(u, chiDao ? "Lãnh đạo cho ý kiến" : "Sửa", id, "Số đến " + v["soDen"] + "/" + nam + ": " + (changes.Count > 0 ? string.Join("; ", changes) : "giữ nguyên ý kiến đã ghi") +
                    (S(b, "_xacNhanMat") == "True" ? "; đã xác nhận cảnh báo độ mật (Internet máy chủ: " + MangMay.Ten() + ")" : ""));
            }
        }
        return GetDoc(id);
    }

    // Xóa văn bản. xoaTep = true: xóa cả tệp đính kèm trong data\files (và thư mục ngày nếu trống);
    // xoaTep = false ("Chỉ xóa văn bản, giữ lại Tệp đính kèm"): tệp vẫn nằm trong data\files, đường dẫn ghi vào nhật ký.
    const int NGAY_GIU_THUNG_RAC = 30;
    static bool DaXoa(long id) { return db.Scalar("SELECT 1 FROM docs WHERE id=? AND xoaLuc IS NOT NULL", id) != null; }
    static string MoTaVB(Dictionary<string, object> d) { return "Số đến " + d["soDen"] + "/" + d["nam"] + " – " + d["soKyHieu"] + " – " + Short(S(d["trichYeu"])); }

    static Resp TrashDoc(Dictionary<string, object> u, long id)
    {
        lock (db.Lock)
        {
            var d = LayVB(id);
            db.Exec("UPDATE docs SET xoaLuc=?, xoaBoi=? WHERE id=?", Now(), u["username"], id);
            Log(u, "Chuyển vào thùng rác", id, MoTaVB(d));
        }
        return J(new Dictionary<string, object> { { "ok", true }, { "thungRac", true }, { "ngayGiu", NGAY_GIU_THUNG_RAC } });
    }

    static Resp UntrashDoc(Dictionary<string, object> u, long id)
    {
        lock (db.Lock)
        {
            var d = LayVB(id);
            if (d["xoaLuc"] == null) throw new HttpError(400, "Văn bản này không ở Thùng rác");
            db.Exec("UPDATE docs SET xoaLuc=NULL, xoaBoi=NULL WHERE id=?", id);
            Log(u, "Khôi phục từ thùng rác", id, MoTaVB(d));
        }
        return GetDoc(id);
    }

    // Tự xóa vĩnh viễn văn bản ở Thùng rác quá 30 ngày (giữ lại tệp đính kèm trong data\files, đường dẫn ghi nhật ký)
    static void DonThungRac()
    {
        string han = DateTime.Now.AddDays(-NGAY_GIU_THUNG_RAC).ToString("yyyy-MM-dd HH:mm:ss");
        var he = new Dictionary<string, object> { { "username", "(tự động)" } };
        foreach (var d in db.Query("SELECT id FROM docs WHERE xoaLuc IS NOT NULL AND xoaLuc<?", han))
            try { DeleteDoc(he, (long)d["id"], false); }
            catch (Exception e) { Log("Không dọn được văn bản #" + d["id"] + " ở Thùng rác: " + e.Message); }   // một văn bản lỗi không chặn các văn bản khác
    }

    static Resp DeleteDoc(Dictionary<string, object> u, long id, bool xoaTep)
    {
        int daXoa = 0, loi = 0;
        var giu = new List<string>();
        lock (db.Lock)
        {
            var d = LayVB(id);
            if (d["xoaLuc"] == null) throw new HttpError(409, "Văn bản này vừa được khôi phục khỏi Thùng rác nên không xóa vĩnh viễn.");
            var paths = db.Query("SELECT id FROM files WHERE docId=?", id).Select(f => FilePath((long)f["id"])).Where(File.Exists).ToList();
            // Xóa dòng CSDL trước: lỗi CSDL thì tệp đính kèm vẫn còn nguyên. Không gộp với nhật ký thành một giao dịch: nhật ký ghi sau khi
            // xóa tệp, lỗi lúc đó mà hủy giao dịch thì văn bản hiện lại nhưng đã mất tệp
            db.Exec("DELETE FROM docs WHERE id=?", id);
            foreach (var fp in paths)
            {
                if (xoaTep)
                {
                    try { File.Delete(fp); RemoveEmptyDirs(fp); daXoa++; }
                    catch (Exception e) { loi++; Log("Không xóa được tệp đính kèm " + fp + ": " + e.Message); }
                }
                else giu.Add(fp.StartsWith(filesDir, StringComparison.OrdinalIgnoreCase) ? "data\\files\\" + fp.Substring(filesDir.Length).TrimStart('\\') : fp);
            }
            string info = MoTaVB(d);
            if (xoaTep) info += " (xóa cả " + daXoa + " tệp đính kèm" + (loi > 0 ? ", " + loi + " tệp không xóa được" : "") + ")";
            else info += giu.Count == 0 ? " (chỉ xóa văn bản, không có tệp đính kèm)"
                                        : " (chỉ xóa văn bản, giữ lại " + giu.Count + " tệp đính kèm: " + string.Join("; ", giu) + ")";
            Log(u, "Xóa vĩnh viễn", id, info);
        }
        return J(new Dictionary<string, object> { { "ok", true }, { "daXoaTep", daXoa }, { "loiTep", loi }, { "giuTep", giu } });
    }

    // ---------- Tệp đính kèm ----------
    // Tệp lưu theo cấu trúc:  data\files\<yyyy>\<dd-MM-yyyy>\<STT>_<Tên_tệp_gốc>.<ext>
    //   yyyy / dd-MM-yyyy : năm / ngày tải lên;  STT: số thứ tự tải lên trong ngày (01, 02, ...);
    //   tên gốc: khoảng trắng đổi thành "_".  Đường dẫn tương đối lưu ở cột files.path.
    // Bản cũ ("<số>.bin" hoặc "<số>_<tên>" ngay trong data\files) tự chuyển sang cấu trúc mới khi khởi động.
    static string FilePath(long id)
    {
        try
        {
            var r = db.Query("SELECT path FROM files WHERE id=?", id);
            if (r.Count > 0 && S(r[0]["path"]) != "")
            {
                string p = Path.Combine(filesDir, S(r[0]["path"]));
                if (File.Exists(p)) return p;
            }
        }
        catch { }
        return OldFilePath(id);
    }

    static string OldFilePath(long id)
    {
        try
        {
            var m = Directory.GetFiles(filesDir, id + "_*", SearchOption.TopDirectoryOnly);
            if (m.Length > 0) return m[0];
        }
        catch { }
        return Path.Combine(filesDir, id + ".bin");
    }

    // Tên lưu: tên gốc (đã bỏ ký tự cấm), khoảng trắng -> "_"
    static string StoreName(string name)
    {
        string n = Regex.Replace(CleanName(name), @"\s+", "_");
        return Duoi(Regex.Replace(n, "_{2,}", "_"), 100);   // tên hiện trên màn hình vẫn đủ; tên lưu ngắn để đường dẫn trong data\backup không quá 260 ký tự
    }

    // Cấp đường dẫn tương đối mới cho tệp tải lên vào ngày d (gọi trong lock db.Lock)
    static string AllocRelPath(DateTime d, string name)
    {
        string rel = Path.Combine(d.ToString("yyyy"), d.ToString("dd-MM-yyyy"));
        string dir = Path.Combine(filesDir, rel);
        Directory.CreateDirectory(dir);
        int max = 0;
        foreach (var f in Directory.GetFiles(dir))
        {
            var mm = Regex.Match(Path.GetFileName(f), @"^(\d+)_");
            int k; if (mm.Success && int.TryParse(mm.Groups[1].Value, out k) && k > max) max = k;
        }
        // Lấy số lớn hơn giữa bộ đếm đã lưu và số lớn nhất còn trên đĩa, rồi tăng 1
        string day = d.ToString("yyyy-MM-dd");
        lock (db.Lock)
        {
            object o = db.Scalar("SELECT n FROM file_seq WHERE day=?", day);
            if (o != null && o != DBNull.Value && Convert.ToInt64(o) > max) max = (int)Convert.ToInt64(o);
            max++;
            db.Exec("INSERT OR REPLACE INTO file_seq(day,n) VALUES(?,?)", day, (long)max);
        }
        return Path.Combine(rel, max.ToString("00") + "_" + StoreName(name));
    }

    // Xóa thư mục ngày / năm nếu đã trống
    static void RemoveEmptyDirs(string file)
    {
        try
        {
            string d = Path.GetDirectoryName(file);
            string top = filesDir.TrimEnd('\\');
            while (d != null && d.Length > top.Length && d.StartsWith(top, StringComparison.OrdinalIgnoreCase)
                   && Directory.Exists(d) && !Directory.EnumerateFileSystemEntries(d).Any())
            {
                Directory.Delete(d);
                d = Path.GetDirectoryName(d);
            }
        }
        catch { }
    }

    // Chuyển các tệp kiểu cũ sang cấu trúc năm/ngày, đánh số theo thứ tự tải lên trong ngày.
    static void MigrateFileLayout()
    {
        lock (db.Lock)
        {
            var rows = db.Query("SELECT id,name,uploadedAt FROM files WHERE path IS NULL OR path='' ORDER BY uploadedAt, id");
            int moved = 0;
            foreach (var r in rows)
            {
                long id = Convert.ToInt64(r["id"]);
                string src = OldFilePath(id);
                if (!File.Exists(src)) continue;
                try
                {
                    DateTime d;
                    if (!DateTime.TryParseExact(S(r["uploadedAt"]), "yyyy-MM-dd HH:mm:ss", System.Globalization.CultureInfo.InvariantCulture,
                            System.Globalization.DateTimeStyles.None, out d)) d = File.GetLastWriteTime(src);
                    string rel = AllocRelPath(d, S(r["name"]));
                    File.Move(src, Path.Combine(filesDir, rel));
                    db.Exec("UPDATE files SET path=? WHERE id=?", rel, id);
                    moved++;
                }
                catch (Exception e) { Console.WriteLine("[" + LogNow() + "] Không chuyển được tệp " + src + ": " + e.Message); }
            }
            if (moved > 0) Console.WriteLine(" Đã sắp xếp " + moved + " tệp đính kèm cũ vào thư mục theo năm/ngày.");
        }
    }

    // Yêu cầu đến từ chính máy chủ (localhost hoặc địa chỉ IP của máy chủ)?
    // Khóa chức năng với máy trạm: chỉ cho phép khi trình duyệt chạy trên chính máy chủ
    static void RequireServerMachine(Req r)
    {
        if (!IsLocalRequest(r))
            throw new HttpError(403, "Chức năng Sao lưu và Khôi phục dữ liệu chỉ thực hiện được trên chính máy chủ (đăng nhập bằng tài khoản Quản trị viên tại máy chủ).");
    }

    static bool IsLocalRequest(Req r)
    {
        IPAddress a;
        if (!IPAddress.TryParse(r.Ip ?? "", out a)) return false;
        if (IPAddress.IsLoopback(a)) return true;
        try { return Dns.GetHostAddresses(Dns.GetHostName()).Any(x => x.Equals(a)); } catch { return false; }
    }

    // "Mở đường dẫn": trên máy chủ thì mở thư mục chứa tệp (chọn sẵn tệp); máy trạm thì trả về đường dẫn để hiển thị.
    static Resp OpenFileFolder(Req r, long id)
    {
        var rows = db.Query("SELECT id FROM files WHERE id=?", id);
        string path = FilePath(id);
        if (rows.Count == 0 || !File.Exists(path)) throw new HttpError(404, "Không tìm thấy tệp");
        bool opened = false;
        if (IsLocalRequest(r))
        {
            try { OpenExplorerOnTop(Path.GetDirectoryName(path), path); opened = true; }
            catch (Exception e) { Console.WriteLine("[" + LogNow() + "] Không mở được thư mục: " + e.Message); }
        }
        return J(new Dictionary<string, object> { { "path", path }, { "folder", Path.GetDirectoryName(path) }, { "opened", opened } });
    }

    // Giữ n ký tự cuối (còn phần mở rộng), không cắt đôi một ký tự 2 mã
    static string Duoi(string s, int n)
    {
        if (s.Length <= n) return s;
        s = s.Substring(s.Length - n);
        return char.IsLowSurrogate(s[0]) ? s.Substring(1) : s;
    }

    static string CleanName(string n)
    {
        // Không dùng Path.GetFileName: trên .NET Framework nó báo lỗi khi tên có " < > | (tệp từ máy không phải Windows)
        n = (n ?? "").Replace('/', '\\');
        n = n.Substring(n.LastIndexOf('\\') + 1);
        foreach (char c in Path.GetInvalidFileNameChars()) n = n.Replace(c, '_');
        n = Regex.Replace(n.Trim(), @"[\s.]+$", "");   // Windows tự bỏ dấu chấm / khoảng trắng cuối: "virus.exe." mở ra vẫn là virus.exe. Bỏ mọi loại khoảng trắng cùng lúc: gọi lại lần nữa không ra tên khác
        if (n.Length == 0) n = "tep-dinh-kem";
        return Duoi(n, 150);
    }

    // Tệp chạy được (mở nhầm là chạy chương trình): không nhận làm tệp đính kèm
    static readonly string[] DUOI_CAM = { ".exe", ".com", ".bat", ".cmd", ".msi", ".scr", ".pif", ".vbs", ".vbe", ".js", ".jse",
        ".wsf", ".wsh", ".ps1", ".hta", ".lnk", ".cpl", ".reg", ".jar", ".dll", ".msc", ".chm", ".application", ".msp",
        ".url", ".appref-ms", ".xll", ".msix", ".msixbundle", ".appx", ".appxbundle", ".appinstaller", ".scf", ".wsc", ".sct", ".mst", ".inf", ".settingcontent-ms", ".library-ms" };
    static long SaveFile(Dictionary<string, object> u, long docId, string soDen, string name, byte[] data, string ghiThem)
    {
        if (DUOI_CAM.Contains(Path.GetExtension(name).ToLowerInvariant()))
            throw new HttpError(400, "Không nhận tệp \"" + name + "\": tệp chương trình (" + Path.GetExtension(name).ToLowerInvariant() +
                ") có thể chứa mã độc. Hãy đính kèm tệp văn bản (PDF, Word, Excel, ảnh) hoặc nén vào tệp .zip.");
        if (data.Length > MAX_FILE) throw new HttpError(413, "Tệp \"" + name + "\" quá lớn (tối đa " + (MAX_FILE / 1024 / 1024) + " MB)");
        // Chỉ giữ khóa CSDL lúc cấp số thứ tự và lúc ghi dòng CSDL; ghi tệp (tới 100 MB) ra đĩa ngoài khóa
        // để các yêu cầu khác không phải chờ. Số thứ tự cấp xong là của riêng tệp này (bộ đếm file_seq chỉ tăng).
        DateTime now = DateTime.Now;
        string rel;
        lock (db.Lock) rel = AllocRelPath(now, name);
        string full = Path.Combine(filesDir, rel);
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(full));   // thư mục ngày có thể vừa bị dọn (xóa tệp cuối cùng trong ngày)
            File.WriteAllBytes(full, data);
            return db.Tran(() =>   // dòng tệp và nhật ký cùng có hoặc cùng không
            {
                if (db.Scalar("SELECT 1 FROM docs WHERE id=? AND xoaLuc IS NULL", docId) == null)
                    throw new HttpError(404, "Không tìm thấy văn bản (có thể vừa bị xóa)");
                long id = MaMoi("files");
                db.Exec("INSERT INTO files(id,docId,name,size,uploadedBy,uploadedAt,path) VALUES(?,?,?,?,?,?,?)",
                        id, docId, name, data.Length, u["username"], now.ToString("yyyy-MM-dd HH:mm:ss"), rel);
                Log(u, "Đính kèm", docId, "Số đến " + soDen + ": " + name + ghiThem);
                return id;
            });
        }
        catch
        {
            try { File.Delete(full); RemoveEmptyDirs(full); }
            catch (Exception e) { Log("Không xóa được tệp tải lên dở " + full + ": " + e.Message); }
            throw;
        }
    }

    static Resp Upload(Req r, Dictionary<string, object> u, long docId)
    {
        var d = db.Query("SELECT soDen,nam,doMat FROM docs WHERE id=?", docId);
        if (d.Count == 0) throw new HttpError(404, "Không tìm thấy văn bản");
        if (r.Body.Length == 0) throw new HttpError(400, "Tệp rỗng");
        string name = CleanName(r.Q("name"));
        string mat = S(d[0]["doMat"]); bool laMat = !MAT_THUONG.Contains(mat);
        if (laMat && r.Q("xacNhan") != "1") throw new HttpError(409, CanhBaoMat(mat));
        long fid = SaveFile(u, docId, d[0]["soDen"] + "/" + d[0]["nam"], name, r.Body, laMat ? " (độ mật: " + mat + "; đã xác nhận cảnh báo; Internet máy chủ: " + MangMay.Ten() + ")" : "");
        if (name.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase)) ThreadPool.QueueUserWorkItem(_ => DocChuTep());
        return J(new Dictionary<string, object> { { "id", fid }, { "name", name } });
    }

    static Resp Download(long id)
    {
        var rows = db.Query("SELECT * FROM files WHERE id=?", id);
        if (rows.Count == 0) throw new HttpError(404, "Không tìm thấy tệp");
        if (!File.Exists(FilePath(id))) throw new HttpError(404, "Tệp không còn trên máy chủ (có thể đã bị phần mềm diệt virus xóa). Hãy báo quản trị viên lấy lại từ bản sao lưu.");
        string name = (string)rows[0]["name"];
        string type = Mime(name);
        bool inline = type == "application/pdf" || type.StartsWith("image/") || type.StartsWith("text/plain");
        if (type == "image/svg+xml") { type = "application/octet-stream"; inline = false; }
        var res = new Resp { Luong = new FileStream(FilePath(id), FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete), Type = type };
        res.Headers.Add("Content-Disposition: " + (inline ? "inline" : "attachment") + "; filename*=UTF-8''" + Uri.EscapeDataString(name));
        return res;
    }

    static Resp DeleteFile(Dictionary<string, object> u, long id)
    {
        lock (db.Lock)
        {
            var rows = db.Query("SELECT f.*, d.soDen, d.nam FROM files f JOIN docs d ON d.id=f.docId WHERE f.id=?", id);
            if (rows.Count == 0) throw new HttpError(404, "Không tìm thấy tệp");
            var f = rows[0];
            if (((string)u["role"] == "canbo" || (string)u["role"] == "lanhdao") && (string)f["uploadedBy"] != (string)u["username"])
                throw new HttpError(403, "Bạn chỉ được xóa tệp do chính mình tải lên");
            string path = FilePath(id);   // lấy đường dẫn trước khi xóa dòng CSDL
            db.Exec("DELETE FROM files WHERE id=?", id);
            string loi = null;
            try { if (File.Exists(path)) File.Delete(path); RemoveEmptyDirs(path); }
            catch (Exception e)
            {
                // Tệp đang mở ở chương trình khác / không có quyền: tệp còn lại trên đĩa -> ghi rõ để quản trị viên xử lý
                loi = "Tệp vẫn còn trên máy chủ (" + path + ") vì không xóa được: " + e.Message;
                Log("Không xóa được tệp đính kèm " + path + ": " + e.Message);
            }
            Log(u, "Xóa tệp", f["docId"], "Số đến " + f["soDen"] + "/" + f["nam"] + ": " + f["name"] + (loi != null ? " – " + loi : ""));
            return J(new Dictionary<string, object> { { "ok", true }, { "canhBao", loi } });
        }
    }

    // ---------- Thông tin liên hệ (trang /lien-he/) ----------
    // Chỉ lưu các mục được phép sửa; mục "Hỗ trợ phần mềm" cố định trong trang, không lưu ở đây.
    static readonly Dictionary<string, string[]> CONTACT_FIELDS = new Dictionary<string, string[]> {
        { "coQuan", new[] { "ten", "diaChi", "dienThoai", "email" } },
        { "vanThu", new[] { "phuTrach", "dienThoai", "phong" } } };

    static Resp GetContact()
    {
        object v = db.Scalar("SELECT value FROM settings WHERE key='contact'");
        var res = new Resp();
        res.Body = Encoding.UTF8.GetBytes(v == null ? "{}" : (string)v);
        return res;
    }

    static Resp SaveContact(Req r, Dictionary<string, object> u)
    {
        var b = r.Json();
        var clean = new Dictionary<string, object>();
        foreach (var sec in CONTACT_FIELDS)
        {
            object o; b.TryGetValue(sec.Key, out o);
            var src = o as Dictionary<string, object>;
            var d = new Dictionary<string, object>();
            foreach (var k in sec.Value)
            {
                string val = src != null ? S(src, k).Trim() : "";
                d[k] = val.Length > 300 ? val.Substring(0, 300) : val;
            }
            clean[sec.Key] = d;
        }
        if (S((Dictionary<string, object>)clean["coQuan"], "ten").Length == 0) throw new HttpError(400, "Chưa nhập tên cơ quan, đơn vị");
        db.Exec("INSERT INTO settings(key,value) VALUES('contact',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", Json.Serialize(clean));
        Log(u, "Sửa thông tin liên hệ", null, "");
        return J(clean);
    }

    // ---------- Giao diện mặc định (Quản trị viên đặt cho toàn bộ phần mềm) ----------
    // Lưu {"s": {các lựa chọn}, "t": "mã lần sửa"}. Máy nào thấy "t" mới sẽ bỏ giao diện tự chỉnh và dùng mặc định mới
    // (xem www\assets\theme.js). Giá trị hợp lệ giữ giống OPTIONS trong theme.js.
    static readonly Dictionary<string, string[]> THEME_OPTIONS = new Dictionary<string, string[]> {
        { "mode", new[] { "light", "dark", "auto" } }, { "fs", new[] { "13", "14", "16", "18" } },
        { "width", new[] { "half", "none" } }, { "density", new[] { "compact", "normal", "relaxed" } },
        { "radius", new[] { "0", "6", "14" } }, { "header", new[] { "color", "light" } },
        { "sticky", new[] { "off", "on" } }, { "footer", new[] { "fixed", "static", "hidden" } },
        { "style", new[] { "classic", "modern", "bento" } } };

    static Resp GetTheme(Dictionary<string, object> u)
    {
        object v = db.Scalar("SELECT value FROM settings WHERE key='theme'");
        // Dữ liệu lưu bị hỏng thì coi như chưa đặt (không để lỗi 500 làm hỏng việc tải giao diện)
        Dictionary<string, object> res = null;
        try { if (v is string) res = Json.DeserializeObject((string)v) as Dictionary<string, object>; } catch { }
        if (res == null) res = new Dictionary<string, object>();
        res["dn"] = u != null;
        if (u != null)
        {
            res["uid"] = u["id"];
            object me = db.Scalar("SELECT theme FROM users WHERE id=?", u["id"]);
            try { res["me"] = me is string ? Json.DeserializeObject((string)me) : null; } catch { res["me"] = null; }
        }
        return J(res);
    }

    // Kiểm tra bộ giao diện gửi lên (dùng chung cho giao diện mặc định và giao diện cá nhân)
    static Dictionary<string, object> ThemeSettings(object o)
    {
        var src = o as Dictionary<string, object>;
        if (src == null) throw new HttpError(400, "Thiếu thông tin giao diện");
        var s = new Dictionary<string, object>();
        string pri = S(src, "pri").Trim().ToLowerInvariant();
        if (!Regex.IsMatch(pri, "^#[0-9a-f]{6}$")) throw new HttpError(400, "Màu chủ đạo không hợp lệ");
        s["pri"] = pri;
        foreach (var opt in THEME_OPTIONS)
        {
            string val = S(src, opt.Key);
            // Máy còn giao diện bản cũ (chưa Ctrl+F5) gửi độ rộng 1100 / 1500: quy đổi sang Hẹp / Vừa màn hình thay vì báo lỗi
            if (opt.Key == "width") val = val == "1100" ? "half" : val == "1500" ? "none" : val;
            if (opt.Key == "style" && val == "") continue;   // máy còn theme.js bản cũ (chưa có Kiểu giao diện): không lưu, dùng mặc định
            if (!opt.Value.Contains(val)) throw new HttpError(400, "Lựa chọn giao diện không hợp lệ: " + opt.Key);
            s[opt.Key] = val;
        }
        return s;
    }

    static Resp SaveTheme(Req r, Dictionary<string, object> u)
    {
        object o; r.Json().TryGetValue("s", out o);
        var s = ThemeSettings(o);
        var res = new Dictionary<string, object> { { "s", s },{ "t", DateTime.Now.ToString("yyyyMMddHHmmssfff") } };
        db.Exec("INSERT INTO settings(key,value) VALUES('theme',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", Json.Serialize(res));
        Log(u, "Sửa giao diện mặc định", null, string.Join(", ", s.Select(kv => kv.Key + "=" + kv.Value)));
        return J(res);
    }

    // Giao diện cá nhân {s, md}: md = mã giao diện mặc định lúc lưu (quản trị viên đổi mặc định thì giao diện cá nhân cũ hết hiệu lực).
    // s = null: bỏ giao diện cá nhân, về giao diện mặc định.
    static Resp SaveMyTheme(Req r, Dictionary<string, object> u)
    {
        var body = r.Json();
        object o; body.TryGetValue("s", out o);
        string val = null, detail = "Về giao diện mặc định";
        if (o != null)
        {
            var s = ThemeSettings(o);
            string md = S(body, "md").Trim();
            if (md.Length > 40) throw new HttpError(400, "Mã giao diện mặc định không hợp lệ");
            val = Json.Serialize(new Dictionary<string, object> { { "s", s }, { "md", md } });
            detail = string.Join(", ", s.Select(kv => kv.Key + "=" + kv.Value));
        }
        db.ExecPhu("UPDATE users SET theme=? WHERE id=?", val, u["id"]);
        Log(u, "Đổi giao diện cá nhân", null, detail);
        return J(new Dictionary<string, object> { { "ok", true } });
    }

    // ---------- Sao lưu ----------
    public static string WwwDir { get { return www; } }
    public static void Log(string s) { Console.WriteLine("[" + LogNow() + "] " + s); }

    // Tên tệp sao lưu: STT_Ban_sao_luu_vao_luc_HH-mm-ss_ngay_dd-MM-yyyy.db  (VD: 46_Ban_sao_luu_vao_luc_11-09-06_ngay_10-12-2026.db)
    // Tên kiểu trước: Sao_luu_HH-mm-ss_dd-MM-yyyy_STT.db (STT ở cuối) – vẫn được nhận, đánh số tiếp và dọn bình thường.
    // STT tăng mãi (1, 2, 3, ...): lưu ở backup\so_thu_tu.txt nên không bị đếm lại khi bản cũ bị xóa.
    // Tệp kiểu cũ ("sao_luu_van_ban_...", "vanban_yyyyMMdd_HHmmss.db") vẫn được tính khi đánh số và khi giữ 30 bản gần nhất
    // (tên tệp trên Windows không phân biệt hoa/thường nên mẫu "Sao_luu_*" khớp cả "sao_luu_van_ban_*").
    const string BACKUP_PREFIX = "Sao_luu_", BACKUP_MAU = "*_Ban_sao_luu_*.db";
    static IEnumerable<string> TepSaoLuu(string dir)
    {
        return Directory.GetFiles(dir, BACKUP_MAU).Concat(Directory.GetFiles(dir, BACKUP_PREFIX + "*.db"));
    }
    static readonly object backupLock = new object();

    // Lúc ghi tệp sao lưu; ghi ở tương lai (đồng hồ máy từng chạy nhanh) thì không tính là bản gần nhất, nếu không sẽ ngừng tự sao lưu
    static DateTime LucSaoLuu(string f) { var t = File.GetLastWriteTime(f); return t > DateTime.Now.AddMinutes(10) ? DateTime.MinValue : t; }

    static string[] BackupFiles()
    {
        return TepSaoLuu(backupDir).Concat(Directory.GetFiles(backupDir, "vanban_*.db"))
            .Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
    }

    static long NextBackupNo()
    {
        long n = 0;
        string counter = Path.Combine(backupDir, "so_thu_tu.txt");
        try { if (File.Exists(counter)) long.TryParse(File.ReadAllText(counter).Trim(), out n); } catch { }
        // phòng khi tệp đếm bị xóa: lấy số lớn nhất trong các tên tệp đang có
        foreach (var f in TepSaoLuu(backupDir))
        {
            string s = Path.GetFileNameWithoutExtension(f);
            int i = s.StartsWith(BACKUP_PREFIX, StringComparison.OrdinalIgnoreCase) ? s.LastIndexOf('_') + 1 : 0;   // kiểu cũ: STT ở cuối; kiểu mới: STT ở đầu
            int j = s.IndexOf('_', i); if (j < 0) j = s.Length;
            long k;
            if (long.TryParse(s.Substring(i, j - i), out k) && k > n) n = k;
        }
        n++;
        File.WriteAllText(counter, n.ToString());
        return n;
    }

    // Sao lưu CSDL rồi tệp đính kèm, nơi sao lưu thêm (ngoài backupLock: chép sang USB có thể mất nhiều phút)
    public static string Backup(string giu = null)
    {
        string name = null;
        try { return name = SaoLuuCsdl(giu); }
        finally   // CSDL sao lưu lỗi thì tệp đính kèm vẫn phải được chép
        {
            try { DongBoTep(); } catch (Exception e) { Log("Lỗi sao lưu tệp đính kèm: " + e.Message); }
            try { DongBoNoiThem(name); } catch (Exception e) { Log("Lỗi sao lưu thêm: " + e.Message); }
        }
    }

    // giu: tệp không được dọn khi giữ 30 bản gần nhất (bản sao lưu đang dùng để khôi phục)
    public static string SaoLuuCsdl(string giu = null)
    {
        lock (backupLock)
        {
            DateTime now = DateTime.Now;
            string name = NextBackupNo() + "_Ban_sao_luu_vao_luc_" + now.ToString("HH-mm-ss") + "_ngay_" + now.ToString("dd-MM-yyyy") + ".db";
            string moi = Path.Combine(backupDir, name);
            // Ghi vào tệp tạm, kiểm tra đạt mới đổi tên: ổ đầy / mất điện giữa chừng không để lại bản hỏng mang tên bản sao lưu
            foreach (var f in Directory.GetFiles(backupDir, "*.db.dang-chep")) try { File.Delete(f); } catch { }
            string tam = moi + ".dang-chep";
            Dictionary<string, object> kt;
            try { db.Exec("VACUUM INTO ?", tam); kt = KiemTraBan(tam); if ((bool)kt["ok"]) File.Move(tam, moi); }
            catch { try { File.Delete(tam); } catch { } throw; }
            if (!(bool)kt["ok"])
            {
                try { File.Delete(tam); } catch { }
                throw new Exception("Bản sao lưu vừa tạo không đạt khi kiểm tra (" + kt["loi"] + "), đã bỏ bản lỗi; các bản sao lưu cũ vẫn giữ nguyên.");
            }
            string giuFull = giu == null ? null : Path.GetFullPath(giu);
            // Bản vừa tạo luôn được giữ (đồng hồ máy chạy chậm: các bản cũ có giờ mới hơn)
            var old = BackupFiles().Where(f => f != moi && (giuFull == null || !string.Equals(Path.GetFullPath(f), giuFull, StringComparison.OrdinalIgnoreCase)))
                .OrderByDescending(f => File.GetLastWriteTime(f)).Skip(29);
            foreach (var f in old) try { File.Delete(f); } catch { }
            saoLuuLoi = null;   // vừa có bản sao lưu đạt (tự động hoặc bấm tay): bỏ cảnh báo lỗi sao lưu tự động cũ
            return name;
        }
    }

    // ---------- Kiểm tra bản sao lưu ----------
    // Mở bản sao lưu chỉ đọc, chạy PRAGMA quick_check, đếm văn bản / tài khoản / tệp đính kèm.
    static Dictionary<string, object> KiemTraBan(string file)
    {
        Db b = null;
        try
        {
            b = Db.OpenReadOnly(file);
            string qc = Convert.ToString(b.Scalar("PRAGMA quick_check"));
            if (qc != "ok") throw new Exception(qc);
            return new Dictionary<string, object> { { "ok", true },
                { "soVB", Convert.ToInt64(b.Scalar("SELECT count(*) FROM docs")) },
                { "soTK", Convert.ToInt64(b.Scalar("SELECT count(*) FROM users")) },
                { "soTep", Convert.ToInt64(b.Scalar("SELECT count(*) FROM files")) } };
        }
        catch (Exception e) { return new Dictionary<string, object> { { "ok", false }, { "loi", "tệp bị hỏng hoặc không đọc được (" + e.Message + ")" } }; }
        finally { if (b != null) b.Close(); }
    }

    static readonly object ktLock = new object();
    static long phienKhoiPhuc = DateTime.Now.Ticks;   // đổi khi khởi động / khôi phục dữ liệu (một phần của ETag /api/docs)
    static string ktKhoa; static Dictionary<string, object> ktKetQua;   // kết quả kiểm tra bản mới nhất (theo tên + giờ ghi tệp)
    static Dictionary<string, object> KiemTraBanMoiNhat()
    {
        var f = BackupFiles().OrderByDescending(LucSaoLuu).Select(x => new FileInfo(x)).FirstOrDefault();
        if (f == null) return null;
        string khoa = f.Name + "|" + f.LastWriteTimeUtc.Ticks + "|" + f.Length;
        Dictionary<string, object> res;
        lock (ktLock)
        {
            if (khoa != ktKhoa)
            {
                var kq = KiemTraBan(f.FullName);
                kq["ten"] = f.Name;
                ktKetQua = kq; ktKhoa = khoa;
            }
            res = new Dictionary<string, object>(ktKetQua);
        }
        // So với dữ liệu hiện tại để biết đã có thay đổi sau lần sao lưu này chưa
        try { res["hienVB"] = Convert.ToInt64(db.Scalar("SELECT count(*) FROM docs")); res["hienTep"] = Convert.ToInt64(db.Scalar("SELECT count(*) FROM files")); } catch { }
        return res;
    }

    // ---------- Sao lưu tệp đính kèm ----------
    // data\files được chép sang data\backup\Tep_dinh_kem (giữ nguyên cấu trúc năm\ngày). Chỉ chép tệp mới hoặc đã đổi
    // (khác dung lượng / mới hơn), nên chạy lại nhiều lần vẫn nhanh. Tệp đã xóa trong phần mềm KHÔNG bị xóa khỏi bản sao lưu
    // (lấy lại được nếu xóa nhầm).
    const string TEP_BACKUP = "Tep_dinh_kem";
    const string NOI_THEM_THU_MUC = "QLVB_Sao_luu";
    static readonly object tepLock = new object();
    static DateTime tepLuc = DateTime.MinValue; static int tepChep, tepLoi, tepThieu;
    static DateTime themLuc = DateTime.MinValue; static string themLoi; static bool themDangChep;

    // Chép các tệp mới / đã đổi từ nguon sang dich; trả về {số tệp đã chép, số tệp lỗi}. Phần mềm không bao giờ sửa tệp đính kèm:
    // tệp gốc khác bản sao là do bị sửa / hỏng ngoài phần mềm, nên giữ cả bản sao cũ (<tên>.cu-<ngày giờ>)
    static int[] ChepMoi(string nguon, string dich)
    {
        int chep = 0, loi = 0;
        if (!Directory.Exists(nguon)) return new[] { 0, 0 };
        foreach (var f in Directory.GetFiles(nguon, "*", SearchOption.AllDirectories))
        {
            string d = Path.Combine(dich, f.Substring(nguon.Length).TrimStart('\\'));
            try
            {
                var fi = new FileInfo(f); var di = new FileInfo(d);
                if (di.Exists && di.Length == fi.Length && di.LastWriteTimeUtc.AddSeconds(2) >= fi.LastWriteTimeUtc) continue;   // USB FAT / exFAT ghi giờ thô hơn ổ cứng, lệch tới 2 giây
                if (di.Exists && di.Length == fi.Length && CapNhat.Bam(f) == CapNhat.Bam(d)) { File.SetLastWriteTimeUtc(d, fi.LastWriteTimeUtc); continue; }   // chỉ đổi giờ (chép sang máy khác…)
                Directory.CreateDirectory(Path.GetDirectoryName(d));
                string tam = d + ".dang-chep";   // chép vào tệp tạm rồi đổi tên: mất điện giữa chừng không để lại tệp hỏng mang tên thật
                File.Copy(f, tam, true);
                File.SetLastWriteTimeUtc(tam, fi.LastWriteTimeUtc);
                if (di.Exists)
                {
                    string cu = d + ".cu-" + DateTime.Now.ToString("yyMMddHHmmss"); File.Move(d, cu);
                    Log("Tệp đính kèm " + f + " đã bị thay đổi ngoài phần mềm; bản sao lưu trước đó giữ ở " + cu);
                }
                File.Move(tam, d);
                chep++;
            }
            catch (Exception e)
            {
                loi++; Log("Không sao lưu được tệp " + f + ": " + e.Message);
                try { File.Delete(d + ".dang-chep"); } catch { }
            }
        }
        return new[] { chep, loi };
    }

    public static void DongBoTep()
    {
        lock (tepLock)
        {
            var k = ChepMoi(filesDir, Path.Combine(backupDir, TEP_BACKUP));
            tepLuc = DateTime.Now; tepChep = k[0]; tepLoi = k[1];
            if (k[0] > 0) Log("Đã sao lưu " + k[0] + " tệp đính kèm mới" + (k[1] > 0 ? " (" + k[1] + " tệp lỗi)" : ""));
            DemTepThieu();
        }
    }

    // Tệp còn ghi trong CSDL nhưng không còn trên đĩa (phần mềm diệt virus hoặc ai đó xóa trong data\files). Có thêm tệp thiếu thì ghi tên vào nhật ký
    static int DemTepThieu()
    {
        var ds = db.Query("SELECT f.id, f.path, f.name, d.soDen, d.nam FROM files f JOIN docs d ON d.id=f.docId ORDER BY f.id")
            .Where(f => !(S(f["path"]) != "" && File.Exists(Path.Combine(filesDir, S(f["path"])))) && !File.Exists(OldFilePath((long)f["id"]))).ToList();
        if (ds.Count > tepThieu) Log("Có " + ds.Count + " tệp đính kèm không còn trong data\\files: " +
            string.Join("; ", ds.Take(20).Select(f => "số đến " + f["soDen"] + "/" + f["nam"] + " \"" + f["name"] + "\" (" + f["path"] + ")")) + (ds.Count > 20 ? "; …" : ""));
        return tepThieu = ds.Count;
    }

    static Dictionary<string, object> TinhTrangTep()
    {
        string d = Path.Combine(backupDir, TEP_BACKUP);
        // Đếm theo từng tệp đang có (đã có bản sao cùng dung lượng), không so tổng số: thư mục sao lưu còn giữ cả tệp đã xóa
        var dsGoc = Directory.Exists(filesDir) ? Directory.GetFiles(filesDir, "*", SearchOption.AllDirectories) : new string[0];
        int goc = dsGoc.Length;
        int soTep = dsGoc.Count(f => { var b = new FileInfo(Path.Combine(d, f.Substring(filesDir.Length).TrimStart('\\'))); return b.Exists && b.Length == new FileInfo(f).Length; });
        return new Dictionary<string, object> { { "dir", d }, { "soTep", soTep }, { "goc", goc },
            { "luc", tepLuc == DateTime.MinValue ? null : tepLuc.ToString("dd/MM/yyyy HH:mm:ss") }, { "chep", tepChep }, { "loi", tepLoi }, { "thieu", DemTepThieu() } };
    }

    // Sau khi khôi phục CSDL: tệp đính kèm mà bản sao lưu còn ghi nhưng đã bị xóa khỏi data\files thì lấy lại từ
    // backup\Tep_dinh_kem (hoặc nơi sao lưu thêm). Trả về {số tệp lấy lại được, số tệp vẫn thiếu}.
    static int[] KhoiPhucTep()
    {
        int lay = 0, thieu = 0;
        string goc = Path.GetFullPath(filesDir).TrimEnd('\\') + "\\", them = NoiThem();
        var nguon = new List<string> { Path.Combine(backupDir, TEP_BACKUP) };
        if (them != null) nguon.Add(Path.Combine(them, NOI_THEM_THU_MUC, TEP_BACKUP));
        thieu += TimDuongDanTep(nguon);
        foreach (var row in db.Query("SELECT path FROM files WHERE IFNULL(path,'')<>''"))
        {
            string rel = S(row["path"]), dich;
            try { dich = Path.GetFullPath(Path.Combine(filesDir, rel)); } catch { continue; }
            if (!dich.StartsWith(goc, StringComparison.OrdinalIgnoreCase) || File.Exists(dich)) continue;   // đường dẫn lạ / tệp vẫn còn
            string tu = nguon.Select(n => Path.Combine(n, rel)).FirstOrDefault(File.Exists);
            if (tu == null) { thieu++; continue; }
            try { Directory.CreateDirectory(Path.GetDirectoryName(dich)); File.Copy(tu, dich); lay++; }
            catch (Exception e) { thieu++; Log("Không lấy lại được tệp " + rel + ": " + e.Message); }
        }
        return new[] { lay, thieu };
    }

    // Bản sao lưu rất cũ chưa ghi đường dẫn tệp, trong khi tệp đã được chuyển vào <năm>\<ngày>\<STT>_<tên>: tìm lại theo ngày tải lên + tên + dung lượng,
    // cùng ngày cùng tên thì ghép theo thứ tự tải lên. Số tệp tìm thấy khác số dòng cần tìm: không đoán, tính là thiếu. Trả về số tệp thiếu.
    static int TimDuongDanTep(List<string> nguon)
    {
        int thieu = 0;
        var daDung = new HashSet<string>(db.Query("SELECT path FROM files WHERE IFNULL(path,'')<>''").Select(r => S(r["path"])), StringComparer.OrdinalIgnoreCase);
        var can = db.Query("SELECT id,name,size,uploadedAt FROM files WHERE IFNULL(path,'')='' ORDER BY uploadedAt, id").Where(r => !File.Exists(OldFilePath((long)r["id"])));
        foreach (var g in can.GroupBy(r => new { ngay = S(r["uploadedAt"]).Split(' ')[0], ten = StoreName(S(r["name"])), dl = S(r["size"]) }).ToList())
        {
            var ung = new List<string>();
            DateTime d;
            if (DateTime.TryParseExact(g.Key.ngay, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out d))
            {
                string rel = Path.Combine(d.ToString("yyyy"), d.ToString("dd-MM-yyyy"));
                ung = new[] { filesDir }.Concat(nguon).Select(n => Path.Combine(n, rel)).Where(Directory.Exists).SelectMany(Directory.GetFiles)
                    .Where(f => { var m = Regex.Match(Path.GetFileName(f), @"^\d{1,9}_(.+)$"); return m.Success && string.Equals(Duoi(m.Groups[1].Value, 100), g.Key.ten, StringComparison.OrdinalIgnoreCase) && S(new FileInfo(f).Length) == g.Key.dl; })
                    .Select(f => Path.Combine(rel, Path.GetFileName(f))).Distinct(StringComparer.OrdinalIgnoreCase).Where(f => !daDung.Contains(f))
                    .OrderBy(f => int.Parse(Path.GetFileName(f).Split('_')[0])).ToList();
            }
            var ds = g.ToList();
            if (ung.Count != ds.Count) { thieu += ds.Count; Log("Không xác định được tệp đính kèm \"" + S(ds[0]["name"]) + "\" tải lên ngày " + g.Key.ngay + " (cần " + ds.Count + ", tìm thấy " + ung.Count + ")"); continue; }
            for (int i = 0; i < ds.Count; i++) db.Exec("UPDATE files SET path=? WHERE id=?", ung[i], ds[i]["id"]);
        }
        return thieu;
    }

    // ---------- Nơi sao lưu thêm (ổ khác / USB) ----------
    // Đường dẫn lưu ở data\sao-luu-them.txt (không lưu trong CSDL để khôi phục bản cũ không làm mất / đổi lựa chọn này).
    // Mỗi lần sao lưu: chép bản CSDL vừa tạo (giữ 30 bản) và tệp đính kèm mới sang <thư mục chọn>\QLVB_Sao_luu.
    static string NoiThemFile() { return Path.Combine(Path.GetDirectoryName(backupDir), "sao-luu-them.txt"); }
    static string NoiThem()
    {
        try { string p = File.Exists(NoiThemFile()) ? File.ReadAllText(NoiThemFile(), Encoding.UTF8).Trim() : ""; return p.Length > 0 ? p : null; }
        catch { return null; }
    }

    static string DatNoiThem(string p)
    {
        string full;
        try { full = Path.GetFullPath(p.Trim()); } catch { throw new HttpError(400, "Đường dẫn thư mục không hợp lệ"); }
        if (!Path.IsPathRooted(p.Trim()) || full.StartsWith("\\\\")) throw new HttpError(400, "Hãy chọn một thư mục trên ổ đĩa của máy chủ (VD: D:\\ hoặc ổ USB)");
        if (!Directory.Exists(full)) throw new HttpError(400, "Không tìm thấy thư mục: " + full);
        string goc = Path.GetFullPath(root).TrimEnd('\\') + "\\";
        if ((full.TrimEnd('\\') + "\\").StartsWith(goc, StringComparison.OrdinalIgnoreCase))
            throw new HttpError(400, "Không chọn thư mục nằm trong thư mục phần mềm. Hãy chọn ổ đĩa khác hoặc ổ USB để phòng khi hỏng ổ cứng.");
        string dich = Path.Combine(full, NOI_THEM_THU_MUC);
        try
        {
            Directory.CreateDirectory(dich);
            string thu = Path.Combine(dich, "kiem-tra-ghi.tmp"); File.WriteAllText(thu, "ok"); File.Delete(thu);
        }
        catch (Exception e) { throw new HttpError(400, "Không ghi được vào thư mục " + full + ": " + e.Message); }
        File.WriteAllText(NoiThemFile(), full, Encoding.UTF8);
        themLoi = null; themLuc = DateTime.MinValue;
        return dich;
    }

    // banMoi: tên bản CSDL vừa sao lưu (null = chép bản mới nhất đang có)
    public static void DongBoNoiThem(string banMoi)
    {
        string p = NoiThem();
        if (p == null) return;
        lock (tepLock)
        {
            themDangChep = true;
            try
            {
                if (!Directory.Exists(p)) throw new Exception("Không thấy thư mục " + p + " (ổ USB chưa cắm hoặc ổ đĩa không còn?)");
                string dich = Path.Combine(p, NOI_THEM_THU_MUC);
                Directory.CreateDirectory(dich);
                if (banMoi == null) banMoi = BackupFiles().OrderByDescending(LucSaoLuu).Select(Path.GetFileName).FirstOrDefault();
                if (banMoi != null && !File.Exists(Path.Combine(dich, banMoi)))
                {
                    string tam = Path.Combine(dich, banMoi + ".dang-chep");
                    try { File.Copy(Path.Combine(backupDir, banMoi), tam, true); }
                    catch { try { File.Delete(tam); } catch { } throw; }
                    if (new FileInfo(tam).Length != new FileInfo(Path.Combine(backupDir, banMoi)).Length)
                    { File.Delete(tam); throw new Exception("Bản chép sang " + dich + " không đủ dung lượng (ổ đầy?)"); }
                    File.Move(tam, Path.Combine(dich, banMoi));
                }
                foreach (var f in TepSaoLuu(dich).Where(f => Path.GetFileName(f) != banMoi).OrderByDescending(File.GetLastWriteTime).Skip(29))
                    try { File.Delete(f); } catch { }
                var k = ChepMoi(filesDir, Path.Combine(dich, TEP_BACKUP));
                themLoi = k[1] > 0 ? k[1] + " tệp đính kèm không chép được (xem nhật ký máy chủ)" : null;
                if (k[0] > 0) Log("Đã chép " + k[0] + " tệp đính kèm sang nơi sao lưu thêm " + dich);
            }
            catch (Exception e) { themLoi = LoiRo(e) ?? e.Message; throw; }
            finally { themLuc = DateTime.Now; themDangChep = false; }
        }
    }

    // Cảnh báo cho quản trị viên trên trang chủ: quá 48 giờ chưa có bản sao lưu mới, sao lưu tự động lỗi, nơi sao lưu thêm lỗi
    static string saoLuuLoi;
    static List<string> CanhBaoSaoLuu()
    {
        var ds = new List<string>();
        try
        {
            var moi = BackupFiles().Select(LucSaoLuu).DefaultIfEmpty(DateTime.MinValue).Max();
            if (moi == DateTime.MinValue) ds.Add("Chưa có bản sao lưu dữ liệu nào.");
            else if ((DateTime.Now - moi).TotalHours > 48) ds.Add("Đã " + (int)(DateTime.Now - moi).TotalDays + " ngày chưa có bản sao lưu mới (bản gần nhất lúc " + moi.ToString("HH:mm dd/MM/yyyy") + ").");
        }
        catch (Exception e) { ds.Add("Không đọc được thư mục sao lưu: " + e.Message); }
        if (saoLuuLoi != null) ds.Add("Sao lưu tự động bị lỗi: " + saoLuuLoi);
        if (NoiThem() != null && themLoi != null) ds.Add("Nơi sao lưu thêm bị lỗi: " + themLoi);
        if (tepThieu > 0) ds.Add(tepThieu + " tệp đính kèm không còn trên máy chủ (có thể đã bị phần mềm diệt virus xóa). Tên tệp ghi trong nhật ký máy chủ; cách lấy lại: HUONG-DAN.txt, mục 7.");
        return ds;
    }

    static Dictionary<string, object> TinhTrangNoiThem()
    {
        string p = NoiThem();
        return new Dictionary<string, object> { { "path", p == null ? null : Path.Combine(p, NOI_THEM_THU_MUC) },
            { "coSan", p != null && Directory.Exists(p) }, { "dangChep", themDangChep },
            { "luc", themLuc == DateTime.MinValue ? null : themLuc.ToString("dd/MM/yyyy HH:mm:ss") }, { "loi", themLoi } };
    }

    // ---- Đưa cửa sổ lên trên cùng (Windows chặn tiến trình nền tự giành tiêu điểm nên phải "mượn" luồng đang có tiêu điểm) ----
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr pid);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string title);

    static void ForceTopMost(IntPtr h, bool focus)
    {
        if (h == IntPtr.Zero) return;
        SetWindowPos(h, new IntPtr(-1) /* HWND_TOPMOST */, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040 /* NOSIZE|NOMOVE|SHOWWINDOW */);
        if (!focus || GetForegroundWindow() == h) return;
        uint fg = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero), me = GetCurrentThreadId();
        if (fg != me) AttachThreadInput(me, fg, true);
        BringWindowToTop(h); SetForegroundWindow(h);
        if (fg != me) AttachThreadInput(me, fg, false);
    }

    // ---- Mở thư mục bằng File Explorer và đưa cửa sổ đó lên TRÊN CÙNG các cửa sổ khác ----
    // Máy chủ là tiến trình nền nên Windows mặc định để Explorer nằm sau trình duyệt: chờ cửa sổ Explorer của đúng
    // thư mục xuất hiện (tìm qua Shell.Application) rồi đưa lên trước và giành tiêu điểm.
    // selectFile != null: mở thư mục chứa tệp và chọn sẵn tệp đó.
    // ---------- Xếp tệp mới nhất lên đầu (cửa sổ Explorer / hộp thoại chọn tệp) ----------
    // Đặt ShellFolderView.SortColumns = "Ngày sửa đổi giảm dần" qua đối tượng tự động hóa của khung xem thư mục.
    const string SAP_MOI_NHAT = "prop:-System.DateModified;";
    static bool SapMoiNhat(object folderView)
    {
        if (folderView == null) return false;
        try { folderView.GetType().InvokeMember("SortColumns", System.Reflection.BindingFlags.SetProperty, null, folderView, new object[] { SAP_MOI_NHAT }); return true; }
        catch { return false; }
        finally { Marshal.ReleaseComObject(folderView); }
    }

    // Cửa sổ Explorer có HWND h: lấy Document (ShellFolderView) qua Shell.Application
    static bool SapMoiNhatExplorer(IntPtr h)
    {
        object shell = null;
        try
        {
            Type st = Type.GetTypeFromProgID("Shell.Application");
            shell = Activator.CreateInstance(st);
            object wins = st.InvokeMember("Windows", System.Reflection.BindingFlags.InvokeMethod, null, shell, null);
            foreach (object w in (System.Collections.IEnumerable)wins)
            {
                try
                {
                    Type wt = w.GetType();
                    if (Convert.ToInt64(wt.InvokeMember("HWND", System.Reflection.BindingFlags.GetProperty, null, w, null)) != h.ToInt64()) continue;
                    return SapMoiNhat(wt.InvokeMember("Document", System.Reflection.BindingFlags.GetProperty, null, w, null));
                }
                catch { }
                finally { Marshal.ReleaseComObject(w); }
            }
        }
        catch { }
        finally { if (shell != null) Marshal.ReleaseComObject(shell); }
        return false;
    }

    // Hộp thoại chọn tệp (cùng tiến trình): WM_GETISHELLBROWSER -> IShellBrowser -> khung xem hiện tại -> ShellFolderView
    [ComImport, Guid("000214E2-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellBrowserVB
    {
        void GetWindow(); void ContextSensitiveHelp(); void InsertMenusSB(); void SetMenuSB(); void RemoveMenusSB();
        void SetStatusTextSB(); void EnableModelessSB(); void TranslateAcceleratorSB(); void BrowseObject();
        void GetViewStateStream(); void GetControlWindow(); void SendControlMsg();
        [PreserveSig] int QueryActiveShellView([MarshalAs(UnmanagedType.Interface)] out IShellViewVB view);
    }
    [ComImport, Guid("000214E3-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellViewVB
    {
        void GetWindow(); void ContextSensitiveHelp(); void TranslateAccelerator(); void EnableModeless(); void UIActivate();
        void Refresh(); void CreateViewWindow(); void DestroyViewWindow(); void GetCurrentInfo(); void AddPropertySheetPages();
        void SaveViewState(); void SelectItem();
        [PreserveSig] int GetItemObject(uint uItem, [In] ref Guid riid, [MarshalAs(UnmanagedType.IDispatch)] out object ppv);
    }
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, int m, IntPtr w, IntPtr l);
    // Trả về khóa của khung xem hiện tại (đổi khi người dùng sang thư mục khác) – null nếu chưa lấy được
    static string SapMoiNhatHopThoai(IntPtr dlg, string daXep)
    {
        try
        {
            IntPtr pb = SendMessage(dlg, 0x0400 + 7 /* WM_GETISHELLBROWSER */, IntPtr.Zero, IntPtr.Zero);
            if (pb == IntPtr.Zero) return daXep;
            var sb = (IShellBrowserVB)Marshal.GetObjectForIUnknown(pb);
            IShellViewVB v;
            if (sb.QueryActiveShellView(out v) != 0 || v == null) return daXep;
            IntPtr pv = Marshal.GetIUnknownForObject(v);
            string khoa = pv.ToString(); Marshal.Release(pv);
            if (khoa != daXep)
            {
                Guid iid = new Guid("00020400-0000-0000-C000-000000000046");   // IDispatch
                object fv;
                if (v.GetItemObject(0 /* SVGIO_BACKGROUND */, ref iid, out fv) == 0 && SapMoiNhat(fv)) daXep = khoa;
            }
            Marshal.ReleaseComObject(v);
        }
        catch { }
        return daXep;
    }

    static void OpenExplorerOnTop(string folder, string selectFile, bool moiNhatTruoc = false)
    {
        var before = ExplorerWindowsOf(folder);
        System.Diagnostics.Process.Start("explorer.exe", selectFile != null ? "/select,\"" + selectFile + "\"" : "\"" + folder + "\"");
        var t = new Thread(() =>
        {
            try
            {
                IntPtr h = IntPtr.Zero;
                for (int i = 0; i < 40 && h == IntPtr.Zero; i++)     // chờ tối đa ~6 giây
                {
                    Thread.Sleep(150);
                    var now = ExplorerWindowsOf(folder);
                    h = now.FirstOrDefault(x => !before.Contains(x));
                    if (h == IntPtr.Zero && i >= 6 && now.Count > 0) h = now[0];   // Explorer dùng lại cửa sổ đã mở sẵn
                }
                if (h == IntPtr.Zero) return;
                if (moiNhatTruoc) for (int i = 0; i < 10 && !SapMoiNhatExplorer(h); i++) Thread.Sleep(200);   // khung xem có thể chưa nạp xong
                ForceTopMost(h, true);
                Thread.Sleep(300);
                // Bỏ trạng thái "luôn trên cùng" để người dùng vẫn chuyển qua lại cửa sổ khác bình thường
                SetWindowPos(h, new IntPtr(-2) /* HWND_NOTOPMOST */, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010 /* NOSIZE|NOMOVE|NOACTIVATE */);
            }
            catch (Exception e) { Console.WriteLine("[" + LogNow() + "] Không đưa được cửa sổ Explorer lên trên: " + e.Message); }
        });
        t.IsBackground = true; t.SetApartmentState(ApartmentState.STA); t.Start();
    }

    // Các cửa sổ File Explorer đang mở đúng thư mục `folder`
    static List<IntPtr> ExplorerWindowsOf(string folder)
    {
        var res = new List<IntPtr>();
        object shell = null;
        try
        {
            string want = Path.GetFullPath(folder).TrimEnd('\\');
            Type st = Type.GetTypeFromProgID("Shell.Application");
            shell = Activator.CreateInstance(st);
            object wins = st.InvokeMember("Windows", System.Reflection.BindingFlags.InvokeMethod, null, shell, null);
            foreach (object w in (System.Collections.IEnumerable)wins)
            {
                try
                {
                    Type wt = w.GetType();
                    string url = wt.InvokeMember("LocationURL", System.Reflection.BindingFlags.GetProperty, null, w, null) as string;
                    if (string.IsNullOrEmpty(url) || !url.StartsWith("file:", StringComparison.OrdinalIgnoreCase)) continue;
                    string p = new Uri(url).LocalPath.TrimEnd('\\');
                    if (!string.Equals(p, want, StringComparison.OrdinalIgnoreCase)) continue;
                    long hwnd = Convert.ToInt64(wt.InvokeMember("HWND", System.Reflection.BindingFlags.GetProperty, null, w, null));
                    res.Add(new IntPtr(hwnd));
                }
                catch { }
                finally { Marshal.ReleaseComObject(w); }
            }
        }
        catch { }
        finally { if (shell != null) Marshal.ReleaseComObject(shell); }
        return res;
    }

    // Mở hộp thoại chọn tệp của Windows (trên màn hình máy chủ), trỏ vào data\backup, LUÔN NẰM TRÊN CÙNG các ứng dụng khác.
    // Trả về đường dẫn hoặc null nếu bấm Hủy.
    const string PICK_TITLE = "Chọn bản sao lưu để khôi phục – Quản lý văn bản";
    static string PickBackupFile()
    {
        string result = null;
        Exception err = null;
        var t = new Thread(() =>
        {
            try
            {
                using (var owner = new System.Windows.Forms.Form())
                using (var dlg = new System.Windows.Forms.OpenFileDialog())
                {
                    owner.TopMost = true; owner.ShowInTaskbar = false;
                    owner.StartPosition = System.Windows.Forms.FormStartPosition.CenterScreen;
                    owner.Size = new System.Drawing.Size(1, 1); owner.Opacity = 0;
                    owner.Show(); ForceTopMost(owner.Handle, true);
                    // Trong lúc hộp thoại mở: liên tục giữ nó ở trên cùng (lần đầu thì giành luôn tiêu điểm)
                    int lan = 0;
                    var keep = new System.Windows.Forms.Timer(); keep.Interval = 250;
                    string daXep = null;   // xếp mới nhất lên đầu mỗi khi sang thư mục khác (người dùng tự đổi cách xếp thì giữ nguyên)
                    keep.Tick += (s, e) => { var h = FindWindow("#32770", PICK_TITLE); if (h != IntPtr.Zero) { ForceTopMost(h, lan++ < 4); daXep = SapMoiNhatHopThoai(h, daXep); } };
                    keep.Start();
                    dlg.Title = PICK_TITLE;
                    dlg.InitialDirectory = backupDir;
                    dlg.Filter = "Bản sao lưu CSDL (*.db)|*.db|Tất cả tệp (*.*)|*.*";
                    dlg.RestoreDirectory = true;
                    if (dlg.ShowDialog(owner) == System.Windows.Forms.DialogResult.OK) result = dlg.FileName;
                    keep.Stop(); keep.Dispose();
                }
            }
            catch (Exception e) { err = e; }
        });
        t.SetApartmentState(ApartmentState.STA);
        t.Start(); t.Join();
        if (err != null) throw new HttpError(500, "Không mở được cửa sổ chọn tệp: " + err.Message);
        return result;
    }

    static string PickFolder()
    {
        string result = null; Exception err = null;
        var t = new Thread(() =>
        {
            try
            {
                using (var owner = new System.Windows.Forms.Form())
                using (var dlg = new System.Windows.Forms.FolderBrowserDialog())
                {
                    owner.TopMost = true; owner.ShowInTaskbar = false;
                    owner.StartPosition = System.Windows.Forms.FormStartPosition.CenterScreen;
                    owner.Size = new System.Drawing.Size(1, 1); owner.Opacity = 0;
                    owner.Show(); ForceTopMost(owner.Handle, true);
                    dlg.Description = "Chọn nơi sao lưu thêm (nên chọn ổ đĩa khác hoặc ổ USB). Phần mềm sẽ tạo thư mục " + NOI_THEM_THU_MUC + " trong thư mục bạn chọn.";
                    dlg.ShowNewFolderButton = true;
                    string cu = NoiThem(); if (cu != null && Directory.Exists(cu)) dlg.SelectedPath = cu;
                    if (dlg.ShowDialog(owner) == System.Windows.Forms.DialogResult.OK) result = dlg.SelectedPath;
                }
            }
            catch (Exception e) { err = e; }
        });
        t.SetApartmentState(ApartmentState.STA);
        t.Start(); t.Join();
        if (err != null) throw new HttpError(500, "Không mở được cửa sổ chọn thư mục: " + err.Message);
        return result;
    }

    // Khôi phục: body {name} = tệp trong data\backup; hoặc {path} = tệp chọn bằng cửa sổ Windows (chỉ trên máy chủ).
    // Trước khi ghi đè luôn tự sao lưu dữ liệu hiện tại; sau khi khôi phục mọi người phải đăng nhập lại.
    static Resp Restore(Req r, Dictionary<string, object> u)
    {
        var b = r.Json();
        string name = S(b, "name"), path = S(b, "path");
        string file;
        if (path.Length > 0)
        {
            if (!IsLocalRequest(r)) throw new HttpError(403, "Chỉ chọn tệp theo đường dẫn khi thao tác trên chính máy chủ");
            try { file = Path.GetFullPath(path); }
            catch { throw new HttpError(400, "Đường dẫn tệp sao lưu không hợp lệ"); }
        }
        else
        {
            if (name.Length == 0 || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || name == "." || name == "..")
                throw new HttpError(400, "Chưa chọn bản sao lưu");
            file = Path.Combine(backupDir, name);
        }
        if (!File.Exists(file)) throw new HttpError(404, "Không tìm thấy tệp: " + Path.GetFileName(file));
        string live = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(backupDir), "vanban.db"));
        if (string.Equals(file, live, StringComparison.OrdinalIgnoreCase)) throw new HttpError(400, "Không thể khôi phục từ chính tệp dữ liệu đang dùng");

        // Kiểm tra đúng là CSDL của phần mềm này
        byte[] head = new byte[16];
        using (var fs = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite)) fs.Read(head, 0, 16);
        if (Encoding.ASCII.GetString(head, 0, 15) != "SQLite format 3")
            throw new HttpError(400, "Tệp \"" + Path.GetFileName(file) + "\" không phải bản sao lưu CSDL hợp lệ");
        Db src = null;
        try
        {
            try { src = Db.OpenReadOnly(file); } catch { throw new HttpError(400, "Không mở được tệp \"" + Path.GetFileName(file) + "\""); }
            long n;
            try { n = Convert.ToInt64(src.Scalar("SELECT count(*) FROM sqlite_master WHERE type='table' AND name IN ('users','docs','log')")); }
            catch { throw new HttpError(400, "Tệp \"" + Path.GetFileName(file) + "\" bị hỏng hoặc không đọc được"); }
            if (n < 3) throw new HttpError(400, "Tệp \"" + Path.GetFileName(file) + "\" không phải dữ liệu của phần mềm Quản lý văn bản");
            string qc;
            try { qc = Convert.ToString(src.Scalar("PRAGMA quick_check")); } catch (Exception e) { qc = e.Message; }
            if (qc != "ok") throw new HttpError(400, "Tệp \"" + Path.GetFileName(file) + "\" bị hỏng (" + qc + "), không khôi phục từ tệp này được. Hãy chọn bản sao lưu khác.");
            long admins = 0;
            try { admins = Convert.ToInt64(src.Scalar("SELECT count(*) FROM users WHERE role='admin' AND active=1")); } catch { }
            if (admins == 0) throw new HttpError(400, "Bản sao lưu không có tài khoản quản trị nào đang hoạt động – khôi phục sẽ không đăng nhập quản trị được");

            string safety = Backup(file);   // giữ lại dữ liệu hiện tại trước khi ghi đè (không dọn chính tệp đang khôi phục)
            Log(u, "Sao lưu", null, safety + " (tự động trước khi khôi phục)");
            lock (db.Lock)                        // yêu cầu khác chờ tới khi dữ liệu khôi phục đã đủ cột / bảng
            {
                db.RestoreFrom(src);
                phienKhoiPhuc = DateTime.Now.Ticks;
                src.Close(); src = null;
                InitSchema();                     // bản sao lưu cũ: bổ sung cột/bảng còn thiếu
                db.Exec("DELETE FROM sessions");  // mọi người đăng nhập lại theo dữ liệu vừa khôi phục
            }
            int[] tep = { 0, 0 };
            try { tep = KhoiPhucTep(); } catch (Exception e) { Log("Lỗi lấy lại tệp đính kèm sau khôi phục: " + e.Message); }
            ThreadPool.QueueUserWorkItem(_ => DocChuTep());   // sau khi đã lấy lại tệp: tệp PDF chưa có trên đĩa sẽ bị coi là không có chữ
            string tepTT = (tep[0] > 0 ? "; lấy lại " + tep[0] + " tệp đính kèm từ bản sao lưu" : "") + (tep[1] > 0 ? "; còn thiếu " + tep[1] + " tệp đính kèm" : "");
            Log(u, "Khôi phục dữ liệu", null, "Từ " + Path.GetFileName(file) + "; dữ liệu trước đó đã lưu tại " + safety + tepTT);
            Log("Đã khôi phục dữ liệu từ " + file + " (bản trước khi khôi phục: " + safety + ")" + tepTT);
            return J(new Dictionary<string, object> { { "file", Path.GetFileName(file) }, { "safety", safety },
                { "tepKhoiPhuc", tep[0] }, { "tepThieu", tep[1] } });
        }
        finally { if (src != null) src.Close(); }
    }

    static void BackupLoop()
    {
        while (true)
        {
            try
            {
                var last = BackupFiles().Select(LucSaoLuu).DefaultIfEmpty(DateTime.MinValue).Max();
                if ((DateTime.Now - last).TotalHours >= 24)
                {
                    string f = Backup();
                    Console.WriteLine("[" + LogNow() + "] Đã tự động sao lưu: " + f);
                }
                else
                {
                    DongBoTep();
                    try { DongBoNoiThem(null); } catch (Exception e) { Log("Lỗi sao lưu thêm: " + e.Message); }
                }
            }
            catch (Exception e) { saoLuuLoi = (LoiRo(e) ?? e.Message) + " (lúc " + DateTime.Now.ToString("HH:mm dd/MM/yyyy") + ")"; Console.WriteLine("[" + LogNow() + "] Lỗi sao lưu tự động: " + e.Message); }
            try { DonThungRac(); } catch (Exception e) { Console.WriteLine("[" + LogNow() + "] Lỗi dọn thùng rác: " + e.Message); }
            Thread.Sleep(TimeSpan.FromHours(1));
        }
    }
}

// ===================== Biểu tượng & chế độ máy trạm =====================
// Mở phần mềm trong CỬA SỔ RIÊNG bằng chế độ ứng dụng của Microsoft Edge (có sẵn trong Windows 10/11),
// không có Edge thì dùng trình duyệt mặc định (Chrome, Cốc Cốc... vẫn mở cửa sổ riêng):
// không thanh địa chỉ, không tab, có biểu tượng riêng trên thanh tác vụ.
static class Launcher
{
    internal const string AppName = "Quản lý văn bản";
    [DllImport("shell32.dll")] static extern void SHChangeNotify(int e, uint f, IntPtr a, IntPtr b);

    static string ExePath { get { return System.Reflection.Assembly.GetExecutingAssembly().Location; } }

    // Trình duyệt dùng để mở cửa sổ riêng (chế độ ứng dụng --app, chỉ trình duyệt nhân Chromium hỗ trợ):
    //   1) Microsoft Edge;  2) trình duyệt mặc định nếu là Chromium (Chrome, Cốc Cốc, Brave, Vivaldi...);
    //   3) trình duyệt Chromium khác có trên máy.  Không có: trả về null -> mở bằng trình duyệt mặc định thông thường.
    // Biến môi trường QLVB_KHONG_EDGE=1 bỏ qua Edge (dùng để chạy thử).
    static readonly string[] ChromiumExe = { "msedge.exe", "chrome.exe", "browser.exe", "brave.exe", "vivaldi.exe", "chromium.exe" };
    public static string FindAppBrowser()
    {
        bool skipEdge = Environment.GetEnvironmentVariable("QLVB_KHONG_EDGE") == "1";
        if (!skipEdge) { string e = FindEdge(); if (e != null) return e; }
        string d = DefaultBrowserExe();
        if (d != null && ChromiumExe.Contains(Path.GetFileName(d).ToLowerInvariant())
            && !(skipEdge && Path.GetFileName(d).ToLowerInvariant() == "msedge.exe")) return d;
        var bases = new[] {
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData) };
        var rel = new[] { @"Google\Chrome\Application\chrome.exe", @"CocCoc\Browser\Application\browser.exe",
                          @"BraveSoftware\Brave-Browser\Application\brave.exe", @"Vivaldi\Application\vivaldi.exe" };
        foreach (var r in rel)
            foreach (var b in bases)
            {
                if (string.IsNullOrEmpty(b)) continue;
                string p = Path.Combine(b, r);
                if (File.Exists(p)) return p;
            }
        return null;
    }

    // Đường dẫn exe của trình duyệt mặc định (theo liên kết http của người dùng hiện tại).
    static string DefaultBrowserExe()
    {
        try
        {
            string progId = null;
            using (var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice"))
                if (k != null) progId = k.GetValue("ProgId") as string;
            if (string.IsNullOrEmpty(progId)) progId = "http";
            string cmd;
            using (var k = Microsoft.Win32.Registry.ClassesRoot.OpenSubKey(progId + @"\shell\open\command"))
                cmd = k == null ? null : k.GetValue("") as string;
            if (string.IsNullOrEmpty(cmd)) return null;
            cmd = cmd.Trim();
            string exe = cmd.StartsWith("\"") ? cmd.Substring(1, Math.Max(0, cmd.IndexOf('"', 1) - 1))
                                             : Regex.Match(cmd, @"^.*?\.exe", RegexOptions.IgnoreCase).Value;
            return File.Exists(exe) ? exe : null;
        }
        catch { return null; }
    }

    public static string FindEdge()
    {
        var bases = new[] {
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData) };
        foreach (var b in bases)
        {
            if (string.IsNullOrEmpty(b)) continue;
            string p = Path.Combine(b, @"Microsoft\Edge\Application\msedge.exe");
            if (File.Exists(p)) return p;
        }
        try
        {
            using (var k = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe"))
            {
                string v = k == null ? null : k.GetValue("") as string;
                if (v != null && File.Exists(v)) return v;
            }
        }
        catch { }
        return null;
    }

    // "192.168.1.10" -> "http://192.168.1.10:8080" ; "may-chu:9000" -> "http://may-chu:9000"
    public static string NormalizeUrl(string a)
    {
        a = Regex.Replace(a ?? "", @"\s+", "").TrimEnd('/');
        if (a == "") a = "localhost:8080";
        if (!Regex.IsMatch(a, "^https?://", RegexOptions.IgnoreCase)) a = "http://" + a;
        a = Regex.Replace(a, "^https?://", x => x.Value.ToLowerInvariant(), RegexOptions.IgnoreCase);   // "HTTP://..." cũng nhận
        a = Regex.Match(a, "^https?://[^/?#]*").Value;   // dán cả địa chỉ trang từ trình duyệt: chỉ lấy máy chủ và cổng
        return Regex.IsMatch(a, @":\d+$") ? a : a + ":8080";
    }

    // Nội dung /api/me của máy chủ ở địa chỉ này; null nếu không kết nối được hoặc phần mềm khác trả lời ở cổng đó
    static string Me(string url)
    {
        try
        {
            var rq = (HttpWebRequest)WebRequest.Create(url + "/api/me");
            rq.Timeout = 4000; rq.Proxy = null;
            using (var rs = rq.GetResponse()) using (var sr = new StreamReader(rs.GetResponseStream(), Encoding.UTF8))
            {
                string s = sr.ReadToEnd();
                return s.Contains("\"user\":") ? s : null;
            }
        }
        catch { return null; }
    }

    // Có máy chủ Quản lý văn bản ở địa chỉ này không
    public static bool TestServer(string url) { return Me(url) != null; }

    static string TenMayChu(string me) { return Regex.Match(me ?? "", "\"mayChu\":\"([A-Za-z0-9-]+)\"").Groups[1].Value; }

    // url dạng IP -> "http://<tên máy chủ>:<cổng>" nếu gọi được bằng tên đó; không được thì null
    static string DiaChiTheoTen(string url)
    {
        var m = Regex.Match(url, @"^http://(\d+\.\d+\.\d+\.\d+):(\d+)");
        string ten = m.Success ? TenMayChu(Me(url)) : "", u2 = "http://" + ten + ":" + m.Groups[2].Value;
        return ten != "" && TestServer(u2) ? u2 : null;
    }

    // Tìm máy chủ trong mạng nội bộ: gõ cổng mọi địa chỉ cùng dải với máy này (x.x.x.1–254), nơi nào mở cổng thì hỏi có phải Quản lý văn bản không.
    // Trả về từng cặp { "192.168.1.10:8080", "TÊN-MÁY" }.
    // shortcut: chỉ dải 254 địa chỉ quanh máy này; máy chủ ở dải khác hoặc cổng khác thì người dùng nhập tay
    public static List<string[]> TimMayChu(IEnumerable<IPAddress> ipMay, int port)
    {
        var goi = new List<Tuple<string, TcpClient, IAsyncResult>>();
        foreach (var dai in ipMay.Select(x => x.ToString()).Where(x => !x.StartsWith("169.254.")).Select(x => x.Substring(0, x.LastIndexOf('.') + 1)).Distinct())
            for (int i = 1; i < 255; i++)
            {
                var c = new TcpClient();
                try { goi.Add(Tuple.Create(dai + i, c, c.BeginConnect(dai + i, port, null, null))); }
                catch (SocketException) { c.Close(); }   // không có đường tới dải này
            }
        if (goi.Count > 0) Thread.Sleep(1500);
        var mo = new List<string>();
        foreach (var g in goi)
        {
            try { if (g.Item3.IsCompleted) { g.Item2.EndConnect(g.Item3); mo.Add(g.Item1 + ":" + port); } }
            catch (SocketException) { }
            g.Item2.Close();
        }
        return mo.AsParallel().AsOrdered().WithDegreeOfParallelism(16).Select(x => new[] { x, Me("http://" + x) }).Where(x => x[1] != null)
            .Select(x => new[] { x[0], TenMayChu(x[1]) }).ToList().GroupBy(x => x[1] == "" ? x[0] : x[1]).Select(g => g.First()).ToList();
    }

    // Tạo "Quản lý văn bản.lnk" trong thư mục dir. Trả về đường dẫn tệp đã tạo.
    static string MakeShortcut(string dir, string url)
    {
        Directory.CreateDirectory(dir);
        string lnkPath = Path.Combine(dir, AppName + ".lnk"), urlPath = Path.Combine(dir, AppName + ".url");
        if (File.Exists(urlPath)) File.Delete(urlPath);   // lối tắt Internet của bản cũ
        // Trỏ vào "Quản lý văn bản đến.exe" (mo-app) thay vì thẳng trình duyệt: exe mở cửa sổ rồi giữ biểu tượng thanh tác vụ nét;
        // máy không có Edge/Chrome... thì exe mở bằng trình duyệt mặc định
        SaveLnk(lnkPath, ExePath, "mo-app " + url, Path.GetDirectoryName(ExePath), "Quan ly van ban - mo trong cua so rieng");
        return lnkPath;
    }

    // Dùng IShellLinkW (Unicode): WScript.Shell báo lỗi khi đường dẫn có chữ tiếng Việt ngoài bảng mã của máy (thư mục "Phần mềm", tên người dùng có dấu)
    [ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellLinkW
    {
        void GetPath(); void GetIDList(); void SetIDList(); void GetDescription();
        void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string s);
        void GetWorkingDirectory();
        void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string s);
        void GetArguments();
        void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string s);
        void GetHotkey(); void SetHotkey(); void GetShowCmd(); void SetShowCmd(); void GetIconLocation();
        void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string s, int i);
        void SetRelativePath(); void Resolve();
        void SetPath([MarshalAs(UnmanagedType.LPWStr)] string s);
    }

    static void SaveLnk(string dst, string target, string arguments, string workDir, string desc)
    {
        var lnk = (IShellLinkW)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("00021401-0000-0000-C000-000000000046")));
        try
        {
            lnk.SetPath(target);
            lnk.SetArguments(arguments);
            lnk.SetWorkingDirectory(workDir);
            lnk.SetIconLocation(ExePath, 0);
            lnk.SetDescription(desc);
            ((System.Runtime.InteropServices.ComTypes.IPersistFile)lnk).Save(dst, true);
        }
        finally { Marshal.FinalReleaseComObject(lnk); }
    }

    // ---------- Tự chạy máy chủ khi bật máy (shortcut trong thư mục Startup) ----------
    static string AutoStartLnk
    {
        get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup), "Máy chủ " + AppName + ".lnk"); }
    }
    public static bool AutoStartEnabled() { return File.Exists(AutoStartLnk); }
    public static void SetAutoStart(bool on, int port)
    {
        if (!on) { if (File.Exists(AutoStartLnk)) File.Delete(AutoStartLnk); return; }
        // khi bật máy: chỉ chạy ngầm máy chủ, không tự mở cửa sổ phần mềm
        SaveLnk(AutoStartLnk, ExePath, port + " --khong-mo-app", Path.GetDirectoryName(ExePath), "May chu Quan ly van ban");
    }

    static List<string> MakeShortcuts(IEnumerable<string> dirs, string url)
    {
        var made = new List<string>();
        foreach (var d in dirs) made.Add(MakeShortcut(d, url));
        try { SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero); } catch { }   // làm mới màn hình
        return made;
    }

    static string[] DefaultDirs()
    {
        return new[] { Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                       Environment.GetFolderPath(Environment.SpecialFolder.Programs) };
    }

    // Tham số mở trình duyệt Chromium ở chế độ ứng dụng: cửa sổ tự theo độ phân giải màn hình chính,
    // bằng 5/6 mỗi chiều (1920 x 1080 → 1600 x 900; 2560 x 1440 → 2133 x 1200), nằm giữa màn hình.
    // Màn hình nhỏ: không nhỏ hơn APP_MIN_W x APP_MIN_H (1280 x 720) và không quá vùng làm việc (trừ thanh tác vụ).
    // Số đo theo tỷ lệ hiển thị của Windows (125%, 150%...) vì chương trình không bật DPI-aware – khớp đơn vị của trình duyệt.
    // Dùng hồ sơ riêng (%LOCALAPPDATA%\QuanLyVanBan\Edge, ...\Chrome...) để cửa sổ luôn mở đúng kích thước
    // và không lẫn với trình duyệt thường ngày.
    const int APP_MIN_W = 1280, APP_MIN_H = 720;
    public static string AppArgs(string browser, string url)
    {
        var scr = System.Windows.Forms.Screen.PrimaryScreen;
        var b = scr.Bounds; var wa = scr.WorkingArea;
        int w = Math.Max(b.Width * 5 / 6, APP_MIN_W), h = Math.Max(b.Height * 5 / 6, APP_MIN_H);
        if (w > wa.Width) w = wa.Width;
        if (h > wa.Height) h = wa.Height;
        int x = wa.Left + (wa.Width - w) / 2, y = wa.Top + (wa.Height - h) / 2;
        string name = Path.GetFileNameWithoutExtension(browser).ToLowerInvariant();
        string sub = name == "msedge" ? "Edge" : name == "chrome" ? "Chrome" : name == "browser" ? "CocCoc" : name;
        string prof = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"QuanLyVanBan\" + sub);
        // --lang=vi: giao diện của trình duyệt trong cửa sổ app (hộp xác nhận, trình xem PDF, in...) bằng tiếng Việt
        return "--user-data-dir=\"" + prof + "\" --no-first-run --lang=vi --app=" + url +
               " --window-size=" + w + "," + h + " --window-position=" + x + "," + y;
    }

    // mo: mục của menu Khác mở sẵn sau khi đăng nhập (www\index.html, moTheoDiaChi)
    public static void Launch(string url, string mo = null)
    {
        url = url.TrimEnd('/') + "/?mang=" + MangMay.Internet() + (mo == null ? "" : "&mo=" + mo);   // mang: trang đọc để cảnh báo khi đính kèm tệp mật
        string browser = FindAppBrowser();
        if (browser != null) System.Diagnostics.Process.Start(browser, AppArgs(browser, url));
        else System.Diagnostics.Process.Start(url);   // không có trình duyệt Chromium: mở bằng trình duyệt mặc định
    }

    // Máy chủ: biểu tượng trỏ vào CHÍNH "Quản lý văn bản đến.exe": bấm vào thì máy chủ chưa chạy sẽ tự khởi động rồi mở
    // cửa sổ phần mềm; máy chủ đang chạy thì chỉ mở cửa sổ. Tạo lại tự động khi thư mục chương trình đổi chỗ
    // (chép/chuyển sang thư mục mới) hoặc đổi cổng. Dấu hiệu lưu trong data\bieu-tuong.txt.
    public static void EnsureServerShortcut(int port, string dataDir, string dirOverride)
    {
        string flag = Path.Combine(dataDir, "bieu-tuong.txt");
        string sig = "may-chu|" + ExePath + "|" + port;
        try
        {
            var dirs = dirOverride != null ? new[] { dirOverride } : DefaultDirs();
            // Bỏ qua chỉ khi dấu hiệu khớp VÀ biểu tượng còn đủ ở mọi nơi (bị xóa thì tạo lại)
            bool ok = File.Exists(flag) && File.ReadAllLines(flag).FirstOrDefault() == sig
                      && dirs.All(d => File.Exists(Path.Combine(d, AppName + ".lnk")));
            if (!ok) foreach (var d in dirs)
            {
                Directory.CreateDirectory(d);
                string urlPath = Path.Combine(d, AppName + ".url");
                if (File.Exists(urlPath)) File.Delete(urlPath);
                SaveLnk(Path.Combine(d, AppName + ".lnk"), ExePath, port == 8080 ? "" : port.ToString(),
                        Path.GetDirectoryName(ExePath), "Quan ly van ban - may chu");
            }
            if (!ok)
            {
                try { SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero); } catch { }
                File.WriteAllText(flag, sig + "\r\n# Dau hieu bieu tuong \"Quan ly van ban\" (tu tao lai neu bi xoa hoac doi thu muc).\r\n");
                Console.WriteLine(" Đã tạo biểu tượng \"" + AppName + "\" ngoài màn hình và trong menu Start.");
            }
        }
        catch (Exception e) { Console.WriteLine(" Không tạo được biểu tượng: " + e.Message); }
        // Tự chạy khi bật máy: nếu đang bật thì cập nhật lại đường dẫn tới exe hiện tại
        try { if (dirOverride == null && AutoStartEnabled()) SetAutoStart(true, port); } catch { }
    }

    static void Mau(ConsoleColor mau, string chu) { Console.ForegroundColor = mau; Console.Write(chu); Console.ResetColor(); }

    // Chờ một trong các phím cho trước (không phân biệt chữ hoa, chữ thường)
    static char Phim(string cacPhim)
    {
        while (true)
        {
            char c = char.ToUpperInvariant(Console.ReadKey(true).KeyChar);
            if (cacPhim.IndexOf(c) >= 0) return c;
        }
    }

    // Đếm ngược rồi trả về (cửa sổ đóng theo). cau: câu thông báo, {0} là số giây còn lại; phim: nhấn phím bất kỳ thì đóng ngay
    static void DemNguoc(int giay, string cau, bool phim)
    {
        while (Console.KeyAvailable) Console.ReadKey(true);   // phím gõ thừa từ trước
        for (int con = giay * 10; con > 0 && !(phim && Console.KeyAvailable); con--)
        {
            if (con % 10 == 0)
            {
                string dong = "  " + string.Format(cau, con / 10) + " ";
                Console.Write(dong);
                Console.SetCursorPosition(0, Console.CursorTop - dong.Length / Console.BufferWidth);   // cửa sổ hẹp: câu xuống dòng, "\r" không về được đầu câu
            }
            Thread.Sleep(100);
        }
    }
    const string TU_DONG = "Cửa sổ sẽ tự động đóng sau {0} giây hoặc Nhấn phím bất kỳ trên bàn phím để thoát.";

    // Hỏi địa chỉ tới khi kết nối được. addr: địa chỉ ghi sẵn trong lệnh (coi như lần nhập đầu), daLuu: địa chỉ dùng lần trước, tim: máy chủ tự tìm thấy.
    // Trả về null khi người dùng chọn thoát hoặc nhập sai quá 10 lần
    public static string HoiDiaChi(string addr, string daLuu, List<string[]> tim)
    {
        string macDinh = daLuu;
        if (tim.Count == 1)
        {
            Console.WriteLine("  Đã tìm thấy máy chủ trong mạng:");
            Console.Write("    1. "); Mau(ConsoleColor.Cyan, tim[0][0]); Console.WriteLine("   " + tim[0][1]);
            // máy chủ dùng lần trước (ghi theo IP hoặc theo tên máy) vẫn còn thì giữ
            if (NormalizeUrl(tim[0][0]) != daLuu && !NormalizeUrl(tim[0][1]).Equals(daLuu, StringComparison.OrdinalIgnoreCase)) macDinh = tim[0][0];
        }
        // shortcut: một phím chỉ chọn được 9 máy chủ, các máy sau nhập tay (phím 0); mạng nào thường có hơn 9 máy chủ thì chuyển sang gõ số rồi Enter
        int chon = Math.Min(tim.Count, 9);
        for (int sai = 1; ; sai++)
        {
            if (addr == null && tim.Count > 1)
            {
                Console.WriteLine("  Đã tìm thấy " + tim.Count + " máy chủ trong mạng:");
                for (int i = 0; i < chon; i++) { Console.Write("  Nhấn phím số " + (i + 1) + ": Để kết nối tới máy chủ "); Mau(ConsoleColor.Cyan, tim[i][0]); Console.WriteLine("   " + tim[i][1]); }
                Console.WriteLine("  Nhấn phím số 0: Để tự nhập địa chỉ khác.");
                char c = Phim("0123456789".Substring(0, chon + 1));
                if (c != '0') addr = tim[c - '1'][0];
            }
            while (string.IsNullOrWhiteSpace(addr))
            {
                Console.Write("  Địa chỉ máy chủ" + (macDinh == null ? "" : " [Enter = " + macDinh + "]") + ": ");
                addr = Console.ReadLine();
                if (addr == null) return null;   // không còn chỗ để gõ
                int so;
                if (addr.Trim() == "") addr = macDinh;
                else if (int.TryParse(addr, out so) && so > 0 && so <= tim.Count) addr = tim[so - 1][0];
            }
            string url = NormalizeUrl(addr); addr = null;
            Console.WriteLine("  Đang kết nối tới " + url + " ...");
            if (TestServer(url)) return url;
            Console.WriteLine();
            if (sai > 10)
            {
                Mau(ConsoleColor.Red, "  Bạn đã nhập sai địa chỉ máy chủ quá 10 lần, hãy liên hệ với người quản trị\r\n  hệ thống LAN của cơ quan/đơn vị bạn để hỗ trợ truy cập mạng LAN nội bộ.");
                Console.WriteLine("\r\n");
                DemNguoc(10, TU_DONG, true);
                return null;
            }
            Mau(ConsoleColor.Red, "  CẢNH BÁO: sai địa chỉ máy chủ, hoặc máy chủ đang tắt (lần " + sai + ").");
            Console.WriteLine();
            Console.WriteLine("  Nhấn phím số 1: Nhập lại địa chỉ máy chủ.");
            Console.WriteLine("  Nhấn phím số 2: Để thoát.");
            if (Phim("12") == '1') continue;
            DemNguoc(3, "Cửa sổ tự động thoát sau {0} giây.", false);
            return null;
        }
    }

    // Máy trạm: "Quản lý văn bản đến.exe" [may-tram] [địa-chỉ] [--thu-muc=thư mục đặt biểu tượng] [--khong-mo]
    // quiet (--khong-giao-dien): không hỏi gì, máy chủ đang tắt vẫn tạo biểu tượng (cài hàng loạt bằng lệnh)
    public static void Setup(string[] args, bool quiet)
    {
        string addr = null, dirOverride = null; bool noLaunch = false;
        foreach (var a in args)
        {
            if (a == "may-tram") continue;
            if (a.StartsWith("--thu-muc=")) dirOverride = a.Substring(10);
            else if (a == "--khong-mo") noLaunch = true;
            else if (addr == null && !a.StartsWith("--")) addr = a;
        }
        string cfg = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "dia-chi-may-chu.txt");
        string saved = null;
        try { if (File.Exists(cfg)) saved = File.ReadAllLines(cfg).Select(x => x.Trim()).FirstOrDefault(x => x.Length > 0); } catch { }

        Console.WriteLine();
        Console.WriteLine("  CÀI ĐẶT \"" + AppName.ToUpper() + "\" TRÊN MÁY TRẠM (mở trong cửa sổ riêng)");
        Console.WriteLine("  ------------------------------------------------------------");
        string url = NormalizeUrl(addr ?? saved);
        if (!quiet)
        {
            var tim = new List<string[]>();
            if (addr == null)
            {
                Console.WriteLine("  Đang tìm máy chủ trong mạng nội bộ, chờ vài giây ...");
                tim = TimMayChu(App.IpMay(), 8080);
                if (tim.Count == 0)
                {
                    Console.WriteLine("  Không tự tìm thấy máy chủ: máy chủ đang tắt, dùng cổng khác 8080, ở dải mạng khác hoặc bị tường lửa chặn.");
                    Console.WriteLine("  Hãy nhập địa chỉ, đúng như dòng \"Máy khác trong mạng\" ở máy chủ");
                    Console.WriteLine("  (trên máy chủ: chuột phải biểu tượng ở khay hệ thống > Thông tin máy chủ và nhật ký).");
                    Console.WriteLine("  Ví dụ: 192.168.1.10:8080");
                }
            }
            url = HoiDiaChi(addr, saved, tim);
            if (url == null) return;
        }
        if (!quiet || TestServer(url))
        {
            // Nhập bằng IP: nếu gọi được máy chủ bằng TÊN MÁY thì dùng tên (máy chủ đổi IP vẫn vào được)
            string theoTen = DiaChiTheoTen(url);
            if (theoTen != null)
            {
                url = theoTen;
                Console.WriteLine("  Dùng địa chỉ theo tên máy chủ: " + url + " (máy chủ đổi IP vẫn vào được).");
            }
        }
        else Console.WriteLine("  CẢNH BÁO: chưa kết nối được tới máy chủ " + url + ". Biểu tượng vẫn được tạo; khi máy chủ bật là dùng được.");
        try { File.WriteAllText(cfg, url + "\r\n"); } catch { }

        foreach (var f in MakeShortcuts(dirOverride != null ? new[] { dirOverride } : DefaultDirs(), url))
            Console.WriteLine("  Đã tạo biểu tượng: " + f);
        string br = FindAppBrowser();
        if (br == null)
            Console.WriteLine("  Máy này không có Edge/Chrome/Cốc Cốc...: biểu tượng mở bằng trình duyệt mặc định (có thanh địa chỉ).");
        else if (Path.GetFileName(br).ToLowerInvariant() != "msedge.exe")
            Console.WriteLine("  Không có Microsoft Edge, dùng trình duyệt: " + br);

        Console.WriteLine();
        Console.WriteLine("  Xong. Từ nay bấm đúp biểu tượng \"" + AppName + "\" ngoài màn hình để mở phần mềm.");
        Console.WriteLine("  Ghim lên thanh tác vụ: mở phần mềm, chuột phải biểu tượng dưới thanh tác vụ > \"Ghim vào thanh tác vụ\".");
        Console.WriteLine("  Đổi địa chỉ máy chủ: chạy lại \"Quản lý văn bản đến.exe\" trên máy này.");
        if (!noLaunch && dirOverride == null) Launch(url);
        if (quiet) return;
        Console.WriteLine();
        Console.WriteLine("  Kết nối máy chủ thành công.");
        DemNguoc(5, TU_DONG, true);
    }
}

// ===================== Nhật ký máy chủ (thay cho cửa sổ đen) =====================
// Đồng thời ghi ra data\nhat-ky-may-chu.txt (giữ lại sau khi tắt máy chủ); quá 5 MB thì đổi thành nhat-ky-may-chu.cu.txt.
class LogWriter : TextWriter
{
    readonly StringBuilder sb = new StringBuilder(), cho = new StringBuilder();
    public int Version;
    public static string FilePath;   // đặt khi đã biết thư mục data
    public override Encoding Encoding { get { return Encoding.UTF8; } }
    public override void Write(char c) { lock (sb) { sb.Append(c); cho.Append(c); Trim(); Version++; if (c == '\n') GhiTep(); } }
    public override void Write(string s) { if (s == null) return; lock (sb) { sb.Append(s); cho.Append(s); Trim(); Version++; if (s.IndexOf('\n') >= 0) GhiTep(); } }
    void GhiTep()
    {
        if (FilePath == null) return;
        string t = cho.ToString();
        int i = t.LastIndexOf('\n');
        if (i < 0) return;
        cho.Remove(0, i + 1);
        try
        {
            var fi = new FileInfo(FilePath);
            if (fi.Exists && fi.Length > 5L * 1024 * 1024)
            {
                string cu = Path.Combine(fi.DirectoryName, Path.GetFileNameWithoutExtension(FilePath) + ".cu.txt");
                File.Copy(FilePath, cu, true); File.Delete(FilePath);
            }
            File.AppendAllText(FilePath, t.Substring(0, i + 1), Encoding.UTF8);
        }
        catch { }   // không ghi được tệp nhật ký (ổ đầy, quyền...) thì vẫn chạy bình thường
    }
    void Trim() { if (sb.Length > 300000) sb.Remove(0, sb.Length - 200000); }
    public string Text { get { lock (sb) return sb.ToString(); } }
}

// Máy này có đang nối Internet không: hỏi Windows (Network List Manager), phần mềm không gửi gì ra ngoài. co / khong / khongRo
static class MangMay
{
    public static string Internet()
    {
        object o = null;
        try
        {
            o = Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("DCB00C01-570F-4A9B-8D69-199FDBA5723B")));
            return (bool)o.GetType().InvokeMember("IsConnectedToInternet", System.Reflection.BindingFlags.GetProperty, null, o, null) ? "co" : "khong";
        }
        catch (Exception) { return "khongRo"; }   // Windows tắt dịch vụ này: trang hiện "Không xác định được"
        finally { if (o != null) Marshal.ReleaseComObject(o); }
    }
    public static string Ten() { string t = Internet(); return t == "co" ? "đang kết nối" : t == "khong" ? "không" : "không xác định được"; }
}

// ===================== Biểu tượng cửa sổ phần mềm trên thanh tác vụ =====================
// Cửa sổ app (Edge/Chrome/Cốc Cốc --app) lấy favicon 16px của trang phóng to làm biểu tượng thanh tác vụ -> nhòe.
// Gán lại cho cửa sổ biểu tượng đúng cỡ thanh tác vụ (24px × tỷ lệ màn hình, lớn; 16px × tỷ lệ, nhỏ) lấy từ app.ico.
// Trình duyệt đặt lại favicon mỗi lần chuyển trang nên kiểm tra định kỳ và tự gán lại khi bị đổi.
// Nhận cửa sổ phần mềm: tiêu đề có "Quản lý văn bản" và mã AppUserModelID kiểu cửa sổ --app ("<trình duyệt>.<máy>_<đường dẫn>/.<hồ sơ>"),
// để không đụng tới cửa sổ trình duyệt thường đang mở trang phần mềm trong một tab.
static class AppWindowIcon
{
    delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h, int m, IntPtr w, IntPtr l, int flags, int ms, out IntPtr res);
    [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr h, ref Guid iid, out IPropStore ps);
    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropStore { int GetCount(out uint c); int GetAt(uint i, out PropKey k); int GetValue(ref PropKey k, out PropVar v); }
    [StructLayout(LayoutKind.Sequential, Pack = 4)] struct PropKey { public Guid f; public uint p; }
    [StructLayout(LayoutKind.Explicit)] struct PropVar { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr p; [FieldOffset(8)] public long pad1; [FieldOffset(16)] public long pad2; }
    [DllImport("ole32.dll")] static extern int PropVariantClear(ref PropVar v);

    const int WM_GETICON = 0x7F, WM_SETICON = 0x80, SMTO_ABORTIFHUNG = 2;
    static System.Drawing.Icon big, small;   // giữ suốt đời tiến trình: cửa sổ trình duyệt dùng chung HICON này

    // Máy chủ: chạy nền suốt thời gian máy chủ bật
    public static void Start()
    {
        new Thread(() => { while (true) { try { FixAll(); } catch { } Thread.Sleep(700); } }) { IsBackground = true, Name = "AppWindowIcon" }.Start();
    }

    // Máy trạm ("Quản lý văn bản đến.exe" mo-app): chờ cửa sổ phần mềm hiện ra (tối đa 60 giây), giữ biểu tượng nét tới khi
    // cửa sổ đóng hết (không thấy cửa sổ nào liền 5 giây) rồi thoát.
    public static void RunUntilClosed()
    {
        var t0 = DateTime.Now; DateTime? lastSeen = null;
        while (true)
        {
            int n = 0; try { n = FixAll(); } catch { }
            if (n > 0) lastSeen = DateTime.Now;
            if (lastSeen == null ? (DateTime.Now - t0).TotalSeconds > 60 : (DateTime.Now - lastSeen.Value).TotalSeconds > 5) return;
            Thread.Sleep(700);
        }
    }

    // Gán biểu tượng cho mọi cửa sổ phần mềm đang mở; trả về số cửa sổ phần mềm tìm thấy
    public static int FixAll()
    {
        if (big == null)
        {
            int dpi = SystemDpi();
            big = Tray.AppIcon(24 * dpi / 96); small = Tray.AppIcon(16 * dpi / 96);
        }
        int n = 0;
        EnumWindows((h, l) =>
        {
            if (!IsWindowVisible(h)) return true;
            var sb = new StringBuilder(512);
            GetClassName(h, sb, sb.Capacity);
            if (sb.ToString() != "Chrome_WidgetWin_1") return true;
            sb.Clear(); GetWindowText(h, sb, sb.Capacity);
            if (sb.ToString().IndexOf(Launcher.AppName, StringComparison.OrdinalIgnoreCase) < 0 || !IsAppWindow(h)) return true;
            n++;
            IntPtr cur;
            SendMessageTimeout(h, WM_GETICON, (IntPtr)1, IntPtr.Zero, SMTO_ABORTIFHUNG, 300, out cur);
            if (cur != big.Handle)
            {
                IntPtr r;
                SendMessageTimeout(h, WM_SETICON, (IntPtr)1, big.Handle, SMTO_ABORTIFHUNG, 300, out r);
                SendMessageTimeout(h, WM_SETICON, (IntPtr)0, small.Handle, SMTO_ABORTIFHUNG, 300, out r);
            }
            return true;
        }, IntPtr.Zero);
        return n;
    }

    // Cửa sổ --app có AppUserModelID dạng "MSEdge.localhost_/.Edge.Default" (phần giữa là địa chỉ trang, luôn có "/");
    // cửa sổ trình duyệt thường chỉ có tên hồ sơ (tên thư mục, không thể chứa "/")
    static bool IsAppWindow(IntPtr h)
    {
        IPropStore ps = null;
        try
        {
            Guid iid = typeof(IPropStore).GUID;
            if (SHGetPropertyStoreForWindow(h, ref iid, out ps) != 0 || ps == null) return false;
            var k = new PropKey { f = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), p = 5 };   // PKEY_AppUserModel_ID
            PropVar v;
            if (ps.GetValue(ref k, out v) != 0) return false;
            string id = v.vt == 31 /* VT_LPWSTR */ ? Marshal.PtrToStringUni(v.p) : null;
            PropVariantClear(ref v);
            return id != null && id.Contains("/");
        }
        catch { return false; }
        finally { if (ps != null) Marshal.ReleaseComObject(ps); }
    }

    // Tỷ lệ hiển thị của Windows (chương trình không bật DPI-aware nên đọc từ cài đặt, không đo được qua GDI)
    static int SystemDpi()
    {
        try
        {
            object v = Microsoft.Win32.Registry.GetValue(@"HKEY_CURRENT_USER\Control Panel\Desktop\WindowMetrics", "AppliedDPI", null);
            if (v is int && (int)v >= 96) return (int)v;
        }
        catch { }
        return 96;
    }
}

// ===================== Dọn biểu tượng "ma" trong khay hệ thống =====================
// Máy chủ bị ngắt đột ngột (tắt bằng Task Manager, mất điện, lỗi nặng...) thì Windows vẫn để lại biểu tượng cũ trong khay
// cho tới khi rê chuột qua. Khi máy chủ khởi động, gỡ các biểu tượng đó bằng Shell_NotifyIcon(NIM_DELETE) – API chính thức,
// dùng được trên mọi bản Windows. Tự chọn theo kiểu khay của máy:
//   1) Mọi bản Windows (10, 11...): máy chủ ghi nhớ mã biểu tượng của mình (cửa sổ + uID) vào data\khay-he-thong.txt;
//      lần khởi động sau, cửa sổ đó đã mất thì gỡ đúng biểu tượng ấy.
//   2) Khay kiểu Windows 10 (Explorer vẽ khay bằng ToolbarWindow32): đọc thêm toàn bộ danh sách biểu tượng (đang hiện + ẩn sau
//      mũi tên ^), gỡ mọi biểu tượng có cửa sổ chủ đã mất (cả biểu tượng sót của bản cũ chưa ghi nhớ, của chương trình khác).
//      Windows 11 vẽ khay bằng XAML, không còn danh sách này -> chỉ dùng cách 1.
// Biểu tượng của chương trình đang chạy không bị đụng tới.
static class TrayCleaner
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct NOTIFYICONDATA { public int cbSize; public IntPtr hWnd; public uint uID; public uint uFlags; public uint uCallbackMessage; public IntPtr hIcon; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string szTip; }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern bool Shell_NotifyIcon(uint msg, ref NOTIFYICONDATA d);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
    [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h, int m, IntPtr w, IntPtr l, int flags, int ms, out IntPtr res);
    // Gửi tin nhắn tới Explorer có giới hạn 500 ms (Explorer đang treo thì bỏ qua, không làm treo máy chủ lúc khởi động)
    static IntPtr Send(IntPtr h, int m, IntPtr w, IntPtr l) { IntPtr r; return SendMessageTimeout(h, m, w, l, 2 /* SMTO_ABORTIFHUNG */, 500, out r) == IntPtr.Zero ? IntPtr.Zero : r; }
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll")] static extern IntPtr VirtualAllocEx(IntPtr p, IntPtr addr, IntPtr size, uint type, uint protect);
    [DllImport("kernel32.dll")] static extern bool VirtualFreeEx(IntPtr p, IntPtr addr, IntPtr size, uint type);
    [DllImport("kernel32.dll")] static extern bool ReadProcessMemory(IntPtr p, IntPtr addr, byte[] buf, IntPtr size, out IntPtr read);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

    // Gọi trước khi hiện biểu tượng của máy chủ. Trả về số biểu tượng "ma" đã gỡ.
    public static int Purge(string dataDir)
    {
        int removed = 0;
        try { removed += PurgeRemembered(StateFile(dataDir)); }
        catch (Exception e) { App.Log("Không gỡ được biểu tượng đã ghi nhớ trong khay: " + e.Message); }
        string kieu = "Windows 11 (khay XAML)";
        try
        {
            IntPtr[] tbs = Toolbars();
            // Thử nghiệm: QLVB_KHAY_W11=1 -> coi như khay Windows 11 (chỉ dùng cách ghi nhớ)
            bool w10 = Environment.GetEnvironmentVariable("QLVB_KHAY_W11") != "1" && tbs.Any(t => t != IntPtr.Zero)
                       && !(Environment.Is64BitOperatingSystem && !Environment.Is64BitProcess);   // đọc bộ nhớ Explorer cần cùng cỡ con trỏ
            if (w10) { kieu = "Windows 10 (ToolbarWindow32)"; foreach (var tb in tbs) if (tb != IntPtr.Zero) removed += PurgeToolbar(tb); }
        }
        catch (Exception e) { App.Log("Không đọc được danh sách biểu tượng trong khay: " + e.Message); }
        App.Log("Khay hệ thống kiểu " + kieu + (removed > 0 ? ": đã gỡ " + removed + " biểu tượng cũ còn sót (chương trình đã tắt đột ngột)." : ": không có biểu tượng cũ còn sót."));
        return removed;
    }

    // Gọi sau khi biểu tượng của máy chủ đã hiện: ghi nhớ mã biểu tượng để lần sau (nếu bị ngắt đột ngột) gỡ được
    public static void Remember(string dataDir, System.Windows.Forms.NotifyIcon ni)
    {
        try
        {
            var fl = System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance;
            var win = typeof(System.Windows.Forms.NotifyIcon).GetField("window", fl).GetValue(ni) as System.Windows.Forms.NativeWindow;
            int id = (int)typeof(System.Windows.Forms.NotifyIcon).GetField("id", fl).GetValue(ni);
            if (win == null || win.Handle == IntPtr.Zero) return;
            File.WriteAllText(StateFile(dataDir), win.Handle.ToInt64() + " " + id + " " + System.Diagnostics.Process.GetCurrentProcess().Id + "\r\n" +
                "# Ma bieu tuong khay he thong cua may chu (cua so, uID, tien trinh) - de go bieu tuong sot neu may chu bi ngat dot ngot.\r\n");
        }
        catch (Exception e) { App.Log("Không ghi nhớ được biểu tượng khay hệ thống: " + e.Message); }
    }

    static string StateFile(string dataDir) { return Path.Combine(dataDir, "khay-he-thong.txt"); }

    static int PurgeRemembered(string file)
    {
        if (!File.Exists(file)) return 0;
        int removed = 0, me = System.Diagnostics.Process.GetCurrentProcess().Id;
        foreach (var line in File.ReadAllLines(file))
        {
            var p = line.Split(' ');
            long h; uint uid; int pid;
            if (p.Length < 3 || !long.TryParse(p[0], out h) || !uint.TryParse(p[1], out uid) || !int.TryParse(p[2], out pid) || pid == me) continue;
            var hw = new IntPtr(h);
            if (IsWindow(hw)) continue;   // cửa sổ còn (máy chủ cũ còn chạy, hoặc số cửa sổ đã được chương trình khác dùng lại): không gỡ
            var nid = new NOTIFYICONDATA { cbSize = Marshal.SizeOf(typeof(NOTIFYICONDATA)), hWnd = hw, uID = uid };
            if (Shell_NotifyIcon(2 /* NIM_DELETE */, ref nid)) removed++;
        }
        return removed;
    }

    static IntPtr[] Toolbars()
    {
        IntPtr tray = FindWindowEx(IntPtr.Zero, IntPtr.Zero, "Shell_TrayWnd", null);
        IntPtr notify = FindWindowEx(tray, IntPtr.Zero, "TrayNotifyWnd", null);
        IntPtr pager = FindWindowEx(notify, IntPtr.Zero, "SysPager", null);
        IntPtr over = FindWindowEx(IntPtr.Zero, IntPtr.Zero, "NotifyIconOverflowWindow", null);
        return new[] { FindWindowEx(pager, IntPtr.Zero, "ToolbarWindow32", null),     // khay đang hiện
                       FindWindowEx(over, IntPtr.Zero, "ToolbarWindow32", null) };    // biểu tượng ẩn (^)
    }

    static int PurgeToolbar(IntPtr tb)
    {
        uint pid; GetWindowThreadProcessId(tb, out pid);
        IntPtr hp = OpenProcess(0x0008 | 0x0010 | 0x0020 | 0x0400 /* VM_OPERATION|VM_READ|VM_WRITE|QUERY_INFORMATION */, false, pid);
        if (hp == IntPtr.Zero) return 0;
        int ps = IntPtr.Size, tbSize = ps == 8 ? 32 : 20, dataOff = ps == 8 ? 16 : 12;   // TBBUTTON: dwData sau iBitmap, idCommand, fsState, fsStyle, bReserved
        IntPtr buf = VirtualAllocEx(hp, IntPtr.Zero, (IntPtr)64, 0x1000 /* MEM_COMMIT */, 0x04 /* PAGE_READWRITE */);
        var dead = new List<KeyValuePair<IntPtr, uint>>();
        try
        {
            if (buf == IntPtr.Zero) return 0;
            int n = (int)Send(tb, 0x0418 /* TB_BUTTONCOUNT */, IntPtr.Zero, IntPtr.Zero);
            for (int i = 0; i < n; i++)
            {
                if (Send(tb, 0x0417 /* TB_GETBUTTON */, (IntPtr)i, buf) == IntPtr.Zero) continue;
                byte[] b = new byte[tbSize]; IntPtr rd;
                if (!ReadProcessMemory(hp, buf, b, (IntPtr)tbSize, out rd)) continue;
                IntPtr data = ps == 8 ? (IntPtr)BitConverter.ToInt64(b, dataOff) : (IntPtr)BitConverter.ToInt32(b, dataOff);
                byte[] td = new byte[ps + 4];   // TRAYDATA: HWND hWnd; UINT uID; ...
                if (data == IntPtr.Zero || !ReadProcessMemory(hp, data, td, (IntPtr)td.Length, out rd)) continue;
                IntPtr hw = ps == 8 ? (IntPtr)BitConverter.ToInt64(td, 0) : (IntPtr)BitConverter.ToInt32(td, 0);
                if (hw != IntPtr.Zero && !IsWindow(hw)) dead.Add(new KeyValuePair<IntPtr, uint>(hw, BitConverter.ToUInt32(td, ps)));
            }
        }
        finally { if (buf != IntPtr.Zero) VirtualFreeEx(hp, buf, IntPtr.Zero, 0x8000 /* MEM_RELEASE */); CloseHandle(hp); }
        int removed = 0;
        foreach (var d in dead)   // gỡ sau khi đọc xong (gỡ trong lúc duyệt làm lệch thứ tự nút)
        {
            var nid = new NOTIFYICONDATA { cbSize = Marshal.SizeOf(typeof(NOTIFYICONDATA)), hWnd = d.Key, uID = d.Value };
            if (Shell_NotifyIcon(2 /* NIM_DELETE */, ref nid)) removed++;
        }
        return removed;
    }
}

// ===================== Biểu tượng ở khay hệ thống =====================
static class Tray
{
    static System.Windows.Forms.Form logForm;
    static volatile bool exiting;

    // Thêm quy tắc tường lửa Windows cho phép máy trạm vào máy chủ: mở cổng và cho phép chính "Quản lý văn bản đến.exe", ở mạng Riêng tư / Miền
    // và thêm mạng Công cộng nếu máy đang nối mạng loại đó (không thì máy trạm không vào được).
    // Xóa trước mọi quy tắc vào của exe này – kể cả quy tắc CHẶN Windows tự tạo khi ai đó bấm Cancel ở bảng hỏi tường lửa
    // (quy tắc chặn thắng quy tắc cho phép). Cần quyền quản trị: Windows hỏi xác nhận (UAC). Quy tắc cũ cùng tên được thay, không tạo trùng.
    // baoKetQua = false (lúc khởi động): chỉ báo khi không thành công.
    internal static void MoCongTuongLua(int port, bool baoKetQua = true)
    {
        string ten = "Quan ly van ban - cong " + port, exe = System.Reflection.Assembly.GetExecutingAssembly().Location;
        string mang = (MangDangDung() & 4) != 0 ? "private,domain,public" : "private,domain";
        var psi = new System.Diagnostics.ProcessStartInfo("cmd.exe",
            "/c netsh advfirewall firewall delete rule name=\"" + ten + "\" >nul & netsh advfirewall firewall delete rule name=all dir=in program=\"" + exe + "\" >nul" +
            " & netsh advfirewall firewall add rule name=\"" + ten + "\" dir=in action=allow protocol=TCP localport=" + port + " profile=" + mang +
            " && netsh advfirewall firewall add rule name=\"Quan ly van ban den.exe\" dir=in action=allow program=\"" + exe + "\" enable=yes profile=" + mang);
        psi.Verb = "runas"; psi.UseShellExecute = true; psi.WindowStyle = System.Diagnostics.ProcessWindowStyle.Hidden;
        string msg; var icon = System.Windows.Forms.MessageBoxIcon.Information;
        try
        {
            using (var p = System.Diagnostics.Process.Start(psi))
            {
                p.WaitForExit(15000);
                bool ok = p.HasExited && p.ExitCode == 0;
                msg = ok ? "Đã mở cổng " + port + " trên tường lửa Windows cho mạng Riêng tư và mạng Miền" +
                           (mang.Contains("public") ? ", và cho mạng Công cộng vì máy đang nối mạng loại này.\n\n" +
                             "Nên đổi mạng của máy chủ sang \"Riêng tư\" (Private) trong Cài đặt > Mạng và Internet > thuộc tính mạng đang dùng, " +
                             "rồi bấm lại mục này: an toàn hơn khi mang máy ra mạng công cộng." : ".")
                         : "Không mở được cổng (mã lỗi " + (p.HasExited ? p.ExitCode.ToString() : "quá thời gian") + "). Hãy nhờ người quản trị máy tính mở cổng TCP " + port + ".";
                if (!ok) icon = System.Windows.Forms.MessageBoxIcon.Warning;
                App.Log(ok ? "Đã mở cổng " + port + " trên tường lửa" : "Mở cổng tường lửa không thành công");
                if (ok && !baoKetQua) return;
            }
        }
        catch (System.ComponentModel.Win32Exception) { msg = "Chưa mở cổng: bạn đã bấm Không ở hộp xác nhận quyền quản trị của Windows.\n\n" +
            "Làm lại sau: chuột phải biểu tượng phần mềm ở khay hệ thống > Mở cổng " + port + " trên tường lửa."; icon = System.Windows.Forms.MessageBoxIcon.Warning; }
        System.Windows.Forms.MessageBox.Show(msg, "Quản lý văn bản – tường lửa", System.Windows.Forms.MessageBoxButtons.OK, icon);
    }

    // Khởi động máy chủ (trước khi mở cổng): tường lửa chưa cho phép "Quản lý văn bản đến.exe" hoặc đang chặn nó thì hỏi bằng tiếng Việt và
    // tự thêm quy tắc, thay cho bảng hỏi tiếng Anh của Windows (bấm nhầm Cancel ở đó là máy trạm không vào được).
    // Đã bấm "Không" thì ghi nhớ đường dẫn exe vào tuong-lua.txt cạnh exe, không hỏi lại (vẫn làm được bằng menu khay).
    internal static void KiemTraTuongLua(int port)
    {
        string exe = System.Reflection.Assembly.GetExecutingAssembly().Location;
        string nho = Path.Combine(Path.GetDirectoryName(exe), "tuong-lua.txt");
        bool choPhep = false, chan = false;
        try { DocTuongLua(exe, out choPhep, out chan); }
        catch (Exception e) { App.Log("Không đọc được quy tắc tường lửa: " + e.Message); return; }
        if (choPhep && !chan) return;
        try { if (!chan && File.Exists(nho) && string.Equals(File.ReadAllText(nho).Trim(), exe, StringComparison.OrdinalIgnoreCase)) return; } catch { }
        bool congCong = (MangDangDung() & 4) != 0;
        bool dongY = AskYesNo("Quản lý văn bản – tường lửa",
            chan ? "Tường lửa Windows đang CHẶN phần mềm, máy trạm trong mạng không vào được máy chủ" : "Cho phép phần mềm qua tường lửa Windows?",
            new[] {
                chan ? "Có thể do trước đây đã bấm Cancel / Hủy ở bảng hỏi của Windows." : "Cần cho phép thì máy trạm trong mạng mới vào được máy chủ.",
                "Bấm Có: phần mềm tự thêm quy tắc chỉ cho chính phần mềm này" + (congCong ? "." : ", ở mạng Riêng tư và mạng Miền (không mở cho mạng Công cộng)."),
                congCong ? "Máy đang nối mạng loại Công cộng nên mở cả cho loại mạng này; nên đổi mạng sang Riêng tư." : "",
                "Windows sẽ hỏi quyền quản trị: bấm Có (Yes). Chỉ cần làm một lần trên máy này.",
                "Bấm Không: nếu chỉ dùng phần mềm trên máy này.",
                "Làm sau được: chuột phải biểu tượng ở khay hệ thống > Mở cổng " + port + " trên tường lửa." }.Where(x => x != "").ToArray(),
            "Có", "Không", "server", true);
        if (dongY) MoCongTuongLua(port, false);
        else try { File.WriteAllText(nho, exe); } catch { }
    }
    // Loại mạng máy đang nối (bit: 1 Miền, 2 Riêng tư, 4 Công cộng); không đọc được thì coi như Riêng tư / Miền
    static int MangDangDung()
    {
        try
        {
            var t = Type.GetTypeFromProgID("HNetCfg.FwPolicy2");
            int m = t == null ? 0 : (int)t.InvokeMember("CurrentProfileTypes", System.Reflection.BindingFlags.GetProperty, null, Activator.CreateInstance(t), null) & 7;
            return m == 0 ? 3 : m;
        }
        catch { return 3; }
    }
    // Đọc quy tắc tường lửa (không cần quyền quản trị) qua COM HNetCfg.FwPolicy2: có quy tắc vào đang bật cho đúng exe này
    // ở loại mạng máy đang dùng không, loại Cho phép hay Chặn.
    static void DocTuongLua(string exe, out bool choPhep, out bool chan)
    {
        choPhep = chan = false;
        var t = Type.GetTypeFromProgID("HNetCfg.FwPolicy2");
        if (t == null) { choPhep = true; return; }   // không có tường lửa Windows: không cần làm gì
        object pol = Activator.CreateInstance(t);
        Func<object, string, object> lay = (o, ten) => o.GetType().InvokeMember(ten, System.Reflection.BindingFlags.GetProperty, null, o, null);
        foreach (object r in (System.Collections.IEnumerable)lay(pol, "Rules"))
        {
            if (!(bool)lay(r, "Enabled") || (int)lay(r, "Direction") != 1) continue;   // 1 = chiều vào
            string app = lay(r, "ApplicationName") as string;
            if (string.IsNullOrEmpty(app)) continue;
            try { app = Path.GetFullPath(Environment.ExpandEnvironmentVariables(app)); } catch { continue; }
            if (!string.Equals(app, exe, StringComparison.OrdinalIgnoreCase) || ((int)lay(r, "Profiles") & MangDangDung()) == 0) continue;
            if ((int)lay(r, "Action") == 1) choPhep = true; else chan = true;
        }
    }

    // Tắt máy chủ: hiện bảng "đang tự động sao lưu", sao lưu CSDL xong mới tắt.
    static void BackupThenExit(System.Windows.Forms.NotifyIcon ni)
    {
        if (exiting) return;
        exiting = true;
        var f = new System.Windows.Forms.Form();
        f.Text = "Quản lý văn bản – tắt máy chủ";
        f.FormBorderStyle = System.Windows.Forms.FormBorderStyle.FixedDialog;
        f.ControlBox = false; f.ShowInTaskbar = true; f.TopMost = true;
        f.StartPosition = System.Windows.Forms.FormStartPosition.CenterScreen;
        f.Font = new System.Drawing.Font("Segoe UI", 10.5f);
        f.BackColor = System.Drawing.Color.White;
        f.Icon = AppIcon(0);

        // Độ rộng bảng = dòng chữ dài nhất có thể hiện (kể cả tên tệp sao lưu dài nhất) -> chữ không phải xuống dòng
        var bold = new System.Drawing.Font(f.Font, System.Drawing.FontStyle.Bold);
        string t1 = "Đang tự động sao lưu dữ liệu trước khi tắt máy chủ...";
        string s1 = "Vui lòng chờ, không tắt máy tính. Máy chủ sẽ tự tắt khi sao lưu xong.";
        string sMau = "Bản sao lưu: data\\backup\\" + new string('0', 8) + "_Ban_sao_luu_vao_luc_00-00-00_ngay_00-00-0000.db";
        int w = Math.Max(TextW(t1, bold), Math.Max(TextW(s1, f.Font), TextW(sMau, f.Font)));
        w = Math.Max(520, w + 12);
        // Icon trạng thái bên trái (sao lưu -> xong / lỗi); chữ dời sang phải 46px
        var pic = IcoBox(f, "database-backup", 20, 22, 32);
        int x0 = pic != null ? 66 : 20;
        f.ClientSize = new System.Drawing.Size(x0 + w + 20, 136);

        var title = new System.Windows.Forms.Label();
        title.Text = t1;
        title.Font = bold;
        title.ForeColor = System.Drawing.Color.FromArgb(29, 78, 216);
        title.SetBounds(x0, 18, w, 24);
        var sub = new System.Windows.Forms.Label();
        sub.Text = s1;
        sub.ForeColor = System.Drawing.Color.FromArgb(75, 85, 99);
        sub.SetBounds(x0, 48, w, 24);
        var bar = new System.Windows.Forms.ProgressBar();
        bar.Style = System.Windows.Forms.ProgressBarStyle.Marquee; bar.MarqueeAnimationSpeed = 30;
        bar.SetBounds(x0, 90, w, 20);
        Action<string> setPic = n => { if (pic == null) return; var im = TrayIco(n, 32); if (im != null) pic.Image = im; };
        f.Controls.Add(title); f.Controls.Add(sub); f.Controls.Add(bar);

        f.Shown += (s, e) =>
        {
            var th = new Thread(() =>
            {
                var t0 = DateTime.Now;
                string file = null; string err = null;
                try { file = App.Backup(); App.Log("Đã tự động sao lưu trước khi tắt máy chủ: " + file); }
                catch (Exception ex) { err = App.LoiRo(ex) ?? ex.Message; App.Log("Lỗi sao lưu trước khi tắt: " + ex.Message); }
                var wait = TimeSpan.FromSeconds(1.5) - (DateTime.Now - t0);   // để người dùng kịp thấy bảng
                if (wait > TimeSpan.Zero) Thread.Sleep(wait);
                f.BeginInvoke((Action)(() =>
                {
                    if (err == null)
                    {
                        bar.Style = System.Windows.Forms.ProgressBarStyle.Continuous; bar.Value = 100;
                        title.Text = "Đã sao lưu xong. Đang tắt máy chủ...";
                        title.ForeColor = System.Drawing.Color.FromArgb(22, 163, 74);
                        setPic("check-circle");
                        sub.Text = "Bản sao lưu: data\\backup\\" + file;
                        var tm = new System.Windows.Forms.Timer(); tm.Interval = 1500;
                        tm.Tick += (s2, e2) => { tm.Stop(); ni.Visible = false; f.Close(); System.Windows.Forms.Application.Exit(); };
                        tm.Start();
                    }
                    else
                    {
                        bar.Style = System.Windows.Forms.ProgressBarStyle.Continuous; bar.Value = 0;
                        setPic("alert-triangle");
                        // thông báo lỗi dài (có đường dẫn tệp): cắt thành dòng tối đa 90 ký tự
                        if (AskYesNo("Quản lý văn bản", "Sao lưu không thành công. Vẫn tắt máy chủ?",
                            Regex.Matches(err, @".{1,90}(?=\s|$)|.{1,90}").Cast<Match>().Select(x => x.Value.Trim()).ToArray(), "Có", "Không")) { ni.Visible = false; f.Close(); System.Windows.Forms.Application.Exit(); }
                        else { exiting = false; f.Close(); }
                    }
                }));
            });
            th.IsBackground = true; th.Start();
        };
        f.Show();
    }

    // Biểu tượng phần mềm, lấy từ tệp app.ico nạp sẵn trong "Quản lý văn bản đến.exe" (build.bat: /resource:src\app.ico,AppIcon.ico)
    // -> không phụ thuộc tệp bên ngoài. size > 0: lấy đúng khung cỡ đó (nét nhất); 0: đủ mọi cỡ (cửa sổ tự chọn).
    internal static System.Drawing.Icon AppIcon(int size)
    {
        try
        {
            using (var s = System.Reflection.Assembly.GetExecutingAssembly().GetManifestResourceStream("AppIcon.ico"))
                if (s != null) return size > 0 ? new System.Drawing.Icon(s, size, size) : new System.Drawing.Icon(s);
        }
        catch (Exception e) { App.Log("Không đọc được biểu tượng nạp sẵn: " + e.Message); }
        try { return System.Drawing.Icon.ExtractAssociatedIcon(System.Reflection.Assembly.GetExecutingAssembly().Location); }
        catch { return System.Drawing.SystemIcons.Application; }
    }

    // Kích thước theo DPI màn hình (px ở 100%)
    static int Dpi(int px)
    {
        try { using (var g = System.Drawing.Graphics.FromHwnd(IntPtr.Zero)) return (int)Math.Round(px * g.DpiX / 96f); }
        catch { return px; }
    }

    // Icon Material Symbols (PNG 64px trong www\assets\icons\tray), thu nhỏ mịn về size px; thiếu tệp -> null
    static System.Drawing.Image TrayIco(string name, int size)
    {
        try
        {
            // App.WwwDir còn rỗng khi bảng "thiếu thành phần" hiện (trước lúc máy chủ khởi động) -> lấy www cạnh exe
            string f = Path.Combine(Path.Combine(Path.Combine(App.WwwDir ?? Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "www"), "assets"), "icons"), Path.Combine("tray", name + ".png"));
            if (!File.Exists(f)) return null;
            using (var src = new System.Drawing.Bitmap(f))
            {
                var bmp = new System.Drawing.Bitmap(size, size);
                using (var g = System.Drawing.Graphics.FromImage(bmp))
                {
                    g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                    g.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.HighQuality;
                    g.DrawImage(src, 0, 0, size, size);
                }
                return bmp;
            }
        }
        catch { return null; }
    }

    // Ô hình icon đặt sẵn vị trí (không có tệp icon thì không thêm gì)
    static System.Windows.Forms.PictureBox IcoBox(System.Windows.Forms.Control parent, string name, int x, int y, int size)
    {
        var img = TrayIco(name, size);
        if (img == null) return null;
        var p = new System.Windows.Forms.PictureBox();
        p.Image = img; p.SizeMode = System.Windows.Forms.PictureBoxSizeMode.Normal; p.BackColor = System.Drawing.Color.Transparent;
        p.SetBounds(x, y, size, size); parent.Controls.Add(p);
        return p;
    }

    // Icon trước chữ trên nút (cách 1 dấu cách): Có = tích xanh, Không = ✕ đỏ, Đóng = ✕ xanh
    internal static void BtnIco(System.Windows.Forms.Button b, string name)
    {
        var img = TrayIco(name, 20);
        if (img == null) return;
        b.Image = img; b.ImageAlign = System.Drawing.ContentAlignment.MiddleCenter;
        b.TextAlign = System.Drawing.ContentAlignment.MiddleCenter;
        b.TextImageRelation = System.Windows.Forms.TextImageRelation.ImageBeforeText;
        b.Text = " " + b.Text.Trim();
    }

    static int TextW(string s, System.Drawing.Font f)
    {
        return System.Windows.Forms.TextRenderer.MeasureText(s, f, new System.Drawing.Size(int.MaxValue, int.MaxValue),
            System.Windows.Forms.TextFormatFlags.SingleLine | System.Windows.Forms.TextFormatFlags.NoPadding).Width;
    }

    static System.Windows.Forms.Form NewDialog(string text)
    {
        var f = new System.Windows.Forms.Form();
        f.Text = text;
        f.FormBorderStyle = System.Windows.Forms.FormBorderStyle.FixedDialog;
        f.MaximizeBox = false; f.MinimizeBox = false; f.ShowInTaskbar = true; f.TopMost = true;
        f.StartPosition = System.Windows.Forms.FormStartPosition.CenterScreen;
        f.Font = new System.Drawing.Font("Segoe UI", 10.5f);
        f.BackColor = System.Drawing.Color.White;
        f.Icon = AppIcon(0);
        return f;
    }

    // Hộp hỏi Có/Không, tự giãn rộng theo dòng chữ dài nhất (không xuống dòng)
    internal static bool AskYesNo(string caption, string heading, string[] lines, string yes, string no, string icon = "alert-triangle", bool macDinhCo = false)
    {
        using (var f = NewDialog(caption))
        {
            var bold = new System.Drawing.Font(f.Font, System.Drawing.FontStyle.Bold);
            if (IcoBox(f, icon, 20, 20, 32) == null)   // thiếu tệp icon -> dùng icon cảnh báo của Windows
            {
                var ico = new System.Windows.Forms.PictureBox();
                ico.Image = System.Drawing.SystemIcons.Warning.ToBitmap(); ico.SetBounds(20, 20, 32, 32);
                f.Controls.Add(ico);
            }
            int x = 66, y = 20, w = TextW(heading, bold);
            foreach (var l in lines) w = Math.Max(w, TextW(l, f.Font));
            w += 12;
            var h = new System.Windows.Forms.Label(); h.Text = heading; h.Font = bold; h.SetBounds(x, y + 4, w, 24); f.Controls.Add(h);
            y += 40;
            foreach (var l in lines)
            {
                var lb = new System.Windows.Forms.Label(); lb.Text = l; lb.ForeColor = System.Drawing.Color.FromArgb(55, 65, 81);
                lb.SetBounds(x, y, w, 24); f.Controls.Add(lb); y += 26;
            }
            int cw = Math.Max(x + w + 20, 380);
            var bYes = new System.Windows.Forms.Button(); bYes.Text = yes; bYes.DialogResult = System.Windows.Forms.DialogResult.Yes;
            var bNo = new System.Windows.Forms.Button(); bNo.Text = no; bNo.DialogResult = System.Windows.Forms.DialogResult.No;
            bNo.SetBounds(cw - 20 - 96, y + 14, 96, 32); bYes.SetBounds(cw - 20 - 96 - 10 - 96, y + 14, 96, 32);
            BtnIco(bYes, "check-circle"); BtnIco(bNo, "x-circle");
            f.Controls.Add(bYes); f.Controls.Add(bNo);
            f.AcceptButton = bYes; f.CancelButton = bNo;
            f.ClientSize = new System.Drawing.Size(cw, y + 14 + 32 + 18);
            f.Shown += (s, e) => (macDinhCo ? bYes : bNo).Focus();   // mặc định chọn "Không" cho an toàn
            return f.ShowDialog() == System.Windows.Forms.DialogResult.Yes;
        }
    }

    // Đọc mục "Hỗ trợ phần mềm" trong www\lien-he\index.html (đọc lại mỗi lần mở -> sửa trang Liên hệ là bảng này đổi theo)
    static List<string[]> ReadSupportInfo(out string heading)
    {
        heading = "Hỗ trợ phần mềm";
        var rows = new List<string[]>();
        string html = File.ReadAllText(Path.Combine(App.WwwDir, "lien-he", "index.html"), Encoding.UTF8);
        var m = Regex.Match(html, "<h3[^>]*>\\s*(Hỗ trợ phần mềm[^<]*)</h3>.*?<dl[^>]*>(.*?)</dl>", RegexOptions.Singleline | RegexOptions.IgnoreCase);
        if (!m.Success) return rows;
        heading = WebUtility.HtmlDecode(m.Groups[1].Value).Trim();
        foreach (Match p in Regex.Matches(m.Groups[2].Value, "<dt[^>]*>(.*?)</dt>\\s*<dd[^>]*>(.*?)</dd>", RegexOptions.Singleline | RegexOptions.IgnoreCase))
        {
            Func<string, string> plain = s => Regex.Replace(WebUtility.HtmlDecode(Regex.Replace(s, "<[^>]+>", "")), "\\s+", " ").Trim();
            string nhan = plain(p.Groups[1].Value);
            foreach (string dong in Regex.Split(p.Groups[2].Value, "<br[^>]*>", RegexOptions.IgnoreCase))   // mỗi dòng một liên kết; dòng thứ hai trở đi không lặp lại nhãn
            {
                var href = Regex.Match(dong, "href\\s*=\\s*\"([^\"]+)\"", RegexOptions.IgnoreCase);
                rows.Add(new[] { nhan, plain(dong), href.Success ? WebUtility.HtmlDecode(href.Groups[1].Value) : null });
                nhan = "";
            }
        }
        return rows;
    }

    static System.Windows.Forms.Form supportForm;
    static void ShowSupport()
    {
        if (supportForm != null && !supportForm.IsDisposed) supportForm.Close();
        string heading; List<string[]> rows;
        try { rows = ReadSupportInfo(out heading); }
        catch (Exception ex) { System.Windows.Forms.MessageBox.Show("Không đọc được thông tin hỗ trợ: " + ex.Message, "Quản lý văn bản"); return; }
        if (rows.Count == 0)
        {
            System.Windows.Forms.MessageBox.Show("Không tìm thấy mục \"Hỗ trợ phần mềm\" trong trang Liên hệ (www\\lien-he\\index.html).", "Quản lý văn bản");
            return;
        }
        var f = NewDialog("Liên hệ hỗ trợ");
        var bold = new System.Drawing.Font(f.Font, System.Drawing.FontStyle.Bold);
        var big = new System.Drawing.Font("Segoe UI", 12f, System.Drawing.FontStyle.Bold);
        var xanh = System.Drawing.Color.FromArgb(21, 128, 61);   // xanh lá – màu chủ đạo mặc định của giao diện (#15803d)
        var h = new System.Windows.Forms.Label(); h.Text = heading; h.Font = big; h.ForeColor = xanh;
        // Icon: tiêu đề = tai nghe; từng dòng = người / điện thoại / thư (theo loại liên kết)
        int hx = IcoBox(f, "headset", 20, 16, 28) != null ? 56 : 20;
        int kx = 20 + 20 + 8;   // cột icon dòng (20px) + khoảng cách
        int lw = rows.Max(r => TextW(r[0] + ":", f.Font)) + 16;
        int vw = Math.Max(TextW(h.Text, big) + hx - kx - lw, rows.Max(r => TextW(r[1], bold))) + 16;
        h.SetBounds(hx, 18, kx + lw + vw - hx, 28); f.Controls.Add(h);
        int y = 58;
        foreach (var r in rows)
        {
            string rowIco = r[2] == null ? "user" : r[2].StartsWith("tel:") ? "phone" : r[2].StartsWith("mailto:") ? "mail" : "app-window";
            if (r[0] == "") y -= 9;   // các dòng cùng một nhãn (ba trang web) đứng sát nhau hơn
            else
            {
                IcoBox(f, rowIco, 20, y + 1, 20);
                var k = new System.Windows.Forms.Label(); k.Text = r[0] + ":"; k.ForeColor = System.Drawing.Color.FromArgb(107, 114, 128);
                k.SetBounds(kx, y, lw, 24); f.Controls.Add(k);
            }
            System.Windows.Forms.Label v;
            if (r[2] != null && (r[2].StartsWith("mailto:") || r[2].StartsWith("tel:") || r[2].StartsWith("http")))
            {
                var ll = new System.Windows.Forms.LinkLabel(); ll.LinkColor = xanh; ll.ActiveLinkColor = xanh;
                ll.LinkBehavior = System.Windows.Forms.LinkBehavior.NeverUnderline;
                string target = r[2];
                ll.LinkClicked += (s, e) => { try { System.Diagnostics.Process.Start(target); } catch { System.Windows.Forms.Clipboard.SetText(target.Substring(target.IndexOf(':') + 1)); System.Windows.Forms.MessageBox.Show(f, "Đã sao chép: " + target.Substring(target.IndexOf(':') + 1), "Liên hệ hỗ trợ"); } };
                v = ll;
            }
            else v = new System.Windows.Forms.Label();
            v.Text = r[1]; v.Font = bold; v.SetBounds(kx + lw, y, vw, 21); f.Controls.Add(v);
            y += 30;
        }
        var note = new System.Windows.Forms.Label();
        note.Text = "Phiên bản hiện tại đang sử dụng là:";
        note.Font = new System.Drawing.Font("Segoe UI", 9f); note.ForeColor = System.Drawing.Color.FromArgb(107, 114, 128);
        var ban = new System.Windows.Forms.Label(); ban.Text = App.PhienBan; ban.Font = new System.Drawing.Font(note.Font, System.Drawing.FontStyle.Bold);
        int nw = TextW(note.Text, note.Font) + 8, bw = TextW(ban.Text, ban.Font) + 12;
        int cw = Math.Max(Math.Max(kx + lw + vw, 20 + nw + bw) + 20, 360);
        int nx = (cw - nw - bw + 12) / 2;   // căn giữa cả dòng (12: phần chừa bên phải số phiên bản)
        note.SetBounds(nx, y + 6, nw, 20); f.Controls.Add(note);
        ban.SetBounds(nx + nw, y + 6, bw, 20); f.Controls.Add(ban);
        var ok = new System.Windows.Forms.Button(); ok.Text = "Đóng"; ok.DialogResult = System.Windows.Forms.DialogResult.OK;
        ok.SetBounds((cw - 96) / 2, y + 36, 96, 32); BtnIco(ok, "close"); f.Controls.Add(ok);
        f.AcceptButton = ok; f.CancelButton = ok;
        f.ClientSize = new System.Drawing.Size(cw, y + 36 + 32 + 16);
        ok.Click += (s, e) => f.Close();
        f.FormClosed += (s, e) => { supportForm = null; };
        supportForm = f;
        f.Show(); f.Activate();
    }

    public static void Run(int port, string dataDir, LogWriter log, bool openApp)
    {
        string url = "http://localhost:" + port;
        var ips = App.IpMay().Select(x => "http://" + x + ":" + port).ToList();

        var ni = new System.Windows.Forms.NotifyIcon();
        ni.Icon = AppIcon(System.Windows.Forms.SystemInformation.SmallIconSize.Width);   // đúng cỡ khay -> không bị nhòe
        AppWindowIcon.Start();   // biểu tượng nét cho cửa sổ phần mềm trên thanh tác vụ
        ni.Text = "Máy chủ Quản lý văn bản – cổng " + port;

        var menu = new System.Windows.Forms.ContextMenuStrip();
        // Icon menu (Material Symbols, PNG 64px trong www\assets\icons\tray), thu nhỏ theo DPI màn hình
        int icoSz = Dpi(16);
        menu.ImageScalingSize = new System.Drawing.Size(icoSz, icoSz);
        menu.ShowItemToolTips = true;
        Func<string, System.Drawing.Image> ico = name => TrayIco(name, icoSz);
        var open = new System.Windows.Forms.ToolStripMenuItem("Mở phần mềm", ico("app-window"));
        open.Font = new System.Drawing.Font(open.Font, System.Drawing.FontStyle.Bold);
        open.Click += (s, e) => Launcher.Launch(url);
        menu.Items.Add(open);
        menu.Items.Add("Thông tin máy chủ và nhật ký", ico("server"), (s, e) => ShowLog(log));
        menu.Items.Add("Mở thư mục dữ liệu", ico("folder-open"), (s, e) => System.Diagnostics.Process.Start("explorer.exe", "\"" + dataDir + "\""));
        // Có icon thì Windows không vẽ dấu tích, nên icon thể hiện trạng thái: tích xanh = đang bật, ✕ đỏ = đang tắt
        var icoOn = ico("check-circle"); var icoOff = ico("x-circle");
        var auto = new System.Windows.Forms.ToolStripMenuItem("Tự chạy máy chủ khi bật máy");
        Action autoShow = () =>
        {
            bool on = Launcher.AutoStartEnabled();
            auto.Checked = on && icoOn == null;   // chỉ dùng dấu tích mặc định khi thiếu tệp icon
            auto.Image = on ? icoOn : icoOff;
            auto.ToolTipText = on ? "Đang bật – bấm để tắt" : "Đang tắt – bấm để bật";
        };
        autoShow();
        auto.Click += (s, e) =>
        {
            try { Launcher.SetAutoStart(!Launcher.AutoStartEnabled(), port); autoShow(); }
            catch (Exception ex) { System.Windows.Forms.MessageBox.Show("Không đổi được: " + ex.Message, "Quản lý văn bản"); }
        };
        menu.Items.Add(auto);
        menu.Items.Add(new System.Windows.Forms.ToolStripSeparator());
        menu.Items.Add("Mở cổng " + port + " trên tường lửa", ico("server"), (s, e) => MoCongTuongLua(port));
        menu.Items.Add(new System.Windows.Forms.ToolStripSeparator());
        // Khay không đăng nhập nên không báo gì về bản mới ở đây: trang web hỏi tài khoản rồi chỉ cho quản trị viên xem
        menu.Items.Add("Cập nhật phần mềm", ico("refresh"), (s, e) => Launcher.Launch(url, "capnhat"));
        menu.Items.Add("Liên hệ hỗ trợ", ico("headset"), (s, e) => ShowSupport());
        menu.Items.Add(new System.Windows.Forms.ToolStripSeparator());
        bool dangHoiTat = false;   // hộp hỏi đang mở mà bấm lần nữa: không mở thêm hộp
        menu.Items.Add("Tắt máy chủ", ico("power"), (s, e) =>
        {
            if (dangHoiTat) return;
            dangHoiTat = true;
            bool tat = AskYesNo("Quản lý văn bản – tắt máy chủ", "Tắt máy chủ?", new[] {
                    "Các máy trạm sẽ không dùng được phần mềm cho tới khi bật lại.",
                    "Dữ liệu sẽ được tự động sao lưu trước khi tắt." }, "Có", "Không", "power");
            dangHoiTat = false;
            if (tat) BackupThenExit(ni);
        });
        // Windows tắt máy / khởi động lại / đăng xuất khi máy chủ đang chạy: sao lưu nhanh trước (không hiện bảng)
        Microsoft.Win32.SystemEvents.SessionEnding += (s, e) =>
        {
            if (exiting) return;
            exiting = true;
            try { App.Log("Windows đang tắt: đã tự động sao lưu " + App.Backup()); }
            catch (Exception ex) { App.Log("Windows đang tắt, sao lưu không thành công: " + ex.Message); }
            exiting = false;   // việc tắt máy có thể bị hủy: "Tắt máy chủ" và lần tắt máy sau vẫn phải chạy
        };
        ni.ContextMenuStrip = menu;
        ni.MouseDoubleClick += (s, e) => { if (e.Button == System.Windows.Forms.MouseButtons.Left) Launcher.Launch(url); };
        TrayCleaner.Purge(dataDir);   // xóa biểu tượng "ma" của lần máy chủ bị ngắt đột ngột trước đó (Windows 10 và 11)
        // Lỗi nặng làm máy chủ dừng ngang / tiến trình kết thúc: gỡ biểu tượng khỏi khay trước (tránh để lại biểu tượng "ma")
        AppDomain.CurrentDomain.UnhandledException += (s, e) => { try { ni.Visible = false; } catch { } };
        AppDomain.CurrentDomain.ProcessExit += (s, e) => { try { ni.Visible = false; } catch { } };
        ni.Visible = true;
        TrayCleaner.Remember(dataDir, ni);
        ni.ShowBalloonTip(6000, "Máy chủ Quản lý văn bản đang chạy",
            (ips.Count > 0 ? "Máy trạm vào: " + string.Join(" , ", ips) + "\n" : "") + "Chuột phải biểu tượng này để xem thông tin hoặc tắt máy chủ.",
            System.Windows.Forms.ToolTipIcon.Info);

        string ngayBaoHan = "";
        Action baoHan = () =>
        {
            if (DateTime.Now.Hour < 7 || ngayBaoHan == DateTime.Now.ToString("yyyy-MM-dd")) return;
            ngayBaoHan = DateTime.Now.ToString("yyyy-MM-dd");
            int[] k; try { k = App.DemHan(); } catch { return; }
            if (k[0] + k[1] == 0) return;
            ni.ShowBalloonTip(15000, "Văn bản cần xử lý gấp",
                (k[0] > 0 ? k[0] + " văn bản đã QUÁ HẠN xử lý" : "") + (k[0] > 0 && k[1] > 0 ? "\n" : "") + (k[1] > 0 ? k[1] + " văn bản đến hạn xử lý hôm nay" : "") +
                "\nBấm vào đây để mở phần mềm.", System.Windows.Forms.ToolTipIcon.Warning);
        };
        ni.BalloonTipClicked += (s, e) => { if (ni.BalloonTipTitle == "Văn bản cần xử lý gấp") Launcher.Launch(url); };
        var hen = new System.Windows.Forms.Timer(); hen.Interval = 60 * 1000;   // lần đầu sau 1 phút (sau thông báo "đang chạy"), rồi 30 phút / lần
        hen.Tick += (s, e) => { hen.Interval = 30 * 60 * 1000; baoHan(); };
        hen.Start();

        // Chạy thử: QLVB_THU_TAT=số giây -> tự "Tắt máy chủ" (bỏ qua hộp xác nhận) sau số giây đó
        int thuTat;
        if (int.TryParse(Environment.GetEnvironmentVariable("QLVB_THU_TAT"), out thuTat) && thuTat > 0)
        {
            var tt = new System.Windows.Forms.Timer(); tt.Interval = thuTat * 1000;
            tt.Tick += (s, e) => { tt.Stop(); BackupThenExit(ni); };
            tt.Start();
        }
        if (openApp) { try { Launcher.Launch(url); } catch (Exception ex) { Console.WriteLine("Không mở được cửa sổ phần mềm: " + ex.Message); } }
        System.Windows.Forms.Application.Run();
        ni.Visible = false;
        ni.Dispose();
    }

    static void ShowLog(LogWriter log)
    {
        if (logForm != null && !logForm.IsDisposed) { logForm.WindowState = System.Windows.Forms.FormWindowState.Normal; logForm.Activate(); return; }
        var f = new System.Windows.Forms.Form();
        f.Text = "Máy chủ Quản lý văn bản – thông tin và nhật ký";
        f.Width = 820; f.Height = 480; f.StartPosition = System.Windows.Forms.FormStartPosition.CenterScreen;
        f.Icon = AppIcon(0);
        var tb = new System.Windows.Forms.TextBox();
        tb.Multiline = true; tb.ReadOnly = true; tb.WordWrap = false;
        tb.ScrollBars = System.Windows.Forms.ScrollBars.Both; tb.Dock = System.Windows.Forms.DockStyle.Fill;
        tb.Font = new System.Drawing.Font("Consolas", 10f); tb.BackColor = System.Drawing.Color.White;
        f.Controls.Add(tb);
        int seen = -1;
        Action refresh = () =>
        {
            if (seen == log.Version) return;
            seen = log.Version;
            tb.Text = log.Text.Replace("\r\n", "\n").Replace("\n", "\r\n");
            tb.SelectionStart = tb.TextLength; tb.ScrollToCaret();
        };
        var timer = new System.Windows.Forms.Timer(); timer.Interval = 1000; timer.Tick += (s, e) => refresh();
        f.Shown += (s, e) => { refresh(); timer.Start(); };
        f.FormClosed += (s, e) => { timer.Stop(); timer.Dispose(); logForm = null; };
        logForm = f;
        f.Show();
    }
}

// ===== Đọc chữ trong tệp PDF (tìm theo nội dung tệp đính kèm) =====
// Chỉ đọc được PDF có lớp chữ (lưu/in ra PDF từ Word, Excel, trình duyệt…). PDF chụp / scan chỉ có ảnh: không có chữ để đọc.
// Hỗ trợ: nén FlateDecode, đối tượng nằm trong object stream (PDF 1.5+), phông có bảng ToUnicode (chữ tiếng Việt).
// shortcut: không đọc PDF có mật khẩu / mã hóa và chữ nằm trong Form XObject; cần thì bổ sung.
static class PdfText
{
    static readonly Encoding L1 = Encoding.GetEncoding(28591);   // 1 byte = 1 ký tự, giữ nguyên dữ liệu nhị phân
    const int MAX_CHU = 300000;
    // Giới hạn cho mỗi tệp (chống PDF độc làm treo / tràn bộ nhớ máy chủ): tổng dữ liệu giải nén, thời gian đọc, số mã trong bảng ToUnicode
    const long MAX_GIAI_NEN = 96L * 1024 * 1024;
    const int MAX_GIAY = 15, MAX_MA = 200000;
    [ThreadStatic] static long daGiaiNen, daDung;
    [ThreadStatic] static Dictionary<int, Font> phongDaDoc, bangMaDaDoc;   // phông / bảng ToUnicode theo số đối tượng: đọc một lần cho cả tệp
    [ThreadStatic] static int tongMa;   // tổng số mã đã ghi của mọi bảng ToUnicode trong tệp
    const int MAX_TONG_MA = 1000000;
    // Regex có hạn giờ: dữ liệu độc làm một lần so khớp chạy lâu thì dừng (bị bắt ở DocChuTep, ghi nhật ký)
    static readonly TimeSpan HAN_REGEX = TimeSpan.FromSeconds(2);
    static readonly Regex RE_BFCHAR = new Regex(@"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]*)>", RegexOptions.None, HAN_REGEX);
    static readonly Regex RE_BFRANGE = new Regex(@"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(<[0-9A-Fa-f]*>|\[[^\]]{0,4096}\])", RegexOptions.None, HAN_REGEX);
    const long MAX_DUNG = 64L * 1024 * 1024;   // tổng số ký tự dựng ra từ dữ liệu stream (nội dung trang, object stream)
    const int MAX_CMAP = 4 * 1024 * 1024;
    static void Tieu(long n)
    {
        daDung += n;
        if (daDung > MAX_DUNG) throw new InvalidDataException("dữ liệu trong tệp quá lớn, bỏ qua tệp");
        KiemGio();
    }
    [ThreadStatic] static DateTime hetGio;
    static void KiemGio() { if (DateTime.UtcNow > hetGio) throw new TimeoutException("đọc quá " + MAX_GIAY + " giây, bỏ qua tệp"); }

    class Obj { public string Dict; public byte[] Data; public int Vt; }   // Vt: vị trí trong tệp, sau thay trước
    class Font { public int N = 1; public Dictionary<int, string> Map; public bool BoQua; }

    public static string Extract(byte[] pdf)
    {
        daGiaiNen = 0; daDung = 0; tongMa = 0; hetGio = DateTime.UtcNow.AddSeconds(MAX_GIAY);
        phongDaDoc = new Dictionary<int, Font>(); bangMaDaDoc = new Dictionary<int, Font>();
        try { return DocTep(pdf); }
        finally { phongDaDoc = bangMaDaDoc = null; }   // luồng nền dùng lại: không giữ bảng mã của tệp trước
    }
    static string DocTep(byte[] pdf)
    {
        string s = L1.GetString(pdf);
        if (!s.StartsWith("%PDF") || Regex.IsMatch(s, @"/Encrypt\s")) return "";
        var objs = DocDoiTuong(s, pdf);
        var sb = new StringBuilder();
        foreach (var kv in objs.OrderBy(k => k.Key))
        {
            if (!Regex.IsMatch(kv.Value.Dict, @"/Type\s*/Page(?![A-Za-z])")) continue;
            KiemGio();
            DocTrang(kv.Value.Dict, objs, sb);
            sb.Append('\n');
            if (sb.Length > MAX_CHU) break;
        }
        string t = Regex.Replace(sb.ToString(), @"[\x00-\x08\x0B\x0C\x0E-\x1F�]", " ");
        t = Regex.Replace(App.Nfc(t), @"[ \t]+", " ");
        t = Regex.Replace(t, @"\s*\n\s*", "\n").Trim();
        return t.Length > MAX_CHU ? t.Substring(0, MAX_CHU) : t;
    }

    // Đọc lần lượt "n g obj … endobj" (bỏ qua dữ liệu trong stream), rồi bung các object stream
    static Dictionary<int, Obj> DocDoiTuong(string s, byte[] pdf)
    {
        var objs = new Dictionary<int, Obj>();
        var re = new Regex(@"(\d{1,9})\s+\d{1,9}\s+obj\b", RegexOptions.None, HAN_REGEX);   // {1,9}: dãy chữ số rất dài không làm so khớp chậm theo bình phương
        int pos = 0;
        while (true)
        {
            var m = re.Match(s, pos);
            if (!m.Success) break;
            KiemGio();
            int start = m.Index + m.Length, eo = s.IndexOf("endobj", start, StringComparison.Ordinal);
            if (eo < 0) break;
            int st = s.IndexOf("stream", start, eo - start, StringComparison.Ordinal);
            var o = new Obj { Vt = m.Index };
            if (st >= 0 && st < eo)
            {
                o.Dict = s.Substring(start, st - start);
                int ds = st + 6;
                if (ds < s.Length && s[ds] == '\r') ds++;
                if (ds < s.Length && s[ds] == '\n') ds++;
                int es = s.IndexOf("endstream", ds, StringComparison.Ordinal);
                if (es < 0) break;
                int len = es - ds, L;
                var lm = Regex.Match(o.Dict, @"/Length\s+(\d+)(?!\d|\s+\d+\s+R)");
                if (lm.Success && int.TryParse(lm.Groups[1].Value, out L) && L <= len) len = L;
                var raw = new byte[len];
                Buffer.BlockCopy(pdf, ds, raw, 0, len);
                o.Data = GiaiMa(o.Dict, raw);
                eo = s.IndexOf("endobj", es, StringComparison.Ordinal);
                if (eo < 0) eo = s.Length - 6;
            }
            else o.Dict = s.Substring(start, eo - start);
            objs[int.Parse(m.Groups[1].Value)] = o;   // cập nhật nối tiếp (incremental update): bản sau thay bản trước
            pos = eo + 6;
        }
        foreach (var o in objs.Values.Where(x => x.Data != null && Regex.IsMatch(x.Dict, @"/Type\s*/ObjStm")).OrderBy(x => x.Vt).ToList())
        {
            int first = So(o.Dict, "First");
            Tieu(o.Data.Length);
            string t = L1.GetString(o.Data);
            if (first <= 0 || first > t.Length) continue;
            var h = t.Substring(0, first).Split(new[] { ' ', '\r', '\n', '\t' }, StringSplitOptions.RemoveEmptyEntries).Select(x => { int v; int.TryParse(x, out v); return v; }).ToArray();
            for (int i = 0, truoc = -1; i + 1 < h.Length; i += 2)
            {
                if (h[i + 1] <= truoc) break;   // vị trí phải tăng dần: không cho các đối tượng chồng lên nhau (nhân bộ nhớ)
                truoc = h[i + 1];
                int a = first + h[i + 1], b = i + 3 < h.Length ? first + h[i + 3] : t.Length;
                Obj cu;   // cũng vậy: bản nằm sau trong tệp thay bản trước
                if (a < t.Length && b > a && !(objs.TryGetValue(h[i], out cu) && cu.Vt > o.Vt))
                { int dai = Math.Min(b, t.Length) - a; Tieu(dai); objs[h[i]] = new Obj { Vt = o.Vt, Dict = t.Substring(a, dai) }; }
            }
        }
        return objs;
    }

    static byte[] GiaiMa(string dict, byte[] raw)
    {
        if (!Regex.IsMatch(dict, @"/Filter")) return raw;
        if (!Regex.IsMatch(dict, @"/Filter\s*\[?\s*/FlateDecode\s*\]?")) return null;   // ảnh JPEG, mã khác: không phải chữ
        if (raw.Length < 3) return null;
        var o = new MemoryStream();
        try
        {
            using (var z = new System.IO.Compression.DeflateStream(new MemoryStream(raw, 2, raw.Length - 2), System.IO.Compression.CompressionMode.Decompress))
            {
                var buf = new byte[65536]; int n;
                while ((n = z.Read(buf, 0, buf.Length)) > 0)
                {
                    o.Write(buf, 0, n); daGiaiNen += n;
                    if (daGiaiNen > MAX_GIAI_NEN) throw new InvalidDataException("dữ liệu giải nén quá " + (MAX_GIAI_NEN >> 20) + " MB, bỏ qua tệp");
                }
            }
        }
        catch { if (daGiaiNen > MAX_GIAI_NEN) throw; }   // dữ liệu hỏng ở đuôi: giữ phần đã giải được; vượt giới hạn: bỏ cả tệp
        return o.Length > 0 ? o.ToArray() : null;
    }

    // Giá trị của khóa /key trong từ điển: "<<…>>", "[…]", "n g R" hoặc một từ
    static string GiaTri(string dict, string key)
    {
        if (dict == null) return null;
        var m = Regex.Match(dict, "/" + key + @"(?=[\s/<\[(])");
        if (!m.Success) return null;
        int i = m.Index + m.Length;
        while (i < dict.Length && char.IsWhiteSpace(dict[i])) i++;
        if (i >= dict.Length) return null;
        if (dict.Substring(i).StartsWith("<<")) return CanBang(dict, i, "<<", ">>");
        if (dict[i] == '[') return CanBang(dict, i, "[", "]");
        var r = Regex.Match(dict.Substring(i), @"^\d+\s+\d+\s+R");
        if (r.Success) return r.Value;
        var w = Regex.Match(dict.Substring(i), @"^/?[^\s/<>\[\]()]+");
        return w.Success ? w.Value : null;
    }
    static string CanBang(string s, int i, string mo, string dong)
    {
        int sau = 0;
        for (int j = i; j < s.Length; j++)
        {
            if (string.CompareOrdinal(s, j, mo, 0, mo.Length) == 0) { sau++; j += mo.Length - 1; }
            else if (string.CompareOrdinal(s, j, dong, 0, dong.Length) == 0) { sau--; j += dong.Length - 1; if (sau == 0) return s.Substring(i, j + 1 - i); }
        }
        return s.Substring(i);
    }
    static int So(string dict, string key) { int v; return int.TryParse(GiaTri(dict, key), out v) ? v : 0; }
    static int Ref(string v) { var m = Regex.Match(v ?? "", @"^(\d{1,9})\s+\d+\s+R"); return m.Success ? int.Parse(m.Groups[1].Value) : -1; }
    static string Giai(string v, Dictionary<int, Obj> objs)   // giá trị là tham chiếu "n g R": lấy từ điển của đối tượng đó
    {
        int n = Ref(v); Obj o;
        return n < 0 ? v : objs.TryGetValue(n, out o) ? o.Dict : null;
    }

    static void DocTrang(string page, Dictionary<int, Obj> objs, StringBuilder sb)
    {
        // Resources có thể kế thừa từ nút cha (/Parent)
        string res = null, cur = page;
        for (int k = 0; k < 20 && cur != null && res == null; k++)
        {
            res = Giai(GiaTri(cur, "Resources"), objs);
            if (res == null) cur = Giai(GiaTri(cur, "Parent"), objs);
        }
        var fonts = new Dictionary<string, Font>();
        string fd = Giai(GiaTri(res, "Font"), objs);
        if (fd != null)
            foreach (Match m in Regex.Matches(fd, @"/([^\s/\[\]<>()]+)\s+(\d{1,9})\s+\d{1,9}\s+R"))
            {
                Obj fo;
                int so = int.Parse(m.Groups[2].Value);
                Font f;
                if (!phongDaDoc.TryGetValue(so, out f) && objs.TryGetValue(so, out fo)) phongDaDoc[so] = f = DocPhong(fo.Dict, objs);
                if (f != null) fonts[m.Groups[1].Value] = f;
            }
        string cv = GiaTri(page, "Contents");
        if (cv == null) return;
        Obj oc;
        if (objs.TryGetValue(Ref(cv), out oc) && oc.Data == null) cv = oc.Dict;   // trỏ tới một đối tượng là mảng các stream
        var nd = new StringBuilder();
        var daLay = new HashSet<int>();   // một stream được nhắc nhiều lần trong Contents: chỉ lấy một lần
        foreach (Match m in Regex.Matches(cv, @"(\d{1,9})\s+\d{1,9}\s+R"))
        {
            Obj o; int so = int.Parse(m.Groups[1].Value);
            if (daLay.Add(so) && objs.TryGetValue(so, out o) && o.Data != null) { Tieu(o.Data.Length); nd.Append(L1.GetString(o.Data)).Append('\n'); }
        }
        DocNoiDung(nd.ToString(), fonts, sb);
    }

    static Font DocPhong(string fd, Dictionary<int, Obj> objs)
    {
        var f = new Font();
        Obj tu;
        int n = Ref(GiaTri(fd, "ToUnicode"));
        Font daCo;
        if (n >= 0 && bangMaDaDoc.TryGetValue(n, out daCo)) return daCo;   // nhiều phông dùng chung một bảng: dùng chung, không đọc lại
        if (n >= 0 && objs.TryGetValue(n, out tu) && tu.Data != null) { DocCMap(L1.GetString(tu.Data), f); bangMaDaDoc[n] = f; }
        else if (Regex.IsMatch(fd ?? "", @"/Subtype\s*/Type0")) f.BoQua = true;   // phông CID không có bảng chữ: không đọc được
        return f;
    }

    static void DocCMap(string t, Font f)
    {
        f.Map = new Dictionary<int, string>();
        int ghi = 0;   // tổng số lần ghi mã (các khoảng trùng nhau không được vượt giới hạn)
        var cs = Regex.Match(t, @"begincodespacerange\s*<([0-9A-Fa-f]+)>");
        if (cs.Success) f.N = Math.Max(1, cs.Groups[1].Value.Length / 2);
        if (t.Length > MAX_CMAP) t = t.Substring(0, MAX_CMAP);   // bảng ToUnicode thật chỉ vài trăm KB
        foreach (string blk in Khoi(t, "beginbfchar", "endbfchar"))
            foreach (Match m in RE_BFCHAR.Matches(blk))
            { if (++ghi > MAX_MA || ++tongMa > MAX_TONG_MA) return; f.Map[Hex(m.Groups[1].Value)] = U16(m.Groups[2].Value); }
        foreach (string blk in Khoi(t, "beginbfrange", "endbfrange"))
            foreach (Match m in RE_BFRANGE.Matches(blk))
            {
                int lo = Hex(m.Groups[1].Value), hi = Math.Min(Hex(m.Groups[2].Value), lo + 65535);
                string d = m.Groups[3].Value;
                if (d[0] == '[')
                {
                    var ds = Regex.Matches(d, @"<([0-9A-Fa-f]*)>");
                    for (int c = lo; c <= hi && c - lo < ds.Count; c++) { if (++ghi > MAX_MA || ++tongMa > MAX_TONG_MA) return; f.Map[c] = U16(ds[c - lo].Groups[1].Value); }
                    KiemGio();
                }
                else
                {
                    string b = U16(d.Trim('<', '>'));
                    if (b.Length == 0) continue;
                    for (int c = lo; c <= hi; c++) { if (++ghi > MAX_MA || ++tongMa > MAX_TONG_MA) return; f.Map[c] = b.Substring(0, b.Length - 1) + (char)(b[b.Length - 1] + (c - lo)); }
                    KiemGio();
                }
            }
    }
    // Các đoạn nằm giữa "đầu" … "cuối" (tìm tuần tự, không quay lui: tránh regex lười chạy bậc hai khi thiếu dấu kết thúc)
    static IEnumerable<string> Khoi(string t, string dau, string cuoi)
    {
        int i = 0;
        while (true)
        {
            int a = t.IndexOf(dau, i, StringComparison.Ordinal); if (a < 0) yield break;
            a += dau.Length;
            int b = t.IndexOf(cuoi, a, StringComparison.Ordinal); if (b < 0) yield break;
            KiemGio();
            yield return t.Substring(a, b - a);
            i = b + cuoi.Length;
        }
    }
    static string U16(string hex)
    {
        if (hex.Length > 128) return "";   // một mã thật chỉ ứng với vài ký tự; chuỗi dài lặp cho nhiều mã làm cạn bộ nhớ
        var sb = new StringBuilder();
        for (int i = 0; i + 3 < hex.Length; i += 4) sb.Append((char)Hex(hex.Substring(i, 4)));
        if (hex.Length == 2) sb.Append((char)Hex(hex));
        return sb.ToString();
    }
    // Số hex trong PDF (hỏng / quá dài thì coi như 0, không làm hỏng cả tệp)
    static int Hex(string h)
    {
        int v;
        return h.Length <= 7 && int.TryParse(h, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out v) ? v : 0;
    }

    // Đọc lệnh vẽ chữ của trang: Tf (chọn phông), Tj ' " TJ (chữ); lệnh chuyển dòng/vị trí thêm khoảng trắng
    static void DocNoiDung(string t, Dictionary<string, Font> fonts, StringBuilder sb)
    {
        Font font = null;
        var st = new List<object>();
        int i = 0, n = t.Length;
        Action cach = () => { if (sb.Length > 0 && sb[sb.Length - 1] != ' ' && sb[sb.Length - 1] != '\n') sb.Append(' '); };
        int dem = 0;
        while (i < n && sb.Length <= MAX_CHU)
        {
            if (++dem % 20000 == 0) KiemGio();
            if (st.Count > 20000) break;   // trang thật không có lệnh nào nhiều tham số như vậy: tệp cố ý làm chậm / tràn bộ nhớ
            char c = t[i];
            if (char.IsWhiteSpace(c)) { i++; continue; }
            if (c == '%') { while (i < n && t[i] != '\n' && t[i] != '\r') i++; continue; }
            if (c == '(') { st.Add(new Chuoi { B = ChuoiThuong(t, ref i) }); continue; }
            if (c == '<')
            {
                if (i + 1 < n && t[i + 1] == '<') { var d = CanBang(t, i, "<<", ">>"); i += d.Length; st.Add(d); continue; }
                int e = t.IndexOf('>', i); if (e < 0) break;
                string hex = Regex.Replace(t.Substring(i + 1, e - i - 1), @"[^0-9A-Fa-f]", "");
                if (hex.Length % 2 == 1) hex += "0";
                var sbh = new StringBuilder();
                for (int k = 0; k + 1 < hex.Length; k += 2) sbh.Append((char)Hex(hex.Substring(k, 2)));
                st.Add(new Chuoi { B = sbh.ToString() }); i = e + 1; continue;
            }
            if (c == '[') { st.Add("["); i++; continue; }
            if (c == ']')
            {
                int k = st.LastIndexOf("["); var mang = new List<object>();
                if (k >= 0) { mang = st.GetRange(k + 1, st.Count - k - 1); st.RemoveRange(k, st.Count - k); }
                st.Add(mang); i++; continue;
            }
            if (c == '/') { int k = i + 1; while (k < n && "()<>[]{}/% \t\r\n\f".IndexOf(t[k]) < 0) k++; st.Add(t.Substring(i, k - i)); i = k; continue; }
            if (char.IsDigit(c) || c == '-' || c == '+' || c == '.')
            {
                int k = i + 1; while (k < n && (char.IsDigit(t[k]) || t[k] == '.')) k++;
                double v; double.TryParse(t.Substring(i, k - i), NumberStyles.Float, CultureInfo.InvariantCulture, out v);
                st.Add(v); i = k; continue;
            }
            int j = i; while (j < n && "()<>[]{}/% \t\r\n\f".IndexOf(t[j]) < 0) j++;
            if (j == i) j = i + 1;
            string op = t.Substring(i, j - i); i = j;
            switch (op)
            {
                case "Tf":
                    if (st.Count >= 2 && st[st.Count - 2] is string) { Font f; font = fonts.TryGetValue(((string)st[st.Count - 2]).TrimStart('/'), out f) ? f : null; }
                    break;
                case "Tj": case "'": case "\"":
                    if (op != "Tj") cach();
                    if (st.Count > 0 && st[st.Count - 1] is Chuoi) sb.Append(DichChu(((Chuoi)st[st.Count - 1]).B, font));
                    break;
                case "TJ":
                    if (st.Count > 0 && st[st.Count - 1] is List<object>)
                        foreach (var x in (List<object>)st[st.Count - 1])
                        {
                            if (sb.Length > MAX_CHU) break;   // một mảng có thể chứa hàng nghìn chuỗi
                            if (x is Chuoi) sb.Append(DichChu(((Chuoi)x).B, font));
                            else if (x is double && (double)x < -250) cach();
                        }
                    break;
                case "Td": case "TD":   // dịch ngang trong cùng dòng (trình duyệt đặt từng chữ một): không thêm khoảng trắng
                    if (st.Count < 2 || !(st[st.Count - 1] is double) || !(st[st.Count - 2] is double)
                        || Math.Abs((double)st[st.Count - 1]) > 0.01 || (double)st[st.Count - 2] < 0) cach();
                    break;
                case "T*": case "Tm": case "BT": case "ET": cach(); break;
                case "BI":   // ảnh nhúng: bỏ qua tới EI
                    { var m = RE_EI.Match(t, i); i = m.Success ? m.Index + m.Length : n; }
                    break;
            }
            st.Clear();
        }
    }
    class Chuoi { public string B; }
    static readonly Regex RE_EI = new Regex(@"\sEI(?=\s|$)");   // hết ảnh nhúng BI … ID … EI

    static string ChuoiThuong(string t, ref int i)   // chuỗi (…) có ngoặc lồng, ký tự thoát \n \( \ddd
    {
        var sb = new StringBuilder(); int sau = 0, n = t.Length;
        i++;
        while (i < n)
        {
            char c = t[i++];
            if (c == '\\' && i < n)
            {
                char e = t[i++];
                switch (e)
                {
                    case 'n': sb.Append('\n'); break;
                    case 'r': sb.Append('\r'); break;
                    case 't': sb.Append('\t'); break;
                    case 'b': sb.Append('\b'); break;
                    case 'f': sb.Append('\f'); break;
                    case '\r': if (i < n && t[i] == '\n') i++; break;
                    case '\n': break;
                    default:
                        if (e >= '0' && e <= '7')
                        {
                            int v = e - '0';
                            for (int k = 0; k < 2 && i < n && t[i] >= '0' && t[i] <= '7'; k++) v = v * 8 + (t[i++] - '0');
                            sb.Append((char)(v & 0xFF));
                        }
                        else sb.Append(e);
                        break;
                }
            }
            else if (c == '(') { sau++; sb.Append(c); }
            else if (c == ')') { if (sau == 0) break; sau--; sb.Append(c); }
            else sb.Append(c);
        }
        return sb.ToString();
    }

    static string DichChu(string b, Font f)
    {
        if (f == null || f.Map == null) return f != null && f.BoQua ? "" : b;   // phông thường không có bảng: coi như Latin
        var sb = new StringBuilder();
        for (int i = 0; i + f.N <= b.Length && sb.Length <= MAX_CHU; i += f.N)
        {
            int code = 0;
            for (int k = 0; k < f.N; k++) code = code * 256 + b[i + k];
            string u;
            if (f.Map.TryGetValue(code, out u)) sb.Append(u);
        }
        return sb.ToString();
    }
}
