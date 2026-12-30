import { useMemo, useRef, useState } from 'react'
import type { Script } from '../types'
import { parseScript } from '../lib/parser'
import { extractPdfText, readTextFile } from '../lib/pdf'
import { saveScript } from '../lib/storage'
import { uid } from '../lib/uid'
import Icon from './Icon'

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
      <header className="safe-top mx-auto w-full max-w-2xl px-5">
        <button type="button" onClick={onCancel} className="btn-text mt-2 pr-3">
          <Icon name="back" /> Scenes
        </button>
        <h1 className="pt-2 pb-5 font-display text-3xl leading-none">Add a scene</h1>
      </header>

      <div className="mx-auto w-full max-w-2xl flex-1 overflow-y-auto px-5 pb-6">
        <label className="mb-2 block text-base font-medium" htmlFor="title">
          Title
        </label>
        <input
          id="title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={suggestedTitle}
          className="field mb-6"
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
          className="btn raised mb-6 w-full"
        >
          {fileState.status === 'reading' ? fileState.label : 'Upload a PDF or text file'}
        </button>

        {fileState.status === 'error' && (
          <p className="mb-6 text-base leading-normal text-(--color-warn)">
            {fileState.message}
          </p>
        )}

        <label className="mb-2 block text-base font-medium" htmlFor="script">
          Script
        </label>
        <textarea
          id="script"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={PLACEHOLDER}
          rows={14}
          className="field resize-y leading-normal"
        />

        {text.trim().length > 0 && (
          <div className="mt-6 rounded-3xl bg-(--color-panel) p-5">
            <div className="text-sm font-semibold">
              {dialogueCount} spoken lines, {parsed.characters.length} parts
            </div>
            {parsed.characters.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {parsed.characters.map((name) => (
                  <span
                    key={name}
                    className="rounded-md bg-(--color-raised) px-3 py-1 text-sm"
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
                in capitals. For a script you say on your own, use the teleprompter.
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
      <div className="safe-bottom mx-auto w-full max-w-2xl px-5 pt-3">
        <button type="button" onClick={save} disabled={!canSave} className="btn btn-main w-full">
          Save scene
        </button>
      </div>
    </div>
  )
}
