# Carries out each delivery from Bloodline once, even when it is repeated. Made by `bloodline make`; it needs nothing but Python.
#
#     app.add_middleware(OncePerKey, path="bloodline-keys.db")
#
# A request with an Idempotency-Key that already succeeded gets the same answer again, without reaching the app.
import asyncio
import json
import sqlite3


class OncePerKey:
    def __init__(self, app, path="bloodline-keys.db"):
        self.app = app
        self.running = set()
        # ponytail: one connection on the event loop, a thread of its own if the disk is ever slow enough to matter.
        self.db = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.db.execute("create table if not exists done (key text primary key, status integer, headers text, body blob)")

    async def __call__(self, scope, receive, send):
        key = None
        if scope["type"] == "http" and scope["method"] in ("POST", "PUT", "PATCH"):
            key = dict(scope["headers"]).get(b"idempotency-key")
        if key is None:
            return await self.app(scope, receive, send)
        key = scope["method"] + " " + scope["path"] + " " + key.decode("latin-1")
        if key in self.running:
            return await answer(send, 425, "still working on this key")
        row = self.db.execute("select status, headers, body from done where key = ?", (key,)).fetchone()
        if row and row[0] is None:
            return await answer(send, 409, "stopped halfway through this key: check whether the record exists")
        if row:
            headers = [(n.encode("latin-1"), v.encode("latin-1")) for n, v in json.loads(row[1])]
            await send({"type": "http.response.start", "status": row[0], "headers": headers})
            return await send({"type": "http.response.body", "body": row[2]})

        self.db.execute("insert into done (key) values (?)", (key,))
        self.running.add(key)
        parts = []
        try:
            async def keep(message):
                parts.append(message)
            await self.app(scope, receive, keep)
            start = parts[0]
            body = b"".join(m.get("body", b"") for m in parts[1:])
            if 200 <= start["status"] < 300:
                headers = json.dumps([(n.decode("latin-1"), v.decode("latin-1")) for n, v in start.get("headers", [])])
                self.db.execute("update done set status = ?, headers = ?, body = ? where key = ?", (start["status"], headers, body, key))
            else:
                self.db.execute("delete from done where key = ?", (key,))
        except asyncio.CancelledError:
            raise  # Whether the record was made isn't known: the row stays, and says so.
        except BaseException:
            self.db.execute("delete from done where key = ?", (key,))
            raise
        finally:
            self.running.discard(key)
        for message in parts:
            await send(message)


async def answer(send, status, text):
    await send({"type": "http.response.start", "status": status, "headers": [(b"content-type", b"text/plain")]})
    await send({"type": "http.response.body", "body": text.encode()})
