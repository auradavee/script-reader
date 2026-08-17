/**
 * Thin wrapper over the Web Speech API.
 *
 * iOS Safari is the target and it misbehaves in specific ways:
 *  - getVoices() is empty until the engine warms up, hence the voiceschanged wait
 *  - speech must be started from inside a real user gesture, hence prime()
 *  - the `end` event is sometimes never delivered, hence the watchdog timeout
 *  - long utterances can stall, hence the pause/resume keep-alive tick
 */

export interface SpeakOptions {
  voiceURI?: string | null
  rate?: number
  pitch?: number
}

let voices: SpeechSynthesisVoice[] = []
let primed = false
let currentUtterance: SpeechSynthesisUtterance | null = null

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
}

function readVoices(): SpeechSynthesisVoice[] {
  if (!speechSupported()) return []
  return window.speechSynthesis.getVoices()
}

/** Resolves once the engine has published its voice list (or we give up). */
export function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!speechSupported()) return Promise.resolve([])
  const immediate = readVoices()
  if (immediate.length > 0) {
    voices = immediate
    return Promise.resolve(voices)
  }
  return new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      voices = readVoices()
      window.speechSynthesis.removeEventListener('voiceschanged', finish)
      resolve(voices)
    }
    window.speechSynthesis.addEventListener('voiceschanged', finish)
    // Safari occasionally never fires the event; don't hang the UI on it.
    setTimeout(finish, 2000)
  })
}

export function getLoadedVoices(): SpeechSynthesisVoice[] {
  if (voices.length === 0) voices = readVoices()
  return voices
}

/** English voices first — that's what scripts are in and the list is long. */
export function preferredVoices(): SpeechSynthesisVoice[] {
  const all = getLoadedVoices()
  const english = all.filter((v) => v.lang.toLowerCase().startsWith('en'))
  return english.length > 0 ? english : all
}

export function defaultVoiceURI(): string | null {
  const list = preferredVoices()
  if (list.length === 0) return null
  // Prefer a local (on-device) voice so it works offline and starts instantly.
  const local = list.find((v) => v.localService) ?? list[0]
  return local.voiceURI
}

function findVoice(voiceURI?: string | null): SpeechSynthesisVoice | null {
  if (!voiceURI) return null
  return getLoadedVoices().find((v) => v.voiceURI === voiceURI) ?? null
}

/**
 * Must be called from a user gesture (a tap) before any programmatic speech,
 * or iOS silently refuses to speak later.
 */
export function prime(): void {
  if (!speechSupported() || primed) return
  const u = new SpeechSynthesisUtterance(' ')
  u.volume = 0
  window.speechSynthesis.speak(u)
  primed = true
}

export function cancel(): void {
  if (!speechSupported()) return
  currentUtterance = null
  window.speechSynthesis.cancel()
  // The keep-alive tick below pauses and resumes; if a cancel lands between the
  // two, the engine is left paused and every later utterance queues silently.
  window.speechSynthesis.resume()
}

export function pause(): void {
  if (!speechSupported()) return
  window.speechSynthesis.pause()
}

export function resume(): void {
  if (!speechSupported()) return
  window.speechSynthesis.resume()
}

/** Rough spoken duration, used to size the stall watchdog. */
function estimateMs(text: string, rate: number): number {
  const words = text.split(/\s+/).filter(Boolean).length
  const wordsPerSecond = (170 / 60) * rate
  return (words / Math.max(0.3, wordsPerSecond)) * 1000
}

export type SpeakResult = 'ended' | 'cancelled' | 'error'

/**
 * Speak one line. Resolves when the engine finishes, is cancelled, or the
 * watchdog decides the engine has gone quiet without telling us.
 */
export function speak(text: string, options: SpeakOptions = {}): Promise<SpeakResult> {
  if (!speechSupported() || !text.trim()) return Promise.resolve('ended')

  const rate = options.rate ?? 0.95
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.rate = rate
  utterance.pitch = options.pitch ?? 1
  utterance.volume = 1
  const voice = findVoice(options.voiceURI)
  if (voice) {
    utterance.voice = voice
    utterance.lang = voice.lang
  }

  currentUtterance = utterance

  return new Promise<SpeakResult>((resolve) => {
    let settled = false
    let keepAlive: ReturnType<typeof setInterval> | undefined
    let watchdog: ReturnType<typeof setTimeout> | undefined

    const cleanup = () => {
      if (keepAlive) clearInterval(keepAlive)
      if (watchdog) clearTimeout(watchdog)
      if (currentUtterance === utterance) currentUtterance = null
    }

    const settle = (result: SpeakResult) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(result)
    }

    utterance.onend = () => settle('ended')
    utterance.onerror = (event) => {
      // A deliberate cancel() surfaces as an error on some engines.
      settle(event.error === 'interrupted' || event.error === 'canceled' ? 'cancelled' : 'error')
    }

    // Some engines stop feeding audio after ~15s unless nudged.
    keepAlive = setInterval(() => {
      if (settled) return
      const synth = window.speechSynthesis
      if (synth.speaking && !synth.paused) {
        synth.pause()
        synth.resume()
      }
    }, 10000)

    // If `end` never arrives, move on rather than freezing the rehearsal.
    watchdog = setTimeout(() => settle('ended'), estimateMs(text, rate) * 2.5 + 5000)

    // Never queue into a paused engine.
    if (window.speechSynthesis.paused) window.speechSynthesis.resume()
    window.speechSynthesis.speak(utterance)
  })
}
