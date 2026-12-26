# Bar A: the small window an in-app update shows while it installs (docs/DESIGN.md colours of Warm Stone).
# electron-builder includes this file by its name. The app starts the installer with "--updated /S": an update is
# made visible here, so it also works when an older Vizor starts it. A first install keeps the normal wizard.

!macro customInit
  ${if} ${isUpdated}
    SetSilent normal
  ${endIf}
!macroend

# electron-builder's own check, unchanged; this is the one hook between its extract macro and the use of it.
# It leaves out what its check needs when this hook exists, so that is included here.
!include "getProcessInfo.nsh"
Var pid
!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  !ifdef BUILD_UNINSTALLER
    ${ifNot} ${isUpdated}
      !insertmacro vzQuitVizor
    ${endIf}
  !endif
  !insertmacro _CHECK_APP_RUNNING
  !ifndef BUILD_UNINSTALLER
    !include "${BUILD_RESOURCES_DIR}\installer-extract.nsh"
  !endif
!macroend

# electron-builder's check kills Vizor after about a second. Its normal quit ends a boost, puts the resolution back and
# lets go of the microphone, and may take 60 s (QUIT_LIMIT_MS in src/main/app.ts), so it gets that time first.
# The bypass task's helper is not part of the running app and does not end with it; customUnInstall ends that task.
# shortcut: without PowerShell the quit is not asked for, only electron-builder's check runs; Vizor itself needs PowerShell
!define VZ_RUNNING "Get-CimInstance -ClassName Win32_Process | ? {$$_.Path -and $$_.Path.StartsWith('$INSTDIR\', 'CurrentCultureIgnoreCase') -and $$_.CommandLine -notlike '*--start-bypass*'}"
!macro vzQuitVizor
  ${if} $IsPowerShellAvailable == 0
    nsExec::Exec `"$PowerShellPath" -NoProfile -C "if (${VZ_RUNNING}) { exit 0 } else { exit 1 }"`
    Pop $R0
    ${if} $R0 == 0
      DetailPrint "$(appClosing)"
      ${StdUtils.ExecShellAsUser} $R0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "open" "--quit"
      ${if} $R0 == "ok"
      ${orIf} $R0 == "fallback"
        nsExec::Exec `"$PowerShellPath" -NoProfile -C "$$end = (Get-Date).AddSeconds(65); while ((Get-Date) -lt $$end -and (${VZ_RUNNING})) { Start-Sleep -Milliseconds 500 }"`
        Pop $R0
      ${endIf}
    ${endIf}
  ${endIf}
!macroend

# $R0: 101 "Undo them first", 102 "Uninstall anyway", 2 "Cancel". A MessageBox cannot name its buttons.
!macro vzAskUndo
  StrCpy $R1 "Uninstall Vizor"
  StrCpy $R2 "Some Windows changes made with Vizor may still be on."
  StrCpy $R3 "After Vizor is removed, it can no longer undo them."
  StrCpy $R4 "Undo them first"
  StrCpy $R5 "Uninstall anyway"
  StrCpy $R6 "Cancel"
  ${if} $LANGUAGE == 1055
    StrCpy $R1 "Vizor’u kaldır"
    StrCpy $R2 "Vizor ile yapılan bazı Windows değişiklikleri hâlâ açık olabilir."
    StrCpy $R3 "Vizor kaldırıldıktan sonra bunları geri alamaz."
    StrCpy $R4 "Önce geri al"
    StrCpy $R5 "Yine de kaldır"
    StrCpy $R6 "İptal"
  ${endIf}
  System::Call '*(&w100 R1) p .r1'
  System::Call '*(&w100 R2) p .r2'
  System::Call '*(&w100 R3) p .r3'
  System::Call '*(&w100 R4) p .r4'
  System::Call '*(&w100 R5) p .r5'
  System::Call '*(&w100 R6) p .r6'
  # An invisible window that is always on top owns the question: without it, it can open behind Vizor's own window.
  System::Call 'user32::CreateWindowEx(i 0x88, t "STATIC", t "", i 0x80000000, i 0, i 0, i 0, i 0, p 0, p 0, p 0, p 0) p .R7'
  # TASKDIALOG_BUTTON[3], then TASKDIALOGCONFIG (32-bit: 96 bytes); flag 0x8: Esc and the X cancel
  System::Call '*(i 101, p r4, i 102, p r5, i 2, p r6) p .r7'
  System::Call '*(i 96, p R7, p 0, i 0x8, i 0, p r1, p 0, p r2, p r3, i 3, p r7, i 101, i 0, p 0, i 0, p 0, p 0, p 0, p 0, p 0, p 0, p 0, p 0, i 0) p .r8'
  System::Call 'comctl32::TaskDialogIndirect(p r8, *i .R0, p 0, p 0) i .r9'
  System::Call 'user32::DestroyWindow(p R7)'
  ${if} $9 != 0
    StrCpy $R0 2
    MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION|MB_TOPMOST "$R2 $R3" IDCANCEL +2
    StrCpy $R0 102
  ${endIf}
!macroend

# Before anything is closed or removed. An update and a silent uninstall ask nothing.
!macro customUnInit
  ${ifNot} ${isUpdated}
  ${andIfNot} ${Silent}
    !insertmacro vzAskUndo
    ${if} $R0 == 101
      # Vizor only shows its page for this argument; the user undoes there and uninstalls again.
      ${StdUtils.ExecShellAsUser} $R0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "open" "--before-uninstall"
      ${if} $R0 != "ok"
      ${andIf} $R0 != "fallback"
        StrCpy $R1 "Vizor could not be opened. Open it yourself and go to Settings › Data & backup."
        ${if} $LANGUAGE == 1055
          StrCpy $R1 "Vizor açılamadı. Vizor’u kendiniz açıp Ayarlar › Veri ve yedek bölümüne gidin."
        ${endIf}
        MessageBox MB_OK|MB_ICONEXCLAMATION|MB_TOPMOST "$R1"
      ${endIf}
      Quit
    ${elseIf} $R0 != 102
      Quit
    ${endIf}
  ${endIf}
!macroend

# The uninstall wizard's first page. When the question closes, Windows goes back to Vizor's window and the wizard would
# open behind it: always on top for a moment puts it in front, also when Windows does not let it take the focus.
!macro customUnWelcomePage
  !define MUI_CUSTOMFUNCTION_UNGUIINIT un.vizorFront
  Function un.vizorFront
    System::Call 'user32::SetWindowPos(p $HWNDPARENT, p -1, i 0, i 0, i 0, i 0, i 0x0003)'
    BringToFront
    System::Call 'user32::SetWindowPos(p $HWNDPARENT, p -2, i 0, i 0, i 0, i 0, i 0x0003)'
  FunctionEnd
  !insertmacro MUI_UNPAGE_WELCOME
!macroend

!macro vzScale OUT PX
  IntOp ${OUT} ${PX} * $vzDpi
  IntOp ${OUT} ${OUT} / 96
!macroend

# $vzItem to x, y, w, h (in 96 dpi pixels)
!macro vzPlace X Y W H
  !insertmacro vzScale $R1 ${X}
  !insertmacro vzScale $R2 ${Y}
  !insertmacro vzScale $R3 ${W}
  !insertmacro vzScale $R4 ${H}
  System::Call 'user32::SetWindowPos(p $vzItem, p 0, i R1, i R2, i R3, i R4, i 0x0054)'
!macroend

!macro vzText TEXT SIZE WEIGHT COLOR
  CreateFont $R5 "Segoe UI" ${SIZE} ${WEIGHT}
  SendMessage $vzItem ${WM_SETFONT} $R5 1
  SendMessage $vzItem ${WM_SETTEXT} 0 "STR:${TEXT}"
  SetCtlColors $vzItem ${COLOR} 3D3933
!macroend

!macro vzHide ID
  GetDlgItem $vzItem $HWNDPARENT ${ID}
  ShowWindow $vzItem ${SW_HIDE}
!macroend

# Runs where the wizard's pages are declared, just before the install page.
!macro customPageAfterChangeDir
  Var /GLOBAL vzDpi
  Var /GLOBAL vzPage
  Var /GLOBAL vzItem

  Function vizorUpdateShow
    ${ifNot} ${isUpdated}
      Return
    ${endIf}
    System::Call 'user32::GetDC(p 0) p .R0'
    System::Call 'gdi32::GetDeviceCaps(p R0, i 88) i .s'
    Pop $vzDpi
    System::Call 'user32::ReleaseDC(p 0, p R0)'

    # English, or Turkish on a Turkish Windows
    StrCpy $R6 "Updating Vizor"
    StrCpy $R7 "Vizor opens by itself when this is done."
    StrCpy $R8 "Installing version ${VERSION}"
    ${if} $LANGUAGE == 1055
      StrCpy $R6 "Vizor güncelleniyor"
      StrCpy $R7 "İşlem bitince Vizor kendiliğinden açılır."
      StrCpy $R8 "Sürüm ${VERSION} yükleniyor"
    ${endIf}
    SendMessage $HWNDPARENT ${WM_SETTEXT} 0 "STR:$R6"

    # Every part of the wizard's frame goes; the title (1037) and the line below it (1038) are used again.
    !insertmacro vzHide 1
    !insertmacro vzHide 2
    !insertmacro vzHide 3
    !insertmacro vzHide 1028
    !insertmacro vzHide 1034
    !insertmacro vzHide 1035
    !insertmacro vzHide 1036
    !insertmacro vzHide 1039
    !insertmacro vzHide 1045
    !insertmacro vzHide 1046
    !insertmacro vzHide 1256

    # A window without a title bar, in the middle of the screen, with Windows 11's round corners
    System::Call 'user32::SetWindowLong(p $HWNDPARENT, i -16, i 0x92080000)'
    !insertmacro vzScale $R3 380
    !insertmacro vzScale $R4 150
    System::Call 'user32::GetSystemMetrics(i 0) i .R1'
    System::Call 'user32::GetSystemMetrics(i 1) i .R2'
    IntOp $R1 $R1 - $R3
    IntOp $R1 $R1 / 2
    IntOp $R2 $R2 - $R4
    IntOp $R2 $R2 / 2
    System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i R1, i R2, i R3, i R4, i 0x0064)'
    System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 33, *i 2, i 4)'
    SetCtlColors $HWNDPARENT FAF7F0 3D3933

    GetDlgItem $vzItem $HWNDPARENT 1037
    !insertmacro vzPlace 80 22 280 26
    !insertmacro vzText $R6 12 600 FAF7F0
    GetDlgItem $vzItem $HWNDPARENT 1038
    !insertmacro vzPlace 80 48 280 20
    !insertmacro vzText $R7 9 400 D3CBBD

    # The installer's own icon (the Visor V)
    !insertmacro vzScale $R3 44
    System::Call 'kernel32::GetModuleHandle(p 0) p .R0'
    System::Call 'user32::LoadImage(p R0, p 103, i 1, i R3, i R3, i 0) p .R5'
    System::Call 'user32::CreateWindowEx(i 0, t "STATIC", t "", i 0x50000003, i 0, i 0, i R3, i R3, p $HWNDPARENT, p 0, p R0, p 0) p .s'
    Pop $vzItem
    SetCtlColors $vzItem FAF7F0 3D3933
    SendMessage $vzItem 0x0170 $R5 0
    !insertmacro vzPlace 20 22 44 44

    # The install page: its real progress bar and one line of text
    FindWindow $vzPage "#32770" "" $HWNDPARENT
    SetCtlColors $vzPage FAF7F0 3D3933
    StrCpy $vzItem $vzPage
    !insertmacro vzPlace 20 84 340 50
    GetDlgItem $vzItem $vzPage 1016
    ShowWindow $vzItem ${SW_HIDE}
    GetDlgItem $vzItem $vzPage 1027
    ShowWindow $vzItem ${SW_HIDE}
    GetDlgItem $vzItem $vzPage 1004
    System::Call 'uxtheme::SetWindowTheme(p $vzItem, w " ", w " ")'
    System::Call 'user32::SetWindowLong(p $vzItem, i -16, i 0x50000001)'
    System::Call 'user32::SetWindowLong(p $vzItem, i -20, i 0)'
    SendMessage $vzItem 0x0409 0 0x00A2CAE1
    SendMessage $vzItem 0x2001 0 0x004B545A
    !insertmacro vzPlace 0 0 340 8
    GetDlgItem $vzItem $vzPage 1006
    !insertmacro vzPlace 0 18 340 20
    !insertmacro vzText $R8 9 400 D3CBBD
    System::Call 'user32::RedrawWindow(p $HWNDPARENT, p 0, p 0, i 0x0185)'
  FunctionEnd
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW vizorUpdateShow
!macroend

# A real uninstall (an update runs the old uninstaller too, with --updated) also takes back what Vizor set up itself:
# its two admin tasks, the admin helper's folder, "Start with Windows" and the updater's copy of the installer. Settings and saves stay.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    nsExec::Exec '"$SYSDIR\schtasks.exe" /End /TN "Vizor Bypass"'
    Pop $R0
    nsExec::Exec '"$SYSDIR\schtasks.exe" /Delete /F /TN "Vizor Bypass"'
    Pop $R0
    nsExec::Exec '"$SYSDIR\schtasks.exe" /Delete /F /TN "Vizor Helper"'
    Pop $R0
    # The admin helper's own folder (helperAdminRoot, src/helper/admin-folder.ts); $PROGRAMFILES64 is never empty.
    RMDir /r "$PROGRAMFILES64\Vizor-helper"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"
    SetShellVarContext current
    RMDir /r "$LOCALAPPDATA\vizor-updater"
    RMDir /r "$TEMP\Vizor-engines"
    SetShellVarContext all
  ${endIf}
!macroend

# The wizard's last page as electron-builder makes it; an update starts Vizor and closes instead of showing it.
!macro customFinishPage
  Function StartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  Function vizorFinishPre
    ${if} ${isUpdated}
      HideWindow
      Call StartApp
      !insertmacro quitSuccess
    ${endIf}
  FunctionEnd

  !define MUI_PAGE_CUSTOMFUNCTION_PRE vizorFinishPre
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !insertmacro MUI_PAGE_FINISH
!macroend
