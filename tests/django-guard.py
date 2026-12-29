# Repeats requests to a small Django shop that has the guard, under gunicorn with several processes, and kills one of them halfway.
# From the root of the repository: python tests/django-guard.py   (needs Django and gunicorn, so not Windows)
import collections
import json
import os
import pathlib
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOP = {
    "shop/__init__.py": "",
    "shop/once_per_key.py": (ROOT / "core/connect/guard_django.blood").read_text().split('ONCE_DJANGO: str = r#"')[1].split('"#')[0],
    "shop/settings.py": """
SECRET_KEY = "x"
ALLOWED_HOSTS = ["*"]
ROOT_URLCONF = "shop.urls"
USE_TZ = True
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
INSTALLED_APPS = ["shop"]
MIDDLEWARE = [
    "shop.once_per_key.OncePerKey",
    "django.middleware.common.CommonMiddleware",
]
DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": "shop.sqlite3", "OPTIONS": {"timeout": 10}}}
""",
    "shop/models.py": """
from django.db import models


class Order(models.Model):
    code = models.CharField(max_length=20)
""",
    "shop/urls.py": """
import json
import os
import signal
import time

from django.http import JsonResponse, StreamingHttpResponse
from django.urls import path
from shop.models import Order


def orders(request):
    if request.method == "GET":
        return JsonResponse([o.code for o in Order.objects.all()], safe=False)
    asked = json.loads(request.body)
    if "refuse" in asked:
        return JsonResponse({"no": "stock"}, status=422)
    if "fail" in asked:
        raise ValueError("before anything is saved")
    order = Order.objects.create(code=asked["code"])
    time.sleep(asked.get("wait", 0))
    if "die" in asked:
        os.kill(os.getpid(), signal.SIGKILL)
    if "stream" in asked:
        return StreamingHttpResponse(iter([b"order ", str(order.pk).encode()]), status=201)
    answer = JsonResponse({"id": order.pk, "for": request.headers.get("Authorization")}, status=201, headers={"X-Shop": "yes"})
    answer.set_cookie("session", "secret")
    return answer


urlpatterns = [path("orders/", orders)]
""",
}


def check(what, true):
    print("ok " if true else "NOT", what)
    if not true:
        sys.exit(1)


# The rule for GraphQL's answers, which the guard for FastAPI and Starlette has too.
starlette = {}
exec((ROOT / "core/connect/make.blood").read_text().split('ONCE_PY: str = r#"')[1].split('"#')[0], starlette)
django_guard = {}
exec("import json\ndef is_refused" + SHOP["shop/once_per_key.py"].split("def is_refused")[1].split("\n\n\ndef find")[0], django_guard)
for one in json.loads((ROOT / "tests/graphql-answers.json").read_text()):
    for guard in starlette, django_guard:
        assert guard["is_refused"]("application/graphql-response+json", json.dumps(one["answer"]).encode()) != one["made"], one
        assert not guard["is_refused"]("application/json", b"{}")
check("a GraphQL answer that says no with status 200 isn't kept", True)


def post(code, key=None, who=None, **more):
    headers = {"content-type": "application/json", **({"idempotency-key": key} if key else {}), **({"authorization": who} if who else {})}
    request = urllib.request.Request(url, json.dumps({"code": code, **more}).encode(), headers, method="POST")
    try:
        answer = urllib.request.urlopen(request, timeout=10)
    except urllib.error.HTTPError as refused:
        answer = refused
    except OSError:
        return 0, b"", {}
    return answer.status, answer.read(), answer.headers


def saved(code):
    return json.load(urllib.request.urlopen(url, timeout=10)).count(code)


def tables():
    import sqlite3

    db = sqlite3.connect(root / "shop.sqlite3")
    try:
        return [name for (name,) in db.execute("select name from sqlite_master where type = 'table'")]
    finally:
        db.close()


with tempfile.TemporaryDirectory() as dir:
    root = pathlib.Path(dir)
    for name, text in SHOP.items():
        file = root / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text.lstrip())
    env = {**os.environ, "DJANGO_SETTINGS_MODULE": "shop.settings", "PYTHONPATH": str(root)}
    subprocess.run([sys.executable, "-m", "django", "migrate", "--run-syncdb", "-v0"], cwd=root, env=env, check=True)
    with socket.socket() as free:
        free.bind(("127.0.0.1", 0))
        port = free.getsockname()[1]
    url = f"http://127.0.0.1:{port}/orders/"
    server = subprocess.Popen(
        [sys.executable, "-m", "gunicorn", "django.core.wsgi:get_wsgi_application()", "-w", "3", "--threads", "4", "-b", f"127.0.0.1:{port}", "--log-level", "critical"],
        cwd=root, env=env, stderr=subprocess.DEVNULL, start_new_session=True,
    )
    try:
        for _ in range(200):
            try:
                urllib.request.urlopen(url, timeout=10).close()
                break
            except OSError:
                time.sleep(0.05)

        post("plain"), post("plain")
        check("without the header nothing changes: two orders, and no table of ours", saved("plain") == 2 and "bloodline_done" not in tables())

        first, second = post("one", "k1"), post("one", "k1")
        check("a repeated request gets the same answer, and makes no second order", first[0] == 201 and first[:2] == second[:2] and second[2]["X-Shop"] == "yes" and saved("one") == 1)
        check("the cookies of the first answer aren't kept", first[2]["Set-Cookie"] and not second[2]["Set-Cookie"])

        ann, bob = post("two", "k2", "Bearer ann"), post("two", "k2", "Bearer bob")
        check("who asks with the same key but another authorization never gets someone else's answer", b"ann" in ann[1] and b"bob" in bob[1] and saved("two") == 2)

        failed = [post("three", "k3", refuse=1)[0], post("three", "k3", fail=1)[0], post("three", "k3")[0], post("three", "k3")[0]]
        check("what was refused or failed may be tried again", failed == [422, 500, 201, 201] and saved("three") == 1)

        with ThreadPoolExecutor(40) as pool:
            same = collections.Counter(pool.map(lambda _: post("four", "k4", wait=1)[0], range(12)))
            check(f"12 at once with one key: one order, and the others hear that it's being made {dict(same)}", same == {201: 1, 425: 11} and saved("four") == 1)
            check("later they get its answer", post("four", "k4")[0] == 201 and saved("four") == 1)
            many = set(pool.map(lambda i: post("five", f"k5-{i}")[0], range(40)))
            check("40 at once with a key each: 40 orders", many == {201} and saved("five") == 40)

        streamed = post("six", "k6", stream=1), post("six", "k6", stream=1)
        check("an answer that comes in pieces is given again whole", streamed[0][:2] == streamed[1][:2] and streamed[0][1].startswith(b"order ") and saved("six") == 1)

        lost = post("seven", "k7", die=1)[0]
        after = post("seven", "k7"), post("seven", "k7")
        check("a process killed after it saved the order: no second one, and the repeat says to look", lost == 0 and [a[0] for a in after] == [409, 409] and b"halfway" in after[0][1] and saved("seven") == 1)

        with ThreadPoolExecutor(1) as pool:
            slow = pool.submit(post, "eight", "k8", wait=30)
            while not saved("eight"):
                time.sleep(0.05)
            check("still at work", post("eight", "k8")[0] == 425)
            os.killpg(server.pid, signal.SIGKILL)
            slow.result()
        server.wait()
        server = subprocess.Popen(server.args, cwd=root, env=env, stderr=subprocess.DEVNULL, start_new_session=True)
        for _ in range(200):
            if (code := post("eight", "k8")[0]) != 0:
                break
            time.sleep(0.05)
        check("the whole server killed and started again: the same", code == 409 and saved("eight") == 1 and post("one", "k1")[:2] == first[:2])
    finally:
        server.terminate()
        server.wait()
