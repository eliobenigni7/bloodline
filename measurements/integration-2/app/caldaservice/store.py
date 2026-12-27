"""SQLite storage and the sums printed at the bottom of a report."""

import json
import os
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from decimal import ROUND_HALF_UP, Decimal

from models import WorkReport, WorkReportIn

DB_PATH = os.environ.get("CALDASERVICE_DB", "caldaservice.db")
VAT = {"ordinary": Decimal("0.22"), "reduced": Decimal("0.10"), "reverse_charge": Decimal("0")}


def _connect() -> sqlite3.Connection:
    db = sqlite3.connect(DB_PATH)
    db.row_factory = sqlite3.Row
    return db


def init() -> None:
    with closing(_connect()) as db, db:
        db.execute(
            """CREATE TABLE IF NOT EXISTS work_reports (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 report_no TEXT UNIQUE,
                 filed_at TEXT NOT NULL,
                 parts_total REAL NOT NULL,
                 amount_due REAL NOT NULL,
                 body TEXT NOT NULL)"""
        )


def _cents(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.01"), ROUND_HALF_UP)


def _totals(report: WorkReportIn) -> tuple[Decimal, Decimal]:
    """Return (parts at list price, amount due with VAT)."""
    dec = lambda number: Decimal(str(number or 0))
    listed = sum((_cents(dec(p.qty) * dec(p.list_price)) for p in report.parts), Decimal(0))
    if report.job_type == "warranty":
        return listed, Decimal(0)
    net = dec(report.callout_fee)
    for p in report.parts:
        net += _cents(dec(p.qty) * dec(p.list_price) * (1 - dec(p.discount)))
    worked = (report.finished_at - report.started_at).total_seconds() / 60 - report.break_minutes
    net += _cents(dec(report.labour_rate) * int(worked) / 60)
    return listed, _cents(net * (1 + VAT[report.vat_regime]))


def add(report: WorkReportIn) -> WorkReport:
    now = datetime.now(timezone.utc).replace(microsecond=0)
    parts_total, amount_due = _totals(report)
    with closing(_connect()) as db, db:
        cur = db.execute(
            "INSERT INTO work_reports (filed_at, parts_total, amount_due, body) VALUES (?, ?, ?, ?)",
            (now.isoformat(), float(parts_total), float(amount_due), report.model_dump_json()),
        )
        number = f"RI-{now.year}-{cur.lastrowid:05d}"
        db.execute("UPDATE work_reports SET report_no = ? WHERE id = ?", (number, cur.lastrowid))
    return get(cur.lastrowid)


def _to_report(row: sqlite3.Row) -> WorkReport:
    fields = {k: row[k] for k in ("id", "report_no", "filed_at", "parts_total", "amount_due")}
    return WorkReport(**json.loads(row["body"]), **fields)


def get(report_id: int) -> WorkReport | None:
    with closing(_connect()) as db:
        row = db.execute("SELECT * FROM work_reports WHERE id = ?", (report_id,)).fetchone()
    return _to_report(row) if row else None


def latest(limit: int) -> list[WorkReport]:
    with closing(_connect()) as db:
        rows = db.execute("SELECT * FROM work_reports ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
    return [_to_report(row) for row in rows]
