import unittest
from rolling import signal, replay, WEIGHTS


class Windows(unittest.TestCase):
    def test_first_run_only(self):
        series = [101, 102, 100, 99, 98, 97, 96]
        self.assertTrue(signal(series, 4))
        self.assertFalse(signal(series, 5))
        self.assertFalse(signal(series, 6))

    def test_next_session_and_fees(self):
        prices = {s: [100, 101, 100, 99, 98, 120, 120] for s in WEIGHTS}
        # The rebound on the fill day cannot be earned.
        result = replay(prices, 4, 6, hold=1, fee=0)
        self.assertEqual(result["fills"], 6)
        self.assertEqual(result["vs_cash_usd"], 0)
        self.assertLess(result["vs_upfront_usd"], 0)
        self.assertLess(replay(prices, 4, 6, hold=1)["vs_cash_usd"], 0)

    def test_ignores_after_window_prices(self):
        prices = {s: [100, 101, 100, 99, 98, 97, 96, 95, 94] for s in WEIGHTS}
        result = replay(prices, 4, 6, hold=3)
        self.assertEqual(result["open"], 6)
        prices["NVDA"][8] = 1e6
        self.assertEqual(result, replay(prices, 4, 6, hold=3))
