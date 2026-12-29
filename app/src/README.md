# PixelForge Desktop

Windows desktop client for the PixelForge pixel-art studio. Built with WinUI 3, .NET 10 and a local backend host.

## What is in this folder

- `gui-winui3/` - WinUI 3 desktop shell (chat, files, terminal, approvals, settings, PixelForge Sync).
- `backend-dotnet/` - Runtime, broker, host, protocol, client and CLI projects.
- `sdk/pixelforge/` - TypeScript client SDK for the RPC bridge.
- `installer/`, `scripts/`, `docs/` - Packaging scripts and technical documentation.

## Build

From the repository root run `app\Build.exe` (or `app\Build.exe --build-only`). It builds this folder into `app\dist\PixelForge.exe` with `PixelForgeBackend.exe` and `PixelForge.Cli.exe` beside it.
Requirements: Windows 10 1809+, .NET 10 SDK.

## PixelForge account and Device Sync

Open Settings > PixelForge Sync to sign in with a PixelForge account or pair this PC with a one-time code from the web Sync page. Credits, plan, provider keys, conversations and workspaces are stored in PostgreSQL and reached through the PixelForge web API. Only the device link token and device preferences stay on this PC.

## License

MIT License. See `LICENSE` for the full license text and original copyright notice.
