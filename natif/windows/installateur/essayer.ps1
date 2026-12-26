# Essai RÉEL de l'installateur sur Windows : installer, démarrer l'application, vérifier, désinstaller.
# Utilisation (depuis natif/) : pwsh windows/installateur/essayer.ps1 -Installateur sortie-installateur\BuildTrackingPro-Installation-x.y.z.exe
param([Parameter(Mandatory)][string]$Installateur)
$ErrorActionPreference = 'Stop'
$dossier = Join-Path $env:LOCALAPPDATA 'Programs\Build Tracking Pro'
$exe = Join-Path $dossier 'build_tracking_pro.exe'
function Verifier([bool]$ok, [string]$texte) {
  if (-not $ok) { Write-Host "::error::$texte"; exit 1 }
  Write-Host "ok     $texte"
}

$p = Start-Process -FilePath (Resolve-Path $Installateur) -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CURRENTUSER' -PassThru -Wait
Verifier ($p.ExitCode -eq 0) "installation terminée (code $($p.ExitCode))"
Verifier (Test-Path $exe) "application installée dans $dossier"
$runtime = 'msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'
foreach ($d in $runtime) { Verifier (Test-Path (Join-Path $dossier $d)) "composant Microsoft inclus : $d" }

$app = Start-Process -FilePath $exe -PassThru
$fin = (Get-Date).AddSeconds(60)
do { Start-Sleep -Seconds 2; $app.Refresh() } until ($app.HasExited -or $app.MainWindowHandle -ne 0 -or (Get-Date) -gt $fin)
Verifier (-not $app.HasExited) "l'application démarre"
Start-Sleep -Seconds 12; $app.Refresh()
Verifier (-not $app.HasExited) "l'application reste ouverte"
Verifier ($app.MainWindowTitle -eq 'Build Tracking Pro') "fenêtre affichée : « $($app.MainWindowTitle) »"
Verifier $app.Responding "la fenêtre répond"
# Les composants utilisés doivent être CEUX de l'application : preuve qu'elle marche sur un PC qui ne les a pas
$charges = $app.Modules | Where-Object { $runtime -contains $_.ModuleName.ToLower() }
Verifier ($charges.Count -eq 3) "les 3 composants Microsoft sont chargés"
foreach ($m in $charges) { Verifier ($m.FileName.StartsWith($dossier, 'OrdinalIgnoreCase')) "$($m.ModuleName) vient de l'application" }
Write-Host "mémoire : $([math]::Round($app.WorkingSet64 / 1MB)) Mo"
Stop-Process -Id $app.Id -Force; Start-Sleep -Seconds 2

$u = Start-Process -FilePath (Join-Path $dossier 'unins000.exe') -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART' -PassThru -Wait
Start-Sleep -Seconds 3
Verifier (-not (Test-Path $exe)) "désinstallation propre (code $($u.ExitCode))"
