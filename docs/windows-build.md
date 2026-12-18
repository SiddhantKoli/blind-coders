# Blind Coders Windows build

The **Build - Windows installer** workflow builds stable Windows x64 on
GitHub's `windows-2022` image. It runs on every push to `phase-2` or
`master`. It also supports **Actions → Build - Windows installer → Run
workflow** once GitHub registers the workflow on the default branch.

## Build and packaging

1. The runner checks out the triggering revision, sets up Node from
   `.nvmrc` (currently 24.18.0, matching the VS Code pin), and sets up
   Python 3.11. It checks for jq, 7-Zip, Rust, WiX 3, and the Windows SDK
   10.0.17763.0 tools used for MSI language transforms.
   [Windows Server 2022 runner inventory](https://github.com/actions/runner-images/blob/main/images/windows/Windows2022-Readme.md)
2. `get_repo.sh` fetches the VS Code commit in `upstream/stable.json`
   (currently 1.143.1 at `e6468682`) into `vscode/`. It exports the upstream
   commit, tag, and release version for later steps. The release version
   appends a UTC day-of-year and hour stamp to the upstream tag.
3. `build.sh` uses `CI_BUILD=no` to prepare, compile, and stage the app in
   one job. `prepare_vscode.sh` overlays stable assets, merges the root
   `product.json` over upstream branding, applies patches, bundles the
   voice extension, and runs `npm ci` in `vscode/`. The build runs
   `vscode-min-prepack`, prepares the Windows license, updater helper and
   Group Policy definitions, then runs `vscode-win32-x64-min-packing` and
   builds the Rust CLI. The workflow verifies that the staged app contains
   the voice extension's manifest and compiled entry point.
4. `prepare_assets.sh` adds the Inno updater helper, archives the portable
   app with 7-Zip, compiles the per-user and system installers with Inno
   Setup, builds both WiX MSI variants with their language transforms,
   and archives the CLI. The workflow checks all six outputs are nonempty
   before uploading `assets/`.

## Branding and the voice extension

The application displays **Blind Coders**, uses `blindcoders` for the
application name and URL protocol, and defines its project links in
`product.json`. The Inno Setup AppIds are distinct by architecture and
installation scope. WiX uses a separate stable Blind Coders upgrade code
for both MSI variants. Keep these IDs stable across releases so installers
can identify earlier installations.

`scripts/bundle-extension.sh` copies `extensions/blind-coders/` to
`vscode/extensions/blind-coders/`. It installs the locked dependencies
with `npm ci`, builds TypeScript via `npm run compile`, checks for
`out/extension.js`, and prunes dev dependencies. VS Code's local extension
packaging discovers the manifest in that directory and stages
`SiddhantKoli.blind-coders` under `resources/app/extensions/blind-coders/`.
The extension's `.vscodeignore` excludes TypeScript source and tests.

## Artifacts

Download `blindcoders-windows-x64` from the successful workflow run.
GitHub Actions retains it for 14 days.

| File | Contents |
| --- | --- |
| `BlindCodersUserSetup-x64-<version>.exe` | Per-user Inno Setup installer |
| `BlindCodersSetup-x64-<version>.exe` | System-wide Inno Setup installer |
| `BlindCoders-x64-<version>.msi` | Standard WiX MSI |
| `BlindCoders-x64-updates-disabled-<version>.msi` | WiX MSI built after removing the desktop update URL from the staged product metadata |
| `BlindCoders-win32-x64-<version>.zip` | Portable desktop app |
| `blindcoders-cli-win32-x64-<version>.tar.gz` | Standalone Windows CLI |

## Limits and release verification

- Desktop and CLI update feeds are disabled for this workflow. Both MSI
   variants ship with desktop updates disabled. The workflow skips remote
   server archives, builds x64 only, and performs no release signing or
   GitHub Release publication.
- The installer uses the Blind Coders icon set (dark tile, gold
  braille-dot "B") from `src/stable/resources/win32/`. Live microphone
  capture uses SoX bundled in the installer, together with whisper.cpp
  and the ggml-tiny model, so basic voice needs no setup or API key.
- The earlier Linux run verified extension bundling through VS Code's
   extension staging and stopped at the full client esbuild step under
   memory pressure. The Windows installer build and artifact upload require
   the GitHub Actions runner.
- After a successful run on `master`, the **Smoke test - Windows
  installer** workflow starts automatically (`workflow_run`, so it
  tests that exact build's artifact, never an older one): it installs
  the MSI silently, verifies the bundled extension (including the
  `Blind Coders: Set Gemini API Key` command and runtime deps), and
  launches the editor. It can also be run manually to re-test the
  latest successful build. Then smoke-test by hand on Windows.
   Check the app branding and the Blind Coders commands, exercise voice
   input with SoX, and verify MSI installation and upgrade behavior before
   manually attaching the artifacts to a GitHub Release. Icons are the
   Blind Coders set (dark tile, gold braille-dot "B") — see
   `icons/README.md` and `icons/generate_blindcoders_icons.py`; the
   installer uses the committed files under
   `src/stable/resources/win32/` and
   `build/windows/msi/resources/stable/`.
