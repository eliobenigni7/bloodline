# Connects a small Django REST shop to the demo warehouse with `bloodline connect`, then checks what the shop really sends.
# From the root of the repository: python tests/django-app.py   (needs Django and Django REST framework)
import json
import os
import pathlib
import shutil
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

from talk import talk

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOP = {
    "manage.py": "",
    "shop/__init__.py": "",
    "shop/models.py": """
import uuid
from django.db import models


class Tag(models.Model):
    name = models.CharField(max_length=20)


class Order(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    code = models.CharField(max_length=20)
    total = models.DecimalField(max_digits=9, decimal_places=2)
    placed_at = models.DateTimeField(auto_now_add=True)
    tags = models.ManyToManyField(Tag, blank=True)
""",
    "shop/serializers.py": """
from rest_framework import serializers
from shop.models import Order


class OrderSerializer(serializers.ModelSerializer):
    class Meta:
        model = Order
        fields = ["id", "code", "total", "placed_at", "tags"]
""",
    "shop/services.py": """
from django.db import transaction
from shop.models import Order, Tag


@transaction.atomic
def place(code, total):
    order = Order(code=code, total=total)
    order.save()
    if code:
        order.tags.add(Tag.objects.create(name="new"))
    return order
""",
    "shop/views.py": """
from django.db import transaction
from rest_framework import viewsets
from rest_framework.response import Response
from rest_framework.views import APIView
from shop.models import Order, Tag
from shop.serializers import OrderSerializer
from shop.services import place


class OrderViewSet(viewsets.ModelViewSet):
    queryset = Order.objects.all()
    serializer_class = OrderSerializer


class Checkout(APIView):
    def post(self, request):
        with transaction.atomic():
            order = place(request.data["code"], request.data["total"])
            order.tags.add(Tag.objects.create(name="late"))
            if request.data.get("fail"):
                raise ValueError("undone")
        return Response({"id": str(order.pk)})


class Discount(APIView):
    def post(self, request, pk):
        order = Order.objects.get(pk=pk)
        order.total = request.data["total"]
        order.save()
        return Response({"id": str(order.pk)})
""",
    "urls.py": """
from django.urls import include, path
from rest_framework.routers import DefaultRouter
from shop import views

router = DefaultRouter()
router.register("orders", views.OrderViewSet)
urlpatterns = [path("api/", include(router.urls)), path("checkout/", views.Checkout.as_view()), path("discount/<uuid:pk>/", views.Discount.as_view())]
""",
}
came = {}
changed = []
echoes = []
astray = []


class Bloodline(BaseHTTPRequestHandler):
    def do_POST(self):
        record = json.loads(self.rfile.read(int(self.headers["content-length"])))
        if astray and len(astray) < 3:
            # As another integration on this port does, twice.
            astray.append(self.headers["bloodline-for"])
            self.send_response(421)
            self.end_headers()
            return
        if self.headers["bloodline-echo"]:
            echoes.append(record)
        elif self.headers["bloodline-change"]:
            changed.append((self.headers["idempotency-key"], record))
        else:
            came.setdefault(self.headers["idempotency-key"], []).append(record)
        self.send_response(202)
        self.end_headers()

    def log_message(self, *_):
        pass


def check(what, true):
    print("ok " if true else "NOT", what)
    if not true:
        sys.exit(1)


def wait_for(n, what=came, most=10):
    end = time.time() + most
    while len(what) < n and time.time() < end:
        time.sleep(0.02)


with tempfile.TemporaryDirectory() as dir:
    root = pathlib.Path(dir)
    for name, text in SHOP.items():
        file = root / "web" / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text.lstrip())
    listener = HTTPServer(("127.0.0.1", 0), Bloodline)
    threading.Thread(target=listener.serve_forever, daemon=True).start()

    # The demo's warehouse, with an endpoint that changes a shipment.
    shutil.copytree(ROOT / "demo/warehouse", root / "depot")
    main = (root / "depot/main.py").read_text()
    patch = '@app.patch("/shipments/{shipment_id}")\ndef change_shipment(shipment_id: int, shipment: ShipmentIn) -> Shipment: ...\n\n\n'
    (root / "depot/main.py").write_text(main.replace("if __name__", patch + "if __name__"))

    # The record, what it becomes, Enter to the rest, and `all` once it asks where to send from. Nothing is written
    # here: the lines go in by hand below.
    first = iter(["order", ""])
    text = talk(
        [ROOT / "bloodline", "connect", root / "web", root / "depot", root / "link", "--url", "http://127.0.0.1:1"],
        lambda question: next(first, None) or ("all" if "all, or none" in question else "n" if "Write them?" in question else ""),
    )
    check("both places that save an order are found", "in more than one place" in text and "Write them?" in text)

    # What it showed, carried out: `N + line` for each file of the shop.
    file = None
    for line in text.split("nothing else:")[1].split("Write them?")[0].splitlines():
        if line.startswith("  web/"):
            file = root / line.split("  (new file)")[0].strip()
            if "(new file)" in line:
                sender = (root / "link/send_to_bloodline.py").read_text()
                # As if the rules used the tags and the total too: what a transaction adds later shows in them.
                used = {**json.loads(sender.split("json.loads(r'")[1].split("')")[0]), "total": True, "tags": True}
                before, after = sender.split("json.loads(r'")[0], sender.split("json.loads(r'")[1].split("')", 1)[1]
                file.write_text(f"{before}json.loads(r'{json.dumps(used)}'){after}".replace(f"127.0.0.1:{json.loads((root / 'link/contract.json').read_text())['port']}", f"127.0.0.1:{listener.server_port}"))
        elif line.startswith("  ") and not line.startswith("    "):
            file = None
        elif file and " + " in f"{line} ":
            number, new = line.strip().split(" +", 1)
            lines = file.read_text().split("\n")
            lines.insert(int(number) - 1, new[1:])
            file.write_text("\n".join(lines))

    os.chdir(root)
    sys.path.insert(0, str(root / "web"))
    import django
    from django.conf import settings

    settings.configure(
        SECRET_KEY="x", ALLOWED_HOSTS=["*"], ROOT_URLCONF="urls", USE_TZ=True, INSTALLED_APPS=["django.contrib.contenttypes", "django.contrib.auth", "rest_framework", "shop"],
        DATABASES={"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": str(root / "db.sqlite3")}},
    )
    django.setup()
    from django.core.management import call_command
    from django.test import Client

    call_command("migrate", run_syncdb=True, verbosity=0)
    web = Client(raise_request_exception=False)

    made = web.post("/api/orders/", {"code": "A1", "total": "12.50"}, content_type="application/json")
    wait_for(1)
    # The rules decide which of its values go: the id is only the key here.
    whole = made.json()
    check("an order that the framework saves by itself is sent as its serializer gives it", made.status_code == 201 and "id" not in used and came == {whole["id"]: [{k: v for k, v in whole.items() if k in used}]})

    done = web.post("/checkout/", {"code": "A2", "total": "3.10"}, content_type="application/json")
    wait_for(2)
    sent = came.get(done.json()["id"], [{}])
    check("one saved in a transaction is sent once, with what was added after the save", len(sent) == 1 and sent[0]["total"] == "3.10" and len(sent[0]["tags"]) == 2)

    lost = web.post("/checkout/", {"code": "A3", "total": "9.99", "fail": True}, content_type="application/json")
    time.sleep(0.5)
    check("no new order was taken for a change", not changed)
    check("one that is undone is never sent", lost.status_code == 500 and len(came) == 2 and not list((root / "bloodline-unsent/link").glob("*.event")))

    web.patch(f"/api/orders/{whole['id']}/", {"total": "8.00"}, content_type="application/json")
    wait_for(1, changed)
    web.post(f"/discount/{done.json()['id']}/", {"total": "2.00"}, content_type="application/json")
    wait_for(2, changed)
    check("a change by the framework and one by hand are sent once each, as changes", [(k, r["total"]) for k, r in changed] == [(whole["id"], "8.00"), (done.json()["id"], "2.00")] and len(came) == 2)

    astray.append("")
    web.post("/api/orders/", {"code": "A4", "total": "1.00"}, content_type="application/json")
    wait_for(3, came, 20)
    check("one that another integration on the port refuses waits, and is sent again", astray == ["", "link", "link"] and len(came) == 3)

    # What Bloodline itself changes says so, with either kind of server, and nothing else does.
    web.patch(f"/api/orders/{whole['id']}/", {"total": "7.00"}, content_type="application/json", headers={"Bloodline-Echo": "link"})
    wait_for(1, echoes)
    web.patch(f"/api/orders/{whole['id']}/", {"total": "6.00"}, content_type="application/json", headers={"Bloodline-Echo": "another"})
    wait_for(3, changed)
    check("what Bloodline changes is marked for its own integration only", [r["total"] for r in echoes] == ["7.00"] and changed[2][1]["total"] == "6.00")

    import asyncio
    from django.core.asgi import get_asgi_application

    async def patch(total, *more):
        body = json.dumps({"total": total}).encode()
        asked = iter([{"type": "http.request", "body": body, "more_body": False}])
        path = f"/api/orders/{whole['id']}/"

        async def receive():
            return next(asked, None) or await asyncio.sleep(60)

        async def send(_):
            pass

        head = [(b"host", b"localhost"), (b"content-type", b"application/json"), (b"content-length", str(len(body)).encode()), *more]
        await get_asgi_application()({"type": "http", "method": "PATCH", "path": path, "raw_path": path.encode(), "query_string": b"", "headers": head}, receive, send)

    asyncio.run(patch("5.00", (b"bloodline-echo", b"link")))
    wait_for(2, echoes)
    asyncio.run(patch("4.00"))
    wait_for(4, changed)
    check("and with an ASGI server too", [r["total"] for r in echoes] == ["7.00", "5.00"] and changed[3][1]["total"] == "4.00")
