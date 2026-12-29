"""SQLite storage. One connection per call: the app runs requests on several threads."""

import os
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

from models import Shipment, ShipmentIn

DB_PATH = os.environ.get("WAREHOUSE_DB") or str(Path(__file__).with_name("warehouse.db"))

SCHEMA = """
CREATE TABLE IF NOT EXISTS shipments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_reference TEXT NOT NULL,
    site_code TEXT NOT NULL,
    status TEXT NOT NULL,
    received_at TEXT NOT NULL,
    document TEXT NOT NULL
)
"""


def connect() -> sqlite3.Connection:
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def create_schema() -> None:
    with closing(connect()) as connection, connection:
        connection.execute(SCHEMA)


def to_shipment(row: sqlite3.Row) -> Shipment:
    document = ShipmentIn.model_validate_json(row["document"])
    return Shipment(
        **document.model_dump(), id=row["id"], status=row["status"], received_at=row["received_at"]
    )


def add_shipment(shipment: ShipmentIn) -> Shipment:
    received_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with closing(connect()) as connection, connection:
        cursor = connection.execute(
            "INSERT INTO shipments (client_reference, site_code, status, received_at, document)"
            " VALUES (?, ?, 'to_prepare', ?, ?)",
            (shipment.client_reference, shipment.site_code, received_at, shipment.model_dump_json()),
        )
    return Shipment(**shipment.model_dump(), id=cursor.lastrowid, status="to_prepare", received_at=received_at)


def get_shipment(shipment_id: int) -> Shipment | None:
    with closing(connect()) as connection:
        row = connection.execute("SELECT * FROM shipments WHERE id = ?", (shipment_id,)).fetchone()
    return to_shipment(row) if row else None


def ship(shipment_id: int) -> Shipment | None:
    with closing(connect()) as connection, connection:
        connection.execute("UPDATE shipments SET status = 'shipped' WHERE id = ?", (shipment_id,))
    return get_shipment(shipment_id)


def list_shipments(site_code: str | None, client_reference: str | None, limit: int) -> list[Shipment]:
    with closing(connect()) as connection:
        rows = connection.execute(
            "SELECT * FROM shipments"
            " WHERE (:site IS NULL OR site_code = :site)"
            " AND (:reference IS NULL OR client_reference = :reference)"
            " ORDER BY id DESC LIMIT :limit",
            {"site": site_code, "reference": client_reference, "limit": limit},
        ).fetchall()
    return [to_shipment(row) for row in rows]
