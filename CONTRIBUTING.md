# Help build Bloodline

Bloodline moves records well and understands apps less well. That's where help counts most, and much of it takes no code.

## Pick what fits you

| You have | Start with |
|---|---|
| two apps that should talk to each other | [Try it on them](https://github.com/eliobenigni7/bloodline/issues/23), and tell us what it got wrong |
| a sandbox of an online service, or a mail provider | [Connect something real](https://github.com/eliobenigni7/bloodline/issues/25) |
| ten minutes and an opinion | [Use the window](https://github.com/eliobenigni7/bloodline/issues/26): does the city help? |
| scars from integrations | [Tell us where the approach is wrong](https://github.com/eliobenigni7/bloodline/issues/27) |
| TypeScript or Python, and an app that it can't read | [Teach it one more way to write an endpoint](https://github.com/eliobenigni7/bloodline/issues/24) |
| a language that it doesn't know | [Rust](https://github.com/eliobenigni7/bloodline/issues/29), [Java](https://github.com/eliobenigni7/bloodline/issues/30), [Go](https://github.com/eliobenigni7/bloodline/issues/31), [C#](https://github.com/eliobenigni7/bloodline/issues/32), [PHP](https://github.com/eliobenigni7/bloodline/issues/33), [C++](https://github.com/eliobenigni7/bloodline/issues/34), [C](https://github.com/eliobenigni7/bloodline/issues/35). All of them wait for [room for a third language](https://github.com/eliobenigni7/bloodline/issues/28) |

Before you work on something larger, say so in its issue, so that nobody does it twice. For a small fix, just open the pull request.

## When it got something wrong

Say what it proposed, what would have been right, and show the few lines that it misread. Make those lines up if yours are private. **Never paste keys, tokens or real records.** A wrong proposal that looked sure is the worst kind of mistake here, so tell us about that one first.

## Get it running

Bloodline is written in [Blood](https://github.com/anomalyco/blood), which is young, so most people who come here have never used it. `blood guide` explains the language, and `blood show NAME` finds a function. You need Blood 0.0.25, Node 24 and Python 3.12.

```sh
blood pkg fetch
blood build bloodline.main
blood check
blood test
python -m pip install -r demo/warehouse/requirements.txt
node tests/connect.mjs
```

The last one connects two real apps and kills processes while orders pass. If it ends without an error, your computer is ready. [Development](docs/development.md) lists the other tests and what each one needs, and [Where things are](docs/architecture.md#where-things-are) which folder to open.

You don't need Blood for everything: the tests with real processes are in JavaScript and Python, and so are the demo apps.

## What a change has to keep

1. **A guess looks like a guess.** What isn't certain waits for a person. Nothing to propose is better than something wrong that looks sure.
2. **No accepted record is lost**, also when a process is killed at the worst moment.
3. **Rules stay data.** A new ability is a new field with a default, never a script. Contracts written so far keep their meaning.
4. **Easy first.** Whatever is new is a question of `connect` with a usual answer, and stays silent when it doesn't apply.
5. **The docs say it as it is.** A limit that goes away leaves [the list](docs/promises.md). A new one goes in.

[How it's built](docs/architecture.md) has the reasons.

## A pull request

- One thing at a time, with the test that would have caught it.
- `blood check`, `blood lint` and `blood test` pass. CI runs the rest.
- Say what you tried, and what you didn't.
- Texts that a person reads are short, in plain words, and say what to do next.
- Write it with an AI or without. Either way you've read it, you understand it, and you can answer questions about it. Much of Bloodline was made with an AI too.

What you contribute is under the [Apache 2.0 license](LICENSE), like everything here.
