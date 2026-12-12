$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot

python -m PyInstaller `
  --noconfirm `
  --clean `
  --onefile `
  --windowed `
  --name "ClassroomSeatingGenerator" `
  --collect-all webview `
  --add-data "index.html;." `
  --add-data "style.css;." `
  --add-data "app.js;." `
  --add-data "grouping-engine.js;." `
  desktop_app.py

Write-Host "Build completed: $(Join-Path $PSScriptRoot 'dist\ClassroomSeatingGenerator.exe')"
