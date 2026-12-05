; DGSports.exe — the app's launcher (desktop and Start menu shortcuts), installed next to
; node\, tools\ and services\ in the install folder. Built by build.sh:
;   makensis -DVERSION=1.0.0 -DOUTFILE=<stage>\app\DGSports.exe launcher.nsi
;
;   Website already answering → open the Admin page in the browser. Nothing else.
;   Not answering            → ask for administrator once (UAC), then in that elevated copy
;                              (DGSports.exe /start): update the LAN IP (tools\update-ip.mjs),
;                              start DGSports API and DGSports Recorder; wait until the website
;                              answers ("Starting DGSports…"), then open the browser.

Unicode true
!include "LogicLib.nsh"
!include "FileFunc.nsh"

!ifndef VERSION
  !define VERSION "0.0.0"
!endif
!ifndef OUTFILE
  !define OUTFILE "DGSports.exe"
!endif
; Only if node can't say (it prints http://<LAN IP>:4021/admin)
!define FALLBACK_URL "http://localhost:4021/admin"
!define NODE '"$EXEDIR\node\node.exe"'

; CR-063: the app's icon (front/scripts/brand-icons.mjs), passed by build.sh
!ifdef ICON
  Icon "${ICON}"
!endif
Name "DiGiSports Cam"
Caption "DiGiSports Cam"
OutFile "${OUTFILE}"
RequestExecutionLevel user
SilentInstall silent
SetCompressor /SOLID lzma

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "DiGiSports Cam"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "DiGiSports Cam"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "DiGiSports Cam"

Section
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/start" $R1
  ${IfNot} ${Errors}
    Call StartServices
    Quit
  ${EndIf}

  ; Already running → just the browser
  nsExec::Exec '${NODE} "$EXEDIR\tools\launch.mjs" --check'
  Pop $0
  ${If} $0 != 0
    ; Starting needs administrator (services, back\.env)
    ClearErrors
    ExecShellWait "runas" "$EXEPATH" "/start" SW_HIDE
    ${If} ${Errors}
      MessageBox MB_ICONEXCLAMATION "DiGiSports Cam isn't running, and starting it needs administrator \
        approval. Open DiGiSports Cam again and choose Yes."
      Quit
    ${EndIf}
    Banner::show /set 76 "Starting DiGiSports Cam..." "This takes a few seconds."
    nsExec::Exec '${NODE} "$EXEDIR\tools\launch.mjs" --wait 90'
    Pop $0
    Banner::destroy
    ${If} $0 != 0
      MessageBox MB_ICONEXCLAMATION "DiGiSports Cam didn't start. Is MySQL running? The reason is in \
        $EXEDIR\services\logs\DGSports-API.out.log."
      Quit
    ${EndIf}
  ${EndIf}

  ; The PC's LAN IP link (what phones, other PCs and the QR signs use), never localhost
  nsExec::ExecToStack '${NODE} "$EXEDIR\tools\launch.mjs" --url'
  Pop $0
  Pop $1
  ${If} $0 != 0
  ${OrIf} $1 == ""
    StrCpy $1 "${FALLBACK_URL}"
  ${EndIf}
  ; The output ends in a newline
  ${Do}
    StrCpy $2 $1 1 -1
    ${If} $2 != "$\n"
    ${AndIf} $2 != "$\r"
      ${Break}
    ${EndIf}
    StrCpy $1 $1 -1
  ${Loop}
  ExecShell "open" "$1"
SectionEnd

; The elevated copy: IP first, then the services (API first, the recorder depends on it)
Function StartServices
  nsExec::Exec '${NODE} "$EXEDIR\tools\update-ip.mjs"'
  Pop $0
  nsExec::Exec '"$EXEDIR\services\DGSports-API.exe" start'
  Pop $0
  nsExec::Exec '"$EXEDIR\services\DGSports-Recorder.exe" start'
  Pop $0
FunctionEnd
