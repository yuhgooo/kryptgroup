# Krypt Buddy

A golden hologram that lives on your desktop. Type or talk to it, and it answers out loud, sets timers, opens your apps
and knows who on the team is working on what.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer.

```
npm install
npm start
```

It opens as its big screen. Minimise that and it is the small orb in the corner: click it to chat, drag it to move it,
right-click it for settings. The microphone button (or the shortcut shown
when you hover over it) lets you talk. The first time you do, it downloads a voice model of about 80 MB. Your voice is
turned into text on your own computer.

It moves with what it is doing: it ripples with your voice, spins up while it thinks and pulses while it talks. Prefer the
little padlock? Settings, Look. It puts itself together when it starts and breathes while it waits; if animations are turned
off in Windows it keeps still, unless you pick Settings, Movement, Always move. A computer without a graphics card gets the padlock by itself.

Its greeting is yours to write: Settings, Greeting. `{name}` becomes your name and `{time}` becomes morning, afternoon or
evening, so `Good {time}, {name}. All systems online.` works all day. It can greet you when you open the chat, or out loud
as soon as it starts.

It does simple things by itself: `timer 5 minutes`, `remind me to stretch in 1 hour`, `open spotify`,
`who is working on what`. For real conversation it needs Claude: put your own API key in its settings. It is kept
encrypted on your computer. Never put a key in this repo. Instead of a key you can also sign in:

```
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

## The big screen

The orb in the middle, your notes as a living brain around it, your day at the left and what it is doing at the right.

- Every star is a note, every thread a link between two. Hover to see its name, click to read it, drag to turn the brain. When
  Jarvis reads or writes a note, that star lights up. This needs a vault, see below.
- Your day: the time, the weather, the open tasks from your notes (ticking one changes the note) and the timers that run.
  For the weather, fill in Settings, Your town. Only that town is sent, to [Open-Meteo](https://open-meteo.com), which needs no key.
- `shrink` or minimising gives the small orb, `open the big screen` or the tray icon brings the big one back. Closing it leaves
  Jarvis in the tray; Quit is there too. A reminder never covers what you are doing: it comes as the small orb.
- Rather start small? Settings, Open as.

## Give it a brain

Its memory can be an [Obsidian](https://obsidian.md) vault: plain notes that you and it both read and write.

```
npm run vault     # makes one in ~/Jarvis, or say "set up my vault"
```

Then in Obsidian choose **Open folder as vault** and pick that folder.

| | |
|---|---|
| `Jarvis.md` | Its name and how it behaves. Rewrite it however you like |
| `Memory.md` | What it always knows about you, one fact per bullet. It adds to this by itself and shows you each one |
| `Skills/` | Playbooks in plain words, like `Morning briefing`. Add a note to teach it something, no code needed |
| `Daily/` | A page per day with what you two said. `log: false` at the top of `Jarvis.md` turns that off |
| `Projects/`, `People/`, `Notes/`, `Inbox.md` | Everything else |

The look is one file, `.obsidian/snippets/jarvis.css`, with its colours at the top. It needs no plugins, and you can turn it off in
Obsidian under Settings, Appearance, CSS snippets.

These work with no AI: `take a note: buy milk`, `what's on my list`, `open my vault`, `open today's note`.

Your vault is yours: it is not in this repo and not in the shared brain. When you ask Claude something, the notes it
reads to answer are sent to Claude. `vault/` in this repo is only the starter that new vaults are copied from, so never
put your own notes there.

## Let it see your screen

On Windows, with Claude set up:

| Say | What it does |
|---|---|
| `what's this error?` | Takes one look at the window in front and answers |
| `where do I click to export?` | Looks, and puts a golden ring around the spot |
| `watch my screen` | Asks first. Then takes a look about once a minute, when something changed, and learns how you work |
| `watch how I export a video` | Learns one task by being shown it, and writes it down as a skill. Say `done` at the end |
| `what have you noticed?` | Tells you. In a vault it is the note `Notes/What Jarvis noticed`, yours to edit |
| `never look at Discord` | Leaves that alone for good |
| `stop watching` | Stops. So does a click on the sign above it, or the tray icon |

It is off until you say yes, and a sign above the buddy shows whenever it is on. It only sees the window in front. Pictures
go to Claude and are never saved; what is kept is a few words, such as "Modelling a star in Blender", for a week. It skips
password managers, private windows, banking, health and sign-in pages, and chats and mail unless you ask. It knows those by
their names and titles, which can miss one: tell it `never look at` anything you want to be sure of.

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
| `tells(ctx)` | A few words the AI should know at the start of every conversation, or nothing |

`run`, `confirm` and `start` get `ctx`: `ctx.notify(text)` speaks up later, `ctx.store(name)` remembers things on this
computer, `ctx.openLink(url)` opens a web page,
`ctx.noted(text, undo)` shows a line with an Undo button for something it did by itself, `ctx.said` is what the person
said in this conversation, in their own words, and
`ctx.vault()` is the person's vault, or `null`. `ctx.eyes`, `ctx.sign`, `ctx.awake`, `ctx.think` and `ctx.point` are for seeing the
screen, see `screen.mjs`: use them only after a yes, and never without the sign.

`run` gives back text, or `{ text, pictures }` to show the AI something.

Ideas nobody has taken yet: music controls, volume, clipboard, calendar,
Discord, game stats, a wake word, more moods, outfits.

## Where things are

| | |
|---|---|
| `src/skills/` | What it can do |
| `src/window/` | How it looks, moves, listens and speaks. The hologram is `orb.js`: its shape in `strokes()`, its moods in `MOODS`. Starting up is `wake.js`, with the dial around it in `readout.js`; breathing and looking around is `life.js`; the nerve cells are `nerves.js`; `pace.js` keeps the movement smooth. The big screen is `big.js`, with the brain in `brain.js`, the panels in `panels.js` and its look in `big.css` |
| `src/vault.mjs`, `vault/` | Its Obsidian brain, and the starter for new ones |
| `src/mind.mjs` | Talking to Claude and using skills |
| `src/eyes.mjs`, `src/pointer.mjs`, `src/think.mjs` | Seeing the window in front, the ring that points at things, and small questions to Claude on the side |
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
