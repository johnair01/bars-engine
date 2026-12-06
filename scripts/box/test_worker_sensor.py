import datetime, os, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(__file__))
import worker_sensor as w

class T(unittest.TestCase):
    def test_volume_and_unknown(self):
        r = w.probe([tempfile.gettempdir()], 's', mi='/nonexistent')
        self.assertIn('diskFreeBytes', r); self.assertNotIn('memFreeBytes', r)
        self.assertNotIn('diskFreeBytes', w.probe([tempfile.gettempdir(), '/no/such/dir'], 's'))  # one bad volume => unknown, not zero
    def test_timestamp_is_measurement_time(self):
        t = datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc)
        self.assertTrue(w.probe([tempfile.gettempdir()], 's', now=t)['measuredAt'].startswith('2026-01-01'))
    def test_cgroup_cap(self):
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(d + '/a/b'); own = d + '/own'
            open(own, 'w').write('0::/a/b\n')
            open(d + '/a/memory.max', 'w').write('1000'); open(d + '/a/memory.current', 'w').write('400')
            open(d + '/a/b/memory.max', 'w').write('max'); open(d + '/a/b/memory.current', 'w').write('1')
            self.assertEqual(w.cgroup_avail(d, own), 600)
            self.assertIsNone(w.cgroup_avail(d, d + '/missing'))
    def test_meminfo(self):
        with tempfile.NamedTemporaryFile('w') as f:
            f.write('MemAvailable:  2048 kB\n'); f.flush(); self.assertEqual(w.meminfo_avail(f.name), 2048 * 1024)
if __name__ == '__main__': unittest.main()
