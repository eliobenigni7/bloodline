# What happens to a record

A new record goes from one app to the other. That is where every integration starts, and for many it's enough. The rest is here, each part to add when you need it: `connect` proposes it where the apps can do it, and stays silent where they can't.

| You want | Go to |
|---|---|
| Later changes to follow | [Records that change](#records-that-change) |
| The destination's news back in the source | [What comes back](#what-comes-back) |
| Only some records, values from elsewhere, one record per line of an order | [Only some records, looked up values, a record per item](#only-some-records-looked-up-values-a-record-per-item) |
| A third app after the second | [More than two apps](#more-than-two-apps) |
| What was in the source before | [What was there before](#what-was-there-before) |

## Records that change

An order is paid, moved, shipped. When the destination has an endpoint such as `PATCH /shipments/{id}`, `connect` finds it and asks whether changes should go there too. If you say yes:

- If that endpoint takes values that a new record doesn't have, such as a `status`, it asks for their rules like any other.
- It finds the places where your code changes a record that is there already, lists them, and puts a line in those you choose: `sendToBloodline.change(order, ..)` or `send_to_bloodline(order, .., change=True)`.
- Bloodline keeps the id that the destination gave each new record, and sends the change to that one. Changes go in order, after the record itself, also when either app was down in between. A record saved again with the same values sends nothing.
- A record from before the integration was never sent, so its change makes nothing and is left alone. `status` counts those.

| In the source app | The changes that it recognises |
|---|---|
| Django | `save()` of a model that was looked up or handed to the function, or in a method of the model; a serializer made with an existing record; viewsets and update views that leave it to the framework |
| SQLAlchemy | `commit` and `refresh` of a record that was looked up |
| TypeScript | `save` of a record that was looked up, `update` of Prisma, `patchAndFetchById` and `updateAndFetchById` of Objection, `findByIdAndUpdate` of Mongoose with `new: true`, `update` of a Sequelize record, `update(..).returning()` of Drizzle, and functions of a repository such as `updateOrder` that give the record back |

A place that changes rows without giving them back, as `updateMany` or `queryset.update` do, is named with the reason, and nothing is sent from it. In the destination it finds the endpoint in FastAPI, Express, NestJS and Django REST.

For an integration that you already have, run the same `connect` again. What it writes in `contract.json` is `change`:

```json
"to": {"app": "path/to/warehouse", "type": "models.py:ShipmentIn", "method": "POST", "url": "http://127.0.0.1:8001/shipments",
       "change": {"type": "models.py:ShipmentPatch", "method": "PATCH", "url": "http://127.0.0.1:8001/shipments/{@id}", "id": "", "fields": []}}
```

`{@id}` stands for the destination's id. `id` says where its answer to a new record has it, such as `data.code`; when it's empty, the usual names are tried, and then the `Location` header. `fields` are the rules for a change; without any, they are those for a new record. When the answer has no id, a change stops and says so.

Some destinations know a record by a value of yours, and make or change it at the same address. Then no `change` is needed, but that address with `PUT` or `PATCH`:

```json
"to": {"app": "path/to/warehouse", "type": "models.py:ShipmentIn", "method": "PUT", "url": "http://127.0.0.1:8001/shipments/{client_reference}"}
```

`{client_reference}` is a value that the rules fill. Values may stand only after the host, so a record never decides where it's sent.

## What comes back

The shipment leaves, and the order should say so. When the source has an endpoint such as `PATCH /orders/{id}`, `connect` finds it and asks whether a change in the destination should change the source's record too. If you say yes:

- It proposes only what the destination alone knows, such as a status or a tracking code. What came from the source stays the source's own, unless you choose otherwise.
- It puts a line where the destination's code changes a record, as it does [in the source app](#records-that-change), with a sender of its own beside it. Where the code doesn't tell, as with plain SQL, you can point at the line, as in `main.py:62 shipment`. Then the usual answer to the whole question is no, and it says what you'd have to add.
- Bloodline finds the source's record from the id that the destination gave, and changes that one. News that comes before the destination has answered the delivery waits for the answer.
- A record that Bloodline didn't deliver is left alone. `status` counts those, and shows the way back on a line of its own.
- What Bloodline changes never comes back as news, whichever way it went. Its requests say who sent them, and the senders mark what is saved while the app answers one.

An app may save only after it has answered, in a job. Then the mark is lost, and if both apps do that and the rules use a value that each save changes, one change would go round for ever. So when one record has gone back and forth 20 times within an hour, its next event stops, with the names of the values that keep changing. Other records go on. Changes on one side only never count, however many, and two people would have to change the same record ten times each, in turn. A loop whose steps take longer than three minutes on average isn't noticed. To keep the mark, let the job take along what it was asked in: `queue.push(AsyncResource.bind(job))` from `node:async_hooks`, or `contextvars.copy_context().run` in Python. A worker in another process can call the app's own endpoint and pass the header `Bloodline-Echo` on. Or take the value that keeps changing out of the rules. After that, `retry` sends the record again and counting starts anew.

A change that stopped on its way back needs you like any other, and so does a record that went round. The [alerts](running.md#leave-it-running), `/health`, `/ready` and `/metrics` tell of both ways, and `log` marks each row that is about the way back with `back`. `retry` alone sends again what stopped either way. An order and a parcel may have the same key, so for a single one of the way back, or a time, add `--back` to `retry` and `drop`.

The way back has rules, but no conditions and no lookups, and it can't be used where each item of a list became a record of its own: the contract says so when you try.

The way there never waits for the way back. Until the destination has its sender, or the source its key in `back/key`, the integration runs all the same, and `connect`, `status` and `check` say what is missing and where it goes.

A status such as `to_prepare` may have no equal in the source. Press Enter when `connect` asks for it, and nothing comes back for it: in `contract.json` its case then has `"leave": true`. What else changed still comes back, and when nothing is left, the change is left alone and `status` counts it. A value without a case stops as before, since nobody has said what it means.

Without such an endpoint, `connect` says so in one line. For an integration that you already have, run the same `connect` again. By hand, write `back` in `contract.json`; then `./bloodline sender my-integration` makes the sender for the destination in the folder `back`:

```json
"back": {"from": "models.py:Shipment", "type": "src/types.ts:OrderChange", "method": "PATCH", "url": "http://127.0.0.1:3001/orders/{@key}",
         "fields": [{"to": "status", "status": "ok", "required": true, "kind": "choice", "from": ["status"], "steps": [{"op": "map", "cases": [{"is": "to_prepare", "then": "paid"}, {"is": "shipped", "then": "shipped"}]}]}]}
```

`from` is the type that the destination hands over, `type` what the source takes in. `{@key}` stands for the source's own id. If the source wants a key or a login, `auth` and `login` say so as they do in `to`, and the secret goes in the file `back/key`; [`headers`, `body` and `sign`](sources.md#services-without-code) work too. `id` is where the destination's answer to a new record has its id, as in `change`. `./bloodline try my-integration shipment.json --back` shows what would come back.

## Only some records, looked up values, a record per item

What stands between a record and the rules is set on the page of the rules in `connect`, in the window too, or in `contract.json`. All of it is data from closed lists, like the rules. `demo/test-logic.mjs` goes through it with real processes.

### Only some records

Write `only status is paid` on that page, or in the window press **Send only some, or look a value up first** and then **Which ones**. With an AI your wish can say it: "only paid orders" becomes a condition, which stands on the page like a rule and does nothing before your yes. A condition that the code doesn't bear out is told and left out.

```json
"only": [{"value": "status", "is": "one_of", "arg": "paid, shipped"}, {"value": "total", "is": "greater", "arg": "100"}]
```

All of them have to hold. `is` can be `is`, `is_not`, `one_of`, `has_value`, `is_empty`, `greater`, `less`, `contains` or `starts_with`. Numbers are compared exactly, texts as they are written. A missing value only meets `is_not` and `is_empty`. A list can be asked for `contains`, `has_value` and `is_empty`.

A record that doesn't meet them is left out. That isn't an error, and `status` counts it. What follows when it changes:

- A later version that meets the conditions goes, as a new record if none went before.
- When a version was delivered and a later one no longer meets the conditions, nothing is sent. What the destination has stays as it is, and `status` says how many of those there are. If the destination should hear of a cancelled order, let the condition include it.
- After you change a condition, `./bloodline retry my-integration --left` holds those that were left out against the new one.

It's the same for records that Bloodline [reads from a list or gets as messages](sources.md#without-touching-the-source-app): one that was left out is looked at again only when it changes. What the list holds at the first look and already meets the conditions was there before the integration, so it stays out, unless `start.all` lets it in. What doesn't meet them yet counts as left out, and goes as a new record once it changes and does: an order that is open at the first look goes when it's paid. Where only a lookup could tell, or a condition can't be held against the record at all, the record stays out: an old one is never sent unasked. Of those left out at the first look only the key and a digest are kept, so `retry --left` doesn't bring them back.

### Values looked up first

When a rule needs something that the record doesn't have, such as the destination's id of a customer, a lookup gets it before the rules run. On the page, write `lookup customer http://127.0.0.1:8001/customers?email={buyer.email} data[]`, or only `lookup` to be asked.

```json
"lookup": [{"name": "customer", "url": "http://127.0.0.1:8001/customers?email={buyer.email}", "take": "data[]", "missing": "stop"}]
```

The rules and conditions then read `@customer`, or a part of it such as `@customer.id`. The address is asked with `GET`. Values of the record, or of a lookup before it, stand in braces, and only after the host. `take` says where the answer has the value; a list on the way there must have exactly one item, since of two nobody knows which one is meant. When nothing is found, which is also what a 404 says, `stop` stops the record and `empty` goes on without the value. When the server is down or busy, it's tried again like a delivery, and the record waits. The same address is asked once for an event, and nothing is asked for a record that the conditions leave out anyway. The destination's key or sign-in, its other headers and its signature go along only when the address is on the destination's own server.

### A record per item

Where the destination takes one thing at a time, `connect` proposes that each item of a list becomes a record of its own. You can also write `each lines` on the page.

```json
"each": "lines[]", "each_key": "lines[].id"
```

A rule, a condition or a lookup that reads `lines[].sku` then reads that item's, beside the values of the whole record. `first`, `count` and `sum` still work on the whole list. `each_key` tells the items apart; without it their place in the list does, so an item that moves counts as a change of two. Don't change either once records have gone out, or the items count as new.

- Each item goes with an `Idempotency-Key` of its own, `ORDER/ITEM`, the same however often it is tried and whichever version of the order it first came with. Only a later change of that item has the version in it, `ORDER#2/ITEM`, since the destination would take it for a repeat otherwise.
- What arrived is noted at once, item by item. After a crash only the rest is sent, and the one that was on its way goes again with the same key.
- One that is refused doesn't hold up the others. The event then stops with the reason, and **Retry event** or a corrected order sends only that one.
- When the order changes, only new items and those whose values differ are sent: as a change if the destination can [change records](#records-that-change).
- An item that is no longer in the list stays in the destination, as deleted records do. `status` counts them.

### More steps

After a value and a `|` come steps, wherever `connect` asks for one: `deliveryCode | split - | item 2`, `price | divide_by 1.22 2`, `payments[].amount | filter kind is refund | sum`.

| Step | What it does |
|---|---|
| `split`, `item` | A text into a list at every `arg`; the item with that number, `-1` for the last |
| `replace` | Every `is` of its `cases` becomes the `then`; `replace -=` takes the dashes out |
| `substring`, `pad`, `length` | Characters `2-5`, `3-` or `last 4`; `8 0` fills up with zeros in front, `20 right` with spaces after; how many characters |
| `absolute`, `divide`, `divide_by` | Without the minus; `a / b`, to `arg` decimals; `1.22 2` divides by 1.22, to 2 decimals. Halves go away from zero |
| `add_days`, `moment` | `30` or `-7` days; a moment as `dd/mm/yyyy hh:mi:ss Europe/Rome`, with `mi` for the minutes and `zz` for the time zone |
| `filter`, `sort` | The items for which a condition holds, on `it` or on another value of the same item, as `kind is billing`; by `it` or another value, with `down` for the largest first |
| `default_when` | A value for when there's none, depending on another one: `default_when country is US = NA` |

`try` asks the lookups for real, since the rules read what they give, and says beside the result what was found, which conditions hold and why a record would be left out. It sends nothing. `check` also looks at the values that only conditions and lookups read, and says when a condition asks for a choice that the code no longer has.

## More than two apps

A paid order makes a shipment in the warehouse, and then an invoice in the accounts that carries the shipment's number. `connect` asks for this in one line, after the first two apps are agreed: Enter means that's all; the folder of a third app, or its OpenAPI description, goes on to it. It then goes through that app's values, address and key like the first one's, and asks again. To add an app to an integration that you already have, run the same `connect` on it. An idea of the AI may have three apps from the start. `demo/test-chain.mjs` goes through all of this with real processes.

What the warehouse answered stands beside the record's own values, as `@to.number`: `@to` is the first destination, and the later ones go by their names, as `@accounts.id`. `connect` proposes such a value where it fits better than one of the record. If the warehouse's code doesn't say what it answers, it tells you, and you can type the value.

```json
"then": [{"name": "accounts", "to": {"app": "../accounts", "type": "models.py:InvoiceIn", "method": "POST", "url": "http://127.0.0.1:8003/invoices", "auth": "X-Api-Key: {key}"},
          "only": [{"value": "total", "is": "greater", "arg": "0"}],
          "fields": [{"to": "order", "status": "ok", "required": true, "kind": "text", "from": ["id"]}, {"to": "shipment", "status": "ok", "required": true, "kind": "text", "from": ["@to.number"]}]}]
```

Everything that `to` can have works there too, `change` and `login` included, and so can the lookups. One on a destination's own server is asked with that destination's key, so when it needs one, only that destination's rules can use it: the contract says so when you try. What only this one needs, such as its key, is in the folder `then/accounts`.

- **Each destination gets the record once.** It has an `Idempotency-Key` of its own, `ORDER/accounts`, and what arrived is noted at once. After a crash or an outage the record goes on from the destination that is missing. One that has confirmed isn't asked again; only a request that was on its way when the process died goes out twice, with the same key.
- **One that refuses stops the record there.** What comes after it waits, and what was made before it stays: nothing is undone by itself, and somebody has to decide. `status`, `log` and the [alerts](running.md#leave-it-running) name the destination. Once it's put right, `retry` goes on from there.
- **A later version of the record waits while an earlier one is on its way.** If the earlier one stopped halfway, the later one takes over: it changes what is there already and makes what is missing. A destination that would get the same as before isn't asked.
- **Conditions of its own.** The conditions of the integration decide on the whole record, those in `then` on that destination only. The next ones still go, unless they need what it would have answered. One that was left out goes when a later version of the record meets the conditions.
- **Records from before stay out.** When you add a destination, records that were already delivered aren't sent to it, not even when they change. To send a single one there all the same, use `retry KEY --delivered`: the earlier destinations then get a repeat with the same key. The name tells which records a destination has had, so don't change it later.
- **Only what later rules use of an answer is kept**, and it's erased with the bodies, after `keep_days`. If a record changes after that and a rule needs the answer, it stops and says so. If a rule asked for a value that wasn't in the answer, correct the rule, then `retry KEY --delivered` asks the earlier destinations once more, with the same keys. It says what that means and asks first.

The last destination may be the app that the record came from, to write the invoice's number into the order. That isn't taken for news, as long as a line in that app's code sends the records. With `each` there's no single answer to go on with, so the two don't go together, and only the first destination can have a [way back](#what-comes-back). Apps that don't need each other's answers are better off with an integration each: then one that's away doesn't hold up the other.

## What was there before

An integration starts with what comes from then on. When Bloodline [reads a list](sources.md#without-touching-the-source-app), what is in it already can go too: `connect` asks, and later there's a command for it.

```
$ ./bloodline history my-integration --since 2026-01-01
3013 records are at https://shop.example.com/api/orders, and 2950 of them would go to warehouse: 13 came to Bloodline already, 50 aren't from that time, going by created_at.
The first 3 become:
...
Send these 2950, after whatever is new? [y/N]
```

It says how many there are, shows what three of them become, and how many would stop because a rule finds nothing in them. Nothing goes before your yes. Then:

- **What is new comes first.** An old record leaves only when nothing of the day is due, and the old ones take up half of `at_once` at most.
- **Nothing goes twice.** What Bloodline delivered already is left out. A record that changes while it waits goes once, as it is then. What the destination has from elsewhere Bloodline can't know, so it would make a second one of that: it says so.
- **It goes on** after a crash, a restart or an outage. `history my-integration` and `status` say how far it is.
- **You stay in charge.** `--pause` holds the old ones back, `--resume` lets them go on, and `--cancel` leaves the rest out as if you had never asked. What was delivered stays there.
- **They are events like any other**, with the same log, retries, messages and [conditions](#only-some-records-looked-up-values-a-record-per-item).

Without them `history` first asks which should go: those since a day, all or none, with how many beside each answer. None is the usual one, since what was sent by mistake can't be taken back. Any other day can be typed. If the name of no value says that it's the one, it asks which; if no value holds a date, it says so and doesn't ask. Then come the count, the examples and the yes. The window does the same, under **Records from before**.

`--since` and `--until` take a day, a moment or a time ago, and go by when a record was made or, where it doesn't say, by when it changed. `--by placedAt` names another value. Without a list to read, as when a line in the source app sends its records, `history` says in one line what is missing.

With [files and tables](sources.md#files-databases-and-mail) it's the same. Of files every row that is still in them can go, but not twice from two files with the same content; wrong rows were told of when the file came in. Of a table every row can go, read by the column that grows. It also says beforehand what your yes does at the destination: a row of a table with the same key is written over, and by mail each old record is a message to somebody.

### If the first look is cut short

At the first start Bloodline looks at the whole list to tell what was there. It notes each page at once, with the moment when it began, by the source's own clock. So a crash or a stop halfway loses nothing: what came meanwhile goes when it's back. It tells by the time at which a record was made, such as `created_at`. Where a list has no such time, Bloodline can't tell a new record from an old one that it hadn't reached yet. Then it doesn't guess: it says how many there are, in its log and in `status`, and `./bloodline history my-integration --unsure` sends just those. Files help it: what is in one that nobody touched since the look began was there.

### Many in one request

Some destinations have an endpoint for that. `connect` finds it in the code of an app when it says what became of each record, and offers it for the old ones. In `contract.json` it's `batch`:

```json
"to": {"app": "path/to/warehouse", "type": "models.py:ShipmentIn", "method": "POST", "url": "http://127.0.0.1:8001/shipments",
       "batch": {"url": "http://127.0.0.1:8001/shipments/bulk", "items": "shipments", "most": 100, "wait": "", "results": "results"}}
```

| In `batch` | What it says |
|---|---|
| `url` | The endpoint, on the same server as `to.url` |
| `items` | Where the list goes in the body, as `data.shipments`. Empty when the body is the list |
| `most` | How many go together: 100 unless you say otherwise, at most 1000 |
| `wait` | How long a record of the day waits for others, such as `5s`. Empty, only the old records go in lists |
| `results` | Where the answer tells of each record, or `[]` when the answer is that list. Empty when it doesn't tell: then a yes is for all of them |
| `match` | How to tell the results apart when they aren't in the order in which the records were sent: `client_reference=reference` is a value that is sent and the one in a result that is the same |
| `error` | The value that a result has only when its record was refused. Empty, Bloodline goes by a `status`, `ok`, `success`, `error` or `errors` in it |

Each record keeps its own outcome. One that is refused stops alone, with its reason, and the others are delivered, each with the id that later [changes](#records-that-change) need. A list without a clear answer goes again just as it was, under the same `Idempotency-Key`, also after a crash. One that is refused as a whole, without a word on which record is to blame, goes record by record. So does whatever is sent again later, and every change. In the log and the numbers each record of a list counts as a try. Lists don't go together with GraphQL, forms, `PUT`, a record per item, a further destination, or a file, a table or mail as the destination, and `check` doesn't look at their endpoint.
