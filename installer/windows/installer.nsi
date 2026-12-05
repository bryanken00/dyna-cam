; PLAN-011 — DGSports Standalone installer for Windows (NSIS 3, built on macOS by build.sh).
;
; Installs node.exe, ffmpeg, the API with the website (back\, served on port 4021), the
; recorder box (edge\) and two WinSW services (DGSports API, DGSports Recorder) that start
; with Windows. MySQL is NOT installed: the person installing gives its login. Settings,
; keys and recordings are kept on upgrade; uninstall asks before deleting them.
;
; makensis -DVERSION=1.0.0 -DSTAGE=<stage dir> -DOUTFILE=<out.exe> installer.nsi

Unicode true
!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
!include "StrFunc.nsh"
${StrStr}

!ifndef VERSION
  !define VERSION "0.0.0"
!endif
!ifndef STAGE
  !define STAGE "stage"
!endif
!ifndef OUTFILE
  !define OUTFILE "DiGiSports-Cam-Setup-${VERSION}.exe"
!endif

; CR-063: the product's name. The IDs below (install folder, registry key, services,
; firewall rules, the IP task, DGSports.exe) keep the old DGSports name so an update
; still finds and replaces the earlier install.
!define APP "DiGiSports Cam"
!define SHORTCUT "DiGiSports Cam"
!define SM_DIR "DiGiSports Cam"
; The installer's, the uninstaller's and the shortcuts' icon: drawn by front/scripts/brand-icons.mjs,
; staged with the website
!define ICON "${STAGE}\app\back\web\brand\app.ico"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\DGSportsStandalone"
!define IP_TASK "DGSports IP check"
!define FW_WEB "DGSports website and API (TCP 4021)"
!define FW_LIVE "DGSports live view (TCP 8090)"
; Locale-independent account SIDs for the secrets' ACLs
!define SID_SYSTEM "*S-1-5-18"
!define SID_ADMINS "*S-1-5-32-544"

Name "${APP}"
OutFile "${OUTFILE}"
; Code signing (build.sh with sign.env): sign Uninstall.exe before it's packed in, so it shows
; the publisher too; build.sh signs the setup .exe itself afterwards. A failed signing stops
; the build (= 0). Needs NSIS 3.08+.
!ifdef SIGN_SH
  !uninstfinalize 'bash "${SIGN_SH}" "%1"' = 0
!endif
InstallDir "C:\DGSports"
InstallDirRegKey HKLM "${REGKEY}" "InstallLocation"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
BrandingText "DiGiSports Cam ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "${APP} installer"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "DiGiSports Cam"

Var Upgrade
Var LanIp
Var DbHost
Var DbPort
Var DbUser
Var DbPass
Var DbName
Var Company
Var Venue
Var OwnerEmail
Var OwnerPass
Var OwnerPass2
Var GoogleId
Var GoogleSecret
Var SendgridKey
Var Dialog
Var C1
Var C2
Var C3
Var C4
Var C5

!define MUI_ABORTWARNING
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_WELCOMEPAGE_TEXT "This installs the DiGiSports Cam standalone edition on this PC:$\r$\n$\r$\n  • the Admin website and the players' pages (port 4021),$\r$\n  • the recorder box for the court cameras,$\r$\n$\r$\nboth as Windows services that start with the PC.$\r$\n$\r$\nBefore you start: MySQL must be installed and running, with a user that can create a database.$\r$\n$\r$\nUpdating? Your settings and recordings are kept."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "${STAGE}\LICENSE.txt"
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipOnUpgrade
!insertmacro MUI_PAGE_DIRECTORY
Page custom DbPage DbLeave
Page custom PcPage PcLeave
Page custom OwnerPage OwnerLeave
Page custom GooglePage GoogleLeave
Page custom MailPage MailLeave
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "DiGiSports Cam is installed"
!define MUI_FINISHPAGE_TEXT "Open DiGiSports Cam (the desktop icon) and sign in with the Owner email and password.$\r$\n$\r$\nThe website is http://$LanIp:4021/admin - the same link on this PC, other computers and phones on this network.$\r$\n$\r$\nIt can take up to a minute after installing before the website answers."
; The launcher opens the LAN IP link (never localhost), waiting until the website answers
!define MUI_FINISHPAGE_RUN "$INSTDIR\DGSports.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open DiGiSports Cam"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

; ── helpers ─────────────────────────────────────────────────────────────────

; Drop trailing CR/LF from $0
Function TrimNewLines
  loop:
    StrCpy $1 $0 1 -1
    ${If} $1 == "$\r"
    ${OrIf} $1 == "$\n"
      StrCpy $0 $0 -1
      Goto loop
    ${EndIf}
FunctionEnd

; Put a value in this process's environment (configure.mjs reads DGS_*); empty → removed
!macro SetEnv NAME VALUE
  System::Call 'Kernel32::SetEnvironmentVariable(t "${NAME}", t "${VALUE}")i'
!macroend
!macro ClearEnv NAME
  System::Call 'Kernel32::SetEnvironmentVariable(t "${NAME}", p 0)i'
!macroend

; Stop and remove one WinSW service if it's installed (exe present)
!macro RemoveService NAME
  ${If} ${FileExists} "$INSTDIR\services\${NAME}.exe"
    DetailPrint "Stopping ${NAME}…"
    nsExec::ExecToLog '"$INSTDIR\services\${NAME}.exe" stop'
    Pop $0
    nsExec::ExecToLog '"$INSTDIR\services\${NAME}.exe" uninstall'
    Pop $0
  ${EndIf}
!macroend

; Only SYSTEM (the services) and Administrators may read a secret file or folder.
; ⚠️ (OI)(CI) are folder-only flags: on a FILE icacls says "Successfully processed" yet leaves it
; with NO permissions — nobody, not even SYSTEM, can read it (the API then started without its
; .env). Files get a plain F; a folder gets (OI)(CI)F without /T (its files inherit it) and its
; contents are reset to inherit — which also mends files an earlier installer emptied.
!macro LockFile TARGET
  ${If} ${FileExists} "${TARGET}"
    nsExec::ExecToLog 'icacls "${TARGET}" /inheritance:r /grant:r ${SID_SYSTEM}:F ${SID_ADMINS}:F'
    Pop $0
  ${EndIf}
!macroend
!macro LockFolder TARGET
  ${If} ${FileExists} "${TARGET}\*.*"
    nsExec::ExecToLog 'icacls "${TARGET}" /inheritance:r /grant:r ${SID_SYSTEM}:(OI)(CI)F ${SID_ADMINS}:(OI)(CI)F'
    Pop $0
    nsExec::ExecToLog 'icacls "${TARGET}\*" /reset /T'
    Pop $0
  ${EndIf}
!macroend
!macro LockSecrets
  ; CR-053: the settings are in .env.standalone; an older install's .env (before configure.mjs
  ; renames it) is locked too
  !insertmacro LockFile "$INSTDIR\back\.env.standalone"
  !insertmacro LockFile "$INSTDIR\edge\.env.standalone"
  !insertmacro LockFile "$INSTDIR\back\.env"
  !insertmacro LockFile "$INSTDIR\edge\.env"
  !insertmacro LockFile "$INSTDIR\back\.box-enroll-key"
  !insertmacro LockFolder "$INSTDIR\back\auth-keys"
!macroend

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "DiGiSports Cam needs 64-bit Windows 10 or 11."
    Abort
  ${EndIf}
  SetRegView 64
  ReadRegStr $0 HKLM "${REGKEY}" "InstallLocation"
  ${If} $0 != ""
    StrCpy $INSTDIR $0
  ${EndIf}
  StrCpy $Upgrade 0
  ; An update: settings already there (.env.standalone, or an older install's .env)
  ${If} ${FileExists} "$INSTDIR\back\.env.standalone"
  ${OrIf} ${FileExists} "$INSTDIR\back\.env"
    StrCpy $Upgrade 1
  ${EndIf}

  ; Defaults for the questions
  StrCpy $DbHost "127.0.0.1"
  StrCpy $DbPort "3306"
  StrCpy $DbUser "root"
  StrCpy $DbName "dgsports"
  StrCpy $Company "DiGiSports Cam"

  ; This PC's LAN address, found with the bundled node (the IP page's default)
  InitPluginsDir
  File "/oname=$PLUGINSDIR\node.exe" "${STAGE}\app\node\node.exe"
  File "/oname=$PLUGINSDIR\configure.mjs" "${STAGE}\app\tools\configure.mjs"
  nsExec::ExecToStack '"$PLUGINSDIR\node.exe" "$PLUGINSDIR\configure.mjs" --detect-ip'
  Pop $1
  Pop $0
  Call TrimNewLines
  StrCpy $LanIp $0
FunctionEnd

Function SkipOnUpgrade
  ${If} $Upgrade == 1
    Abort
  ${EndIf}
FunctionEnd

; ── page: database ──────────────────────────────────────────────────────────

Function DbPage
  ${If} $Upgrade == 1
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "MySQL database" "DiGiSports Cam keeps its data in your MySQL server."
  nsDialogs::Create 1018
  Pop $Dialog
  ${NSD_CreateLabel} 0 0 100% 24u "MySQL must already be installed and running. The user needs permission to create the database (it's made if it doesn't exist)."
  Pop $0
  ${NSD_CreateLabel} 0 30u 30% 12u "Host"
  Pop $0
  ${NSD_CreateText} 32% 28u 45% 12u $DbHost
  Pop $C1
  ${NSD_CreateLabel} 0 46u 30% 12u "Port"
  Pop $0
  ${NSD_CreateNumber} 32% 44u 20% 12u $DbPort
  Pop $C2
  ${NSD_CreateLabel} 0 62u 30% 12u "User"
  Pop $0
  ${NSD_CreateText} 32% 60u 45% 12u $DbUser
  Pop $C3
  ${NSD_CreateLabel} 0 78u 30% 12u "Password"
  Pop $0
  ${NSD_CreatePassword} 32% 76u 45% 12u $DbPass
  Pop $C4
  ${NSD_CreateLabel} 0 94u 30% 12u "Database name"
  Pop $0
  ${NSD_CreateText} 32% 92u 45% 12u $DbName
  Pop $C5
  nsDialogs::Show
FunctionEnd

Function DbLeave
  ${NSD_GetText} $C1 $DbHost
  ${NSD_GetText} $C2 $DbPort
  ${NSD_GetText} $C3 $DbUser
  ${NSD_GetText} $C4 $DbPass
  ${NSD_GetText} $C5 $DbName
  ${If} $DbHost == ""
  ${OrIf} $DbUser == ""
  ${OrIf} $DbName == ""
    MessageBox MB_ICONEXCLAMATION "Fill in the host, user and database name."
    Abort
  ${EndIf}
FunctionEnd

; ── page: this PC ───────────────────────────────────────────────────────────

Function PcPage
  ${If} $Upgrade == 1
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "This PC on the venue network" "Phones open the court QR signs at this address."
  nsDialogs::Create 1018
  Pop $Dialog
  ${NSD_CreateLabel} 0 0 100% 36u "This PC's address on the venue network (LAN IP). Players' phones on the venue Wi-Fi open http://<this address>:4021, and every printed court QR sign contains it — so reserve it in the router (a fixed IP / DHCP reservation)."
  Pop $0
  ${NSD_CreateLabel} 0 44u 30% 12u "LAN IP"
  Pop $0
  ${NSD_CreateText} 32% 42u 40% 12u $LanIp
  Pop $C1
  nsDialogs::Show
FunctionEnd

Function PcLeave
  ${NSD_GetText} $C1 $LanIp
  ${If} $LanIp == ""
    MessageBox MB_ICONEXCLAMATION "Enter this PC's LAN IP, like 192.168.1.50."
    Abort
  ${EndIf}
FunctionEnd

; ── page: company and Owner ─────────────────────────────────────────────────

Function OwnerPage
  ${If} $Upgrade == 1
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "Your company and the Owner login" "The Owner signs in to the Admin website."
  nsDialogs::Create 1018
  Pop $Dialog
  ${NSD_CreateLabel} 0 2u 30% 12u "Company name"
  Pop $0
  ${NSD_CreateText} 32% 0 60% 12u $Company
  Pop $C1
  ${NSD_CreateLabel} 0 18u 30% 12u "Venue name (optional)"
  Pop $0
  ${NSD_CreateText} 32% 16u 60% 12u $Venue
  Pop $C2
  ${NSD_CreateLabel} 0 38u 30% 12u "Owner email"
  Pop $0
  ${NSD_CreateText} 32% 36u 60% 12u $OwnerEmail
  Pop $C3
  ${NSD_CreateLabel} 0 54u 30% 12u "Owner password"
  Pop $0
  ${NSD_CreatePassword} 32% 52u 60% 12u $OwnerPass
  Pop $C4
  ${NSD_CreateLabel} 0 70u 30% 12u "Password again"
  Pop $0
  ${NSD_CreatePassword} 32% 68u 60% 12u $OwnerPass2
  Pop $C5
  ${NSD_CreateLabel} 0 88u 100% 24u "At least 8 characters, not a common password. Without a venue name, the venue is named after the company."
  Pop $0
  nsDialogs::Show
FunctionEnd

Function OwnerLeave
  ${NSD_GetText} $C1 $Company
  ${NSD_GetText} $C2 $Venue
  ${NSD_GetText} $C3 $OwnerEmail
  ${NSD_GetText} $C4 $OwnerPass
  ${NSD_GetText} $C5 $OwnerPass2
  ${If} $Company == ""
    MessageBox MB_ICONEXCLAMATION "Enter the company name."
    Abort
  ${EndIf}
  ${StrStr} $0 $OwnerEmail "@"
  ${If} $0 == ""
    MessageBox MB_ICONEXCLAMATION "Enter the Owner's email address."
    Abort
  ${EndIf}
  StrLen $0 $OwnerPass
  ${If} $0 < 8
    MessageBox MB_ICONEXCLAMATION "The password needs at least 8 characters."
    Abort
  ${EndIf}
  ${If} $OwnerPass != $OwnerPass2
    MessageBox MB_ICONEXCLAMATION "The two passwords don't match."
    Abort
  ${EndIf}
FunctionEnd

; ── page: Google Drive (optional) ───────────────────────────────────────────

Function GooglePage
  ${If} $Upgrade == 1
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "Google Drive (optional)" "Games go to each court's Google Drive."
  nsDialogs::Create 1018
  Pop $Dialog
  ${NSD_CreateLabel} 0 0 100% 36u "Your Google Cloud OAuth client (type Web application) with the redirect URI http://localhost:4021/api/v1/oauth/google/callback. You can leave this empty and add GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET to back\.env.standalone later. Connect each court's Drive from a browser on THIS PC."
  Pop $0
  ${NSD_CreateLabel} 0 44u 30% 12u "Client ID"
  Pop $0
  ${NSD_CreateText} 32% 42u 66% 12u $GoogleId
  Pop $C1
  ${NSD_CreateLabel} 0 60u 30% 12u "Client secret"
  Pop $0
  ${NSD_CreatePassword} 32% 58u 66% 12u $GoogleSecret
  Pop $C2
  nsDialogs::Show
FunctionEnd

Function GoogleLeave
  ${NSD_GetText} $C1 $GoogleId
  ${NSD_GetText} $C2 $GoogleSecret
FunctionEnd

; ── page: email through SendGrid (optional) ─────────────────────────────────

Function MailPage
  ${If} $Upgrade == 1
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "Email (optional)" "Players' Google Drive links, password resets and venue alerts."
  nsDialogs::Create 1018
  Pop $Dialog
  ${NSD_CreateLabel} 0 0 100% 36u "The SendGrid API key from DiGiSports Cam (starts with SG.). Emails are sent as DiGiSports Cam <no-reply@dynamicglobalsoft.ph>. Leave it empty to send no email for now — add SENDGRID_API_KEY to back\.env.standalone later. Needs internet."
  Pop $0
  ${NSD_CreateLabel} 0 44u 30% 12u "SendGrid API key"
  Pop $0
  ${NSD_CreatePassword} 32% 42u 66% 12u $SendgridKey
  Pop $C1
  nsDialogs::Show
FunctionEnd

Function MailLeave
  ${NSD_GetText} $C1 $SendgridKey
  ${If} $SendgridKey == ""
    Return
  ${EndIf}
  StrCpy $0 $SendgridKey 3
  ${If} $0 != "SG."
    MessageBox MB_ICONEXCLAMATION "A SendGrid API key starts with SG. — check you copied all of it."
    Abort
  ${EndIf}
FunctionEnd

; ── install ─────────────────────────────────────────────────────────────────

Section "DiGiSports Cam" SecMain
  SetRegView 64
  SetShellVarContext all

  ; An earlier install's services stop before their files are replaced
  !insertmacro RemoveService "DGSports-Recorder"
  !insertmacro RemoveService "DGSports-API"

  ; Code is replaced; .env.standalone, keys, uploads, recordings and logs are kept
  DetailPrint "Copying DiGiSports Cam ${VERSION}…"
  RMDir /r "$INSTDIR\node"
  RMDir /r "$INSTDIR\ffmpeg"
  RMDir /r "$INSTDIR\back\server"
  RMDir /r "$INSTDIR\back\scripts"
  RMDir /r "$INSTDIR\back\database"
  RMDir /r "$INSTDIR\back\node_modules"
  RMDir /r "$INSTDIR\back\web"
  RMDir /r "$INSTDIR\edge\src"
  RMDir /r "$INSTDIR\tools"
  SetOutPath "$INSTDIR"
  File /r "${STAGE}\app\*.*"
  File "${STAGE}\LICENSE.txt"

  ; Mend the secrets' permissions first: an earlier installer left them unreadable even to
  ; administrators, and configure.mjs (below) must read the existing settings files
  !insertmacro LockSecrets

  ; .env.standalone files, keys, database (migrations, company, Owner, venue, box key)
  DetailPrint "Configuring…"
  ${If} $Upgrade == 1
    nsExec::ExecToLog '"$INSTDIR\node\node.exe" "$INSTDIR\tools\configure.mjs"'
    Pop $0
  ${Else}
    !insertmacro SetEnv "DGS_LAN_IP" $LanIp
    !insertmacro SetEnv "DGS_DB_HOST" $DbHost
    !insertmacro SetEnv "DGS_DB_PORT" $DbPort
    !insertmacro SetEnv "DGS_DB_USER" $DbUser
    !insertmacro SetEnv "DGS_DB_PASS" $DbPass
    !insertmacro SetEnv "DGS_DB_NAME" $DbName
    !insertmacro SetEnv "DGS_COMPANY" $Company
    !insertmacro SetEnv "DGS_VENUE" $Venue
    !insertmacro SetEnv "DGS_OWNER_EMAIL" $OwnerEmail
    !insertmacro SetEnv "DGS_OWNER_PASSWORD" $OwnerPass
    !insertmacro SetEnv "DGS_GOOGLE_ID" $GoogleId
    !insertmacro SetEnv "DGS_GOOGLE_SECRET" $GoogleSecret
    !insertmacro SetEnv "DGS_SENDGRID_KEY" $SendgridKey
    nsExec::ExecToLog '"$INSTDIR\node\node.exe" "$INSTDIR\tools\configure.mjs" --from-env'
    Pop $0
    !insertmacro ClearEnv "DGS_DB_PASS"
    !insertmacro ClearEnv "DGS_OWNER_PASSWORD"
    !insertmacro ClearEnv "DGS_GOOGLE_SECRET"
    !insertmacro ClearEnv "DGS_SENDGRID_KEY"
  ${EndIf}
  ${If} $0 != 0
    MessageBox MB_ICONSTOP "DiGiSports Cam couldn't finish its setup (see the details above). Fix the cause — usually the MySQL login — and run this installer again."
    Abort "Setup failed"
  ${EndIf}

  ; Secrets: only the services (SYSTEM) and Administrators
  !insertmacro LockSecrets

  ; Services: API first, the recorder depends on it
  DetailPrint "Starting the services…"
  nsExec::ExecToLog '"$INSTDIR\services\DGSports-API.exe" install'
  Pop $0
  nsExec::ExecToLog '"$INSTDIR\services\DGSports-Recorder.exe" install'
  Pop $0
  nsExec::ExecToLog '"$INSTDIR\services\DGSports-API.exe" start'
  Pop $0
  nsExec::ExecToLog '"$INSTDIR\services\DGSports-Recorder.exe" start'
  Pop $0

  ; Phones reach the website (4021) and the live view (8090) — on any network profile, since
  ; Windows often files a venue Wi-Fi as "Public"
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="${FW_WEB}"'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="${FW_LIVE}"'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="${FW_WEB}" dir=in action=allow protocol=TCP localport=4021 profile=any'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="${FW_LIVE}" dir=in action=allow protocol=TCP localport=8090 profile=any'
  Pop $0

  ; The PC's LAN IP can change (the router hands out a new one): the API service updates
  ; back\.env.standalone each time it starts, and this task checks every 5 minutes while it runs
  ; (tools\update-ip.mjs --restart restarts DGSports API only when the IP changed)
  DetailPrint "Adding the LAN IP check…"
  nsExec::ExecToLog 'schtasks /Create /F /TN "${IP_TASK}" /SC MINUTE /MO 5 /RU SYSTEM /RL HIGHEST /TR "\"$INSTDIR\node\node.exe\" \"$INSTDIR\tools\update-ip.mjs\" --restart"'
  Pop $0

  ; Shortcuts
  ; DGSports.exe (launcher.nsi): open the Admin page, starting DGSports first if it isn't running
  ; CR-063: the product is DiGiSports Cam — an update removes the DGSports shortcuts
  RMDir /r "$SMPROGRAMS\DGSports"
  Delete "$DESKTOP\DGSports Admin.url"
  Delete "$DESKTOP\DGSports.lnk"
  CreateDirectory "$SMPROGRAMS\${SM_DIR}"
  CreateShortCut "$SMPROGRAMS\${SM_DIR}\${SHORTCUT}.lnk" "$INSTDIR\DGSports.exe" "" "$INSTDIR\DGSports.exe" 0
  CreateShortCut "$DESKTOP\${SHORTCUT}.lnk" "$INSTDIR\DGSports.exe" "" "$INSTDIR\DGSports.exe" 0
  CreateShortCut "$SMPROGRAMS\${SM_DIR}\${SHORTCUT} folder.lnk" "$INSTDIR"
  CreateShortCut "$SMPROGRAMS\${SM_DIR}\Uninstall ${SHORTCUT}.lnk" "$INSTDIR\Uninstall.exe"

  ; Uninstaller and Apps & features entry
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKLM "${REGKEY}" "DisplayName" "${APP}"
  WriteRegStr HKLM "${REGKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${REGKEY}" "Publisher" "DiGiSports Cam"
  WriteRegStr HKLM "${REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${REGKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKLM "${REGKEY}" "URLInfoAbout" "http://$LanIp:4021/admin"
  WriteRegDWORD HKLM "${REGKEY}" "NoModify" 1
  WriteRegDWORD HKLM "${REGKEY}" "NoRepair" 1
SectionEnd

; ── uninstall ───────────────────────────────────────────────────────────────

Section "Uninstall"
  SetRegView 64
  SetShellVarContext all

  nsExec::ExecToLog 'schtasks /Delete /F /TN "${IP_TASK}"'
  Pop $0
  !insertmacro RemoveService "DGSports-Recorder"
  !insertmacro RemoveService "DGSports-API"
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="${FW_WEB}"'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="${FW_LIVE}"'
  Pop $0

  Delete "$DESKTOP\DGSports Admin.url"
  Delete "$DESKTOP\DGSports.lnk"
  Delete "$DESKTOP\${SHORTCUT}.lnk"
  RMDir /r "$SMPROGRAMS\DGSports"
  RMDir /r "$SMPROGRAMS\${SM_DIR}"

  ; The code goes; settings and data only if asked
  RMDir /r "$INSTDIR\node"
  RMDir /r "$INSTDIR\ffmpeg"
  RMDir /r "$INSTDIR\tools"
  RMDir /r "$INSTDIR\services"
  RMDir /r "$INSTDIR\back\server"
  RMDir /r "$INSTDIR\back\scripts"
  RMDir /r "$INSTDIR\back\database"
  RMDir /r "$INSTDIR\back\node_modules"
  RMDir /r "$INSTDIR\back\web"
  RMDir /r "$INSTDIR\edge\src"
  Delete "$INSTDIR\LICENSE.txt"
  Delete "$INSTDIR\DGSports.exe"
  Delete "$INSTDIR\Uninstall.exe"

  MessageBox MB_YESNO|MB_ICONQUESTION "Also delete DiGiSports Cam's settings and data in $INSTDIR (the .env.standalone settings, sign-in keys, uploaded logos, recordings and logs)?$\r$\n$\r$\nChoose No to keep them for a reinstall. The MySQL database is never deleted." IDNO keep
    RMDir /r "$INSTDIR"
  keep:

  DeleteRegKey HKLM "${REGKEY}"
SectionEnd
