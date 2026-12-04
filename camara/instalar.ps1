# Prepara el programa de detección de postura y caídas. Una sola vez.
# Crea un entorno de Python FUERA de OneDrive (para no sincronizar miles de archivos) y baja el modelo de pose de Google.
$entorno = "$HOME\develop\camara-venv"
$python = "$entorno\Scripts\python.exe"
Set-Location $PSScriptRoot

if (-not (Test-Path $python)) { python -m venv $entorno }
& $python -m pip install --quiet -r requirements.txt
if ($LASTEXITCODE -ne 0) { Write-Host "No se pudieron instalar las librerías."; exit 1 }

New-Item -ItemType Directory -Force modelos | Out-Null
foreach ($m in "full") {   # para mayor precisión: descarga también "heavy" (30 MB) y usa --modelo heavy
  $modelo = "modelos\pose_landmarker_$m.task"
  if (-not (Test-Path $modelo)) {
    Write-Host "Descargando el modelo de pose $m (Google MediaPipe)..."
    Invoke-WebRequest "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_$m/float16/latest/pose_landmarker_$m.task" -OutFile $modelo
  }
}
Write-Host "Listo. Ejemplo:"
Write-Host "  $python analizar.py --video ..\web\public\videos\cam2-caida.mp4 --salida anotado.mp4"
