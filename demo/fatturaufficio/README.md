# FatturaUfficio

Invoice drafts for the accounts office of small trades businesses. Drafts come in over HTTP;
the accountant checks them, gives them a number and sends them.

    node src/server.ts

Needs Node 24, no packages. Listens on `127.0.0.1`.

| Variable | Default | |
|---|---|---|
| `PORT` | `3002` | |
| `FATTURAUFFICIO_DB` | `fatturaufficio.db` | SQLite file, created at start |

- `POST /invoice-drafts` creates a draft: 201 with the draft, or 422 with `{ "errors": [...] }`
- `GET /invoice-drafts`, `GET /invoice-drafts/{id}`
- `GET /health`

The body is `InvoiceDraftInput` in `src/types.ts`. Unknown fields and `null` are refused: leave out
what you do not have. Money is in whole euro cents without VAT; the VAT is added here from `vatCode`.

Two series are open this year: `AT` for work done at the client's premises, `BN` for sales over the counter.

`taxableCents` is a control total. Labour (minutes × hourly rate / 60) and every material row are
each rounded to the cent, half up, and then added to the call-out charge. If the sum differs, the
draft is refused.
