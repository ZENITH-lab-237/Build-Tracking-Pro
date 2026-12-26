; Installateur Windows de Build Tracking Pro (Inno Setup 6) : UN SEUL fichier .exe à donner aux utilisateurs.
;
; Construit par GitHub Actions (.github/workflows/natif.yml) :
;   ISCC /DVersion=0.21.2 windows\installateur\installateur.iss
;
; - Installation pour la personne connectée, sans mot de passe administrateur.
;   (Pour tous les utilisateurs du PC : lancer le fichier avec l'option /ALLUSERS.)
; - Les composants Microsoft Visual C++ sont inclus (voir windows/CMakeLists.txt) : rien d'autre à installer.
; - La désinstallation se fait dans Paramètres > Applications.

#ifndef Version
  #error Version manquante : ISCC /DVersion=x.y.z installateur.iss
#endif

[Setup]
; Ne JAMAIS changer AppId : il permet à une nouvelle version de remplacer l'ancienne
AppId={{6B0B5C5E-6E0C-4B43-9C1D-7B1F0A8E2D51}
AppName=Build Tracking Pro
AppVersion={#Version}
AppPublisher=Build Tracking Pro
VersionInfoVersion={#Version}
VersionInfoDescription=Installation de Build Tracking Pro
DefaultDirName={autopf}\Build Tracking Pro
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=commandline
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir=..\..\sortie-installateur
OutputBaseFilename=BuildTrackingPro-Installation-{#Version}
SetupIconFile=..\runner\resources\app_icon.ico
UninstallDisplayIcon={app}\build_tracking_pro.exe
UninstallDisplayName=Build Tracking Pro
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes
; Même verrou que windows/runner/main.cpp : demande de fermer l'application avant une mise à jour
AppMutex=BuildTrackingPro.Instance

[Languages]
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"

[Tasks]
Name: "bureau"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[InstallDelete]
; Une mise à jour repart de fichiers propres (jamais un mélange de deux versions)
Type: filesandordirs; Name: "{app}\data"
Type: files; Name: "{app}\*.dll"

[Files]
Source: "..\..\build\windows\x64\runner\Release\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: "*.pdb,*.lib,*.exp"

[Icons]
Name: "{autoprograms}\Build Tracking Pro"; Filename: "{app}\build_tracking_pro.exe"
Name: "{autodesktop}\Build Tracking Pro"; Filename: "{app}\build_tracking_pro.exe"; Tasks: bureau

[Run]
Filename: "{app}\build_tracking_pro.exe"; Description: "{cm:LaunchProgram,Build Tracking Pro}"; Flags: nowait postinstall skipifsilent
