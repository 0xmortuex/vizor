# Included by customCheckAppRunning (installer.nsh), after electron-builder defined its own extractUsing7za.
# That one unpacks to a temp folder and copies everything again, which is 5 of the 16 seconds of an update. The old
# version is already uninstalled at this point, so the files go straight into place. The plugin reports no error
# (a full disk), so the size on disk is compared with the size the build wrote down.
!macroundef extractUsing7za
!macro extractUsing7za FILE
  vzExtract:
    Nsis7z::Extract "${FILE}"
    ${GetSize} "$INSTDIR" "/S=0K" $R0 $R1 $R2
    IntOp $R0 $R0 + 8 # the two sizes are rounded differently
    ${if} $R0 < ${APP_64_UNPACKED_SIZE}
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(decompressionFailed)" /SD IDCANCEL IDRETRY vzExtract
      SetErrorLevel 2
      Quit
    ${endIf}
!macroend
