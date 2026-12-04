import { useEffect, useRef, useState } from 'react'
import { newBuild, parseBuild, type Build } from './model'
const key = 'yourddo:character-builder:v1'
const saveFailed = 'Could not save to the browser. Retry the save or export this character to keep your edits.'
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
// Builds contain only JSON values. Treat compound fields such as level decisions as a unit.
function same(a: unknown, b: unknown) {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}

function mergeBuild(base: Build, local: Build, stored: Build) {
  const fields = Object.keys({ ...base, ...local }) as (keyof Build)[]
  const changes = fields.filter((field) => !same(local[field], base[field]))
  if (changes.some((field) => !same(stored[field], base[field]) && !same(stored[field], local[field]))) return undefined
  return { ...stored, ...Object.fromEntries(changes.map((field) => [field, local[field]])) }
}

function reconcile(base: Library, local: Library, stored: Library) {
  const characters = new Map(stored.characters.map((c) => [c.id, c]))
  const original = new Map(base.characters.map((c) => [c.id, c.build]))
  let nextId = Math.max(local.nextId, stored.nextId)
  let active = local.active
  let message = ''
  for (const { id, build } of local.characters) {
    const before = original.get(id)
    original.delete(id)
    if (same(before, build)) continue
    const remote = characters.get(id)
    if (before && remote) {
      const merged = mergeBuild(before, build, remote.build)
      if (merged) {
        characters.set(id, { id, build: merged })
        continue
      }
    }
    // Another tab may have edited, deleted, or allocated this ID while our save was pending.
    const savedId = before || id < stored.nextId ? nextId++ : id
    characters.set(savedId, {
      id: savedId,
      build: before ? { ...build, name: build.name + ' (recovered copy)' } : build
    })
    if (id === local.active) active = savedId
    if (before) message = 'Another tab changed this character. Your edits were saved as a separate character.'
  }
  for (const [id, before] of original) {
    const remote = characters.get(id)
    if (!remote || same(before, remote.build)) characters.delete(id)
    else message = 'Another tab edited a character you deleted. Its updated version was kept.'
  }
  const entries = [...characters.values()]
  if (!entries.length) return { library: empty(nextId), message }
  if (!characters.has(active)) active = characters.has(stored.active) ? stored.active : entries[0].id
  return { library: { nextId, active, characters: entries }, message }
}

export function savedCharacters() {
  const raw = localStorage.getItem(key)
  return raw ? read(raw).characters : []
}
export function useBuildLibrary() {
  const [library, setLibrary] = useState<Library>(empty),
    [notice, setNotice] = useState('')
  const saved = useRef({ raw: null as string | null, library })
  const draft = useRef(library)
  const mergeNotice = useRef('')
  useEffect(() => {
    function refresh(keepActive: boolean) {
      if (draft.current !== saved.current.library) return
      try {
        const raw = localStorage.getItem(key)
        if (raw === saved.current.raw) return
        const stored = read(raw)
        const active = draft.current.active
        const current = keepActive && stored.characters.some((c) => c.id === active) ? { ...stored, active } : stored
        saved.current = { raw, library: current }
        draft.current = current
        setLibrary(current)
      } catch {
        setNotice('Could not read the character library. Export your current character before leaving this browser.')
      }
    }
    function onStorage(event: StorageEvent) {
      if (event.storageArea === localStorage && (event.key === key || event.key === null)) refresh(true)
    }
    refresh(false)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('storage', onStorage)
    }
  }, [])
  const entry = library.characters.find((c) => c.id === library.active) ?? library.characters[0]
  function persist() {
    if (draft.current === saved.current.library) return
    try {
      const raw = localStorage.getItem(key)
      const next =
        raw === saved.current.raw
          ? { library: draft.current, message: '' }
          : reconcile(saved.current.library, draft.current, read(raw))
      const serialized = JSON.stringify(next.library)
      localStorage.setItem(key, serialized)
      saved.current = { raw: serialized, library: next.library }
      draft.current = next.library
      setLibrary(next.library)
      setNotice(next.message || mergeNotice.current)
      mergeNotice.current = ''
    } catch {
      setNotice(saveFailed)
    }
  }
  function retrySave() {
    // Keep the read, reconciliation and write in one cross-tab critical section.
    if (navigator.locks)
      void navigator.locks.request(key, persist).catch(() => {
        setNotice(saveFailed)
      })
    else persist()
  }
  function edit(update: (current: Library) => Library) {
    const next = update(library)
    if (library === draft.current) draft.current = next
    else {
      // An event handler can still refer to the render just before a storage notification.
      const merged = reconcile(library, next, draft.current)
      draft.current = merged.library
      if (merged.message) mergeNotice.current = merged.message
    }
    setLibrary(draft.current)
    retrySave()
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
  return {
    library,
    build: entry.build,
    save,
    create,
    open,
    removeCharacter,
    notice,
    setNotice,
    retrySave: notice === saveFailed ? retrySave : undefined
  }
}
