using System;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle(ThongTin.Ten)]
[assembly: AssemblyProduct(ThongTin.Ten)]
[assembly: AssemblyCompany(ThongTin.TacGia + " - " + ThongTin.NoiO)]
[assembly: AssemblyCopyright(ThongTin.NamBanQuyen + ThongTin.TacGia + ".")]

// Tham số: --khay = vào thẳng khay, không mở cửa sổ (tự chạy cùng Windows); --vua-cap-nhat = do bản cũ gọi sau khi thay file.
static class Program
{
    static Mutex khoa;

    [DllImport("user32.dll")]
    static extern bool AllowSetForegroundWindow(int pid);

    [STAThread]
    static void Main(string[] args)
    {
        bool vaoKhay = Array.IndexOf(args, "--khay") >= 0, vuaCapNhat = Array.IndexOf(args, "--vua-cap-nhat") >= 0;
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (khoa = new Mutex(false, "NhacHetGio_GMT7"))
        using (var goiMo = new EventWaitHandle(false, EventResetMode.AutoReset, "NhacHetGio_GMT7_Mo"))
        {
            if (!GiuKhoa(vuaCapNhat ? 5000 : 0))
            {
                // Đang chạy sẵn: nhờ bản đó mở cửa sổ đặt thời gian (-1: cho phép nó hiện lên trước).
                if (!vaoKhay) { AllowSetForegroundWindow(-1); goiMo.Set(); }
                return;
            }
            Application.Run(new Khay(goiMo, !vaoKhay, vuaCapNhat));
        }
    }

    public static bool GiuKhoa(int cho)
    {
        try { return khoa.WaitOne(cho); }
        catch (AbandonedMutexException) { return true; } // lần chạy trước bị tắt ngang
    }

    public static void NhaKhoa() { khoa.ReleaseMutex(); }
}
