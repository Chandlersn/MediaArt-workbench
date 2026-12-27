; Windows upgrade runs this hook before uninstallOldVersion.
!ifndef BUILD_UNINSTALLER
  !macro customInit
    ReadRegStr $R2 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $R2 != ""
    ${AndIf} ${FileExists} "$R2\resources\data\*.*"
      MessageBox MB_ICONSTOP|MB_OK "检测到全机共享的旧数据，请由管理员先备份并迁移。" /SD IDOK
      Abort
    ${EndIf}
  !macroend

  !macro customCheckAppRunning
    ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
    ${If} $R0 == 0
      MessageBox MB_ICONSTOP|MB_OK "请先关闭工作台再安装。" /SD IDOK
      Abort
    ${EndIf}
    ReadRegStr $R1 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $R1 == ""
      StrCpy $R1 "$INSTDIR"
    ${EndIf}
    ${If} ${FileExists} "$R1\resources\data\*.*"
      ReadEnvStr $R3 APPDATA
      InitPluginsDir
      File /oname=$PLUGINSDIR\desktop.py "${PROJECT_DIR}\scripts\desktop.py"
      ; Use the very same runtime for the pre-uninstall backup as on first launch.
      !ifdef APP_BUILD_DIR
        !define WB_RUNTIME "${APP_BUILD_DIR}\resources\runtime"
      !else
        !searchreplace WB_RUNTIME "${APP_64}" "${APP_64_NAME}" "win-unpacked\resources\runtime"
      !endif
      Push $OUTDIR
      SetOutPath "$PLUGINSDIR\runtime"
      File /r "${WB_RUNTIME}\*.*"
      Pop $R0
      SetOutPath "$R0"
      nsExec::ExecToStack '"$PLUGINSDIR\runtime\python.exe" -I -B -X utf8 "$PLUGINSDIR\desktop.py" --preserve "$R1\resources" "$R3\MediaArt-workbench"'
      Pop $R0
      Pop $R2
      ${If} $R0 != 0
        MessageBox MB_ICONSTOP|MB_OK "旧数据未能完整备份，升级已停止。请检查 8080 端口、旧库与磁盘空间。" /SD IDOK
        Abort
      ${EndIf}
    ${EndIf}
  !macroend
!endif
