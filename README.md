# Blind Coders

**A voice-first coding IDE for blind and low-vision developers.**
Speak code, hear your editor — built on VSCodium with Gradium
speech-to-speech.

> Status: planning / MVP scaffold. The extension skeleton compiles; live
> voice needs a Gradium API key (see Setup below).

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

## Quickstart

```bash
# 1. Build the IDE (VSCodium) — see docs/howto-build.md
./get_repo.sh
./build.sh

# 2. Build the voice extension
cd extensions/blind-coders
npm install
npm run compile
```

Then press `F5` in VSCodium/VS Code to launch an Extension Development
Host with Blind Coders loaded.

## Setup — Gradium API key

1. Get a key from [gradium.ai](https://gradium.ai).
2. Set it one of two ways — **never commit it**:
   - Command Palette: **Blind Coders: Set Gradium API Key** (stored in
     VS Code SecretStorage; **Clear Gradium API Key** removes it)
   - Environment variable: `GRADIUM_API_KEY`

   The old plain `blindCoders.apiKey` setting is deprecated: a value
   left there is migrated into SecretStorage once on startup and then
   removed from your settings.

With no key set, voice commands show one clear message and do nothing
else. The extension never crashes and never logs your key.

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

## Voice commands (MVP)

| Say | Does |
|---|---|
| "open *file*" | Opens the best-matching file |
| "go to line *N*" | Moves the cursor, reads the line |
| "read the line" / "read the selection" | Reads code aloud |
| "read the errors" | Reads problems in the file aloud |
| "stop listening" | Stops the mic |

Push-to-talk: `Ctrl+Alt+Space` (or `Cmd+Alt+Space` on macOS).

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
