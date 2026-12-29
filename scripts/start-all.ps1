$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$python = Join-Path $root ".venv\Scripts\python.exe"
if (Test-Path $python) {
    Write-Host "Launching the PixelForge engine in a new window..."
    Start-Process -FilePath $python -ArgumentList "backend/engine/server.py", "--preload" -WorkingDirectory $root
} else {
    Write-Warning "No .venv found. The web UI will still work with PixelLab cloud tools."
    Write-Warning "Run scripts/setup-engine.ps1 to install the engine."
}

Write-Host "Starting web server at http://127.0.0.1:4310 ..."
npm start
