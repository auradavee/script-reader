// Voice follow, word by word: npx tsx scratch/follow-check.ts
import assert from 'node:assert'
import { matchPosition, parseScript } from '../src/lib/prompter'

const { words } = parseScript(
  `[punch] A lot of women don’t need more self-care. They need one honest friend.

[move: strike | busy > loved] I used to think a lot of love was enough. It isn’t.

You deserve rest. You deserve someone who stays. And a lot of the time, you leave first.`,
)
/** Say it one word at a time from `pos`; returns the script word she lands on. */
function say(line: string, pos = -1, heard: string[] = []): number {
  for (const w of line.split(' ')) {
    heard.push(w)
    pos = matchPosition(heard, words, pos)
  }
  return pos
}
const end = (phrase: string) => {
  const p = phrase.split(' ')
  return words.findIndex((_, i) => p.every((w, k) => words[i + k] === w)) + p.length - 1
}

// straight through, every word is followed (marks are never waited for)
let pos = -1
const heard: string[] = []
words.forEach((w, i) => {
  heard.push(...w.split('-'))
  pos = matchPosition(heard, words, pos)
  assert.equal(pos, i, `lost at "${w}"`)
})

assert.equal(say("a lot of women don't need"), end('women don’t need'), 'curly apostrophe')
assert.equal(say('a lot'), 1, '"a lot" stays on the first one')
assert.equal(say('a lot of um women do need more'), end('don’t need more'), 'filler and a misheard word')
assert.equal(say('so yesterday my neighbour came over', 8), 8, 'ad-lib holds still')
const h: string[] = []
const far = say("a lot of women don't need more self care they need one honest friend", -1, h)
assert.equal(far, end('one honest friend.'))
assert.equal(say("sorry a lot of women don't need", far, h), end('women don’t need'), 'starting over goes back')
assert.equal(say('and a lot of the time you leave', 3), end('time, you leave'), 'skipping ahead catches up')
assert.equal(matchPosition([], words, 5), 5)
console.log('voice follow: ok')
