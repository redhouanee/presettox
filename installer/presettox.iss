; Presettox — Inno Setup script
; Build:  npm run setup      (or: electron-builder --win dir  then  iscc installer\presettox.iss)

#define AppName      "Presettox"
#define AppVersion   "1.0.0"
#define AppPublisher "Presettox"
#define AppExe       "Presettox.exe"
#define SrcDir       "..\dist\win-unpacked"

[Setup]
AppId={{8F3C2A71-5B4E-4D2A-9C61-7E0B5D9A1F24}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher={#AppPublisher}
AppCopyright=© 2026 {#AppPublisher}
VersionInfoVersion={#AppVersion}.0
VersionInfoCompany={#AppPublisher}
VersionInfoDescription={#AppName} Setup
VersionInfoProductName={#AppName}
DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
; Installs for the current user without admin rights; the user can choose "all users" instead.
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=..\dist
OutputBaseFilename=Presettox-Setup-{#AppVersion}
SetupIconFile=..\build\icon.ico
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}
WizardStyle=modern dark windows11
WizardBackColor=#1e1e1e
WizardImageFile=wizard-100.bmp,wizard-125.bmp,wizard-150.bmp,wizard-175.bmp,wizard-200.bmp
WizardSmallImageFile=wizard-small-100.bmp,wizard-small-125.bmp,wizard-small-150.bmp,wizard-small-175.bmp,wizard-small-200.bmp
Compression=lzma2/ultra64
SolidCompression=yes
CloseApplications=yes
RestartApplications=no
ChangesAssociations=yes
ShowLanguageDialog=auto

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"

[Messages]
en.WelcomeLabel1=Welcome to Presettox
en.WelcomeLabel2=This will install [name/ver] on your computer.%n%nApply your Lightroom mobile presets (DNG, XMP) to any photo, with a live before / after preview, then export in one click.%n%nPresettox is independent software, not affiliated with or endorsed by Adobe. Adobe and Lightroom are trademarks of Adobe Inc.%n%nClose other applications before continuing.
fr.WelcomeLabel1=Bienvenue dans Presettox
fr.WelcomeLabel2=Cet assistant va installer [name/ver] sur votre ordinateur.%n%nAppliquez vos presets Lightroom mobile (DNG, XMP) à toutes vos photos, avec un aperçu avant / après en direct, puis exportez en un clic.%n%nPresettox est un logiciel indépendant, non affilié à Adobe et non approuvé par Adobe. Adobe et Lightroom sont des marques d'Adobe Inc.%n%nFermez les autres applications avant de continuer.
en.FinishedHeadingLabel=Presettox is ready
fr.FinishedHeadingLabel=Presettox est prêt
en.FinishedLabel=Presettox has been installed. Drop your photos and your .dng / .xmp presets into the window to get started.
fr.FinishedLabel=Presettox est installé. Glissez vos photos et vos presets .dng / .xmp dans la fenêtre pour commencer.

[CustomMessages]
en.GroupExtras=Extras:
fr.GroupExtras=Options :
en.TaskOpenWith=Add "Open with Presettox" for photos and presets
fr.TaskOpenWith=Ajouter « Ouvrir avec Presettox » pour les photos et les presets
en.TaskSamples=Install sample presets (Warm Film, Moody Teal, Classic BW)
fr.TaskSamples=Installer des presets d'exemple (Warm Film, Moody Teal, Classic BW)
en.LaunchWithSamples=Launch Presettox with the sample presets
fr.LaunchWithSamples=Lancer Presettox avec les presets d'exemple
en.RemoveLibrary=Do you also want to delete your Presettox preset library and settings?%n%nChoose No to keep them for a future installation.
fr.RemoveLibrary=Voulez-vous aussi supprimer votre bibliothèque de presets et vos réglages Presettox ?%n%nChoisissez Non pour les garder pour une prochaine installation.

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"
Name: "openwith"; Description: "{cm:TaskOpenWith}"; GroupDescription: "{cm:GroupExtras}"
Name: "samples"; Description: "{cm:TaskSamples}"; GroupDescription: "{cm:GroupExtras}"

[Files]
Source: "{#SrcDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\samples\*.dng"; DestDir: "{app}\samples"; Flags: ignoreversion; Tasks: samples
Source: "..\samples\*.xmp"; DestDir: "{app}\samples"; Flags: ignoreversion; Tasks: samples

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"; AppUserModelID: "com.presettox.app"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; AppUserModelID: "com.presettox.app"; Tasks: desktopicon

[Registry]
; "Open with Presettox" (adds Presettox to the Open with list; does not change your default apps)
Root: HKA; Subkey: "Software\Classes\Presettox.File"; ValueType: string; ValueData: "Presettox"; Flags: uninsdeletekey; Tasks: openwith
Root: HKA; Subkey: "Software\Classes\Presettox.File\DefaultIcon"; ValueType: string; ValueData: "{app}\{#AppExe},0"; Tasks: openwith
Root: HKA; Subkey: "Software\Classes\Presettox.File\shell\open\command"; ValueType: string; ValueData: """{app}\{#AppExe}"" ""%1"""; Tasks: openwith
Root: HKA; Subkey: "Software\Classes\Applications\{#AppExe}"; ValueType: string; ValueName: "FriendlyAppName"; ValueData: "Presettox"; Flags: uninsdeletekey; Tasks: openwith
Root: HKA; Subkey: "Software\Classes\Applications\{#AppExe}\shell\open\command"; ValueType: string; ValueData: """{app}\{#AppExe}"" ""%1"""; Tasks: openwith
Root: HKA; Subkey: "Software\Classes\.jpg\OpenWithProgids"; ValueType: string; ValueName: "Presettox.File"; ValueData: ""; Flags: uninsdeletevalue; Tasks: openwith
Root: HKA; Subkey: "Software\Classes\Applications\{#AppExe}\SupportedTypes"; ValueType: string; ValueName: ".jpg"; ValueData: ""; Tasks: openwith
Root: HKA; Subkey: "Software\Classes\.jpeg\OpenWithProgids"; ValueType: string; ValueName: "Presettox.File"; ValueData: ""; Flags: uninsdeletevalue; Tasks: openwith
Root: HKA; Subkey: "Software\Classes\Applications\{#AppExe}\SupportedTypes"; ValueType: string; ValueName: ".jpeg"; ValueData: ""; Tasks: openwith
Root: HKA; Subkey: "Software\Classes\.png\OpenWithProgids"; ValueType: string; ValueName: "Presettox.File"; ValueData: ""; Flags: uninsdeletevalue; Tasks: openwith
Root: HKA; Subkey: "Software\Classes\Applications\{#AppExe}\SupportedTypes"; ValueType: string; ValueName: ".png"; ValueData: ""; Tasks: openwith
Root: HKA; Subkey: "Software\Classes\.webp\OpenWithProgids"; ValueType: string; ValueName: "Presettox.File"; ValueData: ""; Flags: uninsdeletevalue; Tasks: openwith
Root: HKA; Subkey: "Software\Classes\Applications\{#AppExe}\SupportedTypes"; ValueType: string; ValueName: ".webp"; ValueData: ""; Tasks: openwith
Root: HKA; Subkey: "Software\Classes\.dng\OpenWithProgids"; ValueType: string; ValueName: "Presettox.File"; ValueData: ""; Flags: uninsdeletevalue; Tasks: openwith
Root: HKA; Subkey: "Software\Classes\Applications\{#AppExe}\SupportedTypes"; ValueType: string; ValueName: ".dng"; ValueData: ""; Tasks: openwith
Root: HKA; Subkey: "Software\Classes\.xmp\OpenWithProgids"; ValueType: string; ValueName: "Presettox.File"; ValueData: ""; Flags: uninsdeletevalue; Tasks: openwith
Root: HKA; Subkey: "Software\Classes\Applications\{#AppExe}\SupportedTypes"; ValueType: string; ValueName: ".xmp"; ValueData: ""; Tasks: openwith
Root: HKA; Subkey: "Software\Classes\.lrtemplate\OpenWithProgids"; ValueType: string; ValueName: "Presettox.File"; ValueData: ""; Flags: uninsdeletevalue; Tasks: openwith
Root: HKA; Subkey: "Software\Classes\Applications\{#AppExe}\SupportedTypes"; ValueType: string; ValueName: ".lrtemplate"; ValueData: ""; Tasks: openwith

[Run]
Filename: "{app}\{#AppExe}"; Parameters: """{app}\samples\Warm Film.xmp"" ""{app}\samples\Moody Teal.dng"" ""{app}\samples\Classic BW.dng"""; Description: "{cm:LaunchWithSamples}"; Flags: nowait postinstall skipifsilent; Tasks: samples
Filename: "{app}\{#AppExe}"; Description: "{cm:LaunchProgram,{#AppName}}"; Flags: nowait postinstall skipifsilent; Tasks: not samples

[Code]
// Ask before removing the user's preset library (%APPDATA%\Presettox) on uninstall.
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  DataDir: String;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    DataDir := ExpandConstant('{userappdata}\Presettox');
    if DirExists(DataDir) and not UninstallSilent then
      if MsgBox(CustomMessage('RemoveLibrary'), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
        DelTree(DataDir, True, True, True);
  end;
end;
