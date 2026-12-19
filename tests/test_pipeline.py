"""Exercise the real parsers and SQL views without network or personal files."""

import json
from contextlib import closing
from copy import deepcopy
import sqlite3
from tempfile import TemporaryDirectory
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

from demo import END, example_inputs
import update_market as pipeline


class PipelineTests(TestCase):
    @classmethod
    def setUpClass(cls):
        cls.links, cls.raw = example_inputs()
        cls.snap = pipeline.prepare(END, cls.links, cls.raw)

    def changed(self, mutate):
        raw = self.raw.copy()
        payload = json.loads(raw["AMD"])
        mutate(payload["data"]["tradesTable"]["rows"])
        raw["AMD"] = json.dumps(payload).encode()
        return raw

    def test_duplicate_rejected(self):
        raw = self.changed(lambda rows: rows.append(rows[2].copy()))
        with self.assertRaisesRegex(ValueError, "duplicate session"):
            pipeline.prepare(END, self.links, raw)

    def test_gap_does_not_replace_dashboard(self):
        raw = self.changed(lambda rows: rows.pop(5))
        with TemporaryDirectory() as root:
            folder = Path(root)
            page = folder / "dist/index.html"
            page.parent.mkdir()
            page.write_bytes(b"previous dashboard")
            with patch.object(pipeline, "ROOT", folder), patch.object(
                pipeline, "DATA", folder / "data"
            ), patch.object(pipeline, "download", return_value=(self.links, raw)):
                with self.assertRaisesRegex(ValueError, "Inconsistent trading dates"):
                    pipeline.refresh(END)
            self.assertEqual(page.read_bytes(), b"previous dashboard")
            self.assertFalse((folder / "data/market.sqlite3").exists())

    def test_invalid_close(self):
        raw = self.changed(lambda rows: rows[0].update(close=rows[0]["high"] + 1))
        with self.assertRaisesRegex(ValueError, "outside daily range"):
            pipeline.prepare(END, self.links, raw)

    def test_fund_vintage(self):
        raw = dict(self.raw, WQQQM=self.raw["WQQQM"].replace(b"Dec 16", b"Dec 17"))
        with self.assertRaisesRegex(ValueError, "ahead of closing"):
            pipeline.prepare(END, self.links, raw)

    def test_idempotent_returns_and_share_class_consolidation(self):
        snap = deepcopy(self.snap)
        with closing(sqlite3.connect(":memory:")) as db:
            for _ in range(2):
                pipeline.materialize(db, snap)
            self.assertEqual(
                db.execute("SELECT count(*) FROM closes").fetchone()[0], 7 * len(snap["dates"])
            )
            self.assertEqual(db.execute("SELECT count(*) FROM sync").fetchone()[0], 1)
            self.assertEqual(db.execute("SELECT count(*) FROM holdings").fetchone()[0], 50)
            for symbol, prices in snap["closes"].items():
                rows = db.execute(
                    "SELECT change FROM daily_returns WHERE symbol=? ORDER BY session LIMIT 2",
                    (symbol,),
                ).fetchall()
                self.assertIsNone(rows[0][0])
                self.assertAlmostEqual(rows[1][0], prices[1] / prices[0] - 1)
            q = snap["funds"]["QQQM"]
            self.assertAlmostEqual(
                q["companies"]["GOOGL"], q["positions"]["GOOGL"] + q["positions"]["GOOG"]
            )

    def test_rollback_on_invalid_weight(self):
        snap = deepcopy(self.snap)
        with closing(sqlite3.connect(":memory:")) as db:
            pipeline.materialize(db, snap)
            before = db.execute("SELECT SUM(close) FROM closes").fetchone()
            snap["closes"]["NVDA"][10] += 1
            snap["funds"]["SMH"]["positions"]["NVDA"] = 120
            with self.assertRaises(sqlite3.IntegrityError):
                pipeline.materialize(db, snap)
            self.assertEqual(db.execute("SELECT SUM(close) FROM closes").fetchone(), before)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM holdings").fetchone()[0], 50)
