using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;

// Khung chung của các cửa sổ mở từ khay.
class CuaSo : Form
{
    protected CuaSo(string tieuDe, int rong, int cao)
    {
        SuspendLayout();
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(rong, cao);
        Text = tieuDe;
        Font = new Font("Segoe UI", 9.75f);
        BackColor = Color.White;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = MinimizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        Icon = Hinh.PhanMem();
    }

    protected T Them<T>(T c, int x, int y, int rong, int cao) where T : Control
    {
        c.Bounds = new Rectangle(x, y, rong, cao);
        Controls.Add(c);
        return c;
    }

    protected void Icon20(string ten, int x, int y) { Them(new PictureBox { Image = Hinh.Nho(ten, 20), SizeMode = PictureBoxSizeMode.CenterImage }, x, y, 20, 26); }

    protected Button Nut(string chu, string icon, int x, int y)
    {
        return Them(new Button
        {
            Text = " " + chu,
            Image = Hinh.Nho(icon, 18),
            TextImageRelation = TextImageRelation.ImageBeforeText
        }, x, y, 100, 36);
    }

    protected Label Chu(string s, int x, int y, int rong)
    {
        return Them(new Label { Text = s, TextAlign = ContentAlignment.MiddleLeft }, x, y, rong, 26);
    }
}

class CuaSoDatGio : CuaSo
{
    readonly Label bayGio;
    readonly DateTimePicker tanLam;
    readonly RadioButton moiNgay, chiHomNay;
    readonly List<CheckBox> cacThu = new List<CheckBox>(); // theo thứ tự thứ Hai (2) ... Chủ nhật (8)
    readonly CheckBox nhac60, nhac30, chuong, tuChay, khongNhac;

    public event Action Luu;

    public CuaSoDatGio(LichLam lich, TrangThai tt, DateTime? gio, bool dangTuChay) : base("Đặt thời gian nghỉ", 470, 386)
    {
        Chu("Bây giờ", 20, 20, 90);
        bayGio = Them(new Label { Font = new Font("Segoe UI", 15, FontStyle.Bold), TextAlign = ContentAlignment.MiddleLeft }, 116, 14, 340, 36);

        Chu("Tan làm", 20, 64, 90);
        DateTime goc = new DateTime(2000, 1, 1);
        tanLam = Them(new DateTimePicker
        {
            Format = DateTimePickerFormat.Custom,
            CustomFormat = "HH:mm",
            ShowUpDown = true,
            MinDate = goc.AddHours(1),
            MaxDate = goc.AddHours(23).AddMinutes(29),
            Font = new Font("Segoe UI", 12),
            AccessibleName = "Giờ tan làm"
        }, 120, 62, 90, 29);

        moiNgay = Them(new RadioButton { Text = "Mọi ngày làm việc" }, 120, 100, 160, 26);
        chiHomNay = Them(new RadioButton { Text = "Chỉ hôm nay", Enabled = gio != null }, 290, 100, 160, 26);
        bool rieng = gio != null && tt.RiengHomNay.Date == gio.Value.Date;
        chiHomNay.Checked = rieng;
        moiNgay.Checked = !rieng;
        tanLam.Value = goc + (rieng ? tt.RiengHomNay.TimeOfDay : lich.KetThuc);
        // Đang xem giờ riêng mà chuyển về mọi ngày: hiện lại giờ thường, tránh lưu nhầm giờ riêng thành giờ cố định.
        moiNgay.CheckedChanged += delegate { if (moiNgay.Checked) tanLam.Value = goc + lich.KetThuc; };

        Chu("Ngày làm", 20, 142, 90);
        for (int thu = 2; thu <= 8; thu++)
            cacThu.Add(Them(new CheckBox { Text = thu == 8 ? "CN" : "T" + thu, Checked = lich.LamThu((DayOfWeek)((thu - 1) % 7)) }, 120 + (thu - 2) * 48, 142, 48, 26));

        Chu("Nhắc trước", 20, 180, 90);
        nhac60 = Them(new CheckBox { Text = "60 phút", Checked = lich.CoNhac(60) }, 120, 180, 100, 26);
        nhac30 = Them(new CheckBox { Text = "30 phút", Checked = lich.CoNhac(30) }, 230, 180, 100, 26);

        Chu("Khác", 20, 218, 90);
        chuong = Them(new CheckBox { Text = "Bật chuông khi nhắc", Checked = lich.Chuong }, 120, 218, 300, 26);
        tuChay = Them(new CheckBox { Text = "Tự chạy cùng Windows", Checked = dangTuChay }, 120, 248, 300, 26);
        khongNhac = Them(new CheckBox { Text = "Không nhắc hôm nay", Checked = gio != null && tt.KhongNhac == gio.Value.Date }, 120, 278, 300, 26);
        chiHomNay.CheckedChanged += delegate { if (chiHomNay.Checked) khongNhac.Checked = false; }; // đặt giờ riêng tức là vẫn muốn nhắc

        var luu = Nut("Lưu", "save", 240, 330);
        var huy = Nut("Hủy", "close", 350, 330);
        luu.Click += delegate
        {
            if (NgayLam == "") MessageBox.Show(this, "Hãy chọn ít nhất một ngày làm việc.", "Nhắc hết giờ", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            else Luu();
        };
        huy.Click += delegate { Close(); };
        AcceptButton = luu;
        CancelButton = huy;
        DatBayGio(gio);
        ResumeLayout();
    }

    public TimeSpan TanLam { get { return new TimeSpan(tanLam.Value.Hour, tanLam.Value.Minute, 0); } }
    public bool ChiHomNay { get { return chiHomNay.Checked; } }
    public bool Chuong { get { return chuong.Checked; } }
    public bool KhongNhac { get { return khongNhac.Checked; } }
    public bool TuChay { get { return tuChay.Checked; } }
    public string NhacTruoc { get { return nhac60.Checked && nhac30.Checked ? "60,30" : nhac60.Checked ? "60" : nhac30.Checked ? "30" : "0"; } }

    public string NgayLam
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
        bayGio.Text = g == null ? "Đang lấy giờ mạng..." : g.Value.ToString("HH:mm:ss") + " (GMT+7)";
        chiHomNay.Enabled = khongNhac.Enabled = g != null;
    }
}

class CuaSoGioiThieu : CuaSo
{
    const string HuongDan =
        "1.  Đặt giờ tan làm: bấm đúp biểu tượng dưới khay hoặc chọn \"Đặt thời gian nghỉ\".\n" +
        "2.  Về sớm hay tăng ca: chọn \"Chỉ hôm nay\", ngày mai tự về giờ cũ.\n" +
        "3.  Phần mềm nhắc trước 60 phút và 30 phút, cửa sổ tự ẩn sau 1 phút.\n" +
        "4.  Hết giờ, phần mềm báo liên tục tới khi bấm TẮT. Nút TẮT hiện sau khi đếm ngược xong.\n" +
        "5.  Cần làm thêm chút nữa: bấm \"Nhắc lại sau 10 phút\".\n" +
        "6.  Thêm ngày nghỉ: chọn \"Ngày nghỉ lễ trong năm\", thêm dòng Nghi=ngày/tháng/năm rồi lưu.\n" +
        "7.  Nên bật \"Tự chạy cùng Windows\" để không phải mở phần mềm mỗi ngày.";

    public CuaSoGioiThieu(string dongBo, string[] lichSu) : base("Giới thiệu & Hướng dẫn", 620, 590)
    {
        using (Icon i = Hinh.PhanMem(Hinh.TheoManHinh(48)))
            Them(new PictureBox { Image = i.ToBitmap(), SizeMode = PictureBoxSizeMode.CenterImage }, 20, 16, 52, 52);
        Them(new Label { Text = "Nhắc hết giờ", Font = new Font("Segoe UI", 16, FontStyle.Bold) }, 82, 14, 500, 32);
        Chu("Nhắc hết giờ làm việc theo giờ Việt Nam, không theo giờ máy tính.", 84, 44, 520);

        Dong("info-circle", "Phiên bản", 84);
        Chu(CapNhat.PhienBan, 150, 84, 450);
        Dong("user", "Tác giả", 112);
        Chu("MạnhNT - Hải Phòng", 150, 112, 450);
        Dong("app-window", "Mã nguồn", 140);
        const string a = "manh.info.vn", b = "manh.ap.vn";
        var trang = Them(new LinkLabel
        {
            Text = a + " - " + b,
            TextAlign = ContentAlignment.MiddleLeft,
            LinkBehavior = LinkBehavior.NeverUnderline,
            LinkColor = Color.FromArgb(37, 99, 235),
            ActiveLinkColor = Color.FromArgb(29, 78, 216)
        }, 150, 140, 450, 26);
        trang.Links.Clear();
        trang.Links.Add(0, a.Length, "https://" + a);
        trang.Links.Add(a.Length + 3, b.Length, "https://" + b);
        trang.LinkClicked += (s, e) => Process.Start((string)e.Link.LinkData);
        Dong("alarm-clock", "Nguồn giờ", 168);
        Chu(dongBo, 150, 168, 450);

        TieuDe("book-open-text", "Hướng dẫn sử dụng", 208);
        Them(new Label { Text = HuongDan }, 48, 238, 560, 150);

        TieuDe("history", "Lịch sử phiên bản", 392);
        Them(new TextBox
        {
            Lines = lichSu,
            Multiline = true,
            ReadOnly = true,
            TabStop = false,
            BackColor = Color.White,
            ScrollBars = ScrollBars.Vertical,
            AccessibleName = "Lịch sử phiên bản"
        }, 20, 422, 580, 106);

        Button dong = Nut("Đóng", "close", 500, 540);
        dong.Click += delegate { Close(); };
        AcceptButton = CancelButton = dong;
        ResumeLayout();
    }

    void Dong(string icon, string ten, int y)
    {
        Icon20(icon, 20, y);
        Chu(ten, 48, y, 100).ForeColor = Color.FromArgb(75, 85, 99);
    }

    void TieuDe(string icon, string ten, int y)
    {
        Icon20(icon, 20, y);
        Chu(ten, 46, y, 400).Font = new Font("Segoe UI", 10.5f, FontStyle.Bold);
    }
}
