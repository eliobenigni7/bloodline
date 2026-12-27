"""Checks the expected bodies over HTTP. Usage: python verify.py SOURCE_URL DESTINATION_URL"""

import copy
import json
import sys
import urllib.error
import urllib.request
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).parent
SRC, DST = sys.argv[1:3]


def call(url, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(url, data, {"content-type": "application/json"})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, json.load(e)


def load(name):
    return json.loads((HERE / name).read_text(encoding="utf-8"))


def resolve(v, record):
    if isinstance(v, dict):
        return {k: resolve(x, record) for k, x in v.items()}
    if isinstance(v, list):
        return [resolve(x, record) for x in v]
    if isinstance(v, str) and v.startswith("$SRC."):
        for step in v[5:].split("."):
            record = record[step]
        return record
    return v


def whole(x):
    return int(Decimal(x).quantize(Decimal(1), ROUND_HALF_UP))


def recalculate(r):
    """A second way, independent of the values written by hand in draft-N.json."""
    cents = lambda x: whole(Decimal(str(x or 0)) * 100)
    times = [datetime.fromisoformat(r[k]) for k in ("started_at", "finished_at")]
    day = times[1].astimezone(ZoneInfo("Europe/Rome")).date()
    minutes = int((times[1] - times[0]).total_seconds()) // 60 - r["break_minutes"]
    c, home = r["customer"], r["customer"]["home"]
    rows, total = [], whole(Decimal(minutes * cents(r["labour_rate"])) / 60) + cents(r["callout_fee"])
    for p in r["parts"]:
        row = {"article": p["sku"], "description": p["name"], "quantity": p["qty"], "unitPriceCents": cents(p["list_price"])}
        if p["discount"] is not None:
            row["discountPercent"] = cents(p["discount"])
        total += whole(Decimal(str(p["qty"])) * row["unitPriceCents"] * (100 - cents(p["discount"])) / 100)
        rows.append(row)
    d = {
        "series": "AT", "supportingDoc": r["report_no"],
        "workKind": {"annual_service": "MO", "breakdown": "MS", "installation": "NI"}[r["job_type"]],
        "performedOn": str(day), "payBy": str(day + timedelta(r["payment_days"])),
        "vatCode": {"ordinary": "V22", "reduced": "V10", "reverse_charge": "N6"}[r["vat_regime"]],
        "billTo": {"holder": f"{c['family_name']} {c['given_name']}", "addressLine": f"{home['street']} {home['house_number']}",
                   "zip": home["postal_code"], "city": home["town"]},
        "labour": {"minutes": minutes, "hourlyRateCents": cents(r["labour_rate"])},
        "callOutCents": cents(r["callout_fee"]), "materials": rows, "taxableCents": total,
    }
    if r["customer_order_no"] is not None:
        d["clientOrder"] = r["customer_order_no"]
    if c["fiscal_code"] is not None:
        d["billTo"]["taxCode"] = c["fiscal_code"]
    return d


assert call(SRC + "/health")[0] == 200 and call(DST + "/health")[0] == 200
good, record = {}, {}
for n in range(1, 6):
    status, created = call(SRC + "/work-reports", load(f"record-{n}.json"))
    assert status == 201, created
    record[n] = call(f"{SRC}/work-reports/{created['id']}")[1]
    assert record[n] == created
    expected = load(f"draft-{n}.json")
    if "$RESULT" in expected:
        print(n, "must not be sent")
        continue
    good[n] = resolve(expected, record[n])
    assert good[n] == recalculate(record[n]), (good[n], recalculate(record[n]))
    status, draft = call(DST + "/invoice-drafts", good[n])
    assert status == 201, draft
    stored = call(f"{DST}/invoice-drafts/{draft['id']}")[1]
    assert {k: stored[k] for k in good[n]} == good[n]
    print(n, status, record[n]["report_no"], good[n]["taxableCents"])
assert len(call(DST + "/invoice-drafts")[1]) >= 4

REMOVE = object()
variants = [
    (1, "series", REMOVE), (1, "series", "FS"), (1, "supportingDoc", record[1]["id"]), (1, "workKind", "breakdown"),
    (1, "performedOn", record[1]["finished_at"]), (1, "payBy", 30), (1, "payBy", "2026-02-09"), (1, "vatCode", "ordinary"),
    (1, "labour.hourlyRateCents", 42.5), (1, "callOutCents", None), (1, "materials.0.discountPercent", 0.1),
    (1, "taxableCents", whole(Decimal(str(record[1]["amount_due"])) * 100)), (1, "billTo.sdiCode", None),
    (1, "extra", 1), (2, "billTo.taxCode", None), (2, "clientOrder", None), (2, "billTo.zip", 184), (2, "materials", None),
    (4, "materials.1.unitPriceCents", 4.35 * 100), (4, "materials.1.unitPriceCents", 434),
    (4, "materials.1.discountPercent", 0.07 * 100), (4, "taxableCents", 143677), (4, "labour.minutes", 500),
    (5, "workKind", "warranty"),
]
good[5] = recalculate(record[5] | {"job_type": "breakdown"})
for n, path, value in variants:
    body = copy.deepcopy(good[n])
    *head, last = [int(p) if p.isdigit() else p for p in path.split(".")]
    node = body
    for p in head:
        node = node[p]
    if value is REMOVE:
        del node[last]
    else:
        node[last] = value
    status, answer = call(DST + "/invoice-drafts", body)
    assert status == 422 and answer["errors"], (path, value, status, answer)
print(len(variants), "wrong variants refused (422)")
assert call(SRC + "/work-reports", {**load("record-1.json"), "finished_at": "2026-02-10T08:40:00Z"})[0] == 422
assert call(SRC + "/work-reports/999999")[0] == call(DST + "/invoice-drafts/999999")[0] == 404
print("all good")
