!macro customInstall
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="mLANDrop" program="$INSTDIR\mLANDrop.exe"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="mLANDrop" dir=in action=allow program="$INSTDIR\mLANDrop.exe" enable=yes profile=private,domain'
!macroend

!macro customUnInstall
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="mLANDrop" program="$INSTDIR\mLANDrop.exe"'
!macroend
