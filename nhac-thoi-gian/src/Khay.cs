using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

// Biểu tượng khay hệ thống và vòng lặp chính.
class Khay : ApplicationContext
{
    const string KhoaChay = @"Software\Microsoft\Windows\CurrentVersion\Run", TenChay = "NhacHetGio";
    const ulong Phut = 60 * 1000, Gio = 60 * Phut;

    [DllImport("shell32.dll")]
    static extern void SHChangeNotify(int viec, uint co, IntPtr a, IntPtr b);

    static readonly string ThuMuc = Path.GetDirectoryName(Application.ExecutablePath);
    readonly string fileCaiDat = Path.Combine(ThuMuc, "gio-lam.ini"), fileTrangThai = Path.Combine(ThuMuc, "trang-thai.ini");
    readonly DongHo dongHo = new DongHo();
    readonly EventWaitHandle goiMo;
    readonly NotifyIcon bieuTuong = new NotifyIcon();
    readonly ToolStripMenuItem dongTrangThai = new ToolStripMenuItem { Enabled = false };
    readonly ToolStripMenuItem capNhat = new ToolStripMenuItem("Kiểm tra cập nhật", Hinh.Nho("refresh", 18));
    readonly ToolStripMenuItem dong = new ToolStripMenuItem("Tắt phần mềm", Hinh.Nho("power", 18));
    readonly System.Windows.Forms.Timer nhip = new System.Windows.Forms.Timer { Interval = 500 };

    LichLam lich;
    TrangThai tt = new TrangThai();
    readonly GiaiTri giaiTri;
    BoNhac boNhac;
    BaoDong baoDong;
    CuaSoDatGio datGio;
    CuaSoGioiThieu gioiThieu;
    CuaSoNgayNghi ngayNghi;
    DateTime luuLuc;
    bool daBaoMatMang, daMoTrang;

    BanMoi banMoi;
    bool dangCapNhat, bongCapNhat;
    ulong lanKiemToi = DongHo.Tick() + Phut / 6; // đủ để bản cũ vừa thay kịp thoát, DonBanCu mới xóa được
    volatile Action xong; // việc luồng nền làm xong, chờ Nhip() xử lý trên luồng giao diện

    public Khay(EventWaitHandle goiMo, bool moCuaSo, bool vuaCapNhat)
    {
        this.goiMo = goiMo;
        lich = LichLam.Doc(CaiDatMacDinh());
        if (!File.Exists(fileCaiDat)) GhiFile(fileCaiDat, CaiDatMacDinh());
        bool docDuoc = true;
        try { if (File.Exists(fileTrangThai)) tt = TrangThai.Doc(File.ReadAllLines(fileTrangThai)); }
        catch (IOException) { docDuoc = false; }
        catch (UnauthorizedAccessException) { docDuoc = false; }
        // Có file mà không đọc được thì coi như đã làm các việc chỉ làm một lần, kẻo đè lên lựa chọn của người dùng.
        if (!docDuoc) tt = new TrangThai { DaDatTuChay = true, BanDaChay = CapNhat.PhienBan, LichNghi = NamLichMoi(), DaThemMoc = true };
        boNhac = new BoNhac(lich, tt);
        giaiTri = new GiaiTri(tt, delegate { LuuTrangThai(); });

        var menu = new MenuBo();
        menu.Items.Add(dongTrangThai);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Mở ứng dụng", Hinh.Nho("alarm-clock", 18), delegate { MoDatGio(); });
        menu.Items.Add("Ngày nghỉ lễ trong năm", Hinh.Nho("calendar-days", 18), delegate { MoNgayNghi(); });
        menu.Items.Add("Giới thiệu && Hướng dẫn", Hinh.Nho("info-circle", 18), delegate { MoGioiThieu(); });
        menu.Items.Add(capNhat);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(dong);
        capNhat.Click += delegate { if (banMoi != null) HoiCai(); else KiemCapNhat(true); };
        dong.Click += delegate { ExitThread(); };

        bieuTuong.Icon = Hinh.PhanMem(SystemInformation.SmallIconSize.Width);
        bieuTuong.ContextMenuStrip = menu;
        bieuTuong.DoubleClick += delegate { MoDatGio(); };
        bieuTuong.BalloonTipClicked += delegate { if (bongCapNhat && banMoi != null && !dangCapNhat) HoiCai(); };
        DonKhay.Don(); // lần chạy trước bị tắt ngang thì biểu tượng cũ còn nằm lại
        bieuTuong.Visible = true;
        // Thoát không qua ExitThreadCore: phần mềm gặp lỗi
        AppDomain.CurrentDomain.ProcessExit += delegate { bieuTuong.Visible = false; };
        AppDomain.CurrentDomain.UnhandledException += delegate { bieuTuong.Visible = false; };

        daMoTrang = vuaCapNhat; // tự khởi động lại sau khi cập nhật thì không mở thêm lần nữa
        string tin = vuaCapNhat ? "Đã cập nhật lên bản " + CapNhat.PhienBan + "." : "";
        if (TuChay && !LenhChay.Equals(GiaTriTuChay())) DatTuChay(true); // file .exe đã chuyển chỗ
        if (!tt.DaDatTuChay)
        {
            // Bật sẵn đúng một lần. Không ghi nhớ được thì thôi, kẻo lần nào mở cũng bật lại dù người dùng đã tắt.
            tt.DaDatTuChay = true;
            if (LuuTrangThai() && !TuChay && DatTuChay(true)) tin = (tin + " Phần mềm sẽ tự chạy cùng Windows. Muốn tắt, chọn \"Mở ứng dụng\" dưới khay.").Trim();
        }
        if (tin != "") Bong(tin, ToolTipIcon.Info, false);
        if (tt.BanDaChay != CapNhat.PhienBan)
        {
            tt.BanDaChay = CapNhat.PhienBan;
            if (LuuTrangThai()) SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero); // SHCNE_ASSOCCHANGED: Explorer nạp lại biểu tượng của file .exe
        }
        CapNhatCaiDat(); // làm sau cùng: bản mới sập khi đang khởi động thì bản cũ còn đọc được file cài đặt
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
            giaiTri.An();
            if (dongHo.HoiThatBai && !daBaoMatMang)
            {
                daBaoMatMang = true;
                BaoLoi("Chưa lấy được giờ mạng nên chưa thể nhắc. Phần mềm sẽ tự thử lại.");
            }
            return;
        }

        if (!daMoTrang) MoTrangChu();

        DateTime gio = g.Value;
        if (baoDong != null)
        {
            baoDong.Nhip(gio);
            if (baoDong.DaTat)
            {
                if (baoDong.HoanLai) boNhac.HoanLai(gio);
                else
                {
                    boNhac.DaTat(baoDong.Loai);
                    LuuTrangThai();
                    if (baoDong.Loai == LoaiBao.HetGio) giaiTri.AnMung();
                }
                baoDong = null;
            }
        }
        LoaiBao loai = boNhac.Kiem(gio);
        if (loai != LoaiBao.Khong)
        {
            if (baoDong != null) baoDong.Tat();
            string tieuDe = loai == LoaiBao.HetGio ? "ĐÃ HẾT GIỜ LÀM VIỆC" : "CÒN " + ConLai(gio).ToUpper() + " NỮA HẾT GIỜ";
            // Nhắc lại sau 10 phút của ca đêm có thể rơi sang ngày nghỉ, khi đó không còn giờ tan để tính số phút
            string slogan = Slogan.Lay(loai, loai == LoaiBao.HetGio ? 0 : PhutCon(gio), !lich.LaNgayLam(lich.NgayCa(gio, tt).AddDays(1)), tt);
            LuuTrangThai();
            baoDong = new BaoDong(loai, tieuDe, slogan, lich.Chuong, gio);
        }
        giaiTri.Nhip(gio, lich, baoDong != null);

        // Đang đếm ngược thì không có đường nào khác để tắt cửa sổ nhắc.
        bool khoa = baoDong != null && baoDong.DangKhoa;
        dong.Enabled = !khoa;
        HienTrangThai(gio.ToString("HH:mm") + " GMT+7 - " + TinHienTai(gio));
    }

    string TinHienTai(DateTime gio)
    {
        DateTime ca = lich.NgayCa(gio, tt);
        if (tt.KhongNhac == ca) return "Không nhắc hôm nay";
        if (!lich.CoNgayNghiNam(ca.Year)) return "Chưa có ngày nghỉ năm " + ca.Year;
        DateTime? tan = lich.GioTan(gio, tt);
        if (tan == null) return "Hôm nay nghỉ";
        if (gio >= tan) return "Đã hết giờ làm";
        return "Còn " + ConLai(gio) + (tan == tt.RiengHomNay ? " (chỉ hôm nay)" : "");
    }

    int PhutCon(DateTime gio) { return (int)Math.Ceiling((lich.GioTan(gio, tt).Value - gio).TotalMinutes); }

    string ConLai(DateTime gio)
    {
        int phut = PhutCon(gio);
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
        bieuTuong.ShowBalloonTip(10000, ThongTin.Ten, s, loai);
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

    string[] DocCaiDat() { return File.Exists(fileCaiDat) ? File.ReadAllLines(fileCaiDat) : CaiDatMacDinh(); }

    bool GhiFile(string file, string[] cacDong)
    {
        try { LichLam.GhiTep(file, cacDong); return true; }
        catch (IOException e) { BaoLoi("Không lưu được " + Path.GetFileName(file) + ": " + e.Message); }
        catch (UnauthorizedAccessException e) { BaoLoi("Không lưu được " + Path.GetFileName(file) + ": " + e.Message); }
        return false;
    }

    bool LuuTrangThai() { return GhiFile(fileTrangThai, tt.Ghi()); }

    // Trả về true nếu người dùng chọn mở gio-lam.ini để sửa
    bool HoiMoFile(Form cha, string dau, Exception loi)
    {
        if (MessageBox.Show(cha, dau + "\n\n" + loi.Message + "\n\nMở file để sửa?", ThongTin.Ten, MessageBoxButtons.YesNo, MessageBoxIcon.Warning) != DialogResult.Yes) return false;
        using (Process.Start("notepad.exe", "\"" + fileCaiDat + "\"")) { }
        return true;
    }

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
        datGio.DatBayGio(gio);
        LichLam moi;
        try
        {
            string[] d = datGio.GhiVao(DocCaiDat());
            moi = LichLam.Doc(d);
            LichLam.GhiTep(fileCaiDat, d);
        }
        catch (Exception e)
        {
            if (!(e is FormatException || e is IOException || e is UnauthorizedAccessException)) throw;
            // Mở file ra sửa thì đóng cửa sổ này: nó đang giữ giá trị cũ, lưu lại sẽ đè lên file vừa sửa
            if (e is FormatException) { if (HoiMoFile(datGio, "Chưa lưu được cài đặt vì file gio-lam.ini có dòng viết sai.", e)) datGio.Close(); }
            else CuaSoVua.CanhBao(datGio, "Chưa lưu được cài đặt.\n\n" + e.Message);
            return;
        }
        if (gio != null) // chưa có giờ mạng thì hai ô này bị khóa, giữ nguyên lựa chọn đã lưu
        {
            tt.RiengHomNay = datGio.ChiHomNay ? moi.DatRieng(gio.Value, datGio.TanLam, tt) : DateTime.MinValue;
            tt.KhongNhac = datGio.KhongNhac ? moi.NgayCa(gio.Value, tt) : DateTime.MinValue;
        }
        if (datGio.LinhVat) tt.AnLinhVat = DateTime.MinValue; // bấm Lưu khi ô này bật là gọi linh vật ra lại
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

    // Mỗi lần chạy phần mềm mở trang chủ một lần. Chờ có giờ mạng rồi mới mở, vì lúc Windows vừa khởi động thường chưa có mạng.
    void MoTrangChu()
    {
        daMoTrang = true;
        try { using (Process.Start("https://" + ThongTin.TrangChu)) { } }
        catch (System.ComponentModel.Win32Exception) { } // máy không có trình duyệt mặc định
    }

    // ---------- Ngày nghỉ ----------

    static int NamLichMoi() { return NgayNghi.DocFile(CaiDatMacDinh()).Last().Den.Year; }

    // Mỗi khi phần mềm mang lịch nghỉ năm mới hay mốc nhắc mới thì đưa vào file cài đặt của máy một lần. Sau đó người dùng sửa thế nào giữ thế ấy.
    void CapNhatCaiDat()
    {
        try
        {
            int nam = NamLichMoi();
            if (tt.LichNghi >= nam && tt.DaThemMoc || !File.Exists(fileCaiDat)) return;
            string[] d = File.ReadAllLines(fileCaiDat);
            if (tt.LichNghi < nam) d = NgayNghi.Gop(d, CaiDatMacDinh(), DateTime.Today);
            if (!tt.DaThemMoc) d = LichLam.ThemMoc(d);
            LichLam.GhiTep(fileCaiDat, d);
            tt.LichNghi = nam;
            tt.DaThemMoc = true;
            LuuTrangThai();
        }
        catch (FormatException) { } // NapCaiDatNeuDoi sẽ báo dòng bị lỗi
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    void MoNgayNghi()
    {
        if (ngayNghi == null)
        {
            try { ngayNghi = new CuaSoNgayNghi(NgayNghi.DocFile(DocCaiDat()), lich); }
            catch (FormatException e)
            {
                HoiMoFile(null, "File gio-lam.ini có ngày nghỉ viết sai.", e);
                return;
            }
            catch (Exception e)
            {
                if (!(e is IOException || e is UnauthorizedAccessException)) throw;
                BaoLoi("Không đọc được ngày nghỉ trong gio-lam.ini: " + e.Message);
                return;
            }
            ngayNghi.Luu += LuuNgayNghi;
            ngayNghi.FormClosed += delegate { ngayNghi = null; };
            ngayNghi.Show();
        }
        ngayNghi.Activate();
    }

    void LuuNgayNghi()
    {
        try { LichLam.GhiTep(fileCaiDat, NgayNghi.GhiFile(DocCaiDat(), ngayNghi.DanhSach)); }
        catch (Exception e)
        {
            if (!(e is IOException || e is UnauthorizedAccessException)) throw;
            CuaSoVua.CanhBao(ngayNghi, "Chưa lưu được ngày nghỉ.\n\n" + e.Message);
            return;
        }
        ngayNghi.Close();
        Nhip();
    }

    // ---------- Tự chạy cùng Windows ----------

    static string LenhChay { get { return "\"" + Application.ExecutablePath + "\" --khay"; } }

    static object GiaTriTuChay()
    {
        using (RegistryKey k = Registry.CurrentUser.OpenSubKey(KhoaChay)) return k == null ? null : k.GetValue(TenChay);
    }

    static bool TuChay { get { return GiaTriTuChay() != null; } }

    bool DatTuChay(bool bat)
    {
        try
        {
            using (RegistryKey k = Registry.CurrentUser.CreateSubKey(KhoaChay))
            {
                if (bat) k.SetValue(TenChay, LenhChay);
                else k.DeleteValue(TenChay, false);
            }
            return true;
        }
        catch (Exception e)
        {
            if (!(e is UnauthorizedAccessException || e is System.Security.SecurityException || e is IOException)) throw;
            BaoLoi("Không đổi được cài đặt tự chạy: " + e.Message);
            return false;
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
            lanKiemToi = DongHo.Tick() + (loi == null ? 24 * Gio : 5 * Phut);
            if (loi != null)
            {
                if (bangTay) CuaSoVua.CanhBao(null, LoiMang(loi));
                return;
            }
            banMoi = b;
            if (b == null)
            {
                if (bangTay) MessageBox.Show("Bạn đang dùng bản mới nhất (" + CapNhat.PhienBan + ").", ThongTin.Ten, MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            capNhat.Text = "Cập nhật lên bản " + b.PhienBan + "...";
            if (bangTay) HoiCai();
            else TaiVaCai(true);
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
            ThongTin.Ten, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes || dangCapNhat) return;
        TaiVaCai(false);
    }

    void TaiVaCai(bool tuDong)
    {
        BanMoi b = banMoi;
        LamNen(delegate { CapNhat.TaiBanMoi(b); }, loi =>
        {
            if (loi == null) ThayBan(tuDong);
            else BaoChuaCai(LoiMang(loi), tuDong);
        });
    }

    void BaoChuaCai(string loi, bool tuDong)
    {
        if (tuDong) Bong("Có bản mới " + banMoi.PhienBan + " nhưng chưa tự cập nhật được. Bấm vào đây để thử lại.", ToolTipIcon.Warning, true);
        else CuaSoVua.CanhBao(null, loi);
    }

    void ThayBan(bool tuDong)
    {
        // Chờ người dùng tắt cửa sổ nhắc. Tự cập nhật thì chờ cả lần hẹn nhắc lại và cửa sổ đang mở, kẻo mất những gì đang nhập.
        bool cho = baoDong != null || tuDong && (boNhac.ChoNhacLai || datGio != null || gioiThieu != null || ngayNghi != null);
        dangCapNhat = cho;
        capNhat.Enabled = !cho;
        if (cho) { xong = delegate { ThayBan(tuDong); }; return; }
        string loi = "Bản mới không chạy được nên đã giữ lại bản cũ.";
        Program.NhaKhoa();
        try
        {
            if (CapNhat.ThayVaChay(CapNhat.Exe, "--khay --vua-cap-nhat")) { ExitThread(); return; }
        }
        catch (IOException e) { loi = "Không thay được file phần mềm.\n\n" + e.Message; }
        catch (UnauthorizedAccessException e) { loi = "Không thay được file phần mềm.\n\n" + e.Message; }
        Program.GiuKhoa(0);
        BaoChuaCai(loi, tuDong);
    }

    protected override void ExitThreadCore()
    {
        nhip.Stop();
        // Gỡ biểu tượng trước tiên, kẻo việc phía sau gặp lỗi thì nó nằm lại
        bieuTuong.Visible = false;
        bieuTuong.Dispose();
        DonKhay.Don();
        if (baoDong != null) baoDong.Tat();
        giaiTri.An();
        base.ExitThreadCore();
    }
}
