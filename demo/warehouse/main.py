"""Goods-out service: takes in shipments and lists them for the packing benches."""

import os
from contextlib import asynccontextmanager
from typing import Annotated

import uvicorn
from fastapi import FastAPI, HTTPException, Query

import db
from models import Shipment, ShipmentIn


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.create_schema()
    yield


app = FastAPI(title="Adige Logistica goods-out", version="2.3.0", lifespan=lifespan)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/shipments", status_code=201)
def take_in_shipment(shipment: ShipmentIn) -> Shipment:
    """Take in a shipment to prepare. Each accepted call opens a new shipment."""
    return db.add_shipment(shipment)


@app.get("/shipments")
def shipments(
    site_code: str | None = None,
    client_reference: str | None = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
) -> list[Shipment]:
    return db.list_shipments(site_code, client_reference, limit)


@app.get("/shipments/{shipment_id}")
def shipment(shipment_id: int) -> Shipment:
    found = db.get_shipment(shipment_id)
    if found is None:
        raise HTTPException(status_code=404, detail="shipment not found")
    return found


@app.post("/shipments/{shipment_id}/ship")
def ship(shipment_id: int) -> Shipment:
    """The driver has taken it."""
    shipped = db.ship(shipment_id)
    if shipped is None:
        raise HTTPException(status_code=404, detail="shipment not found")
    return shipped


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("PORT", "8001")))
