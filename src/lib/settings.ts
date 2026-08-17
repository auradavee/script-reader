export type PlayMode = 'read' | 'rehearse'
export type Advance = 'manual' | 'timed'

export interface AppSettings {
  mode: PlayMode
  /** How the app leaves your line: waiting for a tap, or on a timer. */
  advance: Advance
  /** Speaking pace used to size the timer. Acting is slower than reading. */
  wpm: number
  voiceURI: string | null
  rate: number
  skipDirections: boolean
}

const KEY = 'cue.settings.v1'

export const DEFAULT_SETTINGS: AppSettings = {
  mode: 'rehearse',
  advance: 'manual',
  wpm: 130,
  voiceURI: null,
  rate: 0.95,
  skipDirections: true,
}

/** How long your line should take, plus a breath at the end. */
export function estimateLineMs(text: string, wpm: number): number {
  const words = text.split(/\s+/).filter(Boolean).length
  return Math.max(1200, (words / Math.max(40, wpm)) * 60000 + 600)
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    // Private browsing or a full quota; settings just won't persist.
  }
}
