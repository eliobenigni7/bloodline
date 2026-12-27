"""Confronta le proposte di Bloodline con la soluzione. Stampa solo totali, salvo --dettagli.
Un campo facoltativo ("facoltativo:" nella nota) è giusto anche se lasciato vuoto; resta fuori da con_origine/primo/tra5.
uso: misura.py BLOODLINE_EXE CARTELLA_APP VERITA_JSON [--dettagli] [--agente]"""
import json, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
bare = lambda p: p.removesuffix("[]")  # una lista di valori semplici vale con o senza []
exe, apps, key = sys.argv[1:4]
detail = "--dettagli" in sys.argv
agent = ["--agent"] if "--agente" in sys.argv else []
def connect(it):
    a, b = it["da"], it["a"]
    cmd = [exe, "connect", f"{apps}/{a['app']}", f"{a['file']}:{a['tipo']}", f"{apps}/{b['app']}", f"{b['file']}:{b['tipo']}", "--json"] + agent
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", timeout=560 if agent else 100)
tot = dict.fromkeys(["campi", "letti", "con_origine", "primo", "tra5", "sicuri", "sicuri_giusti", "senza_origine", "vuoti_giusti", "vuoti_sicuri_sbagliati", "facoltativi", "facoltativi_giusti"], 0)
items = json.load(open(key, encoding="utf-8"))["integrazioni"]
for it, r in zip(items, ThreadPoolExecutor(4).map(connect, items)):
    a, b = it["da"], it["a"]
    links = {bare(l["to"]): l for l in json.loads(r.stdout)} if r.returncode == 0 else {}
    t = dict.fromkeys(tot, 0)
    t["campi"] = len(it["campi"])
    for path, want in it["campi"].items():
        want["da"] = [bare(d) for d in want["da"]]
        l = links.get(bare(path))
        got = [bare(g["from"]) for g in l["guesses"]] if l else []
        sure = bool(l) and l["verdict"].endswith("Sure")
        ok = bool(got) and got[0] in want["da"]
        t["letti"] += bool(l)
        t["sicuri"] += sure
        t["sicuri_giusti"] += sure and ok
        optional = want.get("nota", "").lower().startswith("facoltativo") and bool(want["da"])
        if optional:
            t["facoltativi"] += 1
            t["facoltativi_giusti"] += ok or (bool(l) and not got)
        elif want["da"]:
            t["con_origine"] += 1
            t["primo"] += ok
            t["tra5"] += any(g in want["da"] for g in got)
        else:
            t["senza_origine"] += 1
            t["vuoti_giusti"] += bool(l) and not got
            t["vuoti_sicuri_sbagliati"] += sure
        if detail and (not l or (want["da"] and not ok) or (sure and not ok)):
            print(f"  {path}: atteso {want['da']}, proposto {got[:3]} {l['verdict'] if l else 'NON LETTO'}")
    for k in tot: tot[k] += t[k]
    extra = len(set(links) - set(map(bare, it["campi"])))
    print(f"{a['app']} -> {b['app']}: {t} | foglie extra {extra} | {r.stderr.strip()[:150]}")
print("TOTALE", tot)
