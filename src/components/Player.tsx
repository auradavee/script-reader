import { useCallback, useEffect, useRef, useState } from 'react'
import type { Script, ScriptLine } from '../types'
import { loadScript, saveScript } from '../lib/storage'
import { textForSpeech } from '../lib/parser'
import {
  cancel as cancelSpeech,
  defaultVoiceURI,
  loadVoices,
  preferredVoices,
  prime,
  speak,
  speechSupported,
} from '../lib/speech'
import {
  estimateLineMs,
  loadSettings,
  saveSettings,
  type AppSettings,
} from '../lib/settings'
import { useWakeLock } from '../lib/useWakeLock'
import Icon from './Icon'
import Settings from './Settings'

interface Props {
  scriptId: string
  onBack: () => void
}

/**
 * A whole speech is one line now, so a monologue has to shrink to stay on
 * screen. The active line keeps one step on its neighbours either way.
 */
function dialogueSize(text: string, active: boolean): string {
  const n = text.length
  if (n > 520) return active ? 'text-lg' : 'text-base'
  if (n > 300) return active ? 'text-xl' : 'text-lg'
  if (n > 160) return active ? 'text-2xl' : 'text-xl'
  return active ? 'text-3xl' : 'text-2xl'
}

export default function Player({ scriptId, onBack }: Props) {
  const [script, setScript] = useState<Script | null>(null)
  const [index, setIndex] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [repeatToken, setRepeatToken] = useState(0)
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings())
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [showSettings, setShowSettings] = useState(false)

  const lineRefs = useRef<Array<HTMLLIElement | null>>([])
  const indexRef = useRef(0)
  const scriptRef = useRef<Script | null>(null)

  useEffect(() => {
    indexRef.current = index
  }, [index])

  // Load the script and jump back to wherever it was left off.
  useEffect(() => {
    let active = true
    loadScript(scriptId).then((loaded) => {
      if (!active || !loaded) return
      setScript(loaded)
      scriptRef.current = loaded
      const start = Math.min(loaded.lastLineIndex ?? 0, Math.max(0, loaded.lines.length - 1))
      setIndex(start)
      indexRef.current = start
    })
    return () => {
      active = false
    }
  }, [scriptId])

  useEffect(() => {
    loadVoices().then(() => {
      const list = preferredVoices()
      setVoices(list)
      setSettings((prev) => {
        if (prev.voiceURI && list.some((v) => v.voiceURI === prev.voiceURI)) return prev
        const next = { ...prev, voiceURI: defaultVoiceURI() }
        saveSettings(next)
        return next
      })
    })
  }, [])

  // Stop speaking if the player unmounts mid-line, and remember the position.
  useEffect(() => {
    return () => {
      cancelSpeech()
      const current = scriptRef.current
      if (current) void saveScript({ ...current, lastLineIndex: indexRef.current })
    }
  }, [])

  const lines = script?.lines ?? []
  const currentLine: ScriptLine | undefined = lines[index]
  const myRole = script?.myRole ?? null

  const isMyLine = useCallback(
    (line: ScriptLine | undefined): boolean =>
      Boolean(
        line &&
          settings.mode === 'rehearse' &&
          line.kind === 'dialogue' &&
          myRole !== null &&
          line.character === myRole,
      ),
    [settings.mode, myRole],
  )

  const goTo = useCallback(
    (next: number) => {
      if (next < 0) return
      if (next >= lines.length) {
        setIsPlaying(false)
        return
      }
      indexRef.current = next
      setIndex(next)
    },
    [lines.length],
  )

  const awaitingMe = isPlaying && isMyLine(currentLine)
  const [holding, setHolding] = useState(false)

  useWakeLock(isPlaying)

  // Drop any hold as soon as the line changes.
  useEffect(() => {
    setHolding(false)
  }, [index])

  const myLineMs = currentLine ? estimateLineMs(currentLine.text, settings.wpm) : 0
  const timing = awaitingMe && settings.advance === 'timed' && !holding

  // Timed mode: give the user their line's worth of silence, then carry on.
  useEffect(() => {
    if (!timing) return
    const timer = setTimeout(() => goTo(indexRef.current + 1), myLineMs)
    return () => clearTimeout(timer)
  }, [timing, myLineMs, index, goTo])

  // The speech loop: speak the current line, then step forward.
  useEffect(() => {
    if (!script || !isPlaying) return
    const line = script.lines[index]
    if (!line) return

    if (settings.skipDirections && line.kind === 'direction') {
      const timer = setTimeout(() => goTo(index + 1), 0)
      return () => clearTimeout(timer)
    }

    if (isMyLine(line)) return // hand the scene over to the user

    let stale = false
    void speak(textForSpeech(line.text), {
      voiceURI: settings.voiceURI,
      rate: settings.rate,
    }).then((result) => {
      if (stale || result === 'cancelled') return
      goTo(index + 1)
    })

    return () => {
      stale = true
      cancelSpeech()
    }
  }, [
    script,
    isPlaying,
    index,
    repeatToken,
    settings.skipDirections,
    settings.voiceURI,
    settings.rate,
    isMyLine,
    goTo,
  ])

  // Keep the live line centred — unless the speech is taller than the screen,
  // where centring would push its opening words off the top.
  useEffect(() => {
    const el = lineRefs.current[index]
    if (!el) return
    const tall = el.offsetHeight > window.innerHeight * 0.45
    el.scrollIntoView({ behavior: 'smooth', block: tall ? 'start' : 'center' })
  }, [index])

  const updateSettings = (patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch }
      saveSettings(next)
      return next
    })
  }

  const setRole = (role: string | null) => {
    setScript((prev) => {
      if (!prev) return prev
      const next = { ...prev, myRole: role }
      scriptRef.current = next
      void saveScript(next)
      return next
    })
  }

  const togglePlay = () => {
    prime()
    setIsPlaying((p) => !p)
  }

  const repeat = () => {
    prime()
    setIsPlaying(true)
    setRepeatToken((t) => t + 1)
  }

  const next = () => {
    prime()
    if (!isPlaying) {
      setIsPlaying(true)
      return
    }
    goTo(index + 1)
  }

  const prev = () => {
    prime()
    goTo(index - 1)
  }

  const tapArea = () => {
    prime()
    if (!isPlaying) {
      setIsPlaying(true)
      return
    }
    goTo(index + 1)
  }

  const progress = lines.length > 0 ? `${index + 1} / ${lines.length}` : ''
  const unsupported = !speechSupported()

  const askPart = !isPlaying && index === 0 && myRole === null && settings.mode === 'rehearse' && (script?.characters.length ?? 0) > 0

  if (!script) {
    return (
      <div className="flex h-full items-center justify-center text-(--color-dim)">Loading…</div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <header className="safe-top">
        <div className="mx-auto flex max-w-2xl items-center gap-2 px-4 pt-2 pb-3">
          <button type="button" onClick={onBack} className="btn-text pr-2">
            <Icon name="back" /> Scenes
          </button>
          <div className="min-w-0 flex-1 text-center">
            <div className="truncate font-display text-lg leading-tight">{script.title}</div>
            <div className="text-sm text-(--color-dim) tabular-nums">
              {progress}
              {myRole && settings.mode === 'rehearse' ? `, you play ${myRole}` : ''}
            </div>
          </div>
          <button type="button" onClick={() => setShowSettings(true)} className="btn-text pl-2">
            <Icon name="adjust" /> Setup
          </button>
        </div>
      </header>

      {unsupported && (
        <div className="px-5 py-2 text-base text-(--color-warn)">
          This browser has no speech engine. Open the app in Safari.
        </div>
      )}

      <div
        data-tap
        onClick={tapArea}
        className="relative flex-1 overflow-y-auto px-6"
        role="presentation"
      >
        <ul className="mx-auto max-w-xl py-[45vh]">
          {lines.map((line, i) => {
            const active = i === index
            const mine = isMyLine(line)
            const distance = Math.abs(i - index)
            const dimmed = distance > 2
            return (
              <li
                key={line.id}
                ref={(el) => {
                  lineRefs.current[i] = el
                }}
                className={`py-3 transition-opacity duration-300 ${
                  active ? 'opacity-100' : dimmed ? 'opacity-30' : 'opacity-55'
                }`}
              >
                {line.kind === 'dialogue' && (
                  <div
                    className={`mb-1 text-sm font-semibold ${
                      mine ? 'text-(--color-mine)' : 'text-(--color-dim)'
                    }`}
                  >
                    {mine ? 'You' : line.character}
                  </div>
                )}
                <div
                  className={`${
                    line.kind === 'direction'
                      ? 'text-base italic text-(--color-dim)'
                      : `${dialogueSize(line.text, active)} leading-snug ${
                          active ? 'font-semibold' : ''
                        }`
                  } ${mine ? 'text-(--color-mine)' : ''}`}
                >
                  {line.text}
                </div>
              </li>
            )
          })}
        </ul>

      </div>

      {awaitingMe && (
        <div className="relative overflow-hidden bg-(--color-mine) text-(--color-on-mine)">
          {settings.advance === 'timed' && !holding && (
            <div
              key={`${index}-${myLineMs}`}
              className="absolute inset-y-0 left-0 bg-black/20"
              style={{ animation: `cue-fill ${myLineMs}ms linear forwards` }}
            />
          )}
          <div className="relative flex items-center justify-between gap-3 px-4 py-3">
            <span className="text-base font-semibold">
              {settings.advance === 'timed'
                ? holding
                  ? 'Holding, take your time'
                  : 'Your line…'
                : 'Your line. Tap anywhere when you’re done'}
            </span>
            {settings.advance === 'timed' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setHolding((h) => !h)
                }}
                className="min-h-11 shrink-0 rounded-full border border-(--color-on-mine) px-5 text-base font-semibold"
              >
                {holding ? 'Resume' : 'Hold'}
              </button>
            )}
          </div>
        </div>
      )}

      {askPart && (
        <div className="mx-auto w-full max-w-2xl px-5 pt-3">
          <h2 className="font-display text-xl leading-tight">Which part is yours?</h2>
          <div className="mt-3 flex max-h-40 flex-wrap gap-2 overflow-y-auto pb-1">
            {script.characters.map((name) => (
              <button key={name} type="button" onClick={() => setRole(name)} className="btn raised px-5">
                {name}
              </button>
            ))}
            <button type="button" onClick={() => updateSettings({ mode: 'read' })} className="btn-text px-3">
              Just read it to me
            </button>
          </div>
        </div>
      )}

      <div className="safe-bottom mx-auto grid w-full max-w-md grid-cols-4 items-center px-4 pt-4">
        {(
          [
            ['Back', 'back', prev],
            ['Again', 'again', repeat],
            [isPlaying ? 'Pause' : 'Play', isPlaying ? 'pause' : 'play', togglePlay],
            ['Next', 'next', next],
          ] as const
        ).map(([label, icon, act]) => {
          const main = act === togglePlay
          return (
            <button key={icon === 'pause' ? 'play' : icon} type="button" onClick={act} className="flex min-h-24 flex-col items-center justify-end gap-2 text-sm text-(--color-dim)">
              <span className={`grid place-items-center rounded-full ${main ? 'btn-main size-16' : 'raised size-13 text-(--color-them)'}`}>
                <Icon name={icon} size={main ? 28 : 22} />
              </span>
              {label}
            </button>
          )
        })}
      </div>

      {showSettings && (
        <Settings
          script={script}
          settings={settings}
          voices={voices}
          onChangeSettings={updateSettings}
          onChangeRole={setRole}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  )
}
