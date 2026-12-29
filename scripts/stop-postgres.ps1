# Stops the local portable PostgreSQL cluster.
$root = Split-Path -Parent $PSScriptRoot
$binCandidates = @(
  $env:PIXELFORGE_PG_BIN,
  (Join-Path $root 'pgsql\bin'),
  (Join-Path $root 'tools\pgsql\pgsql\bin'),
  (Join-Path $env:USERPROFILE 'pgsql\bin')
)
$bin = $null
foreach ($candidate in $binCandidates) {
  if ($candidate -and (Test-Path (Join-Path $candidate 'pg_ctl.exe'))) { $bin = $candidate; break }
}

$data = $env:PIXELFORGE_PG_DATA
if (-not $data) {
  $projectData = Join-Path $root 'pixelforge-pgdata'
  $legacyData = Join-Path $env:USERPROFILE 'pixelforge-pgdata'
  if (Test-Path (Join-Path $projectData 'PG_VERSION')) { $data = $projectData }
  elseif (Test-Path (Join-Path $legacyData 'PG_VERSION')) { $data = $legacyData }
  else { $data = $projectData }
}

if ($bin -and (Test-Path (Join-Path $bin 'pg_ctl.exe')) -and (Test-Path (Join-Path $data 'PG_VERSION'))) {
  & (Join-Path $bin 'pg_ctl.exe') -D $data stop -m fast -w -t 15 | Out-Null
} else {
  Get-NetTCPConnection -State Listen -LocalPort 5433 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
}
Write-Host 'PostgreSQL stopped'
