# Development

Bloodline is written in Blood, with Blood's own packages and nothing else. [How it's built](architecture.md) says what has to stay true and where each part hooks in; this page is how to check that it still does, and how the city is drawn.

```sh
blood check
blood test
blood lint
```

CI runs these and every test below, on Ubuntu; `connect.mjs` and `city.mjs` run on Windows too. A test in `tests/` is a script that starts real processes, does to them what a bad day does, and counts what arrived. `node tests/NAME` runs one, `python` those in Python; most need a built `bloodline`, Node 24 and Python with `demo/warehouse/requirements.txt`, and those of the window `blood build city.check.main -o city-check` (`city-check.exe` on Windows).

### Connect and deliver

| Test | What it goes through | What it needs |
|---|---|---|
| [`connect.mjs`](../tests/connect.mjs) | Copies of the demo apps, connected with `connect`; real orders while processes are killed and the warehouse stops | ports 3001, 8001, 8787 |
| [`two.mjs`](../tests/two.mjs) | One shop to a warehouse and twice to a CRM: each gets its own while it is killed | also port 8002 |
| [`changes.mjs`](../tests/changes.mjs) | Orders that move and are paid after delivery, with one side off | port 8004 |
| [`back.mjs`](../tests/back.mjs) | Shipments whose news comes back to the order, and a change that would go round for ever | ports 3001, 8001, 8005 to 8007 |
| [`chain.mjs`](../tests/chain.mjs) | An order through three apps, killed between them; then an online service as the third | only Node; ports 8021 to 8024, 8786 |
| [`logic.mjs`](../tests/logic.mjs) | Conditions, a lookup that fails for a while, a record for every line of an order | port 8005 |

### Other sources and destinations

| Test | What it goes through | What it needs |
|---|---|---|
| [`start.mjs`](../tests/start.mjs) | A shop that nobody changes: its list read page by page, then signed, forged and stale messages | ports 8005, 8006 |
| [`history.mjs`](../tests/history.mjs) | 3,000 old orders behind the new ones, many in one request, with a first look that is cut short | ports 8015, 8016 |
| [`openapi.mjs`](../tests/openapi.mjs) | Three services known only by their descriptions: OAuth 2, too many requests, a signature | `city-check`; ports 8005, 8006, 8786 |
| [`data.mjs`](../tests/data.mjs) | Files, SQLite, mail to a stand-in, and PostgreSQL. With names after it, such as `mail`, only those | `POSTGRES_URL` for PostgreSQL |
| [`graphql.mjs`](../tests/graphql.mjs) | Two mutations of one schema, and a refusal with status 200 | npm; port 4001 |
| [`login.mjs`](../tests/login.mjs) | An app that wants a login, forgets its tokens and changes its password | port 8003 |

### Look after it

| Test | What it goes through | What it needs |
|---|---|---|
| [`operations.mjs`](../tests/operations.mjs) | A destination that goes away, stopped and dropped events, a rule put back under load, an end in the middle of requests | only Node |
| [`governance.mjs`](../tests/governance.mjs) | From test to live, three people with three roles, an attacker, a trail that was changed | only Node and `openssl` |

### The window

| Test | What it goes through | What it needs |
|---|---|---|
| [`city.mjs`](../tests/city.mjs) | What the window would show while `connect.mjs` happens | `city-check`; ports as `connect.mjs` |
| [`window.mjs`](../tests/window.mjs) | Two apps connected with what the buttons do | `city-check` |
| [`desk.mjs`](../tests/desk.mjs) | An operator's day, by pressing the words on the pages | `city-check`; ports 8031 to 8037 and from 8787 on |
| [`discover.mjs`](../tests/discover.mjs) | The first launch, from finding the apps to taking an idea, with a stand-in for the AI | not on Windows |
| [`ai.mjs`](../tests/ai.mjs) | The three AIs, with stand-ins: it costs nothing | not on Windows |

### What goes into your apps

| Test | What it goes through | What it needs |
|---|---|---|
| [`django-app.py`](../tests/django-app.py) | A small Django app, and what it sends | Django, Django REST framework |
| [`django-guard.py`](../tests/django-guard.py), [`node-guard.mjs`](../tests/node-guard.mjs) | Repeated requests to the guards, and servers killed halfway | Django and gunicorn for the first |
| [`prisma.mjs`](../tests/prisma.mjs), [`typeorm.mjs`](../tests/typeorm.mjs), [`knex.mjs`](../tests/knex.mjs) | Only what a transaction keeps is sent. They get Prisma 6 and 7, TypeORM 0.3 and 1.1 and Knex 3 from npm, or the versions named as arguments | npm; also PostgreSQL with `POSTGRES_URL`, in a schema of their own that they delete |

## How the city is drawn

The engine in `core/` stays graphics-free and can run on a server. [The window](../city/main.blood) uses Blood's existing UI package and system fonts. No new graphics dependency or font download is required.

- [Layout](../city/plan.blood) places districts and routes. [Construction](../city/build.blood) builds two levels of geometry including [facades, rooftop equipment and shadows](../city/architecture.blood). Camera moves reuse that geometry.
- [Inspection](../city/inspection.blood) uses the field order from each type and the source and target paths from the contract. The [exploded view](../city/plates.blood) draws the same plate geometry used for hit testing. Its conduit shows a field mapping even when the integration is offline.
- [Painting](../city/paint.blood) budgets for the Windows backend's 4,096 triangles per window frame. It culls objects outside the view and spends spare triangles on selected buildings first. Dense views switch to stroke paths and endpoint markers. Very large maps simplify bends and omit secondary labels.
- [The scene](../city/scene.blood) lays out the same kind of city for the pages that connect, from what `connect --forms` and `discover --forms` tell: apps found, connections proposed, required values still missing. In a window narrower than 880 points the page has it to itself.
- [The feed](../city/feed.blood) reads changes from the integration folders, and [more](../city/more.blood) what else there is: chains, old records, keys, outages. [What stands at the ports](../city/supply.blood) and [what needs a person](../city/trouble.blood) are drawn and said from that. [The story](../city/story.blood) reads the log and the versions only while the page shows them. [Motion](../city/motion.blood) tracks arrivals and outcomes by event key. An idle city polls for changes without rendering a decorative loop. [Showcase](../city/showcase.blood) supplies scripted events to the same renderer.

Run `blood test -k "stress worlds"` to check the encoded city at 1, 2, 10, 50 and 100 routes, including a type with 1,000 fields.

<details>
<summary>Rendering measurements on Windows</summary>

One instrumented run on a Ryzen 5 5600X with Blood 0.0.25. We forced 50 redraws of each fitted city at 982 × 768 with the last route selected and one arrival per route. The demo row uses the two demo contracts. The other rows use [synthetic test cities](../city/showcase_tests.blood).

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
