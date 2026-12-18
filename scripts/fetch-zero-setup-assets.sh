#!/usr/bin/env bash
# Fetch Windows zero-setup voice assets into the bundled extension:
# SoX (microphone), whisper.cpp binary, and ggml-tiny model.
# Assets are build-time only and gitignored; installer users need no
# SoX install, model download, API key, or settings for basic voice.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST="${1:-${ROOT}/extensions/blind-coders/bin/win32-x64}"
TMP="$(mktemp -d)"
trap 'rm -rf "${TMP}"' EXIT

SOX_SHA256="8072cc147cf1a3b3713b8b97d6844bb9389e211ab9e1101e432193fad6ae6662"
SOX_URL="https://downloads.sourceforge.net/project/sox/sox/14.4.2/sox-14.4.2-win32.zip"
WHISPER_URL="https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip"
WHISPER_SHA256="ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b"
MODEL_URL="https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin"
MODEL_SHA1="bd577a113a864445d4c299885e0cb97d4ba92b5f"

mkdir -p "${DEST}/sox" "${DEST}/whisper"

echo "zero-setup: downloading SoX"
curl -fL --retry 3 -o "${TMP}/sox.zip" "${SOX_URL}"
echo "${SOX_SHA256}  ${TMP}/sox.zip" | sha256sum -c -
python3 -m zipfile -e "${TMP}/sox.zip" "${TMP}/sox"
SOX_EXE="$(find "${TMP}/sox" -iname sox.exe -print -quit)"
test -n "${SOX_EXE}"
cp -a "$(dirname "${SOX_EXE}")/." "${DEST}/sox/"
test -s "${DEST}/sox/sox.exe"

echo "zero-setup: downloading whisper.cpp"
curl -fL --retry 3 -o "${TMP}/whisper.zip" "${WHISPER_URL}"
echo "${WHISPER_SHA256}  ${TMP}/whisper.zip" | sha256sum -c -
python3 -m zipfile -e "${TMP}/whisper.zip" "${TMP}/whisper"
WHISPER_EXE="$(find "${TMP}/whisper" -iname whisper-cli.exe -print -quit)"
test -n "${WHISPER_EXE}"
cp -a "$(dirname "${WHISPER_EXE}")/." "${DEST}/whisper/"
test -s "${DEST}/whisper/whisper-cli.exe"

echo "zero-setup: downloading ggml-tiny model"
curl -fL --retry 3 -o "${DEST}/whisper/ggml-tiny.bin" "${MODEL_URL}"
echo "${MODEL_SHA1}  ${DEST}/whisper/ggml-tiny.bin" | sha1sum -c -

cat > "${DEST}/THIRD-PARTY-NOTICES.txt" <<'EOF'
Bundled zero-setup voice components:
- SoX 14.4.2 (GPL-2.0-or-later; libsox LGPL-2.1-or-later), https://sourceforge.net/projects/sox/
  License/readme files from the official zip are included beside sox.exe.
- whisper.cpp b5907 (MIT), https://github.com/ggml-org/whisper.cpp
- OpenAI Whisper ggml-tiny model (MIT), https://huggingface.co/ggerganov/whisper.cpp
EOF

echo "zero-setup: bundled assets ready in ${DEST}"
find "${DEST}" -type f -printf '%s %p\n' | sort -nr | head -20
