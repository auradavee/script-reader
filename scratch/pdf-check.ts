/**
 * Feeds a real PDF through the same row-reconstruction logic the app uses,
 * then through the script parser. Node needs pdf.js's legacy build, but
 * rowsToText and parseScript are the exact modules the browser runs.
 */
import { readFileSync } from 'node:fs'
import { rowsToText, type Fragment } from '../src/lib/pdf'
import { parseScript } from '../src/lib/parser'

const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')

const data = new Uint8Array(readFileSync(new URL('./fixture.pdf', import.meta.url)))
const loadingTask = pdfjs.getDocument({ data })
const doc = await loadingTask.promise

const pages: string[] = []
for (let n = 1; n <= doc.numPages; n += 1) {
  const page = await doc.getPage(n)
  const content = await page.getTextContent()
  const fragments: Fragment[] = []
  for (const item of content.items) {
    if (!('str' in item) || !item.str) continue
    fragments.push({
      text: item.str,
      x: item.transform[4],
      y: item.transform[5],
      width: item.width ?? 0,
    })
  }
  const text = rowsToText(fragments)
  if (text.trim()) pages.push(text)
}
await loadingTask.destroy()

const extracted = pages.join('\n\n')
console.log('=== EXTRACTED TEXT ===')
console.log(extracted)

const parsed = parseScript(extracted)
console.log('\n=== PARSED ===')
console.log('characters:', parsed.characters)
for (const line of parsed.lines) {
  console.log(`  [${line.kind}] ${line.character ?? '-'} | ${line.text}`)
}
