"""VDS scheduler. Each source runs against a private copy of its last good file."""
import argparse
import gzip
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from time import time

ROOT = Path(os.environ.get('HU_TRANSIT_ROOT', '/var/lib/hu-transit'))
DATA = ROOT / 'data'
STATE = ROOT / 'state'
DAY = 86400
# Keep the former 01:37 and 02:12 UTC daily slots. Hourly ticks only retry failures.
SLOTS = {'regional': 97, 'minibus': 132}
KIND = {'regional': 'Bölgesel ulaşım', 'minibus': 'Minibüs'}


def sources(kind):
    if kind == 'minibus':
        import minibus
        return list(minibus.SOURCES)
    import regional as reg
    import regional_extra as extra
    import regional_cities as cities
    return [*cities.TASKS, *cities.TABLE_CITIES, *extra.DATASETS, *reg.DATASETS,
            *('calendar-' + city for city in reg.COMMUNITY)]


def slot(kind, now):
    return (int(now) - SLOTS[kind] * 60) // DAY


def due(kind, status, now):
    return 'failed_since' in status or status.get('slot', -1) < slot(kind, now)


def result(kind, old, started, success, reason=''):
    current = {'slot': slot(kind, started), 'attempt': started}
    if success:
        current['success'] = started
    else:
        current.update(success=old.get('success'), failed_since=old.get('failed_since', started),
                       reason=reason, failures=old.get('failures', 0) + 1)
    return current


def atomic_json(path, value, mode=0o600):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2).encode() + b'\n')
        f.flush()
        os.fsync(f.fileno())
        if hasattr(os, 'fchmod'):
            os.fchmod(f.fileno(), mode)
    os.replace(f.name, path)


def worker(kind, name):
    if kind == 'minibus':
        import minibus
        minibus.refresh(name)
        return
    import regional as reg
    import regional_extra as extra
    import regional_cities as cities
    if name.startswith('calendar-'):
        city = name.removeprefix('calendar-')
        if city not in reg.COMMUNITY:
            raise ValueError('unknown calendar')
        reg.calendars([city])
        if reg.FAILURES:
            raise ValueError('calendar failed')
    elif name in reg.DATASETS:
        reg.DATASETS[name]()
    elif name in extra.DATASETS:
        extra.DATASETS[name]()
    elif name in cities.TABLE_CITIES:
        cities.table_city(name)
    else:
        cities.TASKS[name]()


def attempt(kind, name):
    """Stage only one source. A timeout, malformed response or failed check cannot replace live data."""
    started = int(time())
    calendar = name.startswith('calendar-')
    filename = 'calendars.json' if calendar else name + '.json.gz'
    target = DATA / (kind + '-data') / filename
    try:
        # Stay on the same systemd bind mount as the destination for atomic rename.
        with tempfile.TemporaryDirectory(dir=target.parent, prefix='.staging-') as tmp:
            temp = Path(tmp) / filename
            if target.is_file():
                shutil.copyfile(target, temp)
            env = dict(os.environ, HU_REGIONAL_DIR=tmp if kind == 'regional' else str(DATA / 'regional-data'),
                       HU_MINIBUS_DIR=tmp, PYTHONUTF8='1')
            proc = subprocess.run([sys.executable, '-B', '-u', __file__, kind, '--worker', name],
                                  env=env, timeout=1500, capture_output=True, text=True, errors='replace')
            if proc.returncode:
                # Only log bounded diagnostics. No credentials, URLs or HTML in the alert.
                tail = (proc.stderr or proc.stdout).strip().splitlines()
                code = tail[-1].split(':')[0].split('.')[-1][:40] if tail else 'exit'
                if not code.isidentifier():
                    code = 'exit'
                print('FAILED', kind, name, proc.returncode, code, flush=True)
                return started, code, None
            if calendar:
                key = name.removeprefix('calendar-')
                return started, '', json.loads(temp.read_bytes())[key]
            record = json.loads(gzip.decompress(temp.read_bytes()))
            if kind == 'minibus':
                if record['city'] != name or not record['lines']:
                    raise ValueError('invalid minibus file')
                if name in ('rize', 'adiyaman'):
                    expected = datetime.fromtimestamp(started, timezone(timedelta(hours=3))).date().isoformat()
                    if record['checked'] < expected:
                        raise ValueError('regional dependency is stale')
            elif not record['counts']:
                raise ValueError('missing counts')
            # The existing importers enforce per-source minimums and validate before returning.
            os.chmod(temp, 0o644)
            os.replace(temp, target)
            if any(r.get('previousCheck') for g in record.get('groups', []) for r in g.get('items', [])):
                return started, 'PartialDetail', None
            return started, '', None
    except Exception as exc:
        print('FAILED', kind, name, type(exc).__name__, flush=True)
        return started, type(exc).__name__, None


def run(kind, only=()):
    path = STATE / (kind + '.json')
    state = json.loads(path.read_bytes()) if path.exists() else {}
    available = sources(kind)
    if set(only) - set(available):
        raise ValueError('unknown sources')
    now = int(time())
    todo = list(only) or [key for key in available if due(kind, state.get(key, {}), now)]
    print(kind, 'due', len(todo), 'of', len(available), flush=True)
    if not todo:
        return
    if kind == 'regional':
        # These two files also feed the minibus job.
        todo.sort(key=lambda name: name not in ('adiyaman', 'rize'))
    with ThreadPoolExecutor(max_workers=3 if kind == 'regional' else 2) as pool:
        pending = {pool.submit(attempt, kind, key): key for key in todo}
        for job in as_completed(pending):
            key = pending[job]
            started, error, period = job.result()
            if period is not None:
                # Never let concurrent calendar workers clobber other towns' dates.
                dest = DATA / 'regional-data' / 'calendars.json'
                periods = json.loads(dest.read_bytes()) if dest.exists() else {}
                periods[key.removeprefix('calendar-')] = period
                atomic_json(dest, periods, 0o644)
            state[key] = result(kind, state.get(key, {}), started, not error, error)
            atomic_json(path, {k: v for k, v in state.items() if k in available})
            print(kind, key, error or 'OK', int(time()) - started, 's', flush=True)
    print(kind, 'retry pending:', [k for k in available if 'failed_since' in state.get(k, {})])


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('kind', choices=SLOTS)
    cli.add_argument('--only', nargs='+', default=())
    cli.add_argument('--worker')
    args = cli.parse_args()
    if args.worker:
        worker(args.kind, args.worker)
    else:
        run(args.kind, args.only)
