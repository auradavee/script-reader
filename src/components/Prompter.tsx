import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  loadPrompterSettings,
  loadQueue,
  markLabel,
  matchPosition,
  parseScript,
  savePrompterSettings,
  slug,
  type PrompterScript,
  type PrompterSettings,
} from '../lib/prompter'
import { renderFloat } from '../lib/float'
import { useWakeLock } from '../lib/useWakeLock'

interface Props {
  onBack: () => void
}

/* ------------------------------------------------------------------------ */
/* Queue: the scripts Aura approved in Alchemia Studio                       */
/* ------------------------------------------------------------------------ */
export default function Prompter({ onBack }: Props) {
  const [settings, setSettings] = useState<PrompterSettings>(loadPrompterSettings)
  const [scripts, setScripts] = useState<PrompterScript[] | null>(loadQueue)
  const [open, setOpen] = useState<number | null>(null)
  const [pasted, setPasted] = useState('')

  const update = useCallback((patch: Partial<PrompterSettings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch }
      savePrompterSettings(next)
      return next
    })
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
      </header>

      <div className="flex-1 overflow-y-auto px-5 pb-8">
        {scripts?.length === 0 && (
          <p className="mb-4 rounded-xl border border-(--color-edge) bg-(--color-panel) p-3 text-sm text-(--color-dim)">
            No scripts yet. In Alchemia Studio, tap “Film in Cue” on the production line, or paste a script below.
          </p>
        )}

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
  onerror: ((e: { error: string }) => void) | null
}

/** Phones give the mic to one thing at a time: listening while recording can save a silent take. */
const ONE_MIC = /iPhone|iPad|Android/.test(navigator.userAgent) || (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1)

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
  const [saved, setSaved] = useState<{ url: string; name: string; file: File; notes: File; shared: boolean } | null>(null)
  const [camError, setCamError] = useState('')
  const [voiceNote, setVoiceNote] = useState('')
  const [camInfo, setCamInfo] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const [ev, setEv] = useState(0) // brightness in stops, -1 (half) to +1 (double)
  const [zoom, setZoom] = useState<{ value: number; options: number[] } | null>(null)
  const evRef = useRef(0)
  const nativeExposure = useRef(false) // camera takes exposure itself (not iPhone Safari today)
  const viaCanvas = useRef<(() => void) | null>(null) // set while recording through the brightness canvas
  const drag = useRef<{ y: number; ev: number } | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const recStart = useRef(0)
  const posRef = useRef(-1)
  const takesRef = useRef<number[]>([])

  const voice = settings.follow === 'voice'
  const micForVoice = voice && ONE_MIC // the camera then runs without sound, so it can't record

  useWakeLock(true)

  // Float: the script as a scrolling video for Picture-in-Picture over the Camera app
  const [floatVid, setFloatVid] = useState<{ key: string; url: string } | null>(null)
  const [floatProgress, setFloatProgress] = useState<number | null>(null)
  const floatAbort = useRef<AbortController | null>(null)
  const floatEl = useRef<HTMLVideoElement>(null)
  const floatKey = `${item.id}|${item.script.length}|${settings.speed}|${settings.fontSize}`
  const floatReady = floatVid?.key === floatKey

  const makeFloat = async () => {
    if (!okToDiscard()) return
    stop()
    const ac = new AbortController()
    floatAbort.current = ac
    setFloatProgress(0)
    try {
      const blob = await renderFloat(item.script, settings.speed, settings.fontSize, setFloatProgress, ac.signal)
      if (floatVid) URL.revokeObjectURL(floatVid.url)
      setFloatVid({ key: floatKey, url: URL.createObjectURL(blob) })
    } catch (e) {
      if (!ac.signal.aborted) setCamError(e instanceof Error ? e.message : String(e))
    } finally {
      setFloatProgress(null)
      floatAbort.current = null
    }
  }

  // needs the tap itself (iOS refuses PiP outside a user gesture), so it's a second button
  const startFloat = () => {
    const v = floatEl.current as (HTMLVideoElement & { webkitSetPresentationMode?: (m: string) => void }) | null
    if (!v) return
    v.currentTime = 0
    v.pause()
    if (v.requestPictureInPicture) void v.requestPictureInPicture().catch(() => v.webkitSetPresentationMode?.('picture-in-picture'))
    else v.webkitSetPresentationMode?.('picture-in-picture')
  }

  useEffect(() => () => floatAbort.current?.abort(), [])

  // camera
  useEffect(() => {
    if (!settings.camera) return
    let cancelled = false
    navigator.mediaDevices
      ?.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1080 }, height: { ideal: 1920 }, frameRate: { ideal: 30 } },
        // phone-call voice processing (echo/noise/gain) makes a voiceover sound thin and pumped
        audio: micForVoice ? false : { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop())
        stream.current = s
        if (video.current) video.current.srcObject = s
        const track = s.getVideoTracks()[0]
        const caps = (track?.getCapabilities?.() ?? {}) as { zoom?: { min: number; max: number }; exposureCompensation?: unknown }
        nativeExposure.current = !!caps.exposureCompensation
        const z = caps.zoom
        if (z && z.max > z.min) {
          // start at the widest the camera allows, like the 0.5 button
          const options = [...new Set([z.min, 1, 2].filter((v) => v >= z.min && v <= z.max))]
          setZoom({ value: options[0], options })
          applyTrack({ zoom: options[0] })
        }
        const st = track?.getSettings()
        if (st?.width) setCamInfo(`${st.width}×${st.height}${st.frameRate ? ` · ${Math.round(st.frameRate)}fps` : ''}`)
      })
      .catch(() => setCamError('Camera or microphone not allowed. Turn it on in Settings > Safari > Camera.'))
    return () => {
      cancelled = true
      stream.current?.getTracks().forEach((t) => t.stop())
      stream.current = null
    }
  }, [settings.camera, micForVoice])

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
    if (!playing || !voice) return
    const giveUp = (why: string) => {
      setVoiceNote(`${why} Using steady scroll for now.`)
      update({ follow: 'scroll' })
    }
    const r = makeRecognizer()
    if (!r) {
      giveUp('This browser can’t listen. Use Safari on iPhone or iPad, or Chrome.')
      return
    }
    setVoiceNote('')
    r.continuous = true
    r.interimResults = true
    r.lang = 'en-US'
    let alive = true
    let silentEnds = 0 // sessions in a row that heard nothing and closed at once
    let startedAt = 0
    let retry = 0
    const listen = () => {
      startedAt = performance.now()
      try {
        r.start()
      } catch {
        // already listening
      }
    }
    const deaf = window.setTimeout(() => setVoiceNote('I can’t hear you yet. Check that nothing else is using the microphone.'), 8000)
    r.onresult = (e) => {
      window.clearTimeout(deaf)
      setVoiceNote('')
      silentEnds = 0
      const heard: string[] = []
      for (let i = e.results.length - 1; i >= 0 && heard.length < 12; i--) heard.unshift(...e.results[i][0].transcript.trim().split(/\s+/))
      const at = matchPosition(heard, words, posRef.current)
      if (at === posRef.current) return
      posRef.current = at
      setPos(at)
      const el = scroller.current?.querySelector<HTMLElement>(`[data-w="${at}"]`)
      if (el && scroller.current) {
        scroller.current.scrollTo({ top: el.offsetTop - scroller.current.clientHeight * 0.22, behavior: 'smooth' })
      }
    }
    r.onerror = ({ error }) => {
      if (error === 'not-allowed') giveUp('Cue isn’t allowed to listen. Allow the microphone and speech recognition for this site.')
      else if (error === 'service-not-allowed') giveUp('Listening is blocked here. Turn on Dictation or Siri, or open Cue in Safari instead of from the Home Screen.')
      else if (error === 'audio-capture') giveUp('No microphone available.')
      else if (error === 'network') giveUp('Listening needs the internet.')
      // no-speech and aborted just mean a pause: onend starts it again
    }
    r.onend = () => {
      if (!alive) return
      silentEnds = performance.now() - startedAt < 1000 ? silentEnds + 1 : 0
      if (silentEnds >= 5) return giveUp('Listening keeps stopping.')
      retry = window.setTimeout(listen, silentEnds * 200)
    }
    listen()
    return () => {
      alive = false
      window.clearTimeout(deaf)
      window.clearTimeout(retry)
      r.onresult = r.onerror = r.onend = null
      r.stop()
    }
  }, [playing, voice, words, update])

  // recording timer
  useEffect(() => {
    if (!recording) return
    const id = window.setInterval(() => setElapsed((performance.now() - recStart.current) / 1000), 250)
    return () => window.clearInterval(id)
  }, [recording])

  const applyTrack = (c: Record<string, number>) => {
    void stream.current?.getVideoTracks()[0]?.applyConstraints({ advanced: [c as MediaTrackConstraintSet] }).catch(() => {})
  }

  const cycleZoom = () => {
    if (!zoom) return
    const value = zoom.options[(zoom.options.indexOf(zoom.value) + 1) % zoom.options.length]
    setZoom({ ...zoom, value })
    applyTrack({ zoom: value })
  }

  const setExposure = (v: number) => {
    const next = Math.max(-1, Math.min(1, Math.round(v * 10) / 10))
    evRef.current = next
    setEv(next)
    if (nativeExposure.current) applyTrack({ exposureCompensation: next })
  }

  /** Brightness the camera can't do itself gets baked in: redraw each frame at the chosen gain. */
  const brightnessStream = (s: MediaStream): MediaStream | null => {
    const v = video.current
    const c = document.createElement('canvas')
    const ctx = c.getContext('2d')
    if (!v?.videoWidth || !ctx || typeof c.captureStream !== 'function') return null
    c.width = v.videoWidth
    c.height = v.videoHeight
    let raf = 0
    const draw = () => {
      const g = 2 ** evRef.current
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
      ctx.drawImage(v, 0, 0, c.width, c.height)
      if (g < 1) {
        // black at (1-g) over the frame = frame × g
        ctx.globalAlpha = 1 - g
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, c.width, c.height)
      } else if (g > 1) {
        // the frame added onto itself at (g-1) = frame × g
        ctx.globalCompositeOperation = 'lighter'
        ctx.globalAlpha = g - 1
        ctx.drawImage(v, 0, 0, c.width, c.height)
      }
      raf = requestAnimationFrame(draw)
    }
    draw()
    const out = c.captureStream(30)
    viaCanvas.current = () => {
      cancelAnimationFrame(raf)
      out.getTracks().forEach((t) => t.stop())
    }
    return new MediaStream([...out.getVideoTracks(), ...s.getAudioTracks()])
  }

  const okToDiscard = () => !saved || saved.shared || window.confirm('This take isn’t saved yet. Throw it away?')

  const start = (withRecording: boolean) => {
    if (!okToDiscard()) return
    setSaved(null)
    setVoiceNote('')
    if (voice && posRef.current >= words.length - 5) {
      // finished last time: bring the first line back so there's something to read
      posRef.current = -1
      setPos(-1)
      scroller.current?.scrollTo({ top: 0 })
    }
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
    const cam = stream.current
    if (!cam) return
    const s = (!nativeExposure.current && evRef.current !== 0 && brightnessStream(cam)) || cam
    const type = ['video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t))
    // Safari's default bitrate is low; ~16 Mbps is what the iPhone camera uses for 1080p30 H.264
    const rec = new MediaRecorder(s, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 16_000_000, audioBitsPerSecond: 192_000 })
    chunks.current = []
    rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data)
    rec.onstop = () => {
      viaCanvas.current?.()
      viaCanvas.current = null
      const mime = rec.mimeType || 'video/mp4'
      const ext = mime.includes('mp4') ? 'mp4' : 'webm'
      const base = slug(item.title) + (item.mood ? `__${item.mood}` : '')
      const file = new File(chunks.current, `${base}.${ext}`, { type: mime })
      const notes = new File(
        [item.script + (takesRef.current.length ? `\n\n# good takes at: ${takesRef.current.map((t) => t.toFixed(1) + 's').join(', ')}\n` : '\n')],
        `${base}.txt`,
        { type: 'text/plain' },
      )
      setSaved({ url: URL.createObjectURL(file), name: file.name, file, notes, shared: false })
    }
    rec.start(1000)
    recorder.current = rec
    recStart.current = performance.now()
    setElapsed(0)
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

  /** With the notes file iOS offers Save to Files (Alchemia → Raw); video alone offers Save Video (Photos). */
  const share = async (withNotes: boolean) => {
    if (!saved) return
    const files = withNotes ? [saved.file, saved.notes] : [saved.file]
    const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean }
    if (nav.canShare?.({ files })) {
      try {
        await navigator.share({ files, title: item.title })
        setSaved({ ...saved, shared: true })
      } catch {
        // cancelled: still unsaved
      }
      return
    }
    setSaved({ ...saved, shared: true })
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
        <>
          {/* contain, not cover: the preview shows exactly the frame being recorded */}
          <video
            ref={video}
            autoPlay
            muted
            playsInline
            className="absolute inset-0 h-full w-full object-contain"
            style={{ transform: 'scaleX(-1)', filter: !nativeExposure.current && ev ? `brightness(${2 ** ev})` : undefined }}
          />
          {/* shade behind the words only, so the picture stays true for judging brightness */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[62%] bg-gradient-to-b from-black/75 via-black/45 to-transparent" />
        </>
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

      {recording && (
        <div
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-full bg-red-600 px-3 py-1 text-sm font-semibold tabular-nums text-white"
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 6px)' }}
        >
          ● {Math.floor(elapsed / 60)}:{String(Math.floor(elapsed % 60)).padStart(2, '0')}
        </div>
      )}

      {/* brightness: drag the sun up or down, double-tap to reset. Locked mid-take if it can't reach the file. */}
      {settings.camera && (nativeExposure.current || !recording || viaCanvas.current) && (
        <div
          className="absolute right-0 top-[20%] h-[40%] w-14 touch-none select-none"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { y: e.clientY, ev }
          }}
          onPointerMove={(e) => drag.current && setExposure(drag.current.ev + (drag.current.y - e.clientY) / 160)}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onDoubleClick={() => setExposure(0)}
          aria-label="Brightness: drag up to brighten, down to darken"
        >
          <div className="absolute inset-y-0 left-1/2 w-px bg-white/40" />
          <div
            className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 text-center text-2xl text-yellow-300"
            style={{ top: `${50 - ev * 45}%` }}
          >
            ☀{ev !== 0 && <div className="text-xs font-semibold">{ev > 0 ? '+' : ''}{ev.toFixed(1)}</div>}
          </div>
        </div>
      )}

      {countdown > 0 && (
        <div className="absolute inset-0 grid place-items-center text-8xl font-bold text-white/90">{countdown}</div>
      )}

      {camError && <p className="absolute inset-x-4 top-[60%] rounded-xl bg-black/70 p-3 text-sm">{camError}</p>}

      {voiceNote && <p role="status" className="absolute inset-x-4 top-[52%] rounded-xl bg-black/80 p-3 text-sm">{voiceNote}</p>}

      {/* controls */}
      <div className="safe-bottom absolute inset-x-0 bottom-0 space-y-3 bg-gradient-to-t from-black via-black/80 to-transparent px-4 pt-10 pb-4">
        <div className="flex items-center justify-between text-sm">
          <button type="button" onClick={() => { if (okToDiscard()) { stop(); onClose() } }} className="whitespace-nowrap text-(--color-dim)">
            ← Queue
          </button>
          <span className="truncate px-3 text-(--color-dim)">{index + 1}/{scripts.length} · {item.title}</span>
          <button
            type="button"
            disabled={index + 1 >= scripts.length}
            onClick={() => { if (okToDiscard()) { stop(); onIndex(index + 1) } }}
            className="whitespace-nowrap text-(--color-dim) disabled:opacity-30"
          >
            Next →
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button
            type="button"
            aria-pressed={voice}
            disabled={recording}
            onClick={() => { setVoiceNote(''); update({ follow: voice ? 'scroll' : 'voice' }) }}
            className={`rounded-full border px-3 py-1.5 disabled:opacity-40 ${voice ? 'border-(--color-mine) bg-(--color-mine) font-semibold text-black' : 'border-(--color-edge)'}`}
          >
            {voice ? 'Follow my voice: on' : 'Follow my voice: off'}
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
          {settings.camera && zoom && (
            <button type="button" onClick={cycleZoom} className="rounded-full border border-(--color-edge) px-3 py-1.5 tabular-nums">
              {+zoom.value.toFixed(1)}×
            </button>
          )}
          {!recording && !playing && floatProgress === null && (
            <button type="button" onClick={() => void makeFloat()} className="rounded-full border border-(--color-edge) px-3 py-1.5">
              {floatReady ? 'Remake float' : 'Float over Camera'}
            </button>
          )}
          {settings.camera && camInfo && <span className="text-xs text-(--color-dim)">{camInfo}</span>}
        </div>

        {micForVoice && !playing && (
          <p className="text-sm text-(--color-dim)">
            Cue uses the microphone to follow you, so film with another device. To record here, turn Follow my voice off.
          </p>
        )}

        <div className="flex items-center gap-3">
          {!playing && !recording && (
            <>
              <button type="button" onClick={() => start(true)} disabled={!settings.camera || micForVoice} className="flex-1 rounded-full bg-red-600 py-3 text-lg font-semibold text-white disabled:opacity-40">
                ● Record
              </button>
              <button type="button" onClick={() => start(false)} className="rounded-full border border-(--color-edge) px-5 py-3 text-lg">
                {micForVoice ? 'Start' : 'Practice'}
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

        {floatProgress !== null && (
          <div className="flex items-center gap-3 rounded-2xl bg-(--color-panel) p-3 text-sm">
            <span className="flex-1">
              Making the float video… {Math.round(floatProgress * 100)}%. It plays through once at your scroll speed, so keep Cue open.
            </span>
            <button type="button" onClick={() => floatAbort.current?.abort()} className="rounded-full border border-(--color-edge) px-3 py-1.5">
              Cancel
            </button>
          </div>
        )}

        {floatReady && floatProgress === null && (
          <div className="flex items-center gap-3 rounded-2xl bg-(--color-panel) p-3 text-sm">
            <video ref={floatEl} src={floatVid.url} playsInline muted preload="auto" className="h-14 rounded-lg" />
            <span className="flex-1">
              Tap Float, swipe home, open Camera. Drag the window up under the lens, tap ▶ on it, then record.
            </span>
            <button type="button" onClick={startFloat} className="rounded-full bg-(--color-mine) px-4 py-2 font-semibold text-black">
              Float
            </button>
          </div>
        )}

        {saved && !recording && (
          <div className="space-y-2 rounded-2xl bg-(--color-panel) p-3 text-sm">
            <p>
              {saved.shared
                ? `“${saved.name}” saved.`
                : 'This take is only held in Cue until you save it. Save to Alchemia → Files → iCloud Drive → Alchemia → Raw and it edits itself.'}
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => void share(true)} className="flex-1 rounded-full bg-(--color-mine) px-4 py-2 font-semibold text-black">
                Save to Alchemia
              </button>
              <button type="button" onClick={() => void share(false)} className="rounded-full border border-(--color-edge) px-4 py-2">
                Photos
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
