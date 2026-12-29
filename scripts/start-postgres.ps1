# Starts the local portable PostgreSQL 16 cluster used by PixelForge.
# Binaries: C:\Users\Dat\pgsql\bin   Data: C:\Users\Dat\pixelforge-pgdata   Port: 5433
$ErrorActionPreference = 'Stop'
$bin = 'C:\Users\Dat\pgsql\bin'
$data = 'C:\Users\Dat\pixelforge-pgdata'
$log = 'C:\Users\Dat\pixelforge-pg.log'
$psql = Join-Path $bin 'psql.exe'

if (-not (Test-Path (Join-Path $bin 'postgres.exe'))) {
  Write-Host "PostgreSQL binaries not found at $bin. Extract the portable PostgreSQL zip there first."
  exit 1
}

$listening = Get-NetTCPConnection -State Listen -LocalPort 5433 -ErrorAction SilentlyContinue
if (-not $listening) {
  if (-not (Test-Path (Join-Path $data 'PG_VERSION'))) {
    & (Join-Path $bin 'initdb.exe') -D $data -U postgres -A trust -E UTF8 --locale=C | Out-Null
  }
  Start-Process -FilePath (Join-Path $bin 'postgres.exe') -ArgumentList @('-D', $data, '-p', '5433', '-c', 'listen_addresses=127.0.0.1') -WindowStyle Hidden -RedirectStandardOutput 'C:\Users\Dat\pf-pg.out.log' -RedirectStandardError $log | Out-Null
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 500
    if (Get-NetTCPConnection -State Listen -LocalPort 5433 -ErrorAction SilentlyContinue) { break }
  }
}

$exists = & $psql -h 127.0.0.1 -p 5433 -U postgres -d postgres -tAc "SELECT datname FROM pg_database WHERE datname='pixelforge';" 2>$null
if (-not $exists) {
  & (Join-Path $bin 'createdb.exe') -h 127.0.0.1 -p 5433 -U postgres pixelforge | Out-Null
}
Write-Host 'PostgreSQL ready on 127.0.0.1:5433 (database: pixelforge)'
