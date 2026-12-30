import { useState } from 'react'
import Library from './components/Library'
import Import from './components/Import'
import Player from './components/Player'
import Prompter from './components/Prompter'

type Tab = 'prompter' | 'scenes'
type View = { name: 'home' } | { name: 'import' } | { name: 'player'; scriptId: string }

const TAB_KEY = 'cue.tab.v1'

function lastTab(): Tab {
  // Alchemia Studio's "Film in Cue" link carries a queue: open straight on the teleprompter.
  if (location.hash.includes('queue=')) return 'prompter'
  try {
    return localStorage.getItem(TAB_KEY) === 'scenes' ? 'scenes' : 'prompter'
  } catch {
    return 'prompter'
  }
}

export default function App() {
  const [tab, setTab] = useState<Tab>(lastTab)
  const [view, setView] = useState<View>({ name: 'home' })

  const pick = (t: Tab) => {
    setTab(t)
    try {
      localStorage.setItem(TAB_KEY, t)
    } catch {
      // Private mode: it just opens on the teleprompter next time.
    }
  }

  return (
    <main className="h-full bg-(--color-ink) text-(--color-them)">
      {view.name === 'home' && (
        <div className="mx-auto flex h-full max-w-2xl flex-col">
          <header className="safe-top px-5">
            <h1 className="pt-6 pb-4 font-display text-4xl leading-none tracking-tight">Cue</h1>
            <nav aria-label="What are you doing" className="seg mb-4">
              <button type="button" aria-pressed={tab === 'prompter'} onClick={() => pick('prompter')}>
                Teleprompter
              </button>
              <button type="button" aria-pressed={tab === 'scenes'} onClick={() => pick('scenes')}>
                Run lines
              </button>
            </nav>
          </header>
          {tab === 'prompter' ? (
            <Prompter />
          ) : (
            <Library onAdd={() => setView({ name: 'import' })} onOpen={(scriptId) => setView({ name: 'player', scriptId })} />
          )}
        </div>
      )}

      {view.name === 'import' && (
        <Import onCancel={() => setView({ name: 'home' })} onSaved={(scriptId) => setView({ name: 'player', scriptId })} />
      )}

      {view.name === 'player' && <Player scriptId={view.scriptId} onBack={() => setView({ name: 'home' })} />}
    </main>
  )
}
