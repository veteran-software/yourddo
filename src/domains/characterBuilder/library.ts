import { useEffect, useRef, useState } from 'react'
import { newBuild, parseBuild, type Build } from './model'
const key = 'yourddo:character-builder:v1'
const saveFailed = 'Could not save to the browser. Retry the save or export this character to keep your edits.'
interface Saved {
  id: number
  build: Build
}
interface Library {
  generation?: string
  active: number
  nextId: number
  characters: Saved[]
}
function empty(id = 1, generation?: string): Library {
  return { generation, active: id, nextId: id + 1, characters: [{ id, build: newBuild() }] }
}
function read(raw: string | null): { library: Library; unreadable: unknown[] } {
  if (!raw) return { library: empty(), unreadable: [] }
  const value = JSON.parse(raw) as Partial<Library & Build> & { unreadableCharacters?: unknown[] }
  if (value.levels) return { library: { ...empty(), characters: [{ id: 1, build: parseBuild(raw) }] }, unreadable: [] }
  if (!Array.isArray(value.characters)) throw new Error('Invalid character library')
  const unreadable = [...(value.unreadableCharacters ?? [])]
  const healthy = new Map<number, Saved>()
  let nextId = Number.isSafeInteger(value.nextId) ? Math.max(1, value.nextId ?? 1) : 1
  for (const entry of value.characters) {
    const id = entry?.id
    if (!Number.isSafeInteger(id) || id < 1 || healthy.has(id)) {
      unreadable.push(entry)
      continue
    }
    nextId = Math.max(nextId, id + 1)
    try {
      healthy.set(id, { id, build: parseBuild(JSON.stringify(entry.build)) })
    } catch {
      unreadable.push(entry)
    }
  }
  const characters = [...healthy.values()]
  const active = value.active !== undefined && healthy.has(value.active) ? value.active : characters[0]?.id
  const generation = typeof value.generation === 'string' ? value.generation : undefined
  return { library: { generation, active: active ?? nextId, characters, nextId }, unreadable }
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
  const sameGeneration = base.generation === stored.generation
  const original = new Map(base.characters.map((c) => [c.id, c.build]))
  let nextId = Math.max(local.nextId, stored.nextId)
  let active = local.active
  let message = ''
  function applyLocalEdit({ id, build }: Saved) {
    const before = original.get(id)
    original.delete(id)
    if (same(before, build)) return
    const remote = characters.get(id)
    if (sameGeneration && before && remote) {
      const merged = mergeBuild(before, build, remote.build)
      if (merged) {
        characters.set(id, { id, build: merged })
        return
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
  local.characters.forEach(applyLocalEdit)
  for (const [id, before] of original) {
    const remote = characters.get(id)
    if (sameGeneration && (!remote || same(before, remote.build))) characters.delete(id)
    else message = 'Another tab edited a character you deleted. Its updated version was kept.'
  }
  const entries = [...characters.values()]
  if (!entries.length) return { library: empty(nextId, stored.generation), message }
  if (!characters.has(active)) active = characters.has(stored.active) ? stored.active : entries[0].id
  return { library: { generation: stored.generation, nextId, active, characters: entries }, message }
}

export function savedCharacters() {
  const raw = localStorage.getItem(key)
  const { characters, generation } = read(raw).library
  return raw ? characters.map((character) => ({ ...character, generation })) : []
}
export function useBuildLibrary() {
  const [library, setLibrary] = useState<Library>(empty),
    [notice, setNotice] = useState('')
  const [writeFailed, setWriteFailed] = useState(false)
  const [unreadableCount, setUnreadableCount] = useState(0)
  const [damagedRaw, setDamagedRaw] = useState<string | null>(null)
  function decode(raw: string | null) {
    try {
      const result = read(raw)
      setDamagedRaw(null)
      return result
    } catch (error) {
      setDamagedRaw(raw)
      throw error
    }
  }
  const saved = useRef({ raw: null as string | null, library, unreadable: [] as unknown[] })
  // A tab keeps its own open character. Only an explicit selection changes what a new tab opens.
  const resumeId = useRef(library.active)
  const pendingSelection = useRef(false)
  const draft = useRef(library)
  const mergeNotice = useRef('')
  useEffect(() => {
    function refresh(keepActive: boolean) {
      if (draft.current !== saved.current.library) return
      try {
        const raw = localStorage.getItem(key)
        if (raw === saved.current.raw) return
        const { library: decoded, unreadable } = decode(raw)
        const stored = decoded.characters.length ? decoded : empty(decoded.nextId, decoded.generation)
        const active = draft.current.active
        const current = keepActive && stored.characters.some((c) => c.id === active) ? { ...stored, active } : stored
        resumeId.current = stored.active
        saved.current = { raw, library: current, unreadable }
        setUnreadableCount(unreadable.length)
        draft.current = current
        setLibrary(current)
      } catch {
        setNotice('Could not read the character library. Import a character backup to recover your library.')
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
      const stored = raw === saved.current.raw ? saved.current : decode(raw)
      const next =
        stored === saved.current
          ? { library: draft.current, message: '' }
          : reconcile(saved.current.library, draft.current, stored.library)
      const { unreadable } = stored
      const previousResume = stored === saved.current ? resumeId.current : stored.library.active
      const resume = !pendingSelection.current && next.library.characters.some(c => c.id === previousResume)
        ? previousResume : next.library.active
      const serialized = JSON.stringify({
        ...next.library, active: resume, ...(unreadable.length && { unreadableCharacters: unreadable })
      })
      localStorage.setItem(key, serialized)
      resumeId.current = resume
      pendingSelection.current = false
      saved.current = { raw: serialized, library: next.library, unreadable }
      setUnreadableCount(unreadable.length)
      draft.current = next.library
      setLibrary(next.library)
      setWriteFailed(false)
      setNotice(next.message || mergeNotice.current)
      mergeNotice.current = ''
    } catch {
      setWriteFailed(true)
      setNotice(saveFailed)
    }
  }
  async function recover(build: Build, reviewedRaw: string) {
    function replace() {
      if (localStorage.getItem(key) !== reviewedRaw)
        throw new Error('The library changed after review. Reload before recovering it.')
      const id = draft.current.nextId
      const next = { generation: crypto.randomUUID(), active: id, nextId: id + 1, characters: [{ id, build }] }
      const raw = JSON.stringify(next)
      localStorage.setItem(key, raw)
      resumeId.current = next.active
      pendingSelection.current = false
      saved.current = { raw, library: next, unreadable: [] }
      draft.current = next
      mergeNotice.current = ''
      setLibrary(next)
      setUnreadableCount(0)
      setDamagedRaw(null)
      setWriteFailed(false)
      setNotice('Character library recovered.')
    }
    if (navigator.locks) await navigator.locks.request(key, replace)
    else replace()
  }
  function retrySave() {
    // Keep the read, reconciliation and write in one cross-tab critical section.
    if (navigator.locks)
      void navigator.locks.request(key, persist).catch(() => {
        setWriteFailed(true)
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
    pendingSelection.current = true
    edit((current) => {
      const id = current.nextId
      return { ...current, active: id, nextId: id + 1, characters: [...current.characters, { id, build }] }
    })
  }
  function removeCharacter(id: number) {
    edit((current) => {
      const characters = current.characters.filter((c) => c.id !== id)
      if (!characters.length) return empty(current.nextId, current.generation)
      return { ...current, characters, active: current.active === id ? characters[0].id : current.active }
    })
  }
  function open(id: number) {
    if (!library.characters.some(c => c.id === id)) return
    pendingSelection.current = true
    edit(current => ({ ...current, active: id }))
  }
  return {
    library,
    unreadableCount,
    damagedRaw,
    recover,
    build: entry.build,
    save,
    create,
    open,
    removeCharacter,
    notice,
    setNotice,
    retrySave: writeFailed ? retrySave : undefined
  }
}
