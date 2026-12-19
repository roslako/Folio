"""Local Folio monitor. A user-visible process, with no login item or server."""

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
import json, time, fcntl, subprocess, sys, signal
import update_market as market
from update_market import DATA, ROOT, write

NY = ZoneInfo("America/New_York")
BEAT = ROOT / "dist" / "status.js"
STATE = DATA / "monitor.json"


def due_day(now):
    day = now.date() - timedelta(days=int((now.hour, now.minute) < (18, 15)))
    while day.weekday() > 4:
        day -= timedelta(days=1)
    return day


def state_write(state):
    write(STATE, json.dumps(state).encode())


def beat(snapshot, running=True, error=False):
    row = dict(
        at=int(time.time() * 1000),
        asOf=snapshot["asOf"],
        retrieved=snapshot["retrieved"],
        running=running,
        error=error,
    )
    write(
        BEAT, ("window.folioHeartbeat?.(" + json.dumps(row, ensure_ascii=True) + ");\n").encode()
    )


def notify(title, body):
    # Data is passed as arguments, never interpolated into AppleScript.
    script = (
        "on run argv\n display notification (item 2 of argv) with title (item 1 of argv)\nend run"
    )
    subprocess.run(["/usr/bin/osascript", "-e", script, title, body], check=True, timeout=12)


def announce(snapshot, state, send):
    day = snapshot["asOf"]
    previous = state.get("notified", "")
    if previous >= day:
        return
    alerts = [s for s in snapshot["anomalies"] if s["day"] == day]
    if alerts:
        msg = " · ".join(f"{s['symbol']} {s['move']:+.2f}%" for s in alerts)
        send("Folio · " + day + " 美股收盘异动", msg)
        print(msg, flush=True)
    state["notified"] = day


def poll(snapshot, state, now, refresh=market.refresh, send=notify):
    day = due_day(now)
    # One successful run per US weekday. A holiday can legitimately return
    # the previous close. Recheck such days after a delay in case of late data.
    if state.get("checked") != str(day) or (
        snapshot["asOf"] < str(day) and now.timestamp() - state.get("last", 0) > 10800
    ):
        if snapshot["asOf"] < str(day):
            snapshot = refresh(day)
        state.update(checked=str(day), last=now.timestamp())
    announce(snapshot, state, send)
    return snapshot


def main():
    if json.loads((DATA / "market.json").read_bytes()).get("synthetic"):
        sys.exit("Run python3 update_market.py before starting monitoring.")
    guard = (DATA / ".monitor.lock").open("a")
    try:
        fcntl.flock(guard, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print("Folio 已在运行。")
        subprocess.run(["/usr/bin/open", str(ROOT / "dist" / "index.html")])
        return
    snapshot = json.loads((DATA / "market.json").read_bytes())
    state = json.loads(STATE.read_bytes()) if STATE.exists() else {}
    failed = False
    signal.signal(signal.SIGTERM, lambda *a: sys.exit(0))
    print(
        "Folio · 保持窗口开启可自动更新，按 Control + C 停止。纽约时间 18:15 后检查交易日收盘价。",
        flush=True,
    )
    beat(snapshot)
    subprocess.run(["/usr/bin/open", str(ROOT / "dist" / "index.html")])
    try:
        retry = 0
        while True:
            if time.time() >= retry:
                try:
                    snapshot = json.loads((DATA / "market.json").read_bytes())
                    snapshot = poll(snapshot, state, datetime.now(NY))
                    state_write(state)
                    if failed:
                        print("已恢复", snapshot["asOf"], flush=True)
                    failed = False
                except Exception as e:
                    print("更新或通知失败，15 分钟后重试", str(e)[:160], flush=True)
                    if not failed:
                        try:
                            notify(
                                "Folio · 需要检查",
                                "更新或通知失败。请查看监测窗口及页面数据日期。",
                            )
                        except Exception:
                            pass
                    failed = True
                    retry = time.time() + 900
            beat(snapshot, error=failed)
            time.sleep(60)
    except KeyboardInterrupt:
        print("已停止监测。")
    finally:
        beat(snapshot, running=False)


if __name__ == "__main__":
    main()
