# storefront-warehouse

Order -> ShipmentIn

1. Read `contract.json`. Every rule marked `confirm` waits for you: correct it if needed, then `bloodline approve DIR`, with the names of the values or `--all`.
2. See what a real record becomes, without sending it: `bloodline try DIR record.json`.
3. Copy `send-to-bloodline.ts` into the source app and call it where the record is complete. It writes the record to the folder `bloodline-unsent` and returns; what waits there is sent even after a restart. The place looks like src/orders.ts:62. Check that the record is already saved there:

       await onOrderPaid(order);
       await sendToBloodline(order, String(order.id));

4. Copy `once_per_key.py` next to the destination app and add `app.add_middleware(OncePerKey)`, if it is a FastAPI or Starlette app that doesn't recognise repeated requests by itself.
5. `bloodline run DIR`, and `bloodline status DIR` to see what happened.
