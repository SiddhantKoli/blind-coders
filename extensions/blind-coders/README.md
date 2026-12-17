# Blind Coders — VS Code extension

Voice-first coding for blind and low-vision developers, powered by
[Gradium](https://gradium.ai) speech-to-speech.

## Start here

On first run the extension speaks a short welcome once — which key to
press, and which API keys are optional (all of them are). Replay it
any time by pressing **1 and 2 together** in the Voice sidebar,
saying **"getting started"**, or running **Blind Coders:
Welcome / Getting Started**. There are 564 commands in the Command
Palette, but you do not need to memorise them:

1. Press `Ctrl+Alt+Space` (`Cmd+Alt+Space` on macOS) and say a command.
   In the Blind Coders Voice sidebar you can instead **hold Space to
   talk and release to stop**, or **double-tap Space** to hear
   where you are — file, line and function breadcrumb (Space still
   types normally in the editor). The sidebar also has a
   **Where am I** button.
2. Say **"help"** to hear the topics (reading, errors, editing, folding, finding and replacing text, files and folders, bookmarks, notes, running, git
   and GitHub, debugging, AI explanations, building apps, display and
   braille, packages and scripts, settings, comments and TODOs,
   tabs and splits, voice, snippets, multiple cursors, guided
   tutorial), then **"help with git"** (or any topic) for example
   phrases. Every phrase help advertises is a phrase the parser really
   understands. An unrecognised command also points you at help, and
   **Blind Coders: Help — What Can I Say?** in the Command Palette
   speaks the same overview.
3. Try **"read this line"**, **"open file"** plus a name, or
   **"what changed"**.
4. New to voice coding? Say **"start tutorial"** for the guided
   tutorial: nine short spoken lessons — talking (hold Space,
   double-tap Space for where am i), light mode/large text, getting
   help, where am i, open/read/edit, bookmarks, errors, git, and
   Hindi/stopping — each ending in a practice prompt, one
   real phrase to say out loud. Saying that phrase (in English or
   Hindi) marks the practice done; **"next lesson"** and **"previous
   lesson"** move at your pace, **"repeat lesson"** replays the
   current lesson, **"tutorial practice"** repeats just the practice
   prompt, and **"tutorial progress"** says where you are. Progress
   is saved per user (not per workspace), so closing the editor
   mid-way and saying **"start tutorial"** again resumes the lesson
   you were on; **"restart tutorial"** clears it and starts over.
   Hindi works too: "ट्यूटोरियल शुरू करो", "अगला पाठ", "पिछला लेसन",
   "अभ्यास बताओ", "ट्यूटोरियल की प्रगति" (or Hinglish: "tutorial shuru
   karo", "agla lesson", "practice batao"). The same seven commands
   are in the Command Palette (**Blind Coders: Start Guided
   Tutorial**, **Next/Previous/Repeat Tutorial Lesson**, **Tutorial
   Practice Prompt**, **Tutorial Progress**, **Restart Guided
   Tutorial**; 564 commands in total), and "help with tutorial"
   speaks the phrases.

No key is needed to start: with no Gradium key, readback uses the
built-in OS voice and commands run on-device after the one-time
offline download (see "Offline voice"). For AI explanations a free
Gemini key is enough (see "Spoken AI explanations"). If routine
confirmations talk too much, set `blindCoders.verbosity` to `"brief"`
— the listening prompt, unknown-command reply and read-file footer get
shorter; help and error explanations are unchanged. Long readback is
spoken in short sequential utterances, so a whole file chunk cannot be
cut off by a text-to-speech time limit.

## What it does (MVP)

- **Push-to-talk** (`Ctrl+Alt+Space`) — speak a command, the editor obeys.
   If you press it and say nothing for ~2.5 s, listening stops by itself
   (VAD silence auto-stop). In the Voice sidebar, **hold Space to talk,
   release to stop** — true hold-to-talk, scoped to that view so editor
   typing is untouched. **Double-tap Space** in the sidebar (or
   the **Where am I** button) speaks file, line and function
   breadcrumb — one big key, no function key to hunt for.
- **Speech never overlaps** — confirmations, readback and announcements
   queue one at a time instead of talking over each other. A failed
   terminal command (or a dead mic) is an error: it cuts in ahead of
   readback instead of waiting behind it. Say **"stop speaking"**
   ("be quiet", "चुप करो") or run **Blind Coders: Stop Speaking** to
   silence current + queued speech while staying in listening mode;
   pressing push-to-talk while Blind Coders is speaking also cuts the
   speech off first (barge-in), so you never talk over a readback.
- **Voice commands** — open a file by name, go to a line, read the current
   line / selection / problems aloud.
- **Error navigation** — "list errors" reads this file's problems in
   line order with honest severity counts (information notes and hints
   are never called warnings), capped at ten with the remainder
   counted; "list errors in the workspace" does the same across every
   file VS Code has diagnostics for, naming each file. "Next error" /
   "previous error" jump from where the cursor actually is — move by
   hand first and they still mean the next one after you — wrapping
   around with the wrap announced, and "first error" / "last error"
   jump to the ends. Each landing speaks "Problem 2 of 5", severity,
   line and column, and the source/code when the language server gave
   one. "Explain this error" explains the diagnostic at the cursor
   deterministically and offline; if the cursor is not on one, the
   nearest is explained and labelled as nearest, never passed off as
   the current one, and when the built-in guide has no entry it offers
   the opt-in AI version, "explain this error with AI" (needs a Gemini
   or Muse key; without one it falls back to the offline explanation).
   Hindi too: "गलतियों की सूची" / "galtiyon ki soochi", "पूरे
   प्रोजेक्ट की गलतियाँ बताओ" / "poore project ki galtiyan batao",
   "अगली गलती" / "agli galti", "पिछली गलती" / "pichli galti",
   "पहली गलती" / "pehli galti", "आखिरी गलती" / "aakhiri galti",
   "वर्तमान गलती समझाओ" / "vartaman galti samjhao", "एआई से इस एरर
   को समझाओ" / "ai se is error ko samjhao". Also in the Command
   Palette as **Blind Coders: List Errors in This File**, **List
   Errors in Workspace**, **Go to Next/Previous/First/Last Error**,
   and under "help with errors".
- **Where am I + spell-check** — "where am I" speaks the breadcrumb a
   sighted user glances at: file (workspace-relative), the enclosing
   class/function chain, line and column, indent level, unsaved-changes
   state, and errors — this line's first, then the file total. "Spell
   this word" spells the word at the cursor (or the selection)
   character by character with capitals announced, so `authToken` and
   `auth_token` sound different; "read character by character" does
   the same for the selection or the whole line, punctuation and
   spaces named. "What is selected" states the selection's size and
   line span before its text (long selections are previewed, not
   dumped), or says nothing is selected and names the cursor word.
   Hindi too: "मैं कहाँ हूँ" / "main kahan hoon", "इस शब्द की वर्तनी
   बताओ" / "is shabd ki vartani batao", "अक्षर अक्षर पढ़ो" / "akshar
   akshar padho", "क्या चुना है" / "kya chuna hai". Also in the
   Command Palette as **Blind Coders: Where Am I (Breadcrumb)**,
   **Spell Current Word**, **Read Character by Character** and
   **What Is Selected**, and usable as macro steps.
- **Terminal read-aloud** — "read the terminal" speaks new output since
   the last read (long output is summarized with a count and last line;
   "read it all" hears everything), and a finished terminal command is
   auto-announced with a one-line summary and exit code.
- **Terminal by voice** — "run command npm test" (or "run npm run dev
   in terminal", "टर्मिनल में npm test चलाओ" / "terminal mein npm test
   chalao") types the command into the active terminal and speaks it
   back; "list terminals" numbers the open terminals and marks the
   active one ("टर्मिनलों की सूची" / "terminalon ki soochi"); "read
   last terminal output" speaks the last ten captured lines even if
   already read ("आखिरी आउटपुट क्या था" / "aakhiri output kya tha");
   "kill terminal", "kill terminal 2" or "kill the powershell
   terminal" ("टर्मिनल बंद करो" / "terminal band karo") closes one —
   always after a spoken yes naming the exact terminal, and an
   ambiguous name is refused, never guessed. Safety: every spoken
   command is classified first. A denylist is refused outright — no
   yes can run `rm -rf /` or `~`, `del /s /q C:\`, `format`, `mkfs`,
   `dd` to a device, `shutdown`/`reboot`, a fork bomb, a download
   piped into a shell, or encoded PowerShell, including hiding behind
   `&&`, `sudo` or `bash -c`. Destructive commands (`rm` a file or
   folder, `git reset --hard`, force push, `kill`, moves, truncating
   `>` redirects, uninstalls, anything under `sudo`) are read back
   with the reason and run only after you say yes ("हाँ चलाओ" /
   "haan chalao"); the proposal expires after two minutes. Safe
   commands run at once. This is a guardrail against mishearing, not
   a sandbox — aliases and scripts can still do anything, and spoken
   commands are lowercased by transcript normalization, so use the
   Command Palette form (**Blind Coders: Run a Command in the
   Terminal**) when case matters. The same eight commands are in the
   Command Palette, and "help with terminal" lists the phrases.
- **Structured test readback** — "which tests failed and why?" parses the
   captured terminal output instead of dumping it: pass/fail/skip counts,
   failing test names, and the first failure reason with file and line
   per failure. Works with jest, mocha, pytest, `go test`, and
   `cargo test`. Run `go test -v` for full pass counts — without `-v`,
   go prints no per-test PASS lines, so passing tests are invisible to
   the parser and the spoken count only covers reported tests.
- **Test runner by voice** — "run tests in this file", "run tests in
   auth.test.js" (a partial name prefers the test file over the source
   file; an ambiguous or missing name runs nothing and says so), "run
   the test named login rejects a bad password" (optionally "…in file
   src/auth.test.js"), "rerun the failed tests" (the failures from the
   last captured run, up to five), and "test summary history" (the
   last ten runs with pass/fail counts and failing names, remembered
   across reloads). Hindi works too: "इस फ़ाइल में टेस्ट चलाओ" / "is
   file mein test chalao", "auth फ़ाइल में टेस्ट चलाओ", "login नाम का
   टेस्ट चलाओ" / "login naam ka test chalao", "फेल हुए टेस्ट फिर
   चलाओ" / "fail hue test phir chalao", "टेस्ट इतिहास बताओ" / "test
   history batao". The runner is identified from the project itself —
   a jest/vitest/mocha/`node --test` script or dependency, pytest /
   `go.mod` / `Cargo.toml` markers, or the file's own language — and
   a known runner's scoped command runs at once, spoken back exactly.
   Safety: when the runner cannot be identified (an opaque `npm test`
   script that may ignore a file/name filter, no pytest configuration,
   go/cargo that cannot scope to one file), the command is only a
   proposal — the exact command and the reason are read back, nothing
   is typed into the terminal, and it runs only after you say yes
   ("हाँ टेस्ट चलाओ" / "haan test chalao"; the proposal expires after
   two minutes, and denylisted commands are refused outright). Spoken
   names and failure names read back from terminal output are always
   shell-quoted, never interpolated raw. The same six commands are in
   the Command Palette, and "help with running" lists the phrases.
- **Test coverage reader** — "what is the test coverage" (or "read
   coverage") finds a coverage report already in the workspace —
   `coverage/coverage-summary.json` or `coverage-final.json`
   (istanbul/jest/vitest), `lcov.info`, or cobertura XML — and speaks
   total lines, statements, functions and branches percent, the
   worst-covered files, and how many files sit at 100 percent.
   "Coverage of this file" gives the open file's numbers, and "which
   files have no coverage" names the zero-coverage files (capped,
   with the remainder counted). Hindi works too: "coverage kitna
   hai", "is file ka coverage batao", "kaunsi files ka coverage nahi
   hai" (also "कवरेज बताओ"). It only ever reads an existing report —
   it never runs tests or generates coverage; with no report it says
   so and hints how to generate one (jest/vitest `--coverage`,
   pytest-cov, `go test -coverprofile`), and a malformed report is
   named as unreadable, never guessed at. The same three commands are
   in the Command Palette (**Blind Coders: Read Test Coverage
   Aloud**, **Coverage of This File Aloud**, **Files With No
   Coverage Aloud**; 564 commands in total), and "help with coverage"
   lists the phrases.
- **Test-gap finder by voice** — "which files have no tests"
  (or "find test gaps") lists the workspace files bounded
  (at most 5000 paths, dependency and build folders
  skipped, secret-looking names never counted or spoken)
  and matches source files to test files by name only:
  `foo.ts` with `foo.test.ts`, `foo.py` with `test_foo.py`,
  `foo.go` with `foo_test.go`, `Foo.java` with
  `FooTest.java`, and anything under `tests/`, `__tests__/`
  or `spec/`. It speaks how many source files have no
  matching test, naming them shallower paths first, then
  longer names (capped, remainder counted), with a
  per-folder summary. "How much of this project has tests"
  gives the tested count and percent, and "are there
  orphan tests" names test files matching no source file.
  It is name matching only — no contents are read and
  coverage is not measured, so a matched test may test
  nothing and an unmatched file may be covered by an
  integration test; for real coverage ask "what is the
  test coverage". Hindi too: "kaunsi files ke tests nahi
  hain", "test gaps batao", "kitni files ke tests hain",
  "orphan tests hain kya", "कौनसी फ़ाइलों के tests नहीं
  हैं" — answers in Devanagari. The same three commands are
  in the Command Palette (**Blind Coders: Which Files Have
  No Tests Aloud**, **How Much of This Project Has Tests
  Aloud**, **Are There Orphan Tests Aloud**; 564 commands
  in total), and "help with test gaps" (or "help with
  orphan tests" / "help with running") reaches the running
  and testing topic.
- **Test-names outline by voice** — "what tests are in this
  file" (or "outline the tests here") reads the open file's
  test names and speaks them as a nested outline: suites
  with their cases inside, so you can hear what a test file
  actually tests without reading the code. It understands
  TypeScript/JavaScript `describe`/`context`/`it`/`test`
  (including Playwright `test.describe`, `.each` tables and
  `xdescribe`/`fit` spellings), Python `class Test*` with
  `def test_*` and pytest skip/xfail marks, Go `func TestX`
  with `t.Run` subtests, and Rust `#[test]` functions.
  Skipped, focused (`.only`), todo and expected-to-fail
  tests are flagged in place — a skipped suite's cases
  count as skipped — duplicate test names are called out,
  and a focused test gets a loud warning, because in CI
  only that test runs and the rest are silently skipped.
  "How many tests are in this file" gives the counts, and
  "any skipped or focused tests here" names just the
  flagged tests. The outline is capped (fifteen suites,
  thirty cases) with the remainder counted. It is a
  heuristic text scan, never a test run: names generated
  at runtime are invisible to it and are not invented, and
  secret-looking fragments in a test name are redacted
  before speaking. Hindi too: "is file mein kaun se tests
  hain", "is file mein kitne tests hain", "koi skipped ya
  focused test hai kya", "इस file में कौन से tests हैं" —
  answers in Devanagari. The same three commands are in
  the Command Palette (**Blind Coders: What Tests Are in
  This File Aloud**, **How Many Tests Are in This File
  Aloud**, **Any Skipped or Focused Tests Here Aloud**;
  564 commands in total), and "help with test names" (or
  "help with test outline" / "help with running") reaches
  the running and testing topic.
- **What's new by voice** — "what's new" (or "what new features
  are there") tours the newest capabilities grouped by area —
  testing, git, reading code, errors, config files, planning —
  each with a plain-language one-liner and the exact phrase to
  try, capped with the remaining areas named honestly instead
  of dumped in one utterance. "What can you do that is new for
  testing" speaks one whole area (an unknown area is answered
  with the honest list of areas), and "surprise me with a
  command" picks one capability deterministically by day of
  year, so it is stable within a day and rotates daily. Every
  example phrase in the tour is run through the real parser in
  the unit tests, so it can never advertise a dead phrase. The
  changelog reader keeps "what's new in the latest version",
  help keeps "what can you do", and the tutorial keeps its
  phrases. Hindi too: "kya naya hai", "testing ke liye kya naya
  hai", "koi surprise command batao", "क्या नया है" — answers in
  Devanagari, example phrases verbatim. The same three commands
  are in the Command Palette (**Blind Coders: What's New
  Aloud**, **What Can You Do That Is New for an Area Aloud**,
  **Surprise Me With a Command Aloud**; 564 commands in total),
  and "help with whats new" (or "help with new features" /
  "help with voice") reaches the voice topic.
- **Test-results triage reader** — "explain these test results"
   (or "how did the tests do") reads a results file that already
   exists on disk — the open file when it is one, otherwise common
   workspace locations (`test-results.xml`, `junit.xml`,
   `test-results.json`, and the same names under `reports/` or
   `test-results/`; a bounded list, never a recursive crawl) — and
   speaks the triage: totals passed, failed, error and skipped,
   failures grouped by file or class (capped), the first failure's
   first line (length-capped, with password/token/key assignments,
   bearer tokens, credential URLs and long opaque blobs redacted),
   and the slowest tests. "What tests failed in the results file"
   names the failures with their first-line reasons (capped, the
   rest counted), and "what were the slowest tests" ranks by
   recorded duration. It reads JUnit XML and JSON results
   (vitest/jest-style, or a simple list of tests); an unrecognized
   JSON shape is named as such, a malformed file is named
   unreadable, and a file over 1 MB is refused. Hindi works too:
   "test results samjhao", "results file mein kaun se tests fail
   hue", "sabse slow tests batao" (also "टेस्ट रिज़ल्ट समझाओ"),
   answered in Devanagari. It never runs tests — with no results
   file it says where it looked. The bare "which tests failed"
   still reads the captured terminal output. The same three
   commands are in the Command Palette (**Blind Coders: Explain
   These Test Results Aloud**, **What Tests Failed in the Results
   File Aloud**, **Slowest Tests in the Results File Aloud**; 564 commands in total), and "help with test results file" lists
   the phrases.
- **Gitignore checker** — "is this file ignored", "is .env ignored"
   (or "is dot env ignored") and "would node modules be committed"
   ask real git (`git check-ignore`) and speak yes or no with the
   matching pattern, source file and line; a file that is already
   tracked gets a warning, because ignore rules cannot protect it.
   "What does gitignore cover" (or "list ignore patterns") groups
   the workspace .gitignore patterns — dependencies, env and
   secrets, build output, logs, OS files and more, capped per
   group. "Is anything secret tracked" checks tracked file names
   against secret-path rules (.env, private keys, credentials
   files) and names what it finds, capped — contents are never
   read. Hindi works too: "kya .env ignored hai", "gitignore mein
   kya hai", "kya koi secret tracked hai". When git cannot answer
   (no repository, git missing), a built-in pattern matcher gives
   an answer that is always labelled an estimate. It never edits
   .gitignore. The same three commands are in the Command Palette
   (**Blind Coders: Is This File Ignored Aloud**, **What Gitignore
   Covers Aloud**, **Check Tracked Secrets Aloud**; 564 commands
   in total), and "help with gitignore" lists the phrases.
- **Gitattributes reader by voice** — "how does git treat this
   file" (or "what attributes does this file have") reads every
   `.gitattributes` beside the open file up to the workspace
   root — deeper files win per attribute, later lines win
   within a file, and `.git/info/attributes` overrides them all,
   exactly as git does — and speaks the effective attributes
   with their pattern, source file and line: text/binary (binary
   is named as the macro for `-diff -merge -text`), eol,
   working-tree-encoding, diff/merge/filter drivers (filter=lfs
   is named as Git LFS), export-subst/export-ignore, linguist
   overrides, and custom attributes named as custom. Set, unset,
   value and unspecified (`!attr`) are kept distinct, a pattern
   matching a parent directory is said not to apply to the files
   inside, and malformed lines (including `!pattern` negation,
   which gitattributes forbids) are warned about by number.
   "Explain the gitattributes file" speaks the rule count,
   patterns and attribute kinds, capped, with Git LFS patterns
   called out; "which files use git lfs" lists the `filter=lfs`
   patterns, capped, or says honestly that none do. Hindi works
   too: "is file ko git kaise treat karta hai", "gitattributes
   samjhao", "कौन सी files git lfs use करती हैं" — answered in
   Hindi. Read-only and offline: git is never run, this is pure
   pattern matching, global/system gitattributes files are not
   read, and a file over 1 MB is refused. The same three
   commands are in the Command Palette (**Blind Coders: How
   Does Git Treat This File Aloud**, **Explain the Gitattributes
   File Aloud**, **Which Files Use Git Lfs Aloud**; 564 commands
   in total), and "help with gitattributes" (or "help with lfs")
   lists the phrases.
- **CODEOWNERS reader** — "who owns this file" reads the
   CODEOWNERS file GitHub would use (`.github/CODEOWNERS` first,
   then `CODEOWNERS` at the root, then `docs/CODEOWNERS`, walking
   up from the open file) and speaks the owners of the open file
   with the matching pattern and line; the last matching pattern
   wins, exactly as on GitHub. "List code owners" speaks the
   distinct owners with rule counts, and "explain the codeowners
   file" speaks the rule and owner counts, naming any GitLab
   `[Section]` headers. A `!` negation line is named as
   unsupported (GitHub CODEOWNERS does not support negation) and
   never applied, a pattern with no owner is named invalid, and
   no match is said plainly — never guessed. Hindi works too:
   "is file ka owner kaun hai", "यह file किसकी है", "code owners
   batao". Read-only and offline; a CODEOWNERS file over 1 MB is
   refused, as GitHub ignores one that large. The same three
   commands are in the Command Palette (**Blind Coders: Who Owns
   This File Aloud**, **List Code Owners Aloud**, **Explain the
   Codeowners File Aloud**; 564 commands in total), and "help
   with codeowners" lists the phrases.
- **EditorConfig reader by voice** — "explain this editorconfig"
  reads the open file when it is a `.editorconfig`, otherwise the
  nearest one beside the current file, and speaks the root
  setting, the section count and globs (capped), and the
  properties each section sets. "What formatting rules apply to
  this file" collects every `.editorconfig` walking up to the
  workspace root — stopping after one that sets `root = true`,
  the nearer file winning and a later section winning within a
  file — and speaks the effective indent style and size, tab
  width, line endings, charset, trailing-whitespace and
  final-newline rules and maximum line length, each with the file
  and section it came from; a property nobody sets, or one set to
  `unset`, is said unset, never guessed, and `indent_size = tab`
  is spoken as using the tab width. "What indent does this
  project use" speaks just the indent rules. Glob matching
  follows the EditorConfig specification (`*`, `**`, `?`,
  `{a,b}`, `{n..m}`, `[abc]`, `[!abc]`; a pattern with `/` is
  anchored to the config's directory, one without matches the
  file name at any level). Unknown properties are named as
  unknown and spoken as written, malformed lines are warned about
  by number, and a config over 1 MB is refused rather than
  half-read. Hindi works too: "editorconfig samjhao", "is file
  par kaun se formatting rules lagenge", "is project mein indent
  kya hai", "यह editorconfig समझाओ". Read-only: nothing is
  applied or reformatted. The same three commands are in the
  Command Palette (**Blind Coders: Explain This Editorconfig
  Aloud**, **What Formatting Rules Apply to This File Aloud**,
  **What Indent Does This Project Use Aloud**; 564 commands in
  total), and "help with editorconfig" (or "help with indent" /
  "help with formatting rules") lists the phrases.
- **Issue and pull request template reader** — "what issue
   templates does this repo have" reads the templates GitHub
   would offer (the `.github/ISSUE_TEMPLATE/` folder's YAML
   issue forms and markdown templates, plus legacy single
   `ISSUE_TEMPLATE.md` files, walking up from the open file)
   and speaks each name, its about/description and labels,
   whether blank issues are enabled or disabled in
   `config.yml`, and the contact links by name. "What does
   the bug report template ask" matches a template by name
   and speaks its fields in order — label, type (one-line
   input, text box, dropdown, checkboxes), required or
   optional, dropdown options and placeholder/description,
   capped, with markdown guidance text noted as guidance;
   for a markdown template the headings are spoken as the
   questions. "What does the pull request template ask"
   speaks the pull request template's headings and checklist
   items as checkboxes (single file or
   `.github/PULL_REQUEST_TEMPLATE/` folder). A malformed YAML
   form is named unreadable while the other templates still
   list, values that cannot be read are said so and never
   invented, and a template file over 1 MB is refused by
   name. Hindi works too: "issue templates batao", "bug
   report template kya poochta hai", "यह repo issue mein kya
   maangta hai". Read-only and offline; nothing is ever
   submitted. The same three commands are in the Command
   Palette (**Blind Coders: List Issue Templates Aloud**,
   **What an Issue Template Asks Aloud**, **What the Pull
   Request Template Asks Aloud**; 564 commands in total),
   and "help with issue template" lists the phrases.
- **Markdown link checker** — "check links in this file" (or
   "are there broken links") scans the open markdown file
   offline and speaks the summary: total links and images,
   broken relative file links with line numbers (capped),
   broken heading anchors — in this file and in linked markdown
   files it can read — empty links, and duplicate heading
   anchors. External links are counted and reported unchecked:
   it never fetches anything. "Next broken link" jumps the
   cursor to the next problem, wrapping to the top. Inline,
   reference-style, autolink, HTML and linked-image links all
   count; code fences and inline code are ignored. Hindi works
   too: "is file ke links check karo", "koi broken link hai
   kya", "agla toota link". The same two commands are in the
   Command Palette (**Blind Coders: Check Links in This File
   Aloud**, **Next Broken Link Aloud**; 564 commands in total),
   and "help with links" lists the phrases.
- **Changelog reader by voice** — "read the changelog" (or "what
   changed in the latest version") reads the open file when it is
   a changelog, otherwise CHANGELOG.md, HISTORY.md, CHANGES.md
   or NEWS.md beside the current file, walking up to the
   workspace root, and speaks the latest release: its version,
   its date when the file states one, and its Added / Changed /
   Deprecated / Removed / Fixed / Security sections with entry
   counts, entries capped per section with the rest counted.
   An Unreleased section is named as unreleased, never presented
   as a release. "What changed in version 1.2.0" speaks that
   version, or honestly names the versions available when it is
   not there; "list versions in the changelog" lists the
   version headings, capped. Keep-a-Changelog headings and
   common variants (## v1.2.0, # 1.2.0 (2026-01-01), underline
   headings) are understood, markdown links are spoken as their
   link text only — URLs are never read aloud — and a changelog
   over 1 MB is refused by name instead of half-read. Nothing
   is edited and nothing is fetched. Hindi works too:
   "changelog padho", "latest version mein kya badla", "यह
   changelog पढ़ो". The same three commands are in the Command
   Palette (**Blind Coders: Read the Changelog Aloud (Latest
   Release)**, **What Changed in a Changelog Version Aloud**,
   **List Changelog Versions Aloud**; 564 commands in total),
   and "help with changelog" (or "help with changes" / "help
   with release notes" / "help with versions") lists the
   phrases.
- **Chunked long-file reading** — "read file" reads from the top in
   ~40-line chunks; "continue reading" / "keep reading" speaks the next
   chunk, and the end of the file is announced before restarting.
- **Spoken readback** — Gradium TTS reads code, diagnostics and status back
   to you, so you can code without looking at the screen.
- **Session recap, undo and repeat** — say "what did I do" (or "session
   recap") to hear this session spoken back: commands run, files edited
   and saved, test runs started, and commits made, tracked in memory
   only since the extension started. "Undo" / "redo" undo or redo the
   last edit and say where it landed (or that there was nothing to
   undo); "undo history" lists recent undo/redo actions; "repeat that"
   re-speaks the last announcement. Hindi works too: "मैंने क्या किया" /
   "maine kya kiya", "वापस लो" / "wapas lo", "फिर से बोलो" / "phir se
   bolo". All five are also in the Command Palette (**Blind Coders:
   Session Recap**, **Undo History**, **Undo Last Edit (Spoken)**,
   **Redo Last Edit (Spoken)**, **Repeat Last Announcement**).
- **AI code review and fix suggestions** — say "review this file with
   Muse" to hear the file's findings aloud (bugs, security, correctness;
   plain language, nothing changed). Say "suggest a fix" for the error at
   the cursor (or the selection / function at the cursor) — the AI provider
   (Gemini or Muse) proposes
   one fix aloud, and it is applied only when you say "confirm fix";
   "cancel fix" drops it. A fix whose code changed since it was proposed,
   or that appears more than once, is dropped, never applied to the wrong
   place. Needs an AI key — a free Gemini key is enough (see "Spoken AI
   explanations" below); the key lives in VS Code SecretStorage only,
   never in a file, setting, or log.
- **Speech-to-speech** — speak in your language, hear the translated voice
   back. Say "translate to hindi" (or any supported language) to pick the
   pair for one session; the default pair is Hindi → English.
- **Dictate code** — say what you want in plain words ("make a function
   called login that takes username and password") and the editor writes
   the code at the cursor, reads it back, and leaves the cursor inside
   the body so you can keep going. JavaScript/TypeScript first, Python
   second, detected from the active file. Template-based and deterministic
   — no LLM, no network, no API key needed for this feature.
- **Dictation code speak** — plain dictation ("dictate hello world")
  expands spoken punctuation and symbol names into the characters
  themselves: "dictate console dot log open paren double quote hi
  double quote close paren semicolon" inserts `console.log("hi");`.
  "camel case user name" inserts `userName`, "snake case user name"
  inserts `user_name` (pascal/kebab/constant/title work too, and a
  segment ends at "end case" or the next symbol name). "dictate spell
  a u t h capital t o k e n" inserts `authToken` letter by letter,
  and "spell mode on" / "spell mode off" makes every dictation
  letter-by-letter until you turn it off. Hindi works throughout:
  "लिखो नमस्ते अल्पविराम दुनिया पूर्ण विराम", "user name camel case
  mein", "वर्तनी मोड चालू करो" (or Roman Hindi: "likho hello
  alpviram world", "vartani mode band karo"). Say "literal comma" to
  dictate the word itself. The same commands are in the Command
  Palette (**Blind Coders: Toggle Dictation Spell Mode**, **Blind
  Coders: Dictate with Code Speak**; 564 commands in total), and
  "help with dictation" speaks the phrases.
- **Snippets by voice** — "insert a function called login", "insert a
   class", "insert an if statement", "insert an if else statement",
   "insert a for loop", "insert a try catch" (Python hears try/except)
   and, in JavaScript/TypeScript, "insert a React component" drop a
   template at the cursor in the active file's language and read it
   back. A bare if leaves the condition empty with the cursor in it,
   so the next thing you dictate becomes the condition. "List
   snippets" speaks what is available in this file's language. Hindi
   works too: "फंक्शन डालो", "इफ डालो", "ट्राई डालो", "स्निपेट्स की
   सूची" (or Hinglish: "function dalo", "login naam ka function
   dalo", "snippets ki suchi"). The same commands are in the Command
   Palette (**Blind Coders: Insert Snippet**, **Blind Coders: List
   Snippets**; 564 commands in total), and "help with snippets"
   speaks the phrases.
- **Generate tests by voice** — say "generate tests for this function"
   and a test file is written next to the source (`auth.test.js`,
   `test_math.py`) and opened: three cases (typical input, empty/zero
   input, does-not-throw) from deterministic templates — node:test for
   JavaScript/TypeScript, pytest for Python. The expected values are
   marked TODO for you to fill in; the file is a sketch, and it says so
   aloud. Say "with Muse" and the AI provider writes the tests instead
   (needs a Gemini or Muse API key); without a key, or if the provider
   fails, it falls back to the deterministic sketch. An existing test file is opened, never
   overwritten.
- **Voice app builder** — "build me a login page" scaffolds real working
   HTML/CSS/JS files into the workspace (login, signup, form, navbar,
   dashboard), opens the page, and walks through what was created by
   voice. Existing files are never overwritten without a spoken
   "yes, replace it". With a saved AI key (Gemini or Muse), the provider
   builds the same files first and the answer is validated before anything
   is written; without a key the built-in template is used.
- **Spoken TDD loop** — say "test this function" and the editor generates
  the test sketch for the function under the cursor, runs the tests, reads
  the failure aloud and suggests a fix. Say "fix this failure", then yes
  twice, and the fix is applied and the tests re-run. One yes applies
  nothing; "no" cancels. After two failed fixes the loop stops and says
  so instead of looping forever. Say "run the tests and fix what fails"
  to loop over tests that already exist. The deterministic fix fills in
  a sketch's TODO expected value from what the runner actually received;
  anything else gets a spoken explanation — or an AI suggestion when a
  Gemini or Muse key is stored — and no automatic edit.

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
| insert an if statement | `if () { … }` (cursor in the condition) | `if : pass` (cursor in the condition) |
| insert an if else statement | `if () { … } else { … }` | `if : pass else: pass` |
| insert a try catch | `try { … } catch (error) { … }` | `try: pass except Exception as error: pass` |
| insert a for loop | `for (let i = 0; i < 10; i++) { … }` | `for i in range(10): pass` |
| list snippets | speaks the 7 JavaScript snippets | speaks the 6 Python snippets |

Also understood: "set to" with strings (`"hello"`), true/false and
numbers; conditions such as "is empty", "equals five", "is greater than
five"; "log the value of count"; "class … that extends …" and "with a
constructor"; "while" loops. Indentation follows the current line and
the editor's tab/space settings. A phrase the generator cannot turn
into code is dictated verbatim instead — nothing is ever inserted as
guessed-at code.

## Voice app builder — supported phrases

| Say | Writes | Does |
|---|---|---|
| build me a login page | `login.html`, `login.css`, `login.js` | Sign-in form: email + password validation, show/hide password, accessible errors |
| build a signup form | `signup.html`, `signup.css`, `signup.js` | Name, email, password strength, confirm match, terms checkbox |
| build a contact form | `form.html`, `form.css`, `form.js` | Name, email, topic select, message with a 500-character count |
| build a navbar | `navbar.html`, `navbar.css`, `navbar.js` | Header with links and a mobile menu (Escape closes it) |
| build a dashboard | `dashboard.html`, `dashboard.css`, `dashboard.js` | Sidebar, stat cards and an activity table from demo data |
| what did you just build | — | Repeats the walkthrough: what files, what each does, where to edit |

After scaffolding, the main page opens and the walkthrough is spoken
aloud. If any target file already exists, nothing is written until you
say **yes, replace it** — or **no, keep it** to leave the files alone.
With an AI key saved (Blind Coders: Set Gemini API Key, or Set Muse
API Key), the provider is asked to build the same files first; its
answer is checked before anything is written, and the built-in
template is used whenever the answer is missing or invalid. The same five builds are in the Command
Palette as Blind Coders: Build a Login Page (and so on). The demo
sign-in, sign-up and form-submit handlers accept the input locally —
wire in your real server request where the code says so.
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
- **Git spoken detail (read-only)** — "detailed git status" speaks the
   branch, how far ahead/behind its upstream it is, and staged,
   unstaged, untracked and conflicted files as separate groups;
   "diff summary" speaks per-file plus/minus line counts against HEAD,
   biggest change first (untracked files are counted and announced,
   never silently omitted); "last commits" / "last 3 commits" speaks
   subject, author, age and hash (1–10 commits); "list branches"
   speaks local branches with the current one marked and its upstream
   tracking; stashes have their own read-only reader below, and
   branches are never created or deleted. Switching branches with uncommitted
   changes asks first ("2 uncommitted changed files… say yes switch,
   or no, stay here") and nothing moves until you confirm; a clean
   tree switches straight away. Hindi works too: "गिट स्टेटस विस्तार
   से" / "git status vistaar se", "डिफ का सारांश", "ब्रांच की सूची",
   "स्टैश दिखाओ", "पिछले ३ कमिट दिखाओ" / "aakhiri teen commit dikhao".
   The five detail commands are also in the Command Palette.
- **Git blame by voice** — "who wrote this line" / "blame this line"
   speaks the cursor line's author (name only, never the email), how
   long ago and on what date, plus the short commit hash and commit
   summary; "when was this line last changed" leads with the date;
   "who wrote this function" summarises the enclosing function — main
   authors by line count, the most recent change, uncommitted lines
   counted apart. Read-only `git blame --porcelain` for exactly that
   line or function; an unsaved buffer is blamed as-is, so the cursor
   line always maps to the right history. An uncommitted line, an
   untracked file, a file outside any repository, or no open file is
   refused aloud, never guessed at. Hindi works too, answered in
   Hindi: "यह लाइन किसने लिखी" / "yeh line kisne likhi", "यह लाइन कब
   बदली", "यह फंक्शन किसने लिखा" / "is function ko kisne likha". The
   three commands are also in the Command Palette (**Blind Coders:
   Who Wrote This Line**, **When Was This Line Last Changed**, **Who
   Wrote This Function**; 564 commands in total), and "help with
   blame" (or "help with git") speaks the phrases.
- **Git stash reader (read-only)** — "list stashes" speaks each stash
   with its number, the branch it was made on, its message and how
   long ago (newest first, capped, the rest counted); "how many
   stashes" gives just the count; "what is in stash 0" (or "show
   stash 1") speaks the files that stash changed — added, modified,
   deleted, renamed — with insertions and deletions per file and in
   total, capped the same way. It only ever runs `git stash list` /
   `git stash show` summaries: no file contents are read (a
   secret-looking file like `.env` is named, never opened), and a
   stash is never applied, popped, dropped, cleared or created by
   voice — asking to ("pop the stash", "stash my changes") is
   refused aloud. No stashes, a stash number that does not exist,
   and a folder that is not a git repository are all said plainly.
   Hindi works too, answered in Hinglish: "stash batao", "kitne
   stash hain", "stash 0 mein kya hai" (also "स्टैश बताओ", "कितने
   स्टैश हैं"). The commands are also in the Command Palette
   (**Blind Coders: Git List Stashes (Read-Only)**, **How Many
   Stashes Aloud (Read-Only)**, **Show a Stash Aloud (Read-Only)**;
   564 commands in total), and "help with stash" (or "help with
   git") speaks the phrases.
- **Voice GitHub (pull requests)** — "create a pull request" drafts
   from the branch's commits (say "title it …" / "describe it as …" to
   edit, "confirm pull request" to create it, "cancel the pull request"
   to drop it). "review the pull request" / "review pull request 12"
   walks the PR hunk by hunk ("next / previous hunk", "approve this
   hunk", "undo this hunk" marks it as needing changes); once every
   hunk is decided the review is submitted to GitHub. "resolve the
   conflict" walks each conflict block ("keep ours / keep theirs /
   keep both") or resolves a whole file at once. "merge the pull
   request" merges it, after checking it can merge. Needs a GitHub
   token: say "set GitHub token" (typed into a password box, stored in
   VS Code SecretStorage only) or sign in to GitHub in VS Code. No
   token, no live call — without one the extension says so and sends
   nothing.

- **Symbol navigation by voice** — "what's in this file" / "file
   outline" speaks the whole outline with kinds and line numbers;
   "list functions" and "list classes" speak just that group (methods
   count as functions, with their class named). "Go to function fetch
   user" jumps to `fetchUser` — spoken names match camelCase and
   snake_case, and the kind word restricts the search, so "go to
   function user" never lands on the `User` class (if the name only
   exists as the other kind, it says so). "Next / previous function"
   and "next / previous class" step from the cursor and announce
   "Function 2 of 5: name, line 40" (while a sonified map is playing
   for the file, next/previous function walks that map instead).
   Hindi works too: "फंक्शन्स की सूची", "क्लासेस की सूची", "अगला
   फंक्शन", "पिछला फंक्शन", "रूपरेखा सुनाओ", "login function par
   jao". Symbols come from the editor's language server; a language
   with no symbol provider falls back to a small declaration scan, so
   navigation still works offline.

- **Refactor by voice** — "rename this to sign in" (or "rename login
   to signin", which refuses if the cursor is not on `login`) asks the
   language server first and reads the preview back: "Rename login to
   signIn: 4 places in 2 files: src/auth.js lines 1, 3; src/index.ts
   line 2. Nothing is renamed yet." Only "confirm rename" or a bare
   "yes" renames everywhere; "no" / "cancel rename" leaves it, the
   preview expires after two minutes, and confirming re-checks the
   server's answer — if the code changed since the preview, nothing
   is renamed. "Format document" / "format this file" and "format
   selection" run the file type's real formatter and speak the change
   count, or say plainly that it is already formatted / has no
   formatter. "Organize imports" (also "sort imports", "remove unused
   imports") runs the language server's source action and reports
   what changed, or that the imports are already organized. "List
   quick fixes" numbers the fixes for the selection or the problem
   under the cursor (refactors are never offered as fixes); "apply
   quick fix 2", "apply the first quick fix", a bare "two" after the
   list, or title words ("apply quick fix add missing import") choose
   one and read it back — choosing is not applying — and only
   "confirm quick fix" or "yes" applies it, with the same expiry and
   changed-since-preview refusal as rename. Ambiguous title words are
   refused with the matching numbers, never guessed. Hindi too:
   "इसका नाम signin रखो" / "iska naam signin rakho", "हाँ नाम बदलो",
   "फाइल फॉर्मेट करो" / "file format karo", "चयन फॉर्मेट करो",
   "इंपोर्ट ठीक करो" / "import theek karo", "क्विक फिक्स बताओ" /
   "quick fix batao", "दूसरा क्विक फिक्स लगाओ" / "dusra quick fix
   lagao", "हाँ फिक्स लगाओ". The same nine commands are in the
   Command Palette (564 commands in total), and "help with
   refactoring" lists the phrases.

- **Sonified code map** — hear a file's structure before reading it.
   "What does this file look like" speaks the summary ("2 functions,
   deepest nesting 2 levels, 50 lines"). "Play the structure of this
   file" / "sonify this file" speaks the summary, then plays one tone
   per line: deeper indentation sounds higher (220 Hz at the top level,
   one semitone per level), function boundaries get a long tone, block
   opens and closes sound different. "Next function" / "previous
   function" then steps through the file's functions. Deterministic —
   no LLM, no network, no API key needed. The tones are synthesized
   locally and played through the same audio path as speech; hearing
   them for real needs a PC with audio.

## Spoken AI explanations (Gemini or Muse)

The thinking features — explanations, follow-ups, code review, fix
suggestions, test generation, the app builder, the pair programmer and
TDD fix proposals — can use either of two AI providers:

- **Gemini (free)** — get a free API key at
  [aistudio.google.com](https://aistudio.google.com/app/apikey) (Google
  sign-in, no credit card), then run **Blind Coders: Set Gemini API
  Key** and paste it into the masked field. The free tier covers the
  Flash models (`blindCoders.geminiModel`, default
  `gemini-flash-lite-latest` — faster answers and much higher
  free-tier limits; set it to `gemini-flash-latest` for the deeper
  Flash model) with per-minute and daily request limits —
  plenty for voice-driven coding; if you hit the limit the editor says
  so and the offline answers still work. When the chosen model is
  busy (the service answers 503) or stalls, the editor retries once
  on the other Flash model and never waits more than 18 seconds in
  total before speaking an answer or a fixed "Gemini is busy" message.
  **Blind Coders: Clear Gemini API Key** removes it.
- **Muse** — run **Blind Coders: Set Muse API Key** and enter your
  Meta Model API key. **Blind Coders: Clear Muse API Key** removes it.

Keys live in VS Code SecretStorage only — never written to a file, a
setting, or a log. (For testing, a `GEMINI_API_KEY` environment
variable is also accepted.) Which brain answers is picked by
`blindCoders.aiProvider`: `auto` (default) uses Gemini when a Gemini
key is set, else Muse; `gemini` or `muse` pins one provider; `off`
disables AI answers and keeps the offline explanations. With no key
at all, every feature falls back to its deterministic offline answer.

- Say **explain with Muse** to hear a short explanation of the selection or
  the function at the cursor, or **ask Muse about this error** for the
  diagnostic on the current line. (The command names keep saying Muse;
  whichever provider is selected does the thinking, and spoken messages
  name the provider that answered.)
- Follow up on the last explanation: say **ask a follow-up, why is it
  slow?** or **explain more**. The follow-up and the previous explanation
  (plus its code) go back as context, and the new answer becomes
  the explanation the next follow-up refers to. The last explanation lives
  in memory only. With no explanation yet, a follow-up says so and sends
  nothing. Both are also in the Command Palette as **Blind Coders: Ask Muse
  a Follow-Up** and **Blind Coders: Explain More (Muse Follow-Up)**.
- **AI selection explain and fix preview** — select code and say **explain
  the selection** to hear exactly that code explained, named by its lines
  (with nothing selected it says so and sends nothing; it never falls back
  to the whole function). **Simplify the selection** and **add error
  handling** (the selection, or the function at the cursor) ask the
  provider for a rewrite and only *preview* it aloud: the summary, the
  line counts before and after, and the replacement itself when it is
  short. Nothing changes until **confirm preview** or a bare **yes**;
  **cancel preview** or **no** drops it, confirming re-checks that the
  exact original code still sits at the previewed place, and a selection
  too large to send in full is refused rather than rewritten from an
  excerpt. **Preview tests for this function** generates tests — with the
  provider when one answers, else the deterministic sketch, said plainly —
  and previews the function, destination file and counted test cases
  without writing anything; confirming writes and opens the test file,
  and an existing test file is never overwritten. One preview waits at a
  time; a new one replaces the old and says so. Hindi too: "चुना हुआ कोड
  समझाओ" / "selection samjhao", "सेलेक्शन आसान करो" / "code saral karo",
  "एरर हैंडलिंग जोड़ो" / "error handling jodo", "इस फंक्शन के टेस्ट पहले
  दिखाओ" / "test preview dikhao", "प्रीव्यू पक्का करो" / "preview pakka
  karo", "प्रीव्यू रद्द करो". The same six commands are in the Command
  Palette (564 commands in total), and "help with AI" lists the phrases.

## Voice commands (debugging and git)

| Say | Does |
|---|---|
| set a breakpoint on this line / add breakpoint here | Breakpoint at the cursor line |
| set breakpoint on line 12 / remove breakpoint on line 12 | Breakpoint on that line of this file, without moving the cursor; a line past the end of the file is refused aloud |
| remove breakpoint / clear breakpoint | Remove the breakpoint on the cursor line |
| toggle breakpoint | Set one here, or remove the one here |
| enable breakpoint / disable breakpoint | Switch the cursor-line breakpoint on or off, keeping its condition |
| list breakpoints | Speak the count and lines |
| remove all breakpoints | Removes every breakpoint — only after you say it twice within 30 seconds; the first time just speaks how many would go |
| start debugging | Launch config, or a generated Node / Python one |
| step over / step into / step out | Step the active debug session |
| continue | Resume the paused session |
| pause debugging | Pause the running session |
| restart debugging | Restart the active session |
| call stack / where am i paused | Speak the paused call stack, innermost frame first with file and line (first 10) |
| list variables / local variables | Speak the top frame's local variables and values (first 15, long values clipped) |
| watch \<expression\> | Add it to your watch list (up to 20, duplicates refused) |
| read my watch list | Evaluate every watched expression in the paused frame and speak each value; one that cannot be read is named, never dropped |
| remove watch 2 / stop watching \<expression\> | Remove that watch expression |
| clear watch list | Empty the watch list |
| what is the value of \<variable\> | Evaluate it in the active session and speak it |
| stop debugging | Stop the active session |
| what changed / git status | Changed-file count + names (first 5) + branch |
| detailed git status | Branch + ahead/behind upstream + staged / unstaged / untracked / conflicted groups |
| diff summary | Per-file plus/minus lines vs HEAD, biggest first; untracked counted |
| last commits / last 3 commits | Subject, author, age, hash (1–10) |
| list branches | Local branches, current marked, upstream tracking |
| list stashes | Each stash spoken: number, branch, message, age (capped) — read-only, never applied, popped or dropped by voice |
| how many stashes | Just the stash count |
| what is in stash 0 / show stash 1 | Files that stash changed with insertions/deletions (capped); secret-looking files named, contents never read |
| who wrote this line / blame this line | Git blame for the cursor line: author name (never the email), how long ago, the date, short commit hash and commit summary. An uncommitted line says so |
| when was this line last changed | The same blame, leading with the date |
| who wrote this function | Blame summary for the enclosing function: main authors by line count, the most recent change with its commit, uncommitted lines counted apart |
| commit this with message \<msg\> | Stage all + commit |
| push | Push to the current upstream |
| switch to branch \<name\> / checkout branch \<name\> | Switch, only if the branch exists; with uncommitted changes it asks first (yes switch / no, stay here) |
| what branch am I on | Speak the current branch |
| review changes | Walk `git diff HEAD` hunk by hunk |
| next / previous hunk | Read the next / previous change |
| approve this hunk | Keep this change (local diff) or mark it approved (PR review) |
| undo this hunk | Revert this change (local diff) or mark it as needing changes (PR review) |
| create a pull request | Draft a PR from the branch's commits, then confirm |
| title it \<title\> / describe it as \<text\> | Edit the PR draft's title / description |
| confirm pull request / cancel the pull request | Create the drafted PR, or drop it |
| review the pull request / review pull request \<n\> | Walk the PR's changes hunk by hunk |
| resolve the conflict | Walk each conflict block; say keep ours / theirs / both |
| resolve the conflict keep ours / theirs / both | Resolve a whole conflicted file at once |
| merge the pull request | Merge the open PR (refuses a conflicted PR) |
| set GitHub token / clear GitHub token | Save / remove the token (SecretStorage only) |

Debugging works in Hindi and Hinglish too: "लाइन 12 पर ब्रेकपॉइंट
लगाओ" / "line 12 par breakpoint lagao", "सारे ब्रेकपॉइंट हटाओ" /
"saare breakpoint hatao", "कॉल स्टैक दिखाओ" / "call stack dikhao",
"वैरिएबल्स की सूची" / "variables ki soochi", "count वॉच करो" /
"count watch karo", "वॉच लिस्ट दिखाओ" / "watch list dikhao",
"डीबगिंग पॉज़ करो" / "debugging pause karo", "फंक्शन के अंदर जाओ" /
"function ke andar jao". The watch list is Blind Coders' own (VS Code
exposes no watch API) and lives in memory for the session; call stack
and variables are read from the real debug adapter and say so plainly
when the program is not paused. The same fourteen commands are in the
Command Palette (**Blind Coders: Read the Call Stack** and friends).

Note: transcripts are lower-cased by the parser, so spoken commit
messages lose their original capitalisation.
- **Voice sidebar** — the Blind Coders activity-bar view shows the live
   transcript, listening/translating status, the active translation pair,
   and the last 10 commands with their results.
- **Voice clone** — say "clone my voice", pick a ~10 s recording, and
   readback uses your own voice from then on.
- **Voice display control** — "turn on high contrast" (built-in
   high-contrast theme; turning it off restores your previous theme),
   "dark theme" / "light theme" / "light mode" (our own **Blind Coders
   Light** theme: white base across editor, sidebar, terminal, activity
   and status bars, with dominant saturated accents — gold selection and
   status bar, deep-blue buttons and keywords, black text — for
   low-vision users who can see light and shapes; also pickable in
   **Preferences: Color Theme**; light mode also turns on a big
   purple block cursor — cyan in the terminal — and the Voice sidebar
   buttons are each a different dominant colour: blue Start listening,
   green Translate, purple Clone my voice, gold Where am I, red while
   listening/translating, with a big purple mouse pointer), "large text on" / "large text off"
   (`blindCoders.largeText`: editor text 22 with 1.6 line spacing and a
   bigger Voice sidebar — 20px text, taller buttons; Hindi too:
   "बड़ा टेक्स्ट चालू करो" / "bada text chalu karo"), "make the text
   bigger/smaller"
   (font size ±2, clamped 6–72) or "set font size to 18", "turn on
   word wrap", "turn on screen reader mode". Every change is confirmed
   aloud with the new value.
- **Settings by voice** — no need to open settings.json: "be brief" /
   "verbosity normal" (`blindCoders.verbosity`), "speak faster" /
   "speak slower" / "set speech rate to 200"
   (`blindCoders.speechRate`, 80–400 words per minute — this drives
   the on-device OS voice; the Gradium voice has no rate setting),
   "set language to Hindi" / "set language to English"
   (`blindCoders.sourceLanguage`, which also picks the on-device
   readback voice), and "read my settings" to hear verbosity, speech
   rate, language, theme and high contrast, text size, word wrap,
   screen reader mode, sound cues and offline fallback spoken back
   with their current values. Hindi too: "मेरी सेटिंग्स पढ़ो" /
   "meri settings padho", "कम बोलो" / "kam bolo", "तेज़ बोलो" /
   "tez bolo", "धीरे बोलो" / "dheere bolo", "भाषा हिंदी करो" /
   "bhasha hindi karo", "फ़ॉन्ट साइज़ अठारह करो" / "font size atharah
   karo". The same eleven commands are in the Command Palette
   (**Blind Coders: Read My Settings Aloud** and friends). Speech
   rate also travels in "export my settings" files.
- **Packages by voice** — no need to open package.json: "list
   dependencies" / "list dev dependencies" hears counts, names and
   declared versions (long lists are capped with "and N more"),
   "list scripts" hears each script name and what it runs, and
   "check for outdated packages" runs the project's own manager
   report (`npm outdated --json`, `yarn outdated --json` or
   `pnpm outdated --format json`, chosen from the `packageManager`
   field or lockfile; npm, stated aloud, when neither exists) and
   speaks current-to-latest per package, flagging major-version
   jumps. The outdated check only reports — it never updates
   anything, and a failed check is spoken as failed, never as "up
   to date". "Install package lodash" (or "install lodash as a dev
   dependency", "at types slash node" for `@types/node`, "react
   dash native", "lodash at latest") is only a proposal: the exact
   command for the detected manager (`npm install lodash`,
   `yarn add vite --dev`, `pnpm add vitest -D`) is read back —
   including when the package is already declared — and nothing is
   typed into the terminal until a spoken "yes" (the proposal
   expires after two minutes; "no" cancels). Safety denylist,
   refused outright with no confirmation path: URLs and
   git/file/link/workspace specs, local paths, flags smuggled in
   the name, global installs (voice installs are project-local
   only), version ranges (exact versions and tags like "latest"
   only), several packages at once, shell characters, and the
   package managers themselves (npm, yarn, pnpm, corepack). At
   confirm time the name and command are re-checked against the
   denylist and the terminal safety classifier. Honest limits: one
   registry package at a time, bun projects are refused rather
   than driven with npm, and this cannot spot a typosquatted name —
   which is why the exact name and command are always read back
   first. Hindi too: "डिपेंडेंसी दिखाओ" / "dependencies dikhao",
   "स्क्रिप्ट दिखाओ" / "scripts dikhao", "पुराने पैकेज चेक करो" /
   "purane packages check karo", "lodash इंस्टॉल करो" / "lodash
   install karo", "हाँ इंस्टॉल करो" / "install mat karo". The same
   seven commands are in the Command Palette (**Blind Coders: List
   Dependencies Aloud**, **Install Package (Reads the Command Back
   First)**, **Check for Outdated Packages Aloud** and friends;
   564 commands in total), and "help with packages" speaks the
   phrases.
- **Semver range reader by voice** — "explain this version range"
  reads the range at the cursor or in the selection (a package.json
  dependency line works with the cursor on the name or the value)
  and speaks the plain meaning with examples: "^1.2.3" is 1.2.3 or
  higher and below 2.0.0, with 2.0.0 itself not allowed, for
  example 1.2.3 and 1.9.0. Caret, tilde, comparators (">=1 <2"),
  x-ranges ("1.x"), "*", "||" alternatives, hyphen ranges and
  prereleases follow node-semver rules, including the prerelease
  gate: ^1.2.3 does not allow 1.5.0-beta, because the range names
  no prerelease. "Does version 1.5.0 satisfy this range" and "is
  2.0.0 allowed by ^1.2.3" answer yes or no and name the bound
  that fails; build metadata ("+ci.7") is ignored for ordering
  and said so. "What is the latest allowed version" is honest
  about exclusive bounds — anything below 2.0.0 can qualify but
  there is no single latest version inside the range — and never
  looks up a registry, so it never claims what is actually
  published. Tags ("latest"), file:/workspace:/URL specs and
  invalid ranges are refused by name. Hindi too: "version range
  samjhao" / "वर्जन रेंज समझाओ", "kya version 1.5.0 is range mein
  chalega", "is range mein sabse latest version kya hai". The
  same three commands are in the Command Palette (**Blind
  Coders: Explain This Version Range Aloud**, **Check a Version
  Against This Range Aloud**, **Latest Allowed Version Aloud**;
  564 commands in total), and "help with packages" (or "help with
  semver") speaks the phrases.
- **Go / Rust manifest reader by voice** — "explain this go
  module" reads the open go.mod (or the one in the project
  folder) and speaks the module path, the Go version and
  toolchain, the direct dependencies capped with their versions
  (indirect ones counted), and any replace, exclude or retract
  directives. "What go version does this need" and "list go
  dependencies" answer narrowly. "Explain this cargo file" does
  the same for Cargo.toml: package name and version, Rust
  edition and minimum rust-version, direct dependencies capped
  with versions, dev/build/target-specific dependencies
  counted, features (with what default turns on) and workspace
  members. Workspace inheritance is said out loud — a version
  or dependency marked `workspace = true` is inherited from the
  workspace root, and is only resolved when this same file
  declares the workspace value. "What rust version does this
  need" and "list rust dependencies" answer narrowly. Static
  reading only: nothing is built, downloaded or checked against
  a registry. Hindi too: "go module samjhao" / "गो मॉड्यूल
  समझाओ", "go version kya chahiye", "cargo file samjhao" /
  "कार्गो फाइल समझाओ", "rust dependencies batao". The same six
  commands are in the Command Palette (**Blind Coders: Explain
  This Go Module Aloud**, **What Go Version Does This Need
  Aloud**, **List Go Dependencies Aloud**, **Explain This Cargo
  File Aloud**, **What Rust Version Does This Need Aloud**,
  **List Rust Dependencies Aloud**; 564 commands in total), and
  "help with packages" (or "help with cargo" / "help with go
  module") speaks the phrases.
  564 commands in total), and "help with packages" (or "help with
  semver") speaks the phrases.
- **Pyproject reader by voice** — "explain this pyproject" reads
  the open pyproject.toml (or finds one beside the current file,
  walking up to the workspace root; setup.cfg and requirements.txt
  get the same summary when that is what the project has) and
  speaks the project name, version (dynamic versions said so) and
  description (capped), the declared Python version, dependencies
  with their version specs (capped, the rest counted), optional
  and PEP 735 dependency groups, script and entry-point names,
  the build backend and build requires, and which tool sections
  are present (pytest, ruff, black, mypy and friends, names only).
  Poetry projects declared under [tool.poetry] work too, inline
  table specs included. "What python version does this need" and
  "list python dependencies" answer just that part; a missing
  declaration is said plainly, never guessed, malformed lines and
  unterminated multiline strings are warned about rather than
  half-read, and requirement include lines are counted, not
  followed. Nothing is installed and nothing is checked online —
  bare "list dependencies" still means package.json. Hindi too:
  "pyproject samjhao" / "यह pyproject समझाओ", "python ka kaunsa
  version chahiye", "python dependencies batao". The same three
  commands are in the Command Palette (**Blind Coders: Explain
  This Pyproject Aloud**, **What Python Version Does This Need
  Aloud**, **List Python Dependencies Aloud**; 564 commands in
  total), and "help with packages" (or "help with pyproject")
  speaks the phrases.
  564 commands in total), and "help with packages" (or "help with
  semver") speaks the phrases.
- **tsconfig reader by voice** — "explain this tsconfig" reads
  the open tsconfig / jsconfig (comments and trailing commas
  included), or the workspace one when another file is open, and
  speaks the merged settings: the extends chain with any base
  that could not be found named as unresolved, target / module /
  moduleResolution, strict mode with every strict-family flag on
  or off one by one (including a flag explicitly turned off
  under strict), outDir / rootDir, path aliases, include /
  exclude / files counts, allowJs / checkJs and sourceMap /
  declaration. Settings inherited from a base say which file set
  them; a setting that might only live in a missing base is
  reported as unknown, never guessed as a default. "Is strict
  mode on" and "what target does this compile to" answer just
  that part. Hindi too: "tsconfig samjhao" / "tsconfig समझाओ",
  "kya strict mode on hai", "is tsconfig ka target kya hai". The
  same three commands are in the Command Palette (**Blind
  Coders: Explain This Tsconfig Aloud**, **Is Strict Mode On
  Aloud (Tsconfig)**, **What Target Does This Compile To Aloud
  (Tsconfig)**; 564 commands in total), and "help with packages"
  (or "help with tsconfig") speaks the phrases.
- **License reader by voice** — "what license is this project" (or
  "explain this license", "can i use this commercially") reads the
  current file when it is a license file, otherwise a LICENSE,
  LICENCE or COPYING file in the workspace root, identifies common
  licenses from their text (MIT, Apache 2.0, GPL 2/3, LGPL, AGPL,
  BSD 2/3-Clause, ISC, MPL 2.0, Unlicense, CC0, proprietary — or
  honestly unknown), and speaks a plain summary: commercial use,
  keeping the copyright/license notice, copyleft or not, patent
  grant, no warranty, and the copyright holder and year as
  written. "What licenses do my dependencies use" summarizes only
  license fields already declared in the local package-lock.json
  or package.json, capped, stated as declared and not verified —
  it never checks the network, and with no declared fields it
  says so instead of guessing. Every summary says it is not legal
  advice. Hindi too: "is project ka license kya hai" / "लाइसेंस
  बताओ", "license samjhao", "dependencies ke licenses batao". The
  same two commands are in the Command Palette (**Blind Coders:
  What License Is This Project Aloud**, **Dependency Licenses
  Aloud**; 564 commands in total), and "help with license" (or
  "help with packages") speaks the phrases.
- **Makefile reader by voice** — "explain this makefile" reads
  the open Makefile, makefile or GNUmakefile (or finds one
  beside the current file, walking up to the workspace root)
  and speaks the default target, the target count and names
  capped with the rest counted (pattern and double-colon rules
  named as such), the variable count and names, included
  files named but not followed, .PHONY targets and conditional
  blocks (ifeq / ifdef and friends). "What targets does this
  makefile have" lists just the targets, and "what does the
  build target do" speaks that target's prerequisites
  (order-only ones marked), its target-specific variables, and
  its recipe summarized as a command count plus the program
  each command starts with — full recipe lines are never read
  out, and secret-looking variable values (KEY, TOKEN, SECRET,
  PASSWORD and friends) are names only, never spoken. Make is
  never run; the summary says so. Malformed lines are warned
  about by number rather than half-read, and a Makefile over
  one megabyte is refused honestly. Hindi too: "makefile
  samjhao" / "यह makefile समझाओ", "makefile ke targets
  batao", "build target kya karta hai". The same three
  commands are in the Command Palette (**Blind Coders: Explain
  This Makefile Aloud**, **List Makefile Targets Aloud**,
  **Explain a Makefile Target Aloud**; 564 commands in total),
  and "help with makefile" (or "help with running") speaks the
  phrases.
- **CMake reader by voice** — "explain this cmake" (or "explain
  this cmakelists") reads the open CMakeLists.txt, or finds one
  beside the current file walking up to the workspace root, and
  speaks the minimum CMake version, the project name, version
  and languages, the executable and library targets with source
  counts (capped, the rest counted), find_package calls with
  REQUIRED and components marked, options with their defaults,
  the C++ standard when set, subdirectories, install rules
  counted, whether testing is enabled, and set() variables
  named. add_subdirectory CMakeLists files are read one level
  deep and named as subdirectories, so their targets are
  included. "What targets does this cmake have" lists just the
  targets, and "what does the app target link" (or "what
  libraries does the app target use") speaks that target's
  linked libraries and include directories, with generator
  expressions spoken as the words "generator expression",
  never raw. Secret-looking variable and option values (KEY,
  TOKEN, SECRET, PASSWORD and friends) are names only, never
  spoken, and unknown commands are counted by name rather than
  deep-read. CMake is never run — nothing is configured or
  built; the summary says so. Unbalanced parentheses or
  unterminated quotes get a spoken warning, and a CMakeLists
  over one megabyte is refused honestly. Hindi too: "cmake
  samjhao" / "यह cmakelists समझाओ", "cmake ke targets batao",
  "app target ki libraries batao". The same three commands are
  in the Command Palette (**Blind Coders: Explain This CMake
  Aloud**, **List CMake Targets Aloud**, **What a CMake Target
  Links Aloud**; 564 commands in total), and "help with cmake"
  (or "help with running") speaks the phrases.
- **Conan and vcpkg reader by voice** — "explain this
  conanfile" reads the open conanfile.txt or conanfile.py, or
  finds one beside the current file walking up to the
  workspace root. A conanfile.txt speaks its [requires] with
  versions (capped, the rest counted), [build_requires] and
  [tool_requires] kept separate, [generators], [options] with
  their values, [layout], and other sections named but not
  deep-read. A conanfile.py recipe speaks its package name
  and version, settings axes, requires and tool/build
  requirements, generators, and options with choices and
  defaults — the Python is never evaluated, attributes are
  scanned statically and methods are not read. "List conan
  dependencies" speaks just the requirements, build and tool
  ones separated. "Explain this vcpkg manifest" reads the
  open vcpkg.json (or vcpkg-configuration.json), or finds one
  the same way, and speaks the package name and version,
  dependencies capped with their features, platform, host and
  default-features notes, default features, features defined
  here, and overrides pinned to versions; a builtin-baseline
  is named as pinned, never read out in full, and a
  neighbouring vcpkg-configuration.json adds its registries
  by host only (never credentials or paths). Secret-looking
  option values (KEY, TOKEN, SECRET, PASSWORD and friends)
  are names only, never spoken. Conan and vcpkg are never run
  and nothing is downloaded — the summary says so. Malformed
  JSON is named unreadable, malformed conanfile lines are
  warned about by number, and a file over one megabyte is
  refused honestly. Hindi too: "conanfile samjhao" / "यह
  vcpkg समझाओ", "conan dependencies batao". The same three
  commands are in the Command Palette (**Blind Coders:
  Explain This Conanfile Aloud**, **List Conan Dependencies
  Aloud**, **Explain This vcpkg Manifest Aloud**; 564 commands in total), and "help with conan" (or "help with
  vcpkg" / "help with packages") speaks the phrases.
- **Maven pom.xml reader by voice** — "explain this pom" reads
  the open pom.xml, or finds one beside the current file walking
  up to the workspace root, and speaks the groupId, artifactId,
  version and packaging (coordinates inherited from the parent
  marked as such), the parent coordinates (named, never
  fetched), notable properties (java.version,
  maven.compiler.source/target/release and friends) with the
  other property names capped, modules capped, profiles with
  their activation (active by default, jdk, os, property, file),
  and repositories and plugin repositories by host only.
  "List maven dependencies" speaks each dependency as
  groupId:artifactId with its version — ${...} placeholders
  resolved from literal properties in this pom, unresolved ones
  named rather than guessed — plus scope, type and optional
  marks, with dependencyManagement pins kept separate (they do
  not add dependencies by themselves). "What plugins does this
  build use" speaks the build plugins with versions and their
  executions (goals and phases, capped), with pluginManagement
  pins kept separate; profile dependencies and plugins are
  counted, not listed. Secret-looking property values (KEY,
  TOKEN, SECRET, PASSWORD and friends) are names only, never
  spoken, and repository URLs are host only, so embedded
  credentials cannot leak. mvn is never run, nothing is
  downloaded, and settings.xml is never read — the summary says
  so. Malformed XML is named unreadable with its line, a
  non-project root is named as not a pom, and a pom over one
  megabyte is refused honestly. Hindi too: "pom samjhao" / "यह
  pom.xml समझाओ", "maven dependencies batao", "maven plugins
  batao". The same three commands are in the Command Palette
  (**Blind Coders: Explain This Maven Pom Aloud**, **List Maven
  Dependencies Aloud**, **What Maven Plugins This Build Uses
  Aloud**; 564 commands in total), and "help with maven" (or
  "help with pom" / "help with packages") speaks the phrases.
  Aloud**, **Explain This vcpkg Manifest Aloud**; 564 commands in total), and "help with conan" (or "help with
  vcpkg" / "help with packages") speaks the phrases.
- **Airflow DAG reader by voice** — "explain this dag" reads
  the open Python file when it looks like a DAG file (it
  contains `DAG(` or `@dag` outside strings and comments,
  unsaved edits included), or finds DAG files in a `dags`
  folder beside the current file: one is read, several are
  listed by name (capped) so you can open the one you mean.
  It speaks the dag_id and how it is defined (`DAG(...)`,
  `with DAG(...)`, or the `@dag` decorator), the schedule
  readably — `@daily` and friends expanded, a cron
  expression named as a cron schedule, a `timedelta`
  summarized, `None` as manual-only — a literal start_date,
  catchup, max_active_runs, tags capped, the owner and
  `default_args` keys, and the task and task-group counts.
  "List dag tasks" speaks the task_ids in file order
  (capped) with each operator's short class name, its task
  group when known, a PythonOperator's callable name, and
  connection ids by name; `@task` functions count as tasks
  too. "What runs after the extract task" (and before, and
  upstream/downstream and depends-on forms) answers from
  `>>` / `<<` chains, `chain()` and
  `set_upstream` / `set_downstream` written in code. A
  BashOperator's `bash_command` is summarized as its first
  program only — the full command is never spoken — and
  secret-looking kwargs (PASSWORD, TOKEN, SECRET, KEY and
  friends) are names only, values hidden. The Python is
  scanned statically and never evaluated or imported, and
  Airflow is never run — the summary says so. Unbalanced
  brackets or an unterminated string get a spoken warning,
  and a DAG file over one megabyte is refused honestly.
  Hindi too: "dag samjhao" / "यह airflow dag समझाओ", "dag ke
  tasks batao", "extract task ke baad kya chalta hai". The
  same three commands are in the Command Palette (**Blind
  Coders: Explain This Airflow DAG Aloud**, **List Airflow
  DAG Tasks Aloud**, **What an Airflow Task Depends On
  Aloud**; 564 commands in total), and "help with airflow"
  (or "help with dag" / "help with packages") speaks the
  phrases.
- **Gradle reader by voice** — "explain this gradle build" reads
  the open build.gradle / build.gradle.kts (or settings.gradle(.kts)
  / gradle.properties), or finds one beside the current file walking
  up to the workspace root, and speaks the plugins with their
  versions (apply false and version-catalog `alias(libs.plugins.…)`
  references marked), the repositories by name (a custom maven URL
  without any credentials or query string), Android basics when
  there is an android block (namespace, compileSdk, minSdk,
  targetSdk, applicationId, versionName/versionCode), the Java and
  Kotlin language versions, dependency and task counts, the modules
  included in the neighbouring settings file, the version catalog
  (gradle/libs.versions.toml: versions, libraries, plugins and
  bundles, capped), the gradle wrapper version, and gradle.properties
  (org.gradle.* settings summarized; secret-looking values — KEY,
  TOKEN, SECRET, PASSWORD — are names only, never spoken). "List
  gradle dependencies" speaks each configuration and coordinate
  capped, with `libs.*` version-catalog references and project
  dependencies named as such; "what gradle tasks are defined" lists
  only tasks the file itself defines (tasks.register/create, task
  definitions, delegated registering, with the type when stated) —
  standard lifecycle tasks like build/test/clean are not invented.
  Groovy and Kotlin DSL are both scanned statically, block tracking
  respecting strings and comments; nothing is evaluated, gradle is
  never run and nothing is downloaded — the summary says so.
  Unbalanced braces or unterminated strings get a spoken warning,
  and a gradle file over one megabyte is refused honestly. Hindi
  too: "gradle build samjhao" / "यह gradle समझाओ", "gradle
  dependencies batao", "gradle ke tasks batao". The same three
  commands are in the Command Palette (**Blind Coders: Explain This
  Gradle Build Aloud**, **List Gradle Dependencies Aloud**, **What
  Gradle Tasks Are Defined Aloud**; 564 commands in total), and
  "help with gradle" (or "help with android build") speaks the
  phrases.
- **sbt reader by voice** — "explain this sbt build" reads the
  open build.sbt (or any other .sbt file), or finds build.sbt
  beside the current file walking up to the workspace root, and
  speaks the name, organization and version, the scalaVersion
  (scoped `ThisBuild / …` included; a variable is named, never
  evaluated) and crossScalaVersions, the sbt version from
  project/build.properties, the lazy val projects capped with
  their dependsOn / aggregate, the sbt plugins from
  project/plugins.sbt capped, enabled plugins, resolvers by
  host only (credentials, path and query dropped), and
  secret-looking settings by name only (KEY, TOKEN, SECRET,
  PASSWORD, credentials — values never spoken). "List sbt
  dependencies" speaks each libraryDependency capped, with %%
  cross-versioned told apart from plain %, % Test style scopes,
  and exclusions counted; expression dependencies are named as
  such. "What scala version does this use" answers from
  scalaVersion and crossScalaVersions, honestly saying when no
  scalaVersion is set instead of assuming a default. Settings
  (:=, +=, ++=), strings including triple-quoted and
  interpolated, and comments are scanned statically; nothing is
  evaluated, sbt is never run and nothing is downloaded — the
  summary says so. Unbalanced brackets or unterminated strings
  get a spoken warning, and an sbt file over one megabyte is
  refused honestly. Hindi too: "sbt build samjhao" / "यह sbt
  समझाओ", "sbt dependencies batao", "scala version batao". The
  same three commands are in the Command Palette (**Blind
  Coders: Explain This sbt Build Aloud**, **List sbt
  Dependencies Aloud**, **What Scala Version Does This Use
  Aloud**; 564 commands in total), and "help with sbt" (or
  "help with scala build") speaks the phrases.
- **Bazel reader by voice** — "explain this bazel build" reads
  the open BUILD / BUILD.bazel, MODULE.bazel, WORKSPACE /
  WORKSPACE.bazel or .bzl file, or finds a BUILD file beside
  the current file with MODULE.bazel / WORKSPACE walking up
  to the workspace root, and speaks the module name and
  version with its bazel_dep dependencies capped (dev ones
  marked) and module extensions, or the workspace name with
  its external repositories capped, and the BUILD targets
  with rule kind and name capped (binary, library and test
  told apart) plus the package default visibility, load()
  statements and exported files. "What targets does this
  bazel file have" lists just the targets, and "what does
  the app target depend on" speaks that target's deps
  capped, its srcs count, visibility and tags, with
  select() noted as conditional and glob() noted rather
  than counted. URLs are spoken as host only (credentials,
  path and query dropped), sha256 hashes are never read
  out, and secret-looking attribute values (KEY, TOKEN,
  SECRET, PASSWORD and friends) are names only, never
  spoken. Bazel is never run and nothing is fetched — the
  summary says so. Unbalanced brackets or unterminated
  strings get a spoken warning, and a bazel file over one
  megabyte is refused honestly. Hindi too: "bazel build
  samjhao" / "यह bazel समझाओ", "bazel targets batao", "app
  target ki dependencies batao". The same three commands are
  in the Command Palette (**Blind Coders: Explain This Bazel
  Build Aloud**, **List Bazel Targets Aloud**, **What a Bazel
  Target Depends On Aloud**; 564 commands in total), and
  "help with bazel" (or "help with starlark" / "help with
  running") speaks the phrases.
- **Terraform reader by voice** — "explain this terraform" reads
  the `.tf` files beside the open file as one module (a Terraform
  module is the folder; at most 20 files, each at most 1 MB, any
  refusal named) and speaks the required Terraform version, the
  backend type only (backend settings are never read out),
  providers with their sources and version constraints, the
  resource count by type, data sources, modules with their
  sources, variables with type and whether a default exists, and
  output names with sensitive ones marked. A default value is
  spoken only for a plain scalar or short list; the default of a
  variable marked `sensitive` or named like a secret (password,
  secret, token, key) is hidden and said so, and map or
  expression defaults are never read out. "List terraform
  resources" speaks `type.name` capped with the rest counted and
  `count` / `for_each` noted; "what variables does this
  terraform need" lists the variables with no default first,
  sensitive ones marked. Strings, heredocs and comments are
  handled properly, interpolations are spoken as "expression",
  and malformed or unbalanced HCL gets a warning rather than a
  silent half-read. Read-only: terraform is never run, state
  files are not read, and `.tfvars` values are not read — those
  files are named as seen but never opened. Hindi too:
  "terraform samjhao", "यह terraform समझाओ", "terraform
  resources batao", "kaun se variables chahiye". The same three
  commands are in the Command Palette (**Blind Coders: Explain
  This Terraform Aloud**, **List Terraform Resources Aloud**,
  **What Variables Does This Terraform Need Aloud**; 564 commands
  in total), and "help with terraform" (or "help with packages")
  lists the phrases.
- **Pulumi project reader by voice** — "explain this pulumi
  project" reads the `Pulumi.yaml` beside the open file,
  walking up to the workspace root (the open file itself when
  it is `Pulumi.yaml` or a `Pulumi.<stack>.yaml` stack file;
  at most 1 MB, refused honestly over that) and speaks the
  project name, runtime (and package manager / entry point
  when declared), the description (capped), the backend host
  only when a backend is set (credentials and path are never
  read out; a local file backend is named without its path),
  the config keys declared in `Pulumi.yaml` with their types
  and defaults, and the stack files found beside it. A
  default is spoken only for a plain scalar or short list on
  a key that is neither marked `secret: true` nor named like
  a secret (password, token, key); those keep their name and
  type only. "List pulumi stacks" speaks each stack name
  (capped, the rest counted) with its config key count;
  stack files contribute config key names only — plain
  values are never read out and `secure:` ciphertext is
  scrubbed before parsing, so it is never spoken. "What
  config does this pulumi project need" lists the declared
  keys, required ones with no default first, secret-marked
  ones named. Malformed YAML is named unreadable rather than
  guessed at. Read-only and offline: pulumi is never run, no
  backend is contacted, and the program code (`index.ts`,
  `__main__.py`, …) is not evaluated, so the resources it
  creates are not inventoried. Hindi too: "pulumi project
  samjhao", "यह pulumi समझाओ", "pulumi stacks batao",
  "pulumi config batao". The same three commands are in the
  Command Palette (**Blind Coders: Explain This Pulumi
  Project Aloud**, **List Pulumi Stacks Aloud**, **What
  Config Does This Pulumi Project Need Aloud**; 564 commands
  in total), and "help with pulumi" (or "help with stacks" /
- **Packer template reader by voice** — "explain this packer
  template" reads the `.pkr.hcl` files beside the open file as
  one template (a Packer template is the folder; at most 20
  files, each at most 1 MB, any refusal named) and speaks the
  required plugins with their versions and source host, the
  sources as `type.name` with key attributes only (region,
  instance type, image name patterns — credentials are never
  kept), the build blocks with the sources they use, their
  provisioners by type and any post-processors. "List packer
  provisioners" speaks them in order: a shell provisioner is
  summarised as an inline command count plus the first program
  (the commands themselves are never read out), scripts and
  ansible playbooks are named, and a file provisioner is
  spoken as source to destination. "What variables does this
  packer template need" lists the variables with no default
  first, sensitive ones marked; a default is spoken only for a
  plain scalar or short list, and the default of a variable
  marked `sensitive` or named like a secret is hidden.
  `.pkrvars` files contribute their variable names only —
  values are never read — and a legacy JSON template is named
  as seen but never opened. Strings, heredocs and comments
  are handled properly, interpolations are spoken as
  "expression", and malformed or unbalanced HCL gets a
  warning rather than a silent half-read. Read-only: packer
  is never run and no image is built. Hindi too: "packer
  template samjhao", "यह packer समझाओ", "packer provisioners
  batao". The same three commands are in the Command Palette
  (**Blind Coders: Explain This Packer Template Aloud**,
  **List Packer Provisioners Aloud**, **What Variables Does
  This Packer Template Need Aloud**; 564 commands in total),
  and "help with packer" (or "help with image template" /
  "help with packages") lists the phrases.
- **Nix flake / shell reader by voice** — "explain this flake"
  reads the `flake.nix` beside the open file, walking up to the
  workspace root (the open file itself when it is a `.nix`
  file; `shell.nix` / `default.nix` companions are read too,
  each at most 1 MB, any refusal named) and speaks the
  description (capped), the inputs with URL host and ref only —
  credentials in a URL are stripped and never read out — the
  `follows` relationships, the outputs it can see without
  evaluating anything (`packages`, `devShells`, `apps`,
  `checks`, `formatter`, `nixosConfigurations`,
  `homeConfigurations`, named with their systems), and the
  systems mentioned. `flake.lock` beside the flake is read for
  locked input names only; hashes in it are never read out.
  "What packages does this shell provide" lists the dev shell
  packages (capped) from the flake's `devShells` or a
  `mkShell` in `shell.nix` / `default.nix`, with `shellHook`
  presence noted but its contents never read out. "List flake
  inputs" names the inputs and their `follows` relationships.
  Secret-looking attribute values are hidden, strings
  (including indented `''...''` strings), comments, `let`/`in`
  and function argument patterns are handled properly, and
  malformed or unbalanced Nix gets a warning rather than a
  silent half-read. Read-only: nix is never run, nothing is
  evaluated or fetched, and no input is downloaded. Hindi too:
  "flake samjhao", "यह nix flake समझाओ", "shell ke packages
  batao", "flake inputs batao". The same three commands are in
  the Command Palette (**Blind Coders: Explain This Nix Flake
  Aloud**, **What Packages Does This Nix Shell Provide Aloud**,
  **List Flake Inputs Aloud**; 564 commands in total), and
  "help with nix" (or "help with flake" / "help with packages")
  lists the phrases.
- **Vagrantfile reader by voice** — "explain this
  vagrantfile" reads the open Vagrantfile, or finds one beside
  the current file walking up to the workspace root (at most
  1 MB, refused honestly over that), and speaks the box and
  box version (a box_url is named by host only, credentials
  and query stripped), the hostname, each provider with its
  memory, cpus and gui setting, the networks (forwarded ports
  guest to host, private/public IPs, DHCP, bridges), the
  synced folders source to guest, and the provisioners in
  order, capped. A shell provisioner is summarized as its
  inline command count plus the first program, or its script
  path — the script itself is never read out; an ansible
  provisioner is named by its playbook, a docker provisioner
  by its images. "What ports does this vagrant box forward"
  lists the forwarded ports capped, and "what provisioners
  does this vagrantfile run" lists them in order with
  `run: "always"` / `run: "never"` and names noted, plus env
  names (values never spoken). Multi-machine
  `config.vm.define` blocks are named per machine, with the
  shared outer config spoken once. Secret-looking values —
  password/token in provisioner args or env, ssh.password —
  are hidden, names only. The Ruby is scanned statically
  (strings, heredocs, symbols, labels and comments respected;
  nothing is evaluated, vagrant is never run and no box is
  downloaded — the summary says so), and unbalanced do/end or
  unterminated strings get a spoken warning. Hindi too:
  "vagrantfile samjhao" / "यह vagrantfile समझाओ", "vagrant ke
  ports batao", "vagrantfile ke provisioners batao". The same
  three commands are in the Command Palette (**Blind Coders:
  Explain This Vagrantfile Aloud**, **What Ports Does This
  Vagrant Box Forward Aloud**, **What Provisioners Does This
  Vagrantfile Run Aloud**; 564 commands in total), and "help
  with vagrant" (or "help with vagrantfile" / "help with
  packages") lists the phrases.
- **Deno config reader by voice** — "explain this deno
  config" reads the open deno.json / deno.jsonc, or finds one
  beside the current file walking up to the workspace root
  (at most 1 MB, refused honestly over that), and speaks the
  package name, version and exports, the task and import
  counts, compilerOptions notable flags (strict, lib, jsx and
  friends), fmt and lint settings summarized, workspace
  members, unstable flags, and nodeModulesDir / vendor. A
  referenced `importMap` (such as import_map.json) is named
  and read from disk beside the config; a remote one is named
  by host only and never fetched, and a missing one is said
  to be missing. Permissions are not in the config — they are
  CLI flags like `--allow-read` — and the summary says so.
  "List deno tasks" names the tasks capped, each command
  summarized as its first program plus argument count (the
  full command is never spoken, env values neither), with
  task dependencies and descriptions when the object form is
  used. "What imports does this deno project map" lists the
  import-map entries capped — the config's own imports plus
  the referenced import map's — each target summarized by
  host/path with URL credentials, query and fragment
  stripped, and scopes noted with their mapping counts; it
  also reads the open file itself when that is an import map.
  deno.json is read as strict JSON and deno.jsonc as JSONC
  (comments and trailing commas honoured); malformed input is
  named unreadable with its line. Read-only: deno is never
  run and nothing is fetched. Hindi too: "deno config
  samjhao" / "यह deno समझाओ", "deno tasks batao", "deno ke
  imports batao". The same three commands are in the Command
  Palette (**Blind Coders: Explain This Deno Config Aloud**,
  **List Deno Tasks Aloud**, **What Imports Does This Deno
  Project Map Aloud**; 564 commands in total), and "help with
  deno" (or "help with import map" / "help with packages")
  lists the phrases.
- **Runtime version reader by voice** — "what node version does
  this project need" reads every source that speaks about node
  and says each one as written: `.nvmrc` / `.node-version`
  (`lts/*`, `v20`, `20.11.0`), the `engines.node` range and
  `volta.node` pin in package.json, a `nodejs` line in
  `.tool-versions`, and the `packageManager` name and version.
  When sources disagree — two pins naming different versions, or
  a pin outside the engines range — it says so and names each
  source; one is never silently picked, and an alias like
  `lts/*` is said to be not exactly comparable. "What runtime
  versions does this project need" lists everything found:
  node, python (`.python-version`), ruby (`.ruby-version`),
  `.tool-versions` entries with comments and multiple versions
  per tool handled, and the package.json fields, capped with
  the rest counted, each with its source file. "What python
  version is pinned" answers from the version files only; the
  pyproject requirement keeps its own phrase, "what python
  version does this need", and Go/Rust versions stay with the
  manifest reader. Discovery starts beside the open file and
  walks up to the workspace root, the nearest file of each kind
  winning; malformed lines are warned about by number, and a
  file over one megabyte is refused honestly. Read-only: these
  are the versions the project asks for — what is installed on
  this machine is not checked, and nothing is installed or
  switched. Hindi too: "node ka kaunsa version chahiye" /
  "इस project को node का कौन सा version चाहिए", "runtime
  versions batao", "python ka kaunsa version pin hai". The same
  three commands are in the Command Palette (**Blind Coders:
  What Node Version Does This Project Need Aloud**, **What
  Runtime Versions Does This Project Need Aloud**, **What
  Python Version Is Pinned Aloud**; 564 commands in total), and
  "help with packages" (or "help with node version" / "help
  with runtime" / "help with nvmrc") lists the phrases.
- **Kubernetes manifest reader by voice** — "explain this
  kubernetes manifest" reads the open file alone when it is
  itself a manifest (a document with `apiVersion` + `kind`),
  otherwise the `.yaml` / `.yml` files beside the open file
  together (at most 20 files, each at most 1 MB, any refusal
  named; multi-document `---` files and `kind: List` items
  count). Per resource it speaks the kind, name and namespace
  plus the essentials: Deployment / StatefulSet / DaemonSet
  replicas and containers with images and ports, Service type,
  ports and selector, Ingress hosts and paths (capped),
  ConfigMap key names only, Secret type and key names only —
  Secret values are never read out, and neither are ConfigMap
  values — Job / CronJob schedule, PersistentVolumeClaim
  storage request and access modes, and HorizontalPodAutoscaler
  min/max and target. Unknown kinds are named with name and
  namespace only, a malformed YAML document is named unreadable
  while the others still read, and documents without
  `apiVersion` + `kind` are counted and skipped. "What
  containers does this run" speaks container names and images
  with resource requests/limits and env var names only (env
  values are never spoken; envFrom sources are named), and
  "list kubernetes resources" names every kind/name, capped.
  Read-only and offline: kubectl is never run and no cluster is
  contacted. Hindi too: "kubernetes manifest samjhao", "यह
  manifest समझाओ", "kaun se containers chalte hain". The same
  three commands are in the Command Palette (**Blind Coders:
  Explain This Kubernetes Manifest Aloud**, **What Containers
  Does This Run Aloud**, **List Kubernetes Resources Aloud**;
  564 commands in total), and "help with kubernetes" (or "help
  with packages") lists the phrases.
- **Helm chart reader by voice** — "explain this helm chart"
  finds `Chart.yaml` beside the open file, walking up folder
  by folder to the workspace root (the open file itself counts
  when it is `Chart.yaml` or `values.yaml`, unsaved changes
  included), and speaks the chart name, version, app version,
  type (application or library), description (capped),
  maintainers (capped), the `kubeVersion` constraint, and
  every dependency with its version and repository host only —
  credentials embedded in a repository URL are stripped and
  never spoken, conditions and tags are noted, and a
  `Chart.lock` beside it has its pinned versions read too.
  "What values does this chart take" lists the top-level
  `values.yaml` keys (capped) with the type of each — map,
  list, string, number, bool — speaking scalar defaults only
  for non-secret-looking keys: a secret-looking key (password,
  apiKey, token…) is named with its value hidden, never read
  out. The image repository and tag, replica count and
  service type are called out when present. "What templates
  does this chart have" lists the `templates/` files (capped)
  with the literal `kind:` of each where one is written —
  `NOTES.txt` and `_helpers.tpl` are noted as notes and
  helpers, test templates as tests. Templates are listed as
  written: Go template expressions are never evaluated and
  nothing is rendered. A malformed `Chart.yaml` is named
  unreadable rather than guessed at, and any of the three
  files over 1 MB is refused by name. Read-only and offline:
  helm is never run and no cluster or chart repository is
  contacted. Hindi too: "helm chart samjhao", "यह chart
  समझाओ", "chart ki values batao". The same three commands
  are in the Command Palette (**Blind Coders: Explain This
  Helm Chart Aloud**, **What Values Does This Chart Take
  Aloud**, **What Templates Does This Chart Have Aloud**;
  564 commands in total), and "help with helm" (or "help with
  chart" / "help with values" / "help with packages") lists
  the phrases.
- **Kustomize reader by voice** — "explain this
  kustomization" finds `kustomization.yaml`,
  `kustomization.yml` or `Kustomization` beside the open
  file, walking up folder by folder to the workspace root
  (the open file itself counts when it is one of those
  names, unsaved changes included), and speaks the
  namespace, name prefix and suffix, the common label and
  annotation keys (keys only, values not read), and the
  resources, legacy bases and components (capped) — local
  paths named as written, remote entries reduced to their
  host only, credentials stripped and never fetched. It
  also speaks the image overrides (name to new name, new
  tag, or a digest noted as set, never read out), replica
  overrides, the patch count with each patch's written
  target, and the `configMapGenerator` / `secretGenerator`
  names with their env files — generator literal values are
  never read, only names, env files and counts are spoken.
  "What images does this kustomization override" lists the
  image overrides (capped), and "what patches does this
  kustomization apply" lists each patch as inline or a
  named file with its target kind and name (capped) — patch
  content is never read out. A malformed kustomization file
  is named unreadable rather than guessed at, and a file
  over 1 MB is refused by name. Read-only and offline:
  kustomize and kubectl are never run, nothing is rendered
  (the rendered output is not produced here), no remote
  base is fetched, and no cluster is contacted. Hindi too:
  "kustomization samjhao", "यह kustomize समझाओ",
  "kustomize ke patches batao". The same three commands are
  in the Command Palette (**Blind Coders: Explain This
  Kustomization Aloud**, **What Images Does This
  Kustomization Override Aloud**, **What Patches Does This
  Kustomization Apply Aloud**; 564 commands in total), and
  "help with kustomize" (or "help with kustomization" /
  "help with overlay" / "help with packages") lists the
  phrases.
- **Skaffold config reader by voice** — "explain this
  skaffold config" finds `skaffold.yaml` or `skaffold.yml`
  beside the open file, walking up folder by folder to the
  workspace root (the open file itself counts when it is
  one of those names, unsaved changes included), and speaks
  each config in the file (several configs separated by
  `---` are all read): its apiVersion and name, the build
  artifacts (capped) with their context, dockerfile and
  build type — docker, buildpacks, bazel, kaniko or custom,
  a custom build command summarized as its first program
  only, never in full — the tag policy, the deploy type
  (kubectl manifests, kustomize paths, or helm releases
  named), the port-forward entries, and the profiles named
  with their activation conditions. Secret-looking env
  values in an activation condition are hidden, and
  buildArgs / helm setValues values are counted only, never
  read. "What artifacts does skaffold build" lists the
  artifacts with their build types (capped), and "what
  profiles does this skaffold config have" lists the
  profiles with their activation conditions (capped). A
  malformed skaffold file is named unreadable rather than
  guessed at, and a file over 1 MB is refused by name.
  Read-only and offline: skaffold is never run, nothing is
  built or deployed, and no cluster is contacted. Hindi
  too: "skaffold config samjhao", "यह skaffold समझाओ",
  "skaffold artifacts batao". The same three commands are
  in the Command Palette (**Blind Coders: Explain This
  Skaffold Config Aloud**, **What Artifacts Does Skaffold
  Build Aloud**, **What Profiles Does This Skaffold Config
  Have Aloud**; 564 commands in total), and "help with
  skaffold" (or "help with skaffold config" / "help with
  packages") lists the phrases.
- **Tiltfile reader by voice** — "explain this
  tiltfile" finds the `Tiltfile` beside the open file,
  walking up folder by folder to the workspace root (the
  open file itself counts when it is a Tiltfile, unsaved
  changes included), and speaks the images built
  (docker_build and custom_build refs capped, with their
  contexts and dockerfiles), the Kubernetes YAML files
  named by k8s_yaml, the helm charts named (never
  rendered here), the k8s resources with their port
  forwards, the local resources, the contexts named by
  allow_k8s_contexts (or that none is written), and the
  extensions loaded with load() and extension_repo().
  "What images does tilt build" lists the image refs
  (capped) with live_update steps counted by name, and
  "what local resources does this tiltfile define" lists
  the local resources (capped) with each serve_cmd / cmd
  summarized as its first program only and its deps —
  commands are never read in full. Secret-looking kwarg,
  dict and assignment values are hidden, names only, and
  URLs are read as host only. A malformed or unbalanced
  Tiltfile is warned about by line rather than guessed
  at, and a file over 1 MB is refused by name. Read-only
  and offline: tilt is never run and no cluster is
  contacted. Hindi too: "tiltfile samjhao", "यह tiltfile
  समझाओ", "tilt images batao". The same three commands
  are in the Command Palette (**Blind Coders: Explain
  This Tiltfile Aloud**, **What Images Does Tilt Build
  Aloud**, **What Local Resources Does This Tiltfile
  Define Aloud**; 564 commands in total), and "help with
  tilt" (or "help with tiltfile" / "help with packages")
  lists the phrases.
  Kustomization Apply Aloud**; 564 commands in total), and
  "help with kustomize" (or "help with kustomization" /
  "help with overlay" / "help with packages") lists the
  phrases.
- **Dagger module reader by voice** — "explain this dagger
  module" finds `dagger.json` beside the open file, walking
  up folder by folder to the workspace root (the open file
  itself counts when it is `dagger.json`, unsaved changes
  included), and speaks the module name, SDK, engine
  version and source folder, the dependencies (capped) —
  local sources named as written, remote sources reduced
  to their host only, credentials stripped and never
  fetched — and the functions found by scanning the source
  folder statically (capped, each with its file): Python
  `def`s under `@function`, TypeScript methods under
  `@func`, and exported Go methods in files that import
  dagger. Only file names and function names are read; the
  code is never evaluated or run, and secret-looking values
  are hidden rather than read out. "List dagger functions"
  groups the function names by file (capped), and "what
  dependencies does this dagger module use" names each
  dependency with its source host and path summarized,
  credentials stripped. A malformed `dagger.json` is named
  unreadable rather than guessed at, and a file over 1 MB
  is refused by name. Read-only and offline: dagger is
  never run, no engine is started, and no dependency is
  fetched. Hindi too: "dagger module samjhao", "यह dagger
  समझाओ", "dagger functions batao". The same three
  commands are in the Command Palette (**Blind Coders:
  Explain This Dagger Module Aloud**, **List Dagger
  Functions Aloud**, **What Dependencies Does This Dagger
  Module Use Aloud**; 564 commands in total), and "help
  with dagger" (or "help with dagger module" / "help with
  packages") lists the phrases.
- **Misheard-command repair by voice** — when speech
  recognition garbles a command, "repair this command reed
  this fail" speaks what you probably meant ("read file")
  with a confidence, instead of the command just failing.
  Repair fixes common ASR confusions (reed/read, fail/file,
  rite/write, clothes/close, safe/save, lion/line,
  era/error, comet/commit, bush/push), Hinglish variants
  ("file khol do", "error bata do", "tab band karo") and
  Devanagari ("फ़ाइल खोल दो", "गलती बताओ"), then
  fuzzy-matches against a curated catalogue of core Blind
  Coders phrases across reading, editing, git, terminal,
  errors and help. One clear match is read back for you to
  say yourself; two close matches become a spoken
  clarification ("Did you mean 1: … or 2: …? Say the
  command again clearly"); nothing close is an honest "I
  could not repair that" with the nearest suggestions.
  Safety: repair **never executes** the repaired command —
  when the likely command is destructive (delete, commit,
  push, run, kill), it warns you and you must say the full
  command yourself. "List common mishearings" speaks the
  confusions repair knows, and "how does command repair
  work" explains it and its limits (core commands only,
  not every phrase). Hindi too: "ye command theek karo …",
  "command repair karo …", "यह command ठीक करो …",
  "mishearings batao", "command repair samjhao". The same
  three commands are in the Command Palette (**Blind
  Coders: Repair a Misheard Command Aloud**, **List Common
  Mishearings Aloud**, **Explain How Command Repair Works
  Aloud**; 564 commands in total), and "help with command
  repair" (or "help with misheard" / "help with voice")
  lists the phrases.
- **Listening-budget summariser by voice** — listening time
  is the scarce resource, so "summarise this file in 30
  seconds" (or "give me a one minute summary") speaks an
  answer that fits that budget at a stated rate (150 words
  per minute in English, 120 in Hindi), framing included.
  Facts are extracted statically — file name, language and
  line count, the opening comment or docstring, exports or
  public symbols, functions and classes (capped), imports,
  TODO/FIXME markers and error-prone markers — ranked by
  importance, with the lowest-ranked facts dropped from
  the first chunk into budget-sized continuations: "continue
  the summary" speaks the next chunk, and says honestly
  when that was everything or no summary is in progress.
  A generic "give me a brief summary of this file" defaults
  to 30 seconds and says so. "How long will this take to
  hear" estimates the listening time for the selection when
  one is made, otherwise the whole file, with the rate
  assumption stated. Extractive, not semantic: it reports
  what is visibly in the file, never guesses what the code
  means, and secret-looking lines (password, token or key
  assignments, long opaque blobs) are never included.
  Read-only and offline; no AI is called. Hindi too: "30
  second mein summary do", "ek minute ki summary batao",
  "30 सेकंड में सारांश दो", "सारांश आगे सुनाओ". The same
  three commands are in the Command Palette (**Blind
  Coders: Summarise This File in 30 Seconds Aloud**,
  **Continue the Summary Aloud**, **How Long Will This
  Take to Hear Aloud**; 564 commands in total), and "help
  with listening budget" (or "help with timed summary" /
  "help with summary") lists the phrases.
  Module Use Aloud**; 564 commands in total), and "help
  with dagger" (or "help with dagger module" / "help with
  packages") lists the phrases.
- **Capability-aware workflow planner by voice** — instead
  of one command at a time, "plan how to fix this error"
  (or "make a plan to add a feature") plans a whole task
  as ordered spoken steps, each step naming the exact
  voice phrase to say next. It can plan six workflows:
  fix a failing test, understand a new codebase, add a
  feature safely, review before committing, debug an
  error, and ship a release; "list workflows" hears them
  all, and an unknown goal is answered honestly with that
  list rather than guessed at. The plan is adjusted to
  what this workspace can actually do, checked from
  workspace markers only (a `.git` entry, a test or build
  script named in `package.json`, a `tsconfig.json`, a
  README): with no test script, test steps fall back to
  running the build or listing scripts; with no AI key,
  AI steps fall back to the deterministic explain
  commands; outside a git repository, git steps are
  skipped and the plan says why. Whether an AI key is set
  cannot be checked without reading a key value, so the
  planner says that honestly instead of guessing, and it
  never reads or speaks any key. "What am I missing for
  this workflow" speaks the present, missing and unknown
  capabilities with their fallback notes. The planner
  only plans: it never executes a step, never commits,
  pushes or runs anything, and commit/push steps are
  flagged destructive, happening only on your own
  explicit command. Hindi too: "feature add karne ka plan
  banao", "feature add करने का plan बनाओ" — answers in
  Devanagari, step phrases verbatim. The same three
  commands are in the Command Palette (**Blind Coders:
  Plan a Workflow Aloud**, **List Workflows I Can Plan
  Aloud**, **What Am I Missing for This Workflow Aloud**;
  564 commands in total), and "help with workflow
  planner" (or "help with planner" / "help with summary")
  reaches the summary topic.
- **Code complexity reader by voice** — you cannot glance
  at a file to see which function is a monster, so "how
  complex is this file" (or "explain complexity of this
  file") measures the open file and speaks the function
  count, the average score and the worst function. "What
  is the most complex function here" names it with its
  line, score and why — branch count, nesting depth,
  parameter count and length — and "list complex
  functions" reads only the functions above the complex
  threshold (score above 10; 5 or under is simple, 6–10
  moderate, 11–20 complex, over 20 very complex), worst
  first and capped, saying honestly when none qualify.
  The score is a heuristic estimate from counting branches
  in the text (if/else if, for, while, case, catch, `&&`,
  `||` and ternaries; Python uses `elif`, `except`,
  `and`/`or` and indentation for nesting), not a full
  parse: strings and comments are ignored, a nested named
  function is scored on its own, anonymous inline
  callbacks count toward their enclosing function, and
  secret-looking lines contribute nothing — only function
  names, line numbers and counts are ever spoken, never
  line contents. Read-only and offline; no AI is called.
  Hindi too: "is file ki complexity batao", "sabse
  complex function kaun sa hai", "complex functions
  batao", "इस फ़ाइल की जटिलता बताओ" — answers in
  Devanagari. The same three commands are in the Command
  Palette (**Blind Coders: Explain Complexity of This
  File Aloud**, **What Is the Most Complex Function Here
  Aloud**, **List Complex Functions Aloud**; 564 commands
  in total), and "help with complexity" (or "help with
  complex functions" / "help with reading") reaches the
  reading topic.
  564 commands in total), and "help with workflow
  planner" (or "help with planner" / "help with summary")
  reaches the summary topic.
- **Public API surface reader by voice** — "what does
  this module export" (or "explain the public api here")
  reads the open file's exports and speaks them grouped
  by kind with a total: functions with parameter names
  (capped, with the remainder counted), async and
  deprecated markers and annotated return types, classes
  with their bases, constants, interfaces, types, enums,
  re-exports with their source named (host/path only,
  never followed, credentials and query strings stripped)
  and the default export. "List exported functions" reads
  only the functions, and "what is the default export"
  names it or honestly says there is none. TypeScript and
  JavaScript export forms are covered (named, aliased and
  `type` export lists, `export *`, default named or
  anonymous, CommonJS), and Python reads `__all__` when
  present, otherwise the public top-level functions,
  classes and constants, with underscore-private names
  left out. Each group is capped with the remainder
  counted. It is a heuristic reading of the export
  statements, not a type checker, so inferred types are
  not shown; constant values and parameter defaults are
  never spoken, so an exported key's value cannot leak.
  Read-only and offline; no AI is called. Hindi too: "ye
  module kya export karta hai", "is file ke exports
  batao", "exported functions batao", "default export
  kya hai", "इस file के exports बताओ" — answers in
  Devanagari. The same three commands are in the Command
  Palette (**Blind Coders: What Does This Module Export
  Aloud**, **List Exported Functions Aloud**, **What Is
  the Default Export Aloud**; 564 commands in total), and
  "help with exports" (or "help with public api" / "help
  with reading") reaches the reading topic.
- **Error memory by voice** — "have I seen this error
  before" checks the error at your cursor (or the nearest
  problem in the file; no problem means an honest "no
  error here") against the errors Blind Coders has
  remembered this session, and answers with how many
  times it has come up, when it was last seen, and the
  fix note you recorded last time, if any. The same error
  in another file, at another line, or about a different
  quoted name still matches: messages are fingerprinted
  with paths, line and column numbers, addresses and
  numbers stripped and the error code or class kept, and
  near-duplicates match by token overlap. Asking records
  the current sighting. "Remember this error …" records
  an error from spoken text, and "remember the fix was …"
  attaches a fix note to the most recent remembered
  error, spoken back next time it appears. "What errors
  keep coming back" lists the five most frequent with
  counts and last-seen times. "Forget remembered errors"
  (exact phrase only) clears the memory and confirms
  aloud; a negated forget forgets nothing. Secret-looking
  content — passwords, tokens, keys, Bearer values,
  credential URLs, long blobs — is redacted before
  anything is stored, so the remembered form never
  contains the secret. Memory is in-memory only: it
  resets when the editor reloads and is never written to
  disk. Hindi too: "kya ye error pehle dekha hai",
  "क्या यह error पहले देखा है", "kaun se errors baar baar
  aate hain", "याद किए errors भूल जाओ" — answers in
  Devanagari. The same three commands are in the Command
  Palette (**Blind Coders: Have I Seen This Error Before
  Aloud**, **What Errors Keep Coming Back Aloud**,
  **Forget Remembered Errors Aloud**; 564 commands in
  total), and "help with error memory" (or "help with
  remembered errors" / "help with errors") reaches the
  errors topic.
- **Release-notes drafter by voice** — the changelog reader
  reads `CHANGELOG.md`; this drafts the next notes from git
  history instead. "Draft release notes" (or "what changed
  since the last release") reads the commits since the last
  tag — the whole history when there is no tag, and it says
  so — and speaks them grouped: breaking changes first
  (a conventional-commit `!` or a `BREAKING CHANGE` footer),
  then new features, fixes, performance and other changes,
  with counts, the date range and the author count. Merge
  commits are counted and skipped, duplicate subjects are
  spoken once, each group is capped with "and N more", at
  most 200 commits are read with truncation stated, and
  secret-looking text in a subject (token shapes, credential
  URLs) is redacted before it is spoken; author emails are
  never read. "What new features since the last release"
  speaks the features only, and "any breaking changes since
  the last release" answers honestly when there are none.
  No commits since the tag and a folder that is not a git
  repository both get honest answers. Draft only: it never
  writes the changelog, creates a tag, or pushes, and says
  so. Hindi too: "release notes ka draft banao", "pichle
  release ke baad kya badla", "रिलीज़ नोट्स का draft बनाओ",
  "पिछली रिलीज़ के बाद कोई breaking changes हैं क्या" —
  answers in Devanagari. The same three commands are in the
  Command Palette (**Blind Coders: Draft Release Notes
  Aloud**, **What New Features Since the Last Release
  Aloud**, **Any Breaking Changes Since the Last Release
  Aloud**; 564 commands in total), and "help with draft
  release notes" (or "help with breaking changes" / "help
  with since last release") reaches the git topic.
- **Diff risk review by voice** — before committing, "review
  my changes for risks" (or "is it safe to commit") reads
  your uncommitted diff (staged plus unstaged) and speaks a
  verdict first, then files changed, insertions, deletions,
  the riskiest files, and the flags: secret-looking
  additions (password/token/key assignments, bearer tokens,
  private key headers, credential URLs — only the file and
  kind are spoken, never the value), debug leftovers
  (console.log, debugger, print), new TODO/FIXME markers,
  large deletions, binary files, lockfile or generated-file
  changes, whitespace-only changes, untracked files that
  were not scanned, and source changed without tests (or
  tests without source — a stated heuristic, not a
  certainty). "What risky things are in my changes" speaks
  the flags only, capped with "and N more"; "which files
  changed the most" ranks files by lines added and removed.
  A clean tree and a folder that is not a git repository
  both get honest answers. Review only: it never commits,
  stages, or modifies anything, and says so. Hindi too:
  "kya commit karna safe hai", "क्या commit करना safe है",
  "mere changes mein kya risky hai", "कौन सी files सबसे
  ज़्यादा बदली हैं" — answers in Devanagari. The same three
  commands are in the Command Palette (**Blind Coders:
  Review My Changes for Risks Aloud**, **What Risky Things
  Are in My Changes Aloud**, **Which Files Changed the Most
  Aloud**; 564 commands in total), and "help with diff
  risk" (or "help with safe to commit" / "help with risky
  changes") reaches the git topic.
- **Where was I by voice** — after an interruption you cannot
  glance at the screen to recover context, so "where was I"
  (or "catch me up" / "what was I doing") speaks one ranked
  catch-up briefing: a time-of-day greeting, the active file
  and cursor line with any selection size, what needs
  attention (errors with the worst file first, then unsaved
  files, uncommitted changes, warnings, a behind branch),
  the open editors with active/unsaved marks (dirty ones
  named first, capped with "and N more"), git branch with
  ahead/behind and uncommitted counts, and your last voice
  command. "What is open right now" speaks just the editors;
  "what needs attention" just the ranked attention list.
  Every part is honest about what it could not read — a
  missing source is spoken as not available or unknown, and
  "nothing needs attention" is only claimed when errors,
  unsaved files and git were all actually checked.
  Secret-looking filenames (`.env` and friends) are named
  generically as "a secret file", never spoken. Read-only:
  it changes nothing. Hindi too: "main kahan tha", "मैं कहाँ
  था", "abhi kya khula hai", "kis par dhyaan dun" — answers
  in Devanagari. The same three commands are in the Command
  Palette (**Blind Coders: Where Was I Aloud**, **What Is
  Open Right Now Aloud**, **What Needs Attention Aloud**; 564 commands in total), and "help with where was i" (or "help
  with catch me up" / "help with needs attention") reaches
  the voice topic.
- **Dependency lockfile health by voice** — you cannot
  scan a lockfile visually, so "explain this lockfile"
  (or "dependency health" / "how healthy are my
  dependencies") reads the open lockfile, or the first
  `package-lock.json`, `yarn.lock` or `pnpm-lock.yaml` in
  the workspace root, and speaks the total package count,
  direct versus transitive when the format records it,
  how many packages appear at several versions, how many
  run install scripts, deprecated packages, the download
  hosts (host only — a URL's credentials are stripped and
  never spoken, and a non-registry host is flagged) and
  entries with no integrity hash. "What duplicate
  packages are there" names each duplicated package with
  its versions, capped; "which packages run install
  scripts" names the packages whose install runs code.
  npm lockfileVersion 1, 2 and 3, yarn.lock v1 and the
  pnpm packages section are read best-effort: yarn.lock
  records neither direct/transitive nor install scripts
  and says so, a malformed file is refused plainly, and
  a lockfile over 5 MB is refused by name rather than
  read in part. Fully offline and read-only: no
  vulnerability database is checked and it is not a
  security audit, and it says so every time. Hindi too:
  "lockfile ki health batao", "duplicate packages kaun
  se hain", "kaun se packages install script chalate
  hain", "इस lockfile को समझाओ" — answers in Devanagari.
  The same three commands are in the Command Palette
  (**Blind Coders: Explain This Lockfile Aloud**, **What
  Duplicate Packages Are There Aloud**, **Which Packages
  Run Install Scripts Aloud**; 564 commands in total),
  and "help with lockfile" (or "help with dependency
  health" / "help with packages") reaches the packages
  topic.
- **Tasks and scripts by voice** — "list tasks" (or "list tasks and
   scripts", "what can i run") hears every VS Code task and
   package.json script together, counts first, running ones and
   build/test groups marked, long lists capped with "and N more";
   a script VS Code already surfaces as a task is listed once.
   "Run task lint", "run the lint task", "run script dev" and
   "run the dev script" run a known name directly (a script runs
   as `npm run dev`, `yarn run dev` or `pnpm run dev` for the
   project's detected manager; spoken punctuation works, "compile
   dash watch"). Safety: a name matching several entries runs
   none and reads the candidates back; an unknown name never
   invents a shell command — one close entry ("run task biuld")
   is only a proposal, read back for a spoken "yes" (it expires
   after two minutes, "no" cancels, and the entry must still
   exist at confirm time), and a name with nothing close to it
   runs nothing. "Build" runs the default or only build task, or
   a build script; several build tasks with no default run none,
   and with no build task or script at all the old blind
   `npm run build` fallback is now a read-back proposal that
   needs a yes. A task already running is not started twice.
   "Stop task" stops the only running task, "stop the build
   task" stops that one; several running with no name, or an
   ambiguous or unknown name, stops none and reads the running
   list back. Hindi too: "टास्क दिखाओ" / "task dikhao", "टास्क और
   स्क्रिप्ट दिखाओ" / "task aur scripts dikhao", "lint टास्क
   चलाओ" / "task chalao lint", "dev script chalao", "टास्क बंद
   करो" / "task band karo", "बिल्ड बंद करो" / "build rok do",
   "हाँ टास्क चलाओ" / "task mat chalao". The same five commands
   are in the Command Palette (**Blind Coders: List Tasks and
   Scripts Aloud**, **Run Task or Script by Name**, **Stop
   Running Task** and friends; 564 commands in total), and
   "help with tasks" speaks the phrases.
- **Comments, TODOs and docstrings by voice** — "add a comment above
   this line saying fix this later" inserts the comment on its own
   line above the cursor, in the file's own syntax (`//`, `#`, `--`,
   `<!-- -->`, `/* */`), at that line's indent, and leaves the cursor
   on the line it was on; the older "add a comment saying …" still
   inserts at the cursor. "Add a TODO fix the token check" does the
   same with a `TODO:` marker (a bare "add a TODO" leaves the marker
   to fill in). "List TODOs" reads this file's TODO/FIXME/XXX markers
   with line numbers; "list TODOs in the workspace" searches the
   workspace (dependency and build folders, binary and very large
   files skipped; the scan caps at 200 files and says so when it
   stops there), naming file and line for each, ten read out and the
   rest counted. It is a text scan, so a TODO inside a string is
   listed too. "Add a docstring for this function" drops a skeleton
   for the function under the cursor — JSDoc above a
   JavaScript/TypeScript function, a triple-quoted docstring inside a
   Python one — with the real parameter names and TODO placeholders
   to dictate over, never invented prose; if a docstring is already
   there it says so and adds nothing. Hindi too: "इस लाइन के ऊपर
   टिप्पणी जोड़ो …" / "is line ke upar comment jodo …", "टूडू जोड़ो …"
   / "todo jodo …", "मेरे टूडू पढ़ो" / "mere todo padho", "पूरे
   प्रोजेक्ट के टूडू पढ़ो" / "poore project ke todo padho", "इस
   फ़ंक्शन के लिए डॉकस्ट्रिंग जोड़ो" / "is function ke liye docstring
   jodo". The same five commands are in the Command Palette (**Blind
   Coders: Add a Comment Above This Line**, **Add a TODO Above This
   Line**, **List TODOs in This File Aloud**, **List TODOs in the
   Workspace Aloud**, **Add a Docstring Skeleton for This
   Function**), and "help with comments" lists the phrases.
- **Selecting and editing lines by voice** — "select this line",
   "select this function" and "select this block" select whole lines
   and speak the exact span ("Selected function login, lines 1 to
   7"), so what is selected is never a guess. Function selection
   uses the language's symbol provider when it has one, and falls
   back to a signature + brace/indentation scan; a block is the
   innermost `{ … }` around the cursor, or the indentation block in
   Python. Line editing acts on the selected lines, or the cursor
   line when nothing is selected: "duplicate this line" copies it
   below and selects the copy, "move this line up/down" swaps it
   with its neighbour (and says so at the top/bottom of the file),
   "toggle comment" comments or uncomments in the file's own syntax
   (`//`, `#`, …), and "indent/outdent this line" moves one level.
   Delete is destructive, so it never happens on the first ask:
   "delete this line" reads the line back ("Delete line 5: return
   token;? Say yes to delete it, or no to keep it") and only a yes
   deletes — if the lines changed while waiting, confirming refuses
   instead of deleting something you did not hear. Hindi too: "यह
   लाइन चुनो" / "yeh line chuno", "यह फ़ंक्शन चुनो" / "yeh function
   chuno", "यह ब्लॉक चुनो" / "yeh block chuno", "यह लाइन हटाओ" /
   "line hatao" then "हाँ" / "haan" (or "लाइन मत हटाओ" / "line mat
   hatao" to keep it), "यह लाइन दोहराओ" / "line dohrao", "लाइन ऊपर
   ले जाओ" / "line upar le jao", "लाइन नीचे ले जाओ" / "line neeche
   le jao", "कमेंट टॉगल करो" / "comment toggle karo", "इंडेंट करो" /
   "indent karo", "इंडेंट घटाओ" / "indent ghatao". The same twelve
   commands are in the Command Palette (**Blind Coders: Select This
   Line**, **Select This Function**, **Select This Block**, **Delete
   This Line (Reads It Back, Asks First)**, **Duplicate This Line**,
   **Move This Line Up/Down**, **Toggle Comment on This Line**,
   **Indent/Outdent This Line** and the confirm/cancel pair), and
   "help with editing" (or "help with selection") lists the phrases.
- **Multiple cursors by voice** — "add cursor above" and "add
   cursor below" stack another cursor one line past the outermost
   one (say it again to keep extending), copying a single-line
   selection's span and clamping the column to shorter lines, and
   speak where it landed ("Added a cursor below, on line 4. 2
   cursors now"); at the top or bottom of the file they say so
   instead of failing silently. Bare "select all occurrences"
   selects every whole-word occurrence of the word at the cursor
   (or of the current selection) — one cursor on each, ready to
   type over them all at once — while "select all occurrences of
   login" keeps selecting the named text. "How many cursors"
   reads the count and the lines back, and "collapse cursors"
   drops back to the primary cursor. Hindi too: "ऊपर कर्सर जोड़ो"
   / "upar cursor jodo", "नीचे कर्सर जोड़ो" / "neeche cursor
   jodo", "सभी ऑकरेंस चुनो" / "saare occurrences chuno", "कितने
   कर्सर हैं" / "kitne cursor hain", "कर्सर एक करो" / "cursor ek
   karo". The same five commands are in the Command Palette
   (**Blind Coders: Add Cursor Above**, **Add Cursor Below**,
   **Select All Occurrences of Word at Cursor**, **How Many
   Cursors**, **Collapse Cursors to One**), and "help with
   multiple cursors" lists the phrases.
- **Tabs and editor windows by voice** — "list open tabs" (or
  "what files are open") reads every tab across every split,
  numbered, with the active one and any unsaved changes named;
  two open files with the same name get their folder paths spoken
  so they can be told apart. "Switch to tab auth", "switch to
  tab 2", "switch to the second tab", "next tab" and "previous
  tab" (wrapping at the ends) move focus and read the landing
  back — an ambiguous name lists the candidates instead of
  guessing, and bare "switch to auth" still means a branch
  checkout. "Close tab", "close tab auth" and "close tab 2" close
  a clean tab at once; a tab with unsaved changes is never closed
  on the first ask and never through VS Code's visual Save /
  Don't Save dialog — it says what would be lost and waits for a
  spoken "yes" (the proposal expires after two minutes and is
  re-checked, so a file saved in the meantime just closes
  cleanly; "no" keeps it). The older "close editor" / "बंद करो"
  gets the same guard. "Split editor", "split editor down" and
  "focus the other editor group" drive the windows themselves.
  Honest limit: text and diff tabs can be focused by voice;
  notebook, custom-editor and webview tabs are listed and can be
  closed, but the VS Code API cannot activate one, so switching
  to one says so. Hindi too: "खुली फ़ाइलें दिखाओ" / "khuli files
  dikhao", "टैब 2 पर जाओ" / "tab do par jao", "auth टैब पर जाओ",
  "अगला टैब" / "agla tab", "टैब auth बंद करो" / "auth tab band
  karo", "हाँ टैब बंद करो" / "tab band mat karo", "एडिटर बांटो" /
  "editor neeche baanto", "दूसरी विंडो पर जाओ" / "dusre editor
  par jao". The same ten commands are in the Command Palette
  (**Blind Coders: List Open Tabs Aloud**, **Switch to Tab by
  Name or Number**, **Close Tab (Asks Before Discarding Unsaved
  Changes)**, **Split Editor Right** and friends; 564 commands
  in total), and "help with tabs" speaks the phrases.
- **Audio cues (earcons)** — short tones generated locally, no key or
   network: an ascending chime when a build task passes, a descending
   tone when a test task fails, a double beep when new errors appear in
   the active file, a blip for an accepted command and one for listening
   start. A passing test plays no cue (there is no "test passed" tone,
   and reusing the build chime would mislabel it). Silence them all with
   `blindCoders.earconsEnabled: false`.
- **Hindi command words** — the core commands work in Hindi too, in
   Devanagari and in transliteration (Hinglish): "फ़ाइल खोलो auth" /
   "file kholo auth", "लाइन ४२ पर जाओ" / "line bayalees par jao",
   "सहेजो" / "save karo", "चलाओ", "रुको", "अगली गलती" / "agli
   galti", "टेस्ट चलाओ", "लिखो …" / "likho …" to dictate, "मैं कहाँ
   हूँ" / "main kahan hoon" (where am I), plus git,
   debugging, diff review, test results, refactoring (rename,
   format, organize imports, quick fixes), the test runner
   ("इस फ़ाइल में टेस्ट चलाओ", "फेल हुए टेस्ट फिर चलाओ"), the file explorer
   ("फ़ाइलें दिखाओ", "फ़ाइल हटाओ" — see below), and the display commands
   ("हाई कंट्रास्ट चालू करो", "टेक्स्ट बड़ा करो"). Devanagari digits
   and Hindi number words (बयालीस = 42) work for line numbers, and so
   do their Roman spellings (bayalees / bayaalees / bayalis = 42).
   Command words only — this is not translation; translation pairs
   are separate (see above).
- **Read for braille** — "read for braille" copies the selection (or the
   current line) into a new plain-text document with numbered lines and
   no decoration, which your screen reader can send to a refreshable
   braille display. Honest limit: no VS Code extension API can drive a
   braille display directly — the OS screen reader (NVDA/JAWS/VoiceOver/
   BRLTTY) owns the hardware; what the extension can do is give it clean
   text and turn on `editor.accessibilitySupport` (see `docs/PLAN.md`).
- **Live braille view** — "show braille" renders the current line (or the
   selection) as braille cells in a live document: computer braille by
   default (one cell per character, so code is unambiguous), or Grade 1
   UEB with `blindCoders.brailleGrade: "grade1"`. "Pan braille
   forward/back" moves one display-width at a time (`blindCoders.brailleDisplayWidth`, default 40 cells), and "route to braille cell
   5" puts the cursor on the source character behind that cell. The
   screen reader (Narrator/NVDA/JAWS) is what sends the view to the
   display; a live display has not been tested yet — that still needs a
   real Windows PC and a real display.

## Voice file explorer

Browse, open, create, rename and delete files entirely by ear:

| Say | Does |
|---|---|
| list files | Speak the project root: folder/file counts first, then names (folders first). `.git` and `node_modules` are skipped and the skip is announced |
| list files in src | Speak one folder the same way (a fuzzy folder name works; an ambiguous one names the candidates) |
| list files here | Speak the folder holding the open file |
| list folders | Speak only the folders |
| recent files | Speak the files you opened most recently, numbered, most recent first (remembered per project across restarts; deleted files drop off) |
| open most recent file | Reopen the last file before this one |
| open file auth | Fuzzy open: exact name first, then partial names, spoken forms ("read me", "auth js", "usercard") and typos. Two near-equal matches are read back as candidates instead of guessed — say the fuller name, e.g. "open file lib slash index" |
| create file notes dot md | Propose creating the file and read back the exact path — **nothing is created until you say yes**. A bare name lands beside the open file; "create file src slash helper dot ts" is project-relative and creates missing folders too. Existing files are never overwritten |
| rename file auth to login / rename this file to login | Propose the rename with both full paths read back; a bare new name keeps the folder and extension (`src/auth.js` → `src/login.js`). Nothing moves until you say yes, and renaming onto an existing file is refused |
| delete file auth / delete this file | Propose the delete; on yes the file moves to the **trash / recycle bin**, never permanent deletion. Folders are never deleted by voice |
| yes / no | Confirm or cancel a proposed create, rename or delete (also "confirm delete" / "cancel delete", and the Command Palette equivalents) |

Safety rules: a proposal expires after two minutes; confirming
re-checks the disk first, so a stale yes cannot overwrite a file
that appeared, rename a file that vanished, or delete a file that
gained unsaved changes (rename/delete of a file with unsaved
changes is refused until you save). Paths that leave the project
(`..`, absolute paths), Windows reserved names (`CON`, `NUL`, …)
and anything inside `.git` or `node_modules` are refused with a
spoken reason. The same commands are in the Command Palette (Blind
Coders: List Files in This Project, List Folders in This Project,
Recent Files, Open Most Recent File, Create File, Rename This File,
Delete File to Trash, Confirm/Cancel File Create, Rename or
Delete), "help with files" speaks the phrases, and they work in
Hindi too: "फ़ाइलें दिखाओ" / "files dikhao", "src फ़ोल्डर में फ़ाइलें
दिखाओ" / "src folder mein files dikhao", "हाल की फ़ाइलें" / "haal ki
files", "पिछली फ़ाइल खोलो" / "pichhli file kholo", "फ़ाइल बनाओ
notes.md" / "file banao notes dot md", "फ़ाइल auth का नाम login रखो"
/ "file auth ka naam login rakho", "फ़ाइल auth हटाओ" / "auth file
hatao" — then "हाँ" / "haan" to confirm, "नहीं" / "mat hatao" to
cancel. "File auth mat hatao" (do *not* delete auth) is never read
as a delete.

## Voice bookmarks and clipboard

Named places you can return to without remembering a file and line,
plus copy/read/paste that works entirely by ear:

| Say | Does |
|---|---|
| bookmark this line named login start | Bookmark the cursor line as "login start" (re-using a name moves that bookmark) |
| bookmark this line | Bookmark it with a generated name like "auth line 9" |
| go to bookmark login | Open the file, land on the line, read it (a unique part of the name works; an ambiguous part names the candidates instead of guessing) |
| list bookmarks | Speak every bookmark with its file and line |
| delete bookmark login / delete this bookmark | Delete by name, or the bookmark on the cursor line |
| copy this line | Copy the whole cursor line (a blank line copies nothing, so your clipboard is never wiped by accident) |
| copy selection | Copy the selected text (nothing selected: copies the current line and says so) |
| read clipboard / what did i copy | Speak the clipboard's size and contents (long content is previewed and counted, not read in full) |
| paste clipboard | Read the clipboard back and ask first — nothing is inserted until you say **yes** (or "confirm paste"); **no** cancels |
| confirm paste / cancel paste | Apply or drop a proposed paste |

Bookmarks are stored per workspace (VS Code workspaceState), so they
survive restarts and belong to the project, not the machine. A paste
is only applied if the file and the clipboard are unchanged since it
was proposed — a stale yes pastes nothing and says so. If a
bookmarked file has moved or been deleted, "go to bookmark" says so
and tells you how to delete the bookmark. The same commands are in
the Command Palette (Blind Coders: Bookmark This Line, Go to
Bookmark, List Bookmarks, Delete Bookmark, Copy This Line, Copy
Selection, Read Clipboard Aloud, Paste Clipboard, Confirm Paste,
Cancel Paste), and they work in Hindi too: "इस लाइन पर बुकमार्क
लगाओ नाम login" / "bookmark lagao naam login", "बुकमार्क login पर
जाओ" / "bookmark login par jao", "यह लाइन कॉपी करो" / "yeh line
copy karo", "क्लिपबोर्ड में क्या है" / "clipboard mein kya hai",
"पेस्ट करो" / "paste karo", then "हाँ" to confirm.

## Voice notes and journal

Spoken thoughts journaled with the file and line you were on, so a
blind user can park an idea mid-code and hear it back in context
later — no comment in the code, no separate app:

| Say | Does |
|---|---|
| add note check the token expiry | Journal the thought, anchored to the cursor's file and line (with no file open it is a journal note with no place, and the confirmation says so) |
| add a note | Hear how to phrase one — nothing is journaled |
| list notes / read my notes | Speak the journal, most recent ten named with their numbers, older ones counted |
| notes for this file / notes on this line | Only the notes anchored here, with their journal numbers |
| read note 3 / read latest note | One note in full, with the day and place it was taken |
| read note about login | The note mentioning login (several matches are named, never guessed between) |
| delete note 3 / delete latest note / delete note about login | Delete it; the rest renumber and the count left is spoken |
| delete this note | Delete the note on the cursor line (several on one line are named first) |

Notes are numbered in the order they were taken, and the numbers
are what the list speaks, so "read note 3" always means the note
you just heard as 3. They are stored per workspace (VS Code
workspaceState), so they survive restarts and belong to the
project, not the machine; the journal keeps up to 200 notes and
says so instead of silently dropping the oldest. The same commands
are in the Command Palette (Blind Coders: Add Note for This Line,
List Notes, Read Note Aloud, Delete Note — 564 commands in total),
"help with notes" lists the phrases, and they work in Hindi too:
"नोट जोड़ो टोकन देखना है" / "note jodo token dekhna hai", "मेरे नोट" /
"mere notes", "इस फ़ाइल के नोट" / "is file ke notes", "इस लाइन के
नोट" / "is line ke notes", "नोट तीन पढ़ो" / "note teen padho",
"आखिरी नोट हटाओ" / "aakhri note hatao". A negated delete ("note mat
hatao") is never read as a delete.

## Voice project summary

One spoken report on the whole workspace, for landing in an
unfamiliar folder: languages with file/line counts and share,
total files and lines, TODO/FIXME count, errors and warnings,
the git branch, test files (and whether package.json has a test
script), declared dependencies, and the largest file:

| Say | Does |
|---|---|
| project summary / workspace summary | Speak the full report |
| summarize this project / summarize the workspace | Same report |
| tell me about this project / what is this project | Same report |
| project overview / workspace overview | Same report ("repo overview" stays the repo tour) |
| how big is this project / how many lines of code | Same report |

Only text files are scanned: generated and dependency folders
(node_modules, out, dist, build), lockfiles, minified bundles,
binaries and secret-bearing files (.env, credentials) are skipped
before reading, at most 1000 files of up to 512 KB each, and a
scan that stops at the limit says the counts are partial.
Dependencies come from the root manifest — package.json,
pubspec.yaml, requirements.txt, Cargo.toml, go.mod, composer.json
or Gemfile — and "no manifest found" is spoken as unknown, never
as zero dependencies. It is read-only: nothing is opened, edited
or run. The same command is in the Command Palette (**Blind
Coders: Project Summary Aloud**; 564 commands in total), "help
with summary" (or "help with project") lists the phrases, and
it works in Hindi too — asked in Hindi, the report is spoken back
in Hindi: "प्रोजेक्ट का सारांश" / "project ka summary",
"प्रोजेक्ट सारांश सुनाओ" / "project summary sunao",
"वर्कस्पेस का सारांश" / "workspace ka summary",
"इस प्रोजेक्ट के बारे में बताओ" / "is project ke baare mein batao".

## Voice folding

Collapse code you are not working on and hear exactly what folded —
the name, the lines, and how many lines are hidden. Folding is VS
Code's own, so keyboard shortcuts and the screen reader agree with
what voice did, and the cursor lands on the folded header line:

| Say | Does |
|---|---|
| fold this function / unfold this function | Fold or unfold the function at the cursor, spoken with its name and lines |
| fold function login / unfold the login function | Fold or unfold a named function in this file (several matches are named, never guessed between) |
| fold this block / unfold this block | Fold or unfold the innermost block at the cursor (an if, a loop, a brace or indentation block) |
| fold / unfold this / toggle fold | Fold, unfold, or toggle the region at the cursor |
| fold all / unfold all | Fold every region in the file, or open everything, with the count spoken |
| what is folded / list folded regions | Speak the regions voice folded in this file — name, lines, hidden-line count (first eight named, the rest counted) |

Foldable regions come from the language's folding provider when it
answers, else a brace/indentation/`#region` scan, so plain files
fold too. VS Code cannot report which regions are folded, so the
list remembers what voice folded and says so ("folded by voice");
regions folded by mouse or shortcut are not in it, stale entries
whose header was edited away are dropped and counted, and "unfold
all" always opens everything regardless. Folding a region that is
already folded says so instead of folding its parent. The same
eight commands are in the Command Palette (**Blind Coders: Fold
This Function**, **Unfold This Function**, **Fold This Block**,
**Unfold This Block**, **Fold All Regions**, **Unfold All
Regions**, **Toggle Fold Here**, **List Folded Regions Aloud**;
564 commands in total), "help with folding" lists the phrases, and
it works in Hindi too — asked in Hindi, the answer is spoken back
in Hindi: "इस फंक्शन को फोल्ड करो" / "is function ko fold karo",
"इस फंक्शन को खोलो" / "function unfold karo", "इस ब्लॉक को फोल्ड
करो" / "is block ko fold karo", "सब फोल्ड करो" / "sab fold karo",
"सारा कोड खोलो" / "saara code unfold karo", "क्या फोल्ड है" / "kya
fold hai", "login फंक्शन फोल्ड करो" / "login function fold karo".
A negated ask ("do not fold this function", "function mat fold
karo") never folds.
## Hover, definition and references by voice

The sighted F12 family, spoken: mouse-hover, go-to-definition,
find-all-references and peek-definition, all answered by the
language server already in the editor — no network, no API key.
Put the cursor on a name first, or name the symbol:

| Say | Does |
|---|---|
| what type is this / read hover | Speak the hover tooltip: the type signature first, then the documentation |
| go to definition / go to definition of login / where is login defined | Jump to the definition (F12) and speak where you landed; extra definitions are counted |
| peek definition / peek definition of login | Read the definition's first lines in place (Alt+F12) — cursor and file do not move |
| find references / find references to login | Every use (Shift+F12): count, files, the definition named apart, and each use with its line read aloud |

"Where is this used" still gives places only; "find references"
reads each use's line too, so you can judge a use without jumping
to it. A language with no language server says so plainly instead
of failing silently. The same four commands are in the Command
Palette (**Blind Coders: Read Hover Aloud**, **Go to Definition
Aloud**, **Peek Definition Aloud**, **Find References Aloud**; 352
Aloud**, **Peek Definition Aloud**, **Find References Aloud**; 564 commands in total), "help with definition" (or "help with hover" /
Aloud**, **Peek Definition Aloud**, **Find References Aloud**; 564 commands in total), "help with definition" (or "help with hover" /
"help with references") speaks the phrases, and they work in Hindi
too — asked in Hindi, the answer is spoken back in Hindi:
"होवर बताओ" / "hover batao", "इसका टाइप बताओ" / "iska type
batao", "डेफिनिशन पर जाओ" / "definition par jao", "login ki
definition par jao", "रेफरेंस दिखाओ" / "references dikhao",
"login ke references dikhao", "डेफिनिशन की झलक दिखाओ" /
"definition ki jhalak dikhao".

## Structural selection and navigation by voice

The bracket family a sighted user gets from Ctrl+Shift+\ and
smart select, spoken: jump between paired delimiters, select
inside or including a pair, and grow or shrink the selection one
structural rung at a time. Every result speaks what was
selected, its lines and its character count, so the highlight is
never a guess:

| Say | Does |
|---|---|
| go to matching bracket | Jump from a bracket or quote at the cursor to its match, speaking the landing line and column. Not on a delimiter, it says so and nothing moves |
| select inside brackets / parentheses / braces / quotes | Select the content of the innermost pair around the cursor — bare "brackets" means whichever pair is innermost, and the answer names the kind it took. "Select inside square brackets" names `[]` exactly |
| select including brackets | Select the pair whole, delimiters included ("including parentheses / braces / quotes" work too) |
| expand selection | Grow one rung: word, inside the pair, including the pair, the line, the block, the function — each rung spoken as it lands |
| shrink selection | Shrink one rung back, retracing the selections expand walked through |

Brackets inside strings and comments never pair, and quotes are
pairs of their own, so "select inside quotes" takes the string
content. When no pair surrounds the cursor the answer says so
instead of selecting something else. It is a scan, not a parse:
brackets in a regex literal or a template literal's `${…}` can
fool it, and angle brackets are never pairs. The same eight
commands are in the Command Palette (**Blind Coders: Go to
Matching Bracket Aloud**, **Select Inside Brackets Aloud**,
**Select Inside Parentheses Aloud**, **Select Inside Braces
Aloud**, **Select Inside Quotes Aloud**, **Select Including
Brackets Aloud**, **Expand Selection Aloud**, **Shrink Selection
Aloud**; 564 commands in total), "help with brackets" (or "help
with editing") lists the phrases, and they work in Hindi too —
asked in Hindi, the answer is spoken back in Hindi: "मैचिंग
ब्रैकेट पर जाओ" / "matching bracket par jao", "ब्रैकेट के अंदर
चुनो" / "brackets ke andar select karo", "कोट्स के अंदर चुनो" /
"quotes ke andar chuno", "ब्रैकेट समेत चुनो" / "brackets ke
saath select karo", "सिलेक्शन बढ़ाओ" / "selection badhao",
"सिलेक्शन घटाओ" / "selection ghatao". A negated ask ("do not
expand selection", "selection mat badhao") never selects.

## JSON and YAML structure by voice

A config file is a tree, but read aloud it is a flat stream of
lines. In a `.json`, `.jsonc`, `.yaml` or `.yml` file, walk the
tree by ear — which object you are in, what keys it has, and where
a named key lives:

| Say | Does |
|---|---|
| what keys are here / list keys in this object | Speak the keys of the object at the cursor, each with its kind (string, number, object with 2 keys, …); long lists name the first twenty and count the rest |
| go to key scripts / go to the name key | Jump to that key and speak its line, kind and key path. The key in the object you are in wins; "dev dependencies" finds `devDependencies`, and "scripts.build" matches a path |
| what is the value of version | Speak the value: a scalar as itself, an object or array as type and size (an object's first ten key names are listed). Huge strings are summarised, never dumped, and secret-looking keys (token, password, api key, …) have their value hidden, never read aloud |
| where am I in this JSON / where am I in this YAML | Speak the key-path breadcrumb, e.g. "scripts > build", with the line and kind |
| next key / previous key | Step to the next or previous key at the same level, spoken as it lands; at the first or last key it says so and nothing moves |

It is a scanner, not a guess: braces and colons inside strings
never close an object, JSONC comments and trailing commas are
honoured, and YAML nested maps, lists of maps, flow values and
block scalars are understood. A file that does not parse is
refused with its line instead of being navigated as if it were
fine, and anything that is not JSON/YAML — including object
literals in code — is refused plainly; bare "where am i", "go to
function login" and the outline keep their own meanings. The same
six commands are in the Command Palette (**Blind Coders: List
Keys Here Aloud**, **Go to Key Aloud**, **Read Key Value Aloud**,
**Where Am I in This JSON/YAML**, **Next Key Aloud**, **Previous
Key Aloud**; 564 commands in total), "help with json" (or "help
with reading") lists the phrases, and they work in Hindi too —
asked in Hindi, the answer is spoken back in Hindi: "यहाँ कौन सी
keys हैं" / "is object ki keys batao", "scripts key पर जाओ" /
"scripts key par jao", "version की value क्या है" / "version ki
value kya hai", "मैं इस json में कहाँ हूँ" / "main is yaml mein
kahan hoon", "अगली key" / "agli key", "पिछली key" / "pichli key".
A negated ask ("do not go to key scripts", "scripts key par mat
jao") never jumps.
## Reading documents by paragraph and sentence

Screen-reader reading granularity for prose — markdown and text
first. A document is segmented into paragraphs (headings, list
items, quotes, code fences and tables each count as one step)
and into sentences, and the cursor moves to the start of the
unit read, so the next step continues from there:

| Say | Does |
|---|---|
| read this paragraph | Speak the paragraph at the cursor, with its number and lines: "Paragraph 2 of 9, lines 3 to 4: …" |
| next paragraph / previous paragraph | Step one paragraph and read it. Past either end it says so and nothing moves |
| read this sentence / next sentence / previous sentence | The same, one sentence at a time |
| how many paragraphs in this document / how many headings in this document | Counts: paragraphs, headings, sentences and about how many words |

Spoken text is cleaned of markdown syntax: links speak their
text, images their alt text, headings are announced with their
level, list items and quotes are named, a code fence is
announced ("Code block, ts, 12 lines, not read aloud") instead
of dumped, and a table is summarised by its columns and rows.
Sentence splitting knows abbreviations ("Dr.", "e.g."), decimals
("3.14"), initials, ellipses and the Hindi danda (।). A very
long paragraph is capped and points at sentence stepping to
hear it in pieces. The heading list itself is the outline —
"what's in this file" — and the count answer points at it;
"list headings" still belongs to the web preview page. In a
code file the same commands work on blank-line blocks and say
so ("Block 1 of 4"), because paragraph reading is built for
markdown and text. The same seven commands are in the Command
Palette (**Blind Coders: Read This Paragraph Aloud**, **Next
Paragraph Aloud**, **Previous Paragraph Aloud**, **Read This
Sentence Aloud**, **Next Sentence Aloud**, **Previous Sentence
Aloud**, **How Many Paragraphs and Headings in This
Document**; 564 commands in total), "help with paragraph" (or
"help with reading") lists the phrases, and they work in Hindi
too — asked in Hindi, the answer is spoken back in Hindi:
"अगला पैराग्राफ़ पढ़ो" / "agla paragraph padho", "पिछला वाक्य
पढ़ो" / "pichla sentence padho", "कितनी हेडिंग हैं" / "kitne
paragraph hain". A negated ask ("do not read the next
paragraph", "paragraph mat padho") never moves the cursor.
## Imports by voice

What the open file pulls in, spoken grouped instead of scanned
by eye — and which of those imports nothing uses any more:

| Say | Does |
|---|---|
| list imports / what does this file import | Every import grouped built-in, external packages, then local files, each with its bound names and line, capped per group with the rest counted |
| go to import react / go to the fs import | Jump to that import line and read it aloud; an ambiguous or missing name lists the candidates and moves nothing |
| any unused imports | Unused imports from the editor's own diagnostics first; if it flags none, a name-usage scan answers instead — and the answer always says which. Nothing is removed |
| organize imports / remove unused imports | The existing language-server action: removes the unused imports and sorts the rest ("say undo" takes it back) |

It reads JavaScript/TypeScript `import` and `require`, Python
`import` / `from … import`, Dart `import`, Java/Kotlin
`import`, Go import blocks and Rust `use`. Commented-out
imports never count, and a name mentioned only in a comment or
a string is not a use. It is a scan, not a compiler: in
Java/Kotlin and Go a project package looks the same as a
library on the import line, so those count as external (the
answer says so); Dart imports without an alias bind names the
import line does not show, so they are not unused-checked; and
the name scan can be fooled by trait, macro or dynamic uses,
which is why diagnostics win and scan-only extras beside them
are labelled unconfirmed. The same three commands are in the
Command Palette (**Blind Coders: List Imports Aloud**, **Go to
Import Aloud**, **Check Unused Imports Aloud**; 564 commands in
total), "help with imports" (or "help with refactoring") lists
the phrases, and they work in Hindi too — asked in Hindi, the
answer is spoken back in Hindi: "इंपोर्ट बताओ" / "imports
batao", "यह फाइल क्या इंपोर्ट करती है" / "yeh file kya import
karti hai", "react import par jao", "कोई अप्रयुक्त इंपोर्ट है"
/ "koi unused import hai". A negated ask ("do not list
imports", "imports mat dikhao") never lists.

## Reading CSV and TSV tables by voice

A table read aloud line by line is a stream of commas. In a
`.csv` or `.tsv` file, read it as a table instead — the first
record is the header, data rows are numbered from 1, and the
cursor moves to the start of the row read:

| Say | Does |
|---|---|
| how many rows and columns | Data rows plus the header row, column count, the separator sniffed (comma, tab or semicolon), and the column names; ragged rows are counted with the first one named |
| read this row / next row / previous row | The row as header: value pairs — "Row 2 of 5, line 3: name: Asha; age: 30; city: empty". Past either end it says so and nothing moves; the header row is one step before row 1 |
| go to row 5 / read the header row / read the last row | Jump to that data row and read it; a row that does not exist is refused with the real count |
| read column age / what is in column name | The column's values, first twenty spoken and the rest counted, empties counted. Smallest, largest and average are spoken only when every cell is numeric |
| find row where city is Mumbai | Exact-match search in that column (case does not matter): how many rows match, their numbers, and the first match read aloud with the cursor moved there |

Quoted fields may carry commas, escaped quotes and even
newlines — the row still reads as one row, with its line span.
A ragged row (more or fewer cells than the header) is announced
as ragged, missing cells spoken as empty and extra cells named.
A huge file is read only up to a cap and the answer says the
counts are partial. Anything that is not `.csv`/`.tsv` is
refused by name, and neighbours keep their meanings: "read this
line", "next error", "go to line 5" and "find login in this
file" are untouched. The same seven commands are in the Command
Palette (**Blind Coders: How Many Rows and Columns in This
Table Aloud**, **Read This Row Aloud**, **Next Row Aloud**,
**Previous Row Aloud**, **Go to Row Aloud**, **Read Column
Aloud**, **Find Row by Column Value Aloud**; 564 commands in
total), "help with csv" (or "help with reading") lists the
phrases, and they work in Hindi too — asked in Hindi, the
answer is spoken back in Hindi: "कितनी rows हैं" / "kitni rows
hain", "अगली row पढ़ो" / "agli row padho", "row पाँच पर जाओ" /
"row 5 par jao", "age कॉलम पढ़ो" / "age column padho", "city
mumbai wali row dhundho". A negated ask ("do not read the next
row", "row mat padho") never moves the cursor.
## File format by voice

The things a sighted user reads off the status bar — tabs or
spaces, LF or CRLF, encoding — spoken, plus safe conversions that
preview before they touch anything:

| Say | Does |
|---|---|
| what indentation does this file use / tabs or spaces | Tab indentation, N-space indentation (width detected from the indent levels present), or mixed with per-kind line counts |
| what line endings / lf or crlf | LF, CRLF, or mixed with counts of each |
| file info | Language, lines, size, encoding (unknown when the editor does not report one), indentation, line endings, final newline yes/no, and how many lines have trailing whitespace |
| convert indentation to spaces / convert tabs to spaces | **Preview only**: lines that would change and the width used (the file's detected width, else the editor tab size). Say yes to apply as one undoable edit, no to cancel |
| convert indentation to tabs / convert spaces to tabs | The same preview-confirm flow the other way; alignment remainder under one level stays spaces |
| convert line endings to lf / to crlf (or unix / windows) | Preview the count, confirm, and every ending becomes the target |
| trim trailing whitespace | Preview the count, confirm; markdown hard-break lines (two or more trailing spaces) are warned about in the preview and kept |

Safety rules: conversions only ever rewrite leading indentation or
trailing whitespace — never anything inside a line — and lines
inside a detectable multiline string (template literal, Python
triple-quoted string) or a YAML block scalar are skipped and
counted in the preview, because their whitespace is content. A
preview re-checks the file on yes: if it changed since the
preview, nothing applies. One honest limit: VS Code normalises a
document to one line ending when it opens, so a mixed-ending file
usually reports its majority ending. The same eight commands are
in the Command Palette (**Blind Coders: What Indentation Does
This File Use Aloud**, **What Line Endings Does This File Use
Aloud**, **File Info Aloud**, **Convert Indentation to
Spaces/Tabs**, **Convert Line Endings to LF/CRLF**, **Trim
Trailing Whitespace**; 564 commands in total), "help with
indentation" (or "help with settings") lists the phrases, and
they work in Hindi too — asked in Hindi, the answer is spoken
back in Hindi: "इंडेंटेशन बताओ" / "indentation batao", "लाइन
एंडिंग बताओ", "फाइल की जानकारी" / "file ki jankari batao", "टैब
को स्पेस में बदलो", "trailing whitespace hatao". A negated ask
("do not convert indentation to spaces", "indentation mat
batao") never converts or reports anything, and "format
document" still means the formatter.

## Compare files by voice

Hear how this file differs from the clipboard or from another
open file, without a visual diff editor:

| Say | Does |
|---|---|
| compare this file with clipboard | Identical, or how many lines differ in how many places (only-in-this-file and only-in-clipboard counts), a capped summary of where, and the first differing lines from both sides |
| compare with auth / diff this file with auth.js | The same against another **open** editor, matched by spoken name (stem or full name). A name matching several open files, or none, is named back with the open files listed |
| next difference / previous difference | Jump the cursor to the next or previous differing place in this file and speak both sides, capped; wraps and says so |

Safety rules: secret files (`.env`, credentials, keys and the
like) are refused by name on either side and never read aloud.
Clipboard content is never stored or logged — stepping to the
next difference re-reads the clipboard and recomputes, and
differing lines are spoken capped with credential-shaped text
redacted. Huge files compare only up to a cap on the differing
middle and the answer says the result is partial. The git
diff-review phrases keep their meanings: "review changes", "next
change", "next diff" and "diff summary" still walk the git diff,
while a file comparison steps with "next difference". The same
four commands are in the Command Palette (**Blind Coders:
Compare This File With Clipboard Aloud**, **Compare With Open
File Aloud**, **Next Difference Aloud**, **Previous Difference
Aloud**; 564 commands in total), "help with compare" (or "help
with files") lists the phrases, and they work in Hindi too —
asked in Hindi, the answer is spoken back in Hindi: "क्लिपबोर्ड
से तुलना करो" / "clipboard se compare karo", "auth से तुलना करो"
/ "auth se compare karo", "अगला अंतर" / "agla farak". A negated
ask ("do not compare with auth", "compare mat karo") compares
nothing.
## Regex explainer by voice

A regular expression is the densest line in most files. This reads
it back in plain language — deterministically, offline, no AI call:

| Say | Does |
|---|---|
| explain this regex / what does this regex match | The regex at or nearest the cursor on this line (a `/literal/flags`, a Python `r"..."` string, a `new RegExp("...", "flags")` call, or a string plainly holding a pattern), or the selection, broken down piece by piece: anchors, character classes, ranges and negation, greedy/lazy and `{n,m}` quantifiers, capturing, non-capturing and named groups, alternation, escapes (`\d`, `\w`, `\s`, `\b`, `\.`), lookahead and lookbehind, backreferences, and every flag |
| explain regex ^[a-z]+$ | The same breakdown for a dictated pattern; case is kept exactly as spoken |
| test this regex against abc123 | Runs the regex at the cursor against the sample and speaks the match, its position, and each captured group — or that there is no match |

Safety rules: an invalid pattern is refused with the reason (an
unclosed group, a backwards range, a quantifier with nothing to
repeat), and a pattern over 500 characters is refused rather than
half-read. Testing refuses up front the shapes that can hang a
backtracking engine — a quantified group that itself contains a
quantifier (`(a+)+`), or a quantified alternation whose branches can
start the same way (`(a|aa)+`) — because a running regex cannot be
interrupted, so there is no honest timeout; samples are capped at
200 characters too. Testing uses the JavaScript engine: Python named
groups are translated exactly, other Python-only syntax is refused
for testing (explaining still works), and Unicode-set class
operations (`[[a-z]&&[^e]]`) are named as not unpacked rather than
misread. The same two commands are in the Command Palette
(**Blind Coders: Explain This Regex Aloud**, **Test This Regex
Against a Sample Aloud**; 564 commands in total), "help with regex"
lists the phrases, and they work in Hindi too — asked in Hindi, the
answer is spoken back in Hindi (regex terms stay English, the way
they are actually spoken): "regex samjhao" / "रेगेक्स समझाओ",
"is regex ko abc123 par test karo". A negated ask ("do not explain
this regex", "regex mat samjhao") explains nothing, and "explain
this function / error / code" still mean what they always meant.
## Colour reader by voice

Colour literals say nothing about how they look — `#1e90ff` could
be anything until you can see it. These read them aloud:

| Say | Does |
|---|---|
| what colour is this / what color is this | The colour in the selection, or at/nearest the cursor on this line: nearest named colour (exact when it is one), hex, lightness (very dark to very light), red/green/blue channels, and alpha when the literal carries one. Reads `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`/`rgba()`, `hsl()`/`hsla()`, CSS named colours, and Flutter `Color(0xFF…)` / `Colors.red` |
| contrast of this colour with white / with black | WCAG contrast ratio of the colour at the cursor against white or black, with AA and AAA pass/fail for normal and large text |
| contrast between red and white | The same between any two spoken colours — named colours ("dark blue"), Hindi colour words, or hex ("hash ff0000"). An unknown colour word is refused by name |
| list colours in this file | Every colour in the file, duplicates grouped across formats (`#f00`, `rgb(255, 0, 0)` and `red` are one colour), with counts and first line, capped at twelve distinct colours with the rest counted |

Named colours are only recognised in value position (`color: red`,
`'red'`), so a variable called `red` is never counted as a colour;
invalid literals (out-of-range channels, a five-digit hex) are
refused rather than clamped into a different colour. A translucent
colour's contrast is worked out composited over the other colour,
and the answer says so. The same five commands are in the Command
Palette (**Blind Coders: What Colour Is This Aloud**, **Contrast
of This Colour With White/Black Aloud**, **Contrast Between Two
Colours Aloud**, **List Colours in This File Aloud**; 564 commands
in total), "help with colour" (or "help with display") lists the
phrases, and they work in Hindi too — asked in Hindi, the answer
is spoken back in Hindi: "यह कौन सा रंग है" / "yeh kaunsa rang
hai", "सफेद के साथ कंट्रास्ट बताओ" / "safed ke saath contrast
batao", "लाल और सफेद का कंट्रास्ट" / "laal aur safed ka
contrast", "इस फाइल के रंग बताओ" / "is file ke rang batao". A
negated ask ("do not describe this colour", "rang mat batao")
never describes anything, and "turn on high contrast" still means
the accessibility theme.

## Cron explainer by voice

A cron expression is five fields of punctuation that say when a
job runs — and one classic trap (when both day fields are set, it
runs when *either* matches). These explain it and say when it
runs next, deterministically and offline:

| Say | Does |
|---|---|
| explain this cron | The cron in the selection, at or nearest the cursor on this line (a GitHub Actions `- cron:` line, a quoted expression, or a crontab line with its command read back), or a `cron:` line directly above or below: spoken in plain words, including the day-of-month/day-of-week either-matches rule when it applies |
| explain cron 0 9 * * 1-5 | The same for a dictated expression; spoken forms work too ("explain cron zero nine star star monday to friday"), as do @daily and the other aliases |
| when does this cron run next | The next three run times from now, spoken with weekday, date and time in your local time. A GitHub Actions schedule is UTC, so it is computed in UTC and converted, and the answer says so |

Standard 5-field cron only: lists, ranges, steps (`*/15`,
`9-17/2`), and JAN–DEC / SUN–SAT names (0 and 7 are both Sunday),
plus @hourly, @daily, @weekly, @monthly, @yearly and @reboot
(which runs at startup and has no next run). An invalid field is
refused naming the field and why ("the minute field has 99, but
minute must be from 0 to 59"); a sixth seconds field and Quartz
`?`/`L`/`W`/`#` are refused rather than misread, and an
impossible date like 30 February honestly never runs. Next runs
walk the real calendar, so month lengths and leap years are
exact; a wall-clock time skipped by spring-forward DST is not
invented. The same two commands are in the Command Palette
(**Blind Coders: Explain This Cron Aloud**, **When Does This Cron
Run Next Aloud**; 564 commands in total), "help with cron" lists
the phrases, and they work in Hindi too — asked in Hindi, the
answer is spoken back in Hindi: "cron samjhao" / "क्रॉन समझाओ",
"yeh cron agli baar kab chalega". A negated ask ("do not explain
this cron", "cron mat samjhao") explains nothing, and "explain
this regex / function" still mean what they always meant.
## SQL query reader by voice

A SQL query is dense punctuation, and the difference between a
harmless read and deleting every row can be one missing `WHERE`.
These describe the query at the cursor deterministically and
offline — no AI, and the query is **never executed**; there is no
database connection in this path at all:

| Say | Does |
|---|---|
| explain this query / what does this SQL do | The statement type, tables, selected columns (or "all columns"), joins with type and condition, and where / group by / having / order by / limit, plus subqueries and CTEs counted and named. Works on a selection, the statement at the cursor in a `.sql` file, or SQL inside a string literal in code (template interpolations become parameters) |
| what tables does this query use | Just the tables, deduplicated, including tables inside subqueries; CTE names are named separately because they are not real tables |
| is this query destructive | Yes for `DELETE`, `DROP` and `TRUNCATE`, and for an `UPDATE` with no `WHERE` (it changes every row); a limited update, an insert and a select each get their own honest answer |

Destructive statements are flagged first, before anything else:
"Warning: this is a destructive DELETE query — it has no where
clause, so it deletes every row in users." A destructive statement
hiding after the first one in the same text is flagged too.
Keywords inside string literals and comments are never counted,
quoted identifiers (`"user data"`, `` `order` ``, `[my table]`)
keep their names, and string literal contents are never spoken —
a condition says "a text value". `INSERT` value rows are counted,
never read aloud. Long column lists, joins and conditions are
capped with the rest counted. The same three commands are in the
Command Palette (**Blind Coders: Explain This SQL Query Aloud**,
**What Tables Does This Query Use Aloud**, **Is This Query
Destructive Aloud**; 564 commands in total), "help with sql" lists
the phrases, and they work in Hindi too — asked in Hindi, the
answer is spoken back in Hindi: "query samjhao" / "क्वेरी समझाओ",
"is query mein kaun si tables hain", "kya yeh query destructive
hai". A negated ask ("do not explain this query", "query mat
samjhao") explains nothing, and "explain this function / regex /
cron", "describe this table" and "run tests" still mean what they
always meant.

## Safe env reader by voice

A `.env` file is the one file you should never have read aloud in
full — the values are secrets. These commands answer questions
about it using key names only; values are discarded while parsing
and are never spoken, logged or stored:

| Say | Does |
|---|---|
| what variables are in this env file / list env keys | Every key name in the open `.env` (or `.env.local` etc.), duplicates grouped with their line numbers, empty-value keys named, and malformed lines counted by line number only — their content is never quoted, in case one is a leaked secret. Capped at twenty distinct keys, the rest counted |
| is DATABASE_URL set in this env | Yes or no, the line number, and whether the value is empty — never the value and never its length. Spoken forms work too: "is database url set". A near miss suggests the closest key name |
| compare env with env example | Keys missing from `.env`, keys missing from `.env.example`, and keys present in both but empty in `.env` — names only, capped per side. Uses the open example if there is one, else the `.env.example` (or `.env.sample` / `.env.template`) beside the open env file |
| what env files are in this project | The project's env filenames only (workspace scan capped, `node_modules` and friends excluded) — no file is opened |

Asking for a value ("what is the value of database_url", "read the
env values") is refused out loud, and asking on a non-env file is
refused by name ("theme.css is not an env file"). Multiline quoted
values are consumed as value, so a private key spanning lines is
never misread as extra variables. The same four commands are in the
Command Palette (**Blind Coders: List Env Keys Aloud (Names Only)**,
**Check Env Key Is Set Aloud (Never the Value)**, **Compare Env With
Env Example Aloud**, **List Env Files in This Project Aloud**; 564 commands in total), "help with env" lists the phrases, and they work
in Hindi too — asked in Hindi, the answer is spoken back in Hindi:
"env keys batao" / "env keys बताओ", "is env file mein kaunse
variables hain", "database_url set hai kya", "env example se compare
karo", "project mein kaunsi env files hain". A negated ask ("do not
list env keys", "env keys mat batao") lists nothing, and "list keys"
still means JSON/YAML keys while "file info" still means file format.
## Environment-variable usage by voice

The safe env reader above says what key names sit inside a `.env`
file; these say which environment variables the code actually
reads, and whether the example file documents them. Names only —
values are never read or spoken, a fallback in code is reported
as "fallback: yes/no" without its default value, and a real
`.env` is never opened:

| Say | Does |
|---|---|
| what environment variables does this code use | Every variable the open code file reads — `process.env.NAME`, `process.env['NAME']`, `import.meta.env.NAME`, `Deno.env.get('NAME')`, `os.environ['NAME']` / `os.getenv('NAME')`, `getenv("NAME")`, `env::var("NAME")`, `System.getenv("NAME")` and close cousins, including destructuring — with use counts and whether a fallback/default exists. Capped at twenty names, the rest counted. With no code file open it scans the workspace instead (bounded, `node_modules` and friends excluded, secret and binary files refused by name, and it says when the scan hit its cap) |
| which env vars are missing from the example file | Variables used anywhere in the workspace scan but not documented in `.env.example` (or `.env.sample` / `.env.template`), whose key names only are read — example values are discarded while parsing |
| which documented env vars are unused | Variables documented in the example file that no scanned code reads, so stale entries can be pruned |

An env file in the editor is refused as not code (that is the
safe env reader's job), a dynamically built name
(`process.env[someVar]`) cannot be named and is not counted, and
the comparison is exact and case-sensitive. The same three
commands are in the Command Palette (**Blind Coders: What
Environment Variables Does This Code Use Aloud**, **Which Env
Vars Are Missing From the Example File Aloud**, **Which
Documented Env Vars Are Unused Aloud**; 564 commands in total),
"help with env usage" (or "help with env") lists the phrases,
and they work in Hindi too — asked in Hindi, the answer is
spoken back in Hindi: "ye code kaun se environment variables
use karta hai" / "यह code कौन से environment variables use
करता है", "kaun se env vars example file mein missing hain",
"kaun se documented env vars unused hain". A negated ask ("do
not list env vars used in this code", "env vars use mat batao")
scans nothing, and "list env keys", "compare env with env
example", "explain this file" and "search the project for …"
still mean what they always meant.

## Hot files and change churn by voice

Where is change concentrated in this repo, so you know where
to look first? These read the most recent 200 commits with
one bounded, read-only `git log --numstat` (older history is
not read, and the answer says when it was cut off). Churn is
lines changed plus 20 per commit that touched the file, so a
file edited in many commits outranks a one-off rewrite of
the same size. Generated files and lockfiles churn
mechanically, so they are set aside from every ranking and
named separately; secret-path files are excluded and never
named, only counted:

| Say | Does |
|---|---|
| which files change the most / hot files in this repo | The top ten files by churn, each with commits touched, insertions, deletions and its churn score; binary files count as touches with no lines, and the rest are counted, not spoken |
| which folders change the most | The top eight folders by the same churn score, with distinct commits touching the folder (not a sum over its files) |
| what files change together | File pairs changed in the same commit at least twice, with how often and what share of the less-touched file's commits that is; very large commits (over 30 files) are skipped for pairing and the skip is stated |

The same three commands are in the Command Palette (**Blind
Coders: Which Files Change the Most Aloud**, **Which Folders
Change the Most Aloud**, **What Files Change Together
Aloud**; 564 commands in total), "help with hot files" (or
"help with file churn") lists the phrases, and they work in
Hindi too — asked in Hindi, the answer is spoken back in
Hindi: "kaun si files sabse zyada badalti hain" / "कौन सी
files सबसे ज़्यादा बदलती हैं", "kaun se folders sabse zyada
badalte hain", "kaun si files saath badalti hain". A negated
ask ("do not tell me which files change the most", "hot
files mat batao") reads nothing, and "last commits", "which
files changed the most" (the uncommitted diff), "draft
release notes" and "workspace summary" still mean what they
always meant. Read-only: nothing is staged, committed or
changed.

## Number and unit converter by voice

A literal like `0xFF` or `1700000000` says nothing until you can
see it. These read numbers aloud in other bases and units:

| Say | Does |
|---|---|
| what is this number in hex / binary / decimal / octal | The number in the selection, or at/nearest the cursor on this line (it says when it took the nearest), spoken in that base with digits spaced so they are heard one by one. Reads `0x` / `0b` / `0o` / decimal, underscores and a BigInt `n` suffix, exact past 2^53; a fraction is refused rather than truncated, and a negative is sign and magnitude, not two's complement. "What is this number" speaks every base |
| convert 255 to hex / convert ff hex to decimal | A spoken value in another base; number words work too ("convert ninety to hex") |
| convert 1024 bytes to kilobytes | Byte units with the honest distinction: a kilobyte is 1000 bytes, a kibibyte is 1024, so 1024 bytes is 1.024 kilobytes and exactly 1 kibibyte. KB/MB/GB/TB and KiB/MiB/GiB/TiB all convert |
| convert 90 minutes to hours | Time in milliseconds, seconds, minutes, hours and days; a result that is not exact is spoken with "about" |
| how many bytes is this | The number at the cursor as a byte count, spoken both ways (kilobytes and kibibytes); selected text that is not a number is measured by its UTF-8 byte length |
| what is this timestamp | The literal at the cursor as Unix seconds or milliseconds, spoken in UTC and your local time zone. Only 1980–2100 either way is accepted; anything else is refused instead of guessed, because a small count is not a date |

The same six commands are in the Command Palette (**Blind
Coders: This Number in Hexadecimal/Binary/Decimal Aloud**,
**Convert a Number or Unit Aloud**, **How Many Bytes Is This
Aloud**, **What Is This Timestamp Aloud**; 564 commands in
total), "help with convert" (or "help with hex" / "help with
timestamp") lists the phrases, and they work in Hindi too —
asked in Hindi, the answer is spoken back in Hindi: "255 ko hex
mein badlo" / "255 को हेक्स में बदलो", "90 minutes ko ghante mein
badlo", "yeh timestamp kya hai", "yeh kitne bytes hai". A
negated ask ("do not convert 255 to hex", "255 ko hex mein mat
badlo") converts nothing, and the file-format neighbours keep
their meanings: "convert indentation to spaces", "convert tabs
to spaces" and "convert line endings to lf" still preview those
conversions, never a number.

## Token and hash identifier by voice

A long string in code — a JWT, a hash, a UUID, a base64 blob, a
URL with a token in it — says nothing until you can see it, and
having it read aloud in full is exactly what you must not do with
a secret. Select the string (or put the cursor inside it) and ask:

| Say | Does |
|---|---|
| what is this token / identify this string | Identifies the selection, or the token at/nearest the cursor (it says when it took the nearest). The token itself is never spoken in full, never logged and never stored |
| decode this jwt / is this token expired | A JWT is decoded locally: algorithm and type, issuer, subject and audience, issued and expiry times in UTC and whether it has expired. Every other claim is named only — values are never spoken, in case one is a password — and the signature is **not** verified (there is no key), which the answer says every time. Do not trust a token on this alone |
| what is this hash | Hex length guesses only: 32 characters could be MD5, 40 could be SHA-1 or a full git commit, 64 could be SHA-256, 128 could be SHA-512 — always "could be", never certain, because a length is not proof |
| is this a uuid | UUID version (random, time-based, name-based…) and variant, plus the embedded time for time-based versions |
| decode this base64 | Whether it decodes as base64/base64url, and to how many bytes. A preview is spoken only when the decoded text is readable **and** does not look like a secret, capped short; otherwise lengths only |
| break down this url | Scheme, host, port and path (a token-looking path segment is redacted), query parameter names only, and a warning if a username/password is embedded — present, never spoken |

Known key shapes (GitHub, AWS, Google, Slack, `sk-` style) are
named by shape only, and a private-key header is refused outright.
The same command is in the Command Palette (**Blind Coders: What
Is This Token Aloud (Never Spoken in Full)**; 564 commands in
total), "help with token" lists the phrases, and it works in Hindi
too — asked in Hindi, the answer is spoken back in Hindi: "yeh
token kya hai" / "यह टोकन क्या है", "is token ko pehchano", "kya
yeh token expire ho gaya", "yeh hash kya hai", "is base64 ko
decode karo". A negated ask ("do not identify this token", "token
mat batao") identifies nothing, and the neighbours keep their
meanings: "what is this number", "what colour is this" and "what
is this timestamp" still go to their readers, and asking for an
env value is still refused.

## Accessibility audit by voice

Markup problems a screen reader would hit are invisible in the
source until someone hears the page. These scan the current
HTML/JSX/TSX/Vue file statically and speak what they find:

| Say | Does |
|---|---|
| check accessibility of this file / accessibility audit | Spoken summary with line numbers, capped at eight issues: images missing alt (empty `alt=""` is decorative and reported as fine, dynamic `alt={label}` counts as present), inputs without a label or aria-label, fields labelled only by their placeholder, buttons and links with no text or aria-label, heading-order skips and multiple `h1`s, an `html` tag with no `lang`, clickable `div`/`span` without role and a keyboard-reachable tabindex, and positive tabindex. Comments are never counted and spread props (`{...props}`) are never flagged, since the attribute may arrive through the spread |
| next accessibility issue | Re-scans, jumps the cursor to the next issue after the cursor (wrapping to the top, announced), and speaks it with a fix hint |
| list headings and landmarks in this page | The page structure aloud: every heading with its level and line, and every landmark (banner, navigation, main, complementary, contentinfo, labelled regions/forms, explicit roles) with its line |

This is a static scan, not a full axe test, and the summary
says so: rendered layout, colour contrast in context, runtime
focus order and what a component expands to are not covered —
capitalised components are skipped, their children still scan.
The same three commands are in the Command Palette (**Blind
Coders: Check Accessibility of This File Aloud**, **Next
Accessibility Issue Aloud**, **List Headings and Landmarks
Aloud**; 564 commands in total), "help with accessibility"
lists the phrases, and they work in Hindi too — asked in
Hindi, the answer is spoken back in Hindi: "is file ki
accessibility check karo", "agla accessibility issue",
"headings aur landmarks batao". A negated ask ("do not check
accessibility", "accessibility mat check karo") audits
nothing, and the neighbours keep their meanings: "list
headings" still means the rendered page preview, "next error"
and "list errors" still mean diagnostics.
## Keyboard shortcuts by voice

A shortcut you cannot see is a shortcut you cannot learn. Ask for
one by the action's name and hear the keys spoken clearly —
"Control plus Shift plus P", chords as "Control plus K, then
Control plus S". The table is the common VS Code shortcuts on
Windows (Control/Alt/Shift forms; this is a Windows-only product),
plus Blind Coders' own keybindings read from the extension itself,
so push-to-talk always matches the shipped binding:

| Say | Does |
|---|---|
| what is the shortcut for save / comment / find / go to definition | That action's keys, spoken key by key. Aliases work: "save file", "format document", "toggle terminal", "split editor", "rename symbol", "quick fix", "push to talk" |
| list shortcuts for editing / navigation / debugging | A capped spoken list for the category (ten named, the rest counted), then ask for one by name |
| list shortcuts | How many shortcuts are known, by category |
| what is the shortcut for teleport | Honestly not in the list — never an invented shortcut; it suggests the Command Palette instead |

Both commands are in the Command Palette (**Blind Coders:
Shortcut for an Action Aloud**, **List Shortcuts Aloud**; 564 commands in total), "help with shortcuts" lists the phrases, and
they work in Hindi too — asked in Hindi, the answer is spoken
back in Hindi with key names staying English, as printed on the
keyboard: "save ka shortcut kya hai", "comment karne ka shortcut
batao", "editing ke shortcuts batao", "सेव का शॉर्टकट क्या है". A
negated ask ("do not tell me the shortcut for save", "save ka
shortcut mat batao") answers nothing, and neighbours keep their
meanings: "help with shortcuts" is help and "read my settings" is
settings.

## Keybinding conflict reader by voice

Blind developers live on the keyboard, and a conflicting shortcut
silently breaks a workflow. "Check my keybindings for conflicts"
(or "explain these keybindings") reads the open `keybindings.json`
or a `package.json` that contributes keybindings, otherwise the
workspace `.vscode/keybindings.json` plus a root `package.json`
with `contributes.keybindings`, and speaks what it finds. A true
conflict — the same key with the same when-clause bound to more
than one command — is named with its commands; the same key under
different when-clauses is context-dependent, listed separately and
never called a conflict. Removal entries (`-command`) are honoured
as unbinding, exact duplicates are counted, and chord shortcuts
are grouped by their first chord. "Which shortcuts conflict" is
the focused list, and "what is bound to ctrl alt space" answers
for one key, including chords that start with it. Keys are
normalized before comparing: modifier order does not matter, and
cmd, meta and win count as the same Windows key (this is a
Windows-only product; the `win` key wins over `key`, and mac- or
linux-only entries are skipped and counted). Comments and trailing
commas in `keybindings.json` are fine; a malformed file is named
as malformed, never read as empty. Only command ids, keys and
when-clauses are spoken, length-capped — `args` never are.
User-level keybindings outside the workspace are not read, and
the answer says so; nothing found is said honestly, with where it
looked. Read-only and offline; no keybinding is ever edited.
Hindi too: "meri keybindings check karo", "kaun se shortcuts
conflict karte hain", "ctrl alt space par kya bound hai",
"keybindings के conflicts बताओ" — answers in Devanagari, key
names staying English. The same three commands are in the Command
Palette (**Blind Coders: Check My Keybindings for Conflicts
Aloud**, **Which Shortcuts Conflict Aloud**, **What Is Bound to a
Key Aloud**; 564 commands in total), and "help with keybinding
conflicts" (or "help with shortcuts") reaches the display topic.
A negated ask ("do not check my keybindings for conflicts")
answers nothing, and neighbours keep their meanings: "what is the
shortcut for save" is still the shortcut table, "read my settings"
is settings, and "help with shortcuts" is help.

## Dockerfile reader by voice

A Dockerfile is a build recipe you should be able to hear without
scanning it line by line. These read the open `Dockerfile`,
`Dockerfile.dev` or `app.dockerfile` statically and offline — no
image is built or run, and there is no Docker daemon in this path:

| Say | Does |
|---|---|
| explain this dockerfile / what does this dockerfile do | The build shape: how many stages, each stage's base image (a non-secret global `ARG` like `node:${NODE_VERSION}` is resolved), working directory, env key **names only**, build arg names, a copies summary (including `COPY --from=builder`), run-step count, exposed ports, user, entrypoint and command, volumes and healthcheck. Long lists are capped with the rest counted |
| what base image does this use | Just the base image per stage, with the final image named |
| what ports does this expose | The final stage's `EXPOSE` ports (ranges, protocols and `${PORT}` kept as written); ports only in earlier stages are noted as not in the final image, and no `EXPOSE` is answered honestly — the base image may still expose some, since `EXPOSE` is only documentation |
| check this dockerfile | Capped spoken warnings with line numbers: a base image with no tag or the `latest` tag, no `USER` (may run as root) or an explicit root user, `apt-get` without apt-list cleanup or `--no-install-recommends`, copying the whole build context before the dependency install (every code change reinstalls dependencies), secret-looking `ARG`/`ENV` names, and shell-form `CMD`/`ENTRYPOINT` |

Env and arg values are never spoken: the parser keeps key names
only and discards values while parsing, a secret-looking arg
default is not stored at all, `RUN` lines are reduced to flags
(apt-get? cleanup? dependency install?) rather than kept as text,
and secret-looking values inside a command (`--token …`) are
redacted before anything is spoken. Line continuations, comments,
multi-stage `AS` names, JSON-array `CMD`/`COPY`, heredocs and
config inherited from a base stage (`FROM builder` keeps its
user, ports and command until overridden) are all handled. It is
a static check, not a build: a base image's own user, ports and
default command are not visible in the file, and the answers say
so. The same four commands are in the Command Palette (**Blind
Coders: Explain This Dockerfile Aloud**, **What Base Image Does
This Dockerfile Use Aloud**, **What Ports Does This Dockerfile
Expose Aloud**, **Check This Dockerfile Aloud**; 564 commands in
total), "help with dockerfile" lists the phrases, and they work
in Hindi too — asked in Hindi, the answer is spoken back in
Hindi: "dockerfile samjhao" / "डॉकरफाइल समझाओ", "base image kya
hai", "kaunse ports expose hain", "dockerfile check karo". A
negated ask ("do not explain this dockerfile", "dockerfile mat
samjhao") explains nothing, and "explain this query / cron /
regex" and "list env keys" still mean what they always meant.
## GitHub Actions workflow reader by voice

A workflow file is nested YAML whose meaning lives in its
indentation — when it runs, which jobs exist, what each job needs.
These read the open workflow aloud, deterministically and offline:
no AI, no GitHub API, and the workflow is never run. They work on
a `.github/workflows/*.yml` (or `.yaml`) file, or any YAML file
with both a top-level `on:` and `jobs:`; anything else is refused
by name, and malformed YAML is refused with its line:

| Say | Does |
|---|---|
| explain this workflow | The workflow name, its triggers (push/pull-request branches and tags, path filters, types, manual dispatch with its input names, reusable-workflow calls, and schedule crons explained in words with the GitHub Actions UTC warning), every job with its `runs-on`, `needs`, step count and step names (capped, the rest counted), matrix axes with their combination count (include/exclude entries counted), reusable-workflow jobs named as calls, top-level and per-job permissions, and env/secret names |
| what jobs are in this workflow | Just the jobs: id and name, `runs-on` or the reusable workflow it calls, `needs`, matrix summary, and step count |
| when does this workflow run | Just the triggers, schedule crons explained |

Secrets and env values are **never spoken**: `secrets.NAME`
references, reusable-call secret keys and `secrets: inherit` are
reported by name only, env variables by name only, and a step's
`run:` command is never read aloud (it can carry a token inline),
so an unnamed run step is just counted. Expressions (`${{ … }}`)
in names are spoken as "an expression", never expanded. Quoted
`'on':`, flow lists (`branches: [main, 'release/*']`), scalar
`on: push` and include-only matrices all parse; YAML anchors and
merge keys are not resolved, so a job that inherits `runs-on`
through `<<:` honestly reports no `runs-on` it can see. Long job,
step, branch, env and secret lists are capped with the rest
counted. The same three commands are in the Command Palette
(**Blind Coders: Explain This Workflow Aloud**, **What Jobs Are
in This Workflow Aloud**, **When Does This Workflow Run Aloud**;
564 commands in total), "help with workflow" (or "help with github
actions" / "help with ci") lists the phrases, and they work in
Hindi too — asked in Hindi, the answer is spoken back in Hindi:
"workflow samjhao" / "वर्कफ़्लो समझाओ", "is workflow mein kaun se
jobs hain", "yeh workflow kab chalta hai". A negated ask ("do not
explain this workflow", "workflow mat samjhao") explains nothing,
and neighbours keep their meanings: "explain this cron" is the
cron explainer, "what keys are here" is JSON/YAML navigation, and
"project summary" is the workspace summary.

## GitLab CI reader by voice

The complement to the GitHub Actions reader above: a
`.gitlab-ci.yml` is nested YAML whose meaning lives in its
indentation — which stages run in which order, which jobs sit
in each stage, which of them are manual, and what a job does.
These read it aloud, deterministically and offline: no AI, no
GitLab API, and a pipeline is never triggered. The open
`.gitlab-ci.yml` (or `.yaml`) is read itself; otherwise one is
found beside the current file, walking up to the workspace
root. Malformed YAML is named unreadable with its line, and a
file over one megabyte is refused honestly:

| Say | Does |
|---|---|
| explain this gitlab ci | The stages in order with the job count in each (GitLab's default build/test/deploy when none are declared, jobs in undeclared stages noted), the total job count and the hidden template jobs (starting with a dot, so they do not run by themselves), the default image, whether workflow rules are present, every include named, and global variable names |
| list gitlab jobs | Just the jobs: name, stage, and run conditions summarized — `when:` (manual marked), `only:`/`except:` refs, and `rules:` counted with their conditions and `when:` outcomes, capped with the rest counted — then the hidden template jobs |
| what does the build job do | That job: stage, image (inherited or default noted), run conditions, `before_script`/`script`/`after_script` summarized as a command count plus the first program of each line, variable names, artifact paths and reports, whether a cache key is set, `needs:`/`dependencies:`, `allow_failure`, `retry`, and runner tags |

Variable values are **never spoken** — global and job
variables are names only, full script lines are never read
aloud (a token inline in a command cannot leak; leading
`VAR=value` assignments are stripped unread), rule `if:`
expressions are counted rather than read out, and a remote
include URL is spoken without its query string. `include:`
entries are all named: local includes are read one level deep
(capped, each at most one megabyte, never outside the
workspace) so their jobs are included and marked as coming
from the include, while remote, template, project and
component includes are named only, not fetched, because this
is offline. `extends:` is resolved inside the file and the
local includes that were read — inherited keys are listed and
marked inherited — and an `extends:` target that is not there
is said to be unresolved rather than guessed. YAML anchors
and merge keys are not resolved. The same three commands are
in the Command Palette (**Blind Coders: Explain This GitLab
CI Aloud**, **List GitLab Jobs Aloud**, **Explain a GitLab Job
Aloud**; 564 commands in total), "help with gitlab" (or "help
with gitlab ci" / "help with pipeline") lists the phrases,
and they work in Hindi too — asked in Hindi, the answer is
spoken back in Hindi: "gitlab ci samjhao" / "यह gitlab
pipeline समझाओ", "gitlab jobs batao", "build job kya karta
hai". A negated ask ("do not explain this gitlab ci", "gitlab
ci mat samjhao") explains nothing, and neighbours keep their
meanings: "explain this workflow" and "what jobs are in this
workflow" are still the GitHub Actions reader, "what does the
build target do" is still the makefile reader, "explain this
file" is still the file summary, and "what keys are here" is
still JSON/YAML navigation.

## pre-commit config reader by voice

A `.pre-commit-config.yaml` decides which hooks run before a
commit is allowed through, but its meaning lives in nested
YAML — which repos the hooks come from, at what rev, and
which of them actually run on commit. These read it aloud,
deterministically and offline: no AI, nothing is fetched, and
hooks are never installed or run. The open
`.pre-commit-config.yaml` (or `.yml`) is read itself;
otherwise one is found beside the current file, walking up to
the workspace root. Malformed YAML is named unreadable with
its line, and a file over one megabyte is refused honestly:

| Say | Does |
|---|---|
| explain this pre-commit config | The repo and hook counts (local repos counted), the `default_stages` and `default_language_version` when set (hooks with no stages of their own use them, or pre-commit's default stages when neither is set), whether a `ci:` section is present with `autofix_prs` and the `ci.skip` hooks named, and whether a top-level `exclude:` pattern is present |
| list pre-commit hooks | The hooks repo by repo (capped, the rest counted): each repo spoken as its host only with its `rev`, then the hook ids with their stages when set, args summarized as a count, `files:`/`exclude:` patterns named, and a local hook's `entry:` as its first program |
| what hooks run on commit | Just the commit answer, split honestly: hooks with `commit` in their stages, hooks with no stages of their own that run because `default_stages` includes commit (or because no `default_stages` is set, so pre-commit's default stages apply), then manual-only hooks and other-stage hooks separated out |

A repo URL is spoken as its **host only** — credentials, path
and query string are stripped, so a token embedded in the URL
cannot leak — hook args are a count only, and a local hook's
full `entry:` is never read aloud when it carries arguments.
A hook in `ci.skip` is noted as skipped only in
pre-commit.ci, not in a local commit. YAML anchors and merge
keys are not resolved. The same three commands are in the
Command Palette (**Blind Coders: Explain This Pre-Commit
Config Aloud**, **List Pre-Commit Hooks Aloud**, **What Hooks
Run on Commit Aloud**; 564 commands in total), "help with
pre-commit" (or "help with precommit" / "help with hooks")
lists the phrases, and they work in Hindi too — asked in
Hindi, the answer is spoken back in Hindi: "pre-commit
config samjhao" / "यह pre-commit समझाओ", "pre-commit hooks
batao", "commit par kaun se hooks chalte hain". A negated ask
("do not explain this pre-commit config", "pre-commit hooks
mat batao") explains nothing, and neighbours keep their
meanings: "what changed" and "commit with message fix hooks"
are still git, "explain this file" is still the file summary,
and "what keys are here" is still JSON/YAML navigation.

## Ansible playbook reader by voice

An Ansible playbook is nested YAML whose meaning lives in its
indentation — which plays run on which hosts, whether they
escalate with `become`, which tasks and handlers they carry,
and which roles they apply. These read it aloud,
deterministically and offline: no AI, ansible is never run,
and nothing is connected to. The open file is read itself when
it looks like a playbook (a YAML list with `hosts:` keys) or a
role tasks file; otherwise `playbook.yml`, `site.yml` or
`main.yml` is found beside the current file, walking up to the
workspace root. A `roles/` directory and a `requirements.yml`
beside the playbook are read for role names. Malformed YAML is
named unreadable with its line, a file over one megabyte is
refused honestly, and a vault-encrypted file (an
`$ANSIBLE_VAULT` header) is named as encrypted and never read
further:

| Say | Does |
|---|---|
| explain this playbook | Each play: its name, hosts pattern, `become` (sudo, with the user when set), task and handler counts, roles applied, tags (capped), and variable names — secret-looking and vault variables named as vault, values never read — plus `vars_files`, imported playbooks, and local roles beside it |
| list ansible tasks | The tasks in order (capped, the rest counted): name, the module used (`ansible.builtin.copy` spoken as copy), handlers and pre/post tasks marked, block/rescue/always noted, loops noted, and `when:` conditions counted rather than read out verbatim when long |
| what roles does this use | Roles with their source named: from the playbook itself (including `include_role`/`import_role`), from `requirements.yml` (roles and collections), and the local `roles/` folders beside the playbook |

Variable values are **never spoken** — variables are names
only, and vault-encrypted variables are named as vault.
`include_tasks`, `import_tasks` and `import_playbook` are all
named: local files are read one level deep (capped, each at
most one megabyte, never outside the workspace) so their tasks
or plays are included and marked by source, while templated,
absolute, missing, oversized or vault includes are named only,
not followed, because this is offline. YAML anchors and merge
keys are not resolved. The same three commands are in the
Command Palette (**Blind Coders: Explain This Ansible
Playbook Aloud**, **List Ansible Tasks Aloud**, **List Ansible
Roles Aloud**; 564 commands in total), "help with ansible" (or
"help with playbook" / "help with roles") lists the phrases,
and they work in Hindi too — asked in Hindi, the answer is
spoken back in Hindi: "playbook samjhao" / "यह playbook
समझाओ", "ansible tasks batao", "is playbook mein kaun se
roles hain". A negated ask ("do not explain this playbook",
"playbook mat samjhao") explains nothing, and neighbours keep
their meanings: "list tasks" is still the tasks voice,
"explain this file" is still the file summary, "what keys are
here" is still JSON/YAML navigation, and the Kubernetes and
GitLab phrases keep their own readers.
## dbt project reader by voice

A dbt project is declared in `dbt_project.yml`: its name, the
profile it uses, where its models live, per-folder
materialization defaults, and vars. These read it aloud,
deterministically and offline: no AI, dbt is never run, no
warehouse is connected to, and Jinja is never evaluated. The
open `dbt_project.yml` (or `.yaml`) is read itself; otherwise
one is found beside the current file, walking up to the
workspace root. The models directory (the configured
`model-paths`) is scanned for `.sql` model names, capped, and
seed, snapshot, test and analysis directories are counted by
file name. A `packages.yml` beside the project file is read for
package names and versions. Malformed YAML is named unreadable
with its line, and a file over one megabyte is refused
honestly:

| Say | Does |
|---|---|
| explain this dbt project | The project name and version, the profile name, `model-paths`, materialization defaults per folder config (capped), var names only, the model count, seed/snapshot/test/analysis counts by directory, and `require-dbt-version` when written |
| list dbt models | The `.sql` model names (capped, the rest counted), grouped by folder, with the materialization per model only when a literal `config(materialized='…')` sets it |
| what packages does this dbt project use | The `packages.yml` entries (capped): hub packages by name and version, git and tarball packages by host only (never the full URL), local packages by path |

The profile credentials file, `profiles.yml`, is **never
opened or read** — only the profile name from
`dbt_project.yml` is spoken, and where its credentials live is
named, not read. Var values are **never spoken** — vars are
names only. Model SQL is not parsed or read out: only a literal
materialization inside a `config(…)` block is looked at, and
nothing beyond that config segment; a templated value is not
guessed at. YAML anchors and merge keys are not resolved, and
configured paths outside the workspace are named, not scanned.
The same three commands are in the Command Palette (**Blind
Coders: Explain This Dbt Project Aloud**, **List Dbt Models
Aloud**, **What Packages Does This Dbt Project Use Aloud**;
564 commands in total), "help with dbt" (or "help with data
build tool") lists the phrases, and they work in Hindi too —
asked in Hindi, the answer is spoken back in Hindi: "dbt
project samjhao" / "यह dbt समझाओ", "dbt models batao", "yeh
dbt project kaun se packages use karta hai". A negated ask
("do not explain this dbt project", "dbt models mat batao")
explains nothing, and neighbours keep their meanings: "explain
this query" and "what tables does this query use" are still
the SQL reader, "explain this file" is still the file summary,
"what keys are here" is still JSON/YAML navigation, and "list
dependencies" is still the package voice.

## Azure Pipelines reader by voice

The complement to the GitHub Actions and GitLab CI readers
above: an `azure-pipelines.yml` is nested YAML whose meaning
lives in its indentation — which branches and paths trigger
it, which stages and jobs run in which order, what pool they
run on, and what a job's steps do. These read it aloud,
deterministically and offline: no AI, no Azure DevOps API,
and a pipeline is never triggered. The open
`azure-pipelines.yml` (or `.yaml`) is read itself; otherwise
one is found beside the current file, walking up to the
workspace root. Malformed YAML is named unreadable with its
line, and a file over one megabyte is refused honestly:

| Say | Does |
|---|---|
| explain this azure pipeline | The CI trigger and pull request trigger summarized (branches, paths and tags with include/exclude, `none` said plainly, absent said as not written), schedules named by display name and cron, the default pool or `vmImage`, the stages in order with the job count in each (or the jobs when there are no stages, or the root steps as one implicit job), parameter and variable names, variable groups, every template named, and `$(VAR)` references named, not expanded |
| list azure jobs | Just the jobs, grouped by stage: name and display name, `dependsOn`, whether a condition is set (the simple `succeeded()`/`failed()`/`always()` forms named, longer conditions never read verbatim), matrix configurations, and the environment for deployment jobs, capped with the rest counted |
| what does the azure build job do | That job: stage, environment for a deployment job, pool, timeout, variable names and groups, and its steps summarized — task names with versions spoken readably (`UseDotNet@2` as "Use Dot Net version 2"), `script`/`bash`/`pwsh` steps as a command count plus the first program of each line, `displayName` used when present, template and checkout steps named |

Variable values are **never spoken** — variables are names
only, variable groups are named, full script lines and task
inputs are never read aloud (a token inline in a command
cannot leak; leading `VAR=value` assignments are stripped
unread), and conditions are noted as present rather than
read out. Local template files are read one level deep
(capped, each at most one megabyte, never outside the
workspace) and named with a summary of what they hold, but
their jobs and steps are not merged into this file's;
templates in another repository (`path@repo`) are named
only, not fetched, because this is offline. YAML anchors
and merge keys are not resolved. The same three commands are
in the Command Palette (**Blind Coders: Explain This Azure
Pipeline Aloud**, **List Azure Jobs Aloud**, **Explain an
Azure Job Aloud**; 564 commands in total), "help with azure"
(or "help with azure pipelines" / "help with azure devops")
lists the phrases, and they work in Hindi too — asked in
Hindi, the answer is spoken back in Hindi: "azure pipeline
samjhao" / "यह azure pipeline समझाओ", "azure jobs batao",
"azure ka build job samjhao". Every phrase names azure, so
neighbours keep their meanings: "explain this pipeline" and
"what does the build job do" are still the GitLab CI
reader, which owned the bare forms first, "explain this
workflow" is still the GitHub Actions reader, "list gitlab
jobs" is still GitLab, "explain this file" is still the
file summary, and "what keys are here" is still JSON/YAML
navigation. A negated ask ("do not explain this azure
pipeline", "azure pipeline mat samjhao") explains nothing.

## Jenkinsfile reader by voice

The Groovy cousin of the GitHub Actions, GitLab CI and Azure
readers above: a `Jenkinsfile` is a program, not data, so its
meaning lives in nested blocks — which agent it runs on,
which stages run in which order (and which in parallel),
what parameters and triggers it takes, and what a stage's
steps do. These read it aloud, deterministically and
offline: no AI, no Jenkins server is contacted, and Jenkins
is never run. The open `Jenkinsfile` (or `Jenkinsfile.<suffix>`)
is read itself; otherwise a `Jenkinsfile` is found beside the
current file, walking up to the workspace root. Declarative
`pipeline { … }` and scripted `node { … }` are named as such,
unbalanced braces or strings are warned about by line, and a
file over one megabyte is refused honestly:

| Say | Does |
|---|---|
| explain this jenkinsfile | Declarative or scripted named, shared libraries from `@Library`, the agent (any, none, a label, a docker image, dockerfile, kubernetes), the stages in order with parallel-branch, nested-stage and matrix notes, environment variable names, parameters with type and default, triggers (cron and pollSCM expressions, upstream projects, github push), tools, options, and `post` conditions |
| list jenkins stages | Just the stages, in order: `when` conditions (simple branch, tag and environment facts named, longer conditions noted as present), parallel branches, nested stages, matrix axes, a stage-level agent, and fail fast, capped with the rest counted |
| what does the build stage do | That stage: its `when`, agent and environment names, and its steps summarized — `sh`/`bat`/`powershell` as a command count plus the first program of each line, `echo` text capped, `junit`/`archiveArtifacts`/`stash` named by path and name, `withCredentials` as a credentials binding with variable names and credential IDs, wrappers like `dir` and `timeout` named with what they wrap, and a `script` block counted by the steps inside it |

Environment values are **never spoken** — variables are names
only, and names bound from `credentials('…')` are said to come
from the credential store. A password parameter's default is
never even read (other parameters speak type and literal
default; choice parameters list their choices). Full shell
scripts are never read aloud, so a token inline in a command
cannot leak, and step arguments are only read for the steps
named above; a git URL is spoken without credentials or
query string. Scripted `properties([ … ])` and slashy strings
are not read — both are named honestly instead of guessed
at. The same three commands are in the Command Palette
(**Blind Coders: Explain This Jenkinsfile Aloud**, **List
Jenkins Stages Aloud**, **Explain a Jenkins Stage Aloud**;
564 commands in total), "help with jenkins" (or "help with
jenkinsfile") lists the phrases, and they work in Hindi too
— asked in Hindi, the answer is spoken back in Hindi:
"jenkinsfile samjhao" / "यह jenkins pipeline समझाओ",
"jenkins stages batao", "jenkins ka build stage samjhao".
Neighbours keep their meanings: "explain this pipeline" and
"what does the build job do" are still the GitLab CI reader,
which owned the bare pipeline and job forms first, "explain
this azure pipeline" and "list azure stages" are still
Azure, "explain this workflow" is still the GitHub Actions
reader, "explain this file" is still the file summary, and
"what keys are here" is still JSON/YAML navigation. A
negated ask ("do not explain this jenkinsfile", "jenkinsfile
mat samjhao", "build stage mat samjhao") explains nothing.

## CircleCI config reader by voice

The complement to the GitHub Actions, GitLab CI, Azure
Pipelines and Jenkins readers above: a `.circleci/config.yml`
is nested YAML whose meaning lives in its indentation —
which orbs and executors it pulls in, which jobs sit in
which workflows and what they require, what schedules
trigger them, and what a job's steps do. These read it
aloud, deterministically and offline: no AI, no CircleCI
API, and a pipeline is never triggered. The open
`.circleci/config.yml` (or `.yaml`) is read itself;
otherwise one is found beside the current file, walking up
to the workspace root. Malformed YAML is named unreadable
with its line, and a file over one megabyte is refused
honestly:

| Say | Does |
|---|---|
| explain this circleci config | The config version (a setup/dynamic config named as such), the orbs with their versions, the reusable executors named with their docker or machine image and resource class, the job count and names, the workflows with their job counts, approval steps and schedule triggers named by cron and branch, reusable commands and pipeline parameters named with their types, and any workflow jobs that are not defined in this file, so they look like orb jobs |
| list circleci jobs | Just the jobs, capped with the rest counted: name, docker images or machine image and resource class (inherited from a named executor when the job uses one), parallelism, and workflow membership with `requires:`, contexts, branch/tag filters and matrix parameter names — then the approval steps |
| what does the build job do in circleci | That job: executor, images, resource class, parallelism, working directory, workflow membership and `requires:`, job parameters, environment variable names, and its steps summarized — `checkout`, `run` steps as a command count plus the first program of each line and the step's name when given, `setup_remote_docker`, `restore_cache`/`save_cache` keys named as written and never expanded, `store_artifacts`/`store_test_results` paths, `persist_to_workspace`/`attach_workspace`, reusable-command and orb steps named with their parameter names, and `when`/`unless` steps counted without reading the condition verbatim |

Environment values are **never spoken** — job, docker-image
and run-step variables are names only, full commands are
never read aloud (a token inline in a command cannot leak;
leading `VAR=value` assignments are stripped unread),
parameter defaults are not read, cache-key templates are
described (a checksum of its file, the branch name) rather
than expanded, and SSH key fingerprints are counted, never
spoken. Orbs are named with their versions, not fetched,
because this is offline, and YAML anchors and merge keys
are not resolved. The same three commands are in the
Command Palette (**Blind Coders: Explain This CircleCI
Config Aloud**, **List CircleCI Jobs Aloud**, **Explain a
CircleCI Job Aloud**; 564 commands in total), "help with
circleci" (or "help with circle ci") lists the phrases,
and they work in Hindi too — asked in Hindi, the answer is
spoken back in Hindi: "circleci config samjhao" / "यह
circleci समझाओ", "circleci jobs batao", "circleci ka
build job samjhao". Every phrase names circleci or circle
ci, so neighbours keep their meanings: "explain this
pipeline" and "what does the build job do" are still the
GitLab CI reader, which owned the bare forms first,
"explain this workflow" is still the GitHub Actions
reader, "list gitlab jobs", "list azure jobs" and "list
jenkins stages" are still theirs, "explain this file" is
still the file summary, and "what keys are here" is still
JSON/YAML navigation. A negated ask ("do not explain this
circleci config", "circleci config mat samjhao") explains
nothing.

## Voice find and replace

Search by ear, walk the matches one at a time, and replace only
after hearing exactly what will change:

| Say | Does |
|---|---|
| find login in this file / find login | Count and places in this file, landing on the first match at or after the cursor, selected, with its line read aloud |
| find all login in the workspace / find all login | Count across the workspace with per-file counts |
| search the project for login / find login in all files | Search every text file in the project: total matches and per-file counts (first five files named, the rest counted), remembered as a numbered result list |
| go to search result 3 / next search result / previous search result | Jump to that result of the last project search — file, line, column and the line itself are spoken, and the match is selected |
| next match / previous match | Walk the remembered search from where the cursor actually is — across files in workspace scope, opening each match's file — wrapping around with the wrap announced. Each landing speaks "Match 2 of 5", file, line, column and the line itself |
| first match / last match | Jump to either end of the remembered search |
| how many matches / how many matches for login in this file | A fresh count (never a remembered number); with a query it also becomes the search "next match" walks |
| replace token with auth token | **Preview only**: match count, places, and sample lines as they would read after the change. Nothing changes yet |
| replace token with auth token in the workspace | The same preview across every file |
| confirm replace / yes | Apply the previewed replace, then say how many occurrences changed and where |
| cancel replace / no | Drop the preview; nothing was changed |

Safety rules: matching is literal and case-insensitive, never
regex, so the preview is exactly what applies. Project search
never reads secret files (`.env`, credentials, keys), dependency
or generated folders (`node_modules`, `.git`, `dist`, `out`),
binary files, or files over 100,000 characters; it scans at most
300 files and keeps at most 200 matches, and when either cap
stops it the answer says "at least" and calls itself partial
instead of presenting a floor as the total. Jumping to a result
re-scans first, so the number always refers to the current list,
and a number past the end jumps nowhere and says how many
results there are. A preview expires
after two minutes, and confirming re-scans first — if any file
changed since the preview, the stale confirm applies nothing and
asks you to preview again. A search with more than 200 matches is
counted honestly as "at least 200" and a replace that large is
refused rather than partially applied; narrow the text or replace
in one file at a time. Replacing text with itself is refused, and
"next match" before any search says so instead of jumping
somewhere arbitrary. The same commands are in the Command Palette
(Blind Coders: Find in This File, Find All in Workspace, Search
the Project Aloud, Go to Search Result by Number, Go to
Next/Previous Search Result, Go to Next/Previous/First/Last
Match, Count Matches, Replace in This File, Replace in
Workspace, Confirm/Cancel Pending Replace; 564 commands in
total),
"help with search" speaks the phrases, and they work in Hindi
too: "इस फ़ाइल में login ढूंढो" / "login is file mein dhoondho",
"पूरे प्रोजेक्ट में login ढूंढो" / "pure project mein login
dhundho" (asked in Hindi, the counts are spoken back in Hindi),
"अगला search result" / "agla search result", "search result 3
पर जाओ", "अगला मैच" / "agla match", "पिछला मैच" / "pichhla
match", "कितने मैच हैं" / "kitne match hain", "login कितनी बार
है" / "login kitni baar hai", "login को signin से बदलो" /
"login ko signin se badlo" — then "हाँ बदल दो" / "haan badal do"
to confirm, "मत बदलो" / "mat badlo" to cancel. "Login ko signin
se mat badlo" (do *not* replace) is never read as a replace.

## Ask the codebase (AI pair programmer)

Ask the workspace a question out loud and get a short, navigable answer:

| Say | Does |
|---|---|
| ask the codebase where do we handle login | Find the relevant files and answer in plain language |
| where do we handle login / how do we store sessions / how does auth work | Same — the whole question is kept for retrieval and the AI provider |
| what does auth do | Ask about one part of the codebase |
| walk me through this repo | Spoken tour: file/symbol counts, top folders, README summary |
| what does this file do | Current file's summary and symbols |
| go there / yes | Jump to the file and line the last answer offered, and read that line |
| no / never mind | Drop the offer |

How it answers: the extension indexes the workspace (files, symbols,
README/doc headings) and retrieves the relevant files with deterministic
scoring — no network, no AI. With an AI key set (a free Gemini key or
a Muse key, held in VS Code SecretStorage), the provider answers the
question from the retrieved excerpts; without a key, the deterministic
retrieval answer is spoken instead, and it says so. Either way the
answer names the file and line, and "go there" actually jumps to it.
A live AI answer still needs a real key; a live mic check still needs
a real Windows PC.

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

## Syncing your settings to another machine

Say "export my settings" to save your custom commands and voice
settings to a file (`blind-coders-settings.json`), carry the file to
another machine, and say "import my settings" there. The file is
versioned, and import checks it before applying anything: a damaged
file, a file from a newer version, or a bad command inside it is
refused with a spoken error instead of breaking your setup. Your API
keys are never in the file — they stay on each machine. There is no
cloud sync yet; the file is the sync (see `docs/PLAN.md` for what a
cloud version would need).
## Web preview reader — hear the page your code renders

Say "read this page" and the extension fetches the page your code
renders and reads its accessibility structure aloud — landmarks,
headings, buttons, links, and images with and without alt text:

| Say | Does |
|---|---|
| read this page / preview this page | Fetch the preview URL and speak the summary, e.g. "5 headings, 3 buttons, 2 images missing alt text" |
| read this page http://localhost:3000 | Fetch that URL instead of the setting |
| preview https://example.com/docs | Fetch any http(s) URL |
| read the headings | Headings of the last page read, with levels |
| what buttons are there | Buttons of the last page read |
| read the links | Links of the last page read |
| which images are missing alt text | Images without alt text, by file name |

Set `blindCoders.previewUrl` to your local preview address (e.g.
`http://localhost:3000`) so "read this page" needs no URL spoken; a
URL spoken with the command always wins over the setting.

How it works: the page is fetched with plain Node http/https and the
HTML is parsed locally (`src/previewReader.ts`) — no headless browser,
no live browser, no JavaScript execution. Fetch failures are spoken,
not silent: unreachable address, HTTP error, non-HTML response, a page
too big to read, or too many redirects each get their own message.
Honest limit: a page that only renders through JavaScript comes back
as (nearly) empty HTML, and the summary says so. Reading
JavaScript-rendered pages needs a real Windows PC + a live browser,
which this VM cannot provide — that is out of scope for the parser
path, by design.

## Setup

No key is required to start — every key below unlocks one layer, and
the editor stays useful without any of them.

**Windows microphone (SoX)** — live mic capture spawns SoX
(`sox.exe`); Windows does not ship it. Install it once and restart
Blind Coders so the new PATH is picked up:

```powershell
winget install ChrisBagwell.SoX
```

Without SoX the extension still loads and typed voice commands
work; pressing push-to-talk speaks this same install guidance
instead of failing silently. (macOS: `brew install sox`;
Linux: `sudo apt install sox` or your distro's equivalent.)

| Key | Unlocks | How to set it |
|---|---|---|
| Gradium | Live voice commands, readback and translation | **Blind Coders: Set Gradium API Key** (or say "set Gradium API key"), or the `GRADIUM_API_KEY` environment variable |
| Gemini (free) | AI explanations, review, fixes, test generation, app builder | **Blind Coders: Set Gemini API Key** (free key from [aistudio.google.com](https://aistudio.google.com/app/apikey)) |
| Muse | The same AI features, as an alternative provider | **Blind Coders: Set Muse API Key** |
| GitHub token | Voice pull requests | Say "set GitHub token", or sign in to GitHub in VS Code |

All four keys — Gradium, Gemini, Muse and GitHub — live in VS Code
SecretStorage only, never in a file, setting, or log, and are never
included in a settings export. Each has a Set and a Clear command
(**Blind Coders: Clear Gradium API Key**, and likewise for the
others); a new key takes effect immediately, no reload needed. The
old plain `blindCoders.apiKey` setting is deprecated: a value left
there is migrated into SecretStorage once on startup and then
removed from your settings. With no Gradium key set, voice falls back to the on-device path
below instead of failing — the extension never crashes and never
logs your key.

## Offline voice (no API key)

When Gradium has no key or no network, the extension speaks and
listens on-device (`blindCoders.offlineFallback`, default true):

- **Readback** — the OS text-to-speech: Linux `espeak-ng`, Windows
  SAPI via PowerShell, macOS `say`.
- **Commands** — a prebuilt `whisper.cpp` binary plus speech models,
  downloaded once into extension storage by
  `Blind Coders: Check Offline Voice` (~227 MB total: ~10 MB binary,
  ~74 MB tiny model, ~142 MB base model). No model binary is ever
  committed to the repo.
- **Hindi** — the base model is used automatically for Hindi (and any
  non-English language); English stays on the faster tiny model. Set
  `blindCoders.sourceLanguage` to `hi` so the language is passed
  explicitly — auto-detect mangles Hindi. Offline whisper spells Hindi
  in Latin letters ("read me file kholo"), and the parser understands
  those Romanised commands, including "line bayaalees par jao".
- **Streaming** — long utterances are transcribed in overlapping
  4 s windows, so the sidebar shows a partial transcript after the
  first window instead of waiting for the whole recording.

Honest limits: offline is slower than Gradium (roughly 0.7–1.6 s of
compute per second of audio on the test VM, plus a model load per
utterance) and has no silence auto-stop — you stop with the same
push-to-talk toggle. Hindi accuracy is usable for short commands but
not perfect, and `-l hi` can occasionally emit Urdu script instead
of Romanised Hindi. Translation stays Gradium-only. The Windows SAPI
path is code-complete but untested on a real Windows PC.

## Offline mode

The editor is genuinely useful with no internet. Say **"what works
offline"** (or run `Blind Coders: What Works Offline`) and it reads
this table aloud, starting with whether offline readback and offline
commands are ready on your machine.

| Capability | Works offline? | Needs | Note |
|---|---|---|---|
| Voice commands (open, go to, save, run, git, debug) | works offline | Offline STT download (~85 MB, once) | Commands are parsed and run on the machine. Needs the one-time whisper download; without it, no commands are heard offline. |
| Readback (read code, errors, terminal aloud) | works offline | OS text-to-speech (SAPI on Windows) | Windows reads aloud with its built-in SAPI voices. No download and no key needed. |
| Explain this function / explain this error | works offline | Nothing | Deterministic explanations grounded in the workspace: comments, README, the built-in error guide, and where the symbol lives. |
| File outline, where am I, spell word, where is this used, go to symbol | works offline | Nothing | Uses the language server already in the editor. No network involved. |
| Dictate code | partly works offline | Offline STT download (~85 MB, once) | Short dictation works offline, but the tiny model mishears long or unusual words. Free-form dictation is more reliable through Gradium. |
| Hindi voice commands | partly works offline | Offline STT base model (~142 MB, once) | The tiny model barely understands Romanised Hindi; the base model is better but still not reliable. Full Hindi speech-to-speech needs Gradium. |
| Translation (speak Hindi, hear English) | needs the internet | Gradium S2S | Live speech-to-speech translation has no offline equivalent. It needs Gradium and a network connection. |
| Voice clone (speak in your own voice) | needs the internet | Gradium | Creating the clone and speaking with it both run on Gradium. Offline readback uses the OS voice instead. |
| AI explanations and code review | needs the internet | Gemini (free) or Muse API key + network | Anything that says "ask Muse" or "review this" calls the selected AI provider (`blindCoders.aiProvider`; `auto` prefers Gemini). Without a key it falls back to the offline explainer. |
| Local small language model | partly works offline | Runtime + model download (~490 MB, once) | Proven on Linux in December 2026: the runtime runs and a prompt returned a correct answer. Not yet run on Windows, which is the platform this extension targets. |

The local small model (llama.cpp + Qwen2.5-Coder 0.5B) is
scaffolded, not finished: the extension can download it
(`Blind Coders: Check Local Small Model`, turn on
`blindCoders.localModelEnabled` first), and a prompt through it
returned a correct answer on Linux — but it has not run on Windows
yet and is not wired into the explainer. No model or runtime binary
is ever committed to the repo.

## Settings

| Setting | Default | Notes |
|---|---|---|
| `blindCoders.apiKey` | `""` | Deprecated: Gradium key now lives in SecretStorage (**Blind Coders: Set Gradium API Key**); a value here is migrated once on startup and cleared |
| `blindCoders.aiProvider` | `"auto"` | Which AI brain answers: `auto` (Gemini when a Gemini key is set, else Muse), `gemini`, `muse`, or `off` (disables AI answers) |
| `blindCoders.geminiModel` | `"gemini-flash-lite-latest"` | Gemini model for spoken AI explanations (free tier covers Flash; Flash-Lite default, set `gemini-flash-latest` for deeper Flash; key via `Blind Coders: Set Gemini API Key`, SecretStorage only; one fallback try on the other Flash model, 18s cap) |
| `blindCoders.verbosity` | `"normal"` | `"brief"` shortens routine spoken prompts; help and errors unchanged. Say "be brief" / "verbosity normal" |
| `blindCoders.speechRate` | `150` | On-device voice speed in words per minute (80–400). Say "speak faster", "speak slower" or "set speech rate to 200". The Gradium voice has no rate setting |
| `blindCoders.brailleDisplayWidth` | `40` | Cells per row on a refreshable braille display (10–80) |
| `blindCoders.brailleGrade` | `"computer"` | Braille code for the live view: `computer` or `grade1` (UEB) |
| `blindCoders.museModel` | `"muse-spark-1.3"` | Meta Muse model for spoken AI explanations, reviews, and fix suggestions |
| `blindCoders.museBaseUrl` | `"https://api.meta.ai/v1"` | HTTPS base URL for the Meta Model API (key + code excerpt go here) |
| `blindCoders.sourceLanguage` | `"auto"` | Language you speak (STT input); `"auto"` detects it |
| `blindCoders.targetLanguage` | `"en"` | Target language for S2S translation |
| `blindCoders.voiceId` | `""` | Gradium voice UID for readback (default voice if empty) |
| `blindCoders.autoStopOnSilence` | `true` | Auto-stop listening after silence (hold-to-talk equivalent) |
| `blindCoders.silenceTimeoutMs` | `2500` | Silence in ms before auto-stop fires |
| `blindCoders.earconsEnabled` | `true` | Play earcon tones for build passed / test failed / new errors / accepted command / listening start |
| `blindCoders.pushToTalkKey` | `"ctrl+alt+space"` | Informational; rebind in Keyboard Shortcuts |
| `blindCoders.macros` | `[]` | Your custom voice commands: `{ phrase, actions[] }` (see above) |
| `blindCoders.previewUrl` | `""` | Default page for "read this page" (e.g. `http://localhost:3000`) |
| `blindCoders.offlineFallback` | `true` | Fall back to on-device speech (OS TTS + downloaded whisper STT) when Gradium has no key or no network |
| `blindCoders.localModelEnabled` | `false` | Allow the local small model download (llama.cpp + Qwen2.5-Coder 0.5B, ~490 MB once). Off by default: proven on Linux, not yet on Windows |

## Development

```bash
cd extensions/blind-coders
npm install
npm run compile
```

Press `F5` in VS Code / VSCodium to launch an Extension Development Host.

To build an installable VSIX (compiles first via `vscode:prepublish`):

```bash
npm run package
code --install-extension blind-coders-0.2.0.vsix
```
