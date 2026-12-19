"""Reproduce a three-down-session study with two baselines for the cash reserve."""

from bisect import bisect_left, bisect_right
from calendar import monthrange
import csv
from datetime import date
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WEIGHTS = dict(QQQM=18000, SMH=12500, NVDA=6750, MSFT=5800, GOOGL=3650, AMD=1850)
CAPITAL = 1_000_000
RESERVE = 2450
FEE = 0.001
HOLD = 20


def shift(anchor, months):
    year, zero = divmod(anchor.year * 12 + anchor.month - 1 + months, 12)
    return date(year, zero + 1, min(anchor.day, monthrange(year, zero + 1)[1])).isoformat()


def signal(prices, i):
    # Only the first three consecutive declines in a longer run.
    return (
        i >= 4
        and prices[i] < prices[i - 1] < prices[i - 2] < prices[i - 3]
        and prices[i - 3] >= prices[i - 4]
    )


def replay(prices, start, end, hold=HOLD, fee=FEE):
    capital_weights = sum(WEIGHTS.values()) + RESERVE
    initial = CAPITAL * RESERVE / capital_weights
    units = {
        s: CAPITAL * w / capital_weights / (1 + fee) / prices[s][start]
        for s, w in WEIGHTS.items()
    }
    cash = initial
    active = {}
    fills = 0
    for j in range(start + 1, end + 1):
        # Signals are known at the previous close. Exiting orders are still active
        # when today's buy list is determined, so they cannot re-enter on exit day.
        requests = {
            s: units[s] * 0.05 for s in WEIGHTS if s not in active and signal(prices[s], j - 1)
        }
        for s, (exit_day, qty) in list(active.items()):
            if exit_day == j:
                cash += qty * prices[s][j] * (1 - fee)
                del active[s]
        cost = sum(q * prices[s][j] * (1 + fee) for s, q in requests.items())
        scale = min(1, max(0, cash) / cost) if cost else 0
        if scale > 1e-10:
            for s, size in requests.items():
                qty = size * scale
                cash -= qty * prices[s][j] * (1 + fee)
                active[s] = (j + hold, qty)
                fills += 1
        if cash < -1e-6:
            raise ValueError("Overdrawn reserve")
    # No assumed liquidation fee on still-open positions.
    triggered = cash + sum(q * prices[s][end] for s, (_, q) in active.items()) - initial
    upfront = initial * sum(
        w / sum(WEIGHTS.values()) * (prices[s][end] / prices[s][start] / (1 + fee) - 1)
        for s, w in WEIGHTS.items()
    )
    return {
        "fills": fills,
        "open": len(active),
        "vs_cash_usd": round(triggered, 6),
        "vs_upfront_usd": round(triggered - upfront, 6),
    }


def study(snap):
    dates = snap["dates"]
    anchor = date.fromisoformat(dates[-1])
    for m in range(48, -1, -1):
        start = bisect_left(dates, shift(anchor, -m - 12))
        end = bisect_right(dates, shift(anchor, -m)) - 1
        # Retain the warm-up shared by the original comparison with 60-return signals.
        if start < 61 or end <= start:
            continue
        yield dict(start=dates[start], end=dates[end], **replay(snap["closes"], start, end))


def main():
    snapshot = json.loads((ROOT / "data/market.json").read_bytes())
    rows = list(study(snapshot))
    if not rows:
        raise ValueError("Need more history")
    source = "synthetic" if snapshot.get("synthetic") else "imported"
    target = ROOT / "reports" / f"rolling-{source}.csv"
    target.parent.mkdir(exist_ok=True)
    with target.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    print(source, "|", len(rows), "overlapping annual windows |", target.name)
    for key in ("vs_cash_usd", "vs_upfront_usd"):
        print(key, "positive by more than $0.01 in", sum(x[key] > 0.01 for x in rows), "windows")


if __name__ == "__main__":
    main()
