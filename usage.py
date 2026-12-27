"""Read Codex usage metadata locally; never export conversation contents."""
import argparse
import json
import html
import time
from datetime import datetime, timezone
from pathlib import Path

FIELDS = ('input_tokens', 'cached_input_tokens', 'output_tokens', 'reasoning_output_tokens', 'total_tokens')


def collect(root):
    sessions = {}
    latest_limits = None
    latest_timestamp = ''
    last_activity = ''
    for path in sorted(root.rglob('*.jsonl')):
        session_id = str(path)
        totals = None
        observed = ''
        try:
            with path.open() as stream:
                for line in stream:
                    try:
                        event = json.loads(line)
                    except (ValueError, UnicodeError):
                        continue
                    payload = event.get('payload') or {}
                    if event.get('type') in ('event_msg', 'response_item'):
                        last_activity = max(last_activity, event.get('timestamp', ''))
                    if event.get('type') == 'session_meta':
                        session_id = payload.get('id') or session_id
                    if event.get('type') != 'event_msg' or payload.get('type') != 'token_count':
                        continue
                    timestamp = event.get('timestamp', '')
                    info = payload.get('info') or {}
                    current = info.get('total_token_usage')
                    if current and timestamp >= observed:
                        totals = {key: current.get(key, 0) for key in FIELDS}
                        observed = timestamp
                    if payload.get('rate_limits') and timestamp > latest_timestamp:
                        latest_limits = payload['rate_limits']
                        latest_timestamp = timestamp
        except (OSError, UnicodeError):
            continue
        if totals and observed >= sessions.get(session_id, {}).get('observed_at', ''):
            sessions[session_id] = {'tokens': totals, 'observed_at': observed}
    return {
        'scope': 'Latest cumulative counters from locally recorded Codex sessions',
        'session_count': len(sessions),
        'tokens': {key: sum(s['tokens'][key] for s in sessions.values()) for key in FIELDS},
        'quota_snapshot': latest_limits,
        'quota_observed_at': latest_timestamp or None,
        'cost': None,
        'last_recorded_activity': last_activity or None,
        'limitations': 'Quota is a timestamped snapshot, not a live account query. Cost is unavailable. Reasoning and cached tokens are subsets, not additional tokens. No computer-wide activity is collected.',
    }


def write_report(data, path):
    esc = lambda value: html.escape(str(value))
    tokens = data['tokens']
    cards = ''.join(f'<article><label>{label}</label><strong>{tokens[key]:,}</strong></article>' for key, label in (
        ('total_tokens', 'Recorded tokens'), ('input_tokens', 'Input tokens'),
        ('output_tokens', 'Output tokens'), ('cached_input_tokens', 'Cached input (subset)')))
    quota = data['quota_snapshot'] or {}
    limits = []
    for key in ('primary', 'secondary'):
        limit = quota.get(key)
        if not limit:
            continue
        reset = limit.get('resets_at')
        reset_label = datetime.fromtimestamp(reset, timezone.utc).isoformat() if isinstance(reset, (int, float)) else 'Unavailable'
        limits.append(f'<p>{esc(key.title())}: {esc(limit.get("used_percent", "Unavailable"))}% used · window {esc(limit.get("window_minutes", "Unavailable"))} minutes · resets {esc(reset_label)}</p>')
    path.write_text('''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="15"><title>Pickle — Codex usage</title><style>body{background:#101710;color:#edf5e9;font:16px system-ui;margin:40px auto;padding:24px;max-width:900px}h1{font-size:38px}small,label{color:#b3c0ae}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}article{padding:22px;background:#1e2b1b;border-radius:16px}strong{display:block;font-size:30px;margin-top:10px}aside{padding:20px;border:1px solid #536647;border-radius:12px;margin:24px 0}p{line-height:1.6}</style><small>LOCAL CODEX COMPANION</small><h1>Big pickle energy. Real numbers.</h1><p>Pet artwork pending Adobe sign-in.</p><section>''' + cards + '</section><aside><b>Quota snapshot</b>' + (''.join(limits) or '<p>Unavailable in local logs.</p>') + f'<small>Observed: {esc(data["quota_observed_at"] or "Unavailable")}. This is not a live account balance.</small></aside><p>Sessions with usage: {data["session_count"]}<br>Last recorded Codex activity: {esc(data["last_recorded_activity"] or "Unavailable")}<br>Cost: <b>Unavailable</b></p><p><small>Updated locally: {esc(datetime.now().astimezone().isoformat(timespec="seconds"))}<br>{esc(data["limitations"])} Keep the tracker command running to refresh these numbers.</small></p></html>', encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--sessions', type=Path, default=Path.home() / '.codex/sessions')
    parser.add_argument('--report', type=Path)
    parser.add_argument('--watch', action='store_true')
    args = parser.parse_args()
    try:
        while True:
            data = collect(args.sessions)
            if args.report:
                write_report(data, args.report)
            else:
                print(json.dumps(data, indent=2))
            if not args.watch:
                break
            time.sleep(15)
    except KeyboardInterrupt:
        pass
