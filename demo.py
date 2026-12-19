"""Make fictional provider responses, then run the normal validation and SQL path."""

from contextlib import closing
from datetime import date, timedelta
import json
import math
import random
import sqlite3

from plan_market import holidays
from update_market import DATA, TICKERS, FUNDS, prepare, materialize, write

END = date(2026, 12, 16)
SEED = 751


def example_inputs():
    rng = random.Random(SEED)
    days = []
    for n in range(1860, -1, -1):
        day = END - timedelta(days=n)
        if day.weekday() < 5 and day not in holidays(day.year):
            days.append(day)
    raw = {}
    market_moves = [rng.gauss(0.00015, 0.009) for _ in days]
    for k, symbol in enumerate(TICKERS):
        price = [165, 210, 98, 375, 162, 140, 520][k]
        rows = []
        for i, day in enumerate(days):
            move = market_moves[i] + rng.gauss(0.00008, 0.003 if symbol == "SPY" else 0.009)
            if (i + 19 * k) % 179 == 0:
                move -= 0.063
            price *= math.exp(move)
            rows.append(
                {
                    "date": day.strftime("%m/%d/%Y"),
                    "close": round(price, 2),
                    "low": round(price * 0.99, 2),
                    "high": round(price * 1.01, 2),
                }
            )
        raw[symbol] = json.dumps(
            {
                "status": {"rCode": 200},
                "data": {"symbol": symbol, "tradesTable": {"rows": rows[::-1]}},
            }
        ).encode()
    for fund in FUNDS:
        names = (
            "MSFT NVDA AAPL AMZN GOOGL GOOG AVGO META TSLA AMD MU INTC"
            if fund == "QQQM"
            else "NVDA TSM AVGO AMD MU INTC QCOM TXN"
        ).split()
        names.extend(f"X{i:02d}" for i in range(len(names), 25))
        rows = "".join(
            f"<tr><td>{i+1}</td><td>{symbol}</td><td>Example</td><td>{9*.87**i+0.3:.2f}%</td></tr>"
            for i, symbol in enumerate(names)
        )
        raw["W" + fund] = (
            f"<h1>{fund} Holdings</h1><p>Updated Dec 16, 2026</p><table>{rows}</table>".encode()
        )
    return {key: f"synthetic://seed-{SEED}/{key}" for key in raw}, raw


def make_snapshot():
    snap = prepare(END, *example_inputs())
    snap.update(synthetic=True, retrieved="2026-12-17T00:00:00+00:00")
    return snap


def main():
    DATA.mkdir(exist_ok=True)
    path = DATA / "market.json"
    if path.exists() and not json.loads(path.read_bytes()).get("synthetic"):
        raise SystemExit("An imported snapshot exists. Use another checkout for the demo.")
    snap = make_snapshot()
    with closing(sqlite3.connect(DATA / "demo.sqlite3")) as db:
        materialize(db, snap)
        count = db.execute("SELECT count(*) FROM closes").fetchone()[0]
    write(path, json.dumps(snap, allow_nan=False, separators=(",", ":")).encode())
    print(f"Synthetic data only • {len(snap['dates'])} sessions • {count} closing prices")


if __name__ == "__main__":
    main()
