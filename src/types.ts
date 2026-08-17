export type LineKind = 'dialogue' | 'direction'

export interface ScriptLine {
  id: string
  kind: LineKind
  /** Speaker name for dialogue lines, null for stage directions. */
  character: string | null
  text: string
}

export interface Script {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  lines: ScriptLine[]
  /** Distinct speakers, in order of first appearance. */
  characters: string[]
  /** Which character the user plays, if chosen. */
  myRole: string | null
  /** Index of the line the user last stopped on. */
  lastLineIndex: number
}
