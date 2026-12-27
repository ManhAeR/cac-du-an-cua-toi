using System;
using System.Runtime.InteropServices;
using System.Text;

// Windows 10 chỉ bỏ biểu tượng của phần mềm đã tắt khi chuột lướt qua nó. Ở đây gửi tin "chuột lướt qua" tới khay để Windows dọn ngay,
// con trỏ thật không di chuyển. Windows 11 tự dọn và không có các cửa sổ này.
static class DonKhay
{
    delegate bool MoiCuaSo(IntPtr h, IntPtr l);
    [StructLayout(LayoutKind.Sequential)]
    struct Khung { public int Trai, Tren, Phai, Duoi; }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr FindWindowEx(IntPtr cha, IntPtr sau, string lop, string ten);
    [DllImport("user32.dll")]
    static extern bool EnumChildWindows(IntPtr cha, MoiCuaSo viec, IntPtr l);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetClassName(IntPtr h, StringBuilder ten, int dai);
    [DllImport("user32.dll")]
    static extern bool GetClientRect(IntPtr h, out Khung k);
    [DllImport("user32.dll")]
    static extern IntPtr SendMessageTimeout(IntPtr h, int tin, IntPtr w, IntPtr l, int kieu, int cho, out IntPtr kq);

    public static void Don()
    {
        IntPtr thanhTacVu = FindWindowEx(IntPtr.Zero, IntPtr.Zero, "Shell_TrayWnd", null);
        if (thanhTacVu != IntPtr.Zero) Quet(FindWindowEx(thanhTacVu, IntPtr.Zero, "TrayNotifyWnd", null));
        Quet(FindWindowEx(IntPtr.Zero, IntPtr.Zero, "NotifyIconOverflowWindow", null)); // ngăn biểu tượng ẩn
    }

    public static void Quet(IntPtr cha)
    {
        if (cha == IntPtr.Zero) return; // với 0, EnumChildWindows sẽ duyệt mọi cửa sổ trên máy
        EnumChildWindows(cha, delegate(IntPtr h, IntPtr l)
        {
            var lop = new StringBuilder(64);
            GetClassName(h, lop, lop.Capacity);
            Khung k;
            if (lop.ToString() != "ToolbarWindow32" || !GetClientRect(h, out k)) return true;
            const int WM_MOUSEMOVE = 0x200, SMTO_ABORTIFHUNG = 2, Buoc = 8; // biểu tượng nhỏ nhất rộng 16
            IntPtr kq;
            for (int y = Buoc / 2; y < k.Duoi; y += Buoc)
                for (int x = Buoc / 2; x < k.Phai; x += Buoc)
                    if (SendMessageTimeout(h, WM_MOUSEMOVE, IntPtr.Zero, (IntPtr)(y << 16 | x), SMTO_ABORTIFHUNG, 100, out kq) == IntPtr.Zero) return false; // Explorer đang treo
            return true;
        }, IntPtr.Zero);
    }
}
