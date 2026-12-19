import unittest
from datetime import datetime, date
import monitor as m, update_market as u


class MonitorTests(unittest.TestCase):
    def test_dst_weekday(self):
        self.assertEqual(str(m.due_day(datetime(2026, 7, 6, 18, 14))), "2026-07-03")
        self.assertEqual(str(m.due_day(datetime(2026, 12, 17, 18, 15))), "2026-12-17")

    def test_notification(self):
        now = datetime(2026, 12, 17, 18, 15, tzinfo=m.NY)
        new = {
            "asOf": "2026-12-17",
            "anomalies": [
                dict(day="2026-12-17", symbol="NVDA", move=5),
                dict(day="2026-12-16", symbol="AMD", move=-6),
            ],
        }
        calls = []
        alerts = []
        state = {}
        fetch = lambda d: calls.append(d) or new
        notify = lambda title, msg: alerts.append(msg)
        for i in range(2):
            current = m.poll(
                {"asOf": "2026-12-16"} if not i else current, state, now, fetch, notify
            )
        self.assertEqual(calls, [date(2026, 12, 17)])
        self.assertEqual(alerts, ["NVDA +5.00%"])

    def test_outage_retries(self):
        state = {}
        with self.assertRaises(ConnectionError):
            m.poll(
                {"asOf": "2026-12-16"},
                state,
                datetime(2026, 12, 17, 19, 15, tzinfo=m.NY),
                lambda d: (_ for _ in ()).throw(ConnectionError()),
            )
        self.assertEqual(state, {})

    def test_extremes(self):
        vals = [100]
        for i in range(60):
            vals.append(vals[-1] * (1.01 if i % 2 else 0.99))
        self.assertFalse(u.detect(range(len(vals)), {"AMD": vals}))
        for jump in [1.08, 0.92]:
            row = u.detect(range(len(vals) + 1), {"AMD": vals + [vals[-1] * jump]})
            self.assertEqual(len(row), 1)
            self.assertEqual(row[0]["day"], 61)
            self.assertGreater(abs(row[0]["score"]), 7.5)


if __name__ == "__main__":
    unittest.main()
