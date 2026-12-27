#!/bin/bash
# Removes Pickle Pet's Launch Agents and app. Your data files (screentime.json,
# goals.json, reminders.json…) stay in this folder; delete the folder to purge.
set -uo pipefail
U="gui/$(id -u)"
launchctl bootout "$U/com.picklepet.app" 2>/dev/null
launchctl bootout "$U/com.picklepet.server" 2>/dev/null
rm -f "$HOME/Library/LaunchAgents/com.picklepet.app.plist" \
      "$HOME/Library/LaunchAgents/com.picklepet.server.plist"
rm -rf "/Applications/Pickle Pet.app"
echo "🥒 Pickle Pet uninstalled. (Data files kept in $(cd "$(dirname "$0")" && pwd).)"
