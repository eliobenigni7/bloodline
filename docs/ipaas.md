# From one integration to an iPaaS

The plan for covering what an integration platform does, and the seams that let several people build it at once. A row moves to **works** only when a demo in CI goes through it with real processes.

## What stays true

1. **A contract is data.** `contract.json` is all that a running process obeys: closed lists of operations, no code, no free expressions, no template language. A new ability is a new field with a default, so that every contract written so far means what it meant.
2. **Easy first.** Whatever is added is proposed by `connect` with a usual answer, and is left out in silence when the apps have no use for it. Since the window shows the wizard's forms, a question asked through `Talk` is in the window too. Nobody has to edit JSON.
3. **Nothing uncertain without a person**, no lost events, at least one delivery with the same `Idempotency-Key`, order within a record, personal data that doesn't pile up. The README's promises hold for the new parts too.
4. **Secrets never enter the contract, a log, an error or an address.** They're in files beside it that only the owner can read.
5. **No loops.** What Bloodline writes in an app never comes back as news from it.

## What a platform does, and where Bloodline is

| Ability | State | Part |
|---|---|---|
| Record to record, with rules, changes, retries, order, repeats recognised | works | |
| Finding apps, proposing what to connect, mapping with an AI | works | |
| The destination's news back in the source record | works | return |
| Starting from a schedule, from polling an API, from a signed webhook | works | triggers |
| Conditions, looking values up, one record into many, richer steps | works | logic |
| Services without code at hand, from their OpenAPI description, as destinations and as sources; OAuth 2, signed requests, more headers, forms, rate limits | works | services |
| Run log, alerts, versions and rollback, export of metrics, running as a service or container | works | operations |
| Chains over more than two apps | works | chains |
| Files (CSV, JSON lines) and SQL databases (PostgreSQL, SQLite) as source and destination, mail as destination | works | data |
| The records that were there before, and lists in bulk | works | history |
| People, roles, an audit trail, test and live environments | works | governance |
| All of the above seen and handled in the city | works | city |

Not planned: hosting it for others, and a catalogue of hand-made connectors. A service is reached through its own description instead.

## The contract

Each part owns the types below and adds them to `contract.blood` with these names. Fields may be added while building; what is here isn't renamed without telling the others, in the pull request.

```
Contract.back:   Option<Back>        return      Back { from, type, method, url, auth, login, headers, body, sign, id: str = "", fields: Vec<Rule> }
Contract.start:  Option<Start>       triggers    Start { by: "app" | "poll" | "webhook", every: str, url, items, key, since, pages, all: bool, sign, type, types: Vec<str> }
Contract.only:   Vec<Test>           logic       Test { value: str, is: str, arg: str, status: "ok" | "confirm" }     all must hold
Contract.lookup: Vec<Lookup>         logic       Lookup { name, url, take, missing: "stop" | "empty" }
Contract.each:   str                 logic       the source list whose items become a record each
Contract.each_key: str               logic       the value that tells its items apart, or their place in the list when empty
End.headers:     Vec<str>            services    beside `auth`, with {key} where the secret goes, {key2} for a second one, {time}
End.body:        str                 services    "" for JSON, form, brackets, or a kind of JSON; Later.body the same for changes
End.login.kind:  str                 services    "" as today, or client_credentials, authorization_code, refresh_token; with start, scope, client
End.sign:        str                 services    how the request is signed, as "X-Signature: t={time},v1={hex time.body}"
Contract.tell:   Vec<Tell>           operations  Tell { form: "json" | "slack" | "teams", file, down, quiet }     who hears of a stopped event; the address is in `file`
Contract.log_days: u64                operations  how long the run log is kept
```

**Return.** The destination app gets a sender as the source app has one, for changes only. It hands the changed record to the same port, at a path of its own. Bloodline knows which source record it became, since it keeps the id the destination gave, and changes that one at `back.url`, where `{@key}` is the source's key. The way back has a queue of its own, `back.db`, with the same functions as `events.db`. In the code it is a contract with its ends swapped (`Contract.returning`), so what works on a contract works on it. `from` is the type that the destination hands over, `type` what the source takes in; the source's own key or login goes with `auth` and `login`, and its secret is in `back/key`. What `End` gets for requests has to be in `Back` too, and copied in `Contract.returning`. `Bloodline-Echo` isn't part of what `sign` signs.

It can't go round: a request of Bloodline carries `Bloodline-Echo`, the name of the sender that must not take it for news. The sender marks what the app saves while it answers that request, and Bloodline notes it without sending it on. Nothing has to be remembered for it, so a crash changes nothing. Two apps that save after they have answered lose the mark: a record that went back and forth 20 times within an hour, going by the times in both queues, is stopped. Whoever writes another sender or another way to send has to keep both halves.

**Triggers** put events into `events.db` through `store`, as the listener does. Nothing after the queue knows where an event came from. What lets Bloodline into the source is in `Contract.from`, an `End` like the destination, with its key in `from/key`: `Contract.start_side` turns the contract round, so that `login.blood` works for both. `start_ask` is the source's counterpart of `send`, and what `End` gets for signing and headers has to go in there too.

**Logic** runs between the queue and `transform`. A record that `only` leaves out is settled as left out, counted, and isn't an error: its `state` in `events.db` is `left`. A lookup asks for itself, in `ask_for` of `logic_lookup.blood`: on the destination's own server with the same key, headers and signature as `send`, through `End.with_more`. When there are too many of them, `Rest.after` deals with it as for a record.

**Operations** keep the log in the queue's own file. Whatever settles an event through `settle` is in the log, and whatever comes in through `store`. A new state of an event has to be known to `RUNLOG_STATES`, and has its row in `tally`.

**Services** give the same `App` that reading code gives, so that matching, the wizard and `check` work on them unchanged. `App.service` has what isn't about types: requests, ways in, where it answers. As a source a service is read through the triggers: `Service.start_ways` finds its lists, and `End.with_more` puts headers and signature into `start_ask` as into `send`. `read_copy` reads the description that an integration keeps. What `connect` does on the network goes through `Abroad`, which tests replace. An answer that there were too many requests is dealt with in `Rest.after`, before `settle`. In the queue it's the alarm `busy` and not `down`: see `out_of_reach`. A service can't be the destination of a way back, since nobody can put a sender into it; reading its list for changes would be a start of its own for `back.db`.

### Second wave

Each part settles its fields and writes them here; these names are the start.

```
Contract.then:   Vec<Then>           chains      Then { name, to: End, only: Vec<Test>, fields: Vec<Rule> }     further destinations in order; rules read earlier answers as `@to.path` and `@name.path`
End.batch:       Option<Batch>       history     Batch { url, items, most, wait, results, match, error }     many records in one request; `match` is `match_by` in the code
```

**Chains.** In the code each link is a contract of its own, as if it were the only destination (`Contract.link`), so what works on a contract works on it: rules, problems, sign-in, `attempt`. The first is link 0, called `to`. Its folder is the integration's, that of the others `then/NAME`, laid out the same: `key`, `tokens`, `shapes.txt`, `to/` with the copy of a description. Whoever looks at `c.to` has to ask whether the others matter too: `for i in 1..=c.then.len()`. What arrived is in the table `chain` of `events.db`, one row for each event and link, with only those values of the answer that later rules use (`Contract.link_wanted`). An event is settled once, after its last link. In the run log a link is an `item` that begins with `@`, and its outages are alarms of their own, `down @NAME`: see `CHAIN_ALARMS`. The rest that a link asks for is in `Desk.rests`. `then` doesn't go with `each`.

**Data** needs no field. What kind of end it is stands at the start of its address, in `to.app`, `to.url`, `from.app` and `start.url`: `csv:/data/orders.csv?separator=semicolon`, `postgres:shop/orders?code={code}`, `mail:example?from=..`. `data_kind` tells it, and `End` stays as it is, so a further destination of a chain can be a table, a file or mail like the first. `data_door.blood` is a layer around `http.Client` that answers these addresses as a server would, with a status and JSON: `send`, `start_ask`, retries, lookups and the log don't know the difference. Whoever provides an `http.Client` that is to reach data has to provide `DataEnds(dir)` beside it, as `serve_one` does. A database's address with its password is the whole of the file `key`, goes to that layer in the header `Bloodline-Address`, and is added only for such an address, in `End.with_more`. A data end describes itself in OpenAPI (`data_look`), which is why it counts as a service in `is_service` and `App.service`; the copy that an integration keeps has `x-bloodline` for what the wizard needs afterwards. Files that are watched have a look of their own, `data_files_look`, and what was read or added is in `events.db`, in `data_files` and `data_lines`. A row that can't be read is an event whose body has `@wrong`: it stops at once, with its line.

**Environments** (governance) aren't in the contract. A place is an ordinary integration folder inside the other, `live/` or `test/`, so whatever works on an integration works on it. `live.json`, beside the contract that is worked on, says which address there stands for which one here, and `promote` makes the live contract from that. Whoever adds an address to the contract adds it to `Contract.placed`, or it goes live as it is. The port, the name, the keys and who is told belong to each place.

**The trail** (governance) is written by looking at the folder before and after a command: `audit_command_run` knows which commands may change something, and `AUDIT_ALWAYS` those that have to be noted though the contract stays the same. A process that finds a contract which no command left behind notes it as changed by hand. Whoever writes a contract outside a command calls `audited`.

**The control interface** (governance) runs the commands themselves, with their output kept. `PEOPLE_MAY` has every command that may be used that way, with the role it needs; `history` is in it already. A command there never prints a key or a value of a record, unless its role is above `look`, and never takes the name of a file on that computer. A command that writes a contract or a key is told by `Reach` whether it comes from elsewhere. What may be in a contract from there is decided in `version_put`, on the very text that is written, and what can't be told is refused: a check of one reading before another is no check. A field that names a file has to be added to `people_named`.

**History** adds three columns to `events`: `past` is the lane (0 the day's, 1 an old record that never went out, 2 one that did), `wave` which history brought it, `alone` that it mustn't go in a list. `Desk.next` picks from the lanes, and `next_due` takes the lane as an argument: whoever writes another way to pick has to keep the day's first. `store` with a `wave` puts an event behind the day's, and a later version of one that never went out takes its place. What is asked for is a row in the table `history`, so that a command and the running process needn't talk. Every look at a list goes through `HistoryLook.page`, which says what a page is for: a first look notes it at once in `start_before`, and `history_when` tells news from old by the record's own time. A list that is read in another way than over HTTP has no `date` in its `StartAnswer`: then a page may say what time it is there in `now`, as those of PostgreSQL do, or else this computer's clock counts. The old rows of files are read by `history_files.blood`, since a look for news only opens a file that changed. `Abroad.past` counts and shows for `connect`.

**Lists** are kept in `lists` and `listed` before they leave, with their key and body, until every record in them has a clear answer. `settle_in` settles an event inside a write that has begun. `batch` doesn't go with a file, a table or mail as the destination, nor with `then`, nor in a link of it: a link goes one by one, and a record that is halfway through a chain is never in a list.

**One key per delivery.** For a list it's the key of the list, which is never used for another one. A link of a chain (`KEY/NAME`), a record in a list and an old record that is sent late all go through the queue and `settle`, with an `Idempotency-Key` that stays the same however often they are tried.

**The city.** The window calls what the commands call. What asks something (`history`, `restore`, `promote`, `drop`, `key`, `tell`) takes `--forms` and writes its question as a `Form`, so a new question belongs in the engine and shows in both. What a button does goes through `noted`, or through a helper process that is started as the window, so that the trail says so. The feed only reads: what is new in the queue goes into `Line.more` (`city/more.blood`), what needs a person into `Line.troubles` and `Line.lead` (`city/trouble.blood`), which decides the one thing that the page opens with. `Line.back` is the way back as a line of its own. A chain is several `Leg`s of one line, each with a `Tube` and a gate.

## Who touches what

Names are global in the namespace, tests included, so new names start from the part's own words. New code goes into new files; what `engine.blood`, `wizard.blood`, `contract.blood` and `main.blood` get is the call.

| Part | New files | Where it hooks in |
|---|---|---|
| return | `back*.blood`, `demo/test-back.mjs` | `later.blood`, `saves.blood`, `sender.blood`, `make.blood`, `engine.blood`: `serve`, `receive`, `deliver` |
| triggers | `start*.blood`, `demo/test-start.mjs` | `engine.blood`: `serve`; the wizard's choice of the source |
| logic | `logic*.blood`, `demo/test-logic.mjs` | `engine.blood`: `deliver_one`, `Step.apply`, `Step.problem` |
| services | `openapi*.blood`, `oauth*.blood`, `demo/test-openapi.mjs` | `login.blood`, `engine.blood`: `send`, `deliver_one`, `Desk.take`; `wizard.blood`: `address`, `guided_from`; `back.blood`, `alert.blood`, `runlog.blood`, `check.blood`, `discover.blood`, `city/` |
| operations | `runlog*.blood`, `alert*.blood`, `versions*.blood`, `running*.blood`, `Dockerfile`, `demo/test-operations.mjs` | `engine.blood`: `settle`; `main.blood` |
| chains | `chain*.blood`, `demo/test-chain.mjs` | `engine.blood`: `deliver_one`, `problems`; the end of the wizard |
| data | `data*.blood`, `demo/test-data.mjs` | `read.blood`: `App`; `start_poll.blood`; `engine.blood`: `send` |
| history | `history*.blood`, `batch*.blood`, `demo/test-history.mjs` | `start_poll.blood`: the first look; `engine.blood`: `Desk.take`, `send` |
| governance | `people*.blood`, `audit*.blood`, `places*.blood`, `demo/test-governance.mjs` | `main.blood`; `engine.blood`: `serve`, `load`; `versions.blood` |
| city | `city/`, `demo/test-desk.mjs` | after the other four |

Each part is a branch from this one and a pull request into it. The README section of a part is written with it, and its row above is updated.
