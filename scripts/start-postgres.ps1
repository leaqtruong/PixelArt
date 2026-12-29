# Starts the local portable PostgreSQL 16 cluster used by PixelForge.
# Binaries: <project>\pgsql\bin   Data: <project>\pixelforge-pgdata   Port: 5433
# Override with PIXELFORGE_PG_BIN and PIXELFORGE_PG_DATA.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

function Find-PgBin {
  $candidates = @(
    $env:PIXELFORGE_PG_BIN,
    (Join-Path $root 'pgsql\bin'),
    (Join-Path $root 'tools\pgsql\pgsql\bin'),
    (Join-Path $root 'tools\pgsql\bin'),
    (Join-Path $env:USERPROFILE 'pgsql\bin')
  )
  foreach ($candidate in $candidates) {
    if ($candidate -and (Test-Path (Join-Path $candidate 'postgres.exe'))) { return $candidate }
  }
  return $null
}

$bin = Find-PgBin
if (-not $bin) {
  Write-Host "PostgreSQL binaries not found. Place them in $root\pgsql\bin or set PIXELFORGE_PG_BIN."
  exit 1
}

$data = $env:PIXELFORGE_PG_DATA
if (-not $data) {
  $projectData = Join-Path $root 'pixelforge-pgdata'
  $legacyData = Join-Path $env:USERPROFILE 'pixelforge-pgdata'
  if (Test-Path (Join-Path $projectData 'PG_VERSION')) { $data = $projectData }
  elseif (Test-Path (Join-Path $legacyData 'PG_VERSION')) { $data = $legacyData }
  else { $data = $projectData }
}

$logDir = Join-Path $root 'logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir 'postgres.log'
$outLog = Join-Path $logDir 'postgres.out.log'
$psql = Join-Path $bin 'psql.exe'

$listening = Get-NetTCPConnection -State Listen -LocalPort 5433 -ErrorAction SilentlyContinue
if (-not $listening) {
  if (-not (Test-Path (Join-Path $data 'PG_VERSION'))) {
    New-Item -ItemType Directory -Force -Path $data | Out-Null
    & (Join-Path $bin 'initdb.exe') -D $data -U postgres -A trust -E UTF8 --locale=C | Out-Null
  }
  $pgArgs = "-D `"$data`" -p 5433 -c listen_addresses=127.0.0.1"
  Start-Process -FilePath (Join-Path $bin 'postgres.exe') -ArgumentList $pgArgs -WindowStyle Hidden -RedirectStandardOutput $outLog -RedirectStandardError $log | Out-Null
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 500
    if (Get-NetTCPConnection -State Listen -LocalPort 5433 -ErrorAction SilentlyContinue) { break }
  }
}

$exists = & $psql -h 127.0.0.1 -p 5433 -U postgres -d postgres -tAc "SELECT datname FROM pg_database WHERE datname='pixelforge';" 2>$null
if (-not $exists) {
  & (Join-Path $bin 'createdb.exe') -h 127.0.0.1 -p 5433 -U postgres pixelforge | Out-Null
}
Write-Host "PostgreSQL ready on 127.0.0.1:5433 (database: pixelforge, data: $data)"
