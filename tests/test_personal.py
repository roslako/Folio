import unittest, copy, math, tempfile
from pathlib import Path
from unittest.mock import patch
from datetime import datetime, date, timedelta
import plan, personal as srv, plan_market as m

T = datetime(2026, 12, 17, 8, 0, tzinfo=m.NY)


def setup():
    # Isolate scheduling and quote-age tests from the user's price history.
    days = [T.date() - timedelta(days=n) for n in range(150, 0, -1)]
    days = [d for d in days if m.session(d) == d][-90:]
    chart = {t: {d.isoformat(): [750 + (i % 3), 100] for i, d in enumerate(days)} for t in m.SYMS}
    chart["fx"] = {"price": 0.65, "day": "2026-12-16"}
    p = plan.demo(T.date())
    p.update(weights={"SPY": 100}, threshold=99)
    return srv.default(p), dict(data=chart, error={}, checked={})


def buy(**keys):
    return dict(
        dict(day="2026-12-17", kind="buy", ticker="SPY", price=500, qty=4, fee=0, slot=1), **keys
    )


class PlanTests(unittest.TestCase):
    def setUp(self):
        self.s, self.c = setup()

    def view(self, **x):
        return plan.prepare_view(self.s, self.c, T, **x)

    def test_schedule(self):
        a = self.view()
        self.assertEqual(a["limit"], 50000)
        self.assertEqual(len(a["calendar"]), 7)
        self.assertEqual(a["calendar"][1]["day"], "2027-01-19")
        self.assertEqual(sum(x["base"] for x in a["calendar"]), 80000)
        self.assertEqual(str(m.session(date(2027, 3, 26))), "2027-03-29")
        self.assertEqual(str(plan.shifted(date(2027, 1, 31), 1)), "2027-03-01")

    def test_prebuy(self):
        self.s["decisions"] = {"0": {"done": True}, "1": {"advance": 2000}}
        self.assertEqual(self.view()["limit"], 2000)
        self.s["entries"] = [buy()]
        self.assertEqual(self.view()["limit"], 3000)
        self.assertEqual(self.view()["ledger"]["balance"], 98000)
        self.assertEqual(self.view()["action"], "keep")

    def test_risk(self):
        self.s["profile"].update(loss=12000, income=5000, monthly=4000)
        a = self.view()
        self.assertEqual(a["summary"]["limit"], 30000)
        self.assertEqual(a["summary"]["extra"], 3000)
        self.assertEqual(a["room"], 30000)
        self.s["entries"] = [buy(price=10, qty=200)]
        self.assertEqual(self.view()["action"], "pause")
        self.assertEqual(self.view()["room"], 0)

    def test_fx(self):
        self.s["profile"].update(currency="AUD")
        self.s["entries"] = [buy(fx=0.65, price=650, qty=2, fee=1)]
        self.assertEqual(self.view()["ledger"]["balance"], 97999)
        del self.c["data"]["fx"]
        self.assertFalse(self.view()["orders"])
        self.assertIsNone(self.view()["total"])

    def test_cashflow(self):
        self.s["entries"] = [
            buy(),
            buy(kind="sell", qty=3, price=510, fee=1),
            dict(kind="deposit", amount=100, day=str(T.date())),
        ]
        a = self.view()
        self.assertEqual(a["ledger"]["balance"], 99629)
        self.assertEqual(a["ledger"]["units"]["SPY"], 1)
        self.assertEqual(a["calendar"][1]["paid"], 2000)
        self.assertEqual(a["ledger"]["net"], 100100)
        for bad in [buy(kind="sell", qty=2), buy(qty=201), buy(qty=-1), buy(price=math.nan)]:
            with self.assertRaises(ValueError):
                plan.diary(self.s["profile"], self.s["entries"] + [bad], T.date())

    def test_pause(self):
        self.c["data"]["vix"] = dict(price=39, day="2026-12-16")
        self.assertEqual(self.view()["action"], "pause")
        v = plan.prepare_view(self.s, self.c, datetime(2026, 12, 18, 8, tzinfo=m.NY))
        self.assertEqual(v["limit"], 0)

    def test_rebalance(self):
        p = self.s["profile"]
        p.update(weights={"SPY": 90, "NVDA": 10}, fraction=False)
        self.s["entries"] = [buy(ticker="NVDA", qty=100, price=100)]
        v = self.view()
        self.assertLessEqual(sum(x["cost"] for x in v["orders"]), v["limit"])
        self.assertEqual(next(x for x in v["orders"] if x["t"] == "NVDA")["qty"], 0)

    def test_quote_clock(self):
        self.c["data"]["quoteSPY"] = {
            "price": 760,
            "phase": "regular",
            "time": "2026-12-17T10:00:00-05:00",
        }
        for minute, yes in [(5, True), (16, False)]:
            a = plan.prepare_view(self.s, self.c, datetime(2026, 12, 17, 10, minute, tzinfo=m.NY))
            self.assertEqual(a["book"]["SPY"]["live"], yes)
            self.assertEqual(a["action"], "now" if yes else "pause")

    def test_deposit_not_projected(self):
        self.s["profile"].update(monthly=2000, income=5000)
        v = self.view(selected=1)
        self.assertEqual(v["limit"], 5000)
        self.assertEqual(v["focus"]["pending"], 2000)
        self.s["entries"] = [dict(kind="deposit", amount=1000, day=str(T.date()))]
        self.assertEqual(self.view(selected=1)["limit"], 6000)
        self.assertEqual(self.view(selected=2)["limit"], 5000)

    def test_dust(self):
        self.s["profile"].update(fraction=False)
        self.s["entries"] = [buy(slot=0, qty=70, price=714)]
        v = self.view()
        self.assertTrue(v["calendar"][0]["done"])
        self.assertEqual(v["focus"]["i"], 1)
        self.assertEqual(v["ledger"]["balance"], 50020)

    def test_bench(self):
        p = self.s["profile"]
        p["start"] = "2026-11-02"
        p["first"] = 100
        self.s["entries"] = [buy(day="2026-11-02")]
        a = self.view()["bench"]
        self.assertAlmostEqual(a["plan"], a["immediate"], 2)
        self.assertAlmostEqual(a["spy"], a["immediate"], 2)
        self.assertGreater(a["actual"], 0)

    def test_calendar_ics(self):
        a = srv.calendarfile(self.view())
        self.assertIn(b"20270119T150000Z", a)
        self.assertEqual(a.count(b"BEGIN:VEVENT"), 7)

    def test_notifications_and_concurrency(self):
        with tempfile.TemporaryDirectory() as td, patch.object(
            srv, "now", return_value=T
        ), patch.object(srv, "STATE", Path(td) / "plan"), patch.object(
            srv, "notify"
        ) as n, patch.object(
            srv, "feed", self.c
        ):
            srv.store(self.s, False)
            srv.notify_check()
            srv.notify_check()
            self.assertEqual(n.call_count, 1)
            new = srv.change("decision", dict(data={"choice": "partial", "i": 1}, rev=0), False)
            self.assertEqual(new["calendar"][1]["advance"], 2000)
            with self.assertRaises(ValueError):
                srv.change("entry", dict(data=buy(), rev=0), False)
            srv.change("entry", dict(data=buy(), rev=1), False)
            self.assertEqual(srv.state(False)["entries"][0]["ticker"], "SPY")
            srv.change("undo", dict(rev=2), False)
            self.assertFalse(srv.state(False)["entries"])
