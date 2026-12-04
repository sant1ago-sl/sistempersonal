# Instala la app de la EMPRESA (administradores e instaladores) en el celular conectado por USB (depuración USB activada).
# Antes: enciende el servidor con "npm start" en la carpeta del proyecto.
Set-Location $PSScriptRoot
$adb = "$HOME\develop\android-sdk\platform-tools\adb.exe"
$flutter = "$HOME\develop\flutter\bin\flutter.bat"

if (-not (Test-Path $adb)) { Write-Host "Falta el paso de Android: ejecuta movil\instalar-android.ps1"; exit 1 }
& $adb devices
# Hace que "localhost:3000" en el celular llegue al servidor de la laptop por el cable.
& $adb reverse tcp:3000 tcp:3000
if ($LASTEXITCODE -ne 0) { Write-Host "No veo el celular. Conéctalo y acepta el aviso de depuración USB."; exit 1 }

& $flutter build apk --release
if ($LASTEXITCODE -ne 0) { exit 1 }
& $flutter install --release
