# Apps that Bloodline had never seen

Sixteen open source apps, in the versions of `versions.txt`. We listed 24 known business apps, 12 in TypeScript and 12 in Python, and `random.Random(20261228)` drew them, half of each language, into two groups of eight.

- **Study**: read freely to find out what goes wrong. `key-study-*.json` has their integrations.
- **Held out**: nobody opened them until the fixes were frozen (commit `3addf05`). Two agents wrote `key-held-*.json` from the code alone, without seeing Bloodline or its output. Then the version from before the fixes and the frozen one ran once.

`results/` has that one run, `before` and `after` the fixes. `*-records-*` comes from `records.py`, and `*-values-*` from `../measure.py` with `--details`.

## Held out, 8 integrations

| | Before | After |
|---|---|---|
| The record to send is among the six shown, given a word | 6 (first: 4) | 6 (first: 5) |
| The record it becomes is among the six shown, given a word | 7 (first: 5) | 7 (first: 5) |
| Right endpoint proposed | 2 | 2 |
| Destination values read | 121 of 186 | 121 of 186 |
| Right source first, of the 32 that have one | 18 | 18 |
| Matches marked as sure that were right | 3 of 3 | 3 of 3 |
| Values without a source, read and left empty | 67 of 144 | 67 of 144 |

The fixes helped the apps that they were made on and changed next to nothing on the others.

Of the 14 values without the right source first, 3 were in a body that wasn't read, 8 got no proposal and 3 a wrong one, which was marked as something to ask. Some can't be told from names, such as which answer of a form is the title of a ticket.

## Where it stops

- A body declared inside the call (`body: z.object({ .. })`), as in infisical, isn't a type to pick.
- Handlers that don't declare what they take in, as in peppermint with Fastify, have no endpoint that belongs to the type.
- oRPC (rallly, typebot.io), and FastAPI apps that put their routers together with a prefix that has a value in it (dispatch).
- horilla's prefix `/api/v1` is missing from the endpoint proposed.
- GraphQL whose arguments are only in code (hoppscotch).

After this run we taught it routers with a value in their prefix and mounted FastAPI apps, because dispatch showed the need. No unseen app has tested that.

## With an AI

`results/held-scout.txt` is what Claude Code (Sonnet) proposed for the 8 held-out integrations, told only the name of each. An accepted endpoint for 7 of 8, where the rules had 2; the eighth, netbox to infisical, came without one, because the line it quoted was too short to look up. We then asked for longer quotes and ran that one again: `held-scout-again.txt` has the right one. By then we knew these apps, so this isn't a blind test. The names say in words which record becomes which, so it's told more than someone who leaves it empty.

    python measurements/unseen/scout.py ./bloodline APPS measurements/unseen/key-held-1.json measurements/unseen/key-held-2.json

It costs about 0.20 USD for each.

## Again

Clone the apps of `versions.txt` at those commits into one folder, each under its name, and:

    python measurements/unseen/records.py ./bloodline APPS measurements/unseen/key-held-1.json measurements/unseen/key-held-2.json
    python measurements/measure.py ./bloodline APPS measurements/unseen/key-held-1.json --details
