import { get, set, del, keys } from 'idb-keyval'
import type { Script } from '../types'

const PREFIX = 'script:'

export async function listScripts(): Promise<Script[]> {
  const allKeys = await keys()
  const scriptKeys = allKeys.filter(
    (k): k is string => typeof k === 'string' && k.startsWith(PREFIX),
  )
  const scripts = await Promise.all(scriptKeys.map((k) => get<Script>(k)))
  return scripts
    .filter((s): s is Script => Boolean(s))
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function loadScript(id: string): Promise<Script | undefined> {
  return get<Script>(PREFIX + id)
}

export async function saveScript(script: Script): Promise<void> {
  await set(PREFIX + script.id, { ...script, updatedAt: Date.now() })
}

export async function deleteScript(id: string): Promise<void> {
  await del(PREFIX + id)
}
