"""Public market feeds. No account arguments, no profile-dependent requests."""

from datetime import datetime, date, timedelta
from zoneinfo import ZoneInfo
from pathlib import Path
import calendar, json, math, statistics, re, subprocess, concurrent.futures, os, time
from update_market import write

NY = ZoneInfo("America/New_York")
ROOT = Path(__file__).resolve().parent
DIR = ROOT / "data" / "personal"
SYMS = ("SPY", "QQQM", "SMH", "NVDA", "MSFT", "GOOGL", "AMD")
STOCKS = SYMS[3:]


def holidays(y):
    # Rule-based beyond the published NYSE calendar. Saturday New Year's is not moved back.
    def nth(m, n, w=0):
        a = [
            d
            for d in calendar.Calendar().itermonthdates(y, m)
            if d.month == m and d.weekday() == w
        ]
        return a[n - 1 if n > 0 else n]

    def obs(m, d):
        a = date(y, m, d)
        return a + timedelta(days={5: -1, 6: 1}.get(a.weekday(), 0))

    a = y % 19
    b, c = divmod(y, 100)
    d, e = divmod(b, 4)
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    month, offset = divmod(h + l - 7 * m + 114, 31)
    return {
        obs(1, 1),
        nth(1, 3),
        nth(2, 3),
        date(y, month, offset + 1) - timedelta(days=2),
        nth(5, -1),
        obs(6, 19),
        obs(7, 4),
        nth(9, 1),
        nth(11, 4, 3),
        obs(12, 25),
        date(2025, 1, 9),
    }


def session(d, step=1):
    while d.weekday() >= 5 or d in holidays(d.year):
        d += timedelta(days=step)
    return d


def early(d):
    return (d.month, d.day) in ((7, 3), (12, 24)) or (
        d.month == 11 and d.weekday() == 4 and 23 <= d.day <= 29
    )


def phase(now):
    if session(now.date()) != now.date():
        return "closed"
    minutes = now.hour * 60 + now.minute
    return (
        "regular"
        if 570 <= minutes < (780 if early(now.date()) else 960)
        else "pre" if 240 <= minutes < 570 else "after" if 570 <= minutes < 1200 else "closed"
    )


def last_close(now):
    return session(
        now.date() - timedelta(days=int(now.hour < (13 if early(now.date()) else 16))), -1
    )


def public(url):
    q = subprocess.run(
        [
            "/usr/bin/curl",
            "--disable",
            "--fail",
            "--silent",
            "--show-error",
            "--proto",
            "=https",
            "--location",
            "--proto-redir",
            "=https",
            "--max-redirs",
            "3",
            "--max-time",
            "14",
            "-A",
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36",
            url,
        ],
        capture_output=True,
        timeout=17,
    )
    if q.returncode:
        raise ValueError("Feed unavailable")
    return q.stdout.decode("utf-8-sig")


def num(x):
    a = float(str(x).strip().replace("$", "").replace(",", "").replace("(", "-").replace(")", ""))
    if not math.isfinite(a):
        raise ValueError()
    return a


def nas(path):
    j = json.loads(public("https://api.nasdaq.com/api/" + path))
    if not j.get("data") or j["status"]["rCode"] != 200:
        raise ValueError()
    return j["data"]


def asset(t):
    return "stocks" if t in STOCKS else "etf"


def quote(t, now):
    d = nas("quote/" + t + "/info?assetclass=" + asset(t))
    if d["symbol"] != t:
        raise ValueError()
    q = d["primaryData"]
    price = num(q["lastSalePrice"])
    stamp = re.search(r"[A-Z][a-z]+ \d+, \d{4} \d+:\d+(?::\d+)? [AP]M", q["lastTradeTimestamp"])
    dt = datetime.strptime(
        re.sub(r"(:\d\d):\d\d ", r"\1 ", stamp[0]), "%b %d, %Y %I:%M %p"
    ).replace(tzinfo=NY)
    if price <= 0 or dt > now + timedelta(minutes=5):
        raise ValueError()
    return dict(
        price=price, time=dt.isoformat(), phase=phase(dt), realtime=q.get("isRealTime") is True
    )


def daily(t, now):
    last = last_close(now)
    b = nas(
        f"quote/{t}/historical?assetclass={asset(t)}&fromdate={last-timedelta(days=135)}&todate={last}&limit=150"
    )
    if b["symbol"] != t:
        raise ValueError()
    out = {}
    for j in b["tradesTable"]["rows"]:
        dt = datetime.strptime(j["date"], "%m/%d/%Y").date()
        if dt > last:
            continue
        price = num(j["close"])
        if price <= 0 or not num(j["low"]) - 0.011 <= price <= num(j["high"]) + 0.011:
            raise ValueError()
        out[dt.isoformat()] = [
            price,
            num(j["volume"]) if j["volume"] not in ("N/A", "--", "") else None,
        ]
    if len(out) < 62 or (last - date.fromisoformat(max(out))).days > 6:
        raise ValueError()
    return out


def vix():
    line = (
        public("https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv")
        .strip()
        .splitlines()[-1]
        .split(",")
    )
    return dict(day=str(datetime.strptime(line[0], "%m/%d/%Y").date()), price=num(line[-1]))


def fx():
    x = json.loads(public("https://api.frankfurter.dev/v1/latest?base=AUD&symbols=USD"))
    if x.get("base") != "AUD" or not 0.1 < float(x["rates"]["USD"]) < 2:
        raise ValueError()
    return dict(day=str(date.fromisoformat(x["date"])), price=float(x["rates"]["USD"]))


def rates(now):
    s = str(now.date() - timedelta(days=1110))
    d = json.loads(public("https://api.frankfurter.dev/v1/" + s + "..?base=AUD&symbols=USD"))
    if d["base"] != "AUD":
        raise ValueError()
    return {k: v["USD"] for k, v in d["rates"].items() if 0.1 < v["USD"] < 2}


def company(t):
    d = nas("company/" + t + "/financials?frequency=2")
    if d["symbol"] != t:
        raise ValueError()
    inc = d["incomeStatementTable"]
    r = {x["value1"]: x for x in inc["rows"]}

    def growth(s):
        x = r[s]
        a, b = num(x["value2"]), num(x["value3"])
        return round((a / b - 1) * 100, 2) if b > 0 else None

    return dict(
        quarter=str(datetime.strptime(inc["headers"]["value2"], "%m/%d/%Y").date()),
        revenue=growth("Total Revenue"),
        profit=growth("Net Income"),
    )


def eps(t):
    a = nas("quote/" + t + "/eps")
    if a["symbol"].upper() != t:
        raise ValueError()
    vals = [num(x["earnings"]) for x in a["earningsPerShare"] if x["type"] == "PreviousQuarter"]
    if len(vals) != 4:
        raise ValueError()
    return sum(vals)


def earnings(t):
    txt = nas("analyst/" + t + "/earnings-date")["reportText"]
    m = re.search(r"\d{1,2}/\d{1,2}/\d{4}", txt)
    return [str(datetime.strptime(m[0], "%m/%d/%Y").date())] if m else []


def fomc():
    html = public("https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm")
    rows = []
    for yr, block in re.findall(
        r"(20\d\d) FOMC Meetings(.*?)(?=20\d\d FOMC Meetings|$)", html, re.S
    ):
        for m, d in re.findall(
            r"fomc-meeting__month[^>]*>\s*<strong>([^<]+)</strong>.*?fomc-meeting__date[^>]*>([\d\s-]+)",
            block,
            re.S,
        ):
            try:
                rows.append(
                    str(
                        date(
                            int(yr),
                            list(calendar.month_abbr).index(m.split("/")[-1].strip()[:3]),
                            int(d.strip().split("-")[-1]),
                        )
                    )
                )
            except ValueError:
                continue
    if not rows:
        raise ValueError()
    return sorted(set(rows))


def cpi():
    html = public("https://www.bls.gov/schedule/news_release/bls.ics")
    rows = []
    for event in html.split("BEGIN:VEVENT")[1:]:
        if "Consumer Price Index" in event:
            hit = re.search(r"DTSTART[^:]*:(\d{8})", event)
            if hit:
                rows.append(str(datetime.strptime(hit[1], "%Y%m%d").date()))
    if not rows:
        raise ValueError()
    return sorted(set(rows))


def macro(day):
    data = nas("calendar/economicevents?date=" + day)
    # asOf identifies the feed refresh, not the requested calendar day.
    if not isinstance(data.get("rows"), list):
        raise ValueError()
    return any(
        x["country"].strip() in ["United States", "United States of America", "USA", "US"]
        and re.search(r"\bCPI\b|Consumer Price Index", x["eventName"], re.I)
        for x in (data.get("rows") or [])
    )


def load():
    target = DIR / "feeds.json"
    return (
        json.loads(target.read_bytes())
        if target.exists()
        else {"data": {}, "checked": {}, "error": {}}
    )


def collect(cache, fast=False, save=None):
    now = datetime.now(NY)
    nowsec = time.time()
    entries = {}
    results = cache["data"]
    last = last_close(now)

    def task(k, duration, f, *args):
        if nowsec - cache["checked"].get(k, 0) >= (
            min(900, duration) if k in cache["error"] else duration
        ):
            entries[k] = (f, args)

    for t in SYMS:
        task(
            "quote" + t,
            55 if phase(now) == "regular" else 290 if phase(now) != "closed" else 3600,
            quote,
            t,
            now,
        )
    if not fast:
        for t in SYMS:
            task(
                t,
                180 if max(results.get(t, {}) or {"0": 0}) < str(last) else 14400,
                daily,
                t,
                now,
            )
        for t in STOCKS:
            task("fund" + t, 43200, company, t)
            task("eps" + t, 43200, eps, t)
            task("event" + t, 28800, earnings, t)
        task("rates", 36000, rates, now)
        task("vix", 3600, vix)
        task("fx", 7200, fx)
        task("fed", 86400, fomc)
        task("cpi", 86400, cpi)
        for j in range(8):
            day = now.date() + timedelta(days=j)
            if day.weekday() < 5:
                task("date" + str(day), 43200, macro, str(day))
    if not entries:
        return
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        fut = {pool.submit(f, *args): k for k, (f, args) in entries.items()}
        for obj in concurrent.futures.as_completed(fut):
            k = fut[obj]
            cache["checked"][k] = int(time.time())
            try:
                val = obj.result()
                if k in SYMS:
                    old = results.get(k, {})
                    if old and max(val) < max(old):
                        raise ValueError()
                    if old:
                        # Preserve records after the frozen research snapshot.
                        # Refuse a large retrospective restatement until a split can be reconciled.
                        if any(
                            abs(val[day][0] / old[day][0] - 1) > 0.3
                            for day in set(old) & set(val)
                        ):
                            raise ValueError()
                        val = {**old, **val}
                results[k] = val
                cache["error"].pop(k, None)
            except Exception as ex:
                cache["error"][k] = type(ex).__name__
            if save:
                save(cache)
    DIR.mkdir(exist_ok=True, mode=0o700, parents=True)
    write(DIR / "feeds.json", json.dumps(cache).encode())


if __name__ == "__main__":
    c = load()
    collect(c)
    print("Feeds", list(c["data"]), "Missing", c["error"])
