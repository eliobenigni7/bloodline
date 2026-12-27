# Bloodline

Bloodline connects two apps you wrote yourself by reading their code. Point it at both repositories and it works out how a record of one becomes a request to the other, writes the integration, and runs it on your machine. You approve every rule that isn't certain before it's used.

![Two integrations as a city: orders flow from the shop to the warehouse, and two of them stopped at the gate](docs/city.png)

Each app is a district and each data type a building. An integration is an artery between two of them: red while it runs, with a drop for every real event. Yellow marks what waits for a person.

> [!WARNING]
> Bloodline is an early prototype, written in [Blood](https://github.com/anomalyco/blood), a language that is itself pre-alpha. Try it on copies of your apps, not in production.

## Try it

You need [Blood](https://github.com/anomalyco/blood#get-started) 0.0.25 and, for the demo warehouse, Python 3.12 or later. Build the command line and the window from this folder:

```sh
blood pkg fetch
blood build bloodline.main
blood build city.main -o bloodline-city
```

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

## Connect your own apps

**1. Find the types.** `types` lists the data that goes in and out of an app's endpoints.

```sh
./bloodline types path/to/shop
./bloodline types path/to/warehouse
```

**2. Make the integration.** Name the record that leaves one app and the one the other app takes in. If the source type isn't listed, any type declared in the code will do.

```sh
./bloodline make my-integration path/to/shop Order path/to/warehouse ShipmentIn --url http://127.0.0.1:8001 --agent
```

Without `--agent` only fixed rules are used. They work offline, but on real apps they leave much more for you to do. With it, your own [Claude Code](https://claude.com/claude-code) reads both apps too, so what it reads goes to Anthropic under your account. It gets tools for reading only, and at most 1 USD per request. In our runs an integration cost about 0.20 USD and took about a minute.

Your apps aren't touched. The new folder holds:

| File | What it's for |
|---|---|
| `contract.json` | The rules, one for each value of the destination |
| `send-to-bloodline.ts` or `send_to_bloodline.py` | A sender to copy into the source app |
| `once_per_key.py` | A guard against duplicates for the destination, if it's FastAPI or Starlette |
| `README.md` | Where each piece goes, with the line of code where the sender fits |

**3. Approve the rules.** Open the window, or use `./bloodline approve my-integration --all`. Each rule shows where the value comes from, how it changes, why, and the lines of code behind it.

<img src="docs/approve.png" width="420" alt="A rule waiting for approval, with its reason and the line of code it comes from">

A required value left empty needs a rule of yours in `contract.json`. This one turns the shop's delivery method into the warehouse's service code:

```json
{
  "to": "service", "status": "ok", "required": true, "kind": "choice",
  "from": ["deliveryMethod"],
  "steps": [{"op": "map", "arg": "", "cases": [{"is": "standard", "then": "ECO"}, {"is": "express", "then": "PRI"}]}],
  "why": "", "seen": []
}
```

The operations are `const`, `default`, `map`, `text`, `number`, `trim`, `lower`, `upper`, `join`, `first_word`, `rest_words`, `date`, `iso_to_unix`, `unix_to_iso`, `scale`, `round`, `fixed`, `add`, `subtract`, `multiply`, `first`, `count` and `sum`. Check the result on a real record with `./bloodline try my-integration record.json`.

**4. Add the sender and run it.** Follow the folder's `README.md`, then `./bloodline run my-integration`.

## What it promises

- **Nothing uncertain without you.** Only a match that the fixed rules are sure of goes ahead by itself. What the agent proposes always waits for a person. A required value without an approved rule keeps the integration from starting; an optional one is left out.
- **Nothing invented.** The agent has to quote the code it relies on, and Bloodline looks the quote up in the file. A value it can't work out stays empty and is reported.
- **No lost events.** The sender writes to disk before it returns, so the source app doesn't wait for Bloodline or fail when it's down. Accepted events are in SQLite before they are acknowledged.
- **At least one delivery.** After a crash an event may go out twice, always with the same `Idempotency-Key`. The destination has to recognise it, and `once_per_key.py` does that.
- **Errors you can act on.** When the destination is down, Bloodline tries again for about a day. When it refuses an event, the event stops, and the window says which value was wrong and lets you send it again.

<img src="docs/stopped.png" width="420" alt="Two stopped events, each with the reason and what to add to the contract">

A contract holds no code: rules can only use the operations above, and their arithmetic is exact. The running process picks up a changed `contract.json` by itself. If the file breaks or disappears, it goes on with the last rules it could use, so stop the process to stop deliveries.

## How well it works

We measured the matching once on four open source apps that weren't used while building it: BigCapital, Django-CRM, Novu and pretix. That makes 8 integrations with 78 values that have a source.

| | Rules only | With the agent (3 runs) |
|---|---|---|
| Right source as first proposal | 51 of 78 | 73 to 77 of 78 |
| Matches marked as sure that were right | 9 of 9 | all, 26 to 35 per run |
| Values without a source left empty | 52 of 68 | 60 to 63 of 68 |

Complete contracts, constants and conversions included, were tested blind on two pairs of small apps written for the purpose, three times each:

| Pair | Right | Wrong | Left empty and reported |
|---|---|---|---|
| Shop to warehouse, the demo, with the first version | 20 of 23 | 3 | 0 |
| Boiler service to invoicing, after fixing what the first pair showed | 19 of 22 | 0 | 3 |

AI agents wrote both the answer keys and the small apps, separately from the tool, so take these numbers as a first indication. The data and the scripts are in `misura/` (in Italian).

## Limits

- It reads TypeScript (interfaces, classes, zod, Prisma) and Python (Pydantic, dataclasses, Django REST serializers, SQLAlchemy). It finds endpoints in Express, NestJS, tRPC, FastAPI and Django REST.
- It sends JSON over HTTP in one direction, one event at a time. It can't yet add credentials to its requests, so the destination must accept them without.
- It listens on `127.0.0.1` only, and has no users or permissions.
- It knows the time zones of the EU, UTC and fixed offsets. Others are refused.
- An approval can't be undone in the window. Set the rule's `status` back to `confirm` in `contract.json`.
- The window has been used only on Windows 11. On Ubuntu 24.04 all the tests pass and the command line runs. The window builds there too, but we haven't opened it: it needs the Wayland, XCB and xkbcommon headers when it's built.

## Commands

| Command | What it does |
|---|---|
| `scan APP` | Counts types and lists routes |
| `types APP` | Lists the types its endpoints use |
| `connect FROM_APP TYPE TO_APP TYPE` | Shows proposed matches without writing anything |
| `make DIR FROM_APP TYPE TO_APP TYPE` | Writes an integration to `DIR` |
| `approve DIR (--all \| VALUE...)` | Approves rules |
| `try DIR RECORD.json` | Shows what a record becomes, waiting rules included |
| `run DIR` | Receives and delivers events until you stop it |
| `status DIR`, `retry DIR` | Counts events, and sends the stopped ones again |

`bloodline-city DIR...` opens the window on one or more integrations. Drag to move, use the wheel to zoom, and press Home to see everything again.

## Development

```sh
blood check
blood test
blood lint
```

`node demo/prova.mjs` connects copies of the demo apps and delivers real orders while it kills processes and stops the warehouse. It needs Node 24 and a built `bloodline`. `node demo/prova-citta.mjs` does the same while watching what the window would show; build it first with `blood build city.check.main -o city-check.exe`. Both are written for Windows and use ports 3001, 8001 and 8787.

The root package has no graphics, so it can run on a server. The window is the separate package in `city/`.

**If the window doesn't build on Windows.** With Visual Studio on another drive, Blood 0.0.25 stops with "resolves outside package root". Installing the 2022 Build Tools on `C:` and pointing `VCINSTALLDIR` and `VCToolsInstallDir` at them solved it for us. Set the two variables only for the `city` builds: `bloodline.main` needs them unset.

## License

[Apache 2.0](LICENSE)
