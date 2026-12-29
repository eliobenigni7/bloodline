# Explore the city

Other tools draw integrations as boxes in a diagram that nobody opens again. Bloodline draws a city, because a city can be read at a glance: what stands where, what flows, and where it's stuck.

One district per app, one building per type, one floor per field, one artery per integration. **Red is alive. Amber means a person must act.** What an integration doesn't use isn't there.

## The overview

[![Two orders have stopped at the gate between the storefront and the warehouse. The other route needs 18 approvals and three missing rules.](city.png)](city.png)

Select an artery to see both endpoints and the counts reported by the runtime. A drop waits before the gate until Bloodline observes an outcome. A destination that doesn't answer gets another attempt automatically. A refusal needs a decision. A burst of events can share a count.

The page beside the city opens with the one thing that matters now, in a sentence, and one button in amber that is the usual answer. The route, the numbers and the rest follow. **More** has what you don't need every day.

[![The selected Order to ShipmentIn route and its delivery history](route.png)](route.png)

## Look closer

| Inspect a field | Review a rule |
|---|---|
| [![Order floor 07 highlights customer.email](architecture.png)](architecture.png) | [![Tracing report_no to supportingDoc with both source locations](approve.png)](approve.png) |
| Select a building. Click a plate, its label or a row in the **Floor index**. The wheel and **↑ / ↓** move between fields. Up to seven floors open at once. The index follows your selection in pages of 40. | Choose **Review rules** to see the change, reasoning and source locations. When both ends are known, **Locate fields in city** opens the two buildings side by side. The red line shows the rule. Use the wheel to cycle through its inputs. |

## When something stops

| Before retry | After delivery |
|---|---|
| [![The service rule has no case for express, with three orders stopped](stopped.png)](stopped.png) | [![The recovered order brings the delivered count to seven. Two unrelated orders still need attention.](recovered.png)](recovered.png) |
| In a copy of the demo we removed the `express` case. The button in amber says **Change the rule**, since sent again the order would only stop again. Once the rule is right, **Retry event** is the one in amber. | The retry put the order back in the queue. The delivered count rose from six to seven when the warehouse accepted it. |

## What stands in it

[![An order goes from the shop to the warehouse and on to the accounts. One has stopped at the first gate, and one on its way back. The page says why, who has it already, and offers to send it again. Beside them run a test and a live integration, a folder of files and a database.](chain.png)](chain.png)

Whatever an integration has shows in the same language, and what it doesn't use isn't mentioned. Point at an artery or select it, and each thing beside it says what it is. **City key**, below the list, names what your city has:

| In the city | What it is | On the page |
|---|---|---|
| An artery that goes on from the second building | [More than two apps](records.md#more-than-two-apps). Each stretch has a gate, and a drop waits at the one where its record stopped | One stop below the other, and beside a stopped event who has it already |
| A pale lane the other way | [What comes back](records.md#what-comes-back) | Its own numbers, and its own stopped events |
| A dial or a hatch at the source | Bloodline looks there every so often, or messages are posted | How they come, and when it looks next |
| A tank at the source | [Old records](records.md#what-was-there-before) on their way | How many and how far, with **Pause**, **Go on** and **Call off the rest** |
| A drain before the gate | [Conditions](records.md#only-some-records-looked-up-values-a-record-per-item): what they leave out falls in | How many were left out, or given up by a person |
| Drums, sheets or an envelope on the roof | A database, files or a mailbox. A service is a closed block | |
| Water instead of blood, and a sign | [A test](running.md#test-and-live), beside its live one | **TEST** or **LIVE** beside the name, and how many changes aren't in live yet |
| An amber gate | Something needs you: an event stopped, a key is missing, a server lets nobody in or offers no encryption, an app has been away for long. An amber **!** at the source: its list can't be read, or nothing has come for too long | What it is, since when, and what to do |

Press a number to see the latest events behind it, and **What happened to it** for all the tries of one event, with what the destination said. **Give it up** asks why, and the log keeps the reason. Under **More** are what happened lately, the versions with who changed what, each with the way back to it, the rules, the keys, who is told, the records from before, and the test. Whatever changes something shows what it will do and asks first, and is in the [trail](running.md#who-did-what).

## Keys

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

Add `--reduced-motion` when you launch the window to open floors instantly and turn off camera transitions and drop animations. Counts, gate states and decisions remain visible.
