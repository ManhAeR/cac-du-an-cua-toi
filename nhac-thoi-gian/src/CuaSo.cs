using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Linq;
using System.Windows.Forms;

// Cửa sổ tự thu nhỏ cả chữ lẫn nút cho vừa màn hình đang chạy. Màn hình đủ chỗ thì giữ nguyên cỡ.
class CuaSoVua : Form
{
    const int DoiManHinh = 0x7E, DoiCaiDat = 0x1A, VungLamViec = 0x2F; // WM_DISPLAYCHANGE, WM_SETTINGCHANGE, SPI_SETWORKAREA

    // So với cỡ gốc: 1 là chưa thu. NetVe.TiLe dùng số này để vẽ nét và góc bo nhỏ theo.
    public float Thu { get; private set; }

    readonly int mep; // bề dày viền quanh cửa sổ, Them() tính từ mép trong của viền

    // Lớp con đặt các ô bằng số đo ở màn hình 100% rồi gọi ResumeLayout()
    protected CuaSoVua(string tieuDe, int rong, int cao, int mep)
    {
        Thu = 1;
        this.mep = mep;
        SuspendLayout();
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(rong + 2 * mep, cao + 2 * mep);
        Text = tieuDe;
        BackColor = Color.White;
        StartPosition = FormStartPosition.CenterScreen;
        Icon = Hinh.PhanMem();
    }

    protected T Them<T>(T c, int x, int y, int rong, int cao) where T : Control
    {
        c.Bounds = new Rectangle(mep + x, mep + y, rong, cao);
        Controls.Add(c);
        return c;
    }

    public static void CanhBao(Form cha, string s) { MessageBox.Show(cha, s, ThongTin.Ten, MessageBoxButtons.OK, MessageBoxIcon.Warning); }

    protected override void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        ThuVua(Screen.FromControl(this).WorkingArea.Size);
        CenterToScreen();
    }

    // Đổi độ phân giải, cắm rút màn hình hay thanh tác vụ đổi cỡ khi cửa sổ đang mở. Chờ Windows báo xong mới đọc cỡ mới.
    protected override void WndProc(ref Message m)
    {
        base.WndProc(ref m);
        if (m.Msg == DoiManHinh || m.Msg == DoiCaiDat && m.WParam == (IntPtr)VungLamViec) BeginInvoke(new Action(VuaManHinh));
    }

    // Cửa sổ vẫn nằm gọn thì để yên chỗ người dùng đã đặt
    void VuaManHinh()
    {
        Rectangle vung = Screen.FromControl(this).WorkingArea;
        ThuVua(vung.Size);
        Location = GiaiTri.Kep(Location, Size, vung);
    }

    public void ThuVua(Size vung)
    {
        Size vien = Size - ClientSize;
        float k = Math.Min((vung.Width - vien.Width - 1f) / ClientSize.Width, (vung.Height - vien.Height - 1f) / ClientSize.Height);
        if (k >= 1 || k <= 0) return;
        Thu *= k;
        SuspendLayout();
        // Lấy hết phông trước khi đổi, vì ô không đặt phông riêng sẽ đổi theo cửa sổ
        var phong = new List<KeyValuePair<Control, Font>> { new KeyValuePair<Control, Font>(this, Font) };
        foreach (Control c in Controls) phong.Add(new KeyValuePair<Control, Font>(c, c.Font));
        foreach (KeyValuePair<Control, Font> p in phong) p.Key.Font = new Font(p.Value.FontFamily, p.Value.Size * k, p.Value.Style, p.Value.Unit);
        Scale(new SizeF(k, k));
        // Chữ nhỏ đi không đều với khung vì cỡ chữ tính tròn điểm ảnh: dòng nào còn tràn thì bớt thêm chút nữa
        foreach (Label l in Controls.OfType<Label>())
            while (l.Font.Size > 5 && TextRenderer.MeasureText(l.Text, l.Font, new Size(l.Width, 0), TextFormatFlags.WordBreak).Height > l.Height)
                l.Font = new Font(l.Font.FontFamily, l.Font.Size - 0.5f, l.Font.Style);
        foreach (ListView b in Controls.OfType<ListView>())
        {
            foreach (ColumnHeader cot in b.Columns) cot.Width = (int)(cot.Width * k);
            b.SmallImageList.ImageSize = new Size(1, Math.Max(1, (int)(b.SmallImageList.ImageSize.Height * k)));
        }
        ResumeLayout();
        Invalidate(true);
    }
}

// Khung chung của các cửa sổ mở từ khay.
class CuaSo : CuaSoVua
{
    protected CuaSo(string tieuDe, int rong, int cao) : base(tieuDe + " - Phiên bản " + CapNhat.PhienBan, rong, cao, 0)
    {
        Font = new Font("Segoe UI", 9.75f);
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = MinimizeBox = false;
        ForeColor = Mau.Chu;
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        NetVe.MauThanhTieuDe(Handle);
    }

    // Dải đầu cửa sổ rộng 620: linh vật, tên và một câu giới thiệu
    protected void DauTrang(string ten, string cau)
    {
        Them(new HinhLinhVat { BackColor = Mau.Tim }, 30, 20, 120, 84);
        Them(new Label { Text = ten, Font = new Font("Segoe UI", 18, FontStyle.Bold), BackColor = Mau.Tim }, 160, 26, 430, 36);
        Chu(cau, 163, 64, 430).BackColor = Mau.Tim;
        Them(new NenBo(Mau.Tim), 20, 16, 580, 92);
    }

    protected void Icon20(string ten, int x, int y) { Them(new PictureBox { Image = Hinh.Nho(ten, 20), SizeMode = PictureBoxSizeMode.Zoom }, x, y, 20, 26); }

    protected Label Chu(string s, int x, int y, int rong)
    {
        return Them(new Label { Text = s, TextAlign = ContentAlignment.MiddleLeft }, x, y, rong, 26);
    }
}

class CuaSoDatGio : CuaSo
{
    const int Le = 24, RongDong = 432;

    readonly LichLam lich;
    readonly TrangThai tt;
    readonly Label bayGio;
    readonly OGio tanLam;
    readonly RadioButton moiNgay, chiHomNay;
    readonly List<CheckBox> cacThu = new List<CheckBox>(); // theo thứ tự thứ Hai (2) ... Chủ nhật (8)
    readonly List<CheckBox> cacNhac = new List<CheckBox>(); // theo thứ tự LichLam.CacMoc
    readonly CheckBox chuong, tuChay, khongNhac, linhVat, dongChu, phaoHoa;
    bool daBietNgay;

    public event Action Luu;

    public CuaSoDatGio(LichLam lich, TrangThai tt, DateTime? gio, bool dangTuChay) : base(ThongTin.Ten, 480, 548)
    {
        this.lich = lich;
        this.tt = tt;
        Chu("Tan làm lúc", Le - 3, 12, 120).ForeColor = Mau.ChuPhu;
        bayGio = Chu("", 193, 12, 266);
        bayGio.TextAlign = ContentAlignment.MiddleRight;
        bayGio.ForeColor = Mau.ChuPhu;

        tanLam = Them(new OGio { Font = new Font("Segoe UI Semibold", 26), AccessibleName = "Giờ tan làm" }, 32, 44, 124, 47);
        Them(new NenBo(Mau.Nen), Le, 40, 140, 56);
        NutDoi("−", "Sớm hơn 15 phút", 352, -1);
        NutDoi("+", "Muộn hơn 15 phút", 408, 1);

        var dam = new Font("Segoe UI", 10.5f, FontStyle.Bold);
        moiNgay = Them(new NutDoan { Text = "Mọi ngày làm việc", Checked = true, Font = dam }, Le, 108, 211, 44);
        chiHomNay = Them(new NutDoan { Text = "Chỉ hôm nay", Font = dam }, Le + 221, 108, 211, 44);
        tanLam.Gio = lich.KetThuc;
        // Đang xem giờ riêng mà chuyển về mọi ngày: hiện lại giờ thường, tránh lưu nhầm giờ riêng thành giờ cố định.
        moiNgay.CheckedChanged += delegate { if (moiNgay.Checked) tanLam.Gio = lich.KetThuc; };

        Label ngayLam = Chu("", Le - 3, 158, RongDong);
        ngayLam.ForeColor = Mau.ChuPhu;
        Action ghiNgayLam = delegate { ngayLam.Text = LichLam.LaCaDem(TanLam) ? "Ngày làm (ca đêm: chọn theo ngày bắt đầu ca)" : "Ngày làm"; };
        tanLam.TextChanged += delegate { ghiNgayLam(); };
        ghiNgayLam();
        for (int thu = 2; thu <= 8; thu++)
            cacThu.Add(Them(new NutBat { Text = thu == 8 ? "CN" : "T" + thu, AccessibleName = thu == 8 ? "Chủ nhật" : "Thứ " + thu, Checked = lich.LamThu((DayOfWeek)((thu - 1) % 7)) }, Le + (thu - 2) * 377 / 6, 184, 55, 36));

        Them(new Label { Text = "Nhắc trước", TextAlign = ContentAlignment.MiddleLeft }, Le - 3, 234, 120, 36);
        foreach (int phut in LichLam.CacMoc)
            cacNhac.Add(Them(new NutBat { Text = phut + " phút", AccessibleName = "Nhắc trước " + phut + " phút", Checked = lich.CoNhac(phut) }, 144 + cacNhac.Count * 80, 238, 72, 28));

        chuong = Dong("Bật chuông khi nhắc", lich.Chuong, 271);
        tuChay = Dong("Tự chạy cùng Windows", dangTuChay, 308);
        khongNhac = Dong("Không nhắc hôm nay", false, 345);
        chiHomNay.CheckedChanged += delegate { if (chiHomNay.Checked) khongNhac.Checked = false; }; // đặt giờ riêng tức là vẫn muốn nhắc
        linhVat = Dong("Linh vật ở góc màn hình", lich.LinhVat, 382);
        dongChu = Dong("Dòng chữ vui", lich.DongChu, 419);
        phaoHoa = Dong("Pháo hoa khi hết giờ", lich.PhaoHoa, 456);

        var huy = Them(NutBam.Thuong("Hủy"), 240, 502, 104, 36);
        var luu = Them(NutBam.Chinh("Lưu"), 352, 502, 104, 36);
        luu.Click += delegate
        {
            string loi = tanLam.Gio == null ? "Giờ tan làm phải từ 00:00 đến 23:59, ví dụ 17:30." : NgayLam == "" ? "Hãy chọn ít nhất một ngày làm việc." : null;
            if (loi == null) { Luu(); return; }
            CanhBao(this, loi);
            if (tanLam.Gio == null) tanLam.Focus();
        };
        huy.Click += delegate { Close(); };
        AcceptButton = luu;
        CancelButton = huy;
        ActiveControl = luu;
        DatBayGio(gio);
        ResumeLayout();
    }

    void NutDoi(string dau, string ten, int x, int chieu)
    {
        NutBam n = Them(NutBam.Thuong(dau), x, 44, 48, 48);
        n.Font = new Font("Segoe UI", 15);
        n.AccessibleName = ten;
        n.Click += delegate { tanLam.Doi(chieu); };
    }

    // Một dòng công tắc, có vạch ngăn phía trên
    CongTac Dong(string ten, bool bat, int y)
    {
        Them(new Label { BackColor = Mau.Ke }, Le, y, RongDong, 1);
        return Them(new CongTac { Text = ten, Checked = bat }, Le, y + 1, RongDong, 36);
    }

    public TimeSpan TanLam { get { return tanLam.Gio ?? lich.KetThuc; } }
    public bool ChiHomNay { get { return chiHomNay.Checked; } }
    public bool KhongNhac { get { return khongNhac.Checked; } }
    public bool TuChay { get { return tuChay.Checked; } }
    public bool LinhVat { get { return linhVat.Checked; } }

    // Đưa mọi lựa chọn trong cửa sổ vào nội dung gio-lam.ini
    public string[] GhiVao(string[] d)
    {
        if (!ChiHomNay) d = LichLam.DatMuc(d, "KetThuc", TanLam.ToString(@"hh\:mm"));
        d = LichLam.DatMuc(d, "NgayLam", NgayLam);
        d = LichLam.DatMuc(d, "NhacTruoc", NhacTruoc);
        d = LichLam.DatMuc(d, "Chuong", So(chuong.Checked));
        d = LichLam.DatMuc(d, "LinhVat", So(LinhVat));
        d = LichLam.DatMuc(d, "DongChu", So(dongChu.Checked));
        return LichLam.DatMuc(d, "PhaoHoa", So(phaoHoa.Checked));
    }

    static string So(bool bat) { return bat ? "1" : "0"; }

    string NhacTruoc
    {
        get
        {
            string s = string.Join(",", LichLam.CacMoc.Where((phut, i) => cacNhac[i].Checked));
            return s == "" ? "0" : s;
        }
    }

    string NgayLam
    {
        get
        {
            var kq = new List<string>();
            for (int i = 0; i < cacThu.Count; i++) if (cacThu[i].Checked) kq.Add((i + 2).ToString());
            return string.Join(",", kq);
        }
    }

    public void DatBayGio(DateTime? g)
    {
        bayGio.Text = g == null ? "Đang lấy giờ mạng..." : "Bây giờ " + g.Value.ToString("HH:mm:ss") + " (GMT+7)";
        chiHomNay.Enabled = khongNhac.Enabled = g != null;
        if (g == null || daBietNgay) return;
        // Vừa có giờ mạng, giờ mới biết lựa chọn nào còn hiệu lực trong hôm nay.
        daBietNgay = true;
        if (lich.CaCua(tt.RiengHomNay) >= lich.NgayCa(g.Value, tt) && tanLam.Gio == lich.KetThuc) // người dùng đã gõ giờ khác thì giữ giờ đó
        {
            chiHomNay.Checked = true;
            tanLam.Gio = tt.RiengHomNay.TimeOfDay;
        }
        if (tt.KhongNhac == lich.NgayCa(g.Value, tt)) khongNhac.Checked = true;
    }
}

class CuaSoNgayNghi : CuaSo
{
    static readonly string[] CacThu = { "Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy" };

    readonly LichLam lich;
    readonly ListView bang;
    readonly NutBam xoa;
    readonly TextBox ten;
    readonly DateTimePicker tu, den;
    DateTime tuCu, denCu; // hai ô ngày lúc mở cửa sổ hoặc vừa thêm xong; khác đi là đang nhập dở
    bool tuChonDen;       // người dùng đã tự chọn "Đến hết ngày" cho lần nhập này

    // Luôn xếp theo ngày, cùng thứ tự với các dòng trong bảng
    public List<NgayNghi> DanhSach { get; private set; }

    public event Action Luu;

    public CuaSoNgayNghi(List<NgayNghi> ds, LichLam lich) : base("Ngày nghỉ lễ trong năm", 620, 588)
    {
        this.lich = lich;
        int[] cacNam = ds.Select(n => n.Tu.Year).Distinct().OrderBy(n => n).ToArray();
        DauTrang("Ngày nghỉ lễ" + (cacNam.Length == 0 ? "" : " năm " + string.Join(", ", cacNam)), "Phần mềm không nhắc hết giờ vào những ngày này.");

        Chu("Dịp nghỉ", 23, 120, 200).ForeColor = Mau.ChuPhu;
        Chu("Ngày nghỉ", 313, 120, 200).ForeColor = Mau.ChuPhu;
        Chu("Nghỉ liền", 523, 120, 77).ForeColor = Mau.ChuPhu;
        Them(new Label { BackColor = Mau.Ke }, 20, 148, 580, 1);
        bang = Them(new ListView
        {
            View = View.Details,
            HeaderStyle = ColumnHeaderStyle.None,
            FullRowSelect = true,
            MultiSelect = false,
            HideSelection = false,
            BorderStyle = BorderStyle.None,
            Font = new Font("Segoe UI", 10),
            ForeColor = Mau.Chu,
            SmallImageList = new ImageList { ImageSize = new Size(1, Hinh.TheoManHinh(30)) }, // chỉ để các dòng cao lên
            AccessibleName = "Danh sách ngày nghỉ"
        }, 20, 152, 580, 220);
        foreach (int rong in new[] { 290, 210, 60 }) bang.Columns.Add("", Hinh.TheoManHinh(rong));
        Them(new Label { BackColor = Mau.Ke }, 20, 376, 580, 1);

        Them(new Label { Text = "Thêm ngày nghỉ riêng của cơ quan", Font = new Font("Segoe UI", 10.5f, FontStyle.Bold) }, 20, 390, 400, 24);
        ten = Them(new TextBox { Font = new Font("Segoe UI", 10.5f), MaxLength = 60, AccessibleName = "Tên dịp nghỉ" }, 23, 446, 217, 28);
        tu = OChonNgay("Nghỉ từ ngày", 252);
        den = OChonNgay("Đến hết ngày", 380);
        Chu("Tên dịp nghỉ", 20, 418, 200).ForeColor = Mau.ChuPhu;
        Chu("Từ ngày", 249, 418, 110).ForeColor = Mau.ChuPhu;
        Chu("Đến hết ngày", 377, 418, 110).ForeColor = Mau.ChuPhu;
        tu.ValueChanged += delegate
        {
            if (tuChonDen && den.Value.Date >= tu.Value.Date) return;
            den.Value = tu.Value;
            tuChonDen = false;
        };
        den.ValueChanged += delegate { tuChonDen = true; };
        NhoNgay();
        NutBam them = Them(NutBam.Thuong("Thêm"), 508, 442, 92, 34);
        them.Click += delegate { ThemDangNhap(); };

        Label ghiChu = Chu("Lịch nghỉ theo Thông báo số 11483/TB-BNV và Bộ luật Lao động, áp dụng cho nơi nghỉ thứ Bảy và Chủ nhật. Doanh nghiệp có thể bố trí lịch nghỉ khác.", 20, 486, 580);
        ghiChu.Height = 40;
        ghiChu.ForeColor = Mau.ChuPhu;

        xoa = Them(NutBam.Thuong("Xóa dòng đang chọn"), 20, 538, 164, 36);
        xoa.Click += delegate { Xoa(bang.SelectedIndices[0]); };
        bang.SelectedIndexChanged += delegate { xoa.Enabled = bang.SelectedIndices.Count > 0; };
        NutBam huy = Them(NutBam.Thuong("Hủy"), 384, 538, 104, 36), luu = Them(NutBam.Chinh("Lưu"), 496, 538, 104, 36);
        huy.Click += delegate { Close(); };
        luu.Click += delegate { if (ChotDangNhap()) Luu(); };
        CancelButton = huy;
        ActiveControl = luu;
        DanhSach = ds;
        Hien(null);
        ResumeLayout();
    }

    void NhoNgay()
    {
        tuCu = tu.Value.Date;
        denCu = den.Value.Date;
        tuChonDen = false;
    }

    bool ThemDangNhap()
    {
        if (den.Value.Date < tu.Value.Date)
        {
            CanhBao(this, "\"Đến hết ngày\" không được trước \"Từ ngày\".");
            return false;
        }
        Them(ten.Text.Trim() == "" ? "Ngày nghỉ riêng" : ten.Text.Trim(), tu.Value.Date, den.Value.Date);
        ten.Clear();
        NhoNgay();
        return true;
    }

    // Gọi trước khi lưu: đã gõ tên hoặc chọn ngày mà quên bấm Thêm thì thêm luôn. Trả về false nếu ngày chưa hợp lệ.
    public bool ChotDangNhap()
    {
        bool dangNhap = ten.Text.Trim() != "" || tu.Value.Date != tuCu || den.Value.Date != denCu;
        return !dangNhap || ThemDangNhap();
    }

    DateTimePicker OChonNgay(string ten, int x)
    {
        return Them(new DateTimePicker { MaxDate = NgayNghi.XaNhat, Format = DateTimePickerFormat.Custom, CustomFormat = "dd/MM/yyyy", Font = new Font("Segoe UI", 10.5f), AccessibleName = ten }, x, 446, 116, 28);
    }

    public void Them(string ten, DateTime tu, DateTime den)
    {
        var n = new NgayNghi { Tu = tu, Den = den, Ten = ten };
        DanhSach = DanhSach.Concat(new[] { n }).OrderBy(m => m.Tu).ToList();
        Hien(n);
    }

    public void Xoa(int i)
    {
        DanhSach = DanhSach.Where((n, k) => k != i).ToList();
        Hien(null);
    }

    void Hien(NgayNghi chon)
    {
        LichLam moi = lich.VoiNgayNghi(DanhSach);
        bang.Items.Clear();
        foreach (NgayNghi n in DanhSach)
        {
            var dong = new ListViewItem(new[] { n.Ten, MoTa(n), moi.SoNgayNghiLien(n) + " ngày" }) { Selected = n == chon };
            bang.Items.Add(dong);
            if (n == chon) dong.EnsureVisible();
        }
        xoa.Enabled = bang.SelectedIndices.Count > 0;
    }

    static string MoTa(NgayNghi n)
    {
        return n.Tu == n.Den ? CacThu[(int)n.Tu.DayOfWeek] + ", " + n.Tu.ToString("dd'/'MM'/'yyyy") : n.Tu.ToString("dd'/'MM") + " đến " + n.Den.ToString("dd'/'MM'/'yyyy");
    }
}

class CuaSoGioiThieu : CuaSo
{
    const string HuongDan =
        "1.  Đặt giờ tan làm: bấm đúp biểu tượng dưới khay hoặc chọn \"Mở ứng dụng\".\n" +
        "2.  Gõ 2245 là thành 22:45, hoặc bấm − + để đổi từng 15 phút.\n" +
        "3.  Về sớm hay tăng ca: chọn \"Chỉ hôm nay\", ngày mai tự về giờ cũ.\n" +
        "4.  Ca đêm (tan làm trước 09:00): chọn ngày làm theo ngày bắt đầu ca.\n" +
        "5.  Phần mềm nhắc trước 60, 30, 15 và 5 phút, cửa sổ tự ẩn sau 1 phút.\n" +
        "6.  Hết giờ, phần mềm báo liên tục tới khi bấm TẮT. Nút TẮT hiện sau khi đếm ngược xong.\n" +
        "7.  Cần làm thêm chút nữa: bấm \"Nhắc lại sau 10 phút\".\n" +
        "8.  Xem, thêm hoặc xóa ngày nghỉ: chọn \"Ngày nghỉ lễ trong năm\" dưới khay.\n" +
        "9.  Tắt tự chạy, linh vật, dòng chữ vui, pháo hoa: chọn \"Mở ứng dụng\".\n" +
        "10. Linh vật ở góc màn hình: kéo để đổi chỗ, bấm chuột phải để ẩn hôm nay.";

    public CuaSoGioiThieu(string dongBo, string[] lichSu) : base("Giới thiệu & Hướng dẫn", 620, 622)
    {
        DauTrang(ThongTin.Ten, "Nhắc hết giờ làm việc theo giờ Việt Nam, không theo giờ máy tính.");

        Dong("info-circle", "Phiên bản", 120);
        Them(new DongPhienBan("", 0), 153, 120, 447, 26);
        Dong("user", "Tác giả", 146);
        Chu(ThongTin.TacGia + " - " + ThongTin.NoiO, 150, 146, 450);
        Dong("app-window", "Mã nguồn", 172);
        const string a = ThongTin.TrangInfo, b = ThongTin.TrangChu;
        var trang = Them(new LinkLabel
        {
            Text = a + " - " + b,
            TextAlign = ContentAlignment.MiddleLeft,
            LinkBehavior = LinkBehavior.NeverUnderline,
            LinkColor = Mau.Chinh,
            ActiveLinkColor = Mau.ChinhDam
        }, 150, 172, 450, 26);
        trang.Links.Clear();
        trang.Links.Add(0, a.Length, "https://" + a);
        trang.Links.Add(a.Length + 3, b.Length, "https://" + b);
        trang.LinkClicked += (s, e) => Process.Start((string)e.Link.LinkData);
        Dong("alarm-clock", "Nguồn giờ", 198);
        Chu(dongBo, 150, 198, 450);

        TieuDe("book-open-text", "Hướng dẫn sử dụng", 234);
        Them(new Label { Text = HuongDan }, 48, 262, 560, 186);

        TieuDe("history", "Lịch sử phiên bản", 450);
        Them(new TextBox
        {
            Lines = lichSu.TakeWhile(d => d != "").ToArray(), // bản gần nhất, các bản cách nhau một dòng trống
            Multiline = true,
            ReadOnly = true,
            TabStop = false,
            BackColor = Mau.Nen,
            BorderStyle = BorderStyle.None,
            ScrollBars = ScrollBars.Vertical,
            AccessibleName = "Lịch sử phiên bản"
        }, 32, 486, 560, 72);
        Them(new NenBo(Mau.Nen), 20, 478, 580, 88);

        NutBam dong = Them(NutBam.Chinh("Đóng"), 496, 576, 104, 36);
        dong.Click += delegate { Close(); };
        AcceptButton = CancelButton = dong;
        ResumeLayout();
    }

    void Dong(string icon, string ten, int y)
    {
        Icon20(icon, 20, y);
        Chu(ten, 48, y, 100).ForeColor = Mau.ChuPhu;
    }

    void TieuDe(string icon, string ten, int y)
    {
        Icon20(icon, 20, y);
        Chu(ten, 46, y, 400).Font = new Font("Segoe UI", 10.5f, FontStyle.Bold);
    }
}
