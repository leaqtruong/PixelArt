$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$python = if (Get-Command py -ErrorAction SilentlyContinue) { "py" } elseif (Get-Command python -ErrorAction SilentlyContinue) { "python" } else { throw "Python 3.10+ is required." }

Write-Host "Using $python"
if (-not (Test-Path ".venv")) {
    & $python -m venv .venv
}

$venvPython = Join-Path $root ".venv\Scripts\python.exe"
& $venvPython -m pip install --upgrade pip
Write-Host "Installing CUDA build of PyTorch (cu124)..."
& $venvPython -m pip install torch --index-url https://download.pytorch.org/whl/cu124
Write-Host "Installing engine requirements..."
& $venvPython -m pip install -r backend/engine/requirements.txt

Write-Host ""
Write-Host "Engine installed." -ForegroundColor Green
Write-Host "Start it with:  .\.venv\Scripts\python.exe backend/engine/server.py --preload"
