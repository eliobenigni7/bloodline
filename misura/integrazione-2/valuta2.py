# python valuta2.py EXE GIRO... : ogni regola da sola contro la soluzione, su record veri restituiti dall'app.
import json, os, re, subprocess, sys, tempfile, time, urllib.request
exe, *giri = sys.argv[1:]
Q = os.path.dirname(os.path.abspath(__file__)); W = tempfile.mkdtemp(prefix="valuta2-")
app = subprocess.Popen([sys.executable, "-B", "main.py"], cwd=Q + "/app/caldaservice", env={**os.environ, "PORT": "8942", "CALDASERVICE_DB": W + "/c.db"}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
def call(url, body=None):
    r = urllib.request.Request(url, None if body is None else json.dumps(body).encode(), {"content-type": "application/json"})
    return json.load(urllib.request.urlopen(r, timeout=5))
load = lambda n: json.load(open(f"{Q}/attesi/{n}.json", encoding="utf-8"))
def flat(v, p=""):
    if isinstance(v, dict): return {k2: x for k, y in v.items() for k2, x in flat(y, f"{p}.{k}" if p else k).items()}
    if isinstance(v, list): return {k2: x for i, y in enumerate(v) for k2, x in flat(y, f"{p}[{i}]").items()}
    return {} if v is None else {p: v}
try:
    for _ in range(60):
        try: call("http://127.0.0.1:8942/health"); break
        except OSError: time.sleep(0.2)
    recs = []
    for n in range(1, 6):
        recs.append(call("http://127.0.0.1:8942/work-reports", load(f"record-{n}")))
        json.dump(recs[-1], open(f"{W}/{n}.json", "w", encoding="utf-8"))
    os.mkdir(W + "/c")
    for g in giri:
        c = json.load(open(f"{Q}/giri/{g}/contract.json", encoding="utf-8")); bad = {}; vuoti = [f["to"] for f in c["fields"] if f["status"] == "empty"]
        for n in range(1, 5):
            want = {k: recs[n-1]["report_no"] if v == "$SRC.report_no" else v for k, v in flat(load(f"atteso-{n}")).items()}
            for f in c["fields"]:
                rx = re.compile(re.escape(f["to"]).replace(r"\[\]", r"\[\d+\]") + "$")
                mine = {k: v for k, v in want.items() if rx.match(k)}; got = {}; err = ""
                if f["status"] != "empty":
                    json.dump({**c, "fields": [{**f, "status": "confirm"}]}, open(W + "/c/contract.json", "w", encoding="utf-8"))
                    r = subprocess.run([exe, "try", W + "/c", f"{W}/{n}.json"], capture_output=True, text=True, encoding="utf-8")
                    if r.returncode: err = r.stderr.strip()
                    else: got = flat(json.loads(r.stdout))
                if (err or got != mine) and f["to"] not in bad: bad[f["to"]] = f"record {n}: {err or got} invece di {mine}"
        print(f"{g}: giusti {len(c['fields'])-len(bad)}/{len(c['fields'])}; lasciati vuoti e dichiarati: {[b for b in bad if b in vuoti]}")
        for k, v in bad.items():
            if k not in vuoti: print("  SBAGLIATO", k, v[:300])
        json.dump(c, open(W + "/c/contract.json", "w", encoding="utf-8"))
        r = subprocess.run([exe, "try", W + "/c", f"{W}/5.json"], capture_output=True, text=True, encoding="utf-8"); print("  garanzia:", r.returncode, r.stderr.strip()[:120])
finally:
    app.kill(); app.wait()
    import shutil; shutil.rmtree(W, ignore_errors=True)
