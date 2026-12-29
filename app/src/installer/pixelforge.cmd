@echo off
if "%~1"=="" (
  "%~dp0PixelForge.Cli.exe" agent chat --workspace "%CD%"
) else (
  "%~dp0PixelForge.Cli.exe" %*
)
