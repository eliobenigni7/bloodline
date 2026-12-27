import json, os, shutil, subprocess, sys, tempfile, time, urllib.request
exe, sender = sys.argv[1:]; Q = os.path.dirname(os.path.abspath(__file__)); W = tempfile.mkdtemp(prefix="end-to-end-")
shutil.copytree(Q + "/app/caldaservice", W + "/src", ignore=shutil.ignore_patterns("__pycache__", "*.db")); shutil.copy(sender, W + "/src/")
m = open(W + "/src/main.py", encoding="utf-8").read()
m = m.replace("import store\n", "import store\nfrom send_to_bloodline import send_to_bloodline\nfrom datetime import timedelta\nfrom decimal import ROUND_HALF_UP, Decimal\nfrom zoneinfo import ZoneInfo\n")
m = m.replace("    on_report_completed(report)\n    return report\n", '''    on_report_completed(report)
    send_to_bloodline({**report.model_dump(mode="json"), **for_invoicing(report)}, str(report.id))
    return report


def for_invoicing(r):
    whole = lambda x: int(Decimal(x).quantize(Decimal(1), ROUND_HALF_UP))
    cents = lambda x: whole(Decimal(str(x or 0)) * 100)
    minutes = int((r.finished_at - r.started_at).total_seconds()) // 60 - r.break_minutes
    total = whole(Decimal(minutes * cents(r.labour_rate)) / 60) + cents(r.callout_fee)
    for p in r.parts:
        total += whole(Decimal(str(p.qty)) * cents(p.list_price) * (100 - cents(p.discount)) / 100)
    day = r.finished_at.astimezone(ZoneInfo("Europe/Rome")).date()
    return {"pay_by": str(day + timedelta(r.payment_days)), "worked_minutes": minutes, "taxable_cents": total}
''')
open(W + "/src/main.py", "w", encoding="utf-8").write(m)
c = json.load(open(Q + "/runs/g1/contract.json", encoding="utf-8"))
for f in c["fields"]:
    if f["status"] == "confirm": f["status"] = "ok"
    for to, k in (("payBy", "pay_by"), ("labour.minutes", "worked_minutes"), ("taxableCents", "taxable_cents")):
        if f["to"] == to: f.update(status="ok", **{"from": [k]})
os.mkdir(W + "/i"); json.dump(c, open(W + "/i/contract.json", "w", encoding="utf-8"))
N = subprocess.DEVNULL; P = []
def start(a, cwd, **e): P.append(subprocess.Popen(a, cwd=cwd, env={**os.environ, **e}, stdout=N, stderr=N)); return P[-1]
def call(url, body=None):
    return json.load(urllib.request.urlopen(urllib.request.Request(url, None if body is None else json.dumps(body).encode(), {"content-type": "application/json"}), timeout=5))
def until(test):
    for _ in range(150):
        try:
            v = test()
            if v: return v
        except OSError: pass
        time.sleep(0.1)
    raise SystemExit("never happened")
load = lambda n: json.load(open(f"{Q}/expected/{n}.json", encoding="utf-8"))
try:
    start([sys.executable, "-B", "main.py"], W + "/src", PORT="8002", CALDASERVICE_DB=W + "/c.db"); start(["node", "--no-warnings", "src/server.ts"], Q + "/app/fatturaufficio", PORT="3002", FATTURAUFFICIO_DB=W + "/f.db")
    until(lambda: call("http://127.0.0.1:8002/health")); until(lambda: call("http://127.0.0.1:3002/health"))
    nos = [call("http://127.0.0.1:8002/work-reports", load(f"record-{n}"))["report_no"] for n in range(1, 6)]   # Bloodline is still off
    start([exe, "run", W + "/i"], W)
    s = until(lambda: (lambda v: v if json.dumps(v).count('"sent"') + json.dumps(v).count('"failed"') >= 5 and "pending\": 0" in json.dumps(v) else None)(call("http://127.0.0.1:8787/status")))
    got = call("http://127.0.0.1:3002/invoice-drafts"); got = got if isinstance(got, list) else next(v for v in got.values() if isinstance(v, list))
    for n in range(1, 5):
        want = load(f"draft-{n}"); want["supportingDoc"] = nos[n-1]
        mine = [g for g in got if (g.get("supportingDoc") or g.get("draft", {}).get("supportingDoc")) == nos[n-1]]
        assert len(mine) == 1, (n, len(mine), s)
        g = mine[0].get("draft", mine[0]); assert {k: g.get(k) for k in want} == want, (g, want)
    assert len(got) == 4; print("4 reports -> 4 invoice drafts, identical to the expected ones; warranty not sent; Bloodline was off when they were filed")
finally:
    for p in P: p.kill(); p.wait()
    shutil.rmtree(W, ignore_errors=True)
