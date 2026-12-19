"""Folio personal service. One browser origin on IPv4 loopback only."""

import json, threading, webbrowser, sys, os, subprocess, secrets, re, time, copy, traceback
from datetime import datetime, date, timedelta, timezone
from urllib.parse import urlsplit, parse_qs
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path
import plan_market as market
from plan import market_charts, prepare_view, demo, validate, require, diary, NY, session
from update_market import write
from monitor import notify

PORT = int(os.environ.get("FOLIO_PORT", "18764"))
HOST = f"127.0.0.1:{PORT}"
ORIGIN = "http://" + HOST
URL = ORIGIN + "/#plan"
BASE = market.DIR
STATE = BASE / "plan.json"
LOCK = threading.RLock()
WAKEN = threading.Event()
feed = market.load()
status = {"checking": False, "poll": None, "notifyError": "", "feedError": False}


def now():
    return datetime.now(NY)


def default(profile):
    return {
        "profile": profile,
        "original": profile,
        "entries": [],
        "decisions": {},
        "history": [],
        "rev": 0,
        "sent": {},
        "paused": False,
    }


def state(example):
    if example:
        return copy.deepcopy(samples)
    if not STATE.exists():
        return None
    return json.loads(STATE.read_text())


def store(s, example):
    global samples
    if example:
        samples = copy.deepcopy(s)
    else:
        BASE.mkdir(parents=True, exist_ok=True, mode=0o700)
        write(STATE, json.dumps(s, ensure_ascii=False, allow_nan=False).encode())


def view(s, example, selected=None):
    data = prepare_view(s, feed, now(), selected)
    data["started"] = bool(s["entries"] or s["decisions"])
    return dict(
        data,
        rev=s["rev"],
        demo=example,
        exists=STATE.exists(),
        status=status.copy(),
        stamp=now().strftime("%m-%d %H:%M"),
        backup=bool(s.get("topic")),
    )


def message(s, msg):
    s["history"] = [{"at": now().isoformat(timespec="minutes"), "text": msg}] + s.get(
        "history", []
    )[:199]


def change(op, body, example):
    today = now().date()
    s = state(example)
    rev = s["rev"] if s else 0
    require(body.get("rev") == rev, "另一个窗口更新了计划，请刷新后再操作。")
    payload = body.get("data") or {}
    if op == "preview" or op == "save":
        pp = payload
        validate(pp, today, not s)
        if (
            s
            and pp.get("mode") == "stocks"
            and s["profile"].get("mode") == "stocks"
            and not s["entries"]
            and not s["decisions"]
        ):
            # An unstarted plan is still editable, including its initial amount.
            s["original"] = pp
            s["profile"] = pp
            s["decisions"] = {}
        elif s:
            old = s["profile"]
            require(pp.get("mode") == old.get("mode"), "不能更改已有计划的类型。")
            require(
                pp["currency"] == old["currency"]
                and pp["start"] == old["start"]
                and pp["capital"] == old["capital"],
                "不能更改账簿起点、初始资金或记账币种。请用出入金调整。",
            )
            if s["entries"] or s["decisions"]:
                require(
                    pp["periods"] == old["periods"] and pp["first"] == old["first"],
                    "已有记录，不能修改原定期数或首投比例。",
                )
            s["profile"] = pp
        else:
            s = default(pp)
        if op == "preview":
            return view(s, example)
        message(s, "计划已保存 · " + pp["currency"])
    elif op == "resetDemo" and example:
        s = default(demo(today))
    else:
        require(bool(s), "请先创建个人计划")
        if op == "entry":
            row = payload
            if row["kind"] == "buy" and row.get("slot", -1) != -1:
                v = view(s, example, row["slot"])
                focus = v.get("focus")
                require(
                    focus and not focus["done"] and focus["i"] == row["slot"],
                    "请选择仍有余额的期次，或选计划外成交。",
                )
            s["entries"].append(row)
            diary(s["profile"], s["entries"], today)
            message(s, row["day"] + " · 已记账 " + row["kind"] + " " + row.get("ticker", ""))
        elif op == "undo":
            require(len(s["entries"]) > 0, "没有可撤销的记录")
            x = s["entries"].pop()
            message(s, "撤销最后一条记录 · " + x["day"])
        elif op == "decision":
            i = payload["i"]
            v = view(s, example, i)
            f = v["focus"]
            require(f and f["i"] == i, "计划期次无效")
            name = payload["choice"]
            require(name in ("keep", "partial", "all", "done", "reopen", "later"), "未知操作")
            choice = dict(choice=name, done=name == "done", at=str(today))
            if name in ("partial", "all"):
                require(
                    f["day"] > str(today) and v["action"] != "pause" and not f["done"],
                    "当前不符合提前安排条件。",
                )
                amt = v["choices"][1 if name == "partial" else 2]["amount"]
                require(amt > 0, "没有可用金额")
                choice["advance"] = round(f["paid"] + amt, 2)
            if name == "later":
                new = str(session(date.fromisoformat(payload["date"])))
                require(
                    str(today) < new <= str(today + timedelta(days=366)), "延期日期需在未来一年内"
                )
                choice["later"] = new
            s["decisions"][str(i)] = choice
            text = {
                "keep": "维持原计划",
                "partial": "安排部分提前",
                "all": "安排提前",
                "done": "结束本期",
                "reopen": "重新开启",
                "later": "推迟本期",
            }[name]
            message(
                s,
                f["day"]
                + " · "
                + text
                + " "
                + str(choice.get("advance", choice.get("later", "")))
                + " · 未生成交易",
            )
        elif op == "pause":
            s["paused"] = not s["paused"]
            message(s, "暂停通知" if s["paused"] else "恢复通知")
        elif op == "phone" and not example:
            topic = payload.get("topic", "")
            require(
                not topic or re.fullmatch("[A-Za-z0-9_-]{24,64}", topic),
                "手机主题请用 24–64 位随机英文、数字或下划线",
            )
            s["topic"] = topic
            message(s, "已启用手机提醒" if topic else "已关闭手机提醒")
        else:
            raise ValueError("不支持的操作")
    s["rev"] = rev + 1
    result = view(s, example, body.get("selected"))
    store(s, example)
    if not example:
        result["exists"] = True
        WAKEN.set()
    return result


def daily_book(payload=None):
    # Separate storage and revision so that household entries never touch trading.
    file = BASE / "household.json"
    book = json.loads(file.read_text()) if file.exists() else {"rev": 0, "items": []}
    if payload is None:
        return book
    require(payload.get("rev") == book["rev"], "收支在另一窗口更新了，请刷新后再操作。")
    item = payload.get("item", {})
    key = item.get("id")
    idx = next((i for i, v in enumerate(book["items"]) if v["id"] == key), None)
    if key is not None:
        require(idx is not None, "未找到这条记录。")
    if payload.get("remove") is True:
        require(idx is not None, "未找到这条记录。")
        book["items"].pop(idx)
    else:
        require(
            item.get("currency") in ("AUD", "USD") and item.get("kind") in ("income", "expense"),
            "请检查币种或类型。",
        )
        require(str(date.fromisoformat(item["day"])) == item["day"], "请填写正确日期。")
        require(
            type(item.get("cents")) is int and 0 < item["cents"] <= 10**12, "请输入有效金额。"
        )
        require(
            isinstance(item.get("category"), str) and 0 < len(item["category"].strip()) <= 40,
            "请输入简短的分类。",
        )
        require(
            isinstance(item.get("note"), str) and len(item["note"]) <= 180,
            "备注请控制在 180 字以内。",
        )
        row = {n: item[n] for n in ("day", "cents", "kind", "category", "note", "currency")}
        row["id"] = key or secrets.token_hex(10)
        if idx is None:
            book["items"].append(row)
        else:
            book["items"][idx] = row
    book["rev"] += 1
    BASE.mkdir(mode=0o700, parents=True, exist_ok=True)
    write(file, json.dumps(book, ensure_ascii=False).encode())
    return book


def notify_check():
    with LOCK:
        s = state(False)
        if not s or s.get("paused"):
            return
        v = view(s, False)
        day = v["today"]
        sent = s.get("sent", {})
        alerts = [n for n in v["alerts"] if sent.get(n["key"]) != day]
        if not alerts:
            return
        alerts.sort(key=lambda a: not a["risk"])
        keys = [n["key"] for n in alerts]
        msg = " · ".join(n["text"] for n in alerts[:2])
        if v["action"] == "pause":
            msg = "先复核，再决定是否按期投入。" + msg
        if len(alerts) > 2:
            msg += f"  另有 {len(alerts)-2} 条"
        topic = s.get("topic")
    errors = []
    try:
        notify("Folio · 请复核计划", msg)
    except Exception:
        errors.append("Mac 通知失败")
    # Opt-in only. Generic message, never send holdings, plan, dates, or amounts.
    if topic:
        try:
            import urllib.request

            req = urllib.request.Request(
                "https://ntfy.sh/" + topic,
                data=b"Folio: please review your plan on your Mac.",
                headers={"Cache": "no"},
            )
            with urllib.request.urlopen(req, timeout=10) as r:
                require(200 <= r.status < 300, "phone")
        except Exception:
            errors.append("手机推送失败")
    with LOCK:
        s = state(False)
        status["notifyError"] = " / ".join(errors)
        if not s:
            return
        s["sent"] = {
            **{k: d for k, d in s.get("sent", {}).items() if d == day},
            **dict.fromkeys(keys, day),
        }
        message(s, ("通知异常 · " if errors else "已请求提醒 · ") + msg)
        store(s, False)


def pulse():
    global feed

    def update(obj):
        global feed
        with LOCK:
            feed = copy.deepcopy(obj)

    while True:
        WAKEN.clear()
        started = time.monotonic()
        try:
            status["checking"] = True
            market.collect(copy.deepcopy(feed), save=update)
            status.update(
                checking=False, poll=now().isoformat(timespec="seconds"), feedError=False
            )
            notify_check()
        except Exception as ex:
            status.update(checking=False, feedError=True)
            print("检查失败，稍后重试", type(ex).__name__, flush=True)
        WAKEN.wait(max(5, 60 - (time.monotonic() - started)))


def calendarfile(v):
    items = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Folio//Plan//ZH", "CALSCALE:GREGORIAN"]
    for item in v["calendar"]:
        if item["done"]:
            continue
        day = date.fromisoformat(item["day"])
        dt = datetime(day.year, day.month, day.day, 10, tzinfo=NY)
        items.extend(
            [
                "BEGIN:VEVENT",
                "UID:folio-" + day.isoformat() + "-" + str(item["i"]) + "@localhost",
                "DTSTAMP:" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ"),
                "DTSTART:" + dt.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ"),
                "DURATION:PT15M",
                "SUMMARY:Folio - 复核计划",
                "BEGIN:VALARM",
                "TRIGGER:-PT12H",
                "ACTION:DISPLAY",
                "DESCRIPTION:Folio",
                "END:VALARM",
                "END:VEVENT",
            ]
        )
    return ("\r\n".join(items + ["END:VCALENDAR", ""])).encode()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, value, code=200, mime="application/json", file=None):
        body = value if isinstance(value, bytes) else json.dumps(value, allow_nan=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
        )
        if file:
            self.send_header("Content-Disposition", 'attachment; filename="' + file + '"')
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.handle_req(False)

    def do_POST(self):
        self.handle_req(True)

    def handle_req(self, post):
        loc = urlsplit(self.path)
        q = parse_qs(loc.query)
        ex = q.get("demo", ["0"])[0] == "1"
        if self.headers.get("Host") != HOST or self.headers.get("Origin", ORIGIN) != ORIGIN:
            return self.reply({}, 403)
        if not post and loc.path in ("/", "/index.html", "/status.js"):
            js = loc.path == "/status.js"
            return self.reply(
                (market.ROOT / "dist" / ("status.js" if js else "index.html")).read_bytes(),
                mime="text/javascript" if js else "text/html",
            )
        if loc.path == "/health" and not post:
            return self.reply({"service": "folio-personal-1"})
        if (
            self.headers.get("X-Folio") != "local"
            or self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin"
        ):
            return self.reply({}, 403)
        try:
            with LOCK:
                if loc.path == "/api/market" and not post:
                    return self.reply(market_charts(feed, now()))
                if loc.path == "/api/household":
                    if not post:
                        return self.reply(daily_book())
                    n = int(self.headers.get("Content-Length", "0"))
                    require(1 <= n <= 10000, "记录过长")
                    return self.reply(daily_book(json.loads(self.rfile.read(n))))
                s = state(ex)
                if not post:
                    if loc.path == "/api":
                        if not s:
                            return self.reply(
                                {"exists": False, "today": str(now().date()), "rev": 0}
                            )
                        i = q.get("slot", [None])[0]
                        return self.reply(view(s, ex, int(i) if i else None))
                    if loc.path == "/export" and s:
                        if "calendar" in q:
                            return self.reply(
                                calendarfile(view(s, ex)), mime="text/calendar", file="Folio.ics"
                            )
                        return self.reply(
                            {k: v for k, v in s.items() if k not in ["sent", "topic"]},
                            file="Folio-" + ("sample" if ex else "personal") + ".json",
                        )
                elif loc.path.startswith("/api/"):
                    n = int(self.headers.get("Content-Length", "0"))
                    require(1 <= n <= 100000, "请求大小不正确")
                    body = json.loads(self.rfile.read(n))
                    op = loc.path.split("/")[-1]
                    if op == "stop":
                        threading.Thread(target=self.server.shutdown, daemon=True).start()
                        return self.reply({"ok": True})
                    if op == "test":
                        try:
                            notify("Folio · 测试", "这是一条本机提醒测试。")
                        except Exception:
                            return self.reply(
                                {"error": "系统拒绝通知。请检查 macOS 通知权限。"}, 400
                            )
                        return self.reply({"ok": True})
                    if op == "refresh":
                        WAKEN.set()
                        return self.reply({"ok": True})
                    return self.reply(change(op, body, ex))
                self.reply({}, 404)
        except (
            ValueError,
            KeyError,
            TypeError,
            AttributeError,
            OverflowError,
            IndexError,
        ) as err:
            self.reply(
                {
                    "error": (
                        str(err)[:170] if type(err) == ValueError else "请检查输入字段与账簿。"
                    )
                },
                400,
            )
        except Exception:
            traceback.print_exc()
            self.reply({"error": "本机服务未完成操作，请检查窗口。"}, 500)


samples = default(demo(now().date()))
if __name__ == "__main__":
    from plan import HIST

    if HIST.get("synthetic"):
        sys.exit("Run python3 update_market.py before starting the personal service.")
    os.umask(0o077)
    try:
        server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        import http.client

        c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=2)
        c.request("GET", "/health")
        if json.loads(c.getresponse().read()).get("service") != "folio-personal-1":
            raise
        if "--silent" not in sys.argv:
            subprocess.run(["/usr/bin/open", URL])
        sys.exit()
    print("Folio · " + URL + "   保持窗口开启。Control + C 停止监测。", flush=True)
    if "--offline" not in sys.argv:
        threading.Thread(target=pulse, daemon=True).start()
    if "--silent" not in sys.argv:
        subprocess.run(["/usr/bin/open", URL])
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
