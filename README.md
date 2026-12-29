# <img src="docs/bloodline.svg" width="32" height="32" alt=""> Bloodline

**Your apps already say how they fit together. Bloodline reads their code, connects them, and shows you every record on its way.**

[![A city seen from above. Orders leave the shop, pass a gate and arrive in the warehouse; one stops, its gate turns amber, and the page beside it says why.](docs/bloodline.gif)](docs/bloodline.mp4)

It's an integration platform without the platform: no catalogue of connectors to wait for, no flows to draw, no account. Point it at two apps. It works out how a record of one becomes a request to the other, asks only what the code doesn't say, puts the few lines in place and runs. Nothing uncertain takes effect before you say yes.

[Connect two apps](#connect-your-first-two-apps) · [What it does](#what-it-does) · [What it believes](#what-it-believes) · [What to rely on](#what-you-can-rely-on-and-what-you-cant) · [All the pages](#read-on)

> [!WARNING]
> Bloodline is an early prototype, written in [Blood](https://github.com/anomalyco/blood), a language that is itself pre-alpha. Try it on copies of your apps, not in production.

## Connect your first two apps

You need [Blood](https://github.com/anomalyco/blood#get-started) 0.0.25. From this folder:

```sh
blood pkg fetch
blood build bloodline.main
blood build city.main -o bloodline-city
./bloodline-city
```

[![The city of the four apps that were found. The artery from the shop to the warehouse is lit, and beside it the page proposes that every paid order becomes a shipment.](docs/discover.png)](docs/discover.png)

1. **It finds your apps.** Each one it can read rises as a district. This happens on your computer, and nothing leaves it.
2. **It proposes what to connect.** Claude Code, Codex or a built-in Claude reads them together and comes back with ideas: what happens, what it saves you, what to look out for. What they read goes to Anthropic or OpenAI, under your account. Without an AI you pick two apps and answer a few questions more.
3. **You say yes.** You see every value, then every line that goes into your apps. Then it runs.

At a terminal it's one command, with the same questions: `./bloodline connect path/to/shop path/to/warehouse`. [How connecting works](docs/connect.md).

**No apps at hand?** `./bloodline-city --showcase` plays a day in a made-up city: a delivery, an outage, a refusal, a recovery. It touches nothing. To send a real order through two real processes, [run the demo](#run-the-demo).

## What it does

One record into another app is the start. The rest is there when your apps have a use for it: `connect` proposes it then, and says nothing otherwise.

| To | There is |
|---|---|
| **Connect** | [Apps from their code](docs/connect.md), in TypeScript and Python. [Services from their OpenAPI description](docs/sources.md#services-without-code). [CSV, JSON lines, PostgreSQL, SQLite, and mail to send](docs/sources.md#files-databases-and-mail) |
| **Start** | From a line in your app, or [without touching it](docs/sources.md#without-touching-the-source-app): a list read every so often or at set times, or signed webhooks |
| **Shape** | [Conditions, values looked up first, a record for each line of an order](docs/records.md#only-some-records-looked-up-values-a-record-per-item), and steps for texts, sums, dates and lists |
| **Follow** | [Later changes](docs/records.md#records-that-change), [news that comes back](docs/records.md#what-comes-back), [a third app and a fourth](docs/records.md#more-than-two-apps), [what was there before](docs/records.md#what-was-there-before) |
| **Run** | [As a service or a container](docs/running.md#as-a-service), with a [log](docs/running.md#what-happened), [alerts](docs/running.md#being-told) and [metrics](docs/running.md#watching-it) |
| **Change** | [Test beside live](docs/running.md#test-and-live), [every version to go back to](docs/running.md#going-back), and [a check](docs/connect.md#when-the-apps-change) that says when an app's code no longer fits |
| **Share** | [Roles for the people who look after it](docs/running.md#several-people-one-bloodline), and [a trail of who did what](docs/running.md#who-did-what) |

## What it believes

**The code is the documentation.** Field names, units, choices and endpoints are in there, and they're never out of date. So Bloodline reads the code before it asks you, and it quotes the line that it relies on.

**A guess must look like a guess.** What the fixed rules are sure of goes ahead. What an AI proposes waits for a person, always. A value that nobody can work out stays empty and says so.

**One answer should stand out.** Every question comes with the usual answer where there is one. A page has one button in amber. If you have to compare five options, we haven't finished our work.

**Rules are data, not a program.** An integration is a `contract.json` that you can read aloud: closed lists of steps, no scripts, no expressions. What can't be said that way belongs in one of your apps.

**Stopping is better than being wrong.** A destination that is down gets another try, for about a day. One that says no stops that record, tells you which value was refused, and waits.

**Your data stays with you.** It runs on your computer or your server. An AI, if you want one, reads the code of your apps and not the records that pass. Only the values that the rules use leave the source app, and what was delivered is erased after 30 days.

## Read the city

[![An order goes from the shop to the warehouse and on to the accounts. One has stopped at the first gate, and one on its way back. The page says why, who has it already, and offers to send it again. Beside them run a test and a live integration, a folder of files and a database.](docs/chain.png)](docs/chain.png)

A district is an app, a building is a type, a floor is a field, an artery is an integration. **Amber means a person must act.** Here an order goes from the shop to the warehouse and on to the accounts, and one has stopped at the first gate. The page says why, and that nobody has it yet. The button is what to do about it.

The pale lane is news on its way back. The blue artery is a test beside its live one: water instead of blood. [Everything in the city](docs/city.md).

## What you can rely on, and what you can't

| You can | You can't |
|---|---|
| **No accepted record is lost.** It's on the disk before anyone is told that it arrived | **Exactly once, everywhere.** After a crash a request may go out twice, with the same key. The guard for your app recognises it; a service that doesn't know such keys makes a second record |
| **Order is kept** within a record: the latest version wins | **Deleting.** What disappears in the source stays at the destination |
| **Every stop says why**, and is sent again with one button | **Undoing.** When the third app of a chain refuses, the first two keep what they have |
| **It goes on** where it was after a kill, a restart or an outage | **A track record.** It has run between our demos and a few real open source apps, not with a real online service or mail provider |

[All promises and all limits](docs/promises.md), and [how well it does](docs/evidence.md) on apps that it had never seen.

## Run the demo

A coffee shop's backend in TypeScript and a warehouse in Python that know nothing of each other. Their integration is made and approved, in `demo/integration`. You need Python 3.12 or later. See what an order becomes, without sending it:

```sh
./bloodline try demo/integration demo/integration/record.json
```

Then each of these in a terminal of its own:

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

## Read on

| When you | Read |
|---|---|
| connect apps, or want to know what it wrote into them | [Connect two apps](docs/connect.md) |
| have a service, files, a database, or an app that nobody may change | [Beyond your own code](docs/sources.md) |
| want changes, conditions, a way back, a third app, old records | [What happens to a record](docs/records.md) |
| leave it running, or look after it with others | [Leave it running](docs/running.md) |
| look at the window | [Explore the city](docs/city.md) |
| need the name of a command | [Commands](docs/commands.md) |
| decide whether to trust it | [What it promises, and where it stops](docs/promises.md), [How well it works](docs/evidence.md) |
| want to help, with code or without | [Help build Bloodline](CONTRIBUTING.md) |
| change Bloodline itself | [How it's built](docs/architecture.md), [Development](docs/development.md) |

## License

[Apache 2.0](LICENSE)
