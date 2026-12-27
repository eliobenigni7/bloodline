# CaldaService

Work reports for a firm that installs and repairs boilers in and around Bologna.
The technician fills in the report on a tablet when the job is over; once filed it is final.

    python main.py

Needs Python 3.12+ with `fastapi` and `uvicorn`. Listens on `127.0.0.1`.

| Variable | Default | |
|---|---|---|
| `PORT` | `8002` | |
| `CALDASERVICE_DB` | `caldaservice.db` | SQLite file, created at start |

- `POST /work-reports` files a completed job (201)
- `GET /work-reports/{id}` one report, `GET /work-reports?limit=50` the latest
- `GET /health`

Times are kept in UTC. Prices are in euro, without VAT except `amount_due`.
Repairs under warranty are recorded with their usual prices but cost the customer nothing:
the manufacturer refunds us through its own portal.
