# Connect two apps

You point at two apps, and Bloodline asks what their code doesn't say. Everything else on this page is for when you want to know what it did, or to do it by hand.

The window and the terminal ask the same questions and write the same files. **Start with the window**: it finds your apps by itself.

## In the window

Open `./bloodline-city` without a folder. The first time, it looks around by itself:

1. **Your apps.** It finds the apps in your home folder and says what each one is, what it holds and how many endpoints it has. This happens on your computer, and nothing leaves it. Each app rises as a district in the city beside the page, with a building for each record it holds. You untick those that don't matter, and can add a folder.
2. **Ideas.** The AI that you choose reads those apps together and proposes up to six connections. The most useful one is on show, and its artery is lit in the city: what happens, what it saves you, what to look out for. One whose record or endpoint isn't in the code is left out. Press another one, in the list or in the city, to look at it. Say what you want in your own words and it looks for that instead.
3. **Values, address, code, start.** Press **Connect them**: the city keeps those two apps, and only what the AI couldn't settle is asked. One answer stands out wherever there is a usual one. A required value without a rule shuts the gate on the artery, and the artery lights up when the integration starts. Nothing in your apps changes before you have seen the lines and said yes.

[![The city of the four apps that were found. The artery from the shop to the warehouse is lit, and beside it the page proposes that every paid order becomes a shipment.](discover.png)](discover.png)

The ideas that you didn't take wait under **See ideas**, at no further cost. Without an AI you pick two of the apps that it found and answer more questions. `./bloodline discover` does the same at a terminal, and `./bloodline discover FOLDER` looks only there. To choose two folders yourself, press **Connect two apps**.

[![The shop and the warehouse with the artery between them. Its gate is shut, with a 1 on it: of what the warehouse will get, listed beside the city, one required value is still missing.](connect.png)](connect.png)

The window asks the same questions as the command below and writes the same files, into `~/Bloodline`. An integration then has its own page, with **Start** and **Stop**, and under **More** also **The rules**, **Check the apps**, **Try a record** to see what the destination would get without sending it, and **The lines in the apps**, which brings the sender up to date. Close the window halfway and **Go on connecting** picks up from there. **Open an integration from a folder** adds one made elsewhere.

What you start in the window runs while the window is open.

## At a terminal

One command, with the folders of the two apps:

```sh
./bloodline connect path/to/shop path/to/warehouse
```

It reads the code of both and asks only what the code doesn't say:

1. **What to send.** Pick a record from a short list, or type a word such as `order`.
2. **The values it can't be sure of.** Answer with a number, a name or a small sum. It knows units, dates and lists of choices, so it asks what `standard` becomes and offers `ECO` and `PRI`.
3. **One page with everything that will be sent**, to correct or accept. What stays out is listed too.
4. **Where the warehouse answers.** It works out the endpoint, prefixes and versions included, and proposes the address. If the warehouse wants a key, say in which header. If it wants a name and a password, answer `login`: it finds where to sign in.
5. **Whether changes go too.** If the warehouse has an endpoint that changes what it was sent, it offers to use it: see [records that change](records.md#records-that-change). If the shop has one, it offers that changes [come back](records.md#what-comes-back). Then it asks whether the record goes on to [another app](records.md#more-than-two-apps).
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

### Let an AI do most of it

`connect` and the window first ask which one should help. Say in your own words what should happen, or nothing at all, and it reads both apps and proposes which record goes, what it becomes and at which endpoint. After your yes it works out the values, conversions included, and you check its page. There are three ways, and it uses the same rules with each:

| | What it needs | `--agent` |
|---|---|---|
| Claude Code | [Claude Code](https://claude.com/claude-code), signed in | `claude`, or `claude:MODEL` |
| Codex | [Codex](https://developers.openai.com/codex/cli), signed in | `codex`, or `codex:MODEL` |
| Built in | Nothing to install, only an API key from platform.claude.com. `connect` asks for it and keeps it in `~/Bloodline/ai/key`, or set `ANTHROPIC_API_KEY` | `api`, or `api:MODEL` |

With `--agent` alone it takes the one used last. All three only read: Claude Code and the built-in one get tools for nothing else, and Codex runs in its own sandbox, without a network and with only the apps that you chose to read. What they read goes to Anthropic, or to OpenAI with Codex, under your account. There are at most three requests for an integration, and one each time that it looks for ideas. Claude Code and the built-in one stop at about 1 USD each, Codex only at 10 minutes. The demo above cost 0.40 USD and 80 seconds with Claude Code. The built-in one uses Claude Opus 5.6, which needs an account that lets Anthropic keep data for 30 days, and lets another Claude model answer if that one declines a request; `api:claude-sonnet-5-6` costs less.

A type that Bloodline can't read by itself, such as a body checked by hand, the AI can describe. Each value counts only if the line it quotes is really there; they are kept in `found.json`, and `check` looks those lines up again.

### What it writes

The integration is a folder, `shop-to-warehouse` unless you give a third argument:

| File | What it's for |
|---|---|
| `contract.json` | The rules, one for each value of the destination |
| `send-to-bloodline.ts` or `send_to_bloodline.py` | The sender for the source app, with the list of the values that it lets out |
| `once_per_key.py` or `once-per-key.ts` | A guard against duplicates for the destination |
| `shapes.txt` | What both apps looked like when the rules were made, for [`check`](#when-the-apps-change) |
| `README.md` | Where each piece goes, for when you'd rather do it by hand |
| `key` | The destination's key, or the name and the password to sign in with, if it wants them. Git leaves it out |
| `to/`, `from/`, `tokens` | Only for a [service](sources.md#services-without-code): the copy of its description, and what OAuth 2 gave. Git leaves the second out |
| `back/` | The sender for the destination, if changes [come back](records.md#what-comes-back), and the source's `key` and `tokens` if it wants them |
| `tell` | The address that hears of it when [something needs you](running.md#leave-it-running), if you gave one. Git leaves it out |
| `audit/` | [Who did what](running.md#who-did-what). Git leaves it out |
| `live/` or `test/`, `live.json` | Only with [a test and a live place](running.md#test-and-live) |

### Where it sends from

It looks for the places where your code saves a new record and puts the line there, after what belongs to the record and before the function returns. If there are several, such as a web page and an API, you choose which ones.

| In the source app | What it recognises |
|---|---|
| Django | `save()` of a serializer, a form or a model, `objects.create`, `order.payments.create`, `get_or_create`, and viewsets and create views that leave saving to the framework |
| SQLAlchemy | `add`, `commit` and `refresh` in one function |
| TypeScript | `create`, `save` and `insert` of Prisma, TypeORM, Mongoose, Sequelize, Objection, Drizzle and repositories of your own, with or without `;`. What is saved without a name, as in `await orders.create(..)`, gets one |
| All | A function such as `createOrder` that says in its signature that it gives back an `Order` |

With Django the record goes out as your serializer shows it, once its transaction is over, and never if that is undone. With Prisma, TypeORM, Objection and Knex the line gets the transaction, and does the same; a relation that a rule needs, such as an item's category, is read along, with Prisma only the values that the rules use. Prisma doesn't say when a transaction ends, so the file listens inside it: that works with versions 4 to 7, and a version where it no longer does is in the app's log. With the other TypeScript libraries it can't know: when the save is inside a transaction, `connect` says so. Sending never breaks the app: what can't be sent is in its log. When it finds no place, point at one, as in `src/orders.ts:62 order`, or add the line yourself, as the folder's `README.md` shows.

When it finds no place but an endpoint that lists the records, or you'd rather leave the source's code alone, Bloodline [fetches them by itself](sources.md#without-touching-the-source-app).

### GraphQL

When the destination has a schema, in `.graphql` files or in its TypeScript, its mutations are offered like any other type: a `Buyer` becomes `createCustomer`, and the values fill `input.firstName` and the rest. `connect` asks at which path GraphQL is answered, since no schema says it, and proposes what it finds in the code. A GraphQL server also says no with status 200. So the request asks for the type of the answer and for `errors`, `userErrors` or `success` where the schema has them, and only the answer that is the record counts as delivered. `EmailInUse` stops the event, and the window says why. An app that keeps its schema only in code, as NestJS, type-graphql, Strawberry and Graphene can, has to write it to a file first: `connect` says how.

### Signing in

Many apps have no key to give out, only a login. `connect` looks for it in the code: a type with a name and a password at an endpoint such as `/auth/signin`, a GraphQL mutation, the token views of Django REST, FastAPI's form. You confirm the place and give the name and the password once. Bloodline then signs in by itself, keeps the token in memory only, and gets a new one before it runs out, or when the destination stops taking it. The record that was refused for it goes again at once. When signing in itself is refused, `status` says why; that isn't tried again for 5 minutes, or until you change the file `key`, so that the account doesn't get locked. Then `./bloodline retry my-integration` sends what stopped. Give Bloodline an account of its own, with no more rights than it needs.

### A service instead of an app

Where a folder is asked for, `connect` and the window also take the OpenAPI description of a service, a file or its https address: see [services without code](sources.md#services-without-code). They also take [files, databases and mail](sources.md#files-databases-and-mail).

### More than one destination

Run `connect` again, from the same app to another one: each integration gets a free port, a waiting folder and a sender of its own, and its line goes beside the first, as `sendToBloodlineShopToCrm(..)` where the name is taken. Records of one never reach the other, and one destination that is down doesn't hold up the rest. `./bloodline run shop-to-warehouse shop-to-crm` runs both in one process.

### What leaves the app

Only the values that the rules use, those that wait for your yes included. The sender drops the rest before it writes anything, so a password's hash that was loaded with a customer stays where it is. The list is the line `const used = ..` of the file. When you let a rule in `contract.json` use another value, run `./bloodline sender my-integration`: it shows what changes in the app's copy and writes it after your yes. Until then an event that lacks the value stops and says which one, instead of arriving without it.

## In a script, or by hand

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

The operations are `const`, `default`, `map`, `text`, `number`, `trim`, `lower`, `upper`, `join`, `first_word`, `rest_words`, `date`, `iso_to_unix`, `unix_to_iso`, `scale`, `round`, `fixed`, `add`, `subtract`, `multiply`, `first`, `count` and `sum`, and [those for texts, lists, divisions and moments](records.md#only-some-records-looked-up-values-a-record-per-item). Check the result on a real record with `./bloodline try my-integration record.json`, follow the folder's `README.md`, then `./bloodline run my-integration`.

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

## When the apps change

An integration breaks when someone who doesn't know about it changes one of the apps. `check` reads both apps again and says which rules no longer fit their code:

```
$ ./bloodline check my-integration
! from delivered is gone, and shipped is made from it: perhaps now it's isDelivered (src/invoice.dto.ts:369)
? from positions[].answers (order.py:848): it's there, but not what's in it any more, and notes is made from positions[].answers[].text
+ from dueDateFormatted (src/invoice.dto.ts:275)
1 break (!), 1 to look at (?), 1 new (+)
```

It ends with 1 when something breaks, so it can stop a pull request. In the repository of one app, name that app and only its end is checked: `./bloodline check my-integration --from .`

It also reads the sender in the source app, and says so when it leaves out a value that a rule uses. `?` is what Bloodline can't tell by reading. It never stops anything. `shapes.txt`, written by `make`, holds what the apps looked like when you agreed. After a change that's fine, `--accept` writes it again. Lines that begin with `change` are about what a [later change](records.md#records-that-change) sends, those with `back` about what [comes back](records.md#what-comes-back).
