import { useState } from 'react'

interface Props {
  title: string
  detail: string
  onOpen: () => void
  /** Left out for scripts Cue doesn't own (the Alchemia Studio queue). */
  onDelete?: () => void
}

/** One script in a list. Deleting asks first, in the same place. */
export default function Row({ title, detail, onOpen, onDelete }: Props) {
  const [asking, setAsking] = useState(false)
  if (asking) {
    return (
      <li className="raised rounded-3xl p-5">
        <p className="text-base">Delete “{title}” from this device?</p>
        <div className="mt-4 flex gap-3">
          <button type="button" autoFocus onClick={() => setAsking(false)} className="btn well flex-1">
            Keep it
          </button>
          <button type="button" onClick={onDelete} className="btn well flex-1 text-(--color-warn)">
            Delete
          </button>
        </div>
      </li>
    )
  }
  return (
    <li className="raised flex items-stretch rounded-3xl">
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 rounded-3xl py-5 pl-5 pr-3 text-left active:bg-white/5">
        <span className="block font-display text-xl leading-tight text-pretty">{title}</span>
        <span className="mt-2 block text-sm text-(--color-dim) tabular-nums">{detail}</span>
      </button>
      {onDelete && (
        <button type="button" onClick={() => setAsking(true)} aria-label={`Delete ${title}`} className="min-w-11 rounded-3xl px-4 text-sm text-(--color-dim)">
          Delete
        </button>
      )}
    </li>
  )
}
