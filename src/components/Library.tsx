import { useEffect, useState } from 'react'
import type { Script } from '../types'
import { deleteScript, listScripts } from '../lib/storage'

interface Props {
  onOpen: (id: string) => void
  onAdd: () => void
  /** Opens the teleprompter for Alchemia Studio scripts. */
  onPrompter: () => void
  /** Bumped by the parent to force a reload after an import. */
  refreshKey: number
}

export default function Library({ onOpen, onAdd, onPrompter, refreshKey }: Props) {
  const [scripts, setScripts] = useState<Script[] | null>(null)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    listScripts().then((list) => {
      if (active) setScripts(list)
    })
    return () => {
      active = false
    }
  }, [refreshKey])

  const remove = async (id: string) => {
    await deleteScript(id)
    setScripts((prev) => (prev ? prev.filter((s) => s.id !== id) : prev))
    setConfirmingId(null)
  }

  return (
    <div className="flex h-full flex-col">
      <header className="safe-top px-5 pt-6 pb-4">
        <button
          type="button"
          onClick={onPrompter}
          className="mb-4 w-full rounded-2xl bg-(--color-mine) px-4 py-3 text-left font-semibold text-black"
        >
          Teleprompter · film your Alchemia scripts →
        </button>
        <h1 className="text-3xl font-bold tracking-tight">Scripts</h1>
        <p className="mt-1 text-sm text-(--color-dim)">
          {scripts === null
            ? 'Loading…'
            : scripts.length === 0
              ? 'Nothing here yet'
              : `${scripts.length} saved`}
        </p>
      </header>

      <div className="flex-1 overflow-y-auto px-5 pb-4">
        {scripts !== null && scripts.length === 0 && (
          <div className="mt-10 rounded-2xl border border-dashed border-(--color-edge) p-8 text-center text-(--color-dim)">
            <p className="text-base">Paste a script in to get started.</p>
          </div>
        )}

        <ul className="space-y-3">
          {scripts?.map((script) => (
            <li
              key={script.id}
              className="overflow-hidden rounded-2xl border border-(--color-edge) bg-(--color-panel)"
            >
              <button
                type="button"
                onClick={() => onOpen(script.id)}
                className="w-full px-5 py-4 text-left active:bg-white/5"
              >
                <div className="text-lg font-semibold">{script.title}</div>
                <div className="mt-1 text-sm text-(--color-dim)">
                  {script.lines.length} lines · {script.characters.length} parts
                  {script.myRole ? ` · you play ${script.myRole}` : ''}
                </div>
              </button>
              <div className="flex border-t border-(--color-edge)">
                {confirmingId === script.id ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setConfirmingId(null)}
                      className="flex-1 py-3 text-sm text-(--color-dim) active:bg-white/5"
                    >
                      Keep
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(script.id)}
                      className="flex-1 border-l border-(--color-edge) py-3 text-sm font-semibold text-red-400 active:bg-white/5"
                    >
                      Delete for good
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmingId(script.id)}
                    className="flex-1 py-3 text-sm text-(--color-dim) active:bg-white/5"
                  >
                    Delete
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="safe-bottom px-5 pb-4">
        <button
          type="button"
          onClick={onAdd}
          className="w-full rounded-2xl bg-white py-5 text-lg font-bold text-black active:bg-white/80"
        >
          + Add script
        </button>
      </div>
    </div>
  )
}
