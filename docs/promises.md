# What it promises, and where it stops

Data between two apps is somebody's order, invoice or salary. So this page comes in two halves of the same weight: what you can rely on, and what you can't. The second half is long because we wrote down everything we know.

## Promises

- **Nothing uncertain without you.** Only a match that the fixed rules are sure of goes ahead by itself. What an AI proposes always waits for a person. A required value without an approved rule keeps the integration from starting; an optional one is left out.
- **Nothing invented.** The AI has to quote the code it relies on, and Bloodline looks the quote up in the file. An endpoint without such a line is shown as one to check. A value it can't work out stays empty and is reported.
- **No lost events.** The sender writes to disk before it returns, so the source app doesn't wait for Bloodline or fail when it's down. Accepted events are in SQLite before they are acknowledged. A Bloodline that gets a record meant for another integration refuses it, and the record waits in the source app for the right one.
- **The latest version wins.** The versions of one record go in order, one at a time, and one that was refused is dropped when a later one arrives. A change goes to the record that was made for it and never makes a second one: without an endpoint for it, or without the id, it stops and waits for you. See [records that change](records.md#records-that-change).
- **At least one delivery.** After a crash an event may go out twice, always with the same `Idempotency-Key`. The destination has to recognise it, and the guard that `connect` adds does that for FastAPI, Starlette, Django, NestJS, Express and Fastify: a repeat gets the first answer again, one that is still running gets 425, and one that stopped halfway gets 409 for a person to look at. With Django it keeps a table `bloodline_done` in the app's database, with Node.js a folder `bloodline-keys`, which has to outlive a restart.
- **Errors you can act on.** When the destination is down, Bloodline tries again for about a day. When it refuses an event, the event stops, and the window says which value was wrong and lets you send it again.
- **Personal data doesn't pile up.** Only what the rules use leaves the source app. The body of a delivered event is erased from `events.db` after 30 days, at the daily clean-up of a running process. Its key and a digest stay, to recognise a repeat. The log, the messages and the numbers have none of it. Events that need a decision keep theirs.

A contract holds no code: rules can only use the [listed operations](connect.md#in-a-script-or-by-hand), and their arithmetic is exact. The running process picks up a changed `contract.json` by itself. If the file breaks or disappears, it goes on with the last rules it could use, so stop the process to stop deliveries.

## Where it stops

Before you build on it, read the part about what you use. **The three that matter most:** it was never used with a real public service, a real mail provider or in anybody's production; it makes, changes and never deletes; and after a crash a destination without the guard may get a record twice.


### Reading your code

- It reads TypeScript (interfaces, classes, zod, Prisma) and Python (Pydantic, dataclasses, Django REST serializers, SQLAlchemy). It finds endpoints in Express, NestJS, tRPC, FastAPI and Django REST, mutations in GraphQL schemas, and routes written by hand in TypeScript in the form `if (req.method === 'PATCH' && match)`. There the path has to be a text, or a `const` matched with a regular expression from `^` to `$` whose groups are one step of the path each, such as `([^/]+)`; with `||`, `startsWith` or a `switch` it isn't taken.
- An endpoint isn't found when its handler doesn't declare what it takes in, when the body is written inside the call (`body: z.object({ .. })`), or with oRPC. You can always type it.
- It finds single records that are saved, not lists (`bulk_create`, `insertMany`, `insert(rows)`), those made inside `Promise.all([..])`, or triggers. What it adds has to be read before you say yes: a place that it finds may be one of several, or save the record before it's finished.
- With Mongoose, Sequelize and Drizzle it doesn't wait for a transaction to end: `connect` says when a save is inside one, and the record has gone even if that is undone. With TypeORM it waits when the save goes through the transaction's manager or repository, or in a file that uses `@Transactional()`. Where a method of your own hides that, hand it to the line as the third argument.
- `check` compares names, kinds and what may be missing. It doesn't see a value that keeps its name and changes meaning. It sees a new choice, such as a status that no `map` names, only in the description of a service.
- Codex and the built-in Claude were tested only against stand-ins, not with a real account. For Codex we also checked its sandbox for real on Linux. On Windows, `claude` and `codex` installed with npm aren't found, since those are scripts and not programs.

### What waits in the source app

- The values that the rules use wait in a folder of the integration's own, inside `bloodline-unsent` of the source app, until Bloodline has them, readable by whoever can read that folder. What an early sender, which sent the whole record, has already put in the queue stays whole, until 30 days after its delivery or, for an event that stopped, until you decide about it.
- A rule that uses a whole object, such as `customer`, sends all that is in it.
- Senders made by earlier versions keep their limits until you [bring them up to date](running.md#after-updating-bloodline). Those made before each integration had a folder of its own share `bloodline-unsent`, so with two of them in one app records meant for one may reach the other: `check` says so. What waited in the shared folder until then goes to whichever looks first.

### Services, GraphQL and requests

- It sends JSON or a form over HTTP, one event at a time unless you use lists. It can't sign in with a second step, a cookie or a single sign-on page. `connect` asks for more headers only when a service's description says that they're needed: for an app that wants one besides the token, such as BigCapital with `organization-id`, add it to `headers`. The address of a new record can only use values that the record has.
- With GraphQL one record becomes one mutation. A lookup is a `GET`, so it can't ask GraphQL, and a change of a delivered record stops, since the mutation would make a second one. Mutations grouped under another field aren't found. Errors that say `INTERNAL_SERVER_ERROR` or that there were too many requests are tried again; all others, also those without a code, stop the event.
- `make` doesn't take a service as the source: `connect` does. With a service, files (`multipart/form-data`) can't be sent, and values with a point in their name, such as `card.number`, are left out. A value that is required but may be null counts as one that may be missing. Of a description in several files only the first is read. YAML tags and `<<` are refused.
- What a description doesn't say, Bloodline can't know: that a service recognises repeats, takes a signature of something other than the body, or wants more than it declares. A service that says no with status 200 is understood only when its answer has `"ok": false` or `"success": false`.
- OAuth 2 needs a client id from the service, and the port 8786 free while you say yes. It was tested against a stand-in, not with the real sign-in of any service.

### Lists and webhooks

- When Bloodline [reads a list](sources.md#without-touching-the-source-app), what appears and disappears between two looks is never seen, and a deleted record stays at the destination. The first look decides what was there before: a record made before it began stays out, unless you [ask for it](records.md#what-was-there-before), or a [condition](records.md#only-some-records-looked-up-values-a-record-per-item) leaves it out then and it meets that later. The list has to be JSON over `GET`. An answer that is cut off and doesn't say so, such as one that always stops at 50, passes for the whole list. `since` counts on the source to move that value with every change.
- With webhooks the first message about a record makes it at the destination, also when the record is older than the integration: choose `types` with care. Only the signatures above are known, and only Stripe's has a time in it, so somebody who caught another service's message could send it again. The signatures were checked against the examples in the services' documentation and with messages of our own, not with real accounts.

### Files, tables and mail

- With files, PostgreSQL, SQLite and mail:
  - A row that is deleted is never seen, nor a file that comes and goes between two looks. A file may have 500 MB at most, since it's held in memory whole. The first look keeps a digest of every row that is there, and once a day a table is read whole, so one with many millions of rows takes a while.
  - Days such as `31/12/2026` in a file stay texts as they are. A number that a rule made into a text, as with `fixed`, keeps its point in a file with decimal commas: add `replace`. A cell that begins with `=` isn't changed, and a spreadsheet may take it for a formula.
  - Values in bytes (`bytea`, `blob`) are left out. PostgreSQL has to be 12 or later, answer on IPv4, and let one in with SCRAM: the older MD5 passwords don't work. When the server disappears without a word after the sign-in, that one delivery waits until the system gives the connection up.
  - An SQLite file with something in it that Blood's own SQLite doesn't know, such as an index on an expression, can be read and not written.
  - Two integrations that go round, from a table to an app and from that app to the table, aren't recognised as a loop: nothing in a table says who wrote a row.
  - Certificates of an authority of your own have to be among those that this computer trusts. Servers that only know TLS 1.2 don't work.
  - Mail is plain text without attachments, to addresses in ASCII. The sign-in is a name and a password, not OAuth 2. Receiving mail isn't there. If this computer stops in the moment in which the mail server takes a message, it goes out twice, with the same `Message-ID`. It was tested against a stand-in, not with a real mail provider.

### Changes, and what comes back

- Changes go only to destinations with a REST endpoint for them, and one that answers a new record with its id. With GraphQL they stop. Records delivered before you turned changes on have no id kept, so their changes stop too. A value that is left out because it's empty now isn't emptied at a destination that takes `PATCH`, and one that takes `PUT` may empty what the rules don't fill, also when somebody wrote it there by hand: `connect` says so. A deleted record stays there. What changes a record without saving it through your code's models, such as plain SQL, isn't found.
- What comes back needs a REST endpoint in the source that knows the record by its id, and a destination that answers a new record with its id; GraphQL has no way back. Records delivered before you turned it on have no id kept, unless changes went there already, so they are left alone. Every change brings back all the values of the rules, so what somebody wrote over them in the source is written over again. The two sides aren't merged: where both change the same value, the last one to arrive stays.
- When Bloodline [reads a list or takes messages](sources.md#without-touching-the-source-app), nothing in the source marks what came back. Bloodline then knows it by the values that it wrote. If the source changes another value along with them that the rules use, such as a revision, the record goes to the destination once more and ends there, because the destination has its mark. Where the destination takes no changes, that event stops: leave such a value out of the rules.
- Bloodline knows its own changes by the request in which they were saved. An app that answers first and saves later, in another process such as a queue's worker, loses that mark. If both apps do, a change goes round until both sides say the same, or until Bloodline [stops it](records.md#what-comes-back). Where such changes would have ended by themselves, the record is stopped all the same when it's changed about ten times within an hour. The mark needs Node.js 18 or later with HTTP/1, or FastAPI, Starlette or Django. What else the app changes by itself in the same request, such as a time, reaches the other side with the next change.

### Old records

- Of the records that were [there before](records.md#what-was-there-before) Bloodline only knows what the list still has, as it is now. While they go it reads the list a second time, from the beginning after a crash. An old record that was made and one that was imported with an old date look the same: if the import falls into a first look that was cut short, it stays out. A list that isn't cut has a small gap too: a record that comes while it's read and has no time in it passes for an old one. Lists for the destination were tried with an app written for the tests, not with a public service, and `connect` doesn't offer them for a service: write `batch` by hand.
- With [lists](records.md#what-was-there-before), an answer that names only the records that were refused can't be read: `results` has to tell of each. If one result says that the server was too busy, that record goes again by itself, under a key of its own.

### Rules and chains

- `connect` proposes a record per item and conditions, but no lookups: those are yours to add. `check` doesn't look at whether the address of a lookup is still in the destination's code. The window doesn't try a rule that reads a looked up value on the last event: `status` and `try` say more.
- A chain goes through its destinations one after the other and can't branch. Nothing is undone when a later one refuses. Of a GraphQL mutation's answer no value can be read. An address can only use values that the rules fill, so to write back into the source by its id, a rule has to send that id too. With an AI, `connect` asks it how the record fits each further app too, but what goes in from an answer is proposed by the fixed rules only.
- It knows the time zones of the EU, UTC and fixed offsets. Others are refused.

### Running it

- Integrations are told apart by the name in `contract.json`, which `connect` takes from the folder. Two with the same name in one app count as one. When two end up on the same port, records of the one that isn't running wait in the source app, whose log says so, until you give one of them another `port`.
- It listens on `127.0.0.1` only, unless you [say otherwise for the control interface](running.md#several-people-one-bloodline). Any program on the same computer can hand it a record.
- The [control interface](running.md#several-people-one-bloodline) was tried with a proxy with TLS made for the test, not with nginx, and the commands themselves over `https` only as far as refusing a certificate that nobody vouches for. It does one command at a time. Whoever may only look can still keep it busy with long logs.
- `promote` can't see an address inside a rule, such as a constant with a link in it: that goes live as it is, and so does the sender of mail in `to.url`.
- The [trail](running.md#who-did-what) has no end: it isn't cleaned up with the log. The window shows it under **Versions**.
- Messages go to addresses only, not to a command. Slack and Teams were tested only for the form of what they get, not with a real account.
- `service` was tested with a stand-in for `systemctl`, and the unit with systemd's own check.

### The window

- The window has been used on Windows 11 and, on a virtual display only, on Ubuntu 24.04. The page that connects two apps and what an integration's page shows of chains, versions and the rest have been used only on the second, where **Browse folders...** has no system dialog to open: type the path or press one of the folders shown. On Ubuntu every pull request and every push to `main` also runs all the tests and the demos below, with real processes.
- Integrations that the window started stop when it closes. Records wait in the source app until it's open again. For a server, see [leave it running](running.md#leave-it-running).
- The window shows only the integrations on this computer: not those of a Bloodline elsewhere, which the commands reach with `--at`. People, roles and tokens of the [control interface](running.md#several-people-one-bloodline) are for the command line too. It sends stopped events again one by one or all together, and searches the log neither by time nor by text: `retry` and `log` do.
- An approval can't be undone in the window. Set the rule's `status` back to `confirm` in `contract.json`.
