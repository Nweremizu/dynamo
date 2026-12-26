; The notifications sparse package (src/providers/notifications/package.rs)
; lives in the app data folder. Uninstalling with "delete app data" wipes that
; folder but leaves the package registered, and from then on Windows refuses to
; start the exe ("Installation failed") because its embedded manifest links it
; to the broken package. Drop the package whenever its manifest is gone; the
; app registers it again when notifications are turned back on.
!macro DI_REMOVE_BROKEN_PACKAGE
  Push $0
  nsExec::Exec `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$p = Get-AppxPackage -Name Dynamo; if ($$p -and (-not $$p.InstallLocation -or -not (Test-Path (Join-Path $$p.InstallLocation 'AppxManifest.xml')))) { $$p | Remove-AppxPackage }"`
  Pop $0
  Pop $0
!macroend

; Repairs installations already broken by an earlier uninstall.
!macro NSIS_HOOK_PREINSTALL
  !insertmacro DI_REMOVE_BROKEN_PACKAGE
!macroend

; Keep this repair in sync with notifications.wxs.
!macro NSIS_HOOK_POSTINSTALL
  Push $0
  Push $OUTDIR
  SetOutPath "$INSTDIR"
  nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$$p = Get-AppxPackage -Name Dynamo | Where-Object Publisher -eq 'CN=Dynamo'; if ($$p -and $$p.InstallLocation -eq (Join-Path $$env:APPDATA 'app.dynamo.desktop\package')) { try { Add-AppxPackage -Register (Join-Path $$p.InstallLocation 'AppxManifest.xml') -ExternalLocation (Get-Location).Path -ErrorAction Stop } catch { $$p | Remove-AppxPackage -ErrorAction Stop; Add-AppxPackage -Register (Join-Path $$p.InstallLocation 'AppxManifest.xml') -ExternalLocation (Get-Location).Path -ErrorAction Stop } }"`
  Pop $0
  Pop $OUTDIR
  SetOutPath "$OUTDIR"
  DetailPrint "Dynamo notification package repair: $0"
  Pop $0
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro DI_REMOVE_BROKEN_PACKAGE
!macroend
