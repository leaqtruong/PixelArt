# PixelForge Desktop Client

PixelForge Desktop is the PC client for the PixelForge pixel-art studio, based on the
open-source [PixelForge-Agent](https://github.com/OniAntou/PixelForge-Agent) desktop shell (MIT License).
The original license is preserved in `LICENSE`; the UI chrome, welcome screen, window
title, settings labels and installer branding have been changed to PixelForge.

## What is included

- The full PixelForge-Agent Windows WinUI 3 shell (`gui-winui3`) with its chat, file-change,
  terminal, approval and settings surfaces.
- The original .NET backend, broker, client SDK, CLI tracer and installer source.
- Provider setup and API-key handling from PixelForge-Agent: open Settings → Providers, choose
  OpenAI, Anthropic, OpenRouter, a custom OpenAI-compatible endpoint, or Ollama, and
  paste your own key. PixelForge does not ship or proxy model API keys.
- PixelForge branding: app title, welcome overlay, settings heading, installer name and
  crown app icon.

## PixelForge account & provider keys

PixelForge web accounts live at `/account.html` on the studio site. The account page
stores AI provider keys encrypted for the desktop client / studio pipeline and issues
personal `pf_live_…` API keys. The desktop client keeps PixelForge-Agent's local-first provider
configuration, so keys can also be configured directly on each PC.

## Build on Windows

Requirements: Windows 10 1809+, .NET 10 SDK, Git (or this source folder).

```bat
build.bat
start_dev.bat
```

`build.bat` produces `gui-winui3\bin\Release\net10.0-windows10.0.26100.0\win-x64\publish\PixelForge.exe`
with the ASP.NET Core backend and CLI tracer flattened beside it. See the original
`README.md`, `CONTRIBUTING.md` and `docs/` for architecture, provider setup and tool
policy details.

## Attribution

Based on PixelForge-Agent by OniAntou and contributors, licensed under the MIT License (see
`LICENSE`). PixelForge-specific branding and integration changes are provided under the
same MIT terms.
