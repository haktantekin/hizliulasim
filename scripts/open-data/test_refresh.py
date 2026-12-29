import gzip
import json
import tempfile
import unittest
from pathlib import Path
from subprocess import CompletedProcess
from unittest.mock import Mock, patch

import notify
import refresh


class RefreshTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for mod, name in ((refresh, 'STATE'), (notify, 'STATE'), (refresh, 'DATA')):
            p = patch.object(mod, name, self.root)
            p.start()
            self.addCleanup(p.stop)
        self.now = 1798524300

    def test_schedule(self):
        for kind, start in refresh.SLOTS.items():
            t = self.now // refresh.DAY * refresh.DAY + start * 60
            ok = refresh.result(kind, {}, t, True)
            self.assertFalse(refresh.due(kind, ok, t + refresh.DAY - 1))
            self.assertTrue(refresh.due(kind, ok, t + refresh.DAY))
            bad = refresh.result(kind, ok, t + refresh.DAY, False)
            self.assertTrue(refresh.due(kind, bad, t + refresh.DAY + 3600))
            self.assertEqual(bad['success'], t)

    def test_notices(self):
        send = Mock()
        t, day = self.now, refresh.DAY
        path = self.root / 'regional.json'
        expected = {'regional': ['adiyaman', 'kilis']}
        bad = refresh.result('regional', {}, t, False)
        retry = refresh.result('regional', bad, t + 3600, False)
        refresh.atomic_json(path, dict(adiyaman=retry, kilis=bad))
        notify.check(t + day - 1, expected, send)
        send.assert_not_called()
        with self.assertRaises(OSError):
            notify.check(t + day, expected, Mock(side_effect=OSError))
        notify.check(t + day, expected, send)
        notify.check(t + day + 900, expected, send)
        send.assert_called_once()
        self.assertIn('adiyaman', send.call_args.args[0])
        self.assertIn('kilis', send.call_args.args[0])
        ok = refresh.result('regional', retry, t + day + 1000, True)
        refresh.atomic_json(path, dict(adiyaman=ok, kilis=ok))
        notify.check(t + day + 1000, expected, send)
        self.assertEqual(json.loads((self.root / 'alerts.json').read_bytes()), {})
        refresh.atomic_json(path, dict(adiyaman=refresh.result('regional', ok, t + 2*day, False)))
        notify.check(t + 3*day, {'regional': ['adiyaman']}, send)
        self.assertEqual(send.call_count, 2)

    def test_missing(self):
        send = Mock()
        for delta in (0, 3600, refresh.DAY - 1):
            notify.check(self.now + delta, {'minibus': ['rize']}, send)
        send.assert_not_called()
        notify.check(self.now + refresh.DAY, {'minibus': ['rize']}, send)
        send.assert_called_once()

    def test_preserve_last_validated_file(self):
        dest = self.root / 'regional-data' / 'adiyaman.json.gz'
        dest.parent.mkdir()
        old = gzip.compress(b'{"counts":{"lines":13}}')
        dest.write_bytes(old)
        with patch('refresh.subprocess.run', return_value=CompletedProcess([], 1, '', 'ValueError: incomplete')):
            self.assertEqual(refresh.attempt('regional', 'adiyaman')[1], 'ValueError')
        self.assertEqual(dest.read_bytes(), old)

    def test_calendar_merge(self):
        def worker(kind, key):
            return self.now, '', {'city': key[9:]}
        with patch('refresh.sources', return_value=['calendar-a', 'calendar-b']), patch('refresh.attempt', side_effect=worker):
            path = self.root / 'regional-data' / 'calendars.json'
            path.parent.mkdir()
            refresh.atomic_json(path, {'c': {'city': 'c'}})
            refresh.run('regional')
            self.assertEqual(set(json.loads(path.read_bytes())), {'a', 'b', 'c'})
