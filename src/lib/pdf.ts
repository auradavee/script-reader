/**
 * PDF text extraction.
 *
 * pdf.js hands back positioned text fragments, not lines, so rows have to be
 * rebuilt from the y coordinate of each fragment. Getting this right matters:
 * the parser identifies characters partly from lines that stand alone, so
 * fragments merged across rows would hide every character cue in the file.
 *
 * pdf.js is ~400KB, so it is imported lazily — only when a PDF is actually
 * picked, keeping the app shell small for offline start-up.
 */

/** Fragments whose baselines differ by less than this are the same row. */
const ROW_TOLERANCE = 3
/** Horizontal gap, in points, that implies a space between fragments. */
const SPACE_GAP = 2.5

const JUNK_LINE = [
  /^\s*\d{1,4}\s*\.?\s*$/, // bare page numbers
  /^\s*page\s+\d+/i,
  /^\s*\(?\s*(more|continued|cont'?d)\s*\)?\s*[.:]?\s*$/i,
]

export interface Fragment {
  text: string
  x: number
  y: number
  width: number
}

function isJunk(line: string): boolean {
  return JUNK_LINE.some((re) => re.test(line))
}

export function rowsToText(fragments: Fragment[]): string {
  if (fragments.length === 0) return ''

  // Group by baseline, top of the page downwards.
  const sorted = [...fragments].sort((a, b) => b.y - a.y || a.x - b.x)
  const rows: Fragment[][] = []
  let currentRow: Fragment[] = []
  let rowY = sorted[0].y

  for (const fragment of sorted) {
    if (Math.abs(fragment.y - rowY) > ROW_TOLERANCE) {
      rows.push(currentRow)
      currentRow = []
      rowY = fragment.y
    }
    currentRow.push(fragment)
  }
  if (currentRow.length > 0) rows.push(currentRow)

  const lines: string[] = []
  let previousY: number | null = null

  for (const row of rows) {
    const ordered = [...row].sort((a, b) => a.x - b.x)
    let text = ''
    let cursor: number | null = null

    for (const fragment of ordered) {
      if (cursor !== null && fragment.x - cursor > SPACE_GAP && !text.endsWith(' ')) {
        text += ' '
      }
      text += fragment.text
      cursor = fragment.x + fragment.width
    }

    const trimmed = text.replace(/\s+/g, ' ').trim()
    if (!trimmed || isJunk(trimmed)) continue

    // A large vertical jump is a paragraph break, which the script parser uses
    // to close dialogue blocks — so it has to survive extraction.
    const y = ordered[0].y
    if (previousY !== null && previousY - y > 18) lines.push('')
    previousY = y

    lines.push(trimmed)
  }

  return lines.join('\n')
}

export async function extractPdfText(
  file: File,
  onProgress?: (page: number, total: number) => void,
): Promise<string> {
  const pdfjs = await import('pdfjs-dist')
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?worker')
  pdfjs.GlobalWorkerOptions.workerPort = new worker.default()

  const data = await file.arrayBuffer()
  const loadingTask = pdfjs.getDocument({ data })
  const doc = await loadingTask.promise

  const pages: string[] = []
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
    onProgress?.(pageNumber, doc.numPages)
    const page = await doc.getPage(pageNumber)
    const content = await page.getTextContent()

    const fragments: Fragment[] = []
    for (const item of content.items) {
      if (!('str' in item)) continue
      const str = item.str
      if (!str) continue
      fragments.push({
        text: str,
        x: item.transform[4],
        y: item.transform[5],
        width: item.width ?? 0,
      })
    }

    const text = rowsToText(fragments)
    if (text.trim()) pages.push(text)
    page.cleanup()
  }

  await loadingTask.destroy()
  return pages.join('\n\n')
}

export async function readTextFile(file: File): Promise<string> {
  return file.text()
}
