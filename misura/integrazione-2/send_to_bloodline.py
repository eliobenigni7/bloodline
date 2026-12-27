# Hands a record to Bloodline, which delivers it. Made by `bloodline make`; it needs nothing but Python.
# The record is written to a folder first, and leaves it when Bloodline has it: if Bloodline is down, it's sent later, also
# after a restart. Two processes of the same app can share the folder.
import hashlib
import json
import logging
import os
import threading
import urllib.error
import urllib.parse
import urllib.request
import uuid

FOLDER = os.environ.get("BLOODLINE_UNSENT", "bloodline-unsent")
_wake = threading.Event()


def send_to_bloodline(record, key):
    # `record` is a Pydantic model or anything `json.dumps` takes.
    if hasattr(record, "model_dump"):
        record = record.model_dump(mode="json")
    os.makedirs(FOLDER, exist_ok=True)
    file = os.path.join(FOLDER, hashlib.sha256(str(key).encode()).hexdigest())
    part = f"{file}.{uuid.uuid4()}.part"
    with open(part, "w", encoding="utf-8") as out:
        json.dump({"key": str(key), "record": record}, out)
        out.flush()
        os.fsync(out.fileno())
    os.replace(part, f"{file}.json")
    _wake.set()


def _send_waiting():
    for name in os.listdir(FOLDER) if os.path.isdir(FOLDER) else []:
        if not name.endswith(".json"):
            continue
        file = os.path.join(FOLDER, name)
        with open(file, encoding="utf-8") as text:
            event = json.load(text)
        request = urllib.request.Request(
            "http://127.0.0.1:8787/events",
            data=json.dumps(event["record"]).encode(),
            headers={"content-type": "application/json", "idempotency-key": urllib.parse.quote(event["key"], safe="")},
            method="POST",
        )
        try:
            urllib.request.urlopen(request, timeout=5).close()
            os.remove(file)
        except urllib.error.HTTPError as answer:
            if answer.code >= 500:
                return
            logging.error("Bloodline refused %s: %s %s", event["key"], answer.code, answer.read(300))
            os.replace(file, f"{file}.refused")


def _keep_sending():
    while True:
        _wake.clear()
        try:
            _send_waiting()
        except OSError:
            pass  # Bloodline is down, or another process sent the file: try again.
        _wake.wait(5)


threading.Thread(target=_keep_sending, daemon=True).start()
