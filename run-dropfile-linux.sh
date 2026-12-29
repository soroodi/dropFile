#!/bin/sh
# dropFile launcher for Linux — run with:  ./run-dropfile-linux.sh
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  for dir in \
    "$HOME/.volta/bin" \
    "$HOME/.asdf/shims" \
    "$HOME/.local/share/mise/shims" \
    "$HOME/.nvm/current/bin" \
    "$HOME/nvm/current/bin" \
    /usr/local/bin \
    /snap/bin; do
    if [ -x "$dir/node" ]; then
      PATH="$dir:$PATH"
      export PATH
      break
    fi
  done
fi

if ! command -v node >/dev/null 2>&1; then
  for candidate in "$HOME"/.nvm/versions/node/*/bin/node; do
    if [ -x "$candidate" ]; then
      PATH="$(dirname "$candidate"):$PATH"
      export PATH
      break
    fi
  done
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js was not found. Install Node.js 20 or newer from https://nodejs.org/ and run this file again."
  exit 1
fi

NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]" 2>/dev/null)
if [ -n "$NODE_MAJOR" ] && [ "$NODE_MAJOR" -lt 20 ] 2>/dev/null; then
  echo "dropFile needs Node.js 20 or newer, but version $NODE_MAJOR was found. Install a newer Node.js and try again."
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "First run: installing dropFile dependencies..."
  npm install || exit 1
fi

echo "Starting dropFile... your browser will open automatically."
echo "Keep this window open while you use dropFile. Press Ctrl+C to stop."
exec node server.js --open
