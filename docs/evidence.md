# How well it works

**Expect this on an app of your own:** the right records are offered, the fixed rules get about half of the values right, an AI gets most of the rest, and you type the endpoint yourself more often than not. What Bloodline marks as sure has been right every time so far, in small numbers.

The tables below say where that comes from, the bad results included. Most of it is about proposing, because that's where a tool like this can be wrong. Delivering is tested on every pull request with real processes that get killed.

## Matching values

We measured the matching once on four open source apps that weren't used while building it: BigCapital, Django-CRM, Novu and pretix. That makes 8 integrations with 78 values that have a source.

| | Rules only | With the agent (3 runs) |
|---|---|---|
| Right source as first proposal | 64 of 78 | 73 to 77 of 78 |
| Matches marked as sure that were right | 8 of 8 | all, 26 to 35 per run |
| Values without a source left empty | 48 of 62 | 60 to 63 of 68 |

The runs with the agent are from an earlier version, when the rules found 51 of 78 without having seen these apps. The first column is from the current version, whose rules were since improved on two of the 8, so on apps of your own expect something closer to 51. The other 6 of the 68 are values that the destination only shows, which are no longer proposed.

## Offering the right records

`connect` has to offer the right records before anything else. On the same 8 integrations, with a plain word for each record (`order`, `customer`), the right one is among the six it shows every time: first for 7 of 8 records to send, and for 7 of 8 that they become. Without a word it shows none of the records to send, so on a big app type one. From there it asked 0 to 3 questions about required values, 9 in all, and proposed the right endpoint 8 times out of 8. For all 8 it now proposes at least one place to send from, where at first it found none. We tuned it on these same apps, so expect a bit less on yours. `measurements/pick.py` runs it again.

## Two integrations between real apps

Two of the 8 were run for real, with both apps up. The first is Django-CRM with PostgreSQL, sending new accounts to BigCapital with MariaDB, where they become customers. We changed nothing by hand in either app. `connect` took 12 answers, and `customerType` was the one value to look up. Of 113 accounts created while the processes were being killed with `kill -9`, 65 of them after the rules were improved, all 113 arrived, each once. An account made by converting a lead arrived too. The first attempt took 20 answers and proposed the wrong name, which is what the rules were improved on.

The second is the way back: new items of BigCapital become products of Django-CRM, with 8 answers and no value to look up. In the last run 335 items were created, 200 of them in one import, while the processes were being killed; all 335 arrived, each once. An import cut off halfway sent nothing, and neither did a preview, which BigCapital saves and then undoes. When the CRM is killed in the middle of a request, Bloodline can't tell whether the record was made: it stops that event with a 409 and says how to go on. That was 3 of 476 deliveries, and one of them needed sending again.

## Ideas from an AI

Given 8 open-source apps at once and nothing else, Claude Code took 58 seconds and 0.46 USD for 5 ideas, among them every new incident of Dispatch as a ticket in Peppermint. Each named a record and an endpoint that are in the code. That was one run, and none of the five was carried through.

## Finding what to connect with an AI

On 8 integrations between apps that the rules read badly, Claude Code was told only the name of each, such as "a new ticket of peppermint becomes a new case of dispatch". It proposed an accepted endpoint for 7 of 8, and for the eighth after we changed how it has to quote code; the rules alone had found 2 of 8. For 2 of the 8 the record to send was another type than the one in the key. It cost 0.20 USD and 37 seconds on average. This was one run, and the values weren't measured. We had already studied these apps, so they are no blind test. `measurements/unseen/scout.py` runs it again.

## A blind test on two more apps

Vendure and InvenTree had never been opened before, the version was frozen, and an answer key was written from their code alone by an agent that hadn't seen Bloodline. We tried customer to company, product variant to part, order to sales order, and company to customer.

| | Frozen version | After fixing what it showed |
|---|---|---|
| The app's own record is offered first, given its name | 2 of 4 | 4 of 4 |
| Values wrongly called required | 16 | 0 |
| Endpoint proposed | 0 of 4 | 4 of 4 |
| Customers that arrived, run for real | 0 of 5 | 5 of 5, with 15 answers |

The right column isn't blind any more. Vendure takes customers in by GraphQL, which Bloodline has learned since: a customer sent to a running Vendure was created, one with an address already in use was stopped with Vendure's own reason, and one sent while Vendure was off arrived when it was back. The requests made for all 211 mutations of Vendure and all 285 of GitHub's public schema are valid against those schemas. What is still wrong: an order is proposed when the cart is opened, not when it's placed, and its code isn't recognised as the customer's reference. For a variant the first place to send from is one of its tools, not the service that saves it.

## Eight apps nobody had opened

In December 2026 we drew sixteen more apps at random from a list of 24. On eight we studied what goes wrong and fixed what other apps would share. Then we froze the version and ran it, and the one from before the fixes, once on the other eight, against keys written from their code alone.

| | Before the fixes | After |
|---|---|---|
| The record to send is among the six shown, given a word | 6 of 8 | 6 of 8 |
| The record it becomes is among the six shown, given a word | 7 of 8 | 7 of 8 |
| Right endpoint proposed | 2 of 8 | 2 of 8 |
| Right source as first proposal, rules only | 18 of 32 | 18 of 32 |
| Matches marked as sure that were right | 3 of 3 | 3 of 3 |

The fixes helped the apps they were made on and hardly any other. On an app of your own, expect the right records to be offered, about half of the values matched by the rules alone, and to type the endpoint yourself more often than not. [What failed and why](../measurements/unseen/README.md).

## Noticing that an app changed

`check` was replayed over the last year of the same four apps, with contracts that use every value of 15 types. In 56 comparisons, three or six months apart, it reported 9 breaks among 3,072 values. We looked each of them up in the code: all were real changes, 3 of them renames whose new name it suggested. One change it couldn't follow came out as `?`. This tells how rarely it's wrong when it speaks, not how much it misses.

## Complete contracts

Complete contracts, constants and conversions included, were tested blind on two pairs of small apps written for the purpose, three times each:

| Pair | Right | Wrong | Left empty and reported |
|---|---|---|---|
| Shop to warehouse, the demo, with the first version | 20 of 23 | 3 | 0 |
| Boiler service to invoicing, after fixing what the first pair showed | 19 of 22 | 0 | 3 |

## Sending changes

Sending changes was run for real between small apps written for the tests, with the processes killed in turn: 10 orders and 20 changes arrived, each in its order and on its own record. On real code we only checked what `connect` finds: from Django-CRM to BigCapital and from BigCapital to InvenTree it proposed the right endpoint and places that change the record. No changes were delivered between those apps.

## Reading public descriptions

We ran it on 18 public descriptions of up to 45 MB, among them those of GitHub, Stripe, Square, Xero, Asana, Box, Plaid, Twilio, Discord, Slack, Kubernetes, Docker and Microsoft Graph. It reads each in less than half a second. On 16 of them we compared the values of every request that creates or changes something, 10,671 at the top level, and whether each is required, with a second reader written from the specification. That showed two mistakes; since they are fixed, all agree. DigitalOcean's keeps its requests in other files, which aren't read, and Bloodline says so.

This tells that the descriptions are read right, not that they are right, nor that the matching is. We went through `connect` with the demo shop and those 16, and sent nothing to any of these services. Given a plain word such as `customer`, `invoice` or `message`, the fitting request came first for Stripe, Square, Xero, Asana, Twilio and Discord, and second for Slack and PagerDuty. For `issue`, GitHub's own `issues/create` came only fourth. Large requests leave much to a person: Stripe's for a customer has 41 values.

## How far to trust this

AI agents wrote both the answer keys and the small apps, separately from the tool, so take these numbers as a first indication. The data and the scripts are in `measurements/`, except those of the blind test on Vendure and InvenTree and of the runs with real apps.
