# <img src="docs/bloodline.svg" width="32" height="32" alt=""> Bloodline

**Connect two apps by pointing Bloodline at their source code.** `bloodline connect shop warehouse` works out how a record in one app becomes a request to the other, asks what the code doesn't say, puts the pieces in place and runs. When the record changes later, the change can follow it. Nothing uncertain takes effect before you approve it.

![The Order building opens into individual floors. Floor 07 holds customer.email. Two other buildings open together to trace a rule from report_no to supportingDoc.](docs/exploded.gif)

One district per app, one building per type, one floor per field. Open `Order` and pull out floor 07 to see where `customer.email` goes. Follow an artery to see which orders arrived. **Amber means a person needs to act.**

[Watch the exploded view in full resolution](docs/exploded.mp4) · [18-second simulation](docs/showcase.mp4) · [Build and run](#try-it) · [Explore the city](#explore-the-city) · [Connect your own apps](#connect-your-own-apps)

> [!WARNING]
> Bloodline is an early prototype, written in [Blood](https://github.com/anomalyco/blood), a language that is itself pre-alpha. Try it on copies of your apps, not in production.

## Try it

You need [Blood](https://github.com/anomalyco/blood#get-started) 0.0.25 and, for the demo warehouse, Python 3.12 or later. Build the command line and the window from this folder:

```sh
blood pkg fetch
blood build bloodline.main
blood build city.main -o bloodline-city
```

For a quick look, run `./bloodline-city --showcase`. This read-only simulation loops through a delivery, an unavailable destination, a refusal and a recovery. One rule stays open for review. It uses six in-memory apps, makes no network requests and never opens integration folders or queues.

### Send a real order

The demo is a coffee shop's backend in TypeScript and a warehouse in Python that know nothing of each other. Their integration is already made and approved, in `demo/integration`. See what an order becomes, without sending it:

```sh
./bloodline try demo/integration demo/integration/record.json
```

Now run it for real, with each of these in a terminal of its own:

```sh
python -m pip install -r demo/warehouse/requirements.txt
python demo/warehouse/main.py
```

```sh
./bloodline run demo/integration
```

```sh
./bloodline-city demo/integration demo/invoicing
```

Hand Bloodline an order and watch it cross the city. In Windows PowerShell write `curl.exe` instead of `curl`.

```sh
curl http://127.0.0.1:8787/events -H "Content-Type: application/json" -H "Idempotency-Key: order-1" --data-binary "@demo/integration/record.json"
```

The shipment is now at <http://127.0.0.1:8001/shipments>. Send the same key again and nothing happens: it's the same event. Stop the warehouse, send another key, and the drop waits at the gate until the warehouse is back.

The other integration in the window, `demo/invoicing`, isn't finished on purpose. It has 18 rules to approve and three values that Bloodline says it can't work out.

## Explore the city

[![Two orders have stopped at the gate between the storefront and the warehouse. The other route needs 18 approvals and three missing rules.](docs/city.png)](docs/city.png)

Select an artery to see both endpoints and the counts reported by the runtime. A drop waits before the gate until Bloodline observes an outcome. A destination that doesn't answer gets another attempt automatically. A refusal needs a decision. A burst of events can share a count.

The page beside the city opens with the one thing that matters now, in a sentence, and one button in amber that is the usual answer. The route, the numbers and the rest follow. **More** has what you don't need every day.

[![The selected Order to ShipmentIn route and its delivery history](docs/route.png)](docs/route.png)

| Inspect a field | Review a rule |
|---|---|
| [![Order floor 07 highlights customer.email](docs/architecture.png)](docs/architecture.png) | [![Tracing report_no to supportingDoc with both source locations](docs/approve.png)](docs/approve.png) |
| Select a building. Click a plate, its label or a row in the **Floor index**. The wheel and **↑ / ↓** move between fields. Up to seven floors open at once. The index follows your selection in pages of 40. | Choose **Review rules** to see the change, reasoning and source locations. When both ends are known, **Locate fields in city** opens the two buildings side by side. The red line shows the rule. Use the wheel to cycle through its inputs. |

| Before retry | After delivery |
|---|---|
| [![The service rule has no case for express, with three orders stopped](docs/stopped.png)](docs/stopped.png) | [![The recovered order brings the delivered count to seven. Two unrelated orders still need attention.](docs/recovered.png)](docs/recovered.png) |
| In a copy of the demo we removed the `express` case. The button in amber says **Change the rule**, since sent again the order would only stop again. Once the rule is right, **Retry event** is the one in amber. | The retry put the order back in the queue. The delivered count rose from six to seven when the warehouse accepted it. |

[![An order goes from the shop to the warehouse and on to the accounts. One has stopped at the first gate, and one on its way back. The page says why, who has it already, and offers to send it again. Beside them run a test and a live integration, a folder of files and a database.](docs/chain.png)](docs/chain.png)

Whatever an integration has shows in the same language, and what it doesn't use isn't mentioned. Point at an artery or select it, and each thing beside it says what it is. **City key**, below the list, names what your city has:

| In the city | What it is | On the page |
|---|---|---|
| An artery that goes on from the second building | [More than two apps](#more-than-two-apps). Each stretch has a gate, and a drop waits at the one where its record stopped | One stop below the other, and beside a stopped event who has it already |
| A pale lane the other way | [What comes back](#what-comes-back) | Its own numbers, and its own stopped events |
| A dial or a hatch at the source | Bloodline looks there every so often, or messages are posted | How they come, and when it looks next |
| A tank at the source | [Old records](#what-was-there-before) on their way | How many and how far, with **Pause**, **Go on** and **Call off the rest** |
| A drain before the gate | [Conditions](#only-some-records-looked-up-values-a-record-per-item): what they leave out falls in | How many were left out, or given up by a person |
| Drums, sheets or an envelope on the roof | A database, files or a mailbox. A service is a closed block | |
| Water instead of blood, and a sign | [A test](#test-and-live), beside its live one | **TEST** or **LIVE** beside the name, and how many changes aren't in live yet |
| An amber gate | Something needs you: an event stopped, a key is missing, a server lets nobody in or offers no encryption, an app has been away for long. An amber **!** at the source: its list can't be read, or nothing has come for too long | What it is, since when, and what to do |

Press a number to see the latest events behind it, and **What happened to it** for all the tries of one event, with what the destination said. **Give it up** asks why, and the log keeps the reason. Under **More** are what happened lately, the versions with who changed what, each with the way back to it, the rules, the keys, who is told, the records from before, and the test. Whatever changes something shows what it will do and asks first, and is in the [trail](#who-did-what).

| Control | Action |
|---|---|
| Drag or scroll over the city | Pan or zoom around the pointer |
| **F2** | Frame the selected route or reopen the selected building |
| **Home** or **Ctrl/Cmd+0** | Close the exploded view and fit the city |
| **Esc** | Clear the selection and return to the overview |
| **F4** | Show or hide the inspector and keep that choice |
| **F6** or **Shift+F6** | Select the next or previous route |
| **Tab** | Move through controls |

In the live overview, the inspector retracts after five quiet seconds when all routes are healthy. A selection or incident brings it back. Pressing **F4** takes over that behavior.

Add `--reduced-motion` to either launch command to open floors instantly and turn off camera transitions and drop animations. Counts, gate states and decisions remain visible.

## Connect your own apps

Open `./bloodline-city` without a folder. The first time, it looks around by itself:

1. **Your apps.** It finds the apps in your home folder and says what each one is, what it holds and how many endpoints it has. This happens on your computer, and nothing leaves it. Each app rises as a district in the city beside the page, with a building for each record it holds. You untick those that don't matter, and can add a folder.
2. **Ideas.** The AI that you choose reads those apps together and proposes up to six connections. The most useful one is on show, and its artery is lit in the city: what happens, what it saves you, what to look out for. One whose record or endpoint isn't in the code is left out. Press another one, in the list or in the city, to look at it. Say what you want in your own words and it looks for that instead.
3. **Values, address, code, start.** Press **Connect them**: the city keeps those two apps, and only what the AI couldn't settle is asked. One answer stands out wherever there is a usual one. A required value without a rule shuts the gate on the artery, and the artery lights up when the integration starts. Nothing in your apps changes before you have seen the lines and said yes.

[![The city of the four apps that were found. The artery from the shop to the warehouse is lit, and beside it the page proposes that every paid order becomes a shipment.](docs/discover.png)](docs/discover.png)

The ideas that you didn't take wait under **See ideas**, at no further cost. Without an AI you pick two of the apps that it found and answer more questions. `./bloodline discover` does the same at a terminal, and `./bloodline discover FOLDER` looks only there. To choose two folders yourself, press **Connect two apps**.

[![The shop and the warehouse with the artery between them. Its gate is shut, with a 1 on it: of what the warehouse will get, listed beside the city, one required value is still missing.](docs/connect.png)](docs/connect.png)

The window asks the same questions as the command below and writes the same files, into `~/Bloodline`. An integration then has its own page, with **Start** and **Stop**, and under **More** also **The rules**, **Check the apps**, **Try a record** to see what the destination would get without sending it, and **The lines in the apps**, which brings the sender up to date. Close the window halfway and **Go on connecting** picks up from there. **Open an integration from a folder** adds one made elsewhere.

What you start in the window runs while the window is open.

Or one command, with the folders of the two apps:

```sh
./bloodline connect path/to/shop path/to/warehouse
```

It reads the code of both and asks only what the code doesn't say:

1. **What to send.** Pick a record from a short list, or type a word such as `order`.
2. **The values it can't be sure of.** Answer with a number, a name or a small sum. It knows units, dates and lists of choices, so it asks what `standard` becomes and offers `ECO` and `PRI`.
3. **One page with everything that will be sent**, to correct or accept. What stays out is listed too.
4. **Where the warehouse answers.** It works out the endpoint, prefixes and versions included, and proposes the address. If the warehouse wants a key, say in which header. If it wants a name and a password, answer `login`: it finds where to sign in.
5. **Whether changes go too.** If the warehouse has an endpoint that changes what it was sent, it offers to use it: see [records that change](#records-that-change). If the shop has one, it offers that changes [come back](#what-comes-back). Then it asks whether the record goes on to [another app](#more-than-two-apps).
6. **The lines that go into your apps.** You see each of them first. If you say no, nothing is touched.

```
declared_value.amount  text, required
  > subtotalCents - discountCents
  subtotalCents counts cents. Does declared_value.amount want whole units, so 1990 becomes 19.90? [Y/n]

To connect them, these lines go into your apps, and nothing else:
  shop/src/send-to-bloodline.ts  (new file)
  shop/src/orders.ts
    1 + import { sendToBloodline } from './send-to-bloodline.ts';
    64 +   await sendToBloodline(order, String(order.id));
  warehouse/once_per_key.py  (new file)
  warehouse/main.py
    3 + from once_per_key import OncePerKey
    22 + app.add_middleware(OncePerKey)
Write them? [Y/n]
```

Then it starts. Restart the two apps, and the next order arrives. Stop halfway and the same command goes on from where you were. Run it again later, and it offers what the integration doesn't do yet.

**Let an AI do most of it.** `connect` and the window first ask which one should help. Say in your own words what should happen, or nothing at all, and it reads both apps and proposes which record goes, what it becomes and at which endpoint. After your yes it works out the values, conversions included, and you check its page. There are three ways, and it uses the same rules with each:

| | What it needs | `--agent` |
|---|---|---|
| Claude Code | [Claude Code](https://claude.com/claude-code), signed in | `claude`, or `claude:MODEL` |
| Codex | [Codex](https://developers.openai.com/codex/cli), signed in | `codex`, or `codex:MODEL` |
| Built in | Nothing to install, only an API key from platform.claude.com. `connect` asks for it and keeps it in `~/Bloodline/ai/key`, or set `ANTHROPIC_API_KEY` | `api`, or `api:MODEL` |

With `--agent` alone it takes the one used last. All three only read: Claude Code and the built-in one get tools for nothing else, and Codex runs in its own sandbox, without a network and with only the apps that you chose to read. What they read goes to Anthropic, or to OpenAI with Codex, under your account. There are at most three requests for an integration, and one each time that it looks for ideas. Claude Code and the built-in one stop at about 1 USD each, Codex only at 10 minutes. The demo above cost 0.40 USD and 80 seconds with Claude Code. The built-in one uses Claude Opus 5.6, which needs an account that lets Anthropic keep data for 30 days, and lets another Claude model answer if that one declines a request; `api:claude-sonnet-5-6` costs less.

A type that Bloodline can't read by itself, such as a body checked by hand, the AI can describe. Each value counts only if the line it quotes is really there; they are kept in `found.json`, and `check` looks those lines up again.

**What it writes.** The integration is a folder, `shop-to-warehouse` unless you give a third argument:

| File | What it's for |
|---|---|
| `contract.json` | The rules, one for each value of the destination |
| `send-to-bloodline.ts` or `send_to_bloodline.py` | The sender for the source app, with the list of the values that it lets out |
| `once_per_key.py` or `once-per-key.ts` | A guard against duplicates for the destination |
| `shapes.txt` | What both apps looked like when the rules were made, for [`check`](#when-the-apps-change) |
| `README.md` | Where each piece goes, for when you'd rather do it by hand |
| `key` | The destination's key, or the name and the password to sign in with, if it wants them. Git leaves it out |
| `to/`, `from/`, `tokens` | Only for a [service](#services-without-code): the copy of its description, and what OAuth 2 gave. Git leaves the second out |
| `back/` | The sender for the destination, if changes [come back](#what-comes-back), and the source's `key` and `tokens` if it wants them |
| `tell` | The address that hears of it when [something needs you](#leave-it-running), if you gave one. Git leaves it out |
| `audit/` | [Who did what](#who-did-what). Git leaves it out |
| `live/` or `test/`, `live.json` | Only with [a test and a live place](#test-and-live) |

**Where it sends from.** It looks for the places where your code saves a new record and puts the line there, after what belongs to the record and before the function returns. If there are several, such as a web page and an API, you choose which ones.

| In the source app | What it recognises |
|---|---|
| Django | `save()` of a serializer, a form or a model, `objects.create`, `order.payments.create`, `get_or_create`, and viewsets and create views that leave saving to the framework |
| SQLAlchemy | `add`, `commit` and `refresh` in one function |
| TypeScript | `create`, `save` and `insert` of Prisma, TypeORM, Mongoose, Sequelize, Objection, Drizzle and repositories of your own, with or without `;`. What is saved without a name, as in `await orders.create(..)`, gets one |
| All | A function such as `createOrder` that says in its signature that it gives back an `Order` |

With Django the record goes out as your serializer shows it, once its transaction is over, and never if that is undone. With Prisma, TypeORM, Objection and Knex the line gets the transaction, and does the same; a relation that a rule needs, such as an item's category, is read along, with Prisma only the values that the rules use. Prisma doesn't say when a transaction ends, so the file listens inside it: that works with versions 4 to 7, and a version where it no longer does is in the app's log. With the other TypeScript libraries it can't know: when the save is inside a transaction, `connect` says so. Sending never breaks the app: what can't be sent is in its log. When it finds no place, point at one, as in `src/orders.ts:62 order`, or add the line yourself, as the folder's `README.md` shows.

When it finds no place but an endpoint that lists the records, or you'd rather leave the source's code alone, Bloodline [fetches them by itself](#without-touching-the-source-app).

**GraphQL.** When the destination has a schema, in `.graphql` files or in its TypeScript, its mutations are offered like any other type: a `Buyer` becomes `createCustomer`, and the values fill `input.firstName` and the rest. `connect` asks at which path GraphQL is answered, since no schema says it, and proposes what it finds in the code. A GraphQL server also says no with status 200. So the request asks for the type of the answer and for `errors`, `userErrors` or `success` where the schema has them, and only the answer that is the record counts as delivered. `EmailInUse` stops the event, and the window says why. An app that keeps its schema only in code, as NestJS, type-graphql, Strawberry and Graphene can, has to write it to a file first: `connect` says how.

**Signing in.** Many apps have no key to give out, only a login. `connect` looks for it in the code: a type with a name and a password at an endpoint such as `/auth/signin`, a GraphQL mutation, the token views of Django REST, FastAPI's form. You confirm the place and give the name and the password once. Bloodline then signs in by itself, keeps the token in memory only, and gets a new one before it runs out, or when the destination stops taking it. The record that was refused for it goes again at once. When signing in itself is refused, `status` says why; that isn't tried again for 5 minutes, or until you change the file `key`, so that the account doesn't get locked. Then `./bloodline retry my-integration` sends what stopped. Give Bloodline an account of its own, with no more rights than it needs.

**A service instead of an app.** Where a folder is asked for, `connect` and the window also take the OpenAPI description of a service, a file or its https address: see [services without code](#services-without-code). They also take [files, databases and mail](#files-databases-and-mail).

**More than one destination.** Run `connect` again, from the same app to another one: each integration gets a free port, a waiting folder and a sender of its own, and its line goes beside the first, as `sendToBloodlineShopToCrm(..)` where the name is taken. Records of one never reach the other, and one destination that is down doesn't hold up the rest. `./bloodline run shop-to-warehouse shop-to-crm` runs both in one process.

**What leaves the app.** Only the values that the rules use, those that wait for your yes included. The sender drops the rest before it writes anything, so a password's hash that was loaded with a customer stays where it is. The list is the line `const used = ..` of the file. When you let a rule in `contract.json` use another value, run `./bloodline sender my-integration`: it shows what changes in the app's copy and writes it after your yes. Until then an event that lacks the value stops and says which one, instead of arriving without it.

### Services without code

A service such as a payment provider doesn't show its code, but many publish what they take and give in an OpenAPI description. That stands in for the code of either app, or of both:

```sh
./bloodline connect path/to/shop https://api.example.com/openapi.yaml
```

```
Where does example answer? Enter for https://api.example.com/v2 >
  Each request says X-Tenant: main, as the description has it.
  example wants OAuth 2: Bloodline signs in as an app of its own, as its description says.
  It gives tokens at https://id.example.com/oauth/token.
The client id that example gave you >
The client secret, which shows as you type >
  Signed in at https://id.example.com/oauth/token. What it gave is in shop-to-example/tokens, which only you can read and git leaves out.
```

It reads OpenAPI 3.0 and 3.1 and Swagger 2.0, in JSON or YAML, and only asks what they leave open. Matching, conversions, changes and `check` work as with an app. With code at hand, give the folder: the code says more than the description that it serves.

- **Signing in.** Keys in a header or a cookie, a name and a password, bearer tokens, and OAuth 2 as an app of its own or for a person. For the last you say yes once in the browser, which comes back to `http://127.0.0.1:8786/callback` on this computer: the service wants to know that address beforehand. Tokens are kept in the file `tokens`, which only you can read, and are renewed before they run out or when the service stops taking them, by one task at a time. When it takes back your yes, `status` says so, an [alert](#leave-it-running) says that a person has to sign in again, and the same `connect` does it. A key that belongs in the address isn't sent, since addresses end up in logs.
- **Records from a service.** Its description has no place for a line of code, so Bloodline reads the list of its records, or takes in what it posts: see [without touching the source app](#without-touching-the-source-app). It finds the request that gives the list, asks how often, and signs in there too, with a key and tokens of their own in the folder `from`.
- **What comes back.** A service can be the source that [changes come back to](#what-comes-back): `connect` finds the request that changes its record, and signs in for that once more, with what goes in the folder `back`. The other way round doesn't work. Only a line of code can say that a record changed, so nothing comes back from a service, and `connect` says so.
- **Too many requests.** With 429, or 503 with a `Retry-After`, the whole integration waits for as long as the service says, then goes on with one record at a time until one gets through. A 429 doesn't count as a try, so no record is given up because of it. The same goes for lookups and for what comes back. The log says that it waits. That isn't an outage at first: `/ready` stays well for ten minutes, while an [alert](#leave-it-running) goes out once it lasts as long as `down` says.
- **Repeats.** Bloodline can't put a guard into a service. It says whether the description knows `Idempotency-Key`; where it doesn't, a crash at the wrong moment may make a record twice.
- **When the service changes.** The integration keeps a copy of the description in its folder `to`, or `from` for the source. `check` reads what the service says today and compares: values, choices, the request itself, headers that it needs now, and how one is let in. `--accept` keeps the new copy.

In `contract.json` this is what `to` may have besides, `from` where Bloodline reads a list, without `body`, and `back`:

| Field | What it says |
|---|---|
| `headers` | More headers beside `auth`, as `["organization-id: 12", "X-App: {key2}"]`. `{key}` is the key or the token, `{key2}` the second line of the file `key`, `{time}` the seconds since 1970 |
| `body` | How the record is written: nothing for JSON, `form`, `brackets` for a form with `address[city]=..` in it, or a kind of JSON such as `application/vnd.api+json` |
| `sign` | A header that signs each request with HMAC-SHA256, as `X-Signature: t={time},v1={hex time.body}`. `{hex ..}` or `{base64 ..}` holds what is signed: `time`, `body`, `method`, `path` and `id`, the `Idempotency-Key`, with `.`, `:`, `|`, a line break or `+` for nothing between them. It's signed with the key, or with the second line of the file `key` when the first is shown in a header |
| `login.kind` | `client_credentials`, `refresh_token` or `authorization_code`. Then `url` is where tokens are given, `start` where a person says yes, `scope` the rights to ask for, `send` what else goes along, as `audience=https://api.example.com`, and `client` is `body` for a service that wants the client's name and secret in the form. The file `key` has the client id, the secret and, for `refresh_token`, that token, on a line each |

These work with an app too: write them by hand.

**How well it reads.** We ran it on 18 public descriptions of up to 45 MB, among them those of GitHub, Stripe, Square, Xero, Asana, Box, Plaid, Twilio, Discord, Slack, Kubernetes, Docker and Microsoft Graph. It reads each in less than half a second. On 16 of them we compared the values of every request that creates or changes something, 10,671 at the top level, and whether each is required, with a second reader written from the specification. That showed two mistakes; since they are fixed, all agree. DigitalOcean's keeps its requests in other files, which aren't read, and Bloodline says so.

This tells that the descriptions are read right, not that they are right, nor that the matching is. We went through `connect` with the demo shop and those 16, and sent nothing to any of these services. Given a plain word such as `customer`, `invoice` or `message`, the fitting request came first for Stripe, Square, Xero, Asana, Twilio and Discord, and second for Slack and PagerDuty. For `issue`, GitHub's own `issues/create` came only fourth. Large requests leave much to a person: Stripe's for a customer has 41 values.

### Files, databases and mail

Where a folder of code is asked for, `connect` also takes a file with a record on each line, a folder of such files, a database, or a mail server to send with:

```sh
./bloodline connect path/to/inbox path/to/warehouse
./bloodline connect path/to/shop postgres://me@db.example.com/shop
```

```
inbox: a semicolon between the values, WINDOWS-1252, names in the first line, numbers like 1234,50 in Total, Code tells the rows apart.
? it isn't UTF-8, so I take it for windows-1252, which old programs and Excel write: look whether letters with accents are right.
    Code | Customer | City | Total
    A-1 | Rossi | Forlì | 1.234,50
Is that right? Enter for yes, or what is different, such as semicolon, tab, windows-1252, decimal comma, no names, key NAME for the column that tells the rows apart, key line >
```

| What | How to name it | Records come from it | Records go to it |
|---|---|---|---|
| CSV | `orders.csv`, or a folder of them | yes | one more line each |
| JSON lines | `orders.jsonl`, or a folder of them | yes | one more line each |
| SQLite | `shop.db`, `shop.sqlite` | rows of a table | rows of a table |
| PostgreSQL | `postgres://NAME@HOST/DATABASE` | rows of a table | rows of a table |
| Mail | `smtp://NAME@HOST`, or `smtps://` | no | a message each |

All of these can also be a [further destination](#more-than-two-apps). A table counts as a type and a column as a value, so matching, conversions, conditions, the log, alerts and `check` work as with an app.

- **Passwords.** Leave the password out of the address, and `connect` asks for it: what you type in a command stays in your shell's history. The whole address goes into the file `key` of the integration, or `from/key` for the source, which only you can read. `contract.json` only says `postgres:shop`, or `mail:example`.
- **Encryption.** A database or a mail server is reached over TLS 1.3, and its certificate and name are always checked. On this computer it does without. On a private network it does so only when the address ends with `?sslmode=disable`, and `connect` says it then. A server that offers no encryption any more gets nothing, neither the name nor a record: they wait, and `status` and the log say why.
- **Files that come in.** A file is read once it has stayed the same for 2 seconds. Names that begin with a point or `~` don't count, so whoever writes a large one can rename it when it's done. A file seen before isn't read again, nor is one with the same content under another name. When lines are added at the end, only those are read; when other parts change, the rows that differ are changes of their records.
- **A bad row** stops by itself and the others go on. `status`, the log and the alerts say why and where, as `orders-3.csv, line 5: a quote is opened and never closed`. Put it right in the file: the row goes, and the stopped event is over. The key `line` stands for the file's name and the line, for rows that have nothing of their own to tell them apart.
- **Lines at the end of a file.** The file has to be there with its first line, which names the columns; for JSON with one line as an example. Each record is added whole or not at all, and once, also when Bloodline is killed halfway. Answer `daily` or `10mb` for a new file every day, by UTC, or at that size.
- **Reading a table** never writes in it. If a column says when a row last changed, such as `updated_at`, and is never empty, Bloodline asks for what is later. Rows with the same time aren't lost between two pages. A row may appear late, because its transaction took longer than others: so each look goes back over the last 500 rows, and over 5 minutes, and the first look of each day (UTC) reads the whole table. The queue knows what it has, so nothing goes twice. Without such a column but with a number that the database counts up, new rows are seen at once and changes once a day. With neither, the whole table is read each time.
- **Writing in a table** needs a column that is unique there and that a rule fills, such as the order's own number. A row with the same value is written over, else there's a new one, in one transaction. Only the columns of the rules are named, each looked up in the table first, and values never become part of a command.
- **Mail** has an address, a subject and a text, which rules fill like any other value; copies and an address for answers too. Several addresses have commas between them. What isn't a plain address stops the record, and nothing in a value can become a header. A message keeps its `Message-ID` however often it's tried. When a record changes later, no second message goes out, unless you say so when asked.

In `contract.json` all of this is in the address, `to.url` or `start.url`:

| Address | What may stand after `?` |
|---|---|
| `csv:/data/orders.csv`, `lines:/data/orders.jsonl` | `separator` (`comma`, `semicolon`, `tab`, `pipe`), `encoding` (`utf-8`, `windows-1252`, `utf-16`), `decimal` (`comma`, `point`), `names=no`, `numbers` for the columns that hold them. For a file to write in, `columns` for its first line and `new` (`day`, `10mb`) |
| `postgres:shop/orders`, `sqlite:/data/shop.db/orders` | `code={code}` for the column that finds a row again. To read from, `by` for the column that grows and `id` for the one that tells the rows apart |
| `mail:example` | `from` for who sends it |

With `POST` as `to.method` a change of a delivered record adds nothing to a file or a mailbox and is counted as left out; with `PUT` it adds a line or sends a message.

### In a script, or by hand

`make` does the same without questions, and leaves your apps alone. Name the two types; `types` lists those at an app's endpoints.

```sh
./bloodline types path/to/warehouse
./bloodline make my-integration path/to/shop Order path/to/warehouse ShipmentIn --url http://127.0.0.1:8001 --agent
```

Approve the rules in the window, or with `./bloodline approve my-integration --all`. Each shows where the value comes from, how it changes, why, and the lines of code behind it. A required value left empty needs a rule of yours in `contract.json`:

```json
{
  "to": "service", "status": "ok", "required": true, "kind": "choice",
  "from": ["deliveryMethod"],
  "steps": [{"op": "map", "arg": "", "cases": [{"is": "standard", "then": "ECO"}, {"is": "express", "then": "PRI"}]}],
  "why": "", "seen": []
}
```

The operations are `const`, `default`, `map`, `text`, `number`, `trim`, `lower`, `upper`, `join`, `first_word`, `rest_words`, `date`, `iso_to_unix`, `unix_to_iso`, `scale`, `round`, `fixed`, `add`, `subtract`, `multiply`, `first`, `count` and `sum`, and [those for texts, lists, divisions and moments](#only-some-records-looked-up-values-a-record-per-item). Check the result on a real record with `./bloodline try my-integration record.json`, follow the folder's `README.md`, then `./bloodline run my-integration`.

If the destination wants a key, `to` in `contract.json` says in which header, as in `"auth": "Authorization: Bearer {key}"`. The key stays in the file `key`, never in the contract. It goes only to the server in `to.url`: redirects aren't followed.

With `login`, the header takes the token that signing in gives. `send` is what goes to `url`, as JSON or as a form, with the two lines of the file `key` in the places of `{user}` and `{password}`. Without `{user}` the file has one line, as for a client secret:

```json
"auth": "Authorization: Bearer {key}",
"login": {"url": "https://id.example.com/oauth/token", "send": "grant_type=client_credentials&client_id=bloodline&client_secret={password}", "token": ""}
```

The token is found under the names that apps use, such as `access_token`. When it's somewhere else, say so in `token`, as in `data.session.id` or `header x-auth-token`.

For a GraphQL destination `to` also has `mutation`, the whole request, whose variables the rules fill. The result has to be called `bloodline` in it, and `made` has to be there only when the record was made:

```json
"to": {"app": "path/to/clinic", "type": "schema.graphql:registerPatient", "method": "POST", "url": "http://127.0.0.1:4001/graphql",
  "mutation": "mutation ($input: RegisterPatientInput!) { bloodline: registerPatient(input: $input) { __typename ... on Patient { made: __typename } ... on EmailInUse { message } } }"}
```

### When the apps change

An integration breaks when someone who doesn't know about it changes one of the apps. `check` reads both apps again and says which rules no longer fit their code:

```
$ ./bloodline check my-integration
! from delivered is gone, and shipped is made from it: perhaps now it's isDelivered (src/invoice.dto.ts:369)
? from positions[].answers (order.py:848): it's there, but not what's in it any more, and notes is made from positions[].answers[].text
+ from dueDateFormatted (src/invoice.dto.ts:275)
1 break (!), 1 to look at (?), 1 new (+)
```

It ends with 1 when something breaks, so it can stop a pull request. In the repository of one app, name that app and only its end is checked: `./bloodline check my-integration --from .`

It also reads the sender in the source app, and says so when it leaves out a value that a rule uses. `?` is what Bloodline can't tell by reading. It never stops anything. `shapes.txt`, written by `make`, holds what the apps looked like when you agreed. After a change that's fine, `--accept` writes it again. Lines that begin with `change` are about what a [later change](#records-that-change) sends, those with `back` about what [comes back](#what-comes-back).

### Without touching the source app

The source app may have no good place for a line, be somebody else's, or be written in a language that Bloodline doesn't read well. Then nothing goes into it. `connect` proposes this when it finds no place that saves the record but an endpoint that lists it, and also after you answer `none` or say no to the lines. One question decides: `5m` reads the list every 5 minutes, `webhook` takes what is posted. Enter is `5m` when there was no place, and changes nothing after a no. When it finds neither, type the path of a list, or `webhook`, where it asks for a line of code.

**Reading a list.** Bloodline asks for the list every so often, `5m` or `1h`, or at set times: `daily 06:00 Europe/Rome`, `mon 08:00 Europe/Rome`. It finds the parameters for pages and for what changed in the endpoint's code, and asks where the app answers and whether it wants a key.

```json
"start": {"by": "poll", "every": "5m", "url": "https://shop.example.com/api/orders", "items": "rows", "key": "id",
          "since": "updated_since=updatedAt", "pages": "page page", "all": false}
```

| In `start` | What it says |
|---|---|
| `items` | Where the list is in the answer, as `data.orders`. Empty looks under the usual names |
| `key` | The value that tells one record from the others |
| `since` | The parameter that asks only for what changed, and the value of a record that goes in it. Empty reads the whole list each time |
| `pages` | How to get the rest: `next` or `next PATH` for a link in the answer, `link` for the `Link` header, `page PARAMETER`, `offset PARAMETER`, `cursor PARAMETER` or `cursor PARAMETER PATH`, and `one` when there's no more. Empty follows a link to the next page if there is one |
| `all` | Whether the records that are there at the first look go too, [behind what is new](#what-was-there-before). Usually they don't, and when one of them changes, `status` counts it as left alone |

- A record that has the same values as before, as far as the rules use them, sends nothing. One that changed is a new version, and goes the way of [records that change](#records-that-change).
- The place to go on from moves only after a whole look, and the next one goes back 5 minutes further. So a look that was cut short is done again, and the queue knows what it already has.
- When the source is off or refuses, Bloodline asks again after 1 second, then 2, up to every 5 minutes, for as long as it takes. `status` says why and when it's next.
- When an answer says that there are more pages but not where, Bloodline stops and says so rather than leaving some out.
- `from` takes `auth` and `login` as [`to` does](#in-a-script-or-by-hand). The key, or the name and the password, go into the file `from/key` of the integration's folder. A link to the next page is followed only at the same address, so the key goes nowhere else.
- `./bloodline try my-integration` reads the first page now and shows what its first record becomes, without sending it.

**Taking messages.** The source, or a service such as Stripe, GitHub or Shopify, posts its own JSON to `http://127.0.0.1:8787/hooks/shop`. For a service outside this computer, let a tunnel or a proxy hand on that path and no other.

```json
"start": {"by": "webhook", "url": "/hooks/shop", "sign": "stripe", "items": "data.object", "key": "id",
          "since": "created", "type": "type", "types": ["invoice.paid"]}
```

`sign` says how the messages are signed, with the secret in the file `from/key`:

| `sign` | The signature |
|---|---|
| `stripe` | `Stripe-Signature`. A message signed more than 5 minutes ago, or ahead, is refused |
| `github` | `X-Hub-Signature-256` |
| `hex HEADER`, `base64 HEADER` | The HMAC-SHA256 of the body in a header of its own, such as `base64 X-Shopify-Hmac-SHA256` |
| `none` | Nothing is signed: any program on this computer can post one. It has to be said, or the integration doesn't start |

`items` is the path to the record in the message, or to a list of them, and `key` a value of that record. `type` says where the message has its type, as `type` or `header X-GitHub-Event`, and `types` which ones to take. `since` is a value of the whole message that grows with each change, such as `created`: with it a message that comes late never undoes a later one, and without it the last to arrive counts. A message is answered once it's on the disk. One that is refused is in `status`, with the reason.

### Records that change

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

### What was there before

An integration starts with what comes from then on. When Bloodline [reads a list](#without-touching-the-source-app), what is in it already can go too: `connect` asks, and later there's a command for it.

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

Without them `history` first asks which should go: those since a day, all or none, with how many beside each answer. The narrowest is the usual one, since what was sent by mistake can't be taken back, and any other day can be typed. If the name of no value says that it's the one, it asks which; if no value holds a date, it says so and doesn't ask. Then come the count, the examples and the yes. The window does the same, under **Records from before**.

`--since` and `--until` take a day, a moment or a time ago, and go by when a record was made or, where it doesn't say, by when it changed. `--by placedAt` names another value. Without a list to read, as when a line in the source app sends its records, `history` says in one line what is missing.

With [files and tables](#files-databases-and-mail) it's the same. Of files every row that is still in them can go, but not twice from two files with the same content; wrong rows were told of when the file came in. Of a table every row can go, read by the column that grows. It also says beforehand what your yes does at the destination: a row of a table with the same key is written over, and by mail each old record is a message to somebody.

**If the first look is cut short.** At the first start Bloodline looks at the whole list to tell what was there. It notes each page at once, with the moment when it began, by the source's own clock. So a crash or a stop halfway loses nothing: what came meanwhile goes when it's back. It tells by the time at which a record was made, such as `created_at`. Where a list has no such time, Bloodline can't tell a new record from an old one that it hadn't reached yet. Then it doesn't guess: it says how many there are, in its log and in `status`, and `./bloodline history my-integration --unsure` sends just those. Files help it: what is in one that nobody touched since the look began was there.

**Many in one request.** Some destinations have an endpoint for that. `connect` finds it in the code of an app when it says what became of each record, and offers it for the old ones. In `contract.json` it's `batch`:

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

### What comes back

The shipment leaves, and the order should say so. When the source has an endpoint such as `PATCH /orders/{id}`, `connect` finds it and asks whether a change in the destination should change the source's record too. If you say yes:

- It proposes only what the destination alone knows, such as a status or a tracking code. What came from the source stays the source's own, unless you choose otherwise.
- It puts a line where the destination's code changes a record, as it does [in the source app](#records-that-change), with a sender of its own beside it. Where the code doesn't tell, as with plain SQL, you can point at the line, as in `main.py:62 shipment`. Then the usual answer to the whole question is no, and it says what you'd have to add.
- Bloodline finds the source's record from the id that the destination gave, and changes that one. News that comes before the destination has answered the delivery waits for the answer.
- A record that Bloodline didn't deliver is left alone. `status` counts those, and shows the way back on a line of its own.
- What Bloodline changes never comes back as news, whichever way it went. Its requests say who sent them, and the senders mark what is saved while the app answers one.

An app may save only after it has answered, in a job. Then the mark is lost, and if both apps do that and the rules use a value that each save changes, one change would go round for ever. So when one record has gone back and forth 20 times within an hour, its next event stops, with the names of the values that keep changing. Other records go on. Changes on one side only never count, however many, and two people would have to change the same record ten times each, in turn. A loop whose steps take longer than three minutes on average isn't noticed. To keep the mark, let the job take along what it was asked in: `queue.push(AsyncResource.bind(job))` from `node:async_hooks`, or `contextvars.copy_context().run` in Python. A worker in another process can call the app's own endpoint and pass the header `Bloodline-Echo` on. Or take the value that keeps changing out of the rules. After that, `retry` sends the record again and counting starts anew.

A change that stopped on its way back needs you like any other, and so does a record that went round. The [alerts](#leave-it-running), `/health`, `/ready` and `/metrics` tell of both ways, and `log` marks each row that is about the way back with `back`. `retry` alone sends again what stopped either way. An order and a parcel may have the same key, so for a single one of the way back, or a time, add `--back` to `retry` and `drop`.

The way back has rules, but no conditions and no lookups, and it can't be used where each item of a list became a record of its own: the contract says so when you try.

The way there never waits for the way back. Until the destination has its sender, or the source its key in `back/key`, the integration runs all the same, and `connect`, `status` and `check` say what is missing and where it goes.

A status such as `to_prepare` may have no equal in the source. Press Enter when `connect` asks for it, and nothing comes back for it: in `contract.json` its case then has `"leave": true`. What else changed still comes back, and when nothing is left, the change is left alone and `status` counts it. A value without a case stops as before, since nobody has said what it means.

Without such an endpoint, `connect` says so in one line. For an integration that you already have, run the same `connect` again. By hand, write `back` in `contract.json`; then `./bloodline sender my-integration` makes the sender for the destination in the folder `back`:

```json
"back": {"from": "models.py:Shipment", "type": "src/types.ts:OrderChange", "method": "PATCH", "url": "http://127.0.0.1:3001/orders/{@key}",
         "fields": [{"to": "status", "status": "ok", "required": true, "kind": "choice", "from": ["status"], "steps": [{"op": "map", "cases": [{"is": "to_prepare", "then": "paid"}, {"is": "shipped", "then": "shipped"}]}]}]}
```

`from` is the type that the destination hands over, `type` what the source takes in. `{@key}` stands for the source's own id. If the source wants a key or a login, `auth` and `login` say so as they do in `to`, and the secret goes in the file `back/key`; [`headers`, `body` and `sign`](#services-without-code) work too. `id` is where the destination's answer to a new record has its id, as in `change`. `./bloodline try my-integration shipment.json --back` shows what would come back.

### Only some records, looked up values, a record per item

What stands between a record and the rules is set on the page of the rules in `connect`, in the window too, or in `contract.json`. All of it is data from closed lists, like the rules. `demo/test-logic.mjs` goes through it with real processes.

**Only some records.** Write `only status is paid` on that page, or in the window press **Send only some, or look a value up first** and then **Which ones**. With an AI your wish can say it: "only paid orders" becomes a condition, which stands on the page like a rule and does nothing before your yes. A condition that the code doesn't bear out is told and left out.

```json
"only": [{"value": "status", "is": "one_of", "arg": "paid, shipped"}, {"value": "total", "is": "greater", "arg": "100"}]
```

All of them have to hold. `is` can be `is`, `is_not`, `one_of`, `has_value`, `is_empty`, `greater`, `less`, `contains` or `starts_with`. Numbers are compared exactly, texts as they are written. A missing value only meets `is_not` and `is_empty`. A list can be asked for `contains`, `has_value` and `is_empty`.

A record that doesn't meet them is left out. That isn't an error, and `status` counts it. What follows when it changes:

- A later version that meets the conditions goes, as a new record if none went before.
- When a version was delivered and a later one no longer meets the conditions, nothing is sent. What the destination has stays as it is, and `status` says how many of those there are. If the destination should hear of a cancelled order, let the condition include it.
- After you change a condition, `./bloodline retry my-integration --left` holds those that were left out against the new one.

It's the same for records that Bloodline [reads from a list or gets as messages](#without-touching-the-source-app): one that was left out is looked at again only when it changes. What the list holds at the first look and already meets the conditions was there before the integration, so it stays out, unless `start.all` lets it in. What doesn't meet them yet counts as left out, and goes as a new record once it changes and does: an order that is open at the first look goes when it's paid. Where only a lookup could tell, or a condition can't be held against the record at all, the record stays out: an old one is never sent unasked. Of those left out at the first look only the key and a digest are kept, so `retry --left` doesn't bring them back.

**Values looked up first.** When a rule needs something that the record doesn't have, such as the destination's id of a customer, a lookup gets it before the rules run. On the page, write `lookup customer http://127.0.0.1:8001/customers?email={buyer.email} data[]`, or only `lookup` to be asked.

```json
"lookup": [{"name": "customer", "url": "http://127.0.0.1:8001/customers?email={buyer.email}", "take": "data[]", "missing": "stop"}]
```

The rules and conditions then read `@customer`, or a part of it such as `@customer.id`. The address is asked with `GET`. Values of the record, or of a lookup before it, stand in braces, and only after the host. `take` says where the answer has the value; a list on the way there must have exactly one item, since of two nobody knows which one is meant. When nothing is found, which is also what a 404 says, `stop` stops the record and `empty` goes on without the value. When the server is down or busy, it's tried again like a delivery, and the record waits. The same address is asked once for an event, and nothing is asked for a record that the conditions leave out anyway. The destination's key or sign-in, its other headers and its signature go along only when the address is on the destination's own server.

**A record per item.** Where the destination takes one thing at a time, `connect` proposes that each item of a list becomes a record of its own. You can also write `each lines` on the page.

```json
"each": "lines[]", "each_key": "lines[].id"
```

A rule, a condition or a lookup that reads `lines[].sku` then reads that item's, beside the values of the whole record. `first`, `count` and `sum` still work on the whole list. `each_key` tells the items apart; without it their place in the list does, so an item that moves counts as a change of two. Don't change either once records have gone out, or the items count as new.

- Each item goes with an `Idempotency-Key` of its own, `ORDER/ITEM`, the same however often it is tried and whichever version of the order it first came with. Only a later change of that item has the version in it, `ORDER#2/ITEM`, since the destination would take it for a repeat otherwise.
- What arrived is noted at once, item by item. After a crash only the rest is sent, and the one that was on its way goes again with the same key.
- One that is refused doesn't hold up the others. The event then stops with the reason, and **Retry event** or a corrected order sends only that one.
- When the order changes, only new items and those whose values differ are sent: as a change if the destination can [change records](#records-that-change).
- An item that is no longer in the list stays in the destination, as deleted records do. `status` counts them.

**More steps.** After a value and a `|` come steps, wherever `connect` asks for one: `deliveryCode | split - | item 2`, `price | divide_by 1.22 2`, `payments[].amount | filter kind is refund | sum`.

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

### More than two apps

A paid order makes a shipment in the warehouse, and then an invoice in the accounts that carries the shipment's number. `connect` asks for this in one line, after the first two apps are agreed: Enter means that's all; the folder of a third app, or its OpenAPI description, goes on to it. It then goes through that app's values, address and key like the first one's, and asks again. To add an app to an integration that you already have, run the same `connect` on it. An idea of the AI may have three apps from the start. `demo/test-chain.mjs` goes through all of this with real processes.

What the warehouse answered stands beside the record's own values, as `@to.number`: `@to` is the first destination, and the later ones go by their names, as `@accounts.id`. `connect` proposes such a value where it fits better than one of the record. If the warehouse's code doesn't say what it answers, it tells you, and you can type the value.

```json
"then": [{"name": "accounts", "to": {"app": "../accounts", "type": "models.py:InvoiceIn", "method": "POST", "url": "http://127.0.0.1:8003/invoices", "auth": "X-Api-Key: {key}"},
          "only": [{"value": "total", "is": "greater", "arg": "0"}],
          "fields": [{"to": "order", "status": "ok", "required": true, "kind": "text", "from": ["id"]}, {"to": "shipment", "status": "ok", "required": true, "kind": "text", "from": ["@to.number"]}]}]
```

Everything that `to` can have works there too, `change` and `login` included, and so can the lookups. One on a destination's own server is asked with that destination's key, so when it needs one, only that destination's rules can use it: the contract says so when you try. What only this one needs, such as its key, is in the folder `then/accounts`.

- **Each destination gets the record once.** It has an `Idempotency-Key` of its own, `ORDER/accounts`, and what arrived is noted at once. After a crash or an outage the record goes on from the destination that is missing. One that has confirmed isn't asked again; only a request that was on its way when the process died goes out twice, with the same key.
- **One that refuses stops the record there.** What comes after it waits, and what was made before it stays: nothing is undone by itself, and somebody has to decide. `status`, `log` and the [alerts](#leave-it-running) name the destination. Once it's put right, `retry` goes on from there.
- **A later version of the record waits while an earlier one is on its way.** If the earlier one stopped halfway, the later one takes over: it changes what is there already and makes what is missing. A destination that would get the same as before isn't asked.
- **Conditions of its own.** The conditions of the integration decide on the whole record, those in `then` on that destination only. The next ones still go, unless they need what it would have answered. One that was left out goes when a later version of the record meets the conditions.
- **Records from before stay out.** When you add a destination, records that were already delivered aren't sent to it, not even when they change. To send a single one there all the same, use `retry KEY --delivered`: the earlier destinations then get a repeat with the same key. The name tells which records a destination has had, so don't change it later.
- **Only what later rules use of an answer is kept**, and it's erased with the bodies, after `keep_days`. If a record changes after that and a rule needs the answer, it stops and says so. If a rule asked for a value that wasn't in the answer, correct the rule, then `retry KEY --delivered` asks the earlier destinations once more, with the same keys. It says what that means and asks first.

The last destination may be the app that the record came from, to write the invoice's number into the order. That isn't taken for news, as long as a line in that app's code sends the records. With `each` there's no single answer to go on with, so the two don't go together, and only the first destination can have a [way back](#what-comes-back). Apps that don't need each other's answers are better off with an integration each: then one that's away doesn't hold up the other.

### Leave it running

**As a service.** On Linux with systemd, one command makes the integration start with your session and again after a failure. It shows the unit first and asks:

```sh
./bloodline service my-integration
```

`--system` prints a unit for the whole computer instead, for its administrator to put in place. In a container, with the [Dockerfile](Dockerfile):

```sh
docker build -t bloodline . && docker run -d --name my-integration --restart unless-stopped --stop-timeout 90 --network host --user "$(id -u):$(id -g)" -v "$PWD/my-integration:/data" bloodline
```

Bloodline listens on `127.0.0.1` only, in a container too. So it shares the network of the computer, as here, or that of the source app's own container with `--network container:shop`.

Told to stop (SIGTERM, or Ctrl+C), it takes no more events, finishes the requests that are under way, at most 30 seconds for each, and ends. The rest goes at the next start: of an order whose lines are records of their own, the lines that are left. A first look at a [list that it reads](#without-touching-the-source-app) is finished too if that takes less than 20 seconds, and goes on at the next start otherwise, [without losing what came meanwhile](#what-was-there-before). Killed outright, it sends again what it can't know about, with the same `Idempotency-Key`.

**What happened.** `log` shows the latest events, each with its last try. With a key it shows all that happened to that one:

```
$ ./bloodline log my-integration --state stopped --since 2h
2026-12-29T08:44:03Z  order-17  stopped, 1 try, 2026-12-29T08:44:03Z, version 3: the destination answered 422, about service
```

`--json` gives a line of JSON for each, for other programs. The log is kept for `log_days` and has no values of a record. Of a refusal it says the status and which of the rules' values the answer names; the destination's own words are in `status`, as long as the event is stopped. Where each item of a list is a record, `log my-integration order-17` has them one by one. A key is what the source app calls the record, usually its id.

**Sending again.** All with the same `Idempotency-Key` as the first time:

| | |
|---|---|
| `retry my-integration` | Everything that stopped |
| `retry my-integration order-17` | That one |
| `retry my-integration --since 2026-12-29 --until 2026-12-30` | What came in that time and stopped |
| `retry my-integration order-17 --delivered` | Also one that was delivered. It says what the destination will do with a repeat and asks first: with the guard nothing, without one it makes a second record |
| `drop my-integration order-17 --why "made by hand"` | Never: the event is given up, its values are erased and the log keeps the reason |

Of a record that was delivered in several versions only the latest goes again, and not even that when its items are records of their own. One whose body was forgotten after `keep_days` can't.

**Being told.** `./bloodline tell my-integration` asks for the address of a webhook and sends a first message there. Slack and Teams get the form that they want, any other address gets JSON with `integration`, `way` (`there`, or `back` for [what comes back](#what-comes-back)), `what`, `state`, `since`, `count` and `text`. You hear when events have stopped, when the destination has taken nothing, or a list that Bloodline reads couldn't be read, for 10 minutes, if you like when nothing has come for longer than you expect, and once more when it's well again. A broken destination makes one message, not one for each event; while more events go on stopping there's one an hour at most. A message has no key and no value of a record. The address is a secret, so it's in the file `tell`, which git leaves out.

**Going back.** Each contract that comes into force is kept in the folder `versions`. `versions` lists them with what changed, and `restore` puts one in force again after your yes, while events go through:

```
$ ./bloodline versions my-integration
1  2026-12-29T08:12:40Z
2  2026-12-29T09:30:02Z  the latest in force
     service: deliveryMethod: standard is ECO, it was deliveryMethod: standard is ECO, express is PRI
$ ./bloodline restore my-integration 1
```

`name`, `port` and `scope` stay as they are, since the source app and the keys depend on them.

**Watching it.** On the port of the integration, for programs on the same computer:

| | |
|---|---|
| `/health` | 200 while the process answers. `able` in it says whether events get through, and `why` what is in the way. `./bloodline health my-integration` asks it |
| `/ready` | The same, with 503 while the destination takes nothing or the list can't be read |
| `/metrics` | For Prometheus, with `way="back"` on the numbers of the way back: events by state, the age of the oldest that waits, tries by result and how long they took, and whether the destination and the list can be reached |

### Test and live

To try a change before real records go through it, give an integration two places. One command does that, the first time and every time after:

```
$ ./bloodline promote shop-to-warehouse
Does shop-to-warehouse deliver for real already? Then it stays as it is, and gets a test inside it for you to change first. [y/N]
http://127.0.0.1:8001 is where warehouse answers. What is it in live? > https://warehouse.example.com
warehouse wants a key: write it in shop-to-warehouse/live/key.
The one in live, which shows as you type. Enter to write the file yourself >
Live gets the rules of shop-to-warehouse, with these differences:
  to.url: "https://warehouse.example.com/shipments", it was "http://127.0.0.1:8001/shipments"
  ...
Make it in shop-to-warehouse/live? [y/N]
```

From then on you change and try the folder that you work in, and `promote` shows what that changes in live, asks, and writes the next [version](#leave-it-running) there. The rules are the same in both. What differs is where the apps answer, the port, the keys, who is told of a trouble, and the name, so that a log or an alert says which of the two it is about.

- `live` is an integration like any other: `./bloodline run shop-to-warehouse/live`, and so on with `status`, `log`, `tell` or `restore`. It has a queue, keys and versions of its own. The process of the test opens nothing of it, and a record whose sender names the one is refused by the other.
- If the integration delivers for real already, say yes to the first question. It isn't touched, and the test is made in its folder `test`. Then it's `./bloodline promote shop-to-warehouse/test`.
- `live.json`, beside the contract that you change, holds the addresses as you said them, and also headers without a key in them, such as `X-Tenant: demo`. An address that is new, as that of a lookup, is asked for before anything goes live. A [file](#files-databases-and-mail) needs a path of its own in live, or the same one said again; of a database or a mail server the address is in `key`, which live has its own of. You can correct the file by hand.
- Where both deliver to the same place, or have the same key, `promote` says so.
- The source app's sender knows one port and one name. The live app needs the sender from the folder `live`, and `./bloodline sender shop-to-warehouse/live --from path/to/the/live/shop` keeps it up to date.

An integration without this stays as it is, and `connect` doesn't ask about it.

### Who did what

Each integration keeps a trail of what people did to it: connected it, said yes to a rule, changed the contract, put a version back, promoted it, sent events again or gave them up, wrote a key, started and stopped it.

```
$ ./bloodline audit shop-to-warehouse
2026-12-29T09:30:02Z  anna  approve --all, version 2
     service: approved
2026-12-29T09:41:17Z  bob (through control)  key
     key: written
2026-12-29T10:02:55Z  somebody  contract changed by hand, version 3
     at_once: 2, it was 8
     to.url: changed
3 lines, none changed or taken out. The last one's digest: 8f1c...
```

Of a contract it says which parts changed; to what, `versions` says under the number of the version. It says that a key was written, never which, and has no value of a record. Of a command it keeps only what it knows to be harmless, such as the key of an event, a role or a date, so a password that was typed into one isn't in it. The reason of a `drop` is in the [log](#leave-it-running). The name is that of the account on this computer, or of the person who came through the [control interface](#several-people-one-bloodline). When `contract.json` was changed by hand, the running process notes what changed; one that wasn't running notes it at its next start, and so does the next command.

Each line has the digest of the one before, so `audit` finds a line that was changed or taken out, at the end too, and ends with 1.

**What this proves, and what it doesn't.** It shows mistakes, a careless edit, and somebody who didn't know of it. It proves nothing against whoever may write the folder: they can write the whole file anew, with digests that fit, and nobody could tell from the file alone. The names are only as good as the accounts: two people who share one are one here. If it has to hold against the owner of the computer, put the last digest down somewhere they can't reach, such as a mail to yourself, every now and then. `./bloodline audit shop-to-warehouse --has DIGEST` says later whether that line is still there, with everything before it as it was. Changes to `key` or to the queue made by hand, without a command, aren't noted.

### Several people, one Bloodline

On your own computer the system decides who may do what, by who can open the folder. Bloodline has no roles there, since a role in a file that everyone can edit would only look like safety. They begin where Bloodline runs on a server, and people without an account on it have to look after it. There the process can open a control interface, which is off unless you ask for it:

```sh
./bloodline people add anna run
./bloodline run shop-to-warehouse shop-to-crm --control 8780
```

The first line shows anna's token, once. Only its digest is kept, in `~/Bloodline/people.json`. `--until 30d` or `--until 2027-06-30` gives it an end, and `people remove anna` takes it back from the next request on.

| Role | May |
|---|---|
| `look` | `status`, `health`, `log`, `versions`, `contract`, `audit` |
| `run` | that, and `start`, `stop`, `retry`, `drop` and `history`, which shows what three of the old records become. `status` then also has the destination's own words about what stopped, which may quote a value of the record |
| `change` | all of that, and `approve`, `restore`, `promote`, `key`, `contract --set FILE`, `people` |

People then use the commands from their own computer, with the name of the folder there and `--at`:

```sh
./bloodline status --at https://bloodline.example.com
./bloodline retry shop-to-warehouse order-17 --at https://bloodline.example.com
./bloodline stop shop-to-warehouse/live --at https://bloodline.example.com
```

The token is asked for the first time and kept in `~/Bloodline/at`, which only you can read, or taken from `BLOODLINE_TOKEN`. What needs a yes shows first what it's about. One that somebody stopped stays so, after a restart too, until somebody starts it; its records wait in the source app meanwhile. Everything that changes something is in the trail with the person's name.

**Reaching it from elsewhere.** It listens on `127.0.0.1` and has no TLS of its own. The simplest way is a tunnel: `ssh -L 8780:127.0.0.1:8780 server`, then `--at http://127.0.0.1:8780`. Or put a proxy with a certificate in front of it and name the address: `--control 8780 --behind https://bloodline.example.com`. With nginx:

```nginx
server {
    listen 443 ssl;
    server_name bloodline.example.com;
    ssl_certificate     /etc/ssl/bloodline.crt;
    ssl_certificate_key /etc/ssl/bloodline.key;
    location = /do {
        proxy_pass http://127.0.0.1:8780;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_read_timeout 600s;
    }
}
```

When the proxy is on another computer or in another container, `--control 0.0.0.0:8780` listens to the network, and only together with `--behind`. Then see to it that nothing but the proxy can reach that port, since the way from there to Bloodline has no TLS. The commands refuse to send a token to an address without TLS, other than your own computer.

**What it doesn't do.** Nobody ever gets a key out of it. But whoever has the role `change` can send the records somewhere else, and with them the key that goes along: give it only to those whom you'd give the keys. For a [database or a mail server](#files-databases-and-mail) the key is its address, so they can also have Bloodline knock at any host that the server reaches, inside its network too. What they can't do is reach for the files of that computer: a contract that reads or writes a file, SQLite included, which the one in force doesn't is refused here, and has to be set on the computer itself. A role counts for all the integrations of a process; for different people, run two, each with a `BLOODLINE_HOME` of its own. There is no single sign-on and no second factor: who has the token is the person. After 10 wrong tries with somebody's token it's closed for a quarter of an hour, and wrong tokens that belong to nobody are refused outright after 100 in a minute. The first `promote`, which asks where live is, and a sign-in that needs the browser work only on the server itself. So does a `promote` to a live place that another process runs: whoever may change a test that is lent out can't change that.

### Settings

These go at the top of `contract.json`. The running process picks them up by itself, except `port`.

| Setting | What it does |
|---|---|
| `port` | Where Bloodline listens. `connect` takes the first free one from 8787 on. After changing it, run `./bloodline sender my-integration` and start both again |
| `at_once` | How many events may be on their way together: 8, at most 16. With 1 they go one by one. One that has to be tried again still lets the others pass |
| `keep_days` | How long the bodies of delivered events are kept: 30, or 0 for ever |
| `log_days` | How long the [log](#leave-it-running) is kept: 30, or 0 for ever |
| `tell` | Who hears of it when something needs you: a list of `{"form": "json", "file": "tell", "down": "10m", "quiet": "24h"}`. `form` is `json`, `slack` or `teams`; `file` holds the address, and is `tell` or begins with `tell-`; `down` is how long the destination, or a list that is read, may stay away first and `quiet` how long nothing may come, each empty for never |
| `scope` | Goes before each record's key in `Idempotency-Key`, so that a destination fed by two integrations doesn't take one's record 1 for the other's. Contracts made before it have none and go on as they were; add one, such as the folder's name, only when nothing waits to be delivered |

Leave `name` as it is: the sender in the source app belongs to the integration with that name.

### After updating Bloodline

An integration made by an earlier version goes on working. To give it what is new, stop it, then:

1. `./bloodline sender my-integration` brings the sender in the source app up to date, after your yes. From then on it sends only the values that the rules use, numbers the changes of a record, keeps what waits in a folder of its own, and names the integration that it means, so that another one on the same port refuses the record instead of taking it.
2. `./bloodline connect` on the same two apps offers to send changes too, if the destination can take them, and to bring changes back, if the source can. It brings the sender up to date as well.
3. `./bloodline check my-integration --accept` writes `shapes.txt`, if the folder has none.

Then restart the source app and Bloodline.

## What it promises

- **Nothing uncertain without you.** Only a match that the fixed rules are sure of goes ahead by itself. What an AI proposes always waits for a person. A required value without an approved rule keeps the integration from starting; an optional one is left out.
- **Nothing invented.** The AI has to quote the code it relies on, and Bloodline looks the quote up in the file. An endpoint without such a line is shown as one to check. A value it can't work out stays empty and is reported.
- **No lost events.** The sender writes to disk before it returns, so the source app doesn't wait for Bloodline or fail when it's down. Accepted events are in SQLite before they are acknowledged. A Bloodline that gets a record meant for another integration refuses it, and the record waits in the source app for the right one.
- **The latest version wins.** The versions of one record go in order, one at a time, and one that was refused is dropped when a later one arrives. A change goes to the record that was made for it and never makes a second one: without an endpoint for it, or without the id, it stops and waits for you. See [records that change](#records-that-change).
- **At least one delivery.** After a crash an event may go out twice, always with the same `Idempotency-Key`. The destination has to recognise it, and the guard that `connect` adds does that for FastAPI, Starlette, Django, NestJS, Express and Fastify: a repeat gets the first answer again, one that is still running gets 425, and one that stopped halfway gets 409 for a person to look at. With Django it keeps a table `bloodline_done` in the app's database, with Node.js a folder `bloodline-keys`, which has to outlive a restart.
- **Errors you can act on.** When the destination is down, Bloodline tries again for about a day. When it refuses an event, the event stops, and the window says which value was wrong and lets you send it again.
- **Personal data doesn't pile up.** Only what the rules use leaves the source app. The body of a delivered event is erased from `events.db` after 30 days, at the daily clean-up of a running process. Its key and a digest stay, to recognise a repeat. The log, the messages and the numbers have none of it. Events that need a decision keep theirs.

A contract holds no code: rules can only use the operations above, and their arithmetic is exact. The running process picks up a changed `contract.json` by itself. If the file breaks or disappears, it goes on with the last rules it could use, so stop the process to stop deliveries.

## How well it works

We measured the matching once on four open source apps that weren't used while building it: BigCapital, Django-CRM, Novu and pretix. That makes 8 integrations with 78 values that have a source.

| | Rules only | With the agent (3 runs) |
|---|---|---|
| Right source as first proposal | 64 of 78 | 73 to 77 of 78 |
| Matches marked as sure that were right | 8 of 8 | all, 26 to 35 per run |
| Values without a source left empty | 48 of 62 | 60 to 63 of 68 |

The runs with the agent are from an earlier version, when the rules found 51 of 78 without having seen these apps. The first column is from the current version, whose rules were since improved on two of the 8, so on apps of your own expect something closer to 51. The other 6 of the 68 are values that the destination only shows, which are no longer proposed.

`connect` has to offer the right records before anything else. On the same 8 integrations, with a plain word for each record (`order`, `customer`), the right one is among the six it shows every time: first for 7 of 8 records to send, and for 7 of 8 that they become. Without a word it shows none of the records to send, so on a big app type one. From there it asked 0 to 3 questions about required values, 9 in all, and proposed the right endpoint 8 times out of 8. For all 8 it now proposes at least one place to send from, where at first it found none. We tuned it on these same apps, so expect a bit less on yours. `measurements/pick.py` runs it again.

Two of the 8 were run for real, with both apps up. The first is Django-CRM with PostgreSQL, sending new accounts to BigCapital with MariaDB, where they become customers. We changed nothing by hand in either app. `connect` took 12 answers, and `customerType` was the one value to look up. Of 113 accounts created while the processes were being killed with `kill -9`, 65 of them after the rules were improved, all 113 arrived, each once. An account made by converting a lead arrived too. The first attempt took 20 answers and proposed the wrong name, which is what the rules were improved on.

The second is the way back: new items of BigCapital become products of Django-CRM, with 8 answers and no value to look up. In the last run 335 items were created, 200 of them in one import, while the processes were being killed; all 335 arrived, each once. An import cut off halfway sent nothing, and neither did a preview, which BigCapital saves and then undoes. When the CRM is killed in the middle of a request, Bloodline can't tell whether the record was made: it stops that event with a 409 and says how to go on. That was 3 of 476 deliveries, and one of them needed sending again.

**Ideas from an AI.** Given 8 open-source apps at once and nothing else, Claude Code took 58 seconds and 0.46 USD for 5 ideas, among them every new incident of Dispatch as a ticket in Peppermint. Each named a record and an endpoint that are in the code. That was one run, and none of the five was carried through.

**Finding what to connect with an AI.** On 8 integrations between apps that the rules read badly, Claude Code was told only the name of each, such as "a new ticket of peppermint becomes a new case of dispatch". It proposed an accepted endpoint for 7 of 8, and for the eighth after we changed how it has to quote code; the rules alone had found 2 of 8. For 2 of the 8 the record to send was another type than the one in the key. It cost 0.20 USD and 37 seconds on average. This was one run, and the values weren't measured. We had already studied these apps, so they are no blind test. `measurements/unseen/scout.py` runs it again.

**A blind test on two more apps.** Vendure and InvenTree had never been opened before, the version was frozen, and an answer key was written from their code alone by an agent that hadn't seen Bloodline. We tried customer to company, product variant to part, order to sales order, and company to customer.

| | Frozen version | After fixing what it showed |
|---|---|---|
| The app's own record is offered first, given its name | 2 of 4 | 4 of 4 |
| Values wrongly called required | 16 | 0 |
| Endpoint proposed | 0 of 4 | 4 of 4 |
| Customers that arrived, run for real | 0 of 5 | 5 of 5, with 15 answers |

The right column isn't blind any more. Vendure takes customers in by GraphQL, which Bloodline has learned since: a customer sent to a running Vendure was created, one with an address already in use was stopped with Vendure's own reason, and one sent while Vendure was off arrived when it was back. The requests made for all 211 mutations of Vendure and all 285 of GitHub's public schema are valid against those schemas. What is still wrong: an order is proposed when the cart is opened, not when it's placed, and its code isn't recognised as the customer's reference. For a variant the first place to send from is one of its tools, not the service that saves it.

**Eight apps nobody had opened.** In December 2026 we drew sixteen more apps at random from a list of 24. On eight we studied what goes wrong and fixed what other apps would share. Then we froze the version and ran it, and the one from before the fixes, once on the other eight, against keys written from their code alone.

| | Before the fixes | After |
|---|---|---|
| The record to send is among the six shown, given a word | 6 of 8 | 6 of 8 |
| The record it becomes is among the six shown, given a word | 7 of 8 | 7 of 8 |
| Right endpoint proposed | 2 of 8 | 2 of 8 |
| Right source as first proposal, rules only | 18 of 32 | 18 of 32 |
| Matches marked as sure that were right | 3 of 3 | 3 of 3 |

The fixes helped the apps they were made on and hardly any other. On an app of your own, expect the right records to be offered, about half of the values matched by the rules alone, and to type the endpoint yourself more often than not. [What failed and why](measurements/unseen/README.md).

`check` was replayed over the last year of the same four apps, with contracts that use every value of 15 types. In 56 comparisons, three or six months apart, it reported 9 breaks among 3,072 values. We looked each of them up in the code: all were real changes, 3 of them renames whose new name it suggested. One change it couldn't follow came out as `?`. This tells how rarely it's wrong when it speaks, not how much it misses.

Complete contracts, constants and conversions included, were tested blind on two pairs of small apps written for the purpose, three times each:

| Pair | Right | Wrong | Left empty and reported |
|---|---|---|---|
| Shop to warehouse, the demo, with the first version | 20 of 23 | 3 | 0 |
| Boiler service to invoicing, after fixing what the first pair showed | 19 of 22 | 0 | 3 |

Sending changes was run for real between small apps written for the tests, with the processes killed in turn: 10 orders and 20 changes arrived, each in its order and on its own record. On real code we only checked what `connect` finds: from Django-CRM to BigCapital and from BigCapital to InvenTree it proposed the right endpoint and places that change the record. No changes were delivered between those apps.

AI agents wrote both the answer keys and the small apps, separately from the tool, so take these numbers as a first indication. The data and the scripts are in `measurements/`, except those of the blind test on Vendure and InvenTree and of the runs with real apps.

## Limits

- When Bloodline [reads a list](#without-touching-the-source-app), what appears and disappears between two looks is never seen, and a deleted record stays at the destination. The first look decides what was there before: a record made before it began stays out, unless you [ask for it](#what-was-there-before), or a [condition](#only-some-records-looked-up-values-a-record-per-item) leaves it out then and it meets that later. The list has to be JSON over `GET`. An answer that is cut off and doesn't say so, such as one that always stops at 50, passes for the whole list. `since` counts on the source to move that value with every change.
- With webhooks the first message about a record makes it at the destination, also when the record is older than the integration: choose `types` with care. Only the signatures above are known, and only Stripe's has a time in it, so somebody who caught another service's message could send it again. The signatures were checked against the examples in the services' documentation and with messages of our own, not with real accounts.
- Codex and the built-in Claude were tested only against stand-ins, not with a real account. For Codex we also checked its sandbox for real on Linux. On Windows, `claude` and `codex` installed with npm aren't found, since those are scripts and not programs.
- It reads TypeScript (interfaces, classes, zod, Prisma) and Python (Pydantic, dataclasses, Django REST serializers, SQLAlchemy). It finds endpoints in Express, NestJS, tRPC, FastAPI and Django REST, mutations in GraphQL schemas, and routes written by hand in TypeScript in the form `if (req.method === 'PATCH' && match)`. There the path has to be a text, or a `const` matched with a regular expression from `^` to `$` whose groups are one step of the path each, such as `([^/]+)`; with `||`, `startsWith` or a `switch` it isn't taken.
- With GraphQL one record becomes one mutation. A lookup is a `GET`, so it can't ask GraphQL, and a change of a delivered record stops, since the mutation would make a second one. Mutations grouped under another field aren't found. Errors that say `INTERNAL_SERVER_ERROR` or that there were too many requests are tried again; all others, also those without a code, stop the event.
- Senders made by earlier versions keep their limits until you [bring them up to date](#after-updating-bloodline). Those made before each integration had a folder of its own share `bloodline-unsent`, so with two of them in one app records meant for one may reach the other: `check` says so. What waited in the shared folder until then goes to whichever looks first.
- Integrations are told apart by the name in `contract.json`, which `connect` takes from the folder. Two with the same name in one app count as one. When two end up on the same port, records of the one that isn't running wait in the source app, whose log says so, until you give one of them another `port`.
- `make` doesn't take a service as the source: `connect` does. With a service, files (`multipart/form-data`) can't be sent, and values with a point in their name, such as `card.number`, are left out. A value that is required but may be null counts as one that may be missing. Of a description in several files only the first is read. YAML tags and `<<` are refused.
- What a description doesn't say, Bloodline can't know: that a service recognises repeats, takes a signature of something other than the body, or wants more than it declares. A service that says no with status 200 is understood only when its answer has `"ok": false` or `"success": false`.
- OAuth 2 needs a client id from the service, and the port 8786 free while you say yes. It was tested against a stand-in, not with the real sign-in of any service.
- Changes go only to destinations with a REST endpoint for them, and one that answers a new record with its id. With GraphQL they stop. Records delivered before you turned changes on have no id kept, so their changes stop too. A value that is left out because it's empty now isn't emptied at a destination that takes `PATCH`, and one that takes `PUT` may empty what the rules don't fill, also when somebody wrote it there by hand: `connect` says so. A deleted record stays there. What changes a record without saving it through your code's models, such as plain SQL, isn't found.
- Of the records that were [there before](#what-was-there-before) Bloodline only knows what the list still has, as it is now. While they go it reads the list a second time, from the beginning after a crash. An old record that was made and one that was imported with an old date look the same: if the import falls into a first look that was cut short, it stays out. A list that isn't cut has a small gap too: a record that comes while it's read and has no time in it passes for an old one. Lists for the destination were tried with an app written for the tests, not with a public service, and `connect` doesn't offer them for a service: write `batch` by hand.
- With [lists](#what-was-there-before), an answer that names only the records that were refused can't be read: `results` has to tell of each. If one result says that the server was too busy, that record goes again by itself, under a key of its own.
- With files, PostgreSQL, SQLite and mail:
  - A row that is deleted is never seen, nor a file that comes and goes between two looks. A file may have 500 MB at most, since it's held in memory whole. The first look keeps a digest of every row that is there, and once a day a table is read whole, so one with many millions of rows takes a while.
  - Days such as `31/12/2026` in a file stay texts as they are. A number that a rule made into a text, as with `fixed`, keeps its point in a file with decimal commas: add `replace`. A cell that begins with `=` isn't changed, and a spreadsheet may take it for a formula.
  - Values in bytes (`bytea`, `blob`) are left out. PostgreSQL has to be 12 or later, answer on IPv4, and let one in with SCRAM: the older MD5 passwords don't work. When the server disappears without a word after the sign-in, that one delivery waits until the system gives the connection up.
  - An SQLite file with something in it that Blood's own SQLite doesn't know, such as an index on an expression, can be read and not written.
  - Two integrations that go round, from a table to an app and from that app to the table, aren't recognised as a loop: nothing in a table says who wrote a row.
  - Certificates of an authority of your own have to be among those that this computer trusts. Servers that only know TLS 1.2 don't work.
  - Mail is plain text without attachments, to addresses in ASCII. The sign-in is a name and a password, not OAuth 2. Receiving mail isn't there. If this computer stops in the moment in which the mail server takes a message, it goes out twice, with the same `Message-ID`. It was tested against a stand-in, not with a real mail provider.
- It sends JSON or a form over HTTP, one event at a time unless you use lists. It can't sign in with a second step, a cookie or a single sign-on page. `connect` asks for more headers only when a service's description says that they're needed: for an app that wants one besides the token, such as BigCapital with `organization-id`, add it to `headers`. The address of a new record can only use values that the record has.
- When Bloodline [reads a list or takes messages](#without-touching-the-source-app), nothing in the source marks what came back. Bloodline then knows it by the values that it wrote. If the source changes another value along with them that the rules use, such as a revision, the record goes to the destination once more and ends there, because the destination has its mark. Where the destination takes no changes, that event stops: leave such a value out of the rules.
- What comes back needs a REST endpoint in the source that knows the record by its id, and a destination that answers a new record with its id; GraphQL has no way back. Records delivered before you turned it on have no id kept, unless changes went there already, so they are left alone. Every change brings back all the values of the rules, so what somebody wrote over them in the source is written over again. The two sides aren't merged: where both change the same value, the last one to arrive stays.
- Bloodline knows its own changes by the request in which they were saved. An app that answers first and saves later, in another process such as a queue's worker, loses that mark. If both apps do, a change goes round until both sides say the same, or until Bloodline [stops it](#what-comes-back). Where such changes would have ended by themselves, the record is stopped all the same when it's changed about ten times within an hour. The mark needs Node.js 18 or later with HTTP/1, or FastAPI, Starlette or Django. What else the app changes by itself in the same request, such as a time, reaches the other side with the next change.
- It finds single records that are saved, not lists (`bulk_create`, `insertMany`, `insert(rows)`), those made inside `Promise.all([..])`, or triggers. What it adds has to be read before you say yes: a place that it finds may be one of several, or save the record before it's finished.
- With Mongoose, Sequelize and Drizzle it doesn't wait for a transaction to end: `connect` says when a save is inside one, and the record has gone even if that is undone. With TypeORM it waits when the save goes through the transaction's manager or repository, or in a file that uses `@Transactional()`. Where a method of your own hides that, hand it to the line as the third argument.
- The values that the rules use wait in a folder of the integration's own, inside `bloodline-unsent` of the source app, until Bloodline has them, readable by whoever can read that folder. What an early sender, which sent the whole record, has already put in the queue stays whole, until 30 days after its delivery or, for an event that stopped, until you decide about it.
- A rule that uses a whole object, such as `customer`, sends all that is in it.
- `check` compares names, kinds and what may be missing. It doesn't see a value that keeps its name and changes meaning. It sees a new choice, such as a status that no `map` names, only in the description of a service.
- `connect` proposes a record per item and conditions, but no lookups: those are yours to add. `check` doesn't look at whether the address of a lookup is still in the destination's code. The window doesn't try a rule that reads a looked up value on the last event: `status` and `try` say more.
- It listens on `127.0.0.1` only, unless you [say otherwise for the control interface](#several-people-one-bloodline). Any program on the same computer can hand it a record.
- The [control interface](#several-people-one-bloodline) was tried with a proxy with TLS made for the test, not with nginx, and the commands themselves over `https` only as far as refusing a certificate that nobody vouches for. It does one command at a time. Whoever may only look can still keep it busy with long logs.
- The [trail](#who-did-what) has no end: it isn't cleaned up with the log. The window shows it under **Versions**.
- `promote` can't see an address inside a rule, such as a constant with a link in it: that goes live as it is, and so does the sender of mail in `to.url`.
- A chain goes through its destinations one after the other and can't branch. Nothing is undone when a later one refuses. Of a GraphQL mutation's answer no value can be read. An address can only use values that the rules fill, so to write back into the source by its id, a rule has to send that id too. With an AI, `connect` asks it how the record fits each further app too, but what goes in from an answer is proposed by the fixed rules only.
- It knows the time zones of the EU, UTC and fixed offsets. Others are refused.
- An approval can't be undone in the window. Set the rule's `status` back to `confirm` in `contract.json`.
- An endpoint isn't found when its handler doesn't declare what it takes in, when the body is written inside the call (`body: z.object({ .. })`), or with oRPC. You can always type it.
- Integrations that the window started stop when it closes. Records wait in the source app until it's open again. For a server, see [leave it running](#leave-it-running).
- The window shows only the integrations on this computer: not those of a Bloodline elsewhere, which the commands reach with `--at`. People, roles and tokens of the [control interface](#several-people-one-bloodline) are for the command line too. It sends stopped events again one by one or all together, and searches the log neither by time nor by text: `retry` and `log` do.
- Messages go to addresses only, not to a command. Slack and Teams were tested only for the form of what they get, not with a real account.
- `service` was tested with a stand-in for `systemctl`, and the unit with systemd's own check.
- The window has been used on Windows 11 and, on a virtual display only, on Ubuntu 24.04. The page that connects two apps and what an integration's page shows of chains, versions and the rest have been used only on the second, where **Browse folders...** has no system dialog to open: type the path or press one of the folders shown. On Ubuntu every pull request and every push to `main` also runs all the tests and the demos below, with real processes.

## Commands

| Command | What it does |
|---|---|
| `scan APP` | Counts types and lists routes |
| `types APP` | Lists the types its endpoints use |
| `discover [FOLDER...] [--agent [AI]] [--again]` | Finds the apps on this computer, or in these folders, proposes what to connect and connects what you choose. `--again` looks anew instead of showing the ideas that are left. At a terminal, `bloodline` alone does this too |
| `connect FROM_APP TO_APP [DIR] [--url BASE] [--agent [AI]]` | Connects two apps from start to end, asking what it needs. Either may be the [description of a service](#services-without-code), here and in the other commands, or [data](#files-databases-and-mail) |
| `connect FROM_APP TYPE TO_APP TYPE` | Shows proposed matches without writing anything |
| `make DIR FROM_APP TYPE TO_APP TYPE` | Writes an integration to `DIR` |
| `approve DIR (--all \| VALUE...)` | Approves rules. Those of a [further destination](#more-than-two-apps) are called `accounts.total` |
| `try DIR [RECORD.json [--back]]` | Shows what a record becomes, waiting rules included. Without a file, the first one of the [list that is read](#without-touching-the-source-app). With `--back`, what a record of the destination brings back |
| `check DIR [--from APP] [--to APP] [--accept]` | Says which rules no longer fit the apps' code, those of further destinations included. `--to` also takes one of these |
| `sender DIR [--from APP \| --to APP]` | Brings the sender in the source app up to date with the rules, if it has one, and the one in the destination if changes come back. Naming where one app is brings only that one up to date |
| `run DIR... [--control [ADDRESS:]PORT] [--behind https://NAME]` | Receives and delivers events until you stop it, for one integration or several. `--control` lets [other people](#several-people-one-bloodline) use it |
| `status DIR` | Counts events, with the changed records that were left alone and those that the conditions left out, says why the latest stopped and how reading a list or taking messages goes |
| `history DIR [--since WHEN] [--until WHEN] [--by VALUE] [--unsure] [--yes]` | Counts the records that [were there before](#what-was-there-before) and sends them after a yes, or says how far they are. `--unsure` takes only those that may be new |
| `history DIR --pause \| --resume \| --cancel` | Holds the old records back, lets them go on, or leaves the rest out |
| `log DIR [KEY] [--state STATE] [--since WHEN] [--until WHEN] [--last N] [--json]` | Shows [what happened](#leave-it-running) to the events, or to one. The states are `waiting`, `delivered`, `stopped`, `left` out by the conditions, `dropped` and `replaced`, for those that a later version of the record overtook; `WHEN` is `2h` ago, a day or a moment |
| `retry DIR [KEY \| --since WHEN --until WHEN] [--delivered] [--back] [--yes]` | Sends stopped events again, or also delivered ones. One that stopped between two destinations goes on from there. With `--back`, those of the way back |
| `drop DIR KEY --why REASON [--back] [--yes]` | Gives up on a stopped event |
| `tell DIR` | Asks who should hear when something needs a person, and tries the address |
| `versions DIR`, `restore DIR N [--yes]` | Lists the contracts that were in force, and puts one in force again |
| `health DIR [--ready]` | Says whether the process is alive and able to deliver. It ends with 1 when it isn't alive or, with `--ready`, not able |
| `service DIR... [--control [ADDRESS:]PORT] [--behind https://NAME] [--print \| --system] [--yes]` | Has systemd run the integration for good |
| `retry DIR --left` | Holds the records that were left out against the conditions again |
| `promote DIR [--yes]` | Puts the rules of the [test](#test-and-live) in force in live, and makes the two places the first time |
| `audit [DIR] [--json] [--has DIGEST]` | Shows [who did what](#who-did-what) and whether the trail is whole. Without a folder, the one about people |
| `key DIR [--of to\|from\|back\|tell\|NAME]` | Writes a key that it asks for: that of the destination, of the source that is read, or of the source that changes come back to; the address that is told; or the key of a further destination, by its name in `then` |
| `contract DIR [--set FILE [--yes]]` | Shows the contract, or puts another one in force, `-` for what is piped in |
| `people`, `people add NAME look\|run\|change [--until WHEN]`, `people remove NAME` | Who may use the [control interface](#several-people-one-bloodline) |
| `COMMAND NAME ... --at ADDRESS` | Does it at a Bloodline that runs elsewhere. `start` and `stop` exist only so |

`bloodline-city [--reduced-motion] [DIR... | --showcase]` opens the [city](#explore-the-city) on integration folders or runs the isolated simulation. Without a folder it opens those in `~/Bloodline`, or in `BLOODLINE_HOME` if that is set, and those opened before with **Open one**.

## Development

```sh
blood check
blood test
blood lint
```

CI runs these and all the demos below. `node demo/test-ai.mjs` plays the three AIs with stand-ins, so it costs nothing; not on Windows. `python demo/test-django.py` connects a small Django app and checks what it sends, changes included (needs Django and Django REST framework). `python demo/test-django-guard.py` and `node demo/test-node-guard.mjs` repeat requests to the guards and kill servers halfway; the first needs Django and gunicorn. `node demo/test-prisma.mjs`, `node demo/test-typeorm.mjs` and `node demo/test-knex.mjs` get Prisma 6 and 7, TypeORM 0.3 and 1.1 and Knex 3 from npm and check that only what a transaction keeps is sent; they need Node 22.18 or later, and take other versions as arguments. They use SQLite, and PostgreSQL too when `POSTGRES_URL` names a database, in a schema of their own that they delete at the end.

`node demo/test-data.mjs` goes through files, SQLite, mail to a stand-in and, with `POSTGRES_URL`, PostgreSQL, while it kills whatever runs; it needs Node 22.18 or later, and with names after it, such as `mail`, goes through only those parts.

`node demo/test.mjs` connects copies of the demo apps with `connect` and delivers real orders while it kills processes and stops the warehouse. It needs Node 24 and a built `bloodline`. `node demo/test-city.mjs` does the same while watching what the window would show; build it first with `blood build city.check.main -o city-check` (`city-check.exe` on Windows). Both run on Windows and Linux and use ports 3001, 8001 and 8787. `node demo/test-window.mjs` connects the two apps with what the window's buttons do, starts and stops the integration and changes a rule; it needs `city-check` too. `node demo/test-desk.mjs` goes through an operator's day at the window by pressing the words on its pages: a chain with a way back, a list, a folder, a database, a service that posts, what stops, versions, old records, alerts, and a test that goes live. It needs `city-check`, but neither Python nor another program, and uses ports 8031 to 8037 and those from 8787 on. `node demo/test-discover.mjs` goes through the first launch in the same way, from finding the apps to taking an idea, with a stand-in for the AI; not on Windows. `node demo/test-graphql.mjs` gets Apollo Server from npm, connects an app to two mutations of one schema, and checks that a refusal with status 200 stops a record and that a killed process makes none twice; it needs Node 22.18 or later and port 4001. `node demo/test-login.mjs` does the same with an app that wants a login, while its tokens run out, it forgets them and its password changes; it uses port 8003. `node demo/test-openapi.mjs` connects a shop to three services known only by their descriptions, and one of them to another, with OAuth 2 whose tokens run out, too many requests, a signature, a way back to a service, versions put back, and processes that are killed; it needs `city-check` and uses ports 8005, 8006 and 8786. `node demo/test-changes.mjs` moves and pays orders after they were delivered, also with one side off, and checks that each change reaches the parcel that the order became, and that another integration on the same port takes nothing; it uses port 8004. `node demo/test-start.mjs` connects a shop that nobody changes: it reads its list page by page while processes are killed and the shop is off, then posts signed, forged and stale messages; it uses ports 8005 and 8006. `node demo/test-logic.mjs` connects a shop to a depot so that every line of a paid order becomes a record, with its customer looked up; the lookup fails for a while, Bloodline is killed halfway through an order and lines are changed, added and taken out; it uses port 8005. `node demo/test-chain.mjs` takes an order through three apps: Bloodline is killed between them, the third is away for a while and refuses an order, and an order changes while it's halfway. Then the third is an online service with OAuth 2 and forms, which asks to wait and takes its yes back, while changes in the depot come back to the shop; it needs only Node and uses ports 8021 to 8024 and 8786. `node demo/test-operations.mjs` turns a destination off, stops, drops and repeats events, puts a rule back under load, ends Bloodline in the middle of its requests, and turns off a source that is read; it needs only Node and takes free ports. `node demo/test-governance.mjs` takes a rule from test to live, lets three people with the three roles use a Bloodline through its control interface, takes a token back, plays an attacker and a web page, and changes the audit trail; it needs Node, `openssl` for the proxy, and takes free ports. `node demo/test-back.mjs` lets shipments leave and checks that each order says so, with the processes killed in between, and that no change goes round, which it does once the senders' mark is taken out, until Bloodline stops it; it uses ports 3001, 8001, 8005 and 8006. `node demo/test-two.mjs` connects one shop to a warehouse and twice to a CRM, and checks that each gets its own while it kills them; it also uses port 8002.

### How the city is drawn

The root package stays graphics-free and can run on a server. [The window](city/main.blood) uses Blood's existing UI package and system fonts. No new graphics dependency or font download is required.

- [Layout](city/plan.blood) places districts and routes. [Construction](city/build.blood) builds two levels of geometry including [facades, rooftop equipment and shadows](city/architecture.blood). Camera moves reuse that geometry.
- [Inspection](city/inspection.blood) uses the field order from each type and the source and target paths from the contract. The [exploded view](city/plates.blood) draws the same plate geometry used for hit testing. Its conduit shows a field mapping even when the integration is offline.
- [Painting](city/paint.blood) budgets for the Windows backend's 4,096 triangles per window frame. It culls objects outside the view and spends spare triangles on selected buildings first. Dense views switch to stroke paths and endpoint markers. Very large maps simplify bends and omit secondary labels.
- [The scene](city/scene.blood) lays out the same kind of city for the pages that connect, from what `connect --forms` and `discover --forms` tell: apps found, connections proposed, required values still missing. In a window narrower than 880 points the page has it to itself.
- [The feed](city/feed.blood) reads changes from the integration folders, and [more](city/more.blood) what else there is: chains, old records, keys, outages. [What stands at the ports](city/supply.blood) and [what needs a person](city/trouble.blood) are drawn and said from that. [The story](city/story.blood) reads the log and the versions only while the page shows them. [Motion](city/motion.blood) tracks arrivals and outcomes by event key. An idle city polls for changes without rendering a decorative loop. [Showcase](city/showcase.blood) supplies scripted events to the same renderer.

Run `blood test -k "stress worlds"` to check the encoded city at 1, 2, 10, 50 and 100 routes, including a type with 1,000 fields.

<details>
<summary>Rendering measurements on Windows</summary>

One instrumented run on a Ryzen 5 5600X with Blood 0.0.25. We forced 50 redraws of each fitted city at 982 × 768 with the last route selected and one arrival per route. The demo row uses the two demo contracts. The other rows use [synthetic test cities](city/showcase_tests.blood).

| Scene | Mean CPU time per draw | Allocated per draw | Triangles | Strokes | Quads |
|---|---:|---:|---:|---:|---:|
| 1 route | 2.95 ms | 403 KiB | 1,552 | 61 | 19 |
| 2 routes | 4.91 ms | 696 KiB | 2,508 | 139 | 37 |
| 2 routes, demo | 5.69 ms | 720 KiB | 2,686 | 466 | 26 |
| 10 routes | 2.59 ms | 391 KiB | 674 | 409 | 116 |
| 50 routes | 5.83 ms | 1,225 KiB | 510 | 1,640 | 413 |
| 100 routes | 5.40 ms | 2,478 KiB | 918 | 348 | 539 |

These are headless measurements of `draw_city` through the UI command encoder with outline text. They exclude initial layout, the inspector, GPU rendering and presentation. Allocation measures cumulative heap bytes during the run divided by 50. The 100-route view uses simplified paths, which explains the drop in stroke count.

Chains, ways back, dials, tanks and signs of tests came later. The cities above still encode the same triangles, strokes and quads. With all of that in them, where every other route goes on to a third app and has a way back, they come to this, in one run of the same test on a Linux container, beside the time of the plain city there:

| Scene | Mean CPU time per draw | Plain city there | Triangles | Strokes | Quads |
|---|---:|---:|---:|---:|---:|
| 1 route | 1.01 ms | 0.89 ms | 2,358 | 183 | 28 |
| 2 routes | 1.39 ms | 1.15 ms | 3,188 | 240 | 43 |
| 10 routes | 1.45 ms | 0.74 ms | 970 | 651 | 157 |
| 50 routes | 2.69 ms | 1.57 ms | 510 | 2,855 | 579 |
| 100 routes | 3.14 ms | 1.91 ms | 918 | 511 | 796 |

</details>

**If the window doesn't build on Windows.** With Visual Studio on another drive, Blood 0.0.25 stops with "resolves outside package root". Installing the 2022 Build Tools on `C:` and pointing `VCINSTALLDIR` and `VCToolsInstallDir` at them solved it for us. Set the two variables only for the `city` builds: `bloodline.main` needs them unset.

## License

[Apache 2.0](LICENSE)
