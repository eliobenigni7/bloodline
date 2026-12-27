# <img src="docs/bloodline.svg" width="32" height="32" alt=""> Bloodline

**Connect two apps by pointing Bloodline at their source code.** It works out how a record in one app becomes a request to the other, writes the integration and runs it on your machine. You approve every uncertain rule before it takes effect.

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

[![An order travels from the storefront to the warehouse. Two orders have stopped at one gate. The other route needs 18 approvals and three missing rules.](docs/city.png)](docs/city.png)

Select an artery to see both endpoints and the counts reported by the runtime. A drop waits before the gate until Bloodline observes an outcome. A destination that doesn't answer gets another attempt automatically. A refusal needs a decision. A burst of events can share a count.

[![The selected Order to ShipmentIn route and its delivery history](docs/route.png)](docs/route.png)

| Inspect a field | Review a rule |
|---|---|
| [![Order floor 07 highlights customer.email](docs/architecture.png)](docs/architecture.png) | [![Tracing report_no to supportingDoc with both source locations](docs/approve.png)](docs/approve.png) |
| Select a building. Click a plate, its label or a row in the **Floor index**. The wheel and **↑ / ↓** move between fields. Up to seven floors open at once. The index follows your selection in pages of 40. | Choose **Review rules** to see the change, reasoning and source locations. When both ends are known, **Locate fields in city** opens the two buildings side by side. The red line shows the rule. Use the wheel to cycle through its inputs. |

| Before retry | After delivery |
|---|---|
| [![The service rule has no case for express, with three orders stopped](docs/stopped.png)](docs/stopped.png) | [![The recovered order brings the delivered count to seven. Two unrelated orders still need attention.](docs/recovered.png)](docs/recovered.png) |
| In a copy of the demo we removed the `express` case. After correcting the rule we chose **Retry event** for that order alone. | The retry put the order back in the queue. The delivered count rose from six to seven when the warehouse accepted it. |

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

`?` is what Bloodline can't tell by reading. It never stops anything. `shapes.txt`, written by `make`, holds what the apps looked like when you agreed. After a change that's fine, `--accept` writes it again. Integrations made before this version have none: run `check my-integration --accept` once.

### Records that change

To send changes too, give the destination's own address for the record in `contract.json`, with `PUT` or `PATCH`:

```json
"to": {"app": "path/to/warehouse", "type": "models.py:ShipmentIn", "method": "PUT", "url": "http://127.0.0.1:8001/shipments/{client_reference}"}
```

`{client_reference}` is a value that the rules fill. Values may stand only after the host, so a record never decides where it's sent. Senders made before this version don't number their changes: copy the new one into your app.

Two more settings go beside `port`: `at_once` is how many events may be on their way together (8, at most 16), and `keep_days` how long delivered bodies are kept (30, or 0 for ever). With `at_once` at 1 they go one by one. One that has to be tried again still lets the others pass.

## What it promises

- **Nothing uncertain without you.** Only a match that the fixed rules are sure of goes ahead by itself. What the agent proposes always waits for a person. A required value without an approved rule keeps the integration from starting; an optional one is left out.
- **Nothing invented.** The agent has to quote the code it relies on, and Bloodline looks the quote up in the file. A value it can't work out stays empty and is reported.
- **No lost events.** The sender writes to disk before it returns, so the source app doesn't wait for Bloodline or fail when it's down. Accepted events are in SQLite before they are acknowledged.
- **The latest version wins.** Call the sender again when a record changes. The versions of one record go in order, one at a time, and one that was refused is dropped when a later one arrives. `POST` can only create, so a change of a delivered record stops there and waits for you: see [records that change](#records-that-change).
- **At least one delivery.** After a crash an event may go out twice, always with the same `Idempotency-Key`. The destination has to recognise it, and `once_per_key.py` does that.
- **Errors you can act on.** When the destination is down, Bloodline tries again for about a day. When it refuses an event, the event stops, and the window says which value was wrong and lets you send it again.

- **Personal data doesn't pile up.** The body of a delivered event is erased from `events.db` after 30 days, at the daily clean-up of a running process. Its key and a digest stay, to recognise a repeat. Events that need a decision keep theirs.

A contract holds no code: rules can only use the operations above, and their arithmetic is exact. The running process picks up a changed `contract.json` by itself. If the file breaks or disappears, it goes on with the last rules it could use, so stop the process to stop deliveries.

## How well it works

We measured the matching once on four open source apps that weren't used while building it: BigCapital, Django-CRM, Novu and pretix. That makes 8 integrations with 78 values that have a source.

| | Rules only | With the agent (3 runs) |
|---|---|---|
| Right source as first proposal | 50 of 78 | 73 to 77 of 78 |
| Matches marked as sure that were right | 8 of 8 | all, 26 to 35 per run |
| Values without a source left empty | 52 of 68 | 60 to 63 of 68 |

The first column is from the current version. The runs with the agent are from an earlier one, when the rules found 51 of 78.

`check` was replayed over the last year of the same four apps, with contracts that use every value of 15 types. In 56 comparisons, three or six months apart, it reported 9 breaks among 3,072 values. We looked each of them up in the code: all were real changes, 3 of them renames whose new name it suggested. One change it couldn't follow came out as `?`. This tells how rarely it's wrong when it speaks, not how much it misses.

Complete contracts, constants and conversions included, were tested blind on two pairs of small apps written for the purpose, three times each:

| Pair | Right | Wrong | Left empty and reported |
|---|---|---|---|
| Shop to warehouse, the demo, with the first version | 20 of 23 | 3 | 0 |
| Boiler service to invoicing, after fixing what the first pair showed | 19 of 22 | 0 | 3 |

AI agents wrote both the answer keys and the small apps, separately from the tool, so take these numbers as a first indication. The data and the scripts are in `measurements/`.

## Limits

- It reads TypeScript (interfaces, classes, zod, Prisma) and Python (Pydantic, dataclasses, Django REST serializers, SQLAlchemy). It finds endpoints in Express, NestJS, tRPC, FastAPI and Django REST.
- It sends JSON over HTTP in one direction, one event at a time. It can't yet add credentials to its requests, so the destination must accept them without. An address can only use values that the record has, not an id that the destination gave out.
- `check` compares names, kinds and what may be missing. It doesn't see a new choice, such as a status that no `map` names, nor a value that keeps its name and changes meaning.
- It listens on `127.0.0.1` only, and has no users or permissions.
- It knows the time zones of the EU, UTC and fixed offsets. Others are refused.
- An approval can't be undone in the window. Set the rule's `status` back to `confirm` in `contract.json`.
- The window has been used only on Windows 11. On Ubuntu 24.04 every pull request and every push to `main` runs all the tests and both demos below, with real processes, but we haven't opened the window there: it needs the Wayland, XCB and xkbcommon headers when it's built.

## Commands

| Command | What it does |
|---|---|
| `scan APP` | Counts types and lists routes |
| `types APP` | Lists the types its endpoints use |
| `connect FROM_APP TYPE TO_APP TYPE` | Shows proposed matches without writing anything |
| `make DIR FROM_APP TYPE TO_APP TYPE` | Writes an integration to `DIR` |
| `approve DIR (--all \| VALUE...)` | Approves rules |
| `try DIR RECORD.json` | Shows what a record becomes, waiting rules included |
| `check DIR [--from APP] [--to APP] [--accept]` | Says which rules no longer fit the apps' code |
| `run DIR` | Receives and delivers events until you stop it |
| `status DIR`, `retry DIR` | Counts events, and sends the stopped ones again |

`bloodline-city [--reduced-motion] (DIR... | --showcase)` opens the [city](#explore-the-city) on integration folders or runs the isolated simulation.

## Development

```sh
blood check
blood test
blood lint
```

`node demo/test.mjs` connects copies of the demo apps and delivers real orders while it kills processes and stops the warehouse. It needs Node 24 and a built `bloodline`. `node demo/test-city.mjs` does the same while watching what the window would show; build it first with `blood build city.check.main -o city-check` (`city-check.exe` on Windows). Both run on Windows and Linux and use ports 3001, 8001 and 8787.

### How the city is drawn

The root package stays graphics-free and can run on a server. [The window](city/main.blood) uses Blood's existing UI package and system fonts. No new graphics dependency or font download is required.

- [Layout](city/plan.blood) places districts and routes. [Construction](city/build.blood) builds two levels of geometry including [facades, rooftop equipment and shadows](city/architecture.blood). Camera moves reuse that geometry.
- [Inspection](city/inspection.blood) uses the field order from each type and the source and target paths from the contract. The [exploded view](city/plates.blood) draws the same plate geometry used for hit testing. Its conduit shows a field mapping even when the integration is offline.
- [Painting](city/paint.blood) budgets for the Windows backend's 4,096 triangles per window frame. It culls objects outside the view and spends spare triangles on selected buildings first. Dense views switch to stroke paths and endpoint markers. Very large maps simplify bends and omit secondary labels.
- [The feed](city/feed.blood) reads changes from the integration folders. [Motion](city/motion.blood) tracks arrivals and outcomes by event key. An idle city polls for changes without rendering a decorative loop. [Showcase](city/showcase.blood) supplies scripted events to the same renderer.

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

</details>

**If the window doesn't build on Windows.** With Visual Studio on another drive, Blood 0.0.25 stops with "resolves outside package root". Installing the 2022 Build Tools on `C:` and pointing `VCINSTALLDIR` and `VCToolsInstallDir` at them solved it for us. Set the two variables only for the `city` builds: `bloodline.main` needs them unset.

## License

[Apache 2.0](LICENSE)
