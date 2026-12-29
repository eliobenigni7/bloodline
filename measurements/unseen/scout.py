"""python scout.py BLOODLINE APPS KEY.json.. [--agent AI]: for each integration of the keys, what the AI proposes when it's told only the
integration's name, as a person would say it. Prints the endpoint and the types proposed beside those of the key. Costs money."""
import json
import os
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor

args = sys.argv[1:]
ai = "claude"
if "--agent" in args:
    i = args.index("--agent")
    ai = args[i + 1]
    del args[i : i + 2]
exe, apps, keys = args[0], args[1], args[2:]


def one(it):
    with tempfile.TemporaryDirectory() as home:
        run = subprocess.run(
            [exe, "connect", f"{apps}/{it['from']['app']}", f"{apps}/{it['to']['app']}", f"{home}/link", "--agent", ai],
            input=f"{it['name']}\nn\n", capture_output=True, text=True, env={**os.environ, "BLOODLINE_HOME": home},
        )
    said = run.stdout + run.stderr
    offer = re.search(r"\n(\S+) of \S+ becomes (\S+) of \S+?(?:, at (.*?)  \((.*?)\))?\.\n(.*)", said)
    cost = re.search(r"agent: ([\d.]+) USD, (\d+) s", said)
    values = re.search(r"found these values in its code: (.*)", said)
    return it, offer.groups() if offer else None, cost.groups() if cost else ("0", "0"), values and values[1], said


todo = [it for k in keys for it in json.load(open(k))["integrations"]]
with ThreadPoolExecutor(4) as pool:
    for it, offer, cost, values, said in pool.map(one, todo):
        print(f"{it['name']}\n  key:      {it['from']['type']} -> {it['to']['type']}, {it['endpoint']}")
        if offer:
            print(f"  proposed: {offer[0]} -> {offer[1]}, {offer[2]} ({offer[3]})\n  why:      {offer[4]}")
            if values:
                print(f"  read:     {values}")
        else:
            print("  nothing:  " + " ".join(l for l in said.splitlines() if l.startswith("agent:")))
        print(f"  cost:     {cost[0]} USD, {cost[1]} s\n", flush=True)
