import unittest
from datetime import date, datetime
from codex_audio.archive_plan import plan_windows, manifest_key
class ArchivePlanTests(unittest.TestCase):
    def test_dst(self):
        for d, hours in [(date(2026,3,8),23),(date(2026,11,1),25)]:
            windows=plan_windows(d,"America/New_York")
            self.assertEqual(len(windows),6)
            self.assertEqual((datetime.fromisoformat(windows[-1].ends_at_utc)-datetime.fromisoformat(windows[0].starts_at_utc)).total_seconds(),hours*3600)
            self.assertTrue(all(a.ends_at_utc==b.starts_at_utc for a,b in zip(windows,windows[1:])))
    def test_stable(self):
        windows=plan_windows(date(2026,12,29),"America/New_York")
        self.assertEqual(manifest_key("park",windows,"a"*64),manifest_key("park",windows,"a"*64))
        self.assertNotEqual(manifest_key("park",windows,"a"*64),manifest_key("park",windows,"b"*64))
