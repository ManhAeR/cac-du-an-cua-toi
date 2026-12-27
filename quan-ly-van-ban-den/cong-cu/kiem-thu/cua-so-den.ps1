# Gõ phím vào / đọc chữ trên cửa sổ đen của một tiến trình (kiem-tra-cua-so.ps1 gọi). Phải là tiến trình riêng: một tiến trình chỉ gắn được một cửa sổ đen.
# -Go: chữ cần gõ (base64). -Cho: chờ tới khi chữ trên cửa sổ khớp mẫu này (base64), tối đa 15 giây; gõ và chờ trong cùng một lần gọi thì kịp đọc các dòng chỉ hiện vài giây.
param([uint32]$So, [string]$Go, [string]$Ra, [string]$Cho)
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class C {
  [DllImport("kernel32.dll")] static extern bool FreeConsole();
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool AttachConsole(uint p);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateFile(string n, uint a, uint s, IntPtr x, uint d, uint f, IntPtr t);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [StructLayout(LayoutKind.Explicit, CharSet=CharSet.Unicode, Size=20)] struct IR { [FieldOffset(0)] public ushort T; [FieldOffset(4)] public int Down; [FieldOffset(8)] public ushort Rep; [FieldOffset(10)] public ushort VK; [FieldOffset(12)] public ushort SC; [FieldOffset(14)] public char Ch; [FieldOffset(16)] public uint St; }
  [DllImport("kernel32.dll", EntryPoint="WriteConsoleInputW", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool WriteConsoleInput(IntPtr h, IR[] r, uint n, out uint w);
  [DllImport("kernel32.dll", EntryPoint="ReadConsoleOutputCharacterW", CharSet=CharSet.Unicode)] static extern bool ReadConsoleOutputCharacter(IntPtr h, StringBuilder s, uint n, uint xy, out uint w);
  [DllImport("kernel32.dll")] static extern bool ReadConsoleOutputAttribute(IntPtr h, ushort[] a, uint n, uint xy, out uint w);
  [StructLayout(LayoutKind.Sequential)] struct BI { public short cx, cy, px, py; public ushort at; public short l,t,r,b, mx,my; }
  [DllImport("kernel32.dll")] static extern bool GetConsoleScreenBufferInfo(IntPtr h, out BI b);
  public static string Go(uint pid, string go) {
    FreeConsole(); if (!AttachConsole(pid)) return "KHONG-GAN " + Marshal.GetLastWin32Error();
    try {
      if (go != "") { var i = CreateFile("CONIN$", 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero); var a = new IR[go.Length*2]; for (int k=0;k<go.Length;k++) { char c = go[k]; for (int d=0; d<2; d++) a[k*2+d] = new IR{T=1,Down=1-d,Rep=1,VK=(ushort)(c=='\r'?13:0),Ch=c}; } uint w; WriteConsoleInput(i, a, (uint)a.Length, out w); CloseHandle(i); return "ghi " + w; }
      var o = CreateFile("CONOUT$", 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero); BI b; GetConsoleScreenBufferInfo(o, out b); var s = new StringBuilder();
      for (int y=0; y<=b.py; y++) { var l = new StringBuilder(b.cx+1); uint n; ReadConsoleOutputCharacter(o, l, (uint)b.cx, (uint)(y<<16), out n); var m = new ushort[b.cx]; ReadConsoleOutputAttribute(o, m, (uint)b.cx, (uint)(y<<16), out n);
        string d = l.ToString(); int mau = 0; for (int x=0; x<d.Length && x<b.cx; x++) { int k = m[x] & 15; if (k != 12 && k != 11) k = 0; if (k != mau) { if (mau != 0) s.Append("}"); if (k != 0) s.Append(k == 12 ? "{đỏ " : "{xanh "); mau = k; } s.Append(d[x]); } if (mau != 0) s.Append("}"); s.AppendLine(); } CloseHandle(o); return s.ToString();
    } finally { FreeConsole(); }
  }
}
'@
# -So 0: báo đã sẵn sàng (<Ra>.san) rồi chờ số tiến trình trong <Ra>.so
if (-not $So) { Set-Content "$Ra.san" 1; for ($i = 0; -not $So -and $i -lt 1200; $i++) { Start-Sleep -Milliseconds 50; $So = Get-Content "$Ra.so" -ErrorAction SilentlyContinue } }
function Giai($s) { [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($s)) }
$chu = ''; if ($Go) { $chu = [C]::Go($So, (Giai $Go)) }
if ($Cho) {
  $mau = Giai $Cho; $het = (Get-Date).AddSeconds(15)
  do { $c = [C]::Go($So, ''); if ($c -notlike 'KHONG-GAN*') { $chu = $c }; if ($c -like $mau) { break }; Start-Sleep -Milliseconds 100 } while ((Get-Date) -lt $het -and (Get-Process -Id $So -ErrorAction SilentlyContinue))
}
[IO.File]::WriteAllText($Ra, $chu)
