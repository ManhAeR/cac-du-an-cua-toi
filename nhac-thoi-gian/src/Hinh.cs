using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Reflection;

// Biểu tượng dựng sẵn trong .exe: app.ico và các PNG 64px trong src\hinh (Material Symbols, giấy phép ở src\hinh\LICENSE.txt).
static class Hinh
{
    static Stream Mo(string ten) { return Assembly.GetExecutingAssembly().GetManifestResourceStream(ten); }

    public static Icon PhanMem() { using (Stream s = Mo("app.ico")) return new Icon(s); }

    // Lấy đúng khung cỡ đó trong app.ico nên không bị nhòe.
    public static Icon PhanMem(int co) { using (Stream s = Mo("app.ico")) return new Icon(s, co, co); }

    // co: kích thước ở màn hình 100%, tự nhân theo độ phóng to của Windows.
    public static Image Nho(string ten, int co)
    {
        co = TheoManHinh(co);
        var kq = new Bitmap(co, co);
        using (Stream s = Mo(ten + ".png"))
        using (var goc = new Bitmap(s))
        using (Graphics g = Graphics.FromImage(kq))
        {
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.DrawImage(goc, 0, 0, co, co);
        }
        return kq;
    }

    // Mức phóng của Windows, 1 là 100%. Phần mềm khai báo dpiAware nên số này không đổi suốt lúc chạy.
    public static readonly float TiLe = DocTiLe();

    static float DocTiLe() { using (Graphics g = Graphics.FromHwnd(System.IntPtr.Zero)) return g.DpiX / 96; }

    public static int TheoManHinh(int px) { return (int)System.Math.Round(px * TiLe); }
}
