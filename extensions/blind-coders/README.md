# Blind Coders — VS Code extension

Voice-first coding for blind and low-vision developers, powered by
[Gradium](https://gradium.ai) speech-to-speech.

## What it does (MVP)

- **Push-to-talk** (`Ctrl+Alt+Space`) — speak a command, the editor obeys.
   If you press it and say nothing for ~2.5 s, listening stops by itself
   (VAD silence auto-stop — the hold-to-talk equivalent; true hold-to-talk
   is impossible with VS Code keybindings, see `docs/PLAN.md`).
- **Voice commands** — open a file by name, go to a line, read the current
   line / selection / problems aloud.
- **Terminal read-aloud** — "read the terminal" speaks new output since
   the last read (long output is summarized with a count and last line;
   "read it all" hears everything), and a finished terminal command is
   auto-announced with a one-line summary and exit code.
- **Chunked long-file reading** — "read file" reads from the top in
   ~40-line chunks; "continue reading" / "keep reading" speaks the next
   chunk, and the end of the file is announced before restarting.
- **Spoken readback** — Gradium TTS reads code, diagnostics and status back
   to you, so you can code without looking at the screen.
- **Speech-to-speech** — speak in your language, hear the translated voice
   back. Say "translate to hindi" (or any supported language) to pick the
   pair for one session; the default pair is Hindi → English.
- **Dictate code** — say what you want in plain words ("make a function
   called login that takes username and password") and the editor writes
   the code at the cursor, reads it back, and leaves the cursor inside
   the body so you can keep going. JavaScript/TypeScript first, Python
   second, detected from the active file. Template-based and deterministic
   — no LLM, no network, no API key needed for this feature.

## Dictate code — supported phrases

| Say | JavaScript / TypeScript | Python |
|---|---|---|
| make a function called login that takes username and password | `function login(username, password) { … }` | `def login(username, password): pass` |
| create a variable called count set to zero | `const count = 0;` | `count = 0` |
| add an if statement checking user is logged in | `if (user.isLoggedIn) { … }` | `if user.is_logged_in: pass` |
| add a for loop over users | `for (const user of users) { … }` | `for user in users: pass` |
| add a for loop from 0 to 10 | `for (let i = 0; i < 10; i++) { … }` | `for i in range(0, 10): pass` |
| add a console log saying hello | `console.log("hello");` | `print("hello")` |
| add a comment saying fix this later | `// fix this later` | `# fix this later` |
| create a class called user | `class User { … }` | `class User: pass` |
| return user | `return user;` | `return user` |

Also understood: "set to" with strings (`"hello"`), true/false and
numbers; conditions such as "is empty", "equals five", "is greater than
five"; "log the value of count"; "class … that extends …" and "with a
constructor"; "while" loops. Indentation follows the current line and
the editor's tab/space settings. A phrase the generator cannot turn
into code is dictated verbatim instead — nothing is ever inserted as
guessed-at code.
- **Voice debugging** — set / remove / list breakpoints, start debugging
   (uses your launch.json, or generates a Node / Python config for the
   active file), step over / into / out, continue, ask "what is the value
   of <variable>", stop debugging.
- **Git by voice** — "what changed" (status), "what branch am I on",
   "commit this with message …" (stages all first), "push", "switch to
   branch …" (only if the branch already exists — never creates one).
   Debugging and git need no Gradium key: they work with no key at all.
   Git prefers the built-in git extension API and falls back to the `git`
   command-line tool in the workspace folder.

## Voice commands (debugging and git)

| Say | Does |
|---|---|
| set a breakpoint on this line / add breakpoint here | Breakpoint at the cursor line |
| remove breakpoint / clear breakpoint | Remove the breakpoint on the cursor line |
| list breakpoints | Speak the count and lines |
| start debugging | Launch config, or a generated Node / Python one |
| step over / step into / step out | Step the active debug session |
| continue | Resume the paused session |
| what is the value of \<variable\> | Evaluate it in the active session and speak it |
| stop debugging | Stop the active session |
| what changed / git status | Changed-file count + names (first 5) + branch |
| commit this with message \<msg\> | Stage all + commit |
| push | Push to the current upstream |
| switch to branch \<name\> / checkout branch \<name\> | Switch, only if the branch exists |
| what branch am I on | Speak the current branch |

Note: transcripts are lower-cased by the parser, so spoken commit
messages lose their original capitalisation.
- **Voice sidebar** — the Blind Coders activity-bar view shows the live
   transcript, listening/translating status, the active translation pair,
   and the last 10 commands with their results.
- **Voice clone** — say "clone my voice", pick a ~10 s recording, and
   readback uses your own voice from then on.
- **Voice display control** — "turn on high contrast" (built-in
   high-contrast theme; turning it off restores your previous theme),
   "make the text bigger/smaller" (font size ±2, clamped 6–72), "turn on
   word wrap", "turn on screen reader mode". Every change is confirmed
   aloud with the new value.
- **Audio cues (earcons)** — short tones generated locally, no key or
   network: an ascending chime when a build task passes, a descending
   tone when a test task fails, a double beep when new errors appear in
   the active file, a blip for an accepted command and one for listening
   start. A passing test plays no cue (there is no "test passed" tone,
   and reusing the build chime would mislabel it). Silence them all with
   `blindCoders.earconsEnabled: false`.
- **Hindi command words** — the core commands work in Hindi too:
   "फ़ाइल खोलो auth", "लाइन ४२ पर जाओ", "सहेजो", "चलाओ", "रुको",
   "अगली गलती", "टेस्ट चलाओ", and the display commands ("हाई कंट्रास्ट
   चालू करो", "टेक्स्ट बड़ा करो"). Devanagari digits and Hindi number
   words (बयालीस = 42) work for line numbers. Command words only — this
   is not translation; translation pairs are separate (see above).
- **Read for braille** — "read for braille" copies the selection (or the
   current line) into a new plain-text document with numbered lines and
   no decoration, which your screen reader can send to a refreshable
   braille display. Honest limit: no VS Code extension API can drive a
   braille display directly — the OS screen reader (NVDA/JAWS/VoiceOver/
   BRLTTY) owns the hardware; what the extension can do is give it clean
   text and turn on `editor.accessibilitySupport` (see `docs/PLAN.md`).

## Custom voice commands (macros)

Teach the extension your own phrases. Say "teach me a command" and it
asks for the phrase, then for the steps one at a time ("list actions"
hears what it knows, "done" saves it), or teach in one utterance:
"when I say ship it, do commit with message tidy up then push". Say
"what are my commands?" to hear them all, and "forget my command ship
it" to remove one. Speaking a taught phrase runs its steps in order
with spoken progress ("ship it: committing… pushing… done").

Macros are stored in the `blindCoders.macros` setting, so they can also
be edited as JSON without voice:

```json
"blindCoders.macros": [
   {
      "phrase": "ship it",
      "actions": [
      { "command": "blindCoders.gitCommit", "args": { "message": "tidy up" } },
      { "command": "blindCoders.gitPush" }
      ]
   },
   { "phrase": "open my notes", "actions": [
      { "command": "blindCoders.openFile", "args": { "name": "notes.md" } }
   ] }
]
```

Guardrails: a macro is at most 10 steps, and each step must be an
existing command (a `blindCoders.*` command or a safe built-in such as
`workbench.action.files.save` or `workbench.action.terminal.sendSequence`
with fixed text) — no arbitrary shell execution, no eval, no network.
A phrase that already means a built-in command ("save", "open file
auth") cannot be taught, so macros never shadow built-ins. Macros are
deterministic and need no API key.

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
| `blindCoders.sourceLanguage` | `"auto"` | Language you speak (STT input); `"auto"` detects it |
| `blindCoders.targetLanguage` | `"en"` | Target language for S2S translation |
| `blindCoders.voiceId` | `""` | Gradium voice UID for readback (default voice if empty) |
| `blindCoders.autoStopOnSilence` | `true` | Auto-stop listening after silence (hold-to-talk equivalent) |
| `blindCoders.silenceTimeoutMs` | `2500` | Silence in ms before auto-stop fires |
| `blindCoders.earconsEnabled` | `true` | Play earcon tones for build passed / test failed / new errors / accepted command / listening start |
| `blindCoders.pushToTalkKey` | `"ctrl+alt+space"` | Informational; rebind in Keyboard Shortcuts |
| `blindCoders.macros` | `[]` | Your custom voice commands: `{ phrase, actions[] }` (see above) |

## Development

```bash
cd extensions/blind-coders
npm install
npm run compile
```

Press `F5` in VS Code / VSCodium to launch an Extension Development Host.
