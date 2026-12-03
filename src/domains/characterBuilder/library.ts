import { useEffect, useState } from 'react'
import { newBuild, parseBuild, type Build } from './model'
const key = 'yourddo:character-builder:v1'
interface Saved {
  id: number
  build: Build
}
interface Library {
  active: number
  nextId: number
  characters: Saved[]
}
function empty(id = 1): Library {
  return { active: id, nextId: id + 1, characters: [{ id, build: newBuild() }] }
}
function read(raw: string | null): Library {
  if (!raw) return empty()
  const value = JSON.parse(raw) as Partial<Library & Build>
  if (value.levels) return { active: 1, nextId: 2, characters: [{ id: 1, build: parseBuild(raw) }] }
  if (!Array.isArray(value.characters) || !value.characters.length) throw new Error('Invalid character library')
  const ids = new Set<number>()
  const characters = value.characters.map(({ id, build }) => {
    if (!Number.isSafeInteger(id) || id < 1 || ids.has(id)) throw new Error('Invalid character ID')
    ids.add(id)
    return { id, build: parseBuild(JSON.stringify(build)) }
  })
  if (typeof value.active !== 'number' || !ids.has(value.active)) throw new Error('Invalid active character')
  const nextId = Math.max(...ids) + 1
  return {
    active: value.active,
    characters,
    nextId: Number.isSafeInteger(value.nextId) ? Math.max(nextId, value.nextId ?? nextId) : nextId
  }
}
export function savedCharacters() {
  const raw = localStorage.getItem(key)
  return raw ? read(raw).characters : []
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
    edit((current) => {
      if (!current.characters.some((c) => c.id === entry.id)) return current
      return {
        ...current,
        active: entry.id,
        characters: current.characters.map((c) => (c.id === entry.id ? { id: c.id, build } : c))
      }
    })
  }
  function create(build: Build) {
    edit((current) => {
      const id = current.nextId
      return { active: id, nextId: id + 1, characters: [...current.characters, { id, build }] }
    })
  }
  function removeCharacter(id: number) {
    edit((current) => {
      const characters = current.characters.filter((c) => c.id !== id)
      if (!characters.length) return empty(current.nextId)
      return { ...current, characters, active: current.active === id ? characters[0].id : current.active }
    })
  }
  function open(id: number) {
    edit((current) => (current.characters.some((c) => c.id === id) ? { ...current, active: id } : current))
  }
  return { library, build: entry.build, save, create, open, removeCharacter, notice, setNotice }
}
