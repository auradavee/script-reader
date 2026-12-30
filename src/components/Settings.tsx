import type { Script } from '../types'
import type { AppSettings, PlayMode } from '../lib/settings'
import { prime, speak, cancel as cancelSpeech } from '../lib/speech'

interface Props {
  script: Script
  settings: AppSettings
  voices: SpeechSynthesisVoice[]
  onChangeSettings: (patch: Partial<AppSettings>) => void
  onChangeRole: (role: string | null) => void
  onClose: () => void
}

const MODES: Array<{ id: PlayMode; title: string; blurb: string }> = [
  {
    id: 'rehearse',
    title: 'Rehearse with me',
    blurb: 'Reads the other parts, stops at yours, waits for a tap.',
  },
  {
    id: 'read',
    title: 'Read it all',
    blurb: 'Reads every line straight through, including yours.',
  },
]

export default function Settings({
  script,
  settings,
  voices,
  onChangeSettings,
  onChangeRole,
  onClose,
}: Props) {
  const previewVoice = (voiceURI: string) => {
    cancelSpeech()
    prime()
    void speak('This is how the lines will sound.', { voiceURI, rate: settings.rate })
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-(--color-ink)">
      <header className="safe-top mx-auto flex w-full max-w-2xl items-center justify-between px-5">
        <h2 className="py-4 font-display text-3xl leading-none">Setup</h2>
        <button
          type="button"
          onClick={() => {
            cancelSpeech()
            onClose()
          }}
          className="btn raised"
        >
          Done
        </button>
      </header>

      <div className="safe-bottom mx-auto w-full max-w-2xl flex-1 overflow-y-auto px-5 pt-4">
        <section className="mb-12">
          <h3 className="mb-3 font-display text-xl leading-tight">How to run it</h3>
          <div className="space-y-3">
            {MODES.map((mode) => (
              <button
                key={mode.id}
                type="button"
                aria-pressed={settings.mode === mode.id}
                onClick={() => onChangeSettings({ mode: mode.id })}
                className={`w-full rounded-2xl border px-4 py-4 text-left ${
                  settings.mode === mode.id
                    ? 'border-(--color-mine) well'
                    : 'border-transparent raised'
                }`}
              >
                <div className="text-base font-semibold">{mode.title}</div>
                <div className="mt-1 text-sm text-(--color-dim)">{mode.blurb}</div>
              </button>
            ))}
          </div>
        </section>

        {settings.mode === 'rehearse' && (
          <section className="mb-12">
            <h3 className="mb-3 font-display text-xl leading-tight">When your line is done</h3>
            <div className="mb-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={settings.advance === 'manual'}
                onClick={() => onChangeSettings({ advance: 'manual' })}
                className={`rounded-xl border px-3 py-4 text-sm font-semibold ${
                  settings.advance === 'manual'
                    ? 'border-(--color-mine) well'
                    : 'border-transparent raised'
                }`}
              >
                I tap when done
              </button>
              <button
                type="button"
                aria-pressed={settings.advance === 'timed'}
                onClick={() => onChangeSettings({ advance: 'timed' })}
                className={`rounded-xl border px-3 py-4 text-sm font-semibold ${
                  settings.advance === 'timed'
                    ? 'border-(--color-mine) well'
                    : 'border-transparent raised'
                }`}
              >
                Time it for me
              </button>
            </div>
            {settings.advance === 'timed' && (
              <>
                <input
                  type="range"
                  aria-label="Words per minute"
                  min={70}
                  max={220}
                  step={5}
                  value={settings.wpm}
                  onChange={(e) => onChangeSettings({ wpm: Number(e.target.value) })}
                  className="w-full accent-(--color-mine)"
                />
                <div className="mt-1 text-sm text-(--color-dim)">
                  {settings.wpm} words per minute. Lower it if it cuts you off. Tap the
                  script to move on early, or Hold to freeze the timer.
                </div>
              </>
            )}
          </section>
        )}

        <section className="mb-12">
          <h3 className="mb-3 font-display text-xl leading-tight">Your part</h3>
          {script.characters.length === 0 ? (
            <p className="text-sm text-(--color-dim)">
              No characters were detected in this script.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onChangeRole(null)}
                className={`rounded-full border px-4 py-3 text-sm font-semibold ${
                  script.myRole === null
                    ? 'border-(--color-mine) well'
                    : 'border-transparent raised'
                }`}
              >
                None
              </button>
              {script.characters.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={script.myRole === name}
                  onClick={() => onChangeRole(name)}
                  className={`rounded-full border px-4 py-3 text-sm font-semibold ${
                    script.myRole === name
                      ? 'border-(--color-mine) well'
                      : 'border-transparent raised'
                  }`}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="mb-12">
          <h3 className="mb-3 font-display text-xl leading-tight">Reading speed</h3>
          <input
            type="range"
            aria-label="Reading speed"
            min={0.6}
            max={1.4}
            step={0.05}
            value={settings.rate}
            onChange={(e) => onChangeSettings({ rate: Number(e.target.value) })}
            className="w-full accent-(--color-mine)"
          />
          <div className="mt-1 text-sm text-(--color-dim)">{settings.rate.toFixed(2)}×</div>
        </section>

        <section className="mb-12">
          <h3 className="mb-3 font-display text-xl leading-tight">Stage directions</h3>
          <button
            type="button"
            role="switch"
            aria-checked={!settings.skipDirections}
            onClick={() => onChangeSettings({ skipDirections: !settings.skipDirections })}
            className="flex w-full items-center justify-between raised rounded-2xl px-4 py-4 text-left"
          >
            <span className="text-base">Read them aloud</span>
            <span
              className={`text-sm font-semibold ${
                settings.skipDirections ? 'text-(--color-dim)' : 'text-(--color-mine)'
              }`}
            >
              {settings.skipDirections ? 'Off' : 'On'}
            </span>
          </button>
        </section>

        <section>
          <h3 className="mb-3 font-display text-xl leading-tight">Voice</h3>
          {voices.length === 0 ? (
            <p className="text-sm text-(--color-dim)">No voices available yet.</p>
          ) : (
            <ul className="space-y-2">
              {voices.map((voice) => (
                <li key={voice.voiceURI}>
                  <button
                    type="button"
                    onClick={() => {
                      onChangeSettings({ voiceURI: voice.voiceURI })
                      previewVoice(voice.voiceURI)
                    }}
                    className={`flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left ${
                      settings.voiceURI === voice.voiceURI
                        ? 'border-(--color-mine) well'
                        : 'border-transparent raised'
                    }`}
                  >
                    <span className="text-base">{voice.name}</span>
                    <span className="text-sm text-(--color-dim)">{voice.lang}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
