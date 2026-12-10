# Blind Coders — Build Plan

## Vision

An IDE a blind developer can fully drive by voice: **speak code, hear
code.** Navigate files, write and edit code, hear diagnostics, run and debug
— without ever needing to see the screen. Built on VSCodium (open-source
VS Code) with Gradium speech-to-speech as the voice layer.

## Status

Phase 1 complete (branch `voice-mvp`, pushed). Phase 2 complete and
merged into branch `phase-2` (2026-12-10, not pushed yet): all five
streams merged — terminal read-aloud (`p2-terminal`), dictate real code
(`p2-codegen`), voice debugging + git by voice (`p2-debug-git`), UX
(`p2-ux`), Windows build (`p2-winbuild`). `npm run verify` exits 0:
43 unit tests pass (20 parser + 6 terminal + 12 codegen + 5 voice
sample) and the scripted simulate-path end-to-end check passes 33/33.
Phase 3 stream `p3-offline` (2026-12-10, not pushed) adds a real
on-device fallback — see "Offline voice fallback" below — and brings the
totals to 58 unit tests (43 + 15 offline voice) and 36/36 e2e checks.
Live voice still needs a Gradium API key (not in the repo — see
`docs/architecture.md`); the voice-clone SDK call also needs a real
voice sample from Siddhant. The Windows installer itself does not exist
yet — `build-windows.yml` has never run on GitHub Actions.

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
- The defaults are `blindCoders.museModel` = `muse-spark-1.3` and
   `blindCoders.museBaseUrl` = `https://api.meta.ai/v1`. The base URL is a
   user setting, and Muse sends the key and excerpt to that HTTPS endpoint.
   Without a key, both commands say that Muse needs one and read the existing
   local explanation. A live request and audible readback still need a real
   Meta Model API key for end-to-end verification.

### Review by voice (built on branch `p3-review`, 2026-12-10)

- [x] **Structured test readback** (`src/testResults.ts`, `src/commands.ts`):
      "which tests failed and why?" parses the captured terminal output
      (jest `FAIL` / `✓` / `✕` / `●` / `Tests:` lines, mocha `✔` / `✗` /
      `N passing|failing|pending` / numbered failure blocks) into a spoken
      summary — counts, failing test names, first assertion reason and
      file:line per failure — instead of a raw terminal dump. Says so when
      no test output is in the buffer.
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
- [ ] **PR review — RESEARCH ONLY, not built.** No fake feature was
      shipped, because the GitHub API needs a token the extension does
      not have. Verified 2026-12-10 what is genuinely possible without
      auth, and what a real implementation would need:

      What works today with no auth (all verified against public repos):
      - `git ls-remote <repo> 'refs/pull/*/head'` lists PR head refs.
      - `git fetch <repo> pull/<N>/head` fetches a public PR's head
         commit — the PR's changes can then be reviewed locally with the
         diff-review flow above (`git diff <base>...FETCH_HEAD`).
      - Unauthenticated GitHub REST reads of public PR metadata
         (`GET /repos/{owner}/{repo}/pulls`) return 200, but at the
         unauthenticated rate limit of 60 requests/hour — too fragile to
         build a review flow on, and it gives metadata only, not a
         reviewable diff or a way to comment/approve.

      What a real PR review feature needs (none of it exists yet):
      - A GitHub token — via `gh auth login` (`gh` CLI is installed at
         `/usr/bin/gh` but is not logged in, verified 2026-12-10), or via
         VS Code's built-in GitHub auth (`vscode.authentication` provider
         `github`, which asks the user to sign in once and hands the
         extension a session token), or a `blindCoders.githubToken`
         setting. No token value may ever be hard-coded or committed.
      - With a token: REST `GET /repos/{owner}/{repo}/pulls/{N}` +
         `/pulls/{N}/files` for the diff, `/pulls/{N}/reviews` for
         reviews, `POST /pulls/{N}/reviews` to approve/request changes,
         and `POST /pulls/{N}/comments` for line comments.
      - Private repos need auth for everything, including the git fetch
         above. Do not implement PR review until one of the token paths
         is chosen and the user has authorised it.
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

## Phase 4 — VSCodium distribution

- [x] Bundle the extension by default in our own VSCodium build
      (`product.json` / build scripts), custom branding, Blind Coders name.
      Built on branch `p2-winbuild`, merged into `phase-2` (see
      `docs/windows-build.md`): `product.json` branding, `scripts/bundle-extension.sh`
      (compiles the extension with `tsc` and bundles it into the build),
      `.github/workflows/build-windows.yml` + `build-linux.yml`.
- [ ] GitHub Actions builds for Linux / Windows / macOS. Windows
      (`windows-2022`, x64) and Linux workflows exist; **neither has run
      yet**. No `.exe` / `.msi` exists on disk anywhere — the first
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
      succeeds. Icons are still VSCodium's; no Blind Coders icon yet.
      Live mic capture on Windows needs SoX installed until a native
      Windows mic path lands.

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
