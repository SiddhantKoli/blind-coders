# Live testing checklist

Automated tests stub VS Code and simulate voice. They prove the parser,
handlers, and activation work — they do not prove a real microphone,
real speech recognition, or a blind developer's experience. This
checklist is the gate between "tests pass" and "it works".

Record every run: date, Windows version, installer version, microphone,
accent/language spoken, each command tried, what was heard back, and
pass/fail. File failures as GitHub issues with that record attached.

## 1. Zero-setup install (Windows, fresh user profile)

- [ ] Download the latest `BlindCodersUserSetup-x64-*.exe` release asset
- [ ] Install with no admin rights, no API key, no settings changed
- [ ] First launch opens the Voice sidebar and speaks/shows the welcome
- [ ] Press `1` then `2` in the Voice sidebar: welcome replays
- [ ] No error toast about SoX, whisper, or the model

## 2. Microphone round-trip (offline, no key)

Hold Space in the Voice sidebar (or `Ctrl+Alt+Space`) for each:

- [ ] "open *a real file in the workspace*" — file opens, confirmed aloud
- [ ] "go to line forty two" — cursor moves, line read aloud
- [ ] "read the errors" in a file with a deliberate syntax error
- [ ] "next error" walks to the diagnostic
- [ ] "where am I" — file, line, function spoken correctly
- [ ] "list commands" — help is spoken, not just shown
- [ ] "stop speaking" interrupts a long readback immediately
- [ ] "stop listening" turns the mic off; status bar agrees
- [ ] Repeat the set in Hindi/Hinglish phrases
- [ ] Repeat with background noise and at arm's length from the mic

Note recognition failures word-for-word: what was said vs. what the
output channel shows was heard. Whisper tiny is the accuracy ceiling
offline; log where it breaks (names, code words, numbers).

## 3. Editing loop

- [ ] "dictate const total equals price times quantity" inserts sane code
- [ ] "delete line" asks for confirmation before deleting
- [ ] "undo" restores it and says so
- [ ] "run tests" / "read test results" on a small real project
- [ ] "git status", then "commit changes" with confirmation, then cancel once

## 4. Blind / low-vision user session (the real test)

- [ ] 2–3 blind or low-vision developers, their own machine + screen reader
- [ ] Task: open a project, find a function, fix a seeded bug, run tests —
      voice only, screen reader allowed as complement
- [ ] Log every point where they needed sighted help or gave up on voice
- [ ] Ask what the first 10 commands they would teach another blind dev are;
      compare with the README core 30 and update it from their answer

## 5. Optional upgrades (only after 1–4 pass)

- [ ] Gradium key: live speech-to-speech round-trip, translation phrase
- [ ] Gemini/Muse key: "explain this error" quality and latency
- [ ] Keys survive restart (SecretStorage) and never appear in logs/output
