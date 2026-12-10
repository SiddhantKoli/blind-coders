# Blind Coders — Build Plan

## Vision

An IDE a blind developer can fully drive by voice: **speak code, hear
code.** Navigate files, write and edit code, hear diagnostics, run and debug
— without ever needing to see the screen. Built on VSCodium (open-source
VS Code) with Gradium speech-to-speech as the voice layer.

## Status

Phase 1 in progress (branch `voice-mvp`, worktree `~/workspace/blind-coders-voice`).
The extension compiles clean; parser unit tests (11) and a scripted
simulate-path end-to-end check (15) pass. Live voice still needs a Gradium
API key (not in the repo — see `docs/architecture.md`).

## Phase 0 — Repo, plan, scaffold (today, no key needed)

- [x] Public repo `SiddhantKoli/blind-coders`, full VSCodium tree as the base
- [x] Extension scaffold under `extensions/blind-coders/` (manifest, Gradium
      wrapper, command handlers, audio stubs)
- [x] `docs/PLAN.md` (this file) + `docs/architecture.md`
- [x] README with vision, quickstart, credits

## Phase 1 — MVP extension (in progress, 2026-12-10)

Built on branch `voice-mvp` (not pushed yet):

- [x] Voice command parser (`src/parser.ts`): open file (fuzzy match),
      go to line (digits + number words, e.g. "forty two"), go to
      function/symbol, read line / selection / file / problems, next/previous
      error, run / run tests / build, save, close, terminal, sidebar, panel,
      dictate, start/stop translation, stop listening. 11 unit tests.
- [x] Command handlers (`src/commands.ts`): all intents implemented against
      the real VS Code API — file search with scoring, document symbols,
      diagnostics navigation, tasks/terminal, every action confirmed aloud.
- [x] Mic capture (`src/audio.ts`): `node-record-lpcm16` (sox/arecord/rec),
      re-buffered into exact 24 kHz / 80 ms frames; clear "install sox"
      message when no recorder binary exists. Verified with a generated PCM
      fixture (no live mic on this VM).
- [x] Speaker playback (`src/audio.ts`): webview panel + Web Audio API
      queues 48 kHz PCM gaplessly. Panel opens once, stays in background.
- [x] Gradium wiring (`src/gradium.ts`): STT realtime with server-side VAD
      (`step` messages) feeding the parser; TTS realtime for readback; S2S
      realtime session for translation. All fail gracefully with no key.
- [x] Push-to-talk (`Ctrl+Alt+Space`, toggle) + status bar states:
      idle / listening / hearing you / translating / no API key.
- [x] "Blind Coders: Simulate voice command" — type a phrase, runs the
      exact live pipeline (parser + handlers) with no mic and no key.
      Spoken confirmations fall back to visible messages when keyless.
- [x] Scripted end-to-end check (`test/simulate-e2e.cjs`, stubbed `vscode`
      module): 15 checks pass — open/go-to-line/read errors/error walk/
      symbol/dictate/run tests/terminal/sidebar/unknown/hooks/keyless
      Gradium failure/PCM chunker/no-recorder message.
- [ ] Live verification (needs the API key): real mic round-trip, STT
      accuracy on commands, TTS voice quality, S2S translation session,
      webview audio actually audible in a running editor.

Known Phase 1 limits:

- Push-to-talk is a toggle, not hold-to-talk: VS Code keybindings can't
  express key-down/key-up, so `Ctrl+Alt+Space` starts and stops listening.
- The audio panel is a WebviewPanel (opens once, sits in the background);
  a proper Voice sidebar view is a Phase 3 improvement.
- "Run" falls back to `node`/`python <file>` in the terminal when the
  workspace has no run task; terminal output is not read aloud yet.
- Read-file speaks at most 100 lines, then stops and says so.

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
