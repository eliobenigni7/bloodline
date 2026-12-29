"""Runs `connect A B` on each pair of a key as a person would: types the word, picks the right record if it's shown, presses Enter to the rest.
Prints at which place each record was shown (0: not at all), the endpoint proposed and the places to send from. Writes nothing into the apps.
usage: records.py BLOODLINE_EXE APPS_FOLDER KEY_JSON... [-v]"""
import json, pathlib, re, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2]/"tests"))
from talk import talk
exe, apps = map(lambda p: pathlib.Path(p).resolve(), sys.argv[1:3])
def lists(a, b, *said):
    out = subprocess.run([exe, "connect", apps/a, apps/b, "/nowhere/new"], input="".join(s+"\n" for s in said), capture_output=True, text=True, timeout=100).stdout
    return [re.findall(r"^  \d  (\S+)  (\S+)$", p, re.M) for p in re.split(r"^(?=What )|(?<=>) (?=\n)|look for >", out, flags=re.M) if re.search(r"^  (1  |nothing found)", p, re.M)]
rank = lambda shown, e: next((i+1 for i,(n,f) in enumerate(shown) if n == e["type"].replace("Mutation.","") and (f == e["file"] or f.endswith("...") and e["file"].startswith(f[:-3]))), 0)
torank = lambda shown, p: rank(shown, p["to"]) or next((i+1 for i,(n,f) in enumerate(shown) if n == p["endpoint"]), 0)
def one(p):
    a, b = p["from"], p["to"]
    first, second = p["word_from"], p["word_to"]
    L = lists(a["app"], b["app"], first); r1 = rank(L[1], a) if len(L) > 1 else 0
    res = {"name": p["name"], "from_rank": r1, "from_shown": L[1][:6] if len(L)>1 else []}
    if not r1:
        first = a["type"]; L = lists(a["app"], b["app"], first); r1 = rank(L[1], a) if len(L) > 1 else 0
        res["from_rank_by_type_name"] = r1
        if not r1: return res
    M = lists(a["app"], b["app"], first, str(r1), second)
    res["to_at_once"] = torank(M[2], p) if len(M)>2 else 0
    res["to_word"] = torank(M[3], p) if len(M)>3 else 0
    res["to_shown"] = M[3][:6] if len(M)>3 else M[2:][:1]
    if not res["to_word"]: return res
    q = iter([first, str(r1), second, str(res["to_word"])])
    def ans(question):
        s = next(q, None); last = question.strip().splitlines()[-1]
        if s is not None: return s
        if "Write them?" in last: return "n"
        if last.endswith("is >"): return "acme"
        if "Which endpoint" in last and "Enter for" not in last: res["no_way"] = True; return "POST /unknown"
        if "Which endpoint" in last or "answer GraphQL" in last: res["way"] = last[-160:]
        return ""
    with tempfile.TemporaryDirectory() as d: out = talk([exe, "connect", apps/a["app"], apps/b["app"], d+"/x", "--url", "http://localhost:1"], ans)
    res["asked"] = len(re.findall(r", required$", out, re.M)) + len(re.findall(r"becomes\?", out))
    res["sites"] = re.findall(r"^  (\d  \S+:\d+)  ", out, re.M) or re.findall(r"^  (\S+)$(?:\n    .*)*?\n    (\d+) \+ .*loodline\(", out, re.M)
    res["tail"] = out[-1500:]
    return res
for k in [a for a in sys.argv[3:] if a != "-v"]:
    ps = json.load(open(k))["integrations"]
    for p, r in zip(ps, ThreadPoolExecutor(4).map(one, ps)):
        print("##", r.pop("name")); print("  want", p["from"]["type"], "->", p["to"]["type"], "|", p["endpoint"], "|", p["saved_at"][:3])
        t = r.pop("tail", ""); [print("  ", a, b) for a, b in r.items()]
        if "-v" in sys.argv: print(t)
