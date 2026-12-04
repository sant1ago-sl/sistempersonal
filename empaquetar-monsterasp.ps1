# Crea monsterasp.zip con lo que se sube a /wwwroot de MonsterASP.NET (sin dependencias: no hace falta node_modules).
$raiz = $PSScriptRoot
$tmp = Join-Path $env:TEMP "sp-monster"
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
robocopy "$raiz\web" $tmp /E /XD data test node_modules logs /XF *.db *.db-wal *.db-shm /NFL /NDL /NJH /NJS | Out-Null
$zip = Join-Path $raiz "monsterasp.zip"
Remove-Item $zip -Force -ErrorAction SilentlyContinue
Compress-Archive -Path "$tmp\*" -DestinationPath $zip
Write-Host "Listo: $zip"
