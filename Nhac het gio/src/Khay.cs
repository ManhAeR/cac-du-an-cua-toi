using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

// Biểu tượng khay hệ thống và vòng lặp chính.
class Khay : ApplicationContext
{
    const string KhoaChay = @"Software\Microsoft\Windows\CurrentVersion\Run", TenChay = "NhacHetGio", Ten = "Nhắc hết giờ";
    const ulong Phut = 60 * 1000, Gio = 60 * Phut;

    static readonly string ThuMuc = Path.GetDirectoryName(Application.ExecutablePath);
    readonly string fileCaiDat = Path.Combine(ThuMuc, "gio-lam.ini"), fileTrangThai = Path.Combine(ThuMuc, "trang-thai.ini");
    readonly DongHo dongHo = new DongHo();
    readonly EventWaitHandle goiMo;
    readonly NotifyIcon bieuTuong = new NotifyIcon();
    readonly ToolStripMenuItem dongTrangThai = new ToolStripMenuItem { Enabled = false };
    readonly ToolStripMenuItem capNhat = new ToolStripMenuItem("Kiểm tra cập nhật", Hinh.Nho("refresh", 16));
    readonly ToolStripMenuItem dong = new ToolStripMenuItem("Tắt phần mềm", Hinh.Nho("power", 16));
    readonly System.Windows.Forms.Timer nhip = new System.Windows.Forms.Timer { Interval = 500 };

    LichLam lich;
    TrangThai tt = new TrangThai();
    BoNhac boNhac;
    BaoDong baoDong;
    CuaSoDatGio datGio;
    CuaSoGioiThieu gioiThieu;
    DateTime luuLuc;
    bool daBaoMatMang;

    BanMoi banMoi;
    bool dangCapNhat, bongCapNhat;
    ulong lanKiemToi = DongHo.Tick() + Phut;
    volatile Action xong; // việc luồng nền làm xong, chờ Nhip() xử lý trên luồng giao diện

    public Khay(EventWaitHandle goiMo, bool moCuaSo, bool vuaCapNhat)
    {
        this.goiMo = goiMo;
        lich = LichLam.Doc(CaiDatMacDinh());
        if (!File.Exists(fileCaiDat)) GhiFile(fileCaiDat, CaiDatMacDinh());
        try { if (File.Exists(fileTrangThai)) tt = TrangThai.Doc(File.ReadAllLines(fileTrangThai)); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        boNhac = new BoNhac(lich, tt);

        var menu = new ContextMenuStrip();
        int co = Hinh.TheoManHinh(16);
        menu.ImageScalingSize = new Size(co, co);
        menu.Items.Add(dongTrangThai);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Đặt thời gian nghỉ", Hinh.Nho("alarm-clock", 16), delegate { MoDatGio(); });
        menu.Items.Add("Ngày nghỉ lễ trong năm", Hinh.Nho("calendar-days", 16), delegate { Process.Start("notepad.exe", "\"" + fileCaiDat + "\""); });
        menu.Items.Add(capNhat);
        menu.Items.Add("Giới thiệu && Hướng dẫn", Hinh.Nho("info-circle", 16), delegate { MoGioiThieu(); });
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(dong);
        capNhat.Click += delegate { if (banMoi != null) HoiCai(); else KiemCapNhat(true); };
        dong.Click += delegate { ExitThread(); };

        bieuTuong.Icon = Hinh.PhanMem(SystemInformation.SmallIconSize.Width);
        bieuTuong.ContextMenuStrip = menu;
        bieuTuong.DoubleClick += delegate { MoDatGio(); };
        bieuTuong.BalloonTipClicked += delegate { if (bongCapNhat && banMoi != null && !dangCapNhat) HoiCai(); };
        bieuTuong.Visible = true;

        if (TuChay && !LenhChay.Equals(GiaTriTuChay())) DatTuChay(true); // file .exe đã chuyển chỗ
        if (vuaCapNhat) Bong("Đã cập nhật lên bản " + CapNhat.PhienBan + ".", ToolTipIcon.Info, false);
        nhip.Tick += delegate { Nhip(); };
        nhip.Start();
        Nhip();
        if (moCuaSo) MoDatGio();
    }

    // ---------- Vòng lặp mỗi 0,5 giây ----------

    void Nhip()
    {
        Action viec = xong;
        if (viec != null) { xong = null; viec(); }
        if (!nhip.Enabled) return; // vừa đóng phần mềm
        if (goiMo.WaitOne(0)) MoDatGio();
        if (DongHo.Tick() >= lanKiemToi && !dangCapNhat) { CapNhat.DonBanCu(); KiemCapNhat(false); }

        NapCaiDatNeuDoi();
        dongHo.Nhip();
        DateTime? g = dongHo.GioVN;
        if (datGio != null) datGio.DatBayGio(g);
        if (g == null)
        {
            HienTrangThai("Chưa đồng bộ được giờ mạng");
            if (dongHo.HoiThatBai && !daBaoMatMang)
            {
                daBaoMatMang = true;
                BaoLoi("Chưa lấy được giờ mạng nên chưa thể nhắc. Phần mềm sẽ tự thử lại.");
            }
            return;
        }

        DateTime gio = g.Value;
        if (baoDong != null)
        {
            baoDong.Nhip(gio);
            if (baoDong.DaTat)
            {
                if (baoDong.HoanLai) boNhac.HoanLai(gio);
                else { boNhac.DaTat(baoDong.Loai); LuuTrangThai(); }
                baoDong = null;
            }
        }
        LoaiBao loai = boNhac.Kiem(gio);
        if (loai != LoaiBao.Khong)
        {
            if (baoDong != null) baoDong.Tat();
            string tieuDe = loai == LoaiBao.HetGio ? "ĐÃ HẾT GIỜ LÀM VIỆC" : "CÒN " + ConLai(gio).ToUpper() + " NỮA HẾT GIỜ";
            baoDong = new BaoDong(loai, tieuDe, lich.Chuong, gio);
        }

        // Đang đếm ngược thì không có đường nào khác để tắt cửa sổ nhắc.
        bool khoa = baoDong != null && baoDong.DangKhoa;
        dong.Enabled = !khoa;
        HienTrangThai(gio.ToString("HH:mm") + " GMT+7 - " + TinHienTai(gio));
    }

    string TinHienTai(DateTime gio)
    {
        if (tt.KhongNhac == gio.Date) return "Không nhắc hôm nay";
        if (!lich.CoNgayNghiNam(gio.Year)) return "Chưa có ngày nghỉ năm " + gio.Year;
        TimeSpan? tan = lich.GioTan(gio, tt);
        if (tan == null) return "Hôm nay nghỉ";
        if (gio.TimeOfDay >= tan) return "Đã hết giờ làm";
        return "Còn " + ConLai(gio) + (tt.RiengHomNay.Date == gio.Date ? " (chỉ hôm nay)" : "");
    }

    string ConLai(DateTime gio)
    {
        int phut = (int)Math.Ceiling((lich.GioTan(gio, tt).Value - gio.TimeOfDay).TotalMinutes);
        if (phut < 60) return phut + " phút";
        return phut / 60 + " tiếng" + (phut % 60 == 0 ? "" : " " + phut % 60 + " phút");
    }

    void HienTrangThai(string s)
    {
        if (dongTrangThai.Text == s) return;
        dongTrangThai.Text = s;
        bieuTuong.Text = s; // Windows giới hạn 63 ký tự
    }

    void Bong(string s, ToolTipIcon loai, bool choCapNhat)
    {
        bongCapNhat = choCapNhat;
        bieuTuong.ShowBalloonTip(10000, Ten, s, loai);
    }

    void BaoLoi(string s) { Bong(s, ToolTipIcon.Warning, false); }

    // ---------- Cài đặt ----------

    // Đọc file dựng sẵn trong .exe
    static string[] DocKemTheo(string ten)
    {
        using (var r = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream(ten)))
            return r.ReadToEnd().Replace("\r", "").TrimEnd('\n').Split('\n');
    }

    static string[] CaiDatMacDinh() { return DocKemTheo("gio-lam.ini"); }

    bool GhiFile(string file, string[] cacDong)
    {
        try { File.WriteAllLines(file, cacDong, Encoding.UTF8); return true; }
        catch (IOException e) { BaoLoi("Không lưu được " + Path.GetFileName(file) + ": " + e.Message); }
        catch (UnauthorizedAccessException e) { BaoLoi("Không lưu được " + Path.GetFileName(file) + ": " + e.Message); }
        return false;
    }

    void LuuTrangThai() { GhiFile(fileTrangThai, tt.Ghi()); }

    void NapCaiDatNeuDoi()
    {
        DateTime luc = File.GetLastWriteTimeUtc(fileCaiDat);
        if (luc == luuLuc || !File.Exists(fileCaiDat)) return;
        try
        {
            string[] cacDong = File.ReadAllLines(fileCaiDat);
            luuLuc = luc;
            lich = LichLam.Doc(cacDong);
            boNhac.Lich = lich;
        }
        catch (FormatException e)
        {
            BaoLoi("File gio-lam.ini có lỗi. " + e.Message + " Tạm dùng giờ tan làm " + lich.KetThuc.ToString(@"hh\:mm") + ".");
        }
        catch (IOException) { } // file đang được lưu, nhịp sau đọc lại
        catch (UnauthorizedAccessException) { }
    }

    void MoDatGio()
    {
        if (datGio == null)
        {
            datGio = new CuaSoDatGio(lich, tt, dongHo.GioVN, TuChay);
            datGio.Luu += LuuDatGio;
            datGio.FormClosed += delegate { datGio = null; };
            datGio.Show();
        }
        datGio.Activate();
    }

    void LuuDatGio()
    {
        DateTime? gio = dongHo.GioVN;
        try
        {
            string[] d = File.Exists(fileCaiDat) ? File.ReadAllLines(fileCaiDat) : CaiDatMacDinh();
            if (!datGio.ChiHomNay) d = LichLam.DatMuc(d, "KetThuc", datGio.TanLam.ToString(@"hh\:mm"));
            d = LichLam.DatMuc(d, "NgayLam", datGio.NgayLam);
            d = LichLam.DatMuc(d, "NhacTruoc", datGio.NhacTruoc);
            d = LichLam.DatMuc(d, "Chuong", datGio.Chuong ? "1" : "0");
            LichLam.Doc(d);
            File.WriteAllLines(fileCaiDat, d, Encoding.UTF8);
        }
        catch (Exception e)
        {
            if (!(e is FormatException || e is IOException || e is UnauthorizedAccessException)) throw;
            MessageBox.Show(datGio, "Chưa lưu được cài đặt.\n\n" + e.Message, Ten, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }
        tt.RiengHomNay = datGio.ChiHomNay && gio != null ? gio.Value.Date + datGio.TanLam : DateTime.MinValue;
        tt.KhongNhac = datGio.KhongNhac && gio != null ? gio.Value.Date : DateTime.MinValue;
        LuuTrangThai();
        if (datGio.TuChay != TuChay) DatTuChay(datGio.TuChay);
        datGio.Close();
        Nhip();
    }

    void MoGioiThieu()
    {
        if (gioiThieu == null)
        {
            gioiThieu = new CuaSoGioiThieu(dongHo.MoTaDongBo, DocKemTheo("phien-ban.txt"));
            gioiThieu.FormClosed += delegate { gioiThieu = null; };
            gioiThieu.Show();
        }
        gioiThieu.Activate();
    }

    // ---------- Tự chạy cùng Windows ----------

    static string LenhChay { get { return "\"" + Application.ExecutablePath + "\" --khay"; } }

    static object GiaTriTuChay()
    {
        using (RegistryKey k = Registry.CurrentUser.OpenSubKey(KhoaChay)) return k == null ? null : k.GetValue(TenChay);
    }

    static bool TuChay { get { return GiaTriTuChay() != null; } }

    void DatTuChay(bool bat)
    {
        try
        {
            using (RegistryKey k = Registry.CurrentUser.CreateSubKey(KhoaChay))
            {
                if (bat) k.SetValue(TenChay, LenhChay);
                else k.DeleteValue(TenChay, false);
            }
        }
        catch (Exception e)
        {
            if (!(e is UnauthorizedAccessException || e is System.Security.SecurityException || e is IOException)) throw;
            BaoLoi("Không đổi được cài đặt tự chạy: " + e.Message);
        }
    }

    // ---------- Cập nhật ----------

    // Chạy việc trên luồng nền rồi gọi sau(lỗi) trên luồng giao diện.
    void LamNen(Action viec, Action<Exception> sau)
    {
        dangCapNhat = true;
        capNhat.Enabled = false;
        ThreadPool.QueueUserWorkItem(delegate
        {
            Exception loi = null;
            try { viec(); }
            catch (Exception e) { loi = e; }
            xong = delegate { dangCapNhat = false; capNhat.Enabled = true; sau(loi); };
        });
    }

    void KiemCapNhat(bool bangTay)
    {
        BanMoi b = null;
        LamNen(delegate { b = CapNhat.KiemTra(); }, loi =>
        {
            lanKiemToi = DongHo.Tick() + (loi == null ? 24 * Gio : Gio);
            if (loi != null)
            {
                if (bangTay) MessageBox.Show(LoiMang(loi), Ten, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            banMoi = b;
            if (b == null)
            {
                if (bangTay) MessageBox.Show("Bạn đang dùng bản mới nhất (" + CapNhat.PhienBan + ").", Ten, MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            capNhat.Text = "Cập nhật lên bản " + b.PhienBan + "...";
            if (bangTay) HoiCai();
            else Bong("Có bản mới " + b.PhienBan + ". Bấm vào đây để cập nhật.", ToolTipIcon.Info, true);
        });
    }

    static string LoiMang(Exception e)
    {
        var w = e as WebException;
        var tra = w == null ? null : w.Response as HttpWebResponse;
        if (tra != null && tra.StatusCode == HttpStatusCode.NotFound) return "Chưa có bản cập nhật nào được phát hành.";
        return "Không tải được bản cập nhật.\n\n" + e.Message;
    }

    void HoiCai()
    {
        BanMoi b = banMoi;
        if (MessageBox.Show("Có bản " + b.PhienBan + " (đang dùng " + CapNhat.PhienBan + ").\n\n" + b.GhiChu + "\n\nCập nhật ngay? Phần mềm sẽ tự mở lại.",
            Ten, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes || dangCapNhat) return;
        LamNen(delegate { CapNhat.TaiBanMoi(b); }, loi =>
        {
            if (loi == null) ThayBan();
            else MessageBox.Show(LoiMang(loi), Ten, MessageBoxButtons.OK, MessageBoxIcon.Warning);
        });
    }

    void ThayBan()
    {
        if (baoDong != null) { xong = ThayBan; return; } // chờ người dùng tắt cửa sổ nhắc đã
        string loi = "Bản mới không chạy được nên đã giữ lại bản cũ.";
        Program.NhaKhoa();
        try
        {
            if (CapNhat.ThayVaChay("--khay --vua-cap-nhat")) { ExitThread(); return; }
        }
        catch (IOException e) { loi = "Không thay được file phần mềm.\n\n" + e.Message; }
        catch (UnauthorizedAccessException e) { loi = "Không thay được file phần mềm.\n\n" + e.Message; }
        Program.GiuKhoa(0);
        MessageBox.Show(loi, Ten, MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }

    protected override void ExitThreadCore()
    {
        nhip.Stop();
        if (baoDong != null) baoDong.Tat();
        bieuTuong.Visible = false;
        bieuTuong.Dispose();
        base.ExitThreadCore();
    }
}
