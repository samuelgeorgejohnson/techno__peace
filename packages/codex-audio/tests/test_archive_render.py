import json
from pathlib import Path
from tempfile import TemporaryDirectory
from datetime import date
import unittest
import numpy as np
import soundfile as sf
from codex_audio.archive_plan import plan_windows
from codex_audio.archive_render import render_archive,PEAK

class ArchiveRenderTest(unittest.TestCase):
    def test_bounded_deterministic_crossfaded_fixture(self):
        with TemporaryDirectory() as folder:
            root=Path(folder);source=root/"fixture.json"
            ws=plan_windows(date(2026,3,8),"America/New_York")
            data={"day":"2026-03-08","timezone":"America/New_York","provider":"Test fixture","basis":"fixture","place_id":"fixture",
                "windows":[{"starts_at_utc":w.starts_at_utc,"ends_at_utc":w.ends_at_utc,"cloudCover":i/6,"windMps":i,"sunAltitudeDeg":-45+i*15,"moonPhase":.4} for i,w in enumerate(ws)]}
            source.write_text(json.dumps(data))
            a=render_archive(source,root/"a",1,8000);b=render_archive(source,root/"b",1,8000)
            self.assertEqual(a,b);self.assertEqual(a,render_archive(source,root/"a",1,8000))
            samples,rate=sf.read(root/"a"/a["audio"])
            self.assertEqual(rate,8000);self.assertEqual(len(samples),48000)
            self.assertTrue(np.isfinite(samples).all());self.assertGreater(np.max(np.abs(samples)),0)
            self.assertLessEqual(np.max(np.abs(samples)),PEAK+1/32768)
            data["windows"][0].pop("windMps");source.write_text(json.dumps(data))
            with self.assertRaises(ValueError):render_archive(source,root/"c",1,8000)
