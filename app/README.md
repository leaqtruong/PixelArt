# PixelForge Desktop App

This folder contains the PC client for PixelForge:

- `src/` - PixelForge Desktop source (WinUI 3 / .NET 10, plus its runtime, broker, host, CLI and SDK projects). MIT licensed; the original copyright notice is kept in `src/LICENSE`.
- `dist/` - compiled distributable created by the build (`PixelForge.exe`, `PixelForgeBackend.exe`, `PixelForge.Cli.exe`). Ignored by git.
- `Build.exe` - builds `app\src` into `app\dist` and launches PixelForge Desktop. Source: `launcher/AppBuild.cs`.
  - `app\Build.exe --build-only` builds without launching.
  - `app\Build.exe --no-launch` builds only if needed and skips launching.
  - `app\Build.exe --check` verifies `app\dist\PixelForge.exe` exists.
- `Start-PixelForge.cmd` - launches the built client without rebuilding.

Run from the repository root:

```powershell
.\app\Build.exe --build-only
.\app\Build.exe --check
.\app\Build.exe
```

Account, credits, synced conversations, workspaces and AI provider keys are not embedded in the app. They are read from and written to PostgreSQL through the web API (`/api/client/*`, `/api/account/*`). Only the device link token and device preferences stay on the PC; Settings > About > PixelForge Sync refreshes plan, credits and counts from the API every time it opens. See `docs/DATA_OWNERSHIP.md`.

The root `Build.exe` starts the web stack (`web/`) and launches `app\dist\PixelForge.exe` together.
