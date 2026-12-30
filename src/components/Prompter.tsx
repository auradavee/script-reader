import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import {
  isPasted,
  loadPrompterSettings,
  loadQueue,
  markLabel,
  matchPosition,
  parseScript,
  pastedScript,
  savePrompterSettings,
  saveQueue,
  slug,
  type PrompterScript,
  type PrompterSettings,
} from '../lib/prompter'
import { renderFloat } from '../lib/float'
import { useWakeLock } from '../lib/useWakeLock'
import Icon from './Icon'
import Row from './Row'

/* ------------------------------------------------------------------------ */
/* Queue: the scripts Aura approved in Alchemia Studio                       */
/* ------------------------------------------------------------------------ */
export default function Prompter() {
  const [settings, setSettings] = useState<PrompterSettings>(loadPrompterSettings)
  const [scripts, setScripts] = useState<PrompterScript[]>(loadQueue)
  const [open, setOpen] = useState<number | null>(null)
  const [pasted, setPasted] = useState<string | null>(null) // null: the paste box is closed

  const keep = (list: PrompterScript[]) => {
    setScripts(list)
    saveQueue(list)
  }

  const update = useCallback((patch: Partial<PrompterSettings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch }
      savePrompterSettings(next)
      return next
    })
  }, [])

  if (open !== null) {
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

  if (pasted !== null) {
    return (
      <form
        className="safe-bottom flex min-h-0 flex-1 flex-col px-5"
        onSubmit={(e) => {
          e.preventDefault()
          if (!pasted.trim()) return
          keep([pastedScript(pasted), ...scripts])
          setPasted(null)
          setOpen(0)
        }}
      >
        <label htmlFor="paste" className="mb-2 text-base font-medium">
          Your script
        </label>
        <textarea id="paste" autoFocus value={pasted} onChange={(e) => setPasted(e.target.value)} className="field min-h-0 flex-1 resize-none leading-normal" />
        <p className="mt-2 text-sm leading-normal text-(--color-dim)">Leave an empty line between thoughts. Marks like [punch] show as small tags.</p>
        <div className="mt-4 flex gap-3">
          <button type="button" onClick={() => setPasted(null)} className="btn raised">
            Cancel
          </button>
          <button type="submit" disabled={!pasted.trim()} className="btn btn-main flex-1">
            Open script
          </button>
        </div>
      </form>
    )
  }

  return (
    <>
      <div className="flex-1 overflow-y-auto px-5 pt-2 pb-6">
        {scripts.length === 0 ? (
          <div className="mt-[14vh]">
            <h2 className="font-display text-2xl leading-tight">Nothing to film yet</h2>
            <p className="mt-2 max-w-[34ch] text-base leading-normal text-(--color-dim)">
              Paste a script here, or open one from Alchemia Studio on this device.
            </p>
          </div>
        ) : (
          <ul className="space-y-3">
            {scripts.map((s, i) => {
              const { words } = parseScript(s.script)
              return (
                <Row
                  key={s.id}
                  title={s.title}
                  detail={`${words.length} words, about ${Math.max(1, Math.round(words.length / 150))} min`}
                  onOpen={() => setOpen(i)}
                  onDelete={isPasted(s) ? () => keep(scripts.filter((x) => x.id !== s.id)) : undefined}
                />
              )
            })}
          </ul>
        )}
      </div>
      <div className="safe-bottom px-5 pt-3">
        <button type="button" onClick={() => setPasted('')} className={`btn w-full ${scripts.length ? 'raised' : 'btn-main'}`}>
          <Icon name="plus" /> Paste a script
        </button>
      </div>
    </>
  )
}

/** A line in the Adjust panel: what it is on the left, the control on the right. */
function Setting({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-4">
      <span className="text-base">{label}</span>
      <span className="flex items-center gap-2 tabular-nums">{children}</span>
    </div>
  )
}

function Step({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="raised grid size-11 place-items-center rounded-full text-lg font-medium">
      {children}
    </button>
  )
}

function OnOff({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onClick} className="flex min-h-11 items-center gap-3 text-(--color-dim)">
      {on ? 'On' : 'Off'}
      <span className={`flex h-8 w-13 rounded-full border border-[#83705f] p-0.5 ${on ? 'justify-end bg-(--color-dim)' : 'well'}`}>
        <span className={`size-6.5 rounded-full ${on ? 'bg-(--color-ink)' : 'bg-(--color-dim)'}`} />
      </span>
    </button>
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
  onaudiostart: (() => void) | null
  onspeechstart: (() => void) | null
}

/** Phones give the mic to one thing at a time: a running camera can leave Cue deaf, and listening can save a silent take. */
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
  const [hears, setHears] = useState(false) // lights the reading mark
  const [adjusting, setAdjusting] = useState(false)
  const [camInfo, setCamInfo] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const [ev, setEv] = useState(0) // brightness in stops, -1 (half) to +1 (double)
  const [zoom, setZoom] = useState<{ value: number; options: number[] } | null>(null)
  const evRef = useRef(0)
  const nativeExposure = useRef(false) // camera takes exposure itself (not iPhone Safari today)
  const viaCanvas = useRef<(() => void) | null>(null) // set while recording through the brightness canvas
  const drag = useRef<{ y: number; ev: number } | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const mark = useRef<SVGSVGElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const recStart = useRef(0)
  const posRef = useRef(-1)
  const takesRef = useRef<number[]>([])
  // what voice follow has heard: words this session, how many of those to forget, and a few kept from the session before
  const heardRef = useRef({ count: 0, forget: 0, carried: [] as string[] })
  const handScroll = useRef(0) // timer id while she is scrolling by hand

  const voice = settings.follow === 'voice'
  const micForVoice = voice && ONE_MIC // no camera then, so no recording either
  const camera = settings.film && !micForVoice
  // from the tap itself, countdown included: iOS only lets a tap start listening
  const listening = voice && (playing || countdown > 0)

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
    if (!camera) return
    let cancelled = false
    navigator.mediaDevices
      ?.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1080 }, height: { ideal: 1920 }, frameRate: { ideal: 30 } },
        // phone-call voice processing (echo/noise/gain) makes a voiceover sound thin and pumped
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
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
      setCamInfo('')
    }
  }, [camera])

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
    if (!listening) return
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
    r.continuous = !ONE_MIC // iPhones and iPads go deaf in one long session: use short ones, back to back
    r.interimResults = true
    r.lang = 'en-US'
    let alive = true
    let silentEnds = 0 // sessions in a row that heard nothing and closed at once
    let startedAt = 0
    let retry = 0
    let quiet = 0
    heardRef.current = { count: 0, forget: 0, carried: [] }
    let latest: string[] = []
    let micOn = false
    let speech = false
    const listen = () => {
      startedAt = performance.now()
      try {
        r.start()
      } catch {
        // already listening
      }
    }
    r.onaudiostart = () => (micOn = true)
    r.onspeechstart = () => (speech = true)
    const deaf = window.setTimeout(() => {
      const safari = window.matchMedia('(display-mode: standalone)').matches ? ' If it keeps happening, open Cue in Safari instead of from the Home Screen.' : ''
      setVoiceNote(
        (!micOn
          ? 'The microphone hasn’t started. If your device asks, tap Allow, then Stop and Start again.'
          : speech
            ? 'I can hear you, but no words are coming back. Check the internet, and that Dictation is on in Settings, General, Keyboard.'
            : 'The microphone is on, but I’m not getting any words. Close other apps using it, and check that Dictation is on in Settings, General, Keyboard.') + safari,
      )
      // a stuck session never ends by itself; ending it makes onend start a fresh one
      if (micOn) r.stop()
    }, 10000)
    r.onresult = (e) => {
      window.clearTimeout(deaf)
      setVoiceNote('')
      silentEnds = 0
      setHears(true)
      window.clearTimeout(quiet)
      quiet = window.setTimeout(() => setHears(false), 1500)
      const all: string[] = []
      for (let i = 0; i < e.results.length; i++) all.push(...e.results[i][0].transcript.split(/\s+/).filter(Boolean))
      const h = heardRef.current
      h.count = all.length
      latest = all.slice(h.forget)
      if (handScroll.current) return // her finger wins
      const at = matchPosition([...h.carried, ...latest], words, posRef.current)
      if (at === posRef.current) return
      posRef.current = at
      setPos(at)
      const el = scroller.current?.querySelector<HTMLElement>(`[data-w="${at}"]`)
      if (el && scroller.current && mark.current) {
        const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        const line = scroller.current.getBoundingClientRect().top - mark.current.getBoundingClientRect().top
        scroller.current.scrollTo({ top: el.offsetTop + line, behavior: still ? 'auto' : 'smooth' })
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
      const h = heardRef.current
      heardRef.current = { count: 0, forget: 0, carried: latest.length ? latest.slice(-8) : h.carried }
      latest = []
      silentEnds = performance.now() - startedAt < 1000 ? silentEnds + 1 : 0
      if (silentEnds >= 5) return giveUp('Listening keeps stopping.')
      retry = window.setTimeout(listen, silentEnds * 200)
    }
    listen()
    return () => {
      alive = false
      window.clearTimeout(deaf)
      window.clearTimeout(retry)
      window.clearTimeout(quiet)
      setHears(false)
      r.onresult = r.onerror = r.onend = r.onaudiostart = r.onspeechstart = null
      r.stop()
    }
  }, [listening, words, update])

  /** Scrolled by hand: the line at the reading mark is the next one, and what was said before no longer counts. */
  const movedByHand = () => {
    if (!voice || !mark.current || !scroller.current) return
    window.clearTimeout(handScroll.current)
    handScroll.current = window.setTimeout(() => (handScroll.current = 0), 300)
    const m = mark.current.getBoundingClientRect()
    const next = [...scroller.current.querySelectorAll('[data-w]')].findIndex((w) => w.getBoundingClientRect().bottom > m.top + m.height / 2)
    posRef.current = (next < 0 ? words.length : next) - 1
    setPos(posRef.current)
    heardRef.current.forget = heardRef.current.count
    heardRef.current.carried = []
  }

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
    setAdjusting(false)
    if (voice && posRef.current >= words.length - 5) {
      // finished last time: bring the first line back so there's something to read
      posRef.current = -1
      setPos(-1)
      scroller.current?.scrollTo({ top: 0 })
    }
    flushSync(() => setCountdown(3)) // now, not a moment later: iOS wants listening to start inside the tap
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

  const running = playing || recording || countdown > 0
  const readingLine = 'calc(env(safe-area-inset-top, 0px) + 84px)'

  return (
    <div className={`fixed inset-0 ${camera ? 'bg-black' : 'bg-(--color-ink)'}`}>
      {camera && (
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
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[62%] bg-gradient-to-b from-black/80 via-black/55 to-transparent" />
        </>
      )}

      {/* with the camera on, the words stay in the top half, near the lens */}
      <div className="absolute inset-x-0 top-0 mx-auto max-w-3xl" style={{ height: camera ? '58%' : running ? 'calc(100% - 110px)' : '66%', transform: settings.mirror ? 'scaleX(-1)' : undefined }}>
        <div
          ref={scroller}
          data-tap
          className={`absolute inset-0 overflow-y-auto pl-10 ${camera ? 'pr-14' : 'pr-6'}`}
          style={{ scrollbarWidth: 'none', maskImage: `linear-gradient(to bottom, transparent calc(env(safe-area-inset-top, 0px) + ${running ? 16 : 56}px), #000 calc(env(safe-area-inset-top, 0px) + 80px), #000 80%, transparent)` }}
          onTouchMove={movedByHand}
          onWheel={movedByHand}
          onScroll={() => handScroll.current && movedByHand()}
          onClick={() => flushSync(() => setPlaying(!playing))}
        >
          <div style={{ height: readingLine }} />
          {beats.map((beat, bi) => (
            <p key={bi} className="mb-8 font-semibold" style={{ fontSize: settings.fontSize, lineHeight: 1.28 }}>
              {beat.tokens.map((tok, ti) =>
                tok.type === 'mark' ? (
                  <span
                    key={ti}
                    className="mr-2 inline-block rounded-md bg-(--color-raised) px-2 align-middle font-normal text-(--color-dim)"
                    style={{ fontSize: Math.max(12, settings.fontSize * 0.38) }}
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
          <div className="h-svh" />
        </div>
        <svg
          ref={mark}
          aria-hidden
          data-lit={playing && (!voice || hears)}
          className="reading-mark pointer-events-none absolute left-3"
          style={{ top: readingLine, height: settings.fontSize * 1.28 }}
          width="16"
          viewBox="0 0 16 20"
          fill="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        >
          <path d="M2 2l12 8-12 8z" />
        </svg>
      </div>

      {!running && (
        <header className="safe-top absolute inset-x-0 top-0 mx-auto max-w-3xl px-4">
          <div className="flex items-center justify-between gap-3 pt-2">
            <button type="button" onClick={() => okToDiscard() && onClose()} className="btn-text pr-2">
              <Icon name="back" /> Scripts
            </button>
            {index + 1 < scripts.length && (
              <button type="button" onClick={() => okToDiscard() && onIndex(index + 1)} className="btn-text pl-2">
                Next script <Icon name="next" />
              </button>
            )}
          </div>
        </header>
      )}

      {recording && (
        <div
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-full bg-(--color-rec) px-4 py-1 text-base font-semibold tabular-nums text-white"
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 8px)' }}
        >
          Rec {Math.floor(elapsed / 60)}:{String(Math.floor(elapsed % 60)).padStart(2, '0')}
        </div>
      )}

      {/* brightness: drag the sun up or down, double-tap to reset. Locked mid-take if it can't reach the file. */}
      {camera && (nativeExposure.current || !recording || viaCanvas.current) && (
        <div
          className="absolute right-0 top-[20%] h-[34%] w-14 touch-none select-none"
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
          <div className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 text-center text-2xl" style={{ top: `${50 - ev * 45}%` }}>
            ☀&#xFE0E;{ev !== 0 && <div className="text-xs font-semibold tabular-nums">{ev > 0 ? '+' : ''}{ev.toFixed(1)}</div>}
          </div>
        </div>
      )}

      {countdown > 0 && (
        <div className="absolute inset-0 grid place-items-center bg-black/45 font-display text-9xl tabular-nums">{countdown}</div>
      )}

      {/* controls: before a take you choose, during one you only stop */}
      <div className={`safe-bottom absolute inset-x-0 bottom-0 pt-10 ${camera ? 'bg-gradient-to-t from-black via-black/80 to-transparent' : ''}`}>
        <div className="mx-auto max-w-3xl space-y-3 px-4">
          {camera && camError && <p className="raised rounded-2xl p-4 text-base leading-normal">{camError}</p>}
          {voiceNote && (
            <p role="status" className="raised rounded-2xl p-4 text-base leading-normal">
              {voiceNote}
            </p>
          )}

          {floatProgress !== null && (
            <div className="raised flex items-center gap-3 rounded-2xl p-4 text-base">
              <span className="flex-1 leading-normal">
                Making the floating script, {Math.round(floatProgress * 100)}%. It plays through once at your scroll speed, so keep Cue open.
              </span>
              <button type="button" onClick={() => floatAbort.current?.abort()} className="btn-text">
                Cancel
              </button>
            </div>
          )}

          {floatReady && floatProgress === null && !running && (
            <div className="raised flex items-center gap-3 rounded-2xl p-4 text-base">
              <video ref={floatEl} src={floatVid.url} playsInline muted preload="auto" className="h-14 rounded-lg" />
              <span className="flex-1 leading-normal">Tap Float, open Camera, drag the window under the lens, then tap play on it and record.</span>
              <button type="button" onClick={startFloat} className="btn well">
                Float
              </button>
            </div>
          )}

          {saved && !recording && (
            <div className="raised space-y-4 rounded-3xl p-5">
              <div>
                <h2 className="font-display text-2xl leading-tight">{saved.shared ? 'Take saved' : 'Save this take'}</h2>
                <p className="mt-2 text-base leading-normal text-(--color-dim)">
                  {saved.shared ? saved.name : 'It’s only in Cue until you do. In Files, choose iCloud Drive, Alchemia, Raw and it edits itself.'}
                </p>
              </div>
              <div className="flex gap-3">
                <button type="button" onClick={() => void share(true)} className={`btn flex-1 ${saved.shared ? 'well' : 'btn-main'}`}>
                  Save to Alchemia
                </button>
                <button type="button" onClick={() => void share(false)} className="btn well">
                  Photos
                </button>
              </div>
            </div>
          )}

          {!running && !saved && (
            <div className="flex items-center gap-2">
              <div role="group" aria-label="How the script moves" className="seg flex-1">
                <button type="button" aria-pressed={voice} onClick={() => { setVoiceNote(''); update({ follow: 'voice' }) }}>
                  Follow my voice
                </button>
                <button type="button" aria-pressed={!voice} onClick={() => { setVoiceNote(''); update({ follow: 'scroll' }) }}>
                  Steady scroll
                </button>
              </div>
              <button type="button" aria-label="Adjust" aria-expanded={adjusting} onClick={() => setAdjusting(!adjusting)} className={`grid size-13 shrink-0 place-items-center rounded-full ${adjusting ? 'well' : 'raised'}`}>
                <Icon name="adjust" />
              </button>
            </div>
          )}

          {!running && !saved && adjusting && (
            <div className="rounded-3xl bg-(--color-panel) px-5 py-3">
              <Setting label="Text size">
                <Step label="Smaller text" onClick={() => update({ fontSize: Math.max(20, settings.fontSize - 3) })}>−</Step>
                <span className="w-8 text-center">{settings.fontSize}</span>
                <Step label="Bigger text" onClick={() => update({ fontSize: Math.min(64, settings.fontSize + 3) })}>+</Step>
              </Setting>
              {!voice && (
                <Setting label="Scroll speed">
                  <Step label="Slower" onClick={() => update({ speed: Math.max(10, settings.speed - 6) })}>−</Step>
                  <span className="w-8 text-center">{settings.speed}</span>
                  <Step label="Faster" onClick={() => update({ speed: Math.min(140, settings.speed + 6) })}>+</Step>
                </Setting>
              )}
              <Setting label="Film on this device">
                {camera && camInfo && <span className="text-sm text-(--color-dim)">{camInfo}</span>}
                <OnOff label="Film on this device" on={settings.film} onClick={() => update({ film: !settings.film })} />
              </Setting>
              {camera && zoom && (
                <Setting label="Zoom">
                  <button type="button" onClick={cycleZoom} className="btn raised">{+zoom.value.toFixed(1)}×</button>
                </Setting>
              )}
              <Setting label="Flip text for mirror glass">
                <OnOff label="Flip text for mirror glass" on={settings.mirror} onClick={() => update({ mirror: !settings.mirror })} />
              </Setting>
              {settings.film && !voice && floatProgress === null && (
                <Setting label="Float over the Camera app">
                  <button type="button" onClick={() => { setAdjusting(false); void makeFloat() }} className="btn raised">
                    {floatReady ? 'Remake' : 'Make'}
                  </button>
                </Setting>
              )}
            </div>
          )}

          {settings.film && micForVoice && !running && !adjusting && (
            <p className="text-sm leading-normal text-(--color-dim)">To film on this device, use steady scroll. Cue can’t hear you and record at the same time here.</p>
          )}

          {!running && (
            <div className="flex items-center gap-3">
              {camera && (
                <button type="button" disabled={!camInfo} onClick={() => start(true)} className={`btn flex-1 ${saved && !saved.shared ? 'well' : 'btn-rec'}`}>
                  {saved ? 'Record again' : 'Record'}
                </button>
              )}
              <button type="button" onClick={() => start(false)} className={`btn ${camera ? 'raised' : 'btn-main flex-1'}`}>
                {camera ? 'Practice' : 'Start'}
              </button>
            </div>
          )}

          {recording && !playing && <p className="text-center text-base text-(--color-dim)">Paused, still recording. Tap the words to go on.</p>}

          {(playing || recording) && (
            <div className="flex items-center gap-3">
              {!voice && playing && !recording && (
                <>
                  <Step label="Slower" onClick={() => update({ speed: Math.max(10, settings.speed - 6) })}>−</Step>
                  <span className="text-sm text-(--color-dim)">Speed</span>
                  <Step label="Faster" onClick={() => update({ speed: Math.min(140, settings.speed + 6) })}>+</Step>
                </>
              )}
              {recording && (
                <button type="button" onClick={markTake} className="btn btn-main flex-1 tabular-nums">
                  Good take{takes.length ? ` (${takes.length})` : ''}
                </button>
              )}
              <button type="button" onClick={stop} className="btn raised flex-1">
                Stop
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
