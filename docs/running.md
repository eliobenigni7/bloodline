# Leave it running

An integration that works is one that you forget. This page is about the days on which you can't: something stopped, a rule has to change, somebody else has to look after it.

**Do three things before you walk away:** run it [as a service](#as-a-service), say [who is told](#being-told), and give what matters [a test and a live place](#test-and-live).

## As a service

On Linux with systemd, one command makes the integration start with your session and again after a failure. It shows the unit first and asks:

```sh
./bloodline service my-integration
```

`--system` prints a unit for the whole computer instead, for its administrator to put in place. In a container, with the [Dockerfile](../Dockerfile):

```sh
docker build -t bloodline . && docker run -d --name my-integration --restart unless-stopped --stop-timeout 90 --network host --user "$(id -u):$(id -g)" -v "$PWD/my-integration:/data" bloodline
```

Bloodline listens on `127.0.0.1` only, in a container too. So it shares the network of the computer, as here, or that of the source app's own container with `--network container:shop`.

Told to stop (SIGTERM, or Ctrl+C), it takes no more events, finishes the requests that are under way, at most 30 seconds for each, and ends. The rest goes at the next start: of an order whose lines are records of their own, the lines that are left. A first look at a [list that it reads](sources.md#without-touching-the-source-app) is finished too if that takes less than 20 seconds, and goes on at the next start otherwise, [without losing what came meanwhile](records.md#what-was-there-before). Killed outright, it sends again what it can't know about, with the same `Idempotency-Key`.

## What happened

`log` shows the latest events, each with its last try. With a key it shows all that happened to that one:

```
$ ./bloodline log my-integration --state stopped --since 2h
2026-12-29T08:44:03Z  order-17  stopped, 1 try, 2026-12-29T08:44:03Z, version 3: the destination answered 422, about service
```

`--json` gives a line of JSON for each, for other programs. The log is kept for `log_days` and has no values of a record. Of a refusal it says the status and which of the rules' values the answer names; the destination's own words are in `status`, as long as the event is stopped. Where each item of a list is a record, `log my-integration order-17` has them one by one. A key is what the source app calls the record, usually its id.

## Sending again

All with the same `Idempotency-Key` as the first time:

| | |
|---|---|
| `retry my-integration` | Everything that stopped |
| `retry my-integration order-17` | That one |
| `retry my-integration --since 2026-12-29 --until 2026-12-30` | What came in that time and stopped |
| `retry my-integration order-17 --delivered` | Also one that was delivered. It says what the destination will do with a repeat and asks first: with the guard nothing, without one it makes a second record |
| `drop my-integration order-17 --why "made by hand"` | Never: the event is given up, its values are erased and the log keeps the reason |

Of a record that was delivered in several versions only the latest goes again, and not even that when its items are records of their own. One whose body was forgotten after `keep_days` can't.

## Being told

`./bloodline tell my-integration` asks for the address of a webhook and sends a first message there. Slack and Teams get the form that they want, any other address gets JSON with `integration`, `way` (`there`, or `back` for [what comes back](records.md#what-comes-back)), `what`, `state`, `since`, `count` and `text`. You hear when events have stopped, when the destination has taken nothing, or a list that Bloodline reads couldn't be read, for 10 minutes, if you like when nothing has come for longer than you expect, and once more when it's well again. A broken destination makes one message, not one for each event; while more events go on stopping there's one an hour at most. A message has no key and no value of a record. The address is a secret, so it's in the file `tell`, which git leaves out.

## Going back

Each contract that comes into force is kept in the folder `versions`. `versions` lists them with what changed, and `restore` puts one in force again after your yes, while events go through:

```
$ ./bloodline versions my-integration
1  2026-12-29T08:12:40Z
2  2026-12-29T09:30:02Z  the latest in force
     service: deliveryMethod: standard is ECO, it was deliveryMethod: standard is ECO, express is PRI
$ ./bloodline restore my-integration 1
```

`name`, `port` and `scope` stay as they are, since the source app and the keys depend on them.

## Watching it

On the port of the integration, for programs on the same computer:

| | |
|---|---|
| `/health` | 200 while the process answers. `able` in it says whether events get through, and `why` what is in the way. `./bloodline health my-integration` asks it |
| `/ready` | The same, with 503 while the destination takes nothing or the list can't be read |
| `/metrics` | For Prometheus, with `way="back"` on the numbers of the way back: events by state, the age of the oldest that waits, tries by result and how long they took, and whether the destination and the list can be reached |

## Test and live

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
- `live.json`, beside the contract that you change, holds the addresses as you said them, and also headers without a key in them, such as `X-Tenant: demo`. An address that is new, as that of a lookup, is asked for before anything goes live. A [file](sources.md#files-databases-and-mail) needs a path of its own in live, or the same one said again; of a database or a mail server the address is in `key`, which live has its own of. You can correct the file by hand.
- Where both deliver to the same place, or have the same key, `promote` says so.
- The source app's sender knows one port and one name. The live app needs the sender from the folder `live`, and `./bloodline sender shop-to-warehouse/live --from path/to/the/live/shop` keeps it up to date.

An integration without this stays as it is, and `connect` doesn't ask about it.

## Who did what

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

### What this proves, and what it doesn't

It shows mistakes, a careless edit, and somebody who didn't know of it. It proves nothing against whoever may write the folder: they can write the whole file anew, with digests that fit, and nobody could tell from the file alone. The names are only as good as the accounts: two people who share one are one here. If it has to hold against the owner of the computer, put the last digest down somewhere they can't reach, such as a mail to yourself, every now and then. `./bloodline audit shop-to-warehouse --has DIGEST` says later whether that line is still there, with everything before it as it was. Changes to `key` or to the queue made by hand, without a command, aren't noted.

## Several people, one Bloodline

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

### Reaching it from elsewhere

It listens on `127.0.0.1` and has no TLS of its own. The simplest way is a tunnel: `ssh -L 8780:127.0.0.1:8780 server`, then `--at http://127.0.0.1:8780`. Or put a proxy with a certificate in front of it and name the address: `--control 8780 --behind https://bloodline.example.com`. With nginx:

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

### What it doesn't do

Nobody ever gets a key out of it. But whoever has the role `change` can send the records somewhere else, and with them the key that goes along: give it only to those whom you'd give the keys. For a [database or a mail server](sources.md#files-databases-and-mail) the key is its address, so they can also have Bloodline knock at any host that the server reaches, inside its network too. What they can't do is reach for the files of that computer: a contract that reads or writes a file, SQLite included, which the one in force doesn't is refused here, and has to be set on the computer itself. A role counts for all the integrations of a process; for different people, run two, each with a `BLOODLINE_HOME` of its own. There is no single sign-on and no second factor: who has the token is the person. After 10 wrong tries with somebody's token it's closed for a quarter of an hour, and wrong tokens that belong to nobody are refused outright after 100 in a minute. The first `promote`, which asks where live is, and a sign-in that needs the browser work only on the server itself. So does a `promote` to a live place that another process runs: whoever may change a test that is lent out can't change that.

## Settings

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

## After updating Bloodline

An integration made by an earlier version goes on working. To give it what is new, stop it, then:

1. `./bloodline sender my-integration` brings the sender in the source app up to date, after your yes. From then on it sends only the values that the rules use, numbers the changes of a record, keeps what waits in a folder of its own, and names the integration that it means, so that another one on the same port refuses the record instead of taking it.
2. `./bloodline connect` on the same two apps offers to send changes too, if the destination can take them, and to bring changes back, if the source can. It brings the sender up to date as well.
3. `./bloodline check my-integration --accept` writes `shapes.txt`, if the folder has none.

Then restart the source app and Bloodline.
