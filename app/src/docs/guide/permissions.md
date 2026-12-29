# Permissions and approvals

PixelForge can read files, edit them and run commands. You decide how much it may do without asking, and you
can stop it at any time.

> [!WARNING]
> **Commands PixelForge runs have the same access as your Windows user. There is no sandbox.** A command can
> reach files outside your project and use the network, even in `standard`.
>
> It could also approve its own requests, because the Host's bearer token is stored in
> `%LOCALAPPDATA%\PixelForge\runtime_descriptor.json` in your Windows profile.
> So in `standard`, approval prompts protect you from mistakes, not from a harmful command. Use
> `plan` when no commands should run.

## Permission modes

| Mode | What PixelForge may do |
| --- | --- |
| `plan` | Look, but not touch. It reads your project and the web. It cannot edit files or run commands, and asks before reading outside the project. |
| `standard` | Work in your project. It edits and runs commands without asking. It asks before using files or starting commands outside the project. |
| `full_access` | Do anything without asking, including outside your project and in protected files. |

Choose a mode in **Settings → Permissions → Permission preset** (desktop), or with `--preset` in the
terminal. In the terminal, `full_access` also needs you to confirm:

```text
pixelforge chat --preset full_access --confirm-full-access
```

## Trusting a folder

The first time you open a folder, PixelForge asks whether you trust it. Nothing runs until you say yes.

- In the terminal, pressing `Enter` or `Esc` does **not** grant trust.
- An unanswered question expires after 24 hours.
- If you move or recreate the folder, PixelForge asks again.

## When PixelForge asks

If an action goes beyond your mode, PixelForge stops and asks. Read the command or path, then choose:

- **Allow once**: only this request.
- **Allow folder for session**: for a folder outside your project.
- **Always allow**: saves a rule for this project until you remove it. Not every action offers it.
- **Deny**.

To see or remove saved rules:

```text
pixelforge policy list
pixelforge policy remove <rule-id>
```

## Controlling your apps (computer use)

With a model that can read images, PixelForge can click and type in other apps.

- In `standard`, PixelForge asks before it controls an app, and your answer lasts for the session.
  `full_access` does not ask, and `plan` never controls apps.
- In `standard`, PixelForge also asks before reading your clipboard, which may hold a password.
- **Screenshots show your whole screen.** Close anything private first.
- PixelForge cannot reach its own windows, terminals, or sign-in and admin prompts.
- Press **Ctrl+Alt+Backspace** (or **Ctrl+Alt+Pause**) to stop it at once.

More in [Computer use](../operations/agent-tools.md#computer-use).

## Browsing websites

PixelForge has its own browser, separate from yours. It uses a browser already installed on your PC.

- By default it starts with no cookies or sign-ins. To stay signed in, turn on **Customize →
  Plugins → Keep browser sign-ins** in the desktop app or terminal chat. Then ask PixelForge to open the
  browser in a visible window and sign in there.
- In `standard`, PixelForge opens pages, clicks, types and runs scripts on them without asking. It does ask
  before uploading a file.
- `plan` never opens a browser.
- A web page cannot give PixelForge any permission, whatever it says.

More in [Browser](../operations/agent-tools.md#browser).

## Notifications

When PixelForge is in the background, it flashes its taskbar button and plays a sound when a run finishes or
needs your answer. To get pop-up banners too, turn on **Windows notifications** in **Settings →
General → Notifications**.

## Instructions do not grant permission

Your instruction files, skills and hooks change *how* PixelForge works. Only the permission mode and your
answers decide *what* it is allowed to do. See [Teach PixelForge your project](teach-pixelforge.md).

## Full details

[Agent tools and policy](../operations/agent-tools.md) lists every tool and the exact limits of each
mode.

## Next

[Using the terminal UI](terminal-ui.md)

## Related reading

- [Plan, standard or full access? Choosing how much an AI coding agent may do](../blog/ai-coding-agent-permissions.md)
- [What can a coding agent do on your PC? PixelForge's answer, limits included](../blog/what-pixelforge-can-do-on-your-pc.md)
- [Prompt injection, for people who let an AI run commands](../blog/prompt-injection-coding-agents.md)
- [We built a sandbox for our coding agent, then removed it](../blog/why-we-removed-our-sandbox.md)
