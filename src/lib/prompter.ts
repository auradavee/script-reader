/**
 * Teleprompter helpers: the queue Alchemia Studio hands over in the link, beat
 * splitting, edit-mark parsing, and matching what she says to where she is.
 */

export interface PrompterScript {
  id: string
  title: string
  /** The script with edit marks, e.g. "[punch] I think a lot of women..." */
  script: string
  caption: string
  mood: string
  notion_url?: string
}

export interface Mark {
  kind: 'broll' | 'punch' | 'pop' | 'silence' | 'sfx' | 'music' | 'move'
  arg: string
}

export type Token = { type: 'word'; text: string; index: number } | { type: 'mark'; mark: Mark }

export interface Beat {
  tokens: Token[]
}

export interface PrompterSettings {
  fontSize: number
  /** Pixels per second when scrolling on its own. */
  speed: number
  mirror: boolean
  /** Film with this device's camera. Off: she films on another one. */
  film: boolean
  follow: 'voice' | 'scroll'
}

const KEY = 'cue.prompter.v1'
export const DEFAULT_PROMPTER: PrompterSettings = {
  fontSize: 34,
  speed: 38,
  mirror: false,
  film: false,
  follow: 'scroll',
}

export function loadPrompterSettings(): PrompterSettings {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? { ...DEFAULT_PROMPTER, ...(JSON.parse(raw) as Partial<PrompterSettings>) } : { ...DEFAULT_PROMPTER }
  } catch {
    return { ...DEFAULT_PROMPTER }
  }
}

export function savePrompterSettings(s: PrompterSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // Private mode: settings just won't stick.
  }
}

const QUEUE_KEY = 'cue.queue.v1'

/**
 * Alchemia Studio's "Film in Cue" button opens Cue with the approved scripts in
 * the link (#queue=<base64 JSON>). The last queue is kept so Cue reopens with it.
 */
export function loadQueue(hash = location.hash): PrompterScript[] {
  let kept: PrompterScript[] = []
  try {
    kept = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? '[]') as PrompterScript[]
  } catch {
    // Nothing readable saved.
  }
  const m = /[#&]queue=([^&]+)/.exec(hash)
  if (m) {
    try {
      const bin = atob(decodeURIComponent(m[1]).replace(/-/g, '+').replace(/_/g, '/'))
      const json = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
      const sent = (JSON.parse(json) as PrompterScript[]).filter((s) => s && typeof s.script === 'string')
      // a new queue replaces the old one, never the scripts she pasted herself
      const list = [...sent, ...kept.filter(isPasted)]
      saveQueue(list)
      history.replaceState(null, '', location.pathname + location.search)
      return list
    } catch {
      // A broken link falls through to the last saved queue.
    }
  }
  return kept
}

export function saveQueue(list: PrompterScript[]): void {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(list))
  } catch {
    // Private mode: the queue just won't be remembered.
  }
}

export const isPasted = (s: PrompterScript) => s.id.startsWith('pasted')

/** A pasted script, named after its opening words. */
export function pastedScript(text: string): PrompterScript {
  const words = parseScript(text).words
  const title = words.slice(0, 6).join(' ').replace(/[.,;:]$/, '')
  return { id: `pasted-${Date.now()}`, title: words.length > 6 ? `${title}…` : title || 'Pasted script', script: text, caption: '', mood: '' }
}

const MARK_RE = /\[\s*(broll|b-roll|punch|pop|silence|sfx|music|move)\s*(?::\s*([^\]]+))?\]/gi

/** Split into beats (blank-line separated, else one line each) of words and marks. */
export function parseScript(text: string): { beats: Beat[]; words: string[] } {
  const blocks = text.includes('\n\n') ? text.split(/\n\s*\n/) : text.split(/\n/)
  const words: string[] = []
  const beats: Beat[] = []
  for (const block of blocks) {
    if (!block.trim()) continue
    const tokens: Token[] = []
    let last = 0
    const pushWords = (chunk: string) => {
      for (const w of chunk.split(/\s+/).filter(Boolean)) {
        tokens.push({ type: 'word', text: w, index: words.length })
        words.push(w)
      }
    }
    for (const m of block.matchAll(MARK_RE)) {
      pushWords(block.slice(last, m.index))
      const kind = m[1].toLowerCase().replace('b-roll', 'broll') as Mark['kind']
      tokens.push({ type: 'mark', mark: { kind, arg: (m[2] ?? '').trim() } })
      last = (m.index ?? 0) + m[0].length
    }
    pushWords(block.slice(last))
    if (tokens.length) beats.push({ tokens })
  }
  return { beats, words }
}

export function markLabel(m: Mark): string {
  switch (m.kind) {
    case 'broll':
      return `b-roll: ${m.arg || '?'}`
    case 'punch':
      return 'punch in'
    case 'pop':
      return 'pop'
    case 'silence':
      return 'pause'
    case 'sfx':
      return `sound: ${m.arg}`
    case 'music':
      return `music: ${m.arg}`
    case 'move':
      return `move: ${m.arg}`
  }
}

/** Comparable pieces of a word: "don’t" → dont, "self-care" → self, care. */
const pieces = (w: string) => w.toLowerCase().replace(/['’‘]/g, '').match(/[a-z0-9]+/g) ?? []

const TAIL = 7 // how many of the latest heard words are compared

/**
 * Voice follow: where in the script she is, given the words heard so far.
 * Lines up the last few heard words with the whole script, forgiving a missed,
 * added or misheard word. The further from `pos` a spot is, the more words must
 * agree, so a common pair like "a lot" can't throw her down the page, while
 * starting a line over does bring the script back. Returns the index of the last
 * word said, or `pos` when nothing fits (ad-libs, noise).
 */
export function matchPosition(heard: string[], script: string[], pos: number): number {
  const tail = heard.slice(-TAIL).flatMap(pieces).slice(-TAIL)
  if (!tail.length) return pos
  const said: string[] = []
  const at: number[] = [] // which script word each piece came from
  script.forEach((w, i) => {
    for (const p of pieces(w)) {
      said.push(p)
      at.push(i)
    }
  })
  let here = -1
  while (here + 1 < at.length && at[here + 1] <= pos) here++

  let best = pos
  let bestRank = 0
  // local alignment: +1 for a word that agrees, -0.5 for one missed, added or misheard
  let row = new Array<number>(said.length + 1).fill(0)
  tail.forEach((word, k) => {
    const next = [0]
    for (let j = 1; j <= said.length; j++) {
      const same = said[j - 1] === word
      next[j] = Math.max(0, row[j - 1] + (same ? 1 : -0.5), row[j] - 0.5, next[j - 1] - 0.5)
      // the newest word may be half heard, so the one before it can place her too
      const late = tail.length - 1 - k
      if (!same || late > 1) continue
      const score = next[j] - late * 0.5
      const ahead = j - 1 - here
      const needed = ahead === 0 || ahead === 1 ? 0.5 : ahead > 0 && ahead <= 6 ? 1.5 : ahead > 0 && ahead <= 20 ? 3 : 4
      const rank = score - Math.abs(ahead) * 0.01 - (ahead < 0 ? 0.5 : 0)
      if (score >= needed && rank > bestRank) {
        best = at[j - 1]
        bestRank = rank
      }
    }
    row = next
  })
  return best
}

export function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'take'
}
