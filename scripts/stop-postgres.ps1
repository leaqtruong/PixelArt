# Stops the local portable PostgreSQL cluster.
$bin = 'C:\Users\Dat\pgsql\bin'
$data = 'C:\Users\Dat\pixelforge-pgdata'
if (Test-Path (Join-Path $bin 'pg_ctl.exe')) {
  & (Join-Path $bin 'pg_ctl.exe') -D $data stop -m fast
} else {
  Get-NetTCPConnection -State Listen -LocalPort 5433 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
}
Write-Host 'PostgreSQL stopped'
