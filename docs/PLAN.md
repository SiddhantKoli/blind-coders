# Blind Coders — Build Plan

## Vision

An IDE a blind developer can fully drive by voice: **speak code, hear
code.** Navigate files, write and edit code, hear diagnostics, run and debug
— without ever needing to see the screen. Built on VSCodium (open-source
VS Code) with Gradium speech-to-speech as the voice layer.

## Status

Shipped: **v0.2.3** (2026-12-19) — Windows installer
(`BlindCodersUserSetup-x64-*.exe`) with zero-setup voice: bundled SoX
microphone capture, whisper.cpp + tiny model for offline speech
recognition, light theme, large text, and welcome. Gradium
speech-to-speech and Gemini/Muse explanations are optional upgrades
(keys in SecretStorage). Earlier releases: v0.2.1 and v0.2.2
(zero-setup) on 2026-12-18.

The extension (`extensions/blind-coders/`) contributes 564 commands
in total. Verified 2026-12-28 from a clean clone: `npm run verify`
exits 0 — 2,321 unit tests and 291 activation/simulate e2e checks
pass. CI now runs that same verify on every push/PR touching the
extension (`.github/workflows/extension-verify.yml`).

Still open (the real gate): live-microphone verification and
blind/low-vision user testing. All automated tests stub VS Code and
simulate voice; they do not prove a real mic round-trip, speech
recognition accuracy, or text-to-speech quality. See
`docs/LIVE-TESTING.md` for the checklist. Windows is the zero-setup
platform; Linux/macOS need system speech tools and have no bundled
installer yet.

## Phase 0 — Repo, plan, scaffold (today, no key needed)

- [x] Public repo `SiddhantKoli/blind-coders`, full VSCodium tree as the base
- [x] Extension scaffold under `extensions/blind-coders/` (manifest, Gradium
      wrapper, command handlers, audio stubs)
- [x] `docs/PLAN.md` (this file) + `docs/architecture.md`
- [x] README with vision, quickstart, credits

## Phase 1 — MVP extension (complete, 2026-12-10)

Built on branch `voice-mvp` (pushed):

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
      module): 15 checks at Phase 1 — grown to 33 in the merged Phase 2
      tree (open/go-to-line/read errors/error walk/symbol/dictate/run
      tests/terminal/sidebar/unknown/hooks/keyless Gradium failure/PCM
      chunker/no-recorder message, plus terminal, codegen, debug/git
      and UX checks).
- [ ] Live verification (needs the API key): real mic round-trip, STT
      accuracy on commands, TTS voice quality, S2S translation session,
      webview audio actually audible in a running editor.

Known Phase 1 limits:

- Push-to-talk is a toggle, not hold-to-talk: VS Code keybindings can't
   express key-down/key-up, so `Ctrl+Alt+Space` starts and stops listening.
   The P2 VAD silence auto-stop (above) is the closest achievable
   equivalent; true hold-to-talk would need a native key hook and is out
   of scope.
- The audio panel is a WebviewPanel (opens once, sits in the background)
   for speaker playback only; status display moved to the Voice sidebar
   view (P2).
- "Run" falls back to `node`/`python <file>` in the terminal when the
   workspace has no run task; terminal output is now read aloud (P2
   terminal stream, below) but the live capture path has not been
   checked against a real terminal session yet.
- Read-file now reads in ~40-line chunks with "continue reading"
   (P2 terminal stream); the old 100-line cap is gone.

## P0 — Terminal read-aloud + chunked file reading (branch `p2-terminal`)

Built on branch `p2-terminal`, merged into `phase-2`:

- [x] Terminal read-aloud (`src/terminal.ts`, `src/terminalReader.ts`):
      "read the terminal" speaks new output since the last read (long
      output is summarized with a count and last line; "read it all"
      hears everything), and a finished terminal command is
      auto-announced with a one-line summary and exit code.
- [x] Chunked long-file reading (`src/commands.ts`): "read file" reads
      from the top in ~40-line chunks; "continue reading" / "keep
      reading" speaks the next chunk; the end of the file is announced
      before restarting.
- [x] Parser intents `readTerminal` / `readTerminalAll` /
      `continueReading` (3 new parser tests folded into the merged
      20; 6 terminal unit tests; 6 new e2e checks in the merged 33).
      `npm run verify` exits 0.
- [ ] Live verification: terminal capture against a real running
      terminal (shell-integration events, long-running commands, exit
      codes) has not been checked live yet.

## P1 — Voice debugging + git by voice (branch `p2-debug-git`)

Built on branch `p2-debug-git`, merged into `phase-2`:

- [x] Voice debugging (`src/debug.ts`): set / remove / list breakpoints,
      start debugging (uses `launch.json`, or generates a Node / Python
      config for the active file), step over / into / out, continue, ask
      "what is the value of <variable>", stop debugging.
- [x] Git by voice (`src/git.ts`): "what changed" (status), "what branch
      am I on", "commit this with message …" (stages all first), "push",
      "switch to branch …" (only if the branch already exists — never
      creates one). Prefers the built-in git extension API, falls back
      to the `git` command-line tool. No Gradium key needed.
- [x] 13 debug/git parser intents; 2 new parser test blocks and 3 new
      e2e checks in the merged suites. `npm run verify` exits 0.
- [ ] Live verification: no real debug session or real repo has been
      driven by voice yet — breakpoint stepping, variable evaluation
      and git push against a live repo are untested.

## P0 — Dictate real code (natural-language-to-code, branch `p2-codegen`)

Built on branch `p2-codegen`, merged into `phase-2`:

- [x] Code generator (`src/codegen.ts`, pure TS, no vscode import, no
      network, no LLM, no API key): functions, variables (`const` /
      `let`, "set to" numbers / strings / booleans), if statements,
      for loops (over a collection, counting ranges), while loops, console
      log / print, comments, classes (extends, constructor), return.
      JavaScript/TypeScript first, Python second, detected from the
      active file; indentation follows the current line and the editor's
      tab/space settings; cursor lands inside the generated body.
- [x] Parser (`src/parser.ts`): `generateCode` intent, routed before the
      generic dictate branch so code phrases are never swallowed; explicit
      dictate prefixes ("dictate …", "type …") still dictate verbatim.
- [x] Handler (`src/commands.ts`): `generateCodeAtCursor` inserts at the
      cursor, reads the written code back aloud, and falls back to raw
      dictation when a phrase cannot be turned into code — never garbage.
- [x] Tests: 12 codegen unit tests (exact JS/Python output asserted)
      and 3 codegen parser test blocks; 4 new e2e checks, all inside the
      merged suites (43 unit / 33 e2e). `npm run verify` exits 0.
- [ ] Live verification (needs a real editor session): speak the phrases
      with a mic, confirm the cursor and readback feel right in context,
      and check Python files honour a 4-space tab size end to end.

## Known P2 limits (not yet verified live)

- VAD auto-stop, the sidebar in a running editor, translation pairs, and
   the S2S session itself have not been tested against the live Gradium
   service — they need the API key.
- Voice clone is verified only up to the SDK call (key check, file pick,
   validation, settings write are tested with stubs). The real
   `voiceCreate` round-trip needs a Gradium API key AND a ~10 s voice
   sample from Siddhant; neither exists in this repo.
- Translation-pair language support is whatever the Gradium server
   accepts; the 30-name map in the parser is a convenience, not a
   guarantee a given pair works live.
- **Offline on-device TTS (P2 #10) — no shippable fallback.** The
   research was folded into the winbuild stream's scope and produced no
   offline TTS: there is no on-device synthesis in the extension, and
   readback still requires Gradium TTS (network + API key). If the key
   or network is missing, spoken confirmations fall back to visible
   messages only. UPDATE 2026-12-10: the Phase 3 stream `p3-offline`
   built a real offline fallback (OS TTS + local whisper STT) — see
   "Offline voice fallback" below. The fallback is automatic when
   Gradium is unavailable; the Gradium path itself is untouched.

## Phase 2 — Gradium speech-to-speech

- [x] `client.s2sRealtime` session: speak in your language, get translated
      voice + transcript back (`s2s-translate`, `stt-translate`, `tts: default`,
      `target_language` from settings). Wired in Phase 1 (`src/gradium.ts`);
      per-session target override added in P2 UX. Live session still
      needs the API key — never tested against the real service.
- [x] Multilingual coding: dictate in Hindi (or any supported language), hear
      English readback — and vice versa. Default pair Hindi → English;
      "translate to <language>" picks the pair per session.
- [ ] Cost check before shipping: S2S is 30 credits/sec; keep sessions short
      and push-to-talk by default.

### P2 UX features (built on branch `p2-ux`, merged into `phase-2`, 2026-12-10)

- [x] **Hold-to-talk equivalent** (`src/extension.ts`): VS Code keybindings
      cannot express key-down/key-up, so true hold-to-talk is impossible.
      The achievable equivalent is VAD auto-stop — when listening starts via
      push-to-talk and nothing is said for `silenceTimeoutMs` (default
      2500 ms, server VAD `inactivity_prob >= 0.8`), listening stops by
      itself. It disarms once a final transcript arrives, so a real
      conversation is not cut off. Toggle with `blindCoders.autoStopOnSilence`.
- [x] **Voice sidebar view** (`src/sidebar.ts`): a real sidebar webview in
      the Blind Coders activity-bar container showing live transcript
      (partial + final, aria-live for screen readers),
      listening/translating/no-key status, the active translation pair, and
      the last 10 commands with their results. Buttons for start/stop
      listening, translate, and clone-my-voice. Works keyless (shows the
      no-key state) and updates on every dispatch. The background audio
      panel (`src/audio.ts`) still owns speaker playback only.
- [x] **Translation pairs**: `blindCoders.sourceLanguage` setting (default
      `"auto"` — the STT input language; previously STT wrongly used the
      target language). Say "translate to hindi" / "start translating to
      spanish" and the S2S session uses that pair for the session only
      (`startSpeechToSpeech` target override). Default pair is Hindi →
      English. 30 languages recognised by name or ISO code.
- [x] **Voice clone setup flow** (`src/voiceclone.ts`, `src/voiceSample.ts`):
      say "clone my voice" (or run `Blind Coders: Clone My Voice`), pick a
      ~10 s .wav/.mp3 sample, pick its language; the flow validates the
      file, calls Gradium `voiceCreate` (verified against @gradium/sdk
      0.2.0's .d.ts), and saves the returned voice UID into
      `blindCoders.voiceId`. With no API key, or no sample file, it explains
      clearly and stops — nothing is uploaded, nothing is saved.

## Offline voice fallback (Phase 3 stream `p3-offline`, 2026-12-10)

**Decision: GO — a real shippable fallback exists and is built.**
Phase 2's "no shippable fallback" conclusion is overturned, with one
correction to how it was framed: the viable path is not a Node native
module (those cannot ship in an extension host) but *spawning ordinary
OS binaries*, the same pattern the extension already uses for mic
capture (sox). `src/offlineVoice.ts` implements it; the Gradium path is
tried first everywhere and is untouched.

### What is built (branch `p3-offline`, not pushed)

- **TTS readback** — OS speech, automatic when Gradium TTS fails or
   there is no key: Linux `espeak-ng` (writes a wav, decoded + resampled
   to 48 kHz and played through the existing webview audio panel),
   Windows SAPI via PowerShell (same wav path), macOS `say` (straight to
   the speakers). `blindCoders.offlineFallback` (default true) gates it.
- **STT commands** — prebuilt `whisper.cpp` binary + `ggml-tiny.bin`
   model, downloaded once into extension global storage by
   `Blind Coders: Check Offline Voice` (~85 MB: 10 MB binary + 74 MB
   model) and then spawned per utterance. With no key and the model
   present, push-to-talk records the mic, transcribes locally on stop,
   and dispatches through the normal parser + handlers.
- **Status/diagnostics** — `Blind Coders: Check Offline Voice` reports
   TTS/STT state (spoken as well as shown) and offers the download;
   status bar / sidebar show an `offline` state when there is no key but
   OS TTS is available.
- Tests: 15 new unit tests (`src/test/offlineVoice.test.ts`), 3 new e2e
   checks including a real espeak-ng speak through the compiled code.

### Proof (measured on this VM 2026-12-10, all with real binaries)

- TTS: espeak-ng 1.51 synthesised "Opened readme. Line forty two." to
   a real 2.85 s / 22050 Hz wav in 23 ms; the compiled extension code
   plays it back as >1 s of 48 kHz PCM (e2e check).
- STT: whisper.cpp `b5907` prebuilt `whisper-cli` + `ggml-tiny.bin`
   (74 MB) transcribed espeak-generated clips: "go to line forty two"
   -> "go to line 42." -> parser intent `{type: "goToLine", line: 42}`,
   "open file readme" -> "open file read me.", in 1.2-2.6 s wall per
   utterance (model load included) at ~174 MB peak RSS on an idle
   machine. One miss: "read the errors" -> "read the address." (tiny
   model + robotic test voice). 24 kHz mic-format wav is accepted
   (whisper-cli resamples); silence yields `[BLANK_AUDIO]` (filtered).
- First-use setup: `ensureStt()` downloaded + extracted both files in
   33-40 s on this VM and the pruned install (binary + libs + model,
   ~98 MB on disk) transcribes correctly.
- No model binary or node_modules is committed; test models/binaries
   lived in /tmp only.

### Avenues tried, with exact blockers

- **Vosk (npm `vosk`) — BLOCKED.** Install fails: it depends on
   `ffi-napi`, which must compile from source with node-gyp and fails
   against Node 24 headers (`napi_add_finalizer` signature error).
   Even if it compiled here it would be the wrong ABI for the Electron
   extension host. Dead end for a shippable extension — do not retry
   without prebuilt Electron-ABI bindings.
- **transformers.js / onnxruntime-node Whisper — NOT TRIED, blocked on
   the same grounds.** onnxruntime-node is a native module; shipping it
   in an extension host needs Electron-ABI prebuilds. The subprocess
   path made it unnecessary.
- **Windows SAPI / macOS `say` — CODE-COMPLETE, NOT LIVE-TESTED.**
   The code paths exist (SAPI wav via PowerShell, `say` direct) but
   this Linux VM cannot run them. Needs a smoke test on real Windows /
   macOS before claiming them. The Linux leg is the proven one.
- **macOS whisper binary — NO UPSTREAM PREBUILD.** The `b5907`
   release ships Linux x64/arm64 and Windows x64/cpu tarballs/zips but
   no macOS binary (only an iOS xcframework). Offline STT reports
   "unsupported" on macOS until someone builds whisper.cpp for macOS
   or vendors a binary.

### Honest limits (do not oversell)

- Test audio is synthetic espeak speech, not human speech. English
   command accuracy on real voices is unproven here (likely better
   than on the robotic test voice, but unproven); Hindi is weak with
   the tiny model ("readme file kholo" -> "Reedme file.co") — English
   commands are the reliable case, Hindi needs the base model
   (142 MB) or a real-voice test before any claim.
- Latency is ~2-3 s *after the user stops speaking* (record-then-
   transcribe, no streaming, no server VAD, no silence auto-stop
   offline). Fine for discrete commands, not a conversation.
- Translation (S2S) has no offline equivalent and stays Gradium-only.
- Windows installer story is unchanged: this fallback ships inside
   the extension, but the .msi still needs the first Actions run.

### What would unblock the remaining gaps

- A real Windows smoke test (SAPI readback + whisper STT + download)
   and a macOS one (`say` + a macOS whisper build).
- A ~10 s real human voice sample (English + Hindi) run through the
   tiny model, and a base-model comparison for Hindi.
- `whisper-server` (persistent process) instead of per-utterance
   `whisper-cli` if the ~1.5 s model-load cost ever matters.

### Day-offline update (branch `day-offline`, 2026-12-11)

- **Base model fetch** — `ensureStt()` now also tries `ggml-base.bin`
  (142 MB, HuggingFace `ggerganov/whisper.cpp`) into the same user
  cache dir (`<global storage>/whisper/`; the measurement cache was
  `~/.cache/bc-day-offline/whisper-live/`). A failed fetch logs and
  keeps tiny working. `selectModel()` prefers base for Hindi /
  non-English and tiny for English; `Check Offline Voice` reports
  both models and offers a base-only download when only base is
  missing. First-use download is now ~227 MB (binary + tiny + base).
- **Streaming partials** — `transcribePcmStreaming()` transcribes
  overlapping 4 s windows (1 s overlap) and emits a merged partial
  after each window; the sidebar shows it live. `mergePartialTranscripts`
  drops overlap words and repairs windows cut mid-word ("the fun is"
  for "the function ...") by letting the next window's overlap
  replace the cut-off tail (up to 2 trailing words, needs >= 2
  overlapping words; no match = append whole, nothing lost).
- **Hindi end to end** — the language is passed explicitly (`-l hi`)
  whenever the user set one, and the parser now understands Romanised
  Hindi: `ROMAN_HINDI_COMMANDS`, `ROMAN_HINDI_NUMBERS` (1–99) in
  `parseNumber`, and parameterized "kholo <name>", "<name> file kholo"
  (Hindi word order), "line bayaalees par jao". The base model spells
  the verb "kolo" — accepted as a variant.

### Day-offline measurements (this VM, loaded, Gradium TTS voice samples)

| Clip | Model / lang | Wall | s/audio-s | Transcript |
|---|---|---|---|---|
| "go to line forty two" (2.16 s, en) | tiny / -l en | 2.71 s | 1.26 | "Go to line 42." |
| 3 commands, 4.48 s (en) | tiny / -l en | 3.08–3.30 s | 0.69–0.74 | "Open File Read Me, go to line 42. Read the errors." |
| same 4.48 s clip | base / -l en | 6.51 s | 1.45 | same text — base ~2x slower, no gain for English |
| "readme file kholo" (2.0 s, hi) | tiny / -l hi | 8.00 s | — | "Read me file kholo." |
| same clip | base / -l hi | 3.19–7.51 s | 1.60 | "Read me file kolo." |
| same clip | tiny / auto | 3.67 s | — | "Read Me File Colo." (worse) |
| same clip | base / auto | 7.71 s | — | "Read me file color." (worse) |
| "line 42 par jao" (2.08 s, hi) | base / -l hi | 3.34 s | 1.60 | Urdu script "لائن بیالیس پر جاؤ" — right words, wrong script |
| espeak "go to line forty two" (1.63 s) | tiny / -l en | 1.08 s | 0.66 | "go to line 42." |
| espeak "readme file kholo" (1.63 s) | base / -l hi | 2.79 s | 1.71 | "Read me file co-lo." |

Wall times vary run to run on a loaded VM (same clip measured 3.19 s
and 7.51 s for base/-l hi); the comparisons that hold across runs are
explicit `-l hi` >> auto for Hindi, base ~2x tiny for English, and
tiny ≈ base for the short Hindi command clips (the win is the parser
understanding the Romanised output, not the model).

- **Streaming vs full, 8.16 s clip (5 sentences, tiny):** full
  `transcribePcm` 1.76–2.71 s wall; streamed first partial at
  1.24–1.82 s, total 4.08–5.23 s. First feedback arrives ~0.5–0.9 s
  sooner than the full transcript; total wall is ~2x (one model load
  per window). The streamed final text is clean after the mid-word
  repair above. On a 4.48 s clip the win is ~nil (window 1 is most of
  the utterance) — streaming pays on longer utterances only.
- **Time-to-first-spoken-word (readback):** unchanged from Phase 3 —
  espeak-ng synthesises in ~23 ms; the first spoken word still waits
  for the full STT result, since partials are shown, not spoken.
- **Hindi TTS spot check (Gradium):** the cloned voice renders
  Devanagari text ("रीडमी फ़ाइल खोलो", "लाइन बयालीस पर जाओ") as
  intelligible Hindi speech — the STT test clips above are those
  recordings. Tiny credit spend only (a few short syntheses).
- **Still open:** `-l hi` can emit Urdu script (see table) — the
  parser handles Devanagari + Romanised, not Urdu script. Windows
  SAPI path still untested on a real Windows PC; no live-mic test on
  this VM (all audio is synthesised, not human speech).
## Full offline mode (branch `major-offline`, 2026-12-11, not pushed)

The editor is genuinely useful with no internet. Three pieces:

### 1. Smarter offline explainer — retrieval over the workspace

`src/retrieval.ts` (pure, no VS Code dependency) grounds the
deterministic explainer in what the workspace literally says:

- **"Explain this function"** now adds, after the hover docs: the
  comment block directly above the function, README paragraphs that
  mention it, and its callers from the references provider.
- **"Explain this error"** now adds where the symbol named in the
  diagnostic actually lives (language-server symbol index first,
  whole-word text scan as fallback) and, when the error knowledge
  base has no entry, what the README says about the error.
- Retrieval is keyword overlap with a title bonus — deterministic,
  same workspace, same answer. It finds what the workspace literally
  says and says nothing when the workspace says nothing. It is a
  bonus inside try/catch: the base explanation always stands alone.
- "Explain this offline" is deliberately NOT a new command — the
  existing explain commands already work offline.

Tests: 13 new unit tests (`src/test/retrieval.test.ts`), 2 new e2e
checks (README + comment + callers for a function; symbol locations
for an error), both run through the real parser + handler pipeline
with no network.

### 2. Offline capability matrix

One table, spoken by the new voice command **"what works offline"**
(also "what works without the internet", "offline status"; palette:
`Blind Coders: What Works Offline`) and shared by `src/offlineMatrix.ts`,
this plan, and the extension README — so the spoken answer and the
docs can never drift apart. The command prefixes the matrix with the
live TTS/STT state when the extension can provide it.

| Capability | Works offline? | Needs | Note |
|---|---|---|---|
| Voice commands (open, go to, save, run, git, debug) | works offline | Offline STT download (~85 MB, once) | Commands are parsed and run on the machine. Needs the one-time whisper download; without it, no commands are heard offline. |
| Readback (read code, errors, terminal aloud) | works offline | OS text-to-speech (SAPI on Windows) | Windows reads aloud with its built-in SAPI voices. No download and no key needed. |
| Explain this function / explain this error | works offline | Nothing | Deterministic explanations grounded in the workspace: comments, README, the built-in error guide, and where the symbol lives. |
| File outline, where is this used, go to symbol | works offline | Nothing | Uses the language server already in the editor. No network involved. |
| Dictate code | partly works offline | Offline STT download (~85 MB, once) | Short dictation works offline, but the tiny model mishears long or unusual words. Free-form dictation is more reliable through Gradium. |
| Hindi voice commands | partly works offline | Offline STT base model (~142 MB, once) | The tiny model barely understands Romanised Hindi; the base model is better but still not reliable. Full Hindi speech-to-speech needs Gradium. |
| Translation (speak Hindi, hear English) | needs the internet | Gradium S2S | Live speech-to-speech translation has no offline equivalent. It needs Gradium and a network connection. |
| Voice clone (speak in your own voice) | needs the internet | Gradium | Creating the clone and speaking with it both run on Gradium. Offline readback uses the OS voice instead. |
| AI explanations and code review (Muse) | needs the internet | Muse API key + network | Anything that says "ask Muse" or "review this" calls the Muse API. Without a key it falls back to the offline explainer. |
| Local small language model | partly works offline | Runtime + model download (~490 MB, once) | Proven on Linux in December 2026: the runtime runs and a prompt returned a correct answer. Not yet run on Windows, which is the platform this extension targets. |

### 3. Local small-model path — scaffolded, proven on Linux, not on Windows

`src/localModel.ts` scaffolds a runtime-download-only local model:
llama.cpp prebuilt CPU binaries + Qwen2.5-Coder-0.5B-Instruct
(Q4_K_M). No model or runtime binary is committed; the extension
downloads them once into global storage
(`Blind Coders: Check Local Small Model`, gated by the
`blindCoders.localModelEnabled` setting, default off).

Proof, measured on this Linux VM 2026-12-11, all with real binaries:

- Runtime: llama.cpp b13146 Linux binary downloads (22.8 MB) and
  `llama-cli --version` runs (1.1.1-dev, build 13146). Windows zip
  URL verified to exist (24.5 MB) but never run.
- Model: Qwen2.5-Coder-0.5B-Instruct Q4_K_M downloads from Hugging
  Face (469 MB, exact size verified by HEAD and by download).
- Inference: a real prompt through the extension's own
  `LocalModel.runPrompt` — "Explain what this function does in one
  sentence: function login(user) { return authenticate(user); }" —
  returned the correct answer in ~3 s wall (~25-28 tokens/s
  generation, ~97 tokens/s prompt processing) on a 4-core VM.
- Quirk recorded in code: llama-cli stays in interactive mode after
  answering, so its stdin must be closed (spawned with stdin
  ignored) or the process never exits. `runPrompt` also strips the
  banner, spinner and stats lines from the answer.
- What is still unproven: any run on Windows (the extension's target
  platform), and any run through the extension on a real user's
  machine. `status().proven` stays false until a live run succeeds
  through the extension itself, and the model is not wired into the
  explainer yet — that is the next step, feeding it the retrieval
  context from `retrieval.ts` so it answers from the workspace
  instead of guessing.

## Phase 3 — Full voice loop

- [x] **Understand by voice** (`extensions/blind-coders/src/understand.ts`,
      `understandPure.ts`, `errorExplanations.ts`, branch `p3-understand`,
      not pushed): "what's in this file?" lists the file's symbols with
      line numbers (DocumentSymbol API) and "go to <name>" jumps to one;
      "explain this function" gives the signature, hover docs and local
      counts (lines / loops / branches / calls / returns) — deterministic
      only, no LLM and no network, and it says so aloud; "where is this
      used?" searches references workspace-wide for the symbol under the
      cursor or a named one; "what does this error mean?" explains the
      diagnostic at the cursor from a local knowledge base (TS2304,
      TS2307, TS2322/2339/2345, TS1005, SyntaxError, ReferenceError,
      TypeError, RangeError, ENOENT, EACCES, EADDRINUSE, …) and says
      plainly when it has no entry instead of guessing. 4 new commands,
      1:1 parser match, unit 69 / e2e 40 passing.
- Dictate code (STT → insert at cursor), voice-driven editing
   ("replace line 12 with…", "delete the function").
- Voice navigation of symbols, files, search results and the terminal.
- Screen-reader-friendly status: everything spoken is also written to the
   Blind Coders output channel and status bar.
- Always-listening mode (opt-in) alongside push-to-talk.

### Spoken AI explanations with Muse

- Run **Blind Coders: Set Muse API Key** from the Command Palette and enter
   your Meta Model API key in the masked field. VS Code SecretStorage holds
   the key. **Blind Coders: Clear Muse API Key** removes it.
- Say **explain with Muse** to hear a short explanation of the selection
   or the function at the cursor. With no selection, function detection
   depends on the language's document symbol provider. Say **ask Muse about
   this error** to hear an explanation and a suggested fix for the diagnostic
   on the current line, or the first diagnostic in the file.
- These commands send up to 4,000 characters of code and up to 1,000
   characters of diagnostic text to the configured Meta Model API endpoint.
   Diagnostic context covers up to five lines on each side of the diagnostic's
   start line. Muse reports when it sends a shortened code excerpt. Requests
   time out after 30 seconds. Explanations and proposed fixes are read aloud.
- Follow-ups keep the conversation going. Say **ask a follow-up, why is it
   slow?** to ask about the last Muse explanation, or **explain more** to
   hear it in more detail. The follow-up and the previous explanation (plus
   its code) go back to Muse as context, and the new answer becomes the
   explanation the next follow-up refers to, so follow-ups chain. The last
   explanation lives in memory only — it is never written to a file, a
   setting, or a log. With no explanation yet, a follow-up says so and sends
   nothing; a bare **ask a follow-up** prompts for a question. Both
   follow-up commands are also in the Command Palette as **Blind Coders: Ask
   Muse a Follow-Up** and **Blind Coders: Explain More (Muse Follow-Up)**.
   Like the first explanation, a follow-up needs the key in SecretStorage.
- The defaults are `blindCoders.museModel` = `muse-spark-1.3` and
   `blindCoders.museBaseUrl` = `https://api.meta.ai/v1`. The base URL is a
   user setting, and Muse sends the key and excerpt to that HTTPS endpoint.
   Without a key, both commands say that Muse needs one and read the existing
   local explanation. A live request and audible readback still need a real
   Meta Model API key for end-to-end verification.
- **Code review (branch `day-review`, 2026-12-11).** Say **review this file
   with Muse** to hear the whole active file reviewed aloud — bugs,
   security issues, correctness — in the same spoken shape as an
   explanation (plain language, 2 to 4 short sentences, starting with how
   many findings there are). Nothing in the file is changed. Without a key
   it says Muse needs one and sends nothing; there is no local fallback
   for a review.
- **Fix suggestions (branch `day-review`, 2026-12-11).** Say **suggest a
   fix** for the diagnostic on the cursor line, or the selection /
   function at the cursor when there is no diagnostic there. Muse returns
   one fix as JSON (`summary`, `oldText`, `newText`); the extension reads
   the summary aloud and waits. **Confirm fix** applies it, **cancel fix**
   drops it — nothing is ever auto-applied. At proposal time and again at
   confirmation time the exact `oldText` must occur exactly once in the
   file; if it is missing, ambiguous, or the active file changed, the
   proposal is dropped without changing anything. A free-text reply that
   is not usable JSON is refused the same way. A new proposal replaces
   any earlier one still waiting. Same 4,000-character code limit, same
   30-second timeout, same SecretStorage-only key as the explain commands.
   Verified with mocked fetch only (unit + e2e); a live Muse call still
   needs a real key.

### Voice test generation (built on branch `day-testgen`, 2026-12-11, not pushed yet)

- Say **generate tests for this function** (Hindi: **टेस्ट बनाओ**) to write
   a test file for the function under the cursor, next to its source
   (`auth.js` → `auth.test.js`, `math.py` → `test_math.py`), and open it.
   The function is found the same way "explain this function" finds it
   (document symbols), and its name and parameters are read from the
   source. Deterministic templates in `src/testgen.ts` — the same style
   as the dictation templates in `src/codegen.ts` — produce three cases:
   typical inputs, empty/zero inputs, and a does-not-throw check.
   JavaScript/TypeScript use node:test with node:assert/strict; Python
   uses pytest. Sample inputs are guessed from parameter names
   (`count` → `1`, `name` → `"example"`, `items` → `[1, 2]`); the
   expected values cannot be known from the signature, so every
   assertion carries a TODO and the spoken summary calls the file a
   sketch. Async functions are awaited (Python async tests note that
   pytest-asyncio is needed); class methods are called on a no-argument
   instance with a TODO for constructor arguments. An existing test
   file is opened, never overwritten.
- Say **generate tests for this function with Muse** and Muse writes the
   tests instead (`requestMuseTests` in `src/museExplain.ts`, same
   Responses-API call, model and SecretStorage key as the explanations;
   the answer must look like test code — a prose answer is refused
   rather than written to a file). Without a key, or if Muse fails, the
   handler says why and falls back to the deterministic sketch.
   Mocked-fetch unit tests cover the Muse path; no live Muse key exists,
   so a live Muse test generation still needs a real key.
- 2 new commands, 1:1 parser match (English + Hindi), unit 162 / e2e 76
   passing on this VM. (The offline-voice espeak-ng probe is
   environment-dependent — it fails on machines without espeak-ng
   installed — and has flipped between runs here.)

### AI pair programmer by voice — ask the codebase (branch `major-pair`, 2026-12-11)

- Say **ask the codebase …**, **where do we handle …**, **how do we …**,
   **how does … work**, or **what does <name> do** to ask the workspace a
   question out loud. The extension builds a workspace index (files,
   symbols, README/doc headings) and retrieves the relevant files with
   deterministic token scoring (`extensions/blind-coders/src/codebase.ts`,
   no VS Code dependency, no network, no AI).
- With a Muse API key, the retrieved excerpts (up to 3 hits, 10 lines
   either side, 3,000 characters total) go to Muse with the question
   (`museExplain.ts` `question` input), and Muse answers in plain spoken
   language. Without a key, the deterministic retrieval answer is spoken
   instead — the feature never fails silently.
- Every answer is short and navigable: "Found in auth.ts, line 1 —
   function login. Say go there to jump to it." Say **go there** or
   **yes** and the editor actually jumps to that file and line and reads
   it; say **no** or **never mind** to drop the offer. With no pending
   target, "go there" says so instead of guessing.
- Say **walk me through this repo** for a spoken tour (file/symbol counts,
   top folders, what the README says) and **what does this file do** for
   the current file's summary and symbols (or a Muse answer from the file
   text when a key exists).
- 4 new palette commands (`askCodebase`, `walkRepo`, `describeFile`,
   `goThere`). Verified on this VM: tsc clean, unit 162/162, e2e 76/76
   (mocked-fetch Muse path; no live key). Still needs a real Windows PC
   for a live mic check and a real Muse key for a live answer.

### Voice app builder (built on branch `major-builder`, 2026-12-11)

- Say **build me a login page** (also signup form, form, navbar,
   dashboard — "build a signup form", "build a dashboard", …) and the
   extension scaffolds real working HTML/CSS/JS files into the
   workspace folder (`login.html`, `login.css`, `login.js`, and so on),
   opens the main page, and walks through what was created by voice:
   what files, what each does, and where to edit. Say **what did you
   just build** to hear the walkthrough again. One Command Palette
   command per template does the same without voice.
- Templates are deterministic and dependency-free, in
   `extensions/blind-coders/src/appTemplates.ts`: a login page (email
   + password validation, show/hide password, accessible errors), a
   signup form (password strength, confirm match, terms), a contact
   form (topic select, 500-character count), a navbar (mobile menu,
   Escape to close), and a dashboard (stat cards and an activity table
   rendered from demo data). Every template is validated before it is
   written — HTML needs a doctype and closing tags, CSS needs balanced
   braces, JavaScript must parse — and the unit tests assert the same.
- **Never overwrites silently.** When any target file already exists,
   the build stops, names the files, and waits for **yes, replace it**
   or **no, keep it** (two-step, mirroring the workspace replace
   confirm). Bare "yes" is deliberately not a confirm, so it can never
   swallow a pending replace confirm. "What did you just build" before
   any build says nothing has been built yet.
- **Muse-enhanced when a key is saved.** With a Muse API key in secure
   storage, the builder asks Muse for the same file set as a JSON
   object (`requestMuseAppBuild` in `museExplain.ts`, same endpoint and
   30-second timeout as explanations); the answer is parsed and
   validated by `parseMuseScaffold`, and anything missing, unparseable
   or invalid falls back to the deterministic template with a spoken
   note. With no key, the template is used directly — no network, no
   key needed. A live Muse-enhanced build still needs a real Meta
   Model API key for end-to-end verification.
- Proof: unit 159 / e2e 79 passing (8 new e2e checks through the
   simulate-voice-command path, including the overwrite confirm and
   both Muse paths with mocked fetch). 6 new palette commands (78
   total). Still needs a real Windows PC to hear the walkthrough and
   open a scaffolded page in a live editor.

### Spoken TDD loop (built on branch `major-tdd`, 2026-12-11, not pushed yet)

- Say **test this function** to generate the test sketch for the function
  under the cursor (deterministic `src/testgen.ts` ported from the
  `day-testgen` branch — same templates, same TODO placeholders, no Muse
  variant on this branch), run the tests through the existing test-run
  path, and arm the loop. Say **run the tests and fix what fails** to
  run without generating. Both are turn-based: a test run is async, so
  the loop continues when the user says **fix this failure**, which reads
  the terminal through the existing test-readback path
  (`parseTestOutput` / `formatTestSummary`), speaks the failure, and
  suggests a fix (`src/tddLoop.ts`, `src/tddHandler.ts`).
- The fix suggestion is a deterministic template first: the applicable
  case is a generated sketch asserting a TODO placeholder while the
  runner reports the received value (`Expected: 0` / `Received: 2`) —
  the fix replaces the placeholder with the received value in the
  failing test's block (node:test and pytest shapes). Undefined names,
  not-a-function, syntax errors and missing modules get a spoken
  explanation and no automatic edit. When the template has no safe edit
  and a Muse key is stored, Muse is asked instead
  (`requestMuseExplanation` with the failure as the diagnostic); its
  prose suggestion is spoken, never applied as an edit. Without a key,
  the deterministic suggestion stands.
- A fix is applied ONLY after the user says yes twice: the first yes
  agrees the fix sounds right, the second yes applies the
  `WorkspaceEdit` and re-runs the tests. One yes applies nothing; "no"
  cancels with nothing changed. The next "fix this failure" is the
  verdict on the re-run (only fresh, unread output counts): a pass ends
  the loop, a failure counts the attempt, and after 2 failed fixes the
  loop STOPS and says so out loud ("Stopped: I tried 2 fixes and the
  tests still fail") instead of looping forever.
- 5 new commands, 1:1 parser match (English only; no Hindi phrases yet),
  unit 171 / e2e 77 passing on this VM. A live mic run, a real Windows
  test-runner execution, and a live Muse fix suggestion still need a
  real Windows PC, a mic, and a Muse key.
- Overlap with `day-testgen` (for the evening merge): `src/testgen.ts`
  is ported verbatim from that branch, `src/testgenHandler.ts` is the
  same handler minus the Muse path (deterministic only, and it returns
  the generated test file so the loop knows what to watch), and the
  `documentSymbols` / `enclosingSymbol` exports in `src/understand.ts`
  are the identical change. This branch maps "test this function" to
  the full TDD loop; `day-testgen` maps the same phrase to
  generate-tests-only — the merge must pick the loop mapping. The
  Muse-backed test generation (`requestMuseTests`) stays on
  `day-testgen` only.

### Review by voice (built on branch `p3-review`, 2026-12-10)

- [x] **Structured test readback** (`src/testResults.ts`, `src/commands.ts`):
      "which tests failed and why?" parses the captured terminal output
      (jest `FAIL` / `✓` / `✕` / `●` / `Tests:` lines, mocha `✔` / `✗` /
      `N passing|failing|pending` / numbered failure blocks, pytest
      `file.py::test … PASSED|FAILED` / progress lines / `_____ … _____`
      failure sections / `FAILED … - reason` short summary /
      `=== N failed, M passed in …s ===`, `go test` `--- PASS|FAIL|SKIP:`
      / `file_test.go:12: message` / `ok|FAIL` package lines, cargo test
      `test path::name ... ok|FAILED|ignored` / `---- … stdout ----` /
      `thread '…' panicked at …` / `test result: …`) into a spoken
      summary — counts, failing test names, first assertion reason and
      file:line per failure — instead of a raw terminal dump. Says so when
      no test output is in the buffer. A runner summary line is
      authoritative for counts when present; otherwise per-test markers
      are tallied, and a failure named only by a detail header is never
      counted twice. Cargo accumulates one `test result:` line per test
      target. `go test` without `-v` prints no per-test PASS lines, so
      passing tests are invisible and the spoken passed count only covers
      tests the runner actually reported.
- [x] **Diff review by voice** (`src/diffReview.ts`, `src/git.ts`): "review
      changes" walks `git diff HEAD` hunk by hunk (file, old line range,
      added/removed counts and lines); "next/previous change", "approve
      this change" (keep, move on), "undo this change" (revert exactly that
      hunk via `git apply --reverse` on a rebuilt single-hunk patch, then
      reload the diff). A revert is only reported after the apply actually
      succeeds.
- [x] **Breakpoint conditions by voice** (`src/parser.ts` `parseCondition`,
      `src/debug.ts`): "break when count is over 10" / "stop here only when
      x equals y" sets a real `vscode.SourceBreakpoint` with a `condition`
      (spoken comparisons become `>`, `<`, `>=`, `<=`, `===`, `!==`
      expressions; number words become digits), plus "list conditional
      breakpoints" and "remove the condition" (keeps the breakpoint,
      drops the condition). The debug adapter evaluates the condition.
- [x] **Voice GitHub end to end** (`src/githubApi.ts`, `src/github.ts`,
      `src/parser.ts`, `src/commands.ts`, branch `major-github`,
      2026-12-11, not pushed): create a pull request, review it hunk by
      hunk, resolve conflicts and merge — all by voice, all through the
      GitHub REST API. "create a pull request" drafts from the branch's
      commits (title = first commit, body = commit list); "title it …" /
      "describe it as …" edit the draft, and nothing is created until
      "confirm pull request". "review the pull request" / "review pull
      request 12" fetches the PR and its files and walks the patches
      hunk by hunk with the same phrases as local diff review ("next /
      previous hunk", "approve this hunk", "undo this hunk") — approve
      marks a hunk approved, undo marks it as needing changes, and once
      every hunk is decided the review is submitted (APPROVE, or
      REQUEST_CHANGES listing the hunks). "resolve the conflict" walks
      each `<<<<<<<` block ("keep ours / keep theirs / keep both" per
      block) or resolves a whole file at once ("resolve the conflict
      keep ours", "resolve conflict in <file> keep both"); resolved
      files are written back and `git add`ed locally. "merge the pull
      request" checks mergeability first and refuses a conflicted,
      closed or already-merged PR. Auth: token from VS Code
      SecretStorage (`blindCoders.githubToken`, "set GitHub token" —
      password input box, never spoken/logged/stored in a file) or from
      VS Code's built-in GitHub auth session (`vscode.authentication`,
      provider `github`, existing session only, never prompts). No
      token, no live call: every GitHub call path is tested with a
      mocked fetch only (17 pure-client unit tests + 7 e2e checks).
      Still needs a real Windows PC / live mic for the voice path and
      Siddhant's token for any live GitHub call. `npm run verify`
      exits 0 on this branch: 162 unit tests, 78/78 e2e checks.
      Research from 2026-12-10 still applies: unauthenticated reads of
      public PR metadata work but at 60 requests/hour and give metadata
      only, so the feature requires a token; private repos need auth
      for everything.
### Phase 3 — Access stream (branch `p3-access`, 2026-12-10, not pushed yet)

Voice display control, audio cues, Hindi command words and braille
output — all deterministic, no LLM, no network, no API key needed.
`npm run verify` exits 0: 55 unit tests (24 parser + 6 terminal +
12 codegen + 5 voice sample + 5 earcons + 3 cues) and the scripted
simulate-path end-to-end check passes 40/40. 36 commands registered,
1:1 with `package.json`.

- [x] **Voice display control** (`src/display.ts`): "turn on/off high
      contrast" (`workbench.colorTheme` → built-in "Default High
      Contrast"; off restores the previous theme), "make the text
      bigger/smaller" (`editor.fontSize` ±2, clamped 6–72), "turn on/off
      word wrap" (`editor.wordWrap`), "turn on/off screen reader mode"
      (`editor.accessibilitySupport`). All via
      `workspace.getConfiguration` (Global scope), every change
      confirmed aloud with the new value.
- [x] **Audio cues / earcons** (`src/earcons.ts`, `src/cues.ts`,
      `AudioPlayer.playEarcon`): five distinct tones synthesized locally
      as 48 kHz PCM through the existing webview/Web Audio path —
      build passed (ascending chime), test failed (descending tone),
      error found (double beep), command accepted (high blip),
      listening started (medium blip). Wired to the real events in
      `extension.ts`: `tasks.onDidEndTaskProcess` (build exit 0,
      test non-zero exit) and `languages.onDidChangeDiagnostics`
      (error count rising in the active file). A passing test plays
      no cue — there is no "test passed" tone, and reusing the build
      chime would mislabel it. `blindCoders.earconsEnabled`
      (default true) silences all cues.
- [x] **Hindi command words** (`src/parser.ts`, `HINDI_COMMANDS`):
      exact Hindi phrases map to the existing intents — open
      ("फ़ाइल खोलो"), go to line ("लाइन ४२ पर जाओ"), read, save
      ("सहेजो"), run ("चलाओ"), run tests ("टेस्ट चलाओ"), build
      ("बिल्ड करो"), stop ("रुको"), next/previous error ("अगली/पिछली
      गलती"), close, terminal, and the display commands ("हाई कंट्रास्ट
      चालू करो", "टेक्स्ट बड़ा करो"). `parseNumber` accepts Devanagari
      digits (४२) and Hindi number words 1–99 plus सौ/हज़ार
      (बयालीस = 42, एक सौ तेईस = 123). Command words only, not
      translation — translation pairs live separately.
- [x] **Braille display output** (`src/braille.ts`): researched first —
      there is NO VS Code extension API that drives a refreshable
      braille display. Braille displays are driven by the OS screen
      reader (NVDA/JAWS/VoiceOver on Windows/macOS, BRLTTY/Orca on
      Linux), which reads the text VS Code exposes through its
      accessibility tree; an extension cannot send dot patterns to the
      hardware, and this stream does not pretend to. What is real and
      implemented: "read for braille" copies the selection (or current
      line) into a new untitled plain-text document — numbered lines,
      tabs expanded, trailing whitespace trimmed, no decoration — which
      the screen reader can route to the braille display (the same
      reason VS Code's own accessible view is plain text), plus
      "turn on screen reader mode" (`editor.accessibilitySupport`)
      to populate the accessibility tree the screen reader reads from.
- [x] **Live braille display output** (day build 2026-12-11, branch
      `day-braille`, not pushed): `src/brailleCells.ts` translates text
      to Unicode braille cells — Grade 1 UEB, and BANA computer braille
      (the default for code: one cell per ASCII character, capitals via
      the ⠸ shift prefix, so `{}` and `()` can never be confused).
      `src/brailleDisplay.ts` adds the `BrailleDisplay` interface, a
      `BrailleSession` (pan window + cell-to-source routing), and three
      transports: screen reader (the Windows path — Narrator/NVDA/JAWS
      own the hardware), BrlAPI dot frames (Linux), and a HID report
      builder (USB usage page 0x41, one dot byte per cell). "Show
      braille" opens a live braille view of the current line or
      selection; "pan braille forward/back" moves one display-width;
      "route to braille cell N" puts the cursor on that cell's source
      character. Settings: `blindCoders.brailleDisplayWidth` (default
      40), `blindCoders.brailleGrade` (default `computer`). Honest
      limit, unchanged: no extension API drives a display directly,
      and NO live display has been driven — this VM has no braille
      hardware, so the live-display test still needs a real Windows PC
      + a real display (Orbit Reader 20 / Focus 40 / Mantis Q40 class).
      What is verified: formatter, session, HID frame bytes and
      wiring (unit), plus the show/pan/route flow end to end (e2e).
      The BrlAPI and HID transports report unavailable with the exact
      reason when no client/device is attached; they never claim a
      display is connected when none is.

### Sonified code map (branch `major-sonify`, 2026-12-11, not pushed yet)

Hear a file's structure before reading it — deterministic, no LLM,
no network, no API key needed. `npm run verify` exits 0: 160 unit
tests and the scripted simulate-path end-to-end check passes 76/76.
76 commands registered, 1:1 with `package.json`.

- [x] **Deterministic mapping** (`src/sonify.ts`): indent level →
      pitch, 220 Hz (A3) at level 0, one semitone per level, capped at
      level 12 (440 Hz, one octave up) so deep nesting stays
      comfortable. Function boundaries get a long tone (320 ms),
      block-open lines a medium tone (220 ms), block-close lines the
      same length one octave lower, ordinary lines a short tone
      (160 ms), blank lines a short silence (60 ms). One tone per
      source line, synthesized as 48 kHz 16-bit mono PCM — the same
      format and envelope as the earcons.
- [x] **Spoken summary first** (`src/sonifyHandlers.ts`):
      \"what does this file look like\" speaks only the summary, e.g.
      \"auth.js has 2 functions, deepest nesting 2 levels, 50 lines.\"
      \"Play the structure of this file\" / \"sonify this file\" speaks
      the summary, then plays the walkthrough through the existing
      audio path (`AudioPlayer.playSonify`, same webview panel as
      speech and earcons) and remembers the map.
- [x] **Walk the map by voice**: \"next function\" / \"previous
      function\" steps through the file's functions in the active map,
      moving the cursor to each function's line and speaking
      \"Function 1 of 2: login, line 1.\" Both ends stop with a spoken
      \"already at the last/first function\" instead of wrapping. With
      no map yet, the answer is \"say play the structure of this file
      first.\"
- [x] **Honest limit**: the tests assert the exact tone sequence and
      PCM that the audio path is handed; on this Linux VM there is no
      guarantee of audible playback, so hearing the tones for real
      still needs a Windows PC with audio.

### Phase 3 integration (branch `phase-3`, 2026-12-10, not pushed yet)

- Six streams (`p3-understand`, `p3-edit`, `p3-review`, `p3-access`,
   `p3-custom`, `p3-offline`) built in parallel on separate worktrees and
   merged into `phase-3`: 54 stream commits + 5 merge commits, head
   `2868cc2`. All streams built directly (Codex not used — no crashes to
   report). 14 merge conflicts, all resolved keeping both sides; two
   real fixes during integration: a missing `/**` opener on the macros
   doc comment in `commands.ts`, and two command entries in
   `package.json` that lost their opening `{` in the merge.
- Verification (integrator, in `extensions/blind-coders`): `npx tsc
   --noEmit` clean; `npm run verify` exit 0 — unit **137 pass / 0
   fail**, e2e **69 pass / 0 fail**; **68 commands** in `package.json`
   = 68 registered in `extension.ts` (1:1 exact). Clean tree.
- Still needs: live mic/STT/TTS tests with the Gradium key, a real
   Windows/macOS smoke test (offline SAPI/`say` paths untested there),
   and the evening batch push.

### Day build 2026-12-11 — live braille display (branch `day-braille`)

- Built directly, no Codex. `npx tsc --noEmit` clean; `npm run
  test:e2e` **75 pass / 0 fail** (was 71 at the merge; +4 show/pan/
  route checks); unit **161 pass / 1 fail** — the one failure is the
  pre-existing `probeTts finds espeak-ng on this machine` check,
  which fails because espeak-ng is not installed on this Linux VM,
  not because of any braille change. **76 commands** in
  `package.json` = 76 registered in `extension.ts` (1:1 exact).
- Still needs: a real Windows PC + a real refreshable braille display
  to prove the live path end to end (screen-reader routing of the
  live view, and the HID/BrlAPI transports against hardware). Do not
  mark the display work done until that test exists.

### Full Hindi commands (full-day build stream, branch `day-hindi`, 2026-12-11, not pushed yet)

Phase 3 shipped Devanagari command words only. This stream makes the
whole core command set speakable in Hindi, in both scripts:

- [x] **Transliterated (Hinglish) commands** (`src/parser.ts`,
      `HINGLISH_COMMANDS`): every Devanagari phrase has a Roman-script
      twin — "save karo", "file kholo auth", "agli galti", "line
      bayalees par jao" — routing to the same intent as its English
      equivalent. A table-driven test asserts every entry in both maps,
      so the two maps cannot drift apart silently.
- [x] **Full phrase coverage**: beyond the Phase 3 core, the maps now
      cover read selection/file/terminal (incl. whole terminal),
      test results, git status/branch/push, diff review (next/prev/
      approve/undo hunk), debugging (breakpoints, step over/into/out,
      continue, value), outline/explain/usages/error, translation
      start/stop, voice clone, Muse explain, taught commands, and
      sidebar/panel toggles — in both scripts.
- [x] **Parameterized Hindi, both scripts**: open by name ("file
      kholo auth"), go to a line, go to a symbol ("jao function
      auth"), dictate ("likho …" / "type karo …" — checked before
      English "type …" so "type karo hello" dictates "hello", not
      "karo hello"), git commit/checkout ("commit karo fix bug",
      "branch badlo main"), debug value ("count ki value kya hai"),
      find ("auth dhoondho"), select lines ("agli paanch lines
      chuno"). Note: bare "जारी रखो" means debug-continue, mirroring
      English bare "continue" — "पढ़ना जारी रखो" is continue-reading.
- [x] **Transliterated numbers** (`parseNumber` + `HINGLISH_NUMBERS`):
      Roman Hindi number words 1–99 plus सौ/हज़ार as "sau"/"so" and
      "hazaar"/"hazar" ("ek sau taees" = 123, "do hazaar paanch" =
      2005). Keys are vowel-normalized ("aa" → "a", "ee" → "i") and
      the input is normalized the same way, so "bayaalees",
      "bayalees" and "bayalis" all land on 42. ("oo" is not
      collapsed: "do" = 2 must stay "do".)
- Verification (in `extensions/blind-coders`): `tsc` clean;
  unit **146 pass / 1 fail** — the one failure is the pre-existing
  environment test `probeTts finds espeak-ng on this machine`
  (espeak-ng is not installed on this Linux VM; untouched file,
  unrelated to Hindi); e2e **72 pass / 0 fail** (was 71, +1 Hindi
  check driving the real handlers in both scripts). Parser tests
  40/40.
- Still needs: a live mic test with a real Hindi speaker — STT
  spelling varies by speaker and engine, and only hearing real
  transcripts (Devanagari and Roman) proves which phrases the
  recognizer actually returns. The vowel normalization covers the
  common variants, but unlisted spellings still fall to `unknown`.

### Settings / macros sync — local file sync (branch `day-sync`, 2026-12-11)

Say "export my settings" and the extension writes your custom voice
commands (macros) plus your voice settings to a versioned JSON file you
pick; say "import my settings" to read one back. Local file only — no
account, no network, no cloud backend. Implemented in
`src/settingsSync.ts` (pure, no VS Code dependency), wired through
`parser.ts` (`exportSettings` / `importSettings` intents),
`commands.ts` (`exportSettings` / `importSettings`, file pickers and
file IO injectable via `IntentHooks` so the simulated-voice e2e can
drive them), `extension.ts` + `package.json`
(`blindCoders.exportSettings`, `blindCoders.importSettings`).

- File format: `schemaVersion: 1`, `app: "blind-coders"`,
  `exportedAt`, `macros[]`, `settings{}`. The settings that travel are
  the voice settings only: `sourceLanguage`, `targetLanguage`,
  `autoStopOnSilence`, `silenceTimeoutMs`, `voiceId`, `earconsEnabled`,
  `offlineFallback`, `pushToTalkKey`.
- API keys are NEVER in the file: the Gradium, Gemini, Muse and
  GitHub secrets (all SecretStorage) stay on this machine, and import
  ignores any key-like field a hand-edited file claims to carry.
- Import validates the whole file before applying anything: unreadable
  JSON, a missing or newer `schemaVersion`, a file for another app, a
  bad macro (reusing the macro allowlist validation), or a wrong-typed
  setting are all refused with a plain-language spoken error — never a
  crash, never a silent half-import. Unknown extra fields are ignored
  so a newer file with one harmless new field still loads; cancelling
  the file picker cancels cleanly.
- Verification (in `extensions/blind-coders`): `tsc` clean;
  `npm run test:unit` 153 pass / 1 fail (the 1 fail is the pre-existing
  `probeTts finds espeak-ng` environment check — espeak-ng is not
  installed on this Linux VM; it fails identically on base `master`);
  `npm run test:e2e` 74 pass / 0 fail, including 3 new settings-sync
  checks (export→import round-trip, bad/missing/newer-version files,
  picker cancel).
- Still needs: a real Windows smoke test of the save/open dialogs
  (the dialog itself is untestable on this Linux VM — only the
  injectable-IO path is covered by tests).

#### Cloud sync — what a future version would need (NOT built)

File sync is the floor, not the ceiling. A future cloud sync would
need, in order: (1) an account + sign-in (the extension has no account
system today — this is the biggest piece, and it must be the user's
explicit choice, not a silent default); (2) an encrypted store for the
settings blob, so the file's contents are not readable server-side;
(3) a merge rule for two machines editing at once — last-write-wins
per key is simplest, per-macro merge is friendlier but needs conflict
readback by voice; (4) the same never-sync-keys rule carried over
(keys stay per-machine, in SecretStorage / env vars); (5) a spoken
"your settings changed on another machine" notice with a choice to
take them or keep mine. Until then, the file is the sync: export on
one machine, carry the file, import on the other.
## Web preview reader (major feature, branch `major-preview`, 2026-12-11)

Hear the page your code renders. Say "read this page" and the
extension fetches the preview URL and reads its accessibility
structure aloud — landmarks, headings, buttons, links, images with
and without alt text. Example summary: "5 headings, 3 buttons, 2
images missing alt text". Voice navigation after the summary: "read
the headings", "what buttons are there", "read the links", "which
images are missing alt text". A URL can be spoken with the command
("read this page http://localhost:3000", "preview https://example.com/docs");
with no URL, the `blindCoders.previewUrl` setting is used.

Built in `extensions/blind-coders/src/previewReader.ts` (pure, no VS
Code dependency): the page is fetched with plain Node http/https
(redirects followed, 10 s timeout, 2 MB cap) and the HTML is parsed by
a small tag scanner — no headless browser, no live-browser
interaction, no JavaScript execution. Fetch failures are spoken
(unreachable URL, HTTP error, non-HTML response, too big, too many
redirects). A JavaScript-rendered page parses as (nearly) empty HTML
and the summary says so; that path is out of scope by design —
reading JS-rendered pages needs a real Windows PC + a live browser.

Proof: unit tests in `src/test/previewReader.test.ts` (parser against
sample pages, summaries, fetch failures against a local server) and
simulated-voice e2e checks in `test/simulate-e2e.cjs` against a local
HTTP server. Full verification (`npm run verify`: tsc + unit + e2e)
green three times, 2026-12-11: unit 155/155, e2e 75/75, 77 commands.
Still needs a real Windows PC: a live mic test of the spoken
commands, and a live-browser check for JavaScript-rendered pages.

## Phase 4 — VSCodium distribution

- [x] Bundle the extension by default in our own VSCodium build
      (`product.json` / build scripts), custom branding, Blind Coders name.
      Built on branch `p2-winbuild`, merged into `phase-2` (see
      `docs/windows-build.md`): `product.json` branding, `scripts/bundle-extension.sh`
      (compiles the extension with `tsc` and bundles it into the build),
      `.github/workflows/build-windows.yml` + `build-linux.yml`.
- [ ] GitHub Actions builds for Linux / Windows / macOS. Windows
      (`windows-2022`, x64) and Linux workflows exist; the first Windows
      build (run #1, 2026-12-10) passed and produced the
      `blindcoders-windows-x64` artifact (setup .exe, user setup .exe,
      .msi, updates-disabled .msi, .zip, CLI tarball). No `.exe` / `.msi`
      exists on disk anywhere — the first
      Windows run happens after the push to `master`. A Windows installer
      cannot be produced on this Linux VM (Inno Setup / WiX need Windows
      tooling); the local Linux build only validates the pipeline
      (clone → patches → branding → bundling → compile → package), and
      even that is RAM-limited on this VM (esbuild died 3 times; the
      runner uses `--max-old-space-size=2048` + `fakeroot`; needs
      `libkrb5-dev` etc. — see `docs/windows-build.md`).
- [ ] One-click installer story: download, open, speak. Blocked on the
      first successful Actions run + a smoke test of the `.exe` on a
      real Windows machine. Do not share installer links until that run
      succeeds. Icons are the Blind Coders set now (dark tile, gold
      braille-dot "B", branch `day-icons`): SVG sources in `icons/stable/`,
      generated PNGs/`.ico`/installer bitmaps under
      `src/stable/resources/win32/` +
      `build/windows/msi/resources/stable/` — binaries need a browser
      upload, they cannot go through the snapshot push.
      Live mic capture on Windows needs SoX installed until a native
      Windows mic path lands.

### Windows smoke test (`.github/workflows/smoke-test-windows.yml`)

- Triggers: `workflow_dispatch` and push to `master`. Runs on
  `windows-latest`, ~30 min timeout. No checkout, no third-party
  actions — it uses only the `gh` CLI (available in Actions) and
  PowerShell, so there is nothing to pin and nothing to float.
- What it does, in order:
  1. Finds the latest successful run of `Build - Windows installer`
     (`build-windows.yml`) on `master` (`gh run list --status success`)
     and fails clearly if none exists.
  2. Downloads that run's `blindcoders-windows-x64` artifact
     (`gh run download --name blindcoders-windows-x64`).
  3. Verifies all six expected assets are present, exactly one each,
     using wildcards (version numbers change):
     `BlindCodersSetup-x64-*.exe`, `BlindCodersUserSetup-x64-*.exe`,
     `BlindCoders-x64-*.msi`, `BlindCoders-x64-updates-disabled-*.msi`,
     `BlindCoders-win32-x64-*.zip`, `blindcoders-cli-win32-x64-*.tar.gz`.
  4. Installs the `.msi` silently (`msiexec /i <msi> /qn /norestart`,
     exit 0 or 3010 passes; anything else fails and prints the tail of
     `install.log`).
  5. Verifies the installed editor exists at
     `%ProgramFiles%\Blind Coders\BlindCoders.exe` and that the bundled
     extension files are inside the installed app:
     `resources\app\extensions\blind-coders\package.json` and
     `resources\app\extensions\blind-coders\out\extension.js`.
  6. Launches the editor, waits ~30 s, and fails if the process has
     exited; the process is stopped again at the end of the step.
- Permissions: `contents: read` + `actions: read` (the token needs
  `actions: read` to download another workflow run's artifact).
  Step outputs are passed via `env:` (not inline `${{ }}` in `run:`
  blocks) so zizmor's template-injection audit stays clean.
- Validation on this VM: YAML parses, `actionlint` 1.7.7 clean,
  `zizmor` 1.10.0 clean (0 findings, same as `build-windows.yml`).
- Limits — NOT yet proven: the workflow file cannot be pushed via the
  GitHub API (GitHub Apps get 403 on `.github/workflows`), so it must
  reach `master` by browser upload, and it can only be proven by a
  real Actions run after that. It also does not test voice: no mic on a
  GitHub runner, so mic/STT/TTS/S2S and the voice clone still need a
  real Windows PC.

## Open questions

- Exact S2S use: which translation pair first (e.g. Hindi → English)?
   Decided for P2 UX: default pair is Hindi → English, changeable per
   session by saying "translate to <language>".
- Target language / voice defaults.
- Push-to-talk vs always-listening as the default mode.
- Mic capture approach if `node-record-lpcm16` proves too laggy.
- Which screen-reader behaviours to prioritise first (NVDA? VoiceOver?
   Orca?) — blind users already use these; Blind Coders should complement,
   not replace, them.
