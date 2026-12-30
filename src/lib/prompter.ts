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
  camera: boolean
  follow: 'voice' | 'scroll'
}

const KEY = 'cue.prompter.v1'
export const DEFAULT_PROMPTER: PrompterSettings = {
  fontSize: 34,
  speed: 38,
  mirror: false,
  camera: true,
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
  const m = /[#&]queue=([^&]+)/.exec(hash)
  if (m) {
    try {
      const bin = atob(decodeURIComponent(m[1]).replace(/-/g, '+').replace(/_/g, '/'))
      const json = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
      const list = (JSON.parse(json) as PrompterScript[]).filter((s) => s && typeof s.script === 'string')
      try {
        localStorage.setItem(QUEUE_KEY, JSON.stringify(list))
      } catch {
        // Private mode: the queue just won't be remembered.
      }
      history.replaceState(null, '', location.pathname + location.search)
      return list
    } catch {
      // A broken link falls through to the last saved queue.
    }
  }
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) ?? '[]') as PrompterScript[]
  } catch {
    return []
  }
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

const norm = (w: string) => w.toLowerCase().replace(/[^a-z0-9']/g, '')

/**
 * Voice follow: given the words heard so far in this utterance, find how far
 * into the script she has got, searching a window ahead of the current spot.
 * Returns the index of the last matched script word, or -1.
 */
export function matchPosition(heard: string[], script: string[], from: number, window = 40): number {
  const tail = heard.slice(-6).map(norm).filter(Boolean)
  if (!tail.length) return -1
  let best = -1
  let bestScore = 0
  const end = Math.min(script.length, from + window)
  for (let i = Math.max(0, from - 3); i < end; i++) {
    // score how many of the last heard words line up ending at i
    let score = 0
    for (let k = 0; k < tail.length; k++) {
      const si = i - (tail.length - 1 - k)
      if (si >= 0 && norm(script[si]) === tail[k]) score++
    }
    if (score > bestScore || (score === bestScore && score > 0 && i < best)) {
      best = i
      bestScore = score
    }
  }
  return bestScore >= Math.min(2, tail.length) ? best : -1
}

export function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'take'
}
