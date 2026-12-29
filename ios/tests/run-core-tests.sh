#!/bin/sh
# Runs the platform-independent dropFile Host core tests (Foundation only).
# Works on macOS / Linux and on Windows (Git Bash / WSL) with a Swift toolchain.
set -e
cd "$(dirname "$0")"
CORE="../DropFileHost/DropFileHost/Core"
OUT="${TMPDIR:-/tmp}/dropfile-core-tests"
swiftc -O "$CORE"/*.swift ./*.swift -o "$OUT"
"$OUT"