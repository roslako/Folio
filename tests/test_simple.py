"""Checks for equity-only plans and the independent monthly diary."""

from pathlib import Path
import unittest
from tempfile import TemporaryDirectory
from unittest.mock import patch
import plan
import personal
from test_personal import setup, T, buy


class SimpleTests(unittest.TestCase):
    def setUp(self):
        self.s, self.c = setup()
        self.p = self.s["profile"]
        for key in ("income", "expense", "months", "opportunity", "near", "horizon", "loss"):
            self.p.pop(key)
        self.p.update(mode="stocks", capital=60000, first=100 / 6, periods=5, monthly=0)
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        folder = Path(temp.name)
        for key, val in (
            ("BASE", folder),
            ("STATE", folder / "plan.json"),
            ("feed", self.c),
            ("now", lambda: T),
        ):
            obj = patch.object(personal, key, val)
            obj.start()
            self.addCleanup(obj.stop)

    def test_capital_alone(self):
        v = plan.prepare_view(self.s, self.c, T)
        self.assertEqual(v["limit"], 10000)
        self.assertEqual([a["base"] for a in v["calendar"]], [10000] * 6)
        self.assertEqual(v["orders"][0]["t"], "SPY")
        self.assertLessEqual(v["orders"][0]["cost"], 10000)
        self.p["capital"] = 100000
        v = plan.prepare_view(self.s, self.c, T)
        self.assertEqual(round(sum(a["base"] for a in v["calendar"]), 2), 100000)
        self.assertEqual(v["limit"], 16666.67)

    def test_monthly_only_after_deposit(self):
        self.p.update(monthly=2500)
        self.s["decisions"] = {"0": {"done": True}}
        v = plan.prepare_view(self.s, self.c, T)
        self.assertEqual(v["focus"]["base"], 12500)
        self.assertEqual(v["focus"]["pending"], 2500)
        self.assertEqual(v["limit"], 10000)
        self.s["entries"] = [dict(day=str(T.date()), kind="deposit", amount=2500)]
        self.assertEqual(plan.prepare_view(self.s, self.c, T)["limit"], 12500)

    def test_no_live_rate(self):
        self.p.update(currency="AUD")
        self.c["data"].pop("fx")
        v = plan.prepare_view(self.s, self.c, T)
        self.assertEqual(v["focus"]["base"], 10000)
        self.assertEqual(v["orders"], [])
        self.assertEqual(v["action"], "pause")

    def test_preview_and_change_after_save(self):
        personal.change("preview", dict(rev=0, data=self.p), False)
        self.assertFalse(personal.STATE.exists())
        r = personal.change("save", dict(rev=0, data=self.p), False)
        r = personal.change("save", dict(rev=r["rev"], data={**self.p, "capital": 90000}), False)
        self.assertEqual(r["limit"], 15000)
        r = personal.change("entry", dict(rev=r["rev"], data=buy(slot=0)), False)
        with self.assertRaises(ValueError):
            personal.change("save", dict(rev=r["rev"], data=self.p), False)

    def test_editing_alert_keeps_decisions(self):
        self.s["decisions"] = {"0": {"done": True}}
        personal.store(self.s, False)
        v = personal.change("save", dict(rev=0, data=dict(self.p, threshold=7)), False)
        self.assertEqual(v["focus"]["i"], 1)
        self.assertTrue(v["started"])

    def test_diary_isolated_and_revision_checked(self):
        self.assertEqual(personal.daily_book(), dict(rev=0, items=[]))
        row = dict(
            currency="AUD",
            day=str(T.date()),
            kind="expense",
            category="房租",
            note="",
            cents=12345,
        )
        q = personal.daily_book(dict(rev=0, item=row))
        self.assertFalse(personal.STATE.exists())
        personal.store(self.s, False)
        original = personal.STATE.read_bytes()
        with self.assertRaises(ValueError):
            personal.daily_book(dict(rev=0, item=row))
        key = q["items"][0]["id"]
        q = personal.daily_book(dict(rev=1, item=dict(row, id=key, cents=4321)))
        self.assertEqual(q["items"][0]["cents"], 4321)
        self.assertEqual(personal.daily_book(), q)
        q = personal.daily_book(dict(rev=2, item=dict(id=key), remove=True))
        self.assertFalse(q["items"])
        self.assertEqual(personal.STATE.read_bytes(), original)
