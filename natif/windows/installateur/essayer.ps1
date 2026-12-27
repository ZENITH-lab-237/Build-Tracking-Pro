# Essai RÉEL de l'installateur sur Windows : installer, démarrer l'application, contrôler chaque étape,
# ouvrir la démonstration, relancer, désinstaller.
# (Une fenêtre ouverte ne prouve rien : la version 0.21.2 s'ouvrait... sur un message d'erreur.)
# Utilisation (depuis natif/) : pwsh windows/installateur/essayer.ps1 -Installateur sortie-installateur\BuildTrackingPro-Installation-x.y.z.exe
param([Parameter(Mandatory)][string]$Installateur)
$ErrorActionPreference = 'Stop'
$dossier = Join-Path $env:LOCALAPPDATA 'Programs\Build Tracking Pro'
$exe = Join-Path $dossier 'build_tracking_pro.exe'
$journal = Join-Path ([IO.Path]::GetTempPath()) "essai-$([guid]::NewGuid()).txt"

# Lance l'application ; elle écrit les étapes de son démarrage dans le journal (lib/outils/journal_essai.dart)
function Demarrer([string[]]$options = @()) {
  Remove-Item $journal -ErrorAction SilentlyContinue
  $a = Start-Process -FilePath $exe -ArgumentList (@("--journal-essai=$journal") + $options) -PassThru
  $fin = (Get-Date).AddSeconds(60)
  do { Start-Sleep -Seconds 1; $a.Refresh() } until ($a.HasExited -or $a.MainWindowHandle -ne 0 -or (Get-Date) -gt $fin)
  return $a
}
# Attend une étape ; montre tout le journal si elle n'arrive pas
function Attendre($processus, [string]$etape, [string]$quoi) {
  $fin = (Get-Date).AddSeconds(45)
  do {
    Start-Sleep -Seconds 1
    $lus = @(if (Test-Path $journal) { Get-Content $journal -Encoding utf8 })
    if ($lus -contains $etape) { Verifier $true $quoi; return }
  } until (($lus -match '^(refuse|erreur)') -or $processus.HasExited -or (Get-Date) -gt $fin)
  Write-Host "--- journal de l'application :"; $lus | ForEach-Object { Write-Host "    $_" }
  Verifier $false "$quoi : non"
}
function Verifier([bool]$ok, [string]$texte) {
  if (-not $ok) { Write-Host "::error::$texte"; exit 1 }
  Write-Host "ok     $texte"
}

$p = Start-Process -FilePath (Resolve-Path $Installateur) -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CURRENTUSER' -PassThru -Wait
Verifier ($p.ExitCode -eq 0) "installation terminée (code $($p.ExitCode))"
Verifier (Test-Path $exe) "application installée dans $dossier"
$runtime = 'msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'
foreach ($d in $runtime) { Verifier (Test-Path (Join-Path $dossier $d)) "composant Microsoft inclus : $d" }

$app = Demarrer
Verifier (-not $app.HasExited) "l'application démarre"
Attendre $app 'services' "cœur de sécurité C et coffre chiffré ouverts"
Attendre $app 'choixEntreprise' "écran « Code entreprise » affiché"
Verifier ($app.MainWindowTitle -eq 'Build Tracking Pro') "fenêtre affichée : « $($app.MainWindowTitle) »"
Verifier $app.Responding "la fenêtre répond"
# Les composants utilisés doivent être CEUX de l'application : preuve qu'elle marche sur un PC qui ne les a pas
$charges = $app.Modules | Where-Object { $runtime -contains $_.ModuleName.ToLower() }
Verifier ($charges.Count -eq 3) "les 3 composants Microsoft sont chargés"
foreach ($m in $charges) { Verifier ($m.FileName.StartsWith($dossier, 'OrdinalIgnoreCase')) "$($m.ModuleName) vient de l'application" }

# Clavier : simple indication (sur une machine de GitHub, la fenêtre ne reçoit pas toujours les touches)
Add-Type -AssemblyName System.Windows.Forms
$active = (New-Object -ComObject WScript.Shell).AppActivate($app.Id); Start-Sleep -Seconds 1
[System.Windows.Forms.SendKeys]::SendWait('DEMO{ENTER}'); Start-Sleep -Seconds 8
Write-Host "clavier : fenêtre activée = $active ; journal = $((Get-Content $journal -Encoding utf8) -join ', ')"
Stop-Process -Id $app.Id -Force; Start-Sleep -Seconds 2

# Entreprise DEMO : appel sécurisé au serveur, base locale chiffrée, puis écran de connexion
$app = Demarrer '--essai-code=DEMO'
Attendre $app 'connexion' "serveur joint et entreprise DEMO ouverte : écran de connexion affiché"
$app.Refresh()
Write-Host "mémoire : $([math]::Round($app.WorkingSet64 / 1MB)) Mo"
Stop-Process -Id $app.Id -Force; Start-Sleep -Seconds 2

# Démarrage suivant : l'entreprise choisie doit être relue dans le coffre chiffré (clé Windows DPAPI)
$app = Demarrer
Attendre $app 'connexion' "démarrage suivant : réglages chiffrés relus"
Stop-Process -Id $app.Id -Force; Start-Sleep -Seconds 2
Remove-Item $journal -ErrorAction SilentlyContinue

$u = Start-Process -FilePath (Join-Path $dossier 'unins000.exe') -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART' -PassThru -Wait
Start-Sleep -Seconds 3
Verifier (-not (Test-Path $exe)) "désinstallation propre (code $($u.ExitCode))"
