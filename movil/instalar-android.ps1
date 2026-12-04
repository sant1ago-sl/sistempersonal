# Paso final de Android. Te muestra las licencias de Google: lee y responde "y" si las aceptas.
$sdk = "$HOME\develop\android-sdk"
$sdkmanager = "$sdk\cmdline-tools\latest\bin\sdkmanager.bat"

& $sdkmanager --licenses
& $sdkmanager "platform-tools" "platforms;android-36" "build-tools;36.0.0"
if ($LASTEXITCODE -ne 0) { Write-Host "No se instalaron los paquetes. Revisa el mensaje de arriba."; exit 1 }
& "$HOME\develop\flutter\bin\flutter.bat" doctor
