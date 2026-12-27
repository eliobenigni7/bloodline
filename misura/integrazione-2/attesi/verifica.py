"""Verifica via HTTP i corpi attesi. Uso: python verifica.py URL_SORGENTE URL_DESTINAZIONE"""

import copy
import json
import sys
import urllib.error
import urllib.request
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from zoneinfo import ZoneInfo

QUI = Path(__file__).parent
SRC, DST = sys.argv[1:3]


def chiama(url, corpo=None):
    dati = None if corpo is None else json.dumps(corpo).encode()
    req = urllib.request.Request(url, dati, {"content-type": "application/json"})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, json.load(e)


def leggi(nome):
    return json.loads((QUI / nome).read_text(encoding="utf-8"))


def risolvi(v, record):
    if isinstance(v, dict):
        return {k: risolvi(x, record) for k, x in v.items()}
    if isinstance(v, list):
        return [risolvi(x, record) for x in v]
    if isinstance(v, str) and v.startswith("$SRC."):
        for passo in v[5:].split("."):
            record = record[passo]
        return record
    return v


def intero(x):
    return int(Decimal(x).quantize(Decimal(1), ROUND_HALF_UP))


def ricalcola(r):
    """Seconda via, indipendente dai valori scritti a mano in atteso-N.json."""
    cento = lambda x: intero(Decimal(str(x or 0)) * 100)
    ore = [datetime.fromisoformat(r[k]) for k in ("started_at", "finished_at")]
    giorno = ore[1].astimezone(ZoneInfo("Europe/Rome")).date()
    minuti = int((ore[1] - ore[0]).total_seconds()) // 60 - r["break_minutes"]
    c, casa = r["customer"], r["customer"]["home"]
    righe, totale = [], intero(Decimal(minuti * cento(r["labour_rate"])) / 60) + cento(r["callout_fee"])
    for p in r["parts"]:
        riga = {"article": p["sku"], "description": p["name"], "quantity": p["qty"], "unitPriceCents": cento(p["list_price"])}
        if p["discount"] is not None:
            riga["discountPercent"] = cento(p["discount"])
        totale += intero(Decimal(str(p["qty"])) * riga["unitPriceCents"] * (100 - cento(p["discount"])) / 100)
        righe.append(riga)
    d = {
        "series": "AT", "supportingDoc": r["report_no"],
        "workKind": {"annual_service": "MO", "breakdown": "MS", "installation": "NI"}[r["job_type"]],
        "performedOn": str(giorno), "payBy": str(giorno + timedelta(r["payment_days"])),
        "vatCode": {"ordinary": "V22", "reduced": "V10", "reverse_charge": "N6"}[r["vat_regime"]],
        "billTo": {"holder": f"{c['family_name']} {c['given_name']}", "addressLine": f"{casa['street']} {casa['house_number']}",
                   "zip": casa["postal_code"], "city": casa["town"]},
        "labour": {"minutes": minuti, "hourlyRateCents": cento(r["labour_rate"])},
        "callOutCents": cento(r["callout_fee"]), "materials": righe, "taxableCents": totale,
    }
    if r["customer_order_no"] is not None:
        d["clientOrder"] = r["customer_order_no"]
    if c["fiscal_code"] is not None:
        d["billTo"]["taxCode"] = c["fiscal_code"]
    return d


assert chiama(SRC + "/health")[0] == 200 and chiama(DST + "/health")[0] == 200
buoni, record = {}, {}
for n in range(1, 6):
    stato, creato = chiama(SRC + "/work-reports", leggi(f"record-{n}.json"))
    assert stato == 201, creato
    record[n] = chiama(f"{SRC}/work-reports/{creato['id']}")[1]
    assert record[n] == creato
    atteso = leggi(f"atteso-{n}.json")
    if "$ESITO" in atteso:
        print(n, "non va inviato")
        continue
    buoni[n] = risolvi(atteso, record[n])
    assert buoni[n] == ricalcola(record[n]), (buoni[n], ricalcola(record[n]))
    stato, bozza = chiama(DST + "/invoice-drafts", buoni[n])
    assert stato == 201, bozza
    letta = chiama(f"{DST}/invoice-drafts/{bozza['id']}")[1]
    assert {k: letta[k] for k in buoni[n]} == buoni[n]
    print(n, stato, record[n]["report_no"], buoni[n]["taxableCents"])
assert len(chiama(DST + "/invoice-drafts")[1]) >= 4

TOGLI = object()
varianti = [
    (1, "series", TOGLI), (1, "series", "FS"), (1, "supportingDoc", record[1]["id"]), (1, "workKind", "breakdown"),
    (1, "performedOn", record[1]["finished_at"]), (1, "payBy", 30), (1, "payBy", "2026-02-09"), (1, "vatCode", "ordinary"),
    (1, "labour.hourlyRateCents", 42.5), (1, "callOutCents", None), (1, "materials.0.discountPercent", 0.1),
    (1, "taxableCents", intero(Decimal(str(record[1]["amount_due"])) * 100)), (1, "billTo.sdiCode", None),
    (1, "extra", 1), (2, "billTo.taxCode", None), (2, "clientOrder", None), (2, "billTo.zip", 184), (2, "materials", None),
    (4, "materials.1.unitPriceCents", 4.35 * 100), (4, "materials.1.unitPriceCents", 434),
    (4, "materials.1.discountPercent", 0.07 * 100), (4, "taxableCents", 143677), (4, "labour.minutes", 500),
    (5, "workKind", "warranty"),
]
buoni[5] = ricalcola(record[5] | {"job_type": "breakdown"})
for n, percorso, valore in varianti:
    corpo = copy.deepcopy(buoni[n])
    *testa, ultimo = [int(p) if p.isdigit() else p for p in percorso.split(".")]
    nodo = corpo
    for p in testa:
        nodo = nodo[p]
    if valore is TOGLI:
        del nodo[ultimo]
    else:
        nodo[ultimo] = valore
    stato, risposta = chiama(DST + "/invoice-drafts", corpo)
    assert stato == 422 and risposta["errors"], (percorso, valore, stato, risposta)
print(len(varianti), "varianti sbagliate rifiutate (422)")
assert chiama(SRC + "/work-reports", {**leggi("record-1.json"), "finished_at": "2026-02-10T08:40:00Z"})[0] == 422
assert chiama(SRC + "/work-reports/999999")[0] == chiama(DST + "/invoice-drafts/999999")[0] == 404
print("tutto a posto")
