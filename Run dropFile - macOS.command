#!/bin/sh
# dropFile launcher for macOS — double-click this file in Finder.
cd "$(dirname "$0")" || exit 1

# Finder-launched shells can have a minimal PATH, so also look in the usual
# Node.js install locations (official installer, Homebrew on Intel/Apple Silicon,
# nvm, Volta, asdf, mise).
if ! command -v node >/dev/null 2>&1; then
  for dir in \
    /usr/local/bin \
    /opt/homebrew/bin \
    /opt/local/bin \
    "$HOME/.volta/bin" \
    "$HOME/.asdf/shims" \
    "$HOME/.local/share/mise/shims" \
    "$HOME/.nvm/current/bin" \
    "$HOME/nvm/current/bin"; do
    if [ -x "$dir/node" ]; then
      PATH="$dir:$PATH"
      export PATH
      break
    fi
  done
fi

if ! command -v node >/dev/null 2>&1; then
  for candidate in "$HOME"/.nvm/versions/node/*/bin/node /usr/local/opt/node*/bin/node /opt/homebrew/opt/node*/bin/node; do
    if [ -x "$candidate" ]; then
      PATH="$(dirname "$candidate"):$PATH"
      export PATH
      break
    fi
  done
fi

if ! command -v node >/dev/null 2>&1; then
  echo
  echo "  Node.js was not found on this Mac."
  echo "  Install Node.js 20 or newer from https://nodejs.org/ and run this file again."
  echo
  read -r -p "  Press Enter to close..." _
  exit 1
fi

NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]" 2>/dev/null)
if [ -n "$NODE_MAJOR" ] && [ "$NODE_MAJOR" -lt 20 ] 2>/dev/null; then
  echo
  echo "  dropFile needs Node.js 20 or newer, but version $NODE_MAJOR was found."
  echo "  Install a newer Node.js from https://nodejs.org/ and run this file again."
  echo
  read -r -p "  Press Enter to close..." _
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "  First run: installing dropFile dependencies..."
  npm install || {
    echo "  Dependency installation failed. Check your internet connection and try again."
    read -r -p "  Press Enter to close..." _
    exit 1
  }
fi

echo
echo "  Starting dropFile... your browser will open automatically."
echo "  Keep this window open while you use dropFile. Press Ctrl+C to stop."
echo
node server.js --open
status=$?
echo
read -r -p "  Press Enter to close..." _
exit $status
