#!/bin/zsh
# Opens Pickle Pet's dashboard (starts the local server if it isn't running).
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.picklepet.server.plist 2>/dev/null
launchctl kickstart gui/$(id -u)/com.picklepet.server 2>/dev/null
open "http://127.0.0.1:4521/"
