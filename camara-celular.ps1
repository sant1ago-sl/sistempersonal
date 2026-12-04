# Usa la cámara del celular como cámara de SistemPersonal. El celular va conectado por USB
# (depuración USB activada) y el servidor debe estar encendido con "npm start".
$sdk = "$HOME\develop\android-sdk"
$adb = "$sdk\platform-tools\adb.exe"

if (-not (Test-Path $adb)) {
  Write-Host "Descargando adb (herramienta de Google, unos 7 MB)..."
  New-Item -ItemType Directory -Force $sdk | Out-Null
  $zip = Join-Path $env:TEMP "platform-tools.zip"
  Invoke-WebRequest "https://dl.google.com/android/repository/platform-tools-latest-windows.zip" -OutFile $zip
  Expand-Archive $zip -DestinationPath $sdk -Force
  Remove-Item $zip
}

& $adb devices
# Con esto, "localhost:3000" en el celular llega al servidor de la laptop por el cable.
# Chrome trata localhost como sitio seguro y por eso deja usar la cámara sin certificados.
& $adb reverse tcp:3000 tcp:3000
if ($LASTEXITCODE -ne 0) { Write-Host "No veo el celular. Conéctalo y acepta el aviso de depuración USB."; exit 1 }
& $adb shell am start -a android.intent.action.VIEW -d "http://localhost:3000/transmitir"
Write-Host "En el celular: inicia sesión con la cuenta del cliente y toca 'Iniciar cámara'."
Write-Host "En la laptop: http://localhost:3000, sección Cámaras."
