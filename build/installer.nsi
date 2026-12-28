Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"

!ifndef ROOT
  !define ROOT "."
!endif

!define APP_NAME "WT Studio"
!define APP_EXE "WT Studio.exe"
!define APP_VERSION "2.3.0"
!define APP_PUBLISHER "GT730"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\WTStudio"

Name "${APP_NAME}"
Caption "${APP_NAME} ${APP_VERSION} Setup"
OutFile "${ROOT}\release\WT Studio-2.3.0-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\WT Studio"
InstallDirRegKey HKCU "Software\WTStudio" "InstallDir"
RequestExecutionLevel user
SetCompressor zlib
ShowInstDetails show
ShowUninstDetails show
XPStyle on

!define MUI_ICON "${ROOT}\resources\icons\app.ico"
!define MUI_UNICON "${ROOT}\resources\icons\app.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Run WT Studio"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH

!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"

Section "WT Studio (required)" SecMain
  SetOutPath "$INSTDIR"
  DetailPrint "Copying WT Studio files..."
  File /r "${ROOT}\release\win-unpacked\*.*"
  File /oname=app.ico "${ROOT}\resources\icons\app.ico"
  File /oname=README.md "${ROOT}\README.md"
  WriteUninstaller "$INSTDIR\Uninstall WT Studio.exe"
  ; Allow silent CI/test installations to avoid touching desktop/Start menu.
  ReadEnvStr $0 "WT_LANG_NO_SHORTCUTS"
  ${If} $0 != "1"
    CreateDirectory "$SMPROGRAMS\WT Studio"
    CreateShortCut "$DESKTOP\WT Studio.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\app.ico" 0
    CreateShortCut "$SMPROGRAMS\WT Studio\WT Studio.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\app.ico" 0
    CreateShortCut "$SMPROGRAMS\WT Studio\Uninstall WT Studio.lnk" "$INSTDIR\Uninstall WT Studio.exe"
  ${EndIf}
  WriteRegStr HKCU "Software\WTStudio" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "Publisher" "${APP_PUBLISHER}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\${APP_EXE}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall WT Studio.exe"'
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  DetailPrint "Removing WT Studio..."
  Delete "$DESKTOP\WT Studio.lnk"
  RMDir /r "$SMPROGRAMS\WT Studio"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
  DeleteRegKey HKCU "Software\WTStudio"
SectionEnd
