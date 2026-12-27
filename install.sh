#!/bin/bash
# Pickle Pet installer: builds the notch app, installs it to /Applications,
# and sets up two Launch Agents (local server + notch overlay).
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
U="gui/$(id -u)"
APP="/Applications/Pickle Pet.app"

command -v swiftc >/dev/null 2>&1 || {
  echo "swiftc not found — install the Xcode Command Line Tools first:"
  echo "  xcode-select --install"
  exit 1
}

echo "🥒 Building the notch app..."
mkdir -p "$DIR/build"
swiftc -O "$DIR/NotchPet.swift" -o "$DIR/build/notchpet" \
  -framework Cocoa -framework WebKit

# Stop anything running BEFORE replacing the binary: re-signing a running app
# makes macOS SIGKILL it later with "Code Signature Invalid".
launchctl bootout "$U/com.picklepet.app" 2>/dev/null || true
launchctl bootout "$U/com.picklepet.server" 2>/dev/null || true
sleep 1

echo "🥒 Installing $APP..."
mkdir -p "$APP/Contents/MacOS"
cp "$DIR/app/Info.plist" "$APP/Contents/Info.plist"
cp "$DIR/build/notchpet" "$APP/Contents/MacOS/notchpet"
codesign --force --sign - "$APP"

# First run: create personal configs from the examples (never overwritten).
for f in reminders goals screentime-config; do
  [ -f "$DIR/$f.json" ] || cp "$DIR/examples/$f.json" "$DIR/$f.json"
done

echo "🥒 Setting up Launch Agents..."
mkdir -p "$HOME/Library/LaunchAgents"
sed "s|__DIR__|$DIR|g" "$DIR/launchd/com.picklepet.server.plist" \
  > "$HOME/Library/LaunchAgents/com.picklepet.server.plist"
sed "s|__DIR__|$DIR|g" "$DIR/launchd/com.picklepet.app.plist" \
  > "$HOME/Library/LaunchAgents/com.picklepet.app.plist"
launchctl bootstrap "$U" "$HOME/Library/LaunchAgents/com.picklepet.server.plist"
launchctl bootstrap "$U" "$HOME/Library/LaunchAgents/com.picklepet.app.plist"

echo
echo "🥒 Done! Look under your notch — a pickle scientist should be hanging there."
echo "   Click the perch to tuck it away, click the pet for a status report,"
echo "   double-click for the dashboard (http://127.0.0.1:4521/)."
echo "   Personalize: reminders.json, goals.json, screentime-config.json."
