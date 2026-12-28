# Blind Coders

**A voice-first coding IDE for blind and low-vision developers.**
Speak code, hear your editor — built on VSCodium with Gradium
speech-to-speech.

> Zero setup on Windows: download the installer, install, open Blind
> Coders, hold Space in the Voice sidebar and speak. The extension,
> microphone capture (SoX), offline speech recognition (whisper.cpp +
> tiny model), light theme, large text and welcome are bundled. No API
> key or settings are needed for basic use; Gradium/Gemini are optional
> upgrades.

## The idea

Blind developers code today through screen readers — powerful, but slow and
tiring for a task that is mostly *talking to a machine about code*. Blind
Coders flips it around: you **speak**, the editor **listens and talks back**.

- 🎙️ "Open app.js" — the file opens, and you hear it confirmed.
- 🎙️ "Go to line 42" — cursor moves, the line is read aloud.
- 🎙️ "Read the errors" — diagnostics spoken, not squinted at.
- 🌍 Speak in your language, hear the translated voice back
  (Gradium speech-to-speech, Phase 2).
- ⌨️ Everything spoken is also written to the Blind Coders output channel
  and status bar — it complements screen readers, it doesn't replace them.

## Status

Current release: **v0.2.3** (2026-12-19, Windows installer). The voice
extension ships **564 commands in total**; you do not need to learn them
all — start with the core 30 below, then say "help" and ask by topic.
Windows is the zero-setup platform today: the installer bundles SoX
(microphone) and whisper.cpp + tiny model (offline speech recognition).
On Linux/macOS the extension runs in VSCodium/VS Code, but speech needs
system tools (`espeak-ng` on Linux, `say` on macOS) and there is no
bundled installer yet. Live-microphone and blind-user testing is still
the open gate — see [`docs/LIVE-TESTING.md`](docs/LIVE-TESTING.md).

## Quickstart

```bash
# 1. Build the IDE (VSCodium) — see docs/howto-build.md
./get_repo.sh
./build.sh

# 2. Build the voice extension
cd extensions/blind-coders
npm ci --ignore-scripts
npm run verify   # typecheck + compile + 2,321 unit + 291 e2e checks
```

Then press `F5` in VSCodium/VS Code to launch an Extension Development
Host with Blind Coders loaded.

## Optional upgrades

Basic voice works offline with no key. For live Gradium voice or Gemini
AI explanations, add a key later from the Command Palette
(**Blind Coders: Set Gradium API Key** / **Set Gemini API Key**).
Keys live in SecretStorage and are never logged.

## What's in this repo

This repo is the **full VSCodium tree** (build scripts that clone
`microsoft/vscode` at build time) plus the Blind Coders voice layer on top:

| Path | What it is |
|---|---|
| `extensions/blind-coders/` | The voice extension (TypeScript, `@gradium/sdk`) |
| `docs/PLAN.md` | Build plan — phases 0–4, open questions |
| `docs/architecture.md` | Why extension-first, Gradium endpoints, costs |
| `docs/VSCODIUM-README.md` | VSCodium's original README, preserved |
| `product.json`, `patches/`, `build*` | VSCodium build scripts (unchanged) |

See [`docs/PLAN.md`](docs/PLAN.md) for the full plan and
[`docs/architecture.md`](docs/architecture.md) for how the pieces fit.

## Core 30 voice commands

Start here. Everything else (564 commands in total) is discoverable by
saying "help" or "help with <topic>" — for example "help with git".

| Say | Does |
|---|---|
| `Ctrl+Alt+Space` / "stop listening" | Mic on (push-to-talk) / off by voice |
| "stop speaking" | Silence the current readback |
| "open *file*" | Opens the best-matching file |
| "list files" / "recent files" | Hear the workspace / recent files |
| "create file *name*" | New file, confirmed aloud |
| "go to line *N*" | Cursor moves, the line is read aloud |
| "go to function *name*" | Jump to a symbol by spoken name |
| "where am I" | File, line, and enclosing function, spoken |
| "read the line" / "read the selection" | Read code aloud |
| "read characters" / "spell word" | Character-level reading |
| "file outline" / "list functions" | Hear the file structure |
| "dictate *code*" | Speak code into the editor |
| "delete line" / "duplicate line" | Edit, with confirmation where destructive |
| "undo" / "redo" | Undo / redo, announced |
| "find *text*" / "next match" | Search in file by voice |
| "search workspace for *text*" | Search the whole project |
| "read the errors" | Diagnostics spoken |
| "next error" / "previous error" | Walk the problems |
| "explain this error" | Plain-language error explanation |
| "run" / "build" | Run the project / build task |
| "run tests" / "read test results" | Tests by voice |
| "read terminal" | Hear terminal output |
| "run terminal command *cmd*" | Terminal by voice, confirmed first |
| "git status" / "commit changes" / "git push" | Git by voice, confirmed first |
| "set breakpoint" / "start debugging" | Debug by voice |
| "step over" / "read variables" | Walk the debugger aloud |
| "explain this function" | AI explanation (optional key) |
| "welcome" / "start tutorial" | Guided first run |
| "help" / "list commands" | Discover everything else |
| "session recap" | What you did this session, spoken |

Push-to-talk: `Ctrl+Alt+Space` (or `Cmd+Alt+Space` on macOS).
Hindi and Hinglish phrases are supported alongside English.

## Credits

- **VSCodium** — this repo is built on the VSCodium project
  ([github.com/VSCodium/vscodium](https://github.com/VSCodium/vscodium),
  MIT). VSCodium's original README is at `docs/VSCODIUM-README.md` and its
  license is kept as `LICENSE`.
- **Gradium** — speech-to-speech, speech-to-text and text-to-speech
  ([gradium.ai](https://gradium.ai)).
- **VS Code** — the editor underneath it all (Microsoft, MIT).

## License

MIT — see [LICENSE](LICENSE).
