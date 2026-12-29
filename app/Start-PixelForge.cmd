@echo off
if exist "%~dp0dist\PixelForge.exe" (
  start "" "%~dp0dist\PixelForge.exe"
) else (
  echo PixelForge Desktop is not built yet. Run app\Build.exe first.
  pause
)
