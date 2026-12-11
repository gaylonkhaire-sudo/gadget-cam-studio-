; Version 2 has no virtual camera or phone server. Clean up what version 1 installed.
!macro customInstall
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Gadget Cam Studio"'
!macroend

!macro customUnInstall
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Gadget Cam Studio"'
!macroend
