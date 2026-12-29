# Commands

Whatever the window does, a command does too. The window calls the same code, so there is one way to do a thing and two places to do it from.

`DIR` is the folder of an integration. What can't easily be taken back shows what it will do and asks first; where a command takes `--yes`, that answers for a script.

## Connect

From two folders to an integration.

| Command | What it does |
|---|---|
| `scan APP` | Counts types and lists routes |
| `types APP` | Lists the types its endpoints use |
| `discover [FOLDER...] [--agent [AI]] [--again]` | Finds the apps on this computer, or in these folders, proposes what to connect and connects what you choose. `--again` looks anew instead of showing the ideas that are left. At a terminal, `bloodline` alone does this too |
| `connect FROM_APP TO_APP [DIR] [--url BASE] [--agent [AI]]` | Connects two apps from start to end, asking what it needs. Either may be the [description of a service](sources.md#services-without-code), here and in the other commands, or [data](sources.md#files-databases-and-mail) |
| `connect FROM_APP TYPE TO_APP TYPE` | Shows proposed matches without writing anything |
| `make DIR FROM_APP TYPE TO_APP TYPE` | Writes an integration to `DIR` |
| `approve DIR (--all \| VALUE...)` | Approves rules. Those of a [further destination](records.md#more-than-two-apps) are called `accounts.total` |
| `try DIR [RECORD.json [--back]]` | Shows what a record becomes, waiting rules included. Without a file, the first one of the [list that is read](sources.md#without-touching-the-source-app). With `--back`, what a record of the destination brings back |
| `sender DIR [--from APP \| --to APP]` | Brings the sender in the source app up to date with the rules, if it has one, and the one in the destination if changes come back. Naming where one app is brings only that one up to date |

## Run

On this computer, or for good on a server.

| Command | What it does |
|---|---|
| `run DIR... [--control [ADDRESS:]PORT] [--behind https://NAME]` | Receives and delivers events until you stop it, for one integration or several. `--control` lets [other people](running.md#several-people-one-bloodline) use it |
| `service DIR... [--control [ADDRESS:]PORT] [--behind https://NAME] [--print \| --system] [--yes]` | Has systemd run the integration for good |
| `status DIR` | Counts events, with the changed records that were left alone and those that the conditions left out, says why the latest stopped and how reading a list or taking messages goes |
| `health DIR [--ready]` | Says whether the process is alive and able to deliver. It ends with 1 when it isn't alive or, with `--ready`, not able |
| `tell DIR` | Asks who should hear when something needs a person, and tries the address |

## When something stopped

Look first, then send again. Giving up is a command too, and it wants a reason.

| Command | What it does |
|---|---|
| `log DIR [KEY] [--state STATE] [--since WHEN] [--until WHEN] [--last N] [--json]` | Shows [what happened](running.md#leave-it-running) to the events, or to one. The states are `waiting`, `delivered`, `stopped`, `left` out by the conditions, `dropped` and `replaced`, for those that a later version of the record overtook; `WHEN` is `2h` ago, a day or a moment |
| `retry DIR [KEY \| --since WHEN --until WHEN] [--delivered] [--back] [--yes]` | Sends stopped events again, or also delivered ones. One that stopped between two destinations goes on from there. With `--back`, those of the way back |
| `retry DIR --left` | Holds the records that were left out against the conditions again |
| `drop DIR KEY --why REASON [--back] [--yes]` | Gives up on a stopped event |

## Change it safely

| Command | What it does |
|---|---|
| `check DIR [--from APP] [--to APP] [--accept]` | Says which rules no longer fit the apps' code, those of further destinations included. `--to` also takes one of these |
| `promote DIR [--yes]` | Puts the rules of the [test](running.md#test-and-live) in force in live, and makes the two places the first time |
| `versions DIR`, `restore DIR N [--yes]` | Lists the contracts that were in force, and puts one in force again |
| `contract DIR [--set FILE [--yes]]` | Shows the contract, or puts another one in force, `-` for what is piped in |
| `key DIR [--of to\|from\|back\|tell\|NAME]` | Writes a key that it asks for: that of the destination, of the source that is read, or of the source that changes come back to; the address that is told; or the key of a further destination, by its name in `then` |
| `audit [DIR] [--json] [--has DIGEST]` | Shows [who did what](running.md#who-did-what) and whether the trail is whole. Without a folder, the one about people |

## Old records

| Command | What it does |
|---|---|
| `history DIR [--since WHEN] [--until WHEN] [--by VALUE] [--unsure] [--yes]` | Counts the records that [were there before](records.md#what-was-there-before) and sends them after a yes, or says how far they are. `--unsure` takes only those that may be new |
| `history DIR --pause \| --resume \| --cancel` | Holds the old records back, lets them go on, or leaves the rest out |

## Other people, other computers

| Command | What it does |
|---|---|
| `people`, `people add NAME look\|run\|change [--until WHEN]`, `people remove NAME` | Who may use the [control interface](running.md#several-people-one-bloodline) |
| `COMMAND NAME ... --at ADDRESS` | Does it at a Bloodline that runs elsewhere. `start` and `stop` exist only so |

## The window

`bloodline-city [--reduced-motion] [DIR... | --showcase]` opens the [city](city.md#explore-the-city) on integration folders or runs the isolated simulation. Without a folder it opens those in `~/Bloodline`, or in `BLOODLINE_HOME` if that is set, and those opened before with **Open one**.
