"""CaldaService: work reports of a heating maintenance firm."""

import logging
import os
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI, HTTPException, Query

import store
from models import WorkReport, WorkReportIn

log = logging.getLogger("caldaservice")
logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(_: FastAPI):
    store.init()
    yield


app = FastAPI(title="CaldaService", lifespan=lifespan)


def on_report_completed(report: WorkReport) -> None:
    """Called once for every report, right after it has been filed."""
    log.info("report %s completed (%s)", report.report_no, report.job_type)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/work-reports", status_code=201)
def file_work_report(body: WorkReportIn) -> WorkReport:
    """File the report of a finished job."""
    report = store.add(body)
    on_report_completed(report)
    return report


@app.get("/work-reports")
def list_work_reports(limit: int = Query(50, ge=1, le=200)) -> list[WorkReport]:
    return store.latest(limit)


@app.get("/work-reports/{report_id}")
def get_work_report(report_id: int) -> WorkReport:
    report = store.get(report_id)
    if report is None:
        raise HTTPException(404, "work report not found")
    return report


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("PORT", "8002")))
