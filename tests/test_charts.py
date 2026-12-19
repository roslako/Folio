import unittest
import plan
from test_personal import setup, T
from datetime import date


class Charts(unittest.TestCase):
    def test_feed(self):
        _, feed = setup()
        feed["data"]["SPY"]["2026-12-18"] = [999, 42]
        symbol = plan.market_charts(feed, T)["series"]["SPY"]
        self.assertEqual(symbol["closes"][-1][0], "2026-12-16")
        self.assertIsNone(symbol["quote"])
        self.assertFalse(symbol["stale"])

    def setUp(self):
        self.prices = {
            "SPY": {
                "prices": {
                    "2026-12-11": 97,
                    "2026-12-14": 100,
                    "2026-12-15": 110,
                    "2026-12-16": 115,
                }
            }
        }
        self.p = {"currency": "USD", "start": "2026-12-11", "capital": 1000}
        self.ledger = plan.diary(
            self.p,
            [
                dict(kind="buy", ticker="SPY", qty=3, price=100, fee=1, day="2026-12-14"),
                dict(kind="deposit", day="2026-12-15", amount=100),
                dict(kind="sell", ticker="SPY", qty=1, price=115, fee=1, day="2026-12-16"),
            ],
            date(2026, 12, 16),
        )

    def test_actual_curve(self):
        self.assertEqual(
            plan.account_curve(self.p, self.ledger, self.prices, {}),
            [("2026-12-14", 999), ("2026-12-15", 1129), ("2026-12-16", 1143)],
        )
        self.assertEqual(plan.account_curve(self.p, {"rows": []}, self.prices, {}), [])

    def test_aud_never_looks_ahead(self):
        rates = {"2026-12-15": 0.6, "2026-12-17": 0.9}
        self.assertEqual(
            plan.account_curve(dict(self.p, currency="AUD"), self.ledger, self.prices, rates),
            [("2026-12-15", 1349), ("2026-12-16", 1296.33)],
        )
