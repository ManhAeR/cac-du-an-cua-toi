!macro customInstall
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="LanDrop" program="$INSTDIR\LanDrop.exe"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="LanDrop" dir=in action=allow program="$INSTDIR\LanDrop.exe" enable=yes profile=private,domain'
!macroend

!macro customUnInstall
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="LanDrop" program="$INSTDIR\LanDrop.exe"'
!macroend
