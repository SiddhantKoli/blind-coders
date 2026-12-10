# Blind Coders — Build Plan

## Vision

An IDE a blind developer can fully drive by voice: **speak code, hear
code.** Navigate files, write and edit code, hear diagnostics, run and debug
— without ever needing to see the screen. Built on VSCodium (open-source
VS Code) with Gradium speech-to-speech as the voice layer.

## Status

Planning / MVP scaffold. The extension skeleton compiles; live voice needs a
Gradium API key (not in the repo — see `docs/architecture.md`).

## Phase 0 — Repo, plan, scaffold (today, no key needed)

- [x] Public repo `SiddhantKoli/blind-coders`, full VSCodium tree as the base
- [x] Extension scaffold under `extensions/blind-coders/` (manifest, Gradium
      wrapper, command handlers, audio stubs)
- [x] `docs/PLAN.md` (this file) + `docs/architecture.md`
- [x] README with vision, quickstart, credits

## Phase 1 — MVP extension

- Push-to-talk (`Ctrl+Alt+Space`), Gradium STT realtime commands:
  open file by name, go to line, read current line / selection / problems.
- Gradium TTS readback of code, diagnostics and status.
- Settings for API key / language / voice; graceful failure with no key.
- Mic capture + speaker playback wiring (`src/audio.ts` — currently stubs;
  plan: `node-record-lpcm16` for capture, webview audio panel for playback).
- Test: extension host run, one full voice round-trip with a real key.

## Phase 2 — Gradium speech-to-speech

- `client.s2sRealtime` session: speak in your language, get translated
  voice + transcript back (`s2s-translate`, `stt-translate`, `tts: default`,
  `target_language` from settings).
- Multilingual coding: dictate in Hindi (or any supported language), hear
  English readback — and vice versa.
- Cost check before shipping: S2S is 30 credits/sec; keep sessions short
  and push-to-talk by default.

## Phase 3 — Full voice loop

- Dictate code (STT → insert at cursor), voice-driven editing
  ("replace line 12 with…", "delete the function").
- Voice navigation of symbols, files, search results and the terminal.
- Screen-reader-friendly status: everything spoken is also written to the
  Blind Coders output channel and status bar.
- Always-listening mode (opt-in) alongside push-to-talk.

## Phase 4 — VSCodium distribution

- Bundle the extension by default in our own VSCodium build
  (`product.json` / build scripts), custom branding, Blind Coders name.
- GitHub Actions builds for Linux / Windows / macOS.
- One-click installer story: download, open, speak.

## Open questions

- Exact S2S use: which translation pair first (e.g. Hindi → English)?
- Target language / voice defaults.
- Push-to-talk vs always-listening as the default mode.
- Mic capture approach if `node-record-lpcm16` proves too laggy.
- Which screen-reader behaviours to prioritise first (NVDA? VoiceOver?
  Orca?) — blind users already use these; Blind Coders should complement,
  not replace, them.
