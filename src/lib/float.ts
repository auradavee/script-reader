/**
 * Float mode: iPhone Picture-in-Picture only floats videos, so the script is
 * rendered into a video of the words scrolling, to play over the Camera app.
 */
import { parseScript } from './prompter'

const W = 1280
const H = 720
const FONT = 84
const LINE = FONT * 1.25
const LEAD = 3 // seconds of countdown before the words move
const READ_LINE = H * 0.3 // where the current line sits, near the top for the lens

/** Wrap the script (edit marks dropped) into lines with their y offset from the first line. */
function layout(ctx: CanvasRenderingContext2D, script: string): { lines: { text: string; y: number }[]; height: number } {
  const lines: { text: string; y: number }[] = []
  let y = 0
  for (const beat of parseScript(script).beats) {
    const words = beat.tokens.flatMap((t) => (t.type === 'word' ? [t.text] : []))
    let line = ''
    for (const w of words) {
      const next = line ? `${line} ${w}` : w
      if (line && ctx.measureText(next).width > W - 120) {
        lines.push({ text: line, y })
        y += LINE
        line = w
      } else line = next
    }
    if (line) {
      lines.push({ text: line, y })
      y += LINE * 1.6 // gap between beats
    }
  }
  return { lines, height: y }
}

/**
 * Plays the scroll in real time and records it, so it takes as long as the
 * script does. `speed` is Cue's on-screen px/s at `fontSize`, scaled up so the
 * pace matches what she practised with.
 */
export function renderFloat(
  script: string,
  speed: number,
  fontSize: number,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
): Promise<Blob> {
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')
  if (!ctx || typeof c.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
    return Promise.reject(new Error('This browser can’t make the float video.'))
  }
  ctx.font = `600 ${FONT}px -apple-system, system-ui, sans-serif`
  const { lines, height } = layout(ctx, script)
  const pxPerSec = speed * (FONT / fontSize)
  const duration = LEAD + height / pxPerSec + 1.5

  const out = c.captureStream(30)
  const type = ['video/mp4', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t))
  const rec = new MediaRecorder(out, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 4_000_000 })
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)

  return new Promise((resolve, reject) => {
    let raf = 0
    const t0 = performance.now()
    const finish = (err?: Error) => {
      cancelAnimationFrame(raf)
      if (rec.state === 'inactive') return
      rec.onstop = () => {
        out.getTracks().forEach((t) => t.stop())
        if (err) reject(err)
        else resolve(new Blob(chunks, { type: rec.mimeType || type || 'video/mp4' }))
      }
      rec.stop()
    }
    signal.addEventListener('abort', () => finish(new Error('cancelled')), { once: true })

    const draw = () => {
      const t = (performance.now() - t0) / 1000
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, W, H)
      ctx.fillStyle = '#fff'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      if (t < LEAD) ctx.fillText(String(Math.ceil(LEAD - t)), W - 70, 70) // countdown in the corner
      const shift = READ_LINE + LINE - Math.max(0, t - LEAD) * pxPerSec
      for (const l of lines) {
        const y = shift + l.y
        if (y < -LINE || y > H + LINE) continue
        if (t < LEAD) ctx.globalAlpha = 0.35
        ctx.fillText(l.text, W / 2, y)
        ctx.globalAlpha = 1
      }
      onProgress(Math.min(1, t / duration))
      if (t >= duration) return finish()
      raf = requestAnimationFrame(draw)
    }
    rec.start(1000)
    draw()
  })
}
