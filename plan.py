"""Folio investment plan. All cash and budgets are in the user's base currency."""

import math, statistics, calendar, json
from datetime import date, datetime, timedelta
from collections import defaultdict
from plan_market import SYMS, STOCKS, ROOT, NY, last_close, phase, session

HIST = json.loads((ROOT / "data/market.json").read_bytes())


def require(ok, msg):
    if not ok:
        raise ValueError(msg)


def valid(x, lo=0, hi=1e10):
    return type(x) in (float, int) and math.isfinite(x) and lo <= x <= hi


def cash(x):
    return round(x + 1e-10, 2)


def shifted(d, n):
    y, m = divmod(d.year * 12 + d.month - 1 + n, 12)
    return session(date(y, m + 1, min(d.day, calendar.monthrange(y, m + 1)[1])))


def demo(today):
    return dict(
        currency="USD",
        start=str(session(today)),
        capital=100000,
        expense=2000,
        months=5,
        near=0,
        opportunity=10000,
        income=2000,
        monthly=0,
        first=62.5,
        periods=6,
        loss=40000,
        stress=40,
        horizon=10,
        fee=0.1,
        fraction=True,
        threshold=4,
        vix=30,
        draw=12,
        drift=8,
        weights=dict(SPY=70, QQQM=20, SMH=10),
        fallback=0,
        events=[],
    )


def validate(p, today, creating=False):
    require(isinstance(p, dict), "计划格式错误")
    require(p.get("currency") in ["AUD", "USD"], "请选记账币种")
    fields = "monthly first stress fee threshold vix draw drift fallback"
    if p.get("mode") != "stocks":
        fields += " expense months near opportunity income loss horizon"
    for k in fields.split():
        require(valid(p.get(k)), k + " 必须填写非负数")
    require(
        valid(p.get("capital"), 1) and type(p.get("fraction")) == bool, "请检查本金及碎股设置"
    )
    require(
        type(p.get("periods")) == int
        and 1 <= p["periods"] <= 36
        and 0 <= p.get("months", 0) <= 60,
        "分批期数应为 1–36，保护月数最多 60",
    )
    require(
        0 <= p["first"] <= 100 and 1 <= p["stress"] <= 100 and 0 <= p["fee"] <= 10,
        "请检查首投比例、压力跌幅及交易费",
    )
    require(
        (p.get("mode") == "stocks" or 0 < p["horizon"] <= 100)
        and (not p["fallback"] or 0.1 <= p["fallback"] <= 2),
        "请检查投资年限或备用汇率",
    )
    require(
        all(0.1 <= p[k] <= 100 for k in ["threshold", "vix", "draw", "drift"]),
        "提醒阈值应在 0.1–100 之间",
    )
    require(
        (not creating or today - timedelta(days=365 * 3) <= date.fromisoformat(p["start"]))
        and date.fromisoformat(p["start"]) <= today + timedelta(days=366),
        "起始日超出范围",
    )
    require(
        set(p["weights"]) <= set(SYMS)
        and all(valid(x, 0, 100) for x in p["weights"].values())
        and abs(sum(p["weights"].values()) - 100) < 0.0001,
        "标的目标比例合计必须等于 100%",
    )
    require(len(p.get("events", [])) <= 50, "自定义事件最多 50 个")
    for x in p.get("events", []):
        date.fromisoformat(x["day"])
        require(isinstance(x["title"], str) and len(x["title"]) <= 70, "请检查事件名称")


def budget(p):
    # In stocks mode the entire starting amount is already earmarked for investments.
    # Future contributions remain pending until an actual deposit is recorded.
    if p.get("mode") == "stocks":
        return dict(
            safe=0,
            limit=None,
            stage=cash(p["capital"]),
            locked=0,
            extra=cash(p["monthly"]),
            room=p["monthly"],
            first=cash(p["capital"] * p["first"] / 100),
        )
    safe = cash(p["expense"] * p["months"] + p["near"])
    limit = cash(p["loss"] * 100 / p["stress"])
    available = max(0, p["capital"] - safe - p["opportunity"])
    invest = cash(min(available, limit))
    room = max(0, p["income"] - p["expense"])
    monthly = cash(min(p["monthly"], room))
    return dict(
        safe=safe,
        limit=limit,
        stage=invest,
        locked=cash(p["capital"] - invest),
        extra=monthly,
        room=room,
        first=cash(invest * p["first"] / 100),
    )


def diary(p, entries, today):
    bal = p["capital"]
    units = {t: 0.0 for t in SYMS}
    net = bal
    prev = p["start"]
    spent = defaultdict(float)
    added = 0
    costs = 0
    rows = []
    require(len(entries) <= 10000, "账簿超过容量")
    for e in entries:
        d = e["day"]
        typ = e["kind"]
        require(
            prev <= d <= str(today) and str(date.fromisoformat(d)) == d,
            "记录须按日期先后，不能早于计划或晚于今天（纽约）",
        )
        prev = d
        amt = e.get("amount", 0)
        t = e.get("ticker", "")
        require(
            isinstance(e.get("note", ""), str) and len(e.get("note", "")) <= 300,
            "备注最多 300 字",
        )
        require(typ in ("buy", "sell", "deposit", "withdraw", "dividend"), "未知记录类型")
        if typ in ("buy", "sell"):
            require(
                t in SYMS
                and valid(e.get("qty"), 1e-8, 1e9)
                and valid(e.get("price"), 0.00001, 1e7)
                and valid(e.get("fee"), 0, 1e6),
                "请核对成交价、数量和手续费",
            )
            fx = 1 if p["currency"] == "USD" else e.get("fx")
            require(valid(fx, 0.1, 2), "请填写实际换汇汇率")
            sign = 1 if typ == "buy" else -1
            amt = cash(sign * e["qty"] * e["price"] / fx + e["fee"])
            units[t] += sign * e["qty"]
            costs += e["fee"]
            require(units[t] >= -1e-8, "不能卖出超过持仓的股数")
            bal = cash(bal - amt)
            if sign == 1:
                ix = e.get("slot", -1)
                require(type(ix) == int and -1 <= ix <= 600, "期数无效")
                spent[ix] += amt
            change = -amt
        else:
            require(valid(amt, 0.01), "请填正数金额")
            change = amt if typ != "withdraw" else -amt
            if typ != "dividend":
                net += change
                added += change
            bal = cash(bal + change)
        require(bal >= -0.001, "本次成交或提款超出现金余额，请先核实已到账资金")
        rows.append(dict(e, delta=change, balance=bal))
    return dict(
        balance=bal, net=net, added=added, units=units, spent=spent, fees=costs, rows=rows
    )


def timeline(p, today, ledger, decisions):
    b = budget(p)
    s = date.fromisoformat(p["start"])
    n = p["periods"]
    out = []
    elapsed = max(0, 12 * (today.year - s.year) + today.month - s.month)
    length = max(n + 1, elapsed + 13 if b["extra"] else 0)
    for i in range(length):
        day = str(shifted(s, i))
        piece = cash((b["stage"] - b["first"]) * min(n, i) / n) - cash(
            (b["stage"] - b["first"]) * min(n, max(0, i - 1)) / n
        )
        base = cash(b["first"] if i == 0 else piece + b["extra"])
        dec = decisions.get(str(i), {})
        if base <= 0 and not ledger["spent"].get(i):
            continue
        paid = cash(ledger["spent"].get(i, 0))
        left = max(0, cash(base - paid))
        closed = dec.get("done", False)
        advance = min(left, max(0, cash(dec.get("advance", 0) - paid)))
        out.append(
            dict(
                i=i,
                day=dec.get("later", day),
                base=base,
                paid=paid,
                left=0 if closed else left,
                done=closed or left < 0.01,
                decision=dec,
                advance=advance,
                extra=b["extra"] if i else 0,
            )
        )
    # Unconfirmed salary may not be taken from the staged principal.
    used = sum(max(0, a["paid"] - (a["base"] - a["extra"])) for a in out if a["extra"])
    surplus = cash(max(0, ledger["added"] - used))
    for a in sorted(out, key=lambda a: (a["day"], a["i"])):
        needs = min(a["extra"], a["left"])
        funded = min(needs, surplus)
        a["pending"] = cash(needs - funded)
        a["available"] = cash(a["left"] - a["pending"])
        surplus = cash(surplus - funded)
    return sorted(out, key=lambda a: (a["day"], a["i"]))


def tape(cache, now):
    data = cache["data"]
    globalday = last_close(now)
    book = {}
    events = []
    for t in SYMS:
        raw = data.get(t) or {}
        p = dict(zip(HIST["dates"], HIST["closes"][t]))
        p.update({k: val[0] for k, val in raw.items() if k <= str(globalday)})
        dates = sorted(k for k in p if k <= str(globalday))
        ds = dates[-1]
        c = [p[k] for k in dates[-62:]]
        q = data.get("quote" + t)
        dt = datetime.fromisoformat(q["time"]) if q else None
        realtime = bool(
            q
            and phase(now) == "regular"
            and q["phase"] == "regular"
            and dt.date() == now.date()
            and -90 <= (now - dt).total_seconds() <= 900
        )
        fresh = ds == str(globalday)
        px = q["price"] if realtime else c[-1]
        prev = c[-1] if realtime and ds < str(now.date()) else c[-2]
        rets = [100 * (b / a - 1) for a, b in zip(c, c[1:])]
        sd = statistics.stdev(rets[:-1])
        vols = [raw.get(y, [0, None])[1] for y in dates[-21:]]
        fin = data.get("fund" + t)
        eps = data.get("eps" + t)
        if t in STOCKS:
            for day in data.get("event" + t, []):
                events.append([day, t + " 财报（估计）"])
        book[t] = dict(
            price=px,
            close=c[-1],
            date=ds,
            stale=not fresh,
            quote=q,
            live=realtime,
            move=(px / prev - 1) * 100,
            trend=(c[-1] / c[-21] - 1) * 100,
            three=max(rets[-3:]) < 0,
            z=(rets[-1] - statistics.mean(rets[:-1])) / sd if sd else 0,
            volume=vols[-1] / statistics.mean(vols[:-1]) if all(vols) else None,
            earnings=data.get("event" + t, []),
            fund=fin,
            pe=px / eps if eps and eps > 0 else None,
            prices=p,
        )
    for ds in data.get("fed", []):
        events.append([ds, "FOMC 议息"])
    cpi = set(data.get("cpi", [])) | {
        k[4:] for k, v in data.items() if k.startswith("date") and v is True
    }
    events.extend([ds, "美国 CPI"] for ds in cpi)
    return book, events


def market_charts(cache, now):
    """Quotes and completed closes use exactly the same cutoffs as the plan."""
    book, _ = tape(cache, now)
    result = {}
    for symbol, item in book.items():
        q = item["quote"] if item["live"] else None
        result[symbol] = dict(
            closes=sorted(item["prices"].items()),
            quote=(
                dict(price=q["price"], time=q["time"], realtime=bool(q.get("realtime")))
                if q
                else None
            ),
            stale=item["stale"],
        )
    return dict(series=result, phase=phase(now), at=now.isoformat(timespec="minutes"))


def account_curve(profile, ledger, book, rates):
    """Closing values, with actual settled cash movements, before any live quote."""
    rows = ledger["rows"]
    trades = [e for e in rows if e["kind"] in ("buy", "sell")]
    if not trades:
        return []
    tickers = {e["ticker"] for e in trades}
    days = sorted(set.intersection(*(set(book[t]["prices"]) for t in tickers)))
    rate_days = iter(sorted(rates))
    next_rate = next(rate_days, None)
    fx_day = None
    units = defaultdict(float)
    pos, balance = 0, profile["capital"]
    curve = []
    for day in days:
        if day < trades[0]["day"]:
            continue
        while pos < len(rows) and rows[pos]["day"] <= day:
            row = rows[pos]
            balance = row["balance"]
            if row["kind"] in ("buy", "sell"):
                units[row["ticker"]] += row["qty"] * (1 if row["kind"] == "buy" else -1)
            pos += 1
        market_value = sum(q * book[t]["prices"][day] for t, q in units.items())
        if market_value and profile["currency"] == "AUD":
            while next_rate and next_rate <= day:
                fx_day = next_rate
                next_rate = next(rate_days, None)
            if (
                not fx_day
                or not rates[fx_day]
                or (date.fromisoformat(day) - date.fromisoformat(fx_day)).days > 5
            ):
                continue
            market_value /= rates[fx_day]
        curve.append((day, cash(balance + market_value)))
    return curve


def allocate(p, book, units, fx, money):
    if not fx:
        return []
    current = {t: u * book[t]["price"] / fx for t, u in units.items()}
    value = sum(current.values())
    fee = 1 + p["fee"] / 100
    gaps = {
        t: max(0, (value + money / fee) * wt / 100 - current[t])
        for t, wt in p["weights"].items()
        if wt > 0
    }
    total = sum(gaps.values())
    out = []
    left = money
    for t, g in sorted(gaps.items(), key=lambda x: -x[1]):
        cap = min(left, cash(money * g / total)) if total > 0 else 0
        unit = book[t]["price"] / fx
        fac = 10000 if p["fraction"] else 1
        qty = math.floor(cap / fee / unit * fac) / fac
        cost = cash(qty * unit * fee)
        left = cash(left - cost)
        out.append(
            dict(
                t=t,
                qty=qty,
                cost=cost,
                cap=cap,
                fee=cash(qty * unit * (fee - 1)),
                weight=100 * current[t] / value if value else 0,
                next=(
                    100 * (current[t] + unit * qty) / (value + money / fee)
                    if money + value
                    else 0
                ),
            )
        )
    projected = value + sum(o["qty"] * book[o["t"]]["price"] / fx for o in out)
    for o in out:
        o["next"] = (
            100 * (current[o["t"]] + book[o["t"]]["price"] * o["qty"] / fx) / projected
            if projected
            else 0
        )
    return out


def benchmarks(original, book, ledger, today, fx, rates):
    # Counterfactuals use actual deposits only. Unobserved dates are never filled with future data.
    if not fx:
        return None
    common = sorted(set.intersection(*(set(x["prices"]) for x in book.values())))
    ds = [k for k in common if original["start"] <= k <= str(today)]
    if not ds:
        return None
    b = budget(original)
    schedule = timeline(original, today, ledger, {})
    ratekeys = sorted(rates)
    manual = original["currency"] == "AUD" and not ratekeys

    def exchange(dt):
        if original["currency"] == "USD":
            return 1
        opts = [x for x in ratekeys if x <= dt]
        return rates[opts[-1]] if opts else fx

    flows = defaultdict(float)
    for e in ledger["rows"]:
        if e["kind"] in ("deposit", "withdraw"):
            flows[e["day"]] += e["delta"]
    if (
        any(e["kind"] == "withdraw" for e in ledger["rows"])
        or any(a < 0 for a in flows.values())
        or any(d > ds[-1] for d in flows)
    ):
        return None

    def simulate(mode):
        bal = original["capital"]
        pos = {t: 0.0 for t in SYMS}
        due = 0
        before = ""
        weights = original["weights"] if mode != "spy" else {"SPY": 100}
        for dt in ds:
            bal += sum(v for dd, v in flows.items() if before < dd <= dt)
            due += sum(s["base"] for s in schedule if before < s["day"] <= dt)
            before = dt
            amount = min(max(0, bal - b["locked"]), due if mode == "plan" else math.inf)
            if amount < 0.01:
                continue
            px = exchange(dt)
            vals = {t: pos[t] * book[t]["prices"][dt] / px for t in pos}
            target = sum(vals.values()) + amount / (1 + original["fee"] / 100)
            gaps = {t: max(0, target * wt / 100 - vals[t]) for t, wt in weights.items()}
            denom = sum(gaps.values())
            if denom == 0:
                continue
            for t, gap in gaps.items():
                u = book[t]["prices"][dt] / px * (1 + original["fee"] / 100)
                qty = amount * gap / denom / u
                if not original["fraction"]:
                    qty = math.floor(qty)
                pos[t] += qty
                bal -= qty * u
                due -= qty * u
        return cash(
            bal + sum(u * book[t]["prices"][ds[-1]] / exchange(ds[-1]) for t, u in pos.items())
        )

    if any(book[t]["stale"] for t in book) or any(e["day"] > ds[-1] for e in ledger["rows"]):
        return None
    actual = cash(
        ledger["balance"]
        + sum(
            u * book[t]["prices"][ds[-1]] / exchange(ds[-1]) for t, u in ledger["units"].items()
        )
    )
    return dict(
        day=ds[-1],
        actual=actual,
        plan=simulate("plan"),
        immediate=simulate("now"),
        spy=simulate("spy"),
        constant=manual,
    )


def prepare_view(state, cache, now=None, selected=None):
    now = now or datetime.now(NY)
    today = now.date()
    day = str(today)
    p = state["profile"]
    validate(p, today)
    l = diary(p, state["entries"], today)
    b = budget(p)
    schedule = timeline(p, today, l, state["decisions"])
    first = next((a for a in schedule if not a["done"]), None)
    focus = next((a for a in schedule if a["i"] == selected), first)
    book, events = tape(cache, now)
    events.extend([e["day"], e["title"]] for e in p.get("events", []))
    upcoming = sorted([d, s] for d, s in events if day <= d <= str(today + timedelta(days=90)))
    data = cache["data"]
    rate = data.get("fx", {})
    aud = p["currency"] == "AUD"
    freshfx = bool(rate and 0 <= (today - date.fromisoformat(rate["day"])).days <= 5)
    fx = 1 if not aud else (rate["price"] if freshfx else p["fallback"] or None)
    active = [t for t in SYMS if p["weights"].get(t, 0) > 0 or l["units"][t] > 0]
    invested = sum(l["units"][t] * book[t]["price"] for t in active) / fx if fx else 0
    total = l["balance"] + invested
    room = (
        l["balance"]
        if b["limit"] is None
        else max(0, cash(min(l["balance"] - b["locked"], b["limit"] - invested)))
    )
    if fx:
        for slot in schedule:
            if slot["done"] or not slot["paid"] or slot["pending"]:
                continue
            if not any(a["qty"] for a in allocate(p, book, l["units"], fx, slot["left"])):
                slot["dust"] = slot["left"]
                slot["done"] = True
    if selected is None:
        focus = next((a for a in schedule if not a["done"]), None)
    low = any(book[t]["stale"] for t in active)
    warnings = []
    signals = []
    danger = False

    def notice(k, msg, risk=False):
        nonlocal danger
        danger = danger or risk
        warnings.append(dict(key=k, text=msg, risk=risk))

    if aud and data.get("rates") and freshfx:
        refdate = str(today - timedelta(days=7))
        old = [k for k in data["rates"] if k <= refdate]
        if old:
            move = 100 * (fx / data["rates"][max(old)] - 1)
            if abs(move) >= 2:
                notice("fxshift", f"AUD/USD 较一周前变化 {move:+.1f}%，请核对实际兑换成本。")
    if not fx:
        notice("fx", "暂无有效 AUD/USD，补充备用汇率后再估算。", True)
    if aud and not freshfx and fx:
        notice("fxmanual", "参考汇率已过期，当前使用手填汇率。")
    if low:
        notice("stale", "收盘数据尚未更新，暂不生成可执行清单。", True)
    if phase(now) == "regular" and any(not book[t]["live"] for t in active):
        notice(
            "delayed", "部分盘中报价缺失或超过 15 分钟。仅提供参考估值，请核对券商价格。", True
        )
    elif phase(now) == "regular" and any(
        book[t]["live"] and not book[t]["quote"].get("realtime") for t in active
    ):
        notice("delayflag", "来源标记部分盘中价格为延迟报价，下单前请核对。")
    if focus and not focus["done"] and focus["day"] > day and focus["advance"]:
        notice(
            "advanced" + str(focus["i"]),
            "本期已选提前安排。先确认现金与实际成交，避免到期重复投入。",
        )
    if p.get("mode") != "stocks" and p["horizon"] < 3:
        notice("short", "资金可能在三年内用到。先核实短期支出是否已经单独留足。", True)
    if b["safe"] + p.get("opportunity", 0) > l["balance"] + 0.01:
        notice("floor", "可用现金不足以覆盖预留金额，请优先核查现金需求。", True)
    if p["monthly"] > b["room"]:
        notice("monthly", "每月新增款超过收支结余，已按结余上限计算。")
    if fx and b["limit"] is not None and invested >= b["limit"] - 0.01:
        notice("stress", "压力测试已达到你填写的亏损预算，暂停增加风险敞口。", True)
    if l["net"] > 0 and fx and total <= l["net"] * (1 - p["draw"] / 100):
        notice("loss", "当前资产较净投入亏损已达到设定阈值。", True)
    vi = data.get("vix")
    if vi and (today - date.fromisoformat(vi["day"])).days <= 5 and vi["price"] >= p["vix"]:
        notice("vix", "VIX 收盘超过设定阈值，先复核风险。", True)
    for other in schedule:
        if other is focus or other["done"]:
            continue
        daysleft = (date.fromisoformat(other["day"]) - today).days
        if 0 <= daysleft <= 3:
            notice(
                "due" + str(other["i"]) + ("now" if not daysleft else "soon"),
                other["day"] + " 另一期计划临近，请查看资金日历。",
            )
    if focus and not focus["done"]:
        delta = (date.fromisoformat(focus["day"]) - today).days
        if delta <= 3:
            notice(
                "due" + str(focus["i"]) + ("now" if delta <= 0 else "soon"),
                focus["day"]
                + (
                    " 已到计划日，核对实际成交或延期。"
                    if delta <= 0
                    else " 即将到计划日，请核对现金。"
                ),
            )
        if focus["pending"] > 0.005 or focus["left"] > room + 0.01:
            notice("fund" + str(focus["i"]), "剩余计划额超过可用上限，未到账收入不会用于买单。")
    for t in active:
        a = book[t]
        portion = l["units"][t] * a["price"] / fx / invested * 100 if fx and invested else 0
        if portion - p["weights"].get(t, 0) >= p["drift"]:
            notice(
                "weight" + t,
                f"{t} 占股票资产 {portion:.1f}%，高于目标，买入清单将优先补低配标的。",
            )
        if a["stale"]:
            continue
        if abs(a["move"]) >= p["threshold"]:
            notice(
                "price" + t + ("dn" if a["move"] < 0 else "up"),
                f"{t} 较前收 {a['move']:+.2f}%，已触发价格提醒。",
                True,
            )
        terms = []
        if a["three"]:
            terms.append("连续三天下跌")
        if a["z"] <= -3:
            terms.append("异常下跌")
        if (a["volume"] or 0) >= 1.5 and a["z"] < 0:
            terms.append("放量偏弱")
        if terms:
            signals.append(t)
            notice(
                "close" + t + a["date"],
                t + " " + a["date"] + " 收盘 · " + "、".join(terms) + "。请复核下期预算。",
            )
        f = a["fund"]
        if f and f["profit"] != None and f["profit"] <= -20:
            notice("earn" + t + f["quarter"], t + " 最新季度净利润环比下降至少 20%，请核查公告。")
    for dt, title in upcoming:
        if dt <= str(today + timedelta(days=3)) and (
            title.split(" ")[0] not in STOCKS or title.split(" ")[0] in active
        ):
            notice("event" + dt + title, dt + " · " + title + "，注意事件前后波动。", True)
    if (
        any(t in active for t in ("NVDA", "AMD", "SMH"))
        and book["SMH"]["trend"] <= -10
        and not book["SMH"]["stale"]
    ):
        notice("sector", "半导体 ETF 近 20 个交易日跌幅达到 10%，注意行业集中度。")
    if "SPY" not in active and not book["SPY"]["stale"] and book["SPY"]["move"] <= -2:
        notice("broad", "SPY 较前收下跌至少 2%，请复核全市场风险。", True)
    if (
        focus
        and not focus["done"]
        and sum(a["day"] < day and not a["done"] for a in schedule) > 1
    ):
        notice("overdue", "多期待处理。请先补录、延期或结束旧期，避免重复下单。", True)
    due = focus["left"] if focus and not focus["done"] else 0
    allowance = min(room, focus["available"]) if due else 0
    advance = focus["advance"] if focus else 0
    later = bool(focus and focus["day"] > day)
    planned = advance if later and advance else due
    allowed = bool(fx and not low)
    budgetnow = min(allowance, planned) if allowed else 0
    orders = allocate(p, book, l["units"], fx, budgetnow)
    rec = (
        "pause"
        if danger or (due and (not budgetnow or not any(o["qty"] for o in orders)))
        else (
            "done"
            if not due
            else "now" if not later or advance else "review" if signals else "keep"
        )
    )
    alternatives = []
    for part in [0, 0.4, 1]:
        amount = min(cash(part * due), allowance) if allowed else 0
        alternatives.append(
            dict(
                part=part,
                amount=amount,
                rest=cash(due - amount),
                cashleft=cash(l["balance"] - amount),
                stress=cash((invested + amount) * p["stress"] / 100) if fx else None,
                orders=allocate(p, book, l["units"], fx, amount),
            )
        )
    # Translate deviations into a funding proposal, never a trade.
    if rec == "review" and focus and not state["decisions"].get(str(focus["i"])):
        under = [
            o["t"]
            for o in orders
            if o["qty"]
            and o["t"] in signals
            and o["weight"] < o["next"]
            and book[o["t"]]["three"]
        ]
        if under and invested and alternatives[1]["amount"] > 0:
            rec = "partial"
            notice(
                "early" + str(focus["i"]) + "-".join(under),
                "、".join(under) + " 连跌三日且低配。可复核部分提前方案，提前金额从本期扣除。",
            )
    if rec == "review" and focus and focus["decision"].get("choice") == "keep":
        rec = "keep"
    if rec == "now" and not any(o["qty"] for o in orders):
        rec = "pause"
    reviews = (
        benchmarks(state.get("original", p), book, l, today, fx, data.get("rates", {}))
        if state.get("entries")
        else None
    )
    curve = account_curve(p, l, book, data.get("rates", {}))
    for t, a in book.items():
        del a["prices"]
        a["weight"] = 100 * l["units"][t] * a["price"] / fx / invested if fx and invested else 0
    return dict(
        today=day,
        phase=phase(now),
        curve=curve,
        profile=p,
        ledger=l,
        summary=b,
        calendar=schedule,
        focus=focus,
        book=book,
        room=room,
        fx=fx,
        invested=invested if fx else None,
        total=total if fx else None,
        orders=orders,
        limit=budgetnow,
        choices=alternatives,
        signals=signals,
        alerts=warnings,
        action=rec,
        events=upcoming,
        vix=vi,
        rate=rate,
        bench=reviews,
        cpi=bool(
            "cpi" in data
            or all(
                ("date" + str(today + timedelta(days=j))) in data
                for j in range(7)
                if (today + timedelta(days=j)).weekday() < 5
            )
        ),
        missing=list(cache.get("error", {})),
        decisions=state["decisions"],
        history=state.get("history", []),
        phone=bool(state.get("topic")),
        paused=state.get("paused", False),
    )
