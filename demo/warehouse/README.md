# Adige Logistica: goods-out

Service that takes in the shipments to prepare for our depositors (the companies whose
stock we keep) and shows them to the packing benches.

Python 3.12 or later with the packages in `requirements.txt`.

    python main.py

Listens on http://127.0.0.1:8001, interactive docs at `/docs`.

| Variable       | Default                      | Meaning     |
| -------------- | ---------------------------- | ----------- |
| `PORT`         | `8001`                       | HTTP port   |
| `WAREHOUSE_DB` | `warehouse.db` next to the app | SQLite file |

## Endpoints

- `POST /shipments` takes in a shipment. 201 with the stored shipment, 422 if the data is wrong.
- `GET /shipments` latest first; filters `site_code`, `client_reference`, `limit`.
- `GET /shipments/{id}`
- `POST /shipments/{id}/ship` marks a shipment as shipped, once the driver has taken it.
- `GET /health`

Every field is described in `models.py` and in `/docs`. Unknown fields are refused.

## Sites

| Code  | Place                 | State                                         |
| ----- | --------------------- | --------------------------------------------- |
| `PD1` | Padova, Zona Industriale | closed in March 2025, kept for old shipments |
| `VR2` | Verona, Quadrante Europa | open, all goods leave from here              |

## Services

| Code  | Service                                          |
| ----- | ------------------------------------------------ |
| `ECO` | Economy, delivered in 3 to 5 working days        |
| `PRI` | Priority, delivered the next working day         |
| `SDV` | Same day by our own van, Verona and suburbs only |

We deliver in Italy, France, Germany, Austria and Spain. We have no customs desk, so
nothing leaves for countries outside the EU.
