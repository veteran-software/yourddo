import { useEffect, useState } from 'react'
import { newBuild, parseBuild, type Build } from './model'
const key = 'yourddo:character-builder:v1'
interface Saved {
  id: number
  build: Build
}
interface Library {
  active: number
  characters: Saved[]
}
function empty(): Library {
  return { active: 1, characters: [{ id: 1, build: newBuild() }] }
}
function read(raw: string | null): Library {
  if (!raw) return empty()
  const value = JSON.parse(raw) as Partial<Library & Build>
  if (value.levels) return { active: 1, characters: [{ id: 1, build: parseBuild(raw) }] }
  if (!Array.isArray(value.characters) || !value.characters.length) throw Error('Invalid character library')
  const ids = new Set<number>()
  const characters = value.characters.map(({ id, build }) => {
    if (!Number.isSafeInteger(id) || id < 1 || ids.has(id)) throw Error('Invalid character ID')
    ids.add(id)
    return { id, build: parseBuild(JSON.stringify(build)) }
  })
  if (typeof value.active !== 'number' || !ids.has(value.active)) throw Error('Invalid active character')
  return { active: value.active, characters }
}
export function useBuildLibrary() {
  const [library, setLibrary] = useState<Library>(empty),
    [notice, setNotice] = useState('')
  useEffect(() => {
    try {
      setLibrary(read(localStorage.getItem(key)))
    } catch {
      setNotice('Could not read the character library. Export your current character before leaving this browser.')
    }
  }, [])
  const entry = library.characters.find((c) => c.id === library.active) ?? library.characters[0]
  function edit(update: (current: Library) => Library) {
    let next: Library
    try {
      const raw = localStorage.getItem(key)
      next = update(raw === null ? library : read(raw))
      localStorage.setItem(key, JSON.stringify(next))
      setNotice('')
    } catch {
      next = update(library)
      setNotice('Could not save to the browser. Export this character to keep your edits.')
    }
    setLibrary(next)
  }
  function save(build: Build) {
    edit((current) => ({
      active: entry.id,
      characters: [...current.characters.filter((c) => c.id !== entry.id), { id: entry.id, build }].sort(
        (a, b) => a.id - b.id
      )
    }))
  }
  function create(build: Build) {
    edit((current) => {
      const id = Math.max(...current.characters.map((c) => c.id)) + 1
      return { active: id, characters: [...current.characters, { id, build }] }
    })
  }
  function open(id: number) {
    edit((current) => (current.characters.some((c) => c.id === id) ? { ...current, active: id } : current))
  }
  return { library, build: entry.build, save, create, open, notice, setNotice }
}
