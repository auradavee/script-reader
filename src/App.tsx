import { useState } from 'react'
import Library from './components/Library'
import Import from './components/Import'
import Player from './components/Player'
import Prompter from './components/Prompter'

type View =
  | { name: 'library' }
  | { name: 'import' }
  | { name: 'player'; scriptId: string }
  | { name: 'prompter' }

export default function App() {
  // Alchemia Studio's "Film in Cue" link carries a queue: open straight on the teleprompter.
  const [view, setView] = useState<View>(() => (location.hash.includes('queue=') ? { name: 'prompter' } : { name: 'library' }))
  const [refreshKey, setRefreshKey] = useState(0)

  return (
    <main className="h-full bg-(--color-ink) text-(--color-them)">
      {view.name === 'library' && (
        <Library
          refreshKey={refreshKey}
          onAdd={() => setView({ name: 'import' })}
          onPrompter={() => setView({ name: 'prompter' })}
          onOpen={(scriptId) => setView({ name: 'player', scriptId })}
        />
      )}

      {view.name === 'import' && (
        <Import
          onCancel={() => setView({ name: 'library' })}
          onSaved={(scriptId) => {
            setRefreshKey((k) => k + 1)
            setView({ name: 'player', scriptId })
          }}
        />
      )}

      {view.name === 'prompter' && <Prompter onBack={() => setView({ name: 'library' })} />}

      {view.name === 'player' && (
        <Player
          scriptId={view.scriptId}
          onBack={() => {
            setRefreshKey((k) => k + 1)
            setView({ name: 'library' })
          }}
        />
      )}
    </main>
  )
}
