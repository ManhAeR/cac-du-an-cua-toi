@echo off
chcp 65001 >nul
rem Bien dich lai phan mem tu ma nguon src\*.cs (chi can khi sua ma may chu).
rem Tat may chu truoc khi bien dich: chuot phai bieu tuong o khay he thong, chon Tat may chu.
cd /d "%~dp0.."
set "TEN=Quản lý văn bản đến.exe"
echo Dang bien dich "%TEN%" ...
"%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /optimize /codepage:65001 /target:winexe /out:"%TEN%" /win32icon:src\app.ico /resource:src\app.ico,AppIcon.ico /r:System.Web.Extensions.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll src\Server.cs src\PhienBan.cs src\CapNhat.cs src\KhoaCapNhat.cs
if errorlevel 1 (
  echo.
  echo BIEN DICH THAT BAI. Neu bao "dang duoc dung" thi hay tat may chu truoc: chuot phai bieu tuong o khay he thong, chon Tat may chu.
) else (
  echo Xong. Nhap dup "%TEN%" de khoi dong.
)
pause