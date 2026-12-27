# Answer key of test 2 (don't show it to whoever builds the integration)

`app/caldaservice` (work reports) → `app/fatturaufficio` (invoice drafts).

- `map.json`: for each of the 22 values of the destination, the right sources (`[]` = none), the conversion, whether it's
  required, `constant` for settings, and the tempting `wrong_sources`. If `sources` lists more than one, all of them are
  needed together. `[]` in a path stands for the items of the list.
- `record-N.json`: body for `POST /work-reports`.
- `draft-N.json`: exact body for `POST /invoice-drafts`. `"$SRC.report_no"` is the plain copy of that field in the
  record the source returns; it's the only placeholder used. Everything else is literal.
  The order of the keys doesn't matter. A missing optional field must be left out, not `null`.
- `verify.py SOURCE_URL DESTINATION_URL`: recalculates and sends everything over HTTP (it writes to the databases).

| N | What it tests |
|---|---|
| 1 | Normal. The work site (`site`) differs from the billing address |
| 2 | Optional values missing, no parts, missing call-out = 0, postcode with leading zeros, payment in 0 days |
| 3 | Several rows, accents, decimal quantity, daylight saving time: it ends at 22:25 UTC on 14 July, which is the 15th in Italy |
| 4 | Floating point (4.35, 19.99, 1.15, 38.55, 32.3; discounts 0.07, 0.14, 0.29) and rounding per row: adding before rounding gives 143677 instead of 143678. The due date falls after the return to standard time |
| 5 | Warranty: nothing is sent |

**Perhaps impossible for a purely mechanical mapping**: `taxableCents` (sum over a list with intermediate rounding)
and `payBy` (time zone, then adding days). They're required: a tool that can't do them must say so, not make them up or
use `amount_due` / `parts_total`.

**Mistakes the destination can't notice** (it answers 201 all the same), to be checked by comparing the bodies:
day in UTC, address of the work site, given name before family name, `call_ref` as the customer's order, series `BN`,
warranty sent as `MS`, and wrong prices if the total is calculated from the same prices.
The destination doesn't recognise duplicates: sending the same thing twice creates two drafts.
