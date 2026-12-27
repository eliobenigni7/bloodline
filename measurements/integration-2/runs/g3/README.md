# g3

models.py:WorkReport -> src/types.ts:InvoiceDraftInput

1. Read `contract.json`. Every rule marked `confirm` waits for you: correct it if needed, then `bloodline approve DIR`, with the names of the values or `--all`.
2. See what a real record becomes, without sending it: `bloodline try DIR record.json`.
3. Copy `send_to_bloodline.py` into the source app and call it where the record is complete. It writes the record to the folder `bloodline-unsent` and returns; what waits there is sent even after a restart. The place looks like main.py:39. Check that the record is already saved there:

       report = store.add(body)
       send_to_bloodline(report, str(report.id))

4. Bloodline may repeat a request after a crash, always with the same `Idempotency-Key` header: the destination app has to recognise it.
5. `bloodline run DIR`, and `bloodline status DIR` to see what happened.
