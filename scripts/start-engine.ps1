$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$python = Join-Path $root ".venv\Scripts\python.exe"
if (-not (Test-Path $python)) {
    throw "Python environment not found. Run scripts/setup-engine.ps1 first."
}

Write-Host "Starting the PixelForge engine on http://127.0.0.1:8310 (preloading model)..."
& $python backend/engine/server.py --preload
