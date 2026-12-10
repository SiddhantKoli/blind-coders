# Blind Coders — VS Code extension

Voice-first coding for blind and low-vision developers, powered by
[Gradium](https://gradium.ai) speech-to-speech.

## What it does (MVP)

- **Push-to-talk** (`Ctrl+Alt+Space`) — speak a command, the editor obeys.
- **Voice commands** — open a file by name, go to a line, read the current
  line / selection / problems aloud.
- **Spoken readback** — Gradium TTS reads code, diagnostics and status back
  to you, so you can code without looking at the screen.
- **Speech-to-speech** — speak in your language, hear the translated voice
  back (Phase 2).

## Setup

1. Get a Gradium API key from [gradium.ai](https://gradium.ai).
2. Set it one of two ways (never commit it):
   - Environment variable: `GRADIUM_API_KEY`
   - VS Code setting: `blindCoders.apiKey`
3. Reload the window. If no key is set, every voice command shows a clear
   message instead of failing silently — the extension never crashes and
   never logs your key.

## Settings

| Setting | Default | Notes |
|---|---|---|
| `blindCoders.apiKey` | `""` | Gradium API key (or `GRADIUM_API_KEY` env var) |
| `blindCoders.targetLanguage` | `"en"` | Target language for S2S translation |
| `blindCoders.voiceId` | `""` | Gradium voice UID for readback (default voice if empty) |
| `blindCoders.pushToTalkKey` | `"ctrl+alt+space"` | Informational; rebind in Keyboard Shortcuts |

## Development

```bash
cd extensions/blind-coders
npm install
npm run compile
```

Press `F5` in VS Code / VSCodium to launch an Extension Development Host.
