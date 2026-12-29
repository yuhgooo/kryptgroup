# Krypt Buddy

A little padlock that lives on your desktop. Type or talk to it, and it answers out loud, sets timers, opens your apps
and knows who on the team is working on what.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer.

```
npm install
npm start
```

Click the buddy to chat, drag it to move it, right-click it for settings. The microphone button (or the shortcut shown
when you hover over it) lets you talk. The first time you do, it downloads a voice model of about 80 MB. Your voice is
turned into text on your own computer.

It does simple things by itself: `timer 5 minutes`, `remind me to stretch in 1 hour`, `open spotify`,
`who is working on what`. For real conversation it needs Claude: put your own API key in its settings. It is kept
encrypted on your computer. Never put a key in this repo. Instead of a key you can also sign in:

```
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

## Give it a brain

Its memory can be an [Obsidian](https://obsidian.md) vault: plain notes that you and it both read and write.

```
npm run vault     # makes one in ~/Jarvis, or say "set up my vault"
```

Then in Obsidian choose **Open folder as vault** and pick that folder.

| | |
|---|---|
| `Jarvis.md` | Its name and how it behaves. Rewrite it however you like |
| `Memory.md` | What it always knows about you, one fact per bullet |
| `Skills/` | Playbooks in plain words, like `Morning briefing`. Add a note to teach it something, no code needed |
| `Daily/` | A page per day with what you two said. `log: false` at the top of `Jarvis.md` turns that off |
| `Projects/`, `People/`, `Notes/`, `Inbox.md` | Everything else |

These work with no AI: `take a note: buy milk`, `what's on my list`, `open my vault`, `open today's note`.

Your vault is yours: it is not in this repo and not in the shared brain. When you ask Claude something, the notes it
reads to answer are sent to Claude. `vault/` in this repo is only the starter that new vaults are copied from, so never
put your own notes there.

## Teach it something with code

Every file in `src/skills` is one skill. Add a file, restart, done. No other file has to change, so ten people can add
ten skills at once. If yours has a mistake, the buddy says so and carries on without it.

```js
// src/skills/coin.mjs
export default {
  name: 'flip_coin',
  description: 'Flip a coin when someone wants to leave something to chance.', // How the AI knows when to use it
  run: () => (Math.random() < 0.5 ? 'Heads.' : 'Tails.'),                       // What it says back
};
```

A skill can also have:

| | |
|---|---|
| `input` | What the AI fills in, as `{ properties, required }`. See `timer.mjs` |
| `match(text)` | Gives the input for plain requests, so they work with no AI. `null` means "not mine" |
| `confirm(input)` | A question to ask first, like `'Delete 12 files?'`. Use it for anything that can't be undone |
| `start(ctx)` | Runs when the buddy starts |

`run`, `confirm` and `start` get `ctx`: `ctx.notify(text)` speaks up later, `ctx.store(name)` remembers things on this
computer, `ctx.openLink(url)` opens a web page,
`ctx.vault()` is the person's vault, or `null`.

Ideas nobody has taken yet: music controls, volume, screenshots ("what is this?"), clipboard, calendar, weather,
Discord, game stats, a wake word, more moods, outfits.

## Where things are

| | |
|---|---|
| `src/skills/` | What it can do |
| `src/window/` | How it looks, moves, listens and speaks |
| `src/vault.mjs`, `vault/` | Its Obsidian brain, and the starter for new ones |
| `src/mind.mjs` | Talking to Claude and using skills |
| `src/main.mjs` | The window, tray icon and settings |
| `brain/` | The shared AI brain, see below |

`npm test` checks the buddy. It needs no key and costs nothing.

## The shared brain

Everyone's AI can share one set of notes through Kip Agent: who is working on what, decisions, traps. Notes sync by
themselves, code only moves when you push it. If this repo is public, the notes are too.

```
npm run brain -- share    # shows what you would share, and how to join
npm run brain             # keeps you in step while it runs
```

`AGENTS.md` tells every AI how to work here.
