#!/usr/bin/env bash
# Bundle the Blind Coders voice extension into the cloned VS Code tree so it
# ships as a built-in extension, enabled by default.
#
# Mechanism (verified against the cloned microsoft/vscode 1.143.1 tree):
# - Packaging scans the extensions dir: build/lib/extensions.ts
#   `doPackageLocalExtensionsStream` globs `extensions/*/package.json` and
#   `scanBuiltinExtensions` readdir's it. Any folder there with a
#   package.json is packaged into the shipped product — no Marketplace
#   install, no product.json `builtInExtensions` entry (that array is only
#   for extensions downloaded from their own repos at build time, e.g.
#   js-debug; see `download-builtin-extensions`).
# - Dependencies are NOT installed by VS Code's own build for our
#   extension: build/npm/postinstall.ts runs npm only in the hardcoded
#   directory list in build/npm/dirs.ts, which has no blind-coders entry.
#   So this script installs the deps itself (below).
# - TypeScript is NOT compiled by any build step for a plain extension:
#   `compile-extensions` uses a hardcoded tsconfig list in
#   build/gulpfile.extensions.ts, and `compile-extensions-build` only
#   packages (fromLocalNormal -> vsce.listFiles copies files as-is).
#   Extensions that ship working code either bundle with esbuild.mts
#   (fromLocalEsbuild RUNS the esbuild script at package time) or arrive
#   pre-compiled. Our extension has neither, so this script compiles it
#   with tsc so out/extension.js exists when packaging runs.
#
# This script is called from prepare_vscode.sh, after patches are applied
# and BEFORE `npm ci` inside vscode/, so the extension is in place before
# the build's packaging steps run.
#
# Usage: ./scripts/bundle-extension.sh
#   Run from the repo root. Idempotent: re-running replaces the copy.
#   Env overrides: EXT_SRC (default extensions/blind-coders),
#   VSCODE_DIR (default vscode).

set -e

ROOT="$( cd "$( dirname "${BASH_SOURCE[0]}" )/.." && pwd )"
EXT_SRC="${EXT_SRC:-${ROOT}/extensions/blind-coders}"
VSCODE_DIR="${VSCODE_DIR:-${ROOT}/vscode}"
DEST="${VSCODE_DIR}/extensions/blind-coders"

if [[ ! -d "${EXT_SRC}" ]]; then
  echo "bundle-extension: extension source not found: ${EXT_SRC}" >&2
  exit 1
fi

if [[ ! -d "${VSCODE_DIR}" ]]; then
  echo "bundle-extension: cloned vscode dir not found: ${VSCODE_DIR} (run get_repo.sh first)" >&2
  exit 1
fi

if [[ ! -f "${EXT_SRC}/package.json" ]]; then
  echo "bundle-extension: ${EXT_SRC}/package.json missing" >&2
  exit 1
fi

echo "bundle-extension: copying ${EXT_SRC} -> ${DEST}"
rm -rf "${DEST}"
mkdir -p "${DEST}"

# Copy source only: compiled output (out/) and node_modules are rebuilt /
# reinstalled below, so a stale local build can never leak into the product.
if command -v rsync >/dev/null 2>&1; then
  rsync -a --exclude 'node_modules' --exclude 'out' --exclude '.vscode-test' --exclude 'bin' --exclude '*.vsix' \
    "${EXT_SRC}/" "${DEST}/"
else
  cp -r "${EXT_SRC}/." "${DEST}/"
  rm -rf "${DEST}/node_modules" "${DEST}/out" "${DEST}/.vscode-test" "${DEST}/bin" "${DEST}"/*.vsix
fi

# Install ALL dependencies (dev included) so TypeScript is available,
# compile the extension, then prune dev dependencies so they don't ship.
# --no-audit --no-fund: no network chatter beyond the registry.
if [[ "${OS_NAME:-}" == "windows" || "${BUNDLE_ZERO_SETUP:-}" == "1" ]]; then
  echo "bundle-extension: fetching zero-setup voice assets"
  "${ROOT}/scripts/fetch-zero-setup-assets.sh" "${DEST}/bin/win32-x64"
  test -s "${DEST}/bin/win32-x64/sox/sox.exe"
  test -s "${DEST}/bin/win32-x64/whisper/whisper-cli.exe"
  test -s "${DEST}/bin/win32-x64/whisper/ggml-tiny.bin"
fi

echo "bundle-extension: installing dependencies in ${DEST}"
cd "${DEST}"
npm ci --no-audit --no-fund

echo "bundle-extension: compiling TypeScript (npm run compile)"
npm run compile

if [[ ! -f "out/extension.js" ]]; then
  echo "bundle-extension: compile produced no out/extension.js" >&2
  exit 1
fi

echo "bundle-extension: pruning dev dependencies"
npm prune --omit=dev

# Sanity: the manifest the build will read must identify our extension,
# declare the Gemini key command, and activate on startup; the compiled
# entry point must contain that command's registration, and the runtime
# dependencies must survive the dev prune. A bundle missing any of these
# would install fine and then fail silently for a blind user.
node -e "
const fs=require('fs');
const p=require('./package.json');
const fail=(m)=>{console.error('bundle-extension: '+m);process.exit(1);};
if(p.publisher!=='SiddhantKoli'||p.name!=='blind-coders')fail('unexpected publisher/name in package.json');
const cmds=(p.contributes&&p.contributes.commands||[]).map(c=>c.command);
if(!cmds.includes('blindCoders.setGeminiApiKey'))fail('blindCoders.setGeminiApiKey not declared in package.json');
if(!(p.activationEvents||[]).includes('onStartupFinished'))fail('onStartupFinished activation missing');
if(!fs.readFileSync('out/extension.js','utf8').includes('setGeminiApiKey'))fail('out/extension.js has no setGeminiApiKey registration');
for(const dep of Object.keys(p.dependencies||{})){
  if(!fs.existsSync('node_modules/'+dep+'/package.json'))fail('runtime dependency missing after prune: '+dep);
}
console.log('bundle-extension: bundled '+p.publisher+'.'+p.name+'@'+p.version+' ('+cmds.length+' commands)');
"

echo "bundle-extension: done"
