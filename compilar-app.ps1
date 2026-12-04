# Compila una app Android y la instala en el celular conectado por USB.
#   powershell -ExecutionPolicy Bypass -File compilar-app.ps1            (app del cliente: carpeta movil)
#   powershell -ExecutionPolicy Bypass -File compilar-app.ps1 app-empresa
# Compila en una COPIA fuera de OneDrive: OneDrive convierte archivos de la compilación en "marcadores de nube"
# y Gradle falla con "not a regular file". La primera vez tarda varios minutos; las siguientes, mucho menos.
param([string]$App = "movil")
$raiz = $PSScriptRoot
$copia = "$HOME\develop\compilar\$App"
$adb = "$HOME\develop\android-sdk\platform-tools\adb.exe"
$env:JAVA_HOME = "$HOME\tools\jdk-21"
$env:ANDROID_HOME = "$HOME\develop\android-sdk"
$env:Path = "$env:JAVA_HOME\bin;$HOME\develop\flutter\bin;$env:Path"

New-Item -ItemType Directory -Force $copia | Out-Null
robocopy "$raiz\$App" $copia /MIR /XD build .dart_tool .gradle .idea /NFL /NDL /NJH /NJS /NP | Out-Null
Set-Location $copia
flutter pub get | Out-Null
flutter build apk --release
if ($LASTEXITCODE -ne 0) { Write-Host "La compilación falló."; exit 1 }

$apk = "$copia\build\app\outputs\flutter-apk\app-release.apk"
& $adb devices
& $adb install -r $apk
& $adb reverse tcp:3000 tcp:3000
Write-Host "Listo: $App instalada en el celular."
