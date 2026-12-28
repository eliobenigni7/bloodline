# storefront-warehouse

Order -> ShipmentIn

1. Read `contract.json`. Every rule marked `confirm` waits for you: correct it if needed, then `bloodline approve DIR`, with the names of the values or `--all`.
2. See what a real record becomes, without sending it: `bloodline try DIR record.json`.
3. Copy `send-to-bloodline.ts` into the source app and call it where the record is complete. It writes the values that the rules use to a folder of its own in `bloodline-unsent` and returns; what waits there is sent even after a restart. The place looks like src/orders.ts:62. Check that the record is already saved there:

       await onOrderPaid(order);
       await sendToBloodline(order, String(order.id));

   Where another integration's sender has that name already, give this file another one, and import its function under another name.

   When a rule in `contract.json` starts to use another value of the record, run `bloodline sender DIR`: it brings this file up to date, here and in the source app.
   If the record can change later, call `sendToBloodline.change(..)` there, with the same key. `POST` only creates: for changes, `to` in `contract.json` needs `change`, such as `{"method": "PATCH", "url": "http://host/orders/{@id}"}`, where `{@id}` is the id that the destination gave the record. `bloodline connect` on the same two apps looks for that by itself. Until then a change of a delivered record stops, and the window says so.
4. Copy `once_per_key.py` next to the destination app and add `app.add_middleware(OncePerKey)`, if it is a FastAPI or Starlette app that doesn't recognise repeated requests by itself.
5. If the destination asks for a key, say in which header in `contract.json`, as `"auth": "Authorization: Bearer {key}"` inside `to`, and write the key in a file named `key` here. Git leaves it out.
6. `bloodline run DIR`, and `bloodline status DIR` to see what happened.
7. Keep `contract.json` and `shapes.txt` in version control, and run `bloodline check DIR` when either app changes: it says which rules no longer fit the code.
