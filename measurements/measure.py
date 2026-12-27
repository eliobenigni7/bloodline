"""Compares Bloodline's proposals with the answer key. Prints totals only, unless --details is given.
An optional field ("optional:" in its note) is right even when it's left empty; it isn't counted in with_source/first/top5.
usage: measure.py BLOODLINE_EXE APPS_FOLDER KEY_JSON [--details] [--agent]"""
import json, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
bare = lambda p: p.removesuffix("[]")  # a list of plain values counts with or without []
exe, apps, key = sys.argv[1:4]
detail = "--details" in sys.argv
agent = ["--agent"] if "--agent" in sys.argv else []
def connect(it):
    a, b = it["from"], it["to"]
    cmd = [exe, "connect", f"{apps}/{a['app']}", f"{a['file']}:{a['type']}", f"{apps}/{b['app']}", f"{b['file']}:{b['type']}", "--json"] + agent
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", timeout=560 if agent else 100)
tot = dict.fromkeys(["fields", "read", "with_source", "first", "top5", "sure", "sure_right", "no_source", "empty_right", "empty_sure_wrong", "optional", "optional_right"], 0)
items = json.load(open(key, encoding="utf-8"))["integrations"]
for it, r in zip(items, ThreadPoolExecutor(4).map(connect, items)):
    a, b = it["from"], it["to"]
    links = {bare(l["to"]): l for l in json.loads(r.stdout)} if r.returncode == 0 else {}
    t = dict.fromkeys(tot, 0)
    t["fields"] = len(it["fields"])
    for path, want in it["fields"].items():
        want["from"] = [bare(d) for d in want["from"]]
        l = links.get(bare(path))
        got = [bare(g["from"]) for g in l["guesses"]] if l else []
        sure = bool(l) and l["verdict"].endswith("Sure")
        ok = bool(got) and got[0] in want["from"]
        t["read"] += bool(l)
        t["sure"] += sure
        t["sure_right"] += sure and ok
        optional = want.get("note", "").lower().startswith("optional") and bool(want["from"])
        if optional:
            t["optional"] += 1
            t["optional_right"] += ok or (bool(l) and not got)
        elif want["from"]:
            t["with_source"] += 1
            t["first"] += ok
            t["top5"] += any(g in want["from"] for g in got)
        else:
            t["no_source"] += 1
            t["empty_right"] += bool(l) and not got
            t["empty_sure_wrong"] += sure
        if detail and (not l or (want["from"] and not ok) or (sure and not ok)):
            print(f"  {path}: expected {want['from']}, proposed {got[:3]} {l['verdict'] if l else 'NOT READ'}")
    for k in tot: tot[k] += t[k]
    extra = len(set(links) - set(map(bare, it["fields"])))
    print(f"{a['app']} -> {b['app']}: {t} | extra leaves {extra} | {r.stderr.strip()[:150]}")
print("TOTAL", tot)
