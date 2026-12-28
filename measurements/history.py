"""Replays a year of the four apps through `bloodline check`, with contracts that use every value of a type: the hardest case for false alarms.
APPS_FOLDER holds the apps as they were, as MONTHS_AGO/APP. Prints every break and doubt, to be looked up by hand.
usage: history.py BLOODLINE_EXE APPS_FOLDER KEY_JSON"""
import collections, json, os, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
exe, apps, key = sys.argv[1:4]
items = json.load(open(key, encoding="utf-8"))["integrations"]
# Each type at the end where it's used: what a source loses and what a destination asks for aren't the same.
types = sorted({(end, i[end]["app"], i[end]["file"], i[end]["type"]) for i in items for end in ("from", "to")})
months = {"novu": [12, 6, 0]}
run = lambda *a: subprocess.run([exe, *a], capture_output=True, text=True, encoding="utf-8", timeout=100)
def replay(job):
    (end, app, file, name), (then, now) = job
    spec, old, new = f"{file}:{name}", f"{apps}/{then}/{app}", f"{apps}/{now}/{app}"
    if not (os.path.isdir(old) and os.path.isdir(new)): sys.exit(f"missing {old} or {new}")
    with tempfile.TemporaryDirectory() as d:
        r = run("make", f"{d}/x", old, spec, old, spec)
        if r.returncode: return job, 0, ["the type isn't there yet"]
        path = f"{d}/x/contract.json"
        c = json.load(open(path, encoding="utf-8"))
        for f in c["fields"]: f.update({"from": [f["to"]], "steps": [], "status": "ok"})
        json.dump(c, open(path, "w", encoding="utf-8"))
        r = run("check", f"{d}/x", f"--{end}", new)
        return job, len(c["fields"]), (r.stdout + r.stderr).splitlines()
jobs = [(t, p) for t in types for m in [months.get(t[1], [12, 9, 6, 3, 0])] for p in zip(m, m[1:])]
total = collections.Counter()
for ((end, app, _, name), (then, now)), values, lines in ThreadPoolExecutor(4).map(replay, jobs):
    told = [l for l in lines if l[:2] in ("! ", "? ")]
    total.update(comparisons=bool(values), values=values, breaks=sum(l[0] == "!" for l in told), doubts=sum(l[0] == "?" for l in told))
    if told or not values: print(f"{app} {name} ({end}), {then} to {now} months ago", *(told or lines), sep="\n  ")
print("TOTAL", dict(total))
