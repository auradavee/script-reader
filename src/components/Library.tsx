import { useEffect, useState } from 'react'
import type { Script } from '../types'
import { deleteScript, listScripts } from '../lib/storage'
import Icon from './Icon'
import Row from './Row'

interface Props {
  onOpen: (id: string) => void
  onAdd: () => void
}

/** Scenes to run lines with. */
export default function Library({ onOpen, onAdd }: Props) {
  const [scripts, setScripts] = useState<Script[] | null>(null)

  useEffect(() => {
    let active = true
    listScripts().then((list) => {
      if (active) setScripts(list)
    })
    return () => {
      active = false
    }
  }, [])

  const remove = async (id: string) => {
    await deleteScript(id)
    setScripts((prev) => (prev ? prev.filter((s) => s.id !== id) : prev))
  }

  if (scripts === null) return null
  return (
    <>
      <div className="flex-1 overflow-y-auto px-5 pt-2 pb-6">
        {scripts.length === 0 ? (
          <div className="mt-[14vh]">
            <h2 className="font-display text-2xl leading-tight">No scenes yet</h2>
            <p className="mt-2 max-w-[34ch] text-base leading-normal text-(--color-dim)">
              Add a scene and Cue reads the other parts aloud, then waits while you say yours.
            </p>
          </div>
        ) : (
          <ul className="space-y-3">
            {scripts.map((s) => (
              <Row
                key={s.id}
                title={s.title}
                detail={`${s.lines.length} lines${s.myRole ? `, you play ${s.myRole}` : `, ${s.characters.length} parts`}`}
                onOpen={() => onOpen(s.id)}
                onDelete={() => void remove(s.id)}
              />
            ))}
          </ul>
        )}
      </div>
      <div className="safe-bottom px-5 pt-3">
        <button type="button" onClick={onAdd} className={`btn w-full ${scripts.length ? 'raised' : 'btn-main'}`}>
          <Icon name="plus" /> Add a scene
        </button>
      </div>
    </>
  )
}
