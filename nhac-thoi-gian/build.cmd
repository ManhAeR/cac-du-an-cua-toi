@echo off
rem Chay test roi bien dich NhacHetGio.exe bang trinh bien dich co san trong Windows.
setlocal enabledelayedexpansion
cd /d "%~dp0"
set CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe
if not exist build mkdir build
set KEM=/resource:src\app.ico,app.ico /resource:src\gio-lam.ini,gio-lam.ini /resource:phien-ban.txt,phien-ban.txt
for %%f in (src\hinh\*.png) do set KEM=!KEM! /resource:%%f,%%~nxf
"%CSC%" /nologo /codepage:65001 !KEM! /out:build\Test.exe test\Test.cs src\LichLam.cs src\GioMang.cs src\BaoDong.cs src\CapNhat.cs src\KhoaCapNhat.cs src\PhienBan.cs src\Hinh.cs src\GiaiTri.cs src\Slogan.cs src\CuaSo.cs src\GiaoDien.cs src\DonKhay.cs || exit /b 1
build\Test.exe src\gio-lam.ini phien-ban.txt || exit /b 1
"%CSC%" /nologo /codepage:65001 /target:winexe /win32manifest:src\app.manifest /win32icon:src\app.ico !KEM! /out:build\NhacHetGio.exe src\*.cs || exit /b 1
del /q NhacHetGio.exe.cu 2>nul
move /y build\NhacHetGio.exe NhacHetGio.exe >nul 2>nul && goto xong
rem Phan mem dang chay thi Windows khong cho ghi de, nhung cho doi ten.
if exist NhacHetGio.exe.cu (echo Hay tat phan mem dang chay roi dung lai. & exit /b 1)
ren NhacHetGio.exe NhacHetGio.exe.cu || exit /b 1
move /y build\NhacHetGio.exe NhacHetGio.exe >nul || exit /b 1
:xong
echo Da tao NhacHetGio.exe
