"""Folio closing prices and ETF constituents. Reads no account data."""

from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from html.parser import HTMLParser
import statistics, fcntl, time, sqlite3, json, subprocess, sys, os, re, math, tempfile, calendar, hashlib

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
TICKERS = ("QQQM", "SMH", "NVDA", "MSFT", "GOOGL", "AMD", "SPY")
FUNDS = ("QQQM", "SMH")


def ensure(cond, message):
    if not cond:
        raise ValueError(message)


def read(url):
    r = subprocess.run(
        [
            "/usr/bin/curl",
            "--disable",
            "--fail",
            "--silent",
            "--show-error",
            "--location",
            "--max-redirs",
            "3",
            "--max-time",
            "25",
            "--retry",
            "1",
            "--proto",
            "=https",
            "--proto-redir",
            "=https",
            "--user-agent",
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36",
            url,
        ],
        capture_output=True,
        timeout=58,
    )
    ensure(r.returncode == 0, url.split("/")[2] + " " + r.stderr.decode(errors="replace")[:130])
    return r.stdout


def as_number(s):
    n = float(str(s).strip().replace(",", "").replace("$", "").replace("%", ""))
    ensure(math.isfinite(n) and n > 0, "Invalid value")
    return n


def parse_prices(raw, symbol, through):
    payload = json.loads(raw)
    block = payload.get("data") or {}
    ensure(
        block.get("symbol") == symbol and payload.get("status", {}).get("rCode") == 200,
        "Unexpected Nasdaq response for " + symbol,
    )
    prices = {}
    for row in block["tradesTable"]["rows"]:
        day = datetime.strptime(row["date"], "%m/%d/%Y").date()
        if day > through:
            continue
        ensure(
            day.weekday() < 5 and day not in prices, "Invalid or duplicate session for " + symbol
        )
        value = as_number(row["close"])
        ensure(
            as_number(row["low"]) - 0.011 <= value <= as_number(row["high"]) + 0.011,
            "Close outside daily range for " + symbol,
        )
        prices[day] = value
    ensure(
        len(prices) >= 1200 and (through - max(prices)).days <= 6,
        "Short or stale price series for " + symbol,
    )
    days = sorted(prices)
    ensure(
        all(0.55 < prices[b] / prices[a] < 1.8 for a, b in zip(days, days[1:])),
        "Large change needs split review for " + symbol,
    )
    return prices


class Positions(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows = []
        self.row = None
        self.cell = None
        self.visible = []
        self.skip = False

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.skip = True
        if tag == "tr":
            self.row = []
        if tag == "td":
            self.cell = []

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.skip = False
        if tag == "td" and self.cell is not None and self.row is not None:
            self.row.append("".join(self.cell).strip())
            self.cell = None
        if tag == "tr" and self.row:
            self.rows.append(self.row)
            self.row = None

    def handle_data(self, text):
        if self.skip:
            return
        if self.cell is not None:
            self.cell.append(text)
        self.visible.append(text.strip())


def parse_fund(raw, symbol, through):
    doc = Positions()
    doc.feed(raw.decode())
    text = " ".join(doc.visible)
    ensure(symbol + " Holdings" in text, "Unexpected fund " + symbol)
    found = re.search(r"(?:Updated|Last updated:)\s+([A-Za-z]{3} \d{1,2}, \d{4})", text, re.I)
    ensure(found is not None, "Missing holdings date " + symbol)
    d = datetime.strptime(found[1], "%b %d, %Y").date()
    ensure(-1 <= (through - d).days <= 16, "Stale ETF holdings " + symbol)
    weights = {}
    for row in doc.rows:
        if len(row) < 4 or not row[0].isdigit() or int(row[0]) > 25:
            continue
        ticker = row[1]
        if not re.fullmatch(r"[A-Z0-9.\-]{1,12}", ticker):
            continue
        ensure(ticker not in weights and row[3].endswith("%"), "Bad holding for " + symbol)
        weights[ticker] = as_number(row[3])
    required = ["NVDA", "AMD", "AVGO"] + (
        ["GOOG", "GOOGL", "MSFT"] if symbol == "QQQM" else ["TSM"]
    )
    ensure(
        len(weights) == 25
        and 40 < sum(weights.values()) <= 100 + len(weights) * 0.005 + 1e-8
        and all(s in weights for s in required),
        "Coverage check failed for " + symbol,
    )
    return d.isoformat(), weights


def download(through):
    since = (through - timedelta(days=1860)).isoformat()
    links = {}
    for ticker in TICKERS:
        kind = "etf" if ticker in (*FUNDS, "SPY") else "stocks"
        links[ticker] = (
            f"https://api.nasdaq.com/api/quote/{ticker}/historical?assetclass={kind}&fromdate={since}&todate={through}&limit=2000"
        )
    for fund in FUNDS:
        links["W" + fund] = f"https://stockanalysis.com/etf/{fund.lower()}/holdings/"
    with ThreadPoolExecutor(max_workers=3) as pool:
        raw = dict(zip(links, pool.map(read, links.values())))
    return links, raw


def detect(dates, closes, window=60):
    # Exclude today's move from both the mean and standard deviation.
    signals = []
    for symbol, values in closes.items():
        moves = [100 * (b / a - 1) for a, b in zip(values, values[1:])]
        for j in range(window, len(moves)):
            baseline = moves[j - window : j]
            avg = statistics.fmean(baseline)
            sd = math.sqrt(math.fsum((x - avg) ** 2 for x in baseline) / (window - 1))
            if sd <= 1e-10:
                continue
            z = (moves[j] - avg) / sd
            if abs(z) >= 3:
                signals.append(
                    dict(day=dates[j + 1], symbol=symbol, move=moves[j], score=z, mean=avg, sd=sd)
                )
    return sorted(signals, key=lambda e: (e["day"], abs(e["score"])), reverse=True)


def prepare(through, links, raw):
    quotes = {s: parse_prices(raw[s], s, through) for s in TICKERS}
    dates = sorted(set.intersection(*(set(v) for v in quotes.values())))
    ensure(dates, "No common trading dates")
    last = dates[-1]
    first = last.replace(
        year=last.year - 5, day=min(last.day, calendar.monthrange(last.year - 5, last.month)[1])
    )
    dates = [d for d in dates if d >= first]
    ensure(
        len(dates) >= 1200 and (dates[0] - first).days <= 5 and (through - last).days <= 6,
        "Incomplete common trading calendar",
    )
    ensure(
        all([d for d in sorted(v) if d >= first] == dates for v in quotes.values()),
        "Inconsistent trading dates",
    )
    ensure(
        all((b - a).days <= 5 for a, b in zip(dates, dates[1:])),
        "Unexpected exchange closure or missing data",
    )
    funds = {}
    for s in FUNDS:
        d, weights = parse_fund(raw["W" + s], s, through)
        ensure(d <= last.isoformat(), "ETF data ahead of closing prices")
        funds[s] = {"asOf": d, "positions": weights}
    closes = {s: [v[d] for d in dates] for s, v in quotes.items()}
    return dict(
        asOf=str(last),
        retrieved=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        dates=list(map(str, dates)),
        closes=closes,
        anomalies=detect(list(map(str, dates)), closes),
        funds=funds,
        sources=links,
        sha256={s: hashlib.sha256(v).hexdigest() for s, v in raw.items()},
    )


def materialize(db, snap):
    # Validate before the first write, even when the database contains older prices.
    dates = snap["dates"]
    ensure(
        dates and dates == sorted(set(dates)) and dates[-1] == snap["asOf"], "Invalid calendar"
    )
    ensure(set(snap["closes"]) == set(TICKERS), "Incomplete security set")
    ensure(
        all(
            len(values) == len(dates) and all(math.isfinite(x) and x > 0 for x in values)
            for values in snap["closes"].values()
        ),
        "Missing or invalid closing price",
    )
    db.executescript((ROOT / "sql/schema.sql").read_text(encoding="utf-8"))
    with db:
        for symbol, values in snap["closes"].items():
            db.executemany(
                "INSERT OR REPLACE INTO closes VALUES (?,?,?)",
                [(symbol, d, v) for d, v in zip(snap["dates"], values)],
            )
        for k, h in snap["funds"].items():
            db.execute("DELETE FROM holdings WHERE fund=? AND as_of=?", (k, h["asOf"]))
            db.executemany(
                "INSERT INTO holdings VALUES (?,?,?,?)",
                [(k, h["asOf"], symbol, value) for symbol, value in h["positions"].items()],
            )
            h["companies"] = dict(
                db.execute(
                    "SELECT company,weight FROM company_weights WHERE fund=? AND as_of=? ORDER BY weight DESC",
                    (k, h["asOf"]),
                )
            )
        db.execute(
            "INSERT OR REPLACE INTO sync VALUES (?,?,?)",
            (snap["asOf"], snap["retrieved"], json.dumps([snap["sources"], snap["sha256"]])),
        )
        rows = db.execute(
            "SELECT session,COUNT(*) FROM closes WHERE session BETWEEN ? AND ? GROUP BY session ORDER BY session",
            (snap["dates"][0], snap["asOf"]),
        ).fetchall()
        ensure(
            rows == [(d, len(TICKERS)) for d in snap["dates"]], "Unexpected gap in market data"
        )


def write(path, b):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(b)
    os.replace(tmp.name, path)


def _refresh(through=None):
    today = datetime.now(ZoneInfo("America/New_York"))
    through = through or today.date() - timedelta(days=int(today.hour < 18))
    print("Folio · 正在获取 Nasdaq 收盘价与 ETF 成分权重…", flush=True)
    snap = prepare(through, *download(through))
    DATA.mkdir(exist_ok=True)
    saved = DATA / "market.json"
    if saved.exists():
        prev = json.loads(saved.read_bytes())
        ensure(
            prev.get("synthetic")
            or snap["asOf"] >= prev["asOf"]
            and all(snap["funds"][k]["asOf"] >= prev["funds"][k]["asOf"] for k in FUNDS),
            "Older snapshot rejected",
        )
    target = ROOT / "dist" / "index.html"
    start = b'<script id="market" type="application/json">'
    if target.exists():
        page = target.read_bytes()
        ensure(
            page.count(start) == 1 and b"</script>" in page.split(start, 1)[1],
            "Rebuild Folio first",
        )
    db = sqlite3.connect(DATA / "market.sqlite3")
    try:
        materialize(db, snap)
    finally:
        db.close()
    b = (
        json.dumps(snap, ensure_ascii=True, separators=(",", ":"), allow_nan=False)
        .replace("<", r"\u003c")
        .encode()
    )
    if target.exists():
        body, old = page.split(start, 1)
        write(target, body + start + b + b"</script>" + old.split(b"</script>", 1)[1])
    write(saved, b)
    print(
        "收盘日期", snap["asOf"], len(snap["dates"]), "个交易日", len(snap["dates"]) * 7, "条行情"
    )
    for k, h in snap["funds"].items():
        print(
            k,
            h["asOf"],
            len(h["positions"]),
            sum(h["positions"].values()),
            "NVDA",
            h["positions"]["NVDA"],
        )
    return snap


def refresh(through=None):
    DATA.mkdir(exist_ok=True)
    with (DATA / ".sync.lock").open("a") as guard:
        fcntl.flock(guard, fcntl.LOCK_EX)
        return _refresh(through)


if __name__ == "__main__":
    try:
        refresh()
    except Exception as err:
        print("更新失败。请查看页面标出的上次有效日期。", err, file=sys.stderr)
        sys.exit(1)
