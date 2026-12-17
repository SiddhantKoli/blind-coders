# Blind Coders — Architecture

## Why extension-first

VSCodium is **not a fork of VS Code** — it is a set of build scripts that
clone `microsoft/vscode` at build time and apply patches. So the voice layer
ships as a normal VS Code extension (`extensions/blind-coders/`), which
runs unchanged inside VSCodium, VS Code, and any compatible build. A custom
VSCodium distribution that bundles the extension by default is Phase 4;
it needs no changes to the VSCodium tree until then.

```
┌─────────────────────────────────────────────────────────┐
│  Blind Coders (this repo = VSCodium build scripts)      │
│                                                         │
│  extensions/blind-coders/   ← the voice extension       │
│    src/extension.ts   commands + lifecycle              │
│    src/gradium.ts     Gradium SDK wrapper (only place   │
│                       that knows the API)               │
│    src/commands.ts    editor actions (open, goto, read) │
│    src/audio.ts       mic capture / playback (stubs)    │
│  docs/PLAN.md         build plan                        │
│  docs/architecture.md this file                         │
│  product.json / patches / build scripts  ← VSCodium     │
└──────────────────────┬──────────────────────────────────┘
                       │  WebSocket (wss)
                       ▼
            Gradium Voice AI  (api.gradium.ai)
              STT realtime · TTS realtime · S2S realtime
```

## Gradium integration

- SDK: `@gradium/sdk` (TypeScript, WebSocket). Client is created from the
  key in VS Code SecretStorage (**Blind Coders: Set Gradium API Key**) or
  the `GRADIUM_API_KEY` env var — **never from a file in the repo, never
  logged, never committed**. The legacy plain `blindCoders.apiKey` setting
  is migrated into SecretStorage once on activation and then cleared
  (`extensions/blind-coders/src/gradiumKey.ts`).
- S2S endpoint: `wss://api.gradium.ai/api/speech/s2s` (SDK default route
  `speech/s2s`).
- S2S setup used: `model_name: "s2s-translate"`,
  `stt_model_name: "stt-translate"`, `tts_model_name: "default"`,
  `voice_id` from settings, `json_config: { target_language }`.
- Audio contract: input 24 kHz 16-bit mono PCM, 80 ms chunks (1920 samples);
  output 48 kHz PCM. The SDK handles the socket; `src/audio.ts` owns the
  device side (mic/speakers), which the extension host cannot do natively.

## Cost (Gradium, check current pricing before heavy use)

| Service | Cost |
|---|---|
| Speech-to-speech | 30 credits / sec |
| Speech-to-text | 3 credits / sec |
| Text-to-speech | 1 credit / char |
| Free tier | 45,000 credits / month |

Push-to-talk by default keeps S2S sessions short and cheap.

## Key handling

- No key is stored in the repo. `.gitignore` excludes `.env`.
- With no key, every voice command shows one clear message and does
  nothing else. The extension never crashes and never logs the key.

## Repo layout notes

- `LICENSE` is VSCodium's MIT license, kept as-is.
- VSCodium's original README is preserved at `docs/VSCODIUM-README.md`;
  the root README is the Blind Coders one.
- The `vscode/` checkout produced by VSCodium's build scripts is ignored
  (it is build output, not source).
