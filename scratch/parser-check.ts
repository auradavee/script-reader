import { parseScript } from '../src/lib/parser'

const playStyle = `MARCUS: Did you bring it?
ANNA: I brought what I could. It isn't everything.
MARCUS: That's not what I asked.
ANNA: (quietly) I know what you asked.`

const screenplayStyle = `INT. STOREROOM - NIGHT

Rain against the window. ANNA stands by the shelves.

MARCUS
Did you bring it?

ANNA
(setting down the case)
I brought what I could. It isn't everything, and before you
start, I want you to understand exactly why that is.

He turns away from her, towards the door.

MARCUS (CONT'D)
That's not what I asked.

CUT TO:`

for (const [label, text] of [
  ['play', playStyle],
  ['screenplay', screenplayStyle],
] as const) {
  const result = parseScript(text)
  console.log(`\n=== ${label} ===`)
  console.log('characters:', result.characters)
  for (const line of result.lines) {
    console.log(`  [${line.kind}] ${line.character ?? '-'} | ${line.text}`)
  }
}
