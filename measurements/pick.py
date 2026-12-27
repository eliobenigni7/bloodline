"""How often `bloodline connect FROM_APP TO_APP` shows the right records, on the pairs of key-final.json.

    python measurements/pick.py path/to/bloodline path/to/apps

`apps` holds the four apps, each in a folder with its name, at the commits of app-versions-final.txt. The command itself is run, and
answered through its standard input: Enter alone, or the word that a person would use for the record. The words are below; whoever
wrote them knew the answers, so they are plain names and nothing more. Enter also says yes to changes in the apps: these four have no place
for any, but use copies all the same.
"""
import json, pathlib, re, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor

exe, apps = pathlib.Path(sys.argv[1]).resolve(), pathlib.Path(sys.argv[2]).resolve()
WORDS = [("account", "customer"), ("invoice", "invoice"), ("order", "contact"), ("customer", "subscriber"),
         ("customer", "customer"), ("item", "product"), ("message", "interaction"), ("item", "item")]


def lists(a, b, *said):
    """The lists on the screen after these answers, each as `file:Type` lines."""
    out = subprocess.run([exe, "connect", apps / a, apps / b, "/nowhere/new"], input="".join(s + "\n" for s in said), capture_output=True, text=True).stdout
    return [re.findall(r"^  \d  (\S+)  (\S+)$", part, re.M) for part in re.split(r"^(?=What )|(?<=>) (?=\n)|look for >", out, flags=re.M) if re.search(r"^  1  ", part, re.M)]


def rank(shown, end):
    return next((i + 1 for i, (name, file) in enumerate(shown) if name == end["type"] and file == end["file"]), 0)


def measure(job):
    pair, (first, second) = job
    a, b = pair["from"], pair["to"]
    got = [rank(lists(a["app"], b["app"])[0], a)]
    named = lists(a["app"], b["app"], first)
    got.append(rank(named[1], a))
    if not got[1]:
        return pair["name"], got + [0, 0], 0, ""
    after = lists(a["app"], b["app"], first, str(got[1]), second)
    got += [rank(after[2], b), rank(after[3], b)]
    # On from there, with Enter to every question about values: how many are asked, and the endpoint that it finds.
    with tempfile.TemporaryDirectory() as dir:
        said = [first, str(got[1]), second, str(got[3]), *[""] * 40]
        out = subprocess.run([exe, "connect", apps / a["app"], apps / b["app"], dir + "/x", "--url", "http://localhost:1"], input="\n".join(said) + "\n", capture_output=True, text=True, env={}).stdout
    asked = len(re.findall(r", required$", out, re.M)) + len(re.findall(r"becomes\?", out))
    return pair["name"], got, asked, (re.findall(r"Enter for (POST \S+?),? ", out) or [""])[0]


pairs = json.load(open(pathlib.Path(__file__).parent / "key-final.json"))["integrations"]
with ThreadPoolExecutor(4) as pool:
    rows = list(pool.map(measure, zip(pairs, WORDS)))
print("place in the list, 0 if not in the six shown: record at once, with a word; what it becomes at once, with a word; questions about values; endpoint")
for name, got, asked, way in rows:
    print(f"{name:45}", *got, "", asked, "", way)
for i, what in enumerate(["record, at once", "record, with a word", "what it becomes, at once", "what it becomes, with a word"]):
    print(f"{what:30} first {sum(g[i] == 1 for _, g, _, _ in rows)} of {len(rows)}, shown {sum(g[i] > 0 for _, g, _, _ in rows)} of {len(rows)}")
