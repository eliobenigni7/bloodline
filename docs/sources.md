# Beyond your own code

Not everything that holds records is an app whose code you can read. A service has a description, a supplier leaves files in a folder, an old program has a table. `connect` takes all of them where it takes a folder of code, and from there on they behave like an app.

| You have | Go to |
|---|---|
| A service with an OpenAPI description | [Services without code](#services-without-code) |
| CSV, JSON lines, PostgreSQL, SQLite, a mail server | [Files, databases and mail](#files-databases-and-mail) |
| An app that nobody may change | [Without touching the source app](#without-touching-the-source-app) |

## Services without code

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

- **Signing in.** Keys in a header or a cookie, a name and a password, bearer tokens, and OAuth 2 as an app of its own or for a person. For the last you say yes once in the browser, which comes back to `http://127.0.0.1:8786/callback` on this computer: the service wants to know that address beforehand. Tokens are kept in the file `tokens`, which only you can read, and are renewed before they run out or when the service stops taking them, by one task at a time. When it takes back your yes, `status` says so, an [alert](running.md#leave-it-running) says that a person has to sign in again, and the same `connect` does it. A key that belongs in the address isn't sent, since addresses end up in logs.
- **Records from a service.** Its description has no place for a line of code, so Bloodline reads the list of its records, or takes in what it posts: see [without touching the source app](#without-touching-the-source-app). It finds the request that gives the list, asks how often, and signs in there too, with a key and tokens of their own in the folder `from`.
- **What comes back.** A service can be the source that [changes come back to](records.md#what-comes-back): `connect` finds the request that changes its record, and signs in for that once more, with what goes in the folder `back`. The other way round doesn't work. Only a line of code can say that a record changed, so nothing comes back from a service, and `connect` says so.
- **Too many requests.** With 429, or 503 with a `Retry-After`, the whole integration waits for as long as the service says, then goes on with one record at a time until one gets through. A 429 doesn't count as a try, so no record is given up because of it. The same goes for lookups and for what comes back. The log says that it waits. That isn't an outage at first: `/ready` stays well for ten minutes, while an [alert](running.md#leave-it-running) goes out once it lasts as long as `down` says.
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

We ran it on 18 public descriptions of up to 45 MB: [how well it reads them](evidence.md#reading-public-descriptions).

## Files, databases and mail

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

[![A row that is entered in the ledger becomes an invoice in the accounts. The clock at the database says that Bloodline looks there every so often, and the page says when it looks next.](table.png)](table.png)

| What | How to name it | Records come from it | Records go to it |
|---|---|---|---|
| CSV | `orders.csv`, or a folder of them | yes | one more line each |
| JSON lines | `orders.jsonl`, or a folder of them | yes | one more line each |
| SQLite | `shop.db`, `shop.sqlite` | rows of a table | rows of a table |
| PostgreSQL | `postgres://NAME@HOST/DATABASE` | rows of a table | rows of a table |
| Mail | `smtp://NAME@HOST`, or `smtps://` | no | a message each |

All of these can also be a [further destination](records.md#more-than-two-apps). A table counts as a type and a column as a value, so matching, conversions, conditions, the log, alerts and `check` work as with an app.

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

## Without touching the source app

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
| `all` | Whether the records that are there at the first look go too, [behind what is new](records.md#what-was-there-before). Usually they don't, and when one of them changes, `status` counts it as left alone |

- A record that has the same values as before, as far as the rules use them, sends nothing. One that changed is a new version, and goes the way of [records that change](records.md#records-that-change).
- The place to go on from moves only after a whole look, and the next one goes back 5 minutes further. So a look that was cut short is done again, and the queue knows what it already has.
- When the source is off or refuses, Bloodline asks again after 1 second, then 2, up to every 5 minutes, for as long as it takes. `status` says why and when it's next.
- When an answer says that there are more pages but not where, Bloodline stops and says so rather than leaving some out.
- `from` takes `auth` and `login` as [`to` does](connect.md#in-a-script-or-by-hand). The key, or the name and the password, go into the file `from/key` of the integration's folder. A link to the next page is followed only at the same address, so the key goes nowhere else.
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
