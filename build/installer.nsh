!macro customUnInstall
  ${ifNot} ${isUpdated}
    ; A development checkout or another copy can own the same startup entry.
    ReadRegStr $R0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Amatta"
    ${if} $R0 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --amatta-login-start'
    ${orIf} $R0 == '$INSTDIR\${APP_EXECUTABLE_FILENAME} --amatta-login-start'
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Amatta"
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "Amatta"
    ${endIf}
  ${endIf}
!macroend
