# 🥒 Pickle Pet

A Rick-and-Morty-inspired desktop pet for macOS that hangs from your MacBook's
notch and keeps you honest. **Dr. Dill** — a frazzled pickle scientist with
copper goggles — watches your AI coding runs, your screen time, and your life
goals, and tells you about them with speech bubbles, wiggles, and macOS
notifications. 100% local: no accounts, no telemetry, nothing ever leaves your
Mac.

## What it does

**Watches your agent runs.** If you use [T3 Code](https://t3.gg) (and/or
OpenAI Codex), the pet reads their *local* state read-only and:

- shows a green badge with the number of runs going right now,
- celebrates when a run finishes (party wiggle + chime + notification),
- flags failed runs (red bubble, sad trombone energy),
- nags you every 5 minutes about threads **waiting on your answer**,
- tracks Codex token usage and quota snapshots on a full dashboard.

No T3 or Codex? Everything else still works — those panels just stay quiet.

**Guards your screen time.** The app samples your frontmost app every 5 seconds
(idle-aware, no permissions needed) and keeps 14 days of history locally. Set
per-app daily limits (default: WhatsApp 45 min) — the pet warns at 80%, then
nags every 10 minutes once you're over. Mac apps only; it cannot see your phone.

**Runs your day.** A morning brief (goals + today's reminders) and an evening
day-check (screen time, runs finished, goals). Recurring and one-off reminders.
Weekly goals get pace-aware 🟢🟡🔴 states — it knows that 0/3 by Saturday is
red. An optional goal auto-counts Markdown journal entries by file date
(content never read).

**Stays out of your way.** Click the perch to tuck it into the notch (a glowing
handle stays); it peeks back out when something needs you. Drag it anywhere —
position is remembered. Click the pet for a status report, double-click for the
dashboard at `http://127.0.0.1:4521/`, which also has gentle focus tools
(task + tiny next action, short timers, distraction parking lot) and comfort
tools (a quiet mode that pauses all nagging for 30 minutes).

## Install

Needs macOS on a Mac with Apple silicon or Intel, Python 3 (ships with macOS),
and the Xcode Command Line Tools (`xcode-select --install`).

```bash
git clone https://github.com/epicdelia/pickle-pet.git
cd pickle-pet
./install.sh
```

That builds the native notch app, installs `/Applications/Pickle Pet.app`, and
sets up two login Launch Agents (`com.picklepet.server`, `com.picklepet.app`).
Look under your notch. Allow notifications at the one-time prompt; allow the
Documents prompt only if you want journal auto-counting.

To remove everything: `./uninstall.sh`.

## Personalize

`install.sh` copies starter configs from `examples/` on first run; they're
gitignored, so your life stays out of version control:

- **`reminders.json`** — your name, morning/evening brief times, recurring
  reminders (`days` + `time` + `message`) and one-offs (`date`). Each fires at
  most once a day, within 4 h of its time.
- **`goals.json`** — weekly goals (`target`, `progress`) and one-offs (`due`).
  Set `"auto": "journal"` on a goal to count `~/Documents/Journal/**/*.md`
  entries touched since Monday.
- **`screentime-config.json`** — `limits_minutes` per app, by menu-bar name,
  e.g. `{"WhatsApp": 45, "Instagram": 20}`.

Edit `notch.html` to reskin the pet or change its quips (the app picks up page
changes on restart; the dashboard re-reads on every refresh).

## Privacy

Everything binds to `127.0.0.1` and stays on disk in this folder. The T3 and
Codex databases are opened read-only. Screen-time sampling records app names
and seconds, never window contents or keystrokes. Journal counting reads file
modification times, never file contents. Costs are shown as "unavailable"
rather than estimated. There is no network code besides the localhost server.

## Hacking

- `pet_server.py` — localhost server: `/` dashboard, `/notch` mini pet,
  `/data.json`, `/t3.json`, `/screentime.json`, `/life.json`, `/comfort.json`.
- `NotchPet.swift` — the native overlay (WKWebView in a borderless always-on-top
  window), screen-time sampler, journal counter, notifications.
- `notch.html` / `pet.html` — all visuals and behavior; `mascot.svg` is the art
  source. Tests: `node test_ui.cjs`, `node test_focus.cjs`, `node test_comfort.cjs`.
- Rebuilding while it runs? Stop it first (`launchctl bootout
  gui/$(id -u)/com.picklepet.app`) — re-signing a running app gets it killed by
  macOS minutes later with "Code Signature Invalid". `install.sh` does this
  correctly.

MIT licensed. Built by [@epicdelia](https://github.com/epicdelia) with Claude.
