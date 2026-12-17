#!/usr/bin/env bash
# Local Linux pipeline validation for Blind Coders.
#
# Runs the VSCodium flow (get_repo.sh + build.sh) on this machine with Blind
# Coders branding and the bundled voice extension. This validates the whole
# pipeline — clone, patches, branding, extension bundling, compile, package.
#
# A Linux build is NOT a Windows installer. The Windows installer is built
# by .github/workflows/build-windows.yml on a Windows runner; see
# docs/windows-build.md.
#
# Usage: ./scripts/build-linux-local.sh 2>&1 | tee -a build.log
#   Run from the repo root. Requires: node (see .nvmrc), jq, git, python3.
#   Env: MAX_OLD_SPACE_SIZE (default 2048 — this VM has ~8G RAM and the
#   upstream default of 8192 will OOM here).

set -e

cd "$( dirname "${BASH_SOURCE[0]}" )/.."

# This VM's sandbox blocks chown, so node-gyp's Node-headers install fails
# with `TAR_ENTRY_ERROR EPERM: operation not permitted, fchown` during
# prepare (see build.log, first attempt 2026-12-10). fakeroot intercepts
# chown and fakes success, which is all the extraction needs. Re-exec
# under fakeroot once when it is installed (FAKEROOTKEY is set inside).
if [[ -z "${FAKEROOTKEY:-}" ]] && command -v fakeroot >/dev/null 2>&1; then
  exec fakeroot "$0" "$@"
fi

export CI_BUILD="no"
export OS_NAME="linux"
export VSCODE_ARCH="x64"
export VSCODE_QUALITY="stable"
export SHOULD_BUILD="yes"
export SHOULD_BUILD_REH="no"
export SHOULD_BUILD_REH_WEB="no"
# No Blind Coders update feed exists yet; never point users at VSCodium's.
export DISABLE_UPDATE="yes"
export APP_NAME="BlindCoders"
export BINARY_NAME="blindcoders"
export GH_REPO_PATH="SiddhantKoli/blind-coders"
export ORG_NAME="SiddhantKoli"
export ASSETS_REPOSITORY="SiddhantKoli/blind-coders"
export MAX_OLD_SPACE_SIZE="${MAX_OLD_SPACE_SIZE:-2048}"

if [[ ! -d "vscode" ]]; then
  echo "build-linux-local: cloning microsoft/vscode..."
  . ./get_repo.sh
else
  echo "build-linux-local: reusing existing vscode/ checkout"
  MS_COMMIT="$( jq -r '.commit' "./upstream/${VSCODE_QUALITY}.json" )"
  MS_TAG="$( jq -r '.tag' "./upstream/${VSCODE_QUALITY}.json" )"
  if [[ -f "build.log" ]]; then
    RELEASE_VERSION="$( grep -o 'RELEASE_VERSION="[^"]*"' build.log | tail -1 | cut -d'"' -f2 )"
  fi
  if [[ -z "${RELEASE_VERSION}" ]]; then
    TIME_PATCH=$( printf "%04d" $(($(date +%-j) * 24 + $(date +%-H))) )
    RELEASE_VERSION="${MS_TAG}${TIME_PATCH}"
  fi
  export MS_COMMIT MS_TAG RELEASE_VERSION
fi

echo "build-linux-local: MS_TAG=${MS_TAG} MS_COMMIT=${MS_COMMIT} RELEASE_VERSION=${RELEASE_VERSION}"

. ./build.sh
