import { useMemo, useRef, useState } from 'react'
import type { Script } from '../types'
import { parseScript } from '../lib/parser'
import { extractPdfText, readTextFile } from '../lib/pdf'
import { saveScript } from '../lib/storage'
import { uid } from '../lib/uid'

interface Props {
  onCancel: () => void
  onSaved: (id: string) => void
}

const PLACEHOLDER = `Paste your script here.

Both layouts work:

MARCUS: Did you bring it?
ANNA: I brought what I could.

…or screenplay style:

MARCUS
Did you bring it?

ANNA
I brought what I could.`

type FileState =
  | { status: 'idle' }
  | { status: 'reading'; label: string }
  | { status: 'error'; message: string }

export default function Import({ onCancel, onSaved }: Props) {
  const [text, setText] = useState('')
  const [title, setTitle] = useState('')
  const [saving, setSaving] = useState(false)
  const [fileState, setFileState] = useState<FileState>({ status: 'idle' })
  const fileInput = useRef<HTMLInputElement | null>(null)

  const handleFile = async (file: File | undefined) => {
    if (!file) return
    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
    setFileState({ status: 'reading', label: isPdf ? 'Reading PDF…' : 'Reading file…' })

    try {
      const extracted = isPdf
        ? await extractPdfText(file, (page, total) =>
            setFileState({ status: 'reading', label: `Reading page ${page} of ${total}…` }),
          )
        : await readTextFile(file)

      if (!extracted.trim()) {
        setFileState({
          status: 'error',
          message:
            'No text found in that PDF. It is probably a scan or a photo of a script, which has no text layer to pull out. Retype or paste the text instead.',
        })
        return
      }

      setText(extracted)
      if (!title.trim()) setTitle(file.name.replace(/\.(pdf|txt)$/i, ''))
      setFileState({ status: 'idle' })
    } catch {
      setFileState({
        status: 'error',
        message: 'That file could not be opened. If it is password-protected, remove the lock and try again.',
      })
    } finally {
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  const parsed = useMemo(() => parseScript(text), [text])
  const dialogueCount = parsed.lines.filter((l) => l.kind === 'dialogue').length
  const canSave = dialogueCount > 0 && !saving

  const suggestedTitle = useMemo(() => {
    const firstWords = text.trim().split(/\s+/).slice(0, 5).join(' ')
    return firstWords ? firstWords.slice(0, 40) : 'Untitled script'
  }, [text])

  const save = async () => {
    if (!canSave) return
    setSaving(true)
    const script: Script = {
      id: uid('sc'),
      title: title.trim() || suggestedTitle,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      lines: parsed.lines,
      characters: parsed.characters,
      myRole: null,
      lastLineIndex: 0,
    }
    await saveScript(script)
    onSaved(script.id)
  }

  return (
    <div className="flex h-full flex-col">
      <header className="safe-top flex items-center justify-between px-5 pt-6 pb-4">
        <button
          type="button"
          onClick={onCancel}
          className="text-base text-(--color-dim) active:text-white"
        >
          Cancel
        </button>
        <h1 className="text-lg font-semibold">Add script</h1>
        <button
          type="button"
          onClick={save}
          disabled={!canSave}
          className="text-base font-semibold text-(--color-mine) disabled:text-(--color-dim)"
        >
          Save
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-5 pb-6">
        <label className="mb-2 block text-sm text-(--color-dim)" htmlFor="title">
          Title
        </label>
        <input
          id="title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={suggestedTitle}
          className="mb-5 w-full rounded-xl border border-(--color-edge) bg-(--color-panel) px-4 py-3 text-base outline-none focus:border-(--color-dim)"
        />

        <input
          ref={fileInput}
          type="file"
          accept="application/pdf,.pdf,text/plain,.txt"
          onChange={(e) => void handleFile(e.target.files?.[0])}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          disabled={fileState.status === 'reading'}
          className="mb-3 w-full rounded-xl border border-dashed border-(--color-edge) bg-(--color-panel) py-4 text-base font-semibold active:bg-white/5 disabled:text-(--color-dim)"
        >
          {fileState.status === 'reading' ? fileState.label : 'Upload a PDF or text file'}
        </button>

        {fileState.status === 'error' && (
          <p className="mb-3 rounded-xl border border-red-900 bg-red-950/50 px-4 py-3 text-sm text-red-200">
            {fileState.message}
          </p>
        )}

        <label className="mb-2 block text-sm text-(--color-dim)" htmlFor="script">
          Script — paste here, or edit what was pulled from the file
        </label>
        <textarea
          id="script"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={PLACEHOLDER}
          rows={14}
          className="w-full resize-y rounded-xl border border-(--color-edge) bg-(--color-panel) px-4 py-3 font-mono text-sm leading-relaxed outline-none focus:border-(--color-dim)"
        />

        {text.trim().length > 0 && (
          <div className="mt-6 rounded-2xl border border-(--color-edge) bg-(--color-panel) p-4">
            <div className="text-sm font-semibold">
              {dialogueCount} spoken lines · {parsed.characters.length} parts
            </div>
            {parsed.characters.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {parsed.characters.map((name) => (
                  <span
                    key={name}
                    className="rounded-full border border-(--color-edge) px-3 py-1 text-xs tracking-wide"
                  >
                    {name}
                  </span>
                ))}
              </div>
            )}
            {dialogueCount === 0 && (
              <p className="mt-2 text-sm text-(--color-dim)">
                No speakers found yet. Make sure each line starts with a name, either{' '}
                <span className="text-white">NAME:</span> or the name alone on its own line
                in capitals.
              </p>
            )}
            <ul className="mt-4 space-y-2">
              {parsed.lines.slice(0, 6).map((line) => (
                <li key={line.id} className="text-sm">
                  {line.kind === 'dialogue' ? (
                    <>
                      <span className="text-(--color-dim)">{line.character} </span>
                      {line.text}
                    </>
                  ) : (
                    <span className="text-(--color-dim) italic">{line.text}</span>
                  )}
                </li>
              ))}
              {parsed.lines.length > 6 && (
                <li className="text-sm text-(--color-dim)">
                  …and {parsed.lines.length - 6} more
                </li>
              )}
            </ul>
          </div>
        )}
      </div>
    </div>
  )
}
