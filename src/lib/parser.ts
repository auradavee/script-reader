import type { ScriptLine } from '../types'
import { uid } from './uid'

const SCENE_HEADING = /^(INT|EXT|INT\.\/EXT|I\/E)[.\s]/i
const TRANSITION = /^(CUT TO|FADE (IN|OUT|TO)|DISSOLVE TO|SMASH CUT|MATCH CUT)\b/i
/** (CONT'D), (V.O.), (O.S.) and friends trailing a character cue. */
const CUE_SUFFIX = /\s*\((cont'?d|contd|v\.?o\.?|o\.?s\.?|off|filtered)[^)]*\)\s*$/i

function isBlank(s: string): boolean {
  return s.trim().length === 0
}

function hasLetters(s: string): boolean {
  return /[a-z]/i.test(s)
}

/** Screenplay character cue: short, all caps, no terminal punctuation. */
function asScreenplayCue(raw: string): string | null {
  const line = raw.trim().replace(CUE_SUFFIX, '')
  if (!line || !hasLetters(line)) return null
  if (line.length > 40) return null
  if (SCENE_HEADING.test(line) || TRANSITION.test(line)) return null
  if (/[.!?,;:]$/.test(line)) return null
  if (line.split(/\s+/).length > 5) return null
  // must be all caps: no lowercase letters at all
  if (/[a-z]/.test(line)) return null
  return normalizeName(line)
}

/** Play style: "MARCUS: line of dialogue" or "Marcus: line of dialogue". */
function asColonCue(raw: string): { character: string; rest: string } | null {
  const line = raw.trim()
  const idx = line.indexOf(':')
  if (idx < 1 || idx > 40) return null
  const name = line.slice(0, idx).replace(CUE_SUFFIX, '').trim()
  if (!name || !hasLetters(name)) return null
  if (name.split(/\s+/).length > 4) return null
  // Reject sentences that merely contain a colon, e.g. "He said this: nothing."
  if (/[.!?,;]/.test(name)) return null
  if (SCENE_HEADING.test(name) || TRANSITION.test(name)) return null
  return { character: normalizeName(name), rest: line.slice(idx + 1).trim() }
}

/** Whole line wrapped in (parens) or [brackets]. */
function isWrappedDirection(raw: string): boolean {
  const line = raw.trim()
  return (
    (line.startsWith('(') && line.endsWith(')')) ||
    (line.startsWith('[') && line.endsWith(']'))
  )
}

export function normalizeName(name: string): string {
  const cleaned = name.replace(CUE_SUFFIX, '').replace(/[.:]+$/, '').trim()
  // Present names in a consistent caps form; scripts mix "MARCUS" and "Marcus".
  return cleaned.toUpperCase()
}

export interface ParseResult {
  lines: ScriptLine[]
  characters: string[]
}

export function parseScript(input: string): ParseResult {
  const rawLines = input.replace(/\r\n?/g, '\n').split('\n')
  const lines: ScriptLine[] = []
  const characters: string[] = []

  let currentSpeaker: string | null = null
  /** Buffered dialogue for the current speaker, flushed on a break. */
  let buffer: string[] = []
  /** Raw text of a cue that has not yet produced any dialogue. */
  let pendingCue: string | null = null

  const noteCharacter = (name: string) => {
    if (!characters.includes(name)) characters.push(name)
  }

  const addDirection = (text: string) => {
    const trimmed = text.trim()
    if (!trimmed) return
    lines.push({ id: uid('ln'), kind: 'direction', character: null, text: trimmed })
  }

  /**
   * A name only counts as a character once it actually says something. Title
   * pages, act headings and CAST LISTS are all short lines in capitals that
   * look exactly like screenplay cues, and without this they show up in the
   * role picker as characters with no lines.
   *
   * `demote` is false where a cue legitimately has no dialogue *yet* — a
   * parenthetical sits between the name and its first line.
   */
  const flush = (demote = true) => {
    if (currentSpeaker && buffer.length > 0) {
      noteCharacter(currentSpeaker)
      // A whole speech stays one line. Splitting it would turn a single cue
      // into several taps, which is wrong for both reading and rehearsing.
      const speech = buffer.join(' ').replace(/\s+/g, ' ').trim()
      lines.push({ id: uid('ln'), kind: 'dialogue', character: currentSpeaker, text: speech })
      pendingCue = null
    } else if (demote && pendingCue) {
      addDirection(pendingCue)
      pendingCue = null
    }
    buffer = []
  }

  for (const raw of rawLines) {
    if (isBlank(raw)) {
      // A blank line closes the dialogue block. Without this, action lines
      // following a speech get read aloud as that character — and if it is the
      // user's character, the app sits waiting for them to perform a stage
      // direction. A parenthetical inside a block has no blank before it, so
      // this does not break the (beat) case.
      flush()
      currentSpeaker = null
      continue
    }

    const line = raw.trim()

    if (isWrappedDirection(line)) {
      flush(false)
      addDirection(line.replace(/^[([]|[)\]]$/g, '').trim())
      continue
    }

    if (SCENE_HEADING.test(line) || TRANSITION.test(line)) {
      flush()
      currentSpeaker = null
      addDirection(line)
      continue
    }

    const colon = asColonCue(line)
    if (colon) {
      flush()
      currentSpeaker = colon.character
      pendingCue = line
      if (colon.rest) buffer.push(colon.rest)
      continue
    }

    const cue = asScreenplayCue(line)
    if (cue) {
      flush()
      currentSpeaker = cue
      pendingCue = line
      continue
    }

    if (currentSpeaker) {
      buffer.push(line)
    } else {
      addDirection(line)
    }
  }

  flush()

  return { lines, characters }
}

/**
 * Text actually handed to the speech engine: inline parentheticals and stray
 * markup would otherwise be read aloud.
 */
export function textForSpeech(text: string): string {
  return text
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
