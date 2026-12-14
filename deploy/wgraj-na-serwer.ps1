# Wgrywa Monter Podłóg (wersja web + serwer kont) na https://monter.vault3r.pl
#   node build.mjs --web
#   powershell -ExecutionPolicy Bypass -File deploy\wgraj-na-serwer.ps1
# Tylko dwa połączenia SSH (wysłanie paczki + instalacja), żeby nie wpaść w limit połączeń serwera.
# Dane dostępu (użytkownik@serwer i klucz SSH) są w deploy\serwer.local.ps1 – plik tylko na tym komputerze, nie w repozytorium:
#   $Server = "uzytkownik@adres-serwera"; $Key = "$env:USERPROFILE\.ssh\klucz"
param(
  [string]$Server,
  [string]$Key,
  [int]$Port = 22
)
$ErrorActionPreference = 'Stop'
$local = Join-Path $PSScriptRoot 'serwer.local.ps1'
$givenServer = $Server; $givenKey = $Key
if (Test-Path $local) { . $local }
if ($givenServer) { $Server = $givenServer }
if ($givenKey) { $Key = $givenKey }
if (-not $Server -or -not $Key) { throw "Podaj -Server i -Key albo utwórz deploy\serwer.local.ps1" }
Set-Location (Split-Path $PSScriptRoot -Parent)
if (-not (Test-Path dist-web\index.html)) { throw "Brak dist-web\index.html - najpierw: node build.mjs --web" }
# bez podpisu APK ze strony (od 2.20) nie przyjmie nowej wersji aplikacji – lepiej nie wgrywać
if (-not (Test-Path dist-web\app\web-sig.json)) { throw "Brak dist-web\app\web-sig.json (podpis kodu aplikacji) - sprawdź klucz w %USERPROFILE%\floorsio-podpis i zbuduj ponownie" }

$stage = Join-Path $env:TEMP 'monter-deploy'
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory $stage | Out-Null
tar -czf "$stage\web.tgz" -C dist-web .
Copy-Item server\monter-api.mjs, server\mailbox.mjs, deploy\monter-api.service, deploy\monter.vault3r.pl.conf, deploy\floorsio.pl.conf, deploy\patch-nginx.mjs, deploy\floorsio-headers.conf, deploy\floorsio-backup.service, deploy\floorsio-backup.timer $stage
$bk = [IO.File]::ReadAllText((Resolve-Path deploy\floorsio-backup.sh)) -replace "`r`n", "`n"
[IO.File]::WriteAllText("$stage\floorsio-backup.sh", $bk, (New-Object System.Text.UTF8Encoding $false))
# skrypt powłoki musi mieć końce linii LF
$sh = [IO.File]::ReadAllText((Resolve-Path deploy\install-monter.sh)) -replace "`r`n", "`n"
[IO.File]::WriteAllText("$stage\install-monter.sh", $sh, (New-Object System.Text.UTF8Encoding $false))
$pkg = Join-Path $env:TEMP 'monter-deploy.tgz'
if (Test-Path $pkg) { Remove-Item $pkg }
tar -czf $pkg -C $env:TEMP monter-deploy

Write-Host "1/2 Wysyłam paczkę ..."
scp -P $Port -i $Key -o ConnectTimeout=20 $pkg "${Server}:/tmp/monter-deploy.tgz"
if ($LASTEXITCODE -ne 0) { throw "scp nie powiódł się" }
Write-Host "2/2 Instaluję na serwerze ..."
ssh -p $Port -i $Key -o ConnectTimeout=20 $Server 'cd /tmp && rm -rf monter-deploy && tar -xzf monter-deploy.tgz && rm -f monter-deploy.tgz && sudo bash monter-deploy/install-monter.sh'
if ($LASTEXITCODE -ne 0) { throw "Instalacja nie powiodła się - przeczytaj komunikat powyżej" }
Write-Host "`nGotowe: https://monter.vault3r.pl"
