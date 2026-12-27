"""Pickle Pet local server.

Serves the pet dashboard, the notch mini-pet, local Codex usage data, and
T3 Code run status on http://127.0.0.1:4521 — localhost only, nothing
leaves this machine.
"""
import threading
import os
import datetime as dt
import json
import sqlite3
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from usage import collect  # noqa: E402

HOST, PORT = '127.0.0.1', 4521
ROOT = Path(__file__).resolve().parent
SESSIONS = Path.home() / '.codex/sessions'
T3_DB = Path.home() / '.t3/userdata/statev2.sqlite'
CACHE_SECONDS = 10

_usage_cache = {'at': 0.0, 'data': None}
_t3_cache = {'at': 0.0, 'data': None}

ACTIVE = ('queued', 'preparing', 'starting', 'running', 'waiting')


def usage_data():
    now = time.time()
    if _usage_cache['data'] is None or now - _usage_cache['at'] > CACHE_SECONDS:
        _usage_cache['data'] = collect(SESSIONS)
        _usage_cache['at'] = now
    return _usage_cache['data']


def t3_runs():
    """Active T3 runs and runs finished in the last 15 minutes, read-only."""
    now = time.time()
    if _t3_cache['data'] is not None and now - _t3_cache['at'] <= 3:
        return _t3_cache['data']
    cutoff = time.strftime('%Y-%m-%dT%H:%M:%S',
                           time.gmtime(now - 15 * 60))
    result = {'active': [], 'finished': [], 'waiting_on_you': [], 'error': None}
    try:
        conn = sqlite3.connect(f'file:{T3_DB}?mode=ro', uri=True, timeout=1.5)
        try:
            waits = conn.execute(
                """
                SELECT q.runtime_request_id, q.kind, q.created_at,
                       COALESCE(t.title, q.thread_id) AS title
                FROM orchestration_v2_projection_runtime_requests q
                LEFT JOIN orchestration_v2_projection_threads t
                  ON t.thread_id = q.thread_id
                WHERE q.resolved_at IS NULL
                  AND q.status NOT IN ('resolved', 'cancelled')
                ORDER BY q.created_at ASC
                LIMIT 20
                """).fetchall()
            rows = conn.execute(
                """
                SELECT r.run_id, r.status, r.requested_at, r.completed_at,
                       COALESCE(t.title, r.thread_id) AS title
                FROM orchestration_v2_projection_runs r
                LEFT JOIN orchestration_v2_projection_threads t
                  ON t.thread_id = r.thread_id
                WHERE r.status IN ({marks})
                   OR (r.completed_at IS NOT NULL AND r.completed_at >= ?)
                ORDER BY r.requested_at DESC
                LIMIT 40
                """.format(marks=','.join('?' * len(ACTIVE))),
                (*ACTIVE, cutoff)).fetchall()
        finally:
            conn.close()
        for req_id, kind, created_at, title in waits:
            result['waiting_on_you'].append(
                {'id': req_id, 'kind': kind, 'since': created_at, 'title': title})
        for run_id, status, requested_at, completed_at, title in rows:
            entry = {'run_id': run_id, 'status': status, 'title': title,
                     'requested_at': requested_at, 'completed_at': completed_at}
            (result['active'] if status in ACTIVE else result['finished']).append(entry)
    except sqlite3.Error as exc:
        result['error'] = str(exc)
        if _t3_cache['data'] is not None:
            return _t3_cache['data']
    _t3_cache['data'] = result
    _t3_cache['at'] = now
    return result


def _load(name, default):
    try:
        return json.loads((ROOT / name).read_text())
    except (OSError, ValueError):
        return default


def _journal_count_this_week():
    """Entries touched since Monday. The notch app counts them (mtimes only,
    content never read) because launchd denies this server ~/Documents."""
    today = dt.date.today()
    monday = today - dt.timedelta(days=today.weekday())
    data = _load('journal-count.json', None)
    if data:
        try:
            if monday <= dt.date.fromisoformat(data.get('date', '')) <= today:
                return int(data.get('week_count', 0))
        except ValueError:
            pass
    return 0


def _runs_completed_today():
    start = dt.datetime.now().replace(hour=0, minute=0, second=0, microsecond=0) \
        .astimezone(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%S')
    try:
        conn = sqlite3.connect(f'file:{T3_DB}?mode=ro', uri=True, timeout=1.5)
        try:
            return conn.execute(
                "SELECT COUNT(*) FROM orchestration_v2_projection_runs "
                "WHERE status='completed' AND completed_at >= ?", (start,)).fetchone()[0]
        finally:
            conn.close()
    except sqlite3.Error:
        return 0


def goals_status():
    today = dt.date.today()
    day_of_week = today.weekday() + 1  # 1..7
    out = []
    for g in _load('goals.json', {}).get('goals', []):
        g = dict(g)
        if g.get('auto') == 'journal':
            g['progress'] = _journal_count_this_week()
        if g.get('cadence') == 'weekly':
            target, progress = g.get('target', 1), g.get('progress', 0)
            pace = target * day_of_week / 7
            g['state'] = ('green' if progress >= target
                          else 'yellow' if progress >= pace - 0.5 else 'red')
        elif g.get('done'):
            g['state'] = 'green'
        else:
            due = g.get('due')
            g['state'] = 'red' if due and dt.date.fromisoformat(due) < today else 'yellow'
        out.append(g)
    return out


def _goal_lines(goals):
    dot = {'green': '🟢', 'yellow': '🟡', 'red': '🔴'}
    lines = []
    for g in goals:
        line = dot[g['state']] + ' ' + g['title']
        if g.get('cadence') == 'weekly':
            line += ': %d/%d' % (int(g.get('progress', 0)), g.get('target', 1))
        lines.append(line)
    return '<br>'.join(lines)


def life():
    """Due reminders and briefs (fired at most once a day, only when the pet
    actually fetches them, and only within 4 h of their scheduled time)."""
    now = dt.datetime.now()
    today = now.strftime('%Y-%m-%d')
    hhmm = now.strftime('%H:%M')
    dayname = now.strftime('%a')
    rem = _load('reminders.json', {})
    state = _load('reminder-state.json', {})
    fired = state.setdefault('fired', {})
    due = []

    def within(start_hhmm, hours=4):
        try:
            t = dt.datetime.strptime(start_hhmm, '%H:%M')
        except ValueError:
            return False
        delta = (now.hour * 60 + now.minute) - (t.hour * 60 + t.minute)
        return 0 <= delta <= hours * 60

    def fire(rid, message, notify=True, long=False):
        if fired.get(rid) != today:
            fired[rid] = today
            due.append({'id': rid, 'message': message,
                        'notify': notify, 'long': long})

    for r in rem.get('recurring', []):
        if dayname in r.get('days', []) and within(r.get('time', '')):
            fire(r['id'], r['message'], r.get('notify', True))
    for o in rem.get('oneoff', []):
        if o.get('date') == today and within(o.get('time', '')):
            fire(o['id'], o['message'], o.get('notify', True))

    goals = goals_status()
    briefs = rem.get('briefs', {})
    if briefs.get('morning') and within(briefs['morning']):
        name = rem.get('name', 'friend')
        msg = '☀️ <b>Morning, %s.</b><br>' % name + _goal_lines(goals)
        today_reminders = [r['message'] for r in rem.get('recurring', [])
                           if dayname in r.get('days', [])]
        today_reminders += [o['message'] for o in rem.get('oneoff', [])
                            if o.get('date') == today]
        if today_reminders:
            msg += '<br>' + '<br>'.join('⏰ ' + m for m in today_reminders)
        fire('brief-morning', msg, True, True)
    if briefs.get('evening') and within(briefs['evening']):
        st = screen_time()
        total = sum(st['apps'].values())
        limited = ''.join(' · %s %dm' % (app, st['apps'].get(app, 0) // 60)
                          for app in st['limits_minutes'])
        msg = ('🌙 <b>Day check.</b> Mac %dh%02dm%s · %d runs finished<br>'
               % (total // 3600, total % 3600 // 60, limited,
                  _runs_completed_today())) + _goal_lines(goals)
        fire('brief-evening', msg, True, True)

    if due:
        try:
            (ROOT / 'reminder-state.json').write_text(json.dumps(state))
        except OSError:
            pass
    return {'due': due, 'goals': goals}


def screen_time():
    """Today's per-app seconds (sampled by the notch app) plus configured limits."""
    out = {'date': time.strftime('%Y-%m-%d'), 'apps': {}, 'limits_minutes': {},
           'note': 'Mac apps only, sampled every 5s while not idle; '
                   'phone usage is not visible.'}
    try:
        days = json.loads((ROOT / 'screentime.json').read_text())
        out['apps'] = days.get(out['date'], {})
    except (OSError, ValueError):
        pass
    try:
        cfg = json.loads((ROOT / 'screentime-config.json').read_text())
        out['limits_minutes'] = cfg.get('limits_minutes', {})
    except (OSError, ValueError):
        pass
    return out


QUIET_LOCK = threading.Lock()
QUIET_FILE = ROOT / 'comfort-settings.json'


def comfort_settings():
    data = _load('comfort-settings.json', {})
    until = data.get('quiet_until', 0) if isinstance(data, dict) else 0
    if not isinstance(until, (int, float)):
        until = 0
    return {'quiet_until': until, 'quiet': until > time.time()}


def set_quiet(minutes):
    with QUIET_LOCK:
        data = {'quiet_until': time.time() + minutes * 60 if minutes else 0}
        temp = QUIET_FILE.with_suffix('.tmp')
        temp.write_text(json.dumps(data))
        os.replace(temp, QUIET_FILE)
    return comfort_settings()


class Handler(BaseHTTPRequestHandler):
    ROUTES = {'/': 'pet.html', '/index.html': 'pet.html', '/notch': 'notch.html'}

    def do_GET(self):
        if self.path in self.ROUTES:
            body = (ROOT / self.ROUTES[self.path]).read_bytes()
            self._send(200, 'text/html; charset=utf-8', body)
        elif self.path == '/comfort.json':
            self._send(200, 'application/json', json.dumps(comfort_settings()).encode())
        elif self.path == '/data.json':
            self._send(200, 'application/json',
                       json.dumps(usage_data()).encode('utf-8'))
        elif self.path == '/t3.json':
            self._send(200, 'application/json',
                       json.dumps(t3_runs()).encode('utf-8'))
        elif self.path == '/screentime.json':
            self._send(200, 'application/json',
                       json.dumps(screen_time()).encode('utf-8'))
        elif self.path == '/life.json':
            self._send(200, 'application/json',
                       json.dumps(life()).encode('utf-8'))
        else:
            self._send(404, 'text/plain', b'not found')

    def do_POST(self):
        if self.path != '/comfort.json':
            self._send(404, 'text/plain', b'not found')
            return
        origin = self.headers.get('Origin')
        if origin not in (None, 'http://127.0.0.1:4521', 'http://localhost:4521'):
            self._send(403, 'text/plain', b'local requests only')
            return
        try:
            length = int(self.headers.get('Content-Length', 0))
            if not 0 < length <= 256 or self.headers.get('Content-Type', '').split(';')[0] != 'application/json':
                raise ValueError()
            data = json.loads(self.rfile.read(length))
            minutes = data.get('minutes')
            if type(minutes) is not int or minutes not in (0, 15, 30, 60):
                raise ValueError()
        except (ValueError, AttributeError, TypeError):
            self._send(400, 'text/plain', b'invalid quiet duration')
            return
        try:
            result = set_quiet(minutes)
        except OSError:
            self._send(500, 'text/plain', b'could not save local settings')
            return
        self._send(200, 'application/json', json.dumps(result).encode())

    def _send(self, status, ctype, body):
        self.send_response(status)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


if __name__ == '__main__':
    try:
        server = ThreadingHTTPServer((HOST, PORT), Handler)
    except OSError:
        # Another instance already serves the pet; nothing to do.
        sys.exit(0)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
