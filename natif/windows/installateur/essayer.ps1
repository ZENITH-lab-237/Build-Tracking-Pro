# Essai RÉEL de l'installateur sur Windows : installer, démarrer l'application, LIRE ce qu'elle affiche,
# ouvrir la démonstration, relancer, désinstaller.
# (Une fenêtre ouverte ne prouve rien : la version 0.21.2 s'ouvrait... sur un message d'erreur.)
# Utilisation (depuis natif/) : pwsh windows/installateur/essayer.ps1 -Installateur sortie-installateur\BuildTrackingPro-Installation-x.y.z.exe
param([Parameter(Mandatory)][string]$Installateur)
$ErrorActionPreference = 'Stop'
$dossier = Join-Path $env:LOCALAPPDATA 'Programs\Build Tracking Pro'
$exe = Join-Path $dossier 'build_tracking_pro.exe'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$tout = [System.Windows.Automation.Condition]::TrueCondition
$descendants = [System.Windows.Automation.TreeScope]::Descendants

# Éléments de la fenêtre tels qu'un lecteur d'écran les voit (textes, champs, boutons)
function Elements($processus) {
  $processus.Refresh()
  if ($processus.HasExited -or $processus.MainWindowHandle -eq 0) { return @() }
  try { return @([System.Windows.Automation.AutomationElement]::FromHandle($processus.MainWindowHandle).FindAll($descendants, $tout)) } catch { return @() }
}
function Textes($processus) { @(Elements $processus | ForEach-Object { try { $_.Current.Name } catch {} } | Where-Object { $_ }) }

# Attend qu'un texte soit affiché ; montre tout l'écran s'il n'arrive pas
function Attendre($processus, [string]$motif, [string]$quoi) {
  $fin = (Get-Date).AddSeconds(45)
  do {
    Start-Sleep -Seconds 1
    $lus = Textes $processus
    if ($lus -match 'Démarrage refusé') { break }
    if ($lus -match $motif) { Verifier $true $quoi; return }
  } until ($processus.HasExited -or (Get-Date) -gt $fin)
  Write-Host '--- textes affichés par l''application :'; $lus | ForEach-Object { Write-Host "    $_" }
  Verifier $false "$quoi : non"
}
function Demarrer {
  $a = Start-Process -FilePath $exe -PassThru
  $fin = (Get-Date).AddSeconds(60)
  do { Start-Sleep -Seconds 1; $a.Refresh() } until ($a.HasExited -or $a.MainWindowHandle -ne 0 -or (Get-Date) -gt $fin)
  return $a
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
Attendre $app 'Code entreprise' "cœur de sécurité et coffre ouverts : écran « Code entreprise » affiché"
Verifier ($app.MainWindowTitle -eq 'Build Tracking Pro') "fenêtre affichée : « $($app.MainWindowTitle) »"
Verifier $app.Responding "la fenêtre répond"
# Les composants utilisés doivent être CEUX de l'application : preuve qu'elle marche sur un PC qui ne les a pas
$charges = $app.Modules | Where-Object { $runtime -contains $_.ModuleName.ToLower() }
Verifier ($charges.Count -eq 3) "les 3 composants Microsoft sont chargés"
foreach ($m in $charges) { Verifier ($m.FileName.StartsWith($dossier, 'OrdinalIgnoreCase')) "$($m.ModuleName) vient de l'application" }

# Bouton « Essayer la démonstration » : base locale chiffrée + premier appel au serveur
$bouton = Elements $app | Where-Object { $_.Current.Name -eq 'Essayer la démonstration' } | Select-Object -First 1
Verifier ($null -ne $bouton) "bouton « Essayer la démonstration » trouvé"
$bouton.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
Attendre $app 'Mot de passe' "entreprise DEMO ouverte : écran de connexion affiché"
$app.Refresh()
Write-Host "mémoire : $([math]::Round($app.WorkingSet64 / 1MB)) Mo"
Stop-Process -Id $app.Id -Force; Start-Sleep -Seconds 2

# Deuxième démarrage : l'entreprise choisie doit être relue dans le coffre chiffré (clé Windows DPAPI)
$app = Demarrer
Attendre $app 'Mot de passe' "deuxième démarrage : réglages chiffrés relus"
Stop-Process -Id $app.Id -Force; Start-Sleep -Seconds 2

$u = Start-Process -FilePath (Join-Path $dossier 'unins000.exe') -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART' -PassThru -Wait
Start-Sleep -Seconds 3
Verifier (-not (Test-Path $exe)) "désinstallation propre (code $($u.ExitCode))"
