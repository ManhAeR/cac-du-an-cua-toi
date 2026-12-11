@echo off
rem Bien dich bang csc co san trong .NET Framework 4 (Windows 10/11), khong can cai them gi.
set CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe
if not exist "%CSC%" set CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe
"%CSC%" /nologo /codepage:65001 /target:winexe /optimize /win32icon:"%~dp0app.ico" /out:"%~dp0ClaudeShutdown.exe" /resource:"%~dp0tab-timer.png",tab-timer.png /resource:"%~dp0tab-claude.png",tab-claude.png /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll "%~dp0ClaudeShutdown.cs"
