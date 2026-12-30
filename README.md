# Cue — script rehearsal app

An installable web app for running lines. Reads a script aloud in a flat, clear
voice, stops at your character's lines, and waits for you to say them.

Everything runs on the device, except listening in the teleprompter's
Follow my voice mode. Scripts are stored in the browser's IndexedDB and
are never uploaded anywhere.

## Running it

```bash
npm install
npm run dev
```

The dev server binds to the local network, so the address it prints under
**Network** is the one to open on your phone (same Wi‑Fi required).

## Using it on the iPhone

1. Open the Network URL in **Safari** (speech does not work in every browser).
2. Paste a script in and save it.
3. Tap **Setup**, choose your part and a voice, and pick a mode.
4. Tap **Play**.

## Controls

- **Tap anywhere on the script** — move on. This is the main control: it advances
  the line while playing, and finishes your turn when the app is waiting on you.
- **AGAIN** — re-read the current line from the start.
- **PLAY / PAUSE** — pausing stops the voice; playing again re-reads the current
  line from the start rather than resuming mid-sentence.
- **NEXT** — skip forward a line.
- **‹ PREVIOUS LINE** — step back.

## Modes

- **Rehearse with me** — reads the other parts, stops at yours, waits for a tap.
- **Read it all** — reads straight through, every line.

## Teleprompter: follow my voice

Turn on **Follow my voice** and the script moves as the words are said, waits
through ad-libs, and goes back when a line is started over. Listening uses the
browser's own speech service, so the audio may go to Apple or Google. On phones
and tablets it needs the microphone to itself, so it can't be combined with
**Film on this device** (off by default, under the adjust button).

Check the matching with `npx tsx scratch/follow-check.ts`.

## Script formats

Both common layouts parse:

```
MARCUS: Did you bring it?
ANNA: I brought what I could.
```

```
INT. STOREROOM - NIGHT

MARCUS
Did you bring it?

ANNA
(setting down the case)
I brought what I could.
```

Scene headings, transitions, and anything in parentheses or brackets are treated
as stage directions, which are skipped by default. Long speeches are split into
screen-sized chunks at sentence boundaries.

Sanity-check the parser against both layouts with:

```bash
npx tsx scratch/parser-check.ts
```

## Not built yet

Home Screen install (manifest + service worker), timed auto-advance, PDF import,
per-character voices, and hide-my-lines.
