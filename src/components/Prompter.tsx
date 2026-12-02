import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  fetchScripts,
  loadPrompterSettings,
  markLabel,
  matchPosition,
  parseScript,
  savePrompterSettings,
  slug,
  type PrompterScript,
  type PrompterSettings,
} from '../lib/prompter'
import { useWakeLock } from '../lib/useWakeLock'

interface Props {
  onBack: () => void
}

/* ------------------------------------------------------------------------ */
/* Queue: the scripts Aura approved in Alchemia Studio                       */
/* ------------------------------------------------------------------------ */
export default function Prompter({ onBack }: Props) {
  const [settings, setSettings] = useState<PrompterSettings>(loadPrompterSettings)
  const [scripts, setScripts] = useState<PrompterScript[] | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const [showSettings, setShowSettings] = useState(!loadPrompterSettings().secret)
  const [pasted, setPasted] = useState('')

  const update = (patch: Partial<PrompterSettings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch }
      savePrompterSettings(next)
      return next
    })
  }

  const load = useCallback(async () => {
    setError('')
    setScripts(null)
    try {
      setScripts(await fetchScripts(settings))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setScripts([])
    }
  }, [settings])

  useEffect(() => {
    if (settings.secret) void load()
    // load once on open; refresh is manual
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (open !== null && scripts) {
    return (
      <PrompterView
        scripts={scripts}
        index={open}
        settings={settings}
        update={update}
        onIndex={setOpen}
        onClose={() => setOpen(null)}
      />
    )
  }

  return (
    <div className="flex h-full flex-col">
      <header className="safe-top flex items-end justify-between px-5 pt-6 pb-4">
        <div>
          <button type="button" onClick={onBack} className="mb-2 text-sm text-(--color-dim)">
            ← Scripts
          </button>
          <h1 className="text-3xl font-bold tracking-tight">Teleprompter</h1>
          <p className="mt-1 text-sm text-(--color-dim)">
            {scripts === null ? 'Loading…' : `${scripts.length} ready to record`}
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void load()} className="rounded-full border border-(--color-edge) px-3 py-1.5 text-sm">
            Refresh
          </button>
          <button type="button" onClick={() => setShowSettings((v) => !v)} className="rounded-full border border-(--color-edge) px-3 py-1.5 text-sm">
            Settings
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-5 pb-8">
        {showSettings && (
          <div className="mb-5 space-y-3 rounded-2xl border border-(--color-edge) bg-(--color-panel) p-4 text-sm">
            <label className="block">
              <span className="text-(--color-dim)">Password (the same one your “Rip it” Shortcut uses)</span>
              <input
                type="password"
                value={settings.secret}
                onChange={(e) => update({ secret: e.target.value })}
                className="mt-1 w-full rounded-xl border border-(--color-edge) bg-(--color-ink) px-3 py-2"
              />
            </label>
            <label className="block">
              <span className="text-(--color-dim)">Script server</span>
              <input
                value={settings.serverUrl}
                onChange={(e) => update({ serverUrl: e.target.value })}
                className="mt-1 w-full rounded-xl border border-(--color-edge) bg-(--color-ink) px-3 py-2"
              />
            </label>
            <button type="button" onClick={() => { setShowSettings(false); void load() }} className="rounded-full bg-(--color-mine) px-4 py-2 font-semibold text-black">
              Save and load scripts
            </button>
          </div>
        )}

        {error && <p className="mb-4 rounded-xl bg-red-950/60 p-3 text-sm text-red-200">{error}</p>}

        <ul className="space-y-3">
          {scripts?.map((s, i) => {
            const { words } = parseScript(s.script)
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => setOpen(i)}
                  className="w-full rounded-2xl border border-(--color-edge) bg-(--color-panel) p-4 text-left"
                >
                  <div className="text-lg font-semibold leading-snug">{s.title}</div>
                  <div className="mt-1 text-sm text-(--color-dim)">
                    {words.length} words · about {Math.max(1, Math.round(words.length / 150))} min
                    {s.mood ? ` · music: ${s.mood}` : ''}
                  </div>
                </button>
              </li>
            )
          })}
        </ul>

        <details className="mt-6 rounded-2xl border border-dashed border-(--color-edge) p-4">
          <summary className="cursor-pointer text-sm text-(--color-dim)">Paste a script instead</summary>
          <textarea
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            rows={6}
            placeholder="Paste any script. Edit marks like [punch] or [broll: hands] show as small tags."
            className="mt-3 w-full rounded-xl border border-(--color-edge) bg-(--color-ink) p-3 text-base"
          />
          <button
            type="button"
            disabled={!pasted.trim()}
            onClick={() => {
              const s: PrompterScript = { id: 'pasted', title: 'Pasted script', script: pasted, caption: '', mood: '' }
              setScripts((prev) => [s, ...(prev ?? []).filter((x) => x.id !== 'pasted')])
              setOpen(0)
            }}
            className="mt-3 rounded-full bg-(--color-mine) px-4 py-2 font-semibold text-black disabled:opacity-40"
          >
            Open in teleprompter
          </button>
        </details>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------------ */
/* The prompter                                                              */
/* ------------------------------------------------------------------------ */
interface ViewProps {
  scripts: PrompterScript[]
  index: number
  settings: PrompterSettings
  update: (p: Partial<PrompterSettings>) => void
  onIndex: (i: number) => void
  onClose: () => void
}

type SpeechRec = {
  continuous: boolean
  interimResults: boolean
  lang: string
  start: () => void
  stop: () => void
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onend: (() => void) | null
}

function makeRecognizer(): SpeechRec | null {
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec }
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition
  return Ctor ? new Ctor() : null
}

function PrompterView({ scripts, index, settings, update, onIndex, onClose }: ViewProps) {
  const item = scripts[index]
  const { beats, words } = useMemo(() => parseScript(item.script), [item.script])
  const [playing, setPlaying] = useState(false)
  const [countdown, setCountdown] = useState(0)
  const [pos, setPos] = useState(-1) // last word spoken (voice follow)
  const [recording, setRecording] = useState(false)
  const [takes, setTakes] = useState<number[]>([])
  const [saved, setSaved] = useState<{ url: string; name: string; file: File; notes: File } | null>(null)
  const [camError, setCamError] = useState('')
  const scroller = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const recStart = useRef(0)
  const recog = useRef<SpeechRec | null>(null)
  const posRef = useRef(-1)
  const takesRef = useRef<number[]>([])

  useWakeLock(true)

  // camera
  useEffect(() => {
    if (!settings.camera) return
    let cancelled = false
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1080 }, height: { ideal: 1920 } }, audio: true })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop())
        stream.current = s
        if (video.current) video.current.srcObject = s
      })
      .catch(() => setCamError('Camera or microphone not allowed. Turn it on in Settings > Safari > Camera.'))
    return () => {
      cancelled = true
      stream.current?.getTracks().forEach((t) => t.stop())
      stream.current = null
    }
  }, [settings.camera])

  // reset when switching scripts
  useEffect(() => {
    setPlaying(false)
    setPos(-1)
    posRef.current = -1
    setTakes([])
    setSaved(null)
    scroller.current?.scrollTo({ top: 0 })
  }, [index])

  // fixed-speed scroll
  useEffect(() => {
    if (!playing || settings.follow !== 'scroll') return
    let raf = 0
    let last = performance.now()
    const step = (t: number) => {
      const el = scroller.current
      if (el) el.scrollTop += (settings.speed * (t - last)) / 1000
      last = t
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [playing, settings.follow, settings.speed])

  // voice follow
  useEffect(() => {
    if (!playing || settings.follow !== 'voice') return
    const r = makeRecognizer()
    if (!r) {
      update({ follow: 'scroll' })
      return
    }
    recog.current = r
    r.continuous = true
    r.interimResults = true
    r.lang = 'en-US'
    let alive = true
    r.onresult = (e) => {
      const heard: string[] = []
      for (let i = 0; i < e.results.length; i++) heard.push(...e.results[i][0].transcript.split(/\s+/))
      const at = matchPosition(heard, words, posRef.current + 1)
      if (at > posRef.current) {
        posRef.current = at
        setPos(at)
        const el = scroller.current?.querySelector<HTMLElement>(`[data-w="${at}"]`)
        if (el && scroller.current) {
          scroller.current.scrollTo({ top: el.offsetTop - scroller.current.clientHeight * 0.22, behavior: 'smooth' })
        }
      }
    }
    r.onend = () => {
      if (alive) {
        try {
          r.start()
        } catch {
          // already restarting
        }
      }
    }
    try {
      r.start()
    } catch {
      // started twice
    }
    return () => {
      alive = false
      r.onend = null
      r.stop()
    }
  }, [playing, settings.follow, words, update])

  const start = (withRecording: boolean) => {
    setSaved(null)
    setCountdown(3)
    let n = 3
    const id = window.setInterval(() => {
      n -= 1
      setCountdown(n)
      if (n <= 0) {
        window.clearInterval(id)
        if (withRecording) beginRecording()
        setPlaying(true)
      }
    }, 800)
  }

  const beginRecording = () => {
    const s = stream.current
    if (!s) return
    const type = ['video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t))
    const rec = new MediaRecorder(s, type ? { mimeType: type } : undefined)
    chunks.current = []
    rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data)
    rec.onstop = () => {
      const mime = rec.mimeType || 'video/mp4'
      const ext = mime.includes('mp4') ? 'mp4' : 'webm'
      const base = slug(item.title) + (item.mood ? `__${item.mood}` : '')
      const file = new File(chunks.current, `${base}.${ext}`, { type: mime })
      const notes = new File(
        [item.script + (takesRef.current.length ? `\n\n# good takes at: ${takesRef.current.map((t) => t.toFixed(1) + 's').join(', ')}\n` : '\n')],
        `${base}.txt`,
        { type: 'text/plain' },
      )
      setSaved({ url: URL.createObjectURL(file), name: file.name, file, notes })
    }
    rec.start(1000)
    recorder.current = rec
    recStart.current = performance.now()
    takesRef.current = []
    setTakes([])
    setRecording(true)
  }

  const markTake = () => {
    const t = (performance.now() - recStart.current) / 1000
    takesRef.current = [...takesRef.current, t]
    setTakes(takesRef.current)
  }

  const stop = () => {
    setPlaying(false)
    if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop()
    recorder.current = null
    setRecording(false)
  }

  const share = async () => {
    if (!saved) return
    const files = [saved.file, saved.notes]
    const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean }
    if (nav.canShare?.({ files })) {
      try {
        await navigator.share({ files, title: item.title })
        return
      } catch {
        // cancelled
      }
    }
    for (const f of files) {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(f)
      a.download = f.name
      a.click()
    }
  }

  return (
    <div className="fixed inset-0 bg-black">
      {settings.camera && (
        <video
          ref={video}
          autoPlay
          muted
          playsInline
          className="absolute inset-0 h-full w-full object-cover"
          style={{ transform: 'scaleX(-1)', opacity: 0.45 }}
        />
      )}

      {/* text near the lens: top half of the screen */}
      <div
        ref={scroller}
        className="safe-top absolute inset-x-0 top-0 overflow-y-auto px-6"
        style={{ height: '58%', transform: settings.mirror ? 'scaleX(-1)' : undefined, scrollbarWidth: 'none' }}
        onClick={() => (playing ? setPlaying(false) : setPlaying(true))}
      >
        <div style={{ height: '18%' }} />
        {beats.map((beat, bi) => (
          <p key={bi} className="mb-8 font-semibold" style={{ fontSize: settings.fontSize, lineHeight: 1.28 }}>
            {beat.tokens.map((tok, ti) =>
              tok.type === 'mark' ? (
                <span
                  key={ti}
                  className="mx-1 inline-block rounded-full border border-(--color-mine) px-2 py-0.5 align-middle text-(--color-mine)"
                  style={{ fontSize: Math.max(12, settings.fontSize * 0.38), fontWeight: 500 }}
                >
                  {markLabel(tok.mark)}
                </span>
              ) : (
                <span key={ti} data-w={tok.index} style={{ opacity: tok.index <= pos ? 0.35 : 1, transition: 'opacity .2s' }}>
                  {tok.text}{' '}
                </span>
              ),
            )}
          </p>
        ))}
        <div style={{ height: '70%' }} />
      </div>

      {countdown > 0 && (
        <div className="absolute inset-0 grid place-items-center text-8xl font-bold text-white/90">{countdown}</div>
      )}

      {camError && <p className="absolute inset-x-4 top-[60%] rounded-xl bg-black/70 p-3 text-sm">{camError}</p>}

      {/* controls */}
      <div className="safe-bottom absolute inset-x-0 bottom-0 space-y-3 bg-gradient-to-t from-black via-black/80 to-transparent px-4 pt-10 pb-4">
        <div className="flex items-center justify-between text-sm">
          <button type="button" onClick={() => { stop(); onClose() }} className="whitespace-nowrap text-(--color-dim)">
            ← Queue
          </button>
          <span className="truncate px-3 text-(--color-dim)">{index + 1}/{scripts.length} · {item.title}</span>
          <button
            type="button"
            disabled={index + 1 >= scripts.length}
            onClick={() => { stop(); onIndex(index + 1) }}
            className="whitespace-nowrap text-(--color-dim) disabled:opacity-30"
          >
            Next →
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button type="button" onClick={() => update({ follow: settings.follow === 'voice' ? 'scroll' : 'voice' })} className="rounded-full border border-(--color-edge) px-3 py-1.5">
            {settings.follow === 'voice' ? 'Follows your voice' : 'Steady scroll'}
          </button>
          {settings.follow === 'scroll' && (
            <span className="flex items-center gap-1">
              <button type="button" onClick={() => update({ speed: Math.max(10, settings.speed - 6) })} className="rounded-full border border-(--color-edge) px-3 py-1.5">slower</button>
              <button type="button" onClick={() => update({ speed: Math.min(140, settings.speed + 6) })} className="rounded-full border border-(--color-edge) px-3 py-1.5">faster</button>
            </span>
          )}
          <button type="button" onClick={() => update({ fontSize: Math.max(20, settings.fontSize - 3) })} className="rounded-full border border-(--color-edge) px-3 py-1.5">A−</button>
          <button type="button" onClick={() => update({ fontSize: Math.min(64, settings.fontSize + 3) })} className="rounded-full border border-(--color-edge) px-3 py-1.5">A+</button>
          <button type="button" onClick={() => update({ mirror: !settings.mirror })} className="rounded-full border border-(--color-edge) px-3 py-1.5">
            {settings.mirror ? 'Mirrored' : 'Mirror'}
          </button>
          <button type="button" onClick={() => update({ camera: !settings.camera })} className="rounded-full border border-(--color-edge) px-3 py-1.5">
            {settings.camera ? 'Camera on' : 'Camera off'}
          </button>
        </div>

        <div className="flex items-center gap-3">
          {!playing && !recording && (
            <>
              <button type="button" onClick={() => start(true)} disabled={!settings.camera} className="flex-1 rounded-full bg-red-600 py-3 text-lg font-semibold text-white disabled:opacity-40">
                ● Record
              </button>
              <button type="button" onClick={() => start(false)} className="rounded-full border border-(--color-edge) px-5 py-3 text-lg">
                Practice
              </button>
            </>
          )}
          {(playing || recording) && (
            <>
              {recording && (
                <button type="button" onClick={markTake} className="flex-1 rounded-full bg-(--color-mine) py-3 text-lg font-semibold text-black">
                  ★ Good take {takes.length ? `(${takes.length})` : ''}
                </button>
              )}
              <button type="button" onClick={stop} className="flex-1 rounded-full border border-white py-3 text-lg font-semibold">
                ■ Stop
              </button>
            </>
          )}
        </div>

        {saved && !recording && (
          <div className="flex items-center gap-3 rounded-2xl bg-(--color-panel) p-3 text-sm">
            <span className="flex-1">Saved “{saved.name}”. Share it to Files → iCloud Drive → Alchemia → Raw and it edits itself.</span>
            <button type="button" onClick={() => void share()} className="rounded-full bg-(--color-mine) px-4 py-2 font-semibold text-black">
              Save
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
