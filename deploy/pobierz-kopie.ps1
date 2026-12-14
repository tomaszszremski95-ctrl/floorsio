# Pobiera najnowszą kopię zapasową danych Floorsio z serwera na ten komputer (poza serwer – na wypadek jego awarii).
#   powershell -ExecutionPolicy Bypass -File deploy\pobierz-kopie.ps1
# Dane dostępu jak przy wgrywaniu: deploy\serwer.local.ps1 ($Server, $Key). Kopie: %USERPROFILE%\floorsio-kopie, 60 ostatnich.
# W kopii są konta (skróty haseł, e-maile), zaszyfrowane zlecenia i poczta contact@ – trzymaj folder tylko u siebie.
param([string]$Server, [string]$Key, [int]$Port = 22, [string]$Dest = "$env:USERPROFILE\floorsio-kopie", [int]$Keep = 60)
$ErrorActionPreference = 'Stop'
$givenServer = $Server; $givenKey = $Key
$local = Join-Path $PSScriptRoot 'serwer.local.ps1'
if (Test-Path $local) { . $local }
if ($givenServer) { $Server = $givenServer }
if ($givenKey) { $Key = $givenKey }
if (-not $Server -or -not $Key) { throw "Podaj -Server i -Key albo utwórz deploy\serwer.local.ps1" }

New-Item -ItemType Directory -Force $Dest | Out-Null
$name = "floorsio-$(Get-Date -Format 'yyyy-MM-dd').tgz"
$out = Join-Path $Dest $name
scp -P $Port -i $Key -o ConnectTimeout=20 -q "${Server}:/var/backups/floorsio/floorsio-najnowsza.tgz" "$out.part"
if ($LASTEXITCODE -ne 0) { throw "Nie udało się pobrać kopii" }
tar -tzf "$out.part" | Out-Null
if ($LASTEXITCODE -ne 0) { Remove-Item "$out.part"; throw "Pobrana kopia jest uszkodzona" }
Move-Item -Force "$out.part" $out
Get-ChildItem $Dest -Filter 'floorsio-20*.tgz' | Sort-Object Name -Descending | Select-Object -Skip $Keep | Remove-Item
Write-Host ("Kopia: {0} ({1:N0} KB)" -f $out, ((Get-Item $out).Length / 1KB))
